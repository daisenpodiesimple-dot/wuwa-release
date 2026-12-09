/**
 * @file story-calculator.js
 * @description 核心剧情与角色派生计算引擎 `calculateStoryLogic`（MVU V3 伴星解耦版）
 */

import { publishCalculateStoryLogic } from '../../../shared/contracts/story-shared.js';
import { toSmartBool } from '../../../shared/utils/common.js';
import { isV1StatData, needsFullV1Migration } from '../../../shared/migration/v1-to-v2.js';
import {
  computeNextStoryStep,
  getCompanionMap,
  getStoryDisplayString,
  getStoryMap,
  resolveStoryPartIdx,
  resolveWeightPartNum,
} from '../data/story-db.js';
import { findCompanionEntry } from './story-step-engine.js';
import {
  buildAdvancedEventFields,
  buildJumpedEventFields,
  buildSceneJumpEventFields,
} from '../data/attitude-prompts.js';
import { cloneDeep, getCurrentDepth, toast } from './host-env.js';
import {
  buildReturnMainSnapshot,
  ensureStoryDomains,
  findCompanionStepByVersionPart,
  initAndMigrateStoryState,
  restoreMainlineFromReturnMain,
  updateCharacterRelations,
} from './story-state-v3.js';

function resetMainlineProgressIfMissing(
  data,
  returnMain,
  majorVerIdx,
  partIdx,
  isPostScript,
  storyMap,
  companionMap
) {
  if (
    returnMain?.progress &&
    typeof returnMain.progress === 'object' &&
    Object.keys(returnMain.progress).length > 0
  ) {
    return;
  }
  const retDisp = getStoryDisplayString(
    { majorVerIdx, partIdx, isPostScript, activeCompanion: null },
    storyMap,
    companionMap
  );
  data.剧情.主线进度 = {
    已完成事件: '无',
    已完成节点: '无',
    ...buildAdvancedEventFields(retDisp),
  };
}

/**
 * 根据 MVU `stat_data` 计算剧情进度、伴星状态、权重、三轴复合态度与伏笔形状兜底
 * 注意：函数名 `calculateStoryLogic` 为跨模块契约与热更新加载器 `verifyToken`，严禁改名。
 * @param {Record<string, any>} stat_data
 * @returns {Record<string, any>}
 */
export function calculateStoryLogic(stat_data) {
  if (!stat_data) return stat_data;
  if (isV1StatData(stat_data) || needsFullV1Migration(stat_data)) {
    return stat_data;
  }
  const data = cloneDeep(stat_data);
  ensureStoryDomains(data);
  const storyMap = getStoryMap();
  const companionMap = getCompanionMap();

  // 过渡期过期清理：当前楼层超过触发楼层 + 1 时视为过渡结束
  const currentDepth = getCurrentDepth();
  const triggerDepth = data._trans_depth !== undefined ? data._trans_depth : -999;
  if (data._trans_prompt && currentDepth > triggerDepth + 1) {
    console.log('[StoryLogic] 过渡期结束，清理所有临时数据。');
    data._trans_prompt = null;
    data._trans_depth = null;
    data._backupContext = null;
  }

  let {
    majorVerIdx,
    partIdx,
    isPostScript,
    anchorVer,
    activeCompanion,
    companionAutoUnlock,
  } = initAndMigrateStoryState(data, storyMap, companionMap);

  const cmd = data.指令 || {};
  let storyJumped = false;
  let jumpSceneLabel = '';
  let jumpNextSceneLabel = '';

  // 1. 高潮计数重置
  if (cmd.重置高潮计数_角色名) {
    const targetName = String(cmd.重置高潮计数_角色名).trim();
    if (['主角', '玩家', 'user', 'me'].includes(targetName.toLowerCase())) {
      if (data.玩家?.性爱状态) data.玩家.性爱状态.高潮计数 = 0;
    } else if (data.角色 && data.角色[targetName]?.性爱状态) {
      data.角色[targetName].性爱状态.高潮计数 = 0;
    }
  }

  // 2. 支线完成状态手动覆写 / 开启支线 / 退出支线（以新键为主，兼容接住旧伴星指令名）
  const setSideDoneCmd = cmd.设置支线完成 || cmd.设置伴星完成;
  const startSideCmd = cmd.开启支线 || cmd.开启伴星;
  const exitSideCmd = cmd.退出支线 || cmd.退出伴星;

  if (setSideDoneCmd && setSideDoneCmd.character) {
    const rawCh = String(setSideDoneCmd.character).trim();
    const resolved = findCompanionEntry(companionMap, rawCh);
    const ch = resolved?.character || rawCh;
    if (ch) data.剧情.已完成支线[ch] = toSmartBool(setSideDoneCmd.completed, false);
  }

  if (startSideCmd && startSideCmd.character) {
    const rawCh = String(startSideCmd.character).trim();
    const comp = findCompanionEntry(companionMap, rawCh);
    if (comp) {
      const returnMain =
        activeCompanion?.returnMain ||
        buildReturnMainSnapshot(
          data,
          majorVerIdx,
          partIdx,
          isPostScript,
          storyMap[majorVerIdx]?.version || anchorVer
        );
      const maxStep = Math.max(0, (comp.steps?.length || 1) - 1);
      const reqStep = parseInt(startSideCmd.stepIdx, 10);
      const stepIdx = Number.isFinite(reqStep) ? Math.max(0, Math.min(reqStep, maxStep)) : 0;
      activeCompanion = { character: comp.character, sourceVer: comp.sourceVer, stepIdx, returnMain };
      isPostScript = false;
      storyJumped = true;
      if (typeof startSideCmd.sceneLabel === 'string') {
        jumpSceneLabel = startSideCmd.sceneLabel.trim();
        jumpNextSceneLabel = typeof startSideCmd.nextSceneLabel === 'string' ? startSideCmd.nextSceneLabel.trim() : '';
      }
    }
  } else if (exitSideCmd) {
    if (activeCompanion) {
      if (exitSideCmd?.markCompleted === true) {
        data.剧情.已完成支线[activeCompanion.character] = true;
      }
      const prevReturnMain = activeCompanion.returnMain;
      ({ majorVerIdx, partIdx, isPostScript } = restoreMainlineFromReturnMain(
        data,
        prevReturnMain,
        storyMap
      ));
      activeCompanion = null;
      resetMainlineProgressIfMissing(
        data,
        prevReturnMain,
        majorVerIdx,
        partIdx,
        isPostScript,
        storyMap,
        companionMap
      );
    }
  } else if (cmd.跳转版本_选项) {
    const opt = cmd.跳转版本_选项;
    const targetMajor = opt.v ?? opt.majorVerIdx;
    const targetPart = opt.p ?? opt.partIdx ?? 0;
    const targetPS = opt.ps ?? opt.isPostScript ?? false;
    if (storyMap[targetMajor]) {
      activeCompanion = null;
      majorVerIdx = targetMajor;
      const maxP = storyMap[targetMajor].parts.length;
      partIdx = Math.max(0, Math.min(parseInt(targetPart, 10) || 0, maxP - 1));
      isPostScript = Boolean(targetPS);
      storyJumped = true;
      if (typeof opt.sceneLabel === 'string') {
        jumpSceneLabel = opt.sceneLabel.trim();
        jumpNextSceneLabel = typeof opt.nextSceneLabel === 'string' ? opt.nextSceneLabel.trim() : '';
      }
    }
  } else if (cmd.跳转版本) {
    const jumpInput = String(cmd.跳转版本).trim();
    const match = jumpInput.match(/v?(\d+\.\d+)(?:\s*(?:Part|P)\s*(\d+))?/i);
    if (match) {
      const targetVer = match[1];
      const hasExplicitPart = Boolean(match[2]);
      const targetPartNum = hasExplicitPart ? parseInt(match[2], 10) : 1;
      const targetIdx = storyMap.findIndex((ver) => ver.version === targetVer);
      const matchedComp =
        hasExplicitPart || targetIdx === -1
          ? findCompanionStepByVersionPart(companionMap, targetVer, targetPartNum)
          : null;
      if (matchedComp) {
        const returnMain =
          activeCompanion?.returnMain ||
          buildReturnMainSnapshot(
            data,
            majorVerIdx,
            partIdx,
            isPostScript,
            storyMap[majorVerIdx]?.version || anchorVer
          );
        activeCompanion = {
          character: matchedComp.comp.character,
          sourceVer: matchedComp.comp.sourceVer,
          stepIdx: matchedComp.stepIdx,
          returnMain,
        };
        isPostScript = false;
        storyJumped = true;
      } else if (targetIdx !== -1) {
        activeCompanion = null;
        majorVerIdx = targetIdx;
        partIdx = hasExplicitPart ? resolveStoryPartIdx(storyMap[targetIdx], targetPartNum) : 0;
        isPostScript =
          cmd.修改后日谈模式为 !== null && cmd.修改后日谈模式为 !== undefined
            ? cmd.修改后日谈模式为 === true
            : false;
        storyJumped = true;
      }
    }
  } else if (cmd.修改后日谈模式为 !== null && cmd.修改后日谈模式为 !== undefined) {
    if (!activeCompanion) {
      isPostScript = cmd.修改后日谈模式为 === true;
    }
  } else if (cmd.推进剧情 === true) {
    // 3. 推进剧情（伴星中推进伴星步/完结回主线；主线推进跳过伴星；与上方切换/跳转互斥）
    const step = computeNextStoryStep(
      {
        majorVerIdx,
        partIdx,
        isPostScript,
        activeCompanion,
        _anchorVer: storyMap[majorVerIdx]?.version || anchorVer,
      },
      storyMap,
      companionMap,
      {
        skipPostScript: Boolean(cmd.跳过后日谈),
        completedCompanions: data.剧情.已完成支线,
      }
    );
    if (step.companionCompleted) {
      data.剧情.已完成支线[step.companionCompleted] = true;
    }
    if (step.returnedToMain) {
      ({ majorVerIdx, partIdx, isPostScript } = restoreMainlineFromReturnMain(
        data,
        step.returnMain,
        storyMap
      ));
      activeCompanion = null;
      resetMainlineProgressIfMissing(
        data,
        step.returnMain,
        majorVerIdx,
        partIdx,
        isPostScript,
        storyMap,
        companionMap
      );
    } else {
      majorVerIdx = step.majorVerIdx;
      partIdx = step.partIdx;
      isPostScript = step.isPostScript;
      activeCompanion = step.activeCompanion || null;
      if (step.hitFinalEnd) {
        toast('warning', '已是最终版本后日谈，无法继续推进。');
      }
      const prog = data.剧情.主线进度;
      prog.已完成事件 = prog.当前事件 || '无';
      prog.已完成节点 = prog.当前节点 || '无';
      const newDisp = getStoryDisplayString(
        { majorVerIdx, partIdx, isPostScript, activeCompanion },
        storyMap,
        companionMap
      );
      Object.assign(prog, buildAdvancedEventFields(newDisp));
    }
  }

  // 跳转后同步重置主线事件节点，防止残留旧章节节点
  if (storyJumped) {
    const prog = data.剧情.主线进度;
    prog.已完成事件 = prog.当前事件 || '无';
    prog.已完成节点 = prog.当前节点 || '无';
    const jumpedDisplay = getStoryDisplayString(
      { majorVerIdx, partIdx, isPostScript, activeCompanion },
      storyMap,
      companionMap
    );
    Object.assign(
      prog,
      jumpSceneLabel
        ? buildSceneJumpEventFields(jumpedDisplay, jumpSceneLabel, jumpNextSceneLabel)
        : buildJumpedEventFields(jumpedDisplay)
    );
  }

  // 4. 计算章节显示与权重（伴星进行中严格保持主线权重与主线索引不变，是否为后日谈必须为 false）
  if (storyMap.length > 0 && majorVerIdx >= storyMap.length) {
    majorVerIdx = storyMap.length - 1;
  }
  const currentVerObj = storyMap[majorVerIdx];
  const currentAnchorVer = currentVerObj ? currentVerObj.version : anchorVer || '1.0';
  const effectivePS = activeCompanion ? false : Boolean(isPostScript);
  const weightPS = activeCompanion
    ? Boolean(activeCompanion.returnMain?.isPostScript)
    : Boolean(isPostScript);
  const displayString = getStoryDisplayString(
    { majorVerIdx, partIdx, isPostScript: effectivePS, activeCompanion },
    storyMap,
    companionMap
  );

  let weightValue = 0;
  if (currentVerObj) {
    const [major, minor] = currentVerObj.version.split('.').map((n) => parseInt(n, 10) || 0);
    const partVal = resolveWeightPartNum(currentVerObj, partIdx);
    const baseWeight = major * 1000 + minor * 100;
    weightValue = weightPS ? baseWeight + 1 + partVal : baseWeight + partVal;
  }

  // 5. 角色三轴复合态度派生与归属分类
  updateCharacterRelations(data);

  data._storyState = {
    majorVerIdx,
    partIdx,
    isPostScript: effectivePS,
    _anchorVer: currentAnchorVer,
    _schemaVer: 4,
    ...(companionAutoUnlock !== undefined ? { _companionAutoUnlock: companionAutoUnlock } : {}),
    _companionMigrated: true,
    _sideQuestMigrated: true,
    activeCompanion,
  };
  data.指令 = {
    推进剧情: null,
    跳转版本: null,
    跳转版本_选项: null,
    修改后日谈模式为: null,
    重置高潮计数_角色名: null,
  };

  data.剧情.是否为后日谈 = effectivePS;
  data.剧情.剧情显示 = displayString;
  data.剧情.剧情权重 = weightValue;
  data.剧情权重 = weightValue;
  data.剧情.当前支线 = activeCompanion ? activeCompanion.character : null;

  if (!Array.isArray(data.剧情.剧情触发器)) {
    data.剧情.剧情触发器 =
      data.剧情.剧情触发器 && typeof data.剧情.剧情触发器 === 'object'
        ? Object.values(data.剧情.剧情触发器)
        : [];
  }
  if (!Array.isArray(data.剧情.伏笔)) {
    data.剧情.伏笔 =
      data.剧情.伏笔 && typeof data.剧情.伏笔 === 'object' ? Object.values(data.剧情.伏笔) : [];
  }

  return data;
}

/**
 * 将 `calculateStoryLogic` 挂载到所有可达全局对象
 */
export function exposeCalculateStoryLogic() {
  publishCalculateStoryLogic(calculateStoryLogic);
}
