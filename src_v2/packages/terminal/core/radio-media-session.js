/**
 * @file radio-media-session.js
 * @description 先约电台 Browser Media Session API 与后台宿主音频挂载适配层（零全局泄漏、8 项标准控制、进度同步与安全销毁）
 */

import { getHostWin, getHostDoc } from './host-env.js';

export const HOST_AUDIO_ID = 'fx-radio-host-audio';
export const MEDIA_SESSION_ACTIONS = Object.freeze([
  'play', 'pause', 'stop', 'previoustrack', 'nexttrack', 'seekbackward', 'seekforward', 'seekto',
]);

const DEFAULT_BASE_HREF = 'https://wuwaimages.dpdns.org/';
const POSITION_SYNC_MIN_MS = 1000;
const ALLOWED_ARTWORK_PROTOCOLS = new Set(['http:', 'https:', 'data:', 'blob:']);

export function createHostAudioElement({ mountInDom = false } = {}) {
  const hw = getHostWin(), doc = getHostDoc();
  let el = null;
  if (hw && typeof hw.Audio === 'function') el = new hw.Audio();
  else if (doc && typeof doc.createElement === 'function') el = doc.createElement('audio');
  else if (typeof Audio === 'function') el = new Audio();
  else throw new Error('Audio element unavailable');
  return mountHostAudioElement(el, doc, { mountInDom });
}

export function mountHostAudioElement(el, doc, { mountInDom = false } = {}) {
  if (!el) return el;
  try { el.playsInline = true; el.setAttribute?.('playsinline', ''); el.setAttribute?.('webkit-playsinline', ''); } catch { /* ignore */ }
  if (!mountInDom) return el;
  try { el.muted = false; } catch { /* ignore */ }
  try {
    el.id = HOST_AUDIO_ID;
    el.setAttribute?.('id', HOST_AUDIO_ID);
    if (el.style) el.style.display = 'none';
    if (doc?.body?.appendChild) {
      const stale = doc.getElementById?.(HOST_AUDIO_ID);
      if (stale && stale !== el) (stale.remove ? stale.remove() : stale.parentNode?.removeChild?.(stale));
      doc.body.appendChild(el);
    }
  } catch { /* ignore */ }
  return el;
}

export function unmountHostAudioElement(el) {
  if (!el) return;
  try {
    if (typeof el.remove === 'function') el.remove();
    else el.parentNode?.removeChild?.(el);
  } catch { /* ignore */ }
}

function inferArtworkMime(absUrl) {
  const str = String(absUrl || '');
  const dataMatch = str.match(/^data:(image\/[a-z0-9.+-]+)[;,]/i);
  if (dataMatch) return dataMatch[1].toLowerCase();
  try {
    const p = new URL(str).pathname.toLowerCase();
    if (p.endsWith('.webp')) return 'image/webp';
    if (p.endsWith('.png')) return 'image/png';
    if (p.endsWith('.jpg') || p.endsWith('.jpeg')) return 'image/jpeg';
    if (p.endsWith('.gif')) return 'image/gif';
    if (p.endsWith('.svg')) return 'image/svg+xml';
  } catch { /* ignore */ }
  return '';
}

function toAbsoluteArtworkUrl(raw, baseHref) {
  const str = String(raw || '').trim();
  if (!str) return '';
  try {
    const parsed = new URL(str, baseHref || DEFAULT_BASE_HREF);
    return ALLOWED_ARTWORK_PROTOCOLS.has(parsed.protocol) ? parsed.href : '';
  } catch {
    return '';
  }
}

export function normalizeArtworkList(coverUrl, { baseHref = DEFAULT_BASE_HREF, fallbackUrl = '' } = {}) {
  const absUrl = toAbsoluteArtworkUrl(coverUrl, baseHref) || toAbsoluteArtworkUrl(fallbackUrl, baseHref);
  if (!absUrl) return [];
  const type = inferArtworkMime(absUrl);
  return [type ? { src: absUrl, sizes: '512x512', type } : { src: absUrl, sizes: '512x512' }];
}

export function createRadioMediaSession({ getAudio, getTrack, resolveCoverUrl, fallbackArtworkUrl = '', actions = {} } = {}) {
  let disposed = false, lastMs = null, lastMetaSig = '', lastPosSyncTs = 0;

  function resolveContext() {
    const el = typeof getAudio === 'function' ? getAudio() : null;
    const elWin = el?.ownerDocument?.defaultView || null;
    const hw = getHostWin() || null;
    const winSelf = typeof window !== 'undefined' ? window : null;
    for (const win of [elWin, hw, winSelf, globalThis]) {
      const ms = win?.navigator?.mediaSession || null;
      if (ms) return { win, ms, MetadataCtor: win.MediaMetadata || globalThis.MediaMetadata || null };
    }
    return { win: elWin || hw || winSelf || globalThis, ms: null, MetadataCtor: null };
  }

  function registerActionHandlers(msOverride) {
    if (disposed) return false;
    const ms = msOverride || resolveContext().ms;
    if (!ms || typeof ms.setActionHandler !== 'function') return false;
    lastMs = ms;
    const handlers = {
      play: () => { if (!disposed) actions.play?.(); },
      pause: () => { if (!disposed) actions.pause?.(); },
      stop: () => { if (!disposed) actions.stop?.(); },
      previoustrack: () => { if (!disposed) actions.prev?.(); },
      nexttrack: () => { if (!disposed) actions.next?.(); },
      seekbackward: (d) => { if (!disposed) actions.seekBy?.(-(Number.isFinite(d?.seekOffset) && d.seekOffset > 0 ? d.seekOffset : 10)); },
      seekforward: (d) => { if (!disposed) actions.seekBy?.(Number.isFinite(d?.seekOffset) && d.seekOffset > 0 ? d.seekOffset : 10); },
      seekto: (d) => { if (!disposed && Number.isFinite(d?.seekTime)) actions.seekTo?.(d.seekTime, Boolean(d.fastSeek)); },
    };
    for (const action of MEDIA_SESSION_ACTIONS) {
      try { ms.setActionHandler(action, handlers[action]); } catch { /* unsupported action */ }
    }
    return true;
  }

  function syncMetadata(track, { force = false } = {}) {
    if (disposed) return false;
    const t = track || (typeof getTrack === 'function' ? getTrack() : null);
    if (!t) return false;
    const { win, ms, MetadataCtor } = resolveContext();
    if (!ms) return false;
    const msChanged = lastMs !== ms;
    if (msChanged) registerActionHandlers(ms);
    const rawCover = t.cover ? (typeof resolveCoverUrl === 'function' ? resolveCoverUrl(t.cover) : t.cover) : '';
    const baseHref = win?.location?.href || globalThis.location?.href || DEFAULT_BASE_HREF;
    const artwork = normalizeArtworkList(rawCover, { baseHref, fallbackUrl: fallbackArtworkUrl });
    const title = String(t.title || '先约电台');
    const artist = String(t.artist || '鸣潮·先约电台');
    const album = String(t.albumTitle || '先约电台');
    const sig = `${title}|${artist}|${album}|${artwork[0]?.src || ''}`;
    if (!force && !msChanged && sig === lastMetaSig && ms.metadata) return true;
    if (typeof MetadataCtor !== 'function') return false;
    try {
      ms.metadata = new MetadataCtor({ title, artist, album, artwork });
      lastMetaSig = sig;
      return true;
    } catch { return false; }
  }

  function setPlaybackState(state) {
    if (disposed) return false;
    const { ms } = resolveContext();
    if (!ms) return false;
    lastMs = ms;
    try { ms.playbackState = state === 'playing' || state === 'paused' || state === 'none' ? state : 'none'; return true; } catch { return false; }
  }

  function syncPositionState({ force = false, clear = false } = {}) {
    if (disposed) return false;
    const { ms } = resolveContext();
    if (!ms || typeof ms.setPositionState !== 'function') return false;
    lastMs = ms;
    if (clear) { lastPosSyncTs = 0; try { ms.setPositionState(null); return true; } catch { return false; } }
    const now = Date.now();
    if (!force && lastPosSyncTs > 0 && now - lastPosSyncTs < POSITION_SYNC_MIN_MS) return false;
    const el = typeof getAudio === 'function' ? getAudio() : null;
    const dur = Number(el?.duration);
    if (!Number.isFinite(dur) || dur <= 0) return false;
    const rawRate = Number(el?.playbackRate);
    const playbackRate = Number.isFinite(rawRate) && rawRate > 0 ? rawRate : 1;
    const rawPos = Number(el?.currentTime);
    const position = Number.isFinite(rawPos) ? Math.max(0, Math.min(dur, rawPos)) : 0;
    try { ms.setPositionState({ duration: dur, playbackRate, position }); lastPosSyncTs = now; return true; } catch { return false; }
  }

  function onPlayState(state) {
    if (disposed) return false;
    if (state === 'playing') { registerActionHandlers(); syncMetadata(null, { force: true }); setPlaybackState('playing'); syncPositionState({ force: true }); return true; }
    if (state === 'paused') { setPlaybackState('paused'); syncPositionState({ force: true }); return true; }
    setPlaybackState('none'); syncPositionState({ clear: true }); return true;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    const ms = lastMs || resolveContext().ms;
    lastMs = null; lastMetaSig = ''; lastPosSyncTs = 0;
    if (!ms) return;
    for (const action of MEDIA_SESSION_ACTIONS) { try { ms.setActionHandler?.(action, null); } catch { /* ignore */ } }
    try { ms.setPositionState?.(null); } catch { /* ignore */ }
    try { ms.metadata = null; } catch { /* ignore */ }
    try { ms.playbackState = 'none'; } catch { /* ignore */ }
  }

  return { registerActionHandlers, syncMetadata, setPlaybackState, syncPositionState, onPlayState, dispose };
}
