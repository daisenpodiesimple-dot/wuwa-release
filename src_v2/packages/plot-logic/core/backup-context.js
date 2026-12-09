/**
 * @file backup-context.js
 * @description 手动剧情操作的一步撤销备份快照、偏移记录与 AI 指令袋恢复工具
 */

import { getCompletedSideQuestsMap } from '../../../shared/contracts/companion.js';
import { cloneDeep } from './host-env.js';

const PRESERVABLE_AI_CMD_KEYS = [
  '推进剧情',
  '跳过后日谈',
  '跳转版本',
  '跳转版本_选项',
  '修改后日谈模式为',
  '重置高潮计数_角色名',
];

export function createCleanCommandBag() {
  return {
    推进剧情: null,
    跳转版本: null,
    跳转版本_选项: null,
    修改后日谈模式为: null,
    重置高潮计数_角色名: null,
  };
}

export function restorePreservedAiCommands(targetStat, savedCmdBag) {
  if (!savedCmdBag || typeof savedCmdBag !== 'object') return;
  if (!targetStat.指令 || typeof targetStat.指令 !== 'object') {
    targetStat.指令 = createCleanCommandBag();
  }
  for (const key of PRESERVABLE_AI_CMD_KEYS) {
    if (Object.hasOwn(savedCmdBag, key) && savedCmdBag[key] !== undefined) {
      targetStat.指令[key] = cloneDeep(savedCmdBag[key]);
    }
  }
}

export function createBackupContext(stat) {
  const plot = stat.剧情 || {};
  const prog = plot.主线进度 || {};
  return {
    storyState: cloneDeep(stat._storyState || { majorVerIdx: 0, partIdx: 0, isPostScript: false }),
    completedCompanions: cloneDeep(getCompletedSideQuestsMap(stat)),
    currentEvent: prog.当前事件,
    currentNode: prog.当前节点,
    prevEvent: prog.已完成事件,
    prevNode: prog.已完成节点,
    nextNode: prog.下一节点,
    termCondition: plot.章节终止条件,
    longTermGoal: plot.当前长期目标,
  };
}

export function restoreBackupContext(stat) {
  if (!stat.剧情 || typeof stat.剧情 !== 'object') stat.剧情 = {};
  if (!stat.剧情.主线进度 || typeof stat.剧情.主线进度 !== 'object') stat.剧情.主线进度 = {};
  const bk = stat._backupContext;
  stat._storyState = cloneDeep(bk.storyState);
  if (bk.completedCompanions && typeof bk.completedCompanions === 'object') {
    stat.剧情.已完成支线 = cloneDeep(bk.completedCompanions);
    delete stat.剧情.已完成伴星;
  }
  stat.剧情.主线进度.当前事件 = bk.currentEvent || '无';
  stat.剧情.主线进度.当前节点 = bk.currentNode || '无';
  stat.剧情.主线进度.已完成事件 = bk.prevEvent || '无';
  stat.剧情.主线进度.已完成节点 = bk.prevNode || '无';
  stat.剧情.主线进度.下一节点 = bk.nextNode || '无';
  stat.剧情.章节终止条件 = bk.termCondition || '无';
  if (Object.hasOwn(bk, 'longTermGoal')) {
    stat.剧情.当前长期目标 = bk.longTermGoal;
  }
  stat._trans_prompt = null;
  stat._trans_depth = null;
  stat._backupContext = null;
}

export function applyDivergenceRecord(stat, payload, displayTag) {
  const title = String(payload?.title || payload?.name || '').trim();
  const detail = String(payload?.detail || payload?.cause || '').trim();
  const forecast = String(payload?.forecast || payload?.impact || '').trim();
  const addForeshadow = payload?.addForeshadow !== false;
  if (!title || !detail || /[\/|｜]/.test(title) || ['__proto__', 'prototype', 'constructor'].includes(title)) {
    throw new Error('请填写有效的分歧名称与变更内容。');
  }
  if (!stat.剧情 || typeof stat.剧情 !== 'object') stat.剧情 = {};
  if (!stat.剧情.分歧 || typeof stat.剧情.分歧 !== 'object') stat.剧情.分歧 = {};
  if (Object.hasOwn(stat.剧情.分歧, title)) {
    throw new Error('这个分歧名称已有记录。');
  }
  stat.剧情.分歧[title] = `发生于[${displayTag}] | ${detail}${forecast ? ` | ${forecast}` : ''}`;
  if (addForeshadow) {
    const seeds = Array.isArray(stat.剧情.伏笔)
      ? [...stat.剧情.伏笔]
      : stat.剧情.伏笔 && typeof stat.剧情.伏笔 === 'object'
        ? Object.values(stat.剧情.伏笔)
        : [];
    seeds.push({
      伏笔内容: `蝴蝶效应：${title}｜${detail}`,
      指向的预期结果: forecast || '待后续剧情发展印证',
    });
    stat.剧情.伏笔 = seeds;
  }
}
