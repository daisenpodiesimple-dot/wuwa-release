/**
 * @file tab-swipe.js
 * @description 终端统一左右切页与右滑返回手势绑定（委托 ui/kit/gestures.js，无子应用硬编码补丁）
 */

import { asElement } from '../../../shared/utils/dom.js';
import { getHostDoc, getHostWin, getJQ } from '../core/host-env.js';
import { uiState } from '../core/state.js';
import { hasAnyOpenOverlay } from './kit/overlay.js';
import { getDefaultOverlayStack } from './kit/overlay-stack.js';
import { bindSwipeGesture } from './kit/gestures.js';
import { switchRootTab, handleHeaderBack } from './shell-layout.js';

const ROOT_TABS = ['feixun', 'cg', 'discover', 'me'];
const ROOT_VIEW_IDS = ['fx-view-list', 'fx-view-cg', 'fx-view-discover', 'fx-view-me'];
const ROOT_BLOCKED_SEL =
  '.fx-ci-more-btn, .cg-char-tabs, .cg-form-tabs, .fx-emoji-tabs, #fx-emoji-panel, #fx-mention-panel';
const TRANSIENT_VIEW_ANIMS = [
  'fx-anim-tab-in',
  'fx-anim-tab-next',
  'fx-anim-tab-prev',
  'fx-anim-fade-up',
  'fx-anim-slide-in',
  'fx-anim-slide-back',
];

function isAtRootTabView(p$) {
  if (uiState.activeOverlayView) return false;
  if (uiState.activeRootTab === 'feixun' && (uiState.activeSubView || 'list') !== 'list') return false;
  if (uiState.activeRootTab === 'discover' && uiState.activeDiscoverSubView) return false;
  if (!p$('#fx-main-panel').is(':visible') || p$('#fx-unauth-mask').is(':visible')) return false;
  if (hasAnyOpenOverlay() || getDefaultOverlayStack().size() > 0) return false;
  if (p$('#fx-view-radio').hasClass('active')) return false;
  return true;
}

function clearInlineDragStyle(el) {
  if (!el) return;
  el.style.transform = '';
  el.style.opacity = '';
  el.style.transition = '';
  el.style.willChange = '';
}

function resetSnapFeedback(el, animate) {
  if (!el) return;
  if (el._fxSwipeSnapTimer) {
    clearTimeout(el._fxSwipeSnapTimer);
    el._fxSwipeSnapTimer = null;
  }
  if (!animate) {
    el.style.transition = '';
    el.style.transform = '';
    return;
  }
  el.style.transition = 'transform 0.2s cubic-bezier(0.22, 1, 0.36, 1)';
  el.style.transform = 'translate3d(0, 0, 0)';
  el._fxSwipeSnapTimer = setTimeout(() => {
    el._fxSwipeSnapTimer = null;
    if (el.style.transform === 'translate3d(0, 0, 0)') {
      el.style.transition = '';
      el.style.transform = '';
    }
  }, 210);
}

/** 绑定一级四页签手机端左右滑动切换 */
export function bindRootTabSwipe(disposables) {
  const doc = getHostDoc();
  const hw = getHostWin();
  const p$ = getJQ();
  if (!doc || !p$ || !disposables) return;

  const snapTimers = new Map();
  const clearSnapFor = (el) => {
    const t = snapTimers.get(el);
    if (t) { clearTimeout(t); snapTimers.delete(el); }
  };
  const snapBack = (el) => {
    if (!el) return;
    clearSnapFor(el);
    el.style.transition = 'transform 0.26s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.2s ease';
    el.style.transform = 'translate3d(0, 0, 0)';
    el.style.opacity = '1';
    snapTimers.set(el, setTimeout(() => {
      snapTimers.delete(el);
      clearInlineDragStyle(el);
    }, 270));
  };

  ROOT_VIEW_IDS.forEach((id) => {
    const el = doc.getElementById(id);
    if (!el) return;
    let fromIdx = -1;
    bindSwipeGesture(el, {
      win: hw,
      direction: 'both',
      mouse: false,
      threshold: 48,
      minFlickDistance: 24,
      velocityThreshold: 0.35,
      axisLockDistance: 12,
      axisRatio: 1.2,
      noSwipeSelector: ROOT_BLOCKED_SEL,
      disposables,
      canStart: () => {
        if (!el.classList.contains('active') || !isAtRootTabView(p$)) return false;
        fromIdx = ROOT_TABS.indexOf(uiState.activeRootTab);
        return fromIdx >= 0;
      },
      onStart: () => {
        clearSnapFor(el);
        clearInlineDragStyle(el);
        el.classList.remove(...TRANSIENT_VIEW_ANIMS);
        el.style.willChange = 'transform, opacity';
        el.style.transition = 'none';
      },
      onMove: (dx) => {
        const hasNeighbor = (dx < 0 && fromIdx < ROOT_TABS.length - 1) || (dx > 0 && fromIdx > 0);
        const shift = hasNeighbor
          ? Math.sign(dx) * Math.min(82, Math.abs(dx) * 0.42)
          : Math.sign(dx) * Math.min(24, Math.abs(dx) * 0.14);
        const alpha = hasNeighbor ? Math.max(0.76, 1 - Math.abs(shift) / 280) : 1;
        el.style.transform = `translate3d(${shift.toFixed(1)}px, 0, 0)`;
        el.style.opacity = alpha.toFixed(3);
      },
      onCommit: (dir) => {
        const targetIdx = dir === 'next' ? fromIdx + 1 : fromIdx - 1;
        if (targetIdx >= 0 && targetIdx < ROOT_TABS.length) {
          clearInlineDragStyle(el);
          uiState.pendingTabSwipeDir = dir;
          switchRootTab(ROOT_TABS[targetIdx]);
        } else {
          snapBack(el);
        }
        fromIdx = -1;
      },
      onCancel: () => {
        snapBack(el);
        fromIdx = -1;
      },
    });
  });

  disposables.add(() => {
    for (const timer of snapTimers.values()) clearTimeout(timer);
    snapTimers.clear();
  });
}

/** 统一右滑返回：凡标注 data-swipe-back="1" 的视图及其内置 data-swipe-layer="1" 浮层共用 */
export function bindSwipeBackViews(disposables) {
  const doc = getHostDoc();
  const hw = getHostWin();
  if (!doc || !disposables) return;
  const panel = doc.getElementById('fx-main-panel');
  if (!panel) return;
  panel.dataset.fxSwipeBackBound = '1';

  let activeHost = null;
  let feedbackEl = null;

  bindSwipeGesture(panel, {
    win: hw,
    direction: 'right',
    mouse: true,
    onlyCanScrollLeft: true,
    threshold: 52,
    minFlickDistance: 28,
    velocityThreshold: 0.35,
    axisLockDistance: 12,
    axisRatio: 1.35,
    disposables,
    getScale: () => (panel.offsetWidth ? panel.getBoundingClientRect().width / panel.offsetWidth : 1) || 1,
    canStart: (ev) => {
      if (hasAnyOpenOverlay() || getDefaultOverlayStack().size() > 0) return false;
      const targetEl = asElement(ev.target);
      const viewHost = targetEl?.closest?.('[data-swipe-back="1"].active');
      if (!viewHost || viewHost.classList.contains('is-exiting') || viewHost.classList.contains('fx-anim-slide-out')) {
        return false;
      }
      const openLayers = Array.from(viewHost.querySelectorAll('[data-swipe-layer="1"].open'));
      activeHost = viewHost;
      feedbackEl = openLayers.length ? openLayers[openLayers.length - 1] : viewHost;
      return true;
    },
    onStart: () => {
      if (!feedbackEl) return;
      if (feedbackEl._fxSwipeSnapTimer) {
        clearTimeout(feedbackEl._fxSwipeSnapTimer);
        feedbackEl._fxSwipeSnapTimer = null;
      }
      feedbackEl.style.transition = 'none';
    },
    onMove: (dx) => {
      if (!feedbackEl) return;
      const cap = Number(feedbackEl.dataset?.swipeCap) || 72;
      const factor = Number(feedbackEl.dataset?.swipeFactor) || 0.42;
      feedbackEl.style.transform = `translate3d(${Math.max(0, Math.min(cap, dx * factor)).toFixed(1)}px, 0, 0)`;
    },
    onCancel: () => {
      resetSnapFeedback(feedbackEl, true);
      feedbackEl = null;
      activeHost = null;
    },
    onCommit: () => {
      const el = feedbackEl;
      const host = activeHost;
      feedbackEl = null;
      activeHost = null;
      if (el && el === host && el.dataset?.swipeExitKeep === '1') {
        el.dataset.swipeExit = '1';
      } else {
        resetSnapFeedback(el, false);
      }
      handleHeaderBack();
    },
  });
}
