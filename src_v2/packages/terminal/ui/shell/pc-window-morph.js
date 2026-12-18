/**
 * @file ui/shell/pc-window-morph.js
 * @description PC 端面板几何平滑变形（iOS 主屏 ↔ 分栏/子应用向右展开与收缩、窗口模式切换 FLIP 连续动画）
 */

import { getHostWin } from '../../core/host-env.js';
import { stripStalePanelAnimations } from '../kit/anim-cleanup.js';

let activeMorphCleanup = null;
let morphMutating = false;
const deferredRouteRenders = new WeakMap();
const morphLockedEls = new WeakMap();
const MORPH_END_PROPS = new Set(['width', 'height', 'left', 'top']);

function isReducedMotion(win) {
  try {
    return Boolean(win?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
  } catch {
    return false;
  }
}

function dispatchMorphEnd(panel) {
  if (!panel || typeof panel.dispatchEvent !== 'function') return;
  try {
    const win = panel.ownerDocument?.defaultView || getHostWin();
    const CE = win?.CustomEvent || globalThis.CustomEvent;
    const Ev = win?.Event || globalThis.Event;
    const ev = typeof CE === 'function'
      ? new CE('fx:panel-morph-end')
      : (typeof Ev === 'function' ? new Ev('fx:panel-morph-end') : { type: 'fx:panel-morph-end' });
    panel.dispatchEvent(ev);
  } catch { /* ignore */ }
}

/** 零回流判断面板或元素是否处于显式显示态（替代 jQuery .is(':visible')，避免触发同步 offsetWidth 回流） */
export function isPanelShown(el) {
  const node = el && (el.nodeType || el.style) ? el : el?.[0];
  if (!node || node.hidden || !node.style) return false;
  const d = node.style.display;
  return Boolean(d && d !== 'none');
}

/** 判断面板是否正处于几何变形中（含 runMutate 阶段 dataset.fxMorphing="1" 与播放阶段 .fx-panel-morphing） */
export function isPanelMorphing(panel) {
  return Boolean(panel?.classList?.contains?.('fx-panel-morphing') || panel?.dataset?.fxMorphing === '1');
}

/** 绑定统一的变形守卫：变形期将观察器回调延迟至 fx:panel-morph-end 一次性收敛，并随 store 清理 */
export function bindMorphGuard(store, panelOrGetter, onSettle) {
  const getPanel = typeof panelOrGetter === 'function' ? panelOrGetter : () => panelOrGetter;
  let pending = false;
  let boundPanel = null;
  let disposed = false;
  const flush = () => {
    if (disposed || !pending) return;
    pending = false;
    onSettle?.();
  };
  const ensureBound = () => {
    if (disposed) return;
    const p = getPanel();
    if (!p || p === boundPanel) return;
    boundPanel = p;
    if (typeof store?.listen === 'function') store.listen(p, 'fx:panel-morph-end', flush);
    else if (typeof p.addEventListener === 'function') {
      p.addEventListener('fx:panel-morph-end', flush);
      store?.add?.(() => p.removeEventListener('fx:panel-morph-end', flush));
    }
  };
  ensureBound();
  store?.add?.(() => { disposed = true; pending = false; boundPanel = null; });
  return {
    isMorphing: () => isPanelMorphing(getPanel()),
    defer: () => { ensureBound(); if (!disposed) pending = true; },
  };
}

/** 取消面板上尚未落地的变形延迟渲染（路由中途切换或关窗/卸载时调用） */
export function cancelDeferredMorphRender(panel) {
  const entry = panel ? deferredRouteRenders.get(panel) : null;
  if (!entry) return;
  panel.removeEventListener?.('fx:panel-morph-end', entry.onEnd);
  deferredRouteRenders.delete(panel);
}

/** 若面板正处于几何变形中，将温态重绘延迟至 fx:panel-morph-end 一次性执行（自动取代旧任务并在路由变更时静默取消） */
export function deferUntilMorphEnd(panel, fn, isStillActive = null) {
  if (!panel || typeof fn !== 'function') return false;
  cancelDeferredMorphRender(panel);
  if (!isPanelMorphing(panel)) {
    fn();
    return false;
  }
  const onEnd = () => {
    cancelDeferredMorphRender(panel);
    if (typeof isStillActive === 'function' && !isStillActive()) return;
    fn();
  };
  deferredRouteRenders.set(panel, { onEnd });
  panel.addEventListener?.('fx:panel-morph-end', onEnd);
  return true;
}

function applyMorphBodyLock(panel, targetEl, widthPx) {
  clearMorphBodyLock(panel);
  if (!panel || !targetEl || !(widthPx > 0)) return false;
  if (targetEl.dataset) targetEl.dataset.fxMorphLock = '1';
  else targetEl.setAttribute?.('data-fx-morph-lock', '1');
  targetEl.style?.setProperty?.('--fx-morph-body-w', `${widthPx}px`);
  morphLockedEls.set(panel, targetEl);
  return true;
}

function clearMorphBodyLock(panel) {
  const lockedEl = panel ? morphLockedEls.get(panel) : null;
  if (!lockedEl) return;
  morphLockedEls.delete(panel);
  if (lockedEl.dataset) delete lockedEl.dataset.fxMorphLock;
  else lockedEl.removeAttribute?.('data-fx-morph-lock');
  lockedEl.style?.removeProperty?.('--fx-morph-body-w');
}

function clearMorphLocks(panel) {
  clearMorphBodyLock(panel);
  if (panel?.dataset) {
    delete panel.dataset.fxMorphing;
    delete panel.dataset.morphWide;
    delete panel.dataset.morphExpand;
    delete panel.dataset.morphContractHome;
  }
  panel?.style?.removeProperty?.('--fx-morph-body-w');
}

function resolveMorphBodyTarget(panel) {
  if (!panel || typeof panel.querySelector !== 'function') return null;
  if (panel.classList?.contains?.('fx-split')) {
    return panel.querySelector('#fx-view-chat.active')
      || (panel.classList?.contains?.('fx-in-chat') ? panel.querySelector('#fx-view-chat') : null);
  }
  return panel.querySelector('#fx-view-radio.active, .fx-view.active:not(.fx-pc-dialog-view)');
}

/** 立即取消正在进行的窗口几何变形（外部取消默认 settle:true 派发 fx:panel-morph-end，避免观察器挂起；内部接管与关窗/卸载传 settle:false） */
export function cancelPanelMorph(panel, { settle = true } = {}) {
  const wasMorphing = Boolean(typeof activeMorphCleanup === 'function' || isPanelMorphing(panel));
  if (typeof activeMorphCleanup === 'function') {
    activeMorphCleanup();
    activeMorphCleanup = null;
  }
  clearMorphLocks(panel);
  panel?.classList?.remove?.('fx-panel-morphing', 'is-contracting', 'fx-morph-content-fade');
  if (panel?.style) {
    panel.style.width = '';
    panel.style.height = '';
  }
  if (settle && wasMorphing) dispatchMorphEnd(panel);
  else if (!settle) cancelDeferredMorphRender(panel);
}

/** 判断路由切换是否需要触发桌面端窗口几何变形 */
export function shouldMorphPanelRoute({
  desktop = false,
  visible = false,
  isFirstNav = false,
  compactMode = false,
  prevHome = false,
  home = false,
  prevClassic = false,
  classic = false,
  prevSplit = false,
  nextSplit = false,
} = {}) {
  if (!desktop || !visible || isFirstNav || compactMode) return false;
  return prevHome !== home || prevClassic !== classic || (!classic && prevSplit !== nextSplit);
}

/**
 * 在 PC 状态切换（iOS 主屏 ↔ 飞讯分栏/子应用、居中 ↔ 悬浮 ↔ 左右伴随）期间平滑变形窗口几何：
 * - 自定义位置（hasCustomPos）展开时锚定左边缘向右铺开并记录返回坐标，返回主屏时原路收拢；
 * - 默认居中窗口对称展开与收拢；
 * - 拖拽或拖宽态（data-dragging="true" / fx-panel-dragging / fx-panel-resizing）强制 0ms 零延迟。
 */
export function morphPanelGeometry(panel, mutateStateAndPosition, opts = {}) {
  if (morphMutating) {
    mutateStateAndPosition();
    return false;
  }
  const { contracting = false, hasCustomPos = false, anchorLeft = false, vp = null, contentFade = false } = opts;
  const win = panel?.ownerDocument?.defaultView || getHostWin();
  const runMutate = () => {
    morphMutating = true;
    if (panel?.dataset) panel.dataset.fxMorphing = '1';
    try {
      mutateStateAndPosition();
    } catch (err) {
      morphMutating = false;
      clearMorphLocks(panel);
      panel?.classList?.remove?.('fx-panel-morphing', 'is-contracting', 'fx-morph-content-fade');
      dispatchMorphEnd(panel);
      throw err;
    } finally {
      morphMutating = false;
    }
  };
  const endImmediate = () => {
    clearMorphLocks(panel);
    dispatchMorphEnd(panel);
    return false;
  };
  if (!contentFade) stripStalePanelAnimations(panel);
  if (
    !panel ||
    !panel.classList?.contains?.('fx-desktop') ||
    panel.style?.display === 'none' ||
    panel.dataset?.dragging === 'true' ||
    panel.classList?.contains?.('fx-panel-dragging') ||
    panel.classList?.contains?.('fx-panel-resizing') ||
    typeof panel.getBoundingClientRect !== 'function' ||
    isReducedMotion(win)
  ) {
    cancelPanelMorph(panel, { settle: false });
    runMutate();
    return endImmediate();
  }

  // 1. FIRST：测量变化前真实渲染矩形
  const prev = panel.getBoundingClientRect();
  cancelPanelMorph(panel, { settle: false });
  if (!prev || !prev.width || !prev.height) {
    runMutate();
    return endImmediate();
  }

  if (anchorLeft && hasCustomPos && !contracting && panel.dataset) {
    panel.dataset.morphReturnLeft = String(Math.round(prev.left));
    panel.dataset.morphReturnTop = String(Math.round(prev.top));
  }

  const prevCompanion = panel.dataset?.pcCompanion || '';
  const prevWide = Boolean(panel.classList?.contains?.('fx-pc-wide'));

  // 2. LAST：应用目标类名与位置并测量目标盒模型
  runMutate();
  panel.classList?.remove?.('fx-panel-morphing', 'is-contracting', 'fx-morph-content-fade');
  panel.style.width = '';
  panel.style.height = '';
  const targetRect = panel.getBoundingClientRect();
  if (!targetRect || !targetRect.width || !targetRect.height) return endImmediate();

  const vpW = vp?.w || win?.innerWidth || 1280;
  const vpH = vp?.h || win?.innerHeight || 720;
  const startW = Math.round(prev.width);
  const startH = Math.round(prev.height);
  const targetW = Math.round(targetRect.width);
  const targetH = Math.round(targetRect.height);
  const isWideTarget = Boolean(targetW >= 740 && panel.classList?.contains?.('fx-pc-wide'));
  const isWideExpand = Boolean(isWideTarget && targetW > startW + 4);
  const nextCompanion = panel.dataset?.pcCompanion || '';
  const isHomeModeSwitch = Boolean(
    !prevWide &&
    !panel.classList?.contains?.('fx-pc-wide') &&
    panel.classList?.contains?.('fx-desktop') &&
    panel.querySelector?.('#fx-view-home.active') &&
    ((prevCompanion === '' && nextCompanion === 'float') || (prevCompanion === 'float' && nextCompanion === '')) &&
    startW > 355 &&
    targetW > 355 &&
    startH > 640 &&
    targetH > 640
  );
  const isContractHome = Boolean(
    isHomeModeSwitch || (
      targetW < startW - 4 &&
      panel.classList?.contains?.('fx-desktop') &&
      !panel.dataset?.pcCompanion &&
      !panel.classList?.contains?.('fx-pc-wide') &&
      targetW > 360 &&
      targetH > 640
    )
  );
  let bodyTarget = null;
  let targetBodyW = 0;
  if (isWideExpand) {
    bodyTarget = resolveMorphBodyTarget(panel);
    if (bodyTarget) {
      const bodyRect = typeof bodyTarget.getBoundingClientRect === 'function' ? bodyTarget.getBoundingClientRect() : null;
      if (bodyRect && bodyRect.width > 0) targetBodyW = Math.round(bodyRect.width);
      else {
        const railOffset = panel.classList?.contains?.('fx-pc-classic') ? 60 : 0;
        const setNavOffset = panel.classList?.contains?.('fx-pc-settings-split') ? 212 : 0;
        const splitListOffset = panel.classList?.contains?.('fx-split')
          ? Math.round(panel.querySelector?.('#fx-view-list')?.getBoundingClientRect?.().width || 256)
          : 0;
        targetBodyW = Math.max(320, targetW - railOffset - setNavOffset - splitListOffset);
      }
    }
  }
  let targetLeft = Math.round(targetRect.left);
  let targetTop = Math.round(targetRect.top);

  if (anchorLeft && hasCustomPos && !contracting) {
    targetLeft = Math.max(12, Math.min(Math.round(prev.left), Math.max(12, vpW - targetW - 12)));
    targetTop = Math.max(12, Math.min(Math.round(prev.top), Math.max(12, vpH - targetH - 12)));
  } else if (contracting && panel.dataset?.morphReturnLeft != null && hasCustomPos) {
    targetLeft = Math.max(12, Math.min(Number(panel.dataset.morphReturnLeft), Math.max(12, vpW - targetW - 12)));
    targetTop = Math.max(12, Math.min(Number(panel.dataset.morphReturnTop ?? prev.top), Math.max(12, vpH - targetH - 12)));
    delete panel.dataset.morphReturnLeft;
    delete panel.dataset.morphReturnTop;
  } else if (!contracting && hasCustomPos && panel.dataset?.morphReturnLeft != null) {
    targetLeft = Math.max(12, Math.min(targetLeft, Math.max(12, vpW - targetW - 12)));
    targetTop = Math.max(12, Math.min(targetTop, Math.max(12, vpH - targetH - 12)));
  }

  const delta =
    Math.abs(targetW - prev.width) +
    Math.abs(targetH - prev.height) +
    Math.abs(targetLeft - prev.left) +
    Math.abs(targetTop - prev.top);
  if (delta < 4) {
    panel.style.left = `${targetLeft}px`;
    panel.style.top = `${targetTop}px`;
    return endImmediate();
  }

  // 3. INVERT：无过渡锁定起点并强制单次布局刷新
  const hasBodyLock = Boolean(isWideExpand && bodyTarget && targetBodyW > 0);
  if (hasBodyLock) applyMorphBodyLock(panel, bodyTarget, targetBodyW);
  else clearMorphBodyLock(panel);
  if (panel.dataset) {
    if (isWideTarget) panel.dataset.morphWide = '1';
    else delete panel.dataset.morphWide;
    if (hasBodyLock) panel.dataset.morphExpand = '1';
    else delete panel.dataset.morphExpand;
    if (isContractHome) panel.dataset.morphContractHome = '1';
    else delete panel.dataset.morphContractHome;
  }
  panel.style.left = `${Math.round(prev.left)}px`;
  panel.style.top = `${Math.round(prev.top)}px`;
  panel.style.width = `${Math.round(prev.width)}px`;
  panel.style.height = `${Math.round(prev.height)}px`;
  void panel.offsetWidth;

  // 4. PLAY：挂载作用域过渡类并推进到目标几何
  panel.classList.add('fx-panel-morphing');
  panel.classList.toggle('fx-morph-content-fade', Boolean(contentFade));
  panel.classList.toggle('is-contracting', Boolean(contracting));
  panel.style.left = `${targetLeft}px`;
  panel.style.top = `${targetTop}px`;
  panel.style.width = `${targetW}px`;
  panel.style.height = `${targetH}px`;

  const durationMs = contracting ? 280 : 320;
  let done = false;
  let timer = null;
  const finish = (cancelled = false) => {
    if (done) return;
    done = true;
    panel.removeEventListener?.('transitionend', onEnd);
    if (timer) { clearTimeout(timer); timer = null; }
    panel.classList?.remove?.('fx-panel-morphing', 'is-contracting', 'fx-morph-content-fade');
    clearMorphLocks(panel);
    panel.style.width = '';
    panel.style.height = '';
    if (activeMorphCleanup === cancelFinish) activeMorphCleanup = null;
    if (!cancelled) {
      dispatchMorphEnd(panel);
      opts.onFinish?.();
    }
  };
  const cancelFinish = () => finish(true);
  const onEnd = (ev) => {
    if (ev?.target === panel && MORPH_END_PROPS.has(ev.propertyName)) finish(false);
  };
  panel.addEventListener?.('transitionend', onEnd);
  timer = setTimeout(() => finish(false), durationMs + 70);
  if (typeof timer?.unref === 'function') timer.unref();
  activeMorphCleanup = cancelFinish;
  return true;
}
