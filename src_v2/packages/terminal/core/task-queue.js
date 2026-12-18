/**
 * @file task-queue.js
 * @description 飞讯后台生成任务队列调度器（通过 task-runner 注册表派发、插队、同频道遮罩合并与消费循环）
 */

import { getHostWin, notify, generateUUID } from './host-env.js';
import { sharedQueue, uiState, uiHooks, syncSharedQueueLength } from './state.js';
import { getFeixunLogs, getUnreadCounts, saveUnreadCounts, getFxGlobalConfig } from './storage-config.js';
import { getDisplayName } from './time-quote.js';
import { dispatchFeixunSync } from './worldbook-sync.js';
import { checkAndEnqueueSummaries, fxRunInlineSummariesIfNeeded } from './summary-engine.js';
import {
  getTaskHandler, findDuplicateInFlightTask, resolveTaskStatusText, registerTaskRuntimeReset,
  shouldTaskYieldToMainChat, executeRegisteredTask, notifyTaskCompleteHandler, notifyQueueIdleHandlers,
} from './services/task-runner.js';
import {
  waitForChatMutation,
  trackChatTask,
  isChatMutationInProgress,
  getTaskChatKey,
} from './chat-mutation-guard.js';
import { ensureBuiltinTaskHandlers } from './task-runners.js';
import {
  stopGroupTasks, stopSummaryTasks, stopAllQueueTasks, stopTaskById, stopTasksByType, generationStop,
} from './generation-stop.js';

export {
  stopGroupTasks as cancelGroupQueueTasks,
  stopSummaryTasks as stopSummaryQueueTasks,
  stopTaskById, stopTasksByType, generationStop,
};

export async function stopAllFeixunQueueTasks() {
  ensureBuiltinTaskHandlers();
  return stopAllQueueTasks({ onAfterSync: () => checkAndEnqueueSummaries() });
}

function hasActiveUserSendAnim(charKey) {
  const g = sharedQueue.userSendAnimGuard;
  if (!g || !charKey || g.charKey !== charKey) return false;
  if (uiState.currentChatChar !== charKey) return false;
  const hw = getHostWin();
  if (typeof hw?.requestAnimationFrame !== 'function') return false;
  return g.until > Date.now();
}

async function waitForUserSendAnim(charKey) {
  if (!hasActiveUserSendAnim(charKey)) return;
  const hw = getHostWin();
  const raf = hw?.requestAnimationFrame;
  if (typeof raf === 'function') {
    await new Promise((r) => raf(() => raf(r)));
  }
  const g = sharedQueue.userSendAnimGuard;
  const remain = g && g.charKey === charKey ? Math.min(260, g.until - Date.now()) : 0;
  if (remain > 0) await new Promise((r) => setTimeout(r, remain));
}

export async function enqueueTask(task) {
  if (!task || typeof task !== 'object') return null;
  ensureBuiltinTaskHandlers();
  registerTaskRuntimeReset();
  const handler = getTaskHandler(task.type);
  const dup = findDuplicateInFlightTask(task, handler);
  if (dup) {
    handler?.onDuplicate?.(dup, task);
    return null;
  }
  if (!task._bypassLimit && sharedQueue.generationQueue.length >= 5) {
    if (!task.silent) notify('warning', '排队任务已达5条上限，新请求已被忽略。');
    return null;
  }
  task.taskId = generateUUID();
  if (task.type === 'private' || task._priorityHead || handler?.priorityHead) {
    let insertIdx = sharedQueue.generationQueue.findLastIndex(
      (t) => t && (t.type === 'private' || t._priorityHead || getTaskHandler(t.type)?.priorityHead)
    );
    insertIdx = insertIdx === -1 ? (sharedQueue.isQueueRunning ? 1 : 0) : insertIdx + 1;
    sharedQueue.generationQueue.splice(insertIdx, 0, task);
  } else {
    sharedQueue.generationQueue.push(task);
  }
  syncSharedQueueLength();
  if (!hasActiveUserSendAnim(task.charKey)) uiHooks.updateGlobalBannerUI();
  startQueueProcessor();
  return task.taskId;
}

async function waitWhileMainGenerating(currentTask) {
  const customApi = getFxGlobalConfig().fx_custom_api;
  const usingSharedMainApi = !(customApi && customApi.enabled && customApi.apiurl);
  if (!shouldTaskYieldToMainChat(currentTask) || !usingSharedMainApi || !sharedQueue.isMainGenerating) return true;
  sharedQueue.currentTaskDesc = '等待正文回复完成...';
  uiHooks.updateGlobalBannerUI();
  const waitStart = Date.now();
  while (sharedQueue.isMainGenerating && sharedQueue.isQueueRunning && !currentTask._cancelled && Date.now() - waitStart < 60000) {
    await new Promise((r) => setTimeout(r, 300));
  }
  return Boolean(sharedQueue.isQueueRunning && !currentTask?._cancelled);
}

async function finalizeChatTaskOutput(task, ownsProcessor) {
  if (!ownsProcessor()) return;
  const produced = typeof task._producedCount === 'number' ? task._producedCount : 1;
  if (produced > 0 && uiState.currentChatChar !== task.charKey) {
    const unreads = getUnreadCounts();
    unreads[task.charKey] = (unreads[task.charKey] || 0) + produced;
    await saveUnreadCounts(unreads);
    if (!ownsProcessor()) return;
    uiHooks.updateFloatingBallBadge();
    if (!uiState.currentChatChar) uiHooks.buildContactList();
    const lastArr = getFeixunLogs()[task.charKey] || [];
    const lastMsg = lastArr[lastArr.length - 1];
    const preview = lastMsg ? String(lastMsg.content || '').replace(/\[表情[：:]\s*([^\]]+)\]/g, '[$1]').replace(/\s+/g, ' ').trim() : '收到新回复';
    uiHooks.showBallNotify?.({ kind: 'message', title: getDisplayName(task.charKey), body: preview || '收到新消息', targetType: 'chat', targetKey: task.charKey });
  } else if (uiState.currentChatChar === task.charKey) {
    uiHooks.renderChatMessages(task.charKey, true);
  }
  const nextTask = sharedQueue.generationQueue[0];
  if (!nextTask || nextTask.charKey !== task.charKey) {
    sharedQueue.maskedCharKey = null;
    await dispatchFeixunSync();
  }
}

async function clearMaskedIfDifferent(charKey) {
  const nextTask = sharedQueue.generationQueue[0];
  if (sharedQueue.maskedCharKey === charKey && (!nextTask || nextTask.charKey !== charKey)) {
    sharedQueue.maskedCharKey = null;
    await dispatchFeixunSync();
  }
}

export async function startQueueProcessor() {
  if (sharedQueue.isQueueRunning) return;
  ensureBuiltinTaskHandlers();
  registerTaskRuntimeReset();
  const processorToken = {};
  sharedQueue.queueProcessorToken = processorToken;
  const ownsProcessor = () => sharedQueue.queueProcessorToken === processorToken;
  sharedQueue.isQueueRunning = true;
  if (uiState.floatingBall) uiState.floatingBall.find('.fx-ball-inner').addClass('fx-generating');
  const producedCharsInRun = new Set();

  try {
    while (ownsProcessor() && sharedQueue.generationQueue.length > 0 && sharedQueue.isQueueRunning) {
      const currentTask = sharedQueue.generationQueue[0];
      if (!currentTask || currentTask._cancelled) {
        sharedQueue.generationQueue.shift();
        syncSharedQueueLength();
        uiHooks.updateGlobalBannerUI();
        continue;
      }
      const mutKey = getTaskChatKey(currentTask);
      if (isChatMutationInProgress(mutKey)) {
        sharedQueue.currentTaskDesc = '等待当前操作完成...';
        uiHooks.updateGlobalBannerUI();
      }
      const mutationReady = await waitForChatMutation(currentTask);
      if (!ownsProcessor() || !sharedQueue.isQueueRunning) break;
      if (!mutationReady || currentTask._cancelled) {
        const idx = sharedQueue.generationQueue.indexOf(currentTask);
        if (idx !== -1) sharedQueue.generationQueue.splice(idx, 1);
        syncSharedQueueLength();
        uiHooks.updateGlobalBannerUI();
        continue;
      }
      const releaseChatTask = trackChatTask(currentTask);
      try {
        const mainReady = await waitWhileMainGenerating(currentTask);
        if (!ownsProcessor() || !sharedQueue.isQueueRunning) break;
        if (!mainReady || currentTask._cancelled) {
          const idx = sharedQueue.generationQueue.indexOf(currentTask);
          if (idx !== -1) sharedQueue.generationQueue.splice(idx, 1);
          syncSharedQueueLength();
          uiHooks.updateGlobalBannerUI();
          continue;
        }

        sharedQueue.activeTaskId = currentTask.taskId;
        const isChatTask = Boolean(getTaskHandler(currentTask.type)?.isChatTask);
        if (isChatTask && hasActiveUserSendAnim(currentTask.charKey)) {
          await waitForUserSendAnim(currentTask.charKey);
          if (!ownsProcessor() || !sharedQueue.isQueueRunning || currentTask._cancelled) {
            if (currentTask._cancelled) {
              const idx = sharedQueue.generationQueue.indexOf(currentTask);
              if (idx !== -1) sharedQueue.generationQueue.splice(idx, 1);
              syncSharedQueueLength();
              uiHooks.updateGlobalBannerUI();
            }
            continue;
          }
        }
        sharedQueue.currentTaskDesc = resolveTaskStatusText(currentTask);
        uiHooks.updateGlobalBannerUI();
        if (isChatTask) {
          uiHooks.syncTypingBubbleUI(currentTask.charKey, true);
          if (!uiState.currentChatChar && uiState.activeRootTab === 'feixun') uiHooks.buildContactList();
          if (producedCharsInRun.has(currentTask.charKey)) {
            await fxRunInlineSummariesIfNeeded(currentTask.charKey, currentTask.payload?.batchIds);
            if (!ownsProcessor() || !sharedQueue.isQueueRunning) break;
          }
          if (!currentTask._cancelled && sharedQueue.maskedCharKey !== currentTask.charKey) {
            sharedQueue.maskedCharKey = currentTask.charKey;
            await dispatchFeixunSync();
            if (!ownsProcessor()) break;
          }
        }

        try {
          if (!currentTask._cancelled) await executeRegisteredTask(currentTask, { uiState, uiHooks, sharedQueue });
        } catch (e) {
          console.error('[终端] 队列任务执行异常', e);
        } finally {
          if (typeof currentTask.onTaskRelease === 'function') {
            try { await currentTask.onTaskRelease(); } catch { /* ignore */ }
          }
        }

        if (!ownsProcessor()) break;
        if (!sharedQueue.isQueueRunning) { sharedQueue.maskedCharKey = null; await dispatchFeixunSync(); break; }
        if (currentTask._cancelled) {
          const idx = sharedQueue.generationQueue.indexOf(currentTask);
          if (idx !== -1) sharedQueue.generationQueue.splice(idx, 1);
          syncSharedQueueLength();
          uiHooks.updateGlobalBannerUI();
          await clearMaskedIfDifferent(currentTask.charKey);
          continue;
        }
        if (sharedQueue.activeTaskId === currentTask.taskId) {
          if (isChatTask) producedCharsInRun.add(currentTask.charKey);
          sharedQueue.generationQueue.shift();
          syncSharedQueueLength();
          uiHooks.updateGlobalBannerUI();
          await notifyTaskCompleteHandler(currentTask, { uiState, uiHooks, sharedQueue });
          if (!ownsProcessor()) break;
          if (isChatTask) await finalizeChatTaskOutput(currentTask, ownsProcessor);
        } else {
          sharedQueue.maskedCharKey = null;
          await dispatchFeixunSync();
          break;
        }
      } finally { releaseChatTask(); }
    }
  } finally {
    if (ownsProcessor()) {
      sharedQueue.isQueueRunning = false;
      sharedQueue.activeTaskId = null;
      if (sharedQueue.maskedCharKey !== null) { sharedQueue.maskedCharKey = null; await dispatchFeixunSync().catch(() => {}); }
      if (!ownsProcessor()) return;
      sharedQueue.currentTaskDesc = '';
      if (uiState.floatingBall) uiState.floatingBall.find('.fx-ball-inner').removeClass('fx-generating');
      uiHooks.updateGlobalBannerUI();
      if (!uiState.currentChatChar && uiState.activeRootTab === 'feixun') uiHooks.buildContactList();
      await notifyQueueIdleHandlers({ uiState, uiHooks, sharedQueue });
      if (ownsProcessor()) checkAndEnqueueSummaries();
    }
  }
}
