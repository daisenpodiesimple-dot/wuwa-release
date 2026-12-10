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
  getHostWin,
  safeLocalStorage,
  notify,
} from './host-env.js';
import { uiHooks } from './state.js';
import { openIdbStore } from './services/idb-kit.js';
import { createManagedBlobUrlPool } from './services/http-cache.js';
import { fetchCgImageBlob, isValidCgBlob } from './cg-image-download.js';
import { registerRuntimeResettable } from './services/store-kit.js';

const CG_IMG_MEM_LIMIT = 48;
const cgImgStore = openIdbStore({ dbName: CG_DB_NAME, version: 1, storeName: CG_DB_STORE });
const cgBlobPool = createManagedBlobUrlPool();
const cgInflight = new Map();
const cgControllers = new Set();
let cgCacheGen = 0;
let unregCgReset = null;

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

function unregisterCgReset() {
  if (unregCgReset) {
    const fn = unregCgReset;
    unregCgReset = null;
    fn();
  }
}

export function disposeCgCache() {
  cgCacheGen++;
  for (const ctrl of cgControllers) ctrl.abort();
  cgControllers.clear();
  cgInflight.clear();
  cgBlobPool.revokeAll();
  unregisterCgReset();
}

function ensureCgResetRegistered() {
  if (!unregCgReset) {
    unregCgReset = registerRuntimeResettable('terminal:cg-cache', disposeCgCache, { scope: 'teardown' });
  }
}

function touchPoolLru(key) {
  const val = cgBlobPool.map.get(key);
  if (!val) return '';
  cgBlobPool.map.delete(key);
  cgBlobPool.map.set(key, val);
  return val;
}

function cgPoolSet(key, blob, gen = cgCacheGen) {
  if (gen !== cgCacheGen || !blob) return '';
  ensureCgResetRegistered();
  const url = cgBlobPool.create(key, blob);
  while (cgBlobPool.map.size > CG_IMG_MEM_LIMIT) {
    const oldest = cgBlobPool.map.keys().next().value;
    if (oldest === undefined) break;
    cgBlobPool.revoke(oldest);
  }
  return url;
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
        if (typeof Blob !== 'undefined' && blob instanceof Blob && blob.size > 0) return blob;
      }
    } catch { /* fallback below when fetch is mocked in tests */ }
  }
  const m = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(dataUrl);
  if (!m || typeof Blob === 'undefined') return null;
  const mime = m[1] || 'image/png';
  if (m[2] && typeof Buffer !== 'undefined') return new Blob([Buffer.from(m[3], 'base64')], { type: mime });
  return null;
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

export async function deleteCgCached(url) {
  const key = `${cacheEpoch()}:${url}`;
  cgBlobPool.revoke(key);
  try { await cgImgStore.delete(key); } catch { /* unavailable IDB */ }
}

export async function getCgCached(url) {
  try {
    const gen = cgCacheGen;
    const key = `${cacheEpoch()}:${url}`;
    if (cgBlobPool.has(key)) return touchPoolLru(key);
    const value = await cgImgStore.get(key);
    if (gen !== cgCacheGen || !value) return null;
    const blob = typeof value === 'string' ? await dataUrlToBlob(value) : value;
    if (!(await isValidCgBlob(blob))) {
      if (gen === cgCacheGen) await deleteCgCached(url);
      return null;
    }
    return cgPoolSet(key, blob, gen) || null;
  } catch { return null; }
}

async function downloadAndStoreCg(url, key, opts = {}) {
  const gen = cgCacheGen;
  if (opts.signal?.aborted) return null;
  const cached = await getCgCached(url);
  if (gen !== cgCacheGen || opts.signal?.aborted) return null;
  if (cached) return cached;
  const ctrl = new AbortController();
  const onAbort = () => ctrl.abort();
  opts.signal?.addEventListener('abort', onAbort, { once: true });
  cgControllers.add(ctrl);
  try {
    const ep = cacheEpoch();
    const fetchUrl = ep > 0 ? `${url}${url.includes('?') ? '&' : '?'}cb=${ep}` : url;
    const blob = await fetchCgImageBlob(fetchUrl, { ...opts, signal: ctrl.signal });
    if (gen !== cgCacheGen || ctrl.signal.aborted) return null;
    await cgImgStore.put(key, blob);
    return cgPoolSet(key, blob, gen) || null;
  } finally {
    cgControllers.delete(ctrl);
    opts.signal?.removeEventListener('abort', onAbort);
  }
}

function runSharedCgFetch(url, opts = {}) {
  const key = `${cacheEpoch()}:${url}`;
  const canShare = !opts.signal && !opts.onProgress;
  if (canShare && cgInflight.has(key)) return cgInflight.get(key);
  const task = downloadAndStoreCg(url, key, opts);
  if (!canShare) return task;
  cgInflight.set(key, task);
  return task.finally(() => {
    if (cgInflight.get(key) === task) cgInflight.delete(key);
  });
}

export async function fetchAndCacheCg(url, opts = {}) {
  try {
    return (await runSharedCgFetch(url, opts)) || url;
  } catch {
    return url;
  }
}

export async function preloadCgUrl(url, opts = {}) {
  try {
    await runSharedCgFetch(url, opts);
  } catch {
    // ignore
  }
}

export async function cacheCgBlobData(url, blob) {
  if (!url || !blob) return;
  const gen = cgCacheGen;
  const key = `${cacheEpoch()}:${url}`;
  if (!(await isValidCgBlob(blob)) || gen !== cgCacheGen) return;
  cgPoolSet(key, blob, gen);
  try { await cgImgStore.put(key, blob); } catch { /* unavailable IDB */ }
}

export async function clearCgImgCache() {
  try {
    safeLocalStorage()?.setItem('CG_CACHE_EPOCH', String(cacheEpoch() + 1));
  } catch {
    // ignore
  }
  disposeCgCache();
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
