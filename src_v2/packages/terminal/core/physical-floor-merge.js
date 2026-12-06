/**
 * @file physical-floor-merge.js
 fix/p0-p1-core-and-feixun-status-bar
 * @description 物理飞讯楼层所有权判定、记录抽取与连续相邻飞讯楼层自动合并/降级工具
 */

import { apiGetChatMessages, apiSetChatMessages, apiDeleteChatMessages } from './host-env.js';
import { withStoreLock } from './state.js';
import { getFeixunLogs, saveFeixunLogs, getFxGlobalConfig } from './storage-config.js';

export function fxIsOwnedFeixunFloor(msg) {
  return Boolean(msg && msg.message_id > 0 && msg.role === 'user' && msg.data && msg.data.is_feixun_record);
}

export function extractFloorRecordsMap(floor) {
  const map = {};
  if (!floor || !floor.data) return map;
  if (floor.data.is_consolidated && floor.data.fx_records_map && typeof floor.data.fx_records_map === 'object') {
    for (const [charKey, arr] of Object.entries(floor.data.fx_records_map)) {
      if (Array.isArray(arr) && arr.length > 0) map[charKey] = [...arr];
    }
    return map;
  }
  if (floor.data.fx_char && Array.isArray(floor.data.fx_records)) {
    map[floor.data.fx_char] = [...floor.data.fx_records];
  }
  return map;
}

function findAdjacentFeixunRuns(msgs) {
  const sorted = [...(msgs || [])].sort((a, b) => (a?.message_id ?? 0) - (b?.message_id ?? 0));
  const runs = [];
  let cur = [];
  for (const msg of sorted) {
    if (fxIsOwnedFeixunFloor(msg)) {
      if (cur.length > 0 && msg.message_id - cur[cur.length - 1].message_id > 1) {
        if (cur.length >= 2) runs.push(cur);
        cur = [];
      }
      cur.push(msg);
    } else {
      if (cur.length >= 2) runs.push(cur);
      cur = [];
    }
  }
  if (cur.length >= 2) runs.push(cur);
  return runs;
}

const FEIXUN_DATA_FIELDS = ['is_consolidated', 'fx_owner_floor_id', 'fx_records_map', 'fx_char', 'fx_records'];

function buildDegradedFloorUpdate(floor) {
  const cleanData = { ...(floor.data || {}), is_feixun_record: false };
  FEIXUN_DATA_FIELDS.forEach((k) => { delete cleanData[k]; });
  return { message_id: floor.message_id, data: cleanData, message: '' };
}

function mergeRunRecords(run) {
  const mergedMap = {}, seenByChar = {}, gidsByChar = {};
  for (const floor of run) {
    for (const [charKey, list] of Object.entries(extractFloorRecordsMap(floor))) {
      if (!Array.isArray(list) || list.length === 0) continue;
      mergedMap[charKey] ||= [];
      seenByChar[charKey] ||= new Set();
      gidsByChar[charKey] ||= [];
      for (const rec of list) {
        if (!rec) continue;
        const gid = rec.globalMsgId;
        if (gid) {
          if (seenByChar[charKey].has(gid)) continue;
          seenByChar[charKey].add(gid);
          gidsByChar[charKey].push(gid);
        }
        mergedMap[charKey].push(rec);
      }
      if (mergedMap[charKey].length === 0) delete mergedMap[charKey];
    }
  }
  return { mergedMap, gidsByChar };
}

export async function mergeAdjacentFeixunFloors(
  allOpts = { role: 'all', hide_state: 'all', include_swipes: false },
  formatConsolidatedRecordsText = null
) {
  try {
    const lastId = apiGetChatMessages(-1, allOpts)?.[0]?.message_id || 0;
    if (lastId < 2) return;
    const runs = findAdjacentFeixunRuns(apiGetChatMessages(`${Math.max(1, lastId - 20)}-${lastId}`, allOpts) || []);
    if (runs.length === 0) return;

    const isHide = Boolean(getFxGlobalConfig().hide_injected_text);
    const anchorUpdates = [], redundantFloors = [], runPlans = [];
    for (const run of runs) {
      const anchor = run[0], priorDeletedCount = redundantFloors.length;
      const { mergedMap, gidsByChar } = mergeRunRecords(run);
      const nextData = {
        ...(anchor.data || {}),
        is_feixun_record: true, is_consolidated: true,
        fx_owner_floor_id: anchor.message_id, fx_records_map: mergedMap,
      };
      delete nextData.fx_char; delete nextData.fx_records;
      const newText = isHide || Object.keys(mergedMap).length === 0
        ? '' : typeof formatConsolidatedRecordsText === 'function' ? formatConsolidatedRecordsText(mergedMap) : '';
      anchorUpdates.push({ message_id: anchor.message_id, data: nextData, message: newText });
      redundantFloors.push(...run.slice(1));
      runPlans.push({ anchorId: anchor.message_id, priorDeletedCount, nextData, newText, gidsByChar });
    }

    await apiSetChatMessages(anchorUpdates, { refresh: 'affected' });
    let deleted = false;
    if (redundantFloors.length > 0) {
      try {
        const delRes = await apiDeleteChatMessages(redundantFloors.map((f) => f.message_id), { refresh: 'affected' });
        deleted = delRes !== false && delRes !== null && (!delRes || delRes.ok !== false);
      } catch { deleted = false; }
      if (!deleted) await apiSetChatMessages(redundantFloors.map(buildDegradedFloorUpdate), { refresh: 'affected' });
    }

    const shiftedUpdates = [], floorReassign = {};
    for (const plan of runPlans) {
      const finalId = deleted ? plan.anchorId - plan.priorDeletedCount : plan.anchorId;
      if (deleted && plan.priorDeletedCount > 0) shiftedUpdates.push({ message_id: finalId, data: { ...plan.nextData, fx_owner_floor_id: finalId }, message: plan.newText });
      for (const [charKey, gids] of Object.entries(plan.gidsByChar)) {
        floorReassign[charKey] ||= new Map();
        gids.forEach((gid) => floorReassign[charKey].set(gid, finalId));
      }
    }
    if (shiftedUpdates.length > 0) await apiSetChatMessages(shiftedUpdates, { refresh: 'affected' });
    if (Object.keys(floorReassign).length > 0) {
      await withStoreLock(async () => {
        const freshLogs = getFeixunLogs();
        let dirty = false;
        for (const [charKey, idToFloor] of Object.entries(floorReassign)) {
          for (const msg of freshLogs[charKey] || []) {
            const targetId = msg?.globalMsgId ? idToFloor.get(msg.globalMsgId) : undefined;
            if (typeof targetId === 'number' && msg.injectedFloorId !== targetId) { msg.injectedFloorId = targetId; dirty = true; }
          }
        }
        if (dirty) await saveFeixunLogs(freshLogs);
      });
    }
  } catch (e) { console.warn('[终端] 相邻飞讯楼层合并失败', e); }

 * @description 飞讯物理楼层记录提取、合并与相邻飞讯楼层「老并入新、仅删老楼」引擎
 */

import {
  apiGetChatMessages,
  apiSetChatMessages,
  apiDeleteChatMessages,
} from './host-env.js';
import { withStoreLock } from './state.js';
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

/**
 * 合并相邻的受管飞讯楼层：老楼记录并入最新楼层，仅删老楼，永不删最新楼层；
 * 若最新楼层尚未落盘过 stat_data 而老楼有，删老楼前先将老楼最新 MVU 数据迁入最新楼层。
 */
export async function mergeAdjacentFeixunFloors(allOpts, formatRecordsFn) {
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
      nextData.fx_records_map = mergedMap;
      delete nextData.fx_char;
      delete nextData.fx_records;

      const newText = isHide || Object.keys(mergedMap).length === 0
        ? ''
        : formatRecordsFn(mergedMap);
      await apiSetChatMessages(
        [{ message_id: newest.message_id, data: nextData, message: newText }],
        { refresh: 'affected' }
      );
      await apiDeleteChatMessages(olders.map((f) => f.message_id), { refresh: 'affected' });
    }

    const afterLastId = apiGetChatMessages(-1, allOpts)?.[0]?.message_id || 0;
    const afterStartId = Math.max(1, afterLastId - 20);
    const afterMsgs = afterLastId >= 1 ? apiGetChatMessages(`${afterStartId}-${afterLastId}`, allOpts) || [] : [];
    const ownerFix = [];
    const floorIdByGlobalId = new Map();
    for (const msg of afterMsgs) {
      if (!fxIsOwnedFeixunFloor(msg)) continue;
      if (msg.data.fx_owner_floor_id !== msg.message_id) {
        msg.data.fx_owner_floor_id = msg.message_id;
        ownerFix.push({ message_id: msg.message_id, data: msg.data });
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
 main
}
