/** @file rover-contact-floors.js
 * @description 归并漂泊者联系人时同步原生物理通讯楼层与 Advice 副本。
 */
import { apiGetChatMessages, apiGetLastMessageId, resolveApiFn } from './host-env.js';
import { readFeixunFloorText, setFeixunChatMessages } from './physical-advice-compat.js';
import { recoverFeixunRecordsMap } from './physical-floor-recovery.js';
import { isStandaloneFeixunLogMessage } from './physical-log-prune.js';
import { formatConsolidatedRecordsText } from './physical-sync.js';
import { assertMainlineChatScope } from './mainline-chat-scope.js';

export async function migrateRoverContactFloors(pairs, beforeLogs, next, scope) {
  const afterLogs = next.feixun_logs;
  const lastId = apiGetLastMessageId();
  if (lastId < 1) return;
  const rename = new Map(pairs);
  const live = new Map(Object.values(afterLogs).flat().filter((m) => m.globalMsgId).map((m) => [m.globalMsgId, m]));
  const updates = [];
  for (const floor of apiGetChatMessages(`1-${lastId}`, { role: 'all', hide_state: 'all', include_swipes: false }) || []) {
    if (floor.role !== 'user') continue;
    const text = readFeixunFloorText(floor);
    const data = floor.data || {};
    const hidden = !text.trim() && data.is_feixun_record &&
      (data.fx_records_map || (data.fx_char && Array.isArray(data.fx_records)));
    if (!hidden && !isStandaloneFeixunLogMessage(text)) continue;
    const source = data.fx_records_map || (data.fx_char && Array.isArray(data.fx_records)
      ? { [data.fx_char]: data.fx_records } : recoverFeixunRecordsMap(text, beforeLogs));
    if (!source) continue;
    let changed = false;
    const map = {};
    for (const [key, records] of Object.entries(source)) {
      const targetKey = rename.get(key) || key;
      if (rename.has(key)) changed = true;
      const output = map[targetKey] ||= [];
      const seen = new Set(output.map((m) => m.globalMsgId).filter(Boolean));
      for (const record of records || []) {
        const current = live.get(record.globalMsgId) || record;
        if (current.msgId !== record.msgId || current.senderName !== record.senderName ||
            JSON.stringify(current.replyTo) !== JSON.stringify(record.replyTo)) changed = true;
        if (record.globalMsgId && seen.has(record.globalMsgId)) continue;
        output.push({ ...current });
        if (record.globalMsgId) seen.add(record.globalMsgId);
      }
    }
    if (!changed) continue;
    const nextData = { ...data, is_feixun_record: true, is_consolidated: true,
      fx_owner_floor_id: floor.message_id, fx_records_map: map };
    delete nextData.fx_char; delete nextData.fx_records;
    updates.push({ message_id: floor.message_id, message: hidden ? text : formatConsolidatedRecordsText(map, {
      logs: afterLogs, groups: next.fx_groups,
    }), data: nextData });
  }
  if (!updates.length) return;
  if (!resolveApiFn('setChatMessages')) throw new Error('通讯楼层保存接口尚未就绪');
  assertMainlineChatScope(scope);
  await setFeixunChatMessages(updates, { refresh: 'affected' });
  assertMainlineChatScope(scope);
}
