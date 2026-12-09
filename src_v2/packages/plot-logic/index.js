/**
 * @file index.js
 * @description `plot-logic`（剧情控制台 + 内置剧情数据库）V2 主装配入口
 *
 * 特性：
 *   1. 脚本求值瞬间同步暴露 `WuWaShared` 与 `calculateStoryLogic`（0ms 就绪，满足开场白与状态栏调用）
 *   2. 通过 `mountSingletonRuntime('plot-logic', ...)` 实现热更新重载时幂等销毁旧定时器、事件与 DOM
 */

import { mountSingletonRuntime } from '../../shared/bridge/host.js';
import { bindRuntimeUnload, listenTavernEvent } from '../../shared/bridge/lifecycle.js';
import { resolveTavernFn } from '../../shared/bridge/tavern-api.js';
import { WUWA_EVENTS, listenHostEvent } from '../../shared/contracts/events.js';
import { isOracleMvuPatchActive, waitForMvuApi } from '../../shared/contracts/mvu-keys.js';
import { DisposableStore, asElement } from '../../shared/utils/dom.js';
import { exposeStoryDatabase, getStoryMap, syncStoryMapFromWorldbook } from './data/story-db.js';
import { exposeCalculateStoryLogic } from './core/story-calculator.js';
import { clearStartupLegacyInjections, resetInjectionCache, syncInjections } from './core/prompt-injections.js';
import {
  getHostWin,
  getJQ,
  getMvuInstance,
  readMvuMessage,
  readPrimaryWorldbookEntries,
  toast,
} from './core/host-env.js';
import { resetAiOfferFlowState } from './core/ai-offer-flow.js';
import { resetPlotRuntimeFlags, syncPlotRuntimeFlags } from './core/manual-actions.js';
import { emitRuntimeEvent, resetRuntimeEvents, setPendingAiAdvanceOffer } from './core/runtime-events.js';
import { protectMvuVariablesOnUpdate } from './core/mvu-guards.js';
import {
  bumpStoryStateEpoch,
  resetRuntimeFlowState,
  runHeartbeatTick,
  runLogicFlow,
} from './core/runtime-flow.js';
import { runV1AutoMigration } from './core/v1-migration-flow.js';
import {
  destroyPlotTrail,
  isPlotTrailVisible,
  openPlotTrail,
  refreshPlotTrailUI,
  togglePlotTrail,
} from './ui/plot-trail-shell.js';

const CONSOLE_BTN_NAME = '🎬 剧情控制台';
const HEARTBEAT_INTERVAL_MS = 2500;

// 顶层立即发布跨模块共享契约（0ms 零延迟供开场白正则与状态栏正则读取）
exposeStoryDatabase();
exposeCalculateStoryLogic();

async function bootPlotLogicRuntime() {
  let disposed = false;
  let migrationTimer = null;
  const store = new DisposableStore();

  const runtimeInstance = {
    teardown() {
      if (disposed) return;
      disposed = true;
      if (migrationTimer !== null) {
        clearTimeout(migrationTimer);
        migrationTimer = null;
      }
      store.dispose();
      resetRuntimeFlowState();
      resetAiOfferFlowState();
      resetInjectionCache();
      resetRuntimeEvents();
      destroyPlotTrail();
    },
  };

  await mountSingletonRuntime('plot-logic', runtimeInstance);

  const mvuReady = await waitForMvuApi(15000);
  if (!mvuReady) {
    toast('error', 'MVU框架未加载，请检查！');
    console.error('[StoryCtrl] MVU Framework not found');
    return;
  }
  if (disposed) return;

  // 优先从当前绑定主世界书动态扫描 `✍️` 剧情条目生成权威 STORY_MAP（未绑定世界书时使用内置兜底表）
  await syncStoryMapFromWorldbook(readPrimaryWorldbookEntries);
  if (disposed) return;

  if (getStoryMap().length === 0) {
    toast('error', '剧情控制台启动失败：Database Missing！');
    return;
  }

  const flowHooks = {
    onUiUpdate: refreshPlotTrailUI,
    isUiVisible: isPlotTrailVisible,
    isDisposed: () => disposed,
  };

  const scheduleV1MigrationCheck = (trigger, delayMs = 350) => {
    if (disposed) return;
    if (migrationTimer !== null) {
      clearTimeout(migrationTimer);
      migrationTimer = null;
    }
    migrationTimer = store.setTimeout(() => {
      migrationTimer = null;
      if (disposed) return;
      runV1AutoMigration(flowHooks, { trigger });
    }, delayMs);
  };

  const refreshWorldbookStoryMap = async () => {
    if (disposed) return;
    await syncStoryMapFromWorldbook(readPrimaryWorldbookEntries);
  };

  if (typeof tavern_events !== 'undefined' && tavern_events) {
    listenTavernEvent(store, tavern_events.CHAT_CHANGED, async () => {
      if (disposed) return;
      resetAiOfferFlowState();
      setPendingAiAdvanceOffer(null);
      resetPlotRuntimeFlags();
      resetInjectionCache();
      bumpStoryStateEpoch();
      emitRuntimeEvent('chat-changed', { statData: null });
      await refreshWorldbookStoryMap();
      if (disposed) return;
      const mvuData = await readMvuMessage(-1).catch(() => null);
      if (disposed) return;
      const nextStat = mvuData?.stat_data || null;
      if (nextStat) {
        syncPlotRuntimeFlags(nextStat);
        syncInjections(nextStat);
      }
      bumpStoryStateEpoch();
      if (isPlotTrailVisible()) {
        refreshPlotTrailUI(nextStat);
      }
      scheduleV1MigrationCheck('chat-changed', 400);
    });
    listenTavernEvent(store, tavern_events.CHARACTER_PAGE_LOADED, refreshWorldbookStoryMap);
    if (tavern_events.WORLDINFO_UPDATED) {
      listenTavernEvent(store, tavern_events.WORLDINFO_UPDATED, refreshWorldbookStoryMap);
    }
  }

  const hostWin = getHostWin();
  const hostDoc = hostWin?.document || (typeof document !== 'undefined' ? document : null);
  if (hostDoc) {
    store.listen(hostDoc, 'click', async (event) => {
      const el = asElement(event.target);
      const btn = el ? el.closest('[data-opening-jump]') : null;
      if (!btn || disposed) return;
      event.preventDefault();
      event.stopPropagation();
      const jumpNum = Number(btn.getAttribute('data-opening-jump'));
      if (!Number.isInteger(jumpNum) || jumpNum < 1) return;
      const setMsgsFn =
        resolveTavernFn('setChatMessages') ||
        hostWin?.setChatMessages ||
        hostWin?.TavernHelper?.setChatMessages;
      if (typeof setMsgsFn !== 'function') return;
      btn.disabled = true;
      try {
        await setMsgsFn([{ message_id: 0, swipe_id: jumpNum - 1 }], { refresh: 'affected' });
      } catch (err) {
        console.error('[WuWa Opening Jump] 返回开局选择失败:', err);
      } finally {
        btn.disabled = false;
      }
    });
  }

  listenHostEvent(store, WUWA_EVENTS.WORLDBOOK_SYNCED, () => {
    if (!disposed) refreshWorldbookStoryMap();
  });

  listenHostEvent(store, WUWA_EVENTS.WB_TEMP_SUMMARIES_CHANGED, (ev) => {
    if (disposed) return;
    bumpStoryStateEpoch();
    emitRuntimeEvent('temp-summaries-changed', { tempSummaries: ev?.detail || null });
  });

  listenHostEvent(
    store,
    WUWA_EVENTS.PLOT_OPEN,
    (ev) => {
      try {
        ev?.preventDefault?.();
      } catch {
        // ignore
      }
      if (disposed) return;
      const detail = ev?.detail && typeof ev.detail === 'object' ? ev.detail : {};
      openPlotTrail(detail);
    },
    { allTargets: true }
  );

  clearStartupLegacyInjections();

  const replaceBtns = resolveTavernFn('replaceScriptButtons');
  const appendBtns = resolveTavernFn('appendInexistentScriptButtons');
  if (replaceBtns || appendBtns) {
    if (replaceBtns) {
      replaceBtns([{ name: CONSOLE_BTN_NAME, visible: true }]);
    } else {
      appendBtns([{ name: CONSOLE_BTN_NAME, visible: true }]);
    }
    const getBtnEvent = resolveTavernFn('getButtonEvent');
    const btnEvent = getBtnEvent ? getBtnEvent(CONSOLE_BTN_NAME) : null;
    if (btnEvent) {
      listenTavernEvent(store, btnEvent, async () => {
        if (disposed) return;
        await togglePlotTrail();
      });
    }
  }

  const mvu = getMvuInstance();
  if (mvu?.events?.VARIABLE_UPDATE_ENDED) {
    listenTavernEvent(store, mvu.events.VARIABLE_UPDATE_ENDED, async (vars, oldVars) => {
      if (disposed || isOracleMvuPatchActive()) return;
      protectMvuVariablesOnUpdate(vars, oldVars);
      bumpStoryStateEpoch();
      try {
        await runLogicFlow(vars, false, flowHooks);
      } catch (err) {
        console.warn('[StoryCtrl] 自动逻辑流异常', err);
      }
    });
  }

  store.setInterval(() => {
    runHeartbeatTick(flowHooks);
  }, HEARTBEAT_INTERVAL_MS);

  scheduleV1MigrationCheck('startup', 300);
  bindRuntimeUnload(store, () => runtimeInstance.teardown());

  console.log('【WuWa 剧情控制台 v4.0.0-v2.3】已挂载 (V2 标准 ESM + 幂等防残留)');
}

const jq = getJQ();
if (jq) {
  jq(() => {
    bootPlotLogicRuntime();
  });
} else if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => bootPlotLogicRuntime(), { once: true });
  } else {
    bootPlotLogicRuntime();
  }
}
