/**
 * @file oracle-mvu-patch.js
 * @description 故事神谕 MVU 补丁体检、原生 Mvu.parseMessage -> calculateStoryLogic -> replaceMvuData 落盘与 3 步撤销栈
 */

import {
  getMvuApi,
  applyHostStoryLogic,
  markUserNpcRoverEdit,
  markUserIdentityEdit,
} from '../../../shared/contracts/mvu-keys.js';
import {
  getHostWin,
  apiGetChatMessages,
  apiGetLastMessageId,
} from './host-env.js';
import { STORE_LOCK_DOMAINS, createChatVarRepo } from './services/store-kit.js';
import { mutateMvu } from './services/mvu-bridge.js';
import { createPrefixedId } from './services/text-id-kit.js';

const ORACLE_UNDO_KEY = 'fx_oracle_undo_stack';
const MAX_UNDO_STEPS = 3;
const VALID_OPS = new Set(['replace', 'add', 'remove', 'move']);
const OP_SYNONYMS = { set: 'replace', update: 'replace', insert: 'add', delete: 'remove', del: 'remove' };

const READONLY_EXACT_PATHS = new Set([
  '/_storyState',
  '/剧情权重',
  '/剧情/剧情权重',
  '/剧情/剧情显示',
  '/剧情/是否为后日谈',
  '/剧情/已完成伴星',
  '/剧情/当前伴星',
  '/玩家/_贝币账本',
]);

function decodePtrSegment(seg) {
  return seg.replace(/~1/g, '/').replace(/~0/g, '~');
}

export function getValueByJsonPointer(obj, pointer) {
  if (!obj || typeof obj !== 'object' || typeof pointer !== 'string' || !pointer.startsWith('/')) {
    return undefined;
  }
  const parts = pointer.slice(1).split('/').map(decodePtrSegment);
  let cur = obj;
  for (const seg of parts) {
    if (cur == null || typeof cur !== 'object') return undefined;
    cur = Array.isArray(cur) ? cur[Number(seg)] : cur[seg];
  }
  return cur;
}

export function isReadonlyPatchPath(pathStr) {
  const p = String(pathStr || '').trim();
  if (!p || !p.startsWith('/')) return true;
  if (READONLY_EXACT_PATHS.has(p)) return true;
  if (p.startsWith('/剧情/已完成伴星/')) return true;
  const segs = p.slice(1).split('/').map(decodePtrSegment);
  return segs.some((seg) => seg.startsWith('_'));
}

/**
 * 从 AI 回复中提取唯一 <UpdateVariable> 区块，检测双块并解析/体检 <JSONPatch>
 */
export function extractAndInspectPatch(rawText, currentStatData) {
  const text = String(rawText || '');
  const allBlocks = [...text.matchAll(/<UpdateVariable\b[^>]*>[\s\S]*?<\/UpdateVariable>/gi)];
  if (allBlocks.length === 0) {
    return { found: false, doubleBlock: false, ops: [], dropped: [], rawBlock: '' };
  }
  if (allBlocks.length >= 2) {
    return { found: true, doubleBlock: true, ops: [], dropped: [], rawBlock: '' };
  }

  const rawBlock = allBlocks[0][0];
  const patchMatches = [...rawBlock.matchAll(/<JSONPatch\b[^>]*>([\s\S]*?)<\/JSONPatch>/gi)];
  if (patchMatches.length === 0) {
    return { found: true, doubleBlock: false, ops: [], dropped: ['缺少 <JSONPatch> 内容'], rawBlock };
  }
  if (patchMatches.length >= 2) {
    return { found: true, doubleBlock: true, ops: [], dropped: [], rawBlock };
  }

  let jsonText = patchMatches[0][1].trim();
  jsonText = jsonText.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();

  let arr;
  try {
    arr = JSON.parse(jsonText);
  } catch {
    return { found: true, doubleBlock: false, ops: [], dropped: ['JSONPatch 格式解析失败'], rawBlock };
  }
  if (!Array.isArray(arr)) {
    return { found: true, doubleBlock: false, ops: [], dropped: ['JSONPatch 必须是数组'], rawBlock };
  }

  const ops = [];
  const dropped = [];
  for (const rawOp of arr) {
    if (!rawOp || typeof rawOp !== 'object') continue;
    let op = String(rawOp.op || '').trim().toLowerCase();
    if (OP_SYNONYMS[op]) op = OP_SYNONYMS[op];
    if (!VALID_OPS.has(op)) {
      dropped.push(`不支持的操作 "${rawOp.op}"（${rawOp.path || ''}）`);
      continue;
    }

    let path = String(rawOp.path || '').trim();
    if (path.startsWith('/stat_data/')) path = path.slice('/stat_data'.length);
    if (path.length > 1 && path.endsWith('/')) path = path.replace(/\/+$/, '');
    if (!path.startsWith('/')) path = '/' + path.replace(/^\.+/, '').replace(/\./g, '/');

    if (isReadonlyPatchPath(path)) {
      dropped.push(`已拦截只读字段 ${path}`);
      continue;
    }

    const clean = { op, path };
    if (op === 'move') {
      let from = String(rawOp.from || '').trim();
      if (from.startsWith('/stat_data/')) from = from.slice('/stat_data'.length);
      if (!from || isReadonlyPatchPath(from)) {
        dropped.push(`move 来源非法：${from}`);
        continue;
      }
      clean.from = from;
    } else if (op !== 'remove') {
      clean.value = rawOp.value;
    }

    const oldVal = currentStatData ? getValueByJsonPointer(currentStatData, path) : undefined;
    ops.push({ ...clean, oldVal });
  }

  return { found: true, doubleBlock: false, ops, dropped, rawBlock };
}

function captureLatestFloorPin() {
  const floorId = apiGetLastMessageId();
  if (floorId < 0) return { floorId: -1, swipeId: -1 };
  let swipeId = 0;
  try {
    const msg = apiGetChatMessages(floorId, { role: 'all', hide_state: 'all', include_swipes: false })?.[0];
    if (msg && typeof msg.swipe_id === 'number') swipeId = msg.swipe_id;
  } catch { /* ignore */ }
  return { floorId, swipeId };
}

function stripDerivedForCmp(mvuData) {
  if (!mvuData || typeof mvuData !== 'object') return '';
  try {
    return JSON.stringify(mvuData.stat_data || {});
  } catch {
    return '';
  }
}

function refreshHostMvuStatusBar(floorId) {
  const hw = getHostWin();
  try {
    const mvu = getMvuApi();
    if (mvu?.events?.VARIABLE_UPDATE_ENDED && typeof eventEmit === 'function') {
      eventEmit(mvu.events.VARIABLE_UPDATE_ENDED);
    }
  } catch { /* ignore */ }
  try {
    if (hw && typeof hw.refreshMessageBar === 'function' && floorId >= 0) {
      hw.refreshMessageBar(floorId);
    }
  } catch { /* ignore */ }
}

const oracleUndoRepo = createChatVarRepo(ORACLE_UNDO_KEY, () => [], {
  domain: STORE_LOCK_DOMAINS.ORACLE,
  normalize: (raw) => (Array.isArray(raw) ? raw.slice(-MAX_UNDO_STEPS) : []),
});

export function getOracleUndoStack() {
  return oracleUndoRepo.read();
}

export async function clearOracleUndoStack() {
  await oracleUndoRepo.write([]);
}

/**
 * 走 MVU 原生管线应用补丁：Mvu.parseMessage -> calculateStoryLogic -> mutateMvu (Mvu.replaceMvuData)
 */
export async function applyOracleJsonPatch(ops, summary = '', entryId = '') {
  const list = Array.isArray(ops) ? ops : [];
  if (!list.length) throw new Error('没有可应用的变量修改项');

  const mvu = getMvuApi();
  if (!mvu || typeof mvu.parseMessage !== 'function' || typeof mvu.replaceMvuData !== 'function') {
    throw new Error('未检测到 MVU 接口，无法应用修改');
  }

  const pinBefore = captureLatestFloorPin();
  if (pinBefore.floorId < 0) throw new Error('当前没有可写入的聊天楼层');

  const cleanOps = list.map(({ op, path, value, from }) => {
    const item = { op, path };
    if (op === 'move') item.from = from;
    else if (op !== 'remove') item.value = value;
    return item;
  });

  const patchBlock = `<UpdateVariable>\n<JSONPatch>\n${JSON.stringify(cleanOps, null, 2)}\n</JSONPatch>\n</UpdateVariable>`;
  let touchedNpc = false;
  let touchedIdentity = false;
  for (const item of cleanOps) {
    if (/NPC漂泊者/i.test(item.path)) touchedNpc = true;
    if (/玩家\/身份与额外设定/.test(item.path)) touchedIdentity = true;
  }

  let snapshot = null;
  const mvuRes = await mutateMvu(
    async (_statData, curData) => {
      snapshot = JSON.parse(JSON.stringify(curData));
      const parsedData = await mvu.parseMessage(patchBlock, JSON.parse(JSON.stringify(curData)));
      if (!parsedData || !parsedData.stat_data) {
        throw new Error('补丁未被 MVU 解析出有效结果，未写入');
      }

      if (touchedNpc) markUserNpcRoverEdit();
      if (touchedIdentity) markUserIdentityEdit();
      parsedData.stat_data = applyHostStoryLogic(parsedData.stat_data) || parsedData.stat_data;

      if (stripDerivedForCmp(parsedData) === stripDerivedForCmp(snapshot)) {
        return { commit: false, result: { unchanged: true } };
      }

      const pinAfter = captureLatestFloorPin();
      if (pinAfter.floorId !== pinBefore.floorId || pinAfter.swipeId !== pinBefore.swipeId) {
        throw new Error('应用期间楼层或页面已切换，已取消写入');
      }

      Object.keys(curData).forEach((k) => {
        if (!(k in parsedData)) delete curData[k];
      });
      Object.assign(curData, parsedData);
      return { unchanged: false };
    },
    { messageId: pinBefore.floorId, applyStoryLogic: false, emitUpdate: true, source: 'terminal' }
  );

  if (mvuRes.skipped && mvuRes.result?.unchanged) {
    return { applied: 0, unchanged: true, floorId: pinBefore.floorId };
  }
  if (!mvuRes.ok) {
    if (mvuRes.reason === 'missing_stat_data') {
      throw new Error('当前楼层未读取到 MVU 变量状态');
    }
    throw (mvuRes.error instanceof Error ? mvuRes.error : new Error('MVU 变量写回失败'));
  }

  await oracleUndoRepo.mutate((stack) => {
    stack.push({
      id: createPrefixedId('undo'),
      entryId: String(entryId || ''),
      floorId: pinBefore.floorId,
      swipeId: pinBefore.swipeId,
      ts: Date.now(),
      summary: summary || `应用 ${cleanOps.length} 项修改`,
      snapshot,
    });
    return stack.slice(-MAX_UNDO_STEPS);
  });
  refreshHostMvuStatusBar(pinBefore.floorId);

  return { applied: cleanOps.length, unchanged: false, floorId: pinBefore.floorId };
}

/**
 * 撤销最近一次应用（校验楼层号与 swipe_id 一致后恢复）
 */
export async function undoLastOraclePatch() {
  const stack = getOracleUndoStack();
  if (!stack.length) return { ok: false, reason: '没有可撤销的记录' };

  const top = stack[stack.length - 1];
  const curPin = captureLatestFloorPin();
  if (curPin.floorId !== top.floorId || curPin.swipeId !== top.swipeId) {
    return {
      ok: false,
      reason: `上次修改在第 #${top.floorId} 楼（当前在第 #${curPin.floorId} 楼），楼层或页面已变化，无法直接撤销`,
    };
  }

  const mvu = getMvuApi();
  if (!mvu || typeof mvu.replaceMvuData !== 'function') {
    return { ok: false, reason: '未检测到 MVU 接口' };
  }

  const mvuRes = await mutateMvu(
    (_statData, curData) => {
      const snap = JSON.parse(JSON.stringify(top.snapshot));
      Object.keys(curData).forEach((k) => {
        if (!(k in snap)) delete curData[k];
      });
      Object.assign(curData, snap);
      return true;
    },
    { messageId: top.floorId, applyStoryLogic: false, emitUpdate: true, source: 'terminal' }
  );
  if (!mvuRes.ok || mvuRes.skipped) {
    return {
      ok: false,
      reason: mvuRes.reason === 'missing_stat_data' ? '当前楼层未读取到 MVU 变量状态' : '撤销变量写回失败',
    };
  }

  const nextStack = await oracleUndoRepo.mutate((cur) => {
    cur.pop();
    return cur;
  });
  refreshHostMvuStatusBar(top.floorId);
  return { ok: true, summary: top.summary, entryId: top.entryId || '', remaining: nextStack.length };
}
