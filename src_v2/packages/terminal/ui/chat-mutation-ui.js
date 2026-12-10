/**
 * @file chat-mutation-ui.js
 * @description 按会话更新消息与支付操作的禁用状态
 */
import { getHostDoc } from '../core/host-env.js';
import { uiState } from '../core/state.js';
import { isChatMutationBlocked, CHAT_BUSY_MESSAGE } from '../core/chat-mutation-guard.js';

export function chatMutationAttrs(charKey) {
  return isChatMutationBlocked(charKey) ? ' aria-disabled="true"' : '';
}

export function refreshChatMutationControls() {
  const doc = getHostDoc();
  if (!doc?.querySelectorAll) return;
  for (const el of doc.querySelectorAll('#fx-main-panel [data-chat-mutation], #fx-main-panel .fx-msg-edit, #fx-main-panel .fx-msg-delete, #fx-main-panel .fx-poke-delete, #fx-batch-delete')) {
    const key = el.dataset.chatMutation || el.dataset.char || uiState.batchCharKey;
    const busy = isChatMutationBlocked(key);
    if (busy) {
      if (!el.hasAttribute('data-chat-busy-title')) el.setAttribute('data-chat-busy-title', el.getAttribute('title') || '');
      el.setAttribute('title', CHAT_BUSY_MESSAGE);
      el.setAttribute('aria-disabled', 'true');
      if ('disabled' in el && !el.disabled) { el.disabled = true; el.dataset.chatBusyDisabled = '1'; }
    } else {
      el.removeAttribute('aria-disabled');
      if (el.hasAttribute('data-chat-busy-title')) {
        el.setAttribute('title', el.getAttribute('data-chat-busy-title'));
        el.removeAttribute('data-chat-busy-title');
      }
      if (el.dataset.chatBusyDisabled) { el.disabled = el.id === 'fx-batch-delete' && !uiState.batchSelected?.size; delete el.dataset.chatBusyDisabled; }
    }
  }
}
