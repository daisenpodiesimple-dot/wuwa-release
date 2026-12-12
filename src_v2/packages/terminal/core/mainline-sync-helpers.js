/**
 * @file mainline-sync-helpers.js
 * @description 正文联动世界书开关、联系人解锁、自动建群与正文注入上下文构建辅助
 */

import { FEIXUN_DB, getDefaultAvatarBase64 } from '../data/feixun-db.js';
import {
  notify, generateUUID, getPlayerName, getNextMsgId, resolveApiFn,
  apiGetVariables, apiInsertOrAssignVariables,
} from './host-env.js';
import { uiState, uiHooks, withStoreLock } from './state.js';
import { getFxGlobalConfig, getFeixunLogs, getFeixunGroups, saveFeixunGroups } from './storage-config.js';
import {
  getCurrentGameTime, getCurrentPlotWeight, getRoverStatus, getDisplayName, fxWashEmojiTags,
} from './time-quote.js';
import { generateGroupAvatar } from './group-assets-bridge.js';
import { fxResolveTargetWb } from './worldbook-sync.js';
import { screenGroupAvailability } from './availability-store.js';
import { parsePlotAppointments } from './mainline-time.js';
import { resolveFeixunGroupKey } from './mainline-parser.js';
import { isCharContactUnlocked } from './contact-unlock.js';
import { getMvuRoleEntry, isCustomCharStoryUnlock } from './mvu-role-resolver.js';
import { readMvuSnapshot } from './services/mvu-bridge.js';
import { captureMainlineChatScope, assertMainlineChatScope } from './mainline-chat-scope.js';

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

export async function ensureMainlineCharsUnlocked(charKeys, scope = captureMainlineChatScope()) {
  return withStoreLock(async () => {
    assertMainlineChatScope(scope);
    const mvuStat = readMvuSnapshot().statData || {};
    const initialChat = apiGetVariables({ type: 'chat' }) || {};
    const custom = { ...(initialChat.fx_custom_chars || {}) };
    const created = [];
    for (const key of new Set(charKeys || [])) {
      if (typeof key !== 'string' || !key.trim() || key.length > 120 ||
          ['__proto__', 'constructor', 'prototype'].includes(key) || key.startsWith('group_')) continue;
      if (!key || Object.hasOwn(FEIXUN_DB.characters, key)) continue;
      const role = getMvuRoleEntry(mvuStat['角色'], key, mvuStat);
      custom[key] = {
        name: key, gender: ['女', '男'].includes(role?.['性别']) ? role['性别'] : '未知',
        avatar: getDefaultAvatarBase64(), signature: '', plotWeight: 0, autoFromMvu: true,
      };
      created.push(key);
    }
    if (created.length) {
      await apiInsertOrAssignVariables({ fx_custom_chars: custom }, { type: 'chat' });
      assertMainlineChatScope(scope);
      created.forEach((key) => { FEIXUN_DB.characters[key] = custom[key]; });
    }
    const validKeys = Array.from(new Set((charKeys || []).filter((k) => k && Object.hasOwn(FEIXUN_DB.characters, k))));
    if (validKeys.length === 0) return false;
    const roles = mvuStat['角色'] || {};
    const plotW = getCurrentPlotWeight();
    const isRoverPlayer = mvuStat['玩家']?.['是否是漂泊者'] !== false;
    const chatVars = apiGetVariables({ type: 'chat' }) || {};
    const cCustom = chatVars.fx_custom_chars || {};
    const gCustom = apiGetVariables({ type: 'global' })?.fx_custom_chars || {};
    const forced = Array.isArray(chatVars.fx_forced_unlocks) ? chatVars.fx_forced_unlocks.slice() : [];
    let changed = false;

    for (const key of validKeys) {
      const data = FEIXUN_DB.characters[key];
      const contact = getMvuRoleEntry(roles, key, mvuStat)?.['联系方式'];
      const isCustom = Boolean(cCustom[key] || gCustom[key]);
      const customNeedsStory = isCustom && isCustomCharStoryUnlock(key, data);
      const already =
        contact === true ||
        forced.includes(key) ||
        (isCustom && !customNeedsStory) ||
        (!isCustom && contact !== false && isRoverPlayer && data && plotW > (data.plotWeight || 0));
      if (!already) {
        forced.push(key);
        changed = true;
      }
    }
    if (changed) {
      await apiInsertOrAssignVariables({ fx_forced_unlocks: forced }, { type: 'chat' });
      assertMainlineChatScope(scope);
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
    return changed || created.length > 0;
  });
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
        forcedUnlocks: forced, customKeys, allLogs: allLogsSnap, statData: mvuStat,
      })) {
        unlockedSet.add(getDisplayName(key) !== key && !key.startsWith('漂泊者') ? `${key}（${getDisplayName(key)}）` : key);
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
