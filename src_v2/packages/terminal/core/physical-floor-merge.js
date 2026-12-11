/**
 * @file physical-floor-merge.js
 * @description 飞讯物理楼层记录提取、合并与相邻飞讯楼层「老并入新、仅删老楼」引擎
 */

import {
  apiGetChatMessages,
  apiDeleteChatMessages,
} from './host-env.js';
import { withStoreLock } from './state.js';
import { setFeixunChatMessages as apiSetChatMessages, clearAdviceFloorCopies } from './physical-advice-compat.js';
import {
  getFeixunLogs,
  saveFeixunLogs,
  getFxGlobalConfig,
} from './storage-config.js';

export function fxIsOwnedFeixunFloor(msg) {
  return Boolean(
    msg && msg.message_id > 0 && msg.role === 'user' && msg.data && msg.data.is_feixun_record
  );
}

export function extractFloorRecordsMap(floor) {
  if (!floor?.data) return {};
  if (floor.data.is_consolidated) {
    const src = floor.data.fx_records_map;
    if (!src || typeof src !== 'object') return {};
    const out = {};
    Object.keys(src).forEach((k) => {
      if (Array.isArray(src[k]) && src[k].length > 0) out[k] = src[k].slice();
    });
    return out;
  }
  if (floor.data.fx_char && Array.isArray(floor.data.fx_records) && floor.data.fx_records.length > 0) {
    return { [floor.data.fx_char]: floor.data.fx_records.slice() };
  }
  return {};
}

export function mergeRecordsMaps(olderMap, newerMap) {
  const out = {};
  const appendFrom = (map) => {
    Object.keys(map || {}).forEach((k) => {
      const list = Array.isArray(map[k]) ? map[k] : [];
      if (!list.length) return;
      if (!out[k]) out[k] = [];
      const seen = new Set(out[k].map((r) => r?.globalMsgId).filter(Boolean));
      list.forEach((r) => {
        if (!r) return;
        if (r.globalMsgId && seen.has(r.globalMsgId)) return;
        if (r.globalMsgId) seen.add(r.globalMsgId);
        out[k].push(r);
      });
    });
  };
  appendFrom(olderMap);
  appendFrom(newerMap);
  return out;
}

const FEIXUN_DATA_FIELDS = ['is_consolidated', 'fx_owner_floor_id', 'fx_records_map', 'fx_char', 'fx_records'];

function buildDegradedFloorUpdate(floor) {
  const cleanData = { ...(floor.data || {}), is_feixun_record: false };
  FEIXUN_DATA_FIELDS.forEach((k) => {
    delete cleanData[k];
  });
  return { message_id: floor.message_id, data: cleanData, message: '' };
}

/**
 * 合并相邻的受管飞讯楼层：老楼记录并入最新楼层，仅删老楼，永不删最新楼层；
 * 若最新楼层尚未落盘过 stat_data 而老楼有，删老楼前先将老楼最新 MVU 数据迁入最新楼层。
 */
export async function mergeAdjacentFeixunFloors(
  allOpts = { role: 'all', hide_state: 'all', include_swipes: false },
  formatRecordsFn = null
) {
  try {
    const lastId = apiGetChatMessages(-1, allOpts)?.[0]?.message_id || 0;
    if (lastId < 2) return false;
    const startId = Math.max(1, lastId - 20);
    const msgs = apiGetChatMessages(`${startId}-${lastId}`, allOpts) || [];
    const runs = [];
    let curRun = [];
    for (const msg of msgs) {
      if (fxIsOwnedFeixunFloor(msg)) {
        if (curRun.length === 0 || msg.message_id === curRun[curRun.length - 1].message_id + 1) {
          curRun.push(msg);
        } else {
          if (curRun.length >= 2) runs.push(curRun);
          curRun = [msg];
        }
      } else {
        if (curRun.length >= 2) runs.push(curRun);
        curRun = [];
      }
    }
    if (curRun.length >= 2) runs.push(curRun);
    if (runs.length === 0) return false;

    const isHide = getFxGlobalConfig().hide_injected_text;
    for (let i = runs.length - 1; i >= 0; i--) {
      const run = runs[i];
      const newest = run[run.length - 1];
      const olders = run.slice(0, -1);
      let mergedMap = {};
      for (const f of run) mergedMap = mergeRecordsMaps(mergedMap, extractFloorRecordsMap(f));

      const nextData = { ...(newest.data || {}) };
      if (!nextData.stat_data) {
        for (let j = olders.length - 1; j >= 0; j--) {
          if (olders[j]?.data?.stat_data) {
            ['stat_data', 'display_data', 'delta_data'].forEach((k) => {
              if (olders[j].data[k] !== undefined) {
                nextData[k] = JSON.parse(JSON.stringify(olders[j].data[k]));
              }
            });
            break;
          }
        }
      }
      nextData.is_feixun_record = true;
      nextData.is_consolidated = true;
      nextData.fx_owner_floor_id = newest.message_id;
      nextData.fx_records_map = mergedMap;
      delete nextData.fx_char;
      delete nextData.fx_records;

      const newText = isHide || Object.keys(mergedMap).length === 0
        ? ''
        : typeof formatRecordsFn === 'function'
          ? formatRecordsFn(mergedMap)
          : '';
      await apiSetChatMessages(
        [{ message_id: newest.message_id, data: nextData, message: newText }],
        { refresh: 'affected' }
      );
      const olderIds = olders.map((f) => f.message_id);
      let deleted = false;
      if (olderIds.length > 0) {
        try {
          await clearAdviceFloorCopies(olders);
          const delRes = await apiDeleteChatMessages(olderIds, { refresh: 'affected' });
          deleted = delRes !== false && delRes !== null && (!delRes || delRes.ok !== false);
        } catch {
          deleted = false;
        }
        if (!deleted) {
          await apiSetChatMessages(olders.map(buildDegradedFloorUpdate), { refresh: 'affected' });
        }
      }
    }

    const afterLastId = apiGetChatMessages(-1, allOpts)?.[0]?.message_id || 0;
    const afterStartId = Math.max(1, afterLastId - 20);
    const afterMsgs = afterLastId >= 1 ? apiGetChatMessages(`${afterStartId}-${afterLastId}`, allOpts) || [] : [];
    const ownerFix = [];
    const floorIdByGlobalId = new Map();
    for (const msg of afterMsgs) {
      if (!fxIsOwnedFeixunFloor(msg)) continue;
      if (msg.data.fx_owner_floor_id !== msg.message_id) {
        const nextOwnerData = { ...msg.data, fx_owner_floor_id: msg.message_id };
        msg.data.fx_owner_floor_id = msg.message_id;
        ownerFix.push({ message_id: msg.message_id, data: nextOwnerData });
      }
      const map = extractFloorRecordsMap(msg);
      Object.values(map).forEach((arr) => {
        arr.forEach((r) => {
          if (r?.globalMsgId) floorIdByGlobalId.set(r.globalMsgId, msg.message_id);
        });
      });
    }
    if (ownerFix.length > 0) await apiSetChatMessages(ownerFix, { refresh: 'none' });
    if (floorIdByGlobalId.size > 0) {
      await withStoreLock(async () => {
        const freshLogs = getFeixunLogs();
        let dirty = false;
        Object.keys(freshLogs).forEach((k) => {
          (freshLogs[k] || []).forEach((m) => {
            const mapped = m?.globalMsgId ? floorIdByGlobalId.get(m.globalMsgId) : undefined;
            if (typeof mapped === 'number' && m.injectedFloorId !== mapped) {
              m.injectedFloorId = mapped;
              dirty = true;
            }
          });
        });
        if (dirty) await saveFeixunLogs(freshLogs);
      });
    }
    return true;
  } catch (e) {
    console.warn('[终端] 相邻飞讯楼层合并异常:', e);
    return false;
  }
}

const TARGET_SCAN_BATCH = 20;

/**
 * 解析本次飞讯正文注入的目标落点：
 * - 若最新楼层本身是受管飞讯楼层 → 直接追加并入该楼层
 * - 若最新楼层是非飞讯的 user 楼层 → 逐批向上查找：
 *   - 在遇到 assistant 楼层之前找到已有飞讯楼层 → 直接追加并入该飞讯楼层
 *   - 遇到 assistant 楼层 → 在其正下方插入新楼层（insert_before = assistant.message_id + 1）
 *   - 触达 0 楼仍未遇到 assistant → 在 0 楼正下方插入（insert_before = 1），绝不插在开场白之前
 * - 其余情况（assistant / system / 0 楼 / 空聊天）→ 在末尾插入（insert_before = 'end'）
 */
export function resolveFeixunInjectionTarget(
  allOpts = { role: 'all', hide_state: 'all', include_swipes: false }
) {
  const lastMsg = apiGetChatMessages(-1, allOpts)?.[0] || null;
  if (!lastMsg) {
    return { mode: 'create', insertBefore: 'end', expectedFloorId: 0 };
  }
  if (fxIsOwnedFeixunFloor(lastMsg)) {
    return { mode: 'append', targetFloor: lastMsg };
  }
  if (lastMsg.message_id > 0 && lastMsg.role === 'user') {
    let cursor = lastMsg.message_id - 1;
    let earliestUserId = lastMsg.message_id;
    while (cursor >= 0) {
      const batchStart = Math.max(0, cursor - (TARGET_SCAN_BATCH - 1));
      const batch = (apiGetChatMessages(`${batchStart}-${cursor}`, allOpts) || [])
        .slice()
        .sort((a, b) => (b?.message_id ?? -1) - (a?.message_id ?? -1));
      for (const msg of batch) {
        if (!msg || typeof msg.message_id !== 'number') continue;
        if (fxIsOwnedFeixunFloor(msg)) {
          return { mode: 'append', targetFloor: msg };
        }
        if (msg.role === 'assistant') {
          const insertBefore = msg.message_id + 1;
          return { mode: 'create', insertBefore, expectedFloorId: insertBefore };
        }
        if (msg.message_id === 0) {
          return { mode: 'create', insertBefore: 1, expectedFloorId: 1 };
        }
        if (msg.role === 'user') {
          earliestUserId = Math.min(earliestUserId, msg.message_id);
        }
      }
      if (batchStart === 0) break;
      cursor = batchStart - 1;
    }
    const fallbackBefore = Math.max(1, earliestUserId);
    return { mode: 'create', insertBefore: fallbackBefore, expectedFloorId: fallbackBefore };
  }
  return { mode: 'create', insertBefore: 'end', expectedFloorId: lastMsg.message_id + 1 };
}

function floorContainsPendingIds(floor, pendingIdSet) {
  if (!fxIsOwnedFeixunFloor(floor)) return false;
  if (!pendingIdSet || pendingIdSet.size === 0) return Boolean(floor.data?.is_consolidated);
  const map = extractFloorRecordsMap(floor);
  return Object.values(map).some(
    (arr) => Array.isArray(arr) && arr.some((r) => r?.globalMsgId && pendingIdSet.has(r.globalMsgId))
  );
}

/**
 * 在 createChatMessages 之后定位并校验刚刚创建的受管飞讯楼层（防静默失败或并发偏移误认老楼）
 */
export function findCreatedFeixunFloor(
  expectedFloorId,
  pendingIdSet,
  allOpts = { role: 'all', hide_state: 'all', include_swipes: false }
) {
  if (typeof expectedFloorId === 'number' && expectedFloorId >= 1) {
    const direct = apiGetChatMessages(expectedFloorId, allOpts)?.[0];
    if (floorContainsPendingIds(direct, pendingIdSet)) return direct;
  }
  const lastNewId = apiGetChatMessages(-1, allOpts)?.[0]?.message_id || 0;
  if (lastNewId < 1) return null;
  const anchor = typeof expectedFloorId === 'number' && expectedFloorId >= 1
    ? Math.min(expectedFloorId, lastNewId)
    : lastNewId;
  const scanStart = Math.max(1, anchor - 5);
  const scanEnd = Math.min(lastNewId, Math.max(anchor + 5, lastNewId));
  const candidates = (apiGetChatMessages(`${scanStart}-${scanEnd}`, allOpts) || [])
    .slice()
    .sort((a, b) => (b?.message_id ?? -1) - (a?.message_id ?? -1));
  return candidates.find((m) => floorContainsPendingIds(m, pendingIdSet)) || null;
}
