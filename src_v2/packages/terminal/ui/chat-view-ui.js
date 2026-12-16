/**
 * @file chat-view-ui.js
 * @description 飞讯聊天会话视图：消息列表渲染、表情与引用渲染、委托事件绑定与批量操作栏
 */

import { getHostWin, getHostDoc, getJQ, getPlayerName } from '../core/host-env.js';
import { sharedQueue, uiState } from '../core/state.js';
import { registerRuntimeResettable } from '../core/services/store-kit.js';
import { getFeixunLogs, getUnreadCounts, saveUnreadCounts, getFxGlobalConfig, getFxUserProfile } from '../core/storage-config.js';
import { fxResolveSignature, fxParseGameTime, getCurrentGameTime } from '../core/time-quote.js';
import { fxEmojiImgLoadHandler, fxEmojiImgErrorHandler, fxEmojiManualRetry, fxGetFavoriteEmojis } from '../core/emoji-system.js';
import { handlePokeAction } from '../core/poke-runner.js';
import { fxRerollProactiveMessage } from '../core/proactive-reroll.js';
import { updateBatchBarUI, fxEnterBatchMode, fxExitBatchMode, fxEditMessage } from '../core/send-delete.js';
import { switchSubView, updateFloatingBallBadge, updateCurrentTimeBarUI } from './shell-layout.js';
import { fxRenderEmojiPanel, fxRestoreEmojiPanelToChat, fxOpenAnchoredEmojiPanel } from './emoji-panel-ui.js';
import { refreshGroupHeaderUI } from './group-modals-ui.js';
import { patchContactRow } from './contact-list-ui.js';
import { updateChatRelBarUI } from './chat-rel-bar-ui.js';
import { showToast } from './kit/toast.js';
import { ownsTerminalKey } from './kit/overlay-stack.js';
import { bindImageRetryHandler } from './kit/avatar-media.js';
import { setHeaderSubtitle } from './shell/shell-header.js';
import {
  doForceScroll, triggerPokeShake, updateSendButtonIcon, fxClearPendingReply, fxSetPendingReply,
  fxRestoreDraftFromMessages, fxJumpToQuotedMessage, fxFixTime, fxEditTime, bindChatSendAndBatchBar,
} from './chat-actions-ui.js';
import { resetComposerTokens } from './composer-tokens.js';
import { openCharTagsModal } from './char-tags-modal.js';
import { hydrateChatPhotos, resolveChatShareMeta } from './chat-media-render.js';
import { jumpToSharedTarget } from './chat-share-modal.js';
import { advancePendingRedPackets } from '../core/payment-engine.js';
import { openTransferActionModal, openRedPacketModal } from './payment-ui.js';
import { resetMentionState, closeMentionPopup, handleMentionKeydown, bindChatMentionEvents } from './chat-mention-ui.js';
import { closePlusDrawer, clearPendingAttachment, bindChatComposerEvents } from './chat-composer-ui.js';
import * as render from './chat-view-render.js';

export { doForceScroll, triggerPokeShake, updateSendButtonIcon, fxRestoreDraftFromMessages };

let fxWasNearBottom = true;
let userScrollOverride = false;
const scrollPagState = { charKey: '', startIdx: 0, loading: false, timer: null, suppressUntil: 0, cooldownUntil: 0 };
const activeTimeHideTimers = new Set();
const pinBottomTimers = new Set();
let pinBottomRaf = 0;
let cancelPinBottomRaf = null;
const renderedChat = { charKey: '', bm: false, startIdx: 0, msgIds: [], sigs: new Map(), lastDividerState: null };

function clearPinBottomSchedule() {
  scrollPagState.suppressUntil = 0;
  if (pinBottomRaf) {
    try { (cancelPinBottomRaf || clearTimeout)(pinBottomRaf); } catch { /* ignore */ }
    pinBottomRaf = 0;
    cancelPinBottomRaf = null;
  }
  for (const tid of pinBottomTimers) clearTimeout(tid);
  pinBottomTimers.clear();
}

function schedulePinChatToBottom(charKey) {
  clearPinBottomSchedule();
  userScrollOverride = false;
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

function resetRenderedChat() {
  renderedChat.charKey = ''; renderedChat.bm = false; renderedChat.startIdx = 0;
  renderedChat.msgIds = []; renderedChat.sigs.clear(); renderedChat.lastDividerState = null;
}

function buildRenderCtx(charKey, logs) {
  const fxRetainCount = Math.max(0, parseInt(getFxGlobalConfig().retain_raw_count, 10) || 0);
  let lastUserIndex = -1;
  for (let i = logs.length - 1; i >= 0; i--) if (logs[i].isUser && logs[i].type !== 'poke') { lastUserIndex = i; break; }
  return {
    charKey, logs, bm: Boolean(uiState.batchMode && uiState.batchCharKey === charKey),
    fxHiddenFromIdx: logs.length - fxRetainCount, lastUserIndex, userName: getPlayerName(), userAvatar: getFxUserProfile().avatar,
    isGroup: charKey.startsWith('group_'), nowGameParsed: fxParseGameTime(getCurrentGameTime()), favEmojiSet: new Set(fxGetFavoriteEmojis()),
  };
}

const msgSig = (ctx, logs, i) => render.computeMsgRenderSig(logs[i], {
  index: i, totalCount: logs.length, isLastUser: i === ctx.lastUserIndex, isHidden: i < ctx.fxHiddenFromIdx,
  isGroup: ctx.isGroup, bm: ctx.bm, isSelected: Boolean(ctx.bm && uiState.batchSelected.has(logs[i].msgId)),
});

function syncTypingRowInArea($area, charKey, animateLast) {
  if (!$area?.length) return false;
  $area.find('.fx-typing-row').remove();
  const html = render.buildTypingRowHtml(charKey, animateLast);
  if (html) $area.append(html);
  return Boolean(html);
}

const hydrateNodesPhotos = (p$, nodes) => { if (p$ && nodes?.length) hydrateChatPhotos(p$(nodes)); };
const snapshotNearBottom = (doc) => { const a = doc?.getElementById('fx-chat-area'); if (a) { fxWasNearBottom = a.scrollHeight - a.scrollTop - a.clientHeight <= 100; if (fxWasNearBottom) userScrollOverride = false; } };

export function fxSyncTypingBubbleUI(charKey, animateLast = true) {
  if (uiState.currentChatChar !== charKey) return;
  const $area = getJQ()?.('#fx-chat-area');
  if ($area?.length && syncTypingRowInArea($area, charKey, animateLast) && $area[0]) $area[0].scrollTop = $area[0].scrollHeight;
}

export async function openChat(charKey, { preserveDraft = false } = {}) {
  const p$ = getJQ();
  if (!p$) return;
  const keepDraft = preserveDraft && uiState.composerCharKey === charKey;
  registerRuntimeResettable('terminal:composer-owner', () => { uiState.composerCharKey = null; });
  uiState.currentChatChar = charKey;
  uiState.loadedCount[charKey] = uiState.pageSize;
  scrollPagState.cooldownUntil = 0;
  const isGroup = charKey.startsWith('group_');
  const unreads = getUnreadCounts();
  if (unreads[charKey]) { unreads[charKey] = 0; await saveUnreadCounts(unreads); updateFloatingBallBadge(); }

  switchSubView('chat');
  if (isGroup) refreshGroupHeaderUI(charKey);
  else setHeaderSubtitle(fxResolveSignature(charKey) || '');

  uiState.activeEmojiTabId = null; uiState.emojiManageMode = false;
  p$('#fx-emoji-panel').empty().hide();
  closePlusDrawer(); resetMentionState();
  if (!keepDraft) {
    clearPendingAttachment(); fxClearPendingReply(); resetComposerTokens();
    p$('#fx-input').val('').css('height', 'auto');
  }
  uiState.composerCharKey = charKey;
  fxWasNearBottom = true;
  updateChatRelBarUI(charKey); updateSendButtonIcon(); renderChatMessages(charKey, false, 1, true);
  schedulePinChatToBottom(charKey);
  if (isGroup) advancePendingRedPackets(charKey).catch(() => {});
}

function patchChangedRows(charKey, logs, ctx, fromIdx, toIdx) {
  for (let i = fromIdx; i < toIdx; i++) if (renderedChat.sigs.get(logs[i].msgId) !== msgSig(ctx, logs, i)) patchChatMessage(charKey, logs[i].msgId);
}

export function patchChatMessage(charKey, msgId) {
  const [p$, doc] = [getJQ(), getHostDoc()];
  const areaEl = p$?.('#fx-chat-area')[0];
  const logs = getFeixunLogs()[charKey] || [];
  const idx = logs.findIndex((m) => m.msgId === msgId);
  const oldRow = areaEl && idx !== -1 && uiState.currentChatChar === charKey ? render.findMsgRowEl(areaEl, msgId) : null;
  if (!doc || !oldRow) return false;
  const ctx = buildRenderCtx(charKey, logs);
  const rowHtml = render.buildChatMsgRowHtml({
    ...ctx, msg: logs[idx], index: idx, totalCount: logs.length, isTimeValid: Boolean(fxParseGameTime(logs[idx].gameTime)), animClass: '',
  });
  const nextRow = render.replaceRowElWithHtml(areaEl, doc, oldRow, rowHtml);
  if (idx === logs.length - 1 && areaEl.closest?.('.fx-split')) patchContactRow(charKey);
  renderedChat.sigs.set(msgId, msgSig(ctx, logs, idx));
  if (nextRow) hydrateNodesPhotos(p$, [nextRow]);
  return true;
}

export function appendChatMessage(charKey, msgOrList = null, { animate = true, animateCount = 1, autoScroll = true } = {}) {
  const [p$, doc] = [getJQ(), getHostDoc()];
  if (!p$ || !doc || uiState.currentChatChar !== charKey) return false;
  const $area = p$('#fx-chat-area'), areaEl = $area[0];
  const rawLogs = getFeixunLogs()[charKey] || [];
  const extra = msgOrList ? (Array.isArray(msgOrList) ? msgOrList : [msgOrList]) : [];
  const prevEnd = renderedChat.startIdx + renderedChat.msgIds.length;
  const existingSet = new Set(rawLogs.map((m) => m.msgId));
  const missing = extra.filter((m) => m && !existingSet.has(m.msgId));
  const logs = missing.length ? rawLogs.concat(missing) : rawLogs;
  const bm = Boolean(uiState.batchMode && uiState.batchCharKey === charKey);
  if (!areaEl || renderedChat.charKey !== charKey || renderedChat.bm !== bm || logs.length <= prevEnd) {
    renderChatMessages(charKey, animate, animateCount, autoScroll); return true;
  }
  $area.find('.fx-chat-empty-tip').remove();
  if (areaEl.closest?.('.fx-split')) patchContactRow(charKey);
  const ctx = buildRenderCtx(charKey, logs);
  patchChangedRows(charKey, logs, ctx, renderedChat.startIdx, prevEnd);
  const animFrom = animate ? Math.max(prevEnd, logs.length - Math.max(1, parseInt(String(animateCount), 10) || 1)) : -1;
  const slice = render.buildChatSliceHtml({ ...ctx, logs, fromIdx: prevEnd, toIdx: logs.length, animateFromIndex: animFrom, dividerState: renderedChat.lastDividerState });
  const inserted = render.appendHtmlToArea(areaEl, doc, slice.html, $area.find('.fx-typing-row')[0] || null);
  renderedChat.msgIds.push(...slice.msgIds);
  for (const [k, v] of slice.sigs) renderedChat.sigs.set(k, v);
  renderedChat.lastDividerState = slice.dividerState;
  syncTypingRowInArea($area, charKey, animate);
  hydrateNodesPhotos(p$, inserted);
  if (autoScroll && !ctx.bm) { fxWasNearBottom = true; doForceScroll(); }
  return true;
}

export function prependChatHistory(charKey) {
  const [p$, doc] = [getJQ(), getHostDoc()];
  if (!p$ || !doc || uiState.currentChatChar !== charKey) return false;
  const $area = p$('#fx-chat-area'), areaEl = $area[0];
  const logs = getFeixunLogs()[charKey] || [];
  const prevStart = renderedChat.startIdx;
  const newStart = logs.length - Math.min(uiState.loadedCount[charKey] || uiState.pageSize, logs.length);
  if (!areaEl || newStart >= prevStart || renderedChat.charKey !== charKey) return false;
  $area.find('#fx-load-more').remove();
  const [prevHeight, prevTop] = [areaEl.scrollHeight, areaEl.scrollTop];
  const ctx = buildRenderCtx(charKey, logs);
  const slice = render.buildChatSliceHtml({ ...ctx, logs, fromIdx: newStart, toIdx: prevStart, animateFromIndex: -1 });
  const firstOld = render.findMsgRowEl(areaEl, logs[prevStart]?.msgId);
  let prevNode = firstOld?.previousElementSibling ?? null;
  if (!prevNode && firstOld && areaEl.children) {
    const children = Array.from(areaEl.children);
    const idx = children.indexOf(firstOld);
    if (idx > 0) prevNode = children[idx - 1] || null;
  }
  if (prevNode?.classList?.contains?.('fx-time-divider')) {
    const fp = fxParseGameTime(logs[prevStart]?.gameTime);
    const keep = fp && slice.dividerState && (slice.dividerState.msgsSinceLastDivider >= 12 || !slice.dividerState.lastShownDividerParsed || Math.abs(fp.totalMinutes - slice.dividerState.lastShownDividerParsed.totalMinutes) >= 30);
    if (!keep) { if (typeof prevNode.remove === 'function') prevNode.remove(); else areaEl.removeChild?.(prevNode); }
  }
  const lm = newStart > 0 ? '<div class="fx-load-more" id="fx-load-more"><i class="fa-solid fa-chevron-up"></i> 上拉加载更多</div>' : '';
  const inserted = render.prependHtmlToArea(areaEl, doc, lm + slice.html);
  renderedChat.startIdx = scrollPagState.startIdx = newStart;
  renderedChat.msgIds = slice.msgIds.concat(renderedChat.msgIds);
  for (const [k, v] of slice.sigs) renderedChat.sigs.set(k, v);
  hydrateNodesPhotos(p$, inserted);
  areaEl.scrollTop = prevTop + (areaEl.scrollHeight - prevHeight);
  scrollPagState.cooldownUntil = Date.now() + 320;
  return true;
}

export function renderChatMessages(charKey, animateLast = false, animateCount = 1, autoScroll = true) {
  const p$ = getJQ();
  if (!p$) return;
  if (uiState.batchMode && uiState.batchCharKey !== charKey) fxExitBatchMode();
  if (uiState.pendingReply && uiState.pendingReply.charKey !== charKey) fxClearPendingReply();
  updateCurrentTimeBarUI(); render.clearTimeHideTimers(p$, activeTimeHideTimers);
  if (uiState.currentChatChar === charKey) updateSendButtonIcon();
  if (scrollPagState.timer) { clearTimeout(scrollPagState.timer); scrollPagState.timer = null; }

  const logs = getFeixunLogs()[charKey] || [];
  if (!uiState.loadedCount[charKey]) uiState.loadedCount[charKey] = uiState.pageSize;
  const startIdx = logs.length - Math.min(uiState.loadedCount[charKey], logs.length);
  const bm = Boolean(uiState.batchMode && uiState.batchCharKey === charKey);
  const $area = p$('#fx-chat-area'), areaEl = $area[0];
  const hasDom = Boolean(areaEl?.children?.length && renderedChat.charKey === charKey && renderedChat.bm === bm && renderedChat.msgIds.length > 0);
  const prevEnd = renderedChat.startIdx + renderedChat.msgIds.length;
  const sameSlice = hasDom && logs.length >= prevEnd && renderedChat.msgIds.every((id, k) => logs[renderedChat.startIdx + k]?.msgId === id);

  if (sameSlice && logs.length > prevEnd) { appendChatMessage(charKey, null, { animate: animateLast, animateCount, autoScroll }); return; }
  if (sameSlice && startIdx < renderedChat.startIdx) { prependChatHistory(charKey); return; }
  if (sameSlice && logs.length === prevEnd) {
    patchChangedRows(charKey, logs, buildRenderCtx(charKey, logs), renderedChat.startIdx, logs.length);
    syncTypingRowInArea($area, charKey, animateLast);
    if (autoScroll && !bm) { fxWasNearBottom = true; doForceScroll(); }
    return;
  }

  if (areaEl?.closest?.('.fx-split') && renderedChat.charKey === charKey) patchContactRow(charKey);
  resetRenderedChat();
  $area.empty().toggleClass('fx-batch-mode', bm);
  scrollPagState.charKey = charKey; scrollPagState.startIdx = startIdx; scrollPagState.loading = false;
  const ctx = buildRenderCtx(charKey, logs);
  const built = render.buildChatAreaWithMeta({ ...ctx, startIdx, animateLast, animateCount });
  $area.html(built.html);
  Object.assign(renderedChat, { charKey, bm, startIdx, msgIds: built.slice.msgIds, sigs: built.slice.sigs, lastDividerState: built.slice.dividerState });
  hydrateChatPhotos($area);
  if (autoScroll && !bm) { fxWasNearBottom = true; doForceScroll(); }
}

export function bindChatViewEvents(disposables) {
  const [p$, doc, hw] = [getJQ(), getHostDoc(), getHostWin()];
  if (!p$ || !doc) return;
  const panelEl = doc.getElementById('fx-main-panel');
  if (panelEl) bindImageRetryHandler(panelEl, { selector: 'img[data-orig-src]', onLoad: fxEmojiImgLoadHandler, onError: fxEmojiImgErrorHandler, disposables });

  const $area = p$('#fx-chat-area'), areaEl = $area[0];
  const focusTimers = new Set();
  let resizeTimer = null;
  let followInputResize = false;
  disposables.add(registerRuntimeResettable('terminal:chat-scroll-pin', clearPinBottomSchedule, { scope: 'chat_changed' }));

  disposables.add(() => {
    clearPinBottomSchedule();
    for (const tid of focusTimers) clearTimeout(tid);
    focusTimers.clear();
    if (resizeTimer) { clearTimeout(resizeTimer); resizeTimer = null; }
    if (scrollPagState.timer) { clearTimeout(scrollPagState.timer); scrollPagState.timer = null; }
    scrollPagState.loading = false; resetRenderedChat(); render.clearTimeHideTimers(p$, activeTimeHideTimers);
  });

  if (areaEl) {
    const stopFollowingBottom = () => {
      followInputResize = false;
      userScrollOverride = true;
      fxWasNearBottom = false;
      clearPinBottomSchedule();
    };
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
    bindImageRetryHandler(areaEl, { selector: 'img.feixun-emoji', onRetry: (img) => fxEmojiManualRetry(img), disposables });
    render.bindChatHoverReveal(areaEl, p$, disposables, activeTimeHideTimers);
    render.bindChatAreaScroll(areaEl, p$, disposables, scrollPagState, (targetChar) => {
      uiState.loadedCount[targetChar] = (uiState.loadedCount[targetChar] || uiState.pageSize) + uiState.pageSize;
      if (!prependChatHistory(targetChar)) renderChatMessages(targetChar, false, 1, false);
    }, (nearBottom) => {
      // 主动翻阅后，接近底部不等于同意补滚；回到实际底部才恢复跟随。
      if (userScrollOverride && areaEl.scrollHeight - areaEl.scrollTop - areaEl.clientHeight <= 2) userScrollOverride = false;
      fxWasNearBottom = (nearBottom || (followInputResize && doc.activeElement === inputEl)) && !userScrollOverride;
    });
    render.bindChatAreaClicks(areaEl, p$, disposables, {
      onAction: (act, ck, mid) => {
        if (act === 'delete-msg') fxEnterBatchMode(ck, mid);
        else if (act === 'edit-msg') fxEditMessage(ck, mid);
        else if (act === 'reply-msg') fxSetPendingReply(ck, mid);
        else if (act === 'reroll-proactive') fxRerollProactiveMessage(ck, mid);
      },
      onQuote: (charKey, msgId) => { stopFollowingBottom(); fxJumpToQuotedMessage(charKey, msgId); }, onTimeFix: fxFixTime, onTimeEdit: fxEditTime, onBatchChange: updateBatchBarUI,
      onLoadMore: () => {
        if (scrollPagState.loading || scrollPagState.startIdx <= 0 || !scrollPagState.charKey) return;
        const targetChar = scrollPagState.charKey;
        scrollPagState.loading = true;
        try {
          uiState.loadedCount[targetChar] = (uiState.loadedCount[targetChar] || uiState.pageSize) + uiState.pageSize;
          if (!prependChatHistory(targetChar)) renderChatMessages(targetChar, false, 1, false);
        } finally {
          scrollPagState.loading = false;
        }
      },
      onPayCard: (kind, msgId) => {
        const key = uiState.currentChatChar;
        if (key && msgId) { if (kind === 'transfer') openTransferActionModal(key, msgId); else if (kind === 'redpacket') openRedPacketModal(key, msgId); }
      },
      onShareCard: (msgId) => {
        const key = uiState.currentChatChar;
        const msg = key && msgId ? (getFeixunLogs()[key] || []).find((m) => m.msgId === msgId) : null;
        const meta = resolveChatShareMeta(msg);
        if (meta) jumpToSharedTarget(meta);
      },
      onAvatarDblClick: (name) => {
        if (sharedQueue.isQueueRunning) { showToast('后台任务处理中，请稍后再戳。', { type: 'warning' }); return; }
        if (uiState.currentChatChar) handlePokeAction(uiState.currentChatChar, name);
      },
      onAvatarClick: (name) => openCharTagsModal(uiState.currentChatChar && !String(uiState.currentChatChar).startsWith('group_') ? uiState.currentChatChar : name),
    });
  }

  const scrollBtnEl = doc.getElementById('fx-scroll-bottom-btn');
  if (scrollBtnEl) {
    disposables.listen(scrollBtnEl, 'click', () => {
      userScrollOverride = false; fxWasNearBottom = true;
      if (areaEl) {
        if (typeof areaEl.scrollTo === 'function') areaEl.scrollTo({ top: areaEl.scrollHeight, behavior: 'smooth' });
        else areaEl.scrollTop = areaEl.scrollHeight;
      }
      scrollBtnEl.classList.remove('is-show');
    });
  }

  const inputEl = doc.getElementById('fx-input');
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
      inputEl.style.height = 'auto';
      const sh = inputEl.scrollHeight;
      inputEl.style.height = Math.min(sh, 116) + 'px';
      inputEl.style.overflowY = sh > 116 ? 'auto' : 'hidden';
      if (fxWasNearBottom) doForceScroll();
      updateSendButtonIcon();
    });
    disposables.listen(inputEl, 'keydown', (e) => {
      if (handleMentionKeydown(e, inputEl)) return;
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); p$('#fx-send-btn').trigger('click'); }
    });
  }

  const emojiBtnEl = doc.getElementById('fx-emoji-toggle');
  if (emojiBtnEl) {
    disposables.listen(emojiBtnEl, 'click', (e) => {
      e.stopPropagation();
      const $ep = p$('#fx-emoji-panel');
      if ($ep.is(':visible') && !$ep.hasClass('is-moments-picker')) { fxRestoreEmojiPanelToChat(); return; }
      fxRestoreEmojiPanelToChat(); closeMentionPopup(); closePlusDrawer();
      uiState.emojiManageMode = false;
      fxOpenAnchoredEmojiPanel(emojiBtnEl, () => fxRenderEmojiPanel(uiState.currentChatChar));
    });
  }

  disposables.listen(doc, 'click', (e) => { if (!p$(e.target).closest('#fx-mention-panel, #fx-input').length) closeMentionPopup(); });
  bindChatMentionEvents(disposables); bindChatComposerEvents(disposables); bindChatSendAndBatchBar(doc, p$, disposables);

  const handleViewportResize = () => {
    if (!uiState.currentChatChar || uiState.batchMode || !fxWasNearBottom) return;
    doForceScroll();
    if (resizeTimer) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { resizeTimer = null; if (fxWasNearBottom && !uiState.batchMode) doForceScroll(); }, 140);
  };
  if (hw?.visualViewport) disposables.listen(hw.visualViewport, 'resize', handleViewportResize);
  if (hw) disposables.listen(hw, 'resize', handleViewportResize);
  if (areaEl && typeof hw?.ResizeObserver === 'function') {
    const observer = new hw.ResizeObserver(handleViewportResize);
    observer.observe(areaEl);
    disposables.add(() => observer.disconnect());
  }
}
