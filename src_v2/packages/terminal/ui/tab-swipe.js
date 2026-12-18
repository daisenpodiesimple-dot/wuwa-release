/**
 * @file tab-swipe.js
 * @description 终端统一左右切页与右滑返回手势绑定（委托 ui/kit/gestures.js，无子应用硬编码补丁）
 */

import { asElement } from '../../../shared/utils/dom.js';
import { getHostDoc, getHostWin, getJQ, isPhoneViewport } from '../core/host-env.js';
import { uiState } from '../core/state.js';
import { hasAnyOpenOverlay } from './kit/overlay.js';
import { getDefaultOverlayStack } from './kit/overlay-stack.js';
import { bindSwipeGesture } from './kit/gestures.js';
import { getNavStack, getRouteDef } from './shell/shell-router.js';
import { switchRootTab, handleHeaderBack } from './shell-layout.js';

const ROOT_TABS = ['feixun', 'cg', 'discover', 'settings'];
const ROOT_VIEW_IDS = ['fx-view-list', 'fx-view-cg', 'fx-view-discover', 'fx-view-settings'];
const ROOT_BLOCKED_SEL =
  '.fx-ci-more-btn, .cg-char-tabs, .cg-form-tabs, .fx-emoji-tabs, #fx-emoji-panel, #fx-mention-panel';
const TRANSIENT_VIEW_ANIMS = [
  'fx-anim-tab-in', 'fx-anim-tab-next', 'fx-anim-tab-prev',
  'fx-anim-fade-up', 'fx-anim-slide-in', 'fx-anim-slide-back',
  'fx-nav-push', 'fx-nav-pop', 'fx-nav-home-return', 'fx-anim-set-switch',
];

function isPhoneSwipeAllowed(panel) {
  if (!panel || !isPhoneViewport()) return false;
  if (panel.classList.contains('fx-desktop') || panel.classList.contains('fx-pc-wide')) return false;
  return true;
}

function hasActiveTextSelection(hw, doc) {
  try {
    const sel = hw?.getSelection?.() || doc?.getSelection?.();
    return Boolean(sel && String(sel.toString?.() || '').trim());
  } catch {
    return false;
  }
}

function isAtRootTabView(p$, hw, doc) {
  const panel = p$('#fx-main-panel')[0];
  if (!isPhoneSwipeAllowed(panel) || !panel.classList.contains('fx-classic')) return false;
  if (hasActiveTextSelection(hw, doc)) return false;
  if (getNavStack().length > 1) return false;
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

function finishSwipeBackExit(el, topPx, heightPx, hw, exitCleanups) {
  if (!el) return;
  if (el._fxSwipeExitCleanup) el._fxSwipeExitCleanup();
  const prevBg = el.style.backgroundColor;
  let [settled, timer, obs] = [false, null, null];
  const restore = () => {
    if (settled) return;
    settled = true;
    if (timer) { clearTimeout(timer); timer = null; }
    obs?.disconnect();
    obs = null;
    el.removeEventListener?.('transitionend', onEnd);
    exitCleanups.delete(restore);
    if (el._fxSwipeExitCleanup === restore) delete el._fxSwipeExitCleanup;
    Object.assign(el.style, {
      display: '', position: '', top: '', left: '', right: '', bottom: '', height: '',
      zIndex: '', backgroundColor: prevBg, pointerEvents: '', willChange: '', transition: '', transform: '', opacity: '',
    });
  };
  const onEnd = (ev) => {
    if (ev.target === el && (!ev.propertyName || ev.propertyName === 'transform')) restore();
  };
  el._fxSwipeExitCleanup = restore;
  exitCleanups.add(restore);
  const bgColor = hw?.getComputedStyle?.(el)?.backgroundColor;
  const isTransparent = !bgColor || bgColor === 'transparent' || bgColor === 'rgba(0, 0, 0, 0)';
  Object.assign(el.style, {
    display: 'flex', position: 'absolute', top: `${topPx}px`, left: '0', right: '0',
    bottom: heightPx > 0 ? '' : '0', height: heightPx > 0 ? `${heightPx}px` : '',
    zIndex: '31', pointerEvents: 'none', willChange: 'transform, opacity',
    ...(isTransparent ? { backgroundColor: 'var(--fx-solid-bg, var(--fx-bg))' } : {}),
  });
  const MutObs = hw?.MutationObserver || globalThis.MutationObserver;
  if (typeof MutObs === 'function') {
    obs = new MutObs(() => { if (el.classList.contains('active')) restore(); });
    obs.observe(el, { attributes: true, attributeFilter: ['class'] });
  }
  void el.offsetWidth;
  el.addEventListener?.('transitionend', onEnd);
  el.style.transition = 'transform 0.24s var(--fx-ease-out, cubic-bezier(0.16, 1, 0.3, 1)), opacity 0.22s ease';
  el.style.transform = 'translate3d(100%, 0, 0)';
  el.style.opacity = '0.2';
  timer = setTimeout(restore, 260);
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
        if (!el.classList.contains('active') || !isAtRootTabView(p$, hw, doc)) return false;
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
        const panel = p$('#fx-main-panel')[0];
        if (!isPhoneSwipeAllowed(panel) || hasActiveTextSelection(hw, doc)) {
          snapBack(el);
          fromIdx = -1;
          return;
        }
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
  const exitCleanups = new Set();
  disposables.add(() => {
    for (const cleanup of Array.from(exitCleanups)) cleanup();
    exitCleanups.clear();
  });

  const clearUnderlay = (hostEl) => {
    if (hostEl?._fxSwipeUnderlayTimer) {
      clearTimeout(hostEl._fxSwipeUnderlayTimer);
      hostEl._fxSwipeUnderlayTimer = null;
    }
    panel.querySelectorAll('.is-swipe-underlay').forEach((n) => n.classList.remove('is-swipe-underlay'));
    hostEl?.classList?.remove('is-swiping-back');
  };

  const attachRadioUnderlay = (hostEl) => {
    clearUnderlay(hostEl);
    const topPx = hostEl.offsetTop || panel.querySelector('.fx-header')?.offsetHeight || 68;
    hostEl.style.setProperty('--fx-radio-top', `${topPx}px`);
    const stack = getNavStack();
    const radioIdx = stack.findIndex((f) => f.routeId === 'radio:main');
    const underFrame = radioIdx > 0 ? stack[radioIdx - 1] : (stack.length >= 2 ? stack[stack.length - 2] : null);
    const underDef = underFrame ? getRouteDef(underFrame.routeId) : null;
    if (underDef?.domId) {
      doc.getElementById(underDef.domId)?.classList.add('is-swipe-underlay');
    }
    hostEl.classList.add('is-swiping-back');
  };

  bindSwipeGesture(panel, {
    win: hw,
    direction: 'right',
    mouse: false,
    onlyCanScrollLeft: true,
    threshold: 52,
    minFlickDistance: 28,
    velocityThreshold: 0.35,
    axisLockDistance: 12,
    axisRatio: 1.35,
    noSwipeSelector: ROOT_BLOCKED_SEL,
    disposables,
    getScale: () => (panel.offsetWidth ? panel.getBoundingClientRect().width / panel.offsetWidth : 1) || 1,
    canStart: (ev) => {
      if (!isPhoneSwipeAllowed(panel)) return false;
      if (hasActiveTextSelection(hw, doc)) return false;
      if (hasAnyOpenOverlay() || getDefaultOverlayStack().size() > 0) return false;
      const targetEl = asElement(ev.target);
      const viewHost = targetEl?.closest?.('[data-swipe-back="1"].active');
      if (!viewHost || viewHost.id === 'fx-view-home' || viewHost.classList.contains('is-exiting')) {
        return false;
      }
      const openLayers = Array.from(viewHost.querySelectorAll('[data-swipe-layer="1"].open'));
      const isClassic = panel.classList.contains('fx-classic');
      const hasStackBack = getNavStack().length > 1;
      const hasForumInner = viewHost.id === 'fx-view-forum' &&
        (panel.classList.contains('fx-forum-in-detail') || (viewHost.getAttribute('data-forum') || 'all') !== 'all');
      if (!openLayers.length && !hasStackBack && !hasForumInner && isClassic) return false;
      activeHost = viewHost;
      feedbackEl = openLayers.length ? openLayers[openLayers.length - 1] : viewHost;
      return true;
    },
    onStart: () => {
      if (!feedbackEl) return;
      if (feedbackEl._fxSwipeExitCleanup) feedbackEl._fxSwipeExitCleanup();
      if (feedbackEl._fxSwipeSnapTimer) {
        clearTimeout(feedbackEl._fxSwipeSnapTimer);
        feedbackEl._fxSwipeSnapTimer = null;
      }
      if (feedbackEl === activeHost && feedbackEl.id === 'fx-view-radio') attachRadioUnderlay(feedbackEl);
      feedbackEl.style.transition = 'none';
    },
    onMove: (dx) => {
      if (!feedbackEl) return;
      const cap = Number(feedbackEl.dataset?.swipeCap) || 72;
      const factor = Number(feedbackEl.dataset?.swipeFactor) || 0.42;
      feedbackEl.style.transform = `translate3d(${Math.max(0, Math.min(cap, dx * factor)).toFixed(1)}px, 0, 0)`;
    },
    onCancel: () => {
      const el = feedbackEl;
      resetSnapFeedback(el, true);
      if (el && el.id === 'fx-view-radio') {
        if (el._fxSwipeUnderlayTimer) clearTimeout(el._fxSwipeUnderlayTimer);
        el._fxSwipeUnderlayTimer = setTimeout(() => { el._fxSwipeUnderlayTimer = null; clearUnderlay(el); }, 215);
      }
      feedbackEl = null;
      activeHost = null;
    },
    onCommit: () => {
      const el = feedbackEl;
      feedbackEl = null;
      activeHost = null;
      if (!isPhoneSwipeAllowed(panel) || hasActiveTextSelection(hw, doc)) {
        resetSnapFeedback(el, true);
        panel.querySelectorAll('.is-swipe-underlay').forEach((n) => n.classList.remove('is-swipe-underlay'));
        if (el && el.id === 'fx-view-radio') el.classList.remove('is-swiping-back');
        return;
      }
      const keepManagedExit = Boolean(el && el.dataset?.swipeExitKeep === '1');
      if (keepManagedExit) el.dataset.swipeExit = '1';
      const isGenericViewExit = Boolean(el && !keepManagedExit && el.classList?.contains('fx-view'));
      const topPx = isGenericViewExit ? (el.offsetTop || 0) : 0;
      const heightPx = isGenericViewExit ? (el.offsetHeight || 0) : 0;
      if (!keepManagedExit && !isGenericViewExit) resetSnapFeedback(el, false);
      if (el && el.id === 'fx-view-radio') el.classList.remove('is-swiping-back');
      handleHeaderBack();
      panel.querySelectorAll('.is-swipe-underlay').forEach((n) => n.classList.remove('is-swipe-underlay'));
      if (el && el.id === 'fx-view-radio' && !el.classList.contains('is-exiting')) resetSnapFeedback(el, false);
      if (isGenericViewExit) {
        if (el.classList.contains('active')) resetSnapFeedback(el, true);
        else finishSwipeBackExit(el, topPx, heightPx, hw, exitCleanups);
      }
    },
  });
}
