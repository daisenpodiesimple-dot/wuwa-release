/**
 * @file runtime-flow.js
 * @description 运行时自动逻辑流、1s 心跳失步自愈与事件订阅入口
 */

import { getStoryMap } from '../data/story-db.js';
import {
  cloneDeep,
  deepEqual,
  getCurrentDepth,
  getHostWin,
  readMvuMessage,
  replaceMvuMessage,
} from './host-env.js';
import { isV1StatData, needsFullV1Migration, needsV1MigrationOrCleanup } from '../../../shared/migration/v1-to-v2.js';
import { hasLegacyCompanionKeys } from '../../../shared/contracts/companion.js';
import { isOracleMvuPatchActive } from '../../../shared/contracts/mvu-keys.js';
import { calculateStoryLogic } from './story-calculator.js';
import { stripUnauthorizedSideQuestCommands } from './mvu-guards.js';
import { syncInjections } from './prompt-injections.js';
import { computeChatStamp, plotRuntimeState, syncPlotRuntimeFlags } from './manual-actions.js';
import {
  bumpStoryStateEpoch,
  emitRuntimeEvent,
  getPendingAiAdvanceOffer,
  getStoryStateEpoch,
  setPendingAiAdvanceOffer,
  subscribeRuntimeEvents,
} from './runtime-events.js';
import {
  buildAdvanceOfferSnapshot,
  scheduleAiAdvanceFlow,
  scheduleAiJumpFlow,
} from './ai-offer-flow.js';
import { runV1AutoMigration } from './v1-migration-flow.js';

export {
  bumpStoryStateEpoch,
  getPendingAiAdvanceOffer,
  getStoryStateEpoch,
  subscribeRuntimeEvents,
  scheduleAiAdvanceFlow,
  scheduleAiJumpFlow,
};

let heartbeatBusy = false;
let persistUnlockTimer = null;

function clearPersistUnlockTimer() {
  if (persistUnlockTimer !== null) {
    clearTimeout(persistUnlockTimer);
    persistUnlockTimer = null;
  }
}

function isHostDocumentHidden() {
  try {
    const doc = getHostWin()?.document || (typeof document !== 'undefined' ? document : null);
    return Boolean(doc?.hidden);
  } catch {
    return false;
  }
}

/**
 * 卸载/热重载时取消持久化解锁定时器并复位流互斥锁
 */
export function resetRuntimeFlowState() {
  clearPersistUnlockTimer();
  plotRuntimeState.isPersisting = false;
  plotRuntimeState.isLogicUpdating = false;
  heartbeatBusy = false;
}

/**
 * AI 自动逻辑主流程（支持 `(vars, persist, hooks)` 与 `(hooks)` 两种调用签名）
 */
export async function runLogicFlow(varsOrHooks, persist = false, hooks = {}) {
  const isHooksOnly =
    varsOrHooks && !varsOrHooks.stat_data && (varsOrHooks.onUiUpdate || varsOrHooks.isUiVisible || varsOrHooks.isDisposed);
  const actualHooks = isHooksOnly ? varsOrHooks : hooks;
  const actualPersist = isHooksOnly ? true : persist;
  const vars = isHooksOnly ? await readMvuMessage(-1) : varsOrHooks;

  if (plotRuntimeState.isLogicUpdating || actualHooks.isDisposed?.() || isOracleMvuPatchActive()) return;
  const data = vars?.stat_data;
  if (!data || isV1StatData(data) || needsFullV1Migration(data)) return;

  const strippedSideCmds = stripUnauthorizedSideQuestCommands(data);

  if (data.指令 && (data.指令.跳转版本 || data.指令.跳转版本_选项)) {
    scheduleAiJumpFlow(data, actualHooks);
    return;
  }
  if (data.指令 && data.指令.推进剧情 === true) {
    scheduleAiAdvanceFlow(data, actualHooks);
    return;
  }
  if (getPendingAiAdvanceOffer()) {
    setPendingAiAdvanceOffer(null);
  }

  const processedData = calculateStoryLogic(cloneDeep(data));
  const stateChanged = !deepEqual(data, processedData);
  if (stateChanged || strippedSideCmds.length > 0) {
    vars.stat_data = processedData;
    syncInjections(processedData);
    syncPlotRuntimeFlags(processedData);
    if (stateChanged) bumpStoryStateEpoch();
    actualHooks.onUiUpdate?.(processedData);
    if (stateChanged) emitRuntimeEvent('state-updated', { statData: processedData });

    const processedTitle = processedData.剧情?.剧情显示;
    if (
      actualPersist &&
      processedTitle &&
      processedTitle !== 'Database Missing' &&
      processedTitle !== 'Data Error'
    ) {
      plotRuntimeState.isPersisting = true;
      try {
        await replaceMvuMessage(vars, -1);
      } catch (err) {
        console.warn('[StoryCtrl] 剧情显示写回失败', err);
      } finally {
        clearPersistUnlockTimer();
        if (actualHooks.isDisposed?.()) {
          plotRuntimeState.isPersisting = false;
        } else {
          persistUnlockTimer = setTimeout(() => {
            persistUnlockTimer = null;
            plotRuntimeState.isPersisting = false;
          }, 2000);
        }
      }
    }
  } else {
    syncPlotRuntimeFlags(data);
    actualHooks.onUiUpdate?.(data);
    syncInjections(data);
  }
}

/**
 * 2.5s 兜底心跳巡检：刷新状态与挂起建议，并在派生字段缺失/旧档未迁移/失步时自动补算落盘
 */
export async function runHeartbeatTick(hooks = {}) {
  if (heartbeatBusy || hooks.isDisposed?.() || isHostDocumentHidden()) return;
  heartbeatBusy = true;
  try {
    const mvuData = await readMvuMessage(-1);
    const stat = mvuData?.stat_data;
    if (!stat || hooks.isDisposed?.()) return;

    if (hooks.isUiVisible?.()) {
      hooks.onUiUpdate?.(stat);
    }

    if (needsV1MigrationOrCleanup(stat) || hasLegacyCompanionKeys(stat)) {
      await runV1AutoMigration(hooks, { trigger: 'heartbeat' });
      return;
    }

    syncPlotRuntimeFlags(stat);
    const plot = stat.剧情 || {};
    const st = stat._storyState || {};
    const expectedPS = st.activeCompanion ? false : Boolean(st.isPostScript);
    const psStale = Boolean(plot.是否为后日谈) !== expectedPS;
    const companionStale = (plot.当前支线 ?? null) !== (st.activeCompanion?.character ?? null);
    const schemaStale =
      (Number(st._schemaVer) || 2) < 4 ||
      st._companionMigrated !== true ||
      st._sideQuestMigrated !== true;
    const weightMirrorStale = plot.剧情权重 !== stat.剧情权重;
    const storyMap = getStoryMap();
    const anchorMissing = Boolean(st._anchorVer && storyMap.length > 0 && !storyMap.some((v) => v.version === st._anchorVer));
    const needFix =
      stat._storyState &&
      (!plot.剧情显示 ||
        plot.剧情显示 === '初始化中...' ||
        plot.剧情显示 === 'Data Error' ||
        !plot.剧情权重 ||
        psStale ||
        companionStale ||
        schemaStale ||
        weightMirrorStale ||
        anchorMissing);

    if (needFix && !plotRuntimeState.isLogicUpdating && !plotRuntimeState.isPersisting) {
      await runLogicFlow(mvuData, true, hooks);
    } else if (stat.指令?.推进剧情 === true && !getPendingAiAdvanceOffer()) {
      const { step, offer } = buildAdvanceOfferSnapshot(stat, computeChatStamp(getHostWin(), getCurrentDepth()));
      if (!step.hitFinalEnd) setPendingAiAdvanceOffer(offer);
    } else if (stat.指令?.推进剧情 !== true && getPendingAiAdvanceOffer()) {
      setPendingAiAdvanceOffer(null);
    }
    syncInjections(stat);
  } catch (err) {
    console.warn('[StoryCtrl] 心跳补算失败', err);
  } finally {
    heartbeatBusy = false;
  }
}
