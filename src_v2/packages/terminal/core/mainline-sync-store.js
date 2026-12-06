/**
 * @file mainline-sync-store.js
 * @description 正文联动数据同步层：苏醒后联系方式解锁、自动建群、<fx_msg> 双向幂等对账与世界书动态上下文
 */

import { FEIXUN_DB, getDefaultAvatarBase64 } from '../data/feixun-db.js';
import {
  notify, generateUUID, getPlayerName, getNextMsgId, resolveApiFn,
  apiGetVariables, apiInsertOrAssignVariables, apiGetChatMessages, apiGetLastMessageId,
} from './host-env.js';
import { sharedQueue, uiState, uiHooks, withStoreLock, isWatchingChat } from './state.js';
import {
  getFxGlobalConfig, getFeixunLogs, saveFeixunLogs, getFeixunGroups, saveFeixunGroups,
  getUnreadCounts, saveUnreadCounts,
} from './storage-config.js';
import {
  getCurrentGameTime, getCurrentPlotWeight, getRoverStatus, getDisplayName, fxWashEmojiTags,
} from './time-quote.js';
import { generateGroupAvatar } from './group-assets-bridge.js';
import { fxResolveTargetWb, dispatchFeixunSync } from './worldbook-sync.js';
import { screenGroupAvailability } from './availability-store.js';
import { createIncomingTransfer } from './transfer-engine.js';
import { handleMainlineBountyDones, reconcileReadyBounties } from './bounty-engine.js';
import { parsePlotAppointments } from './mainline-time.js';
import {
  extractFloorStatData, parseMainlineGroups, parseMainlineProtocols, resolveFeixunGroupKey,
} from './mainline-parser.js';
import { ensureMvuContactTrue } from './proactive-candidates.js';
import { isCharContactUnlocked } from './contact-unlock.js';
import { enqueueForumSeeds, reconcileForumSeeds } from './forum-mutations.js';

export async function syncMainlineWorldbookToggle(enabled) {
  try {
    const targetWb = fxResolveTargetWb();
    const updateWb = resolveApiFn('updateWorldbookWith');
    if (!targetWb || !updateWb) return;
    await updateWb(targetWb, (worldbook) => {
      for (const entry of worldbook) {
        if (entry && typeof entry.name === 'string' && entry.name.includes('飞讯正文联动')) {
          entry.enabled = Boolean(enabled);
        }
      }
      return worldbook;
    });
  } catch { /* ignore */ }
}

export async function ensureMainlineCharsUnlocked(charKeys) {
  const validKeys = Array.from(new Set((charKeys || []).filter((k) => k && FEIXUN_DB.characters[k])));
  if (validKeys.length === 0) return false;
  const mvuStat = apiGetVariables({ type: 'message', message_id: -1 })?.stat_data || {};
  const roles = mvuStat['角色'] || {};
  const plotW = getCurrentPlotWeight();
  const isRoverPlayer = mvuStat['玩家']?.['是否是漂泊者'] !== false;
  const chatVars = apiGetVariables({ type: 'chat' }) || {};
  const forced = Array.isArray(chatVars.fx_forced_unlocks) ? chatVars.fx_forced_unlocks.slice() : [];
  let changed = false;

  for (const key of validKeys) {
    const data = FEIXUN_DB.characters[key];
    const contact = roles[key]?.['联系方式'];
    const already =
      contact === true ||
      forced.includes(key) ||
      (contact !== false && isRoverPlayer && data && plotW > (data.plotWeight || 0));
    if (!already) {
      forced.push(key);
      changed = true;
    }
  }
  if (changed) {
    await apiInsertOrAssignVariables({ fx_forced_unlocks: forced }, { type: 'chat' });
    if (!uiState.currentChatChar) uiHooks.buildContactList();
    const newest = validKeys[validKeys.length - 1];
    if (newest) {
      uiHooks.showBallNotify?.({
        kind: 'contact',
        title: '新增联系人',
        body: `已添加「${getDisplayName(newest)}」到飞讯`,
        targetType: 'chat',
        targetKey: newest,
      });
    }
  }
  return changed;
}

export async function applyMainlineGroups(groupItems, gameTime) {
  if (!Array.isArray(groupItems) || groupItems.length === 0) return [];
  const playerName = getPlayerName();
  const touchedGroupIds = [];

  for (const gSpec of groupItems) {
    await ensureMainlineCharsUnlocked(gSpec.members);
    const existing = resolveFeixunGroupKey(gSpec.name);
    if (existing) {
      const { groupId, group } = existing;
      const missing = gSpec.members.filter((m) => m !== playerName && !(group.members || []).includes(m));
      if (missing.length > 0) {
        await withStoreLock(async () => {
          const allGroups = getFeixunGroups();
          const allLogs = getFeixunLogs();
          const curG = allGroups[groupId];
          if (!curG) return;
          missing.forEach((m) => { if (!curG.members.includes(m)) curG.members.push(m); });
          if (!allLogs[groupId]) allLogs[groupId] = [];
          allLogs[groupId].push({
            msgId: getNextMsgId(allLogs[groupId]), globalMsgId: generateUUID(), timestamp: Date.now(),
            gameTime: gameTime || getCurrentGameTime(), isUser: false, senderName: '系统',
            content: `${missing.map((m) => getDisplayName(m)).join('、')} 加入了群聊。`,
            type: 'poke', isInjected: true, injectedFloorId: gSpec.floorId, source: 'main_group', sourceFloor: gSpec.floorId,
          });
          await apiInsertOrAssignVariables({ fx_groups: allGroups, feixun_logs: allLogs }, { type: 'chat' });
        });
        screenGroupAvailability(groupId, { silent: true, reason: '群聊拉入新成员状态筛查' }).catch(() => {});
        notify('info', `新成员已加入群聊「${gSpec.name}」`);
      }
      touchedGroupIds.push(groupId);
      continue;
    }

    const fullMembers = [playerName, ...gSpec.members.filter((m) => m !== playerName)];
    const groupId = `group_fx_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const groupData = {
      groupId, name: gSpec.name, avatar: getDefaultAvatarBase64(), members: fullMembers,
      createdAt: Date.now(), createdByMainline: true, sourceFloor: gSpec.floorId, sourceHash: gSpec.hash,
    };

    await withStoreLock(async () => {
      const allGroups = getFeixunGroups();
      const allLogs = getFeixunLogs();
      allGroups[groupId] = groupData;
      if (!allLogs[groupId]) allLogs[groupId] = [];
      allLogs[groupId].push({
        msgId: 'No.001', globalMsgId: generateUUID(), timestamp: Date.now(),
        gameTime: gameTime || getCurrentGameTime(), isUser: false, senderName: '系统',
        content: `你加入了群聊「${gSpec.name}」（成员：${fullMembers.map((m) => getDisplayName(m)).join('、')}）。`,
        type: 'poke', isInjected: true, injectedFloorId: gSpec.floorId, source: 'main_group', sourceFloor: gSpec.floorId,
      });
      await apiInsertOrAssignVariables({ fx_groups: allGroups, feixun_logs: allLogs }, { type: 'chat' });
    });

    touchedGroupIds.push(groupId);
    notify('info', `已加入群聊：${gSpec.name}`);
    if (!uiState.currentChatChar) uiHooks.buildContactList();
    screenGroupAvailability(groupId).catch(() => {});

    generateGroupAvatar(fullMembers).then(async (avatarBase64) => {
      if (!avatarBase64 || avatarBase64 === groupData.avatar) return;
      await withStoreLock(async () => {
        const fresh = getFeixunGroups();
        if (fresh[groupId]) { fresh[groupId].avatar = avatarBase64; await saveFeixunGroups(fresh); }
      });
      if (!uiState.currentChatChar) uiHooks.buildContactList();
    }).catch(() => {});
  }
  return touchedGroupIds;
}

export async function importMainlineMessages(messages, { silentUnread = false } = {}) {
  if (!Array.isArray(messages) || messages.length === 0) return { importedCount: 0, incomingCount: 0 };
  const charsToUnlock = [];
  messages.forEach((m) => { if (m.fromChar) charsToUnlock.push(m.fromChar); if (m.toChar) charsToUnlock.push(m.toChar); });
  await ensureMainlineCharsUnlocked(charsToUnlock);
  ensureMvuContactTrue(charsToUnlock).catch(() => {});

  let importedCount = 0;
  let incomingCount = 0;
  const unreadDelta = {};

  await withStoreLock(async () => {
    const allLogs = getFeixunLogs();
    for (const m of messages) {
      if (!m.threadKey || m.direction === 'third_party') continue;
      if (!allLogs[m.threadKey]) allLogs[m.threadKey] = [];
      const arr = allLogs[m.threadKey];
      if (arr.some((x) => x && x.sourceHash === m.hash)) continue;

      const normBody = fxWashEmojiTags(m.content).trim();
      const isEcho = arr.slice(-15).some(
        (x) => x && x.type !== 'poke' && Boolean(x.isUser) === Boolean(m.isUser) &&
          String(x.senderName || '') === String(m.senderName || '') && fxWashEmojiTags(x.content).trim() === normBody
      );
      if (isEcho) continue;

      arr.push({
        msgId: getNextMsgId(arr), globalMsgId: generateUUID(), timestamp: Date.now(),
        gameTime: m.gameTime || getCurrentGameTime(), isUser: Boolean(m.isUser), senderName: m.senderName,
        content: m.content, type: 'text', isInjected: true, injectedFloorId: m.floorId,
        source: 'main', sourceFloor: m.floorId, sourceHash: m.hash,
      });
      importedCount++;
      if (!m.isUser && !silentUnread) {
        incomingCount++;
        if (!isWatchingChat(m.threadKey)) unreadDelta[m.threadKey] = (unreadDelta[m.threadKey] || 0) + 1;
      }
    }
    if (importedCount > 0) await saveFeixunLogs(allLogs);
  });

  if (Object.keys(unreadDelta).length > 0) {
    const unreads = getUnreadCounts();
    for (const [k, add] of Object.entries(unreadDelta)) unreads[k] = (unreads[k] || 0) + add;
    await saveUnreadCounts(unreads);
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
    if (uiState.currentChatChar) uiHooks.renderChatMessages(uiState.currentChatChar, true);
    else uiHooks.buildContactList();
  }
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

  uiHooks.renderCheckpointsMonitor();
  await reconcileReadyBounties(validBountyDoneIds, scanStart, lastId);
  for (const [fId, doneList] of validBountyDonesByFloor.entries()) {
    await handleMainlineBountyDones(doneList, fId);
  }
  if (logsChanged || unreadChanged) {
    const injectMode = getFxGlobalConfig().inject_mode;
    if (injectMode === 'worldbook' || injectMode === 'both') dispatchFeixunSync().catch(() => {});
    uiHooks.updateFloatingBallBadge();
    if (uiState.currentChatChar) uiHooks.renderChatMessages(uiState.currentChatChar, false);
    else uiHooks.buildContactList();
  }
}

export function readMainlineContextForPrompt() {
  try {
    const cfg = getFxGlobalConfig();
    if (cfg.mainline_linkage?.enabled === false) return '';
    const mvuStat = apiGetVariables({ type: 'message', message_id: -1 })?.stat_data || {};
    const roles = mvuStat['角色'] || {};
    const isRoverPlayer = mvuStat['玩家']?.['是否是漂泊者'] !== false;
    const plotW = getCurrentPlotWeight();
    const chatVars = apiGetVariables({ type: 'chat' }) || {};
    const forced = Array.isArray(chatVars.fx_forced_unlocks) ? chatVars.fx_forced_unlocks : [];
    const roverStatus = getRoverStatus();
    const unlockedSet = new Set();

    const cCustom = chatVars.fx_custom_chars || {};
    const gCustom = apiGetVariables({ type: 'global' })?.fx_custom_chars || {};
    const customKeys = Object.keys({ ...gCustom, ...cCustom });
    const allLogsSnap = getFeixunLogs() || {};

    Object.entries(FEIXUN_DB.characters).forEach(([key, data]) => {
      if (key === '漂泊者（男）' || key === '漂泊者（女）') {
        if (!roverStatus?.['是否存在']) return;
        if ((roverStatus['性别'] === '男' && key !== '漂泊者（男）') ||
            (roverStatus['性别'] === '女' && key !== '漂泊者（女）')) return;
      }
      if (isCharContactUnlocked(key, {
        data, mvuRoles: roles, isRoverPlayer, plotWeight: plotW,
        forcedUnlocks: forced, customKeys, allLogs: allLogsSnap,
      })) {
        unlockedSet.add(key);
      }
    });

    const unlockedNames = Array.from(unlockedSet);
    const lines = [`已解锁飞讯联系人：${unlockedNames.length ? unlockedNames.join('、') : '暂无'}`];

    const groups = Object.values(getFeixunGroups() || {}).filter((g) => g && g.name);
    if (groups.length > 0) {
      lines.push(`现有飞讯群聊：${groups.map((g) => `${g.name}（成员：${(g.members || []).map((m) => getDisplayName(m)).join('、')}）`).join('；')}`);
    }

    const pendingAppts = parsePlotAppointments(mvuStat).filter((a) => a.status === '待履行');
    if (pendingAppts.length > 0) {
      lines.push('当前待履行约定：');
      pendingAppts.forEach((a) => lines.push(`- ${a.targetRaw} | 时间：${a.dueTimeStr || '待定'} | ${a.detail}`));
    }

    if (cfg.inject_mode !== 'worldbook') {
      const allLogs = getFeixunLogs();
      const pendingBg = [];
      Object.keys(allLogs).forEach((k) => {
        (allLogs[k] || []).slice(-6).forEach((m) => {
          if (m && !m.isInjected && m.source !== 'main' && m.type !== 'poke' && m.type !== 'proactive_error') {
            const ch = k.startsWith('group_') ? `[群:${getDisplayName(k)}]` : `[私聊:${getDisplayName(k)}]`;
            pendingBg.push({
              ts: Number(m.timestamp) || 0,
              line: `- ${ch} [${m.gameTime || ''}] ${getDisplayName(m.senderName)}: ${fxWashEmojiTags(m.content)}`,
            });
          }
        });
      });
      if (pendingBg.length > 0) {
        pendingBg.sort((a, b) => a.ts - b.ts);
        lines.push(
          '近期尚未同步入楼层的飞讯新消息（私聊仅收发双方知情，群聊仅群成员知情）：',
          ...pendingBg.slice(-6).map((x) => x.line)
        );
      }
    }
    return lines.join('\n');
  } catch { return ''; }
}
