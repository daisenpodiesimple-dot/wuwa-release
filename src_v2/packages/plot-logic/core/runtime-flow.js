/**
 * @file runtime-flow.js
 * @description AI 自动跳转/推进双阶段确认流与 1s 心跳补算落盘
 */

import { computeNextStoryStep, getStoryDisplayString, getStoryMap } from '../data/story-db.js';
import {
  TERM_COND_ADVANCE,
  TERM_COND_JUMP,
  buildAiAdvanceTransPrompt,
  buildAiJumpTransPrompt,
} from '../data/attitude-prompts.js';
import {
  cloneDeep,
  confirmDialog,
  deepEqual,
  getCurrentDepth,
  readMvuMessage,
  replaceMvuMessage,
  toast,
} from './host-env.js';
import { needsFullV1Migration, needsV1MigrationOrCleanup } from '../../../shared/migration/v1-to-v2.js';
import { calculateStoryLogic } from './story-calculator.js';
import { syncInjections } from './prompt-injections.js';
import { createBackupContext, plotRuntimeState } from './manual-actions.js';
import { runV1AutoMigration } from './v1-migration-flow.js';

/**
 * 处理 AI 触发的剧情跳转指令（楼层 <= 2 静默初始化；楼层 > 2 弹窗确认）
 */
function scheduleAiJumpFlow(data, hooks) {
  setTimeout(async () => {
    if (hooks.isDisposed?.()) return;
    const currentDepth = getCurrentDepth();
    const targetVer = data.指令.跳转版本_选项 ? '下拉列表跳转' : data.指令.跳转版本;
    const targetPS = data.指令.修改后日谈模式为;
    const storyMap = getStoryMap();

    // 情况 A：开局初始化（楼层 <= 2）静默执行
    if (currentDepth <= 2) {
      console.log(`[StoryCtrl] 检测到开局跳转指令: ${targetVer} (楼层: ${currentDepth}) - 静默执行`);
      try {
        const currentMvuData = await readMvuMessage(-1);
        if (!currentMvuData) return;
        const currentStatData = currentMvuData.stat_data || {};
        if (!currentStatData.指令) currentStatData.指令 = {};
        if (data.指令.跳转版本_选项) {
          currentStatData.指令.跳转版本_选项 = data.指令.跳转版本_选项;
        } else {
          currentStatData.指令.跳转版本 = targetVer;
        }
        currentStatData.指令.修改后日谈模式为 =
          targetPS !== undefined && targetPS !== null ? targetPS : false;

        const processedData = calculateStoryLogic(currentStatData);
        currentMvuData.stat_data = processedData;
        syncInjections(processedData);
        await replaceMvuMessage(currentMvuData, -1);
        hooks.onUiUpdate?.(processedData);
        toast('success', `剧情已初始化至: ${processedData.剧情?.剧情显示 || ''}`);
      } catch (err) {
        console.error(err);
      }
      return;
    }

    // 情况 B：中途跳转（楼层 > 2）需用户确认
    const userConfirmed = confirmDialog(
      `【剧情跳转提示】\nAI 请求跳转至剧情版本：${targetVer}\n\n点击 [确定] 允许跳转。\n点击 [取消] 拒绝跳转。`
    );

    plotRuntimeState.isLogicUpdating = true;
    try {
      const currentMvuData = await readMvuMessage(-1);
      if (!currentMvuData) return;
      const currentStatData = currentMvuData.stat_data || {};

      if (userConfirmed) {
        currentStatData._backupContext = createBackupContext(currentStatData);
        const oldState = currentStatData._backupContext.storyState;
        const oldTitle = getStoryDisplayString(
          oldState.majorVerIdx,
          oldState.partIdx,
          oldState.isPostScript,
          storyMap
        );

        if (!currentStatData.指令) currentStatData.指令 = {};
        if (data.指令.跳转版本_选项) {
          currentStatData.指令.跳转版本_选项 = data.指令.跳转版本_选项;
        } else {
          currentStatData.指令.跳转版本 = targetVer;
        }
        currentStatData.指令.修改后日谈模式为 =
          targetPS !== undefined && targetPS !== null ? targetPS : false;

        const tempProcessed = calculateStoryLogic(cloneDeep(currentStatData));
        const newTitle = tempProcessed.剧情?.剧情显示 || '';

        currentStatData._trans_depth = currentDepth;
        currentStatData._trans_prompt = buildAiJumpTransPrompt(oldTitle, newTitle);
        if (!currentStatData.剧情 || typeof currentStatData.剧情 !== 'object') currentStatData.剧情 = {};
        currentStatData.剧情.章节终止条件 = TERM_COND_JUMP;

        const processedData = calculateStoryLogic(currentStatData);
        currentMvuData.stat_data = processedData;
        syncInjections(processedData);
        await replaceMvuMessage(currentMvuData, -1);
        hooks.onUiUpdate?.(processedData);
        toast('success', `已跳转至: ${newTitle}`);
      } else {
        if (currentStatData.指令) {
          currentStatData.指令.跳转版本 = null;
          currentStatData.指令.跳转版本_选项 = null;
        }
        const processedData = calculateStoryLogic(currentStatData);
        currentMvuData.stat_data = processedData;
        syncInjections(processedData);
        await replaceMvuMessage(currentMvuData, -1);
        hooks.onUiUpdate?.(processedData);
        toast('warning', '剧情跳转已取消');
      }
    } catch (err) {
      console.error(err);
    } finally {
      plotRuntimeState.isLogicUpdating = false;
    }
  }, 10);
}

/**
 * 处理 AI 触发的剧情推进指令（含大版本末尾进入后日谈 vs 跳过后日谈双阶段确认弹窗）
 */
function scheduleAiAdvanceFlow(data, hooks) {
  setTimeout(async () => {
    if (hooks.isDisposed?.()) return;
    const currentDepth = getCurrentDepth();
    if (currentDepth <= 0) {
      console.warn('[StoryCtrl] 拦截了首层自动推进请求');
      return;
    }

    const storyMap = getStoryMap();
    const reason = data.剧情?.章节终止条件 || '（未指定原因）';
    const preCurMajor = data._storyState ? data._storyState.majorVerIdx : 0;
    const preCurPart = data._storyState ? data._storyState.partIdx : 0;
    const preWasPS = data._storyState ? data._storyState.isPostScript : false;

    const preStep = computeNextStoryStep(storyMap, preCurMajor, preCurPart, preWasPS);
    const nextChapterTitle = getStoryDisplayString(
      preStep.majorVerIdx,
      preStep.partIdx,
      preStep.isPostScript,
      storyMap
    );
    const currentChapterTitle = getStoryDisplayString(preCurMajor, preCurPart, preWasPS, storyMap);
    const atVersionEnd = !preWasPS && preStep.isPostScript;

    // 弹窗一：章节终止条件确认
    let confirmMessage = `【剧情推进提示】\nAI 检测到当前章节「${currentChapterTitle}」终止条件已满足：\n“${reason}”\n\n`;
    if (!atVersionEnd) {
      confirmMessage += `即将推进至下一章节：\n👉 ${nextChapterTitle}\n\n`;
    }
    confirmMessage += '是否推进剧情？\n\n点击 [确定] 允许推进。\n点击 [取消] 拒绝推进。';
    const userConfirmed = confirmDialog(confirmMessage);

    // 弹窗二：大版本主线完结分流确认
    let jumpNextVersion = false;
    if (userConfirmed && atVersionEnd) {
      const epilogueTitle = getStoryDisplayString(preCurMajor, preCurPart, true, storyMap);
      const hasNextVersion = preCurMajor + 1 < storyMap.length;
      const nextVerTitle = hasNextVersion
        ? getStoryDisplayString(preCurMajor + 1, 0, false, storyMap)
        : null;
      let msg2 = `【大版本完结提示】\n检测到当前大版本主线已完结。\n\n是否进入后日谈模式？\n\n[确定] 进入后日谈：${epilogueTitle}\n`;
      if (nextVerTitle) {
        msg2 += `[取消] 跳过后日谈，直接推进至下一版本：${nextVerTitle}\n`;
      } else {
        msg2 += '（下一版本尚未更新，取消后将默认留在本版本后日谈）\n';
      }
      msg2 += '\n后日谈模式不会主动推进主线，尽量不要引导AI主动推进主线（会导致剧情跑偏）；若要推进到下一个章节，请手动在剧情控制台进行。';
      const enterEpilogue = confirmDialog(msg2);
      if (!enterEpilogue) {
        if (hasNextVersion) jumpNextVersion = true;
        else toast('warning', '下一版本尚未更新，已默认进入本版本后日谈。');
      }
    }

    plotRuntimeState.isLogicUpdating = true;
    try {
      const currentMvuData = await readMvuMessage(-1);
      if (!currentMvuData) return;
      const currentStatData = currentMvuData.stat_data || {};

      if (userConfirmed) {
        currentStatData._backupContext = createBackupContext(currentStatData);
        const oldState = currentStatData._backupContext.storyState;
        const oldTitle = getStoryDisplayString(
          oldState.majorVerIdx,
          oldState.partIdx,
          oldState.isPostScript,
          storyMap
        );

        const step = computeNextStoryStep(
          storyMap,
          oldState.majorVerIdx,
          oldState.partIdx,
          oldState.isPostScript
        );
        if (step.hitFinalEnd) {
          toast('warning', '已是最终版本，无法继续推进。');
        }
        let nextMajor = step.majorVerIdx;
        let nextPart = step.partIdx;
        let nextPS = step.isPostScript;

        if (jumpNextVersion) {
          nextMajor = oldState.majorVerIdx + 1;
          nextPart = 0;
          nextPS = false;
        }
        const newTitle = getStoryDisplayString(nextMajor, nextPart, nextPS, storyMap);

        if (!currentStatData.剧情 || typeof currentStatData.剧情 !== 'object') {
          currentStatData.剧情 = {};
        }
        if (!currentStatData.剧情.主线进度 || typeof currentStatData.剧情.主线进度 !== 'object') {
          currentStatData.剧情.主线进度 = {};
        }
        if (jumpNextVersion) {
          currentStatData.指令 = {
            推进剧情: null,
            跳转版本: null,
            跳转版本_选项: { v: nextMajor, p: nextPart, ps: false },
            修改后日谈模式为: null,
            重置高潮计数_角色名: null,
          };
        }

        currentStatData._trans_depth = currentDepth;
        currentStatData._trans_prompt = buildAiAdvanceTransPrompt(oldTitle, newTitle);
        currentStatData.剧情.章节终止条件 = TERM_COND_ADVANCE;

        const processedData = calculateStoryLogic(currentStatData);
        currentMvuData.stat_data = processedData;
        syncInjections(processedData);
        await replaceMvuMessage(currentMvuData, -1);
        hooks.onUiUpdate?.(processedData);
        toast('info', '剧情已推进');
      } else {
        if (currentStatData.指令) currentStatData.指令.推进剧情 = null;
        const processedData = calculateStoryLogic(currentStatData);
        currentMvuData.stat_data = processedData;
        syncInjections(processedData);
        await replaceMvuMessage(currentMvuData, -1);
        hooks.onUiUpdate?.(processedData);
        toast('warning', '剧情推进已取消');
      }
    } catch (err) {
      console.error(err);
    } finally {
      plotRuntimeState.isLogicUpdating = false;
    }
  }, 10);
}

/**
 * AI 自动逻辑主流程（支持 `VARIABLE_UPDATE_ENDED` 与心跳补算落盘复用）
 * @param {Record<string, any>} vars
 * @param {boolean} [persist=false]
 * @param {{ onUiUpdate?: (data: Record<string, any>) => void, isDisposed?: () => boolean }} [hooks]
 */
export async function runLogicFlow(vars, persist = false, hooks = {}) {
  if (plotRuntimeState.isLogicUpdating || hooks.isDisposed?.()) return;
  const data = vars?.stat_data;
  if (!data || needsFullV1Migration(data)) return;

  if (data.指令 && (data.指令.跳转版本 || data.指令.跳转版本_选项)) {
    scheduleAiJumpFlow(data, hooks);
    return;
  }

  if (data.指令 && data.指令.推进剧情 === true) {
    scheduleAiAdvanceFlow(data, hooks);
    return;
  }

  const processedData = calculateStoryLogic(cloneDeep(data));
  if (!deepEqual(data, processedData)) {
    console.log('[StoryCtrl] 状态变更，更新注入...');
    vars.stat_data = processedData;
    syncInjections(processedData);
    hooks.onUiUpdate?.(processedData);

    const processedTitle = processedData.剧情?.剧情显示;
    if (
      persist &&
      processedTitle &&
      processedTitle !== 'Database Missing' &&
      processedTitle !== 'Data Error'
    ) {
      plotRuntimeState.isPersisting = true;
      try {
        await replaceMvuMessage(vars, -1);
        console.log('[StoryCtrl] 剧情显示已写回存储:', processedTitle);
      } catch (err) {
        console.warn('[StoryCtrl] 剧情显示写回失败', err);
      } finally {
        setTimeout(() => {
          plotRuntimeState.isPersisting = false;
        }, 2000);
      }
    }
  } else {
    hooks.onUiUpdate?.(data);
    syncInjections(data);
  }
}

/**
 * 1 秒心跳巡检：面板可见时刷新 UI，检测派生字段缺失/失步时自动补算落盘
 * @param {{ isUiVisible: () => boolean, onUiUpdate: (data: Record<string, any>) => void, isDisposed: () => boolean }} hooks
 */
export async function runHeartbeatTick(hooks) {
  if (hooks.isDisposed()) return;
  if (hooks.isUiVisible()) {
    try {
      const mvuData = await readMvuMessage(-1);
      if (mvuData && mvuData.stat_data) {
        hooks.onUiUpdate(mvuData.stat_data);
      }
    } catch {
      // ignore
    }
  }

  try {
    const mvuData = await readMvuMessage(-1);
    if (mvuData && mvuData.stat_data) {
      // 未迁移的 V1 旧档或含残留旧键的存档交由 v1-migration-flow 统一迁移/清理落盘
      if (needsV1MigrationOrCleanup(mvuData.stat_data)) {
        await runV1AutoMigration(hooks, { trigger: 'heartbeat' });
        return;
      }
      const plot = mvuData.stat_data.剧情 || {};
      const title = plot.剧情显示;
      const st = mvuData.stat_data._storyState || {};
      const psStale = Boolean(plot.是否为后日谈) !== Boolean(st.isPostScript);
      const weightMirrorStale = plot.剧情权重 !== mvuData.stat_data.剧情权重;
      const needFix =
        mvuData.stat_data._storyState &&
        (!title ||
          title === '初始化中...' ||
          title === 'Data Error' ||
          !plot.剧情权重 ||
          psStale ||
          weightMirrorStale);
      if (needFix && !plotRuntimeState.isLogicUpdating && !plotRuntimeState.isPersisting) {
        await runLogicFlow(mvuData, true, hooks);
      }
      syncInjections(mvuData.stat_data);
    }
  } catch (err) {
    console.warn('[StoryCtrl] 心跳补算失败', err);
  }
}
