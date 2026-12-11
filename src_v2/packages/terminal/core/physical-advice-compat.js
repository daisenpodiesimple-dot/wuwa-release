/**
 * @file physical-advice-compat.js
 * @description 仅更新终端所属 user 记录的 Advice 原文快照与精确关联副本，不修改预设。
 */
import { getHostWin, apiGetChatMessages, apiSetChatMessages } from './host-env.js';
import { isStandaloneFeixunLogMessage } from './physical-log-prune.js';

function context() {
  const st = globalThis.SillyTavern || getHostWin()?.SillyTavern;
  try { return st?.getContext?.(); } catch { return null; }
}

export function readAdviceFeixunSnapshot(floor) {
  if (floor?.role !== 'user' || floor.message_id <= 0) return null;
  const row = context()?.chat?.[floor.message_id];
  const extra = row?.extra || floor.extra;
  const meta = extra?.izumi_advice;
  if (!meta || meta.version !== 1 || typeof meta.text !== 'string'
    || typeof meta.replacementText !== 'string' || !meta.replacementText.trim()
    || String(row?.mes ?? floor.message ?? '') !== meta.replacementText) return null;
  if (!isStandaloneFeixunLogMessage(meta.text)
    && !(meta.text === '' && floor.data?.is_feixun_record)) return null;
  return { meta, extra, row };
}

export function readFeixunFloorText(floor) {
  return readAdviceFeixunSnapshot(floor)?.meta.text ?? String(floor?.message || '');
}

/** 使用当前相邻关系校验配对，楼层插入/删除后不盲信旧 assistantId。 */
function findLinkedAssistant(floor, snapshot) {
  const rows = context()?.chat;
  if (rows) {
    for (let i = floor.message_id - 1; i >= 0; i--) {
      const row = rows[i];
      if (row && !row.is_user && !row.is_system && row.extra?.type !== 'narrator') {
        return { message_id: i, message: String(row.mes || ''), row };
      }
    }
    return null;
  }
  const id = snapshot.meta.assistantId;
  if (!Number.isInteger(id) || id < 0 || id >= floor.message_id) return null;
  const assistant = apiGetChatMessages(id, { role: 'all', hide_state: 'all', include_swipes: false })?.[0];
  return assistant?.role === 'assistant' ? assistant : null;
}

function currentSwipe(row, text) {
  if (!Array.isArray(row?.swipes) || !Number.isInteger(row.swipe_id)
    || row.swipe_id < 0 || row.swipe_id >= row.swipes.length) return {};
  const swipes = row.swipes.slice();
  swipes[row.swipe_id] = text;
  return { swipes };
}

/** 同批写入关联副本、原文快照和楼层数据；user 替换句保持原样。 */
export async function setFeixunChatMessages(updates, options) {
  const output = [];
  const stagedAssistants = new Map();
  for (const update of updates) {
    const floor = apiGetChatMessages(update.message_id, { role: 'all', hide_state: 'all', include_swipes: false })?.[0];
    const snapshot = readAdviceFeixunSnapshot(floor);
    if (!snapshot || typeof update.message !== 'string') { output.push(update); continue; }
    const before = snapshot.meta.text;
    const after = update.message;
    if (before === after) {
      output.push({ ...update, message: floor.message });
      continue;
    }
    const assistant = findLinkedAssistant(floor, snapshot);
    if (assistant) {
      const oldBlock = `<advice>${before}</advice>`;
      const source = stagedAssistants.get(assistant.message_id)?.message ?? assistant.message;
      // 只改由原文快照精确证明归属的完整块，其他 Advice 与正文逐字保留。
      if (before && source.includes(oldBlock)) {
        const message = source.split(oldBlock).join(after ? `<advice>${after}</advice>` : '');
        stagedAssistants.set(assistant.message_id, {
          message_id: assistant.message_id, message, ...currentSwipe(assistant.row, message),
        });
      } else if (after && !source.includes(`<advice>${after}</advice>`)) {
        const message = `${source}\n\n<advice>${after}</advice>`;
        stagedAssistants.set(assistant.message_id, { message_id: assistant.message_id, message, ...currentSwipe(assistant.row, message) });
      }
    }
    const extra = { ...snapshot.extra, izumi_advice: {
      ...snapshot.meta, text: after,
      assistantId: assistant?.message_id ?? snapshot.meta.assistantId,
      revision: (Number.isInteger(snapshot.meta.revision) ? snapshot.meta.revision : 0) + 1,
    } };
    output.push({ ...update, message: floor.message, extra, ...currentSwipe(snapshot.row, floor.message) });
  }
  return apiSetChatMessages([...stagedAssistants.values(), ...output], options);
}

export async function clearAdviceFloorCopies(floors) {
  const updates = floors.filter((floor) => readAdviceFeixunSnapshot(floor))
    .map((floor) => ({ message_id: floor.message_id, message: '' }));
  if (updates.length) await setFeixunChatMessages(updates, { refresh: 'affected' });
}
