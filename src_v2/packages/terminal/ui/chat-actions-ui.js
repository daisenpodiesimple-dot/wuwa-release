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

export function doForceScroll() {
  const doc = getHostDoc();
  const p$ = getJQ();
  const area = doc?.getElementById('fx-chat-area');
  if (area) area.scrollTop = area.scrollHeight;
  if (p$) p$('#fx-scroll-bottom-btn').css('display', 'none');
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
  const hasQuiet = ck ? fxGetQuietPending(ck).length > 0 : false;
  const $icon = p$('#fx-send-icon');
  if (isGroup && textVal === '' && !hasQuiet) {
    $icon.removeClass('fa-paper-plane').addClass('fa-dice');
  } else {
    $icon.removeClass('fa-dice').addClass('fa-paper-plane');
  }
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
  const senderDisplay = msg.isUser ? getPlayerName() : getDisplayName(msg.senderName);
  uiState.pendingReply = {
    charKey,
    msgId: msg.msgId,
    senderName: msg.isUser ? getPlayerName() : msg.senderName,
    content: rawText,
  };
  p$('#fx-reply-bar-text').text(`${senderDisplay}：${rawText}`);
  p$('#fx-reply-bar').css('display', 'flex');

  const $input = p$('#fx-input');
  if (charKey && charKey.startsWith('group_') && !msg.isUser && $input.length) {
    const mentionToken = `@${senderDisplay}`;
    const curVal = String($input.val() || '');
    if (!curVal.includes(mentionToken)) {
      $input.val(curVal ? `${mentionToken} ${curVal}` : `${mentionToken} `);
      updateSendButtonIcon();
    }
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
    <div class="fx-modal fx-set-scope" id="${modalId}" style="display:flex;" data-theme="${p$('#fx-main-panel').attr('data-theme') || 'light'}">
      <div class="fx-modal-content fx-set-shell">
        <div class="fx-set-head"><span class="rule"></span><div class="ttl"><h3>编辑消息时间</h3></div><span class="rule"></span></div>
        <div class="fx-modal-body fx-set-body">
          <div class="fx-set-sec"><div class="fx-set-sec-head"><span class="dot"></span><span class="t">时间原文</span><span class="ln"></span></div><div class="fx-set-card" style="padding:12px 14px;"><div class="fx-set-field"><span class="f-lbl">该条消息显示的游戏内时间</span><input type="text" id="fx-et-input" class="fx-set-input" value="${escHtml(msg.gameTime || '')}"></div></div></div>
          <div class="fx-set-sec"><div class="fx-set-sec-head"><span class="dot"></span><span class="t">格式说明</span><span class="ln"></span></div><div class="fx-set-cap">标准格式：第N年 M月D日 周X HH:MM<br>示例：第1年 2月3日 周一 04:05</div></div>
        </div>
        <div class="fx-modal-footer fx-set-foot" style="justify-content:flex-end; gap:8px;"><button type="button" class="fx-set-btn fx-et-cancel">取消</button><button type="button" class="fx-set-done fx-et-confirm">确认</button></div>
      </div>
    </div>
  `);
  p$('#' + modalId + ' .fx-et-cancel').on('click', () => p$('#' + modalId).remove());
  p$('#' + modalId + ' .fx-et-confirm').on('click', () => {
    const newTime = String(p$('#fx-et-input').val() || '').trim();
    if (!newTime) { notify('warning', '时间不能为空'); return; }
    p$('#' + modalId).remove();
    applyTimeOptimisticAndPersist(charKey, msgId, newTime);
    notify('success', '时间已更新为：' + newTime);
  });
}

export function bindChatSendAndBatchBar(doc, p$) {
  p$('#fx-reply-bar-close').on('click', () => fxClearPendingReply());

  p$('#fx-send-btn').on('click', () => {
    const ck = uiState.currentChatChar;
    const text = String(p$('#fx-input').val() || '').trim();
    const isGroup = Boolean(ck && ck.startsWith('group_'));
    const activeReply = uiState.pendingReply && uiState.pendingReply.charKey === ck
      ? { msgId: uiState.pendingReply.msgId, senderName: uiState.pendingReply.senderName, content: uiState.pendingReply.content }
      : null;
    if (text !== '' && ck) {
      p$('#fx-input').val('').css('height', 'auto');
      fxClearPendingReply();
      const parts = text.split(/\n+/).map((s) => s.trim()).filter(Boolean);
      if (parts.length <= 1) handleSendMessage(ck, text, activeReply);
      else handleSendMessageBatch(ck, parts, activeReply);
      updateSendButtonIcon();
    } else if (text === '' && ck && fxGetQuietPending(ck).length > 0) {
      fxClearPendingReply();
      handleTriggerQuietReplies(ck);
      updateSendButtonIcon();
    } else if (isGroup && text === '' && ck) {
      fxClearPendingReply();
      handleGroupSendMessage(ck, '', true);
    }
  });

  p$('#fx-newline-btn').on('click', () => {
    const ck = uiState.currentChatChar;
    const $input = p$('#fx-input');
    const text = String($input.val() || '').trim();
    if (!text || !ck) return;
    const activeReply = uiState.pendingReply && uiState.pendingReply.charKey === ck
      ? { msgId: uiState.pendingReply.msgId, senderName: uiState.pendingReply.senderName, content: uiState.pendingReply.content }
      : null;
    $input.val('').css('height', 'auto');
    fxClearPendingReply();
    handleQuietSendMessage(ck, text.split(/\n+/).map((s) => s.trim()).filter(Boolean), activeReply);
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
