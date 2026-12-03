/**
 * @file index.js
 * @description WuWa 世界书控制 V2 主装配入口（支持幂等热重载卸载 teardown）
 */

import { mountSingletonRuntime } from '../../shared/bridge/host.js';
import { SWITCHER_CONFIG, publishSwitcherConfig } from './data/config.js';
import { getHostDoc, getHostWin, getJQ, ensureJqueryDraggable } from './core/host-env.js';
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
} from './core/state.js';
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
  let wbSyncedCleanup = null;
  let disposed = false;

  const handleWindowUnload = () => {
    teardown();
  };

  function teardown() {
    if (disposed) return;
    disposed = true;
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

    try {
      if (btnEventSub && typeof btnEventSub.stop === 'function') {
        btnEventSub.stop();
      } else if (btnEventName && btnEventHandler) {
        if (typeof eventRemoveListener === 'function') {
          eventRemoveListener(btnEventName, btnEventHandler);
        } else if (typeof globalThis.eventRemoveListener === 'function') {
          globalThis.eventRemoveListener(btnEventName, btnEventHandler);
        } else if (typeof globalThis.eventOff === 'function') {
          globalThis.eventOff(btnEventName, btnEventHandler);
        }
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

  clearInterval(runtimeState.masterLoopTimer);
  runtimeState.masterLoopTimer = setInterval(masterLoop, 3000);
  console.log('[WuWa v4.0.3-v2] 实时状态机(变量驱动Pro+剧情+梗概)已启动');
}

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
    document.addEventListener('DOMContentLoaded', () => bootWorldbookCtrl(), { once: true });
  } else {
    bootWorldbookCtrl();
  }
}
