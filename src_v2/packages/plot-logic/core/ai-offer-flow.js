/**
 * @file ai-offer-flow.js
 * @description AI 自动跳转/推进建议构造、事件广播与无 UI 原生确认兜底流
 */

import { getCompletedSideQuestsMap } from '../../../shared/contracts/companion.js';
import {
  computeNextStoryStep,
  getCompanionMap,
  getStoryDisplayString,
  getStoryMap,
} from '../data/story-db.js';
import {
  TERM_COND_ADVANCE,
  TERM_COND_JUMP,
  buildAiAdvanceTransPrompt,
  buildAiJumpTransPrompt,
  buildCompanionReturnTransPrompt,
} from '../data/attitude-prompts.js';
import {
  cloneDeep,
  confirmDialog,
  getCurrentDepth,
  getHostWin,
  readMvuMessage,
  replaceMvuMessage,
  toast,
} from './host-env.js';
import { calculateStoryLogic } from './story-calculator.js';
import { syncInjections } from './prompt-injections.js';
import {
  computeChatStamp,
  computeStoryRevision,
  createBackupContext,
  manualAction,
  plotRuntimeState,
  syncPlotRuntimeFlags,
} from './manual-actions.js';
import {
  bumpStoryStateEpoch,
  emitRuntimeEvent,
  hasRuntimeSubscribers,
  setPendingAiAdvanceOffer,
} from './runtime-events.js';

const activeJumpStamps = new Set();
const activeAdvanceStamps = new Set();
const pendingOfferTimers = new Set();
let lastOfferToastKey = '';

function scheduleTrackedOfferTask(fn, delayMs = 10) {
  const id = setTimeout(() => {
    pendingOfferTimers.delete(id);
    fn();
  }, delayMs);
  pendingOfferTimers.add(id);
  return id;
}

/**
 * 清理 AI 推进/跳转建议流中的延迟定时器与去重时间戳状态
 */
export function resetAiOfferFlowState() {
  for (const id of pendingOfferTimers) {
    clearTimeout(id);
  }
  pendingOfferTimers.clear();
  activeJumpStamps.clear();
  activeAdvanceStamps.clear();
  lastOfferToastKey = '';
}

async function persistStatMutation(statData, hooks, actionLabel) {
  const mvuData = (await readMvuMessage(-1)) || {};
  mvuData.stat_data = statData;
  syncInjections(statData);
  await replaceMvuMessage(mvuData, -1);
  syncPlotRuntimeFlags(statData, actionLabel);
  bumpStoryStateEpoch();
  hooks?.onUiUpdate?.(statData);
  emitRuntimeEvent('state-updated', { statData, actionLabel });
  return statData;
}

export function buildAdvanceOfferSnapshot(data, stamp) {
  const storyMap = getStoryMap();
  const companionMap = getCompanionMap();
  const st = data?._storyState || {};
  const completedCompanions = getCompletedSideQuestsMap(data);
  const step = computeNextStoryStep(st, storyMap, companionMap, {
    completedCompanions,
  });
  const currentDisplay = getStoryDisplayString(st, storyMap, companionMap);
  const nextLabel = getStoryDisplayString(step, storyMap, companionMap);
  let skipLabel = null;
  if (!st.activeCompanion && step.atVersionEnd) {
    const skipStep = computeNextStoryStep(st, storyMap, companionMap, {
      skipPostScript: true,
      completedCompanions,
    });
    if (!skipStep.hitFinalEnd && (skipStep.majorVerIdx !== st.majorVerIdx || !skipStep.isPostScript)) {
      skipLabel = getStoryDisplayString(skipStep, storyMap, companionMap);
    }
  }
  return {
    step,
    offer: {
      termCond: data?.剧情?.章节终止条件 || '（未指定原因）',
      atVersionEnd: Boolean(step.atVersionEnd),
      isCompanion: Boolean(st.activeCompanion),
      nextLabel,
      skipLabel,
      unlockedCompanions: step.unlockedCompanions || [],
      currentDisplay,
      stamp,
      revision: computeStoryRevision(data),
    },
  };
}

function resolveHooksAndData(arg1, arg2) {
  const isHooksOnly =
    arg1 && !arg1.指令 && !arg1._storyState && (arg1.onUiUpdate || arg1.isUiVisible || arg1.isDisposed);
  return { isHooksOnly, hooks: isHooksOnly ? arg1 : arg2 || {} };
}

export function scheduleAiJumpFlow(dataOrHooks, maybeHooks = {}) {
  const { isHooksOnly, hooks } = resolveHooksAndData(dataOrHooks, maybeHooks);
  scheduleTrackedOfferTask(async () => {
    if (hooks.isDisposed?.()) return;
    const data = isHooksOnly ? (await readMvuMessage(-1))?.stat_data : dataOrHooks;
    if (!data?.指令 || (!data.指令.跳转版本 && !data.指令.跳转版本_选项)) return;

    const currentDepth = getCurrentDepth();
    const stamp = computeChatStamp(getHostWin(), currentDepth);
    if (activeJumpStamps.has(stamp)) return;
    activeJumpStamps.add(stamp);

    try {
      const targetVer = data.指令.跳转版本_选项 ? '下拉列表跳转' : data.指令.跳转版本;
      const targetPS = data.指令.修改后日谈模式为;
      const storyMap = getStoryMap();
      const companionMap = getCompanionMap();

      if (currentDepth <= 2) {
        const curStat = (await readMvuMessage(-1))?.stat_data;
        if (!curStat) return;
        if (!curStat.指令) curStat.指令 = {};
        if (data.指令.跳转版本_选项) curStat.指令.跳转版本_选项 = data.指令.跳转版本_选项;
        else curStat.指令.跳转版本 = targetVer;
        curStat.指令.修改后日谈模式为 = targetPS !== undefined && targetPS !== null ? targetPS : false;
        const processed = calculateStoryLogic(curStat);
        await persistStatMutation(processed, hooks, '开局跳转已应用');
        toast('success', `剧情已初始化至: ${processed.剧情?.剧情显示 || ''}`);
        return;
      }

      const previewStat = cloneDeep(data);
      if (!previewStat.指令) previewStat.指令 = {};
      previewStat.指令.跳转版本_选项 = data.指令.跳转版本_选项 || null;
      previewStat.指令.跳转版本 = data.指令.跳转版本 || null;
      previewStat.指令.修改后日谈模式为 = targetPS !== undefined && targetPS !== null ? targetPS : false;
      const previewTitle = calculateStoryLogic(previewStat).剧情?.剧情显示 || String(targetVer);
      const oldTitlePreview = getStoryDisplayString(data._storyState || {}, storyMap, companionMap);
      let jumpConsumed = false;
      emitRuntimeEvent('ai-offer', {
        kind: 'jump',
        targetVer,
        targetLabel: previewTitle,
        currentDisplay: oldTitlePreview,
        stamp,
        consume: () => { jumpConsumed = true; },
      });
      if (jumpConsumed) return;

      const userConfirmed = confirmDialog(
        `【剧情跳转提示】\nAI 请求跳转至剧情版本：${previewTitle}\n\n点击 [确定] 允许跳转。\n点击 [取消] 拒绝跳转。`
      );
      plotRuntimeState.isLogicUpdating = true;
      try {
        const curStat = (await readMvuMessage(-1))?.stat_data;
        if (!curStat) return;
        if (userConfirmed) {
          curStat._backupContext = createBackupContext(curStat);
          const oldTitle = getStoryDisplayString(curStat._backupContext.storyState, storyMap, companionMap);
          if (!curStat.指令) curStat.指令 = {};
          if (data.指令.跳转版本_选项) curStat.指令.跳转版本_选项 = data.指令.跳转版本_选项;
          else curStat.指令.跳转版本 = targetVer;
          curStat.指令.修改后日谈模式为 = targetPS !== undefined && targetPS !== null ? targetPS : false;
          const newTitle = calculateStoryLogic(cloneDeep(curStat)).剧情?.剧情显示 || '';
          curStat._trans_depth = currentDepth;
          curStat._trans_prompt = buildAiJumpTransPrompt(oldTitle, newTitle);
          if (!curStat.剧情 || typeof curStat.剧情 !== 'object') curStat.剧情 = {};
          curStat.剧情.章节终止条件 = TERM_COND_JUMP;
          const processed = calculateStoryLogic(curStat);
          await persistStatMutation(processed, hooks, `已跳转至 ${newTitle}`);
          toast('success', `已跳转至: ${newTitle}`);
        } else {
          if (curStat.指令) {
            curStat.指令.跳转版本 = null;
            curStat.指令.跳转版本_选项 = null;
          }
          const processed = calculateStoryLogic(curStat);
          await persistStatMutation(processed, hooks, '剧情跳转已取消');
          toast('warning', '剧情跳转已取消');
        }
      } finally {
        plotRuntimeState.isLogicUpdating = false;
      }
    } catch (err) {
      console.error('[StoryCtrl] AI 跳转异常:', err);
    } finally {
      activeJumpStamps.delete(stamp);
    }
  }, 10);
}

function formatUnlockedCompanionsHint(unlockedCompanions) {
  if (!Array.isArray(unlockedCompanions) || unlockedCompanions.length === 0) return '';
  const names = unlockedCompanions
    .map((c) => {
      const ch = String(c?.character || '').trim();
      const title = String(c?.title || '').trim();
      if (!ch) return '';
      return title && title !== ch ? `${ch}《${title}》` : `《${ch}》`;
    })
    .filter(Boolean);
  if (names.length === 0) return '';
  return `本版本已解锁支线：${names.join('、')}，进入后日谈后可在漂泊行迹开启。`;
}

export function scheduleAiAdvanceFlow(dataOrHooks, maybeHooks = {}) {
  const { isHooksOnly, hooks } = resolveHooksAndData(dataOrHooks, maybeHooks);
  scheduleTrackedOfferTask(async () => {
    if (hooks.isDisposed?.()) return;
    const data = isHooksOnly ? (await readMvuMessage(-1))?.stat_data : dataOrHooks;
    if (!data || data.指令?.推进剧情 !== true) return;
    const currentDepth = getCurrentDepth();
    if (currentDepth <= 0) return;

    const stamp = computeChatStamp(getHostWin(), currentDepth);
    const { step, offer } = buildAdvanceOfferSnapshot(data, stamp);
    if (step.hitFinalEnd) {
      await manualAction({ 拒绝AI推进: true }, hooks, { stamp, revision: offer.revision });
      return;
    }

    setPendingAiAdvanceOffer(offer);
    if (hooks.isUiVisible?.()) return;
    if (hasRuntimeSubscribers()) {
      const toastKey = `${offer.stamp}|${offer.revision}`;
      if (lastOfferToastKey !== toastKey) {
        lastOfferToastKey = toastKey;
        toast('info', '检测到剧情推进建议，可在漂泊行迹中确认。');
      }
      return;
    }
    if (activeAdvanceStamps.has(stamp)) return;
    activeAdvanceStamps.add(stamp);
    try {
      const companionHint = offer.atVersionEnd ? formatUnlockedCompanionsHint(offer.unlockedCompanions) : '';
      let msg = `【剧情推进提示】\nAI 检测到「${offer.currentDisplay}」终止条件已满足：\n“${offer.termCond}”\n\n`;
      if (!offer.atVersionEnd) msg += `即将推进至：\n👉 ${offer.nextLabel}\n\n`;
      else if (!offer.skipLabel && companionHint) msg += `${companionHint}\n\n`;
      msg += '是否推进剧情？';
      const userConfirmed = confirmDialog(msg);
      let skipPostScript = false;
      if (userConfirmed && offer.atVersionEnd && offer.skipLabel) {
        const epiloguePrompt =
          `【大版本完结提示】\n是否进入后日谈模式？\n\n[确定] 进入后日谈：${offer.nextLabel}\n[取消] 跳过后日谈，直接进入：${offer.skipLabel}` +
          (companionHint ? `\n\n${companionHint}` : '');
        const enterEpilogue = confirmDialog(epiloguePrompt);
        if (!enterEpilogue) skipPostScript = true;
      }
      if (!userConfirmed) {
        await manualAction({ 拒绝AI推进: true }, hooks, { stamp, revision: offer.revision });
        return;
      }
      plotRuntimeState.isLogicUpdating = true;
      try {
        const curStat = (await readMvuMessage(-1))?.stat_data;
        if (!curStat) return;
        curStat._backupContext = createBackupContext(curStat);
        const oldTitle = getStoryDisplayString(curStat._storyState, getStoryMap(), getCompanionMap());
        if (!curStat.指令) curStat.指令 = {};
        curStat.指令.推进剧情 = true;
        if (skipPostScript) curStat.指令.跳过后日谈 = true;
        const processed = calculateStoryLogic(curStat);
        const newTitle = processed.剧情?.剧情显示 || '';
        processed._trans_depth = currentDepth;
        processed._trans_prompt = step.returnedToMain
          ? buildCompanionReturnTransPrompt(step.companionCompleted, newTitle, step.returnMain?.progress, true)
          : buildAiAdvanceTransPrompt(oldTitle, newTitle);
        if (!step.returnedToMain) {
          if (!processed.剧情 || typeof processed.剧情 !== 'object') processed.剧情 = {};
          processed.剧情.章节终止条件 = TERM_COND_ADVANCE;
        }
        setPendingAiAdvanceOffer(null);
        await persistStatMutation(processed, hooks, `剧情已推进至 ${newTitle}`);
        toast('info', '剧情已推进');
      } finally {
        plotRuntimeState.isLogicUpdating = false;
      }
    } finally {
      activeAdvanceStamps.delete(stamp);
    }
  }, 10);
}
