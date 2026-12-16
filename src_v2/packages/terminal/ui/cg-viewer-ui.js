/**
 * @file cg-viewer-ui.js
 * @description 全屏高清 CG 查看器 DOM 构建、overlay-stack 统一接管、滚轮/手势/双指捏合与快捷键控制
 */

import { asElement, DisposableStore } from '../../../shared/utils/dom.js';
import { getHostDoc, getHostWin, notify } from '../core/host-env.js';
import { uiHooks } from '../core/state.js';
import { cgState, getCgCached, cacheCgBlobData, imgUrl, parseSrc, readCheatUnlock } from '../core/cg-store.js';
import { deleteCgCached } from '../core/cg-cache.js';
import { canHandlePanelKeyboard } from '../../../shared/utils/panel-keyboard.js';
import { getDefaultOverlayStack, pushOverlay, closeOverlay, bindOverlayStackEscape } from './kit/overlay-stack.js';
import { showToast } from './kit/toast.js';
import {
  viewerTransformState, revokeViewerBlob, abortViewerFetch, cgViewerBuildList, cgViewerCur,
  cgViewerResetZoom, cgViewerSetZoom, cgViewerZoomAt, cgViewerPan, cgLoadImgWithProgress, cgViewerPreloadNeighbors,
} from './cg-viewer-loader.js';

let cgViewerList = [];
let cgViewerPos = 0;
let domDisposables = null;
let progressRafId = 0;
const gestureState = { tStart: null, tPrev: null, pinch: null, multiTouch: false, mDrag: null };
const imgOutcomeHooks = { handleDone: null, handleFail: null };

const getRafHost = () => {
  const hw = getHostWin();
  return typeof hw?.requestAnimationFrame === 'function' ? hw : globalThis;
};

function cancelProgressRaf() {
  if (!progressRafId) return;
  try { getRafHost().cancelAnimationFrame?.(progressRafId); } catch { /* ignore */ }
  progressRafId = 0;
}

function resetGestureState() {
  Object.assign(gestureState, { tStart: null, tPrev: null, pinch: null, multiTouch: false, mDrag: null });
}

function cleanupViewerSession(overlay) {
  cancelProgressRaf();
  resetGestureState();
  cgViewerResetZoom();
  if (overlay) overlay._cgSeq = (overlay._cgSeq || 0) + 1;
  abortViewerFetch();
  getHostDoc()?.getElementById('cg-v-loading')?.classList.remove('show');
  revokeViewerBlob();
}

function closeCgViewer(reason = 'close-btn') {
  if (closeOverlay('cg-viewer', { reason })) return;
  const overlay = getHostDoc()?.getElementById('cg-viewer');
  if (overlay) overlay.classList.remove('open');
  cleanupViewerSession(overlay);
}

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

  cancelProgressRaf();
  abortViewerFetch();
  const abort = new AbortController();
  viewerTransformState.abort = abort;

  const cached = await getCgCached(url);
  if (seq !== overlay._cgSeq || abort.signal.aborted) return;
  const loading = doc.getElementById('cg-v-loading');
  const spinner = /** @type {HTMLElement | null} */ (loading?.querySelector('.cg-v-spinner'));
  const loadText = loading?.querySelector('.cg-v-loading-text');
  imgOutcomeHooks.handleDone = null;
  imgOutcomeHooks.handleFail = null;

  if (cached) {
    revokeViewerBlob();
    loading?.classList.remove('show');
    if (cached !== url) {
      imgOutcomeHooks.handleFail = () => {
        if (seq !== overlay._cgSeq) return;
        imgOutcomeHooks.handleFail = null;
        void deleteCgCached(url).then(() => {
          if (seq === overlay._cgSeq && !abort.signal.aborted) void cgViewerShowPos();
        });
      };
    }
    img.src = cached;
    cgViewerPreloadNeighbors(cgViewerList, cgViewerPos);
  } else {
    if (loading) {
      try {
        const r = img.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) {
          Object.assign(loading.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
        }
      } catch { /* ignore */ }
      loading.classList.add('show');
    }
    let latestPct = 0;
    const flushPct = () => {
      progressRafId = 0;
      if (seq !== overlay._cgSeq) return;
      if (spinner) spinner.style.background = `conic-gradient(#fbbf24 ${latestPct * 100}%, rgba(255,255,255,.16) 0)`;
      if (loadText) loadText.textContent = `加载中 ${Math.round(latestPct * 100)}%`;
    };
    const setPct = (pp) => {
      if (seq !== overlay._cgSeq) return;
      latestPct = Math.max(0, Math.min(1, pp));
      if (progressRafId) return;
      const host = getRafHost();
      if (typeof host.requestAnimationFrame === 'function') progressRafId = host.requestAnimationFrame(flushPct);
      else flushPct();
    };
    setPct(0);
    cgLoadImgWithProgress(url, setPct, (blobUrl, blob) => {
      if (seq !== overlay._cgSeq || abort.signal.aborted) {
        if (blobUrl) { try { URL.revokeObjectURL(blobUrl); } catch { /* ignore */ } }
        return;
      }
      cancelProgressRaf();
      loading?.classList.remove('show');
      if (blobUrl && blob) {
        revokeViewerBlob();
        viewerTransformState.blobUrl = blobUrl;
        imgOutcomeHooks.handleFail = () => {
          if (seq !== overlay._cgSeq) return;
          if (viewerTransformState.blobUrl === blobUrl) viewerTransformState.blobUrl = null;
          try { URL.revokeObjectURL(blobUrl); } catch { /* ignore */ }
          void deleteCgCached(url);
          loading?.classList.add('show');
          if (spinner) spinner.style.background = '';
          if (loadText) loadText.textContent = '加载失败，请重新打开';
        };
        img.src = blobUrl;
        void cacheCgBlobData(url, blob);
        cgViewerPreloadNeighbors(cgViewerList, cgViewerPos);
      } else {
        revokeViewerBlob();
        if (loading) loading.classList.add('show');
        if (spinner) spinner.style.background = '';
        if (loadText) loadText.textContent = '加载失败，请重新打开';
      }
    }, abort.signal);
  }

  const sceneEl = doc.getElementById('cg-v-scene-name');
  const idxEl = doc.getElementById('cg-v-idx');
  if (sceneEl) sceneEl.textContent = `${item.场景} · 图 ${item.编号}/${max}（${info.分类}）`;
  if (idxEl) idxEl.textContent = `${cgViewerPos + 1}/${cgViewerList.length}`;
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

function bindViewerDomListeners(overlay, img) {
  if (domDisposables) domDisposables.dispose();
  domDisposables = new DisposableStore();
  const s = domDisposables;

  s.listen(img, 'load', () => imgOutcomeHooks.handleDone?.());
  s.listen(img, 'error', () => imgOutcomeHooks.handleFail?.());
  s.delegateActions(overlay, 'click', {
    close: (e) => { e.stopPropagation(); closeCgViewer('close-btn'); },
    prev: () => cgViewerStep(-1),
    next: () => cgViewerStep(1),
    'scene-prev': () => cgViewerJumpScene(-1),
    'scene-next': () => cgViewerJumpScene(1),
    'zoom-in': () => cgViewerSetZoom(viewerTransformState.zoom + 0.5),
    'zoom-out': () => cgViewerSetZoom(viewerTransformState.zoom - 0.5),
    'zoom-reset': () => cgViewerResetZoom(),
  });
  s.listen(overlay, 'click', (e) => {
    const t = asElement(e.target);
    if (e.target === overlay || t === overlay) closeCgViewer('backdrop');
  });
  s.listen(overlay, 'wheel', (e) => {
    if (!overlay.classList.contains('open')) return;
    e.preventDefault();
    const now = Date.now();
    if (now - (overlay._cgWheelT || 0) < 260) return;
    overlay._cgWheelT = now;
    cgViewerStep(e.deltaY > 0 ? 1 : -1);
  }, { passive: false });

  s.listen(overlay, 'touchstart', (e) => {
    if (!overlay.classList.contains('open')) return;
    const ts = e.touches;
    if (ts.length >= 2) {
      gestureState.multiTouch = true;
      const dist = Math.hypot(ts[0].clientX - ts[1].clientX, ts[0].clientY - ts[1].clientY);
      gestureState.pinch = { startDist: Math.max(dist, 1), startZoom: viewerTransformState.zoom };
      gestureState.tStart = null;
      gestureState.tPrev = null;
    } else if (ts[0]) {
      gestureState.tStart = { x: ts[0].clientX, y: ts[0].clientY };
      gestureState.tPrev = { x: ts[0].clientX, y: ts[0].clientY };
    }
  }, { passive: true });

  s.listen(overlay, 'touchmove', (e) => {
    if (!overlay.classList.contains('open')) return;
    const ts = e.touches;
    if (ts.length >= 2 && gestureState.pinch) {
      e.preventDefault();
      const dist = Math.max(Math.hypot(ts[0].clientX - ts[1].clientX, ts[0].clientY - ts[1].clientY), 1);
      cgViewerZoomAt(gestureState.pinch.startZoom * (dist / gestureState.pinch.startDist), (ts[0].clientX + ts[1].clientX) / 2, (ts[0].clientY + ts[1].clientY) / 2);
      return;
    }
    if (ts[0] && gestureState.tStart && gestureState.tPrev) {
      if (viewerTransformState.zoom > 1) {
        e.preventDefault();
        cgViewerPan(ts[0].clientX - gestureState.tPrev.x, ts[0].clientY - gestureState.tPrev.y);
      }
      gestureState.tPrev = { x: ts[0].clientX, y: ts[0].clientY };
    }
  }, { passive: false });

  s.listen(overlay, 'touchend', (e) => {
    if (!overlay.classList.contains('open')) return;
    const ts = e.touches;
    if (gestureState.multiTouch) {
      gestureState.tStart = ts.length === 1 ? { x: ts[0].clientX, y: ts[0].clientY } : null;
      gestureState.tPrev = ts.length === 1 ? { x: ts[0].clientX, y: ts[0].clientY } : null;
      gestureState.pinch = null;
      if (ts.length === 0) gestureState.multiTouch = false;
      return;
    }
    const t = e.changedTouches[0];
    if (t && viewerTransformState.zoom <= 1 && gestureState.tStart) {
      const dx = t.clientX - gestureState.tStart.x;
      const dy = t.clientY - gestureState.tStart.y;
      if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) cgViewerStep(dx < 0 ? 1 : -1);
    }
    gestureState.tStart = null;
    gestureState.tPrev = null;
  }, { passive: true });

  s.listen(overlay, 'touchcancel', resetGestureState, { passive: true });
  s.listen(img, 'mousedown', (e) => {
    if (!overlay.classList.contains('open') || viewerTransformState.zoom <= 1) return;
    e.preventDefault();
    gestureState.mDrag = { x: e.clientX, y: e.clientY };
    img.style.cursor = 'grabbing';
  });
  s.listen(img, 'dblclick', (e) => {
    if (!overlay.classList.contains('open')) return;
    e.preventDefault();
    cgViewerSetZoom(viewerTransformState.zoom > 1 ? 1 : 2.5);
  });
}

function ensureCgViewerDom() {
  const doc = getHostDoc();
  if (!doc || !doc.body) return null;
  let overlay = doc.getElementById('cg-viewer');
  if (overlay) {
    if (!domDisposables || domDisposables._disposed) {
      const existingImg = /** @type {HTMLImageElement | null} */ (doc.getElementById('cg-viewer-img'));
      if (existingImg) bindViewerDomListeners(overlay, existingImg);
    }
    return overlay;
  }

  overlay = doc.createElement('div');
  overlay.id = 'cg-viewer';
  overlay.innerHTML =
    '<img id="cg-viewer-img" decoding="async" alt=""><div id="cg-v-scene-name"></div><div class="cg-v-nav">' +
    '<button type="button" id="cg-v-scene-prev" data-action="scene-prev" title="上一场景"><i class="fa-solid fa-angles-left"></i></button>' +
    '<button type="button" id="cg-v-zoom-out" data-action="zoom-out" class="cg-v-zoom-btn" title="缩小"><i class="fa-solid fa-magnifying-glass-minus"></i></button>' +
    '<button type="button" id="cg-v-prev" data-action="prev" title="上一张"><i class="fa-solid fa-chevron-left"></i></button>' +
    '<span id="cg-v-idx">1/2</span>' +
    '<button type="button" id="cg-v-next" data-action="next" title="下一张"><i class="fa-solid fa-chevron-right"></i></button>' +
    '<button type="button" id="cg-v-zoom-in" data-action="zoom-in" class="cg-v-zoom-btn" title="放大"><i class="fa-solid fa-magnifying-glass-plus"></i></button>' +
    '<button type="button" id="cg-v-zoom-reset" data-action="zoom-reset" class="cg-v-zoom-btn" title="还原缩放"><i class="fa-solid fa-rotate"></i></button>' +
    '<button type="button" id="cg-v-scene-next" data-action="scene-next" title="下一场景"><i class="fa-solid fa-angles-right"></i></button>' +
    '</div><div id="cg-v-loading"><div class="cg-v-loading-mask"></div><div class="cg-v-loading-pill"><span class="cg-v-spinner"></span><span class="cg-v-loading-text">加载中…</span></div></div>' +
    '<button type="button" id="cg-v-close" data-action="close" aria-label="关闭"><i class="fa-solid fa-xmark"></i></button>';
  // 全屏时只有终端外层的子节点可见，图鉴大图也挂在同一层。
  (doc.getElementById('fx-backdrop') || doc.body).appendChild(overlay);
  bindViewerDomListeners(overlay, /** @type {HTMLImageElement} */ (doc.getElementById('cg-viewer-img')));
  return overlay;
}

export function showCgViewer(src) {
  const doc = getHostDoc();
  const overlay = ensureCgViewerDom();
  if (!doc || !overlay) return;
  const info = parseSrc(src);
  if (!info) return;
  try { cgState.cheatUnlock = readCheatUnlock(); } catch { /* ignore */ }
  cgViewerList = cgViewerBuildList(info);
  if (!cgViewerList.length) {
    if (uiHooks.isPanelVisible?.()) showToast('当前角色没有已解锁的场景', { type: 'info' });
    else notify('info', '当前角色没有已解锁的场景');
    return;
  }

  overlay.dataset.info = JSON.stringify(info);
  const pos = cgViewerList.findIndex((x) => x.场景 === info.场景 && x.编号 === info.编号);
  cgViewerPos = pos < 0 ? 0 : pos;
  resetGestureState();
  cgViewerResetZoom();

  const img = /** @type {HTMLImageElement | null} */ (doc.getElementById('cg-viewer-img'));
  const sessionStore = new DisposableStore();
  sessionStore.listen(doc, 'mousemove', (e) => {
    if (!gestureState.mDrag) return;
    cgViewerPan(e.clientX - gestureState.mDrag.x, e.clientY - gestureState.mDrag.y);
    gestureState.mDrag.x = e.clientX;
    gestureState.mDrag.y = e.clientY;
  });
  const endDrag = () => {
    if (!gestureState.mDrag) return;
    gestureState.mDrag = null;
    if (img) img.style.cursor = viewerTransformState.zoom > 1 ? 'grab' : 'zoom-in';
  };
  sessionStore.listen(doc, 'mouseup', endDrag);
  const hw = getHostWin();
  if (hw && hw !== doc && typeof hw.addEventListener === 'function') sessionStore.listen(hw, 'blur', endDrag);
  sessionStore.listen(doc, 'keydown', (e) => {
    if (!overlay.classList.contains('open') || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
    const targetEl = asElement(e.target);
    const tg = targetEl?.tagName;
    if (tg === 'INPUT' || tg === 'TEXTAREA' || targetEl?.isContentEditable) return;
    e.preventDefault();
    cgViewerStep(e.key === 'ArrowLeft' ? -1 : 1);
  });
  bindOverlayStackEscape(sessionStore, {
    doc,
    isActive: () => overlay.classList.contains('open') && canHandlePanelKeyboard(overlay) && getDefaultOverlayStack().getTop()?.id === 'cg-viewer',
  });

  pushOverlay({
    id: 'cg-viewer',
    el: overlay,
    kind: 'lightbox',
    layer: 'host-viewer',
    openClass: 'open',
    removeOnClose: false,
    lockScrollEl: doc.body,
    disposables: sessionStore,
    onClose: () => cleanupViewerSession(overlay),
  });
  cgViewerShowPos();
}

export function destroyCgViewer() {
  closeOverlay('cg-viewer', { immediate: true, restoreFocus: false });
  cleanupViewerSession(getHostDoc()?.getElementById('cg-viewer'));
  if (domDisposables) { domDisposables.dispose(); domDisposables = null; }
  try { getHostDoc()?.getElementById('cg-viewer')?.remove(); } catch { /* ignore */ }
}
