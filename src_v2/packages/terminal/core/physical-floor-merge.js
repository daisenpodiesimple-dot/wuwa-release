/**
 * @file physical-floor-merge.js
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
}
