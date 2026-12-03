/**
 * @file emoji-loader.js
 * @description 表情包多 CDN 镜像备源切换与 requestIdleCallback 空闲单并发懒缓存
 */

import { getHostWin } from './host-env.js';
import { uiState } from './state.js';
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
  const clean = String(origUrl || '').split('?')[0];
  const m = clean.match(/^https?:\/\/[^/]+\/gh\/([^/]+\/[^/@]+)@([^/]+)\/(.+)$/);
  if (!m) return [`${clean}?_r=${Date.now()}`];
  const [, repo, branch, relPath] = m;
  return [
    `${clean}?_r=${Date.now()}`,
    `https://fastly.jsdelivr.net/gh/${repo}@${branch}/${relPath}`,
    `https://cdn.jsdelivr.net/gh/${repo}@${branch}/${relPath}`,
    `https://gcore.jsdelivr.net/gh/${repo}@${branch}/${relPath}`,
    `https://raw.githubusercontent.com/${repo}/${branch}/${relPath}`,
  ];
}

const fxLazyCachePending = new Set();
export const fxLazyCacheQueue = [];
let fxLazyCacheTimer = null;
let fxLazyCacheRunning = false;

function fxScheduleIdle(fn) {
  const hw = getHostWin();
  const ric = hw?.requestIdleCallback || globalThis.requestIdleCallback;
  if (typeof ric === 'function') ric(fn, { timeout: 2500 });
  else setTimeout(fn, 180);
}

function fxPumpLazyEmojiCache() {
  if (fxLazyCacheRunning || fxLazyCacheQueue.length === 0 || uiState.disposed) return;
  fxLazyCacheRunning = true;
  fxScheduleIdle(async () => {
    const job = fxLazyCacheQueue.shift();
    if (!job) {
      fxLazyCacheRunning = false;
      return;
    }
    try {
      const cached = await fxGetCachedImage(job.origUrl);
      if (cached) {
        if (!fxBlobUrlMap.has(job.origUrl)) {
          fxBlobUrlMap.set(job.origUrl, fxDataUrlToBlobUrl(cached));
        }
      } else {
        const resp = await fetch(job.fetchUrl, { cache: 'force-cache' });
        if (resp.ok) {
          const dataUrl = await readBlobAsDataUrl(await resp.blob());
          await fxPutCachedDataUrl(job.origUrl, dataUrl);
          fxMemSet(job.origUrl, dataUrl);
          if (!fxBlobUrlMap.has(job.origUrl)) {
            fxBlobUrlMap.set(job.origUrl, fxDataUrlToBlobUrl(dataUrl));
          }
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
  if (!img) return;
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

export function fxEmojiImgErrorHandler(img) {
  if (!img) return;
  const orig = img.dataset.origSrc || img.getAttribute('src') || '';
  if (!orig) return;
  if (!img.dataset.origSrc) img.dataset.origSrc = orig;
  const retry = parseInt(img.dataset.fxRetry || '0', 10);
  const mirrors = fxBuildEmojiMirrorUrls(orig);
  if (retry < mirrors.length) {
    img.dataset.fxRetry = String(retry + 1);
    const nextUrl = mirrors[retry];
    const delay = 450 + retry * 450 + Math.floor(Math.random() * 250);
    setTimeout(() => {
      if (!img.isConnected) return;
      img.src = nextUrl;
    }, delay);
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
  img.src = `${orig.split('?')[0]}?_m=${Date.now()}`;
  return true;
}
