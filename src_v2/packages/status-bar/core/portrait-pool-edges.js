/**
 * @file portrait-pool-edges.js
 * @description 立绘候选池匹配/轮切与 Blob URL / 纹理预解码生命周期管理（并重导出舞台边缘工具）
 */

import { resolvePlotWeightFromStat, storyPortraitStage } from '../../../shared/contracts/actor-identity.js';
import { getData } from './mvu-service.js';
import { getHostWindow } from '../../../shared/bridge/host.js';
import { PORTRAIT_MAP, findBuiltinPortraitKey, findAltPortrait } from '../data/portraits.js';
import { state, saveSettings } from './state-settings.js';
import { fetchAndCachePortrait, getCustomPortraitArray } from './portrait-db.js';
import {
  calcPortraitEdges,
  clearLayerFadeVars,
  copyLayerFadeVars,
  createEdgeUpdater,
  resetEdgeStageState,
  resetPortraitLayerEl,
  setPortraitStageInline,
} from './portrait-stage-edges.js';

export {
  calcPortraitEdges,
  clearLayerFadeVars,
  copyLayerFadeVars,
  resetPortraitLayerEl,
  setPortraitStageInline,
};

const PORTRAIT_BLOB_CACHE_MAX = 16;
const PORTRAIT_IMG_CACHE_MAX = 8;
const PORTRAIT_DIM_CACHE_MAX = 32;

const releaseImgEl = (img) => { if (img) try { img.src = ''; } catch { /* ignore */ } };
const isBlobLike = (val) =>
  Boolean(val && typeof val === 'object' && typeof val.size === 'number' && typeof val.slice === 'function');

const portraitBlobCache = new Map();
const portraitDimCache = new Map();
const portraitImgCache = new Map();
const portraitPredecodePromises = new Map();
const deferredRevokeBlobs = new Set();

let currentPortraitBlobUrl = null;
let prevPortraitBlobUrl = null;
let prevBlobRevokeTimer = null;

function lruGet(cache, key) {
  if (!key || !cache.has(key)) return undefined;
  const val = cache.get(key);
  cache.delete(key);
  cache.set(key, val);
  return val;
}

function lruSet(cache, key, val, max, onEvict) {
  if (!key) return;
  if (cache.has(key)) {
    const old = cache.get(key);
    cache.delete(key);
    if (old !== val) onEvict?.(old);
  }
  cache.set(key, val);
  while (cache.size > max) {
    const oldestKey = cache.keys().next().value;
    const evicted = cache.get(oldestKey);
    cache.delete(oldestKey);
    onEvict?.(evicted);
  }
}

function matchCustomTriggers(name) {
  if (!name) return [];
  return Object.keys(state.customAddedPortraits || {}).filter((t) =>
    state.customAddedPortraits[t] && t.split(/\s+/).filter(Boolean).some((w) => name.includes(w))
  );
}

function customPortraitKey(name, builtinKey) {
  if (state.customPortraitConfig?.[name]) return name;
  return state.customPortraitConfig?.[builtinKey] ? builtinKey : '';
}

function cachedPortraitCount(key) {
  const cached = key && state.customPortraitCache?.[key];
  return Array.isArray(cached) ? cached.length : Number(Boolean(cached));
}

/** 同步估算角色立绘候选总数（消除渲染前等待导致的布局弹跳） */
export function getPortraitCountSync(name) {
  if (!name || typeof name !== 'string') return 0;
  let total = 0;
  for (const trigger of matchCustomTriggers(name)) {
    const cached = state.customPortraitCache?.[trigger];
    total += Array.isArray(cached) ? cached.length : 1;
  }
  const builtinKey = findBuiltinPortraitKey(name);
  if (builtinKey) {
    total += 1;
    const customKey = customPortraitKey(name, builtinKey);
    const count = cachedPortraitCount(customKey);
    if (count) total += count;
    else if (findAltPortrait(name)) total += 1;
  }
  return total;
}

export const hasPortraitSync = (name) => getPortraitCountSync(name) > 0;

// 仅暴露官方形态编号，不把玩家自定义图片或存储内容传给行迹。
export function getPortraitStage(name, weight) {
  const stage = storyPortraitStage(name, weight);
  if (stage === null) return null;
  const key = findBuiltinPortraitKey(name);
  // 存档可能来自其他设备，只有本机确实有自定义图时才隐藏官方轮换。
  if (cachedPortraitCount(customPortraitKey(name, key))) return stage;
  const choice = state.portraitStageChoice[key];
  if (choice?.stage === stage && (choice.index === 0 || choice.index === 1)) return choice.index;
  return stage;
}

function selectedIndex(name, pool, weight) {
  const index = Math.min(state.portraitSwitchIndex[name] || 0, pool.length - 1);
  const stage = getPortraitStage(name, weight);
  if (stage === null || pool[index]?.local) return index;
  const official = pool.findIndex((item) => item.stage === stage);
  return official < 0 ? index : official;
}

export async function getPortraitPool(name, weight = resolvePlotWeightFromStat(getData())) {
  const pool = [];
  for (const trigger of matchCustomTriggers(name)) {
    const arr = await getCustomPortraitArray(trigger);
    if (arr?.length) arr.forEach((img) => pool.push({ local: img }));
  }
  const builtinKey = findBuiltinPortraitKey(name);
  if (builtinKey) {
    const alt = findAltPortrait(name);
    const customKey = customPortraitKey(name, builtinKey);
    const customArr = customKey ? await getCustomPortraitArray(customKey) : null;
    if (customArr?.length) {
      const useAlt = alt && storyPortraitStage(name, weight) === 1;
      pool.push({ remote: useAlt ? alt : PORTRAIT_MAP[builtinKey] });
      customArr.forEach((img) => pool.push({ local: img }));
    } else {
      pool.push({ remote: PORTRAIT_MAP[builtinKey], stage: 0 });
      if (alt) pool.push({ remote: alt, stage: 1 });
    }
  }
  return pool;
}

export async function getPortraitCount(name) { return (await getPortraitPool(name, 0)).length; }

export async function matchPortrait(name, sd) {
  const weight = resolvePlotWeightFromStat(sd ?? getData());
  const pool = await getPortraitPool(name, weight);
  if (!pool.length) return '';
  const cand = pool[selectedIndex(name, pool, weight)];
  return cand.remote ? await fetchAndCachePortrait(cand.remote) : cand.local;
}

export async function precacheAllPortraits(name) {
  const tasks = [];
  const builtinKey = findBuiltinPortraitKey(name);
  if (builtinKey) tasks.push(fetchAndCachePortrait(PORTRAIT_MAP[builtinKey]));
  const altUrl = findAltPortrait(name);
  if (altUrl) tasks.push(fetchAndCachePortrait(altUrl));
  await Promise.all(tasks);
}

export async function switchPortraitIndex(name, sd) {
  const weight = resolvePlotWeightFromStat(sd ?? getData());
  const pool = await getPortraitPool(name, weight);
  if (pool.length <= 1) return false;
  const next = (selectedIndex(name, pool, weight) + 1) % pool.length;
  state.portraitSwitchIndex[name] = next;
  const stage = storyPortraitStage(name, weight);
  if (stage !== null) {
    const key = findBuiltinPortraitKey(name);
    if (pool[next].stage != null) state.portraitStageChoice[key] = { stage, index: pool[next].stage };
    else delete state.portraitStageChoice[key];
  }
  saveSettings();
  return true;
}

function safeRevokeBlob(url) {
  if (!url || typeof url !== 'string' || !url.startsWith('blob:')) return;
  try { if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(url); } catch { /* ignore */ }
}

function flushDeferredRevokes() {
  for (const url of [...deferredRevokeBlobs]) {
    if (url !== currentPortraitBlobUrl && url !== prevPortraitBlobUrl) {
      deferredRevokeBlobs.delete(url);
      safeRevokeBlob(url);
    }
  }
}

export function revokePrevPortraitBlob() {
  if (prevBlobRevokeTimer) { clearTimeout(prevBlobRevokeTimer); prevBlobRevokeTimer = null; }
  prevPortraitBlobUrl = null;
  if (deferredRevokeBlobs.size > 0) flushDeferredRevokes();
}

export function revokeCurrentPortraitBlob() {
  revokePrevPortraitBlob();
  currentPortraitBlobUrl = null;
  if (deferredRevokeBlobs.size > 0) flushDeferredRevokes();
}

export function disposePortraitCache() {
  resetEdgeStageState();
  if (prevBlobRevokeTimer) { clearTimeout(prevBlobRevokeTimer); prevBlobRevokeTimer = null; }
  const toRevoke = new Set([...portraitBlobCache.values(), ...deferredRevokeBlobs, currentPortraitBlobUrl, prevPortraitBlobUrl].filter(Boolean));
  for (const img of portraitImgCache.values()) releaseImgEl(img);
  portraitBlobCache.clear();
  portraitDimCache.clear();
  portraitImgCache.clear();
  portraitPredecodePromises.clear();
  deferredRevokeBlobs.clear();
  currentPortraitBlobUrl = prevPortraitBlobUrl = null;
  for (const url of toRevoke) safeRevokeBlob(url);
}

export function setCurrentPortraitBlobUrl(url, opts = {}) {
  const next = url && url.startsWith('blob:') ? url : null;
  const retainPrevMs = Number(opts?.retainPrevMs || 0);
  if (retainPrevMs > 0 && currentPortraitBlobUrl && currentPortraitBlobUrl !== next) {
    if (prevBlobRevokeTimer) { clearTimeout(prevBlobRevokeTimer); prevBlobRevokeTimer = null; }
    prevPortraitBlobUrl = currentPortraitBlobUrl;
    currentPortraitBlobUrl = next;
    if (deferredRevokeBlobs.size > 0) flushDeferredRevokes();
    prevBlobRevokeTimer = setTimeout(() => { prevBlobRevokeTimer = null; revokePrevPortraitBlob(); }, retainPrevMs);
    return;
  }
  revokePrevPortraitBlob();
  currentPortraitBlobUrl = next;
  if (deferredRevokeBlobs.size > 0) flushDeferredRevokes();
}

function cacheBlobEntry(cacheKey, blobObj) {
  const blobUrl = URL.createObjectURL(blobObj);
  if (!blobUrl || !blobUrl.startsWith('blob:')) return '';
  lruSet(portraitBlobCache, cacheKey, blobUrl, PORTRAIT_BLOB_CACHE_MAX, (evicted) => {
    if (!evicted) return;
    if (evicted === currentPortraitBlobUrl || evicted === prevPortraitBlobUrl) deferredRevokeBlobs.add(evicted);
    else safeRevokeBlob(evicted);
  });
  return blobUrl;
}

/** 将立绘源（IndexedDB Blob / 旧 DataURL 字符串 / 远程 URL）转为零拷贝或缓存 Blob URL */
export async function portraitToBlobUrl(source) {
  if (!source) return '';
  if (isBlobLike(source)) {
    const cached = lruGet(portraitBlobCache, source);
    if (cached) return cached;
    try { return cacheBlobEntry(source, source) || ''; } catch { return ''; }
  }
  if (typeof source !== 'string' || !source.startsWith('data:')) return source;
  const cached = lruGet(portraitBlobCache, source);
  if (cached) return cached;
  try {
    const m = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(source);
    if (!m) return source;
    const data = m[2] ? atob(m[3]) : decodeURIComponent(m[3]);
    const bytes = new Uint8Array(data.length);
    for (let i = 0; i < data.length; i++) bytes[i] = data.charCodeAt(i);
    return cacheBlobEntry(source, new Blob([bytes], { type: m[1] || 'image/png' })) || source;
  } catch {
    return source;
  }
}

export async function predecodePortrait(url) {
  if (!url || typeof url !== 'string') return null;
  const cachedDim = lruGet(portraitDimCache, url);
  const cachedImg = lruGet(portraitImgCache, url);
  if (cachedDim && cachedImg?.complete && cachedImg.naturalWidth > 0) {
    if (typeof cachedImg.decode === 'function') { try { await cachedImg.decode(); } catch { /* ignore */ } }
    return cachedDim;
  }
  if (portraitPredecodePromises.has(url)) return portraitPredecodePromises.get(url);
  const ImgCtor = getHostWindow()?.Image || (typeof Image === 'function' ? Image : null);
  if (!ImgCtor) return cachedDim || null;

  const task = (async () => {
    const img = cachedImg || new ImgCtor();
    if ('decoding' in img) img.decoding = 'async';
    let timer = null;
    try {
      if (typeof img.decode === 'function') {
        if (!cachedImg || img.src !== url) img.src = url;
        await Promise.race([img.decode(), new Promise((resolve) => { timer = setTimeout(resolve, 1500); })]);
      } else {
        await new Promise((resolve) => {
          let done = false;
          const finish = () => { if (!done) { done = true; resolve(); } };
          img.addEventListener?.('load', finish, { once: true });
          img.addEventListener?.('error', finish, { once: true });
          if (!cachedImg || img.src !== url) img.src = url;
          if (img.complete) finish();
          else timer = setTimeout(finish, 1500);
        });
      }
    } catch { /* ignore */ } finally {
      if (timer) clearTimeout(timer);
    }
    const w = Number(img.naturalWidth || 0), h = Number(img.naturalHeight || 0);
    if (w > 0 && h > 0) {
      const dim = { w, h };
      lruSet(portraitDimCache, url, dim, PORTRAIT_DIM_CACHE_MAX);
      lruSet(portraitImgCache, url, img, PORTRAIT_IMG_CACHE_MAX, releaseImgEl);
      return dim;
    }
    return lruGet(portraitDimCache, url) || null;
  })();

  portraitPredecodePromises.set(url, task);
  try { return await task; } finally { portraitPredecodePromises.delete(url); }
}

const { updatePortraitEdges, bindPortraitResize } = createEdgeUpdater({
  lruGet,
  lruSet,
  portraitDimCache,
  portraitBlobCache,
  disposePortraitCache,
});

export { updatePortraitEdges, bindPortraitResize };
