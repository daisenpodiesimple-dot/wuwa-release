/**
 * @file chat-mutation-guard.js
 * @description 同会话回复与消息/支付修改互斥，覆盖排队、停止清理及写盘阶段
 */
import { sharedQueue, uiHooks } from './state.js';
import { notify } from './host-env.js';
import { registerRuntimeResettable } from './services/store-kit.js';

export const CHAT_BUSY_MESSAGE = '当前聊天正在处理，请稍后操作。';
export const CHAT_SEND_BLOCKED_MESSAGE = '正在完成撤回或删除同步，请稍候再发送。';
const chatTypes = new Set(['private', 'group', 'proactive', 'poke', 'availability', 'redpacket_claim']);
let processing = new Set();
let mutations = new Map();
let mutationWaiters = new Set();
let resetRegistered = false;

export function wakeChatMutationWaiters() {
  if (mutationWaiters.size === 0) return;
  const waiters = Array.from(mutationWaiters);
  mutationWaiters.clear();
  for (const resolve of waiters) {
    try { resolve(); } catch { /* ignore */ }
  }
}

function ensureResetRegistered() {
  if (resetRegistered) return;
  resetRegistered = true;
  registerRuntimeResettable('terminal:chat-mutation', () => {
    processing = new Set();
    const previous = mutations;
    mutations = new Map();
    for (const entry of previous.values()) entry.done();
    wakeChatMutationWaiters();
  });
}
export const getTaskChatKey = (task) => chatTypes.has(task?.type)
  ? task.charKey || task.payload?.groupId || task.payload?.charKey || '' : '';

export function isChatMutationInProgress(charKey) {
  ensureResetRegistered();
  return Boolean(charKey && mutations.has(charKey));
}

export function checkChatSendAllowed(charKey) {
  if (!isChatMutationInProgress(charKey)) return true;
  notify('warning', CHAT_SEND_BLOCKED_MESSAGE);
  return false;
}

export function isChatMutationBlocked(charKey) {
  ensureResetRegistered();
  return Boolean(charKey && (mutations.has(charKey)
    || [...processing].some((task) => getTaskChatKey(task) === charKey)
    || sharedQueue.generationQueue.some((task) => !task?._cancelled && getTaskChatKey(task) === charKey)));
}

export function checkChatMutationAllowed(charKey) {
  if (!isChatMutationBlocked(charKey)) return true;
  notify('warning', CHAT_BUSY_MESSAGE);
  return false;
}

export function tryBeginChatMutation(charKey) {
  if (!checkChatMutationAllowed(charKey)) return null;
  let done;
  const pending = new Promise((resolve) => { done = resolve; });
  const owner = mutations;
  owner.set(charKey, { pending, done });
  uiHooks.updateGlobalBannerUI();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    owner.delete(charKey);
    done();
    uiHooks.updateGlobalBannerUI();
  };
}

export async function withChatMutation(charKey, fn, blockedResult = { ok: false, reason: CHAT_BUSY_MESSAGE }) {
  const release = tryBeginChatMutation(charKey);
  if (!release) return blockedResult;
  try { return await fn(); } finally { release(); }
}

export async function waitForChatMutation(task) {
  ensureResetRegistered();
  if (!task || task._cancelled) return false;
  const key = getTaskChatKey(task);
  if (!key) return true;
  const owner = mutations;
  while (owner === mutations && owner.has(key) && !task._cancelled) {
    const entry = owner.get(key);
    if (!entry) break;
    let wakeResolve;
    const wakePromise = new Promise((resolve) => {
      wakeResolve = resolve;
      mutationWaiters.add(resolve);
    });
    try {
      await Promise.race([entry.pending, wakePromise]);
    } finally {
      mutationWaiters.delete(wakeResolve);
    }
  }
  return owner === mutations && !task._cancelled;
}

export function trackChatTask(task) {
  ensureResetRegistered();
  if (!getTaskChatKey(task)) return () => {};
  const owner = processing;
  owner.add(task);
  return () => { owner.delete(task); uiHooks.updateGlobalBannerUI(); };
}
