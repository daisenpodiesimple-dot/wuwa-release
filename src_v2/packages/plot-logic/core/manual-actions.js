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
  getHostWin,
  getMvuInstance,
  readMvuMessage,
  replaceMvuMessage,
  toast,
} from './host-env.js';
import { calculateStoryLogic } from './story-calculator.js';
import { CHAPTER_WRITE, chapterRevision, chatStamp } from '../../../shared/contracts/chapter-command.js';
import { buildAiAdvanceTransPrompt } from '../data/attitude-prompts.js';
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
    longTermGoal: plot.当前长期目标,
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

  if (Object.hasOwn(stat._backupContext, 'longTermGoal')) stat.剧情.当前长期目标 = stat._backupContext.longTermGoal;
  stat._trans_prompt = null;
  stat._trans_depth = null;
  stat._backupContext = null;
}

/**
 * 执行来自悬浮窗控制台的手动剧情操作（推进 / 跳转 / 切换后日谈 / 撤销回滚）
 * @param {Record<string, any>} commandObj
 * @param {{ onUiUpdate?: (data: Record<string, any>) => void }} [hooks]
 */
export async function manualAction(input, hooks = {}, request = {}) {
  if (plotRuntimeState.isLogicUpdating) return { ok: false, reason: '剧情正在更新，请稍后重试。' };
  plotRuntimeState.isLogicUpdating = true;
  const host = getHostWin(), floor = getCurrentDepth();
  const stamp = request.stamp ?? chatStamp(host, floor);
  function checkContext() {
    if (hooks.isDisposed?.() || stamp !== chatStamp(host, getCurrentDepth())) throw Error('聊天、楼层或回复已切换，请重新确认。');
    if (floor <= 0) throw Error('请先开始对话，再操作剧情。');
  }
  try {
    checkContext();
    if (!getMvuInstance()?.replaceMvuData) throw Error('MVU 尚未就绪。');
    const vars = cloneDeep(await readMvuMessage(floor));
    const stat = vars?.stat_data;
    if (!stat?.剧情) throw Error('当前楼层还没有剧情进度。');
    checkContext();
    if (request.revision && request.revision !== chapterRevision(stat)) throw Error('篇章进度已变化，请重新确认。');
    const original = cloneDeep(stat);
    const command = { ...input };
    const map = getStoryMap();
    const before = stat._storyState || { majorVerIdx: 0, partIdx: 0, isPostScript: false };
    const describe = s => getStoryDisplayString(s.majorVerIdx, s.partIdx, s.isPostScript, map);
    const ai = stat.指令?.推进剧情 === true;
    if (request.ai && !ai) throw Error('该推进建议已经处理。');
    if (request.ai || request.reject || ai && command.推进剧情) stat.指令.推进剧情 = null;
    if (request.reject) {
      if (!ai) throw Error('该推进建议已经处理。');
    } else if (command.重置状态) {
      if (!stat._backupContext) throw Error('没有可撤销的过渡。');
      restoreBackupContext(stat);
    } else {
      if (stat._trans_prompt) throw Error('当前篇章正在过渡，可在篇章操作中撤销。');
      if (request.revision && Object.values(stat.指令 || {}).some(v => v != null && v !== false && v !== '')) throw Error('本楼还有待处理的剧情指令。');
      stat._backupContext = createBackupContext(stat);
      stat.指令 = { ...stat.指令, ...command };
      if (command.推进剧情 || request.skip) {
        const step = computeNextStoryStep(map, before.majorVerIdx, before.partIdx, before.isPostScript);
        if (step.hitFinalEnd) throw Error('已到当前收录终点。');
        if (request.skip) {
          if (before.isPostScript || !step.isPostScript || step.returned) throw Error('当前篇章没有可跳过的版本后日谈。');
          const next = computeNextStoryStep(map, before.majorVerIdx, before.partIdx, true);
          if (next.hitFinalEnd) throw Error('尚未收录下一版本。');
          stat.指令.推进剧情 = null;
          stat.指令.跳转版本_选项 = { v:next.majorVerIdx, p:next.partIdx, ps:next.isPostScript };
        }
        stat.剧情.章节终止条件 = TERM_COND_ADVANCE;
      } else if (command.跳转版本 || command.跳转版本_选项) {
        const target = command.跳转版本_选项;
        if (target && !map[target.v]?.parts?.[target.p]) throw Error('目标篇章已变化。');
        stat.剧情.章节终止条件 = TERM_COND_JUMP;
      }
    }

    const next = request.reject ? stat : calculateStoryLogic(stat);
    if (!request.reject && !command.重置状态) {
      const dest = describe(next._storyState);
      const advance = command.推进剧情 || request.skip;
      const transition = request.ai ? buildAiAdvanceTransPrompt : buildManualAdvanceTransPrompt;
      next._trans_depth = floor;
      next._trans_prompt = advance ? transition(describe(before), dest)
        : command.跳转版本 || command.跳转版本_选项 ? buildManualJumpTransPrompt(describe(before), dest)
        : buildModeToggleTransPrompt(dest, !!next._storyState.isPostScript);
    }
    vars.stat_data = next;
    if (!request.reject) {
      const detail = {vars, original, command, request, floor, error:null};
      host.dispatchEvent(new host.CustomEvent(CHAPTER_WRITE,{detail}));
      if (detail.error) throw Error(detail.error);
    }
    checkContext();
    await replaceMvuMessage(vars, floor);
    checkContext();
    const saved = await readMvuMessage(floor);
    checkContext();
    if (chapterRevision(saved?.stat_data) !== chapterRevision(next)) throw Error('未能确认本楼的剧情写入，请重新定位。');
    syncInjections(next);
    hooks.onUiUpdate?.(next);
    const message = request.reject ? '已拒绝推进建议。' : command.重置状态 ? '已撤销上一次操作。' : '剧情已更新。';
    toast('success', message);
    return {ok:true};
  } catch (error) {
    const reason = error.message || String(error);
    toast('warning', reason);
    return {ok:false, reason};
  } finally {
    plotRuntimeState.isLogicUpdating = false;
  }
}
