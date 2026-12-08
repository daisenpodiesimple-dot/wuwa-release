/**
 * @file jump-handoff.js
 * @description 跨版本剧情跳转衔接纯逻辑（跳过版本推导、过渡指令生成、输入框写入与 WUWA_WB_CTRL 梗概蓝灯安全桥接）
 */

import { ALLOWED_GLOBAL_KEYS } from '../../../shared/contracts/registry.js';
import { COMPANION_TITLE_RE, compareVersionStr } from '../../../shared/contracts/companion.js';
import { getStoryMap } from '../data/story-db.js';
import { getHostWin, getSendTextareaEl, setSendTextareaValue } from './host-env.js';

const TEMP_SUMMARIES_CHANGED_EVENT = 'wuwa:wb-temp-summaries-changed';
const EXCLUDED_MAINLINE_VERSIONS = new Set(['1.4']);

function normalizeVersionStr(raw) {
  return String(raw ?? '')
    .replace(/^v/i, '')
    .trim();
}

function isCompanionRow(row) {
  if (!row || typeof row !== 'object') return false;
  if (row.kind === '伴星') return true;
  return COMPANION_TITLE_RE.test(String(row.title || ''));
}

function buildOrderedVersionList(storyRows) {
  const source = Array.isArray(storyRows) && storyRows.length > 0 ? storyRows : getStoryMap();
  if (!Array.isArray(source) || source.length === 0) return [];

  // 兼容直接传入 STORY_MAP ({ version, parts })
  if (Array.isArray(source[0]?.parts)) {
    const out = [];
    const seen = new Set();
    source.forEach((verObj, idx) => {
      const version = normalizeVersionStr(verObj?.version);
      if (!version || EXCLUDED_MAINLINE_VERSIONS.has(version) || seen.has(version)) return;
      const parts = Array.isArray(verObj.parts) ? verObj.parts : [];
      if (parts.length === 0) return;
      const allComp = parts.every((p) => COMPANION_TITLE_RE.test(String(p || '')));
      if (allComp) return;
      seen.add(version);
      out.push({ version, rawVi: idx, maxPartIdx: Math.max(0, parts.length - 1) });
    });
    return out;
  }

  // 标准 buildMainlineRows 行列表 ({ version, vi, pi, p, kind, title })
  const grouped = new Map();
  for (const row of source) {
    if (!row || typeof row !== 'object') continue;
    const version = normalizeVersionStr(row.version);
    if (!version || EXCLUDED_MAINLINE_VERSIONS.has(version)) continue;
    if (isCompanionRow(row)) continue;

    const partIdx = Number.isFinite(Number(row.pi))
      ? Math.max(0, Number(row.pi))
      : Number.isFinite(Number(row.p))
        ? Math.max(0, Number(row.p) - 1)
        : 0;
    const rawVi = Number.isFinite(Number(row.vi)) ? Number(row.vi) : null;

    let g = grouped.get(version);
    if (!g) {
      g = { version, rawVi, maxPartIdx: partIdx };
      grouped.set(version, g);
    } else {
      if (partIdx > g.maxPartIdx) g.maxPartIdx = partIdx;
      if (g.rawVi === null && rawVi !== null) g.rawVi = rawVi;
    }
  }

  return [...grouped.values()].sort((a, b) => {
    if (a.rawVi !== null && b.rawVi !== null && a.rawVi !== b.rawVi) return a.rawVi - b.rawVi;
    return compareVersionStr(a.version, b.version);
  });
}

function resolveVersionEntryIndex(info, versionList) {
  if (!info || typeof info !== 'object' || versionList.length === 0) {
    return { idx: -1, entry: null, forceFinishedFrom: false };
  }
  const ver = normalizeVersionStr(info.version);
  if (ver) {
    const exactIdx = versionList.findIndex((e) => e.version === ver);
    if (exactIdx >= 0) {
      return { idx: exactIdx, entry: versionList[exactIdx], forceFinishedFrom: false };
    }
    // 兼容历史 1.4 仅含伴星版本：等价锚定至其前一主线版本完结态
    if (EXCLUDED_MAINLINE_VERSIONS.has(ver)) {
      let anchorIdx = -1;
      for (let i = 0; i < versionList.length; i++) {
        if (compareVersionStr(versionList[i].version, ver) < 0) anchorIdx = i;
      }
      if (anchorIdx >= 0) {
        return { idx: anchorIdx, entry: versionList[anchorIdx], forceFinishedFrom: true };
      }
    }
  }

  const rawMajor = Number(info.majorVerIdx);
  if (Number.isInteger(rawMajor) && rawMajor >= 0) {
    const byRawVi = versionList.findIndex((e) => e.rawVi === rawMajor);
    const idx = byRawVi >= 0 ? byRawVi : rawMajor < versionList.length ? rawMajor : -1;
    if (idx >= 0) {
      return { idx, entry: versionList[idx], forceFinishedFrom: false };
    }
  }
  return { idx: -1, entry: null, forceFinishedFrom: false };
}

/**
 * 计算从 fromInfo 正向跳转到 toInfo 时所跨越的主线版本号数组（去重按顺序，排除 1.4 等仅伴星版本）
 * @param {{ majorVerIdx?: number, partIdx?: number, isPostScript?: boolean, version?: string }} fromInfo
 * @param {{ majorVerIdx?: number, partIdx?: number, isPostScript?: boolean, version?: string }} toInfo
 * @param {Array<Record<string, any>>} [storyRows]
 * @returns {string[]}
 */
export function computeSkippedVersions(fromInfo, toInfo, storyRows) {
  const versionList = buildOrderedVersionList(storyRows);
  if (versionList.length === 0) return [];

  const fromRes = resolveVersionEntryIndex(fromInfo, versionList);
  const toRes = resolveVersionEntryIndex(toInfo, versionList);
  if (fromRes.idx < 0 || toRes.idx < 0) return [];
  if (toRes.idx < fromRes.idx) return [];
  if (toRes.idx === fromRes.idx) {
    if (
      !fromRes.forceFinishedFrom &&
      !toRes.forceFinishedFrom &&
      !fromInfo?.isPostScript &&
      toInfo?.isPostScript === true &&
      !EXCLUDED_MAINLINE_VERSIONS.has(toRes.entry.version)
    ) {
      return [toRes.entry.version];
    }
    return [];
  }

  const skipped = [];
  const seen = new Set();
  const pushVer = (ver) => {
    if (ver && !seen.has(ver)) {
      seen.add(ver);
      skipped.push(ver);
    }
  };

  const fromPartIdx = Number.isFinite(Number(fromInfo?.partIdx))
    ? Math.max(0, Number(fromInfo.partIdx))
    : 0;
  const fromFinished =
    fromRes.forceFinishedFrom ||
    Boolean(fromInfo?.isPostScript) ||
    fromPartIdx >= fromRes.entry.maxPartIdx;

  if (!fromFinished) {
    pushVer(fromRes.entry.version);
  }
  for (let i = fromRes.idx + 1; i < toRes.idx; i++) {
    pushVer(versionList[i].version);
  }
  if (toInfo?.isPostScript === true) {
    pushVer(toRes.entry.version);
  }

  return skipped;
}

/**
 * 生成克制自然的剧情跳转过渡指令文本（供用户预览/微调并填入输入框发送）
 */
export function buildJumpTransitionCommand(params = {}) {
  const {
    fromLabel = '',
    toVersion = '',
    toTitle = '',
    toPartNum,
    toIsPostScript = false,
    targetScene = '',
    skippedVersions = [],
    companionNote = '',
  } = params || {};

  const verNorm = normalizeVersionStr(toVersion);
  const cleanFrom = String(fromLabel || '').trim();
  const cleanTitle = String(toTitle || '').trim();
  const cleanScene = String(targetScene || '').replace(/::+$/, '').trim();
  const cleanCompNote = String(companionNote || '').trim();
  const partNum =
    !toIsPostScript && Number.isFinite(Number(toPartNum)) && Number(toPartNum) >= 1
      ? Math.floor(Number(toPartNum))
      : 0;

  const verPrefix = verNorm ? `v${verNorm}` : '';
  const partSegment = partNum ? ` Part ${partNum}` : '';
  const titleSegment = cleanTitle ? `《${cleanTitle}》` : '';
  const psSegment = toIsPostScript ? '（后日谈）' : '';
  const targetLabel = `${verPrefix}${partSegment}${titleSegment}${psSegment}`.trim() || '目标章节';

  const normalizedSkipped = [];
  const seen = new Set();
  for (const raw of Array.isArray(skippedVersions) ? skippedVersions : []) {
    const v = normalizeVersionStr(raw);
    if (!v || seen.has(v)) continue;
    seen.add(v);
    normalizedSkipped.push(`v${v}`);
  }

  const lines = ['[剧情跳转衔接]'];
  const fromPart = cleanFrom ? `从「${cleanFrom}」` : '';
  const scenePart = cleanScene ? `，起始场景定于「${cleanScene}」` : '';
  lines.push(`剧情进度已${fromPart}切换至 ${targetLabel}${scenePart}。`);

  if (normalizedSkipped.length > 0) {
    lines.push(
      `期间跨越的 ${normalizedSkipped.join('、')} 阶段经历已按既定历程平稳过渡完毕，相关人物记忆与当前处境自然顺延至本节点。`
    );
  }
  if (cleanCompNote) {
    lines.push(`伴星行程备注：${cleanCompNote}`);
  }
  if (toIsPostScript) {
    lines.push(
      `请直接承接 ${targetLabel} 的日常氛围，${cleanScene ? `从「${cleanScene}」` : '从该阶段开端'}自然展开后续剧情互动。`
    );
  } else {
    lines.push(
      `请直接以 ${targetLabel}${cleanScene ? ` 的「${cleanScene}」为起点` : ' 的开端'}自然承接，展开下一段剧情。`
    );
  }

  return lines.join('\n');
}

/**
 * 安全将过渡指令写入酒馆输入框 `#send_textarea`
 * @param {string} text
 * @param {{ mode?: 'replace' | 'append' }} [opts]
 * @returns {{ ok: boolean, reason?: string, mode?: 'replace' | 'append', value?: string }}
 */
export function injectPromptToChatInput(text, opts = {}) {
  const incoming = String(text ?? '').trim();
  if (!incoming) {
    return { ok: false, reason: '过渡指令内容为空' };
  }
  const el = getSendTextareaEl();
  if (!el) {
    return { ok: false, reason: '未找到酒馆对话输入框 (#send_textarea)' };
  }
  const mode = opts?.mode === 'replace' ? 'replace' : 'append';
  const current = String(el.value || '');
  const nextVal =
    mode === 'replace' || current.trim() === ''
      ? incoming
      : `${current.replace(/\s+$/, '')}\n\n${incoming}`;
  const res = setSendTextareaValue(nextVal, { focus: true });
  if (!res.ok) return res;
  return { ok: true, mode, value: res.value };
}

function resolveWbCtrlBridge() {
  const key = ALLOWED_GLOBAL_KEYS.WUWA_WB_CTRL;
  const targets = [
    getHostWin(),
    typeof window !== 'undefined' ? window : null,
    typeof globalThis !== 'undefined' ? globalThis : null,
  ];
  for (const target of targets) {
    try {
      const api = target?.[key];
      if (api && typeof api === 'object' && typeof api.activateTempJumpSummaries === 'function') {
        return api;
      }
    } catch {
      // ignore cross-origin
    }
  }
  return null;
}

function makeEmptySummaryState(unavailable = false) {
  return {
    active: false,
    ...(unavailable ? { unavailable: true } : {}),
    uids: [],
    names: [],
    versions: [],
    armedAtDepth: 0,
    expireAtDepth: 0,
    sourceLabel: '',
  };
}

/**
 * 通知 worldbook-ctrl 临时开启跳过版本的剧情梗概蓝灯
 * @param {string[]} skippedVersions
 * @param {{ ttlRounds?: number, sourceLabel?: string }} [opts]
 */
export async function activateSkippedSummaries(skippedVersions, opts = {}) {
  const ctrl = resolveWbCtrlBridge();
  if (!ctrl || typeof ctrl.activateTempJumpSummaries !== 'function') {
    return { ok: false, unavailable: true, activatedCount: 0, activatedNames: [], versions: [] };
  }
  try {
    const versions = Array.isArray(skippedVersions) ? skippedVersions : [];
    const res = await ctrl.activateTempJumpSummaries(versions, opts);
    return res || { ok: false, activatedCount: 0, activatedNames: [], versions: [] };
  } catch (err) {
    return { ok: false, error: err?.message || String(err), activatedCount: 0, activatedNames: [], versions: [] };
  }
}

/**
 * 通知 worldbook-ctrl 立即恢复临时梗概蓝灯回原绿灯态
 */
export async function clearSkippedSummaries() {
  const ctrl = resolveWbCtrlBridge();
  if (!ctrl || typeof ctrl.clearTempJumpSummaries !== 'function') {
    return { ok: false, unavailable: true, restoredCount: 0 };
  }
  try {
    const res = await ctrl.clearTempJumpSummaries();
    return res || { ok: true, restoredCount: 0 };
  } catch (err) {
    return { ok: false, error: err?.message || String(err), restoredCount: 0 };
  }
}

/**
 * 读取当前临时梗概蓝灯状态快照
 */
export function getSkippedSummariesState() {
  const ctrl = resolveWbCtrlBridge();
  if (!ctrl || typeof ctrl.getTempJumpSummaryState !== 'function') {
    return makeEmptySummaryState(true);
  }
  try {
    const state = ctrl.getTempJumpSummaryState();
    if (!state || typeof state !== 'object') return makeEmptySummaryState(false);
    const uids = Array.isArray(state.uids) ? [...state.uids] : [];
    return {
      active: Boolean(state.active ?? uids.length > 0),
      uids,
      names: Array.isArray(state.names) ? [...state.names] : [],
      versions: Array.isArray(state.versions) ? [...state.versions] : [],
      armedAtDepth: Number(state.armedAtDepth) || 0,
      expireAtDepth: Number(state.expireAtDepth) || 0,
      sourceLabel: String(state.sourceLabel || ''),
    };
  } catch {
    return makeEmptySummaryState(true);
  }
}

/**
 * 订阅宿主临时梗概蓝灯状态变更事件（供 UI 状态条实时刷新，返回退订函数）
 * @param {(state: ReturnType<typeof getSkippedSummariesState>, rawDetail: any) => void} listener
 * @returns {() => void}
 */
export function subscribeTempSummariesChanged(listener) {
  if (typeof listener !== 'function') return () => {};
  const hostWin = getHostWin();
  const target =
    hostWin && typeof hostWin.addEventListener === 'function'
      ? hostWin
      : typeof window !== 'undefined' && typeof window.addEventListener === 'function'
        ? window
        : null;
  if (!target) return () => {};

  const handler = (ev) => {
    try {
      listener(getSkippedSummariesState(), ev?.detail || null);
    } catch {
      // ignore
    }
  };
  target.addEventListener(TEMP_SUMMARIES_CHANGED_EVENT, handler);
  return () => {
    try {
      target.removeEventListener(TEMP_SUMMARIES_CHANGED_EVENT, handler);
    } catch {
      // ignore
    }
  };
}
