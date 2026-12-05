/**
 * @file task-queue.js
 * @description 飞讯后台生成任务队列调度器（入队插队策略、同频道遮罩合并、停止与消费循环）
 */

import {
  getHostWin,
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
  getFeixunLogs,
  getUnreadCounts,
  saveUnreadCounts,
  getFxGlobalConfig,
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
import { processMomentsTask } from './moments-engine.js';
import { processForumTask } from './forum-engine.js';
import { processAvailabilityTask } from './availability-store.js';
import { processBountyTask } from './bounty-engine.js';
import { processOracleTask } from './oracle-engine.js';
import { processRedPacketClaimTask, wakeAllRedPacketClaimTasks } from './redpacket-claim-task.js';
import { FORUM_CHANNEL_MAP } from '../data/forum-config.js';
import { getFeixunGroups } from './storage-config.js';

const GROUP_INTERRUPT_TYPES = new Set(['group', 'poke', 'proactive']);

function invokeStopAll(hw, thList) {
  const directStopAll = typeof stopAllGeneration === 'function' ? stopAllGeneration : null;
  const stopAllCandidates = [
    directStopAll,
    globalThis.stopAllGeneration,
    hw?.stopAllGeneration,
    ...thList.map((th) => (typeof th.stopAllGeneration === 'function' ? th.stopAllGeneration.bind(th) : null)),
    resolveApiFn('stopAllGeneration'),
  ].filter((fn, idx, arr) => typeof fn === 'function' && arr.indexOf(fn) === idx);
  for (const fn of stopAllCandidates) {
    try {
      const res = fn();
      if (res && typeof res.then === 'function') {
        res.then((ok) => console.log('[终端] stopAllGeneration 异步结果:', ok)).catch(() => {});
        return true;
      }
      if (res) {
        console.log('[终端] 已通过 stopAllGeneration 停止所有生成');
        return true;
      }
    } catch { /* ignore */ }
  }
  return false;
}

function collectByIdStopCandidates(hw, thList) {
  const directStopById = typeof stopGenerationById === 'function' ? stopGenerationById : null;
  return [
    directStopById,
    globalThis.stopGenerationById,
    ...thList.map((th) => (typeof th.stopGenerationById === 'function' ? th.stopGenerationById.bind(th) : null)),
    hw?.stopGenerationById,
    resolveApiFn('stopGenerationById'),
  ].filter((fn, idx, arr) => typeof fn === 'function' && arr.indexOf(fn) === idx);
}

function abortFeixunGeneration(genIds, { allowStopAllFallback = false } = {}) {
  const hw = getHostWin();
  const thList = [globalThis.TavernHelper, hw?.TavernHelper].filter(Boolean);
  const idList = Array.from(
    new Set((Array.isArray(genIds) ? genIds : [genIds]).map((x) => String(x || '').trim()).filter(Boolean))
  );
  const byIdCandidates = collectByIdStopCandidates(hw, thList);

  const tryStopOneId = (genId) => {
    for (let i = 0; i < byIdCandidates.length; i++) {
      try {
        const res = byIdCandidates[i](genId);
        if (res && typeof res.then === 'function') {
          const rest = byIdCandidates.slice(i + 1);
          res
            .then(async (ok) => {
              if (ok) {
                console.log('[终端] 已通过 stopGenerationById 停止生成:', genId);
                return;
              }
              for (const nextFn of rest) {
                try {
                  const r2 = await nextFn(genId);
                  if (r2) {
                    console.log('[终端] 已通过备用 stopGenerationById 停止生成:', genId);
                    return;
                  }
                } catch { /* ignore */ }
              }
              console.warn('[终端] stopGenerationById 未命中活跃生成:', genId);
              if (allowStopAllFallback && !sharedQueue.isMainGenerating) invokeStopAll(hw, thList);
            })
            .catch(() => {
              if (allowStopAllFallback && !sharedQueue.isMainGenerating) invokeStopAll(hw, thList);
            });
          return true;
        }
        if (res) {
          console.log('[终端] 已通过 stopGenerationById 停止生成:', genId);
          return true;
        }
      } catch { /* ignore */ }
    }
    return false;
  };

  let anyStopped = false;
  for (const genId of idList) {
    if (tryStopOneId(genId)) anyStopped = true;
  }

  if (!anyStopped) {
    if (idList.length > 0) {
      console.warn('[终端] stopGenerationById 未命中活跃生成:', idList, '候选数:', byIdCandidates.length);
    }
    if (allowStopAllFallback && !sharedQueue.isMainGenerating) {
      anyStopped = invokeStopAll(hw, thList);
    }
  }
  return anyStopped;
}

export function cancelGroupQueueTasks(groupId, { exceptTaskId = null } = {}) {
  if (!groupId || !String(groupId).startsWith('group_')) return 0;
  const runningTask = sharedQueue.isQueueRunning ? sharedQueue.generationQueue[0] : null;
  let cancelledCount = 0;

  const kept = [];
  for (const t of sharedQueue.generationQueue) {
    const isTarget = Boolean(
      t &&
        t.charKey === groupId &&
        GROUP_INTERRUPT_TYPES.has(t.type) &&
        (!exceptTaskId || t.taskId !== exceptTaskId)
    );
    if (!isTarget) {
      kept.push(t);
      continue;
    }
    t._cancelled = true;
    cancelledCount++;
    if (t === runningTask) {
      kept.push(t);
      if (sharedQueue.activeTaskId === t.taskId) sharedQueue.activeTaskId = null;
      sharedQueue.currentTaskDesc = '';
      abortFeixunGeneration(t.taskId, { allowStopAllFallback: false });
    }
  }

  if (cancelledCount > 0) {
    sharedQueue.generationQueue = kept;
    syncSharedQueueLength();
    uiHooks.updateGlobalBannerUI();
    if (uiState.currentChatChar === groupId) {
      uiHooks.syncTypingBubbleUI(groupId, false);
    } else if (!uiState.currentChatChar && uiState.activeRootTab === 'feixun') {
      uiHooks.buildContactList();
    }
  }
  return cancelledCount;
}

export async function enqueueTask(task) {
  if (!task?._bypassLimit && sharedQueue.generationQueue.length >= 5) {
    if (!task?.silent) notify('warning', '排队任务已达5条上限，新请求已被忽略。');
    return;
  }
  task.taskId = generateUUID();
  if (task.type === 'private' || task._priorityHead) {
    let insertIdx = sharedQueue.generationQueue.findLastIndex(
      (t) => t.type === 'private' || t._priorityHead
    );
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
  const inFlight = sharedQueue.inFlightGenIds instanceof Set ? Array.from(sharedQueue.inFlightGenIds) : [];
  const stopIds = [
    ...inFlight,
    sharedQueue.activeTaskId,
    sharedQueue.generationQueue[0]?.taskId,
  ].filter(Boolean);
  sharedQueue.generationQueue.forEach((t) => {
    if (t) t._cancelled = true;
  });
  sharedQueue.generationQueue = [];
  sharedQueue.isQueueRunning = false;
  sharedQueue.activeTaskId = null;
  sharedQueue.maskedCharKey = null;
  sharedQueue.currentTaskDesc = '';
  wakeAllRedPacketClaimTasks();
  abortFeixunGeneration(stopIds, { allowStopAllFallback: true });
  syncSharedQueueLength();
  uiHooks.updateGlobalBannerUI();
  notify('warning', '已停止所有飞讯后台任务。');
  if (uiState.currentChatChar) uiHooks.renderChatMessages(uiState.currentChatChar, false);
  if (uiState.activeRootTab === 'discover' && uiState.activeDiscoverSubView === 'moments') {
    uiHooks.renderMomentsView();
  } else if (uiState.activeRootTab === 'discover' && uiState.activeDiscoverSubView === 'forum') {
    uiHooks.renderForumView();
  } else if (uiState.activeRootTab === 'discover' && uiState.activeDiscoverSubView === 'bounty') {
    uiState.bountyStatusText = '';
    uiHooks.renderBountyView?.();
  } else if (uiState.activeRootTab === 'discover' && uiState.activeDiscoverSubView === 'oracle') {
    uiHooks.renderOracleView?.();
  }
  await dispatchFeixunSync();
  checkAndEnqueueSummaries();
}

export function stopSummaryQueueTasks() {
  const inFlight = sharedQueue.inFlightGenIds instanceof Set ? Array.from(sharedQueue.inFlightGenIds) : [];
  const sumIds = inFlight.filter((id) => String(id).startsWith('fx_sum_'));
  sharedQueue.summaryQueue = [];
  sharedQueue.isSummaryRunning = false;
  if (sumIds.length > 0) abortFeixunGeneration(sumIds, { allowStopAllFallback: false });
  uiHooks.updateGlobalBannerUI();
  notify('info', '已停止后台记忆归档任务。');
}

export async function startQueueProcessor() {
  if (sharedQueue.isQueueRunning) return;
  sharedQueue.isQueueRunning = true;
  if (uiState.floatingBall) uiState.floatingBall.find('.fx-ball-inner').addClass('fx-generating');
  const producedCharsInRun = new Set();

  try {
    while (sharedQueue.generationQueue.length > 0 && sharedQueue.isQueueRunning) {
      const currentTask = sharedQueue.generationQueue[0];
      if (!currentTask) {
        sharedQueue.generationQueue.shift();
        syncSharedQueueLength();
        continue;
      }
      if (currentTask._cancelled) {
        sharedQueue.generationQueue.shift();
        syncSharedQueueLength();
        uiHooks.updateGlobalBannerUI();
        continue;
      }

      // 若未启用独立自定义 API 且主聊天正在生成，礼让等待主聊天完成，避免抢占主 API
      const customApi = getFxGlobalConfig().fx_custom_api;
      const usingSharedMainApi = !(customApi && customApi.enabled && customApi.apiurl);
      if (currentTask.type !== 'redpacket_claim' && usingSharedMainApi && sharedQueue.isMainGenerating) {
        sharedQueue.currentTaskDesc = '等待正文回复完成...';
        uiHooks.updateGlobalBannerUI();
        const waitStart = Date.now();
        while (
          sharedQueue.isMainGenerating &&
          sharedQueue.isQueueRunning &&
          !currentTask._cancelled &&
          Date.now() - waitStart < 60000
        ) {
          await new Promise((r) => setTimeout(r, 300));
        }
        if (!sharedQueue.isQueueRunning) break;
        if (currentTask._cancelled) {
          const curIdx = sharedQueue.generationQueue.indexOf(currentTask);
          if (curIdx !== -1) sharedQueue.generationQueue.splice(curIdx, 1);
          syncSharedQueueLength();
          uiHooks.updateGlobalBannerUI();
          continue;
        }
      }

      sharedQueue.activeTaskId = currentTask.taskId;
    if (currentTask.type === 'group') {
      sharedQueue.currentTaskDesc = `群聊: ${getDisplayName(currentTask.payload.currentSpeaker)} 正在输入...`;
    } else if (currentTask.type === 'private' || currentTask.type === 'proactive') {
      sharedQueue.currentTaskDesc = `${currentTask.payload.displayName || getDisplayName(currentTask.charKey)} 正在输入...`;
    } else if (currentTask.type === 'poke') {
      sharedQueue.currentTaskDesc = `${getDisplayName(currentTask.payload.targetName)} 正在输入...`;
    } else if (currentTask.type === 'moments') {
      const rf = currentTask.payload?.regionFilter;
      sharedQueue.currentTaskDesc =
        currentTask.payload?.mode === 'react'
          ? '正在等待好友回应...'
          : rf && rf !== 'random'
            ? `正在刷新「${rf}」动态...`
            : '正在刷新好友动态...';
    } else if (currentTask.type === 'forum') {
      const ff = currentTask.payload?.forumFilter;
      const chName = ff && ff !== 'all' ? FORUM_CHANNEL_MAP[ff]?.name || '' : '';
      sharedQueue.currentTaskDesc =
        currentTask.payload?.mode === 'feed'
          ? chName
            ? `正在刷新${chName}...`
            : '正在刷新索拉论坛...'
          : '正在等待网友回复...';
    } else if (currentTask.type === 'availability') {
      const gName = getFeixunGroups()?.[currentTask.payload?.groupId]?.name || '群聊';
      sharedQueue.currentTaskDesc = `正在核验「${gName}」成员状态...`;
    } else if (currentTask.type === 'redpacket_claim') {
      const gName = getFeixunGroups()?.[currentTask.payload?.groupId]?.name || '群聊';
      sharedQueue.currentTaskDesc = `群聊「${gName}」红包领取中...`;
    } else if (currentTask.type === 'bounty') {
      sharedQueue.currentTaskDesc = '正在刷新地区委托...';
    } else if (currentTask.type === 'oracle') {
      const m = currentTask.payload?.mode;
      sharedQueue.currentTaskDesc =
        m === 'diagnose' ? '故事神「鱼」正在核查变量...' : m === 'check_plot' ? '故事神「鱼」正在检查剧情...' : '故事神「鱼」正在思考...';
    }
    const isNonChatTask =
      currentTask.type === 'moments' ||
      currentTask.type === 'forum' ||
      currentTask.type === 'availability' ||
      currentTask.type === 'redpacket_claim' ||
      currentTask.type === 'bounty' ||
      currentTask.type === 'oracle';
    uiHooks.updateGlobalBannerUI();
    if (!isNonChatTask) {
      uiHooks.syncTypingBubbleUI(currentTask.charKey, true);
      if (!uiState.currentChatChar && uiState.activeRootTab === 'feixun') uiHooks.buildContactList();
    }

    if (!isNonChatTask && producedCharsInRun.has(currentTask.charKey)) {
      await fxRunInlineSummariesIfNeeded(currentTask.charKey, currentTask.payload?.batchIds);
      if (!sharedQueue.isQueueRunning) break;
    }

    if (!currentTask._cancelled && !isNonChatTask && sharedQueue.maskedCharKey !== currentTask.charKey) {
      sharedQueue.maskedCharKey = currentTask.charKey;
      await dispatchFeixunSync();
    }

    try {
      if (currentTask._cancelled) {
        // 已被当前频道发红包等事件定点废除，跳过执行
      } else if (currentTask.type === 'private') await processPrivateTask(currentTask);
      else if (currentTask.type === 'group') await processGroupTask(currentTask);
      else if (currentTask.type === 'poke') await processPokeTask(currentTask);
      else if (currentTask.type === 'proactive') await processProactiveTask(currentTask);
      else if (currentTask.type === 'moments') await processMomentsTask(currentTask);
      else if (currentTask.type === 'forum') await processForumTask(currentTask);
      else if (currentTask.type === 'availability') await processAvailabilityTask(currentTask);
      else if (currentTask.type === 'redpacket_claim') await processRedPacketClaimTask(currentTask);
      else if (currentTask.type === 'bounty') await processBountyTask(currentTask);
      else if (currentTask.type === 'oracle') await processOracleTask(currentTask);
    } catch (e) {
      console.error('[终端] 队列任务执行异常', e);
    } finally {
      if (typeof currentTask.onTaskRelease === 'function') {
        try {
          await currentTask.onTaskRelease();
        } catch {
          // ignore
        }
      }
    }

    if (!sharedQueue.isQueueRunning) {
      sharedQueue.maskedCharKey = null;
      await dispatchFeixunSync();
      break;
    }

    if (currentTask._cancelled) {
      const curIdx = sharedQueue.generationQueue.indexOf(currentTask);
      if (curIdx !== -1) sharedQueue.generationQueue.splice(curIdx, 1);
      syncSharedQueueLength();
      uiHooks.updateGlobalBannerUI();
      const nextTask = sharedQueue.generationQueue[0];
      if (
        sharedQueue.maskedCharKey === currentTask.charKey &&
        (!nextTask || nextTask.charKey !== currentTask.charKey)
      ) {
        sharedQueue.maskedCharKey = null;
        await dispatchFeixunSync();
      }
      continue;
    }

    if (sharedQueue.activeTaskId === currentTask.taskId) {
      if (!isNonChatTask) producedCharsInRun.add(currentTask.charKey);
      sharedQueue.generationQueue.shift();
      syncSharedQueueLength();
      uiHooks.updateGlobalBannerUI();

      if (currentTask.type === 'bounty') {
        uiHooks.renderBountyView?.();
      } else if (currentTask.type === 'oracle') {
        uiHooks.renderOracleView?.();
      } else if (!isNonChatTask) {
        const produced =
          typeof currentTask._producedCount === 'number' ? currentTask._producedCount : 1;
        if (produced > 0 && uiState.currentChatChar !== currentTask.charKey) {
          const unreads = getUnreadCounts();
          unreads[currentTask.charKey] = (unreads[currentTask.charKey] || 0) + produced;
          await saveUnreadCounts(unreads);
          uiHooks.updateFloatingBallBadge();
          if (!uiState.currentChatChar) uiHooks.buildContactList();
          const lastArr = getFeixunLogs()[currentTask.charKey] || [];
          const lastMsg = lastArr[lastArr.length - 1];
          const preview = lastMsg ? String(lastMsg.content || '').replace(/\[表情[：:]\s*([^\]]+)\]/g, '[$1]').replace(/\s+/g, ' ').trim() : '收到新回复';
          uiHooks.showBallNotify?.({
            kind: 'message',
            title: getDisplayName(currentTask.charKey),
            body: preview || '收到新消息',
            targetType: 'chat',
            targetKey: currentTask.charKey,
          });
        } else if (uiState.currentChatChar === currentTask.charKey) {
          uiHooks.renderChatMessages(uiState.currentChatChar, true);
        }

        const nextTask = sharedQueue.generationQueue[0];
        if (!nextTask || nextTask.charKey !== currentTask.charKey) {
          sharedQueue.maskedCharKey = null;
          await dispatchFeixunSync();
        }
      }
    } else {
      sharedQueue.maskedCharKey = null;
      await dispatchFeixunSync();
      break;
    }
    }
  } finally {
    sharedQueue.isQueueRunning = false;
    sharedQueue.activeTaskId = null;
    if (sharedQueue.maskedCharKey !== null) {
      sharedQueue.maskedCharKey = null;
      await dispatchFeixunSync().catch(() => {});
    }
    sharedQueue.currentTaskDesc = '';
    if (uiState.floatingBall) uiState.floatingBall.find('.fx-ball-inner').removeClass('fx-generating');
    uiHooks.updateGlobalBannerUI();
    if (!uiState.currentChatChar && uiState.activeRootTab === 'feixun') uiHooks.buildContactList();
    else if (uiState.activeRootTab === 'discover' && uiState.activeDiscoverSubView === 'bounty') uiHooks.renderBountyView?.();
    checkAndEnqueueSummaries();
  }
}
