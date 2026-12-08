/**
 * @file radio-utils.js
 * @description 先约电台资源路径解析、离屏预模糊背景、主色调、时间格式化与触控手势工具
 */

import {
  RADIO_ALBUM_ACCENTS,
  RADIO_BLURRED_BGS,
  RADIO_DEFAULT_R2_BASE,
} from '../data/radio-curated-catalog.js';
import { escHtml } from '../../../shared/utils/dom.js';
import { getHostWin, getHostDoc, safeLocalStorage } from './host-env.js';
import { fetchWithTimeout } from './services/http-cache.js';
import { getRadioConfig, getEffectiveRadioBaseUrl, normalizeRadioBaseUrl } from './radio-config.js';

const FAV_KEY = 'wuwa_am_favorites_v1';
const RECENT_KEY = 'wuwa_am_recent_v1';
const FALLBACK_ACCENT = [250, 45, 72];
const MAX_BLUR_CACHE = 40;
const blurredBgCache = new Map();
const inflightBlurMap = new Map();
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
}

function isFlatRemoteBase(base) {
  return Boolean(
    base &&
      (base.includes('wuwaimages.dpdns.org') || /\/radio\/?$/i.test(base) || /\/r2_dist\/?$/i.test(base))
  );
}

export function resolveAssetUrl(relPath, baseUrl) {
  if (!relPath) return '';
  const str = String(relPath).trim();
  if (!str) return '';
  if (/^(https?:|blob:|data:)/i.test(str)) return str;
  let clean = str.replace(/^\.?\/+/, '');
  const cfg = getRadioConfig();
  const base = baseUrl !== undefined ? normalizeRadioBaseUrl(baseUrl) : getEffectiveRadioBaseUrl(cfg);
  if (!base) return clean;
  const useFlat = isFlatRemoteBase(base) || (baseUrl === undefined && cfg.mediaSource === 'r2');
  if (useFlat && clean.startsWith('assets/')) clean = clean.slice('assets/'.length);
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
  if (failedUrl === withAssets) return withoutAssets;
  if (failedUrl === withoutAssets) return withAssets;
  return '';
}

export function isSameOriginUrl(url) {
  if (!url) return false;
  const hw = getHostWin();
  const loc = hw?.location || (typeof location !== 'undefined' ? location : null);
  if (!loc || loc.protocol === 'file:') return false;
  try {
    return new URL(url, loc.href).origin === loc.origin;
  } catch {
    return false;
  }
}

function resolveDynamicBlurredBg(id) {
  if (!id) return '';
  const meta = dynamicCoverMeta.get(String(id));
  if (!meta) return '';
  if (meta.blurredDataUrl) return meta.blurredDataUrl;
  if (meta.blurredCover) return resolveAssetUrl(meta.blurredCover);
  return '';
}

export function getAlbumAccent(albumId) {
  const embedded = albumId && RADIO_ALBUM_ACCENTS?.[albumId];
  if (Array.isArray(embedded) && embedded.length >= 3) return embedded.slice(0, 3);
  const dynamic = albumId && dynamicCoverMeta.get(String(albumId))?.accent;
  return Array.isArray(dynamic) && dynamic.length >= 3 ? dynamic.slice(0, 3) : FALLBACK_ACCENT.slice();
}

export function getSyncBlurredBg(albumId, coverUrl) {
  if (albumId && typeof RADIO_BLURRED_BGS?.[albumId] === 'string' && RADIO_BLURRED_BGS[albumId]) {
    return RADIO_BLURRED_BGS[albumId];
  }
  const dyn = resolveDynamicBlurredBg(albumId);
  if (dyn) return dyn;
  return coverUrl ? blurredBgCache.get(resolveAssetUrl(coverUrl)) || '' : '';
}

function setBlurCache(key, dataUrl) {
  if (blurredBgCache.has(key)) blurredBgCache.delete(key);
  else if (blurredBgCache.size >= MAX_BLUR_CACHE) {
    const oldest = blurredBgCache.keys().next().value;
    if (oldest !== undefined) blurredBgCache.delete(oldest);
  }
  blurredBgCache.set(key, dataUrl);
}

function renderOffscreenBlurredCanvas(img) {
  const doc = getHostDoc();
  if (!doc || typeof doc.createElement !== 'function') return '';
  const size = 64;
  const canvas = doc.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  if ('filter' in ctx) {
    ctx.filter = 'blur(9px) saturate(155%) brightness(0.74)';
    ctx.drawImage(img, -14, -14, size + 28, size + 28);
  } else {
    const tiny = doc.createElement('canvas');
    tiny.width = 16;
    tiny.height = 16;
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

export function getBlurredBg(albumId, coverUrl, onReady) {
  const notify = (val) => { if (typeof onReady === 'function') onReady(val); return val; };
  if (albumId && typeof RADIO_BLURRED_BGS?.[albumId] === 'string' && RADIO_BLURRED_BGS[albumId]) {
    return Promise.resolve(notify(RADIO_BLURRED_BGS[albumId]));
  }
  const dyn = resolveDynamicBlurredBg(albumId);
  if (dyn) {
    return Promise.resolve(notify(dyn));
  }
  const resolved = resolveAssetUrl(coverUrl);
  if (!resolved) return Promise.resolve(notify(''));
  if (blurredBgCache.has(resolved)) {
    const hit = blurredBgCache.get(resolved);
    setBlurCache(resolved, hit);
    return Promise.resolve(notify(hit));
  }
  const hw = getHostWin();
  if (hw?.location?.protocol === 'file:') return Promise.resolve(notify(''));

  let promise = inflightBlurMap.get(resolved);
  if (!promise) {
    promise = new Promise((resolve) => {
      const ImgCtor = hw?.Image || (typeof Image !== 'undefined' ? Image : null);
      if (!ImgCtor) { resolve(''); return; }
      const img = new ImgCtor();
      img.crossOrigin = 'anonymous';
      img.addEventListener('load', () => {
        try {
          const dataUrl = renderOffscreenBlurredCanvas(img);
          if (dataUrl) setBlurCache(resolved, dataUrl);
          resolve(dataUrl);
        } catch { resolve(''); }
      });
      img.addEventListener('error', () => resolve(''));
      img.src = resolved;
    }).finally(() => inflightBlurMap.delete(resolved));
    inflightBlurMap.set(resolved, promise);
  }
  return promise.then(notify);
}

export function formatTime(sec) {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

export function formatRemaining(current, duration) {
  if (!Number.isFinite(duration) || duration <= 0) return '-0:00';
  return `-${formatTime(Math.max(0, duration - (current || 0)))}`;
}

export function escapeHtml(str) {
  return escHtml(str);
}

function readJsonLs(key, fallback) {
  try {
    const raw = safeLocalStorage()?.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch { return fallback; }
}

function writeJsonLs(key, val) {
  try { safeLocalStorage()?.setItem(key, JSON.stringify(val)); } catch { /* ignore */ }
}

export function loadFavorites() {
  const arr = readJsonLs(FAV_KEY, []);
  return new Set(Array.isArray(arr) ? arr : []);
}

export function saveFavorites(favSet) {
  writeJsonLs(FAV_KEY, Array.from(favSet || []));
}

export function loadRecents() {
  const arr = readJsonLs(RECENT_KEY, []);
  return Array.isArray(arr) ? arr : [];
}

export function pushRecent(trackId) {
  const list = loadRecents().filter((id) => id !== trackId);
  if (trackId) list.unshift(trackId);
  const trimmed = list.slice(0, 24);
  writeJsonLs(RECENT_KEY, trimmed);
  return trimmed;
}

export function bindScrubber(trackEl, opts = {}) {
  if (!trackEl) return () => {};
  const ac = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const signal = opts.signal || ac?.signal;
  const lOpts = signal ? { signal } : undefined;
  let activeId = null;
  let scrubbing = false;
  let lastRatio = 0;
  let lastSeekTs = 0;
  const ratioOf = (x) => {
    const r = trackEl.getBoundingClientRect();
    return r.width ? Math.max(0, Math.min(1, (x - r.left) / r.width)) : 0;
  };

  trackEl.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.stopPropagation();
    activeId = e.pointerId;
    scrubbing = true;
    try { trackEl.setPointerCapture?.(e.pointerId); } catch { /* ignore */ }
    trackEl.classList.add('is-scrubbing');
    lastRatio = ratioOf(e.clientX);
    const dur = opts.getDuration?.() || 0;
    opts.onStart?.();
    opts.onPreview?.(lastRatio, lastRatio * dur);
  }, lOpts);

  trackEl.addEventListener('pointermove', (e) => {
    if (!scrubbing || e.pointerId !== activeId) return;
    e.stopPropagation();
    lastRatio = ratioOf(e.clientX);
    const dur = opts.getDuration?.() || 0;
    opts.onPreview?.(lastRatio, lastRatio * dur);
    const now = performance.now();
    if (dur > 0 && now - lastSeekTs > 95) { lastSeekTs = now; opts.onSeek?.(lastRatio, true); }
  }, lOpts);

  const finish = (e) => {
    if (!scrubbing || e.pointerId !== activeId) return;
    e.stopPropagation();
    if (e.type !== 'pointercancel') opts.onSeek?.(ratioOf(e.clientX), false);
    scrubbing = false;
    activeId = null;
    trackEl.classList.remove('is-scrubbing');
    try { trackEl.releasePointerCapture?.(e.pointerId); } catch { /* ignore */ }
    opts.onEnd?.();
  };
  trackEl.addEventListener('pointerup', finish, lOpts);
  trackEl.addEventListener('pointercancel', finish, lOpts);
  trackEl.addEventListener('click', (e) => e.stopPropagation(), lOpts);
  return () => ac?.abort();
}

export function bindHorizontalSwipe(el, opts = {}) {
  if (!el) return () => {};
  const ac = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const signal = opts.signal || ac?.signal;
  const lOpts = signal ? { signal } : undefined;
  const clickOpts = signal ? { capture: true, signal } : true;
  let pointerId = null;
  let startX = 0;
  let startY = 0;
  let startTime = 0;
  let swiping = false;
  let lastEndTs = 0;
  const readScale = () => Number(opts.getScale?.()) || 1;

  el.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (opts.canStart && !opts.canStart(e)) return;
    pointerId = e.pointerId;
    startX = e.clientX;
    startY = e.clientY;
    startTime = performance.now();
    swiping = false;
  }, lOpts);

  el.addEventListener('pointermove', (e) => {
    if (pointerId === null || e.pointerId !== pointerId) return;
    const scale = readScale();
    const dx = (e.clientX - startX) / scale;
    const dy = (e.clientY - startY) / scale;
    if (!swiping) {
      if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) { pointerId = null; return; }
      if (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy) * 1.15) {
        swiping = true;
        try { el.setPointerCapture?.(e.pointerId); } catch { /* ignore */ }
        el.classList.add('is-swiping');
      }
    }
    if (swiping) opts.onDrag?.(dx);
  }, lOpts);

  const finish = (e) => {
    if (pointerId === null || e.pointerId !== pointerId) return;
    const wasSwiping = swiping;
    const scale = readScale();
    const dx = wasSwiping ? (e.clientX - startX) / scale : 0;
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
  return () => ac?.abort();
}

export { RADIO_DEFAULT_R2_BASE, fetchWithTimeout };
