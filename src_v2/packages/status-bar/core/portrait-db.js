/**
 * @file portrait-db.js
 * @description 立绘 IndexedDB (portraitCacheDB v1) Blob 持久化、多 CDN 回退下载与生命周期中止控制
 */

import { getHostWindow } from '../../../shared/bridge/host.js';
import { buildAssetFallbackChain } from '../../../shared/utils/cdn-image.js';
import { validatePortraitImage } from './portrait-image-validation.js';
import { PORTRAIT_MAP, OFFICIAL_ALT_PORTRAITS } from '../data/portraits.js';
import {
  deleteCustomPortraitWithDb,
  getCustomPortraitArrayWithDb,
  loadAllCustomPortraitsWithDb,
  renderCacheStatusUi,
  saveCustomPortraitWithDb,
} from './portrait-custom-db.js';

const PORTRAIT_DB = 'portraitCacheDB';
const PORTRAIT_STORE = 'images';

/** @type {IDBDatabase | null} */
let portraitDB = null;
const inFlightFetches = new Map();
/** @type {Set<AbortController>} */
const activeControllers = new Set();
let cachingEpoch = 0;

const getOfficialPortraitUrls = () => [
  ...new Set([...Object.values(PORTRAIT_MAP), ...Object.values(OFFICIAL_ALT_PORTRAITS)]),
];

const isBlobLike = (val) =>
  Boolean(val && typeof val === 'object' && typeof val.size === 'number' && typeof val.slice === 'function');

const isValidImageBlob = (blob) =>
  isBlobLike(blob) && blob.size >= 200 && (!blob.type || blob.type.startsWith('image/'));

function getIndexedDbApi() {
  try {
    const hw = getHostWindow();
    if (hw && hw.indexedDB) return hw.indexedDB;
  } catch { /* ignore */ }
  return typeof indexedDB !== 'undefined' ? indexedDB : null;
}

export function openPortraitDB() {
  if (portraitDB) return Promise.resolve(portraitDB);
  return new Promise((resolve, reject) => {
    const idb = getIndexedDbApi();
    if (!idb) { resolve(null); return; }
    const req = idb.open(PORTRAIT_DB, 1);
    req.addEventListener('upgradeneeded', (e) => {
      const db = /** @type {IDBOpenDBRequest} */ (e.target).result;
      if (!db.objectStoreNames.contains(PORTRAIT_STORE)) db.createObjectStore(PORTRAIT_STORE);
    });
    req.addEventListener('success', (e) => {
      portraitDB = /** @type {IDBOpenDBRequest} */ (e.target).result;
      portraitDB.addEventListener?.('versionchange', () => closePortraitDB());
      resolve(portraitDB);
    });
    req.addEventListener('error', (e) => reject(/** @type {IDBOpenDBRequest} */ (e.target).error));
  });
}

async function ensurePortraitDb() {
  if (!portraitDB) await openPortraitDB();
  return portraitDB;
}

/** 关闭 IndexedDB 连接并清空并发请求表（供 `teardown()` 调用） */
export function closePortraitDB() {
  if (portraitDB) {
    try { portraitDB.close(); } catch { /* ignore */ }
    portraitDB = null;
  }
  inFlightFetches.clear();
}

/** 立即中止全部进行中的立绘缓存抓取与 47 张批量下载循环（供 `teardown()` 调用） */
export function abortAllPortraitCaching() {
  cachingEpoch += 1;
  for (const ctrl of [...activeControllers]) {
    try { ctrl.abort(); } catch { /* ignore */ }
  }
  activeControllers.clear();
  inFlightFetches.clear();
}

async function deleteCachedPortrait(url) {
  try {
    const db = await ensurePortraitDb();
    if (!db) return;
    await new Promise((resolve) => {
      const tx = db.transaction([PORTRAIT_STORE], 'readwrite');
      tx.objectStore(PORTRAIT_STORE).delete(url);
      tx.addEventListener('complete', () => resolve());
      tx.addEventListener('error', () => resolve());
    });
  } catch { /* ignore */ }
}

/** 读取缓存立绘（兼容新版 Blob 与旧版 DataURL 字符串） */
export async function getCachedPortrait(url) {
  try {
    const db = await ensurePortraitDb();
    if (!db) return null;
    const res = await new Promise((resolve) => {
      const tx = db.transaction([PORTRAIT_STORE], 'readonly');
      const req = tx.objectStore(PORTRAIT_STORE).get(url);
      req.addEventListener('success', () => resolve(req.result ?? null));
      req.addEventListener('error', () => resolve(null));
    });
    if (!res) return null;
    if (isBlobLike(res)) {
      if (!isValidImageBlob(res)) { await deleteCachedPortrait(url); return null; }
      return res;
    }
    if (typeof res === 'string') {
      if (!res.startsWith('data:image/') || res.length < 128) { await deleteCachedPortrait(url); return null; }
      return res;
    }
    return null;
  } catch {
    return null;
  }
}

export function fetchAndCachePortrait(url, signal = null) {
  if (!url || signal?.aborted) return Promise.resolve('');
  if (!signal && inFlightFetches.has(url)) return inFlightFetches.get(url);
  const myEpoch = cachingEpoch;
  const task = (async () => {
    const cached = await getCachedPortrait(url);
    if (signal?.aborted || myEpoch !== cachingEpoch) return '';
    if (cached) {
      const cacheCtrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const onAbort = () => cacheCtrl?.abort();
      if (cacheCtrl) activeControllers.add(cacheCtrl);
      signal?.addEventListener?.('abort', onAbort, { once: true });
      let valid = false;
      try { valid = await validatePortraitImage(cached, { signal: cacheCtrl?.signal || signal }); }
      finally { activeControllers.delete(cacheCtrl); signal?.removeEventListener?.('abort', onAbort); }
      if (signal?.aborted || myEpoch !== cachingEpoch) return '';
      if (valid) return cached;
      await deleteCachedPortrait(url);
    }

    const chain = buildAssetFallbackChain(url);
    const candidates = chain.length ? chain : [url];
    const deadline = Date.now() + 30000;
    for (let index = 0; index < candidates.length; index++) {
      const cand = candidates[index];
      if (Date.now() >= deadline) break;
      if (signal?.aborted || myEpoch !== cachingEpoch) return '';
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      let timer = null;
      const onExtAbort = () => ctrl?.abort();
      if (ctrl) {
        activeControllers.add(ctrl);
        signal?.addEventListener?.('abort', onExtAbort, { once: true });
        timer = setTimeout(() => ctrl.abort(), Math.min(12000, Math.max(1, deadline - Date.now())));
      }
      try {
        const resp = await fetch(cand, ctrl ? { signal: ctrl.signal } : undefined);
        if (!resp.ok) continue;
        const blob = await resp.blob();
        if (!isValidImageBlob(blob) || !(await validatePortraitImage(blob, { signal: ctrl?.signal || signal }))) continue;
        if (ctrl?.signal.aborted) continue;
        if (signal?.aborted || myEpoch !== cachingEpoch) return '';
        const db = await ensurePortraitDb();
        if (db && myEpoch === cachingEpoch) {
          await new Promise((resolve, reject) => {
            const tx = db.transaction([PORTRAIT_STORE], 'readwrite');
            tx.objectStore(PORTRAIT_STORE).put(blob, url);
            tx.addEventListener('complete', () => resolve());
            tx.addEventListener('error', () => reject(tx.error));
          }).catch(() => {}); // 持久缓存不可用时仍显示已验证的图片。
        }
        if (signal?.aborted || myEpoch !== cachingEpoch) return '';
        return blob;
      } catch {
        if (signal?.aborted || myEpoch !== cachingEpoch) return '';
      } finally {
        if (timer) clearTimeout(timer);
        if (ctrl) {
          activeControllers.delete(ctrl);
          signal?.removeEventListener?.('abort', onExtAbort);
        }
      }
    }
    return '';
  })().finally(() => {
    if (inFlightFetches.get(url) === task) inFlightFetches.delete(url);
  });
  if (!signal) inFlightFetches.set(url, task);
  return task;
}

export async function clearPortraitCache() {
  try {
    const db = await ensurePortraitDb();
    if (!db) return;
    await new Promise((resolve, reject) => {
      const tx = db.transaction([PORTRAIT_STORE], 'readwrite');
      tx.objectStore(PORTRAIT_STORE).clear();
      tx.addEventListener('complete', () => resolve());
      tx.addEventListener('error', () => reject(tx.error));
    });
  } catch { /* ignore */ }
}

/** 统计已缓存的官方立绘数量（排除 `custom_*` 自定义立绘键） */
export async function countCachedPortraits() {
  try {
    const db = await ensurePortraitDb();
    if (!db) return 0;
    return await new Promise((resolve) => {
      const store = db.transaction([PORTRAIT_STORE], 'readonly').objectStore(PORTRAIT_STORE);
      if (typeof store.getAllKeys === 'function') {
        const req = store.getAllKeys();
        req.addEventListener('success', () => {
          const keys = Array.isArray(req.result) ? req.result : [];
          resolve(keys.filter((k) => typeof k === 'string' && !k.startsWith('custom_')).length);
        });
        req.addEventListener('error', () => resolve(0));
        return;
      }
      let count = 0;
      const req = store.openKeyCursor();
      req.addEventListener('success', (e) => {
        const cursor = /** @type {IDBRequest<IDBCursor | null>} */ (e.target).result;
        if (cursor) {
          if (typeof cursor.key === 'string' && !cursor.key.startsWith('custom_')) count++;
          cursor.continue();
        } else resolve(count);
      });
      req.addEventListener('error', () => resolve(0));
    });
  } catch {
    return 0;
  }
}

export async function updateCacheStatus() {
  const total = getOfficialPortraitUrls().length;
  const cached = await countCachedPortraits();
  renderCacheStatusUi(cached, total);
}

export async function cacheAllPortraits(onProgress, signal = null) {
  const urls = getOfficialPortraitUrls();
  const myEpoch = cachingEpoch;
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const onExtAbort = () => ctrl?.abort();
  if (ctrl) {
    activeControllers.add(ctrl);
    signal?.addEventListener?.('abort', onExtAbort, { once: true });
  }
  let done = 0;
  try {
    for (const url of urls) {
      if (myEpoch !== cachingEpoch || signal?.aborted || ctrl?.signal.aborted) break;
      await fetchAndCachePortrait(url, ctrl?.signal || signal);
      if (myEpoch !== cachingEpoch || signal?.aborted || ctrl?.signal.aborted) break;
      done++;
      if (onProgress) onProgress(done, urls.length);
    }
  } finally {
    if (ctrl) {
      activeControllers.delete(ctrl);
      signal?.removeEventListener?.('abort', onExtAbort);
    }
  }
}

export const getCustomPortraitArray = (name) => getCustomPortraitArrayWithDb(ensurePortraitDb, name);
export const saveCustomPortrait = (name, file) => saveCustomPortraitWithDb(ensurePortraitDb, name, file);
export const deleteCustomPortrait = (name) => deleteCustomPortraitWithDb(ensurePortraitDb, name);
export const loadAllCustomPortraits = () => loadAllCustomPortraitsWithDb(ensurePortraitDb);
