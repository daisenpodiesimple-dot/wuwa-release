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

const lastInjectedMap = new Map();

/**
 * 清空提示词注入快照缓存（切聊天或 teardown 时调用）
 */
export function resetInjectionCache() {
  lastInjectedMap.clear();
}

/**
 * 启动时清理旧版遗留过渡提示词 ID
 */
export function clearStartupLegacyInjections() {
  safeUninjectPrompts(LEGACY_TRANSITION_IDS);
}

/**
 * 根据当前 MVU `stat_data` 同步全部 6 项提示词注入（带快照脏检查，仅在变化时调用宿主注入接口）
 * @param {Record<string, any>} data
 */
export function syncInjections(data) {
  if (!data) return;

  const plot = data.剧情 || {};
  const prog = plot.主线进度 || {};
  const world = data.世界 || {};
  const player = data.玩家 || {};

  const specs = [
    {
      id: TRANS_ID,
      enabled: Boolean(data._trans_prompt && typeof data._trans_prompt === 'string' && data._trans_prompt.length > 0),
      entry: {
        id: TRANS_ID,
        content: data._trans_prompt,
        position: 'in_chat',
        depth: 0,
        role: 'system',
        should_scan: false,
      },
      uninjectIds: [TRANS_ID, 'Chapter_Transition_Guide', 'OneOff_Transition_Guide'],
    },
    {
      id: TITLE_ID,
      enabled: Boolean(plot.剧情显示 && plot.剧情显示 !== 'Data Error' && plot.剧情显示 !== '初始化中...'),
      entry: {
        id: TITLE_ID,
        content: `当前激活的剧情章节：${plot.剧情显示}`,
        position: 'none',
        role: 'system',
        should_scan: true,
      },
      uninjectIds: [TITLE_ID],
    },
    {
      id: LOC_ID,
      enabled: Boolean(world.所在地点),
      entry: {
        id: LOC_ID,
        content: world.所在地点,
        position: 'none',
        role: 'system',
        should_scan: true,
      },
      uninjectIds: [LOC_ID],
    },
    {
      id: CURRENT_NODE_ID,
      enabled: Boolean(prog.当前节点 && prog.当前节点 !== '无'),
      entry: {
        id: CURRENT_NODE_ID,
        content: `[系统预扫描]当前事件节点：${prog.当前节点}`,
        position: 'none',
        depth: 0,
        role: 'system',
        should_scan: true,
      },
      uninjectIds: [CURRENT_NODE_ID],
    },
    {
      id: NEXT_NODE_ID,
      enabled: Boolean(prog.下一节点 && prog.下一节点 !== '无'),
      entry: {
        id: NEXT_NODE_ID,
        content: `[系统预扫描]即将进行的事件节点：${prog.下一节点}`,
        position: 'none',
        depth: 0,
        role: 'system',
        should_scan: true,
      },
      uninjectIds: [NEXT_NODE_ID],
    },
    {
      id: ROVER_IDENTITY_ID,
      enabled: player.是否是漂泊者 === true,
      entry: {
        id: ROVER_IDENTITY_ID,
        content: '漂泊者',
        position: 'none',
        depth: 0,
        role: 'system',
        should_scan: true,
      },
      uninjectIds: [ROVER_IDENTITY_ID],
    },
  ];

  const toInject = [];
  const toUninject = [];
  const pendingUpdates = [];

  for (const spec of specs) {
    const nextSnap = spec.enabled ? JSON.stringify(spec.entry) : null;
    if (lastInjectedMap.has(spec.id) && lastInjectedMap.get(spec.id) === nextSnap) {
      continue;
    }
    if (spec.enabled) {
      toInject.push(spec.entry);
    } else {
      toUninject.push(...spec.uninjectIds);
    }
    pendingUpdates.push([spec.id, nextSnap]);
  }

  if (toUninject.length > 0) safeUninjectPrompts(toUninject);
  if (toInject.length > 0) safeInjectPrompts(toInject);
  for (const [id, snap] of pendingUpdates) {
    lastInjectedMap.set(id, snap);
  }
}
