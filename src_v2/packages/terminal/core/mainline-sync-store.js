/**
 * @file mainline-sync-store.js
 * @description 正文联动数据同步层：消息入库、双向幂等对账与联动导出汇总
 */

import { cloneJsonSafe } from '../../../shared/utils/common.js';
import { generateUUID, getNextMsgId, apiGetChatMessages, apiGetLastMessageId, apiInsertOrAssignVariables, resolveApiFn } from './host-env.js';
import { sharedQueue, uiState, uiHooks, withStoreLock, isWatchingChat } from './state.js';
import {
  getFxGlobalConfig, getFeixunLogs, saveFeixunLogs, getFeixunGroups, saveFeixunGroups,
  getUnreadCounts, saveUnreadCounts,
} from './storage-config.js';
import { getCurrentGameTime, getDisplayName, fxWashEmojiTags } from './time-quote.js';
import { dispatchFeixunSync } from './worldbook-sync.js';
import { createIncomingTransfer } from './transfer-engine.js';
import { handleMainlineBountyDones, reconcileReadyBounties } from './bounty-engine.js';
import { extractFloorStatData, parseMainlineGroups, parseMainlineProtocols } from './mainline-parser.js';
import { ensureMvuContactTrue } from './proactive-candidates.js';
import { enqueueForumSeeds, reconcileForumSeeds } from './forum-mutations.js';
import { captureMainlineChatScope, assertMainlineChatScope, isMainlineChatScopeCurrent } from './mainline-chat-scope.js';
import {
  syncMainlineWorldbookToggle, ensureMainlineCharsUnlocked, applyMainlineGroups, readMainlineContextForPrompt,
} from './mainline-sync-helpers.js';

export {
  syncMainlineWorldbookToggle, ensureMainlineCharsUnlocked, applyMainlineGroups, readMainlineContextForPrompt,
};

export async function importMainlineMessages(messages, { silentUnread = false } = {}) {
  const scope = captureMainlineChatScope();
  if (!Array.isArray(messages) || messages.length === 0) return { importedCount: 0, incomingCount: 0 };
  if (!resolveApiFn('insertOrAssignVariables')) throw new Error('飞讯消息保存接口尚未就绪');
  const charsToUnlock = [];
  messages.filter((m) => m.threadKey && m.direction !== 'third_party').forEach((m) => {
    if (m.fromChar) charsToUnlock.push(m.fromChar);
    if (m.toChar) charsToUnlock.push(m.toChar);
  });
  await ensureMainlineCharsUnlocked(charsToUnlock, scope);
  assertMainlineChatScope(scope);

  let importedCount = 0;
  let incomingCount = 0;
  const unreadDelta = {};

  await withStoreLock(async () => {
    assertMainlineChatScope(scope);
    const logs = getFeixunLogs();
    const allLogs = typeof structuredClone === 'function' ? structuredClone(logs) : cloneJsonSafe(logs);
    for (const m of messages) {
      if (!m.threadKey || m.direction === 'third_party') continue;
      if (!allLogs[m.threadKey]) allLogs[m.threadKey] = [];
      const arr = allLogs[m.threadKey];
      if (arr.some((x) => x && x.sourceHash === m.hash)) continue;

      arr.push({
        msgId: getNextMsgId(arr), globalMsgId: generateUUID(), timestamp: Date.now(),
        gameTime: m.gameTime || getCurrentGameTime(), isUser: Boolean(m.isUser), senderName: m.senderName,
        content: m.content, type: 'text', isInjected: true, injectedFloorId: m.floorId,
        source: 'main', sourceFloor: m.floorId, sourceHash: m.hash, sourceSeq: m.seq,
      });
      importedCount++;
      if (!m.isUser && !silentUnread) {
        incomingCount++;
        if (!isWatchingChat(m.threadKey)) unreadDelta[m.threadKey] = (unreadDelta[m.threadKey] || 0) + 1;
      }
    }
    if (importedCount > 0) {
      const unreads = { ...getUnreadCounts() };
      for (const [key, count] of Object.entries(unreadDelta)) unreads[key] = (Number(unreads[key]) || 0) + count;
      await apiInsertOrAssignVariables({ feixun_logs: allLogs, fx_unread: unreads }, { type: 'chat' });
    }
  });
  assertMainlineChatScope(scope);

  if (Object.keys(unreadDelta).length > 0) {
    assertMainlineChatScope(scope);
    uiHooks.updateFloatingBallBadge();
    const latestIn = [...messages].reverse().find((m) => !m.isUser && unreadDelta[m.threadKey]);
    if (latestIn) {
      uiHooks.showBallNotify?.({
        kind: 'message',
        title: getDisplayName(latestIn.threadKey),
        body: fxWashEmojiTags(latestIn.content || '').slice(0, 40) || '收到新消息',
        targetType: 'chat',
        targetKey: latestIn.threadKey,
      });
    }
  }
  if (importedCount > 0) {
    const injectMode = getFxGlobalConfig().inject_mode;
    if (injectMode === 'worldbook' || injectMode === 'both') {
      dispatchFeixunSync().catch(() => {});
    }
    if (uiHooks.isPanelVisible?.()) {
      if (uiState.currentChatChar) uiHooks.renderChatMessages(uiState.currentChatChar, true);
      else uiHooks.buildContactList();
    } else {
      uiHooks.markTabsDirty?.('feixun');
    }
  }
  await ensureMvuContactTrue(charsToUnlock, { isCurrent: () => isMainlineChatScopeCurrent(scope) });
  assertMainlineChatScope(scope);
  return { importedCount, incomingCount };
}

export async function reconcileMainlineWindow(windowSize = 14, options = {}) {
  if (sharedQueue.isMainGenerating) return;
  const excludeEnsureFloorId = options?.excludeEnsureFloorId ?? null;
  const lastId = apiGetLastMessageId();
  if (lastId < 0) return;

  const scanStart = Math.max(1, lastId - windowSize);
  const allOpts = { role: 'all', hide_state: 'all', include_swipes: false };
  const recentMsgs = lastId >= 1 ? apiGetChatMessages(`${scanStart}-${lastId}`, allOpts) || [] : [];

  const validMsgHashes = new Map();
  const validGroupHashes = new Map();
  const validSeedHashes = new Map();
  const validBountyDoneIds = new Map();
  const validMessagesToEnsure = [];
  const validTransfersToEnsure = [];
  const validBountyDonesByFloor = new Map();
  const validSeedsToEnsure = [];

  for (const m of recentMsgs) {
    if (!m || typeof m.message_id !== 'number') continue;
    if (m.role !== 'assistant') {
      validMsgHashes.set(m.message_id, new Set());
      validGroupHashes.set(m.message_id, new Set());
      validSeedHashes.set(m.message_id, new Set());
      validBountyDoneIds.set(m.message_id, new Set());
      continue;
    }
    const statData = extractFloorStatData(m);
    const floorTime = statData?.['世界']?.['当前时间'] || statData?.['当前时间'] || '';
    const rawGroups = parseMainlineGroups(m.message || '', { floorId: m.message_id, statData });
    if (rawGroups.length > 0) await applyMainlineGroups(rawGroups, floorTime);

    const parsed = parseMainlineProtocols(m.message || '', {
      floorId: m.message_id, statData, anchorTimeStr: floorTime,
    });
    validMsgHashes.set(
      m.message_id,
      new Set([
        ...parsed.messages.map((x) => x.hash),
        ...(parsed.transfers || []).map((x) => x.hash),
      ])
    );
    validGroupHashes.set(m.message_id, new Set(parsed.groups.map((x) => x.hash)));
    validSeedHashes.set(m.message_id, new Set((parsed.forumSeeds || []).map((x) => x.hash)));
    validBountyDoneIds.set(m.message_id, new Set((parsed.bountyDones || []).map((x) => x.bountyId)));
    if (m.message_id !== excludeEnsureFloorId) {
      parsed.messages.forEach((x) => validMessagesToEnsure.push(x));
      (parsed.transfers || []).forEach((x) => validTransfersToEnsure.push(x));
      if (parsed.bountyDones && parsed.bountyDones.length > 0) {
        validBountyDonesByFloor.set(m.message_id, parsed.bountyDones);
      }
      (parsed.forumSeeds || []).forEach((x) => validSeedsToEnsure.push(x));
    }
  }

  let logsChanged = false;
  let unreadChanged = false;
  const removedUnreadByThread = {};

  await withStoreLock(async () => {
    const allLogs = getFeixunLogs();
    for (const key of Object.keys(allLogs)) {
      const arr = allLogs[key];
      if (!Array.isArray(arr) || arr.length === 0) continue;
      const filtered = arr.filter((item) => {
        if (!item || item.source !== 'main' || typeof item.sourceFloor !== 'number') return true;
        if (item.type === 'transfer' && item.transfer && item.transfer.status !== 'pending') return true;
        const hashKey = item.sourceHash || item.mainlineHash || '';
        const gone = item.sourceFloor > lastId ||
          (item.sourceFloor >= scanStart && !validMsgHashes.get(item.sourceFloor)?.has(hashKey));
        if (gone) {
          if (!item.isUser) removedUnreadByThread[key] = (removedUnreadByThread[key] || 0) + 1;
          return false;
        }
        return true;
      });
      if (filtered.length !== arr.length) { allLogs[key] = filtered; logsChanged = true; }
    }

    const allGroups = getFeixunGroups();
    let groupsChanged = false;
    for (const [gid, g] of Object.entries(allGroups)) {
      if (!g || !g.createdByMainline || typeof g.sourceFloor !== 'number') continue;
      const invalid = g.sourceFloor > lastId ||
        (g.sourceFloor >= scanStart && !validGroupHashes.get(g.sourceFloor)?.has(g.sourceHash));
      if (!invalid) continue;
      const hasManual = (allLogs[gid] || []).some((m) => m && m.source !== 'main' && m.source !== 'main_group');
      if (!hasManual) { delete allGroups[gid]; delete allLogs[gid]; groupsChanged = true; logsChanged = true; }
    }
    if (groupsChanged) await saveFeixunGroups(allGroups);
    if (logsChanged) await saveFeixunLogs(allLogs);
  });

  if (Object.keys(removedUnreadByThread).length > 0) {
    const unreads = getUnreadCounts();
    for (const [k, dec] of Object.entries(removedUnreadByThread)) {
      if (unreads[k]) { unreads[k] = Math.max(0, unreads[k] - dec); unreadChanged = true; }
    }
    if (unreadChanged) await saveUnreadCounts(unreads);
  }

  // 双向幂等补齐：Swipe/编辑切回带 <fx_msg> / <fx_transfer> / <fx_bounty_done> / <fx_forum_seed> 的楼层时自动对账与补录
  if (validMessagesToEnsure.length > 0) {
    await importMainlineMessages(validMessagesToEnsure, { silentUnread: true });
  }
  if (validTransfersToEnsure.length > 0) {
    await ensureMainlineCharsUnlocked(validTransfersToEnsure.map((t) => t.charKey));
    for (const tx of validTransfersToEnsure) {
      await createIncomingTransfer(tx.charKey, tx.amount, tx.note, {
        source: 'main',
        floorId: tx.floorId,
        gameTime: tx.gameTime,
        mainlineHash: tx.hash,
      });
    }
  }
  await reconcileForumSeeds(validSeedHashes, scanStart, lastId);
  if (validSeedsToEnsure.length > 0) {
    await enqueueForumSeeds(validSeedsToEnsure);
  }

  if (uiHooks.isPanelVisible?.()) uiHooks.renderCheckpointsMonitor();
  else uiHooks.markTabsDirty?.('checkpoints');
  await reconcileReadyBounties(validBountyDoneIds, scanStart, lastId);
  for (const [fId, doneList] of validBountyDonesByFloor.entries()) {
    await handleMainlineBountyDones(doneList, fId);
  }
  if (logsChanged || unreadChanged) {
    const injectMode = getFxGlobalConfig().inject_mode;
    if (injectMode === 'worldbook' || injectMode === 'both') dispatchFeixunSync().catch(() => {});
    uiHooks.updateFloatingBallBadge();
    if (uiHooks.isPanelVisible?.()) {
      if (uiState.currentChatChar) uiHooks.renderChatMessages(uiState.currentChatChar, false);
      else uiHooks.buildContactList();
    } else {
      uiHooks.markTabsDirty?.('feixun');
    }
  }
}

/** 强解只补通讯消息，不重放转账、约定、论坛种子或 AI 任务。 */
export async function backfillMainlineMessages(windowSize = 14) {
  const scope = captureMainlineChatScope();
  if (getFxGlobalConfig().mainline_linkage?.enabled === false) return false;
  if (sharedQueue.isMainGenerating) {
    sharedQueue.pendingMainlineBackfill = true;
    return false;
  }
  const lastId = apiGetLastMessageId();
  if (lastId < 1) return true;
  const floors = apiGetChatMessages(`${Math.max(1, lastId - windowSize)}-${lastId}`, {
    role: 'all', hide_state: 'all', include_swipes: false,
  }) || [];
  for (const floor of floors) {
    assertMainlineChatScope(scope);
    if (floor.role !== 'assistant') continue;
    const statData = extractFloorStatData(floor);
    const parsed = parseMainlineProtocols(floor.message || '', { floorId: floor.message_id, statData });
    await importMainlineMessages(parsed.messages, { silentUnread: true });
  }
  assertMainlineChatScope(scope);
  sharedQueue.pendingMainlineBackfill = false;
  return true;
}
