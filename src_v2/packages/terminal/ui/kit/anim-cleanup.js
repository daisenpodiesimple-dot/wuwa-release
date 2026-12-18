/**
 * @file ui/kit/anim-cleanup.js
 * @description 一次性转场动画类自动回收与窗口变形/模式切换前残留动画清扫（杜绝父级类名变化触发重播）
 */

import { registerRuntimeResettable } from '../../core/services/store-kit.js';

export const VIEW_ANIM_CLASS_LIST = [
  'fx-anim-fade-up', 'fx-anim-slide-in', 'fx-anim-slide-back',
  'fx-anim-tab-in', 'fx-anim-tab-next', 'fx-anim-tab-prev',
  'fx-anim-peer-in', 'fx-anim-rail-fade',
  'fx-nav-push', 'fx-nav-pop', 'fx-nav-home-return', 'fx-anim-set-switch',
  'fx-home-to-classic', 'fx-classic-to-home', 'fx-rail-slide-in', 'fx-tabs-slide-in',
];
export const VIEW_ANIM_CLASSES = VIEW_ANIM_CLASS_LIST.join(' ');

const activeCleanups = new WeakMap();
const trackedEls = new Set();

export function cancelAnimClassCleanup(el, cls = null) {
  const map = el ? activeCleanups.get(el) : null;
  if (!map) return;
  if (cls) {
    map.get(cls)?.();
    map.delete(cls);
  } else {
    for (const stop of [...map.values()]) stop();
    map.clear();
  }
  if (map.size === 0) { activeCleanups.delete(el); trackedEls.delete(el); }
}

/** 挂载一次性动画类名并在 animationend 或兜底超时后自动移除（同步期间保留类名兼容同帧重同步） */
export function armAnimClassCleanup(el, cls, fallbackMs = 380) {
  if (!el?.classList || !cls) return;
  cancelAnimClassCleanup(el, cls);
  let done = false;
  let timer = null;
  const finish = () => {
    if (done) return;
    done = true;
    if (timer) { clearTimeout(timer); timer = null; }
    el.removeEventListener?.('animationend', onEnd);
    el.removeEventListener?.('animationcancel', onEnd);
    el.classList.remove(cls);
    const map = activeCleanups.get(el);
    if (map?.get(cls) === cancel) {
      map.delete(cls);
      if (map.size === 0) { activeCleanups.delete(el); trackedEls.delete(el); }
    }
  };
  const cancel = () => {
    if (done) return;
    done = true;
    if (timer) { clearTimeout(timer); timer = null; }
    el.removeEventListener?.('animationend', onEnd);
    el.removeEventListener?.('animationcancel', onEnd);
  };
  const onEnd = (ev) => { if (ev?.target === el) finish(); };
  el.addEventListener?.('animationend', onEnd);
  el.addEventListener?.('animationcancel', onEnd);
  timer = setTimeout(finish, fallbackMs);
  if (typeof timer?.unref === 'function') timer.unref();
  let map = activeCleanups.get(el);
  if (!map) { map = new Map(); activeCleanups.set(el, map); trackedEls.add(el); }
  map.set(cls, cancel);
}

/** 窗口模式/桌面样式/视口断点切换前立即清扫面板与当前视图上的残留入场动画类 */
export function stripStalePanelAnimations(panel) {
  if (!panel?.classList) return;
  cancelAnimClassCleanup(panel, 'fx-anim-up');
  panel.classList.remove('fx-anim-up');
  for (const v of panel.querySelectorAll?.('.fx-view') || []) {
    cancelAnimClassCleanup(v);
    v.classList?.remove?.(...VIEW_ANIM_CLASS_LIST);
  }
  for (const sel of ['#fx-header-title', '#fx-header-sign']) {
    const node = panel.querySelector?.(sel);
    if (node) { cancelAnimClassCleanup(node, 'fx-title-swap'); node.classList?.remove?.('fx-title-swap'); }
  }
  const cgGrid = panel.querySelector?.('#cg-grid');
  if (cgGrid) { cancelAnimClassCleanup(cgGrid, 'cg-grid-anim'); cgGrid.classList?.remove?.('cg-grid-anim'); }
  const frmDet = panel.querySelector?.('#fx-frm-detail-scroll');
  if (frmDet) { cancelAnimClassCleanup(frmDet, 'fx-frm-detail-fade'); frmDet.classList?.remove?.('fx-frm-detail-fade'); }
  const pcRail = panel.querySelector?.('#fx-pc-rail');
  if (pcRail) { cancelAnimClassCleanup(pcRail, 'fx-rail-slide-in'); pcRail.classList?.remove?.('fx-rail-slide-in'); }
  const btmTabs = panel.querySelector?.('#fx-bottom-tabs');
  if (btmTabs) { cancelAnimClassCleanup(btmTabs, 'fx-tabs-slide-in'); btmTabs.classList?.remove?.('fx-tabs-slide-in'); }
  for (const row of panel.querySelectorAll?.('#fx-chat-area .fx-msg-row.fx-anim-fade-up, #fx-chat-area .fx-msg-row.fx-anim-fade-up-delayed') || []) {
    if (!row.classList?.contains?.('fx-typing-row')) {
      cancelAnimClassCleanup(row);
      row.classList?.remove?.('fx-anim-fade-up', 'fx-anim-fade-up-delayed');
    }
  }
}

/** 仅在显式切换「手机桌面 ↔ 经典布局」时触发单阶段轻柔过渡，窗口模式切换绝不触发 */
export function playHomeModeTransition(panel, { toMode = 'classic', leftHome = false, desktop = false } = {}) {
  if (!panel?.querySelector) return;
  const arm = (el, cls, ms = 300) => {
    if (!el?.classList) return;
    el.classList.remove(cls);
    void el.offsetWidth;
    el.classList.add(cls);
    armAnimClassCleanup(el, cls, ms);
  };
  if (toMode === 'classic') {
    if (leftHome) {
      const views = panel.querySelectorAll?.('.fx-view.active') || [];
      for (const v of views) arm(v, 'fx-home-to-classic');
    }
    if (desktop && panel.classList?.contains?.('fx-pc-classic')) {
      arm(panel.querySelector('#fx-pc-rail'), 'fx-rail-slide-in');
    } else if (!desktop) {
      arm(panel.querySelector('#fx-bottom-tabs'), 'fx-tabs-slide-in');
    }
    return;
  }
  const homeView = panel.querySelector('#fx-view-home.active');
  if (homeView) {
    arm(homeView, 'fx-classic-to-home');
  } else {
    const views = panel.querySelectorAll?.('.fx-view.active') || [];
    for (const v of views) arm(v, 'fx-classic-to-home');
  }
}

registerRuntimeResettable('terminal:anim-cleanup', () => {
  for (const el of [...trackedEls]) cancelAnimClassCleanup(el);
  trackedEls.clear();
});
