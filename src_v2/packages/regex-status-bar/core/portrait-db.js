/**
 * @file portrait-db.js
 * @description 立绘 IndexedDB (portraitCacheDB v1) 读写、多 CDN 容错下载与自定义立绘压缩存储
 */

import { PORTRAIT_MAP, OFFICIAL_ALT_PORTRAITS } from '../data/portraits.js';
import { state } from './state-settings.js';

const PORTRAIT_DB = 'portraitCacheDB';
const PORTRAIT_STORE = 'images';

let portraitDB = null;

export function openPortraitDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(PORTRAIT_DB, 1);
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

export async function fetchAndCachePortrait(url) {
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
      await new Promise((resolve, reject) => {
        const tx = portraitDB.transaction([PORTRAIT_STORE], 'readwrite');
        tx.objectStore(PORTRAIT_STORE).put(dataUrl, url);
        tx.addEventListener('complete', () => resolve());
        tx.addEventListener('error', () => reject(tx.error));
      });
      return dataUrl;
    } catch {
      // 当前节点失败，自动尝试下一个 CDN 节点
    }
  }
  return candidates[1] || url;
}

export async function clearPortraitCache() {
  try {
    if (!portraitDB) await openPortraitDB();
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
  $('#portrait-cache-progress').show();
  $('#cache-progress-bar').css('width', (cached / total) * 100 + '%');
  $('#cache-progress-text').text('已缓存 ' + cached + ' / ' + total + ' 张立绘');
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
  const existingArr = (await getCustomPortraitArray(name)) || [];
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener('load', (e) => {
      const img = new Image();
      img.addEventListener('load', () => {
        const canvas = document.createElement('canvas');
        let w = img.width;
        let h = img.height;
        if (w > 800) {
          h = Math.round((h * 800) / w);
          w = 800;
        }
        canvas.width = w;
        canvas.height = h;
        canvas.getContext('2d').drawImage(img, 0, 0, w, h);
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
    await new Promise((resolve) => {
      const tx = portraitDB.transaction([PORTRAIT_STORE], 'readwrite');
      tx.objectStore(PORTRAIT_STORE).delete('custom_' + name);
      tx.addEventListener('complete', () => resolve());
      tx.addEventListener('error', () => resolve());
    });
  } catch {
    // ignore
  }
  delete state.customPortraitCache[name];
  state.tabRendered['page-chars'] = false;
}

export async function loadAllCustomPortraits() {
  try {
    if (!portraitDB) await openPortraitDB();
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
