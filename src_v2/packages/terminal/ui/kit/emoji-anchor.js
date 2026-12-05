/**
 * @file kit/emoji-anchor.js
 * @description 表情面板自适应锚点定位与手机端实时追随（支持软键盘弹收 visualViewport 变化与任意父滚动）
 */

import { getHostDoc, getHostWin, getJQ } from '../../core/host-env.js';

let activeAnchorCleanup = null;
let rafBurstId = null;

export function stopEmojiAnchorTracker() {
  if (rafBurstId) {
    const hw = getHostWin();
    const cancel = hw?.cancelAnimationFrame || globalThis.cancelAnimationFrame || clearTimeout;
    try { cancel(rafBurstId); } catch { /* ignore */ }
    rafBurstId = null;
  }
  if (typeof activeAnchorCleanup === 'function') {
    try { activeAnchorCleanup(); } catch { /* ignore */ }
    activeAnchorCleanup = null;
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

export function startEmojiAnchorTracker(triggerEl, onAnchorLost) {
  stopEmojiAnchorTracker();
  const p$ = getJQ();
  const hw = getHostWin();
  const doc = getHostDoc();
  const $ep = p$?.('#fx-emoji-panel');
  const hostEl = p$?.('#fx-main-panel')?.[0];
  if (!$ep?.length || !hostEl || !hw || !doc) return;

  const syncNow = () => {
    if (!$ep.is(':visible')) return;
    if (triggerEl && !triggerEl.isConnected) {
      if (typeof onAnchorLost === 'function') onAnchorLost();
      return;
    }
    positionAnchoredEmojiPanel(triggerEl);
  };

  const triggerRafBurst = (durationMs = 380) => {
    if (rafBurstId) return;
    const raf = hw.requestAnimationFrame || globalThis.requestAnimationFrame || ((fn) => setTimeout(fn, 16));
    const deadline = Date.now() + durationMs;
    const tick = () => {
      rafBurstId = null;
      if (!$ep.is(':visible')) return;
      syncNow();
      if (Date.now() < deadline) rafBurstId = raf(tick);
    };
    rafBurstId = raf(tick);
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

  if (hw.visualViewport) {
    hw.visualViewport.addEventListener('resize', onViewportChange);
    hw.visualViewport.addEventListener('scroll', onViewportChange);
  }
  hw.addEventListener('resize', onViewportChange);
  doc.addEventListener('scroll', onAnyScroll, true);
  doc.addEventListener('focusout', onViewportChange, true);

  let ro = null;
  if (typeof hw.ResizeObserver === 'function') {
    ro = new hw.ResizeObserver(onViewportChange);
    ro.observe(hostEl);
    if (triggerEl instanceof hw.Element || triggerEl?.nodeType === 1) ro.observe(triggerEl);
  }

  triggerRafBurst(220);

  activeAnchorCleanup = () => {
    if (hw.visualViewport) {
      hw.visualViewport.removeEventListener('resize', onViewportChange);
      hw.visualViewport.removeEventListener('scroll', onViewportChange);
    }
    hw.removeEventListener('resize', onViewportChange);
    doc.removeEventListener('scroll', onAnyScroll, true);
    doc.removeEventListener('focusout', onViewportChange, true);
    if (ro) ro.disconnect();
  };
}
