/**
 * @file kit/emoji-anchor.js
 * @description 表情面板自适应锚点定位与手机端实时追随（支持软键盘弹收 visualViewport 变化与任意父滚动）
 */

import { asElement } from '../../../../shared/utils/dom.js';
import { getHostDoc, getHostWin, getJQ } from '../../core/host-env.js';

let activeAnchorCleanup = null;
let rafBurstId = null;
let cancelRafBurst = null;
const registeredDisposables = new WeakSet();

/** 停止当前表情锚点追踪并清理全部视口监听、ResizeObserver 与帧调度 */
export function stopEmojiAnchorTracker() {
  if (rafBurstId) {
    try {
      (cancelRafBurst || globalThis.cancelAnimationFrame || clearTimeout)(rafBurstId);
    } catch { /* ignore */ }
    rafBurstId = null;
    cancelRafBurst = null;
  }
  if (typeof activeAnchorCleanup === 'function') {
    const cleanup = activeAnchorCleanup;
    activeAnchorCleanup = null;
    try { cleanup(); } catch { /* ignore */ }
  }
}

export function positionAnchoredEmojiPanel(triggerEl) {
  const p$ = getJQ();
  const $ep = p$?.('#fx-emoji-panel');
  const $host = p$?.('#fx-main-panel');
  if (!$ep?.length || !$host?.length) return false;

  const hRect = $host[0].getBoundingClientRect();
  const pw = $ep[0].offsetWidth || Math.min(306, Math.max(220, hRect.width - 16));
  const ph = $ep[0].offsetHeight || 294;
  const pad = 8;
  const gap = 8;
  let left = Math.max(pad, (hRect.width - pw) / 2);
  let top = Math.max(pad, hRect.height - ph - 58);
  let isBelow = false;

  if (triggerEl && triggerEl.isConnected && typeof triggerEl.getBoundingClientRect === 'function') {
    const bRect = triggerEl.getBoundingClientRect();
    if (bRect.width === 0 && bRect.height === 0) return false;
    left = Math.max(pad, Math.min(hRect.width - pw - pad, bRect.left + bRect.width / 2 - hRect.left - pw / 2));
    const above = bRect.top - hRect.top - pad;
    const below = hRect.bottom - bRect.bottom - pad;
    isBelow = above < ph + gap && below > above;
    top = isBelow
      ? Math.min(hRect.height - ph - pad, bRect.bottom - hRect.top + gap)
      : Math.max(pad, bRect.top - hRect.top - ph - gap);
  }
  $ep.toggleClass('is-below', isBelow).css({
    left: `${Math.round(left)}px`,
    top: `${Math.round(top)}px`,
    bottom: 'auto',
    right: 'auto',
  });
  return true;
}

/** 启动表情面板锚点追踪（幂等：先清理旧追踪器；可选接入 disposables 实现热重载自动注销） */
export function startEmojiAnchorTracker(triggerEl, onAnchorLostOrOpts = null, disposablesArg = null) {
  stopEmojiAnchorTracker();
  const isOpts = onAnchorLostOrOpts && typeof onAnchorLostOrOpts === 'object';
  const onAnchorLost = isOpts ? onAnchorLostOrOpts.onAnchorLost : onAnchorLostOrOpts;
  const disposables = (isOpts ? onAnchorLostOrOpts.disposables : disposablesArg) || null;
  if (disposables && typeof disposables.add === 'function' && !registeredDisposables.has(disposables)) {
    registeredDisposables.add(disposables);
    disposables.add(stopEmojiAnchorTracker);
  }

  const p$ = getJQ();
  const hw = getHostWin();
  const doc = getHostDoc();
  const $ep = p$?.('#fx-emoji-panel');
  const hostEl = p$?.('#fx-main-panel')?.[0];
  if (!$ep?.length || !hostEl || !hw || !doc) return stopEmojiAnchorTracker;

  let stopped = false;

  const syncNow = () => {
    if (stopped || !$ep.is(':visible')) return;
    if (triggerEl && !triggerEl.isConnected) {
      if (typeof onAnchorLost === 'function') onAnchorLost();
      return;
    }
    positionAnchoredEmojiPanel(triggerEl);
  };

  const triggerRafBurst = (durationMs = 380) => {
    if (stopped || rafBurstId) return;
    const raf = hw.requestAnimationFrame || globalThis.requestAnimationFrame;
    const useRaf = typeof raf === 'function';
    cancelRafBurst = useRaf
      ? (hw.cancelAnimationFrame || globalThis.cancelAnimationFrame)
      : clearTimeout;
    const deadline = Date.now() + durationMs;
    const tick = () => {
      rafBurstId = null;
      cancelRafBurst = null;
      if (stopped || !$ep.is(':visible')) return;
      syncNow();
      if (!stopped && Date.now() < deadline) {
        cancelRafBurst = useRaf
          ? (hw.cancelAnimationFrame || globalThis.cancelAnimationFrame)
          : clearTimeout;
        rafBurstId = useRaf ? raf(tick) : setTimeout(tick, 16);
      }
    };
    rafBurstId = useRaf ? raf(tick) : setTimeout(tick, 16);
  };

  const onViewportChange = () => {
    syncNow();
    triggerRafBurst(380);
  };
  const onAnyScroll = (ev) => {
    const tgt = ev?.target;
    if (tgt && $ep[0]?.contains(tgt)) return;
    syncNow();
  };

  const vv = hw.visualViewport || null;
  if (vv) {
    vv.addEventListener('resize', onViewportChange);
    vv.addEventListener('scroll', onViewportChange);
  }
  hw.addEventListener('resize', onViewportChange);
  doc.addEventListener('scroll', onAnyScroll, true);
  doc.addEventListener('focusout', onViewportChange, true);

  let ro = null;
  const ResizeObs = hw.ResizeObserver || globalThis.ResizeObserver;
  if (typeof ResizeObs === 'function') {
    ro = new ResizeObs(onViewportChange);
    ro.observe(hostEl);
    const triggerNode = asElement(triggerEl);
    if (triggerNode) ro.observe(triggerNode);
  }

  triggerRafBurst(220);

  activeAnchorCleanup = () => {
    stopped = true;
    if (vv) {
      vv.removeEventListener('resize', onViewportChange);
      vv.removeEventListener('scroll', onViewportChange);
    }
    hw.removeEventListener('resize', onViewportChange);
    doc.removeEventListener('scroll', onAnyScroll, true);
    doc.removeEventListener('focusout', onViewportChange, true);
    if (ro) {
      ro.disconnect();
      ro = null;
    }
  };
  return stopEmojiAnchorTracker;
}
