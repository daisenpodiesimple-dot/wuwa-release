/**
 * @file image-cache.js
 * @description 飞讯头像与表情包 IndexedDB 缓存、Blob URL 映射与表情名称归一化
 */

import { FEIXUN_DB, FX_YY_NEW_AVATAR } from '../data/feixun-db.js';
import { TERMINAL_ICONS } from '../data/terminal-icons.js';
import { validateImageBlob, validateImageSource } from '../../../shared/utils/image-validation.js';
import { getHostWin } from './host-env.js';
import { uiState, uiHooks } from './state.js';
import { openIdbStore, TERMINAL_IDB_STORES } from './services/idb-kit.js';
import {
  buildJsDelivrMirrors,
  createManagedBlobUrlPool,
  fetchBlob,
} from './services/http-cache.js';

export const FX_IMG_DB_NAME = TERMINAL_IDB_STORES.FEIXUN_IMAGES.dbName;
export const FX_IMG_STORE = TERMINAL_IDB_STORES.FEIXUN_IMAGES.storeName;
const FX_IMG_MEM_LIMIT = 128;
const FX_PRELOAD_CONCURRENCY = 5;
const FX_PRELOAD_RETRY_MS = 30_000;
let preloadRetryAt = 0;

const fxImgStore = openIdbStore(TERMINAL_IDB_STORES.FEIXUN_IMAGES);
const fxBlobPool = createManagedBlobUrlPool();

let fxImgCacheReady = false;
let fxImgPreloading = null;
let fxImgPreloadTail = Promise.resolve();
let cacheGeneration = 0;
const activeImageDownloads = new Set();
let normEmojiKeyMap = null;

export const fxImgMemCache = new Map();
export const fxBlobUrlMap = fxBlobPool.map;
export const fxOrigAvatarUrls = {};
export const fxOrigEmojiUrls = {};
export let fxAllImageUrls = [];

/** 图片缓存运行代次；清缓存与卸载后使旧网络请求失效。 */
export function getImageCacheGeneration() {
  return cacheGeneration;
}

export function fxInvalidateEmojiKeyIndex() {
  normEmojiKeyMap = null;
}

export function fxMemSet(url, val) {
  const storeVal = isBlob(val)
    ? (fxBlobPool.get(url) || fxBlobPool.create(url, val) || '')
    : val;
  if (typeof storeVal !== 'string' || !storeVal) return;
  if (fxImgMemCache.has(url)) fxImgMemCache.delete(url);
  fxImgMemCache.set(url, storeVal);
  while (fxImgMemCache.size > FX_IMG_MEM_LIMIT) {
    const oldestKey = fxImgMemCache.keys().next().value;
    if (oldestKey === undefined) break;
    fxImgMemCache.delete(oldestKey);
  }
}

export function snapshotOrigUrls() {
  Object.entries(FEIXUN_DB.characters).forEach(([k, v]) => {
    if (v && v.avatar) fxOrigAvatarUrls[k] = v.avatar;
  });
  Object.entries(FEIXUN_DB.emojis).forEach(([k, v]) => {
    if (v) fxOrigEmojiUrls[k] = v;
  });
  fxAllImageUrls = [
    ...new Set([
      ...Object.values(fxOrigAvatarUrls),
      FX_YY_NEW_AVATAR,
      ...TERMINAL_ICONS.map((item) => item.url),
    ]),
  ];
  fxInvalidateEmojiKeyIndex();
}
snapshotOrigUrls();

export function openFxImgDB() {
  return fxImgStore.open();
}

// 父窗口 fetch / IndexedDB 返回的 Blob 不属于脚本 iframe 的构造器。
function isBlob(value) {
  const hostBlob = getHostWin()?.Blob;
  return (typeof Blob !== 'undefined' && value instanceof Blob) ||
    (typeof hostBlob === 'function' && value instanceof hostBlob);
}

async function dataUrlToBlob(dataUrl) {
  if (!dataUrl || typeof dataUrl !== 'string' || !dataUrl.startsWith('data:')) return null;
  const hw = getHostWin();
  const fetchFn = typeof hw?.fetch === 'function' ? hw.fetch.bind(hw) : typeof fetch === 'function' ? fetch : null;
  if (fetchFn) {
    try {
      const res = await fetchFn(dataUrl);
      if (res?.ok && typeof res.blob === 'function') {
        const blob = await res.blob();
        if (isBlob(blob) && blob.size > 0) return blob;
      }
    } catch { /* fallback below when fetch is mocked in tests */ }
  }
  const m = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(dataUrl);
  if (!m || typeof Blob === 'undefined') return null;
  const mime = m[1] || 'image/png';
  if (m[2] && typeof Buffer !== 'undefined') return new Blob([Buffer.from(m[3], 'base64')], { type: mime });
  if (!m[2]) {
    try { return new Blob([decodeURIComponent(m[3])], { type: mime }); } catch { return null; }
  }
  return null;
}

function storeBlobInCache(url, blob, gen = cacheGeneration) {
  if (gen !== cacheGeneration || !blob) return '';
  const blobUrl = fxBlobPool.create(url, blob) || '';
  if (blobUrl) fxMemSet(url, blobUrl);
  return blobUrl;
}

async function resolveBlobCacheUrl(url, blob, gen = cacheGeneration) {
  const blobUrl = storeBlobInCache(url, blob, gen);
  if (blobUrl || gen !== cacheGeneration || !blob) return blobUrl;
  const dataUrl = await readBlobAsDataUrl(blob).catch(() => '');
  if (gen === cacheGeneration && dataUrl) fxMemSet(url, dataUrl);
  return gen === cacheGeneration ? dataUrl : '';
}

async function readCachedImage(url) {
  const gen = cacheGeneration;
  try {
    if (fxBlobPool.has(url)) return fxBlobPool.get(url);
    if (fxImgMemCache.has(url)) {
      const mem = fxImgMemCache.get(url);
      if (typeof mem === 'string' && mem) return mem;
      if (isBlob(mem)) return (await resolveBlobCacheUrl(url, mem, gen)) || null;
      fxImgMemCache.delete(url);
    }
    const v = await fxImgStore.get(url);
    if (gen !== cacheGeneration || !v) return null;
    if (isBlob(v)) return (await resolveBlobCacheUrl(url, v, gen)) || null;
    if (typeof v === 'string') {
      if (v.startsWith('data:')) {
        const blob = await dataUrlToBlob(v);
        if (gen !== cacheGeneration) return null;
        if (blob && storeBlobInCache(url, blob, gen)) return fxBlobPool.get(url);
      }
      fxMemSet(url, v);
      return v;
    }
    return null;
  } catch { return null; }
}

export async function fxGetCachedImage(url) {
  const gen = cacheGeneration;
  const source = await readCachedImage(url);
  if (!source || gen !== cacheGeneration) return null;
  if (await validateImageSource(source)) return gen === cacheGeneration ? source : null;
  if (gen === cacheGeneration) await fxDeleteCachedImage(url);
  return null;
}

export function readBlobAsDataUrl(blob) {
  if (typeof FileReader === 'undefined' && typeof Buffer !== 'undefined' && typeof blob?.arrayBuffer === 'function') {
    return blob.arrayBuffer().then((ab) => `data:${blob.type || 'application/octet-stream'};base64,${Buffer.from(ab).toString('base64')}`);
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener('load', () => resolve(String(reader.result || '')));
    reader.addEventListener('error', () => reject(reader.error));
    reader.readAsDataURL(blob);
  });
}

export async function fxPutCachedDataUrl(url, dataUrlOrBlob, gen = cacheGeneration) {
  if (gen !== cacheGeneration) return;
  let storeVal = dataUrlOrBlob;
  if (typeof dataUrlOrBlob === 'string' && dataUrlOrBlob.startsWith('data:')) {
    const blob = await dataUrlToBlob(dataUrlOrBlob);
    if (blob) storeVal = blob;
  }
  if (gen !== cacheGeneration) return;
  await fxImgStore.put(url, storeVal);
  if (gen !== cacheGeneration) return;
  if (isBlob(storeVal)) {
    if (!storeBlobInCache(url, storeVal, gen)) {
      if (typeof dataUrlOrBlob === 'string') fxMemSet(url, dataUrlOrBlob);
      else await resolveBlobCacheUrl(url, storeVal, gen);
    }
  } else fxMemSet(url, storeVal);
}

export function fxDataUrlToBlobUrl(input) {
  try {
    if (!input) return input;
    if (typeof input === 'string' && input.startsWith('blob:')) return input;
    if (isBlob(input)) {
      const hw = getHostWin();
      const api = typeof hw?.URL?.createObjectURL === 'function' ? hw.URL
        : typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' ? URL : null;
      return api?.createObjectURL(input) || '';
    }
    return input;
  } catch { return input; }
}

function applyCachedBlobUrl(url, val) {
  const existing = fxBlobPool.get(url);
  if (existing && existing.startsWith('blob:')) return existing;
  if (isBlob(val)) return fxBlobPool.create(url, val) || url;
  if (typeof val === 'string' && val.startsWith('blob:')) return fxBlobPool.track(url, val);
  return val;
}

export async function fxFetchAndCacheImage(url) {
  const gen = cacheGeneration;
  const existing = fxBlobPool.get(url);
  if (existing && existing.startsWith('blob:')) return existing;
  const cached = await fxGetCachedImage(url);
  if (gen !== cacheGeneration) return url;
  if (cached) return applyCachedBlobUrl(url, cached) || url;
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  if (controller) activeImageDownloads.add(controller);
  try {
    const blob = await fetchBlob(url, {
      signal: controller?.signal,
      timeoutMs: 12000, totalTimeoutMs: 30000, preferAssetRouting: true,
      cache: 'default', mirrors: buildJsDelivrMirrors(url),
      validateBlob: async (value, signal) => {
        if (!(await validateImageBlob(value, { signal }))) throw new Error('image_decode');
      },
    });
    if (gen !== cacheGeneration || !blob) return url;
    await fxImgStore.put(url, blob);
    return (await resolveBlobCacheUrl(url, blob, gen)) || url;
  } catch {
    return url;
  } finally { activeImageDownloads.delete(controller); }
}

function restoreOrigDbUrls() {
  for (const [k, url] of Object.entries(fxOrigAvatarUrls)) {
    if (FEIXUN_DB.characters[k]) FEIXUN_DB.characters[k].avatar = url;
  }
  for (const [k, url] of Object.entries(fxOrigEmojiUrls)) FEIXUN_DB.emojis[k] = url;
}

export function fxApplyCacheToDB() {
  let changed = false;
  const resolve = (u) => fxBlobPool.get(u) || applyCachedBlobUrl(u, fxImgMemCache.get(u));
  for (const [k, url] of Object.entries(fxOrigAvatarUrls)) {
    const r = resolve(url);
    if (r && r !== url && FEIXUN_DB.characters[k] && FEIXUN_DB.characters[k].avatar !== r) { FEIXUN_DB.characters[k].avatar = r; changed = true; }
  }
  for (const [k, url] of Object.entries(fxOrigEmojiUrls)) {
    const r = resolve(url);
    if (r && r !== url && FEIXUN_DB.emojis[k] !== r) { FEIXUN_DB.emojis[k] = r; changed = true; }
  }
  return changed;
}

async function runPool(items, concurrency, worker) {
  if (!items.length) return;
  let idx = 0;
  const count = Math.min(concurrency, items.length);
  await Promise.all(Array.from({ length: count }, async () => {
    while (idx < items.length) await worker(items[idx++]);
  }));
}

async function fxBatchReadKeys() {
  try {
    const keySet = new Set(await fxImgStore.getAllKeys());
    const hits = [];
    const missed = [];
    for (const u of fxAllImageUrls) (keySet.has(u) ? hits : missed).push(u);
    return { hits, missed };
  } catch {
    return { hits: [], missed: [...fxAllImageUrls] };
  }
}

async function hydrateHitImages(hits, gen) {
  const invalid = [];
  await runPool(hits, FX_PRELOAD_CONCURRENCY, async (url) => {
    if (gen !== cacheGeneration) return;
    const cached = await fxGetCachedImage(url);
    if (gen !== cacheGeneration) return;
    if (cached) applyCachedBlobUrl(url, cached);
    else invalid.push(url);
  });
  return invalid;
}

async function fxCacheAllImages(onProgress, preBatch, priorityUrls) {
  const gen = cacheGeneration;
  const db = await fxImgStore.open();
  if (gen !== cacheGeneration) return;
  if (!db) {
    console.warn('[终端] 图片缓存DB初始化失败');
    fxApplyCacheToDB();
    fxImgCacheReady = true;
    return;
  }
  const { hits, missed } = preBatch || (await fxBatchReadKeys());
  const invalidHits = await hydrateHitImages(hits, gen);
  if (gen !== cacheGeneration) return;
  const missing = new Set([...missed, ...invalidHits]);
  const pending = [...new Set([...priorityUrls.filter(url => missing.has(url)), ...missing])];
  // 多个资源耗尽所有镜像仍失败时，停止分派后台任务。单图请求和手动刷新仍然可用。
  let done = 0, failures = 0, paused = false;
  await runPool(pending, FX_PRELOAD_CONCURRENCY, async (url) => {
    if (gen !== cacheGeneration || paused) return;
    const result = await fxFetchAndCacheImage(url);
    if (gen !== cacheGeneration) return;
    failures = result === url ? failures + 1 : 0;
    if (failures >= FX_PRELOAD_CONCURRENCY) paused = true;
    done++;
    onProgress?.(done, pending.length);
  });
  if (gen !== cacheGeneration) return;
  fxApplyCacheToDB();
  fxImgCacheReady = !paused;
  preloadRetryAt = paused ? Date.now() + FX_PRELOAD_RETRY_MS : 0;
}

/** 仅移除一个失效素材的内存、Blob 与持久缓存，保留其他图片。 */
export async function fxDeleteCachedImage(url) {
  fxImgMemCache.delete(url);
  fxBlobPool.revoke(url);
  try { await fxImgStore.delete(url); } catch { /* ignore unavailable IDB */ }
}

export async function fxClearImageCache() {
  cacheGeneration++;
  preloadRetryAt = 0;
  for (const controller of activeImageDownloads) controller.abort();
  activeImageDownloads.clear();
  try { await fxImgStore.clear(); } catch { /* ignore */ }
  fxImgMemCache.clear();
  fxBlobPool.revokeAll();
  fxImgCacheReady = false;
  restoreOrigDbUrls();
}

export function disposeImageCache() {
  cacheGeneration++;
  preloadRetryAt = 0;
  for (const controller of activeImageDownloads) controller.abort();
  activeImageDownloads.clear();
  fxBlobPool.revokeAll();
  fxImgMemCache.clear();
  fxImgCacheReady = false;
  fxImgPreloading = null;
  restoreOrigDbUrls();
  void fxImgStore.close().catch(() => {});
}

export function fxPreloadImages(force = false, priorityUrls = []) {
  if (fxImgPreloading && !force) return fxImgPreloading;
  const run = (async () => {
    await fxImgPreloadTail.catch(() => {});
    if (!force && (fxImgCacheReady || Date.now() < preloadRetryAt)) {
      const changed = fxApplyCacheToDB();
      if (changed && !uiState.currentChatChar) uiHooks.applyLiveAvatarSrc?.();
      return;
    }
    const batch = await fxBatchReadKeys();
    const hasProgress = Boolean(batch.missed.length > 0 && uiHooks.hasImgProgressUI?.());
    if (hasProgress) {
      uiHooks.setImgProgressState?.({ visible: true, done: 0, total: batch.missed.length, label: '正在下载图片资源' });
    }
    try {
      await fxCacheAllImages(
        hasProgress ? (done, total) => uiHooks.setImgProgressState?.({ visible: true, done, total }) : null,
        batch, priorityUrls
      );
      if (!uiState.currentChatChar) uiHooks.applyLiveAvatarSrc?.();
    } catch (e) {
      console.warn('[终端] 图片预加载出错', e);
    } finally {
      if (hasProgress) uiHooks.setImgProgressState?.({ visible: false });
    }
  })();
  fxImgPreloading = run;
  fxImgPreloadTail = run.catch(() => {});
  run.catch(() => {}).finally(() => {
    if (fxImgPreloading === run) fxImgPreloading = null;
  });
  return run;
}

const EMOJI_NORM_MAP = {
  'ㄒㄧㄠˇ': '小', 'ㄧㄡˋ': '幼', '，': ', ', '？': '? ', '！': '! ', '：': ': ',
  '；': '; ', '（': '(', '）': ')', '、': ', ', '“': '"', '”': '"',
  '‘': "'", '’': "'", '…': '...', '—': '-', '～': '~',
};

export function fxNormalizeEmojiName(s) {
  return String(s || '')
    .replace(/ㄒㄧㄠˇ|ㄧㄡˋ|[，？！：；（）、“”‘’…—～]/g, (ch) => EMOJI_NORM_MAP[ch])
    .replace(/\s+/g, ' ')
    .trim();
}

let normEmojiKeyCount = -1;
function rebuildNormEmojiKeyMap() {
  const keys = Object.keys(FEIXUN_DB.emojis);
  normEmojiKeyMap = new Map();
  for (const k of keys) {
    const nk = fxNormalizeEmojiName(k);
    if (!normEmojiKeyMap.has(nk)) normEmojiKeyMap.set(nk, k);
  }
  normEmojiKeyCount = keys.length;
  return normEmojiKeyMap;
}

export function fxMatchEmojiKey(rawName) {
  if (!rawName) return null;
  if (Object.prototype.hasOwnProperty.call(FEIXUN_DB.emojis, rawName)) return rawName;
  const norm = fxNormalizeEmojiName(rawName);
  if (Object.prototype.hasOwnProperty.call(FEIXUN_DB.emojis, norm)) return norm;
  if (!normEmojiKeyMap) rebuildNormEmojiKeyMap();
  let hit = normEmojiKeyMap.get(norm);
  if (!hit && Object.keys(FEIXUN_DB.emojis).length !== normEmojiKeyCount) {
    hit = rebuildNormEmojiKeyMap().get(norm);
  }
  return hit && Object.prototype.hasOwnProperty.call(FEIXUN_DB.emojis, hit) ? hit : null;
}
