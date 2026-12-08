/**
 * @file cg-viewer-loader.js
 * @description 全屏高清 CG 查看器缩放/平移算法与流式字节进度加载辅助
 */

import { getHostDoc } from '../core/host-env.js';
import {
  cgState,
  cacheEpoch,
  preloadCgUrl,
  imgUrl,
  isSceneUnlocked,
} from '../core/cg-store.js';

export const CG_ZOOM_MAX = 4;
export const viewerTransformState = {
  zoom: 1,
  panX: 0,
  panY: 0,
  blobUrl: null,
  abort: null,
  zoomTimer: null,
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
  clearZoomTimer();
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
    img.style.transform = `translate(${viewerTransformState.panX}px,${viewerTransformState.panY}px) scale(${viewerTransformState.zoom})`;
  }
}

export function cgViewerResetZoom() {
  clearZoomTimer();
  viewerTransformState.zoom = 1;
  viewerTransformState.panX = 0;
  viewerTransformState.panY = 0;
  const img = getHostDoc()?.getElementById('cg-viewer-img');
  if (img) {
    img.style.transition = 'none';
    img.style.transform = 'translate(0,0) scale(1)';
    img.style.cursor = 'zoom-in';
  }
}

export function cgViewerSetZoom(z) {
  const img = getHostDoc()?.getElementById('cg-viewer-img');
  if (!img) return;
  const clamped = Math.max(1, Math.min(CG_ZOOM_MAX, z || 1));
  if (clamped === 1) { cgViewerResetZoom(); return; }
  clearZoomTimer();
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

export function cgViewerZoomAt(z, mx, my) {
  const doc = getHostDoc();
  const img = doc?.getElementById('cg-viewer-img');
  const overlay = doc?.getElementById('cg-viewer');
  if (!img || !overlay) return;
  const clamped = Math.max(1, Math.min(CG_ZOOM_MAX, z || 1));
  if (clamped === 1) { cgViewerResetZoom(); return; }
  clearZoomTimer();
  const r0 = img.getBoundingClientRect();
  const relX = r0.width ? (mx - r0.left) / r0.width : 0.5;
  const relY = r0.height ? (my - r0.top) / r0.height : 0.5;
  viewerTransformState.zoom = clamped;
  viewerTransformState.panX = 0;
  viewerTransformState.panY = 0;
  img.style.transition = 'none';
  cgViewerApplyTransform();
  const r1 = img.getBoundingClientRect();
  let px = mx - relX * r1.width - r1.left;
  let py = my - relY * r1.height - r1.top;
  const maxX = Math.max(0, (r1.width - overlay.clientWidth) / 2);
  const maxY = Math.max(0, (r1.height - overlay.clientHeight) / 2);
  viewerTransformState.panX = Math.max(-maxX, Math.min(maxX, px));
  viewerTransformState.panY = Math.max(-maxY, Math.min(maxY, py));
  cgViewerApplyTransform();
  img.style.cursor = 'grab';
}

export function cgViewerPan(dx, dy) {
  const doc = getHostDoc();
  const img = doc?.getElementById('cg-viewer-img');
  const overlay = doc?.getElementById('cg-viewer');
  if (!img || !overlay || viewerTransformState.zoom <= 1) return;
  const r = img.getBoundingClientRect();
  const maxX = Math.max(0, (r.width - overlay.clientWidth) / 2);
  const maxY = Math.max(0, (r.height - overlay.clientHeight) / 2);
  viewerTransformState.panX = Math.max(-maxX, Math.min(maxX, viewerTransformState.panX + dx));
  viewerTransformState.panY = Math.max(-maxY, Math.min(maxY, viewerTransformState.panY + dy));
  cgViewerApplyTransform();
}

export async function cgLoadImgWithProgress(url, reportProgress, reportDone, signal) {
  let blobUrl = null;
  try {
    const cbUrl = `${url}${url.includes('?') ? '&' : '?'}cb=${cacheEpoch()}`;
    const res = await fetch(cbUrl, { signal, cache: 'reload' });
    if (!res.ok || !res.body) { reportDone(null, null); return; }
    const total = parseInt(res.headers.get('content-length') || '0', 10) || 0;
    const reader = res.body.getReader();
    const chunks = [];
    let received = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) { chunks.push(value); received += value.length; }
      if (total > 0 && reportProgress) reportProgress(Math.min(received / total, 1));
    }
    const ctype = res.headers.get('content-type') || '';
    const type = /^image\//i.test(ctype) ? ctype : 'image/webp';
    const blob = new Blob(chunks, { type });
    blobUrl = URL.createObjectURL(blob);
    if (reportProgress) reportProgress(1);
    reportDone(blobUrl, blob);
  } catch {
    if (blobUrl) { try { URL.revokeObjectURL(blobUrl); } catch { /* ignore */ } }
    reportDone(null, null);
  }
}

export function cgViewerPreloadNeighbors(list, curPos) {
  const info = cgViewerCur();
  if (!info || !list.length) return;
  const len = list.length;
  for (let i = 1; i <= 2; i++) {
    const item = list[(curPos + i) % len];
    if (item) preloadCgUrl(imgUrl(info.角色, info.形态, item.分类 || info.分类, item.场景, item.编号));
  }
}
