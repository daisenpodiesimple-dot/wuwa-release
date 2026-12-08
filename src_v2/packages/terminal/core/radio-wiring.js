/**
 * @file core/radio-wiring.js
 * @description 先约电台运行时胶水层：挂载宿主、串联音频引擎/曲库/AI自动配乐、事件监听与幂等 teardown
 */

import { getHostWin } from './host-env.js';
import { uiState, registerTerminalUiHooks } from './state.js';
import { cgState } from './cg-store.js';
import * as radioConfigApi from './radio-config.js';
import * as radioCatalogApi from './radio-catalog.js';
import * as radioLyricsApi from './radio-lyrics.js';
import * as radioUtils from './radio-utils.js';
import { createRadioAudioEngine } from './radio-audio-engine.js';
import { createRadioAutoBgm } from './radio-auto-bgm.js';

/**
 * 在终端启动阶段装配先约电台，并将完整销毁流程注册至 disposables
 */
export function mountRadioIntegration({
  panelEl,
  disposables,
  registerHostEvent,
  ui = {},
} = {}) {
  if (!panelEl || !disposables) {
    return { attachMvuListener: () => {}, onChatChanged: () => {}, teardown: () => {} };
  }

  let disposed = false;
  let booted = false;
  let wasPlaying = false;
  let floorCheckTimer = null;

  radioCatalogApi.initRadioCatalog().catch(() => {});

  const audioEngine = createRadioAudioEngine({
    initialVolume: radioConfigApi.getRadioConfig().volume,
  });

  const autoBgm = createRadioAutoBgm({
    audioEngine,
    fadeInMs: 1200,
    onTrackSelected: (_track, meta) => {
      radioHost.syncDiscoverPill(radioApp.getState());
      if (!meta?.manual) {
        try { radioApp.pulseAutoBgmFeedback?.(); } catch { /* ignore */ }
        radioHost.pulseDiscoverPill();
      }
    },
  });

  const radioHost = ui.createRadioHost({
    disposables,
    callbacks: {
      getCatalogSummary: () => {
        const st = radioCatalogApi.getCatalogState();
        return {
          albumCount: st.albums?.length || 0,
          trackCount: st.tracks?.length || 0,
        };
      },
      handleSettingsBack: () => Boolean(ui.closeRadioSettingsOverlay?.()),
      closeSettingsOverlay: () => Boolean(ui.closeRadioSettingsOverlay?.({ immediate: true })),
      onClockSync: () => ui.syncRadioSetHeaderStatus?.(),
    },
  });

  const mounted = radioHost.mount(panelEl);

  const radioApp = ui.createRadioApp({
    rootEl: mounted?.viewEl || null,
    islandRootEl: panelEl,
    core: {
      config: radioConfigApi,
      catalog: radioCatalogApi,
      lyrics: radioLyricsApi,
      audioEngine,
      utils: radioUtils,
    },
    hostBridge: {
      panelEl,
      getTheme: () => cgState.theme || 'light',
      getScale: () => (panelEl.offsetWidth ? panelEl.getBoundingClientRect().width / panelEl.offsetWidth : 1) || 1,
      onClosePanel: () => {
        radioHost.close('back', () => ui.executeCloseTerminal?.());
      },
      onOpenSettings: () => {
        ui.openRadioSettingsView?.({ from: 'radio' });
      },
      handleOverlayBack: () => Boolean(ui.closeRadioSettingsOverlay?.()),
      onClosed: (reason) => {
        radioHost.onHostClosed(reason);
      },
      onPlaybackChange: (st) => {
        radioHost.syncDiscoverPill(st);
      },
    },
  });

  radioApp.init();
  radioHost.attachApp(radioApp);
  booted = true;
  wasPlaying = Boolean(audioEngine.isPlaying);

  disposables.add(
    audioEngine.on('playstate', (playing, meta) => {
      if (!booted || disposed) return;
      const origin = meta?.origin || 'user';
      if (!playing && wasPlaying && origin === 'user' && audioEngine.getCurrentTrack()) {
        autoBgm.markUserManualAction({ reason: 'pause' });
      }
      wasPlaying = Boolean(playing);
    })
  );

  disposables.add(
    audioEngine.on('trackchange', (track, meta) => {
      if (!booted || disposed || !track) return;
      const origin = meta?.origin || 'user';
      if (origin === 'user') {
        autoBgm.markUserManualAction({ reason: 'track' });
      }
    })
  );

  registerTerminalUiHooks({
    openRadioSettingsView: (opts) => ui.openRadioSettingsView?.(opts),
    closeRadioSettingsOverlay: (opts) => ui.closeRadioSettingsOverlay?.(opts),
    openRadioView: (source) => radioHost.open(source),
    handleRadioBack: () => radioHost.handleBack(),
    closeRadioIfOpen: (mode, cb) => radioHost.close(mode, cb),
    syncRadioTheme: (theme) => radioHost.syncTheme(theme),
    syncRadioClock: () => radioHost.syncClock(),
    syncDiscoverRadioPill: () => radioHost.syncDiscoverPill(radioApp.getState()),
  });

  ui.bindRadioSettingsEvents?.({
    getAudioEngine: () => audioEngine,
    getAutoBgm: () => autoBgm,
    getRadioApp: () => radioApp,
    disposables,
  });

  function clearFloorTimer() {
    if (floorCheckTimer) {
      clearTimeout(floorCheckTimer);
      floorCheckTimer = null;
    }
  }

  function triggerAutoBgmCheck(delayMs = 0) {
    if (disposed || uiState.disposed) return;
    if (delayMs > 0) {
      clearFloorTimer();
      floorCheckTimer = setTimeout(() => {
        floorCheckTimer = null;
        if (!disposed && !uiState.disposed) {
          autoBgm.onFloorFinished().catch(() => {});
        }
      }, delayMs);
      return;
    }
    clearFloorTimer();
    autoBgm.onFloorFinished().catch(() => {});
  }

  if (typeof registerHostEvent === 'function') {
    const hw = getHostWin();
    const te = hw?.tavern_events || globalThis.tavern_events;
    const ie = hw?.iframe_events || globalThis.iframe_events;
    const genEndedEvent = te?.GENERATION_ENDED || 'generation_ended';
    registerHostEvent(genEndedEvent, () => triggerAutoBgmCheck(120), disposables);
    if (ie?.GENERATION_ENDED && ie.GENERATION_ENDED !== genEndedEvent) {
      registerHostEvent(ie.GENERATION_ENDED, () => triggerAutoBgmCheck(120), disposables);
    }
  }

  let mvuBound = false;
  function attachMvuListener(mvu) {
    if (mvuBound || disposed || !mvu?.events?.VARIABLE_UPDATE_ENDED || typeof registerHostEvent !== 'function') {
      return;
    }
    mvuBound = true;
    registerHostEvent(mvu.events.VARIABLE_UPDATE_ENDED, () => triggerAutoBgmCheck(0), disposables);
  }

  function onChatChanged() {
    if (disposed) return;
    clearFloorTimer();
    ui.closeRadioSettingsOverlay?.({ immediate: true });
    autoBgm.resetChatSession({ reload: true });
    radioHost.syncClock();
    radioHost.syncDiscoverPill(radioApp.getState());
  }

  function teardown() {
    if (disposed) return;
    disposed = true;
    clearFloorTimer();
    try { ui.closeRadioSettingsOverlay?.({ immediate: true }); } catch { /* ignore */ }
    try { autoBgm.destroy(); } catch { /* ignore */ }
    try { radioApp.destroy(); } catch { /* ignore */ }
    try { radioHost.unmount(); } catch { /* ignore */ }
  }

  disposables.add(teardown);

  return {
    attachMvuListener,
    onChatChanged,
    teardown,
    getAudioEngine: () => audioEngine,
    getAutoBgm: () => autoBgm,
    getRadioApp: () => radioApp,
    getRadioHost: () => radioHost,
  };
}
