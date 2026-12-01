/**
 * @file image-cache.js
 * @description 飞讯头像与表情包 IndexedDB 缓存、Blob URL 映射与表情名称归一化
 */

import { FEIXUN_DB, FX_YY_NEW_AVATAR } from '../data/feixun-db.js';
import { TERMINAL_ICONS } from '../data/terminal-icons.js';
import { getIndexedDB, getJQ } from './host-env.js';
import { uiState, uiHooks } from './state.js';

export const FX_IMG_DB_NAME = 'feixunImgCacheDB';
export const FX_IMG_STORE = 'images';
const FX_IMG_MEM_LIMIT = 30;

let fxImgDB = null;
let fxImgCacheReady = false;
let fxImgPreloading = null;
let fxImgPreloadTail = Promise.resolve();

export const fxImgMemCache = new Map();
export const fxBlobUrlMap = new Map();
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
  return new Promise((resolve, reject) => {
    const idb = getIndexedDB();
    if (!idb) {
      reject(new Error('no IndexedDB'));
      return;
    }
    const req = idb.open(FX_IMG_DB_NAME, 1);
    req.addEventListener('upgradeneeded', (e) => {
      const db = /** @type {IDBOpenDBRequest} */ (e.target).result;
      if (!db.objectStoreNames.contains(FX_IMG_STORE)) {
        db.createObjectStore(FX_IMG_STORE);
      }
    });
    req.addEventListener('success', (e) => {
      fxImgDB = /** @type {IDBOpenDBRequest} */ (e.target).result;
      resolve(fxImgDB);
    });
    req.addEventListener('error', () => reject(req.error));
  });
}

export async function fxGetCachedImage(url) {
  try {
    if (fxImgMemCache.has(url)) return fxImgMemCache.get(url);
    if (!fxImgDB) await openFxImgDB();
    return await new Promise((resolve) => {
      const tx = fxImgDB.transaction([FX_IMG_STORE], 'readonly');
      const req = tx.objectStore(FX_IMG_STORE).get(url);
      req.addEventListener('success', () => {
        const v = req.result;
        if (typeof v === 'string') {
          fxMemSet(url, v);
          resolve(v);
        } else {
          resolve(null);
        }
      });
      req.addEventListener('error', () => resolve(null));
    });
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
  if (!fxImgDB) await openFxImgDB();
  await new Promise((resolve, reject) => {
    const tx = fxImgDB.transaction([FX_IMG_STORE], 'readwrite');
    tx.objectStore(FX_IMG_STORE).put(dataUrl, url);
    tx.addEventListener('complete', () => resolve());
    tx.addEventListener('error', () => reject(tx.error));
  });
}

export async function fxFetchAndCacheImage(url) {
  const cached = await fxGetCachedImage(url);
  if (cached) return cached;
  try {
    const resp = await fetch(url, { cache: 'reload' });
    if (!resp.ok) throw new Error('HTTP ' + resp.status);
    const blob = await resp.blob();
    const dataUrl = await readBlobAsDataUrl(blob);
    await fxPutCachedDataUrl(url, dataUrl);
    fxMemSet(url, dataUrl);
    return dataUrl;
  } catch {
    return url;
  }
}

function fxRevokeBlobUrl(url) {
  try {
    const b = fxBlobUrlMap.get(url);
    if (b) {
      URL.revokeObjectURL(b);
      fxBlobUrlMap.delete(url);
    }
  } catch {
    // ignore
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

export function fxApplyCacheToDB() {
  for (const [k, url] of Object.entries(fxOrigAvatarUrls)) {
    const b = fxImgMemCache.get(url);
    if (b && b !== url && FEIXUN_DB.characters[k]) {
      fxRevokeBlobUrl(url);
      FEIXUN_DB.characters[k].avatar = fxDataUrlToBlobUrl(b);
    }
  }
  for (const [k, url] of Object.entries(fxOrigEmojiUrls)) {
    const b = fxImgMemCache.get(url);
    if (b && b !== url) {
      fxRevokeBlobUrl(url);
      FEIXUN_DB.emojis[k] = fxDataUrlToBlobUrl(b);
    }
  }
}

async function fxBatchReadCache() {
  try {
    if (!fxImgDB) await openFxImgDB();
    const batch = await new Promise((resolve, reject) => {
      const tx = fxImgDB.transaction([FX_IMG_STORE], 'readonly');
      const store = tx.objectStore(FX_IMG_STORE);
      const vReq = store.getAll();
      const kReq = store.getAllKeys();
      tx.addEventListener('complete', () =>
        resolve({ keys: kReq.result || [], values: vReq.result || [] })
      );
      tx.addEventListener('error', () => reject(tx.error));
    });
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
  try {
    if (!fxImgDB) await openFxImgDB();
  } catch (e) {
    console.warn('[终端] 图片缓存DB初始化失败', e);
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
    if (!fxImgDB) await openFxImgDB();
    if (fxImgDB) {
      await new Promise((resolve) => {
        const tx = fxImgDB.transaction([FX_IMG_STORE], 'readwrite');
        tx.objectStore(FX_IMG_STORE).clear();
        tx.addEventListener('complete', () => resolve());
        tx.addEventListener('error', () => resolve());
      });
    }
  } catch {
    // ignore
  }
  fxImgMemCache.clear();
  try {
    for (const b of fxBlobUrlMap.values()) URL.revokeObjectURL(b);
    fxBlobUrlMap.clear();
  } catch {
    // ignore
  }
  fxImgCacheReady = false;
  for (const [k, url] of Object.entries(fxOrigAvatarUrls)) {
    if (FEIXUN_DB.characters[k]) FEIXUN_DB.characters[k].avatar = url;
  }
  for (const [k, url] of Object.entries(fxOrigEmojiUrls)) {
    FEIXUN_DB.emojis[k] = url;
  }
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
    const p$ = getJQ();
    if (batch.missed.length === 0 || !p$ || !p$('#fx-img-progress').length) {
      await fxCacheAllImages(null, batch);
      if (!uiState.currentChatChar) uiHooks.applyLiveAvatarSrc();
      return;
    }
    const $prog = p$('#fx-img-progress');
    const $bar = p$('#fx-img-progress-bar');
    const $cnt = p$('#fx-img-progress-count');
    const $label = p$('#fx-img-progress-label');
    $prog.css('display', 'flex');
    $bar.css('width', '0%');
    $label.text('正在下载图片资源');
    $cnt.text('0/' + batch.missed.length);
    try {
      await fxCacheAllImages((done, total) => {
        $bar.css('width', (done / total) * 100 + '%');
        $cnt.text(done + '/' + total);
      }, batch);
      if (!uiState.currentChatChar) uiHooks.buildContactList();
    } catch (e) {
      console.warn('[终端] 图片预加载出错', e);
    }
    $prog.css('display', 'none');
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
