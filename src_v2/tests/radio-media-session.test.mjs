import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { MEDIA_SESSION_ACTIONS, HOST_AUDIO_ID, normalizeArtworkList, createRadioMediaSession } from '../packages/terminal/core/radio-media-session.js';
import { createRadioAudioEngine } from '../packages/terminal/core/radio-audio-engine.js';
import { resolveTerminalIconItem } from '../packages/terminal/data/terminal-icons.js';

const TERMINAL_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../packages/terminal');

function createMockMediaSession({ unsupportedActions = [] } = {}) {
  const unsupported = new Set(unsupportedActions);
  const handlers = new Map(), clearedActions = [], positionStates = [];
  return {
    metadata: null,
    playbackState: 'none',
    handlers,
    clearedActions,
    positionStates,
    setActionHandler(action, fn) {
      if (unsupported.has(action)) throw new TypeError(`Unsupported action: ${action}`);
      if (fn === null) { handlers.delete(action); clearedActions.push(action); }
      else handlers.set(action, fn);
    },
    setPositionState(state) {
      if (state && (!Number.isFinite(state.duration) || state.duration <= 0 || state.position < 0 || state.position > state.duration || state.playbackRate <= 0)) {
        throw new TypeError(`Invalid positionState: ${JSON.stringify(state)}`);
      }
      positionStates.push(state);
    },
  };
}

function createMockHostEnv({
  hidden = false, unsupportedActions = [], metadataThrows = false,
  withRaf = true, href = 'https://sillytavern.local/index.html', installDecoyGlobalMs = false,
} = {}) {
  const prevWin = globalThis.window, prevDoc = globalThis.document, prevAudio = globalThis.Audio;
  const prevNavDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator'), prevMeta = globalThis.MediaMetadata;
  const ms = createMockMediaSession({ unsupportedActions });
  const decoyMs = installDecoyGlobalMs ? createMockMediaSession() : null;
  let rafCalls = 0;

  class MockMediaMetadata {
    constructor(init) {
      if (metadataThrows) throw new TypeError('MediaMetadata rejected');
      Object.assign(this, { title: init.title, artist: init.artist, album: init.album, artwork: init.artwork });
    }
  }

  const bodyChildren = [];
  const doc = {
    hidden,
    defaultView: null,
    body: {
      children: bodyChildren,
      appendChild(el) {
        if (el.parentNode && el.parentNode !== this) el.remove?.();
        el.parentNode = this;
        if (!bodyChildren.includes(el)) bodyChildren.push(el);
        return el;
      },
      removeChild(el) {
        const idx = bodyChildren.indexOf(el);
        if (idx >= 0) bodyChildren.splice(idx, 1);
        el.parentNode = null;
        return el;
      },
    },
    getElementById: (id) => bodyChildren.find((c) => c.id === id) || null,
    createElement: (tag) => (tag === 'audio' ? new MockAudio() : { tagName: tag.toUpperCase(), id: '', style: {}, parentNode: null, remove() { this.parentNode?.removeChild?.(this); } }),
  };

  class MockAudio {
    constructor() {
      Object.assign(this, {
        tagName: 'AUDIO', ownerDocument: doc, parentNode: null, id: '', src: '', preload: '',
        volume: 1, muted: true, playsInline: false, currentTime: 0, duration: 200, playbackRate: 1,
        paused: true, readyState: 4, buffered: { length: 0 }, style: {}, _attrs: new Map(), _listeners: {}, fastSeekCalls: [],
      });
    }
    setAttribute(k, v) { this._attrs.set(k, String(v)); if (k === 'id') this.id = String(v); }
    getAttribute(k) { return k === 'src' ? this.src : (this._attrs.has(k) ? this._attrs.get(k) : null); }
    removeAttribute(k) { this._attrs.delete(k); if (k === 'src') this.src = ''; }
    remove() { this.parentNode?.removeChild?.(this); }
    addEventListener(ev, fn) { (this._listeners[ev] ||= []).push(fn); }
    removeEventListener(ev, fn) { this._listeners[ev] = (this._listeners[ev] || []).filter((f) => f !== fn); }
    emitEvent(ev) { (this._listeners[ev] || []).slice().forEach((f) => f()); }
    load() {}
    fastSeek(t) { this.fastSeekCalls.push(t); this.currentTime = t; }
    play() { this.paused = false; this.emitEvent('play'); this.emitEvent('playing'); return Promise.resolve(); }
    pause() { if (!this.paused) { this.paused = true; this.emitEvent('pause'); } }
  }

  const hostWin = {
    document: doc,
    location: { href, origin: new URL(href).origin, protocol: new URL(href).protocol },
    navigator: { mediaSession: ms },
    MediaMetadata: MockMediaMetadata,
    Audio: MockAudio,
    matchMedia: () => ({ matches: false }),
    requestAnimationFrame: withRaf ? () => { rafCalls += 1; return rafCalls; } : undefined,
    cancelAnimationFrame: () => {},
  };
  hostWin.parent = hostWin;
  doc.defaultView = hostWin;

  globalThis.window = hostWin;
  globalThis.document = doc;
  globalThis.Audio = MockAudio;
  if (installDecoyGlobalMs) {
    Object.defineProperty(globalThis, 'navigator', { configurable: true, writable: true, value: { mediaSession: decoyMs } });
    globalThis.MediaMetadata = class DecoyMetadata { constructor(x) { Object.assign(this, x); } };
  }

  return {
    hostWin, doc, ms, decoyMs, getRafCalls: () => rafCalls,
    cleanup() {
      if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
      if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
      if (prevAudio === undefined) delete globalThis.Audio; else globalThis.Audio = prevAudio;
      if (prevNavDesc) Object.defineProperty(globalThis, 'navigator', prevNavDesc); else delete globalThis.navigator;
      if (prevMeta === undefined) delete globalThis.MediaMetadata; else globalThis.MediaMetadata = prevMeta;
    },
  };
}

const SAMPLE_TRACKS = [
  { id: 't1', title: '潮声轻语', artist: '鸣潮音乐', albumTitle: '今州夜曲', audio: 'audio/t1.mp3', cover: 'covers/t1.png' },
  { id: 't2', title: '星海守望', artist: '黑海岸乐团', albumTitle: '泰缇斯回响', audio: 'audio/t2.mp3', cover: 'https://cdn.example.com/art/t2.webp' },
  { id: 't3', title: '无封面原声', artist: '先约电台', albumTitle: '', audio: 'audio/t3.mp3', cover: '' },
];

test('normalizeArtworkList：相对路径绝对化、全 MIME 推断、未知后缀省略 type 与兜底图标', () => {
  const baseHref = 'https://wuwaimages.dpdns.org/radio/';
  const fallbackUrl = resolveTerminalIconItem('rover').url;
  assert.deepEqual(normalizeArtworkList('covers/track_1.png', { baseHref, fallbackUrl }), [{ src: 'https://wuwaimages.dpdns.org/radio/covers/track_1.png', sizes: '512x512', type: 'image/png' }]);
  assert.deepEqual(normalizeArtworkList('https://cdn.example.com/c.webp?v=2', { baseHref, fallbackUrl }), [{ src: 'https://cdn.example.com/c.webp?v=2', sizes: '512x512', type: 'image/webp' }]);
  assert.deepEqual(normalizeArtworkList('/img/photo.jpeg', { baseHref, fallbackUrl }), [{ src: 'https://wuwaimages.dpdns.org/img/photo.jpeg', sizes: '512x512', type: 'image/jpeg' }]);
  assert.deepEqual(normalizeArtworkList('/img/icon.svg', { baseHref, fallbackUrl }), [{ src: 'https://wuwaimages.dpdns.org/img/icon.svg', sizes: '512x512', type: 'image/svg+xml' }]);
  assert.deepEqual(normalizeArtworkList('https://cdn.example.com/artwork/42', { baseHref, fallbackUrl }), [{ src: 'https://cdn.example.com/artwork/42', sizes: '512x512' }]);
  assert.deepEqual(normalizeArtworkList('', { baseHref, fallbackUrl }), [{ src: fallbackUrl, sizes: '512x512', type: 'image/png' }]);
  assert.deepEqual(normalizeArtworkList('javascript:alert(1)', { baseHref, fallbackUrl }), [{ src: fallbackUrl, sizes: '512x512', type: 'image/png' }]);
});

test('上下文归属：优先绑定 audio.ownerDocument.defaultView 的 navigator.mediaSession，不被 iframe globalThis 抢占', () => {
  const env = createMockHostEnv({ installDecoyGlobalMs: true });
  try {
    const engine = createRadioAudioEngine({ initialVolume: 0.75 });
    engine.setQueue(SAMPLE_TRACKS, 0, true);
    assert.equal(env.ms.metadata?.title, '潮声轻语');
    assert.equal(env.ms.metadata?.artist, '鸣潮音乐');
    assert.equal(env.ms.metadata?.album, '今州夜曲');
    assert.equal(env.ms.metadata?.artwork[0].type, 'image/png');
    assert.equal(env.ms.playbackState, 'playing');
    assert.equal(env.decoyMs.metadata, null, '不得误绑到子窗口 decoy navigator.mediaSession');
    assert.equal(env.decoyMs.handlers.size, 0);
    engine.destroy();
  } finally { env.cleanup(); }
});

test('8 项标准 Action Handlers 全量注册、单项失败隔离与精准引擎驱动（含 fastSeek 与 stop）', () => {
  // 1) 模拟 Firefox/Safari 不支持 stop 抛 TypeError，其余 7 项必须正常注册
  const envPartial = createMockHostEnv({ unsupportedActions: ['stop'] });
  try {
    const engine = createRadioAudioEngine({ initialVolume: 0.8 });
    engine.setQueue(SAMPLE_TRACKS, 0, true);
    assert.equal(envPartial.ms.handlers.has('stop'), false);
    for (const act of MEDIA_SESSION_ACTIONS.filter((a) => a !== 'stop')) {
      assert.equal(envPartial.ms.handlers.has(act), true, `单项异常不应阻断 ${act} 注册`);
    }
    engine.destroy();
  } finally { envPartial.cleanup(); }

  // 2) 模拟 MediaMetadata 抛错，8 项 action handler 仍必须全部注册
  const envMetaErr = createMockHostEnv({ metadataThrows: true });
  try {
    const engine = createRadioAudioEngine({ initialVolume: 0.8 });
    engine.setQueue(SAMPLE_TRACKS, 0, true);
    assert.equal(envMetaErr.ms.handlers.size, 8, 'MediaMetadata 异常不得阻断任何 action handler 注册');
    engine.destroy();
  } finally { envMetaErr.cleanup(); }

  // 3) 全部 8 项正常交互验证
  const env = createMockHostEnv();
  try {
    const engine = createRadioAudioEngine({ initialVolume: 0.8 });
    const playStates = [];
    engine.on('playstate', (playing, meta) => playStates.push({ playing, stopped: Boolean(meta?.stopped) }));
    engine.setQueue(SAMPLE_TRACKS, 0, true);
    assert.equal(env.ms.handlers.size, 8);
    assert.equal(engine.isPlaying, true);

    env.ms.handlers.get('pause')();
    assert.equal(engine.isPlaying, false);
    assert.equal(env.ms.playbackState, 'paused');

    env.ms.handlers.get('play')();
    assert.equal(engine.isPlaying, true);
    assert.equal(env.ms.playbackState, 'playing');

    // seekforward / seekbackward（默认 10s、自定义 offset、夹紧）
    engine.audio.duration = 120;
    engine.audio.currentTime = 50;
    env.ms.handlers.get('seekforward')({});
    assert.equal(engine.audio.currentTime, 60);
    env.ms.handlers.get('seekbackward')({ seekOffset: 25 });
    assert.equal(engine.audio.currentTime, 35);
    env.ms.handlers.get('seekbackward')({ seekOffset: 999 });
    assert.equal(engine.audio.currentTime, 0);
    env.ms.handlers.get('seekforward')({ seekOffset: 999 });
    assert.equal(engine.audio.currentTime, 120);

    // seekto（fastSeek=true 走 audio.fastSeek；fastSeek=false 改 currentTime；NaN 忽略）
    env.ms.handlers.get('seekto')({ seekTime: 42, fastSeek: true });
    assert.deepEqual(engine.audio.fastSeekCalls, [42]);
    assert.equal(engine.audio.currentTime, 42);
    env.ms.handlers.get('seekto')({ seekTime: 88, fastSeek: false });
    assert.equal(engine.audio.fastSeekCalls.length, 1);
    assert.equal(engine.audio.currentTime, 88);
    env.ms.handlers.get('seekto')({ seekTime: Number.NaN, fastSeek: true });
    assert.equal(engine.audio.currentTime, 88);

    // nexttrack / previoustrack（含无封面回退兜底图标）
    env.ms.handlers.get('nexttrack')();
    assert.equal(engine.getCurrentTrack().id, 't2');
    assert.equal(env.ms.metadata.artwork[0].src, 'https://cdn.example.com/art/t2.webp');
    assert.equal(env.ms.metadata.artwork[0].type, 'image/webp');

    env.ms.handlers.get('nexttrack')();
    assert.equal(engine.getCurrentTrack().id, 't3');
    assert.equal(env.ms.metadata.album, '先约电台');
    assert.equal(env.ms.metadata.artwork[0].src, resolveTerminalIconItem('rover').url);

    engine.audio.currentTime = 1;
    env.ms.handlers.get('previoustrack')();
    assert.equal(engine.getCurrentTrack().id, 't2');

    // stop（复位到 0、playbackState='none'、清空 positionState，且异步 pause 事件不回退 paused）
    engine.audio.currentTime = 55;
    env.ms.handlers.get('stop')();
    assert.equal(engine.isPlaying, false);
    assert.equal(engine.audio.currentTime, 0);
    assert.equal(env.ms.playbackState, 'none');
    assert.equal(env.ms.positionStates.at(-1), null);
    assert.equal(playStates.at(-1)?.stopped, true);
    engine.audio.emitEvent('pause');
    assert.equal(env.ms.playbackState, 'none');

    engine.destroy();
  } finally { env.cleanup(); }
});

test('playbackState、setPositionState 边界防护（NaN/Infinity/越界夹紧）与 1000ms timeupdate 节流', () => {
  const env = createMockHostEnv();
  const realNow = Date.now;
  let fakeNow = 10000;
  Date.now = () => fakeNow;

  try {
    const engine = createRadioAudioEngine({ initialVolume: 0.7 });
    engine.setQueue(SAMPLE_TRACKS, 0, false);

    env.ms.positionStates.length = 0;
    for (const badDur of [Number.NaN, Number.POSITIVE_INFINITY, 0, -5]) {
      engine.audio.duration = badDur;
      engine.audio.currentTime = 10;
      engine.audio.emitEvent('loadedmetadata');
    }
    assert.equal(env.ms.positionStates.length, 0, '非法 duration 不得调用 setPositionState');

    engine.audio.duration = 150;
    engine.audio.currentTime = 999;
    engine.audio.playbackRate = 0;
    engine.audio.emitEvent('loadedmetadata');
    assert.deepEqual(env.ms.positionStates.at(-1), { duration: 150, playbackRate: 1, position: 150 });

    engine.audio.currentTime = -12;
    engine.audio.playbackRate = 1.25;
    engine.audio.emitEvent('ratechange');
    assert.deepEqual(env.ms.positionStates.at(-1), { duration: 150, playbackRate: 1.25, position: 0 });

    const countBefore = env.ms.positionStates.length;
    fakeNow += 300;
    engine.audio.currentTime = 20;
    engine.audio.emitEvent('timeupdate');
    assert.equal(env.ms.positionStates.length, countBefore, '300ms 内 timeupdate 应被节流');

    fakeNow += 800;
    engine.audio.currentTime = 21;
    engine.audio.emitEvent('timeupdate');
    assert.equal(env.ms.positionStates.length, countBefore + 1);
    assert.equal(env.ms.positionStates.at(-1).position, 21);

    fakeNow += 100;
    engine.audio.currentTime = 66;
    engine.audio.emitEvent('seeked');
    assert.equal(env.ms.positionStates.length, countBefore + 2);
    assert.equal(env.ms.positionStates.at(-1).position, 66);

    env.ms.metadata = null;
    engine.play();
    assert.equal(env.ms.metadata?.title, '潮声轻语');
    assert.equal(env.ms.playbackState, 'playing');

    engine.pause();
    assert.equal(env.ms.playbackState, 'paused');
    engine.audio.emitEvent('emptied');
    assert.equal(env.ms.playbackState, 'none');

    engine.setQueue(SAMPLE_TRACKS.slice(0, 1), 0, true);
    engine.repeat = 'off';
    engine.audio.paused = true;
    engine.audio.emitEvent('ended');
    assert.equal(engine.isPlaying, false);
    assert.equal(env.ms.playbackState, 'paused');

    engine.destroy();
  } finally { Date.now = realNow; env.cleanup(); }
});

test('宿主 DOM 隐藏非静音 playsinline 挂载、后台 hostDoc.hidden 跳过 rAF 淡入淡出与自然切歌不静音', () => {
  const env = createMockHostEnv({ hidden: true, withRaf: true });
  try {
    const stale = env.doc.createElement('audio');
    stale.id = HOST_AUDIO_ID;
    env.doc.body.appendChild(stale);

    const engine = createRadioAudioEngine({ initialVolume: 0.72 });
    const mounted = env.doc.getElementById(HOST_AUDIO_ID);
    assert.equal(mounted, engine.audio);
    assert.equal(env.doc.body.children.filter((c) => c.id === HOST_AUDIO_ID).length, 1);
    assert.equal(mounted.style.display, 'none');
    assert.equal(mounted.muted, false);
    assert.equal(mounted.playsInline, true);
    assert.equal(mounted.getAttribute('playsinline'), '');

    engine.setQueue(SAMPLE_TRACKS, 0, true);
    assert.equal(engine.audio.volume, 0.72);
    engine.loadTrack(SAMPLE_TRACKS[1], { autoplay: true, fadeInMs: 1200, fadeOutMs: 600, queue: SAMPLE_TRACKS });
    assert.equal(env.getRafCalls(), 0, 'doc.hidden=true 时严禁走 rAF 淡入淡出');
    assert.equal(engine.audio.volume, 0.72);
    assert.equal(engine.isPlaying, true);
    assert.equal(env.ms.metadata?.title, '星海守望');

    engine.audio.duration = 120;
    engine.audio.currentTime = 110;
    engine.audio.emitEvent('timeupdate');
    assert.equal(env.doc.getElementById(HOST_AUDIO_ID), engine.audio);

    engine.audio.emitEvent('ended');
    assert.equal(engine.getCurrentTrack().id, 't3');
    assert.equal(engine.audio.volume, 0.72);
    assert.equal(engine.isPlaying, true);
    assert.equal(env.ms.playbackState, 'playing');

    SAMPLE_TRACKS[2].albumTitle = '更新后专辑';
    engine.syncMediaSession();
    assert.equal(env.ms.metadata?.album, '更新后专辑');
    SAMPLE_TRACKS[2].albumTitle = '';

    engine.destroy();
    assert.equal(env.ms.handlers.size, 0);
    assert.deepEqual(env.ms.clearedActions, [...MEDIA_SESSION_ACTIONS]);
    assert.equal(env.ms.metadata, null);
    assert.equal(env.ms.playbackState, 'none');
    assert.equal(env.ms.positionStates.at(-1), null);
    assert.equal(env.doc.getElementById(HOST_AUDIO_ID), null);
    assert.doesNotThrow(() => engine.destroy());
  } finally { env.cleanup(); }
});

test('createRadioMediaSession 独立 dispose() 幂等性与文件规范约束检查（<=400L、零内联事件、零 #fx- 选择器）', () => {
  const env = createMockHostEnv();
  try {
    let playCount = 0;
    const msCtrl = createRadioMediaSession({
      getAudio: () => new env.hostWin.Audio(),
      getTrack: () => SAMPLE_TRACKS[0],
      actions: { play: () => { playCount += 1; } },
    });
    msCtrl.onPlayState('playing');
    const playHandler = env.ms.handlers.get('play');
    assert.equal(typeof playHandler, 'function');
    playHandler();
    assert.equal(playCount, 1);

    msCtrl.dispose();
    assert.equal(env.ms.handlers.size, 0);
    assert.equal(env.ms.metadata, null);
    assert.equal(env.ms.playbackState, 'none');
    playHandler();
    assert.equal(playCount, 1);
    assert.equal(msCtrl.syncMetadata(SAMPLE_TRACKS[0], { force: true }), false);
    assert.doesNotThrow(() => msCtrl.dispose());
  } finally { env.cleanup(); }

  for (const rel of ['core/radio-media-session.js', 'core/radio-audio-engine.js']) {
    const src = fs.readFileSync(path.join(TERMINAL_DIR, rel), 'utf8');
    const lines = src.split(/\r?\n/).length;
    assert.ok(lines <= 400, `${rel} 行数 ${lines} 超出 400L 预算`);
    assert.doesNotMatch(src, /\bon(?:click|change|input|load|error)\s*=/i, `${rel} 含内联事件`);
    assert.doesNotMatch(src, /#fx-/, `${rel} 含核心层违禁 #fx- 选择器`);
  }
});
