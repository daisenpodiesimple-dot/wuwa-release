/**
 * @file cg-viewer-ui.js
 * @description 全屏高清 CG 查看器 DOM 构建、序列切换、滚轮/手势/双指捏合与快捷键控制
 */

import { asElement } from '../../../shared/utils/dom.js';
import { getHostDoc, notify } from '../core/host-env.js';
import {
  cgState,
  getCgCached,
  fetchAndCacheCg,
  cacheCgBlobData,
  imgUrl,
  parseSrc,
  readCheatUnlock,
} from '../core/cg-store.js';
import {
  viewerTransformState,
  revokeViewerBlob,
  abortViewerFetch,
  cgViewerBuildList,
  cgViewerCur,
  cgViewerResetZoom,
  cgViewerSetZoom,
  cgViewerZoomAt,
  cgViewerPan,
  cgLoadImgWithProgress,
  cgViewerPreloadNeighbors,
} from './cg-viewer-loader.js';

let cgViewerList = [];
let cgViewerPos = 0;
const viewerDocCleanups = [];
const imgOutcomeHooks = {
  handleDone: null,
  handleFail: null,
};

async function cgViewerShowPos() {
  const doc = getHostDoc();
  if (!doc) return;
  const overlay = doc.getElementById('cg-viewer');
  const img = /** @type {HTMLImageElement | null} */ (doc.getElementById('cg-viewer-img'));
  const info = cgViewerCur();
  const item = cgViewerList[cgViewerPos];
  if (!overlay || !img || !info || !item) return;

  info.场景 = item.场景;
  info.编号 = item.编号;
  if (item.分类) info.分类 = item.分类;
  overlay.dataset.info = JSON.stringify(info);
  const max = cgState.cgMap.编号上限 || 2;
  const url = imgUrl(info.角色, info.形态, info.分类, item.场景, item.编号);
  const seq = (overlay._cgSeq = (overlay._cgSeq || 0) + 1);

  abortViewerFetch();
  const abort = new AbortController();
  viewerTransformState.abort = abort;

  const cached = await getCgCached(url);
  if (seq !== overlay._cgSeq) return;
  const loading = doc.getElementById('cg-v-loading');
  const spinner = /** @type {HTMLElement | null} */ (loading?.querySelector('.cg-v-spinner'));
  const loadText = loading?.querySelector('.cg-v-loading-text');

  imgOutcomeHooks.handleDone = null;
  imgOutcomeHooks.handleFail = null;

  if (cached) {
    revokeViewerBlob();
    if (loading) loading.classList.remove('show');
    img.src = cached;
  } else {
    if (loading) {
      try {
        const r = img.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) {
          loading.style.left = `${r.left}px`;
          loading.style.top = `${r.top}px`;
          loading.style.width = `${r.width}px`;
          loading.style.height = `${r.height}px`;
        }
      } catch { /* ignore */ }
      loading.classList.add('show');
    }
    const setPct = (pp) => {
      if (seq !== overlay._cgSeq) return;
      const pct = Math.max(0, Math.min(1, pp));
      if (spinner) spinner.style.background = `conic-gradient(#fbbf24 ${pct * 100}%, rgba(255,255,255,.16) 0)`;
      if (loadText) loadText.textContent = `加载中 ${Math.round(pct * 100)}%`;
    };
    setPct(0);
    cgLoadImgWithProgress(url, setPct, (blobUrl, blob) => {
      if (seq !== overlay._cgSeq) {
        if (blobUrl) { try { URL.revokeObjectURL(blobUrl); } catch { /* ignore */ } }
        return;
      }
      if (loading) loading.classList.remove('show');
      if (blobUrl && blob) {
        revokeViewerBlob();
        viewerTransformState.blobUrl = blobUrl;
        imgOutcomeHooks.handleFail = () => {
          if (seq !== overlay._cgSeq) return;
          if (viewerTransformState.blobUrl === blobUrl) viewerTransformState.blobUrl = null;
          try { URL.revokeObjectURL(blobUrl); } catch { /* ignore */ }
          img.src = url;
          fetchAndCacheCg(url);
        };
        img.src = blobUrl;
        cacheCgBlobData(url, blob);
      } else {
        revokeViewerBlob();
        const finish = () => { if (seq === overlay._cgSeq && loading) loading.classList.remove('show'); };
        imgOutcomeHooks.handleDone = finish;
        imgOutcomeHooks.handleFail = finish;
        img.src = url;
        fetchAndCacheCg(url);
      }
    }, abort.signal);
  }

  const sceneEl = doc.getElementById('cg-v-scene-name');
  const idxEl = doc.getElementById('cg-v-idx');
  if (sceneEl) sceneEl.textContent = `${item.场景} · 图 ${item.编号}/${max}（${info.分类}）`;
  if (idxEl) idxEl.textContent = `${cgViewerPos + 1}/${cgViewerList.length}`;
  cgViewerPreloadNeighbors(cgViewerList, cgViewerPos);
}

function cgViewerStep(dir) {
  if (!cgViewerList.length) return;
  cgViewerPos = (cgViewerPos + dir + cgViewerList.length) % cgViewerList.length;
  cgViewerResetZoom();
  cgViewerShowPos();
}

function cgViewerJumpScene(dir) {
  if (!cgViewerList.length) return;
  const curScene = cgViewerList[cgViewerPos].场景;
  const len = cgViewerList.length;
  for (let step = 1; step < len; step++) {
    const idx = (cgViewerPos + dir * step + len) % len;
    if (cgViewerList[idx].场景 !== curScene) {
      cgViewerPos = idx;
      cgViewerResetZoom();
      cgViewerShowPos();
      return;
    }
  }
}

function closeCgViewer(overlay) {
  overlay.classList.remove('open');
  cgViewerResetZoom();
  overlay._cgSeq = (overlay._cgSeq || 0) + 1;
  abortViewerFetch();
  getHostDoc()?.getElementById('cg-v-loading')?.classList.remove('show');
  revokeViewerBlob();
}

function ensureCgViewerDom() {
  const doc = getHostDoc();
  if (!doc || !doc.body) return null;
  let overlay = doc.getElementById('cg-viewer');
  if (overlay) return overlay;

  overlay = doc.createElement('div');
  overlay.id = 'cg-viewer';
  overlay.innerHTML =
    '<img id="cg-viewer-img" alt=""><div id="cg-v-scene-name"></div><div class="cg-v-nav">' +
    '<button type="button" id="cg-v-scene-prev" title="上一场景"><i class="fa-solid fa-angles-left"></i></button>' +
    '<button type="button" id="cg-v-zoom-out" class="cg-v-zoom-btn" title="缩小"><i class="fa-solid fa-magnifying-glass-minus"></i></button>' +
    '<button type="button" id="cg-v-prev" title="上一张"><i class="fa-solid fa-chevron-left"></i></button>' +
    '<span id="cg-v-idx">1/2</span>' +
    '<button type="button" id="cg-v-next" title="下一张"><i class="fa-solid fa-chevron-right"></i></button>' +
    '<button type="button" id="cg-v-zoom-in" class="cg-v-zoom-btn" title="放大"><i class="fa-solid fa-magnifying-glass-plus"></i></button>' +
    '<button type="button" id="cg-v-zoom-reset" class="cg-v-zoom-btn" title="还原缩放"><i class="fa-solid fa-rotate"></i></button>' +
    '<button type="button" id="cg-v-scene-next" title="下一场景"><i class="fa-solid fa-angles-right"></i></button>' +
    '</div><div id="cg-v-loading"><div class="cg-v-loading-mask"></div><div class="cg-v-loading-pill"><span class="cg-v-spinner"></span><span class="cg-v-loading-text">加载中…</span></div></div>' +
    '<button type="button" id="cg-v-close"><i class="fa-solid fa-xmark"></i></button>';
  doc.body.appendChild(overlay);

  const img = /** @type {HTMLImageElement} */ (doc.getElementById('cg-viewer-img'));
  img.addEventListener('load', () => { if (imgOutcomeHooks.handleDone) imgOutcomeHooks.handleDone(); });
  img.addEventListener('error', () => { if (imgOutcomeHooks.handleFail) imgOutcomeHooks.handleFail(); });
  overlay.addEventListener('click', (e) => {
    const t = asElement(e.target);
    if (e.target === overlay || t === overlay || (t && t.closest('#cg-v-close'))) {
      closeCgViewer(overlay);
    }
  });
  doc.getElementById('cg-v-close')?.addEventListener('click', (e) => {
    e.stopPropagation();
    closeCgViewer(overlay);
  });
  doc.getElementById('cg-v-prev')?.addEventListener('click', () => cgViewerStep(-1));
  doc.getElementById('cg-v-next')?.addEventListener('click', () => cgViewerStep(1));
  doc.getElementById('cg-v-scene-prev')?.addEventListener('click', () => cgViewerJumpScene(-1));
  doc.getElementById('cg-v-scene-next')?.addEventListener('click', () => cgViewerJumpScene(1));
  doc.getElementById('cg-v-zoom-in')?.addEventListener('click', () => cgViewerSetZoom(viewerTransformState.zoom + 0.5));
  doc.getElementById('cg-v-zoom-out')?.addEventListener('click', () => cgViewerSetZoom(viewerTransformState.zoom - 0.5));
  doc.getElementById('cg-v-zoom-reset')?.addEventListener('click', () => cgViewerResetZoom());

  overlay.addEventListener('wheel', (e) => {
    if (!overlay.classList.contains('open')) return;
    e.preventDefault();
    const now = Date.now();
    if (now - (overlay._cgWheelT || 0) < 260) return;
    overlay._cgWheelT = now;
    cgViewerStep(e.deltaY > 0 ? 1 : -1);
  }, { passive: false });

  let tStart = null;
  let tPrev = null;
  let pinch = null;
  let multiTouch = false;
  overlay.addEventListener('touchstart', (e) => {
    if (!overlay.classList.contains('open')) return;
    const ts = e.touches;
    if (ts.length >= 2) {
      multiTouch = true;
      const dx = ts[0].clientX - ts[1].clientX;
      const dy = ts[0].clientY - ts[1].clientY;
      pinch = { startDist: Math.max(Math.sqrt(dx * dx + dy * dy), 1), startZoom: viewerTransformState.zoom };
      tStart = null; tPrev = null;
      return;
    }
    if (ts[0]) { tStart = { x: ts[0].clientX, y: ts[0].clientY }; tPrev = { x: ts[0].clientX, y: ts[0].clientY }; }
  }, { passive: true });

  overlay.addEventListener('touchmove', (e) => {
    if (!overlay.classList.contains('open')) return;
    const ts = e.touches;
    if (ts.length >= 2 && pinch) {
      e.preventDefault();
      const dx = ts[0].clientX - ts[1].clientX;
      const dy = ts[0].clientY - ts[1].clientY;
      const dist = Math.max(Math.sqrt(dx * dx + dy * dy), 1);
      cgViewerZoomAt(pinch.startZoom * (dist / pinch.startDist), (ts[0].clientX + ts[1].clientX) / 2, (ts[0].clientY + ts[1].clientY) / 2);
      return;
    }
    if (ts[0] && tStart) {
      if (viewerTransformState.zoom > 1) { e.preventDefault(); cgViewerPan(ts[0].clientX - tPrev.x, ts[0].clientY - tPrev.y); }
      tPrev = { x: ts[0].clientX, y: ts[0].clientY };
    }
  }, { passive: false });

  overlay.addEventListener('touchend', (e) => {
    if (!overlay.classList.contains('open')) return;
    const ts = e.touches;
    if (multiTouch) {
      if (ts.length === 1) { tStart = { x: ts[0].clientX, y: ts[0].clientY }; tPrev = { x: ts[0].clientX, y: ts[0].clientY }; }
      else { tStart = null; tPrev = null; }
      pinch = null;
      if (ts.length === 0) multiTouch = false;
      return;
    }
    const t = e.changedTouches[0];
    if (t && viewerTransformState.zoom <= 1 && tStart) {
      const dx = t.clientX - tStart.x;
      const dy = t.clientY - tStart.y;
      if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) cgViewerStep(dx < 0 ? 1 : -1);
    }
    tStart = null; tPrev = null;
  }, { passive: true });

  let mDrag = null;
  img.addEventListener('mousedown', (e) => {
    if (!overlay.classList.contains('open') || viewerTransformState.zoom <= 1) return;
    e.preventDefault();
    mDrag = { x: e.clientX, y: e.clientY };
    img.style.cursor = 'grabbing';
  });
  const handleMouseMove = (e) => { if (!mDrag) return; cgViewerPan(e.clientX - mDrag.x, e.clientY - mDrag.y); mDrag.x = e.clientX; mDrag.y = e.clientY; };
  const handleMouseUp = () => { if (!mDrag) return; mDrag = null; img.style.cursor = viewerTransformState.zoom > 1 ? 'grab' : 'zoom-in'; };
  const handleKeyDown = (e) => {
    if (!overlay.classList.contains('open')) return;
    const tg = e.target && /** @type {HTMLElement} */ (e.target).tagName;
    if (tg === 'INPUT' || tg === 'TEXTAREA' || (e.target && /** @type {HTMLElement} */ (e.target).isContentEditable)) return;
    if (e.key === 'ArrowLeft') { e.preventDefault(); cgViewerStep(-1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); cgViewerStep(1); }
    else if (e.key === 'Escape') closeCgViewer(overlay);
  };
  doc.addEventListener('mousemove', handleMouseMove);
  doc.addEventListener('mouseup', handleMouseUp);
  doc.addEventListener('keydown', handleKeyDown);
  viewerDocCleanups.push(() => {
    doc.removeEventListener('mousemove', handleMouseMove);
    doc.removeEventListener('mouseup', handleMouseUp);
    doc.removeEventListener('keydown', handleKeyDown);
  });

  img.addEventListener('dblclick', (e) => {
    if (!overlay.classList.contains('open')) return;
    e.preventDefault();
    cgViewerSetZoom(viewerTransformState.zoom > 1 ? 1 : 2.5);
  });
  return overlay;
}

export function showCgViewer(src) {
  const overlay = ensureCgViewerDom();
  if (!overlay) return;
  const info = parseSrc(src);
  if (!info) return;
  try { cgState.cheatUnlock = readCheatUnlock(); } catch { /* ignore */ }
  cgViewerList = cgViewerBuildList(info);
  if (!cgViewerList.length) { notify('info', '当前角色没有已解锁的场景'); return; }
  overlay.dataset.info = JSON.stringify(info);
  const pos = cgViewerList.findIndex((x) => x.场景 === info.场景 && x.编号 === info.编号);
  cgViewerPos = pos < 0 ? 0 : pos;
  cgViewerResetZoom();
  cgViewerShowPos();
  overlay.classList.add('open');
}

export function destroyCgViewer() {
  abortViewerFetch();
  revokeViewerBlob();
  while (viewerDocCleanups.length) { try { viewerDocCleanups.pop()(); } catch { /* ignore */ } }
  try { getHostDoc()?.getElementById('cg-viewer')?.remove(); } catch { /* ignore */ }
}
