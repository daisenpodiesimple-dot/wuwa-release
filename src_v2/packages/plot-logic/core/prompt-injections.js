/**
 * @file prompt-injections.js
 * @description 剧情过渡提示词（in_chat）与世界书绿灯零 Token 预扫描触发器（position: 'none'）同步管理
 */

import { safeInjectPrompts, safeUninjectPrompts } from './host-env.js';

const TRANS_ID = 'Story_Transition_Prompt';
const TITLE_ID = 'Plot_Title_Trigger';
const LOC_ID = 'Location_Scan_Trigger';
const CURRENT_NODE_ID = 'Current_Node_Scan_Trigger';
const NEXT_NODE_ID = 'Next_Node_Scan_Trigger';
const ROVER_IDENTITY_ID = 'Rover_Identity_Scan_Trigger';

const LEGACY_TRANSITION_IDS = [
  'Chapter_Transition_Guide',
  'OneOff_Transition_Guide',
  'Transition_Guide_Persistent',
];

/**
 * 启动时清理旧版遗留过渡提示词 ID
 */
export function clearStartupLegacyInjections() {
  safeUninjectPrompts(LEGACY_TRANSITION_IDS);
}

/**
 * 根据当前 MVU `stat_data` 同步全部 6 项提示词注入（与正式版 100% 一致）
 * @param {Record<string, any>} data
 */
export function syncInjections(data) {
  if (!data) return;

  // 1. 章节推进 / 跳转 / 模式切换一次性过渡提示词（真实发给 AI，跨楼层后自动清除）
  if (data._trans_prompt && typeof data._trans_prompt === 'string' && data._trans_prompt.length > 0) {
    safeInjectPrompts([
      {
        id: TRANS_ID,
        content: data._trans_prompt,
        position: 'in_chat',
        depth: 0,
        role: 'system',
        should_scan: false,
      },
    ]);
  } else {
    safeUninjectPrompts([TRANS_ID, 'Chapter_Transition_Guide', 'OneOff_Transition_Guide']);
  }

  const plot = data.剧情 || {};
  const prog = plot.主线进度 || {};
  const world = data.世界 || {};
  const player = data.玩家 || {};

  // 2. 当前激活剧情章节扫描触发器（仅激活绿灯，不占 Token）
  if (plot.剧情显示 && plot.剧情显示 !== 'Data Error' && plot.剧情显示 !== '初始化中...') {
    safeInjectPrompts([
      {
        id: TITLE_ID,
        content: `当前激活的剧情章节：${plot.剧情显示}`,
        position: 'none',
        role: 'system',
        should_scan: true,
      },
    ]);
  }

  // 3. 所在地点扫描触发器
  if (world.所在地点) {
    safeInjectPrompts([
      {
        id: LOC_ID,
        content: world.所在地点,
        position: 'none',
        role: 'system',
        should_scan: true,
      },
    ]);
  }

  // 4. 当前演绎事件节点预扫描触发器
  if (prog.当前节点 && prog.当前节点 !== '无') {
    safeInjectPrompts([
      {
        id: CURRENT_NODE_ID,
        content: `[系统预扫描]当前事件节点：${prog.当前节点}`,
        position: 'none',
        depth: 0,
        role: 'system',
        should_scan: true,
      },
    ]);
  } else {
    safeUninjectPrompts([CURRENT_NODE_ID]);
  }

  // 5. 即将进行的下一个事件节点预扫描触发器
  if (prog.下一节点 && prog.下一节点 !== '无') {
    safeInjectPrompts([
      {
        id: NEXT_NODE_ID,
        content: `[系统预扫描]即将进行的事件节点：${prog.下一节点}`,
        position: 'none',
        depth: 0,
        role: 'system',
        should_scan: true,
      },
    ]);
  }

  // 6. 漂泊者身份预扫描触发器
  if (player.是否是漂泊者 === true) {
    safeInjectPrompts([
      {
        id: ROVER_IDENTITY_ID,
        content: '漂泊者',
        position: 'none',
        depth: 0,
        role: 'system',
        should_scan: true,
      },
    ]);
  } else {
    safeUninjectPrompts([ROVER_IDENTITY_ID]);
  }
}
