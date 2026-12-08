/**
 * @file index.js
 * @description WuWa 世界书控制 V2 主装配入口（支持幂等热重载卸载 teardown）
 */

import { mountSingletonRuntime } from '../../shared/bridge/host.js';
import { SWITCHER_CONFIG, publishSwitcherConfig } from './data/config.js';
import {
  getHostDoc,
  getHostWin,
  getJQ,
  ensureJqueryDraggable,
  dispatchHostEvent,
} from './core/host-env.js';
import {
  runtimeState,
  registerUiHooks,
  resetRuntimeTransientState,
  loadSettings,
  loadWbUiDarkMode,
  loadWbUiSizeMode,
  loadWbSimpTradMode,
  loadWbMinimalMode,
  loadAutoBlueUids,
  loadTempJumpBlue,
} from './core/state.js';
import {
  TEMP_SUMMARIES_CHANGED_EVENT,
  getTempJumpSummaryState,
  publishWuwaWbCtrl,
  unpublishWuwaWbCtrl,
} from './core/jump-summary-bridge.js';
import { masterLoop } from './core/master-loop.js';
import { flushOtherEntryWrites } from './core/other-dryrun-queue.js';
import {
  createFloatingWindow,
  refreshFloatingWindowContent,
  destroyFloatingWindow,
} from './ui/float-monitor.js';
import {
  createSwitcherPanel,
  loadDataAndRender,
  refreshUIIfOpen,
  destroySwitcherPanel,
} from './ui/switcher-panel.js';

publishSwitcherConfig();
ensureJqueryDraggable();

async function bootWorldbookCtrl() {
  resetRuntimeTransientState();
  registerUiHooks({
    refreshFloatingWindowContent,
    refreshUIIfOpen,
    loadDataAndRender,
    createFloatingWindow,
  });

  let btnEventName = null;
  let btnEventHandler = null;
  let btnEventSub = null;
  let chatChangedSub = null;
  let chatChangedHandler = null;
  let wbSyncedCleanup = null;
  let disposed = false;

  const handleWindowUnload = () => {
    teardown();
  };

  function teardown() {
    if (disposed) return;
    disposed = true;
    unpublishWuwaWbCtrl();
    try {
      flushOtherEntryWrites();
    } catch {
      // ignore
    }
    resetRuntimeTransientState();
    if (typeof wbSyncedCleanup === 'function') {
      try {
        wbSyncedCleanup();
      } catch {
        // ignore
      }
      wbSyncedCleanup = null;
    }

    const evtOff =
      typeof eventRemoveListener === 'function'
        ? eventRemoveListener
        : globalThis.eventRemoveListener || globalThis.eventOff;
    try {
      if (btnEventSub && typeof btnEventSub.stop === 'function') {
        btnEventSub.stop();
      } else if (btnEventName && btnEventHandler && typeof evtOff === 'function') {
        evtOff(btnEventName, btnEventHandler);
      }
    } catch {
      // ignore
    }
    try {
      if (chatChangedSub && typeof chatChangedSub.stop === 'function') {
        chatChangedSub.stop();
      } else if (
        chatChangedHandler &&
        typeof tavern_events !== 'undefined' &&
        tavern_events?.CHAT_CHANGED &&
        typeof evtOff === 'function'
      ) {
        evtOff(tavern_events.CHAT_CHANGED, chatChangedHandler);
      }
    } catch {
      // ignore
    }
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      window.removeEventListener('unload', handleWindowUnload);
      window.removeEventListener('pagehide', handleWindowUnload);
    }
    destroyFloatingWindow();
    destroySwitcherPanel();
    console.log('[WuWa v4.0.3-v2] 脚本已关闭，监控面板已同步销毁！');
  }

  const runtimeInstance = { teardown };
  await mountSingletonRuntime('worldbook-ctrl', runtimeInstance);
  if (disposed) return;

  publishWuwaWbCtrl();

  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('unload', handleWindowUnload);
    window.addEventListener('pagehide', handleWindowUnload);
  }

  loadSettings();
  await loadWbUiDarkMode();
  await loadWbUiSizeMode();
  await loadWbSimpTradMode();
  await loadWbMinimalMode();
  await loadAutoBlueUids();
  await loadTempJumpBlue();
  if (disposed) return;

  createFloatingWindow();

  const replaceBtnsFn =
    typeof replaceScriptButtons === 'function'
      ? replaceScriptButtons
      : globalThis.replaceScriptButtons;
  const appendBtnsFn =
    typeof appendInexistentScriptButtons === 'function'
      ? appendInexistentScriptButtons
      : globalThis.appendInexistentScriptButtons;
  const getBtnEvtFn =
    typeof getButtonEvent === 'function' ? getButtonEvent : globalThis.getButtonEvent;
  const evtOnFn = typeof eventOn === 'function' ? eventOn : globalThis.eventOn;

  if (
    (typeof replaceBtnsFn === 'function' || typeof appendBtnsFn === 'function') &&
    typeof getBtnEvtFn === 'function' &&
    typeof evtOnFn === 'function'
  ) {
    if (typeof replaceBtnsFn === 'function') {
      replaceBtnsFn([{ name: SWITCHER_CONFIG.buttonName, visible: true }]);
    } else {
      appendBtnsFn([{ name: SWITCHER_CONFIG.buttonName, visible: true }]);
    }
    btnEventName = getBtnEvtFn(SWITCHER_CONFIG.buttonName);
    btnEventHandler = () => {
      if (disposed) return;
      const jq = getJQ();
      if (!jq) return;
      const $panel = jq('#wb-switcher-panel');
      if ($panel.length > 0) {
        $panel.remove();
      } else {
        createSwitcherPanel();
      }
    };
    btnEventSub = evtOnFn(btnEventName, btnEventHandler);
  }

  const hostWin = getHostWin();
  if (hostWin && typeof hostWin.addEventListener === 'function') {
    const onWbSynced = () => {
      if (disposed) return;
      masterLoop();
    };
    hostWin.addEventListener('wuwa:worldbook-synced', onWbSynced);
    wbSyncedCleanup = () => hostWin.removeEventListener('wuwa:worldbook-synced', onWbSynced);
  }

  if (typeof tavern_events !== 'undefined' && tavern_events?.CHAT_CHANGED && typeof evtOnFn === 'function') {
    chatChangedHandler = async () => {
      if (disposed) return;
      await loadTempJumpBlue();
      runtimeState.autoBlueInitDone = false;
      dispatchHostEvent(TEMP_SUMMARIES_CHANGED_EVENT, getTempJumpSummaryState());
      masterLoop();
    };
    chatChangedSub = evtOnFn(tavern_events.CHAT_CHANGED, chatChangedHandler);
  }

  clearInterval(runtimeState.masterLoopTimer);
  runtimeState.masterLoopTimer = setInterval(masterLoop, 3000);
  console.log('[WuWa v4.0.3-v2] 实时状态机(变量驱动Pro+剧情+梗概)已启动');
}

export { bootWorldbookCtrl };

const initHostDoc = getHostDoc();
if (initHostDoc && initHostDoc.body) {
  bootWorldbookCtrl();
} else {
  const jq = getJQ();
  if (jq) {
    jq(() => {
      bootWorldbookCtrl();
    });
  } else if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => bootWorldbookCtrl(), { once: true });
    } else {
      bootWorldbookCtrl();
    }
  }
}
