/**
 * @file cg-cache.js
 * @description CG 图鉴核心状态、IndexedDB 缓存（含 CG_CACHE_EPOCH 版本戳）与图片 URL 解析
 */

import {
  CG_BASE,
  LS_THEME,
  CG_DB_NAME,
  CG_DB_STORE,
  EMBEDDED_CG_MAP,
} from '../data/cg-embedded-map.js';
import {
  getHostDoc,
  safeLocalStorage,
  getIndexedDB,
  notify,
} from './host-env.js';
import { uiHooks } from './state.js';

const CG_IMG_MEM_LIMIT = 30;
let imgDB = null;
const imgMem = new Map();

export const cgState = {
  cgMap: EMBEDDED_CG_MAP,
  characters: Object.keys(EMBEDDED_CG_MAP.角色 || {}),
  curChar: null,
  curForm: null,
  curMode: 'progress',
  searchQuery: '',
  panelExpanded: false,
  cheatUnlock: false,
  affections: {},
  theme: (() => {
    try {
      return safeLocalStorage()?.getItem(LS_THEME) || 'light';
    } catch {
      return 'light';
    }
  })(),
};

function cgMemSet(key, val) {
  imgMem.set(key, val);
  while (imgMem.size > CG_IMG_MEM_LIMIT) {
    const oldest = imgMem.keys().next().value;
    if (oldest === undefined) break;
    imgMem.delete(oldest);
  }
}

export function cacheEpoch() {
  try {
    const v = parseInt(safeLocalStorage()?.getItem('CG_CACHE_EPOCH') || '0', 10);
    return Number.isNaN(v) ? 0 : v;
  } catch {
    return 0;
  }
}

export function openCgImgDB() {
  return new Promise((resolve, reject) => {
    const idb = getIndexedDB();
    if (!idb) return reject(new Error('no IndexedDB'));
    const req = idb.open(CG_DB_NAME, 1);
    req.addEventListener('upgradeneeded', (e) => {
      const db = /** @type {IDBOpenDBRequest} */ (e.target).result;
      if (!db.objectStoreNames.contains(CG_DB_STORE)) db.createObjectStore(CG_DB_STORE);
    });
    req.addEventListener('success', (e) => {
      imgDB = /** @type {IDBOpenDBRequest} */ (e.target).result;
      resolve(imgDB);
    });
    req.addEventListener('error', () => reject(req.error));
  });
}

export async function getCgCached(url) {
  try {
    const key = `${cacheEpoch()}:${url}`;
    if (imgMem.has(key)) return imgMem.get(key);
    if (!imgDB) await openCgImgDB();
    return await new Promise((res) => {
      const tx = imgDB.transaction([CG_DB_STORE], 'readonly');
      const rq = tx.objectStore(CG_DB_STORE).get(key);
      rq.addEventListener('success', () => {
        const v = rq.result;
        if (typeof v === 'string') {
          cgMemSet(key, v);
          res(v);
        } else res(null);
      });
      rq.addEventListener('error', () => res(null));
    });
  } catch {
    return null;
  }
}

function blobToDataUrl(blob) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.addEventListener('load', () => res(String(r.result || '')));
    r.addEventListener('error', () => rej(r.error));
    r.readAsDataURL(blob);
  });
}

export async function fetchAndCacheCg(url) {
  try {
    const cached = await getCgCached(url);
    if (cached) return cached;
    const key = `${cacheEpoch()}:${url}`;
    const resp = await fetch(url, { cache: 'no-cache' });
    if (!resp.ok) throw new Error('HTTP ' + resp.status);
    const dataUrl = await blobToDataUrl(await resp.blob());
    if (!imgDB) await openCgImgDB();
    await new Promise((res, rej) => {
      const tx = imgDB.transaction([CG_DB_STORE], 'readwrite');
      tx.objectStore(CG_DB_STORE).put(dataUrl, key);
      tx.addEventListener('complete', () => res());
      tx.addEventListener('error', () => rej(tx.error));
    });
    cgMemSet(key, dataUrl);
    return dataUrl;
  } catch {
    return url;
  }
}

export async function preloadCgUrl(url) {
  try {
    if (await getCgCached(url)) return;
    const cbUrl = `${url}${url.includes('?') ? '&' : '?'}cb=${cacheEpoch()}`;
    const resp = await fetch(cbUrl, { cache: 'reload' });
    if (!resp.ok) return;
    const dataUrl = await blobToDataUrl(await resp.blob());
    if (!imgDB) await openCgImgDB();
    const key = `${cacheEpoch()}:${url}`;
    await new Promise((res) => {
      const tx = imgDB.transaction([CG_DB_STORE], 'readwrite');
      tx.objectStore(CG_DB_STORE).put(dataUrl, key);
      tx.addEventListener('complete', () => res());
      tx.addEventListener('error', () => res());
    });
    cgMemSet(key, dataUrl);
  } catch {
    // ignore
  }
}

export function cacheCgBlobData(url, blob) {
  const key = `${cacheEpoch()}:${url}`;
  blobToDataUrl(blob)
    .then((dataUrl) => {
      if (!dataUrl) return;
      cgMemSet(key, dataUrl);
      const doPut = () => {
        try {
          imgDB.transaction(CG_DB_STORE, 'readwrite').objectStore(CG_DB_STORE).put(dataUrl, key);
        } catch {
          // ignore
        }
      };
      if (imgDB) doPut();
      else openCgImgDB().then(doPut).catch(() => {});
    })
    .catch(() => {});
}

export async function clearCgImgCache() {
  try {
    safeLocalStorage()?.setItem('CG_CACHE_EPOCH', String(cacheEpoch() + 1));
  } catch {
    // ignore
  }
  imgMem.clear();
  try {
    if (!imgDB) await openCgImgDB();
    await new Promise((res, rej) => {
      const tx = imgDB.transaction([CG_DB_STORE], 'readwrite');
      tx.objectStore(CG_DB_STORE).clear();
      tx.addEventListener('complete', () => res());
      tx.addEventListener('error', () => rej(tx.error));
    });
  } catch {
    // ignore
  }
  try {
    const doc = getHostDoc();
    if (doc) {
      doc.querySelectorAll('.cg-item img[data-cg-src]').forEach((img) => {
        const u = /** @type {HTMLImageElement} */ (img).dataset.cgSrc;
        if (u && !u.startsWith('data:')) /** @type {HTMLImageElement} */ (img).src = u;
      });
      const vimg = doc.getElementById('cg-viewer-img');
      if (vimg) vimg.removeAttribute('src');
    }
  } catch {
    // ignore
  }
  uiHooks.renderCgTab();
  notify('success', 'CG 图片缓存已清除');
}

function encPath(p) {
  return encodeURIComponent(p).replace(/%2F/g, '/');
}

export function imgUrl(charName, form, cat, scene, num) {
  return `${CG_BASE}${encPath(`${charName}/${form}/${cat}/${scene}/${num}.webp`)}?v=${encodeURIComponent(cgState.cgMap.version || '0')}`;
}

export function parseSrc(src) {
  try {
    if (!src || src.startsWith('data:')) return null;
    const u = new URL(src);
    const parts = decodeURIComponent(u.pathname).split('/').filter(Boolean);
    const ci = parts.findIndex((p) => p === 'SFW' || p === 'NSFW');
    if (ci < 2 || parts.length < ci + 3) return null;
    return {
      角色: parts[ci - 2],
      形态: parts[ci - 1],
      分类: parts[ci],
      场景: parts[ci + 1],
      编号: parseInt(parts[ci + 2], 10) || 1,
    };
  } catch {
    return null;
  }
}
