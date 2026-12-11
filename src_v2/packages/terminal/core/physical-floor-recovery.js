/**
 * @file physical-floor-recovery.js
 * @description 从完整原文与现存消息对账恢复受损 user 记录，复用既有删条解析器。
 */
import { apiGetChatMessages, getPlayerName } from './host-env.js';
import { getFeixunLogs, getFeixunGroups } from './storage-config.js';
import { getDisplayName } from './time-quote.js';
import { isStandaloneFeixunLogMessage, pruneDamagedFeixunLogText } from './physical-log-prune.js';
import { readFeixunFloorText, setFeixunChatMessages } from './physical-advice-compat.js';

/** 只有完整日志全部可与本地记录一一对上时才恢复，不按相似文本猜消息编号。 */
export function recoverFeixunRecordsMap(text, logs = getFeixunLogs()) {
  if (!isStandaloneFeixunLogMessage(text)) return null;
  let rest = text;
  const recovered = {};
  for (const [key, records] of Object.entries(logs)) {
    const targets = records.filter((m) => m?.globalMsgId && m.source !== 'main' && m.type !== 'proactive_error');
    const result = pruneDamagedFeixunLogText(rest, {
      charKey: key, targetMsgs: targets, playerName: getPlayerName(), displayName: getDisplayName(key),
      groupName: getFeixunGroups()?.[key]?.name || '',
    });
    if (!result.changed) continue;
    recovered[key] = [...result.consumedIndices].map((i) => targets[i]);
    rest = result.text;
    if (!rest.trim()) break;
  }
  return !rest.trim() && Object.keys(recovered).length ? recovered : null;
}

export async function recoverRecentFeixunFloors(allOpts, extraTargets = {}) {
  const last = apiGetChatMessages(-1, allOpts)?.[0]?.message_id || 0;
  if (last < 1) return;
  const logs = { ...getFeixunLogs() };
  for (const [key, records] of Object.entries(extraTargets)) logs[key] = [...(logs[key] || []), ...records];
  const updates = [];
  for (const floor of apiGetChatMessages(`${Math.max(1, last - 20)}-${last}`, allOpts) || []) {
    if (floor.role !== 'user') continue;
    const existing = floor.data?.is_feixun_record && (floor.data.fx_records_map || floor.data.fx_records);
    if (existing && Object.keys(existing).length) continue;
    const map = recoverFeixunRecordsMap(readFeixunFloorText(floor), logs);
    if (!map) continue;
    updates.push({ message_id: floor.message_id, data: {
      ...(floor.data || {}), is_feixun_record: true, is_consolidated: true,
      fx_owner_floor_id: floor.message_id, fx_records_map: map,
    } });
  }
  if (updates.length) await setFeixunChatMessages(updates, { refresh: 'none' });
}
