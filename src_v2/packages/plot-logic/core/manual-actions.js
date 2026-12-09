/**
 * @file manual-actions.js
 * @description 剧情控制台运行态状态树、并发校验、备份快照回滚与全量手动指令执行器
 */

import {
  getCompletedSideQuestsMap,
  isCompanionCompleted,
  isSideQuestUnlocked,
} from '../../../shared/contracts/companion.js';
import {
  computeNextStoryStep,
  getCompanionMap,
  getStoryDisplayString,
  getStoryMap,
} from '../data/story-db.js';
import {
  TERM_COND_ADVANCE,
  TERM_COND_JUMP,
  buildCompanionEnterTransPrompt,
  buildCompanionReturnTransPrompt,
  buildForceAdvanceTransPrompt,
  buildManualAdvanceTransPrompt,
  buildManualJumpTransPrompt,
  buildModeToggleTransPrompt,
} from '../data/attitude-prompts.js';
import {
  cloneDeep,
  getCurrentDepth,
  getHostWin,
  readMvuMessage,
  replaceMvuMessage,
  toast,
} from './host-env.js';
import { calculateStoryLogic } from './story-calculator.js';
import { findCompanionEntry } from './story-step-engine.js';
import { syncInjections } from './prompt-injections.js';
import { bumpStoryStateEpoch, emitRuntimeEvent, setPendingAiAdvanceOffer } from './runtime-events.js';
import {
  applyDivergenceRecord,
  createBackupContext,
  createCleanCommandBag,
  restoreBackupContext,
  restorePreservedAiCommands,
} from './backup-context.js';

export { createBackupContext, restoreBackupContext };

/** 剧情控制台单例共享可变状态 */
export const plotRuntimeState = {
  isLogicUpdating: false,
  isPersisting: false,
  lastUiData: null,
  hasBackup: false,
  isLocked: false,
  lastActionLabel: '',
};

export function syncPlotRuntimeFlags(statData, actionLabel) {
  plotRuntimeState.lastUiData = statData || null;
  plotRuntimeState.hasBackup = Boolean(statData?._backupContext);
  plotRuntimeState.isLocked = Boolean(statData?._trans_prompt);
  if (actionLabel !== undefined) plotRuntimeState.lastActionLabel = actionLabel;
}

export function resetPlotRuntimeFlags() {
  plotRuntimeState.lastUiData = null;
  plotRuntimeState.hasBackup = false;
  plotRuntimeState.isLocked = false;
  plotRuntimeState.lastActionLabel = '';
}

export function computeChatStamp(host, floor) {
  try {
    const ctx = host?.SillyTavern?.getContext?.();
    if (!ctx) return `floor:${floor}`;
    const swipeId = ctx.chat?.[floor]?.swipe_id ?? 0;
    return JSON.stringify([ctx.characterId ?? '', ctx.chatId ?? '', floor, swipeId]);
  } catch {
    return `floor:${floor}`;
  }
}

export function computeStoryRevision(stat) {
  const plot = stat?.剧情 || {};
  const st = stat?._storyState || {};
  return JSON.stringify([
    st._anchorVer ?? null,
    st.majorVerIdx ?? 0,
    st.partIdx ?? 0,
    Boolean(st.isPostScript),
    st.activeCompanion ? [st.activeCompanion.character, st.activeCompanion.stepIdx] : null,
    getCompletedSideQuestsMap(stat),
    plot.主线进度 || {},
    plot.章节终止条件 ?? null,
    plot.当前长期目标 ?? null,
    Boolean(stat?._trans_prompt),
    stat?.指令 || {},
  ]);
}

/**
 * 执行手动剧情操作（推进 / 后日谈切换 / 跳转 / 开启或退出支线 / 支线完成标记 / 记录偏移 / 拒绝AI推进 / 撤销回滚）
 * @param {Record<string, any>} commandObj
 * @param {{ onUiUpdate?: (data: Record<string, any>) => void, isDisposed?: () => boolean, expectedRevision?: string }} [hooks]
 * @param {Record<string, any>} [request]
 * @returns {Promise<{ ok: boolean, reason?: string, message?: string, unlockedCompanions?: Array<any>, statData?: Record<string, any> }>}
 */
export async function manualAction(commandObj, hooks = {}, request = {}) {
  if (plotRuntimeState.isLogicUpdating) {
    return { ok: false, reason: '剧情正在更新，请稍后重试。' };
  }
  plotRuntimeState.isLogicUpdating = true;

  const host = getHostWin();
  const floorBefore = getCurrentDepth();
  const stampBefore = request.stamp ?? computeChatStamp(host, floorBefore);
  const ensureSameContext = () => {
    if (hooks.isDisposed?.() || computeChatStamp(host, getCurrentDepth()) !== stampBefore) {
      throw new Error('聊天、楼层或回复已切换，请重新操作。');
    }
  };

  try {
    if (floorBefore <= 0) {
      toast('warning', '开局首层无法操作剧情，请先开始对话。');
      return { ok: false, reason: '开局首层无法操作剧情，请先开始对话。' };
    }

    const mvuData = cloneDeep(await readMvuMessage(-1));
    if (!mvuData) return { ok: false, reason: '未读取到当前楼层变量。' };
    ensureSameContext();
    if (!mvuData.stat_data) mvuData.stat_data = {};
    const stat = mvuData.stat_data;
    const expectedRev = hooks.expectedRevision || request.revision;
    if (expectedRev && expectedRev !== computeStoryRevision(stat)) {
      throw new Error('剧情进度已变化，请确认最新状态后再试。');
    }

    const cmd = { ...(commandObj || {}) };
    const storyMap = getStoryMap();
    const companionMap = getCompanionMap();
    const baseState = stat._storyState || { majorVerIdx: 0, partIdx: 0, isPostScript: false };
    const oldTitle = getStoryDisplayString(baseState, storyMap, companionMap);
    let unlockedCompanions = [];
    let actionLabel = '操作已应用';
    let clearsOffer = false;
    let preservedCommandBag = null;

    const setSideDoneCmd = cmd.设置支线完成 || cmd.设置伴星完成;
    const startSideCmd = cmd.开启支线 || cmd.开启伴星;
    const exitSideCmd = cmd.退出支线 || cmd.退出伴星;

    if (cmd.重置状态 === true) {
      if (!stat._backupContext) {
        toast('warning', '没有可撤销的备份状态。');
        return { ok: false, reason: '没有可撤销的备份状态。' };
      }
      restoreBackupContext(stat);
      stat.指令 = createCleanCommandBag();
      actionLabel = '已完全回滚至操作前状态';
      clearsOffer = true;
    } else if (cmd.拒绝AI推进 === true) {
      stat.指令 = createCleanCommandBag();
      actionLabel = '已拒绝剧情推进建议';
      clearsOffer = true;
    } else if (cmd.记录偏移 && typeof cmd.记录偏移 === 'object') {
      preservedCommandBag = stat.指令 && typeof stat.指令 === 'object' ? cloneDeep(stat.指令) : null;
      stat.指令 = createCleanCommandBag();
      const tag = baseState.activeCompanion
        ? `${baseState.activeCompanion.character}支线`
        : `v${storyMap[baseState.majorVerIdx]?.version || baseState._anchorVer || '1.0'} P${(Number(baseState.partIdx) || 0) + 1}`;
      applyDivergenceRecord(stat, cmd.记录偏移, tag);
      actionLabel = '已记入本局剧情偏移';
    } else if (setSideDoneCmd && setSideDoneCmd.character && Object.keys(cmd).length === 1) {
      preservedCommandBag = stat.指令 && typeof stat.指令 === 'object' ? cloneDeep(stat.指令) : null;
      stat.指令 = createCleanCommandBag();
      const rawCh = String(setSideDoneCmd.character).trim();
      const resolved = findCompanionEntry(companionMap, rawCh);
      const ch = resolved?.character || rawCh;
      stat.指令.设置支线完成 = { ...setSideDoneCmd, character: ch };
      actionLabel = setSideDoneCmd.completed ? `已标记完成「${ch}」支线` : `已取消「${ch}」支线完成标记`;
    } else {
      if (stat._trans_prompt) {
        toast('error', '当前处于过渡状态，请先发送消息或点击撤销按钮。');
        return { ok: false, reason: '当前处于过渡状态，请先发送消息或点击撤销按钮。' };
      }
      stat._backupContext = createBackupContext(stat);
      let singleCmd = null;

      if (startSideCmd && startSideCmd.character) {
        const rawCh = String(startSideCmd.character).trim();
        const comp = findCompanionEntry(companionMap, rawCh);
        if (!comp) throw new Error(`未找到「${rawCh}」支线条目。`);
        const effectiveMainPS = Boolean(
          baseState.activeCompanion ? baseState.activeCompanion.returnMain?.isPostScript : baseState.isPostScript
        );
        if (!effectiveMainPS) {
          throw new Error('主线剧情进行中无法切换至支线，请先完成当前主线进入后日谈。');
        }
        const curMainVer = storyMap[baseState.majorVerIdx]?.version || baseState._anchorVer || '1.0';
        const unlockVer = comp.unlockAtVer || comp.sourceVer || '1.0';
        const alreadyDone = isCompanionCompleted(stat, comp.character);
        if (!alreadyDone && !isSideQuestUnlocked(unlockVer, curMainVer, effectiveMainPS)) {
          throw new Error(`需先完成 v${unlockVer} 主线进入后日谈后，才能开启「${comp.character}」支线。`);
        }
        const ch = comp.character;
        const stepIdx = Math.max(0, Math.min(parseInt(startSideCmd.stepIdx, 10) || 0, Math.max(0, comp.steps.length - 1)));
        const compTitle = getStoryDisplayString({ activeCompanion: { character: ch, sourceVer: comp.sourceVer, stepIdx } }, storyMap, companionMap);
        stat._trans_depth = floorBefore;
        stat._trans_prompt = buildCompanionEnterTransPrompt(oldTitle, compTitle, ch);
        if (!stat.剧情 || typeof stat.剧情 !== 'object') stat.剧情 = {};
        stat.剧情.章节终止条件 = TERM_COND_JUMP;
        singleCmd = { 开启支线: { ...startSideCmd, character: ch, stepIdx } };
        actionLabel = `已开启「${ch}」支线`;
        clearsOffer = true;
      } else if (exitSideCmd) {
        const ac = baseState.activeCompanion;
        if (!ac?.character) throw new Error('当前未处于支线任务中。');
        const rm = ac.returnMain || baseState;
        const retTitle = getStoryDisplayString(rm, storyMap, companionMap);
        const markCompleted = Boolean(exitSideCmd?.markCompleted);
        stat._trans_depth = floorBefore;
        stat._trans_prompt = buildCompanionReturnTransPrompt(ac.character, retTitle, rm.progress, markCompleted);
        singleCmd = { 退出支线: exitSideCmd };
        actionLabel = markCompleted ? `已完成「${ac.character}」支线并返回主线` : `已退出「${ac.character}」支线并返回主线`;
        clearsOffer = true;
      } else if (cmd.推进剧情 === true) {
        const skipPS = Boolean(cmd.skipPostScript ?? cmd.跳过后日谈 ?? hooks.skipPostScript ?? request.skip);
        const forceAdvance = Boolean(cmd.forceAdvance ?? cmd.强制推进 ?? hooks.forceAdvance ?? request.forceAdvance);
        const step = computeNextStoryStep(baseState, storyMap, companionMap, {
          skipPostScript: skipPS,
          completedCompanions: getCompletedSideQuestsMap(stat),
        });
        if (step.hitFinalEnd) {
          toast('warning', '已是最终版本后日谈，无法推进。');
          stat._backupContext = null;
          return { ok: false, reason: '已是最终版本后日谈，无法推进。' };
        }
        unlockedCompanions = step.unlockedCompanions || [];
        const nextTitle = getStoryDisplayString(step, storyMap, companionMap);
        stat._trans_depth = floorBefore;
        if (step.returnedToMain) {
          stat._trans_prompt = forceAdvance
            ? buildForceAdvanceTransPrompt(oldTitle, nextTitle)
            : buildCompanionReturnTransPrompt(
                step.companionCompleted,
                nextTitle,
                step.returnMain?.progress,
                true
              );
          actionLabel = `已完成「${step.companionCompleted}」支线并返回主线`;
        } else {
          stat._trans_prompt = forceAdvance
            ? buildForceAdvanceTransPrompt(oldTitle, nextTitle)
            : buildManualAdvanceTransPrompt(oldTitle, nextTitle);
          if (!stat.剧情 || typeof stat.剧情 !== 'object') stat.剧情 = {};
          stat.剧情.章节终止条件 = TERM_COND_ADVANCE;
          actionLabel = `已推进至 ${nextTitle}`;
        }
        singleCmd = skipPS ? { 推进剧情: true, 跳过后日谈: true } : { 推进剧情: true };
        clearsOffer = true;
      } else if (cmd.跳转版本_选项 || cmd.跳转版本) {
        const tempStat = cloneDeep(stat);
        tempStat.指令 = createCleanCommandBag();
        if (cmd.跳转版本_选项) {
          const opt = cmd.跳转版本_选项;
          const tMajor = opt.v ?? opt.majorVerIdx;
          const tPart = opt.p ?? opt.partIdx ?? 0;
          if (!storyMap[tMajor]?.parts?.[tPart] && !storyMap[tMajor]) {
            throw new Error('目标章节不存在。');
          }
          tempStat.指令.跳转版本_选项 = opt;
          singleCmd = { 跳转版本_选项: opt };
        } else {
          tempStat.指令.跳转版本 = cmd.跳转版本;
          tempStat.指令.修改后日谈模式为 = false;
          singleCmd = { 跳转版本: cmd.跳转版本, 修改后日谈模式为: false };
        }
        const tempResult = calculateStoryLogic(tempStat);
        const targetTitleFull = tempResult.剧情?.剧情显示 || '';
        stat._trans_depth = floorBefore;
        stat._trans_prompt = buildManualJumpTransPrompt(oldTitle, targetTitleFull);
        if (!stat.剧情 || typeof stat.剧情 !== 'object') stat.剧情 = {};
        stat.剧情.章节终止条件 = TERM_COND_JUMP;
        actionLabel = `已跳转至 ${targetTitleFull}`;
        clearsOffer = true;
      } else if (cmd.修改后日谈模式为 !== undefined && cmd.修改后日谈模式为 !== null) {
        if (baseState.activeCompanion) {
          throw new Error('支线任务进行中无法切换后日谈模式，请先完成或退出支线。');
        }
        const targetState = cmd.修改后日谈模式为 === true;
        const newTitle = getStoryDisplayString({ ...baseState, isPostScript: targetState }, storyMap, companionMap);
        stat._trans_depth = floorBefore;
        stat._trans_prompt = buildModeToggleTransPrompt(newTitle, targetState);
        singleCmd = { 修改后日谈模式为: targetState };
        actionLabel = targetState ? '已切换为后日谈模式' : '已切换为主线模式';
        clearsOffer = true;
      }

      stat.指令 = {
        ...createCleanCommandBag(),
        ...(singleCmd || cmd),
      };
    }

    const newData = calculateStoryLogic(stat);
    restorePreservedAiCommands(newData, preservedCommandBag);
    mvuData.stat_data = newData;
    ensureSameContext();
    await replaceMvuMessage(mvuData, -1);
    ensureSameContext();
    const saved = await readMvuMessage(-1);
    if (saved?.stat_data && computeStoryRevision(saved.stat_data) !== computeStoryRevision(newData)) {
      throw new Error('写回状态校验不一致，请重试。');
    }

    syncInjections(newData);
    syncPlotRuntimeFlags(newData, actionLabel);
    if (clearsOffer) setPendingAiAdvanceOffer(null);
    bumpStoryStateEpoch();
    hooks.onUiUpdate?.(newData);
    emitRuntimeEvent('state-updated', { statData: newData, actionLabel, unlockedCompanions });
    toast('success', actionLabel);
    return { ok: true, message: actionLabel, unlockedCompanions, statData: newData };
  } catch (err) {
    const reason = err?.message || String(err);
    console.error('[StoryCtrl] 手动操作异常:', err);
    toast('error', '操作失败: ' + reason);
    return { ok: false, reason };
  } finally {
    plotRuntimeState.isLogicUpdating = false;
  }
}
