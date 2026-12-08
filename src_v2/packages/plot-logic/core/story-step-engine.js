/**
 * @file story-step-engine.js
 * @description 主线与伴星章节树解析引擎、标题生成与纯函数步进演算
 */

import {
  BUILTIN_COMPANIONS,
  COMPANION_TITLE_RE,
  compareVersionStr,
  getCompanionsUnlockedAtVersion,
} from '../../../shared/contracts/companion.js';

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

export function buildMapsFromParsedItems(items) {
  const mainGroups = new Map();
  const compGroups = new Map();

  for (const item of items) {
    const cleanTitle = item.cleanTitle || '未知章节';
    const compMatch = cleanTitle.match(COMPANION_TITLE_RE);
    if (compMatch) {
      const character = compMatch[1].trim();
      const stepTitle = compMatch[2].trim();
      const keyword = `v${item.verStr} Part ${item.partNum}`;
      if (!compGroups.has(character)) compGroups.set(character, []);
      compGroups.get(character).push({
        origPartNum: item.partNum,
        rawTitle: cleanTitle,
        title: stepTitle,
        sourceVer: item.verStr,
        keyword,
        entryName: item.entryName || `${keyword}: ${cleanTitle}`,
      });
      continue;
    }

    let group = mainGroups.get(item.verStr);
    if (!group) {
      group = { major: item.major, minor: item.minor, partsMap: new Map() };
      mainGroups.set(item.verStr, group);
    }
    group.partsMap.set(item.partNum, cleanTitle);
  }

  const sortedVers = [...mainGroups.entries()].sort(
    (a, b) => a[1].major * 1000 + a[1].minor - (b[1].major * 1000 + b[1].minor)
  );
  const storyMap = [];
  const lines = [];
  for (const [version, group] of sortedVers) {
    const maxPart = Math.max(...group.partsMap.keys());
    const parts = [];
    for (let p = 1; p <= maxPart; p++) {
      const title = group.partsMap.get(p) || '未知过渡章节';
      parts.push(title);
      lines.push(`v${version} Part ${p}: ${title}`);
    }
    storyMap.push({ version, parts });
  }

  const companionMap = [];
  for (const [character, rawSteps] of compGroups.entries()) {
    const stepByKey = new Map();
    for (const s of rawSteps) stepByKey.set(`${s.sourceVer}#${s.origPartNum}`, s);
    const steps = [...stepByKey.values()].sort(
      (a, b) => compareVersionStr(a.sourceVer, b.sourceVer) || a.origPartNum - b.origPartNum
    );
    const builtin = BUILTIN_COMPANIONS.find((b) => b.character === character);
    const sourceVer = builtin?.sourceVer || steps[0]?.sourceVer || '1.0';
    const unlockAtVer = builtin?.unlockAtVer || (sourceVer === '1.4' ? '1.3' : sourceVer);
    const title = builtin?.title || stripPartSuffix(steps[0]?.title || `${character}伴星`);
    companionMap.push({ character, title, sourceVer, unlockAtVer, steps });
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
    const comp = (companionMap || []).find((c) => c.character === ac.character);
    const stepIdx = Math.max(0, parseInt(ac.stepIdx, 10) || 0);
    const step = comp?.steps?.[stepIdx] || comp?.steps?.[0];
    if (step) {
      const ver = comp.sourceVer || step.sourceVer || ac.sourceVer || '1.0';
      return `v${ver} Part ${step.origPartNum}: ${step.rawTitle}`;
    }
    return `v${ac.sourceVer || '1.0'} Part ${stepIdx + 1}: ${ac.character}伴星`;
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
  const rawTitle = currentVerObj.parts[pIdx];
  const verStr = currentVerObj.version;
  if (state?.isPostScript) {
    return `v${verStr} 后日谈: ${stripPartSuffix(rawTitle)} (已完结)`;
  }
  return `v${verStr} Part ${pIdx + 1}: ${rawTitle}`;
}

export function runComputeNextStoryStep(state, storyMap, companionMap, opts = {}) {
  if (state.activeCompanion && state.activeCompanion.character) {
    const ac = state.activeCompanion;
    const comp = companionMap.find((c) => c.character === ac.character);
    const steps = comp?.steps || [];
    const curStep = Math.max(0, parseInt(ac.stepIdx, 10) || 0);
    if (curStep + 1 < steps.length) {
      return {
        majorVerIdx: state.majorVerIdx ?? 0,
        partIdx: state.partIdx ?? 0,
        isPostScript: false,
        activeCompanion: { ...ac, sourceVer: comp?.sourceVer || ac.sourceVer, stepIdx: curStep + 1 },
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
      companionCompleted: ac.character,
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
