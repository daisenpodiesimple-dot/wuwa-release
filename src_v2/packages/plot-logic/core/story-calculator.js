/**
 * @file story-calculator.js
 * @description 核心剧情与角色派生计算引擎 `calculateStoryLogic`（MVU V2 二级结构版）
 */

import { publishCalculateStoryLogic } from '../../../shared/contracts/story-shared.js';
import { isV1StatData, needsFullV1Migration } from '../../../shared/migration/v1-to-v2.js';
import { computeNextStoryStep, getStoryDisplayString, getStoryMap } from '../data/story-db.js';
import {
  buildAdvancedEventFields,
  buildJumpedEventFields,
  buildRelationAttitude,
} from '../data/attitude-prompts.js';
import { cloneDeep, getCurrentDepth, toast } from './host-env.js';

function ensureDomains(data) {
  if (!data.世界 || typeof data.世界 !== 'object') data.世界 = {};
  if (!data.玩家 || typeof data.玩家 !== 'object') data.玩家 = {};
  if (!data.角色 || typeof data.角色 !== 'object') data.角色 = {};
  if (!data.剧情 || typeof data.剧情 !== 'object') data.剧情 = {};
  if (!data.剧情.主线进度 || typeof data.剧情.主线进度 !== 'object') data.剧情.主线进度 = {};
  if (!data.剧情.事件 || typeof data.剧情.事件 !== 'object') data.剧情.事件 = {};
  if (!data.剧情.分歧 || typeof data.剧情.分歧 !== 'object') data.剧情.分歧 = {};
  if (!data.剧情.约定 || typeof data.剧情.约定 !== 'object') data.剧情.约定 = {};
}

/**
 * 根据 MVU `stat_data` 计算剧情进度、权重、三轴复合态度与伏笔形状兜底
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
  ensureDomains(data);
  const storyMap = getStoryMap();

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
    const targetName = String(cmd.重置高潮计数_角色名).trim();
    if (['主角', '玩家', 'user', 'me'].includes(targetName.toLowerCase())) {
      if (data.玩家?.性爱状态) data.玩家.性爱状态.高潮计数 = 0;
    } else if (data.角色 && data.角色[targetName]?.性爱状态) {
      data.角色[targetName].性爱状态.高潮计数 = 0;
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
      isPostScript = Boolean(targetPS);
      storyJumped = true;
    }
  } else if (cmd.跳转版本) {
    const jumpInput = String(cmd.跳转版本).trim();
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

  // 跳转后同步重置主线事件节点，防止残留旧章节节点
  if (storyJumped) {
    const prog = data.剧情.主线进度;
    prog.已完成事件 = prog.当前事件 || '无';
    prog.已完成节点 = prog.当前节点 || '无';
    const jumpedDisplayString = getStoryDisplayString(majorVerIdx, partIdx, isPostScript, storyMap);
    Object.assign(prog, buildJumpedEventFields(jumpedDisplayString));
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

    const prog = data.剧情.主线进度;
    prog.已完成事件 = prog.当前事件 || '无';
    prog.已完成节点 = prog.当前节点 || '无';
    const newDisplayString = getStoryDisplayString(majorVerIdx, partIdx, isPostScript, storyMap);
    Object.assign(prog, buildAdvancedEventFields(newDisplayString));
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

  // 5. 角色三轴复合态度派生（不再在 stat_data 内写入重复显示副本，交由世界书 EJS 实时投影）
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

  data._storyState = { majorVerIdx, partIdx, isPostScript, _anchorVer: currentAnchorVer, _schemaVer: 2 };
  data.指令 = {
    推进剧情: null,
    跳转版本: null,
    跳转版本_选项: null,
    修改后日谈模式为: null,
    重置高潮计数_角色名: null,
  };

  data.剧情.是否为后日谈 = Boolean(isPostScript);
  data.剧情.剧情显示 = displayString;
  data.剧情.剧情权重 = weightValue;
  // 顶层只读兼容镜像，保证 140+ 世界书 EJS 的 stat_data.剧情权重 无痛读取
  data.剧情权重 = weightValue;

  // 剧情触发器与伏笔数组形状兜底（保持数组对象结构）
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
