/**
 * @file oracle-command-guard.js
 * @description 故事神谕剧情/支线指令补丁体检、路径归一化、只读防绕过与后日谈门禁校验
 */

import { resolveActiveStoryMap } from '../../../shared/contracts/story-shared.js';
import {
  SIDE_QUEST_PART_KEYS,
  getCurrentSideQuest,
  isCompanionCompleted,
  isSideQuestUnlocked,
  matchBuiltinSideQuestByVerPart,
  resolveSideQuestEntry,
} from '../../../shared/contracts/companion.js';
import { toSmartBool } from '../../../shared/utils/common.js';
import { resolveActiveCompanionMap, resolveCurrentChapterInfo } from './oracle-wb-helpers.js';

const VALID_OPS = new Set(['replace', 'add', 'remove', 'move']);
const OP_SYNONYMS = { set: 'replace', update: 'replace', insert: 'add', delete: 'remove', del: 'remove' };
const PURE_SIDE_VERSIONS = new Set(['1.4', '2.1', '2.3']);
const SIDE_CMD_KEY_BY_PATH = {
  '/指令/开启支线': '开启支线',
  '/指令/退出支线': '退出支线',
  '/指令/设置支线完成': '设置支线完成',
};
const LEGACY_CMD_PATH_ALIASES = {
  '/指令/开启伴星': '/指令/开启支线',
  '/指令/退出伴星': '/指令/退出支线',
  '/指令/设置伴星完成': '/指令/设置支线完成',
};
const MAIN_FLOW_CMD_LABELS = {
  '/指令/开启支线': '开启支线',
  '/指令/退出支线': '退出支线',
  '/指令/跳转版本_选项': '跳转版本_选项',
  '/指令/跳转版本': '跳转版本',
  '/指令/修改后日谈模式为': '修改后日谈模式为',
  '/指令/推进剧情': '推进剧情',
};
const READONLY_EXACT_PATHS = new Set([
  '/', '/指令', '/剧情', '/玩家', '/世界', '/角色', '/_storyState', '/剧情权重',
  '/已完成支线', '/已完成伴星', '/当前支线', '/当前伴星',
  '/剧情/剧情权重', '/剧情/剧情显示', '/剧情/是否为后日谈',
  '/剧情/已完成支线', '/剧情/当前支线',
  '/剧情/已完成伴星', '/剧情/当前伴星',
  '/玩家/_贝币账本',
]);
const READONLY_PREFIX_PATHS = [
  '/已完成支线/', '/已完成伴星/', '/当前支线/', '/当前伴星/',
  '/剧情/已完成支线/', '/剧情/已完成伴星/', '/剧情/当前支线/', '/剧情/当前伴星/',
];

function canonicalizeLegacyCmdPath(path) {
  if (Object.hasOwn(LEGACY_CMD_PATH_ALIASES, path)) return LEGACY_CMD_PATH_ALIASES[path];
  for (const [oldPath, newPath] of Object.entries(LEGACY_CMD_PATH_ALIASES)) {
    if (path.startsWith(`${oldPath}/`)) return newPath + path.slice(oldPath.length);
  }
  return path;
}

export function decodePtrSegment(seg) {
  return String(seg || '').replace(/~1/g, '/').replace(/~0/g, '~');
}

/**
 * 统一归一化 JSONPatch 路径（空串返 ''、点路径补 /、循环剥 /stat_data、去尾斜杠）
 * @param {any} rawPath
 * @returns {string}
 */
export function normalizePatchPath(rawPath) {
  let p = String(rawPath ?? '').trim();
  if (!p) return '';
  if (!p.startsWith('/')) p = '/' + p.replace(/^\.+/, '').replace(/\./g, '/');
  while (p === '/stat_data' || p.startsWith('/stat_data/')) {
    if (p === '/stat_data') {
      p = '/';
      break;
    }
    p = p.slice('/stat_data'.length) || '/';
  }
  return p.length > 1 ? p.replace(/\/+$/, '') || '/' : p;
}

export function isReadonlyPatchPath(pathStr) {
  const p = normalizePatchPath(pathStr);
  if (
    !p ||
    !p.startsWith('/') ||
    READONLY_EXACT_PATHS.has(p) ||
    READONLY_PREFIX_PATHS.some((pre) => p.startsWith(pre))
  ) {
    return true;
  }
  return p.slice(1).split('/').map(decodePtrSegment).some((seg) => seg.startsWith('_'));
}

export function sanitizeRawPatchOp(rawOp) {
  if (!rawOp || typeof rawOp !== 'object') return { ok: false, reason: '无效的补丁操作项' };
  let op = String(rawOp.op || '').trim().toLowerCase();
  if (OP_SYNONYMS[op]) op = OP_SYNONYMS[op];
  if (!VALID_OPS.has(op)) return { ok: false, reason: `不支持的操作 "${rawOp.op}"（${rawOp.path || ''}）` };

  const path = canonicalizeLegacyCmdPath(normalizePatchPath(rawOp.path));
  if (isReadonlyPatchPath(path)) return { ok: false, reason: `已拦截只读字段 ${path || '/'}` };

  const clean = { op, path };
  if (op === 'move') {
    const from = canonicalizeLegacyCmdPath(normalizePatchPath(rawOp.from));
    if (!from || isReadonlyPatchPath(from)) return { ok: false, reason: `move 来源非法：${from || '空'}` };
    if (path === '/指令' || path.startsWith('/指令/') || from === '/指令' || from.startsWith('/指令/')) {
      return { ok: false, reason: '指令字段不支持 move 操作' };
    }
    clean.from = from;
  } else if (op !== 'remove') {
    clean.value = rawOp.value;
  }

  if (path.startsWith('/指令/')) {
    const segs = path.slice(1).split('/');
    if (segs.length > 2) {
      return { ok: false, reason: `请直接操作 /指令/${segs[1] || '<指令名>'} 整值，禁止修改指令子路径` };
    }
  }
  return { ok: true, op: clean };
}

function getEffectiveMainState(statData) {
  const storyMap = resolveActiveStoryMap([]);
  const cur = resolveCurrentChapterInfo(statData, storyMap, []);
  const st = statData?._storyState || {};
  const hasActiveSide = Boolean(String(st.activeCompanion?.character || getCurrentSideQuest(statData) || '').trim());
  const rawPS = st.activeCompanion ? st.activeCompanion.returnMain?.isPostScript : (st.isPostScript ?? statData?.剧情?.是否为后日谈);
  return { hasActiveSide, effectiveMainPS: toSmartBool(rawPS, false), curMainVer: cur.mainlineVersion || st._anchorVer || '1.0' };
}

function checkSideQuestEntryGate(comp, statData) {
  if (!statData || typeof statData !== 'object') return '';
  const { effectiveMainPS, curMainVer } = getEffectiveMainState(statData);
  if (!effectiveMainPS) {
    return `主线剧情进行中无法开启支线「${comp.character}」，请先完成当前主线进入后日谈`;
  }
  const unlockVer = comp.unlockAtVer || comp.sourceVer || '1.0';
  if (!isCompanionCompleted(statData, comp.character) && !isSideQuestUnlocked(unlockVer, curMainVer, effectiveMainPS)) {
    return `需先完成 v${unlockVer} 主线进入后日谈后，才能开启支线「${comp.character}」`;
  }
  return '';
}

function hasMainlineVersion(ver, storyMap) {
  const activeMap = Array.isArray(storyMap) && storyMap.length > 0 ? storyMap : resolveActiveStoryMap([]);
  return activeMap.length > 0 ? activeMap.some((v) => v.version === ver) : !PURE_SIDE_VERSIONS.has(ver);
}

function findSideQuestByJumpTarget(jumpInput, companionMap, storyMap) {
  const match = String(jumpInput || '').trim().match(/v?(\d+\.\d+)(?:\s*(?:Part|P)\s*(\d+))?/i);
  if (!match) return null;
  const ver = match[1];
  const hasPart = Boolean(match[2]);
  const partNum = hasPart ? parseInt(match[2], 10) : 1;
  if (!hasPart && hasMainlineVersion(ver, storyMap)) return null;

  for (const comp of companionMap || []) {
    const steps = Array.isArray(comp?.steps) ? comp.steps : [];
    const idx = steps.findIndex((s) => s.sourceVer === ver && Number(s.origPartNum) === partNum);
    if (idx >= 0) return { comp, stepIdx: idx };
  }
  const byBuiltin = matchBuiltinSideQuestByVerPart(ver, partNum);
  if (!byBuiltin) return null;
  const comp = resolveSideQuestEntry(byBuiltin.character, companionMap) || byBuiltin;
  const idx = (SIDE_QUEST_PART_KEYS[byBuiltin.character] || []).indexOf(`${ver}/${partNum}`);
  return { comp, stepIdx: idx >= 0 ? idx : 0 };
}

function hasExistingCmdKey(statData, key) {
  return Boolean(statData?.指令 && Object.hasOwn(statData.指令, key) && statData.指令[key] !== undefined);
}

/**
 * 校验并归一化单条剧情/支线指令补丁；返回 { ok, op?, reason? }
 */
export function inspectStoryCommandOp(rawOp, statData, ctx = {}) {
  const sanitized = sanitizeRawPatchOp(rawOp);
  if (!sanitized.ok) return sanitized;
  const cleanOp = sanitized.op;
  const path = cleanOp.path;
  const companionMap = resolveActiveCompanionMap();
  const storyMap = resolveActiveStoryMap([]);

  if (cleanOp.op === 'remove' && Object.hasOwn(SIDE_CMD_KEY_BY_PATH, path)) {
    const key = SIDE_CMD_KEY_BY_PATH[path];
    return hasExistingCmdKey(statData, key)
      ? { ok: true, op: cleanOp }
      : { ok: false, reason: `指令「${key}」当前为空，无需移除` };
  }

  if (path === '/指令/开启支线') {
    if (cleanOp.value == null) return { ok: true, op: cleanOp };
    const rawVal = typeof cleanOp.value === 'string' ? { character: cleanOp.value } : cleanOp.value;
    const rawCh = String(rawVal?.character || '').trim();
    const comp = resolveSideQuestEntry(rawCh, companionMap);
    if (!comp) return { ok: false, reason: `未找到支线条目「${rawCh || '空'}」` };
    const gateErr = checkSideQuestEntryGate(comp, statData);
    if (gateErr) return { ok: false, reason: gateErr };
    const maxStep = Math.max(0, (comp.steps?.length || 1) - 1);
    const reqStep = parseInt(rawVal?.stepIdx, 10);
    const stepIdx = Number.isFinite(reqStep) ? Math.max(0, Math.min(reqStep, maxStep)) : 0;
    return {
      ok: true,
      op: { ...cleanOp, op: cleanOp.op === 'replace' ? 'add' : cleanOp.op, value: { character: comp.character, stepIdx } },
    };
  }

  if (path === '/指令/退出支线') {
    if (cleanOp.value == null) return { ok: true, op: cleanOp };
    if (typeof cleanOp.value !== 'object' && !toSmartBool(cleanOp.value, false)) {
      return { ok: true, op: { ...cleanOp, op: cleanOp.op === 'replace' ? 'add' : cleanOp.op, value: null } };
    }
    if (statData && !getEffectiveMainState(statData).hasActiveSide) {
      return { ok: false, reason: '当前未处于支线任务中，无需退出支线' };
    }
    const markCompleted = typeof cleanOp.value === 'object' ? toSmartBool(cleanOp.value.markCompleted, false) : false;
    return { ok: true, op: { ...cleanOp, op: cleanOp.op === 'replace' ? 'add' : cleanOp.op, value: { markCompleted } } };
  }

  if (path === '/指令/设置支线完成') {
    if (cleanOp.value == null) return { ok: true, op: cleanOp };
    const rawCh = String(cleanOp.value?.character || '').trim();
    const comp = resolveSideQuestEntry(rawCh, companionMap);
    if (!comp) return { ok: false, reason: `未找到支线条目「${rawCh || '空'}」` };
    return {
      ok: true,
      op: {
        ...cleanOp,
        op: cleanOp.op === 'replace' ? 'add' : cleanOp.op,
        value: { character: comp.character, completed: toSmartBool(cleanOp.value?.completed, false) },
      },
    };
  }

  if (path === '/指令/跳转版本' && cleanOp.op !== 'remove' && cleanOp.value != null && String(cleanOp.value).trim() !== '') {
    const sideHit = findSideQuestByJumpTarget(cleanOp.value, companionMap, storyMap);
    if (sideHit) {
      const gateErr = checkSideQuestEntryGate(sideHit.comp, statData);
      if (gateErr) return { ok: false, reason: gateErr };
      return { ok: true, op: { op: 'add', path: '/指令/开启支线', value: { character: sideHit.comp.character, stepIdx: sideHit.stepIdx } } };
    }
    const m = String(cleanOp.value).trim().match(/v?(\d+\.\d+)(?:\s*(?:Part|P)\s*(\d+))?/i);
    if (m) {
      return { ok: true, op: { ...cleanOp, value: m[2] ? `v${m[1]} Part ${parseInt(m[2], 10)}` : `v${m[1]}` } };
    }
  }

  if (path === '/指令/修改后日谈模式为' && cleanOp.op !== 'remove' && cleanOp.value !== null && cleanOp.value !== undefined) {
    if (statData && getEffectiveMainState(statData).hasActiveSide && !ctx.batchLeavesSide) {
      return { ok: false, reason: '支线任务进行中无法切换后日谈模式，请先完成或退出支线' };
    }
    if (typeof cleanOp.value !== 'boolean') return { ok: true, op: { ...cleanOp, value: toSmartBool(cleanOp.value, false) } };
  }

  if (path === '/指令/推进剧情' && cleanOp.op !== 'remove' && cleanOp.value !== null && cleanOp.value !== undefined) {
    if (typeof cleanOp.value !== 'boolean') return { ok: true, op: { ...cleanOp, value: toSmartBool(cleanOp.value, false) } };
  }

  return { ok: true, op: cleanOp };
}

/**
 * 判断已清洗的有效操作中是否包含主线跳转（仅主线 `/指令/跳转版本` 会协同消费 `修改后日谈模式为`）
 * @param {Array<Record<string, any>>} ops
 */
export function doesBatchLeaveSideQuest(ops) {
  const list = Array.isArray(ops) ? ops : [];
  const companionMap = resolveActiveCompanionMap();
  const storyMap = resolveActiveStoryMap([]);
  return list.some((item) => {
    if (!item || typeof item !== 'object' || item.op === 'remove') return false;
    if (normalizePatchPath(item.path) !== '/指令/跳转版本') return false;
    const rawVal = String(item.value ?? '').trim();
    if (!rawVal) return false;
    const m = rawVal.match(/v?(\d+\.\d+)(?:\s*(?:Part|P)\s*(\d+))?/i);
    if (!m || !hasMainlineVersion(m[1], storyMap)) return false;
    return !findSideQuestByJumpTarget(rawVal, companionMap, storyMap);
  });
}

export function isActiveMainFlowOp(opObj) {
  if (!opObj || opObj.op === 'remove') return false;
  const path = canonicalizeLegacyCmdPath(normalizePatchPath(opObj.path));
  if (!Object.hasOwn(MAIN_FLOW_CMD_LABELS, path)) return false;
  if (path === '/指令/推进剧情') return toSmartBool(opObj.value, false) === true;
  if (path === '/指令/跳转版本') return opObj.value != null && String(opObj.value).trim() !== '';
  return opObj.value !== null && opObj.value !== undefined;
}

function checkMainFlowBatchConflict(acceptedMainOps, nextOp) {
  if (!isActiveMainFlowOp(nextOp) || acceptedMainOps.length === 0) return '';
  const curLabel = MAIN_FLOW_CMD_LABELS[nextOp.path] || nextOp.path;
  if (acceptedMainOps.length === 1) {
    const prevPath = acceptedMainOps[0].path;
    const isMainJumpPair =
      (prevPath === '/指令/跳转版本' && nextOp.path === '/指令/修改后日谈模式为') ||
      (prevPath === '/指令/修改后日谈模式为' && nextOp.path === '/指令/跳转版本');
    if (isMainJumpPair) return '';
    return `同批指令冲突：已有「${MAIN_FLOW_CMD_LABELS[prevPath] || prevPath}」，不可同时执行「${curLabel}」`;
  }
  return `同批指令冲突：主流程切换指令过多，请勿同时下发「${curLabel}」`;
}

/**
 * 批量体检并过滤原始 JSONPatch 数组（严格在已清洗操作上计算协同与互斥门禁）
 */
export function inspectPatchBatchOps(rawOps, statData) {
  const arr = Array.isArray(rawOps) ? rawOps : [];
  const preEntries = arr.filter((r) => r && typeof r === 'object').map((r) => sanitizeRawPatchOp(r));
  const batchLeavesSide = doesBatchLeaveSideQuest(preEntries.filter((e) => e.ok).map((e) => e.op));

  const ops = [];
  const dropped = [];
  const acceptedMainOps = [];
  for (const entry of preEntries) {
    if (!entry.ok) { dropped.push(entry.reason); continue; }
    const checked = inspectStoryCommandOp(entry.op, statData, { batchLeavesSide });
    if (!checked.ok) { dropped.push(checked.reason || `已拦截不合规指令 ${entry.op.path}`); continue; }
    const conflictErr = checkMainFlowBatchConflict(acceptedMainOps, checked.op);
    if (conflictErr) { dropped.push(conflictErr); continue; }
    if (isActiveMainFlowOp(checked.op)) acceptedMainOps.push(checked.op);
    ops.push(checked.op);
  }
  return { ops, dropped };
}

/**
 * 落盘前针对最新 stat_data 复核整批指令操作（独立强制归一化、op 白名单、只读与同批互斥校验）
 */
export function validateCommandOpsBeforeApply(ops, statData) {
  const list = Array.isArray(ops) ? ops : [];
  const cleanPreOps = list.map((item) => {
    const sanitized = sanitizeRawPatchOp(item);
    if (!sanitized.ok) throw new Error(sanitized.reason);
    return sanitized.op;
  });

  const batchLeavesSide = doesBatchLeaveSideQuest(cleanPreOps);
  const out = [];
  const acceptedMainOps = [];
  for (const cleanOp of cleanPreOps) {
    const checked = inspectStoryCommandOp(cleanOp, statData, { batchLeavesSide });
    if (!checked.ok) throw new Error(checked.reason || `指令 ${cleanOp.path} 未通过剧情门禁校验`);
    const conflictErr = checkMainFlowBatchConflict(acceptedMainOps, checked.op);
    if (conflictErr) throw new Error(conflictErr);
    if (isActiveMainFlowOp(checked.op)) acceptedMainOps.push(checked.op);
    const nextOp = checked.op;
    out.push(Object.hasOwn(SIDE_CMD_KEY_BY_PATH, nextOp.path) && nextOp.op === 'replace' ? { ...nextOp, op: 'add' } : nextOp);
  }
  return out;
}
