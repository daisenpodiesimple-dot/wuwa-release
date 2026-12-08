/**
 * @file portrait-db.js
 * @description 立绘 IndexedDB (portraitCacheDB v1) 读写、多 CDN 容错下载与自定义立绘压缩存储
 */

import { getHostWindow } from '../../../shared/bridge/host.js';
import { PORTRAIT_MAP, OFFICIAL_ALT_PORTRAITS } from '../data/portraits.js';
import { byId, getHostDocument } from './dom-scope.js';
import { state } from './state-settings.js';

const PORTRAIT_DB = 'portraitCacheDB';
const PORTRAIT_STORE = 'images';

/** @type {IDBDatabase | null} */
let portraitDB = null;
const inFlightFetches = new Map();

function getIndexedDbApi() {
  try {
    const hw = getHostWindow();
    if (hw && hw.indexedDB) return hw.indexedDB;
  } catch {
    // ignore
  }
  return typeof indexedDB !== 'undefined' ? indexedDB : null;
}

export function openPortraitDB() {
  return new Promise((resolve, reject) => {
    const idb = getIndexedDbApi();
    if (!idb) {
      resolve(null);
      return;
    }
    const req = idb.open(PORTRAIT_DB, 1);
    req.addEventListener('upgradeneeded', (e) => {
      const db = /** @type {IDBOpenDBRequest} */ (e.target).result;
      if (!db.objectStoreNames.contains(PORTRAIT_STORE)) {
        db.createObjectStore(PORTRAIT_STORE);
      }
    });
    req.addEventListener('success', (e) => {
      portraitDB = /** @type {IDBOpenDBRequest} */ (e.target).result;
      resolve(portraitDB);
    });
    req.addEventListener('error', (e) => {
      reject(/** @type {IDBOpenDBRequest} */ (e.target).error);
    });
  });
}

function buildPortraitFallbackUrls(url) {
  if (!url || !/^https?:\/\//i.test(url)) return [url];
  const m = url.match(/^https?:\/\/[^/]+\/gh\/([^/]+\/[^/@]+)@([^/]+)\/(.+)$/);
  if (!m) return [url];
  const [, repo, branch, filePath] = m;
  const list = [
    url,
    `https://fastly.jsdelivr.net/gh/${repo}@${branch}/${filePath}`,
    `https://cdn.jsdelivr.net/gh/${repo}@${branch}/${filePath}`,
    `https://gcore.jsdelivr.net/gh/${repo}@${branch}/${filePath}`,
    `https://raw.githubusercontent.com/${repo}/${branch}/${filePath}`,
  ];
  return [...new Set(list)];
}

async function deleteCachedPortrait(url) {
  try {
    if (!portraitDB) await openPortraitDB();
    if (!portraitDB) return;
    await new Promise((resolve) => {
      const tx = portraitDB.transaction([PORTRAIT_STORE], 'readwrite');
      tx.objectStore(PORTRAIT_STORE).delete(url);
      tx.addEventListener('complete', () => resolve());
      tx.addEventListener('error', () => resolve());
    });
  } catch {
    // ignore
  }
}

export async function getCachedPortrait(url) {
  try {
    if (!portraitDB) await openPortraitDB();
    if (!portraitDB) return null;
    const res = await new Promise((resolve) => {
      const tx = portraitDB.transaction([PORTRAIT_STORE], 'readonly');
      const req = tx.objectStore(PORTRAIT_STORE).get(url);
      req.addEventListener('success', () =>
        resolve(typeof req.result === 'string' ? req.result : null)
      );
      req.addEventListener('error', () => resolve(null));
    });
    if (!res) return null;
    if (!res.startsWith('data:image/') || res.length < 128) {
      deleteCachedPortrait(url);
      return null;
    }
    return res;
  } catch {
    return null;
  }
}

export function fetchAndCachePortrait(url) {
  if (!url) return Promise.resolve('');
  if (inFlightFetches.has(url)) return inFlightFetches.get(url);
  const task = (async () => {
    const cached = await getCachedPortrait(url);
    if (cached) return cached;
    const candidates = buildPortraitFallbackUrls(url);
    for (const cand of candidates) {
      try {
        const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timer = ctrl ? setTimeout(() => ctrl.abort(), 9000) : null;
        const resp = await fetch(cand, ctrl ? { signal: ctrl.signal } : undefined);
        if (timer) clearTimeout(timer);
        if (!resp.ok) continue;
        const blob = await resp.blob();
        if (!blob || blob.size < 200 || (blob.type && !blob.type.startsWith('image/'))) continue;
        const dataUrl = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.addEventListener('load', () => resolve(reader.result));
          reader.addEventListener('error', () => reject(reader.error));
          reader.readAsDataURL(blob);
        });
        if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) continue;
        if (!portraitDB) await openPortraitDB();
        if (portraitDB) {
          await new Promise((resolve, reject) => {
            const tx = portraitDB.transaction([PORTRAIT_STORE], 'readwrite');
            tx.objectStore(PORTRAIT_STORE).put(dataUrl, url);
            tx.addEventListener('complete', () => resolve());
            tx.addEventListener('error', () => reject(tx.error));
          });
        }
        return dataUrl;
      } catch {
        // 当前节点失败，自动尝试下一个 CDN 节点
      }
    }
    return candidates[1] || url;
  })().finally(() => {
    inFlightFetches.delete(url);
  });
  inFlightFetches.set(url, task);
  return task;
}

export async function clearPortraitCache() {
  try {
    if (!portraitDB) await openPortraitDB();
    if (!portraitDB) return;
    await new Promise((resolve, reject) => {
      const tx = portraitDB.transaction([PORTRAIT_STORE], 'readwrite');
      tx.objectStore(PORTRAIT_STORE).clear();
      tx.addEventListener('complete', () => resolve());
      tx.addEventListener('error', () => reject(tx.error));
    });
  } catch {
    // ignore
  }
}

export async function countCachedPortraits() {
  try {
    if (!portraitDB) await openPortraitDB();
    if (!portraitDB) return 0;
    return await new Promise((resolve) => {
      const tx = portraitDB.transaction([PORTRAIT_STORE], 'readonly');
      const req = tx.objectStore(PORTRAIT_STORE).count();
      req.addEventListener('success', () => resolve(req.result || 0));
      req.addEventListener('error', () => resolve(0));
    });
  } catch {
    return 0;
  }
}

export async function updateCacheStatus() {
  const total = [...new Set(Object.values(PORTRAIT_MAP))].length;
  const cached = await countCachedPortraits();
  const prog = byId('portrait-cache-progress');
  const bar = byId('cache-progress-bar');
  const txt = byId('cache-progress-text');
  if (prog) prog.style.display = 'block';
  if (bar) bar.style.width = `${total > 0 ? Math.min(100, (cached / total) * 100) : 0}%`;
  if (txt) txt.textContent = `已缓存 ${cached} / ${total} 张立绘`;
}

export async function cacheAllPortraits(onProgress) {
  const urls = [
    ...new Set([...Object.values(PORTRAIT_MAP), ...Object.values(OFFICIAL_ALT_PORTRAITS)]),
  ];
  let done = 0;
  for (const url of urls) {
    await fetchAndCachePortrait(url);
    done++;
    if (onProgress) onProgress(done, urls.length);
  }
}

export async function getCustomPortraitArray(name) {
  if (state.customPortraitCache[name]) {
    return Array.isArray(state.customPortraitCache[name])
      ? state.customPortraitCache[name]
      : [state.customPortraitCache[name]];
  }
  try {
    if (!portraitDB) await openPortraitDB();
    if (!portraitDB) return null;
    return await new Promise((resolve) => {
      const tx = portraitDB.transaction([PORTRAIT_STORE], 'readonly');
      const req = tx.objectStore(PORTRAIT_STORE).get('custom_' + name);
      req.addEventListener('success', () => {
        if (req.result) {
          const arr = Array.isArray(req.result) ? req.result : [req.result];
          state.customPortraitCache[name] = arr;
          resolve(arr);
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

export async function saveCustomPortrait(name, file) {
  if (!portraitDB) await openPortraitDB();
  if (!portraitDB) throw new Error('浏览器未开启本地存储');
  const existingArr = (await getCustomPortraitArray(name)) || [];
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener('load', (e) => {
      const img = new Image();
      img.addEventListener('load', () => {
        const doc = getHostDocument() || document;
        const canvas = doc.createElement('canvas');
        let w = img.width;
        let h = img.height;
        if (w > 800) {
          h = Math.round((h * 800) / w);
          w = 800;
        }
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('画布上下文创建失败'));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        let dataUrl;
        try {
          dataUrl = canvas.toDataURL('image/webp', 0.85);
        } catch {
          dataUrl = canvas.toDataURL('image/png');
        }
        existingArr.push(dataUrl);
        const tx = portraitDB.transaction([PORTRAIT_STORE], 'readwrite');
        tx.objectStore(PORTRAIT_STORE).put(existingArr, 'custom_' + name);
        tx.addEventListener('complete', () => {
          state.customPortraitCache[name] = existingArr;
          state.tabRendered['page-chars'] = false;
          resolve(dataUrl);
        });
        tx.addEventListener('error', () => reject(tx.error));
      });
      img.addEventListener('error', () => reject(new Error('图片加载失败')));
      img.src = /** @type {string} */ (e.target.result);
    });
    reader.addEventListener('error', () => reject(new Error('文件读取失败')));
    reader.readAsDataURL(file);
  });
}

export async function deleteCustomPortrait(name) {
  try {
    if (!portraitDB) await openPortraitDB();
    if (portraitDB) {
      await new Promise((resolve) => {
        const tx = portraitDB.transaction([PORTRAIT_STORE], 'readwrite');
        tx.objectStore(PORTRAIT_STORE).delete('custom_' + name);
        tx.addEventListener('complete', () => resolve());
        tx.addEventListener('error', () => resolve());
      });
    }
  } catch {
    // ignore
  }
  delete state.customPortraitCache[name];
  state.tabRendered['page-chars'] = false;
}

export async function loadAllCustomPortraits() {
  try {
    if (!portraitDB) await openPortraitDB();
    if (!portraitDB) return;
    await new Promise((resolve) => {
      const tx = portraitDB.transaction([PORTRAIT_STORE], 'readonly');
      const req = tx.objectStore(PORTRAIT_STORE).openCursor();
      req.addEventListener('success', (e) => {
        const cursor = /** @type {IDBRequest<IDBCursorWithValue | null>} */ (e.target).result;
        if (cursor) {
          if (typeof cursor.key === 'string' && cursor.key.startsWith('custom_')) {
            state.customPortraitCache[cursor.key.slice(7)] = Array.isArray(cursor.value)
              ? cursor.value
              : [cursor.value];
          }
          cursor.continue();
        } else {
          resolve();
        }
      });
      req.addEventListener('error', () => resolve());
    });
  } catch {
    // ignore
  }
}
