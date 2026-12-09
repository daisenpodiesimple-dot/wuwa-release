/**
 * @file emoji-loader.js
 * @description 表情包多 CDN 镜像备源切换与 requestIdleCallback 空闲单并发懒缓存
 */

import { getHostWin } from './host-env.js';
import { uiState } from './state.js';
import { buildJsDelivrMirrors, fetchBlob } from './services/http-cache.js';
import {
  fxBlobUrlMap,
  fxImgMemCache,
  fxMemSet,
  fxGetCachedImage,
  fxDataUrlToBlobUrl,
  readBlobAsDataUrl,
  fxPutCachedDataUrl,
} from './image-cache.js';

export function fxBuildEmojiMirrorUrls(origUrl) {
  return buildJsDelivrMirrors(origUrl);
}

const fxLazyCachePending = new Set();
export const fxLazyCacheQueue = [];
const fxEmojiRetryTimers = new Set();
let imageRetryPending = new WeakMap();
let imageSources = new WeakMap();
const imageSource = (img) => img.getAttribute?.('src') || img.src || '';

/** 同一 img 被复用为另一素材时，取消旧代次的重试并重置来源。 */
export function syncEmojiImageSource(img) {
  if (!img?.dataset) return null;
  const src = imageSource(img);
  let state = imageSources.get(img);
  if (!state) {
    state = { src, generation: 0 };
    imageSources.set(img, state);
    if (!img.dataset.origSrc) img.dataset.origSrc = src;
  } else if (state.src !== src) {
    const pending = imageRetryPending.get(img);
    if (pending) { clearTimeout(pending); fxEmojiRetryTimers.delete(pending); imageRetryPending.delete(img); }
    state.src = src;
    state.generation++;
    img.dataset.origSrc = src;
    img.dataset.fxRetry = '0';
    img.dataset.fxBroken = '0';
    img.classList.remove('fx-emoji-broken');
    img.style.display = '';
    img.dataset.avatarFallbackDone = '0';
    if (img.nextElementSibling?.dataset?.fxAvatarPlaceholder === '1') img.nextElementSibling.remove();
    if ('origTitle' in img.dataset) {
      img.title = img.dataset.origTitle || '';
      delete img.dataset.origTitle;
    }
  }
  return state;
}

function assignRetrySource(img, src) {
  const state = syncEmojiImageSource(img);
  img.src = src;
  if (state) state.src = imageSource(img);
}
let fxLazyCacheTimer = null;
let fxLazyCacheIdleId = null;
let fxLazyCacheRunning = false;

function fxScheduleIdle(fn) {
  const hw = getHostWin();
  const ric = hw?.requestIdleCallback || globalThis.requestIdleCallback;
  if (typeof ric === 'function') {
    fxLazyCacheIdleId = ric((deadline) => {
      fxLazyCacheIdleId = null;
      fn(deadline);
    }, { timeout: 2500 });
  } else {
    fxLazyCacheTimer = setTimeout(() => {
      fxLazyCacheTimer = null;
      fn();
    }, 180);
  }
}

function fxPumpLazyEmojiCache() {
  if (fxLazyCacheRunning || fxLazyCacheQueue.length === 0 || uiState.disposed) return;
  fxLazyCacheRunning = true;
  fxScheduleIdle(async () => {
    if (uiState.disposed) {
      fxLazyCacheRunning = false;
      return;
    }
    const job = fxLazyCacheQueue.shift();
    if (!job) {
      fxLazyCacheRunning = false;
      return;
    }
    try {
      const cached = await fxGetCachedImage(job.origUrl);
      if (uiState.disposed) return;
      if (cached) {
        if (!fxBlobUrlMap.has(job.origUrl)) {
          fxBlobUrlMap.set(job.origUrl, fxDataUrlToBlobUrl(cached));
        }
      } else {
        const blob = await fetchBlob(job.fetchUrl, {
          timeoutMs: 12000,
          cache: 'force-cache',
          mirrors: buildJsDelivrMirrors(job.origUrl),
        });
        if (uiState.disposed) return;
        const dataUrl = await readBlobAsDataUrl(blob);
        if (uiState.disposed) return;
        await fxPutCachedDataUrl(job.origUrl, dataUrl);
        if (uiState.disposed) return;
        fxMemSet(job.origUrl, dataUrl);
        if (!fxBlobUrlMap.has(job.origUrl)) {
          fxBlobUrlMap.set(job.origUrl, fxDataUrlToBlobUrl(dataUrl));
        }
      }
    } catch {
      // ignore
    } finally {
      fxLazyCacheRunning = false;
      if (fxLazyCacheQueue.length > 0 && !uiState.disposed) {
        fxLazyCacheTimer = setTimeout(() => {
          fxLazyCacheTimer = null;
          fxPumpLazyEmojiCache();
        }, 120);
      }
    }
  });
}

export function fxQueueLazyEmojiCache(origUrl, fetchUrl) {
  if (!origUrl || !/^https?:\/\//i.test(origUrl)) return;
  if (fxBlobUrlMap.has(origUrl) || fxLazyCachePending.has(origUrl)) return;
  fxLazyCachePending.add(origUrl);
  fxLazyCacheQueue.push({ origUrl, fetchUrl: fetchUrl || origUrl });
  if (!fxLazyCacheTimer && !fxLazyCacheRunning) {
    fxLazyCacheTimer = setTimeout(() => {
      fxLazyCacheTimer = null;
      fxPumpLazyEmojiCache();
    }, 900);
  }
}

export function fxResolveEmojiRenderSrc(origUrl) {
  if (!origUrl) return '';
  if (fxBlobUrlMap.has(origUrl)) return fxBlobUrlMap.get(origUrl);
  if (fxImgMemCache.has(origUrl)) {
    const b = fxDataUrlToBlobUrl(fxImgMemCache.get(origUrl));
    fxBlobUrlMap.set(origUrl, b);
    return b;
  }
  return origUrl;
}

export function fxEmojiImgLoadHandler(img) {
  if (!img || img.complete === false || img.naturalWidth === 0) return;
  syncEmojiImageSource(img);
  const pending = imageRetryPending.get(img);
  if (pending) { clearTimeout(pending); fxEmojiRetryTimers.delete(pending); imageRetryPending.delete(img); }
  img.dataset.fxBroken = '0';
  img.classList.remove('fx-emoji-broken');
  if ('origTitle' in img.dataset) {
    if (img.dataset.origTitle) img.title = img.dataset.origTitle;
    else img.removeAttribute('title');
    delete img.dataset.origTitle;
  }
  const orig = img.dataset.origSrc;
  if (orig && img.src && /^https?:\/\//i.test(img.src)) {
    fxQueueLazyEmojiCache(orig, img.src);
  }
}

export function fxEmojiImgErrorHandler(img, reason = 'error') {
  if (!img) return;
  const state = syncEmojiImageSource(img);
  if (reason !== 'timeout' && (img.complete === false || img.naturalWidth > 0)) return;
  if (imageRetryPending.has(img)) return;
  const orig = img.dataset.origSrc || img.getAttribute('src') || '';
  if (!orig) return;
  if (!img.dataset.origSrc) img.dataset.origSrc = orig;
  const retry = parseInt(img.dataset.fxRetry || '0', 10);
  const mirrors = fxBuildEmojiMirrorUrls(orig);
  if (retry < mirrors.length) {
    img.dataset.fxRetry = String(retry + 1);
    const nextUrl = mirrors[retry];
    const delay = 450 + retry * 450 + Math.floor(Math.random() * 250);
    const generation = state?.generation;
    const expectedSource = state?.src;
    const timerId = setTimeout(() => {
      fxEmojiRetryTimers.delete(timerId);
      if (imageRetryPending.get(img) !== timerId) return;
      imageRetryPending.delete(img);
      if (uiState.disposed || !img.isConnected || state?.generation !== generation || imageSource(img) !== expectedSource) return;
      assignRetrySource(img, nextUrl);
    }, delay);
    fxEmojiRetryTimers.add(timerId);
    imageRetryPending.set(img, timerId);
  } else {
    img.dataset.fxBroken = '1';
    img.classList.add('fx-emoji-broken');
    if (!img.dataset.origTitle) img.dataset.origTitle = img.title || '';
    img.title = (img.dataset.origTitle ? img.dataset.origTitle + ' - ' : '') + '加载失败，点击重新加载';
  }
}

export function fxEmojiManualRetry(img) {
  if (!img || img.dataset.fxBroken !== '1') return false;
  const orig = img.dataset.origSrc || '';
  if (!orig) return false;
  img.dataset.fxRetry = '0';
  img.dataset.fxBroken = '0';
  img.classList.remove('fx-emoji-broken');
  if ('origTitle' in img.dataset) {
    if (img.dataset.origTitle) img.title = img.dataset.origTitle;
    else img.removeAttribute('title');
    delete img.dataset.origTitle;
  }
  img.style.display = '';
  img.dataset.avatarFallbackDone = '0';
  if (img.nextElementSibling?.dataset?.fxAvatarPlaceholder === '1') img.nextElementSibling.remove();
  assignRetrySource(img, orig);
  return true;
}

/**
 * 卸载清理表情懒缓存定时器与排队状态（供脚本 teardown 调用）
 */
export function disposeEmojiLoader() {
  if (fxLazyCacheTimer) {
    clearTimeout(fxLazyCacheTimer);
    fxLazyCacheTimer = null;
  }
  if (fxLazyCacheIdleId !== null) {
    const hw = getHostWin();
    const cic = hw?.cancelIdleCallback || globalThis.cancelIdleCallback;
    if (typeof cic === 'function') {
      try { cic(fxLazyCacheIdleId); } catch { /* ignore */ }
    }
    fxLazyCacheIdleId = null;
  }
  for (const timerId of fxEmojiRetryTimers) {
    clearTimeout(timerId);
  }
  fxEmojiRetryTimers.clear();
  imageRetryPending = new WeakMap();
  imageSources = new WeakMap();
  fxLazyCacheQueue.length = 0;
  fxLazyCachePending.clear();
  fxLazyCacheRunning = false;
}
