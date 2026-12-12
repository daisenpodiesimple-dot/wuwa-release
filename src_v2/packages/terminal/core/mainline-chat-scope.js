/** @file mainline-chat-scope.js
 * @description 正文联动异步工作绑定原生聊天身份，切聊天或重载后取消旧工作。
 */
import { getHostWin, resolveApiFn } from './host-env.js';
import { sharedQueue } from './state.js';

let chatEpoch = 0;
export function invalidateMainlineChatScope() { chatEpoch++; }
export function captureMainlineChatScope() {
  const st = getHostWin()?.SillyTavern || globalThis.SillyTavern;
  const context = st?.getContext?.() || {};
  const getChatId = resolveApiFn('getChatId');
  return { epoch: chatEpoch, runtime: sharedQueue.proactiveVer,
    id: getChatId ? getChatId() : context.chatId, character: context.characterId };
}
export function isMainlineChatScopeCurrent(scope) {
  const now = captureMainlineChatScope();
  return scope.epoch === now.epoch && scope.runtime === now.runtime &&
    scope.id === now.id && scope.character === now.character;
}
export function assertMainlineChatScope(scope) {
  if (!isMainlineChatScopeCurrent(scope)) {
    const error = new Error('正文联动所属聊天已切换');
    error.code = 'FX_CHAT_CHANGED';
    throw error;
  }
}
