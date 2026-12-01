/**
 * @file story-calculator.js
 * @description 核心剧情与角色派生计算引擎 `calculateStoryLogic`（100% 行为等价纯函数 + 全局暴露）
 */

import { publishCalculateStoryLogic } from '../../../shared/contracts/story-shared.js';
import { computeNextStoryStep, getStoryDisplayString, getStoryMap } from '../data/story-db.js';
import {
  buildAdvancedEventFields,
  buildJumpedEventFields,
  getAttitudeByFavorability,
} from '../data/attitude-prompts.js';
import { cloneDeep, getCurrentDepth, toast } from './host-env.js';

/**
 * 根据 MVU `stat_data` 计算所有剧情、角色显隐、好感态度、精简模式与伏笔派生字段
 * 注意：函数名 `calculateStoryLogic` 为跨模块契约与热更新加载器 `verifyToken`，严禁改名。
 * @param {Record<string, any>} stat_data
 * @returns {Record<string, any>}
 */
export function calculateStoryLogic(stat_data) {
  if (!stat_data) return stat_data;
  const data = cloneDeep(stat_data);
  const storyMap = getStoryMap();

  // 自动清理已废弃的旧版角色字段（角色称号、特写、偏爱玩法）
  if (data.女性角色) {
    Object.keys(data.女性角色).forEach((key) => {
      const char = data.女性角色[key];
      if (!char || typeof char !== 'object') return;
      if (char.额外信息 && char.额外信息.角色称号 !== undefined) delete char.额外信息.角色称号;
      if (char.特写 !== undefined) delete char.特写;
      if (char.私密资料 && char.私密资料.偏爱玩法 !== undefined) delete char.私密资料.偏爱玩法;
    });
  }

  let { majorVerIdx, partIdx, isPostScript, _anchorVer } = data._storyState || {
    majorVerIdx: 0,
    partIdx: 0,
    isPostScript: false,
  };
  majorVerIdx = parseInt(majorVerIdx, 10);
  if (!Number.isFinite(majorVerIdx) || majorVerIdx < 0) majorVerIdx = 0;
  partIdx = parseInt(partIdx, 10);
  if (!Number.isFinite(partIdx) || partIdx < 0) partIdx = 0;

  // 过渡期过期清理：当前楼层超过触发楼层 + 1 时视为过渡结束
  const currentDepth = getCurrentDepth();
  const triggerDepth = data._trans_depth !== undefined ? data._trans_depth : -999;
  if (data._trans_prompt && currentDepth > triggerDepth + 1) {
    console.log('[StoryLogic] 过渡期结束，清理所有临时数据。');
    data._trans_prompt = null;
    data._trans_depth = null;
    data._backupContext = null;
  }

  // 版本号锚点校准（防止新插入历史版本导致索引错位）
  if (_anchorVer && storyMap.length > 0) {
    const currentObj = storyMap[majorVerIdx];
    if (!currentObj || currentObj.version !== _anchorVer) {
      const correctIdx = storyMap.findIndex((v) => v.version === _anchorVer);
      if (correctIdx !== -1) {
        majorVerIdx = correctIdx;
      }
    }
  }

  const cmd = data.指令 || {};
  let storyJumped = false;

  // 1. 高潮计数重置
  if (cmd.重置高潮计数_角色名) {
    const targetName = cmd.重置高潮计数_角色名.trim();
    if (['主角', 'user', 'me'].includes(targetName.toLowerCase())) {
      if (data.主角信息?.性爱状态) data.主角信息.性爱状态.高潮计数 = 0;
    } else if (data.女性角色 && data.女性角色[targetName]?.性爱状态) {
      data.女性角色[targetName].性爱状态.高潮计数 = 0;
    }
  }

  // 2. 跳转版本（支持 UI 精准索引选项与文本正则跳转）
  if (cmd.跳转版本_选项) {
    const targetMajor = cmd.跳转版本_选项.v;
    const targetPart = cmd.跳转版本_选项.p;
    const targetPS = cmd.跳转版本_选项.ps;

    if (storyMap[targetMajor]) {
      majorVerIdx = targetMajor;
      partIdx = targetPart;
      isPostScript = targetPS;
      storyJumped = true;
    }
  } else if (cmd.跳转版本) {
    const jumpInput = cmd.跳转版本.trim();
    const jumpRegex = /v?(\d+\.\d+)(?:\s+Part\s+(\d+))?/i;
    const match = jumpInput.match(jumpRegex);
    if (match) {
      const targetVer = match[1];
      const targetPartNum = match[2] ? parseInt(match[2], 10) : 1;
      const targetIdx = storyMap.findIndex((ver) => ver.version === targetVer);
      if (targetIdx !== -1) {
        majorVerIdx = targetIdx;
        const maxParts = storyMap[targetIdx].parts.length;
        partIdx = Math.max(0, Math.min(targetPartNum - 1, maxParts - 1));

        if (cmd.修改后日谈模式为 !== null && cmd.修改后日谈模式为 !== undefined) {
          isPostScript = cmd.修改后日谈模式为 === true;
        } else {
          isPostScript = false;
        }
        storyJumped = true;
      }
    }
  } else if (cmd.修改后日谈模式为 !== null && cmd.修改后日谈模式为 !== undefined) {
    isPostScript = cmd.修改后日谈模式为 === true;
  }

  // 跳转后同步重置事件节点，防止残留旧章节节点
  if (storyJumped) {
    data.已完成的上一个事件 = data.当前演绎事件 || '无';
    data.已完成的上一个事件节点 = data.当前演绎事件节点 || '无';
    const jumpedDisplayString = getStoryDisplayString(majorVerIdx, partIdx, isPostScript, storyMap);
    Object.assign(data, buildJumpedEventFields(jumpedDisplayString));
  }

  // 3. 推进剧情
  if (cmd.推进剧情 === true) {
    const step = computeNextStoryStep(storyMap, majorVerIdx, partIdx, isPostScript);
    majorVerIdx = step.majorVerIdx;
    partIdx = step.partIdx;
    isPostScript = step.isPostScript;
    if (step.hitFinalEnd) {
      toast('warning', '已是最终版本后日谈，无法继续推进。');
    }

    data.已完成的上一个事件 = data.当前演绎事件 || '无';
    data.已完成的上一个事件节点 = data.当前演绎事件节点 || '无';
    const newDisplayString = getStoryDisplayString(majorVerIdx, partIdx, isPostScript, storyMap);
    Object.assign(data, buildAdvancedEventFields(newDisplayString));
  }

  // 4. 计算章节显示与权重
  const displayString = getStoryDisplayString(majorVerIdx, partIdx, isPostScript, storyMap);
  if (storyMap.length > 0 && majorVerIdx >= storyMap.length) {
    majorVerIdx = storyMap.length - 1;
  }
  const currentVerObj = storyMap[majorVerIdx];
  const currentAnchorVer = currentVerObj ? currentVerObj.version : '1.0';
  let weightValue = 0;
  if (currentVerObj) {
    const [major, minor] = currentVerObj.version.split('.').map((n) => parseInt(n, 10) || 0);
    const partVal = partIdx + 1;
    const baseWeight = major * 1000 + minor * 100;
    weightValue = isPostScript ? baseWeight + 1 + partVal : baseWeight + partVal;
  }

  // 5. 角色显隐与好感态度派生
  const visibleCharacters = {};
  const knownCharacterSet = new Set();

  if (data.女性角色) {
    Object.keys(data.女性角色).forEach((key) => {
      const char = data.女性角色[key];
      if (!char || typeof char !== 'object') return;
      knownCharacterSet.add(key);

      const favorability = char.好感度 !== undefined ? char.好感度 : 0;
      char._对主角的态度 = getAttitudeByFavorability(favorability);

      if (char.是否在场 === true) {
        const displayChar = { ...char, 私密资料: char.私密资料 ? { ...char.私密资料 } : {} };
        if (Array.isArray(displayChar.私密资料.性爱日志)) {
          const logShow = {};
          displayChar.私密资料.性爱日志.forEach((entry, idx) => {
            logShow[String(idx)] = entry;
          });
          // 空日志保持 []，防止 AI 将 {} 误学为对象结构而写错 JSONPatch
          displayChar.私密资料.性爱日志 = displayChar.私密资料.性爱日志.length ? logShow : [];
        }
        visibleCharacters[key] = displayChar;
      } else {
        visibleCharacters[key] = {
          是否在场: false,
          好感度: favorability,
          外貌特征: char.基础信息?.外貌 || '暂无描述',
          _提示: '若需召唤，请将[是否在场]改为true',
        };
      }
    });
  }

  // 5b. 精简模式平行展示字段
  const minimalChars = {};
  if (data.女性角色) {
    Object.keys(data.女性角色).forEach((key) => {
      const char = data.女性角色[key];
      if (!char || typeof char !== 'object') return;
      if (char.是否在场 === true) {
        minimalChars[key] = {
          是否在场: true,
          性爱状态: char.性爱状态,
        };
      } else {
        minimalChars[key] = { 是否在场: false };
      }
    });
  }

  let minimalPlayer = null;
  if (data.主角信息) {
    const p = data.主角信息;
    minimalPlayer = {
      是否是漂泊者: p.是否是漂泊者,
      性别: p.性别,
      身份与额外设定: p.身份与额外设定 || '',
      性爱状态: p.性爱状态,
    };
  }

  data._storyState = { majorVerIdx, partIdx, isPostScript, _anchorVer: currentAnchorVer };
  data.指令 = {
    推进剧情: null,
    跳转版本: null,
    跳转版本_选项: null,
    修改后日谈模式为: null,
    重置高潮计数_角色名: null,
  };
  data.是否为后日谈 = String(isPostScript);
  data.剧情显示 = displayString;
  data.剧情权重 = weightValue;
  data._现场女性角色显示 = visibleCharacters;
  data._精简模式女性角色显示 = minimalChars;
  data._精简模式主角信息显示 = minimalPlayer;
  data._已知角色名单 = Array.from(knownCharacterSet);

  // 伏笔数组形状兜底与数字键视图转换
  const foreshadowArr = Array.isArray(data.伏笔)
    ? data.伏笔
    : data.伏笔 && typeof data.伏笔 === 'object'
      ? Object.values(data.伏笔)
      : [];
  if (!Array.isArray(data.伏笔)) data.伏笔 = foreshadowArr;
  const foreshadowShow = {};
  foreshadowArr.forEach((item, idx) => {
    foreshadowShow[String(idx)] = item;
  });
  data._伏笔显示 = foreshadowArr.length ? foreshadowShow : [];

  return data;
}

/**
 * 将 `calculateStoryLogic` 挂载到所有可达全局对象
 */
export function exposeCalculateStoryLogic() {
  publishCalculateStoryLogic(calculateStoryLogic);
}
