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
  notify,
} from './host-env.js';
import { uiHooks } from './state.js';
import { openIdbStore } from './services/idb-kit.js';
import { fetchBlob } from './services/http-cache.js';

const CG_IMG_MEM_LIMIT = 30;
const cgImgStore = openIdbStore({ dbName: CG_DB_NAME, version: 1, storeName: CG_DB_STORE });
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
  if (imgMem.has(key)) imgMem.delete(key);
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
  return cgImgStore.open();
}

export async function getCgCached(url) {
  try {
    const key = `${cacheEpoch()}:${url}`;
    if (imgMem.has(key)) {
      const hit = imgMem.get(key);
      cgMemSet(key, hit);
      return hit;
    }
    const v = await cgImgStore.get(key);
    if (typeof v === 'string') {
      cgMemSet(key, v);
      return v;
    }
    return null;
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

export async function fetchAndCacheCg(url, opts = {}) {
  try {
    const cached = await getCgCached(url);
    if (cached) return cached;
    const key = `${cacheEpoch()}:${url}`;
    const blob = await fetchBlob(url, {
      timeoutMs: opts.timeoutMs ?? 15000,
      cache: 'no-cache',
      signal: opts.signal,
      onProgress: opts.onProgress,
    });
    const dataUrl = await blobToDataUrl(blob);
    await cgImgStore.put(key, dataUrl);
    cgMemSet(key, dataUrl);
    return dataUrl;
  } catch {
    return url;
  }
}

export async function preloadCgUrl(url, opts = {}) {
  try {
    if (await getCgCached(url)) return;
    const cbUrl = `${url}${url.includes('?') ? '&' : '?'}cb=${cacheEpoch()}`;
    const blob = await fetchBlob(cbUrl, {
      timeoutMs: opts.timeoutMs ?? 15000,
      cache: 'reload',
      signal: opts.signal,
      onProgress: opts.onProgress,
    });
    const dataUrl = await blobToDataUrl(blob);
    const key = `${cacheEpoch()}:${url}`;
    await cgImgStore.put(key, dataUrl);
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
      void cgImgStore.put(key, dataUrl);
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
    await cgImgStore.clear();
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
