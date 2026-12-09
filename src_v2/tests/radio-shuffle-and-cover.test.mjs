import test from 'node:test';
import assert from 'node:assert/strict';

import { createRadioAudioEngine } from '../packages/terminal/core/radio-audio-engine.js';
import { createNowPlayingMorph, swapImgSoft } from '../packages/terminal/ui/radio-now-playing-morph.js';

function createMockAudioEnv() {
  const prevWin = globalThis.window;
  const prevAudio = globalThis.Audio;
  class MockAudio {
    constructor() {
      this.src = '';
      this.preload = '';
      this.volume = 1;
      this.currentTime = 0;
      this.duration = 180;
      this.paused = true;
      this.readyState = 4;
      this.buffered = { length: 0 };
      this._listeners = {};
    }
    getAttribute(k) { return k === 'src' ? this.src : null; }
    addEventListener(ev, fn) { (this._listeners[ev] ||= []).push(fn); }
    removeEventListener(ev, fn) { this._listeners[ev] = (this._listeners[ev] || []).filter((f) => f !== fn); }
    load() {}
    play() { this.paused = false; (this._listeners.play || []).forEach((f) => f()); return Promise.resolve(); }
    pause() { this.paused = true; (this._listeners.pause || []).forEach((f) => f()); }
  }
  globalThis.Audio = MockAudio;
  globalThis.window = { Audio: MockAudio, matchMedia: () => ({ matches: false }) };
  return () => {
    if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
    if (prevAudio === undefined) delete globalThis.Audio; else globalThis.Audio = prevAudio;
  };
}

const makeTracks = (prefix, count) => Array.from({ length: count }, (_, i) => ({
  id: `${prefix}_${i}`,
  title: `${prefix} Track ${i}`,
  artist: '鸣潮先约电台',
  audio: `audio/${prefix}_${i}.mp3`,
  cover: `covers/${prefix}_${i}.webp`,
}));

test('苹果式随机播放：开启时保留已播与当前曲不动并打乱后续，上一曲/下一曲严格沿队列回退与前进，关闭瞬间还原原序', () => {
  const cleanup = createMockAudioEnv();
  try {
    const engine = createRadioAudioEngine({ initialVolume: 0.8 });
    const list = makeTracks('alb', 12);
    const directions = [];
    let trackChanges = 0;
    engine.on('trackchange', (_tr, meta) => { trackChanges += 1; directions.push(meta?.direction); });

    engine.setQueue(list, 2, true);
    assert.equal(engine.currentIndex, 2);
    assert.equal(engine.getCurrentTrack().id, 'alb_2');
    assert.equal(directions.at(-1), 'jump');

    const beforeToggleTrackChanges = trackChanges;
    engine.toggleShuffle();
    assert.equal(engine.shuffle, true);
    assert.equal(trackChanges, beforeToggleTrackChanges, '开启随机播放不应中断或重播当前歌曲');
    assert.equal(engine.currentIndex, 2, '开启随机播放不应改变当前曲目索引');
    assert.deepEqual(
      engine.queue.slice(0, 3).map((t) => t.id),
      ['alb_0', 'alb_1', 'alb_2'],
      '当前曲与之前已播曲目的顺序必须完整保留'
    );
    assert.deepEqual(
      engine.queue.slice(3).map((t) => t.id).sort(),
      list.slice(3).map((t) => t.id).sort(),
      '后续曲目集合必须与原列表剩余曲目完全一致（无丢无重）'
    );

    // 验证随机模式下 getNextTrack 准确指向队列下一首
    assert.equal(engine.getNextTrack().id, engine.queue[3].id);

    // 按下一曲两次，再按上一曲应严格倒回刚刚播过的曲目与原已播前缀
    const expectedNext1 = engine.queue[3].id;
    const expectedNext2 = engine.queue[4].id;
    engine.next();
    assert.equal(engine.getCurrentTrack().id, expectedNext1);
    assert.equal(directions.at(-1), 'next');
    engine.next();
    assert.equal(engine.getCurrentTrack().id, expectedNext2);

    engine.audio.currentTime = 1;
    engine.prev();
    assert.equal(engine.getCurrentTrack().id, expectedNext1, '随机模式下按上一曲必须回到刚播过的上一曲');
    assert.equal(directions.at(-1), 'prev');
    engine.prev();
    assert.equal(engine.getCurrentTrack().id, 'alb_2');
    engine.prev();
    assert.equal(engine.getCurrentTrack().id, 'alb_1', '应可继续退回开启随机之前已经播过的曲目');
    engine.prev();
    assert.equal(engine.getCurrentTrack().id, 'alb_0');

    // 切到打乱队列中的某一首后关闭随机播放，应瞬间还原原序并精准定位当前曲
    engine.playIndex(7);
    const activeIdBeforeOff = engine.getCurrentTrack().id;
    const beforeOffChanges = trackChanges;
    engine.toggleShuffle();
    assert.equal(engine.shuffle, false);
    assert.equal(trackChanges, beforeOffChanges, '关闭随机播放不应中断或重播当前歌曲');
    assert.deepEqual(engine.queue.map((t) => t.id), list.map((t) => t.id), '关闭随机后必须恢复完整原始顺序');
    assert.equal(engine.getCurrentTrack().id, activeIdBeforeOff, '恢复原序后当前曲目不变');
    assert.equal(engine.currentIndex, list.findIndex((t) => t.id === activeIdBeforeOff));

    engine.destroy();
  } finally {
    cleanup();
  }
});

test('播放列表点击随机播放：全列表打乱并从第 1 首开始播，切新专辑保持随机，关闭随机还原原序', () => {
  const cleanup = createMockAudioEnv();
  try {
    const engine = createRadioAudioEngine({ initialVolume: 0.8 });
    const listA = makeTracks('plA', 10);
    const listB = makeTracks('plB', 8);

    engine.setQueue(listA, 0, true, { shuffle: true });
    assert.equal(engine.shuffle, true);
    assert.equal(engine.currentIndex, 0, '从列表点击随机播放应从打乱后第 1 首开始播');
    assert.deepEqual(engine.originalQueue.map((t) => t.id), listA.map((t) => t.id));
    assert.deepEqual(engine.queue.map((t) => t.id).sort(), listA.map((t) => t.id).sort());

    const firstId = engine.queue[0].id;
    const secondId = engine.queue[1].id;
    engine.next();
    assert.equal(engine.getCurrentTrack().id, secondId);
    engine.audio.currentTime = 0.5;
    engine.prev();
    assert.equal(engine.getCurrentTrack().id, firstId, '列表随机启动后按上一曲能精准回到第 1 首');

    // 在随机模式下切到另一张新专辑并点播其中第 4 首
    engine.loadTrack(listB[3], { queue: listB, autoplay: true });
    assert.equal(engine.shuffle, true);
    assert.equal(engine.currentIndex, 0);
    assert.equal(engine.getCurrentTrack().id, 'plB_3', '随机态点播新专辑指定曲目应置顶立即播放');
    assert.deepEqual(engine.queue.map((t) => t.id).sort(), listB.map((t) => t.id).sort());

    // 关闭随机还原新专辑原序并定位到 plB_3
    engine.toggleShuffle();
    assert.deepEqual(engine.queue.map((t) => t.id), listB.map((t) => t.id));
    assert.equal(engine.currentIndex, 3);
    assert.equal(engine.getCurrentTrack().id, 'plB_3');

    engine.destroy();
  } finally {
    cleanup();
  }
});

test('切歌封面过渡动画：不同封面双层交叉淡化、方向位移、同封面轻弹不闪旧层、不可见静默切图', () => {
  const prevWin = globalThis.window;
  globalThis.window = { matchMedia: () => ({ matches: false }) };
  try {
    const makeImg = () => {
      const anims = [];
      const el = {
        src: '',
        style: { visibility: 'hidden', opacity: '0' },
        anims,
        getAttribute(k) { return k === 'src' ? this.src : null; },
        animate(keyframes, options) {
          const a = { keyframes, options, onfinish: null, oncancel: null, canceled: false, cancel() { this.canceled = true; } };
          anims.push(a);
          return a;
        },
      };
      return el;
    };

    const [coverImg, coverPrevImg, fbImg, fbPrevImg, compactCover, miniCover] = [
      makeImg(), makeImg(), makeImg(), makeImg(), makeImg(), makeImg(),
    ];
    const morph = createNowPlayingMorph({});

    // 首次加载（无旧图）：静默设置 src，不触发多余动画
    morph.transitionCovers({
      coverImg, coverPrevImg, fullbleedImg: fbImg, fullbleedPrevImg: fbPrevImg, compactCover, miniCover,
      nextUrl: 'https://cdn/cover-a.webp', direction: 'jump', sheetOpen: true, mode: 'cover', panelVisible: true,
    });
    assert.equal(coverImg.src, 'https://cdn/cover-a.webp');
    assert.equal(coverImg.anims.length, 0);
    assert.equal(coverPrevImg.style.visibility, 'hidden');

    // 切下一首不同封面：触发双层方向交叉淡化，完成后隐藏旧层
    morph.transitionCovers({
      coverImg, coverPrevImg, fullbleedImg: fbImg, fullbleedPrevImg: fbPrevImg, compactCover, miniCover,
      nextUrl: 'https://cdn/cover-b.webp', direction: 'next', sheetOpen: true, mode: 'cover', panelVisible: true,
    });
    assert.equal(coverPrevImg.src, 'https://cdn/cover-a.webp');
    assert.equal(coverPrevImg.style.visibility, 'visible');
    assert.equal(coverImg.src, 'https://cdn/cover-b.webp');
    assert.equal(coverImg.anims.length, 1);
    assert.match(coverImg.anims[0].keyframes[0].transform, /translate3d\(18px/);
    assert.equal(coverPrevImg.anims.length, 1);
    assert.match(coverPrevImg.anims[0].keyframes[1].transform, /translate3d\(-14px/);
    coverImg.anims[0].onfinish?.();
    assert.equal(coverPrevImg.style.visibility, 'hidden', '动画结束后必须隐藏底层旧图');

    // 切上一首不同封面：从左侧切入
    morph.transitionCovers({
      coverImg, coverPrevImg, fullbleedImg: fbImg, fullbleedPrevImg: fbPrevImg, compactCover, miniCover,
      nextUrl: 'https://cdn/cover-a.webp', direction: 'prev', sheetOpen: true, mode: 'cover', panelVisible: true,
    });
    assert.match(coverImg.anims.at(-1).keyframes[0].transform, /translate3d\(-18px/);

    // 同专辑切下一首（同封面 URL）：仅轻弹不激活旧图层
    const prevAnimsBefore = coverPrevImg.anims.length;
    morph.transitionCovers({
      coverImg, coverPrevImg, fullbleedImg: fbImg, fullbleedPrevImg: fbPrevImg, compactCover, miniCover,
      nextUrl: 'https://cdn/cover-a.webp', direction: 'next', sheetOpen: true, mode: 'cover', panelVisible: true,
    });
    assert.equal(coverPrevImg.anims.length, prevAnimsBefore);
    assert.equal(coverImg.anims.at(-1).keyframes[0].transform, 'scale(0.975)');

    // 全屏封面模式切歌：触发 fullbleed 双层溶图，主封面不浪费动画
    const mainAnimsBeforeFb = coverImg.anims.length;
    morph.transitionCovers({
      coverImg, coverPrevImg, fullbleedImg: fbImg, fullbleedPrevImg: fbPrevImg, compactCover, miniCover,
      nextUrl: 'https://cdn/cover-c.webp', direction: 'next', sheetOpen: true, mode: 'fullcover', panelVisible: true,
    });
    assert.equal(coverImg.anims.length, mainAnimsBeforeFb);
    assert.equal(fbPrevImg.src, 'https://cdn/cover-a.webp');
    assert.equal(fbImg.src, 'https://cdn/cover-c.webp');
    assert.equal(fbImg.anims.length, 1);
    fbImg.anims[0].onfinish?.();
    assert.equal(fbPrevImg.style.visibility, 'hidden');

    // 小封面柔切
    const islandImg = makeImg();
    swapImgSoft(islandImg, 'https://cdn/cover-1.webp', { animate: true });
    assert.equal(islandImg.anims.length, 0);
    swapImgSoft(islandImg, 'https://cdn/cover-2.webp', { animate: true });
    assert.equal(islandImg.src, 'https://cdn/cover-2.webp');
    assert.equal(islandImg.anims.length, 1);

    morph.destroy();
  } finally {
    if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
  }
});
