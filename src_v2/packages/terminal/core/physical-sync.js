/**
 * @file physical-sync.js
 * @description 物理楼层统合安全注入、批量楼层重写、隐藏切换与脏标记自净引擎
 */

import { notify, getPlayerName, apiGetChatMessages, apiSetChatMessages, apiCreateChatMessages } from './host-env.js';
import { sharedQueue, withStoreLock, uiHooks } from './state.js';
import { getFeixunLogs, saveFeixunLogs, getFeixunGroups, getFxGlobalConfig } from './storage-config.js';
import { fxWashEmojiTags, getDisplayName, fxFormatQuoteForPrompt } from './time-quote.js';
import { extractMentions, generateGroupAvatar, registerTerminalFeixunAssets } from './group-assets-bridge.js';
import { formatRelDeltaText } from './relation-sync.js';
import { formatRedPacketDetailSuffix, isRedPacketClaimNotice } from './redpacket-reaction.js';
import {
  fxIsOwnedFeixunFloor,
  extractFloorRecordsMap,
  mergeRecordsMaps,
  mergeAdjacentFeixunFloors,
  resolveFeixunInjectionTarget,
  findCreatedFeixunFloor,
} from './physical-floor-merge.js';

export {
  extractMentions,
  generateGroupAvatar,
  registerTerminalFeixunAssets,
  fxIsOwnedFeixunFloor,
  resolveFeixunInjectionTarget,
};

const DIRTY_FX_FIELDS = ['is_consolidated', 'fx_owner_floor_id', 'fx_records_map', 'fx_char', 'fx_records'];
const DIRTY_SCAN_WINDOW = 20;
const MAX_SYNC_PASSES = 3;

function stripDirtyFeixunFields(data) {
  const cleanData = { ...(data || {}), is_feixun_record: false };
  DIRTY_FX_FIELDS.forEach((k) => { delete cleanData[k]; });
  return cleanData;
}

export async function cleanDirtyFeixunData(fromSync = false) {
  try {
    if (sharedQueue.maskedCharKey || (!fromSync && sharedQueue.isSyncing)) return;
    const allOpts = { role: 'all', hide_state: 'all', include_swipes: false };
    const lastMsg = apiGetChatMessages(-1, allOpts)?.[0];
    if (!lastMsg || lastMsg.message_id === 0) return;

    const startId = Math.max(1, lastMsg.message_id - DIRTY_SCAN_WINDOW);
    const recentMsgs = apiGetChatMessages(`${startId}-${lastMsg.message_id}`, allOpts) || [];
    const updates = [];

    for (const msg of recentMsgs) {
      if (!msg || msg.message_id === 0 || !msg.data?.is_feixun_record) continue;
      if (msg.role === 'system') continue;

      if (msg.role === 'user') {
        const txt = String(msg.message || '').trim();
        const hasFeixunTag = txt.includes('<feixun_log') || txt.includes('飞讯通讯记录');
        const isEmptyText = txt === '';

        if (hasFeixunTag || isEmptyText) {
          const ownerId = msg.data.fx_owner_floor_id;
          if (typeof ownerId === 'number') {
            if (ownerId === msg.message_id) continue;
            if (msg.message_id < ownerId || hasFeixunTag) {
              const nextData = { ...msg.data, fx_owner_floor_id: msg.message_id };
              msg.data = nextData;
              updates.push({ message_id: msg.message_id, data: nextData });
              continue;
            }
          } else {
            const nextData = { ...msg.data, fx_owner_floor_id: msg.message_id };
            msg.data = nextData;
            updates.push({ message_id: msg.message_id, data: nextData });
            continue;
          }
        }
      }

      const cleanData = stripDirtyFeixunFields(msg.data);
      msg.data = cleanData;
      updates.push({ message_id: msg.message_id, data: cleanData });
    }

    if (updates.length > 0) {
      await apiSetChatMessages(updates, { refresh: 'none' });
    }
  } catch { /* ignore */ }
}

export function formatConsolidatedRecordsText(recordsMap) {
  const userName = getPlayerName();
  const safeAttr = String(userName || '漂泊者').replace(/"/g, String.fromCharCode(38) + 'quot;');
  const privateSections = [];
  const groupSections = [];

  Object.keys(recordsMap || {}).forEach((charKey) => {
    if (sharedQueue.maskedCharKey === charKey) return;
    const records = recordsMap[charKey];
    if (!records || records.length === 0) return;

    const isGroup = charKey.startsWith('group_');
    let header = `[私聊|${getDisplayName(charKey)}]`;
    if (isGroup) {
      const groupInfo = getFeixunGroups()[charKey];
      const gName = groupInfo?.name || '未知群聊';
      const members = Array.isArray(groupInfo?.members) && groupInfo.members.length > 0
        ? `|成员:${groupInfo.members.map((m) => getDisplayName(m)).join(',')}`
        : '';
      header = `[群聊|${gName}${members}]`;
    }

    const liveByGlobalId = new Map();
    (getFeixunLogs()?.[charKey] || []).forEach((m) => { if (m?.globalMsgId) liveByGlobalId.set(m.globalMsgId, m); });

    const lines = [header];
    records.forEach((r) => {
      if (isRedPacketClaimNotice(r)) return;
      const live = (r.globalMsgId && liveByGlobalId.get(r.globalMsgId)) || r;
      const t = live.gameTime || r.gameTime || '未知';
      const body = fxWashEmojiTags(live.content);
      if (r.type === 'poke') {
        lines.push(`[${t}] 系统: ${body}`);
        return;
      }
      const sender = r.isUser ? userName : getDisplayName(r.senderName);
      lines.push(`[${t}] ${sender}${fxFormatQuoteForPrompt(r.replyTo)}: ${body}`);
      if (live.type === 'redpacket' && live.redpacket) {
        const rpDetail = formatRedPacketDetailSuffix(live, charKey);
        if (rpDetail) lines.push(`[${t}] 系统: ${rpDetail}`);
      }
      if (!r.isUser && r.relDelta) {
        const deltaTxt = formatRelDeltaText(r.relDelta);
        if (deltaTxt) lines.push(`[${t}] 系统: 【关系变动已结算】${sender} ${deltaTxt}`);
      }
    });

    if (isGroup) groupSections.push(lines.join('\n'));
    else privateSections.push(lines.join('\n'));
  });

  const sections = [...privateSections, ...groupSections];
  if (sections.length === 0) return '';
  return `<feixun_log player="${safeAttr}">\n${sections.join('\n\n')}\n</feixun_log>`;
}

function collectPendingFeixunMap(panelOpen) {
  const allLogs = getFeixunLogs();
  const pendingMap = {};
  let hasPending = false;
  let pendingCount = 0;

  Object.keys(allLogs).forEach((key) => {
    if (sharedQueue.maskedCharKey === key) return;
    const unInjected = (allLogs[key] || []).filter(
      (m) => !m.isInjected && m.source !== 'main' && m.type !== 'proactive_error' && panelOpen
    );
    if (unInjected.length > 0) {
      pendingMap[key] = unInjected;
      hasPending = true;
      pendingCount += unInjected.length;
    }
  });
  return { pendingMap, hasPending, pendingCount };
}

async function repairRecentFeixunDisplayText(allOpts) {
  try {
    const isHide = getFxGlobalConfig().hide_injected_text;
    const lastId = apiGetChatMessages(-1, allOpts)?.[0]?.message_id || 0;
    const startId = Math.max(1, lastId - DIRTY_SCAN_WINDOW);
    if (lastId < 1) return;
    const needsUpdate = [];
    (apiGetChatMessages(`${startId}-${lastId}`, allOpts) || []).forEach((msg) => {
      if (!fxIsOwnedFeixunFloor(msg) || !msg.data.is_consolidated) return;
      const expectedText = isHide ? '' : formatConsolidatedRecordsText(msg.data.fx_records_map || {});
      if ((msg.message || '') !== expectedText) {
        needsUpdate.push({ message_id: msg.message_id, data: msg.data, message: expectedText });
      }
    });
    if (needsUpdate.length > 0) await apiSetChatMessages(needsUpdate, { refresh: 'affected' });
  } catch { /* ignore */ }
}

export async function syncAllPendingFeixunRecords() {
  if (sharedQueue.isMainGenerating) {
    sharedQueue.pendingPhysicalSyncAfterMainGen = true;
    return;
  }
  if (sharedQueue.isSyncing) {
    sharedQueue.pendingPhysicalResync = true;
    return;
  }

  const allOpts = { role: 'all', hide_state: 'all', include_swipes: false };
  sharedQueue.isSyncing = true;
  try {
    for (let pass = 0; pass < MAX_SYNC_PASSES; pass++) {
      sharedQueue.pendingPhysicalResync = false;
      if (sharedQueue.isMainGenerating) {
        sharedQueue.pendingPhysicalSyncAfterMainGen = true;
        break;
      }

      const panelOpen = Boolean(uiHooks.isPanelVisible());
      const { pendingMap, hasPending, pendingCount } = collectPendingFeixunMap(panelOpen);

      await cleanDirtyFeixunData(true);
      await mergeAdjacentFeixunFloors(allOpts, formatConsolidatedRecordsText);

      if (!hasPending) {
        await repairRecentFeixunDisplayText(allOpts);
        if (!sharedQueue.pendingPhysicalResync) break;
        continue;
      }

      const isHide = getFxGlobalConfig().hide_injected_text;
      const plan = resolveFeixunInjectionTarget(allOpts);
      let injectedFloorId = null;

      if (plan.mode === 'append' && plan.targetFloor) {
        const targetFloor = plan.targetFloor;
        const mergedMap = mergeRecordsMaps(
          extractFloorRecordsMap(targetFloor),
          JSON.parse(JSON.stringify(pendingMap))
        );
        const nextData = {
          ...(targetFloor.data || {}),
          is_feixun_record: true,
          is_consolidated: true,
          fx_owner_floor_id: targetFloor.message_id,
          fx_records_map: mergedMap,
        };
        delete nextData.fx_char;
        delete nextData.fx_records;
        const newText = isHide ? '' : formatConsolidatedRecordsText(mergedMap);
        await apiSetChatMessages(
          [{ message_id: targetFloor.message_id, data: nextData, message: newText }],
          { refresh: 'affected' }
        );
        injectedFloorId = targetFloor.message_id;
      } else {
        const clonedPending = JSON.parse(JSON.stringify(pendingMap));
        const pendingIdSet = new Set();
        Object.values(clonedPending).forEach((arr) => {
          (arr || []).forEach((m) => { if (m?.globalMsgId) pendingIdSet.add(m.globalMsgId); });
        });
        const newData = {
          is_feixun_record: true,
          is_consolidated: true,
          fx_owner_floor_id: plan.expectedFloorId,
          fx_records_map: clonedPending,
        };
        const newText = isHide ? '' : formatConsolidatedRecordsText(newData.fx_records_map);
        await apiCreateChatMessages(
          [{ role: 'user', message: newText, data: newData }],
          { insert_before: plan.insertBefore, refresh: 'affected' }
        );

        const createdMsg = findCreatedFeixunFloor(plan.expectedFloorId, pendingIdSet, allOpts);
        if (!createdMsg) {
          console.warn('[终端] 飞讯楼层创建校验未命中，保留待同步状态以便重试');
          break;
        }
        if (createdMsg.data.fx_owner_floor_id !== createdMsg.message_id) {
          const healedData = { ...createdMsg.data, fx_owner_floor_id: createdMsg.message_id };
          createdMsg.data = healedData;
          await apiSetChatMessages([{ message_id: createdMsg.message_id, data: healedData }], { refresh: 'none' });
        }
        injectedFloorId = createdMsg.message_id;
        console.log(`[终端] 统合楼层同步记录 ${pendingCount} 条（楼层 #${injectedFloorId}）`);
      }

      const markPlan = {};
      Object.keys(pendingMap).forEach((key) => {
        markPlan[key] = pendingMap[key].map((m) => {
          m.isInjected = true;
          m.injectedFloorId = injectedFloorId;
          return { globalMsgId: m.globalMsgId, injectedFloorId };
        });
      });
      await withStoreLock(async () => {
        const freshLogs = getFeixunLogs();
        Object.keys(markPlan).forEach((key) => {
          const arr = freshLogs[key];
          if (!arr) return;
          markPlan[key].forEach((p) => {
            const msg = arr.find((m) => m.globalMsgId === p.globalMsgId);
            if (msg) { msg.isInjected = true; msg.injectedFloorId = p.injectedFloorId; }
          });
        });
        await saveFeixunLogs(freshLogs);
      });

      if (!sharedQueue.pendingPhysicalResync) break;
    }
  } catch (e) {
    console.error('[终端] 消息统合注入失败', e);
  } finally {
    sharedQueue.isSyncing = false;
  }
}

export async function deletePhysicalFeixunMessage(charKey, targetMsg) {
  if (!targetMsg || !targetMsg.isInjected) return;
  await deletePhysicalFeixunMessages(charKey, [targetMsg]);
}

export async function deletePhysicalFeixunMessages(charKey, msgs) {
  if (!msgs || !msgs.length) return;
  const idSet = new Set(msgs.filter((m) => m && m.isInjected).map((m) => m.globalMsgId));
  if (idSet.size === 0) return;
  try {
    const floors = new Map();
    for (const m of msgs) {
      if (m.isInjected && m.injectedFloorId && m.injectedFloorId !== -999 && !floors.has(m.injectedFloorId)) {
        const checkMsgs = apiGetChatMessages(m.injectedFloorId);
        if (checkMsgs?.length > 0 && fxIsOwnedFeixunFloor(checkMsgs[0])) floors.set(m.injectedFloorId, checkMsgs[0]);
      }
    }
    const lastId = apiGetChatMessages(-1)?.[0]?.message_id || 0;
    const startId = Math.max(1, lastId - 20);
    const recentMsgs = lastId >= 1 ? apiGetChatMessages(`${startId}-${lastId}`) || [] : [];
    for (const floor of recentMsgs.reverse()) {
      if (floors.has(floor.message_id) || !fxIsOwnedFeixunFloor(floor)) continue;
      const hitConsolidated = floor.data.is_consolidated &&
        (floor.data.fx_records_map?.[charKey] || []).some((r) => idSet.has(r.globalMsgId));
      const hitSingle = !floor.data.is_consolidated && floor.data.fx_char === charKey &&
        (floor.data.fx_records || []).some((r) => idSet.has(r.globalMsgId));
      if (hitConsolidated || hitSingle) floors.set(floor.message_id, floor);
    }

    const isHide = getFxGlobalConfig().hide_injected_text;
    for (const floor of floors.values()) {
      const currentMap = extractFloorRecordsMap(floor);
      if (currentMap[charKey]) {
        currentMap[charKey] = currentMap[charKey].filter((r) => !idSet.has(r.globalMsgId));
        if (currentMap[charKey].length === 0) delete currentMap[charKey];
      }
      floor.data.is_feixun_record = true;
      floor.data.is_consolidated = true;
      floor.data.fx_owner_floor_id = floor.message_id;
      floor.data.fx_records_map = currentMap;
      delete floor.data.fx_char;
      delete floor.data.fx_records;
      const newText = isHide || Object.keys(currentMap).length === 0 ? '' : formatConsolidatedRecordsText(currentMap);
      await apiSetChatMessages([{ message_id: floor.message_id, data: floor.data, message: newText }], { refresh: 'affected' });
    }
  } catch (e) {
    console.error('[终端] 批量物理楼层抹除失败', e);
  }
}

export async function toggleHideInjectedText(isHide) {
  try {
    const msgs = apiGetChatMessages('1-{{lastMessageId}}', { role: 'all', hide_state: 'all', include_swipes: false }) || [];
    const updatedMsgs = [];
    msgs.forEach((msg) => {
      if (!fxIsOwnedFeixunFloor(msg)) return;
      let newText = '';
      if (!isHide) {
        newText = msg.data.is_consolidated
          ? formatConsolidatedRecordsText(msg.data.fx_records_map || {})
          : formatConsolidatedRecordsText({ [msg.data.fx_char]: msg.data.fx_records || [] });
      }
      if ((msg.message || '') === newText) return;
      msg.message = newText;
      updatedMsgs.push({ message_id: msg.message_id, data: msg.data, message: newText });
    });

    if (updatedMsgs.length > 0) {
      for (let i = 0; i < updatedMsgs.length; i += 10) {
        await apiSetChatMessages(updatedMsgs.slice(i, i + 10), { refresh: 'affected' });
        if (i + 10 < updatedMsgs.length) await new Promise((r) => setTimeout(r, 16));
      }
    }
    notify(
      isHide ? 'warning' : 'success',
      isHide
        ? '已将正文中的飞讯记录全部清空隐藏（注意：正文AI也将看不见这些飞讯聊天记录）。'
        : '已恢复正文中的飞讯通讯记录显示。'
    );
  } catch (e) {
    console.error('[终端] 切换隐藏状态失败', e);
  }
}
