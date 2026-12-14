/**
 * @file rover-contact-migration.js
 * @description 自动误建漂泊者联系人的存档归并，保留手建角色、消息来源与旧摘要。
 */
import { cloneJsonSafe } from '../../../shared/utils/common.js';
import { FEIXUN_DB } from '../data/feixun-db.js';
import { apiGetVariables, apiUpdateVariablesWith, resolveApiFn, apiGetChatMessages } from './host-env.js';
import { sharedQueue, uiState, withStoreLock } from './state.js';
import { isRoverRoleToken, resolveBuiltinRoverKeyFromMvu } from './mvu-role-resolver.js';
import { computeMainlineHash, extractFloorStatData, parseMainlineProtocols } from './mainline-parser.js';
import { captureMainlineChatScope, assertMainlineChatScope } from './mainline-chat-scope.js';
import { migrateRoverContactFloors } from './rover-contact-floors.js';

function remapSourceHash(msg, oldKey, targetKey) {
  if (msg.source !== 'main' || typeof msg.sourceFloor !== 'number') return;
  const floor = apiGetChatMessages(msg.sourceFloor, { role: 'all', hide_state: 'all', include_swipes: false })?.[0];
  if (!floor || floor.role !== 'assistant') return;
  const parsed = parseMainlineProtocols(floor.message || '', {
    floorId: floor.message_id, statData: extractFloorStatData(floor),
  });
  const entry = parsed.messages.find((m) => m.threadKey === targetKey && m.content === msg.content &&
    computeMainlineHash(`msg|${m.floorId}|${m.seq}|${msg.isUser ? m.senderName : oldKey}|${oldKey}|${m.content}`) === msg.sourceHash);
  if (entry) { msg.sourceHash = entry.hash; msg.sourceSeq = entry.seq; }
}

function mergeLogs(vars, oldKey, targetKey) {
  const logs = vars.feixun_logs ||= {};
  const rows = [], seen = new Map(), originIds = new Map();
  for (const key of [targetKey, oldKey]) {
    for (const original of logs[key] || []) {
      let row = original.globalMsgId && seen.get(original.globalMsgId);
      if (!row) {
        row = { msg: { ...original }, origin: key };
        rows.push(row);
        if (original.globalMsgId) seen.set(original.globalMsgId, row);
      }
      originIds.set(`${key}|${original.msgId}`, row);
    }
  }
  rows.sort((a, b) => (Number(a.msg.timestamp) || 0) - (Number(b.msg.timestamp) || 0));
  rows.forEach(({ msg }, i) => { msg.msgId = `No.${String(i + 1).padStart(3, '0')}`; });
  for (const { msg, origin } of rows) {
    if (origin === oldKey) {
      msg.legacyContactNames = [...new Set([...(msg.legacyContactNames || []), oldKey])];
      remapSourceHash(msg, oldKey, targetKey);
    }
    if (msg.senderName === oldKey) {
      msg.legacySenderNames = [...new Set([...(msg.legacySenderNames || []), oldKey])];
      msg.senderName = targetKey;
    }
    if (msg.replyTo) msg.replyTo = {
      ...msg.replyTo,
      msgId: originIds.get(`${origin}|${msg.replyTo.msgId}`)?.msg.msgId || msg.replyTo.msgId,
      ...(msg.replyTo.senderName === oldKey ? { senderName: targetKey,
        legacySenderNames: [...new Set([...(msg.replyTo.legacySenderNames || []), oldKey])] } : {}),
    };
  }
  const target = logs[targetKey] = rows.map((row) => row.msg);
  delete logs[oldKey];
  const summaries = vars.fx_summaries ||= {};
  const byGlobalId = new Map(target.filter((m) => m.globalMsgId).map((m) => [m.globalMsgId, m]));
  const existing = (summaries[targetKey] || []).map((s) => ({ ...s,
    startMsgId: originIds.get(`${targetKey}|${s.startMsgId}`)?.msg.msgId || s.startMsgId,
    endMsgId: originIds.get(`${targetKey}|${s.endMsgId}`)?.msg.msgId || s.endMsgId,
  }));
  const usable = (summaries[oldKey] || []).filter((s) =>
    Array.isArray(s.coveredMsgIds) && s.coveredMsgIds.length && s.coveredMsgIds.every((id) => byGlobalId.has(id)));
  for (const summary of usable) {
    if (existing.some((s) => s.summaryId && s.summaryId === summary.summaryId)) continue;
    const covered = summary.coveredMsgIds.map((id) => byGlobalId.get(id));
    existing.push({ ...summary, startMsgId: covered[0].msgId, endMsgId: covered.at(-1).msgId });
  }
  // 无覆盖 ID 的老摘要保留在旧键，避免作为错误范围的有效记忆。
  summaries[targetKey] = existing;
  const covered = new Set(existing.flatMap((s) => s.coveredMsgIds || []));
  rows.filter((r) => r.origin === oldKey).forEach(({ msg }) => {
    if (!covered.has(msg.globalMsgId)) msg.isSummarized = false;
  });
}

export async function migrateAutoRoverContacts(statData) {
  const scope = captureMainlineChatScope();
  if (!statData || sharedQueue.isQueueRunning || sharedQueue.isSummaryRunning ||
      Object.values(sharedQueue.pendingLogs || {}).some((a) => a?.length)) return false;
  if (!resolveApiFn('updateVariablesWith') && !resolveApiFn('replaceVariables')) return false;
  return withStoreLock(async () => {
    assertMainlineChatScope(scope);
    const chat = apiGetVariables({ type: 'chat' }) || {};
    const globalCustom = apiGetVariables({ type: 'global' })?.fx_custom_chars || {};
    const aliases = Object.entries(chat.fx_custom_chars || {}).filter(([key, entry]) =>
      entry?.autoFromMvu === true && isRoverRoleToken(key) &&
      key !== '漂泊者（女）' && key !== '漂泊者（男）' && !Object.hasOwn(globalCustom, key));
    const pairs = aliases.map(([key]) => [key, resolveBuiltinRoverKeyFromMvu(key, statData['角色']?.[key], statData)])
      .filter(([, target]) => target);
    if (!pairs.length) return false;
    const fields = ['feixun_logs', 'fx_custom_chars', 'fx_unread', 'fx_groups', 'fx_summaries',
      'fx_forced_unlocks', 'fx_pinned_chars', 'fx_bottom_chars', 'fx_notified_contacts'];
    const signature = (v) => JSON.stringify(fields.map((key) => v[key]));
    const before = signature(chat);
    const next = typeof structuredClone === 'function' ? structuredClone(chat) : cloneJsonSafe(chat);
      for (const [oldKey, targetKey] of pairs) {
        mergeLogs(next, oldKey, targetKey);
        if (next.fx_unread) {
          next.fx_unread[targetKey] = (Number(next.fx_unread[targetKey]) || 0) + (Number(next.fx_unread[oldKey]) || 0);
          delete next.fx_unread[oldKey];
        }
        for (const key of ['fx_forced_unlocks', 'fx_pinned_chars', 'fx_bottom_chars', 'fx_notified_contacts']) {
          if (Array.isArray(next[key])) next[key] = [...new Set(next[key].map((k) => k === oldKey ? targetKey : k))];
        }
        for (const group of Object.values(next.fx_groups || {})) {
          if (Array.isArray(group.members)) group.members = [...new Set(group.members.map((k) => k === oldKey ? targetKey : k))];
        }
        for (const arr of Object.values(next.feixun_logs || {})) {
          for (const msg of arr || []) {
            if (msg.senderName === oldKey) {
              msg.legacySenderNames = [...new Set([...(msg.legacySenderNames || []), oldKey])];
              msg.senderName = targetKey;
            }
            if (msg.replyTo?.senderName === oldKey) msg.replyTo = { ...msg.replyTo, senderName: targetKey,
              legacySenderNames: [...new Set([...(msg.replyTo.legacySenderNames || []), oldKey])] };
          }
        }
        delete next.fx_custom_chars[oldKey];
      }
    await migrateRoverContactFloors(pairs, chat.feixun_logs || {}, next, scope);
    assertMainlineChatScope(scope);
    await apiUpdateVariablesWith((current) => {
      assertMainlineChatScope(scope);
      if (signature(current) !== before) throw new Error('联系人记录已变化，稍后重试归并');
      return { ...current, ...Object.fromEntries(fields.filter((key) => Object.hasOwn(next, key)).map((key) => [key, next[key]])) };
    }, { type: 'chat' });
    assertMainlineChatScope(scope);
    for (const [oldKey, targetKey] of pairs) {
      delete FEIXUN_DB.characters[oldKey];
      if (uiState.currentChatChar === oldKey) uiState.currentChatChar = targetKey;
    }
    return true;
  });
}
