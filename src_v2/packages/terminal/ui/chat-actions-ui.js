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
import {
  insertMentionToken,
  resetMentionState,
  restoreMentionsFromText,
} from './chat-mention-ui.js';
import {
  clearPendingAttachment,
  setPendingAttachment,
  demoteTopBarsIntoInput,
  closePlusDrawer,
} from './chat-composer-ui.js';
import {
  resetComposerTokens,
  registerReplyToken,
  hasRegisteredInlineTokens,
} from './composer-tokens.js';
import {
  parseComposerDraft,
  materializeComposerParts,
  insertReplyTokenOnCaretLine,
  buildRestoredDraftFromMessages,
} from './composer-draft.js';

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

function getActiveTopAttachment(ck) {
  const att = uiState.pendingAttachment;
  if (!att || (att.charKey && att.charKey !== ck)) return null;
  return att;
}

function getActiveTopReply(ck) {
  const rep = uiState.pendingReply;
  if (!rep || rep.charKey !== ck) return null;
  return rep;
}

export function updateSendButtonIcon() {
  const p$ = getJQ();
  if (!p$) return;
  const ck = uiState.currentChatChar;
  const isGroup = Boolean(ck && ck.startsWith('group_'));
  const rawVal = String(p$('#fx-input').val() || '');
  const draftParts = parseComposerDraft(
    rawVal,
    getActiveTopAttachment(ck),
    getActiveTopReply(ck)
  );
  const draftCount = draftParts.length;
  const quietCount = ck ? fxGetQuietPending(ck).length : 0;
  const totalCount = quietCount + draftCount;
  const hasQuiet = quietCount > 0;
  const $icon = p$('#fx-send-icon');
  if (isGroup && draftCount === 0 && !hasQuiet) {
    $icon.removeClass('fa-paper-plane').addClass('fa-dice');
  } else {
    $icon.removeClass('fa-dice').addClass('fa-paper-plane');
  }
  p$('#fx-newline-btn').toggleClass('is-visible', draftCount > 0);
  const $badge = p$('#fx-quiet-badge');
  const showBadge = hasQuiet || draftCount >= 2;
  if (showBadge) {
    $badge.text(totalCount > 9 ? '9+' : String(totalCount)).show();
  } else {
    $badge.hide();
  }
  const $sendBtn = p$('#fx-send-btn');
  if (hasQuiet && draftCount > 0) {
    $sendBtn.attr('title', `发送 ${draftCount} 条并与已发出的 ${quietCount} 条一并触发回复`);
  } else if (hasQuiet) {
    $sendBtn.attr('title', `触发已发出 ${quietCount} 条消息的回复`);
  } else if (draftCount >= 2) {
    $sendBtn.attr('title', `连续发送 ${draftCount} 条并触发回复`);
  } else {
    $sendBtn.attr('title', '发送并触发回复');
  }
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
  const senderDisplay =
    replyObj.senderName === getPlayerName()
      ? getPlayerName()
      : getDisplayName(replyObj.senderName);
  uiState.pendingReply = {
    charKey,
    msgId: replyObj.msgId,
    senderName: replyObj.senderName,
    content: rawText,
  };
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
  const useTopBar =
    !curVal.includes('\n') &&
    !hasRegisteredInlineTokens(curVal) &&
    !curTopReply &&
    (!curTopAttach || !curVal.trim());

  if (useTopBar) {
    applyTopReplyBar(charKey, replyData);
    if (charKey && charKey.startsWith('group_') && !msg.isUser && $input.length) {
      insertMentionToken(senderDisplay, false);
    }
    updateSendButtonIcon();
    try { $input.focus(); } catch { /* ignore */ }
    return;
  }

  demoteTopBarsIntoInput();
  const tok = registerReplyToken({ ...replyData, senderDisplay });
  if (inputEl) {
    insertReplyTokenOnCaretLine(inputEl, tok.text);
    if (charKey && charKey.startsWith('group_') && !msg.isUser) {
      insertMentionToken(senderDisplay, false);
    } else {
      $input.trigger('input');
    }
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
  $input.val(restored.text || '').trigger('input');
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
  p$('#fx-reply-bar-close').on('click', () => {
    fxClearPendingReply();
    updateSendButtonIcon();
  });

  const collectAndClearDraft = async (ck) => {
    const $input = p$('#fx-input');
    const rawVal = String($input.val() || '');
    const draftParts = parseComposerDraft(
      rawVal,
      getActiveTopAttachment(ck),
      getActiveTopReply(ck)
    );
    if (draftParts.length === 0) return [];
    const sendParts = await materializeComposerParts(draftParts);
    $input.val('').css('height', 'auto');
    clearPendingAttachment(false);
    resetComposerTokens();
    resetMentionState();
    fxClearPendingReply();
    return sendParts;
  };

  p$('#fx-send-btn').on('click', async () => {
    const ck = uiState.currentChatChar;
    if (!ck) return;
    closePlusDrawer();
    const isGroup = Boolean(ck.startsWith('group_'));
    const sendParts = await collectAndClearDraft(ck);

    if (sendParts.length > 0) {
      if (sendParts.length === 1 && sendParts[0].type === 'text') {
        handleSendMessage(ck, sendParts[0].content, sendParts[0].replyTo || null);
      } else {
        handleSendMessageBatch(ck, sendParts);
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
    const sendParts = await collectAndClearDraft(ck);
    if (sendParts.length === 0) return;
    handleQuietSendMessage(ck, sendParts);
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
