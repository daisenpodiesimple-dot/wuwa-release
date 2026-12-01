/**
 * @file task-queue.js
 * @description 飞讯后台生成任务队列调度器（入队插队策略、同频道遮罩合并、停止与消费循环）
 */

import {
  notify,
  generateUUID,
  resolveApiFn,
} from './host-env.js';
import {
  sharedQueue,
  uiState,
  uiHooks,
  syncSharedQueueLength,
} from './state.js';
import {
  getUnreadCounts,
  saveUnreadCounts,
} from './storage-config.js';
import { getDisplayName } from './time-quote.js';
import { dispatchFeixunSync } from './worldbook-sync.js';
import {
  checkAndEnqueueSummaries,
  fxRunInlineSummariesIfNeeded,
} from './summary-engine.js';
import {
  processPokeTask,
  processPrivateTask,
  processGroupTask,
} from './task-runners.js';
import { processProactiveTask } from './proactive-engine.js';

export async function enqueueTask(task) {
  if (sharedQueue.generationQueue.length >= 5) {
    notify('warning', '排队任务已达5条上限，新请求已被忽略。');
    return;
  }
  task.taskId = generateUUID();
  if (task.type === 'private') {
    let insertIdx = sharedQueue.generationQueue.findLastIndex((t) => t.type === 'private');
    insertIdx = insertIdx === -1 ? (sharedQueue.isQueueRunning ? 1 : 0) : insertIdx + 1;
    sharedQueue.generationQueue.splice(insertIdx, 0, task);
  } else {
    sharedQueue.generationQueue.push(task);
  }
  syncSharedQueueLength();
  uiHooks.updateGlobalBannerUI();
  startQueueProcessor();
}

export async function stopAllFeixunQueueTasks() {
  const stopId = sharedQueue.activeTaskId;
  sharedQueue.generationQueue = [];
  sharedQueue.isQueueRunning = false;
  sharedQueue.activeTaskId = null;
  sharedQueue.maskedCharKey = null;
  syncSharedQueueLength();
  await dispatchFeixunSync();
  try {
    const stopById = resolveApiFn('stopGenerationById');
    const stopAll = resolveApiFn('stopAllGeneration');
    if (stopId && stopById) stopById(stopId);
    else if (stopAll) stopAll();
  } catch {
    // ignore
  }
  notify('warning', '已停止所有飞讯后台任务。');
  uiHooks.updateGlobalBannerUI();
  if (uiState.currentChatChar) uiHooks.renderChatMessages(uiState.currentChatChar, false);
  checkAndEnqueueSummaries();
}

export async function startQueueProcessor() {
  if (sharedQueue.isQueueRunning) return;
  sharedQueue.isQueueRunning = true;
  if (uiState.floatingBall) uiState.floatingBall.find('.fx-ball-inner').addClass('fx-generating');
  const producedCharsInRun = new Set();

  while (sharedQueue.generationQueue.length > 0 && sharedQueue.isQueueRunning) {
    const currentTask = sharedQueue.generationQueue[0];
    sharedQueue.activeTaskId = currentTask.taskId;
    if (currentTask.type === 'group') {
      sharedQueue.currentTaskDesc = `群聊: ${getDisplayName(currentTask.payload.currentSpeaker)} 正在输入...`;
    } else if (currentTask.type === 'private' || currentTask.type === 'proactive') {
      sharedQueue.currentTaskDesc = `${currentTask.payload.displayName || getDisplayName(currentTask.charKey)} 正在输入...`;
    } else if (currentTask.type === 'poke') {
      sharedQueue.currentTaskDesc = `${getDisplayName(currentTask.payload.targetName)} 正在输入...`;
    }
    uiHooks.updateGlobalBannerUI();
    uiHooks.syncTypingBubbleUI(currentTask.charKey, true);

    if (producedCharsInRun.has(currentTask.charKey)) {
      await fxRunInlineSummariesIfNeeded(currentTask.charKey, currentTask.payload?.batchIds);
      if (!sharedQueue.isQueueRunning) break;
    }

    if (sharedQueue.maskedCharKey !== currentTask.charKey) {
      sharedQueue.maskedCharKey = currentTask.charKey;
      await dispatchFeixunSync();
    }

    try {
      if (currentTask.type === 'private') await processPrivateTask(currentTask);
      else if (currentTask.type === 'group') await processGroupTask(currentTask);
      else if (currentTask.type === 'poke') await processPokeTask(currentTask);
      else if (currentTask.type === 'proactive') await processProactiveTask(currentTask);
    } catch (e) {
      console.error('[终端] 队列任务执行异常', e);
    }

    if (sharedQueue.isQueueRunning && sharedQueue.activeTaskId === currentTask.taskId) {
      producedCharsInRun.add(currentTask.charKey);
      sharedQueue.generationQueue.shift();
      syncSharedQueueLength();
      uiHooks.updateGlobalBannerUI();

      if (uiState.currentChatChar !== currentTask.charKey) {
        const unreads = getUnreadCounts();
        const produced =
          typeof currentTask._producedCount === 'number' && currentTask._producedCount > 0
            ? currentTask._producedCount
            : 1;
        unreads[currentTask.charKey] = (unreads[currentTask.charKey] || 0) + produced;
        await saveUnreadCounts(unreads);
        uiHooks.updateFloatingBallBadge();
        if (!uiState.currentChatChar) uiHooks.buildContactList();
      } else {
        uiHooks.renderChatMessages(uiState.currentChatChar, true);
      }

      const nextTask = sharedQueue.generationQueue[0];
      if (!nextTask || nextTask.charKey !== currentTask.charKey) {
        sharedQueue.maskedCharKey = null;
        await dispatchFeixunSync();
      }
    } else {
      sharedQueue.maskedCharKey = null;
      await dispatchFeixunSync();
      break;
    }
  }

  sharedQueue.isQueueRunning = false;
  sharedQueue.activeTaskId = null;
  if (sharedQueue.maskedCharKey !== null) {
    sharedQueue.maskedCharKey = null;
    await dispatchFeixunSync();
  }
  sharedQueue.currentTaskDesc = '';
  if (uiState.floatingBall) uiState.floatingBall.find('.fx-ball-inner').removeClass('fx-generating');
  uiHooks.updateGlobalBannerUI();
  checkAndEnqueueSummaries();
}
