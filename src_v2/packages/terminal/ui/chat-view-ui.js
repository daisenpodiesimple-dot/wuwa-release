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
import { getMsgBatchKey, isMsgBatchSelected, updateBatchBarUI, fxEnterBatchMode, fxExitBatchMode, fxEditMessage } from '../core/send-delete.js';
import { switchSubView, updateFloatingBallBadge, updateCurrentTimeBarUI } from './shell-layout.js';
import { fxRenderEmojiPanel, fxRestoreEmojiPanelToChat, fxOpenAnchoredEmojiPanel, fxCloseEmojiPanel } from './emoji-panel-ui.js';
import { refreshGroupHeaderUI } from './group-modals-ui.js';
import { patchContactRow } from './contact-list-ui.js';
import { updateChatRelBarUI } from './chat-rel-bar-ui.js';
import { showToast } from './kit/toast.js';
import { armAnimClassCleanup } from './kit/anim-cleanup.js';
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
import { resetMentionState, closeMentionPopup, bindChatMentionEvents } from './chat-mention-ui.js';
import { closePlusDrawer, clearPendingAttachment, bindChatComposerEvents } from './chat-composer-ui.js';
import {
  scrollPagState, markNearBottom, schedulePinChatToBottom, bindChatScrollAndInputEvents,
} from './chat-view-scroll.js';
import * as render from './chat-view-render.js';

export { doForceScroll, triggerPokeShake, updateSendButtonIcon, fxRestoreDraftFromMessages };

const activeTimeHideTimers = new Set();
const renderedChat = { charKey: '', bm: false, startIdx: 0, msgIds: [], sigs: new Map(), lastDividerState: null };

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
  isGroup: ctx.isGroup, bm: ctx.bm, isSelected: Boolean(ctx.bm && isMsgBatchSelected(logs[i], uiState.batchSelected)),
});

function syncTypingRowInArea($area, charKey, animateLast) {
  if (!$area?.length) return false;
  const target = render.resolveTypingBubbleTarget(charKey);
  const existing = $area.find('.fx-typing-row');
  if (!target) {
    if (existing.length) existing.remove();
    return false;
  }
  const lastChild = $area[0]?.lastElementChild;
  if (
    existing.length === 1 &&
    lastChild === existing[0] &&
    lastChild.getAttribute?.('data-typing-key') === String(charKey) &&
    lastChild.getAttribute?.('data-typing-name') === String(target.tName)
  ) {
    return false;
  }
  if (existing.length) existing.remove();
  const html = render.buildTypingRowHtml(charKey, animateLast);
  if (html) $area.append(html);
  return Boolean(html);
}

const hydrateNodesPhotos = (p$, nodes) => { if (p$ && nodes?.length) hydrateChatPhotos(p$(nodes)); };
function armChatRowAnimCleanup(areaEl) {
  for (const row of areaEl?.querySelectorAll?.('.fx-msg-row.fx-anim-fade-up, .fx-msg-row.fx-anim-fade-up-delayed') || []) {
    if (row.classList?.contains?.('fx-typing-row')) continue;
    if (row.classList?.contains?.('fx-anim-fade-up')) armAnimClassCleanup(row, 'fx-anim-fade-up', 380);
    if (row.classList?.contains?.('fx-anim-fade-up-delayed')) armAnimClassCleanup(row, 'fx-anim-fade-up-delayed', 520);
  }
}

export function fxSyncTypingBubbleUI(charKey, animateLast = true) {
  if (uiState.currentChatChar !== charKey) return;
  const $area = getJQ()?.('#fx-chat-area');
  if ($area?.length && syncTypingRowInArea($area, charKey, animateLast) && $area[0]) $area[0].scrollTop = $area[0].scrollHeight;
}

export async function openChat(charKey, { preserveDraft = false, push = false } = {}) {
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

  switchSubView('chat', { ...(push ? { push: true } : {}), charKey });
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
  markNearBottom();
  updateChatRelBarUI(charKey); updateSendButtonIcon(); renderChatMessages(charKey, false, 1, true);
  schedulePinChatToBottom(charKey);
  if (isGroup) advancePendingRedPackets(charKey).catch(() => {});
}

function scheduleDeferredRowPatch(charKey, key, rowEl) {
  if (!rowEl || rowEl._fxDeferredPatchArmed) return;
  rowEl._fxDeferredPatchArmed = true;
  let done = false;
  const run = () => {
    if (done) return;
    done = true;
    rowEl._fxDeferredPatchArmed = false;
    rowEl.removeEventListener?.('animationend', onEnd);
    rowEl.removeEventListener?.('animationcancel', onEnd);
    if (uiState.currentChatChar === charKey && rowEl.isConnected !== false) {
      patchChatMessage(charKey, key);
    }
  };
  const onEnd = (ev) => { if (!ev || ev.target === rowEl) run(); };
  rowEl.addEventListener?.('animationend', onEnd);
  rowEl.addEventListener?.('animationcancel', onEnd);
  const tid = setTimeout(run, 340);
  if (typeof tid?.unref === 'function') tid.unref();
}

function patchChangedRows(charKey, logs, ctx, fromIdx, toIdx) {
  const areaEl = getJQ()?.('#fx-chat-area')[0];
  for (let i = fromIdx; i < toIdx; i++) {
    const key = getMsgBatchKey(logs[i]);
    if (renderedChat.sigs.get(key) === msgSig(ctx, logs, i)) continue;
    const oldRow = areaEl ? render.findMsgRowEl(areaEl, key) : null;
    if (oldRow?.classList?.contains?.('fx-anim-fade-up') || oldRow?.classList?.contains?.('fx-anim-fade-up-delayed')) {
      scheduleDeferredRowPatch(charKey, key, oldRow);
      continue;
    }
    patchChatMessage(charKey, key);
  }
}

export function patchChatMessage(charKey, key) {
  const [p$, doc] = [getJQ(), getHostDoc()];
  const areaEl = p$?.('#fx-chat-area')[0];
  const logs = getFeixunLogs()[charKey] || [];
  const idx = logs.findIndex((m) => getMsgBatchKey(m) === key || m.msgId === key);
  const matchedKey = idx !== -1 ? getMsgBatchKey(logs[idx]) : key;
  const oldRow = areaEl && idx !== -1 && uiState.currentChatChar === charKey ? (render.findMsgRowEl(areaEl, matchedKey) || render.findMsgRowEl(areaEl, key)) : null;
  if (!doc || !oldRow) return false;
  const ctx = buildRenderCtx(charKey, logs);
  const rowHtml = render.buildChatMsgRowHtml({
    ...ctx, msg: logs[idx], index: idx, totalCount: logs.length, isTimeValid: Boolean(fxParseGameTime(logs[idx].gameTime)), animClass: '',
  });
  const nextRow = render.replaceRowElWithHtml(areaEl, doc, oldRow, rowHtml);
  if (idx === logs.length - 1 && areaEl.closest?.('.fx-split')) patchContactRow(charKey);
  renderedChat.sigs.set(matchedKey, msgSig(ctx, logs, idx));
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
  const existingSet = new Set(rawLogs.map((m) => getMsgBatchKey(m)));
  const missing = extra.filter((m) => m && !existingSet.has(getMsgBatchKey(m)));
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
  if (animate) armChatRowAnimCleanup(areaEl);
  renderedChat.msgIds.push(...slice.msgIds);
  for (const [k, v] of slice.sigs) renderedChat.sigs.set(k, v);
  renderedChat.lastDividerState = slice.dividerState;
  syncTypingRowInArea($area, charKey, animate);
  hydrateNodesPhotos(p$, inserted);
  if (autoScroll && !ctx.bm) { markNearBottom(); doForceScroll(); }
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
  const firstOld = render.findMsgRowEl(areaEl, getMsgBatchKey(logs[prevStart]));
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
  const sameSlice = hasDom && logs.length >= prevEnd && renderedChat.msgIds.every((id, k) => getMsgBatchKey(logs[renderedChat.startIdx + k]) === id);

  if (sameSlice && logs.length > prevEnd) { appendChatMessage(charKey, null, { animate: animateLast, animateCount, autoScroll }); return; }
  if (sameSlice && startIdx < renderedChat.startIdx) { prependChatHistory(charKey); return; }
  if (sameSlice && logs.length === prevEnd) {
    patchChangedRows(charKey, logs, buildRenderCtx(charKey, logs), renderedChat.startIdx, logs.length);
    syncTypingRowInArea($area, charKey, animateLast);
    if (autoScroll && !bm) { markNearBottom(); doForceScroll(); }
    return;
  }

  if (areaEl?.closest?.('.fx-split') && renderedChat.charKey === charKey) patchContactRow(charKey);
  resetRenderedChat();
  $area.empty().toggleClass('fx-batch-mode', bm);
  scrollPagState.charKey = charKey; scrollPagState.startIdx = startIdx; scrollPagState.loading = false;
  const ctx = buildRenderCtx(charKey, logs);
  const built = render.buildChatAreaWithMeta({ ...ctx, startIdx, animateLast, animateCount });
  $area.html(built.html);
  if (animateLast) armChatRowAnimCleanup(areaEl);
  Object.assign(renderedChat, { charKey, bm, startIdx, msgIds: built.slice.msgIds, sigs: built.slice.sigs, lastDividerState: built.slice.dividerState });
  hydrateChatPhotos($area);
  if (autoScroll && !bm) { markNearBottom(); doForceScroll(); }
}

export function bindChatViewEvents(disposables) {
  const [p$, doc, hw] = [getJQ(), getHostDoc(), getHostWin()];
  if (!p$ || !doc) return;
  const panelEl = doc.getElementById('fx-main-panel');
  if (panelEl) bindImageRetryHandler(panelEl, { selector: 'img[data-orig-src]', onLoad: fxEmojiImgLoadHandler, onError: fxEmojiImgErrorHandler, disposables });

  const $area = p$('#fx-chat-area'), areaEl = $area[0];
  disposables.add(() => {
    resetRenderedChat();
    render.clearTimeHideTimers(p$, activeTimeHideTimers);
  });

  const { stopFollowingBottom } = bindChatScrollAndInputEvents({
    doc, hw, p$, areaEl, disposables,
    onLoadMoreScroll: (targetChar) => {
      uiState.loadedCount[targetChar] = (uiState.loadedCount[targetChar] || uiState.pageSize) + uiState.pageSize;
      if (!prependChatHistory(targetChar)) renderChatMessages(targetChar, false, 1, false);
    },
  });

  if (areaEl) {
    bindImageRetryHandler(areaEl, { selector: 'img.feixun-emoji', onRetry: (img) => fxEmojiManualRetry(img), disposables });
    render.bindChatHoverReveal(areaEl, p$, disposables, activeTimeHideTimers);
    render.bindChatAreaClicks(areaEl, p$, disposables, {
      onAction: (act, ck, mid, batchKey) => {
        if (act === 'delete-msg') fxEnterBatchMode(ck, batchKey || mid);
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

  const emojiBtnEl = doc.getElementById('fx-emoji-toggle');
  if (emojiBtnEl) {
    disposables.listen(emojiBtnEl, 'click', (e) => {
      e.stopPropagation();
      const $ep = p$('#fx-emoji-panel');
      if ($ep.hasClass('is-open') && !$ep.hasClass('is-moments-picker')) { fxCloseEmojiPanel(false); return; }
      fxRestoreEmojiPanelToChat(); closeMentionPopup(); closePlusDrawer();
      uiState.emojiManageMode = false;
      fxOpenAnchoredEmojiPanel(emojiBtnEl, () => fxRenderEmojiPanel(uiState.currentChatChar));
    });
  }

  disposables.listen(doc, 'click', (e) => { if (!p$(e.target).closest('#fx-mention-panel, #fx-input').length) closeMentionPopup(); });
  bindChatMentionEvents(disposables); bindChatComposerEvents(disposables); bindChatSendAndBatchBar(doc, p$, disposables);
}
