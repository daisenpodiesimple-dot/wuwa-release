/**
 * @file jump-plan.js
 * @description 纯主线跳转区间分解引擎（跨版本整版跳过 + 同/跨版本前置分幕计算，严格排除 14 项支线）
 */

import { COMPANION_TITLE_RE, compareVersionStr } from '../../../shared/contracts/companion.js';
import { normalizeVersion } from '../../../shared/utils/common.js';
import { getStoryMap } from '../data/story-db.js';
import { resolveWeightPartNum } from './story-step-engine.js';

export const EXCLUDED_MAINLINE_VERSIONS = new Set(['1.4', '2.1', '2.3']);

const SIDE_QUEST_TITLE_RE =
  /边缘幻梦|邊緣幻夢|边缘行者|叶落无声|老人[“"']?鱼[”"']?海|唯你的长夏|璇心如月寄尘情/;

export function normalizeVersionStr(raw) {
  return normalizeVersion(raw);
}

export function isSideQuestRow(row) {
  if (!row || typeof row !== 'object') return false;
  if (row.kind === '伴星' || row.kind === '支线') return true;
  if (row.questType === 'character' || row.questType === 'side') return true;
  const title = String(row.title || '');
  if (COMPANION_TITLE_RE.test(title) || SIDE_QUEST_TITLE_RE.test(title)) return true;
  const ver = normalizeVersionStr(row.version);
  return EXCLUDED_MAINLINE_VERSIONS.has(ver);
}

function buildOrderedVersionList(storyRows) {
  const source = Array.isArray(storyRows) && storyRows.length > 0 ? storyRows : getStoryMap();
  if (!Array.isArray(source) || source.length === 0) return [];

  if (Array.isArray(source[0]?.parts)) {
    const out = [];
    const seen = new Set();
    source.forEach((verObj, idx) => {
      const version = normalizeVersionStr(verObj?.version);
      if (!version || EXCLUDED_MAINLINE_VERSIONS.has(version) || seen.has(version)) return;
      const rawParts = Array.isArray(verObj.parts) ? verObj.parts : [];
      if (rawParts.length === 0) return;
      const acts = [];
      rawParts.forEach((rawPart, partIdx) => {
        const title = typeof rawPart === 'object' ? String(rawPart?.title || '') : String(rawPart || '');
        if (COMPANION_TITLE_RE.test(title) || SIDE_QUEST_TITLE_RE.test(title)) return;
        acts.push({
          partIdx,
          partNum: partIdx + 1,
          weightPartNum: resolveWeightPartNum(verObj, partIdx),
          title,
        });
      });
      if (acts.length === 0) return;
      seen.add(version);
      out.push({ version, rawVi: idx, maxPartIdx: Math.max(0, acts.length - 1), acts });
    });
    return out;
  }

  const grouped = new Map();
  for (const row of source) {
    if (!row || typeof row !== 'object') continue;
    const version = normalizeVersionStr(row.version);
    if (!version || EXCLUDED_MAINLINE_VERSIONS.has(version)) continue;
    if (isSideQuestRow(row)) continue;

    const partIdx = Number.isFinite(Number(row.pi))
      ? Math.max(0, Number(row.pi))
      : Number.isFinite(Number(row.p))
        ? Math.max(0, Number(row.p) - 1)
        : 0;
    const partNum = Number.isFinite(Number(row.p)) ? Math.max(1, Number(row.p)) : partIdx + 1;
    const weightPartNum = Number.isFinite(Number(row.weightPartNum)) && Number(row.weightPartNum) > 0
      ? Number(row.weightPartNum)
      : version === '3.4' && /我们选择天空/.test(String(row.title || ''))
        ? partIdx + 4
        : partNum;
    const rawVi = Number.isFinite(Number(row.vi)) ? Number(row.vi) : null;

    let g = grouped.get(version);
    if (!g) {
      g = { version, rawVi, maxPartIdx: partIdx, actsMap: new Map() };
      grouped.set(version, g);
    } else {
      if (partIdx > g.maxPartIdx) g.maxPartIdx = partIdx;
      if (g.rawVi === null && rawVi !== null) g.rawVi = rawVi;
    }
    g.actsMap.set(partIdx, { partIdx, partNum, weightPartNum, title: String(row.title || '') });
  }

  return [...grouped.values()]
    .map((g) => ({
      version: g.version,
      rawVi: g.rawVi,
      maxPartIdx: g.maxPartIdx,
      acts: [...g.actsMap.values()].sort((a, b) => a.partIdx - b.partIdx),
    }))
    .sort((a, b) => {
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

function clampActIndex(rawPartIdx, acts) {
  if (!Array.isArray(acts) || acts.length === 0) return 0;
  const n = parseInt(rawPartIdx, 10);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(n, acts.length - 1);
}

export function formatLeadingPartRangeLabels(parts) {
  if (!Array.isArray(parts) || parts.length === 0) return [];
  const byVer = new Map();
  for (const p of parts) {
    const ver = normalizeVersionStr(p?.version);
    const num = Number(p?.weightPartNum ?? p?.partNum);
    if (!ver || !Number.isFinite(num)) continue;
    if (!byVer.has(ver)) byVer.set(ver, []);
    byVer.get(ver).push(num);
  }
  const labels = [];
  for (const [ver, nums] of byVer.entries()) {
    const sorted = [...new Set(nums)].sort((a, b) => a - b);
    if (sorted.length === 1) {
      labels.push(`v${ver} Part ${sorted[0]}`);
    } else {
      labels.push(`v${ver} Part ${sorted[0]}~${sorted[sorted.length - 1]}`);
    }
  }
  return labels;
}

/**
 * 计算从 fromInfo 正向跳转到 toInfo 时的完整前情上下文计划（整版跨越 + 局部前置分幕，严格排除 14 支线）
 * @param {{ majorVerIdx?: number, partIdx?: number, isPostScript?: boolean, version?: string }} fromInfo
 * @param {{ majorVerIdx?: number, partIdx?: number, isPostScript?: boolean, version?: string }} toInfo
 * @param {Array<Record<string, any>>} [storyRows]
 */
export function computeJumpContextPlan(fromInfo, toInfo, storyRows) {
  const empty = {
    skippedFullVersions: [],
    skippedLeadingParts: [],
    skippedRangeLabels: [],
    hasSkippedContext: false,
  };
  const versionList = buildOrderedVersionList(storyRows);
  if (versionList.length === 0) return empty;

  const fromRes = resolveVersionEntryIndex(fromInfo, versionList);
  const toRes = resolveVersionEntryIndex(toInfo, versionList);
  if (fromRes.idx < 0 || toRes.idx < 0) return empty;
  if (toRes.idx < fromRes.idx) return empty;

  const skippedFullVersions = [];
  const seenVers = new Set();
  const pushVer = (ver) => {
    if (ver && !seenVers.has(ver)) {
      seenVers.add(ver);
      skippedFullVersions.push(ver);
    }
  };

  const skippedLeadingParts = [];
  const fromIsPS = Boolean(fromInfo?.isPostScript);
  const toIsPS = Boolean(toInfo?.isPostScript);
  const fromPartIdx = clampActIndex(fromInfo?.partIdx, fromRes.entry.acts);
  const toPartIdx = clampActIndex(toInfo?.partIdx, toRes.entry.acts);

  if (toRes.idx === fromRes.idx) {
    if (fromRes.forceFinishedFrom || toRes.forceFinishedFrom) return empty;
    if (!fromIsPS && toIsPS && !EXCLUDED_MAINLINE_VERSIONS.has(toRes.entry.version)) {
      pushVer(toRes.entry.version);
    } else if (!toIsPS && toPartIdx > fromPartIdx) {
      const startIdx = fromIsPS ? fromPartIdx + 1 : fromPartIdx;
      const targetAct = toRes.entry.acts[toPartIdx];
      const targetPartNum = targetAct?.weightPartNum ?? toPartIdx + 1;
      for (let i = startIdx; i < toPartIdx; i++) {
        const act = toRes.entry.acts[i];
        if (!act) continue;
        skippedLeadingParts.push({
          version: toRes.entry.version,
          partNum: act.partNum,
          weightPartNum: act.weightPartNum,
          targetPartNum,
          title: act.title,
        });
      }
    }
  } else {
    const fromFinished =
      fromRes.forceFinishedFrom || fromIsPS || fromPartIdx >= fromRes.entry.maxPartIdx;
    if (!fromFinished) pushVer(fromRes.entry.version);
    for (let i = fromRes.idx + 1; i < toRes.idx; i++) {
      pushVer(versionList[i].version);
    }
    if (toIsPS) {
      pushVer(toRes.entry.version);
    } else if (toPartIdx > 0) {
      const targetAct = toRes.entry.acts[toPartIdx];
      const targetPartNum = targetAct?.weightPartNum ?? toPartIdx + 1;
      for (let i = 0; i < toPartIdx; i++) {
        const act = toRes.entry.acts[i];
        if (!act) continue;
        skippedLeadingParts.push({
          version: toRes.entry.version,
          partNum: act.partNum,
          weightPartNum: act.weightPartNum,
          targetPartNum,
          title: act.title,
        });
      }
    }
  }

  const skippedRangeLabels = [];
  if (skippedFullVersions.length === 1) {
    skippedRangeLabels.push(`v${skippedFullVersions[0]}`);
  } else if (skippedFullVersions.length > 1) {
    skippedRangeLabels.push(`v${skippedFullVersions[0]} ~ v${skippedFullVersions[skippedFullVersions.length - 1]}`);
  }
  skippedRangeLabels.push(...formatLeadingPartRangeLabels(skippedLeadingParts));

  return {
    skippedFullVersions,
    skippedLeadingParts,
    skippedRangeLabels,
    hasSkippedContext: skippedFullVersions.length > 0 || skippedLeadingParts.length > 0,
  };
}

/**
 * 兼容旧接口：仅返回正向跨越的整版版本号数组
 */
export function computeSkippedVersions(fromInfo, toInfo, storyRows) {
  return computeJumpContextPlan(fromInfo, toInfo, storyRows).skippedFullVersions;
}
