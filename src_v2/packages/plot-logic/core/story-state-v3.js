/**
 * @file story-state-v3.js
 * @description v3 伴星解耦状态机迁移与 returnMain 断点恢复辅助纯函数
 */

import { computeAutoCompletedCompanions } from '../../../shared/contracts/companion.js';
import { buildRelationAttitude } from '../data/attitude-prompts.js';
import { cloneDeep } from './host-env.js';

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
  const character = String(rawAc.character).trim();
  if (!character) return null;
  const comp = (companionMap || []).find((c) => c.character === character);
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

function applyAutoUnlockIntoMap(targetMap, targetVer, companionMap) {
  const autoMap = computeAutoCompletedCompanions(targetVer, companionMap);
  for (const [charName, done] of Object.entries(autoMap)) {
    if (done === true && targetMap[charName] === undefined) {
      targetMap[charName] = true;
    }
  }
}

export function initAndMigrateStoryState(data, storyMap, companionMap) {
  const rawSt = data._storyState && typeof data._storyState === 'object' ? data._storyState : {};
  let majorVerIdx = parseInt(rawSt.majorVerIdx, 10);
  if (!Number.isFinite(majorVerIdx) || majorVerIdx < 0) majorVerIdx = 0;
  let partIdx = parseInt(rawSt.partIdx, 10);
  if (!Number.isFinite(partIdx) || partIdx < 0) partIdx = 0;
  let isPostScript = toBool(rawSt.isPostScript, false);
  let anchorVer = typeof rawSt._anchorVer === 'string' ? rawSt._anchorVer.trim() : '';
  let activeCompanion = normalizeActiveCompanion(rawSt.activeCompanion, companionMap);

  const schemaVer = Number(rawSt._schemaVer) || 2;
  const alreadyMigrated = rawSt._companionMigrated === true;
  const hasAutoFlag = Object.prototype.hasOwnProperty.call(rawSt, '_companionAutoUnlock');
  const companionAutoUnlock = hasAutoFlag ? toBool(rawSt._companionAutoUnlock, true) : undefined;
  const autoUnlockDisabled = hasAutoFlag && companionAutoUnlock === false;
  let migratedNow = false;

  // 1. 存量 v1.4（仅含椿伴星）旧档安全迁移：主线锚定至 v1.3 后日谈
  const has14 = storyMap.some((v) => v.version === '1.4');
  if (anchorVer === '1.4' && !has14 && storyMap.length > 0) {
    if (schemaVer < 3 && !alreadyMigrated && !autoUnlockDisabled) {
      applyAutoUnlockIntoMap(data.剧情.已完成伴星, '1.4', companionMap);
    }
    const v13Idx = storyMap.findIndex((v) => v.version === '1.3');
    majorVerIdx = v13Idx >= 0 ? v13Idx : 0;
    partIdx = Math.max(0, (storyMap[majorVerIdx]?.parts?.length || 1) - 1);
    anchorVer = storyMap[majorVerIdx]?.version || '1.3';
    if (isPostScript) {
      if (data.剧情.已完成伴星['椿'] === undefined) data.剧情.已完成伴星['椿'] = true;
      isPostScript = true;
    } else if (!activeCompanion) {
      const chun = companionMap.find((c) => c.character === '椿');
      if (chun) {
        activeCompanion = {
          character: '椿',
          sourceVer: '1.4',
          stepIdx: 0,
          returnMain: buildReturnMainSnapshot(data, majorVerIdx, partIdx, true, anchorVer),
        };
        isPostScript = false;
      }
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

  // 3. 存量 V2 旧档若停留在已剥离的伴星 Part（如 v1.0 P4/5、v2.0 P6/7），无损转入伴星态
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
        if (data.剧情.已完成伴星[matched.comp.character] === undefined) {
          data.剧情.已完成伴星[matched.comp.character] = true;
        }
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

  // 4. 通用 V2 → V3 伴星前置完成记忆迁移
  const resolvedVer = curVerObj ? curVerObj.version : anchorVer || '1.0';
  if (schemaVer < 3 && !alreadyMigrated && !autoUnlockDisabled && !migratedNow) {
    applyAutoUnlockIntoMap(data.剧情.已完成伴星, resolvedVer, companionMap);
  }

  if (activeCompanion && !activeCompanion.returnMain) {
    activeCompanion.returnMain = buildReturnMainSnapshot(
      data,
      majorVerIdx,
      partIdx,
      true,
      resolvedVer
    );
  }

  return { majorVerIdx, partIdx, isPostScript, anchorVer: resolvedVer, activeCompanion, companionAutoUnlock };
}
