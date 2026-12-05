/**
 * @file runtime-flow.js
 * @description AI 自动跳转/推进双阶段确认流与 1s 心跳补算落盘
 */

import { computeNextStoryStep, getStoryDisplayString, getStoryMap } from '../data/story-db.js';
import {

  TERM_COND_JUMP,

  buildAiJumpTransPrompt,
} from '../data/attitude-prompts.js';
import {
  cloneDeep,
  confirmDialog,
  deepEqual,
  getCurrentDepth,
  getHostWin,
  readMvuMessage,
  replaceMvuMessage,
  toast,
} from './host-env.js';
import { isV1StatData, needsV1MigrationOrCleanup } from '../../../shared/migration/v1-to-v2.js';
import { calculateStoryLogic } from './story-calculator.js';
import { syncInjections } from './prompt-injections.js';
import { ADVANCE_OFFER, chatStamp, chapterRevision } from '../../../shared/contracts/chapter-command.js';
import { createBackupContext, manualAction, plotRuntimeState } from './manual-actions.js';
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
const scheduledOffers = new Set();
function scheduleAiAdvanceFlow(data, hooks) {
  const host = getHostWin(), floor = getCurrentDepth();
  if (floor <= 0) return;
  const stamp = chatStamp(host, floor), revision = chapterRevision(data);
  const reason = data.剧情?.章节终止条件 || '未指定原因';
  const offer = new host.CustomEvent(ADVANCE_OFFER, {cancelable:true, detail:{stamp,reason,revision}});
  // Keep the pending MVU command on this swipe until the player accepts or rejects it.
  if (!host.dispatchEvent(offer) || scheduledOffers.has(stamp)) return;
  scheduledOffers.add(stamp);
  setTimeout(async () => {
    try {
      if (hooks.isDisposed?.() || chatStamp(host, getCurrentDepth()) !== stamp) return;
      const map = getStoryMap(), st = data._storyState || {};
      const v = st.majorVerIdx ?? 0, p = st.partIdx ?? 0, ps = !!st.isPostScript;
      const step = computeNextStoryStep(map,v,p,ps);
      const target = getStoryDisplayString(step.majorVerIdx,step.partIdx,step.isPostScript,map);
      const yes = !step.hitFinalEnd && confirmDialog('是否推进到「'+target+'」？\n本次依据：'+reason);
      let skip = false;
      if (yes && !ps && step.isPostScript && !step.returned) {
        const next = computeNextStoryStep(map,v,p,true);
        if (!next.hitFinalEnd) skip = confirmDialog('是否跳过本版后日谈，直接进入下一主线？\n取消可进入本版后日谈。');
      }
      await manualAction(yes ? {推进剧情:true} : {},hooks,{ai:true,skip,reject:!yes,stamp,revision});
    } finally { scheduledOffers.delete(stamp); }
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
  if (!data || isV1StatData(data)) return;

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
