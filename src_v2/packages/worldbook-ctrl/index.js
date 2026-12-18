/**
 * @file index.js
 * @description WuWa 世界书控制 V2 主装配入口（事件驱动 + 低频兜底 + 完整 async teardown）
 */

import { mountSingletonRuntime } from '../../shared/bridge/host.js';
import { bindRuntimeUnload, listenTavernEvent } from '../../shared/bridge/lifecycle.js';
import { WUWA_EVENTS, listenHostEvent } from '../../shared/contracts/events.js';
import { debounce } from '../../shared/utils/common.js';
import { asElement } from '../../shared/utils/dom.js';
import { removeLegacyQuickButton } from '../../shared/contracts/quick-buttons.js';
import { SWITCHER_CONFIG, publishSwitcherConfig, unpublishSwitcherConfig } from './data/config.js';
import { ensureWbStyles, removeWbStyles } from './data/styles.js';
import { getHostDoc, getJQ, dispatchHostEvent, dispatchWorldbookState } from './core/host-env.js';
import {
  SWITCHER_STATE,
  runtimeState,
  registerUiHooks,
  resetRuntimeTransientState,
  clearChatTransientCaches,
  loadSettings,
  loadAllGlobalSettings,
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
  closeSwitcherPanel,
  loadDataAndRender,
  refreshUIIfOpen,
  destroySwitcherPanel,
  toggleAutoModeHeadless,
  toggleFloatMonitorHeadless,
} from './ui/switcher-panel.js';

publishSwitcherConfig();

async function bootWorldbookCtrl() {
  runtimeState.disposed = false;
  resetRuntimeTransientState();
  publishSwitcherConfig();
  ensureWbStyles();
  registerUiHooks({
    refreshFloatingWindowContent,
    refreshUIIfOpen,
    loadDataAndRender,
    createFloatingWindow,
  });

  let disposed = false;

  async function teardown() {
    if (disposed) return;
    disposed = true;
    runtimeState.disposed = true;
    unpublishWuwaWbCtrl();
    unpublishSwitcherConfig();
    try {
      await flushOtherEntryWrites();
    } catch {
      // ignore
    }
    resetRuntimeTransientState();
    destroyFloatingWindow();
    destroySwitcherPanel({ suppressReturn: false, reason: 'teardown' });
    removeWbStyles();
    console.log('[WuWa v4.0.3-v2] 脚本已关闭，监控面板已同步销毁！');
  }

  await mountSingletonRuntime('worldbook-ctrl', { teardown });
  if (disposed) return;

  runtimeState.disposed = false;
  publishSwitcherConfig();
  ensureWbStyles();
  const store = runtimeState.disposables;
  publishWuwaWbCtrl();
  bindRuntimeUnload(store, () => {
    teardown();
  });

  loadSettings();
  await loadAllGlobalSettings();
  await loadTempJumpBlue();
  if (disposed || runtimeState.disposed) return;

  createFloatingWindow();
  dispatchWorldbookState(SWITCHER_STATE);

  void removeLegacyQuickButton(store, SWITCHER_CONFIG.buttonName);

  listenHostEvent(
    store,
    WUWA_EVENTS.WORLDBOOK_OPEN,
    (ev) => {
      try {
        ev?.preventDefault?.();
      } catch {
        // ignore
      }
      if (disposed || runtimeState.disposed) return;
      const detail = ev?.detail && typeof ev.detail === 'object' ? ev.detail : {};
      if (detail.action === 'toggle' && getJQ()?.('#wb-switcher-panel')?.length) {
        closeSwitcherPanel();
        return;
      }
      if (detail.action === 'toggle-auto') {
        void toggleAutoModeHeadless();
        return;
      }
      if (detail.action === 'toggle-float') {
        toggleFloatMonitorHeadless();
        return;
      }
      createSwitcherPanel({
        tab: detail.tab,
        theme: detail.theme,
        returnToTerminal: Boolean(detail.returnToTerminal),
        returnTab: detail.returnTab || 'home',
        anchorRect: detail.anchorRect || null,
      });
    },
    { allTargets: true }
  );

  const debouncedMasterLoop = debounce(() => {
    if (!disposed) masterLoop();
  }, 250);
  store.add(() => debouncedMasterLoop.cancel());

  listenHostEvent(store, WUWA_EVENTS.WORLDBOOK_SYNCED, () => {
    if (!disposed) masterLoop();
  });

  const te = typeof tavern_events !== 'undefined' ? tavern_events : globalThis.tavern_events;
  if (te && te.CHAT_CHANGED) {
    listenTavernEvent(store, te.CHAT_CHANGED, async () => {
      if (disposed || runtimeState.disposed) return;
      clearChatTransientCaches();
      await loadTempJumpBlue();
      if (disposed || runtimeState.disposed) return;
      dispatchHostEvent(TEMP_SUMMARIES_CHANGED_EVENT, getTempJumpSummaryState());
      masterLoop();
    });
  }

  if (te) {
    for (const evtKey of [
      'MESSAGE_RECEIVED',
      'MESSAGE_SENT',
      'MESSAGE_SWIPED',
      'MESSAGE_UPDATED',
      'MESSAGE_DELETED',
    ]) {
      if (te[evtKey]) {
        listenTavernEvent(store, te[evtKey], debouncedMasterLoop);
      }
    }
  }

  const hostDoc = getHostDoc();
  if (hostDoc) {
    store.listen(hostDoc, 'input', (ev) => {
      if (disposed || runtimeState.disposed) return;
      const el = asElement(ev.target);
      if (el && el.id === 'send_textarea') {
        debouncedMasterLoop();
      }
    });
    store.listen(hostDoc, 'visibilitychange', () => {
      if (!disposed && hostDoc.hidden === false) {
        debouncedMasterLoop();
      }
    });
  }

  runtimeState.masterLoopTimer = store.setInterval(masterLoop, 6000);
  console.log('[WuWa v4.0.3-v2] 实时状态机(事件驱动+6s兜底)已启动');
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
