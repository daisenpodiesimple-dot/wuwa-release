/**
 * @file story-state-v3.js
 * @description v3/v4 统一支线解耦状态机迁移与 returnMain 断点恢复辅助纯函数
 */

import { compareVersionStr } from '../../../shared/contracts/companion.js';
import { buildRelationAttitude } from '../data/attitude-prompts.js';
import { cloneDeep } from './host-env.js';
import { findCompanionEntry } from './story-step-engine.js';

export function ensureStoryDomains(data) {
  if (!data.世界 || typeof data.世界 !== 'object') data.世界 = {};
  if (!data.玩家 || typeof data.玩家 !== 'object') data.玩家 = {};
  if (!data.角色 || typeof data.角色 !== 'object') data.角色 = {};
  if (!data.剧情 || typeof data.剧情 !== 'object') data.剧情 = {};
  if (!data.剧情.主线进度 || typeof data.剧情.主线进度 !== 'object') data.剧情.主线进度 = {};
  if (!data.剧情.事件 || typeof data.剧情.事件 !== 'object') data.剧情.事件 = {};
  if (!data.剧情.分歧 || typeof data.剧情.分歧 !== 'object') data.剧情.分歧 = {};
  if (!data.剧情.约定 || typeof data.剧情.约定 !== 'object') data.剧情.约定 = {};
  data.剧情.已完成伴星 = normalizeCompletedCompanionsMap(data.剧情.已完成伴星);
  if (data.剧情.当前伴星 === undefined) data.剧情.当前伴星 = null;
}

export function updateCharacterRelations(data) {
  Object.keys(data.角色).forEach((key) => {
    const char = data.角色[key];
    if (!char || typeof char !== 'object') return;
    if (!char.对主角关系 || typeof char.对主角关系 !== 'object') {
      char.对主角关系 = { 好感度: 20, 信任度: 20, 亲密度: 0, _对主角的态度: '', 关系定位: '陌生人', 对主角的称呼: '' };
    }
    const clampAxis = (v, fb) => {
      const n = Number(v);
      return Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : fb;
    };
    char.对主角关系.好感度 = clampAxis(char.对主角关系.好感度, 20);
    char.对主角关系.信任度 = clampAxis(char.对主角关系.信任度, 20);
    char.对主角关系.亲密度 = clampAxis(char.对主角关系.亲密度, 0);
    if (char.性爱状态?.是否正在性爱 === true || String(char.性爱状态?.是否正在性爱).toLowerCase() === 'true') {
      char.归属 = '牵绊';
    } else if (char.归属 !== '牵绊' && char.归属 !== '同伴') {
      const hasPrivObj = Boolean(char.私密资料 || char.性爱状态);
      const hasRealSexRecord = Boolean(
        char.私密资料?.已经历初夜 === true ||
          char.私密资料?.是否经历初夜 === true ||
          (Array.isArray(char.私密资料?.性爱日志) && char.私密资料.性爱日志.length > 0) ||
          (char.私密资料?.性爱经验 && String(char.私密资料.性爱经验).trim() !== '无')
      );
      const isIntimateRel = /(?:恋人|暧昧|伴侣|配偶|夫妻|道侣|情人|爱人)/.test(String(char.对主角关系.关系定位 || ''));
      if (char.性别 === '男' && !hasRealSexRecord && !isIntimateRel) {
        char.归属 = '同伴';
        delete char.性爱状态;
        delete char.私密资料;
      } else {
        char.归属 = hasPrivObj ? '牵绊' : '同伴';
      }
    }
    const isBond = char.归属 === '牵绊';
    if (char.私密资料 && typeof char.私密资料 === 'object') {
      if (char.私密资料.已经历初夜 === undefined && char.私密资料.是否经历初夜 !== undefined) {
        char.私密资料.已经历初夜 = Boolean(char.私密资料.是否经历初夜);
      }
      delete char.私密资料.是否经历初夜;
    }
    char.对主角关系._对主角的态度 = buildRelationAttitude(char.对主角关系, isBond);
  });
}

function toBool(val, fallback = false) {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'number') return val === 1;
  if (typeof val === 'string') {
    const s = val.toLowerCase().trim();
    if (s === 'true' || s === 'yes' || s === '1') return true;
    if (s === 'false' || s === 'no' || s === '0') return false;
  }
  return fallback;
}

export function normalizeCompletedCompanionsMap(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [k, v] of Object.entries(raw)) {
    const ch = String(k || '').trim();
    if (!ch || ch === '__proto__' || ch === 'constructor' || ch === 'prototype') continue;
    if (v === undefined || v === null) continue;
    out[ch] = toBool(v, false);
  }
  return out;
}

export function findCompanionStepByVersionPart(companionMap, verStr, partNum) {
  for (const comp of companionMap || []) {
    const steps = Array.isArray(comp?.steps) ? comp.steps : [];
    const stepIdx = steps.findIndex(
      (s) => s.sourceVer === verStr && Number(s.origPartNum) === Number(partNum)
    );
    if (stepIdx >= 0) return { comp, stepIdx };
  }
  return null;
}

export function normalizeActiveCompanion(rawAc, companionMap) {
  if (!rawAc || typeof rawAc !== 'object' || !rawAc.character) return null;
  const rawChar = String(rawAc.character).trim();
  if (!rawChar) return null;
  const comp = findCompanionEntry(companionMap || [], rawChar);
  const character = comp?.character || rawChar;
  const maxStep = Math.max(0, (comp?.steps?.length || 1) - 1);
  const rawStep = parseInt(rawAc.stepIdx, 10);
  const stepIdx = Number.isFinite(rawStep) ? Math.max(0, Math.min(rawStep, maxStep)) : 0;
  const rm = rawAc.returnMain && typeof rawAc.returnMain === 'object' ? rawAc.returnMain : null;
  return {
    character,
    sourceVer: comp?.sourceVer || String(rawAc.sourceVer || '1.0'),
    stepIdx,
    returnMain: rm
      ? {
          majorVerIdx: Number.isFinite(Number(rm.majorVerIdx)) ? Number(rm.majorVerIdx) : 0,
          partIdx: Number.isFinite(Number(rm.partIdx)) ? Number(rm.partIdx) : 0,
          isPostScript: toBool(rm.isPostScript, true),
          _anchorVer: typeof rm._anchorVer === 'string' ? rm._anchorVer : '1.0',
          progress: rm.progress && typeof rm.progress === 'object' ? cloneDeep(rm.progress) : null,
          longTermGoal: typeof rm.longTermGoal === 'string' ? rm.longTermGoal : '',
          termCond: typeof rm.termCond === 'string' ? rm.termCond : '',
        }
      : null,
  };
}

export function buildReturnMainSnapshot(data, majorVerIdx, partIdx, isPostScript, anchorVer) {
  return {
    majorVerIdx,
    partIdx,
    isPostScript: Boolean(isPostScript),
    _anchorVer: anchorVer || '1.0',
    progress: cloneDeep(data?.剧情?.主线进度 || {}),
    longTermGoal: typeof data?.剧情?.当前长期目标 === 'string' ? data.剧情.当前长期目标 : '',
    termCond: typeof data?.剧情?.章节终止条件 === 'string' ? data.剧情.章节终止条件 : '',
  };
}

export function restoreMainlineFromReturnMain(data, returnMain, storyMap) {
  const rm = returnMain || {};
  let majorVerIdx = Number.isFinite(Number(rm.majorVerIdx)) ? Number(rm.majorVerIdx) : 0;
  if (rm._anchorVer && storyMap.length > 0) {
    const idx = storyMap.findIndex((v) => v.version === rm._anchorVer);
    if (idx >= 0) majorVerIdx = idx;
  }
  if (storyMap.length > 0) {
    majorVerIdx = Math.max(0, Math.min(majorVerIdx, storyMap.length - 1));
  }
  const maxP = storyMap[majorVerIdx]?.parts?.length || 1;
  const partIdx = Math.max(0, Math.min(Number(rm.partIdx) || 0, maxP - 1));
  const isPostScript = Boolean(rm.isPostScript);

  if (rm.progress && typeof rm.progress === 'object' && Object.keys(rm.progress).length > 0) {
    data.剧情.主线进度 = cloneDeep(rm.progress);
  }
  if (typeof rm.longTermGoal === 'string') {
    data.剧情.当前长期目标 = rm.longTermGoal;
  }
  if (typeof rm.termCond === 'string') {
    data.剧情.章节终止条件 = rm.termCond;
  }
  return { majorVerIdx, partIdx, isPostScript };
}

function applyAutoUnlockIntoMap(targetMap, targetVer, companionMap, excludeSourceVer = '') {
  const target = String(targetVer || '').trim();
  if (!target) return;
  for (const item of companionMap || []) {
    const ch = String(item?.character || '').trim();
    const unlockVer = String(item?.unlockAtVer || item?.sourceVer || '').trim();
    const srcVer = String(item?.sourceVer || unlockVer || '').trim();
    if (!ch || !unlockVer) continue;
    if (excludeSourceVer && compareVersionStr(srcVer, excludeSourceVer) >= 0) continue;
    if (compareVersionStr(unlockVer, target) < 0 && targetMap[ch] === undefined) {
      targetMap[ch] = true;
    }
  }
}

function anchorToPrevVersionEnd(storyMap, targetPrevVer, fallbackIdx = 0) {
  if (!Array.isArray(storyMap) || storyMap.length === 0) {
    return { majorVerIdx: 0, partIdx: 0, anchorVer: targetPrevVer };
  }
  const idx = storyMap.findIndex((v) => v.version === targetPrevVer);
  const majorVerIdx = idx >= 0 ? idx : Math.max(0, Math.min(fallbackIdx, storyMap.length - 1));
  const partIdx = Math.max(0, (storyMap[majorVerIdx]?.parts?.length || 1) - 1);
  return { majorVerIdx, partIdx, anchorVer: storyMap[majorVerIdx]?.version || targetPrevVer };
}

function enterMigratedSideQuest(data, companionMap, key, stepIdx, majorVerIdx, partIdx, anchorVer) {
  const comp = findCompanionEntry(companionMap, key);
  if (!comp) return null;
  const maxStep = Math.max(0, (comp.steps?.length || 1) - 1);
  return {
    character: comp.character,
    sourceVer: comp.sourceVer,
    stepIdx: Math.max(0, Math.min(stepIdx, maxStep)),
    returnMain: buildReturnMainSnapshot(data, majorVerIdx, partIdx, true, anchorVer),
  };
}

export function initAndMigrateStoryState(data, storyMap, companionMap) {
  const rawSt = data._storyState && typeof data._storyState === 'object' ? data._storyState : {};
  let majorVerIdx = parseInt(rawSt.majorVerIdx, 10);
  if (!Number.isFinite(majorVerIdx) || majorVerIdx < 0) majorVerIdx = 0;
  let partIdx = parseInt(rawSt.partIdx, 10);
  if (!Number.isFinite(partIdx) || partIdx < 0) partIdx = 0;
  const rawPartIdx = partIdx;
  let isPostScript = toBool(rawSt.isPostScript, false);
  let anchorVer = typeof rawSt._anchorVer === 'string' ? rawSt._anchorVer.trim() : '';
  let activeCompanion = normalizeActiveCompanion(rawSt.activeCompanion, companionMap);

  const schemaVer = Number(rawSt._schemaVer) || 2;
  const alreadyMigrated = rawSt._companionMigrated === true;
  const needSideQuestMigration = schemaVer < 4 || rawSt._sideQuestMigrated !== true;
  const hasAutoFlag = Object.prototype.hasOwnProperty.call(rawSt, '_companionAutoUnlock');
  const companionAutoUnlock = hasAutoFlag ? toBool(rawSt._companionAutoUnlock, true) : undefined;
  const autoUnlockDisabled = hasAutoFlag && companionAutoUnlock === false;
  const doneMap = data.剧情.已完成伴星;
  const displayStr = String(data?.剧情?.剧情显示 || '');
  const weightVal = Number(data?.剧情?.剧情权重 || data?.剧情权重 || 0);
  let migratedNow = false;

  // 1. 存量移除版本（v1.4 / v2.1 / v2.3）旧档无损迁移至前序主线后日谈及对应支线状态
  if (anchorVer === '1.4' && !storyMap.some((v) => v.version === '1.4') && storyMap.length > 0) {
    if ((schemaVer < 3 || needSideQuestMigration) && !autoUnlockDisabled) {
      applyAutoUnlockIntoMap(doneMap, '1.4', companionMap, '1.4');
    }
    ({ majorVerIdx, partIdx, anchorVer } = anchorToPrevVersionEnd(storyMap, '1.3'));
    if (isPostScript) {
      if (doneMap['椿'] === undefined) doneMap['椿'] = true;
    } else if (!activeCompanion) {
      activeCompanion = enterMigratedSideQuest(data, companionMap, '椿', 0, majorVerIdx, partIdx, anchorVer);
      if (activeCompanion) isPostScript = false;
    }
    migratedNow = true;
  } else if (anchorVer === '2.1' && !storyMap.some((v) => v.version === '2.1') && storyMap.length > 0) {
    if (needSideQuestMigration && !autoUnlockDisabled) {
      applyAutoUnlockIntoMap(doneMap, '2.1', companionMap, '2.1');
    }
    ({ majorVerIdx, partIdx, anchorVer } = anchorToPrevVersionEnd(storyMap, '2.0'));
    if (isPostScript) {
      if (doneMap['叶落无声'] === undefined && (rawPartIdx === 0 || !autoUnlockDisabled)) doneMap['叶落无声'] = true;
      if (rawPartIdx >= 1 && doneMap['老人鱼海'] === undefined) doneMap['老人鱼海'] = true;
    } else if (!activeCompanion) {
      if (rawPartIdx >= 1 && !autoUnlockDisabled && doneMap['叶落无声'] === undefined) doneMap['叶落无声'] = true;
      const targetKey = rawPartIdx >= 1 ? '老人鱼海' : '叶落无声';
      activeCompanion = enterMigratedSideQuest(data, companionMap, targetKey, 0, majorVerIdx, partIdx, anchorVer);
      if (activeCompanion) isPostScript = false;
    }
    migratedNow = true;
  } else if (anchorVer === '2.3' && !storyMap.some((v) => v.version === '2.3') && storyMap.length > 0) {
    if (needSideQuestMigration && !autoUnlockDisabled) {
      applyAutoUnlockIntoMap(doneMap, '2.3', companionMap, '2.3');
    }
    ({ majorVerIdx, partIdx, anchorVer } = anchorToPrevVersionEnd(storyMap, '2.2'));
    if (isPostScript) {
      if (doneMap['唯你的长夏永不凋落'] === undefined && (rawPartIdx <= 1 || !autoUnlockDisabled)) {
        doneMap['唯你的长夏永不凋落'] = true;
      }
      if (rawPartIdx >= 2 && doneMap['赞妮'] === undefined) doneMap['赞妮'] = true;
    } else if (!activeCompanion) {
      if (rawPartIdx <= 1) {
        activeCompanion = enterMigratedSideQuest(data, companionMap, '唯你的长夏永不凋落', rawPartIdx, majorVerIdx, partIdx, anchorVer);
      } else {
        if (!autoUnlockDisabled && doneMap['唯你的长夏永不凋落'] === undefined) doneMap['唯你的长夏永不凋落'] = true;
        activeCompanion = enterMigratedSideQuest(data, companionMap, '赞妮', rawPartIdx - 2, majorVerIdx, partIdx, anchorVer);
      }
      if (activeCompanion) isPostScript = false;
    }
    migratedNow = true;
  }

  // 2. 按 _anchorVer 校准主线索引
  if (storyMap.length > 0) {
    if (anchorVer) {
      const idx = storyMap.findIndex((v) => v.version === anchorVer);
      if (idx >= 0) majorVerIdx = idx;
      else if (majorVerIdx >= storyMap.length) majorVerIdx = storyMap.length - 1;
    } else if (majorVerIdx >= storyMap.length) {
      majorVerIdx = storyMap.length - 1;
    }
  }

  // 3. 存量 v3.4 / v3.7 剥离分幕旧档无损迁移
  const matchedVerStr = storyMap[majorVerIdx]?.version || anchorVer;
  if (needSideQuestMigration && matchedVerStr === '3.4' && storyMap.length > 0) {
    const isExplicitSky = /我们选择天空|v3\.4\s*Part\s*[45]/i.test(displayStr) || weightVal >= 3404;
    if (isExplicitSky || rawPartIdx >= 3) {
      const len34 = storyMap[majorVerIdx]?.parts?.length || 2;
      partIdx = rawPartIdx >= 3 ? Math.max(0, Math.min(rawPartIdx - 3, len34 - 1)) : Math.max(0, Math.min(rawPartIdx, len34 - 1));
      if (!autoUnlockDisabled) applyAutoUnlockIntoMap(doneMap, '3.4', companionMap);
    } else {
      if (!autoUnlockDisabled) applyAutoUnlockIntoMap(doneMap, '3.4', companionMap, '3.4');
      ({ majorVerIdx, partIdx, anchorVer } = anchorToPrevVersionEnd(storyMap, '3.3', majorVerIdx - 1));
      if (isPostScript) {
        if (doneMap['边缘行者联动'] === undefined) doneMap['边缘行者联动'] = true;
      } else if (!activeCompanion) {
        activeCompanion = enterMigratedSideQuest(data, companionMap, '边缘行者联动', rawPartIdx, majorVerIdx, partIdx, anchorVer);
        if (activeCompanion) isPostScript = false;
      }
    }
    migratedNow = true;
  } else if (
    needSideQuestMigration &&
    matchedVerStr === '3.7' &&
    storyMap.length > 0 &&
    (rawPartIdx >= 3 || /璇心如月寄尘情|v3\.7\s*Part\s*4/i.test(displayStr))
  ) {
    if (!autoUnlockDisabled) applyAutoUnlockIntoMap(doneMap, '3.7', companionMap, '3.7');
    partIdx = Math.max(0, (storyMap[majorVerIdx]?.parts?.length || 3) - 1);
    if (isPostScript) {
      if (doneMap['璇心如月寄尘情'] === undefined) doneMap['璇心如月寄尘情'] = true;
    } else if (!activeCompanion) {
      activeCompanion = enterMigratedSideQuest(data, companionMap, '璇心如月寄尘情', 0, majorVerIdx, partIdx, '3.7');
      if (activeCompanion) isPostScript = false;
    }
    migratedNow = true;
  }

  // 4. 存量 V2 旧档停留在已剥离伴星 Part（如 v1.0 P4/5、v2.0 P6/7）转入支线态
  const curVerObj = storyMap[majorVerIdx];
  if (
    schemaVer < 3 &&
    !alreadyMigrated &&
    !activeCompanion &&
    curVerObj &&
    partIdx >= curVerObj.parts.length
  ) {
    const matched = findCompanionStepByVersionPart(companionMap, curVerObj.version, partIdx + 1);
    partIdx = Math.max(0, curVerObj.parts.length - 1);
    if (matched) {
      if (isPostScript) {
        if (doneMap[matched.comp.character] === undefined) doneMap[matched.comp.character] = true;
      } else {
        activeCompanion = {
          character: matched.comp.character,
          sourceVer: matched.comp.sourceVer,
          stepIdx: matched.stepIdx,
          returnMain: buildReturnMainSnapshot(data, majorVerIdx, partIdx, true, curVerObj.version),
        };
        isPostScript = false;
      }
    }
  }

  if (curVerObj) {
    partIdx = Math.max(0, Math.min(partIdx, Math.max(0, curVerObj.parts.length - 1)));
  }

  // 5. 通用 V2/V3 → V4 前置支线完成记忆补全
  const resolvedVer = curVerObj ? curVerObj.version : anchorVer || '1.0';
  if (needSideQuestMigration && !autoUnlockDisabled && !migratedNow) {
    applyAutoUnlockIntoMap(doneMap, resolvedVer, companionMap);
  }

  if (activeCompanion && !activeCompanion.returnMain) {
    activeCompanion.returnMain = buildReturnMainSnapshot(data, majorVerIdx, partIdx, true, resolvedVer);
  }

  return { majorVerIdx, partIdx, isPostScript, anchorVer: resolvedVer, activeCompanion, companionAutoUnlock };
}
