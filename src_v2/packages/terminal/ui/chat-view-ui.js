/**
 * @file chat-view-ui.js
 * @description 飞讯聊天会话视图：消息列表渲染、表情与引用渲染、委托事件绑定与批量操作栏
 */

import { asElement } from '../../../shared/utils/dom.js';
import { getHostWin, getHostDoc, getJQ, getPlayerName } from '../core/host-env.js';
import { sharedQueue, uiState } from '../core/state.js';
import {
  getFeixunLogs,
  getUnreadCounts,
  saveUnreadCounts,
  getFxGlobalConfig,
  getFxUserProfile,
} from '../core/storage-config.js';
import { fxResolveSignature } from '../core/time-quote.js';
import { fxEmojiImgLoadHandler, fxEmojiImgErrorHandler, fxEmojiManualRetry } from '../core/emoji-system.js';
import { handlePokeAction } from '../core/poke-runner.js';
import { fxRerollProactiveMessage } from '../core/proactive-reroll.js';
import { updateBatchBarUI, fxEnterBatchMode, fxExitBatchMode, fxEditMessage } from '../core/send-delete.js';
import { switchSubView, updateFloatingBallBadge, updateCurrentTimeBarUI } from './shell-layout.js';
import { fxRenderEmojiPanel, fxRestoreEmojiPanelToChat, fxOpenAnchoredEmojiPanel } from './emoji-panel-ui.js';
import { refreshGroupHeaderUI } from './group-modals-ui.js';
import { updateChatRelBarUI } from './chat-rel-bar-ui.js';
import { showToast } from './kit/toast.js';
import { bindImageRetryHandler } from './kit/avatar-media.js';
import { setHeaderSubtitle } from './shell/shell-header.js';
import {
  doForceScroll,
  triggerPokeShake,
  updateSendButtonIcon,
  fxClearPendingReply,
  fxSetPendingReply,
  fxRestoreDraftFromMessages,
  fxJumpToQuotedMessage,
  fxFixTime,
  fxEditTime,
  bindChatSendAndBatchBar,
} from './chat-actions-ui.js';
import { resetComposerTokens } from './composer-tokens.js';
import { openCharTagsModal } from './char-tags-modal.js';
import { hydrateChatPhotos } from './chat-media-render.js';
import { advancePendingRedPackets } from '../core/payment-engine.js';
import { openTransferActionModal, openRedPacketModal } from './payment-ui.js';
import { resetMentionState, closeMentionPopup, handleMentionKeydown, bindChatMentionEvents } from './chat-mention-ui.js';
import { closePlusDrawer, clearPendingAttachment, bindChatComposerEvents } from './chat-composer-ui.js';
import {
  buildTypingRowHtml,
  buildChatAreaHtml,
  clearTimeHideTimers,
  bindChatHoverReveal,
  bindChatAreaScroll,
} from './chat-view-render.js';

export { doForceScroll, triggerPokeShake, updateSendButtonIcon, fxRestoreDraftFromMessages };

let fxWasNearBottom = true;
const scrollPagState = { charKey: '', startIdx: 0, loading: false, timer: null };
const activeTimeHideTimers = new Set();

function snapshotNearBottom(doc) {
  const a = doc?.getElementById('fx-chat-area');
  if (a) fxWasNearBottom = a.scrollHeight - a.scrollTop - a.clientHeight <= 100;
}

export function fxSyncTypingBubbleUI(charKey, animateLast = true) {
  if (uiState.currentChatChar !== charKey) return;
  const p$ = getJQ();
  if (!p$) return;
  const $area = p$('#fx-chat-area');
  if (!$area.length) return;
  $area.find('.fx-typing-row').remove();
  const html = buildTypingRowHtml(charKey, animateLast);
  if (!html) return;
  $area.append(html);
  if ($area[0]) $area[0].scrollTop = $area[0].scrollHeight;
}

export async function openChat(charKey) {
  const p$ = getJQ();
  if (!p$) return;
  uiState.currentChatChar = charKey;
  uiState.loadedCount[charKey] = uiState.pageSize;
  const isGroup = charKey.startsWith('group_');

  const unreads = getUnreadCounts();
  if (unreads[charKey]) {
    unreads[charKey] = 0;
    await saveUnreadCounts(unreads);
    updateFloatingBallBadge();
  }

  switchSubView('chat');
  if (isGroup) refreshGroupHeaderUI(charKey);
  else setHeaderSubtitle(fxResolveSignature(charKey) || '');

  uiState.activeEmojiTabId = null;
  uiState.emojiManageMode = false;
  p$('#fx-emoji-panel').empty().hide();
  closePlusDrawer();
  clearPendingAttachment();
  fxClearPendingReply();
  resetComposerTokens();
  resetMentionState();
  p$('#fx-input').val('').css('height', 'auto');
  updateChatRelBarUI(charKey);
  updateSendButtonIcon();
  renderChatMessages(charKey, false);
  if (isGroup) advancePendingRedPackets(charKey).catch(() => {});
}

export function renderChatMessages(charKey, animateLast = false, animateCount = 1, autoScroll = true) {
  const p$ = getJQ();
  if (!p$) return;
  if (uiState.batchMode && uiState.batchCharKey !== charKey) fxExitBatchMode();
  if (uiState.pendingReply && uiState.pendingReply.charKey !== charKey) fxClearPendingReply();
  updateCurrentTimeBarUI();
  clearTimeHideTimers(p$, activeTimeHideTimers);
  if (scrollPagState.timer) { clearTimeout(scrollPagState.timer); scrollPagState.timer = null; }

  const logs = getFeixunLogs()[charKey] || [];
  const $area = p$('#fx-chat-area').empty();
  const fxRetainCount = Math.max(0, parseInt(getFxGlobalConfig().retain_raw_count, 10) || 0);
  const bm = Boolean(uiState.batchMode && uiState.batchCharKey === charKey);
  $area.toggleClass('fx-batch-mode', bm);

  if (!uiState.loadedCount[charKey]) uiState.loadedCount[charKey] = uiState.pageSize;
  const startIdx = logs.length - Math.min(uiState.loadedCount[charKey], logs.length);
  scrollPagState.charKey = charKey;
  scrollPagState.startIdx = startIdx;
  scrollPagState.loading = false;

  $area.html(buildChatAreaHtml({
    charKey,
    logs,
    startIdx,
    animateLast,
    animateCount,
    bm,
    fxHiddenFromIdx: logs.length - fxRetainCount,
    userName: getPlayerName(),
    userAvatar: getFxUserProfile().avatar,
    isGroup: charKey.startsWith('group_'),
  }));
  hydrateChatPhotos($area);

  if (autoScroll && !bm) {
    fxWasNearBottom = true;
    doForceScroll();
  }
}

export function bindChatViewEvents(disposables) {
  const p$ = getJQ();
  const doc = getHostDoc();
  const hw = getHostWin();
  if (!p$ || !doc) return;

  const panelEl = doc.getElementById('fx-main-panel');
  if (panelEl) {
    bindImageRetryHandler(panelEl, {
      selector: 'img[data-orig-src]',
      onLoad: fxEmojiImgLoadHandler,
      onError: fxEmojiImgErrorHandler,
      disposables,
    });
  }

  const $area = p$('#fx-chat-area');
  const areaEl = $area[0];
  let avatarClickTimer = null;
  let lastAvatarClickTarget = null;
  const focusTimers = new Set();
  let resizeTimer = null;

  disposables.add(() => {
    if (avatarClickTimer) { clearTimeout(avatarClickTimer); avatarClickTimer = null; }
    lastAvatarClickTarget = null;
    for (const tid of focusTimers) clearTimeout(tid);
    focusTimers.clear();
    if (resizeTimer) { clearTimeout(resizeTimer); resizeTimer = null; }
    if (scrollPagState.timer) { clearTimeout(scrollPagState.timer); scrollPagState.timer = null; }
    scrollPagState.loading = false;
    clearTimeHideTimers(p$, activeTimeHideTimers);
  });

  if (areaEl) {
    bindImageRetryHandler(areaEl, { selector: 'img.feixun-emoji', onRetry: (img) => fxEmojiManualRetry(img), disposables });
    bindChatHoverReveal(areaEl, p$, disposables, activeTimeHideTimers);
    bindChatAreaScroll(
      areaEl, p$, disposables, scrollPagState,
      (targetChar, prevHeight) => {
        uiState.loadedCount[targetChar] = (uiState.loadedCount[targetChar] || uiState.pageSize) + uiState.pageSize;
        renderChatMessages(targetChar, false, 1, false);
        const newArea = p$('#fx-chat-area')[0];
        if (newArea) newArea.scrollTop = newArea.scrollHeight - prevHeight;
      },
      (nearBottom) => { fxWasNearBottom = nearBottom; }
    );

    disposables.listen(areaEl, 'click', (e) => {
      const target = asElement(e.target);
      if (!target) return;

      const actEl = target.closest('[data-action]');
      if (actEl) {
        e.stopPropagation();
        const [act, ck, mid] = [actEl.getAttribute('data-action'), actEl.getAttribute('data-char'), actEl.getAttribute('data-msgid')];
        if (act === 'delete-msg') fxEnterBatchMode(ck, mid);
        else if (act === 'edit-msg') fxEditMessage(ck, mid);
        else if (act === 'reply-msg') fxSetPendingReply(ck, mid);
        else if (act === 'reroll-proactive') fxRerollProactiveMessage(ck, mid);
        return;
      }

      const quoteEl = target.closest('.fx-msg-quote');
      if (quoteEl) { e.stopPropagation(); fxJumpToQuotedMessage(quoteEl.getAttribute('data-char'), quoteEl.getAttribute('data-target-msgid')); return; }

      const pillEl = target.closest('.fx-time-divider-pill');
      if (pillEl) {
        e.stopPropagation();
        const expanded = pillEl.getAttribute('data-expanded') === '1';
        pillEl.textContent = expanded ? (pillEl.getAttribute('data-short') || '') : (pillEl.getAttribute('data-full') || '');
        pillEl.setAttribute('data-expanded', expanded ? '0' : '1');
        return;
      }

      const timeEl = target.closest('.fx-msg-time');
      if (timeEl) {
        const [ck, mid] = [timeEl.getAttribute('data-char'), timeEl.getAttribute('data-msgid')];
        if (target.closest('.fx-time-fix')) { e.stopPropagation(); fxFixTime(ck, mid); }
        else fxEditTime(ck, mid);
        return;
      }

      const maskEl = target.closest('.fx-batch-row-mask');
      if (maskEl) {
        e.stopPropagation();
        if (!uiState.batchMode) return;
        const msgId = maskEl.getAttribute('data-msgid');
        if (!msgId) return;
        if (uiState.batchSelected.has(msgId)) uiState.batchSelected.delete(msgId);
        else uiState.batchSelected.add(msgId);
        p$(maskEl).closest('.fx-msg-row, .fx-msg-poke-wrapper').toggleClass('fx-batch-selected', uiState.batchSelected.has(msgId));
        updateBatchBarUI();
        return;
      }

      const payEl = target.closest('.fx-pay-card');
      if (payEl && !uiState.batchMode) {
        e.stopPropagation();
        const kind = payEl.getAttribute('data-pay-card');
        const msgId = payEl.getAttribute('data-msgid') || '';
        const key = uiState.currentChatChar;
        if (key && msgId) {
          if (kind === 'transfer') openTransferActionModal(key, msgId);
          else if (kind === 'redpacket') openRedPacketModal(key, msgId);
        }
        return;
      }

      const avEl = target.closest('.fx-msg-avatar:not(.fx-msg-avatar-mine)');
      if (avEl) {
        const targetName = avEl.getAttribute('data-sender');
        if (!targetName) return;
        if (avatarClickTimer && lastAvatarClickTarget === avEl) {
          clearTimeout(avatarClickTimer); avatarClickTimer = null; lastAvatarClickTarget = null;
          if (sharedQueue.isQueueRunning) { showToast('后台任务处理中，请稍后再戳。', { type: 'warning' }); return; }
          if (uiState.currentChatChar) handlePokeAction(uiState.currentChatChar, targetName);
          return;
        }
        if (avatarClickTimer) clearTimeout(avatarClickTimer);
        lastAvatarClickTarget = avEl;
        const profileKey = uiState.currentChatChar && !String(uiState.currentChatChar).startsWith('group_') ? uiState.currentChatChar : targetName;
        avatarClickTimer = setTimeout(() => { avatarClickTimer = null; lastAvatarClickTarget = null; openCharTagsModal(profileKey); }, 260);
        return;
      }

      if (uiState.batchMode || target.closest('.fx-emoji-fav-btn, .fx-load-more, .fx-pay-card')) return;
      const $row = p$(target).closest('.fx-msg-row');
      if (!$row.length) { p$('#fx-chat-area .fx-msg-row.fx-time-revealed').removeClass('fx-time-revealed'); return; }
      const rowEl = $row[0];
      p$('#fx-chat-area .fx-msg-row.fx-time-revealed').each(function () { if (this !== rowEl) p$(this).removeClass('fx-time-revealed'); });
      $row.toggleClass('fx-time-revealed');
    });
  }

  const scrollBtnEl = doc.getElementById('fx-scroll-bottom-btn');
  if (scrollBtnEl) {
    disposables.listen(scrollBtnEl, 'click', () => {
      $area.animate({ scrollTop: $area[0].scrollHeight }, 200);
      p$('#fx-scroll-bottom-btn').removeClass('is-show');
    });
  }

  const inputEl = doc.getElementById('fx-input');
  if (inputEl) {
    disposables.listen(inputEl, 'touchstart', () => snapshotNearBottom(doc), { passive: true });
    disposables.listen(inputEl, 'mousedown', () => snapshotNearBottom(doc));
    disposables.listen(inputEl, 'focus', () => {
      closePlusDrawer();
      if (!fxWasNearBottom || uiState.batchMode) return;
      doForceScroll();
      [120, 320].forEach((ms) => {
        const tid = setTimeout(() => { focusTimers.delete(tid); if (fxWasNearBottom && !uiState.batchMode) doForceScroll(); }, ms);
        focusTimers.add(tid);
      });
    });
    disposables.listen(inputEl, 'input', () => {
      inputEl.style.height = 'auto';
      inputEl.style.height = Math.min(inputEl.scrollHeight, 116) + 'px';
      inputEl.style.overflowY = inputEl.scrollHeight > 116 ? 'auto' : 'hidden';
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
      fxRestoreEmojiPanelToChat();
      closeMentionPopup();
      closePlusDrawer();
      uiState.emojiManageMode = false;
      fxOpenAnchoredEmojiPanel(emojiBtnEl, () => fxRenderEmojiPanel(uiState.currentChatChar));
    });
  }

  disposables.listen(doc, 'click', (e) => {
    if (!p$(e.target).closest('#fx-mention-panel, #fx-input').length) closeMentionPopup();
  });

  bindChatMentionEvents(disposables);
  bindChatComposerEvents(disposables);
  bindChatSendAndBatchBar(doc, p$, disposables);

  const handleViewportResize = () => {
    if (!uiState.currentChatChar || uiState.batchMode || !fxWasNearBottom) return;
    doForceScroll();
    if (resizeTimer) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { resizeTimer = null; if (fxWasNearBottom && !uiState.batchMode) doForceScroll(); }, 140);
  };
  if (hw?.visualViewport) disposables.listen(hw.visualViewport, 'resize', handleViewportResize);
  if (hw) disposables.listen(hw, 'resize', handleViewportResize);
}
