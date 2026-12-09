/**
 * @file jump-selector.js
 * @description 跨版本/分幕跳转的载荷规范化与临时蓝灯条目匹配算法
 */

import { normalizeVersion } from '../../../shared/utils/common.js';
import {
  EXCLUDED_MAINLINE_VERSIONS,
  extractEntryVersion,
  resolveStoryEntryMeta,
  resolveSummaryEntryMeta,
} from './entry-meta.js';

export function normalizeJumpPayload(payload) {
  if (Array.isArray(payload)) {
    const out = [];
    const seen = new Set();
    for (const raw of payload) {
      const clean = normalizeVersion(raw);
      if (!clean || seen.has(clean)) continue;
      seen.add(clean);
      out.push(clean);
    }
    return { versions: out, parts: [], exactStories: [] };
  }
  if (!payload || typeof payload !== 'object') {
    return { versions: [], parts: [], exactStories: [] };
  }

  const rawVersions = Array.isArray(payload.versions)
    ? payload.versions
    : Array.isArray(payload.skippedFullVersions)
      ? payload.skippedFullVersions
      : [];
  const versions = [];
  const seenVers = new Set();
  for (const raw of rawVersions) {
    const clean = normalizeVersion(raw);
    if (!clean || seenVers.has(clean)) continue;
    seenVers.add(clean);
    versions.push(clean);
  }

  const rawParts = Array.isArray(payload.parts)
    ? payload.parts
    : Array.isArray(payload.skippedLeadingParts)
      ? payload.skippedLeadingParts
      : [];
  const parts = [];
  const seenParts = new Set();
  for (const p of rawParts) {
    if (!p || typeof p !== 'object') continue;
    const version = normalizeVersion(p.version);
    const weightPartNum = parseInt(p.weightPartNum ?? p.partNum, 10);
    const partNum = parseInt(p.partNum ?? p.weightPartNum, 10);
    const targetRaw = parseInt(p.targetPartNum, 10);
    if (!version || !Number.isFinite(weightPartNum) || weightPartNum < 1) continue;
    const key = `${version}#${weightPartNum}`;
    if (seenParts.has(key)) continue;
    seenParts.add(key);
    parts.push({
      version,
      partNum: Number.isFinite(partNum) && partNum >= 1 ? partNum : weightPartNum,
      weightPartNum,
      targetPartNum: Number.isFinite(targetRaw) && targetRaw >= 1 ? targetRaw : null,
      title: typeof p.title === 'string' ? p.title.trim() : '',
    });
  }

  const rawExact = Array.isArray(payload.exactStories) ? payload.exactStories : [];
  const exactStories = [];
  const seenExact = new Set();
  for (const s of rawExact) {
    if (!s || typeof s !== 'object') continue;
    const version = normalizeVersion(s.version);
    const partNum = parseInt(s.partNum ?? s.act ?? s.weightPartNum, 10);
    const weightPartNum = parseInt(s.weightPartNum ?? s.partNum ?? s.act, 10);
    const kind = s.kind === 'side' ? 'side' : s.kind === 'main' ? 'main' : '';
    const displayText = typeof s.displayText === 'string' ? s.displayText.trim() : '';
    if (!version && !displayText) continue;
    const key = `${kind}:${version}#${Number.isFinite(partNum) ? partNum : ''}#${Number.isFinite(weightPartNum) ? weightPartNum : ''}:${displayText}`;
    if (seenExact.has(key)) continue;
    seenExact.add(key);
    exactStories.push({
      version,
      partNum: Number.isFinite(partNum) && partNum >= 1 ? partNum : null,
      weightPartNum: Number.isFinite(weightPartNum) && weightPartNum >= 1 ? weightPartNum : null,
      kind,
      displayText,
    });
  }
  return { versions, parts, exactStories };
}

export function getNormalizedSummaryMeta(item) {
  if (item?.metaKind) {
    return {
      kind: item.metaKind,
      ver: item.metaVer || extractEntryVersion(item.name),
      partStart: item.metaPartStart ?? null,
      partEnd: item.metaPartEnd ?? null,
      simpTrad: item.simpTrad || 'none',
    };
  }
  return resolveSummaryEntryMeta(item);
}

export function getNormalizedStoryMeta(item) {
  if (item?.metaKind) {
    return {
      kind: item.metaKind,
      ver: item.metaVer || extractEntryVersion(item.name),
      act: item.metaAct ?? null,
      weightPart: item.metaWeightPart ?? item.metaAct ?? null,
      simpTrad: item.simpTrad || 'none',
    };
  }
  return resolveStoryEntryMeta(item);
}

export function isSegmentCovered(partStart, partEnd, targetPartNum, needPartNums) {
  if (partStart == null || partEnd == null || partEnd < partStart) return false;
  if (partEnd >= targetPartNum) return false;
  for (let p = partStart; p <= partEnd; p++) {
    if (!needPartNums.has(p)) return false;
  }
  return true;
}

function matchExactStory(meta, req, item, isKeywordHit) {
  if (req.kind && meta.kind !== req.kind) return false;
  if (req.version && (req.partNum !== null || req.weightPartNum !== null)) {
    if (meta.ver !== req.version) return false;
    if (req.kind === 'side') {
      return (
        (req.partNum !== null && meta.act === req.partNum) ||
        (req.weightPartNum !== null && meta.weightPart === req.weightPartNum)
      );
    }
    const partVal = meta.weightPart ?? meta.act;
    return (
      (req.weightPartNum !== null && partVal === req.weightPartNum) ||
      (req.partNum !== null && meta.act === req.partNum)
    );
  }
  return Boolean(req.displayText && typeof isKeywordHit === 'function' && isKeywordHit(item, req.displayText));
}

/**
 * 匹配临时蓝灯条目：整版仅点亮 main-summary；局部前置幕优先使用完整覆盖的子区间 🎬️，剩余幕精确点亮主线 ✍️
 */
export function selectTempJumpEntries({
  allSummaries,
  allStories,
  targetVersions,
  targetParts,
  exactStories = [],
  mode,
  manualBlueUids,
  matchSimpTradMode,
  isKeywordHit = null,
}) {
  const manualSet = new Set(manualBlueUids || []);
  const targetVerSet = new Set(targetVersions);
  const verOrderMap = new Map(targetVersions.map((v, idx) => [v, idx]));
  const matchedByUid = new Map();

  const fullHits = (allSummaries || [])
    .filter((item) => {
      if (!item || !item.enabled || manualSet.has(item.uid)) return false;
      const meta = getNormalizedSummaryMeta(item);
      if (!matchSimpTradMode(meta.simpTrad, mode)) return false;
      if (meta.kind !== 'main-summary' || !meta.ver || EXCLUDED_MAINLINE_VERSIONS.has(meta.ver)) {
        return false;
      }
      return targetVerSet.has(meta.ver);
    })
    .sort((a, b) => {
      const va = verOrderMap.get(getNormalizedSummaryMeta(a).ver) ?? 9999;
      const vb = verOrderMap.get(getNormalizedSummaryMeta(b).ver) ?? 9999;
      return va !== vb ? va - vb : String(a.name || '').localeCompare(String(b.name || ''), 'zh-CN');
    });
  for (const item of fullHits) matchedByUid.set(item.uid, item);

  const partsByVer = new Map();
  for (const part of targetParts || []) {
    if (EXCLUDED_MAINLINE_VERSIONS.has(part.version)) continue;
    let bucket = partsByVer.get(part.version);
    if (!bucket) {
      bucket = { needPartNums: new Set(), targetPartNum: null };
      partsByVer.set(part.version, bucket);
    }
    bucket.needPartNums.add(part.weightPartNum);
    if (part.targetPartNum !== null) {
      bucket.targetPartNum =
        bucket.targetPartNum === null ? part.targetPartNum : Math.min(bucket.targetPartNum, part.targetPartNum);
    }
  }

  for (const [ver, bucket] of partsByVer.entries()) {
    const needPartNums = bucket.needPartNums;
    const effectiveTarget = bucket.targetPartNum ?? Math.max(...needPartNums) + 1;
    const segCandidates = (allSummaries || [])
      .map((item) => ({ item, meta: getNormalizedSummaryMeta(item) }))
      .filter(({ item, meta }) => {
        if (!item || !item.enabled || manualSet.has(item.uid)) return false;
        if (!matchSimpTradMode(meta.simpTrad, mode)) return false;
        if (meta.kind !== 'main-summary' || meta.ver !== ver) return false;
        return isSegmentCovered(meta.partStart, meta.partEnd, effectiveTarget, needPartNums);
      })
      .sort((a, b) => {
        const spanDiff = b.meta.partEnd - b.meta.partStart - (a.meta.partEnd - a.meta.partStart);
        return spanDiff !== 0 ? spanDiff : a.meta.partStart - b.meta.partStart;
      });

    for (const { item, meta } of segCandidates) {
      if (!isSegmentCovered(meta.partStart, meta.partEnd, effectiveTarget, needPartNums)) continue;
      if (!matchedByUid.has(item.uid)) matchedByUid.set(item.uid, item);
      for (let p = meta.partStart; p <= meta.partEnd; p++) needPartNums.delete(p);
    }

    if (needPartNums.size > 0) {
      const storyHits = (allStories || [])
        .map((item) => ({ item, meta: getNormalizedStoryMeta(item) }))
        .filter(({ item, meta }) => {
          if (!item || !item.enabled || manualSet.has(item.uid)) return false;
          if (!matchSimpTradMode(meta.simpTrad, mode)) return false;
          if (meta.kind !== 'main' || meta.ver !== ver) return false;
          const partVal = meta.weightPart ?? meta.act;
          return Number.isFinite(partVal) && needPartNums.has(partVal);
        })
        .sort((a, b) => {
          const pa = a.meta.weightPart ?? a.meta.act ?? 9999;
          const pb = b.meta.weightPart ?? b.meta.act ?? 9999;
          return pa !== pb ? pa - pb : String(a.item.name || '').localeCompare(String(b.item.name || ''), 'zh-CN');
        });
      for (const { item } of storyHits) {
        if (!matchedByUid.has(item.uid)) matchedByUid.set(item.uid, item);
      }
    }
  }

  const exactVersions = [];
  const exactVerSeen = new Set();
  for (const req of exactStories || []) {
    const candidates = (allStories || [])
      .map((item) => ({ item, meta: getNormalizedStoryMeta(item) }))
      .filter(
        ({ item, meta }) =>
          item &&
          item.enabled &&
          !manualSet.has(item.uid) &&
          matchSimpTradMode(meta.simpTrad, mode) &&
          matchExactStory(meta, req, item, isKeywordHit)
      );
    const fallbackHits =
      candidates.length === 0 && req.displayText && typeof isKeywordHit === 'function'
        ? (allStories || [])
            .map((item) => ({ item, meta: getNormalizedStoryMeta(item) }))
            .filter(
              ({ item, meta }) =>
                item &&
                item.enabled &&
                !manualSet.has(item.uid) &&
                matchSimpTradMode(meta.simpTrad, mode) &&
                (!req.kind || meta.kind === req.kind) &&
                isKeywordHit(item, req.displayText)
            )
        : [];
    for (const { item, meta } of candidates.length > 0 ? candidates : fallbackHits) {
      if (!matchedByUid.has(item.uid)) matchedByUid.set(item.uid, item);
      const v = meta.ver || req.version;
      if (v && !exactVerSeen.has(v)) {
        exactVerSeen.add(v);
        exactVersions.push(v);
      }
    }
  }

  return {
    matchedItems: [...matchedByUid.values()],
    partVersions: [...new Set([...partsByVer.keys(), ...exactVersions])],
  };
}
