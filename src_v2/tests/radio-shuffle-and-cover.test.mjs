import test from 'node:test';
import assert from 'node:assert/strict';

import { createRadioAudioEngine } from '../packages/terminal/core/radio-audio-engine.js';
import { mountRadioIntegration } from '../packages/terminal/core/radio-wiring.js';
import { registerTerminalUiHooks, uiHooks } from '../packages/terminal/core/state.js';
import { createNowPlayingMorph, swapImgSoft } from '../packages/terminal/ui/radio-now-playing-morph.js';
import { DisposableStore } from '../shared/utils/dom.js';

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
    emitEvent(ev) { (this._listeners[ev] || []).slice().forEach((f) => f()); }
    load() {}
    play() { this.paused = false; this.emitEvent('play'); return Promise.resolve(); }
    pause() { this.paused = true; this.emitEvent('pause'); }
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
  artist: `艺术家 ${i}`,
  audio: `audio/${prefix}_${i}.mp3`,
  cover: `covers/${prefix}_${i}.webp`,
}));

test('后台历史栈 + 全表随机洗牌：未切列表时按已播历史回退上一曲，开启随机全表打乱，关闭随机还原原序', () => {
  const cleanup = createMockAudioEnv();
  try {
    const engine = createRadioAudioEngine({ initialVolume: 0.8 });
    const list = makeTracks('alb', 12);
    const metas = [];
    let trackChanges = 0;
    engine.on('trackchange', (_tr, meta) => { trackChanges += 1; metas.push(meta); });

    // 顺序播 alb_0 -> alb_1 -> alb_2，后台记录完整已播历史
    engine.setQueue(list, 0, true);
    engine.next();
    engine.next();
    assert.equal(engine.getCurrentTrack().id, 'alb_2');
    assert.deepEqual(engine.history.map((t) => t.id), ['alb_0', 'alb_1', 'alb_2']);
    assert.equal(engine.historyIndex, 2);

    // 开启随机：当前曲置顶不中断，其余全部曲目（含 alb_0/alb_1 及后续）全部打乱，后台历史不变
    const beforeToggle = trackChanges;
    engine.toggleShuffle();
    assert.equal(engine.shuffle, true);
    assert.equal(trackChanges, beforeToggle, '开启随机播放不应中断当前歌曲');
    assert.equal(engine.currentIndex, 0, '当前正在播的曲子应位于打乱队列首位');
    assert.equal(engine.getCurrentTrack().id, 'alb_2');
    assert.deepEqual(engine.queue.map((t) => t.id).sort(), list.map((t) => t.id).sort());
    assert.deepEqual(engine.history.map((t) => t.id), ['alb_0', 'alb_1', 'alb_2']);

    // 随机态先按下一曲播两首随机新曲
    const rand1 = engine.queue[1].id;
    const rand2 = engine.queue[2].id;
    engine.next();
    assert.equal(engine.getCurrentTrack().id, rand1);
    assert.equal(metas.at(-1)?.direction, 'next');
    assert.equal(metas.at(-1)?.fromEnded, false);
    engine.next();
    assert.equal(engine.getCurrentTrack().id, rand2);

    // 连续按上一曲：严格按后台已播历史一路回退 rand2 -> rand1 -> alb_2 -> alb_1 -> alb_0
    engine.audio.currentTime = 1;
    engine.prev();
    assert.equal(engine.getCurrentTrack().id, rand1, '应回到刚播过的随机上一曲');
    assert.equal(metas.at(-1)?.direction, 'prev');
    engine.prev();
    assert.equal(engine.getCurrentTrack().id, 'alb_2', '应回到开启随机时正在播的曲子');
    engine.prev();
    assert.equal(engine.getCurrentTrack().id, 'alb_1', '应可按后台历史继续退回开启随机前播过的曲子');
    engine.prev();
    assert.equal(engine.getCurrentTrack().id, 'alb_0');

    // 从历史中间按下一曲：顺着历史回到 alb_1 -> alb_2 -> rand1 -> rand2
    assert.equal(engine.getNextTrack().id, 'alb_1');
    engine.next();
    assert.equal(engine.getCurrentTrack().id, 'alb_1');
    engine.next();
    assert.equal(engine.getCurrentTrack().id, 'alb_2');

    // 关闭随机：瞬间还原完整原始顺序并精准定位到当前曲，不中断播放
    const beforeOff = trackChanges;
    engine.toggleShuffle();
    assert.equal(engine.shuffle, false);
    assert.equal(trackChanges, beforeOff);
    assert.deepEqual(engine.queue.map((t) => t.id), list.map((t) => t.id));
    assert.equal(engine.currentIndex, 2);
    assert.equal(engine.getCurrentTrack().id, 'alb_2');

    engine.destroy();
  } finally {
    cleanup();
  }
});

test('切换新列表重置已播历史 + 列表点击随机播放从打乱第 1 首开始播', () => {
  const cleanup = createMockAudioEnv();
  try {
    const engine = createRadioAudioEngine({ initialVolume: 0.8 });
    const listA = makeTracks('plA', 10);
    const listB = makeTracks('plB', 8);

    engine.setQueue(listA, 0, true, { shuffle: true });
    assert.equal(engine.shuffle, true);
    assert.equal(engine.currentIndex, 0);
    assert.deepEqual(engine.originalQueue.map((t) => t.id), listA.map((t) => t.id));
    assert.equal(engine.history.length, 1);

    const firstId = engine.queue[0].id;
    const secondId = engine.queue[1].id;
    engine.next();
    assert.equal(engine.getCurrentTrack().id, secondId);
    engine.audio.currentTime = 0.5;
    engine.prev();
    assert.equal(engine.getCurrentTrack().id, firstId);

    // 切到另一张新列表：后台历史清空并从新起始曲重新记录
    engine.loadTrack(listB[3], { queue: listB, autoplay: true });
    assert.equal(engine.shuffle, true);
    assert.equal(engine.currentIndex, 0);
    assert.equal(engine.getCurrentTrack().id, 'plB_3');
    assert.deepEqual(engine.history.map((t) => t.id), ['plB_3'], '切换播放列表后必须重置后台已播历史');

    engine.toggleShuffle();
    assert.deepEqual(engine.queue.map((t) => t.id), listB.map((t) => t.id));
    assert.equal(engine.currentIndex, 3);

    engine.destroy();
  } finally {
    cleanup();
  }
});

test('播新曲时（自动选曲/自然切歌/外部切歌）：仅在终端未显示时弹悬浮球通知，静默预载与重载不误弹', () => {
  const cleanup = createMockAudioEnv();
  const prevShow = uiHooks.showBallNotify;
  const prevVisible = uiHooks.isPanelVisible;
  const notifies = [];
  let panelVisible = false;
  registerTerminalUiHooks({
    showBallNotify: (payload) => notifies.push(payload),
    isPanelVisible: () => panelVisible,
  });

  const disposables = new DisposableStore();
  try {
    const wiring = mountRadioIntegration({
      panelEl: { dataset: {} },
      disposables,
      lazyUi: true,
      ui: {
        createRadioHost: () => ({ mount: () => ({ viewEl: null }), attachApp() {}, syncTheme() {}, syncDiscoverPill() {}, unmount() {} }),
        createRadioApp: () => ({ init() {}, getState: () => ({}), destroy() {} }),
      },
    });
    const engine = wiring.getAudioEngine();
    const tracks = makeTracks('bgm', 4);

    // 1) 未播放状态下，静默预载默认队列（autoPlay=false）不应弹窗
    engine.setQueue(tracks, 0, false);
    assert.equal(notifies.length, 0, '静默预载列表不应弹出悬浮球通知');

    // 2) 未播放状态下，AI 自动选曲开播新曲（终端收起）-> 必须弹悬浮球通知
    panelVisible = false;
    engine.loadTrack(tracks[1], { autoplay: true, fadeInMs: 0, queue: tracks, origin: 'auto' });
    assert.equal(engine.getCurrentTrack().id, 'bgm_1');
    assert.equal(notifies.length, 1, '未播放状态下自动选曲起播必须弹出悬浮球通知');
    assert.equal(notifies[0].kind, 'radio');
    assert.equal(notifies[0].targetType, 'radio');
    assert.equal(notifies[0].title, 'bgm Track 1');
    assert.equal(notifies[0].body, '艺术家 1');
    assert.match(notifies[0].imageUrl, /covers\/bgm_1\.webp$/);

    // 3) 正在播放状态下，AI 自动选曲切到另一首新曲（终端收起）-> 必须弹悬浮球通知
    engine.loadTrack(tracks[2], { autoplay: true, fadeInMs: 0, fadeOutMs: 0, queue: tracks, origin: 'auto' });
    assert.equal(engine.getCurrentTrack().id, 'bgm_2');
    assert.equal(notifies.length, 2, '播放中自动选曲切换新曲也必须弹出悬浮球通知');
    assert.equal(notifies[1].title, 'bgm Track 2');

    // 4) 终端隐藏 + 歌曲自然播完切下一首 -> 必须弹悬浮球通知
    engine.audio.emitEvent('ended');
    assert.equal(engine.getCurrentTrack().id, 'bgm_3');
    assert.equal(notifies.length, 3);
    assert.equal(notifies[2].title, 'bgm Track 3');

    // 5) 切换媒体源重载当前曲 -> 不应误弹切歌通知
    engine.reloadCurrentSource(true);
    assert.equal(notifies.length, 3, '重载同一首音源不应误弹悬浮球通知');

    // 6) 单曲列表循环自身播完重播 -> 不应反复弹窗刷屏
    panelVisible = true;
    engine.setQueue([tracks[0]], 0, true);
    panelVisible = false;
    engine.audio.emitEvent('ended');
    assert.equal(notifies.length, 3, '单曲列表自然重播同一首不应重复弹窗');

    // 7) 终端已打开时，无论自动选曲还是自然播完都不应弹出悬浮球通知
    panelVisible = true;
    engine.loadTrack(tracks[1], { autoplay: true, fadeInMs: 0, fadeOutMs: 0, queue: tracks, origin: 'auto' });
    engine.audio.emitEvent('ended');
    assert.equal(notifies.length, 3, '终端界面显示时不应弹出悬浮球切歌通知');
  } finally {
    disposables.dispose();
    registerTerminalUiHooks({ showBallNotify: prevShow, isPanelVisible: prevVisible });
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

    morph.transitionCovers({
      coverImg, coverPrevImg, fullbleedImg: fbImg, fullbleedPrevImg: fbPrevImg, compactCover, miniCover,
      nextUrl: 'https://cdn/cover-a.webp', direction: 'jump', sheetOpen: true, mode: 'cover', panelVisible: true,
    });
    assert.equal(coverImg.src, 'https://cdn/cover-a.webp');
    assert.equal(coverImg.anims.length, 0);

    morph.transitionCovers({
      coverImg, coverPrevImg, fullbleedImg: fbImg, fullbleedPrevImg: fbPrevImg, compactCover, miniCover,
      nextUrl: 'https://cdn/cover-b.webp', direction: 'next', sheetOpen: true, mode: 'cover', panelVisible: true,
    });
    assert.equal(coverPrevImg.src, 'https://cdn/cover-a.webp');
    assert.equal(coverPrevImg.style.visibility, 'visible');
    assert.equal(coverImg.src, 'https://cdn/cover-b.webp');
    assert.match(coverImg.anims[0].keyframes[0].transform, /translate3d\(18px/);
    coverImg.anims[0].onfinish?.();
    assert.equal(coverPrevImg.style.visibility, 'hidden');

    morph.transitionCovers({
      coverImg, coverPrevImg, fullbleedImg: fbImg, fullbleedPrevImg: fbPrevImg, compactCover, miniCover,
      nextUrl: 'https://cdn/cover-a.webp', direction: 'prev', sheetOpen: true, mode: 'cover', panelVisible: true,
    });
    assert.match(coverImg.anims.at(-1).keyframes[0].transform, /translate3d\(-18px/);

    const prevAnimsBefore = coverPrevImg.anims.length;
    morph.transitionCovers({
      coverImg, coverPrevImg, fullbleedImg: fbImg, fullbleedPrevImg: fbPrevImg, compactCover, miniCover,
      nextUrl: 'https://cdn/cover-a.webp', direction: 'next', sheetOpen: true, mode: 'cover', panelVisible: true,
    });
    assert.equal(coverPrevImg.anims.length, prevAnimsBefore);
    assert.equal(coverImg.anims.at(-1).keyframes[0].transform, 'scale(0.975)');

    const islandImg = makeImg();
    swapImgSoft(islandImg, 'https://cdn/cover-1.webp', { animate: true });
    swapImgSoft(islandImg, 'https://cdn/cover-2.webp', { animate: true });
    assert.equal(islandImg.src, 'https://cdn/cover-2.webp');
    assert.equal(islandImg.anims.length, 1);

    morph.destroy();
  } finally {
    if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
  }
});
