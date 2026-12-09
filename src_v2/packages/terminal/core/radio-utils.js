/**
 * @file radio-utils.js
 * @description 先约电台资源路径解析、离屏预模糊背景、主色调、时间格式化与触控手势工具
 */

import { RADIO_ALBUM_ACCENTS, RADIO_BLURRED_BGS, RADIO_DEFAULT_R2_BASE } from '../data/radio-curated-catalog.js';
import { escHtml } from '../../../shared/utils/dom.js';
import { getHostWin, getHostDoc, safeLocalStorage } from './host-env.js';
import { fetchWithTimeout } from './services/http-cache.js';
import { getRadioConfig, getEffectiveRadioBaseUrl, normalizeRadioBaseUrl } from './radio-config.js';

const FAV_KEY = 'wuwa_am_favorites_v1';
const RECENT_KEY = 'wuwa_am_recent_v1';
const FALLBACK_ACCENT = [250, 45, 72];
const MAX_BLUR_CACHE = 40;
const MAX_BLUR_URL_TRACK = 160;
const BLUR_FAIL_TTL_MS = 60000;
const blurredBgCache = new Map();
const inflightBlurMap = new Map();
const inflightBlurProbeMap = new Map();
const blurUrlStatus = new Map(); // url -> 0 (verified) | timestamp (failed until)
const dynamicCoverMeta = new Map();

export function registerDynamicCoverMeta(id, meta = {}) {
  const key = String(id || '').trim();
  if (!key || !meta || typeof meta !== 'object') return;
  const accent = Array.isArray(meta.accent) && meta.accent.length >= 3
    ? meta.accent.slice(0, 3).map((n) => Math.max(0, Math.min(255, Math.round(Number(n) || 0))))
    : null;
  const blurredDataUrl = typeof meta.blurredDataUrl === 'string' ? meta.blurredDataUrl.trim() : '';
  const blurredCover = typeof meta.blurredCover === 'string' ? meta.blurredCover.trim() : '';
  if (!accent && !blurredDataUrl && !blurredCover) return;
  const prev = dynamicCoverMeta.get(key) || {};
  dynamicCoverMeta.set(key, {
    accent: accent || prev.accent || null,
    blurredDataUrl: blurredDataUrl || prev.blurredDataUrl || '',
    blurredCover: blurredCover || prev.blurredCover || '',
  });
}

export function clearDynamicCoverMeta() {
  dynamicCoverMeta.clear();
  blurUrlStatus.clear();
}

const isFlatRemoteBase = (base) => Boolean(base && (base.includes('wuwaimages.dpdns.org') || /\/radio\/?$/i.test(base) || /\/r2_dist\/?$/i.test(base)));

export function resolveAssetUrl(relPath, baseUrl) {
  const str = String(relPath || '').trim();
  if (!str) return '';
  if (/^(https?:|blob:|data:)/i.test(str)) return str;
  let clean = str.replace(/^\.?\/+/, '');
  const cfg = getRadioConfig();
  const base = baseUrl !== undefined ? normalizeRadioBaseUrl(baseUrl) : getEffectiveRadioBaseUrl(cfg);
  if (!base) return clean;
  if ((isFlatRemoteBase(base) || (baseUrl === undefined && cfg.mediaSource === 'r2')) && clean.startsWith('assets/')) {
    clean = clean.slice('assets/'.length);
  }
  return `${base}${clean}`;
}

export function getAlternateAssetUrl(failedUrl, relPath, baseUrl) {
  if (!relPath) return '';
  const base = baseUrl !== undefined ? normalizeRadioBaseUrl(baseUrl) : getEffectiveRadioBaseUrl(getRadioConfig());
  if (!base) return '';
  const clean = String(relPath).replace(/^\.?\/+/, '');
  const hasPrefix = clean.startsWith('assets/');
  const withAssets = hasPrefix ? `${base}${clean}` : `${base}assets/${clean}`;
  const withoutAssets = hasPrefix ? `${base}${clean.slice('assets/'.length)}` : `${base}${clean}`;
  return failedUrl === withAssets ? withoutAssets : (failedUrl === withoutAssets ? withAssets : '');
}

export function isSameOriginUrl(url) {
  if (!url) return false;
  const loc = getHostWin()?.location || (typeof location !== 'undefined' ? location : null);
  if (!loc || loc.protocol === 'file:') return false;
  try { return new URL(url, loc.href).origin === loc.origin; } catch { return false; }
}

function mapSetBounded(map, key, val, limit) {
  if (map.has(key)) map.delete(key);
  else if (map.size >= limit) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
  map.set(key, val);
}

function isBlurUrlFailed(url) {
  const status = blurUrlStatus.get(url);
  if (!status) return false;
  if (Date.now() < status) return true;
  blurUrlStatus.delete(url);
  return false;
}

function resolveDynamicBlurredBg(idOrItem) {
  if (!idOrItem) return '';
  if (typeof idOrItem === 'object') {
    const dUrl = typeof idOrItem.blurredDataUrl === 'string' ? idOrItem.blurredDataUrl.trim() : '';
    if (dUrl) return dUrl;
    const bCov = typeof idOrItem.blurredCover === 'string' ? idOrItem.blurredCover.trim() : '';
    if (bCov) return resolveAssetUrl(bCov);
  }
  const key = typeof idOrItem === 'object' ? String(idOrItem.id || '').trim() : String(idOrItem).trim();
  const meta = key ? dynamicCoverMeta.get(key) : null;
  if (!meta) return '';
  return meta.blurredDataUrl || (meta.blurredCover ? resolveAssetUrl(meta.blurredCover) : '');
}

export function getAlbumAccent(albumId) {
  const embedded = albumId && RADIO_ALBUM_ACCENTS?.[albumId];
  if (Array.isArray(embedded) && embedded.length >= 3) return embedded.slice(0, 3);
  const dynamic = albumId && dynamicCoverMeta.get(String(albumId))?.accent;
  return Array.isArray(dynamic) && dynamic.length >= 3 ? dynamic.slice(0, 3) : FALLBACK_ACCENT.slice();
}

export function resolveBlurredBg(albumId, coverUrl) {
  const id = typeof albumId === 'object' ? String(albumId?.id || '').trim() : String(albumId || '').trim();
  if (id && typeof RADIO_BLURRED_BGS?.[id] === 'string' && RADIO_BLURRED_BGS[id]) return RADIO_BLURRED_BGS[id];
  const dyn = resolveDynamicBlurredBg(albumId);
  if (dyn && !isBlurUrlFailed(dyn)) return dyn;
  return coverUrl ? blurredBgCache.get(resolveAssetUrl(coverUrl)) || '' : '';
}

export const getSyncBlurredBg = (albumId, coverUrl) => resolveBlurredBg(albumId, coverUrl);

function renderOffscreenBlurredCanvas(img) {
  const doc = getHostDoc();
  if (!doc || typeof doc.createElement !== 'function') return '';
  const [size, canvas] = [64, doc.createElement('canvas')];
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  if ('filter' in ctx) {
    ctx.filter = 'blur(9px) saturate(155%) brightness(0.74)';
    ctx.drawImage(img, -14, -14, size + 28, size + 28);
  } else {
    const tiny = doc.createElement('canvas');
    tiny.width = tiny.height = 16;
    const tctx = tiny.getContext('2d');
    if (!tctx) return '';
    tctx.drawImage(img, 0, 0, 16, 16);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(tiny, -6, -6, size + 12, size + 12);
  }
  let dataUrl = canvas.toDataURL('image/webp', 0.88);
  if (!dataUrl || !dataUrl.startsWith('data:image/webp')) dataUrl = canvas.toDataURL('image/jpeg', 0.85);
  return dataUrl || '';
}

function loadImageInflight(inflightMap, key, url, ImgCtor, { crossOrigin = '', onLoad, onError }) {
  let p = inflightMap.get(key);
  if (!p) {
    p = new Promise((resolve) => {
      try {
        const img = new ImgCtor();
        if (crossOrigin) img.crossOrigin = crossOrigin;
        img.addEventListener('load', () => resolve(onLoad(img)));
        img.addEventListener('error', () => resolve(onError()));
        img.src = url;
      } catch { resolve(onError()); }
    }).finally(() => inflightMap.delete(key));
    inflightMap.set(key, p);
  }
  return p;
}

function probeBlurImageUrl(url, hw) {
  if (!url || isBlurUrlFailed(url)) return Promise.resolve(false);
  if (/^(data:|blob:)/i.test(url) || blurUrlStatus.get(url) === 0) return Promise.resolve(true);
  const ImgCtor = hw?.Image || (typeof Image !== 'undefined' ? Image : null);
  if (!ImgCtor) return Promise.resolve(true);
  return loadImageInflight(inflightBlurProbeMap, url, url, ImgCtor, {
    onLoad: () => { mapSetBounded(blurUrlStatus, url, 0, MAX_BLUR_URL_TRACK); return true; },
    onError: () => { mapSetBounded(blurUrlStatus, url, Date.now() + BLUR_FAIL_TTL_MS, MAX_BLUR_URL_TRACK); return false; },
  });
}

function blurCoverViaCanvas(resolved, hw) {
  if (!resolved) return Promise.resolve('');
  if (blurredBgCache.has(resolved)) {
    const hit = blurredBgCache.get(resolved);
    mapSetBounded(blurredBgCache, resolved, hit, MAX_BLUR_CACHE);
    return Promise.resolve(hit);
  }
  if (hw?.location?.protocol === 'file:') return Promise.resolve('');
  const ImgCtor = hw?.Image || (typeof Image !== 'undefined' ? Image : null);
  if (!ImgCtor) return Promise.resolve('');
  return loadImageInflight(inflightBlurMap, resolved, resolved, ImgCtor, {
    crossOrigin: 'anonymous',
    onLoad: (img) => {
      try {
        const dataUrl = renderOffscreenBlurredCanvas(img);
        if (dataUrl) mapSetBounded(blurredBgCache, resolved, dataUrl, MAX_BLUR_CACHE);
        return dataUrl;
      } catch { return ''; }
    },
    onError: () => '',
  });
}

export function getBlurredBg(albumId, coverUrl, onReady) {
  const notify = (val) => { try { if (typeof onReady === 'function') onReady(val); } catch { /* ignore */ } return val; };
  const id = typeof albumId === 'object' ? String(albumId?.id || '').trim() : String(albumId || '').trim();
  if (id && typeof RADIO_BLURRED_BGS?.[id] === 'string' && RADIO_BLURRED_BGS[id]) {
    return Promise.resolve(notify(RADIO_BLURRED_BGS[id]));
  }
  const hw = getHostWin();
  const dyn = resolveDynamicBlurredBg(albumId);
  const resolved = resolveAssetUrl(coverUrl);
  if (dyn && !isBlurUrlFailed(dyn)) {
    if (/^(data:|blob:)/i.test(dyn) || blurUrlStatus.get(dyn) === 0) return Promise.resolve(notify(dyn));
    return probeBlurImageUrl(dyn, hw).then((ok) => (ok ? dyn : blurCoverViaCanvas(resolved, hw))).then(notify).catch(() => notify(''));
  }
  return blurCoverViaCanvas(resolved, hw).then(notify).catch(() => notify(''));
}

export function formatTime(sec) {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const [m, s] = [Math.floor(sec / 60), Math.floor(sec % 60)];
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

export const formatRemaining = (current, duration) => (!Number.isFinite(duration) || duration <= 0 ? '-0:00' : `-${formatTime(Math.max(0, duration - (current || 0)))}`);
export const escapeHtml = (str) => escHtml(str);

function readJsonLs(key, fallback) {
  try { const raw = safeLocalStorage()?.getItem(key); return raw ? JSON.parse(raw) : fallback; } catch { return fallback; }
}
const writeJsonLs = (key, val) => { try { safeLocalStorage()?.setItem(key, JSON.stringify(val)); } catch { /* ignore */ } };

export const loadFavorites = () => { const a = readJsonLs(FAV_KEY, []); return new Set(Array.isArray(a) ? a : []); };
export const saveFavorites = (favSet) => writeJsonLs(FAV_KEY, Array.from(favSet || []));
export const loadRecents = () => { const a = readJsonLs(RECENT_KEY, []); return Array.isArray(a) ? a : []; };
export function pushRecent(trackId) {
  const list = loadRecents().filter((id) => id !== trackId);
  if (trackId) list.unshift(trackId);
  const trimmed = list.slice(0, 24);
  writeJsonLs(RECENT_KEY, trimmed);
  return trimmed;
}

function createFrameScheduler() {
  const hw = getHostWin();
  const raf = typeof hw?.requestAnimationFrame === 'function' ? hw.requestAnimationFrame.bind(hw) : globalThis.requestAnimationFrame?.bind?.(globalThis);
  const caf = typeof hw?.cancelAnimationFrame === 'function' ? hw.cancelAnimationFrame.bind(hw) : globalThis.cancelAnimationFrame?.bind?.(globalThis);
  let [rafId, pending] = [0, null];
  return {
    schedule(fn) {
      if (!raf) { fn(); return; }
      pending = fn;
      if (!rafId) rafId = raf(() => { rafId = 0; const next = pending; pending = null; next?.(); });
    },
    cancel() { pending = null; if (rafId && caf) caf(rafId); rafId = 0; },
  };
}

export function bindScrubber(trackEl, opts = {}) {
  if (!trackEl) return () => {};
  const ac = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const signal = opts.signal || ac?.signal;
  const lOpts = signal ? { signal } : undefined;
  const batcher = createFrameScheduler();
  let [activeId, scrubbing, lastRatio, lastSeekTs, cachedLeft, cachedWidth] = [null, false, 0, 0, 0, 0];
  const ratioFromCached = (x) => (cachedWidth ? Math.max(0, Math.min(1, (x - cachedLeft) / cachedWidth)) : 0);

  trackEl.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.stopPropagation();
    const r = trackEl.getBoundingClientRect();
    [cachedLeft, cachedWidth, activeId, scrubbing] = [r.left, r.width, e.pointerId, true];
    try { trackEl.setPointerCapture?.(e.pointerId); } catch { /* ignore */ }
    trackEl.classList.add('is-scrubbing');
    lastRatio = ratioFromCached(e.clientX);
    const dur = opts.getDuration?.() || 0;
    opts.onStart?.();
    opts.onPreview?.(lastRatio, lastRatio * dur);
  }, lOpts);

  trackEl.addEventListener('pointermove', (e) => {
    if (!scrubbing || e.pointerId !== activeId) return;
    e.stopPropagation();
    lastRatio = ratioFromCached(e.clientX);
    const dur = opts.getDuration?.() || 0;
    const previewRatio = lastRatio;
    batcher.schedule(() => { if (scrubbing) opts.onPreview?.(previewRatio, previewRatio * dur); });
    const now = performance.now();
    if (dur > 0 && now - lastSeekTs > 95) { lastSeekTs = now; opts.onSeek?.(lastRatio, true); }
  }, lOpts);

  const finish = (e) => {
    if (!scrubbing || e.pointerId !== activeId) return;
    e.stopPropagation();
    batcher.cancel();
    const finalRatio = Number.isFinite(e.clientX) ? ratioFromCached(e.clientX) : lastRatio;
    if (e.type !== 'pointercancel') opts.onSeek?.(finalRatio, false);
    [scrubbing, activeId] = [false, null];
    trackEl.classList.remove('is-scrubbing');
    try { trackEl.releasePointerCapture?.(e.pointerId); } catch { /* ignore */ }
    opts.onEnd?.();
  };
  trackEl.addEventListener('pointerup', finish, lOpts);
  trackEl.addEventListener('pointercancel', finish, lOpts);
  trackEl.addEventListener('click', (e) => e.stopPropagation(), lOpts);
  return () => { batcher.cancel(); ac?.abort(); };
}

export function bindHorizontalSwipe(el, opts = {}) {
  if (!el) return () => {};
  const ac = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const signal = opts.signal || ac?.signal;
  const lOpts = signal ? { signal } : undefined;
  const clickOpts = signal ? { capture: true, signal } : true;
  const batcher = createFrameScheduler();
  let [pointerId, startX, startY, startTime, cachedScale, swiping, lastEndTs] = [null, 0, 0, 0, 1, false, 0];

  el.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (opts.canStart && !opts.canStart(e)) return;
    batcher.cancel();
    [pointerId, startX, startY, startTime] = [e.pointerId, e.clientX, e.clientY, performance.now()];
    cachedScale = Number(opts.getScale?.()) || 1;
    swiping = false;
  }, lOpts);

  el.addEventListener('pointermove', (e) => {
    if (pointerId === null || e.pointerId !== pointerId) return;
    const dx = (e.clientX - startX) / cachedScale;
    const dy = (e.clientY - startY) / cachedScale;
    if (!swiping) {
      if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) { pointerId = null; return; }
      if (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy) * 1.15) {
        swiping = true;
        try { el.setPointerCapture?.(e.pointerId); } catch { /* ignore */ }
        el.classList.add('is-swiping');
      }
    }
    if (swiping) batcher.schedule(() => { if (swiping) opts.onDrag?.(dx); });
  }, lOpts);

  const finish = (e) => {
    if (pointerId === null || e.pointerId !== pointerId) return;
    batcher.cancel();
    const wasSwiping = swiping;
    const dx = wasSwiping ? (e.clientX - startX) / cachedScale : 0;
    const vx = Math.abs(dx) / Math.max(16, performance.now() - startTime);
    pointerId = null;
    swiping = false;
    el.classList.remove('is-swiping');
    try { el.releasePointerCapture?.(e.pointerId); } catch { /* ignore */ }
    if (wasSwiping) {
      lastEndTs = performance.now();
      opts.onReset?.();
      const th = opts.threshold || 44;
      if (e.type !== 'pointercancel' && (Math.abs(dx) >= th || (Math.abs(dx) >= 22 && vx > 0.35))) {
        opts.onCommit?.(dx < 0 ? 'next' : 'prev');
      }
    }
  };
  el.addEventListener('pointerup', finish, lOpts);
  el.addEventListener('pointercancel', finish, lOpts);
  el.addEventListener('click', (e) => {
    if (performance.now() - lastEndTs < 140) { e.stopPropagation(); e.preventDefault(); }
  }, clickOpts);
  return () => { batcher.cancel(); ac?.abort(); };
}

export { RADIO_DEFAULT_R2_BASE, fetchWithTimeout };
