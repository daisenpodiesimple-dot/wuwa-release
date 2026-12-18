/**
 * @file panel-position.js
 * @description 世界书主面板视口居中、窄屏水平锁定拖拽与窗口缩放重夹紧（免疫宿主 html 0px 塌陷）
 */

import { asElement } from '../../../shared/utils/dom.js';
import { getHostDoc, getHostWin } from '../core/host-env.js';
import { wbFloatViewport } from './float-monitor.js';

const PAD_X = 12;
const PAD_Y = 12;
const NARROW_LOCK_W = 640;
const SKIP_DRAG_SEL = 'button, input, textarea, select, a, [data-action]';

/** 纯函数：计算世界书主面板在当前视口内的安全拖拽范围（窄屏强制水平居中） */
export function computeSwitcherPanelBounds(vp, panelW, panelH) {
  const vw = Math.max(240, Math.round(Number(vp?.w) || 800));
  const vh = Math.max(240, Math.round(Number(vp?.h) || 600));
  const w = Math.max(120, Math.round(Number(panelW) || 400));
  const h = Math.max(120, Math.round(Number(panelH) || 480));
  const centerX = Math.max(8, Math.round((vw - w) / 2));
  const lockCenterX = vw <= NARROW_LOCK_W || vw - w <= PAD_X * 2 + 8;
  const minLeft = lockCenterX ? centerX : PAD_X;
  const maxLeft = lockCenterX ? centerX : Math.max(PAD_X, vw - w - PAD_X);
  const minTop = PAD_Y;
  const maxTop = Math.max(PAD_Y, vh - h - PAD_Y);
  return { vw, vh, w, h, centerX, lockCenterX, minLeft, maxLeft, minTop, maxTop };
}

/** 将已拖拽过的世界书主面板夹紧在可见视口安全区内 */
export function clampSwitcherPanel(panelEl) {
  if (!panelEl?.classList?.contains?.('wb-custom-pos')) return null;
  const rect = panelEl.getBoundingClientRect?.();
  if (!rect || rect.width <= 0 || rect.height <= 0) return null;
  const b = computeSwitcherPanelBounds(wbFloatViewport(), rect.width, rect.height);
  const rawL = Number.isFinite(parseFloat(panelEl.style.left)) ? parseFloat(panelEl.style.left) : rect.left;
  const rawT = Number.isFinite(parseFloat(panelEl.style.top)) ? parseFloat(panelEl.style.top) : rect.top;
  const left = Math.round(Math.max(b.minLeft, Math.min(rawL, b.maxLeft)));
  const top = Math.round(Math.max(b.minTop, Math.min(rawT, b.maxTop)));
  panelEl.style.left = `${left}px`;
  panelEl.style.top = `${top}px`;
  return { left, top, bounds: b };
}

/** 将世界书主面板恢复为视口正中默认态 */
export function resetSwitcherPanelCenter(panelEl) {
  if (!panelEl?.classList) return;
  panelEl.classList.remove('wb-custom-pos', 'is-dragging');
  panelEl.style.left = '';
  panelEl.style.top = '';
}

/** 绑定世界书主面板顶栏/抓手拖拽、双击回中与视口缩放自动重夹紧 */
export function bindSwitcherPanelDrag(store, panelEl) {
  const W = getHostWin();
  const doc = panelEl?.ownerDocument || getHostDoc();
  if (!store || !panelEl || !doc) return;

  const handles = [
    panelEl.querySelector?.('.wb-sheet-grabber'),
    panelEl.querySelector?.('.wb-panel-head'),
  ].filter(Boolean);
  if (!handles.length) return;

  let activePtrId = null;
  let startX = 0;
  let startY = 0;
  let origLeft = 0;
  let origTop = 0;
  let moved = false;
  let lastTapAt = 0;

  const stopDrag = () => {
    if (activePtrId === null) return;
    activePtrId = null;
    panelEl.classList.remove('is-dragging');
    if (moved) clampSwitcherPanel(panelEl);
    moved = false;
  };

  for (const handle of handles) {
    store.listen(handle, 'pointerdown', (ev) => {
      const target = asElement(ev.target);
      if (target?.closest?.(SKIP_DRAG_SEL)) return;
      if (ev.button !== undefined && ev.button !== 0) return;
      if (panelEl.classList.contains('is-closing')) return;
      const rect = panelEl.getBoundingClientRect?.();
      if (!rect || rect.width <= 0) return;
      activePtrId = ev.pointerId ?? 'mouse';
      startX = ev.clientX;
      startY = ev.clientY;
      origLeft = Math.round(rect.left);
      origTop = Math.round(rect.top);
      moved = false;
    });

    store.listen(handle, 'dblclick', (ev) => {
      if (asElement(ev.target)?.closest?.(SKIP_DRAG_SEL)) return;
      if (panelEl.classList.contains('wb-custom-pos')) resetSwitcherPanelCenter(panelEl);
    });
  }

  store.listen(doc, 'pointermove', (ev) => {
    if (activePtrId === null) return;
    if (ev.pointerId !== undefined && activePtrId !== 'mouse' && ev.pointerId !== activePtrId) return;
    const dx = ev.clientX - startX;
    const dy = ev.clientY - startY;
    if (!moved && Math.abs(dx) < 4 && Math.abs(dy) < 4) return;
    if (!moved) {
      moved = true;
      panelEl.classList.add('wb-custom-pos', 'is-dragging');
    }
    const rect = panelEl.getBoundingClientRect?.();
    const b = computeSwitcherPanelBounds(wbFloatViewport(), rect?.width || panelEl.offsetWidth, rect?.height || panelEl.offsetHeight);
    const nl = Math.round(Math.max(b.minLeft, Math.min(origLeft + dx, b.maxLeft)));
    const nt = Math.round(Math.max(b.minTop, Math.min(origTop + dy, b.maxTop)));
    panelEl.style.left = `${nl}px`;
    panelEl.style.top = `${nt}px`;
  });

  store.listen(doc, 'pointerup', (ev) => {
    if (activePtrId === null) return;
    if (ev.pointerId !== undefined && activePtrId !== 'mouse' && ev.pointerId !== activePtrId) return;
    const wasTap = !moved && ev.pointerType !== 'mouse';
    stopDrag();
    if (wasTap) {
      const now = Date.now();
      if (now - lastTapAt < 320 && panelEl.classList.contains('wb-custom-pos')) {
        lastTapAt = 0;
        resetSwitcherPanelCenter(panelEl);
      } else {
        lastTapAt = now;
      }
    }
  });
  store.listen(doc, 'pointercancel', stopDrag);

  const onViewportChange = () => clampSwitcherPanel(panelEl);
  if (W) {
    store.listen(W, 'resize', onViewportChange, { passive: true });
    store.listen(W, 'orientationchange', onViewportChange, { passive: true });
    if (W.visualViewport) store.listen(W.visualViewport, 'resize', onViewportChange, { passive: true });
  }
}
