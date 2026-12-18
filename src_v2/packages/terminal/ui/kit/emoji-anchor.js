/**
 * @file kit/emoji-anchor.js
 * @description 表情面板自适应锚点定位与手机端实时追随（支持软键盘弹收 visualViewport 变化与任意父滚动）
 */

import { asElement } from '../../../../shared/utils/dom.js';
import { getHostDoc, getHostWin, getJQ } from '../../core/host-env.js';

let activeAnchorCleanup = null;
let syncRafId = 0;
let cancelSyncRaf = null;
const registeredDisposables = new WeakSet();

function clearAnchorBaseState() {
  const epEl = getJQ()?.('#fx-emoji-panel')?.[0];
  if (!epEl) return;
  epEl.style.transform = '';
  epEl._fxAnchorTrigger = null;
  if (epEl.dataset) {
    delete epEl.dataset.fxAnchorBaseLeft;
    delete epEl.dataset.fxAnchorBaseTop;
  }
}

/** 停止当前表情锚点追踪并清理全部视口监听、ResizeObserver 与帧调度 */
export function stopEmojiAnchorTracker() {
  if (syncRafId) {
    try {
      (cancelSyncRaf || globalThis.cancelAnimationFrame || clearTimeout)(syncRafId);
    } catch { /* ignore */ }
    syncRafId = 0;
    cancelSyncRaf = null;
  }
  if (typeof activeAnchorCleanup === 'function') {
    const cleanup = activeAnchorCleanup;
    activeAnchorCleanup = null;
    try { cleanup(); } catch { /* ignore */ }
  }
  clearAnchorBaseState();
}

export function positionAnchoredEmojiPanel(triggerEl, cachedMetrics = null) {
  const p$ = getJQ();
  const $ep = p$?.('#fx-emoji-panel');
  const $host = p$?.('#fx-main-panel');
  if (!$ep?.length || !$host?.length) return false;

  const epEl = $ep[0];
  const hostEl = $host[0];
  const hRect = cachedMetrics?.hRect || hostEl.getBoundingClientRect();
  const pw = cachedMetrics?.pw || epEl.offsetWidth || Math.min(306, Math.max(220, hRect.width - 16));
  const ph = cachedMetrics?.ph || epEl.offsetHeight || 294;
  const pad = 8;
  const gap = 8;
  let left = Math.max(pad, (hRect.width - pw) / 2);
  let top = Math.max(pad, hRect.height - ph - 58);
  let isBelow = false;

  if (triggerEl && triggerEl.isConnected && typeof triggerEl.getBoundingClientRect === 'function') {
    const bRect = triggerEl.getBoundingClientRect();
    if (bRect.width === 0 && bRect.height === 0) return false;
    left = Math.max(pad, Math.min(hRect.width - pw - pad, bRect.left + bRect.width / 2 - hRect.left - pw / 2));
    if (triggerEl.id === 'fx-emoji-toggle' && hostEl.classList.contains('fx-split')) left = bRect.left - hRect.left;
    const above = bRect.top - hRect.top - pad;
    const below = hRect.bottom - bRect.bottom - pad;
    isBelow = above < ph + gap && below > above;
    top = isBelow
      ? Math.min(hRect.height - ph - pad, bRect.bottom - hRect.top + gap)
      : Math.max(pad, bRect.top - hRect.top - ph - gap);
  }

  const targetLeft = Math.round(left);
  const targetTop = Math.round(top);
  const sameTrigger = !triggerEl || epEl._fxAnchorTrigger === triggerEl;
  const baseLeftRaw = sameTrigger ? epEl.dataset?.fxAnchorBaseLeft : undefined;
  const baseTopRaw = sameTrigger ? epEl.dataset?.fxAnchorBaseTop : undefined;

  epEl.classList.toggle('is-below', isBelow);
  if (baseLeftRaw === undefined || baseTopRaw === undefined) {
    epEl._fxAnchorTrigger = triggerEl || null;
    if (epEl.dataset) {
      epEl.dataset.fxAnchorBaseLeft = String(targetLeft);
      epEl.dataset.fxAnchorBaseTop = String(targetTop);
    }
    epEl.style.left = `${targetLeft}px`;
    epEl.style.top = `${targetTop}px`;
    epEl.style.bottom = 'auto';
    epEl.style.right = 'auto';
    epEl.style.transform = 'translate3d(0px, 0px, 0)';
  } else {
    const dx = targetLeft - Number(baseLeftRaw);
    const dy = targetTop - Number(baseTopRaw);
    epEl.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
  }
  return true;
}

/** 启动表情面板锚点追踪（幂等：先清理旧追踪器；被动滚动监听 + 单 rAF 合批 + translate3d 定位） */
export function startEmojiAnchorTracker(triggerEl, onAnchorLostOrOpts = null, disposablesArg = null) {
  const prevCleanup = activeAnchorCleanup;
  activeAnchorCleanup = null;
  if (syncRafId) {
    try { (cancelSyncRaf || globalThis.cancelAnimationFrame || clearTimeout)(syncRafId); } catch { /* ignore */ }
    syncRafId = 0;
    cancelSyncRaf = null;
  }
  if (typeof prevCleanup === 'function') {
    try { prevCleanup(); } catch { /* ignore */ }
  }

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
  const epEl = $ep?.[0];
  const hostEl = p$?.('#fx-main-panel')?.[0];
  if (!epEl || !hostEl || !hw || !doc) return stopEmojiAnchorTracker;

  let stopped = false;
  let metricsDirty = true;
  let cachedMetrics = null;
  let pendingMorphSync = false;
  const isHostMorphing = () => Boolean(hostEl.classList?.contains?.('fx-panel-morphing') || hostEl.dataset?.fxMorphing === '1');

  const syncNow = () => {
    syncRafId = 0;
    cancelSyncRaf = null;
    if (stopped || !$ep.is(':visible')) return;
    if (isHostMorphing()) { pendingMorphSync = true; metricsDirty = true; return; }
    if (triggerEl && !triggerEl.isConnected) {
      if (typeof onAnchorLost === 'function') onAnchorLost();
      return;
    }
    if (metricsDirty || !cachedMetrics) {
      const hRect = hostEl.getBoundingClientRect();
      cachedMetrics = {
        hRect,
        pw: epEl.offsetWidth || Math.min(306, Math.max(220, hRect.width - 16)),
        ph: epEl.offsetHeight || 294,
      };
      metricsDirty = false;
    }
    positionAnchoredEmojiPanel(triggerEl, cachedMetrics);
  };

  const scheduleSync = (invalidateMetrics = false) => {
    if (invalidateMetrics) metricsDirty = true;
    if (stopped || syncRafId) return;
    const raf = hw.requestAnimationFrame || globalThis.requestAnimationFrame;
    if (typeof raf === 'function') {
      cancelSyncRaf = hw.cancelAnimationFrame || globalThis.cancelAnimationFrame;
      syncRafId = raf(syncNow);
    } else {
      cancelSyncRaf = clearTimeout;
      syncRafId = setTimeout(syncNow, 16);
    }
  };

  const onViewportChange = () => scheduleSync(true);
  const onResizeObserved = () => {
    if (isHostMorphing()) { pendingMorphSync = true; metricsDirty = true; return; }
    scheduleSync(true);
  };
  const onMorphEnd = () => {
    if (!pendingMorphSync || stopped) return;
    pendingMorphSync = false;
    scheduleSync(true);
  };
  const onAnyScroll = (ev) => {
    const tgt = ev?.target;
    if (tgt && epEl.contains(tgt)) return;
    scheduleSync(false);
  };

  const scrollOpts = { capture: true, passive: true };
  const passiveOpts = { passive: true };
  const vv = hw.visualViewport || null;
  if (vv) {
    vv.addEventListener('resize', onViewportChange, passiveOpts);
    vv.addEventListener('scroll', onViewportChange, passiveOpts);
  }
  hw.addEventListener('resize', onViewportChange, passiveOpts);
  doc.addEventListener('scroll', onAnyScroll, scrollOpts);
  doc.addEventListener('focusout', onViewportChange, true);
  hostEl.addEventListener?.('fx:panel-morph-end', onMorphEnd);

  let ro = null;
  const ResizeObs = hw.ResizeObserver || globalThis.ResizeObserver;
  if (typeof ResizeObs === 'function') {
    ro = new ResizeObs(onResizeObserved);
    ro.observe(hostEl);
    const triggerNode = asElement(triggerEl);
    if (triggerNode) ro.observe(triggerNode);
  }

  activeAnchorCleanup = () => {
    stopped = true;
    pendingMorphSync = false;
    if (vv) {
      vv.removeEventListener('resize', onViewportChange, passiveOpts);
      vv.removeEventListener('scroll', onViewportChange, passiveOpts);
    }
    hw.removeEventListener('resize', onViewportChange, passiveOpts);
    doc.removeEventListener('scroll', onAnyScroll, scrollOpts);
    doc.removeEventListener('focusout', onViewportChange, true);
    hostEl.removeEventListener?.('fx:panel-morph-end', onMorphEnd);
    if (ro) {
      ro.disconnect();
      ro = null;
    }
  };
  return stopEmojiAnchorTracker;
}
