/**
 * @file index.js
 * @description `plot-logic`（剧情控制台 + 内置剧情数据库）V2 主装配入口
 *
 * 特性：
 *   1. 脚本求值瞬间同步暴露 `WuWaShared` 与 `calculateStoryLogic`（0ms 就绪，满足开场白与状态栏调用）
 *   2. 通过 `mountSingletonRuntime('plot-logic', ...)` 实现热更新重载时幂等销毁旧定时器、事件与 DOM
 */

import { mountSingletonRuntime } from '../../shared/bridge/host.js';
import { exposeStoryDatabase, getStoryMap, syncStoryMapFromWorldbook } from './data/story-db.js';
import { exposeCalculateStoryLogic } from './core/story-calculator.js';
import { clearStartupLegacyInjections } from './core/prompt-injections.js';
import { getHostWin, getJQ, getMvuInstance, readPrimaryWorldbookEntries, toast } from './core/host-env.js';
import { emitRuntimeEvent } from './core/runtime-events.js';
import { protectMvuVariablesOnUpdate } from './core/mvu-guards.js';
import {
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

// 顶层立即发布跨模块共享契约（0ms 零延迟供开场白正则与状态栏正则读取）
exposeStoryDatabase();
exposeCalculateStoryLogic();

async function waitMvuReady() {
  if (typeof waitGlobalInitialized === 'function') {
    await waitGlobalInitialized('Mvu');
    return;
  }
  const start = Date.now();
  while (!getMvuInstance() && Date.now() - start < 15000) {
    await new Promise((r) => setTimeout(r, 200));
  }
  if (!getMvuInstance()) throw new Error('MVU framework timeout');
}

function registerSafeEvent(eventName, handler, cleanups) {
  if (typeof eventOn !== 'function' || !eventName) return;
  const sub = eventOn(eventName, handler);
  cleanups.push(() => {
    try {
      if (sub && typeof sub.stop === 'function') sub.stop();
      else if (typeof eventRemoveListener === 'function') eventRemoveListener(eventName, handler);
    } catch {
      // ignore
    }
  });
}

async function bootPlotLogicRuntime() {
  let disposed = false;
  let heartbeatTimer = null;
  let migrationTimer = null;
  const eventCleanups = [];
  const $ = getJQ();

  const runtimeInstance = {
    teardown() {
      if (disposed) return;
      disposed = true;
      if (heartbeatTimer) {
        clearInterval(heartbeatTimer);
        heartbeatTimer = null;
      }
      if (migrationTimer) {
        clearTimeout(migrationTimer);
        migrationTimer = null;
      }
      while (eventCleanups.length > 0) {
        const fn = eventCleanups.pop();
        try {
          fn();
        } catch {
          // ignore
        }
      }
      if ($ && typeof window !== 'undefined') {
        $(window).off('.wuwaStoryV2');
      }
      const hDoc = getHostWin()?.document;
      if ($ && hDoc) {
        $(hDoc).off('.wuwaOpeningJump');
      }
      destroyPlotTrail();
    },
  };

  await mountSingletonRuntime('plot-logic', runtimeInstance);

  try {
    await waitMvuReady();
  } catch (err) {
    toast('error', 'MVU框架未加载，请检查！');
    console.error('[StoryCtrl] MVU Framework not found:', err);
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
    if (migrationTimer) {
      clearTimeout(migrationTimer);
      migrationTimer = null;
    }
    migrationTimer = setTimeout(() => {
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
    registerSafeEvent(
      tavern_events.CHAT_CHANGED,
      async () => {
        await refreshWorldbookStoryMap();
        scheduleV1MigrationCheck('chat-changed', 400);
      },
      eventCleanups
    );
    registerSafeEvent(tavern_events.CHARACTER_PAGE_LOADED, refreshWorldbookStoryMap, eventCleanups);
    if (tavern_events.WORLDINFO_UPDATED) {
      registerSafeEvent(tavern_events.WORLDINFO_UPDATED, refreshWorldbookStoryMap, eventCleanups);
    }
  }

  const hostWin = getHostWin();
  if ($ && hostWin?.document) {
    $(hostWin.document)
      .off('click.wuwaOpeningJump', '[data-opening-jump]')
      .on('click.wuwaOpeningJump', '[data-opening-jump]', async function handleOpeningJump(event) {
        event.preventDefault();
        event.stopPropagation();
        if (disposed) return;
        const jumpNum = Number($(event.currentTarget).attr('data-opening-jump'));
        if (!Number.isInteger(jumpNum) || jumpNum < 1) return;
        const setMsgsFn =
          typeof setChatMessages === 'function'
            ? setChatMessages
            : hostWin?.setChatMessages || hostWin?.TavernHelper?.setChatMessages;
        if (typeof setMsgsFn !== 'function') return;
        const btn = event.currentTarget;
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
  if (hostWin && typeof hostWin.addEventListener === 'function') {
    const onWbSynced = () => {
      refreshWorldbookStoryMap();
    };
    hostWin.addEventListener('wuwa:worldbook-synced', onWbSynced);
    eventCleanups.push(() => {
      try {
        hostWin.removeEventListener('wuwa:worldbook-synced', onWbSynced);
      } catch {
        // ignore
      }
    });

    const onTempSummariesChanged = (ev) => {
      if (disposed) return;
      emitRuntimeEvent('temp-summaries-changed', { tempSummaries: ev?.detail || null });
    };
    hostWin.addEventListener('wuwa:wb-temp-summaries-changed', onTempSummariesChanged);
    eventCleanups.push(() => {
      try {
        hostWin.removeEventListener('wuwa:wb-temp-summaries-changed', onTempSummariesChanged);
      } catch {
        // ignore
      }
    });
  }

  const eventTargets = Array.from(
    new Set(
      [hostWin, typeof window !== 'undefined' ? window : null].filter(
        (t) => t && typeof t.addEventListener === 'function'
      )
    )
  );
  const onPlotOpen = (ev) => {
    try {
      ev?.preventDefault?.();
    } catch {
      // ignore
    }
    if (disposed) return;
    const detail = ev?.detail && typeof ev.detail === 'object' ? ev.detail : {};
    openPlotTrail(detail);
  };
  for (const target of eventTargets) {
    target.addEventListener('wuwa:plot-open', onPlotOpen);
    eventCleanups.push(() => {
      try {
        target.removeEventListener('wuwa:plot-open', onPlotOpen);
      } catch {
        // ignore
      }
    });
  }

  clearStartupLegacyInjections();

  if (typeof replaceScriptButtons === 'function' || typeof appendInexistentScriptButtons === 'function') {
    if (typeof replaceScriptButtons === 'function') {
      replaceScriptButtons([{ name: CONSOLE_BTN_NAME, visible: true }]);
    } else {
      appendInexistentScriptButtons([{ name: CONSOLE_BTN_NAME, visible: true }]);
    }
    const btnEvent = typeof getButtonEvent === 'function' ? getButtonEvent(CONSOLE_BTN_NAME) : null;
    registerSafeEvent(
      btnEvent,
      async () => {
        if (disposed) return;
        await togglePlotTrail();
      },
      eventCleanups
    );
  }

  const mvu = getMvuInstance();
  if (mvu?.events?.VARIABLE_UPDATE_ENDED) {
    registerSafeEvent(
      mvu.events.VARIABLE_UPDATE_ENDED,
      async (vars, oldVars) => {
        if (disposed) return;
        protectMvuVariablesOnUpdate(vars, oldVars);
        try {
          await runLogicFlow(vars, false, flowHooks);
        } catch (err) {
          console.warn('[StoryCtrl] 自动逻辑流异常', err);
        }
      },
      eventCleanups
    );
  }

  heartbeatTimer = setInterval(() => {
    runHeartbeatTick(flowHooks);
  }, 1000);

  scheduleV1MigrationCheck('startup', 300);

  if ($ && typeof window !== 'undefined') {
    $(window).on('unload.wuwaStoryV2 pagehide.wuwaStoryV2', () => {
      runtimeInstance.teardown();
    });
  }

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
