/**
 * @file portrait-pool-edges.js
 * @description 立绘候选池匹配/轮切、双层 Blob URL 生命周期与 Shadow DOM 边缘羽化渐变计算
 */

import { getHostWindow } from '../../../shared/bridge/host.js';
import { PORTRAIT_MAP, findAltPortrait } from '../data/portraits.js';
import { getSbRoot, q } from './dom-scope.js';
import { state, saveSettings } from './state-settings.js';
import { fetchAndCachePortrait, getCustomPortraitArray } from './portrait-db.js';

const FADE_VARS = ['--fade-end-left', '--fade-start-left', '--fade-start-right', '--fade-end-right'];
const DEFAULT_FADES = ['0%', '0%', '100%', '100%'];
const PORTRAIT_BLOB_CACHE_MAX = 16;
const PORTRAIT_IMG_CACHE_MAX = 8;
const PORTRAIT_DIM_CACHE_MAX = 32;

const releaseImgEl = (img) => { if (img) try { img.src = ''; } catch { /* ignore */ } };

const portraitBlobCache = new Map();
const portraitDimCache = new Map();
const portraitImgCache = new Map();
const portraitPredecodePromises = new Map();
const deferredRevokeBlobs = new Set();

let currentPortraitUrl = '', currentPortraitNatural = { w: 0, h: 0 };
let currentPortraitBlobUrl = null, prevPortraitBlobUrl = null;
let prevBlobRevokeTimer = null, portraitResizeTimer = null, edgeCalcTimer = null;
let lastFadeKey = '', lastFadeLayer = null;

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

/** 同步估算角色立绘候选总数（消除渲染前等待导致的布局弹跳） */
export function getPortraitCountSync(name) {
  if (!name || typeof name !== 'string') return 0;
  let total = 0;
  for (const trigger of matchCustomTriggers(name)) {
    const cached = state.customPortraitCache?.[trigger];
    total += Array.isArray(cached) ? cached.length : 1;
  }
  if (Object.keys(PORTRAIT_MAP).some((k) => name.includes(k))) {
    total += 1;
    const customArr = state.customPortraitConfig?.[name] ? state.customPortraitCache?.[name] : null;
    if (Array.isArray(customArr) && customArr.length > 0) total += customArr.length;
    else if (findAltPortrait(name)) total += 1;
  }
  return total;
}

export const hasPortraitSync = (name) => getPortraitCountSync(name) > 0;

export async function getPortraitPool(name) {
  const pool = [];
  for (const trigger of matchCustomTriggers(name)) {
    const arr = await getCustomPortraitArray(trigger);
    if (arr?.length) arr.forEach((img) => pool.push({ local: img }));
  }
  const builtin = Object.entries(PORTRAIT_MAP).find(([k]) => name.includes(k));
  if (builtin) {
    pool.push({ remote: builtin[1] });
    const customArr = state.customPortraitConfig[name] ? await getCustomPortraitArray(name) : null;
    if (customArr?.length) customArr.forEach((img) => pool.push({ local: img }));
    else if (findAltPortrait(name)) pool.push({ remote: findAltPortrait(name) });
  }
  return pool;
}

export async function getPortraitCount(name) { return (await getPortraitPool(name)).length; }

export async function matchPortrait(name) {
  const pool = await getPortraitPool(name);
  if (!pool.length) return '';
  const cand = pool[Math.min(state.portraitSwitchIndex[name] || 0, pool.length - 1)];
  return cand.remote ? await fetchAndCachePortrait(cand.remote) : cand.local;
}

export async function precacheAllPortraits(name) {
  const tasks = [];
  for (const [keyword, url] of Object.entries(PORTRAIT_MAP)) {
    if (name.includes(keyword)) { tasks.push(fetchAndCachePortrait(url)); break; }
  }
  const altUrl = findAltPortrait(name);
  if (altUrl) tasks.push(fetchAndCachePortrait(altUrl));
  await Promise.all(tasks);
}

export async function switchPortraitIndex(name) {
  const count = await getPortraitCount(name);
  if (count <= 1) return false;
  state.portraitSwitchIndex[name] = ((state.portraitSwitchIndex[name] || 0) + 1) % count;
  saveSettings();
  return true;
}

function writeFadeVars(vals) {
  const layer = q('.char-portrait-layer');
  const key = vals.join('|');
  if (key === lastFadeKey && layer === lastFadeLayer) return;
  lastFadeKey = key;
  lastFadeLayer = layer || null;
  const isDefault = FADE_VARS.every((_, idx) => vals[idx] === DEFAULT_FADES[idx]);
  for (const target of [getSbRoot(), layer]) {
    if (target?.style) FADE_VARS.forEach((prop, idx) => target.style.setProperty(prop, vals[idx]));
  }
  if (layer) {
    if (isDefault) layer.removeAttribute?.('data-edge-fade');
    else layer.setAttribute?.('data-edge-fade', '1');
  }
}

/** 复制主层边缘羽化变量到背层，保证交叉淡出期间旧图遮罩稳定 */
export function copyLayerFadeVars(fromLayer, toLayer) {
  if (!toLayer?.style) return;
  const sbRoot = getSbRoot();
  for (const prop of FADE_VARS) {
    const val = fromLayer?.style?.getPropertyValue?.(prop) || sbRoot?.style?.getPropertyValue?.(prop) || '';
    if (val) toLayer.style.setProperty(prop, val);
    else toLayer.style.removeProperty(prop);
  }
  if (fromLayer?.getAttribute?.('data-edge-fade') === '1') toLayer.setAttribute?.('data-edge-fade', '1');
  else toLayer.removeAttribute?.('data-edge-fade');
}

export function clearLayerFadeVars(layer) {
  if (layer?.style?.removeProperty) for (const prop of FADE_VARS) layer.style.removeProperty(prop);
  layer?.removeAttribute?.('data-edge-fade');
  if (layer && layer === lastFadeLayer) { lastFadeKey = ''; lastFadeLayer = null; }
}

/** 设置或清理宽屏退场阶段立绘层的局部定位内联样式 */
export function setPortraitStageInline(el, pin, card = null) {
  if (!el?.style) return;
  const wide = pin && card && !card.classList.contains('portrait-focus') && (getSbRoot()?.clientWidth || card.clientWidth || 0) >= 720;
  el.style.left = wide ? '0' : '';
  el.style.right = wide ? 'auto' : '';
  el.style.width = wide ? '38%' : '';
  el.style.backgroundSize = wide && state.portraitFitMode !== 'width' ? 'contain' : '';
  if (!pin) el.style.transition = '';
}

export function resetPortraitLayerEl(el, isMain) {
  if (!el) return;
  el.classList.remove(...(isMain ? ['is-visible', 'is-entering', 'is-swapping'] : ['is-visible']));
  el.style.backgroundImage = 'none';
  setPortraitStageInline(el, false);
  clearLayerFadeVars(el);
}

export function calcPortraitEdges() {
  const layer = q('.char-portrait-layer');
  if (!layer || !currentPortraitUrl || !currentPortraitNatural.w || !currentPortraitNatural.h || state.portraitFitMode === 'width') {
    writeFadeVars(DEFAULT_FADES); return;
  }
  const rect = layer.getBoundingClientRect?.();
  const layerW = Number(rect?.width || 0);
  if (layerW < 60) return;
  const rawH = Number(rect?.height || 0);
  const layerH = rawH < 60 ? (Number(state.viewportHeight) || 380) : rawH;
  const renderW = layerH * (currentPortraitNatural.w / currentPortraitNatural.h);
  const leftPct = renderW < layerW ? (((layerW - renderW) / 2) / layerW) * 100 : 0;
  if (leftPct < 2) { writeFadeVars(DEFAULT_FADES); return; }
  const rightPct = 100 - leftPct, fadeW = Math.min(4, leftPct * 0.8);
  writeFadeVars([`${leftPct.toFixed(1)}%`, `${(leftPct + fadeW).toFixed(1)}%`, `${(rightPct - fadeW).toFixed(1)}%`, `${rightPct.toFixed(1)}%`]);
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

/** 清理背层保留指针（由 LRU 缓存与 disposePortraitCache 统一释放 Blob URL） */
export function revokePrevPortraitBlob() {
  if (prevBlobRevokeTimer) { clearTimeout(prevBlobRevokeTimer); prevBlobRevokeTimer = null; }
  prevPortraitBlobUrl = null;
  if (deferredRevokeBlobs.size > 0) flushDeferredRevokes();
}

/** 清理当前及背层立绘指针（保留 LRU 缓存以供 0ms 切回复用） */
export function revokeCurrentPortraitBlob() {
  revokePrevPortraitBlob();
  currentPortraitBlobUrl = null;
  if (deferredRevokeBlobs.size > 0) flushDeferredRevokes();
}

/** 真正卸载/销毁时释放全部缓存 Blob URL 与尺寸/解码缓存 */
export function disposePortraitCache() {
  if (prevBlobRevokeTimer) { clearTimeout(prevBlobRevokeTimer); prevBlobRevokeTimer = null; }
  const toRevoke = new Set([...portraitBlobCache.values(), ...deferredRevokeBlobs, currentPortraitBlobUrl, prevPortraitBlobUrl].filter(Boolean));
  for (const img of portraitImgCache.values()) releaseImgEl(img);
  portraitBlobCache.clear();
  portraitDimCache.clear();
  portraitImgCache.clear();
  portraitPredecodePromises.clear();
  deferredRevokeBlobs.clear();
  currentPortraitBlobUrl = null;
  prevPortraitBlobUrl = null;
  currentPortraitUrl = '';
  currentPortraitNatural = { w: 0, h: 0 };
  lastFadeKey = '';
  lastFadeLayer = null;
  for (const url of toRevoke) safeRevokeBlob(url);
}

/** 更新主层 Blob URL；切角交叉淡出时可将旧指针保留到背层淡出完成后再清理 */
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

export async function portraitToBlobUrl(url) {
  if (!url || !url.startsWith('data:')) return url;
  const cached = lruGet(portraitBlobCache, url);
  if (cached) return cached;
  try {
    const m = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(url);
    if (!m) return url;
    const data = m[2] ? atob(m[3]) : decodeURIComponent(m[3]);
    const bytes = new Uint8Array(data.length);
    for (let i = 0; i < data.length; i++) bytes[i] = data.charCodeAt(i);
    const blobUrl = URL.createObjectURL(new Blob([bytes], { type: m[1] || 'image/png' }));
    if (blobUrl && blobUrl.startsWith('blob:')) {
      lruSet(portraitBlobCache, url, blobUrl, PORTRAIT_BLOB_CACHE_MAX, (evicted) => {
        if (!evicted) return;
        if (evicted === currentPortraitBlobUrl || evicted === prevPortraitBlobUrl) deferredRevokeBlobs.add(evicted);
        else safeRevokeBlob(evicted);
      });
      return blobUrl;
    }
    return url;
  } catch { return url; }
}

/** 离屏预解码立绘纹理并缓存自然尺寸（失败时静默降级） */
export async function predecodePortrait(url) {
  if (!url || typeof url !== 'string') return null;
  const cachedDim = lruGet(portraitDimCache, url);
  const cachedImg = lruGet(portraitImgCache, url);
  if (cachedDim && cachedImg?.complete && cachedImg.naturalWidth > 0) {
    if (typeof cachedImg.decode === 'function') {
      try { await cachedImg.decode(); } catch { /* ignore */ }
    }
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
        await Promise.race([
          img.decode(),
          new Promise((resolve) => { timer = setTimeout(resolve, 1500); }),
        ]);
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
    } catch {
      /* 失败时静默降级 */
    } finally {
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

export function updatePortraitEdges(url) {
  currentPortraitUrl = url;
  if (edgeCalcTimer) { clearTimeout(edgeCalcTimer); edgeCalcTimer = null; }
  if (!url || state.portraitFitMode === 'width') {
    if (!url) currentPortraitNatural = { w: 0, h: 0 };
    writeFadeVars(DEFAULT_FADES); return;
  }
  const cachedDim = lruGet(portraitDimCache, url) ||
    (portraitBlobCache.has(url) ? lruGet(portraitDimCache, portraitBlobCache.get(url)) : null);
  if (cachedDim && cachedDim.w > 0) {
    currentPortraitNatural = cachedDim;
    calcPortraitEdges();
    edgeCalcTimer = setTimeout(() => { edgeCalcTimer = null; calcPortraitEdges(); }, 50);
    return;
  }
  const ImgCtor = getHostWindow()?.Image || (typeof Image === 'function' ? Image : null);
  if (!ImgCtor) { writeFadeVars(DEFAULT_FADES); return; }
  const img = new ImgCtor();
  img.addEventListener('load', () => {
    if (currentPortraitUrl !== url) return;
    const dim = { w: img.naturalWidth, h: img.naturalHeight };
    if (dim.w > 0 && dim.h > 0) lruSet(portraitDimCache, url, dim, PORTRAIT_DIM_CACHE_MAX);
    currentPortraitNatural = dim;
    calcPortraitEdges();
    edgeCalcTimer = setTimeout(() => { edgeCalcTimer = null; calcPortraitEdges(); }, 50);
  });
  img.src = portraitBlobCache.get(url) || url;
}

export function bindPortraitResize(disposables) {
  const hostWin = getHostWindow() || (typeof window !== 'undefined' ? window : null);
  const layer = q('.char-portrait-layer');
  let lastLayerW = 0, lastLayerH = 0;
  const scheduleCalc = () => {
    if (!currentPortraitUrl) return;
    const target = q('.char-portrait-layer') || layer;
    const rect = target?.getBoundingClientRect?.();
    const w = Number(rect?.width || 0), h = Number(rect?.height || 0);
    if (rect && w < 60) return;
    if (rect && Math.abs(w - lastLayerW) <= 1 && Math.abs(h - lastLayerH) <= 1) return;
    if (rect) { lastLayerW = w; lastLayerH = h; }
    if (portraitResizeTimer) clearTimeout(portraitResizeTimer);
    portraitResizeTimer = setTimeout(calcPortraitEdges, 80);
  };
  if (hostWin) disposables.listen(hostWin, 'resize', scheduleCalc);
  const RO = hostWin?.ResizeObserver || (typeof ResizeObserver === 'function' ? ResizeObserver : null);
  const ro = layer && RO ? new RO(scheduleCalc) : null;
  ro?.observe(layer);
  disposables.add(() => {
    ro?.disconnect();
    lastLayerW = 0;
    lastLayerH = 0;
    if (portraitResizeTimer) { clearTimeout(portraitResizeTimer); portraitResizeTimer = null; }
    if (edgeCalcTimer) { clearTimeout(edgeCalcTimer); edgeCalcTimer = null; }
    disposePortraitCache();
  });
}
