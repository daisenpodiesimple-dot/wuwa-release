/**
 * @file wuwa-meta.js
 * @description 世界书标题括号标记（`[支线]` / `[伴星]` / `(P1-P4)`）解析与主线/支线/梗概区间分类引擎
 */

export const COMPANION_TITLE_RE = /^(.+?)伴星[-—–：:\s]+(.+)$/;
export const SIDE_TITLE_TAG_RE = /\[\s*(?:支线|伴星)\s*\]/;
export const SUMMARY_PART_RANGE_RE = /[（(]\s*[Pp]\s*(\d+)\s*[-–—~]\s*[Pp]\s*(\d+)\s*[）)]/;
export const EXCLUDED_MAINLINE_VERSIONS = new Set(['1.4', '2.1', '2.3']);

const SIDE_QUEST_BY_VER_PART = Object.freeze({
  '2.1/1': '叶落无声',
  '2.1/2': '老人鱼海',
  '2.3/1': '唯你的长夏永不凋落',
  '2.3/2': '唯你的长夏永不凋落',
  '2.3/3': '赞妮',
  '2.3/4': '赞妮',
  '3.4/1': '边缘行者联动',
  '3.4/2': '边缘行者联动',
  '3.4/3': '边缘行者联动',
  '3.7/4': '璇心如月寄尘情',
});

function toPosInt(val) {
  if (val === undefined || val === null || val === '') return null;
  const n = parseInt(String(val).trim(), 10);
  return Number.isFinite(n) && n >= 1 ? n : null;
}

function normVer(val) {
  return String(val ?? '').trim().replace(/^v/i, '');
}

export function getSimpTradType(entryName) {
  const s = String(entryName || '');
  if (/[\(（]简[\)）]/.test(s)) return 'simp';
  if (/[\(（]繁[\)）]/.test(s)) return 'trad';
  return 'none';
}

export function extractEntryVersion(entryName) {
  const s = String(entryName || '');
  const summaryHit = s.match(/🎬\uFE0F?\s*v?(\d+\.\d+)/i);
  if (summaryHit) return summaryHit[1];
  const storyHit = s.match(/✍️\s*v?(\d+\.\d+)/i);
  if (storyHit) return storyHit[1];
  const fallback = s.match(/\bv?(\d+\.\d+)\b/i);
  return fallback ? fallback[1] : '';
}

function cleanStoryNameForMatch(entryName) {
  return String(entryName || '')
    .replace(/^✍️\s*v\d+\.\d+[\s_]*[Pp](?:art\s*)?\d+\s*(?:[：:]|\s+)\s*/, '')
    .replace(/^(?:\[\s*(?:支线|伴星)\s*\]\s*)+/, '')
    .replace(/^(?:\(简\)|（简）|\(繁\)|（繁）)\s*/, '')
    .replace(/^🌙\s*/, '')
    .replace(/\s*\[@[^\]]+\]\s*$/, '')
    .trim();
}

function resolveSideQuestFallback(ver, act, entryName) {
  const byVp = ver && act ? SIDE_QUEST_BY_VER_PART[`${ver}/${act}`] : '';
  if (byVp) return byVp;
  const cleaned = cleanStoryNameForMatch(entryName);
  const compMatch = cleaned.match(COMPANION_TITLE_RE);
  if (compMatch) return compMatch[1].trim();
  if (/叶落无声/.test(cleaned)) return '叶落无声';
  if (/老人[“"']?鱼[”"']?海/.test(cleaned)) return '老人鱼海';
  if (/唯你的长夏/.test(cleaned)) return '唯你的长夏永不凋落';
  if (/边缘幻梦|邊緣幻夢|边缘行者/.test(cleaned)) return '边缘行者联动';
  if (/璇心如月寄尘情/.test(cleaned)) return '璇心如月寄尘情';
  return '';
}

/**
 * 解析 `✍️` 剧情条目的主线/支线分类、版本号、幕号与权重幕号（直接读取标题方括号标记）
 * @param {{ name?: string, comment?: string }} entry
 */
export function resolveStoryEntryMeta(entry) {
  const name = String(entry?.name || entry?.comment || '').trim();
  const simpTrad = getSimpTradType(name);

  const nameMatch = name.match(/✍️\s*v(\d+)\.(\d+)[\s_]*[Pp](?:art\s*)?(\d+)\s*(?:[：:]|\s+)\s*(.+)$/);
  const ver = nameMatch ? `${nameMatch[1]}.${nameMatch[2]}` : extractEntryVersion(name);
  const act = nameMatch ? parseInt(nameMatch[3], 10) : null;
  let weightPart = Number.isFinite(act) ? act : null;
  if (ver === '3.4' && name.includes('我们选择天空') && Number.isFinite(weightPart) && weightPart < 4) {
    weightPart += 3;
  }

  const cleaned = cleanStoryNameForMatch(name);
  const hasBracketTag = SIDE_TITLE_TAG_RE.test(name);
  const hasLegacySideTitle =
    COMPANION_TITLE_RE.test(cleaned) ||
    cleaned.includes('伴星') ||
    /叶落无声|老人[“"']?鱼[”"']?海|唯你的长夏|边缘幻梦|邊緣幻夢|边缘行者|璇心如月寄尘情/.test(cleaned);
  const key = ver && act ? `${ver}/${act}` : '';

  const kind =
    hasBracketTag ||
    hasLegacySideTitle ||
    EXCLUDED_MAINLINE_VERSIONS.has(ver) ||
    Boolean(key && Object.hasOwn(SIDE_QUEST_BY_VER_PART, key))
      ? 'side'
      : 'main';

  const quest = kind === 'side' ? resolveSideQuestFallback(ver, act, name) : '';

  return {
    kind,
    ver,
    act,
    weightPart,
    quest,
    simpTrad,
  };
}

/**
 * 解析 `🎬️` 梗概条目的主线/支线分类与分段区间 `partStart..partEnd`（直接读取标题 `[支线]`/`[伴星]` 与 `(P1-P4)`）
 * @param {{ name?: string, comment?: string }} entry
 */
export function resolveSummaryEntryMeta(entry) {
  const name = String(entry?.name || entry?.comment || '').trim();
  const simpTrad = getSimpTradType(name);
  const ver = extractEntryVersion(name);

  const isSideSummary =
    SIDE_TITLE_TAG_RE.test(name) ||
    EXCLUDED_MAINLINE_VERSIONS.has(ver) ||
    /3\.4上|边缘幻梦|邊緣幻夢|边缘行者|叶落无声|老人[“"']?鱼[”"']?海|唯你的长夏/i.test(name);
  const kind = isSideSummary ? 'side-summary' : 'main-summary';

  let partStart = null;
  let partEnd = null;
  const rangeMatch = name.match(SUMMARY_PART_RANGE_RE);
  if (rangeMatch) {
    partStart = toPosInt(rangeMatch[1]);
    partEnd = toPosInt(rangeMatch[2]);
  } else if (kind === 'main-summary') {
    if (ver === '3.3' && (/3\.3上/.test(name) || name.includes('昨夜群星'))) {
      partStart = 1;
      partEnd = 4;
    } else if (ver === '3.3' && (/3\.3下/.test(name) || name.includes('在熔解的夜空下'))) {
      partStart = 5;
      partEnd = 7;
    } else if (ver === '3.4' && (/3\.4下/.test(name) || name.includes('我们选择天空'))) {
      partStart = 4;
      partEnd = 5;
    } else if (ver === '3.7') {
      partStart = 1;
      partEnd = 3;
    }
  }

  return {
    kind,
    ver,
    partStart,
    partEnd,
    simpTrad,
  };
}

export function normalizeJumpPayload(payload) {
  if (Array.isArray(payload)) {
    const out = [];
    const seen = new Set();
    for (const raw of payload) {
      const clean = normVer(raw);
      if (!clean || seen.has(clean)) continue;
      seen.add(clean);
      out.push(clean);
    }
    return { versions: out, parts: [], exactStories: [] };
  }
  if (!payload || typeof payload !== 'object') return { versions: [], parts: [], exactStories: [] };

  const rawVersions = Array.isArray(payload.versions)
    ? payload.versions
    : Array.isArray(payload.skippedFullVersions)
      ? payload.skippedFullVersions
      : [];
  const versions = [];
  const seenVers = new Set();
  for (const raw of rawVersions) {
    const clean = normVer(raw);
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
    const version = normVer(p.version);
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
    const version = normVer(s.version);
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
      if (meta.kind !== 'main-summary' || !meta.ver || EXCLUDED_MAINLINE_VERSIONS.has(meta.ver)) return false;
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
        const spanDiff = (b.meta.partEnd - b.meta.partStart) - (a.meta.partEnd - a.meta.partStart);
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
      .filter(({ item, meta }) => {
        if (!item || !item.enabled || manualSet.has(item.uid)) return false;
        if (!matchSimpTradMode(meta.simpTrad, mode)) return false;
        if (req.kind && meta.kind !== req.kind) return false;
        if (req.version && (req.partNum !== null || req.weightPartNum !== null)) {
          if (meta.ver !== req.version) return false;
          if (req.kind === 'side') {
            return (req.partNum !== null && meta.act === req.partNum) || (req.weightPartNum !== null && meta.weightPart === req.weightPartNum);
          }
          const partVal = meta.weightPart ?? meta.act;
          return (req.weightPartNum !== null && partVal === req.weightPartNum) || (req.partNum !== null && meta.act === req.partNum);
        }
        return Boolean(req.displayText && typeof isKeywordHit === 'function' && isKeywordHit(item, req.displayText));
      });
    const fallbackHits =
      candidates.length === 0 && req.displayText && typeof isKeywordHit === 'function'
        ? (allStories || [])
            .map((item) => ({ item, meta: getNormalizedStoryMeta(item) }))
            .filter(({ item, meta }) => {
              if (!item || !item.enabled || manualSet.has(item.uid)) return false;
              if (!matchSimpTradMode(meta.simpTrad, mode)) return false;
              if (req.kind && meta.kind !== req.kind) return false;
              return isKeywordHit(item, req.displayText);
            })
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
