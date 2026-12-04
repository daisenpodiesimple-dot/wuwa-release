/**
 * @file physical-sync.js
 * @description 物理楼层统合安全注入、批量楼层重写、隐藏切换与脏标记自净引擎
 */

import {
  notify,
  getPlayerName,
  apiGetChatMessages,
  apiSetChatMessages,
  apiCreateChatMessages,
  apiDeleteChatMessages,
} from './host-env.js';
import { sharedQueue, withStoreLock, uiHooks } from './state.js';
import {
  getFeixunLogs,
  saveFeixunLogs,
  getFeixunGroups,
  getFxGlobalConfig,
} from './storage-config.js';
import {
  fxWashEmojiTags,
  getDisplayName,
  fxFormatQuoteForPrompt,
} from './time-quote.js';
import {
  extractMentions,
  generateGroupAvatar,
  registerTerminalFeixunAssets,
} from './group-assets-bridge.js';
import { formatRelDeltaText } from './relation-sync.js';
import { formatRedPacketDetailSuffix, isRedPacketClaimNotice } from './redpacket-reaction.js';

export { extractMentions, generateGroupAvatar, registerTerminalFeixunAssets };

export function fxIsOwnedFeixunFloor(msg) {
  return Boolean(
    msg && msg.message_id > 0 && msg.role === 'user' && msg.data && msg.data.is_feixun_record
  );
}

export async function cleanDirtyFeixunData(fromSync = false) {
  try {
    if (sharedQueue.maskedCharKey) return;
    if (!fromSync && sharedQueue.isSyncing) return;

    const msgs = apiGetChatMessages(-1);
    if (!msgs || msgs.length === 0) return;
    const lastMsg = msgs[0];
    if (!lastMsg || lastMsg.message_id === 0) return;

    if (lastMsg.data && lastMsg.data.is_feixun_record) {
      if (lastMsg.role === 'system') return;

      if (lastMsg.role === 'user') {
        const ownerId = lastMsg.data.fx_owner_floor_id;
        if (typeof ownerId === 'number') {
          if (ownerId === lastMsg.message_id) return;
          if (lastMsg.message_id < ownerId) {
            lastMsg.data.fx_owner_floor_id = lastMsg.message_id;
            await apiSetChatMessages(
              [{ message_id: lastMsg.message_id, data: lastMsg.data }],
              { refresh: 'none' }
            );
            return;
          }
        } else {
          const txt = String(lastMsg.message || '').trim();
          if (txt === '' || txt.includes('<feixun_log') || txt.includes('飞讯通讯记录')) {
            lastMsg.data.fx_owner_floor_id = lastMsg.message_id;
            await apiSetChatMessages(
              [{ message_id: lastMsg.message_id, data: lastMsg.data }],
              { refresh: 'none' }
            );
            return;
          }
        }
      }

      lastMsg.data.is_feixun_record = false;
      delete lastMsg.data.is_consolidated;
      delete lastMsg.data.fx_owner_floor_id;
      delete lastMsg.data.fx_records_map;
      delete lastMsg.data.fx_char;
      delete lastMsg.data.fx_records;
      await apiSetChatMessages(
        [{ message_id: lastMsg.message_id, data: lastMsg.data }],
        { refresh: 'none' }
      );
    }
  } catch {
    // ignore
  }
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
    let header = '';
    if (isGroup) {
      const groupInfo = getFeixunGroups()[charKey];
      const gName = groupInfo && groupInfo.name ? groupInfo.name : '未知群聊';
      const members =
        groupInfo && Array.isArray(groupInfo.members) && groupInfo.members.length > 0
          ? `|成员:${groupInfo.members.map((m) => getDisplayName(m)).join(',')}`
          : '';
      header = `[群聊|${gName}${members}]`;
    } else {
      header = `[私聊|${getDisplayName(charKey)}]`;
    }

    const liveByGlobalId = new Map();
    (getFeixunLogs()?.[charKey] || []).forEach((m) => {
      if (m && m.globalMsgId) liveByGlobalId.set(m.globalMsgId, m);
    });

    const lines = [header];
    records.forEach((r) => {
      if (isRedPacketClaimNotice(r)) return;
      const live = (r.globalMsgId && liveByGlobalId.get(r.globalMsgId)) || r;
      const t = live.gameTime || r.gameTime || '未知';
      const body = fxWashEmojiTags(live.content);
      if (r.type === 'poke') {
        lines.push(`[${t}] 系统: ${body}`);
      } else {
        const sender = r.isUser ? userName : getDisplayName(r.senderName);
        lines.push(`[${t}] ${sender}${fxFormatQuoteForPrompt(r.replyTo)}: ${body}`);
        if (live.type === 'redpacket' && live.redpacket) {
          const rpDetail = formatRedPacketDetailSuffix(live, charKey);
          if (rpDetail) lines.push(`[${t}] 系统: ${rpDetail}`);
        }
        if (!r.isUser && r.relDelta) {
          const deltaTxt = formatRelDeltaText(r.relDelta);
          if (deltaTxt) {
            lines.push(`[${t}] 系统: 【关系变动已结算】${sender} ${deltaTxt}`);
          }
        }
      }
    });

    if (isGroup) groupSections.push(lines.join('\n'));
    else privateSections.push(lines.join('\n'));
  });

  const sections = [...privateSections, ...groupSections];
  if (sections.length === 0) return '';
  return `<feixun_log player="${safeAttr}">\n${sections.join('\n\n')}\n</feixun_log>`;
}

export async function syncAllPendingFeixunRecords() {
  if (sharedQueue.isSyncing) return;
  const allLogs = getFeixunLogs();
  const pendingMap = {};
  let hasPending = false;
  let pendingCount = 0;

  const panelOpen = Boolean(uiHooks.isPanelVisible());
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

  const allOpts = { role: 'all', hide_state: 'all', include_swipes: false };
  if (!hasPending) {
    try {
      const isHide = getFxGlobalConfig().hide_injected_text;
      const lastId = apiGetChatMessages(-1, allOpts)?.[0]?.message_id || 0;
      const startId = Math.max(1, lastId - 20);
      if (lastId >= 1) {
        const msgs = apiGetChatMessages(`${startId}-${lastId}`, allOpts) || [];
        const needsUpdate = [];
        msgs.forEach((msg) => {
          if (fxIsOwnedFeixunFloor(msg) && msg.data.is_consolidated) {
            const expectedText = isHide
              ? ''
              : formatConsolidatedRecordsText(msg.data.fx_records_map || {});
            if ((msg.message || '') !== expectedText) {
              needsUpdate.push({ message_id: msg.message_id, data: msg.data, message: expectedText });
            }
          }
        });
        if (needsUpdate.length > 0) {
          await apiSetChatMessages(needsUpdate, { refresh: 'affected' });
        }
      }
    } catch {
      // ignore
    }
    return;
  }

  sharedQueue.isSyncing = true;
  try {
    await cleanDirtyFeixunData(true);
    const allMsgs = apiGetChatMessages(-1, allOpts) || [];
    const lastMsg = allMsgs.length > 0 ? allMsgs[0] : null;
    const isHide = getFxGlobalConfig().hide_injected_text;

    if (lastMsg && fxIsOwnedFeixunFloor(lastMsg) && lastMsg.data.is_consolidated) {
      const currentMap = lastMsg.data.fx_records_map || {};
      Object.keys(pendingMap).forEach((key) => {
        if (!currentMap[key]) currentMap[key] = [];
        currentMap[key] = [...currentMap[key], ...pendingMap[key]];
        pendingMap[key].forEach((m) => {
          m.isInjected = true;
          m.injectedFloorId = lastMsg.message_id;
        });
      });
      lastMsg.data.fx_records_map = currentMap;
      lastMsg.data.fx_owner_floor_id = lastMsg.message_id;
      const newText = isHide ? '' : formatConsolidatedRecordsText(currentMap);
      await apiSetChatMessages(
        [{ message_id: lastMsg.message_id, data: lastMsg.data, message: newText }],
        { refresh: 'affected' }
      );
    } else {
      const expectedFloorId = (lastMsg ? lastMsg.message_id : 0) + 1;
      const newData = {
        is_feixun_record: true,
        is_consolidated: true,
        fx_owner_floor_id: expectedFloorId,
        fx_records_map: JSON.parse(JSON.stringify(pendingMap)),
      };
      const newText = isHide ? '' : formatConsolidatedRecordsText(newData.fx_records_map);
      await apiCreateChatMessages([{ role: 'user', message: newText, data: newData }], {
        insert_before: 'end',
      });

      const lastNewId = apiGetChatMessages(-1, allOpts)?.[0]?.message_id || 0;
      const startNewId = Math.max(1, lastNewId - 20);
      const createdMsg =
        lastNewId >= 1
          ? (apiGetChatMessages(`${startNewId}-${lastNewId}`, allOpts) || [])
              .reverse()
              .find((m) => fxIsOwnedFeixunFloor(m) && m.data.is_consolidated)
          : null;
      if (createdMsg && createdMsg.data.fx_owner_floor_id !== createdMsg.message_id) {
        createdMsg.data.fx_owner_floor_id = createdMsg.message_id;
        await apiSetChatMessages(
          [{ message_id: createdMsg.message_id, data: createdMsg.data }],
          { refresh: 'none' }
        );
      }
      Object.keys(pendingMap).forEach((key) => {
        pendingMap[key].forEach((m) => {
          m.isInjected = true;
          m.injectedFloorId = createdMsg ? createdMsg.message_id : -999;
        });
      });
      console.log(`[终端] 统合楼层同步记录 ${pendingCount} 条`);
    }

    const markPlan = {};
    Object.keys(pendingMap).forEach((key) => {
      markPlan[key] = pendingMap[key].map((m) => ({
        globalMsgId: m.globalMsgId,
        injectedFloorId: m.injectedFloorId,
      }));
    });
    await withStoreLock(async () => {
      const freshLogs = getFeixunLogs();
      Object.keys(markPlan).forEach((key) => {
        const arr = freshLogs[key];
        if (!arr) return;
        markPlan[key].forEach((plan) => {
          const msg = arr.find((m) => m.globalMsgId === plan.globalMsgId);
          if (msg) {
            msg.isInjected = true;
            msg.injectedFloorId = plan.injectedFloorId;
          }
        });
      });
      await saveFeixunLogs(freshLogs);
    });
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
      if (
        m.isInjected &&
        m.injectedFloorId &&
        m.injectedFloorId !== -999 &&
        !floors.has(m.injectedFloorId)
      ) {
        const checkMsgs = apiGetChatMessages(m.injectedFloorId);
        if (checkMsgs && checkMsgs.length > 0 && fxIsOwnedFeixunFloor(checkMsgs[0])) {
          floors.set(m.injectedFloorId, checkMsgs[0]);
        }
      }
    }
    const lastId = apiGetChatMessages(-1)?.[0]?.message_id || 0;
    const startId = Math.max(1, lastId - 20);
    const recentMsgs = lastId >= 1 ? apiGetChatMessages(`${startId}-${lastId}`) || [] : [];
    for (const floor of recentMsgs.reverse()) {
      if (floors.has(floor.message_id) || !fxIsOwnedFeixunFloor(floor)) continue;
      if (floor.data.is_consolidated) {
        if ((floor.data.fx_records_map?.[charKey] || []).some((r) => idSet.has(r.globalMsgId))) {
          floors.set(floor.message_id, floor);
        }
      } else if (
        floor.data.fx_char === charKey &&
        (floor.data.fx_records || []).some((r) => idSet.has(r.globalMsgId))
      ) {
        floors.set(floor.message_id, floor);
      }
    }

    const isHide = getFxGlobalConfig().hide_injected_text;
    for (const floor of floors.values()) {
      if (floor.data.is_consolidated) {
        const currentMap = floor.data.fx_records_map || {};
        if (currentMap[charKey]) {
          currentMap[charKey] = currentMap[charKey].filter((r) => !idSet.has(r.globalMsgId));
          if (currentMap[charKey].length === 0) delete currentMap[charKey];
        }
        if (Object.keys(currentMap).length === 0) {
          await apiDeleteChatMessages([floor.message_id], { refresh: 'affected' });
        } else {
          floor.data.fx_records_map = currentMap;
          const newText = isHide ? '' : formatConsolidatedRecordsText(currentMap);
          await apiSetChatMessages(
            [{ message_id: floor.message_id, data: floor.data, message: newText }],
            { refresh: 'affected' }
          );
        }
      } else {
        const newRecords = (floor.data.fx_records || []).filter((r) => !idSet.has(r.globalMsgId));
        if (newRecords.length === 0) {
          await apiDeleteChatMessages([floor.message_id], { refresh: 'affected' });
        } else {
          floor.data.fx_records = newRecords;
          const text = isHide
            ? ''
            : formatConsolidatedRecordsText({ [floor.data.fx_char]: newRecords });
          await apiSetChatMessages(
            [{ message_id: floor.message_id, data: floor.data, message: text }],
            { refresh: 'affected' }
          );
        }
      }
    }
  } catch (e) {
    console.error('[终端] 批量物理楼层抹除失败', e);
  }
}

export async function toggleHideInjectedText(isHide) {
  try {
    const msgs =
      apiGetChatMessages('1-{{lastMessageId}}', {
        role: 'all',
        hide_state: 'all',
        include_swipes: false,
      }) || [];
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
