/**
 * @file branch-tree-model.js
 * @description 统一 14 项支线（9 伴星 + 5 官方支线）归一化模型、锚点分组排序与四大地区进度统计
 */

import { compareVersionStr, isSideQuestUnlocked } from '../../../shared/contracts/companion.js';
import { COMPANION_CATALOG, REGIONS, getRegionForVersion } from '../data/catalog.js';
import { getChapterArtPath } from '../data/journey-assets.js';

const STATE_RANK = Object.freeze({ current: 0, available: 1, future: 2, done: 3 });

const STATE_META = Object.freeze({
  current: { label: '进行中', cls: 'is-state-current' },
  available: { label: '可接取', cls: 'is-state-available' },
  future: { label: '未到达', cls: 'is-state-future' },
  done: { label: '✓ 已完成', cls: 'is-state-done' },
});

function toSmartBool(val) {
  if (val === true || val === 1) return true;
  if (typeof val === 'string') {
    const lower = val.toLowerCase().trim();
    return lower === 'true' || lower === 'yes' || lower === '1';
  }
  return false;
}

function normalizeVer(raw) {
  return String(raw ?? '').trim().replace(/^v/i, '');
}

function normalizeActs(key, cat, runtimeComp, roverVariant, regionId) {
  const catParts = Array.isArray(cat?.acts) ? cat.acts : Array.isArray(cat?.parts) ? cat.parts : [];
  const rawSteps = Array.isArray(runtimeComp?.steps) && runtimeComp.steps.length > 0
    ? runtimeComp.steps
    : Array.isArray(runtimeComp?.parts) && runtimeComp.parts.length > 0
      ? runtimeComp.parts
      : [];
  const len = Math.max(1, catParts.length, rawSteps.length);
  const acts = [];

  for (let i = 0; i < len; i += 1) {
    const c = catParts[i] || {};
    const s = rawSteps[i] || {};
    const origPartNum = Number(s.origPartNum ?? c.origPartNum ?? i + 1) || i + 1;
    const actArtMeta = c.art || c.femaleArt || c.artF ? { ...c, regionId } : { ...(cat || {}), regionId };
    acts.push({
      actIdx: i,
      origPartNum,
      title: s.title || c.title || cat?.title || `${key} (${i + 1})`,
      place: c.place || cat?.place || '',
      date: c.date || cat?.date || '',
      summary: c.summary || s.summary || cat?.summary || '',
      cast: Array.isArray(c.cast) ? c.cast : Array.isArray(cat?.cast) ? cat.cast : [key],
      scenes: Array.isArray(s.scenes) ? s.scenes : Array.isArray(c.scenes) ? c.scenes : [],
      keyword: s.keyword || (cat?.sourceVer ? `v${cat.sourceVer} Part ${origPartNum}` : ''),
      entryName: s.entryName || '',
      artRelPath: getChapterArtPath(actArtMeta, roverVariant, `scene-${regionId}`),
    });
  }
  return acts;
}

/**
 * 统一归一化全部 14 条支线（9 原伴星 + 5 官方支线）为同一视图模型
 * @param {object} [opts]
 * @returns {Array<Record<string, any>>}
 */
export function buildUnifiedSideQuestList(opts = {}) {
  const {
    companionMap,
    state,
    completedMap,
    activeCompanion,
    currentMainVer,
    isPostScript = false,
    gender,
    roverVariant,
  } = opts || {};

  const variant = roverVariant ?? gender ?? 'm';
  const statPlot = state?.剧情 || state || {};
  const doneMap = completedMap && typeof completedMap === 'object' ? completedMap : statPlot?.已完成伴星 || {};
  const rawActive = activeCompanion !== undefined
    ? activeCompanion
    : state?._storyState?.activeCompanion || (statPlot?.当前伴星 ? { character: statPlot.当前伴星 } : null);
  const activeChar = typeof rawActive === 'string' ? rawActive.trim() : String(rawActive?.character || '').trim();
  const activeStepIdx = typeof rawActive === 'object' && rawActive ? Math.max(0, parseInt(rawActive.stepIdx, 10) || 0) : 0;
  const mainVer = normalizeVer(currentMainVer || state?._storyState?._anchorVer || state?.version || '');

  const runtimeByKey = new Map();
  if (Array.isArray(companionMap)) {
    for (const item of companionMap) {
      const key = String(item?.key || item?.character || '').trim();
      if (key) runtimeByKey.set(key, item);
    }
  }

  const orderedKeys = [...Object.keys(COMPANION_CATALOG)];
  for (const k of runtimeByKey.keys()) {
    if (!Object.hasOwn(COMPANION_CATALOG, k)) orderedKeys.push(k);
  }

  return orderedKeys.map((key, timelineOrder) => {
    const cat = COMPANION_CATALOG[key] || null;
    const rt = runtimeByKey.get(key) || null;
    const questType = cat?.questType || rt?.questType || 'character';
    const sourceVer = normalizeVer(cat?.sourceVer || rt?.sourceVer || '1.0') || '1.0';
    const unlockAtVer = normalizeVer(cat?.unlockAtVer || rt?.unlockAtVer || sourceVer) || sourceVer;
    const regionId = cat?.regionId || cat?.region || rt?.regionId || getRegionForVersion(sourceVer)?.id || 'jin';
    const title = cat?.title || rt?.title || key;
    const displayTitle = cat?.displayTitle || (questType === 'character' ? `${key} · ${title}` : title);
    const shortLabel = questType === 'character' ? key : title;
    const acts = normalizeActs(key, cat, rt, variant, regionId);

    const isCurrent = Boolean(activeChar && activeChar === key);
    const completed = Boolean(toSmartBool(doneMap?.[key]) || rt?.completed);
    const effectiveMainPS = Boolean(
      rawActive && typeof rawActive === 'object' && rawActive.returnMain
        ? rawActive.returnMain.isPostScript
        : isPostScript
    );
    const unlocked = Boolean(
      completed || isCurrent || (mainVer ? isSideQuestUnlocked(unlockAtVer, mainVer, effectiveMainPS) : rt?.unlocked)
    );
    const isNewlyUnlocked = Boolean(
      !completed && !isCurrent && (mainVer ? effectiveMainPS && compareVersionStr(unlockAtVer, mainVer) === 0 : rt?.isNewThisVersion)
    );

    const sqState = isCurrent ? 'current' : completed ? 'done' : unlocked ? 'available' : 'future';
    const stateMeta = STATE_META[sqState];
    const artMeta = cat ? { ...cat, regionId } : { regionId };
    const avatars = Array.isArray(cat?.avatars) ? cat.avatars : [];

    return {
      key,
      character: key,
      title,
      displayTitle,
      shortLabel,
      questType,
      kind: '支线',
      kindLabel: questType === 'character' ? '伴星' : '支线',
      sourceVer,
      unlockAtVer,
      regionId,
      region: regionId,
      artRelPath: getChapterArtPath(artMeta, variant, `scene-${regionId}`),
      avatars,
      avatarPath: avatars[0] || '',
      cast: Array.isArray(cat?.cast) ? cat.cast : [key],
      place: cat?.place || acts[0]?.place || '',
      date: cat?.date || acts[0]?.date || '',
      acts,
      parts: acts,
      steps: acts,
      actCount: acts.length,
      summary: cat?.summary || acts[0]?.summary || `${displayTitle}支线篇章。`,
      state: sqState,
      stateLabel: stateMeta.label,
      stateCls: stateMeta.cls,
      completed,
      unlocked,
      isCurrent,
      isNewlyUnlocked,
      isNewThisVersion: isNewlyUnlocked,
      isPostScript: Boolean(isPostScript),
      activeStepIdx: isCurrent ? Math.min(Math.max(0, acts.length - 1), activeStepIdx) : 0,
      sortRank: STATE_RANK[sqState] ?? 2,
      timelineOrder,
    };
  });
}

/**
 * 支线统一排序比较器：进行中(0) > 可接取(1，本版新解锁优先) > 未到达(2) > 已完成(3)
 * @param {Record<string, any>} a
 * @param {Record<string, any>} b
 * @returns {number}
 */
export function compareSideQuestPriority(a, b) {
  const rankDiff = (a?.sortRank ?? 2) - (b?.sortRank ?? 2);
  if (rankDiff !== 0) return rankDiff;
  if (a?.sortRank === 1) {
    const newDiff = Number(Boolean(b?.isNewlyUnlocked)) - Number(Boolean(a?.isNewlyUnlocked));
    if (newDiff !== 0) return newDiff;
  }
  return (a?.timelineOrder ?? 0) - (b?.timelineOrder ?? 0);
}

/**
 * 按 unlockAtVer 对全部支线分组，并在组内按 current(0) > available(1) > future(2) > done(3) 排序
 * @param {Array<Record<string, any>>} sideQuests
 * @returns {Record<string, Array<Record<string, any>>>}
 */
export function groupSideQuestsByAnchor(sideQuests) {
  const list = Array.isArray(sideQuests) ? sideQuests : buildUnifiedSideQuestList();
  const buckets = new Map();
  for (const item of list) {
    if (!item) continue;
    const anchor = normalizeVer(item.unlockAtVer || item.sourceVer || '1.0') || '1.0';
    if (!buckets.has(anchor)) buckets.set(anchor, []);
    buckets.get(anchor).push(item);
  }
  const sortedKeys = [...buckets.keys()].sort(compareVersionStr);
  const grouped = {};
  for (const key of sortedKeys) {
    grouped[key] = [...buckets.get(key)].sort(compareSideQuestPriority);
  }
  return grouped;
}

/**
 * 按状态标签与实时搜索关键词过滤并排序支线列表
 * @param {Array<Record<string, any>>} sideQuests
 * @param {{ filter?: 'all' | 'new' | 'available' | 'pending' | 'done', query?: string }} [opts]
 * @returns {Array<Record<string, any>>}
 */
export function filterSideQuests(sideQuests, opts = {}) {
  const list = Array.isArray(sideQuests) ? sideQuests : [];
  const filter = opts?.filter || 'all';
  const rawQuery = String(opts?.query || '').trim().toLowerCase();
  const qNoV = rawQuery.replace(/^v/i, '').trim();

  return list
    .filter((item) => {
      if ((filter === 'new' || filter === 'available') && (item.completed || (!item.unlocked && !item.isCurrent))) return false;
      if (filter === 'pending' && item.completed) return false;
      if (filter === 'done' && !item.completed) return false;
      if (!rawQuery) return true;
      if (qNoV && (item.sourceVer.includes(qNoV) || item.unlockAtVer.includes(qNoV))) return true;
      const fields = [item.key, item.title, item.displayTitle, item.kindLabel, item.place, item.summary, ...(item.cast || [])];
      return fields.some((val) => String(val || '').toLowerCase().includes(rawQuery));
    })
    .sort(compareSideQuestPriority);
}

/**
 * 计算四大地区在官方总览页与简洁总览表中的精确主/支线进度统计
 * @param {object} [opts]
 * @returns {Array<Record<string, any>>}
 */
export function buildRegionProgressStats(opts = {}) {
  const { regions, storyRows = [], activeMainRow = null, isPostScript = false, sideQuests = [] } = opts || {};
  const regionSource = Array.isArray(regions) && regions.length > 0
    ? regions
    : Array.isArray(REGIONS)
      ? REGIONS
      : Object.values(REGIONS || {});
  const rows = Array.isArray(storyRows) ? storyRows : [];
  const sqList = Array.isArray(sideQuests) ? sideQuests : [];

  const stats = [];
  for (const reg of regionSource) {
    if (!reg || !reg.id) continue;
    const regionRows = rows.filter((row) => !row.isOptional && row.regionId === reg.id);
    if (reg.isFallback && regionRows.length === 0) continue;
    if (regionRows.length === 0 && rows.length > 0) continue;

    let reached = 0;
    if (activeMainRow) {
      for (const row of regionRows) {
        if (row.vi < activeMainRow.vi || (row.vi === activeMainRow.vi && row.pi <= activeMainRow.pi)) reached += 1;
      }
    }

    const total = regionRows.length;
    const pct = total > 0 ? Math.round((reached / total) * 100) : 0;
    const firstVer = regionRows[0]?.version || '';
    const lastVer = regionRows[regionRows.length - 1]?.version || firstVer;
    const versionSpan = firstVer ? (firstVer === lastVer ? `v${firstVer}` : `v${firstVer} ~ v${lastVer}`) : '';

    const regionSides = sqList.filter((q) => (q.regionId || q.region) === reg.id);
    const availableSideCount = regionSides.filter((q) => q.state === 'available' || q.state === 'current').length;
    const pendingSideCount = regionSides.filter((q) => !q.completed).length;
    const doneSideCount = regionSides.filter((q) => q.completed).length;
    const isTracked = Boolean(activeMainRow && activeMainRow.regionId === reg.id);

    let state = 'future';
    let statusLabel = '未抵达';
    if (isTracked) {
      state = 'current';
      statusLabel = '进行中';
    } else if (reached === 0) {
      state = 'future';
      statusLabel = '未抵达';
    } else if (reached < total || availableSideCount > 0) {
      state = 'available';
      statusLabel = '可接取';
    } else {
      state = 'done';
      statusLabel = '已完成';
    }

    stats.push({
      id: reg.id,
      region: reg,
      name: reg.name,
      subtitle: reg.subtitle || '',
      ink: reg.ink || '#b1c6d2',
      reached,
      total,
      pct,
      versionSpan,
      isTracked,
      isPostScript: Boolean(isTracked && isPostScript),
      state,
      statusLabel,
      label: statusLabel,
      cls: STATE_META[state].cls,
      availableSideCount,
      pendingSideCount,
      doneSideCount,
      totalSideCount: regionSides.length,
      sideQuests: regionSides,
    });
  }
  return stats;
}
