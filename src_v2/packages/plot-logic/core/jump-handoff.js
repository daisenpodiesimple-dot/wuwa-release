/**
 * @file jump-handoff.js
 * @description 跨版本/跨幕剧情跳转衔接（过渡指令生成、输入框写入与 WUWA_WB_CTRL 临时蓝灯安全桥接）
 */

import { ALLOWED_GLOBAL_KEYS } from '../../../shared/contracts/registry.js';
import { buildForceAdvanceInputPrompt } from '../data/attitude-prompts.js';
import { getHostWin, getSendTextareaEl, setSendTextareaValue, toast } from './host-env.js';
import {
  computeJumpContextPlan,
  computeSkippedVersions,
  formatLeadingPartRangeLabels,
  normalizeVersionStr,
} from './jump-plan.js';

export { computeJumpContextPlan, computeSkippedVersions };

const TEMP_SUMMARIES_CHANGED_EVENT = 'wuwa:wb-temp-summaries-changed';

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
    skippedLeadingParts = [],
    skippedParts = [],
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

  const rawLeading = Array.isArray(skippedLeadingParts) && skippedLeadingParts.length > 0
    ? skippedLeadingParts
    : Array.isArray(skippedParts)
      ? skippedParts
      : [];
  const leadingLabels = formatLeadingPartRangeLabels(rawLeading);

  const lines = ['[剧情跳转衔接]'];
  const fromPart = cleanFrom ? `从「${cleanFrom}」` : '';
  const scenePart = cleanScene ? `，起始场景定于「${cleanScene}」` : '';
  lines.push(`剧情进度已${fromPart}切换至 ${targetLabel}${scenePart}。`);

  const spanSegments = [];
  if (normalizedSkipped.length > 0) spanSegments.push(normalizedSkipped.join('、'));
  if (leadingLabels.length > 0) spanSegments.push(leadingLabels.join('、'));
  if (spanSegments.length > 0) {
    lines.push(
      `期间跨越的 ${spanSegments.join(' 及 ')} 阶段经历已按既定历程平稳过渡完毕，相关人物记忆与当前处境自然顺延至本节点。`
    );
  }
  if (cleanCompNote) {
    lines.push(`支线行程备注：${cleanCompNote}`);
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
 * 通知 worldbook-ctrl 临时开启跳过版本/前置分幕蓝灯（兼容旧 string[] 与新 { versions, parts }）
 * @param {string[] | { versions?: string[], parts?: Array<Record<string, any>>, skippedFullVersions?: string[], skippedLeadingParts?: Array<Record<string, any>> }} payload
 * @param {{ ttlRounds?: number, sourceLabel?: string }} [opts]
 */
export async function activateSkippedSummaries(payload, opts = {}) {
  const ctrl = resolveWbCtrlBridge();
  if (!ctrl || typeof ctrl.activateTempJumpSummaries !== 'function') {
    return { ok: false, unavailable: true, activatedCount: 0, activatedNames: [], versions: [] };
  }
  try {
    let forwardPayload;
    if (Array.isArray(payload)) {
      forwardPayload = payload;
    } else if (payload && typeof payload === 'object') {
      const versions = Array.isArray(payload.versions)
        ? payload.versions
        : Array.isArray(payload.skippedFullVersions)
          ? payload.skippedFullVersions
          : [];
      const parts = Array.isArray(payload.parts)
        ? payload.parts
        : Array.isArray(payload.skippedLeadingParts)
          ? payload.skippedLeadingParts
          : [];
      const exactStories = Array.isArray(payload.exactStories) ? payload.exactStories : [];
      forwardPayload = { versions, parts, exactStories };
    } else {
      forwardPayload = [];
    }
    const res = await ctrl.activateTempJumpSummaries(forwardPayload, opts);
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

/**
 * 提取强制推进前正在演绎章节的精确世界书条目定位信息（支持主线幕次与支线幕次）
 */
export function buildForceAdvancePrevSpec(activeInfo, companionList = []) {
  if (!activeInfo) return null;
  if (activeInfo.activeCompanion) {
    const ch = activeInfo.activeCompanion.character;
    const comp = (companionList || []).find((c) => c.character === ch) || null;
    const curStep = Math.max(0, Number(activeInfo.activeCompanion.stepIdx) || 0);
    const stepObj = comp?.steps?.[curStep] || comp?.parts?.[curStep] || comp?.acts?.[curStep] || null;
    const partNum = Number(stepObj?.origPartNum) || curStep + 1;
    return {
      version: comp?.sourceVer || activeInfo.activeCompanion.sourceVer || '',
      partNum,
      weightPartNum: partNum,
      kind: 'side',
      displayText: activeInfo.displayStr || '',
    };
  }
  if (!activeInfo.isPostScript && activeInfo.activeMainRow) {
    const row = activeInfo.activeMainRow;
    const partNum = Number(row.p) || Number(row.pi) + 1 || 1;
    return {
      version: row.version || '',
      partNum,
      weightPartNum: Number(row.weightPartNum) || partNum,
      kind: 'main',
      displayText: activeInfo.displayStr || '',
    };
  }
  return null;
}

/**
 * 强制推进桥接：过渡期间临时开启上一章节蓝灯（1 轮后自动关闭），并将过渡提示词填入酒馆输入框等待用户发送
 */
export async function applyForceAdvanceTransition({ prevSpec, fromTitle = '', toTitle = '', ctx }) {
  let wbResult = null;
  if (prevSpec) {
    wbResult = await activateSkippedSummaries(
      { exactStories: [prevSpec] },
      { ttlRounds: 1, sourceLabel: `强制推进:${fromTitle || prevSpec.version}` }
    );
    ctx?.onTempSummariesUpdated?.(getSkippedSummariesState());
  }
  const promptText = buildForceAdvanceInputPrompt({ fromTitle, toTitle });
  const inputResult = injectPromptToChatInput(promptText, { mode: 'append' });
  if (inputResult?.ok) {
    toast('success', '已开启双章节过渡并填入提示词，请直接发送');
    ctx?.closePlotTrail?.({ restoreFocus: false });
  } else {
    ctx?.announce?.('已开启过渡双章节，但未找到酒馆输入框，请手动输入过渡指令。');
  }
  return { wbResult, inputResult, promptText };
}
