/**
 * @file story-step-engine.js
 * @description 主线与 14 项支线章节树解析引擎、weightPartNum 映射、标题生成与纯函数步进演算
 */

import {
  BUILTIN_COMPANIONS,
  COMPANION_TITLE_RE,
  compareVersionStr,
  getCompanionsUnlockedAtVersion,
} from '../../../shared/contracts/companion.js';

export const SIDE_QUEST_METADATA = Object.freeze([
  { character: '吟霖', title: '此际我独行', sourceVer: '1.0', unlockAtVer: '1.0', questType: 'character', partKeys: ['1.0/4', '1.0/5'] },
  { character: '长离', title: '离火弈长生', sourceVer: '1.1', unlockAtVer: '1.1', questType: 'character', partKeys: ['1.1/4', '1.1/5'] },
  { character: '折枝', title: '自问丹青', sourceVer: '1.2', unlockAtVer: '1.2', questType: 'character', partKeys: ['1.2/3'] },
  { character: '安可', title: '小小羊咩大冒险', sourceVer: '1.3', unlockAtVer: '1.3', questType: 'character', partKeys: ['1.3/4', '1.3/5'] },
  { character: '椿', title: '小径分叉的星海', sourceVer: '1.4', unlockAtVer: '1.3', questType: 'character', partKeys: ['1.4/1'] },
  { character: '珂莱塔', title: '如果在雨夜，一个家族', sourceVer: '2.0', unlockAtVer: '2.0', questType: 'character', partKeys: ['2.0/4', '2.0/5'] },
  { character: '洛可可', title: '今夜星光灿烂', sourceVer: '2.0', unlockAtVer: '2.0', questType: 'character', partKeys: ['2.0/6', '2.0/7'] },
  { character: '叶落无声', title: '叶落无声', sourceVer: '2.1', unlockAtVer: '2.0', questType: 'side', partKeys: ['2.1/1'] },
  { character: '老人鱼海', title: '老人鱼海', sourceVer: '2.1', unlockAtVer: '2.0', questType: 'side', partKeys: ['2.1/2'] },
  { character: '坎特蕾拉', title: '幽夜幻梦', sourceVer: '2.2', unlockAtVer: '2.2', questType: 'character', partKeys: ['2.2/4', '2.2/5'] },
  { character: '唯你的长夏永不凋落', title: '唯你的长夏永不凋落', sourceVer: '2.3', unlockAtVer: '2.2', questType: 'side', partKeys: ['2.3/1', '2.3/2'] },
  { character: '赞妮', title: '夜行的焰光', sourceVer: '2.3', unlockAtVer: '2.2', questType: 'character', partKeys: ['2.3/3', '2.3/4'] },
  { character: '边缘行者联动', title: '边缘幻梦', displayTitle: '边缘行者联动 · 边缘幻梦', sourceVer: '3.4', unlockAtVer: '3.3', questType: 'side', partKeys: ['3.4/1', '3.4/2', '3.4/3'] },
  { character: '璇心如月寄尘情', title: '璇心如月寄尘情', sourceVer: '3.7', unlockAtVer: '3.7', questType: 'side', partKeys: ['3.7/4'] },
]);

const SIDE_QUEST_BY_VER_PART = new Map();
const SIDE_QUEST_BY_KEY = new Map();
for (const entry of SIDE_QUEST_METADATA) {
  SIDE_QUEST_BY_KEY.set(entry.character, entry);
  for (const pk of entry.partKeys) SIDE_QUEST_BY_VER_PART.set(pk, entry);
}

export function cleanRawChapterTitle(raw) {
  return String(raw || '')
    .replace(/^(?:\(简\)|（简）)\s*/, '')
    .replace(/^🌙\s*/, '')
    .replace(/\s*\[@[^\]]+\]\s*$/, '')
    .replace(/(?:[\s_]+@[^\s\]]+|@[^\s\])）]+)\s*$/, '')
    .replace(/\s*（(上|中|下)）/g, ' ($1)')
    .trim();
}

export function stripPartSuffix(title) {
  return String(title || '').replace(/\s*[（(](上|中|下)[）)]/g, '').trim();
}

export function resolveWeightPartNum(verObj, partIdx) {
  const part = verObj?.parts?.[partIdx];
  if (part && typeof part === 'object' && Number.isFinite(Number(part.weightPartNum))) {
    return Number(part.weightPartNum);
  }
  const metaWeight = verObj?.partMeta?.[partIdx]?.weightPartNum;
  if (Number.isFinite(Number(metaWeight)) && Number(metaWeight) > 0) return Number(metaWeight);
  const arrWeight = verObj?.partWeights?.[partIdx];
  if (Number.isFinite(Number(arrWeight)) && Number(arrWeight) > 0) return Number(arrWeight);
  return partIdx + 1;
}

export function resolveStoryPartIdx(verObj, targetPartNum) {
  const parts = Array.isArray(verObj?.parts) ? verObj.parts : [];
  if (parts.length === 0) return 0;
  const target = parseInt(targetPartNum, 10);
  if (Number.isFinite(target) && target >= 1) {
    for (let i = 0; i < parts.length; i++) {
      if (resolveWeightPartNum(verObj, i) === target) return i;
    }
  }
  return Math.max(0, Math.min((Number.isFinite(target) ? target : 1) - 1, parts.length - 1));
}

export function findCompanionEntry(companionMap, keyOrTitle) {
  const q = String(keyOrTitle || '').trim();
  if (!q || !Array.isArray(companionMap)) return null;
  const exact = companionMap.find((c) => c?.character === q);
  if (exact) return exact;
  return (
    companionMap.find(
      (c) => c?.title === q || c?.displayTitle === q || stripPartSuffix(c?.title) === stripPartSuffix(q)
    ) || null
  );
}

function resolveSideQuestClassification(item) {
  const cleanTitle = item.cleanTitle || '未知章节';
  const vpKey = `${item.verStr}/${item.partNum}`;

  if (item.metaKind === 'main') return null;

  const compMatch = cleanTitle.match(COMPANION_TITLE_RE);
  if (item.metaKind === 'side') {
    const fallbackByVp = SIDE_QUEST_BY_VER_PART.get(vpKey);
    const questKey =
      item.metaQuest ||
      compMatch?.[1]?.trim() ||
      fallbackByVp?.character ||
      stripPartSuffix(cleanTitle);
    const def = SIDE_QUEST_BY_KEY.get(questKey) || fallbackByVp;
    const questType = def?.questType || (compMatch ? 'character' : 'side');
    const stepTitle = compMatch
      ? compMatch[2].trim()
      : cleanTitle.replace(/^(?:边缘行者|赛博朋克)联动\s*[-—–：:\s]+/, '').trim();
    return { questKey, questType, stepTitle, unlockAtOverride: item.metaUnlockAt || '' };
  }

  if (compMatch) {
    const questKey = compMatch[1].trim();
    return { questKey, questType: 'character', stepTitle: compMatch[2].trim(), unlockAtOverride: '' };
  }

  const byVp = SIDE_QUEST_BY_VER_PART.get(vpKey);
  if (byVp) {
    const stepTitle = cleanTitle.replace(/^(?:边缘行者|赛博朋克)联动\s*[-—–：:\s]+/, '').trim();
    return { questKey: byVp.character, questType: byVp.questType, stepTitle, unlockAtOverride: '' };
  }

  return null;
}

function getMergedSideQuestDef(character) {
  const metaDef = SIDE_QUEST_BY_KEY.get(character);
  const builtin = BUILTIN_COMPANIONS.find((b) => b.character === character);
  if (!metaDef) return builtin || null;
  return {
    ...builtin,
    ...metaDef,
    unlockAtVer: metaDef.unlockAtVer || builtin?.unlockAtVer || metaDef.sourceVer,
  };
}

export function buildMapsFromParsedItems(items) {
  const mainGroups = new Map();
  const compGroups = new Map();

  for (const item of items) {
    const cleanTitle = item.cleanTitle || '未知章节';
    const sideInfo = resolveSideQuestClassification(item);
    if (sideInfo) {
      const keyword = `v${item.verStr} Part ${item.partNum}`;
      if (!compGroups.has(sideInfo.questKey)) compGroups.set(sideInfo.questKey, []);
      compGroups.get(sideInfo.questKey).push({
        origPartNum: item.partNum,
        rawTitle: cleanTitle,
        title: sideInfo.stepTitle,
        sourceVer: item.verStr,
        keyword,
        entryName: item.entryName || `${keyword}: ${cleanTitle}`,
        unlockAtOverride: sideInfo.unlockAtOverride,
        questType: sideInfo.questType,
      });
      continue;
    }

    let group = mainGroups.get(item.verStr);
    if (!group) {
      group = { major: item.major, minor: item.minor, itemsByPart: new Map() };
      mainGroups.set(item.verStr, group);
    }
    const weightPartNum = Number.isFinite(Number(item.weightPartNum)) ? Number(item.weightPartNum) : item.partNum;
    group.itemsByPart.set(item.partNum, {
      partNum: item.partNum,
      weightPartNum,
      cleanTitle,
    });
  }

  const sortedVers = [...mainGroups.entries()].sort(
    (a, b) => a[1].major * 1000 + a[1].minor - (b[1].major * 1000 + b[1].minor)
  );
  const storyMap = [];
  const lines = [];
  for (const [version, group] of sortedVers) {
    const sortedItems = [...group.itemsByPart.values()].sort((a, b) => a.partNum - b.partNum);
    if (sortedItems.length === 0) continue;
    const parts = [];
    const partWeights = [];
    const partMeta = [];
    sortedItems.forEach((entry, idx) => {
      parts.push(entry.cleanTitle);
      partWeights.push(entry.weightPartNum);
      partMeta.push({ partNum: idx + 1, weightPartNum: entry.weightPartNum, title: entry.cleanTitle });
      lines.push(`v${version} Part ${entry.weightPartNum}: ${entry.cleanTitle}`);
    });
    storyMap.push({ version, parts, partWeights, partMeta });
  }

  const companionMap = [];
  for (const [character, rawSteps] of compGroups.entries()) {
    const stepByKey = new Map();
    for (const s of rawSteps) {
      stepByKey.set(`${s.sourceVer}#${s.origPartNum}`, {
        origPartNum: s.origPartNum,
        rawTitle: s.rawTitle,
        title: s.title,
        sourceVer: s.sourceVer,
        keyword: s.keyword,
        entryName: s.entryName,
      });
    }
    const steps = [...stepByKey.values()].sort(
      (a, b) => compareVersionStr(a.sourceVer, b.sourceVer) || a.origPartNum - b.origPartNum
    );
    const def = getMergedSideQuestDef(character);
    const sourceVer = def?.sourceVer || steps[0]?.sourceVer || '1.0';
    const unlockAtVer = rawSteps[0]?.unlockAtOverride || def?.unlockAtVer || (sourceVer === '1.4' ? '1.3' : sourceVer);
    const questType = def?.questType || rawSteps[0]?.questType || 'character';
    const title = def?.title || stripPartSuffix(steps[0]?.title || `${character}支线`);
    const displayTitle = def?.displayTitle || (questType === 'character' ? `${character} · ${title}` : title);
    companionMap.push({ character, title, displayTitle, questType, sourceVer, unlockAtVer, steps });
  }
  companionMap.sort(
    (a, b) =>
      compareVersionStr(a.sourceVer, b.sourceVer) ||
      (a.steps[0]?.origPartNum || 0) - (b.steps[0]?.origPartNum || 0)
  );

  return { storyMap, companionMap, rawText: lines.join('\n') };
}

export function mergeCompanionMaps(scannedList, fallbackList) {
  const byChar = new Map();
  for (const item of fallbackList || []) {
    if (item?.character) byChar.set(item.character, item);
  }
  for (const item of scannedList || []) {
    if (item?.character) byChar.set(item.character, item);
  }
  return [...byChar.values()].sort(
    (a, b) =>
      compareVersionStr(a.sourceVer, b.sourceVer) ||
      (a.steps?.[0]?.origPartNum || 0) - (b.steps?.[0]?.origPartNum || 0)
  );
}

export function formatStoryDisplayString(state, storyMap, companionMap) {
  const ac = state?.activeCompanion;
  if (ac && ac.character) {
    const comp = findCompanionEntry(companionMap || [], ac.character);
    const stepIdx = Math.max(0, parseInt(ac.stepIdx, 10) || 0);
    const step = comp?.steps?.[stepIdx] || comp?.steps?.[0];
    if (step) {
      const ver = comp.sourceVer || step.sourceVer || ac.sourceVer || '1.0';
      return `v${ver} Part ${step.origPartNum}: ${step.rawTitle}`;
    }
    return `v${ac.sourceVer || '1.0'} Part ${stepIdx + 1}: ${ac.character}支线`;
  }

  if (!storyMap || storyMap.length === 0) return 'Database Missing';
  let mIdx = parseInt(state?.majorVerIdx, 10);
  if (!Number.isFinite(mIdx) || mIdx < 0) mIdx = 0;
  if (mIdx >= storyMap.length) mIdx = storyMap.length - 1;
  const currentVerObj = storyMap[mIdx];
  if (!currentVerObj) return 'Data Error';

  let pIdx = parseInt(state?.partIdx, 10);
  if (!Number.isFinite(pIdx) || pIdx < 0) pIdx = 0;
  if (pIdx >= currentVerObj.parts.length) pIdx = currentVerObj.parts.length - 1;
  const rawPart = currentVerObj.parts[pIdx];
  const rawTitle = typeof rawPart === 'object' ? rawPart?.title || '' : rawPart;
  const verStr = currentVerObj.version;
  if (state?.isPostScript) {
    return `v${verStr} 后日谈: ${stripPartSuffix(rawTitle)} (已完结)`;
  }
  const partNum = resolveWeightPartNum(currentVerObj, pIdx);
  return `v${verStr} Part ${partNum}: ${rawTitle}`;
}

export function runComputeNextStoryStep(state, storyMap, companionMap, opts = {}) {
  if (state.activeCompanion && state.activeCompanion.character) {
    const ac = state.activeCompanion;
    const comp = findCompanionEntry(companionMap || [], ac.character);
    const steps = comp?.steps || [];
    const curStep = Math.max(0, parseInt(ac.stepIdx, 10) || 0);
    if (curStep + 1 < steps.length) {
      return {
        majorVerIdx: state.majorVerIdx ?? 0,
        partIdx: state.partIdx ?? 0,
        isPostScript: false,
        activeCompanion: {
          ...ac,
          character: comp?.character || ac.character,
          sourceVer: comp?.sourceVer || ac.sourceVer,
          stepIdx: curStep + 1,
        },
        companionStep: steps[curStep + 1],
        companionCompleted: null,
        returnedToMain: false,
        atVersionEnd: false,
        hitFinalEnd: false,
        unlockedCompanions: [],
      };
    }
    const rm = ac.returnMain || {
      majorVerIdx: state.majorVerIdx ?? 0,
      partIdx: state.partIdx ?? 0,
      isPostScript: true,
      _anchorVer: state._anchorVer,
    };
    let retMajor = parseInt(rm.majorVerIdx, 10) || 0;
    if (rm._anchorVer && storyMap.length > 0) {
      const idx = storyMap.findIndex((v) => v.version === rm._anchorVer);
      if (idx >= 0) retMajor = idx;
    }
    if (storyMap.length > 0) retMajor = Math.max(0, Math.min(retMajor, storyMap.length - 1));
    const maxP = storyMap[retMajor]?.parts?.length || 1;
    const retPart = Math.max(0, Math.min(parseInt(rm.partIdx, 10) || 0, maxP - 1));
    return {
      majorVerIdx: retMajor,
      partIdx: retPart,
      isPostScript: Boolean(rm.isPostScript),
      _anchorVer: storyMap[retMajor]?.version || rm._anchorVer || state._anchorVer,
      activeCompanion: null,
      companionCompleted: comp?.character || ac.character,
      returnedToMain: true,
      returnMain: rm,
      atVersionEnd: false,
      hitFinalEnd: false,
      unlockedCompanions: [],
    };
  }

  let nextMajor = Math.max(0, Math.min(parseInt(state.majorVerIdx, 10) || 0, Math.max(0, storyMap.length - 1)));
  const currentVerData = storyMap[nextMajor];
  let nextPart = Math.max(0, parseInt(state.partIdx, 10) || 0);
  let nextPS = Boolean(state.isPostScript);
  let hitFinalEnd = false;
  let atVersionEnd = false;

  if (currentVerData) {
    const totalParts = currentVerData.parts.length;
    nextPart = Math.min(nextPart, totalParts - 1);
    if (nextPS) {
      if (nextPart >= totalParts - 1) {
        if (nextMajor + 1 < storyMap.length) {
          nextMajor += 1;
          nextPart = 0;
          nextPS = false;
        } else {
          nextPS = true;
          hitFinalEnd = true;
        }
      } else {
        nextPS = false;
        nextPart += 1;
      }
    } else if (nextPart >= totalParts - 1) {
      atVersionEnd = true;
      if (opts.skipPostScript && nextMajor + 1 < storyMap.length) {
        nextMajor += 1;
        nextPart = 0;
        nextPS = false;
      } else {
        nextPS = true;
      }
    } else {
      nextPart += 1;
    }
  }

  const verStr = currentVerData?.version || '';
  const unlockedCompanions =
    atVersionEnd && verStr
      ? getCompanionsUnlockedAtVersion(verStr, companionMap, opts.completedCompanions || {})
      : [];

  return {
    majorVerIdx: nextMajor,
    partIdx: nextPart,
    isPostScript: nextPS,
    _anchorVer: storyMap[nextMajor]?.version || verStr || '1.0',
    activeCompanion: null,
    companionCompleted: null,
    returnedToMain: false,
    atVersionEnd,
    hitFinalEnd,
    unlockedCompanions,
  };
}
