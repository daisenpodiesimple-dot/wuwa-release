/**
 * @file portrait-stage-edges.js
 * @description 立绘舞台边缘羽化渐变计算、可取消尺寸探测与 ResizeObserver 绑定
 */

import { getHostWindow } from '../../../shared/bridge/host.js';
import { getSbRoot, q } from './dom-scope.js';
import { state } from './state-settings.js';

const FADE_VARS = ['--fade-end-left', '--fade-start-left', '--fade-start-right', '--fade-end-right'];
const DEFAULT_FADES = ['0%', '0%', '100%', '100%'];
const PORTRAIT_DIM_CACHE_MAX = 32;

const releaseImgEl = (img) => { if (img) try { img.src = ''; } catch { /* ignore */ } };

let currentPortraitUrl = '';
let currentPortraitNatural = { w: 0, h: 0 };
let portraitResizeTimer = null;
let edgeCalcTimer = null;
let lastFadeKey = '';
let lastFadeLayer = null;
/** @type {null | { cancel: () => void }} */
let pendingEdgeLoader = null;

export function cancelPendingEdgeLoader() {
  if (pendingEdgeLoader) {
    pendingEdgeLoader.cancel();
    pendingEdgeLoader = null;
  }
}

export function resetEdgeStageState() {
  cancelPendingEdgeLoader();
  if (edgeCalcTimer) { clearTimeout(edgeCalcTimer); edgeCalcTimer = null; }
  currentPortraitUrl = '';
  currentPortraitNatural = { w: 0, h: 0 };
  lastFadeKey = '';
  lastFadeLayer = null;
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

export function createEdgeUpdater({ lruGet, lruSet, portraitDimCache, portraitBlobCache, disposePortraitCache }) {
  function updatePortraitEdges(url) {
    cancelPendingEdgeLoader();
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
    let cancelled = false;
    const handleLoad = () => {
      if (cancelled || currentPortraitUrl !== url) return;
      const dim = { w: img.naturalWidth, h: img.naturalHeight };
      if (dim.w > 0 && dim.h > 0) lruSet(portraitDimCache, url, dim, PORTRAIT_DIM_CACHE_MAX);
      currentPortraitNatural = dim;
      calcPortraitEdges();
      edgeCalcTimer = setTimeout(() => { edgeCalcTimer = null; calcPortraitEdges(); }, 50);
    };
    const handleError = () => { if (!cancelled && pendingEdgeLoader?.cancel) pendingEdgeLoader = null; };
    pendingEdgeLoader = {
      cancel: () => {
        cancelled = true;
        img.removeEventListener?.('load', handleLoad);
        img.removeEventListener?.('error', handleError);
        releaseImgEl(img);
      },
    };
    img.addEventListener('load', handleLoad, { once: true });
    img.addEventListener?.('error', handleError, { once: true });
    img.src = portraitBlobCache.get(url) || url;
  }

  function bindPortraitResize(disposables) {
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
      lastLayerW = lastLayerH = 0;
      if (portraitResizeTimer) { clearTimeout(portraitResizeTimer); portraitResizeTimer = null; }
      disposePortraitCache();
    });
  }

  return { updatePortraitEdges, bindPortraitResize };
}
