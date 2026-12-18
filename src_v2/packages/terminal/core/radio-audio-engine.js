/**
 * @file radio-audio-engine.js
 * @description 先约电台音频引擎（宿主 DOM 挂载、Media Session 集成、后台防静音淡入淡出、同源 Web Audio、缓冲同步与重试）
 */

import { getHostWin, getHostDoc } from './host-env.js';
import { getRadioConfig, subscribeRadioConfig, updateRadioConfig } from './radio-config.js';
import { getAlternateAssetUrl, isSameOriginUrl, resolveAssetUrl } from './radio-utils.js';
import { createHostAudioElement, createRadioMediaSession, unmountHostAudioElement } from './radio-media-session.js';
import { resolveTerminalIconItem } from '../data/terminal-icons.js';
import { shuffleArray } from './services/text-id-kit.js';

const TIME_EMIT_MIN_MS = 90;
const BUFFER_ON_TIME_MIN_MS = 400;
const fin = (v, fb = 0) => (Number.isFinite(v) ? v : fb);
const clampIdx = (i, len) => (len > 0 ? Math.max(0, Math.min(Number(i) || 0, len - 1)) : -1);
const clampVol = (v, fb = 0.85) => (Number.isFinite(Number(v)) ? Math.max(0, Math.min(1, Math.round(Number(v) * 1000) / 1000)) : fb);
const isSameTrackList = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((t, i) => t?.id === b[i]?.id);
const findTrackIdx = (list, tr) => { if (!tr || !list.length) return -1; const ref = list.indexOf(tr); return ref >= 0 ? ref : list.findIndex((t) => t?.id === tr.id); };
const shufflePinnedFirst = (list, pinned) => { const idx = findTrackIdx(list, pinned); if (idx < 0) return shuffleArray(list); const rest = list.filter((_, i) => i !== idx); return [list[idx], ...shuffleArray(rest)]; };

function computeBufferedRatio(audio) {
  const dur = fin(audio?.duration);
  if (dur <= 0 || !audio?.buffered?.length) return 0;
  const cur = fin(audio.currentTime);
  let [activeEnd, maxEnd] = [0, 0];
  for (let i = 0; i < audio.buffered.length; i++) {
    const [s, e] = [audio.buffered.start(i), audio.buffered.end(i)];
    if (e > maxEnd) maxEnd = e;
    if (cur >= s - 0.5 && cur <= e + 0.5 && e > activeEnd) activeEnd = e;
  }
  return Math.max(0, Math.min(1, Math.round(((activeEnd > 0 ? activeEnd : maxEnd) / dur) * 1000) / 1000));
}

export function createRadioAudioEngine(opts = {}) {
  const listeners = {};
  let audio = null, bound = [], mediaSession = null;
  let volume = clampVol(opts.initialVolume ?? getRadioConfig().volume, 0.85);
  let queue = [], originalQueue = [], history = [];
  let currentIndex = -1, historyPos = -1, shuffle = false, repeat = 'all';
  let isPlaying = false, isLoading = false, pendingAutoPlay = false, stoppedState = false, bufferedRatio = 0;
  let loadSeq = 0, fadeSeq = 0, retryCount = 0, prefetchedSeq = -1;
  let fadeTimer = null, retryTimer = null, loadDelayTimer = null, prefetchAudio = null;
  let currentSrcUrl = '', altTried = false, pendingSeekSeconds = null, destroyed = false;
  let unsubConfig = null, activeOrigin = 'user';
  let analyserCtx = { ctx: null, node: null, data: null, ready: false };
  const prog = { timer: null, emitTs: 0, time: -1, dur: -1, bufTs: 0, buf: -1 };

  const emit = (ev, data, meta) => { (listeners[ev] || []).slice().forEach((fn) => fn(data, meta)); };
  const on = (ev, fn) => { (listeners[ev] ||= []).push(fn); return () => { listeners[ev] = (listeners[ev] || []).filter((cb) => cb !== fn); }; };
  const isDocHidden = () => Boolean(getHostDoc()?.hidden);
  const resetProgress = () => { clearTimeout(prog.timer); Object.assign(prog, { timer: null, emitTs: 0, time: -1, dur: -1, bufTs: 0, buf: -1 }); bufferedRatio = 0; };
  const setLoading = (next) => { const v = Boolean(next); if (isLoading !== v) { isLoading = v; emit('loading', v); } };
  const cancelFade = () => {
    fadeSeq += 1;
    if (!fadeTimer) return;
    const caf = getHostWin()?.cancelAnimationFrame || globalThis.cancelAnimationFrame;
    if (fadeTimer.raf && typeof caf === 'function') { try { caf(fadeTimer.id); } catch { /* ignore */ } } else clearTimeout(fadeTimer.id);
    fadeTimer = null;
  };

  function rampVolume(from, to, ms, onDone) {
    cancelFade();
    const mySeq = fadeSeq, dur = Math.max(0, Number(ms) || 0);
    if (!audio || dur < 24 || isDocHidden()) { if (audio) audio.volume = clampVol(to, volume); onDone?.(); return; }
    const [startVal, endVal, t0] = [clampVol(from, 0), clampVol(to, volume), Date.now()];
    const rafFn = getHostWin()?.requestAnimationFrame || globalThis.requestAnimationFrame;
    const schedule = (fn) => (typeof rafFn === 'function' ? { raf: true, id: rafFn(fn) } : { raf: false, id: setTimeout(fn, 16) });
    audio.volume = startVal;
    const step = () => {
      if (mySeq !== fadeSeq || destroyed || !audio) { fadeTimer = null; return; }
      if (isDocHidden()) { audio.volume = endVal; fadeTimer = null; onDone?.(); return; }
      const p = Math.min(1, (Date.now() - t0) / dur);
      audio.volume = clampVol(startVal + (endVal - startVal) * (p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2), endVal);
      if (p >= 1) { fadeTimer = null; onDone?.(); return; }
      fadeTimer = schedule(step);
    };
    fadeTimer = schedule(step);
  }

  function maybePrefetchNext(cur, dur) {
    if (!isPlaying || repeat === 'one' || prefetchedSeq === loadSeq || dur <= 15 || cur <= 0 || dur - cur > 15) return;
    prefetchedSeq = loadSeq;
    const nextTrack = engine.getNextTrack();
    if (!nextTrack) return;
    emit('prefetchnext', nextTrack, { track: nextTrack, remainingSeconds: Math.max(0, dur - cur) });
    const nextUrl = nextTrack.audio ? resolveAssetUrl(nextTrack.audio) : '';
    if (!nextUrl) return;
    try {
      if (!prefetchAudio) { prefetchAudio = createHostAudioElement({ mountInDom: false }); prefetchAudio.preload = 'metadata'; }
      if (prefetchAudio.getAttribute?.('src') !== nextUrl) { prefetchAudio.src = nextUrl; prefetchAudio.load?.(); }
    } catch { /* ignore */ }
  }

  function emitTime(force = false, overrideTime) {
    const cur = fin(overrideTime !== undefined ? overrideTime : audio?.currentTime), dur = fin(audio?.duration);
    if (!force && Math.abs(cur - prog.time) < 0.015 && Math.abs(dur - prog.dur) < 0.05) return;
    const now = Date.now();
    if (!force && prog.emitTs > 0 && now - prog.emitTs < TIME_EMIT_MIN_MS) {
      if (!prog.timer) prog.timer = setTimeout(() => { prog.timer = null; if (!destroyed && audio) emitTime(true); }, TIME_EMIT_MIN_MS - (now - prog.emitTs));
      return;
    }
    if (prog.timer) { clearTimeout(prog.timer); prog.timer = null; }
    prog.emitTs = now; prog.time = cur; prog.dur = dur;
    emit('timeupdate', { currentTime: cur, duration: dur });
    maybePrefetchNext(cur, dur);
  }

  function emitBuffer(force = false) {
    const now = Date.now();
    if (!force && (bufferedRatio >= 0.999 || now - prog.bufTs < BUFFER_ON_TIME_MIN_MS)) return;
    prog.bufTs = now;
    const ratio = computeBufferedRatio(audio);
    if (ratio === prog.buf) return;
    bufferedRatio = ratio; prog.buf = ratio;
    emit('bufferupdate', { bufferedRatio: ratio, currentTime: fin(audio?.currentTime), duration: fin(audio?.duration) });
  }

  function closeAnalyser() { try { analyserCtx.ctx?.close(); } catch { /* ignore */ } analyserCtx = { ctx: null, node: null, data: null, ready: false }; }
  function initAnalyser() {
    if (!currentSrcUrl || !isSameOriginUrl(currentSrcUrl)) return;
    if (analyserCtx.ready) { if (analyserCtx.ctx?.state === 'suspended') analyserCtx.ctx.resume().catch(() => {}); return; }
    try {
      const Ctx = getHostWin()?.AudioContext || getHostWin()?.webkitAudioContext || globalThis.AudioContext;
      if (!Ctx || !audio) return;
      const ctx = new Ctx(), src = ctx.createMediaElementSource(audio), node = ctx.createAnalyser();
      node.fftSize = 64; node.smoothingTimeConstant = 0.72; src.connect(node); node.connect(ctx.destination);
      analyserCtx = { ctx, node, data: new Uint8Array(node.frequencyBinCount), ready: true };
    } catch { closeAnalyser(); }
  }

  const buildMediaSession = () => createRadioMediaSession({
    getAudio: () => audio,
    getTrack: () => engine.getCurrentTrack(),
    resolveCoverUrl: (cov) => (cov ? resolveAssetUrl(cov) : ''),
    fallbackArtworkUrl: resolveTerminalIconItem('rover')?.url || '',
    actions: {
      play: () => engine.play({ origin: 'user' }),
      pause: () => engine.pause({ origin: 'user' }),
      stop: () => engine.stop({ origin: 'user' }),
      prev: () => engine.prev({ origin: 'user' }),
      next: () => engine.next(false, { origin: 'user' }),
      seekBy: (delta) => engine.seekSeconds((audio?.currentTime || 0) + delta),
      seekTo: (sec, fastSeek) => engine.seekSeconds(sec, { fastSeek }),
    },
  });

  function teardownAudioElement() {
    if (prefetchAudio) {
      try { prefetchAudio.pause?.(); prefetchAudio.removeAttribute?.('src'); prefetchAudio.load?.(); } catch { /* ignore */ }
      prefetchAudio = null;
    }
    if (!audio) return;
    clearTimeout(prog.timer); prog.timer = null;
    for (const [ev, fn] of bound) audio.removeEventListener(ev, fn);
    bound = [];
    try { audio.pause?.(); audio.removeAttribute?.('src'); audio.load?.(); } catch { /* ignore */ }
    unmountHostAudioElement(audio);
  }

  function bindAudioEvents() {
    const add = (evs, fn) => (Array.isArray(evs) ? evs : [evs]).forEach((ev) => { audio.addEventListener(ev, fn); bound.push([ev, fn]); });
    add('loadstart', () => { clearTimeout(loadDelayTimer); if (!pendingAutoPlay && !isPlaying) return; const seq = loadSeq; loadDelayTimer = setTimeout(() => { if (seq === loadSeq && (pendingAutoPlay || isPlaying)) setLoading(true); }, 140); });
    add(['waiting', 'stalled'], () => { if (isPlaying || pendingAutoPlay) setLoading(true); });
    add(['canplay', 'canplaythrough'], () => { clearTimeout(loadDelayTimer); setLoading(false); emitBuffer(true); });
    add(['progress', 'loadeddata', 'seeking', 'seeked'], () => emitBuffer(true));
    add(['durationchange', 'ratechange', 'seeked'], () => mediaSession?.syncPositionState({ force: true }));
    add('emptied', () => { if (!pendingAutoPlay && !isPlaying) mediaSession?.onPlayState('none'); });
    add('playing', () => { clearTimeout(loadDelayTimer); pendingAutoPlay = false; retryCount = 0; stoppedState = false; setLoading(false); mediaSession?.onPlayState('playing'); });
    add('play', () => { isPlaying = true; stoppedState = false; const meta = { origin: activeOrigin, track: engine.getCurrentTrack() }; emit('play', meta, meta); emit('playstate', true, meta); mediaSession?.onPlayState('playing'); });
    add('pause', () => { clearTimeout(loadDelayTimer); isPlaying = false; pendingAutoPlay = false; setLoading(false); emit('playstate', false, { origin: activeOrigin, track: engine.getCurrentTrack() }); mediaSession?.onPlayState(stoppedState ? 'none' : 'paused'); });
    add('timeupdate', () => { emitTime(false); emitBuffer(false); mediaSession?.syncPositionState({ force: false }); });
    add('loadedmetadata', () => {
      if (pendingSeekSeconds !== null) { const t = pendingSeekSeconds; pendingSeekSeconds = null; audio.currentTime = Number.isFinite(audio.duration) && audio.duration > 0 ? Math.min(t, audio.duration) : t; }
      emitTime(true); emitBuffer(true); mediaSession?.syncMetadata(); mediaSession?.syncPositionState({ force: true });
    });
    add('ended', () => { clearTimeout(loadDelayTimer); setLoading(false); if (repeat === 'one') { audio.currentTime = 0; emitTime(true); engine.play({ origin: 'system' }); } else engine.next(true, { origin: 'system' }); });
    add('error', () => {
      clearTimeout(loadDelayTimer);
      const [seq, track] = [loadSeq, engine.getCurrentTrack()];
      if (!track || !currentSrcUrl) return;
      if (retryCount < 2) {
        retryCount += 1;
        const wantPlay = pendingAutoPlay || isPlaying, alt = !altTried ? getAlternateAssetUrl(currentSrcUrl, track.audio) : '';
        if (alt) { altTried = true; currentSrcUrl = alt; }
        emit('retrying', { attempt: retryCount, max: 2, track });
        clearTimeout(retryTimer);
        retryTimer = setTimeout(() => { if (seq !== loadSeq || !audio) return; audio.src = currentSrcUrl; audio.load(); if (wantPlay) engine.play(); }, retryCount === 1 ? 750 : 1800);
        return;
      }
      isPlaying = false; pendingAutoPlay = false; setLoading(false);
      emit('playstate', false); emit('loaderror', { track, error: audio.error });
      mediaSession?.onPlayState(track ? 'paused' : 'none');
    });
  }

  function createAudioElement() {
    if (audio) teardownAudioElement();
    audio = createHostAudioElement({ mountInDom: true }); audio.preload = 'metadata'; audio.volume = volume;
    if (!mediaSession) mediaSession = buildMediaSession();
    destroyed = false; bindAudioEvents();
  }

  const ensureAudioElement = () => { if (destroyed || !audio || !bound.length) createAudioElement(); return audio; };
  const resetHistory = (track) => { history = track ? [track] : []; historyPos = track ? 0 : -1; };
  const recordHistory = (track) => {
    if (!track) return;
    if (historyPos >= 0 && historyPos < history.length - 1) history = history.slice(0, historyPos + 1);
    if (!history.length || history[history.length - 1]?.id !== track.id) { history.push(track); if (history.length > 200) history.shift(); }
    historyPos = history.length - 1;
  };

  function loadCurrent(autoPlay, fadeInMs = 0, origin = 'user', direction = 'jump', { fromEnded = false, reloaded = false } = {}) {
    const track = engine.getCurrentTrack();
    if (!track) return;
    activeOrigin = origin || 'user'; stoppedState = false; ensureAudioElement(); cancelFade(); loadSeq += 1; prefetchedSeq = -1;
    clearTimeout(retryTimer); clearTimeout(loadDelayTimer); resetProgress();
    retryCount = 0; altTried = false; pendingSeekSeconds = null; pendingAutoPlay = Boolean(autoPlay);
    currentSrcUrl = track.audio ? resolveAssetUrl(track.audio) : '';
    const sameOrigin = isSameOriginUrl(currentSrcUrl);
    if (!sameOrigin && analyserCtx.ready) { closeAnalyser(); createAudioElement(); }
    const useFade = Boolean(autoPlay) && Number(fadeInMs) > 24 && !isDocHidden();
    audio.volume = useFade ? 0 : volume; setLoading(Boolean(autoPlay) && !sameOrigin);
    audio.src = currentSrcUrl; audio.load(); prog.buf = 0;
    emit('bufferupdate', { bufferedRatio: 0, currentTime: 0, duration: 0 });
    emit('trackchange', track, { origin: activeOrigin, direction, fromEnded: Boolean(fromEnded), autoPlay: Boolean(autoPlay), reloaded: Boolean(reloaded) });
    mediaSession?.syncMetadata(track, { force: true });
    if (autoPlay) engine.play({ origin: activeOrigin, fadeInMs: useFade ? fadeInMs : 0 });
  }

  function applyShuffleMode(nextVal, { emitEvents = true } = {}) {
    const target = Boolean(nextVal), changed = target !== shuffle;
    shuffle = target;
    if (changed && queue.length) {
      const cur = engine.getCurrentTrack();
      if (shuffle) {
        if (originalQueue.length !== queue.length) originalQueue = queue.slice();
        queue = cur ? shufflePinnedFirst(originalQueue, cur) : shuffleArray(originalQueue);
        currentIndex = cur ? 0 : -1;
      } else if (originalQueue.length) {
        queue = originalQueue.slice();
        const restored = findTrackIdx(queue, cur);
        currentIndex = restored >= 0 ? restored : clampIdx(currentIndex, queue.length);
      }
      if (emitEvents) emit('queuechange', { queue, index: currentIndex });
    }
    if (emitEvents) emit('modechange', { shuffle, repeat });
    return shuffle;
  }

  const syncConfigSub = () => { if (!unsubConfig) unsubConfig = subscribeRadioConfig((n) => { if (typeof n?.volume === 'number' && Math.abs(n.volume - volume) > 0.0005) engine.setVolume(n.volume, { persist: false }); }); };

  const engine = {
    get audio() { return audio; }, get volume() { return volume; }, get queue() { return queue; }, get originalQueue() { return originalQueue; },
    get history() { return history.slice(); }, get historyIndex() { return historyPos; }, get currentIndex() { return currentIndex; },
    get shuffle() { return shuffle; }, set shuffle(v) { applyShuffleMode(v, { emitEvents: false }); }, get repeat() { return repeat; }, set repeat(v) { repeat = v; },
    get isPlaying() { return isPlaying; }, get isLoading() { return isLoading; }, get bufferedRatio() { return bufferedRatio; },
    init() { syncConfigSub(); volume = clampVol(getRadioConfig().volume, volume); const el = ensureAudioElement(); if (el) el.volume = volume; return el; },
    rebind: ensureAudioElement, ensureAudioElement, on, emit,
    getCurrentTrack: () => (currentIndex >= 0 && currentIndex < queue.length ? queue[currentIndex] : null),
    getNextTrack: () => (shuffle && historyPos >= 0 && historyPos < history.length - 1 ? history[historyPos + 1] : !queue.length ? null : currentIndex + 1 < queue.length ? queue[currentIndex + 1] : repeat === 'all' && queue.length > 1 ? queue[0] : null),
    setQueue(tracks, startIndex = 0, autoPlay = true, { origin, shuffle: nextShuffle } = {}) {
      if (!Array.isArray(tracks) || !tracks.length) return;
      const prevShuffle = shuffle;
      if (typeof nextShuffle === 'boolean') shuffle = nextShuffle;
      originalQueue = tracks.slice();
      const start = clampIdx(startIndex, originalQueue.length);
      queue = shuffle ? (nextShuffle === true || start <= 0 ? shuffleArray(originalQueue) : shufflePinnedFirst(originalQueue, originalQueue[start])) : originalQueue.slice();
      currentIndex = shuffle ? 0 : start;
      resetHistory(engine.getCurrentTrack()); loadCurrent(autoPlay, 0, origin || (autoPlay ? 'user' : 'system'), 'jump');
      emit('queuechange', { queue, index: currentIndex }); if (shuffle !== prevShuffle) emit('modechange', { shuffle, repeat });
    },
    syncQueue(tracks, startIndex = 0) {
      if (!Array.isArray(tracks) || !tracks.length) return;
      const sameList = isSameTrackList(originalQueue, tracks); originalQueue = tracks.slice();
      const idx = clampIdx(startIndex, originalQueue.length);
      queue = shuffle ? shufflePinnedFirst(originalQueue, originalQueue[idx]) : originalQueue.slice();
      currentIndex = shuffle ? 0 : idx;
      if (!sameList) resetHistory(engine.getCurrentTrack());
      emit('queuechange', { queue, index: currentIndex });
    },
    loadTrack(track, { autoplay = true, fadeInMs = 0, fadeOutMs, queue: nextQueue = null, origin = 'user' } = {}) {
      if (!track?.id) return false;
      activeOrigin = origin || 'user'; let switched = false;
      if (Array.isArray(nextQueue) && nextQueue.length) {
        if (!isSameTrackList(originalQueue, nextQueue)) { switched = true; originalQueue = nextQueue.slice(); queue = shuffle ? shufflePinnedFirst(originalQueue, track) : originalQueue.slice(); }
        else if (!shuffle && queue.length !== originalQueue.length) queue = originalQueue.slice();
      }
      let idx = findTrackIdx(queue, track);
      if (idx < 0) { queue = [...queue, track]; originalQueue = [...originalQueue, track]; idx = queue.length - 1; }
      currentIndex = idx;
      if (switched || !history.length) resetHistory(queue[currentIndex]); else recordHistory(queue[currentIndex]);
      emit('queuechange', { queue, index: currentIndex });
      const outMs = Number.isFinite(fadeOutMs) ? Math.max(0, fadeOutMs) : fadeInMs > 0 && isPlaying ? Math.min(420, Math.round(fadeInMs * 0.4)) : 0;
      if (autoplay && outMs > 24 && !isDocHidden() && isPlaying && audio && !audio.paused) {
        const targetSeq = ++loadSeq;
        rampVolume(audio.volume, 0, outMs, () => { if (!destroyed && targetSeq === loadSeq) loadCurrent(autoplay, fadeInMs, activeOrigin, 'jump'); });
      } else loadCurrent(autoplay, fadeInMs, activeOrigin, 'jump');
      return true;
    },
    playIndex(idx, { origin = 'user' } = {}) {
      if (idx < 0 || idx >= queue.length) return;
      const dir = idx > currentIndex ? 'next' : idx < currentIndex ? 'prev' : 'jump';
      currentIndex = idx; recordHistory(queue[currentIndex]); loadCurrent(true, 0, origin, dir); emit('queuechange', { queue, index: currentIndex });
    },
    retryCurrent() { if (engine.getCurrentTrack()) loadCurrent(true, 0, 'user'); },
    reloadCurrentSource(preservePlay = false) { if (engine.getCurrentTrack()) loadCurrent(Boolean(preservePlay && isPlaying), 0, 'system', 'jump', { reloaded: true }); },
    play({ origin = 'user', fadeInMs = 0 } = {}) {
      const track = engine.getCurrentTrack();
      if (!track) return;
      activeOrigin = origin || 'user'; stoppedState = false; ensureAudioElement();
      if (!currentSrcUrl || !audio.getAttribute?.('src')) { if (track.audio && resolveAssetUrl(track.audio)) loadCurrent(true, fadeInMs, activeOrigin); return; }
      const useFade = Number(fadeInMs) > 24 && (!isPlaying || audio.paused) && !isDocHidden();
      audio.volume = useFade ? 0 : volume; pendingAutoPlay = true; initAnalyser();
      const p = audio.play();
      if (useFade) rampVolume(0, volume, fadeInMs);
      if (p?.catch) p.catch(() => { pendingAutoPlay = false; setLoading(false); });
    },
    pause({ origin = 'user' } = {}) {
      activeOrigin = origin || 'user'; stoppedState = false; cancelFade(); pendingAutoPlay = false; setLoading(false);
      if (audio) audio.volume = volume;
      const wasPaused = !audio || audio.paused;
      audio?.pause?.();
      if (wasPaused && isPlaying) { isPlaying = false; emit('playstate', false, { origin: activeOrigin, track: engine.getCurrentTrack() }); }
      mediaSession?.onPlayState(engine.getCurrentTrack() ? 'paused' : 'none');
    },
    stop({ origin = 'user' } = {}) {
      activeOrigin = origin || 'user'; stoppedState = true; cancelFade(); pendingAutoPlay = false; setLoading(false);
      if (audio) { audio.volume = volume; audio.pause?.(); try { audio.currentTime = 0; } catch { /* ignore */ } }
      isPlaying = false; emitTime(true, 0);
      emit('playstate', false, { origin: activeOrigin, track: engine.getCurrentTrack(), stopped: true });
      mediaSession?.onPlayState('none');
    },
    syncMediaSession: () => mediaSession?.syncMetadata(engine.getCurrentTrack(), { force: true }),
    togglePlay() { if (isPlaying) engine.pause({ origin: 'user' }); else engine.play({ origin: 'user' }); },
    next(fromEnded = false, { origin } = {}) {
      if (!queue.length) return;
      const nextOrigin = origin || (fromEnded ? 'system' : 'user');
      if (shuffle && historyPos >= 0 && historyPos < history.length - 1) {
        historyPos += 1; const idx = findTrackIdx(queue, history[historyPos]); if (idx >= 0) currentIndex = idx;
      } else {
        if (currentIndex + 1 < queue.length) currentIndex += 1;
        else if (repeat === 'all' || !fromEnded) currentIndex = 0;
        else { engine.pause({ origin: nextOrigin }); return; }
        recordHistory(queue[currentIndex]);
      }
      loadCurrent(true, 0, nextOrigin, 'next', { fromEnded: Boolean(fromEnded) }); emit('queuechange', { queue, index: currentIndex });
    },
    prev({ origin = 'user' } = {}) {
      if (!queue.length) return;
      if (audio && audio.currentTime > 3) { audio.currentTime = 0; emitTime(true); mediaSession?.syncPositionState({ force: true }); return; }
      if (shuffle && historyPos > 0) { historyPos -= 1; const idx = findTrackIdx(queue, history[historyPos]); if (idx >= 0) currentIndex = idx; }
      else { currentIndex = currentIndex > 0 ? currentIndex - 1 : queue.length - 1; if (!shuffle) recordHistory(queue[currentIndex]); }
      loadCurrent(true, 0, origin, 'prev'); emit('queuechange', { queue, index: currentIndex });
    },
    seekRatio(ratio) { const d = audio?.duration; if (Number.isFinite(d) && d > 0) { audio.currentTime = Math.max(0, Math.min(1, ratio)) * d; emitTime(true); mediaSession?.syncPositionState({ force: true }); } },
    seekSeconds(sec, { fastSeek = false } = {}) {
      if (!Number.isFinite(sec)) return;
      ensureAudioElement();
      const dur = fin(audio.duration), t = dur > 0 ? Math.min(Math.max(0, sec), dur) : Math.max(0, sec);
      if (audio.readyState === 0) pendingSeekSeconds = t;
      else {
        pendingSeekSeconds = null;
        if (fastSeek && typeof audio.fastSeek === 'function') audio.fastSeek(t);
        else audio.currentTime = t;
      }
      emitTime(true, audio.readyState === 0 ? t : undefined); mediaSession?.syncPositionState({ force: true });
    },
    getVolume: () => volume,
    setVolume(val, { persist = true } = {}) { cancelFade(); volume = clampVol(val, volume); if (audio) audio.volume = volume; emit('volumechange', { volume }); if (persist) updateRadioConfig({ volume }); return volume; },
    setShuffle(val) { return applyShuffleMode(val, { emitEvents: true }); },
    toggleShuffle() { return applyShuffleMode(!shuffle, { emitEvents: true }); },
    cycleRepeat() { const o = ['all', 'one', 'off']; repeat = o[(o.indexOf(repeat) + 1) % o.length]; emit('modechange', { shuffle, repeat }); return repeat; },
    getWaveformLevels(barCount = 6) {
      const out = new Array(barCount).fill(0.15);
      if (!isPlaying) return out;
      if (analyserCtx.ready && analyserCtx.node && analyserCtx.data) {
        analyserCtx.node.getByteFrequencyData(analyserCtx.data);
        let energy = 0;
        for (let i = 0; i < barCount; i++) { const v = analyserCtx.data[Math.min(analyserCtx.data.length - 1, 2 + i * 3)] / 255; energy += v; out[i] = Math.max(0.18, Math.min(1, v * 1.15)); }
        if (energy > 0.08) return out;
      }
      const t = performance.now() * 0.0065;
      for (let i = 0; i < barCount; i++) out[i] = Math.max(0.2, Math.min(1, 0.5 + 0.32 * Math.sin(t * (1.15 + i * 0.27) + i * 1.3) + 0.18 * Math.cos(t * 2.1 - i * 0.9)));
      return out;
    },
    destroy() {
      cancelFade(); clearTimeout(retryTimer); clearTimeout(loadDelayTimer); resetProgress();
      loadSeq += 1; prefetchedSeq = -1; isPlaying = false; pendingAutoPlay = false; stoppedState = false; retryCount = 0; altTried = false; pendingSeekSeconds = null; currentSrcUrl = '';
      setLoading(false); mediaSession?.dispose(); mediaSession = null; teardownAudioElement(); closeAnalyser(); unsubConfig?.(); unsubConfig = null;
      Object.keys(listeners).forEach((k) => { delete listeners[k]; }); destroyed = true;
    },
  };
  syncConfigSub(); createAudioElement(); return engine;
}
