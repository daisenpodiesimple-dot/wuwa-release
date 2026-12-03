/**
 * @file chat-actions-ui.js
 * @description 飞讯聊天区交互动作：滚动贴底、抖动动画、引用回复与定位高亮、单条时间修复与编辑
 */

import { escHtml } from '../../../shared/utils/dom.js';
import {
  getHostDoc,
  getJQ,
  notify,
  getPlayerName,
} from '../core/host-env.js';
import { sharedQueue, uiState, uiHooks, withStoreLock } from '../core/state.js';
import {
  getFeixunLogs,
  saveFeixunLogs,
} from '../core/storage-config.js';
import {
  fxFindLastValidTime,
  fxWashEmojiTags,
  getDisplayName,
} from '../core/time-quote.js';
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
import { openFxModal, closeFxModal } from './drag-tabs-helper.js';
import { formatChatMediaSummary } from './chat-media-render.js';
import { insertMentionToken, resetMentionState } from './chat-mention-ui.js';
import { consumePendingAttachmentPart, closePlusDrawer } from './chat-composer-ui.js';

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
  $panel.removeClass('fx-anim-up fx-anim-down fx-anim-fade-up fx-poke-shake');
  void $panel[0].offsetWidth;
  $panel.addClass('fx-poke-shake');
  setTimeout(() => $panel.removeClass('fx-poke-shake'), 500);
}

export function updateSendButtonIcon() {
  const p$ = getJQ();
  if (!p$) return;
  const ck = uiState.currentChatChar;
  const isGroup = Boolean(ck && ck.startsWith('group_'));
  const textVal = String(p$('#fx-input').val() || '').trim();
  const hasAttach = Boolean(
    uiState.pendingAttachment && (!uiState.pendingAttachment.charKey || uiState.pendingAttachment.charKey === ck)
  );
  const quietCount = ck ? fxGetQuietPending(ck).length : 0;
  const hasQuiet = quietCount > 0;
  const $icon = p$('#fx-send-icon');
  if (isGroup && textVal === '' && !hasAttach && !hasQuiet) {
    $icon.removeClass('fa-paper-plane').addClass('fa-dice');
  } else {
    $icon.removeClass('fa-dice').addClass('fa-paper-plane');
  }
  p$('#fx-newline-btn').toggleClass('is-visible', Boolean(textVal !== '' || hasAttach));
  const $badge = p$('#fx-quiet-badge');
  if (hasQuiet) $badge.text(quietCount > 9 ? '9+' : String(quietCount)).show();
  else $badge.hide();
}

export function fxClearPendingReply() {
  uiState.pendingReply = null;
  const p$ = getJQ();
  if (!p$) return;
  p$('#fx-reply-bar').hide();
  p$('#fx-reply-bar-text').text('');
}

export function fxSetPendingReply(charKey, msgId) {
  const p$ = getJQ();
  if (!p$) return;
  const msg = (getFeixunLogs()[charKey] || []).find((m) => m.msgId === msgId);
  if (!msg || msg.type === 'poke') return;
  const rawText = fxWashEmojiTags(msg.content).trim();
  const previewText = formatChatMediaSummary(rawText) || rawText;
  const senderDisplay = msg.isUser ? getPlayerName() : getDisplayName(msg.senderName);
  uiState.pendingReply = {
    charKey,
    msgId: msg.msgId,
    senderName: msg.isUser ? getPlayerName() : msg.senderName,
    content: rawText,
  };
  p$('#fx-reply-bar-text').text(`${senderDisplay}：${previewText}`);
  p$('#fx-reply-bar').css('display', 'flex');

  const $input = p$('#fx-input');
  if (charKey && charKey.startsWith('group_') && !msg.isUser && $input.length) {
    insertMentionToken(senderDisplay, false);
  }
  try { $input.focus(); } catch { /* ignore */ }
}

export function fxJumpToQuotedMessage(charKey, targetMsgId) {
  const p$ = getJQ();
  if (!charKey || !targetMsgId || !p$) return;
  const logs = getFeixunLogs()[charKey] || [];
  const idx = logs.findIndex((m) => m.msgId === targetMsgId);
  if (idx === -1) {
    notify('info', '被引用的原消息已被删除');
    return;
  }
  const needCount = logs.length - idx;
  if (!uiState.loadedCount[charKey] || uiState.loadedCount[charKey] < needCount) {
    uiState.loadedCount[charKey] = needCount + 5;
    uiHooks.renderChatMessages(charKey, false, 1, false);
  }
  const $target = p$('#fx-chat-area .fx-msg-row')
    .filter(function () { return p$(this).attr('data-row-msgid') === targetMsgId; })
    .first();
  if ($target.length) {
    try { $target[0].scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch { /* ignore */ }
    $target.removeClass('fx-msg-jump-highlight');
    void $target[0].offsetWidth;
    $target.addClass('fx-msg-jump-highlight');
    setTimeout(() => $target.removeClass('fx-msg-jump-highlight'), 1500);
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
        if (fTarget) {
          fTarget.gameTime = newTime;
          await saveFeixunLogs(freshLogs);
        }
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
    notify('success', '时间已修复为：' + validTime);
  } else {
    notify('warning', '未找到可参考的正确时间，请点击该消息的时间进行手动修改。');
  }
}

export async function fxEditTime(charKey, msgId) {
  const p$ = getJQ();
  if (!p$) return;
  const msg = (getFeixunLogs()[charKey] || []).find((m) => m.msgId === msgId);
  if (!msg) return;
  const modalId = 'fx-edit-time-modal';
  p$('#' + modalId).remove();
  p$('#fx-main-panel').append(`
    <div class="fx-modal fx-set-scope" id="${modalId}" data-theme="${p$('#fx-main-panel').attr('data-theme') || 'light'}">
      <div class="fx-modal-content fx-set-shell">
        <button type="button" class="fx-prof-close fx-et-cancel" title="关闭" aria-label="关闭"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12"/></svg></button>
        <div class="fx-set-head"><span class="rule"></span><div class="ttl"><h3>编辑消息时间</h3></div><span class="rule"></span></div>
        <div class="fx-modal-body fx-set-body">
          <div class="fx-set-sec"><div class="fx-set-sec-head"><span class="dot"></span><span class="t">时间原文</span><span class="ln"></span></div><div class="fx-set-card" style="padding:12px 14px;"><div class="fx-set-field"><span class="f-lbl">该条消息显示的游戏内时间</span><input type="text" id="fx-et-input" class="fx-set-input" value="${escHtml(msg.gameTime || '')}"></div></div></div>
          <div class="fx-set-sec"><div class="fx-set-sec-head"><span class="dot"></span><span class="t">格式说明</span><span class="ln"></span></div><div class="fx-set-cap">标准格式：新历N年 M月D日 周X HH:MM<br>示例：新历624年 2月3日 周一 04:05</div></div>
        </div>
        <div class="fx-modal-footer fx-set-foot" style="justify-content:flex-end;"><button type="button" class="fx-set-done fx-et-confirm">确认</button></div>
      </div>
    </div>
  `);
  const $m = p$('#' + modalId);
  openFxModal($m);
  $m.on('click', (ev) => { if (ev.target === $m[0]) closeFxModal($m, { remove: true }); });
  $m.find('.fx-et-cancel').on('click', () => closeFxModal($m, { remove: true }));
  $m.find('.fx-et-confirm').on('click', () => {
    const newTime = String(p$('#fx-et-input').val() || '').trim();
    if (!newTime) { notify('warning', '时间不能为空'); return; }
    closeFxModal($m, { remove: true });
    applyTimeOptimisticAndPersist(charKey, msgId, newTime);
    notify('success', '时间已更新为：' + newTime);
  });
}

export function bindChatSendAndBatchBar(doc, p$) {
  p$('#fx-reply-bar-close').on('click', () => fxClearPendingReply());

  p$('#fx-send-btn').on('click', async () => {
    const ck = uiState.currentChatChar;
    if (!ck) return;
    closePlusDrawer();
    const text = String(p$('#fx-input').val() || '').trim();
    const isGroup = Boolean(ck.startsWith('group_'));
    const activeReply = uiState.pendingReply && uiState.pendingReply.charKey === ck
      ? { msgId: uiState.pendingReply.msgId, senderName: uiState.pendingReply.senderName, content: uiState.pendingReply.content }
      : null;
    const attachPart = await consumePendingAttachmentPart(ck);
    const textParts = text ? text.split(/\n+/).map((s) => s.trim()).filter(Boolean) : [];
    const sendParts = attachPart ? [attachPart, ...textParts] : textParts;

    if (sendParts.length > 0) {
      p$('#fx-input').val('').css('height', 'auto');
      resetMentionState();
      fxClearPendingReply();
      if (sendParts.length === 1 && typeof sendParts[0] === 'string') {
        handleSendMessage(ck, sendParts[0], activeReply);
      } else {
        handleSendMessageBatch(ck, sendParts, activeReply);
      }
      updateSendButtonIcon();
    } else if (fxGetQuietPending(ck).length > 0) {
      fxClearPendingReply();
      handleTriggerQuietReplies(ck);
      updateSendButtonIcon();
    } else if (isGroup) {
      fxClearPendingReply();
      handleGroupSendMessage(ck, '', true);
    }
  });

  p$('#fx-newline-btn').on('click', async () => {
    const ck = uiState.currentChatChar;
    if (!ck) return;
    closePlusDrawer();
    const $input = p$('#fx-input');
    const text = String($input.val() || '').trim();
    const attachPart = await consumePendingAttachmentPart(ck);
    const textParts = text ? text.split(/\n+/).map((s) => s.trim()).filter(Boolean) : [];
    const sendParts = attachPart ? [attachPart, ...textParts] : textParts;
    if (sendParts.length === 0) return;
    const activeReply = uiState.pendingReply && uiState.pendingReply.charKey === ck
      ? { msgId: uiState.pendingReply.msgId, senderName: uiState.pendingReply.senderName, content: uiState.pendingReply.content }
      : null;
    $input.val('').css('height', 'auto');
    resetMentionState();
    fxClearPendingReply();
    handleQuietSendMessage(ck, sendParts, activeReply);
    updateSendButtonIcon();
    if (doc.activeElement !== $input[0]) { try { $input.focus(); } catch { /* ignore */ } }
  });

  p$('#fx-batch-selectall').on('click', () => {
    if (!uiState.batchMode) return;
    p$('#fx-chat-area .fx-msg-row[data-msgid], #fx-chat-area .fx-msg-poke-wrapper[data-msgid]').each(function () {
      uiState.batchSelected.add(p$(this).attr('data-msgid'));
    });
    p$('#fx-chat-area .fx-msg-row, #fx-chat-area .fx-msg-poke-wrapper').addClass('fx-batch-selected');
    updateBatchBarUI();
  });
  p$('#fx-batch-delete').on('click', () => fxBatchDelete());
  p$('#fx-batch-cancel').on('click', () => {
    const ck = uiState.batchCharKey;
    const area = doc.getElementById('fx-chat-area');
    const st = area ? area.scrollTop : 0;
    fxExitBatchMode();
    if (ck) uiHooks.renderChatMessages(ck, false, 1, false);
    if (area) area.scrollTop = st;
  });
}
