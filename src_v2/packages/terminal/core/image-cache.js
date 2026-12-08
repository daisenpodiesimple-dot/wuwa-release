/**
 * @file image-cache.js
 * @description 飞讯头像与表情包 IndexedDB 缓存、Blob URL 映射与表情名称归一化
 */

import { FEIXUN_DB, FX_YY_NEW_AVATAR } from '../data/feixun-db.js';
import { TERMINAL_ICONS } from '../data/terminal-icons.js';
import { uiState, uiHooks } from './state.js';
import { openIdbStore, TERMINAL_IDB_STORES } from './services/idb-kit.js';
import {
  buildJsDelivrMirrors,
  createManagedBlobUrlPool,
  fetchBlob,
} from './services/http-cache.js';

export const FX_IMG_DB_NAME = TERMINAL_IDB_STORES.FEIXUN_IMAGES.dbName;
export const FX_IMG_STORE = TERMINAL_IDB_STORES.FEIXUN_IMAGES.storeName;
const FX_IMG_MEM_LIMIT = 30;

const fxImgStore = openIdbStore(TERMINAL_IDB_STORES.FEIXUN_IMAGES);
const fxBlobPool = createManagedBlobUrlPool();

let fxImgCacheReady = false;
let fxImgPreloading = null;
let fxImgPreloadTail = Promise.resolve();

export const fxImgMemCache = new Map();
export const fxBlobUrlMap = fxBlobPool.map;
export const fxOrigAvatarUrls = {};
export const fxOrigEmojiUrls = {};
export let fxAllImageUrls = [];

export function fxMemSet(url, val) {
  fxImgMemCache.set(url, val);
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
}
snapshotOrigUrls();

export function openFxImgDB() {
  return fxImgStore.open();
}

export async function fxGetCachedImage(url) {
  try {
    if (fxImgMemCache.has(url)) return fxImgMemCache.get(url);
    const v = await fxImgStore.get(url);
    if (typeof v === 'string') {
      fxMemSet(url, v);
      return v;
    }
    return null;
  } catch {
    return null;
  }
}

export function readBlobAsDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener('load', () => resolve(String(reader.result || '')));
    reader.addEventListener('error', () => reject(reader.error));
    reader.readAsDataURL(blob);
  });
}

export async function fxPutCachedDataUrl(url, dataUrl) {
  await fxImgStore.put(url, dataUrl);
}

export async function fxFetchAndCacheImage(url) {
  const cached = await fxGetCachedImage(url);
  if (cached) return cached;
  try {
    const blob = await fetchBlob(url, {
      timeoutMs: 12000,
      cache: 'reload',
      mirrors: buildJsDelivrMirrors(url),
    });
    const dataUrl = await readBlobAsDataUrl(blob);
    await fxPutCachedDataUrl(url, dataUrl);
    fxMemSet(url, dataUrl);
    return dataUrl;
  } catch {
    return url;
  }
}

export function fxDataUrlToBlobUrl(dataUrl) {
  try {
    if (!dataUrl || !dataUrl.startsWith('data:')) return dataUrl;
    const m = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(dataUrl);
    if (!m) return dataUrl;
    const mime = m[1] || 'image/png';
    const isB64 = Boolean(m[2]);
    const data = isB64 ? atob(m[3]) : decodeURIComponent(m[3]);
    const bytes = new Uint8Array(data.length);
    for (let i = 0; i < data.length; i++) bytes[i] = data.charCodeAt(i);
    return URL.createObjectURL(new Blob([bytes], { type: mime }));
  } catch {
    return dataUrl;
  }
}

function applyCachedBlobUrl(url, dataUrl) {
  const existing = fxBlobPool.get(url);
  if (existing && existing.startsWith('blob:')) return existing;
  const blobUrl = fxDataUrlToBlobUrl(dataUrl);
  if (blobUrl && blobUrl.startsWith('blob:')) {
    fxBlobPool.track(url, blobUrl);
  }
  return blobUrl;
}

function restoreOrigDbUrls() {
  for (const [k, url] of Object.entries(fxOrigAvatarUrls)) {
    if (FEIXUN_DB.characters[k]) FEIXUN_DB.characters[k].avatar = url;
  }
  for (const [k, url] of Object.entries(fxOrigEmojiUrls)) {
    FEIXUN_DB.emojis[k] = url;
  }
}

export function fxApplyCacheToDB() {
  for (const [k, url] of Object.entries(fxOrigAvatarUrls)) {
    const b = fxImgMemCache.get(url);
    if (b && b !== url && FEIXUN_DB.characters[k]) {
      FEIXUN_DB.characters[k].avatar = applyCachedBlobUrl(url, b);
    }
  }
  for (const [k, url] of Object.entries(fxOrigEmojiUrls)) {
    const b = fxImgMemCache.get(url);
    if (b && b !== url) {
      FEIXUN_DB.emojis[k] = applyCachedBlobUrl(url, b);
    }
  }
}

async function fxBatchReadCache() {
  try {
    const batch = await fxImgStore.getAllEntries();
    const map = new Map();
    batch.keys.forEach((k, i) => {
      const v = batch.values[i];
      if (typeof v === 'string') map.set(k, v);
    });
    const missed = fxAllImageUrls.filter((u) => !map.has(u));
    return { map, missed };
  } catch {
    return { map: new Map(), missed: [...fxAllImageUrls] };
  }
}

async function fxCacheAllImages(onProgress, preBatch) {
  const db = await fxImgStore.open();
  if (!db) {
    console.warn('[终端] 图片缓存DB初始化失败');
    fxApplyCacheToDB();
    fxImgCacheReady = true;
    return;
  }
  const { map, missed } = preBatch || (await fxBatchReadCache());
  for (const url of fxAllImageUrls) {
    const b64 = map.get(url);
    if (b64 && b64 !== url) fxMemSet(url, b64);
  }
  let done = 0;
  for (const url of missed) {
    const b64 = await fxFetchAndCacheImage(url);
    if (b64 && b64 !== url) fxMemSet(url, b64);
    done++;
    if (onProgress) onProgress(done, missed.length);
  }
  fxApplyCacheToDB();
  fxImgCacheReady = true;
}

export async function fxClearImageCache() {
  try {
    await fxImgStore.clear();
  } catch {
    // ignore
  }
  fxImgMemCache.clear();
  fxBlobPool.revokeAll();
  fxImgCacheReady = false;
  restoreOrigDbUrls();
}

export function disposeImageCache() {
  fxBlobPool.revokeAll();
  fxImgMemCache.clear();
  fxImgCacheReady = false;
  fxImgPreloading = null;
  restoreOrigDbUrls();
  void fxImgStore.close().catch(() => {});
}

export function fxPreloadImages(force = false) {
  if (fxImgPreloading && !force) return fxImgPreloading;
  const run = (async () => {
    await fxImgPreloadTail.catch(() => {});
    if (fxImgCacheReady) {
      fxApplyCacheToDB();
      if (!uiState.currentChatChar) uiHooks.buildContactList();
      return;
    }
    const batch = await fxBatchReadCache();
    const hasProgress = Boolean(batch.missed.length > 0 && uiHooks.hasImgProgressUI?.());
    if (!hasProgress) {
      await fxCacheAllImages(null, batch);
      if (!uiState.currentChatChar) uiHooks.applyLiveAvatarSrc();
      return;
    }
    uiHooks.setImgProgressState?.({
      visible: true,
      done: 0,
      total: batch.missed.length,
      label: '正在下载图片资源',
    });
    try {
      await fxCacheAllImages((done, total) => {
        uiHooks.setImgProgressState?.({ visible: true, done, total });
      }, batch);
      if (!uiState.currentChatChar) uiHooks.buildContactList();
    } catch (e) {
      console.warn('[终端] 图片预加载出错', e);
    }
    uiHooks.setImgProgressState?.({ visible: false });
  })();
  fxImgPreloading = run;
  fxImgPreloadTail = run.catch(() => {});
  run.catch(() => {}).finally(() => {
    if (fxImgPreloading === run) fxImgPreloading = null;
  });
  return run;
}

export function fxNormalizeEmojiName(s) {
  return String(s || '')
    .replace(/ㄒㄧㄠˇ/g, '小')
    .replace(/ㄧㄡˋ/g, '幼')
    .replace(/，/g, ', ')
    .replace(/？/g, '? ')
    .replace(/！/g, '! ')
    .replace(/：/g, ': ')
    .replace(/；/g, '; ')
    .replace(/（/g, '(')
    .replace(/）/g, ')')
    .replace(/、/g, ', ')
    .replace(/“/g, '"')
    .replace(/”/g, '"')
    .replace(/‘/g, "'")
    .replace(/’/g, "'")
    .replace(/…/g, '...')
    .replace(/—/g, '-')
    .replace(/～/g, '~')
    .replace(/\s+/g, ' ')
    .trim();
}

export function fxMatchEmojiKey(rawName) {
  const norm = fxNormalizeEmojiName(rawName);
  for (const k of Object.keys(FEIXUN_DB.emojis)) {
    if (fxNormalizeEmojiName(k) === norm) return k;
  }
  if (FEIXUN_DB.emojis[rawName]) return rawName;
  return null;
}
