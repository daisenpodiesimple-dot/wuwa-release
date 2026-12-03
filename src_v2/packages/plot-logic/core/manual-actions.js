/**
 * @file manual-actions.js
 * @description 剧情控制台运行态状态树、备份快照回滚与手动操作指令执行器
 */

import { computeNextStoryStep, getStoryDisplayString, getStoryMap } from '../data/story-db.js';
import {
  TERM_COND_ADVANCE,
  TERM_COND_JUMP,
  buildManualAdvanceTransPrompt,
  buildManualJumpTransPrompt,
  buildModeToggleTransPrompt,
} from '../data/attitude-prompts.js';
import {
  cloneDeep,
  getCurrentDepth,
  readMvuMessage,
  replaceMvuMessage,
  toast,
} from './host-env.js';
import { calculateStoryLogic } from './story-calculator.js';
import { syncInjections } from './prompt-injections.js';

/** 剧情控制台单例共享可变状态 */
export const plotRuntimeState = {
  isLogicUpdating: false,
  isPersisting: false,
  lastUiData: null,
  uiSizeMode: 'large',
  uiPos: { top: '100px', right: '20px' },
  uiExtraExpanded: false,
  uiDarkMode: true,
  jumpCustomPos: null,
};

/**
 * 生成操作前的完整上下文快照（供「撤销并解除锁定」深度回滚）
 * @param {Record<string, any>} stat
 */
export function createBackupContext(stat) {
  const plot = stat.剧情 || {};
  const prog = plot.主线进度 || {};
  return {
    storyState: cloneDeep(stat._storyState || { majorVerIdx: 0, partIdx: 0, isPostScript: false }),
    currentEvent: prog.当前事件,
    currentNode: prog.当前节点,
    prevEvent: prog.已完成事件,
    prevNode: prog.已完成节点,
    nextNode: prog.下一节点,
    termCondition: plot.章节终止条件,
  };
}

/**
 * 将快照回滚至 `stat` 并清空过渡锁定标记
 * @param {Record<string, any>} stat
 */
export function restoreBackupContext(stat) {
  if (!stat.剧情 || typeof stat.剧情 !== 'object') stat.剧情 = {};
  if (!stat.剧情.主线进度 || typeof stat.剧情.主线进度 !== 'object') stat.剧情.主线进度 = {};
  stat._storyState = cloneDeep(stat._backupContext.storyState);
  stat.剧情.主线进度.当前事件 = stat._backupContext.currentEvent || '无';
  stat.剧情.主线进度.当前节点 = stat._backupContext.currentNode || '无';
  stat.剧情.主线进度.已完成事件 = stat._backupContext.prevEvent || '无';
  stat.剧情.主线进度.已完成节点 = stat._backupContext.prevNode || '无';
  stat.剧情.主线进度.下一节点 = stat._backupContext.nextNode || '无';
  stat.剧情.章节终止条件 = stat._backupContext.termCondition || '无';

  stat._trans_prompt = null;
  stat._trans_depth = null;
  stat._backupContext = null;
}

/**
 * 执行来自悬浮窗控制台的手动剧情操作（推进 / 跳转 / 切换后日谈 / 撤销回滚）
 * @param {Record<string, any>} commandObj
 * @param {{ onUiUpdate?: (data: Record<string, any>) => void }} [hooks]
 */
export async function manualAction(commandObj, hooks = {}) {
  if (plotRuntimeState.isLogicUpdating) return;
  plotRuntimeState.isLogicUpdating = true;

  try {
    const mvuData = await readMvuMessage(-1);
    if (!mvuData) return;
    if (!mvuData.stat_data) mvuData.stat_data = {};
    const stat = mvuData.stat_data;
    const currentDepth = getCurrentDepth();

    // 首层保护
    if (currentDepth <= 0) {
      toast('warning', '开局首层无法操作剧情，请先开始对话。');
      return;
    }

    // 撤销 / 重置逻辑（深度暴力回滚）
    if (commandObj.重置状态 === true) {
      if (stat._backupContext) {
        restoreBackupContext(stat);
        const newData = calculateStoryLogic(stat);
        mvuData.stat_data = newData;
        syncInjections(newData);
        await replaceMvuMessage(mvuData, -1);
        hooks.onUiUpdate?.(newData);
        toast('success', '已完全回滚至操作前状态。');
      } else {
        toast('warning', '没有可撤销的备份状态。');
      }
      return;
    }

    // 过渡锁定防连点保护
    if (stat._trans_prompt) {
      toast('error', '当前处于过渡状态，请先发送消息或点击撤销按钮。');
      return;
    }

    // 操作前先写入深度备份
    stat._backupContext = createBackupContext(stat);
    const storyMap = getStoryMap();
    const oldTitle = getStoryDisplayString(
      stat._backupContext.storyState.majorVerIdx,
      stat._backupContext.storyState.partIdx,
      stat._backupContext.storyState.isPostScript,
      storyMap
    );

    // 1. 手动推进剧情
    if (commandObj.推进剧情 === true) {
      const baseState = stat._storyState || { majorVerIdx: 0, partIdx: 0, isPostScript: false };
      const step = computeNextStoryStep(
        storyMap,
        baseState.majorVerIdx,
        baseState.partIdx,
        baseState.isPostScript
      );
      if (step.hitFinalEnd) {
        toast('warning', '已是最终版本后日谈，无法推进。');
      }
      const newTitle = getStoryDisplayString(
        step.majorVerIdx,
        step.partIdx,
        step.isPostScript,
        storyMap
      );
      stat._trans_depth = currentDepth;
      stat._trans_prompt = buildManualAdvanceTransPrompt(oldTitle, newTitle);
      if (!stat.剧情 || typeof stat.剧情 !== 'object') stat.剧情 = {};
      stat.剧情.章节终止条件 = TERM_COND_ADVANCE;
    }

    // 2. 手动选择章节跳转
    if (commandObj.跳转版本_选项 || commandObj.跳转版本) {
      const tempStat = cloneDeep(stat);
      if (!tempStat.指令) tempStat.指令 = {};
      if (commandObj.跳转版本_选项) {
        tempStat.指令.跳转版本_选项 = commandObj.跳转版本_选项;
      } else {
        tempStat.指令.跳转版本 = commandObj.跳转版本;
        tempStat.指令.修改后日谈模式为 = false;
      }

      const tempResult = calculateStoryLogic(tempStat);
      const targetTitleFull = tempResult.剧情?.剧情显示 || '';

      stat._trans_depth = currentDepth;
      stat._trans_prompt = buildManualJumpTransPrompt(oldTitle, targetTitleFull);
      if (!stat.剧情 || typeof stat.剧情 !== 'object') stat.剧情 = {};
      stat.剧情.章节终止条件 = TERM_COND_JUMP;
      commandObj.修改后日谈模式为 = false;
    }

    // 3. 手动强制切换后日谈 / 主线
    if (
      commandObj.修改后日谈模式为 !== undefined &&
      commandObj.修改后日谈模式为 !== null &&
      !commandObj.跳转版本 &&
      !commandObj.跳转版本_选项
    ) {
      const targetState = commandObj.修改后日谈模式为 === true;
      const curState = stat._storyState || { majorVerIdx: 0, partIdx: 0 };
      const newTitle = getStoryDisplayString(
        curState.majorVerIdx,
        curState.partIdx,
        targetState,
        storyMap
      );
      stat._trans_depth = currentDepth;
      stat._trans_prompt = buildModeToggleTransPrompt(newTitle, targetState);
    }

    if (!stat.指令) stat.指令 = {};
    Object.assign(stat.指令, commandObj);

    const newData = calculateStoryLogic(stat);
    mvuData.stat_data = newData;
    syncInjections(newData);
    await replaceMvuMessage(mvuData, -1);
    hooks.onUiUpdate?.(newData);
    toast('success', '操作已应用');
  } catch (err) {
    console.error('[StoryCtrl] 手动操作异常:', err);
    toast('error', '操作失败: ' + (err?.message || String(err)));
  } finally {
    plotRuntimeState.isLogicUpdating = false;
  }
}
