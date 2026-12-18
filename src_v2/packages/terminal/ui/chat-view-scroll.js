/**
 * @file ui/chat-view-scroll.js
 * @description 飞讯会话视图滚动跟随、自动置底调度、输入框自适应与视口尺寸监听助手
 */

import { getHostDoc, getHostWin } from '../core/host-env.js';
import { uiState } from '../core/state.js';
import { registerRuntimeResettable } from '../core/services/store-kit.js';
import { ownsTerminalKey } from './kit/overlay-stack.js';
import { doForceScroll, updateSendButtonIcon } from './chat-actions-ui.js';
import { handleMentionKeydown } from './chat-mention-ui.js';
import { closePlusDrawer } from './chat-composer-ui.js';
import { bindChatAreaScroll, resetUnreadJumpPill, setUserScrolledUpFlag } from './chat-view-render.js';

let fxWasNearBottom = true;
let userScrollOverride = false;
export const scrollPagState = { charKey: '', startIdx: 0, loading: false, timer: null, suppressUntil: 0, cooldownUntil: 0 };
const pinBottomTimers = new Set();
let pinBottomRaf = 0;
let cancelPinBottomRaf = null;

export function markNearBottom() {
  fxWasNearBottom = true;
}

export function clearPinBottomSchedule() {
  scrollPagState.suppressUntil = 0;
  if (pinBottomRaf) {
    try { (cancelPinBottomRaf || clearTimeout)(pinBottomRaf); } catch { /* ignore */ }
    pinBottomRaf = 0;
    cancelPinBottomRaf = null;
  }
  for (const tid of pinBottomTimers) clearTimeout(tid);
  pinBottomTimers.clear();
}

export function schedulePinChatToBottom(charKey) {
  clearPinBottomSchedule();
  userScrollOverride = false;
  setUserScrolledUpFlag(false);
  resetUnreadJumpPill(getHostDoc());
  fxWasNearBottom = true;
  scrollPagState.suppressUntil = Date.now() + 240;
  doForceScroll();
  const hw = getHostWin();
  const raf = hw?.requestAnimationFrame || globalThis.requestAnimationFrame;
  const runPin = () => {
    if (uiState.currentChatChar !== charKey || uiState.batchMode || !fxWasNearBottom) return;
    doForceScroll();
  };
  if (typeof raf === 'function') {
    cancelPinBottomRaf = hw?.cancelAnimationFrame || globalThis.cancelAnimationFrame;
    pinBottomRaf = raf(() => { pinBottomRaf = 0; cancelPinBottomRaf = null; runPin(); });
  }
  [70, 220].forEach((ms) => {
    const tid = setTimeout(() => { pinBottomTimers.delete(tid); runPin(); }, ms);
    pinBottomTimers.add(tid);
  });
}

function snapshotNearBottom(doc) {
  const a = doc?.getElementById('fx-chat-area');
  if (a) {
    fxWasNearBottom = a.scrollHeight - a.scrollTop - a.clientHeight <= 100;
    if (fxWasNearBottom) userScrollOverride = false;
  }
}

export function bindChatScrollAndInputEvents({ doc, hw, p$, areaEl, disposables, onLoadMoreScroll }) {
  const focusTimers = new Set();
  let resizeTimer = null;
  let followInputResize = false;
  let pendingMorphScroll = false;
  const inputEl = doc.getElementById('fx-input');

  const stopFollowingBottom = () => {
    followInputResize = false;
    userScrollOverride = true;
    setUserScrolledUpFlag(true);
    fxWasNearBottom = false;
    clearPinBottomSchedule();
  };

  disposables.add(registerRuntimeResettable('terminal:chat-scroll-pin', () => {
    clearPinBottomSchedule();
    pendingMorphScroll = false;
    userScrollOverride = false;
    setUserScrolledUpFlag(false);
    resetUnreadJumpPill(doc);
  }, { scope: 'chat_changed' }));
  disposables.add(() => {
    clearPinBottomSchedule();
    pendingMorphScroll = false;
    userScrollOverride = false;
    setUserScrolledUpFlag(false);
    resetUnreadJumpPill(doc);
    for (const tid of focusTimers) clearTimeout(tid);
    focusTimers.clear();
    if (resizeTimer) { clearTimeout(resizeTimer); resizeTimer = null; }
    if (scrollPagState.timer) { clearTimeout(scrollPagState.timer); scrollPagState.timer = null; }
    scrollPagState.loading = false;
  });

  if (areaEl) {
    disposables.listen(areaEl, 'wheel', (ev) => {
      if (ev.deltaY < 0) stopFollowingBottom();
    }, { passive: true });
    disposables.listen(areaEl, 'touchmove', stopFollowingBottom, { passive: true });
    disposables.listen(areaEl, 'pointerdown', (ev) => {
      // 气泡和图片的普通点击不接管滚动，仅在按住原生滚动条时暂停补滚。
      if (ev.target !== areaEl || ev.pointerType === 'touch' || !Number.isFinite(ev.clientX)) return;
      const rect = areaEl.getBoundingClientRect();
      const scale = areaEl.offsetWidth ? rect.width / areaEl.offsetWidth : 1;
      const left = rect.left + (areaEl.clientLeft || 0) * scale;
      const right = left + areaEl.clientWidth * scale;
      if (areaEl.offsetWidth > areaEl.clientWidth && (ev.clientX < left || ev.clientX >= right)) stopFollowingBottom();
    }, { passive: true });
    disposables.listen(doc, 'keydown', (ev) => {
      if (ev.defaultPrevented || !doc.getElementById('fx-view-chat')?.classList.contains('active') || !ownsTerminalKey(ev)) return;
      if (ev.target?.closest?.('input, textarea, select, [contenteditable="true"], [role="textbox"]')) return;
      if (ev.key === ' ' && ev.target?.closest?.('button, a, [role="button"]')) return;
      const upward = ['ArrowUp', 'PageUp', 'Home'].includes(ev.key) || (ev.key === ' ' && ev.shiftKey);
      const downward = ['ArrowDown', 'PageDown', 'End', ' '].includes(ev.key);
      const atBottom = areaEl.scrollHeight - areaEl.scrollTop - areaEl.clientHeight <= 2;
      if (upward || (downward && !atBottom)) stopFollowingBottom();
    });
    disposables.listen(areaEl, 'load', () => {
      if (fxWasNearBottom && !uiState.batchMode && uiState.currentChatChar) doForceScroll();
    }, true);
    bindChatAreaScroll(areaEl, p$, disposables, scrollPagState, onLoadMoreScroll, (nearBottom) => {
      // 主动翻阅后，接近底部不等于同意补滚；回到实际底部才恢复跟随。
      if (userScrollOverride && areaEl.scrollHeight - areaEl.scrollTop - areaEl.clientHeight <= 2) {
        userScrollOverride = false;
        setUserScrolledUpFlag(false);
      }
      if (nearBottom) resetUnreadJumpPill(doc);
      fxWasNearBottom = (nearBottom || (followInputResize && doc.activeElement === inputEl)) && !userScrollOverride;
    });
  }

  const scrollBtnEl = doc.getElementById('fx-scroll-bottom-btn');
  if (scrollBtnEl) {
    disposables.listen(scrollBtnEl, 'click', () => {
      userScrollOverride = false; setUserScrolledUpFlag(false); fxWasNearBottom = true;
      resetUnreadJumpPill(doc);
      if (areaEl) {
        if (typeof areaEl.scrollTo === 'function') areaEl.scrollTo({ top: areaEl.scrollHeight, behavior: 'smooth' });
        else areaEl.scrollTop = areaEl.scrollHeight;
      }
      scrollBtnEl.classList.remove('is-show');
    });
  }

  if (inputEl) {
    const snapshotInputScroll = () => { snapshotNearBottom(doc); followInputResize = fxWasNearBottom; };
    disposables.listen(inputEl, 'touchstart', snapshotInputScroll, { passive: true });
    disposables.listen(inputEl, 'mousedown', snapshotInputScroll);
    disposables.listen(inputEl, 'focus', () => {
      followInputResize = followInputResize || fxWasNearBottom;
      if (followInputResize) fxWasNearBottom = true;
      closePlusDrawer();
      if (!fxWasNearBottom || uiState.batchMode) return;
      doForceScroll();
      [120, 320].forEach((ms) => {
        const tid = setTimeout(() => { focusTimers.delete(tid); if (fxWasNearBottom && !uiState.batchMode) doForceScroll(); }, ms);
        focusTimers.add(tid);
      });
    });
    disposables.listen(inputEl, 'blur', () => { followInputResize = false; });
    disposables.listen(inputEl, 'input', () => {
      if (!inputEl.closest?.('#fx-main-panel.fx-split')) {
        inputEl.style.height = 'auto';
        const sh = inputEl.scrollHeight;
        inputEl.style.height = Math.min(sh, 116) + 'px';
        inputEl.style.overflowY = sh > 116 ? 'auto' : 'hidden';
      }
      if (fxWasNearBottom) doForceScroll();
      updateSendButtonIcon();
    });
    disposables.listen(inputEl, 'keydown', (e) => {
      if (handleMentionKeydown(e, inputEl)) return;
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); p$('#fx-send-btn').trigger('click'); }
    });
  }

  const panelEl = areaEl?.closest?.('#fx-main-panel') || doc.getElementById('fx-main-panel');
  const isPanelMorphing = () => Boolean(panelEl?.classList?.contains?.('fx-panel-morphing') || panelEl?.dataset?.fxMorphing === '1');
  const handleViewportResize = () => {
    if (!uiState.currentChatChar || uiState.batchMode || !fxWasNearBottom) return;
    doForceScroll();
    if (resizeTimer) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { resizeTimer = null; if (fxWasNearBottom && !uiState.batchMode) doForceScroll(); }, 140);
  };
  const handleAreaResize = () => {
    if (isPanelMorphing()) { pendingMorphScroll = true; return; }
    handleViewportResize();
  };
  if (panelEl) {
    disposables.listen(panelEl, 'fx:panel-morph-end', () => {
      if (!pendingMorphScroll) return;
      pendingMorphScroll = false;
      handleViewportResize();
    });
  }
  if (hw?.visualViewport) disposables.listen(hw.visualViewport, 'resize', handleViewportResize);
  if (hw) disposables.listen(hw, 'resize', handleViewportResize);
  if (areaEl && typeof hw?.ResizeObserver === 'function') {
    const observer = new hw.ResizeObserver(handleAreaResize);
    observer.observe(areaEl);
    disposables.add(() => { pendingMorphScroll = false; observer.disconnect(); });
  }

  return { stopFollowingBottom };
}
