/**
 * @file tab-swipe.js
 * @description 一级界面（飞讯 / CG图鉴 / 发现 / 我）手机左右滑动手势切换 Tab 与跟手阻尼过渡反馈
 */

import { asElement } from '../../../shared/utils/dom.js';
import { getHostDoc, getHostWin, getJQ } from '../core/host-env.js';
import { uiState } from '../core/state.js';
import { hasAnyOpenOverlay } from './kit/overlay.js';
import { switchRootTab } from './shell-layout.js';

const ROOT_TABS = ['feixun', 'cg', 'discover', 'me'];
const ROOT_VIEW_IDS = ['fx-view-list', 'fx-view-cg', 'fx-view-discover', 'fx-view-me'];
const BLOCKED_TARGET_SEL =
  'input, textarea, select, [contenteditable="true"], .fx-toggle, .cg-toggle, .fx-ci-more-btn, .cg-char-tabs, .cg-form-tabs, .fx-emoji-tabs, #fx-emoji-panel, #fx-mention-panel';

function hasHorizontalScrollAncestor(startEl, stopEl) {
  const hw = getHostWin();
  let cur = asElement(startEl);
  while (cur && cur !== stopEl) {
    if (cur.scrollWidth > cur.clientWidth + 2) {
      try {
        const ox = (hw?.getComputedStyle || globalThis.getComputedStyle)(cur)?.overflowX || '';
        if (ox === 'auto' || ox === 'scroll') return true;
      } catch { /* ignore */ }
    }
    cur = cur.parentElement;
  }
  return false;
}

function isAtRootTabView(p$) {
  if (uiState.activeOverlayView) return false;
  if (uiState.activeRootTab === 'feixun' && (uiState.activeSubView || 'list') !== 'list') return false;
  if (uiState.activeRootTab === 'discover' && uiState.activeDiscoverSubView) return false;
  if (!p$('#fx-main-panel').is(':visible')) return false;
  if (p$('#fx-unauth-mask').is(':visible')) return false;
  if (hasAnyOpenOverlay()) return false;
  return true;
}

function clearInlineDragStyle(el) {
  if (!el) return;
  el.style.transform = '';
  el.style.opacity = '';
  el.style.transition = '';
  el.style.willChange = '';
}

export function bindRootTabSwipe(disposables) {
  const doc = getHostDoc();
  const p$ = getJQ();
  if (!doc || !p$ || !disposables) return;

  let tracking = false;
  let activeViewEl = null;
  let curIdx = -1;
  let startX = 0;
  let startY = 0;
  let startTime = 0;
  let lastDx = 0;
  let lock = '';
  let snapTimer = null;

  const clearSnapTimer = () => {
    if (snapTimer) {
      clearTimeout(snapTimer);
      snapTimer = null;
    }
  };

  const resetTracking = () => {
    tracking = false;
    activeViewEl = null;
    curIdx = -1;
    lock = '';
    lastDx = 0;
  };

  const handleTouchStart = (e) => {
    if (!e.touches || e.touches.length !== 1) return;
    if (!isAtRootTabView(p$)) return;
    const viewEl = asElement(e.currentTarget);
    const targetEl = asElement(e.target);
    if (!viewEl || !viewEl.classList.contains('active')) return;
    if (targetEl && (targetEl.closest(BLOCKED_TARGET_SEL) || hasHorizontalScrollAncestor(targetEl, viewEl))) {
      return;
    }
    const idx = ROOT_TABS.indexOf(uiState.activeRootTab);
    if (idx < 0) return;

    clearSnapTimer();
    clearInlineDragStyle(viewEl);
    tracking = true;
    activeViewEl = viewEl;
    curIdx = idx;
    startX = e.touches[0].clientX;
    startY = e.touches[0].clientY;
    startTime = Date.now();
    lastDx = 0;
    lock = '';
  };

  const handleTouchMove = (e) => {
    if (!tracking || !activeViewEl || !e.touches || e.touches.length !== 1) return;
    const dx = e.touches[0].clientX - startX;
    const dy = e.touches[0].clientY - startY;

    if (!lock) {
      if (Math.abs(dy) > 10 && Math.abs(dy) >= Math.abs(dx)) {
        lock = 'v';
        tracking = false;
        return;
      }
      if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        lock = 'h';
        activeViewEl.classList.remove(
          'fx-anim-tab-in',
          'fx-anim-tab-next',
          'fx-anim-tab-prev',
          'fx-anim-fade-up',
          'fx-anim-slide-in',
          'fx-anim-slide-back'
        );
        activeViewEl.style.willChange = 'transform, opacity';
        activeViewEl.style.transition = 'none';
      } else {
        return;
      }
    }

    if (lock !== 'h') return;
    lastDx = dx;
    const hasNeighbor = (dx < 0 && curIdx < ROOT_TABS.length - 1) || (dx > 0 && curIdx > 0);
    const shift = hasNeighbor
      ? Math.sign(dx) * Math.min(82, Math.abs(dx) * 0.42)
      : Math.sign(dx) * Math.min(24, Math.abs(dx) * 0.14);
    const alpha = hasNeighbor ? Math.max(0.76, 1 - Math.abs(shift) / 280) : 1;
    activeViewEl.style.transform = `translate3d(${shift.toFixed(1)}px, 0, 0)`;
    activeViewEl.style.opacity = alpha.toFixed(3);
    if (e.cancelable) e.preventDefault();
  };

  const handleTouchEnd = (e) => {
    if (!tracking && lock !== 'h') return;
    const viewEl = activeViewEl;
    const wasHorizontal = lock === 'h';
    const dx = lastDx;
    const fromIdx = curIdx;
    const elapsed = Math.max(1, Date.now() - startTime);
    resetTracking();

    if (!wasHorizontal || !viewEl) return;
    const vx = Math.abs(dx) / elapsed;
    const targetIdx = dx < 0 ? fromIdx + 1 : dx > 0 ? fromIdx - 1 : fromIdx;
    const shouldSwitch =
      e.type === 'touchend' &&
      targetIdx !== fromIdx &&
      targetIdx >= 0 &&
      targetIdx < ROOT_TABS.length &&
      (Math.abs(dx) >= 48 || (Math.abs(dx) >= 24 && vx >= 0.35));

    if (shouldSwitch) {
      clearInlineDragStyle(viewEl);
      uiState.pendingTabSwipeDir = targetIdx > fromIdx ? 'next' : 'prev';
      switchRootTab(ROOT_TABS[targetIdx]);
      return;
    }

    viewEl.style.transition = 'transform 0.26s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.2s ease';
    viewEl.style.transform = 'translate3d(0, 0, 0)';
    viewEl.style.opacity = '1';
    snapTimer = setTimeout(() => {
      snapTimer = null;
      clearInlineDragStyle(viewEl);
    }, 270);
  };

  ROOT_VIEW_IDS.forEach((id) => {
    const el = doc.getElementById(id);
    if (!el) return;
    disposables.listen(el, 'touchstart', handleTouchStart, { passive: true });
    disposables.listen(el, 'touchmove', handleTouchMove, { passive: false });
    disposables.listen(el, 'touchend', handleTouchEnd, { passive: true });
    disposables.listen(el, 'touchcancel', handleTouchEnd, { passive: true });
  });

  disposables.add(clearSnapTimer);
}

/** 统一右滑返回：凡标注 data-swipe-back="1" 的子视图均自动支持触屏右滑返回 */
export function bindSwipeBackViews(disposables) {
  const p$ = getJQ();
  const doc = getHostDoc();
  if (!p$ || !doc || !disposables) return;
  let sx = 0;
  let sy = 0;
  const panel = doc.getElementById('fx-main-panel');
  if (!panel) return;

  disposables.listen(
    panel,
    'touchstart',
    (e) => {
      const targetEl = asElement(e.target);
      if (!targetEl || !targetEl.closest('.fx-view[data-swipe-back="1"]')) {
        sx = 99999;
        return;
      }
      if (targetEl.closest('input, textarea, select, [contenteditable="true"]')) {
        sx = 99999;
        return;
      }
      const touch = e.changedTouches?.[0];
      if (!touch) {
        sx = 99999;
        return;
      }
      sx = touch.screenX;
      sy = touch.screenY;
    },
    { passive: true }
  );

  disposables.listen(
    panel,
    'touchend',
    (e) => {
      if (sx > 90000) return;
      const touch = e.changedTouches?.[0];
      if (!touch) return;
      if (touch.screenX - sx > 62 && Math.abs(touch.screenY - sy) < 42) {
        p$('#fx-back-btn').trigger('click');
      }
      sx = 99999;
    },
    { passive: true }
  );
}
