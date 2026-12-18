/**
 * @file chat-actions-ui.js
 * @description 飞讯聊天区交互动作：滚动贴底、抖动动画、引用回复与定位高亮、单条时间修复与编辑
 */

import { DisposableStore, escHtml } from '../../../shared/utils/dom.js';
import { getHostDoc, getJQ, getPlayerName } from '../core/host-env.js';
import { sharedQueue, uiState, uiHooks, withStoreLock } from '../core/state.js';
import { registerRuntimeResettable } from '../core/services/store-kit.js';
import { getFeixunLogs, saveFeixunLogs } from '../core/storage-config.js';
import { fxFindLastValidTime, fxWashEmojiTags, getDisplayName } from '../core/time-quote.js';
import {
  fxGetQuietPending,
  handleQuietSendMessage,
  handleTriggerQuietReplies,
  handleGroupSendMessage,
  handleSendMessage,
  handleSendMessageBatch,
  updateBatchBarUI,
  fxExitBatchMode,
  fxBatchDelete,
} from '../core/send-delete.js';
import { checkChatSendAllowed } from '../core/chat-mutation-guard.js';
import { refreshChatMutationControls } from './chat-mutation-ui.js';
import { openModal, closeModal } from './kit/dialog.js';
import { showToast } from './kit/toast.js';
import { formatChatMediaSummary } from './chat-media-render.js';
import { insertMentionToken, resetMentionState, restoreMentionsFromText } from './chat-mention-ui.js';
import {
  clearPendingAttachment,
  setPendingAttachment,
  demoteTopBarsIntoInput,
  closePlusDrawer,
} from './chat-composer-ui.js';
import { resetComposerTokens, registerReplyToken, hasRegisteredInlineTokens } from './composer-tokens.js';
import {
  parseComposerDraft,
  materializeComposerParts,
  insertReplyTokenOnCaretLine,
  buildRestoredDraftFromMessages,
} from './composer-draft.js';

let pokeShakeTimer = null;
let jumpHighlightTimer = null;
let actionsStore = null;

function clearChatActionTimers() {
  if (pokeShakeTimer) { clearTimeout(pokeShakeTimer); pokeShakeTimer = null; }
  if (jumpHighlightTimer) { clearTimeout(jumpHighlightTimer); jumpHighlightTimer = null; }
}

function emitInputEvent(el) {
  if (typeof el?.dispatchEvent === 'function') el.dispatchEvent(typeof Event === 'function' ? new Event('input', { bubbles: true }) : { type: 'input', bubbles: true });
}

export function doForceScroll() {
  const doc = getHostDoc();
  const p$ = getJQ();
  const area = doc?.getElementById('fx-chat-area');
  if (area) area.scrollTop = area.scrollHeight;
  if (p$) p$('#fx-scroll-bottom-btn').removeClass('is-show');
}

export function triggerPokeShake() {
  const p$ = getJQ();
  if (!p$) return;
  const $panel = p$('#fx-main-panel');
  if (!$panel.length) return;
  if (pokeShakeTimer) { clearTimeout(pokeShakeTimer); pokeShakeTimer = null; }
  $panel.removeClass('fx-anim-up fx-anim-down fx-anim-fade-up fx-poke-shake');
  void $panel[0].offsetWidth;
  $panel.addClass('fx-poke-shake');
  pokeShakeTimer = setTimeout(() => { pokeShakeTimer = null; $panel.removeClass('fx-poke-shake'); }, 500);
}

function getActiveTopAttachment(ck) {
  const att = uiState.pendingAttachment;
  return !att || (att.charKey && att.charKey !== ck) ? null : att;
}

function getActiveTopReply(ck) {
  const rep = uiState.pendingReply;
  return !rep || rep.charKey !== ck ? null : rep;
}

export function updateSendButtonIcon() {
  const p$ = getJQ();
  if (!p$) return;
  const ck = uiState.currentChatChar;
  const isGroup = Boolean(ck && ck.startsWith('group_'));
  const rawVal = String(p$('#fx-input').val() || '');
  const draftCount = parseComposerDraft(rawVal, getActiveTopAttachment(ck), getActiveTopReply(ck)).length;
  const quietCount = ck ? fxGetQuietPending(ck).length : 0;
  const totalCount = quietCount + draftCount;
  const hasQuiet = quietCount > 0;
  const $icon = p$('#fx-send-icon');
  if (isGroup && draftCount === 0 && !hasQuiet) $icon.removeClass('fa-paper-plane').addClass('fa-dice');
  else $icon.removeClass('fa-dice').addClass('fa-paper-plane');

  p$('#fx-newline-btn').toggleClass('is-visible', draftCount > 0);
  const $badge = p$('#fx-quiet-badge');
  if (hasQuiet || draftCount >= 2) $badge.text(totalCount > 9 ? '9+' : String(totalCount)).show();
  else $badge.hide();

  const $sendBtn = p$('#fx-send-btn');
  let nextTitle = '发送并触发回复';
  if (hasQuiet && draftCount > 0) nextTitle = `发送 ${draftCount} 条并与已发出的 ${quietCount} 条一并触发回复`;
  else if (hasQuiet) nextTitle = `触发已发出 ${quietCount} 条消息的回复`;
  else if (draftCount >= 2) nextTitle = `连续发送 ${draftCount} 条并触发回复`;
  else if (isGroup && draftCount === 0 && !hasQuiet) nextTitle = '随机触发群成员回复';
  const sendBtnEl = $sendBtn[0];
  const hasBusyTitle = typeof sendBtnEl?.hasAttribute === 'function'
    ? sendBtnEl.hasAttribute('data-chat-busy-title')
    : sendBtnEl?.getAttribute?.('data-chat-busy-title') != null;
  if (hasBusyTitle) sendBtnEl.setAttribute('data-chat-busy-title', nextTitle);
  else $sendBtn.attr('title', nextTitle);
  refreshChatMutationControls();
}

export function fxClearPendingReply() {
  uiState.pendingReply = null;
  const p$ = getJQ();
  if (!p$) return;
  p$('#fx-reply-bar').hide();
  p$('#fx-reply-bar-text').text('');
}

function applyTopReplyBar(charKey, replyObj) {
  const p$ = getJQ();
  if (!p$ || !replyObj) return;
  const rawText = fxWashEmojiTags(replyObj.content || '').trim();
  const previewText = formatChatMediaSummary(rawText) || rawText;
  const senderDisplay = replyObj.senderName === getPlayerName() ? getPlayerName() : getDisplayName(replyObj.senderName);
  uiState.pendingReply = { charKey, msgId: replyObj.msgId, senderName: replyObj.senderName, content: rawText };
  p$('#fx-reply-bar-text').text(`${senderDisplay}：${previewText}`);
  p$('#fx-reply-bar').css('display', 'flex');
}

export function fxSetPendingReply(charKey, msgId) {
  const p$ = getJQ();
  if (!p$) return;
  const msg = (getFeixunLogs()[charKey] || []).find((m) => m.msgId === msgId);
  if (!msg || msg.type === 'poke') return;
  const rawText = fxWashEmojiTags(msg.content).trim();
  const senderName = msg.isUser ? getPlayerName() : msg.senderName;
  const senderDisplay = msg.isUser ? getPlayerName() : getDisplayName(msg.senderName);
  const replyData = { msgId: msg.msgId, senderName, content: rawText };

  const $input = p$('#fx-input');
  const inputEl = $input[0];
  const curVal = String($input.val() || '');
  const curTopReply = getActiveTopReply(charKey);
  const curTopAttach = getActiveTopAttachment(charKey);
  const useTopBar = !curVal.includes('\n') && !hasRegisteredInlineTokens(curVal) && !curTopReply && (!curTopAttach || !curVal.trim());

  if (useTopBar) {
    applyTopReplyBar(charKey, replyData);
    if (charKey && charKey.startsWith('group_') && !msg.isUser && $input.length) insertMentionToken(senderDisplay, false);
    updateSendButtonIcon();
    try { $input.focus(); } catch { /* ignore */ }
    return;
  }

  demoteTopBarsIntoInput();
  const tok = registerReplyToken({ ...replyData, senderDisplay });
  if (inputEl) {
    insertReplyTokenOnCaretLine(inputEl, tok.text);
    if (charKey && charKey.startsWith('group_') && !msg.isUser) insertMentionToken(senderDisplay, false);
    else emitInputEvent(inputEl);
    try { inputEl.focus(); } catch { /* ignore */ }
  }
}

export function fxRestoreDraftFromMessages(charKey, userMessages, survivingMsgIdSet) {
  const p$ = getJQ();
  if (!p$) return;
  clearPendingAttachment(false);
  fxClearPendingReply();
  resetMentionState();
  const restored = buildRestoredDraftFromMessages(userMessages, survivingMsgIdSet);
  if (restored.topAttachment) setPendingAttachment(restored.topAttachment);
  if (restored.topReply) applyTopReplyBar(charKey, restored.topReply);
  if (restored.text) restoreMentionsFromText(restored.text, charKey);
  const $input = p$('#fx-input');
  $input.val(restored.text || ''); emitInputEvent($input[0]);
  try { $input.focus(); } catch { /* ignore */ }
}

export function fxJumpToQuotedMessage(charKey, targetMsgId) {
  const p$ = getJQ();
  if (!charKey || !targetMsgId || !p$) return;
  const logs = getFeixunLogs()[charKey] || [];
  const idx = logs.findIndex((m) => m.msgId === targetMsgId);
  if (idx === -1) { showToast('被引用的原消息已被删除'); return; }
  const needCount = logs.length - idx;
  if (!uiState.loadedCount[charKey] || uiState.loadedCount[charKey] < needCount) {
    uiState.loadedCount[charKey] = needCount + 5;
    uiHooks.renderChatMessages(charKey, false, 1, false);
  }
  const $target = p$('#fx-chat-area .fx-msg-row')
    .filter(function () { return p$(this).attr('data-row-msgid') === targetMsgId; })
    .first();
  if ($target.length) {
    if (jumpHighlightTimer) { clearTimeout(jumpHighlightTimer); jumpHighlightTimer = null; }
    try { $target[0].scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch { /* ignore */ }
    $target.removeClass('fx-msg-jump-highlight');
    void $target[0].offsetWidth;
    $target.addClass('fx-msg-jump-highlight');
    jumpHighlightTimer = setTimeout(() => { jumpHighlightTimer = null; $target.removeClass('fx-msg-jump-highlight'); }, 1500);
  }
}

function applyTimeOptimisticAndPersist(charKey, msgId, newTime) {
  const pendingArr = sharedQueue.pendingLogs?.[charKey];
  if (Array.isArray(pendingArr)) {
    const pItem = pendingArr.find((m) => m && m.msgId === msgId);
    if (pItem) pItem.gameTime = newTime;
  }
  (async () => {
    try {
      await withStoreLock(async () => {
        const freshLogs = getFeixunLogs();
        const fTarget = (freshLogs[charKey] || []).find((m) => m.msgId === msgId);
        if (fTarget) { fTarget.gameTime = newTime; await saveFeixunLogs(freshLogs); }
      });
      if (uiState.currentChatChar === charKey && !uiState.batchMode) {
        const area = getHostDoc()?.getElementById('fx-chat-area');
        const st = area ? area.scrollTop : 0;
        uiHooks.renderChatMessages(charKey, false, 1, false);
        if (area) area.scrollTop = st;
      }
    } catch (e) {
      console.warn('[终端] 消息时间后台落盘异常:', e);
    }
  })();
}

export async function fxFixTime(charKey, msgId) {
  const logs = getFeixunLogs()[charKey] || [];
  const idx = logs.findIndex((m) => m.msgId === msgId);
  if (idx === -1) return;
  const validTime = fxFindLastValidTime(charKey, idx);
  if (validTime) {
    applyTimeOptimisticAndPersist(charKey, msgId, validTime);
    showToast('时间已修复为：' + validTime, { type: 'success' });
  } else {
    showToast('未找到可参考的正确时间，请点击该消息的时间进行手动修改。', { type: 'warning' });
  }
}

export async function fxEditTime(charKey, msgId) {
  const p$ = getJQ();
  if (!p$) return;
  const msg = (getFeixunLogs()[charKey] || []).find((m) => m.msgId === msgId);
  if (!msg) return;
  const modalId = 'fx-edit-time-modal';
  const modalStore = new DisposableStore();
  let focusTid = null;
  const modal = openModal({
    id: modalId,
    title: '编辑消息时间',
    bodyHtml:
      `<div class="fx-set-sec"><div class="fx-set-sec-head"><span class="dot"></span><span class="t">时间原文</span><span class="ln"></span></div><div class="fx-set-card fx-set-card-pad"><div class="fx-set-field"><span class="f-lbl">该条消息显示的游戏内时间</span><input type="text" id="fx-et-input" class="fx-set-input fx-time-edit-input" value="${escHtml(msg.gameTime || '')}"></div></div></div>` +
      `<div class="fx-set-sec"><div class="fx-set-sec-head"><span class="dot"></span><span class="t">格式说明</span><span class="ln"></span></div><div class="fx-set-cap">标准格式：新历N年 M月D日 周X HH:MM<br>示例：新历624年 2月3日 周一 04:05</div></div>`,
    footerHtml: '<button type="button" class="fx-set-done fx-et-confirm">确认</button>',
    disposables: modalStore,
    onClose: () => {
      if (focusTid) { clearTimeout(focusTid); focusTid = null; }
      modalStore.dispose();
    },
  });
  if (!modal?.el) return;
  focusTid = setTimeout(() => { focusTid = null; p$('#fx-et-input')[0]?.focus(); }, 60);

  const commit = () => {
    const newTime = String(p$('#fx-et-input').val() || '').trim();
    if (!newTime) { showToast('时间不能为空', { type: 'warning' }); return; }
    closeModal(modalId);
    applyTimeOptimisticAndPersist(charKey, msgId, newTime);
    showToast('时间已更新为：' + newTime, { type: 'success' });
  };
  const btnEl = modal.el.querySelector('.fx-et-confirm');
  const inpEl = modal.el.querySelector('#fx-et-input');
  if (btnEl) modalStore.listen(btnEl, 'click', commit);
  if (inpEl) modalStore.listen(inpEl, 'keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); commit(); } });
}

export function bindChatSendAndBatchBar(doc, p$, disposables = null) {
  actionsStore?.dispose();
  const store = new DisposableStore();
  actionsStore = store;
  store.add(clearChatActionTimers);
  registerRuntimeResettable('terminal:chat-actions:session', () => {
    clearChatActionTimers();
    fxClearPendingReply();
    sharedQueue.quietPending = {};
    updateSendButtonIcon();
    getJQ()?.('#fx-main-panel')?.removeClass('fx-poke-shake');
  }, { scope: 'chat_changed' });
  registerRuntimeResettable('terminal:chat-actions', () => {
    actionsStore?.dispose();
    actionsStore = null;
  }, { scope: 'teardown' });
  if (disposables?.add) disposables.add(() => store.dispose());

  const listenId = (id, evt, fn) => {
    const el = doc?.getElementById(id) || p$(`#${id}`)[0];
    if (el) store.listen(el, evt, fn);
  };

  listenId('fx-reply-bar-close', 'click', () => { fxClearPendingReply(); updateSendButtonIcon(); });

  const collectAndClearDraft = async (ck) => {
    const $input = p$('#fx-input');
    const draftParts = parseComposerDraft(String($input.val() || ''), getActiveTopAttachment(ck), getActiveTopReply(ck));
    if (draftParts.length === 0) return [];
    const sendParts = await materializeComposerParts(draftParts);
    $input.val('').css('height', 'auto');
    clearPendingAttachment(false);
    resetComposerTokens();
    resetMentionState();
    fxClearPendingReply();
    return sendParts;
  };

  listenId('fx-send-btn', 'click', async () => {
    const ck = uiState.currentChatChar;
    if (!ck || !checkChatSendAllowed(ck)) return;
    closePlusDrawer();
    const isGroup = Boolean(ck.startsWith('group_'));
    const sendParts = await collectAndClearDraft(ck);
    if (sendParts.length > 0) {
      const sendPromise = sendParts.length === 1 && sendParts[0].type === 'text'
        ? handleSendMessage(ck, sendParts[0].content, sendParts[0].replyTo || null)
        : handleSendMessageBatch(ck, sendParts);
      updateSendButtonIcon();
      try {
        await sendPromise;
      } finally {
        updateSendButtonIcon();
      }
    } else if (fxGetQuietPending(ck).length > 0) {
      fxClearPendingReply();
      const triggerPromise = handleTriggerQuietReplies(ck);
      updateSendButtonIcon();
      try {
        await triggerPromise;
      } finally {
        updateSendButtonIcon();
      }
    } else if (isGroup) {
      fxClearPendingReply();
      try {
        await handleGroupSendMessage(ck, '', true);
      } finally {
        updateSendButtonIcon();
      }
    }
  });

  listenId('fx-newline-btn', 'click', async () => {
    const ck = uiState.currentChatChar;
    if (!ck || !checkChatSendAllowed(ck)) return;
    closePlusDrawer();
    const $input = p$('#fx-input');
    const sendParts = await collectAndClearDraft(ck);
    if (sendParts.length === 0) return;
    handleQuietSendMessage(ck, sendParts);
    updateSendButtonIcon();
    if (doc.activeElement !== $input[0]) { try { $input.focus(); } catch { /* ignore */ } }
  });

  listenId('fx-batch-selectall', 'click', () => {
    if (!uiState.batchMode) return;
    const $rows = p$('#fx-chat-area .fx-msg-row[data-batch-key], #fx-chat-area .fx-msg-poke-wrapper[data-batch-key]');
    const keys = [];
    $rows.each(function () {
      const k = p$(this).attr('data-batch-key') || p$(this).attr('data-msgid');
      if (k) keys.push(k);
    });
    const allSelected = keys.length > 0 && keys.every((k) => uiState.batchSelected.has(k));
    if (allSelected) {
      keys.forEach((k) => uiState.batchSelected.delete(k));
      $rows.removeClass('fx-batch-selected');
    } else {
      keys.forEach((k) => uiState.batchSelected.add(k));
      $rows.addClass('fx-batch-selected');
    }
    updateBatchBarUI();
  });
  listenId('fx-batch-delete', 'click', () => fxBatchDelete());
  listenId('fx-batch-cancel', 'click', () => {
    const ck = uiState.batchCharKey;
    const area = doc.getElementById('fx-chat-area');
    const st = area ? area.scrollTop : 0;
    fxExitBatchMode();
    if (ck) uiHooks.renderChatMessages(ck, false, 1, false);
    if (area) area.scrollTop = st;
  });
}
