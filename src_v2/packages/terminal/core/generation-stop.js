/**
 * @file generation-stop.js
 * @description 终端统一停止生成与任务取消接口（基于 sharedQueue 与 task-runner 声明式注册表派发停止事件）
 */

import { getHostWin, notify, resolveApiFn } from './host-env.js';
import { sharedQueue, uiState, uiHooks, syncSharedQueueLength } from './state.js';
import { registerRuntimeResettable } from './services/store-kit.js';
import {
  getTaskHandler,
  isChatTaskType,
  isGroupInterruptibleTaskType,
  notifyTaskCancelHandlers,
} from './services/task-runner.js';
import { dispatchFeixunSync } from './worldbook-sync.js';
import { wakeAllRedPacketClaimTasks } from './redpacket-claim-task.js';
import { wakeChatMutationWaiters } from './chat-mutation-guard.js';

const FALLBACK_GROUP_INTERRUPT_TYPES = new Set(['group', 'poke', 'proactive']);
const MAX_CANCELLED_IDS = 120;

export function getCancelledGenIds() {
  if (!(sharedQueue.cancelledGenIds instanceof Set)) sharedQueue.cancelledGenIds = new Set();
  return sharedQueue.cancelledGenIds;
}

export function clearCancelledGenIds() {
  getCancelledGenIds().clear();
}

function ensureStopResetRegistered() {
  if (sharedQueue._stopResetRegistered) return;
  sharedQueue._stopResetRegistered = true;
  registerRuntimeResettable('terminal:generation-stop', () => { clearCancelledGenIds(); });
}

function rememberCancelledIds(ids) {
  const cancelledSet = getCancelledGenIds();
  ensureStopResetRegistered();
  for (const raw of ids) {
    const id = String(raw || '').trim();
    if (id) cancelledSet.add(id);
  }
  while (cancelledSet.size > MAX_CANCELLED_IDS) {
    const oldest = cancelledSet.values().next().value;
    if (oldest === undefined) break;
    cancelledSet.delete(oldest);
  }
}

export function createCancelledError(message = '生成任务已取消') {
  const err = new Error(message);
  err.name = 'AbortError';
  err.code = 'FX_GENERATION_CANCELLED';
  return err;
}

export function isCancelledError(err) {
  if (!err) return false;
  if (err.code === 'FX_GENERATION_CANCELLED' || err.name === 'AbortError') return true;
  const msg = String(err.message || err || '').toLowerCase();
  return msg.includes('abort') || msg.includes('cancel') || msg.includes('stopped');
}

export function isGenerationCancelled(genId) {
  const id = String(genId || '').trim();
  return Boolean(id && getCancelledGenIds().has(id));
}

export function isTaskCancelled(taskOrId) {
  if (!taskOrId) return true;
  const cancelledSet = getCancelledGenIds();
  if (typeof taskOrId === 'string') {
    const id = taskOrId.trim();
    return !id || cancelledSet.has(id) || !sharedQueue.isQueueRunning || sharedQueue.activeTaskId !== id;
  }
  const id = String(taskOrId.taskId || '').trim();
  return Boolean(taskOrId._cancelled || (id && cancelledSet.has(id)) || !sharedQueue.isQueueRunning || (id && sharedQueue.activeTaskId !== id));
}

function invokeStopAll(hw, thList) {
  const directStopAll = typeof stopAllGeneration === 'function' ? stopAllGeneration : null;
  const st = globalThis.SillyTavern || hw?.SillyTavern;
  const stCtx = st && typeof st.getContext === 'function' ? st.getContext() : null;
  const stStop = typeof stCtx?.stopGeneration === 'function' ? stCtx.stopGeneration.bind(stCtx) : null;
  const candidates = [
    directStopAll, globalThis.stopAllGeneration, hw?.stopAllGeneration,
    ...thList.map((th) => (typeof th.stopAllGeneration === 'function' ? th.stopAllGeneration.bind(th) : null)),
    resolveApiFn('stopAllGeneration'), stStop,
  ].filter((fn, idx, arr) => typeof fn === 'function' && arr.indexOf(fn) === idx);

  for (const fn of candidates) {
    try {
      const res = fn();
      if (res && typeof res.then === 'function') {
        res.then((ok) => console.log('[终端] stopAllGeneration 异步结果:', ok)).catch(() => {});
        return true;
      }
      if (res) { console.log('[终端] 已通过 stopAllGeneration 停止所有生成'); return true; }
    } catch { /* ignore */ }
  }
  return false;
}

function collectByIdStopCandidates(hw, thList) {
  const directStopById = typeof stopGenerationById === 'function' ? stopGenerationById : null;
  return [
    directStopById, globalThis.stopGenerationById,
    ...thList.map((th) => (typeof th.stopGenerationById === 'function' ? th.stopGenerationById.bind(th) : null)),
    hw?.stopGenerationById, resolveApiFn('stopGenerationById'),
  ].filter((fn, idx, arr) => typeof fn === 'function' && arr.indexOf(fn) === idx);
}

/** 底层统一中断指定 generation_id 列表（记入取消表 + stopGenerationById + 可选 stopAll 兜底 + 延迟补刀） */
export function abortGenerationByIds(genIds, { allowStopAllFallback = false } = {}) {
  const hw = getHostWin();
  const thList = [globalThis.TavernHelper, hw?.TavernHelper].filter(Boolean);
  const idList = Array.from(new Set((Array.isArray(genIds) ? genIds : [genIds]).map((x) => String(x || '').trim()).filter(Boolean)));
  rememberCancelledIds(idList);
  const byIdCandidates = collectByIdStopCandidates(hw, thList);

  const tryStopOneId = (genId, fallbackAllowed) => {
    for (let i = 0; i < byIdCandidates.length; i++) {
      try {
        const res = byIdCandidates[i](genId);
        if (res && typeof res.then === 'function') {
          const rest = byIdCandidates.slice(i + 1);
          res.then(async (ok) => {
            if (ok) { console.log('[终端] 已通过 stopGenerationById 停止生成:', genId); return; }
            for (const nextFn of rest) {
              try { if (await nextFn(genId)) return; } catch { /* ignore */ }
            }
            if (fallbackAllowed && !sharedQueue.isMainGenerating) invokeStopAll(hw, thList);
          }).catch(() => { if (fallbackAllowed && !sharedQueue.isMainGenerating) invokeStopAll(hw, thList); });
          return true;
        }
        if (res) { console.log('[终端] 已通过 stopGenerationById 停止生成:', genId); return true; }
      } catch { /* ignore */ }
    }
    return false;
  };

  let anyStopped = false;
  for (const genId of idList) if (tryStopOneId(genId, allowStopAllFallback)) anyStopped = true;
  if (!anyStopped && allowStopAllFallback && !sharedQueue.isMainGenerating) anyStopped = invokeStopAll(hw, thList);

  if (idList.length > 0) {
    setTimeout(() => {
      const stillInFlight = sharedQueue.inFlightGenIds instanceof Set ? idList.filter((id) => sharedQueue.inFlightGenIds.has(id)) : [];
      for (const id of stillInFlight) tryStopOneId(id, allowStopAllFallback);
    }, 250);
  }
  return anyStopped;
}

function refreshChatViewAfterStop() {
  if (uiState.currentChatChar) uiHooks.renderChatMessages(uiState.currentChatChar, false);
  else if (uiState.activeRootTab === 'feixun') uiHooks.buildContactList();
}

function dispatchStopHandlers({ tasks = [], types = [], all = false, reason = 'stop' }) {
  notifyTaskCancelHandlers({ tasks, types, all, reason, uiState, uiHooks });
  if (all || types.some((tp) => isChatTaskType(tp))) refreshChatViewAfterStop();
}

/** 精准停止单个排队中或运行中的任务 */
export function stopTaskById(taskId, { allowStopAllFallback = false } = {}) {
  const id = String(taskId || '').trim();
  if (!id) return false;
  rememberCancelledIds([id]);

  const runningTask = sharedQueue.isQueueRunning ? sharedQueue.generationQueue[0] : null;
  let matched = false;
  const cancelledTasks = [];
  const kept = [];
  for (const t of sharedQueue.generationQueue) {
    if (!t || t.taskId !== id) { kept.push(t); continue; }
    matched = true;
    t._cancelled = true;
    cancelledTasks.push(t);
    if (t === runningTask) {
      kept.push(t);
      if (sharedQueue.activeTaskId === id) sharedQueue.activeTaskId = null;
      sharedQueue.currentTaskDesc = '';
      abortGenerationByIds([id], { allowStopAllFallback });
    }
  }
  if (!matched && sharedQueue.inFlightGenIds instanceof Set && sharedQueue.inFlightGenIds.has(id)) {
    matched = true;
    abortGenerationByIds([id], { allowStopAllFallback });
  }
  if (matched) {
    sharedQueue.generationQueue = kept;
    wakeChatMutationWaiters();
    syncSharedQueueLength();
    uiHooks.updateGlobalBannerUI();
    dispatchStopHandlers({
      tasks: cancelledTasks,
      types: cancelledTasks.map((t) => t.type).filter(Boolean),
      all: cancelledTasks.length === 0,
      reason: 'stop_by_id',
    });
  }
  return matched;
}

/** 按任务类型批量停止（通过 task-runner 注册表派发各类型 onCancel） */
export function stopTasksByType(type, { allowStopAllFallback = false } = {}) {
  if (!type) return 0;
  const runningTask = sharedQueue.isQueueRunning ? sharedQueue.generationQueue[0] : null;
  const stopIds = [];
  const cancelledTasks = [];
  let count = 0;
  const kept = [];
  for (const t of sharedQueue.generationQueue) {
    if (!t || t.type !== type) { kept.push(t); continue; }
    t._cancelled = true;
    cancelledTasks.push(t);
    count++;
    if (t.taskId) stopIds.push(t.taskId);
    if (t === runningTask) {
      kept.push(t);
      if (sharedQueue.activeTaskId === t.taskId) sharedQueue.activeTaskId = null;
      sharedQueue.currentTaskDesc = '';
    }
  }
  if (count > 0) {
    sharedQueue.generationQueue = kept;
    wakeChatMutationWaiters();
    if (stopIds.length > 0) abortGenerationByIds(stopIds, { allowStopAllFallback });
    syncSharedQueueLength();
    uiHooks.updateGlobalBannerUI();
    dispatchStopHandlers({ tasks: cancelledTasks, types: [type], reason: 'stop_by_type' });
  }
  return count;
}

const isGroupInterruptible = (type) => (
  getTaskHandler(type) ? isGroupInterruptibleTaskType(type) : FALLBACK_GROUP_INTERRUPT_TYPES.has(type)
);

/** 停止指定群聊中可被群事件打断的任务（如接续/戳一戳/主动） */
export function stopGroupTasks(groupId, { exceptTaskId = null } = {}) {
  if (!groupId || !String(groupId).startsWith('group_')) return 0;
  const runningTask = sharedQueue.isQueueRunning ? sharedQueue.generationQueue[0] : null;
  let cancelledCount = 0;
  const cancelledTasks = [];
  const kept = [];
  for (const t of sharedQueue.generationQueue) {
    const isTarget = Boolean(
      t && t.charKey === groupId && isGroupInterruptible(t.type) && (!exceptTaskId || t.taskId !== exceptTaskId)
    );
    if (!isTarget) { kept.push(t); continue; }
    t._cancelled = true;
    cancelledTasks.push(t);
    cancelledCount++;
    if (t.taskId) rememberCancelledIds([t.taskId]);
    if (t === runningTask) {
      kept.push(t);
      if (sharedQueue.activeTaskId === t.taskId) sharedQueue.activeTaskId = null;
      sharedQueue.currentTaskDesc = '';
      abortGenerationByIds(t.taskId, { allowStopAllFallback: false });
    }
  }
  if (cancelledCount > 0) {
    sharedQueue.generationQueue = kept;
    wakeChatMutationWaiters();
    syncSharedQueueLength();
    uiHooks.updateGlobalBannerUI();
    notifyTaskCancelHandlers({
      tasks: cancelledTasks, types: cancelledTasks.map((t) => t.type).filter(Boolean), reason: 'stop_group', uiState, uiHooks,
    });
    if (uiState.currentChatChar === groupId) uiHooks.syncTypingBubbleUI(groupId, false);
    else if (!uiState.currentChatChar && uiState.activeRootTab === 'feixun') uiHooks.buildContactList();
  }
  return cancelledCount;
}

/** 停止后台记忆归档（summary）任务 */
export function stopSummaryTasks({ silent = false } = {}) {
  const inFlight = sharedQueue.inFlightGenIds instanceof Set ? Array.from(sharedQueue.inFlightGenIds) : [];
  const sumIds = inFlight.filter((id) => String(id).startsWith('fx_sum_'));
  sharedQueue.summaryQueue = [];
  sharedQueue.isSummaryRunning = false;
  if (sumIds.length > 0) abortGenerationByIds(sumIds, { allowStopAllFallback: false });
  uiHooks.updateGlobalBannerUI();
  if (!silent) notify('info', '已停止后台记忆归档任务。');
}

/** 停止全部终端后台生成队列（顶部横幅「停止」按钮统一入口） */
export async function stopAllQueueTasks({ silent = false, onAfterSync = null } = {}) {
  const inFlight = sharedQueue.inFlightGenIds instanceof Set ? Array.from(sharedQueue.inFlightGenIds) : [];
  const cancelledTasks = sharedQueue.generationQueue.filter(Boolean);
  const queueIds = cancelledTasks.map((t) => t?.taskId).filter(Boolean);
  const stopIds = [...inFlight, sharedQueue.activeTaskId, ...queueIds].filter(Boolean);

  cancelledTasks.forEach((t) => { t._cancelled = true; });
  sharedQueue.generationQueue = [];
  sharedQueue.isQueueRunning = false;
  sharedQueue.queueProcessorToken = null;
  sharedQueue.activeTaskId = null;
  sharedQueue.maskedCharKey = null;
  sharedQueue.currentTaskDesc = '';
  if (uiState.floatingBall) uiState.floatingBall.find('.fx-ball-inner').removeClass('fx-generating');
  wakeChatMutationWaiters();
  wakeAllRedPacketClaimTasks();

  abortGenerationByIds(stopIds, { allowStopAllFallback: true });
  syncSharedQueueLength();
  uiHooks.updateGlobalBannerUI();
  if (!silent) notify('warning', '已停止所有飞讯后台任务。');
  dispatchStopHandlers({ tasks: cancelledTasks, all: true, reason: 'stop_all' });

  await dispatchFeixunSync();
  if (typeof onAfterSync === 'function') onAfterSync();
}

export const generationStop = {
  createCancelledError, isCancelledError, isGenerationCancelled, isTaskCancelled,
  abortGenerationByIds, stopTaskById, stopTasksByType, stopGroupTasks, stopSummaryTasks, stopAllQueueTasks,
};
