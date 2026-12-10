/**
 * @file cg-viewer-loader.js
 * @description 全屏高清 CG 查看器缩放/平移算法与流式字节进度加载辅助
 */

import { getHostDoc } from '../core/host-env.js';
import { fetchCgImageBlob } from '../core/cg-image-download.js';
import {
  cgState,
  cacheEpoch,
  preloadCgUrl,
  imgUrl,
  isSceneUnlocked,
} from '../core/cg-store.js';

let neighborTimer = null;
let neighborAbort = null;
export const CG_ZOOM_MAX = 4;
export const viewerTransformState = {
  zoom: 1,
  panX: 0,
  panY: 0,
  blobUrl: null,
  abort: null,
  zoomTimer: null,
  baseMetrics: null,
};

function clearZoomTimer() {
  if (viewerTransformState.zoomTimer) {
    clearTimeout(viewerTransformState.zoomTimer);
    viewerTransformState.zoomTimer = null;
  }
}

export function revokeViewerBlob() {
  if (viewerTransformState.blobUrl) {
    try { URL.revokeObjectURL(viewerTransformState.blobUrl); } catch { /* ignore */ }
    viewerTransformState.blobUrl = null;
  }
}

export function abortViewerFetch() {
  clearTimeout(neighborTimer);
  neighborTimer = null;
  neighborAbort?.abort();
  neighborAbort = null;
  clearZoomTimer();
  viewerTransformState.baseMetrics = null;
  if (viewerTransformState.abort) {
    try { viewerTransformState.abort.abort(); } catch { /* ignore */ }
    viewerTransformState.abort = null;
  }
}

export function cgViewerBuildList(info) {
  const max = cgState.cgMap.编号上限 || 2;
  const list = [];
  for (const cat of ['SFW', 'NSFW']) {
    const scenes = (cgState.cgMap.场景 && cgState.cgMap.场景[cat]) || [];
    for (const scene of scenes) {
      if (!isSceneUnlocked(info.角色, info.形态, cat, scene)) continue;
      for (let n = 1; n <= max; n++) list.push({ 场景: scene, 编号: n, 分类: cat });
    }
  }
  return list;
}

export function cgViewerCur() {
  const overlay = getHostDoc()?.getElementById('cg-viewer');
  if (!overlay || !overlay.dataset.info) return null;
  try { return JSON.parse(overlay.dataset.info); } catch { return null; }
}

export function cgViewerApplyTransform() {
  const img = getHostDoc()?.getElementById('cg-viewer-img');
  if (img) {
    img.style.transform = `translate3d(${viewerTransformState.panX}px,${viewerTransformState.panY}px,0) scale(${viewerTransformState.zoom})`;
  }
}

export function cgViewerResetZoom() {
  clearZoomTimer();
  viewerTransformState.zoom = 1;
  viewerTransformState.panX = 0;
  viewerTransformState.panY = 0;
  viewerTransformState.baseMetrics = null;
  const img = getHostDoc()?.getElementById('cg-viewer-img');
  if (img) {
    img.style.transition = 'none';
    img.style.transform = 'translate3d(0,0,0) scale(1)';
    img.style.cursor = 'zoom-in';
  }
}

export function cgViewerSetZoom(z) {
  const img = getHostDoc()?.getElementById('cg-viewer-img');
  if (!img) return;
  const clamped = Math.max(1, Math.min(CG_ZOOM_MAX, z || 1));
  if (clamped === 1) { cgViewerResetZoom(); return; }
  clearZoomTimer();
  viewerTransformState.baseMetrics = null;
  viewerTransformState.zoom = clamped;
  viewerTransformState.panX = 0;
  viewerTransformState.panY = 0;
  img.style.transition = 'transform .18s ease';
  img.style.cursor = 'grab';
  cgViewerApplyTransform();
  viewerTransformState.zoomTimer = setTimeout(() => {
    viewerTransformState.zoomTimer = null;
    if (img.isConnected !== false) img.style.transition = 'none';
  }, 200);
}

function ensureViewerBaseMetrics(img, overlay) {
  const now = Date.now();
  const src = img.currentSrc || img.src || '';
  const cached = viewerTransformState.baseMetrics;
  if (
    cached &&
    cached.img === img &&
    cached.src === src &&
    cached.baseW > 0 &&
    now - cached.lastUsed < 1200
  ) {
    cached.lastUsed = now;
    return cached;
  }
  const r = img.getBoundingClientRect();
  const z = viewerTransformState.zoom || 1;
  const baseW = z ? r.width / z : r.width;
  const baseH = z ? r.height / z : r.height;
  const metrics = {
    img,
    src,
    baseW,
    baseH,
    baseCenterX: r.left + r.width / 2 - viewerTransformState.panX,
    baseCenterY: r.top + r.height / 2 - viewerTransformState.panY,
    viewW: overlay.clientWidth,
    viewH: overlay.clientHeight,
    lastUsed: now,
  };
  viewerTransformState.baseMetrics = metrics;
  return metrics;
}

export function cgViewerZoomAt(z, mx, my) {
  const doc = getHostDoc();
  const img = doc?.getElementById('cg-viewer-img');
  const overlay = doc?.getElementById('cg-viewer');
  if (!img || !overlay) return;
  const clamped = Math.max(1, Math.min(CG_ZOOM_MAX, z || 1));
  if (clamped === 1) { cgViewerResetZoom(); return; }
  clearZoomTimer();
  const m = ensureViewerBaseMetrics(img, overlay);
  const oldZoom = viewerTransformState.zoom || 1;
  const oldW = m.baseW * oldZoom;
  const oldH = m.baseH * oldZoom;
  const relX = oldW ? 0.5 + (mx - m.baseCenterX - viewerTransformState.panX) / oldW : 0.5;
  const relY = oldH ? 0.5 + (my - m.baseCenterY - viewerTransformState.panY) / oldH : 0.5;
  const newW = m.baseW * clamped;
  const newH = m.baseH * clamped;
  const px = mx - m.baseCenterX - (relX - 0.5) * newW;
  const py = my - m.baseCenterY - (relY - 0.5) * newH;
  const maxX = Math.max(0, (newW - m.viewW) / 2);
  const maxY = Math.max(0, (newH - m.viewH) / 2);
  viewerTransformState.zoom = clamped;
  viewerTransformState.panX = Math.max(-maxX, Math.min(maxX, px));
  viewerTransformState.panY = Math.max(-maxY, Math.min(maxY, py));
  img.style.transition = 'none';
  img.style.cursor = 'grab';
  cgViewerApplyTransform();
}

export function cgViewerPan(dx, dy) {
  const doc = getHostDoc();
  const img = doc?.getElementById('cg-viewer-img');
  const overlay = doc?.getElementById('cg-viewer');
  if (!img || !overlay || viewerTransformState.zoom <= 1) return;
  const m = ensureViewerBaseMetrics(img, overlay);
  const maxX = Math.max(0, (m.baseW * viewerTransformState.zoom - m.viewW) / 2);
  const maxY = Math.max(0, (m.baseH * viewerTransformState.zoom - m.viewH) / 2);
  viewerTransformState.panX = Math.max(-maxX, Math.min(maxX, viewerTransformState.panX + dx));
  viewerTransformState.panY = Math.max(-maxY, Math.min(maxY, viewerTransformState.panY + dy));
  cgViewerApplyTransform();
}

export async function cgLoadImgWithProgress(url, reportProgress, reportDone, signal) {
  let blobUrl = null;
  try {
    const ep = cacheEpoch();
    const cbUrl = ep > 0 ? `${url}${url.includes('?') ? '&' : '?'}cb=${ep}` : url;
    const blob = await fetchCgImageBlob(cbUrl, {
      signal,
      onProgress: (loaded, total) => {
        if (!signal?.aborted && total > 0) reportProgress?.(Math.min(loaded / total, 0.99));
      },
    });
    if (signal?.aborted) return;
    blobUrl = URL.createObjectURL(blob);
    reportProgress?.(1);
    reportDone(blobUrl, blob);
  } catch {
    if (blobUrl) { try { URL.revokeObjectURL(blobUrl); } catch { /* ignore */ } }
    if (!signal?.aborted) reportDone(null, null);
  }
}

export function cgViewerPreloadNeighbors(list, curPos) {
  clearTimeout(neighborTimer);
  neighborAbort?.abort();
  const info = cgViewerCur();
  if (!info || list.length < 2) return;
  const ctrl = new AbortController();
  neighborAbort = ctrl;
  const urls = [...new Set([1, 2].filter((offset) => offset < list.length).map((offset) => {
    const item = list[(curPos + offset) % list.length];
    return imgUrl(info.角色, info.形态, item.分类 || info.分类, item.场景, item.编号);
  }))];
  neighborTimer = setTimeout(async () => {
    neighborTimer = null;
    for (const url of urls) {
      if (ctrl.signal.aborted) break;
      await preloadCgUrl(url, { signal: ctrl.signal, timeoutMs: 30000 });
    }
    if (neighborAbort === ctrl) neighborAbort = null;
  }, 600);
}
