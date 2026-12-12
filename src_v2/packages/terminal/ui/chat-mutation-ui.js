/**
 * @file chat-mutation-ui.js
 * @description 按会话更新消息与支付操作的禁用状态
 */
import { getHostDoc } from '../core/host-env.js';
import { uiState } from '../core/state.js';
import {
  isChatMutationBlocked,
  isChatMutationInProgress,
  CHAT_BUSY_MESSAGE,
  CHAT_SEND_BLOCKED_MESSAGE,
} from '../core/chat-mutation-guard.js';

export function chatMutationAttrs(charKey) {
  return isChatMutationBlocked(charKey) ? ' aria-disabled="true"' : '';
}

function hasBusyTitle(el) {
  return typeof el?.hasAttribute === 'function'
    ? el.hasAttribute('data-chat-busy-title')
    : el?.getAttribute?.('data-chat-busy-title') != null;
}

function applyBusyControlState(el, busy, message, { toggleDisabled = true } = {}) {
  if (busy) {
    if (!hasBusyTitle(el)) el.setAttribute?.('data-chat-busy-title', el.getAttribute?.('title') || '');
    el.setAttribute?.('title', message);
    el.setAttribute?.('aria-disabled', 'true');
    if (toggleDisabled && 'disabled' in el && !el.disabled) {
      el.disabled = true;
      el.dataset.chatBusyDisabled = '1';
    }
    return;
  }
  el.removeAttribute?.('aria-disabled');
  if (hasBusyTitle(el)) {
    el.setAttribute?.('title', el.getAttribute?.('data-chat-busy-title') || '');
    el.removeAttribute?.('data-chat-busy-title');
    if (el.dataset && 'chatBusyTitle' in el.dataset) delete el.dataset.chatBusyTitle;
  }
  if (toggleDisabled && el.dataset?.chatBusyDisabled) {
    el.disabled = el.id === 'fx-batch-delete' && !uiState.batchSelected?.size;
    delete el.dataset.chatBusyDisabled;
  }
}

export function refreshChatMutationControls() {
  const doc = getHostDoc();
  if (!doc?.querySelectorAll) return;
  const selector =
    '#fx-main-panel [data-chat-mutation], #fx-main-panel .fx-msg-edit, #fx-main-panel .fx-msg-delete, ' +
    '#fx-main-panel .fx-poke-delete, #fx-batch-delete, #fx-main-panel #fx-send-btn, #fx-main-panel #fx-newline-btn';
  for (const el of doc.querySelectorAll(selector)) {
    const isSendControl = el.id === 'fx-send-btn' || el.id === 'fx-newline-btn';
    if (isSendControl) {
      applyBusyControlState(el, isChatMutationInProgress(uiState.currentChatChar), CHAT_SEND_BLOCKED_MESSAGE, { toggleDisabled: false });
      continue;
    }
    const key = el.dataset?.chatMutation || el.dataset?.char || uiState.batchCharKey;
    applyBusyControlState(el, isChatMutationBlocked(key), CHAT_BUSY_MESSAGE, { toggleDisabled: true });
  }
}
