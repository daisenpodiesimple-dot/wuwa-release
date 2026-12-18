/**
 * @file core/radio-wiring.js
 * @description 先约电台运行时胶水层：后台音频/自动配乐与懒 UI 挂载分离、事件监听与幂等 teardown
 */

import { getHostWin } from './host-env.js';
import { uiState, uiHooks, registerTerminalUiHooks } from './state.js';
import { cgState } from './cg-store.js';
import * as radioConfigApi from './radio-config.js';
import * as radioCatalogApi from './radio-catalog.js';
import * as radioLyricsApi from './radio-lyrics.js';
import * as radioUtils from './radio-utils.js';
import { createRadioAudioEngine } from './radio-audio-engine.js';
import { createRadioAutoBgm } from './radio-auto-bgm.js';

/**
 * 在终端启动阶段装配先约电台，支持后台音频与 UI 按需懒挂载分离
 */
export function mountRadioIntegration({
  panelEl,
  disposables,
  registerHostEvent,
  lazyUi = false,
  ui = {},
} = {}) {
  if (!panelEl || !disposables) {
    return { attachMvuListener: () => {}, onChatChanged: () => {}, ensureUiMounted: () => {}, isUiMounted: () => false, teardown: () => {} };
  }

  let [disposed, booted, uiMounted, catalogInited, wasPlaying] = [false, false, false, false, false];
  let [floorCheckTimer, radioHost, radioApp, lastTrackId] = [null, null, null, ''];

  const ensureCatalogInit = () => {
    if (catalogInited || disposed) return;
    catalogInited = true;
    radioCatalogApi.initRadioCatalog().catch(() => {});
  };

  const audioEngine = createRadioAudioEngine({
    initialVolume: radioConfigApi.getRadioConfig().volume,
  });

  const autoBgm = createRadioAutoBgm({
    audioEngine,
    fadeInMs: 1200,
    onTrackSelected: (_track, meta) => {
      ensureUiMounted();
      if (!radioHost || !radioApp) return;
      radioHost.syncDiscoverPill(radioApp.getState());
      if (!meta?.manual) {
        try { radioApp.pulseAutoBgmFeedback?.(); } catch { /* ignore */ }
        radioHost.pulseDiscoverPill();
      }
    },
  });

  function ensureUiMounted() {
    if (uiMounted || disposed) return;
    uiMounted = true;
    ui.prepareRadioMount?.();
    ensureCatalogInit();
    radioHost = ui.createRadioHost({
      disposables,
      callbacks: {
        getCatalogSummary: () => {
          const st = radioCatalogApi.getCatalogCounts();
          return { albumCount: st.albumCount, trackCount: st.trackCount };
        },
        handleSettingsBack: () => Boolean(ui.closeRadioSettingsOverlay?.()),
        closeSettingsOverlay: () => Boolean(ui.closeRadioSettingsOverlay?.({ immediate: true })),
        onClockSync: () => ui.syncRadioSetHeaderStatus?.(),
      },
    });
    const mounted = radioHost.mount(panelEl);
    radioApp = ui.createRadioApp({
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
        onClosePanel: () => radioHost.close('back', () => ui.executeCloseTerminal?.()),
        onOpenSettings: () => ui.openRadioSettingsView?.({ from: 'radio' }),
        handleOverlayBack: () => Boolean(ui.closeRadioSettingsOverlay?.()),
        onClosed: (reason) => radioHost.onHostClosed(reason),
        onPlaybackChange: (st) => radioHost.syncDiscoverPill(st),
      },
    });
    radioApp.init();
    radioHost.attachApp(radioApp);
    ui.bindRadioSettingsEvents?.({
      getAudioEngine: () => audioEngine,
      getAutoBgm: () => autoBgm,
      getRadioApp: () => radioApp,
      disposables,
    });
    radioHost.syncTheme(cgState.theme || 'light');
    radioHost.syncDiscoverPill(radioApp.getState());
  }

  if (!lazyUi) ensureUiMounted();
  else if (radioConfigApi.getRadioConfig().autoBgmEnabled) ensureCatalogInit();

  booted = true;
  wasPlaying = Boolean(audioEngine.isPlaying);

  disposables.add(
    audioEngine.on('playstate', (playing, meta) => {
      if (!booted || disposed) return;
      if (playing && !uiMounted) ensureUiMounted();
      const origin = meta?.origin || 'user';
      if (!playing && wasPlaying && origin === 'user' && audioEngine.getCurrentTrack()) {
        autoBgm.markUserManualAction({ reason: 'pause' });
      }
      wasPlaying = Boolean(playing);
      uiHooks.updateHomeRecord?.();
    })
  );

  disposables.add(
    audioEngine.on('trackchange', (track, meta) => {
      if (!booted || disposed || !track) return;
      const prevTrackId = lastTrackId;
      lastTrackId = track.id || '';
      uiHooks.updateHomeRecord?.();
      if ((meta?.origin || 'user') === 'user') autoBgm.markUserManualAction({ reason: 'track' });
      const isSameSingleLoop = Boolean(meta?.fromEnded && prevTrackId && prevTrackId === track.id);
      if (meta?.autoPlay && !meta?.reloaded && !isSameSingleLoop && !uiHooks.isPanelVisible?.()) {
        uiHooks.showBallNotify?.({
          kind: 'radio',
          title: track.title || '先约电台',
          body: track.artist || '鸣潮先约电台',
          imageUrl: track.cover ? radioUtils.resolveAssetUrl(track.cover) : '',
          targetType: 'radio',
          durationMs: 5200,
        });
      }
    })
  );

  registerTerminalUiHooks({
    homePlayer: () => {
      if (disposed) return null;
      const track = audioEngine.getCurrentTrack();
      return {
        track, cover: track?.cover ? radioUtils.resolveAssetUrl(track.cover) : '',
        playing: audioEngine.isPlaying, elapsed: audioEngine.audio?.currentTime, duration: audioEngine.audio?.duration,
        volume: audioEngine.getVolume(),
        setVolume: (v, opts) => audioEngine.setVolume(v, opts),
        prev: () => audioEngine.prev(), toggle: () => audioEngine.togglePlay(), next: () => audioEngine.next(),
      };
    },
    getPlayingCover: () => {
      const track = !disposed && audioEngine.isPlaying && audioEngine.getCurrentTrack();
      return track?.cover ? radioUtils.resolveAssetUrl(track.cover) : '';
    },
    openRadioSettingsView: (opts) => { ensureUiMounted(); return ui.openRadioSettingsView?.(opts); },
    closeRadioSettingsOverlay: (opts) => ui.closeRadioSettingsOverlay?.(opts),
    openRadioView: (source) => { ensureUiMounted(); return radioHost?.open(source); },
    handleRadioBack: () => (radioHost ? radioHost.handleBack() : false),
    closeRadioIfOpen: (mode, cb) => {
      if (!radioHost) { if (typeof cb === 'function') cb(); return false; }
      return radioHost.close(mode, cb);
    },
    syncRadioTheme: (theme) => radioHost?.syncTheme(theme),
    syncRadioClock: () => radioHost?.syncClock(),
    syncDiscoverRadioPill: () => { if (radioHost && radioApp) radioHost.syncDiscoverPill(radioApp.getState()); },
  });

  function clearFloorTimer() {
    if (floorCheckTimer) { clearTimeout(floorCheckTimer); floorCheckTimer = null; }
  }

  function triggerAutoBgmCheck(delayMs = 0) {
    if (disposed || uiState.disposed) return;
    if (!radioConfigApi.getRadioConfig().autoBgmEnabled) return;
    ensureCatalogInit();
    if (delayMs > 0) {
      clearFloorTimer();
      floorCheckTimer = setTimeout(() => {
        floorCheckTimer = null;
        if (!disposed && !uiState.disposed) autoBgm.onFloorFinished().catch(() => {});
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
    if (mvuBound || disposed || !mvu?.events?.VARIABLE_UPDATE_ENDED || typeof registerHostEvent !== 'function') return;
    mvuBound = true;
    registerHostEvent(mvu.events.VARIABLE_UPDATE_ENDED, () => triggerAutoBgmCheck(0), disposables);
  }

  function onChatChanged() {
    if (disposed) return;
    clearFloorTimer();
    ui.closeRadioSettingsOverlay?.({ immediate: true });
    if (radioHost && radioApp) {
      radioHost.syncClock();
      radioHost.syncDiscoverPill(radioApp.getState());
    }
  }

  function teardown() {
    if (disposed) return;
    disposed = true;
    clearFloorTimer();
    try { ui.closeRadioSettingsOverlay?.({ immediate: true }); } catch { /* ignore */ }
    try { autoBgm.destroy(); } catch { /* ignore */ }
    try { radioApp?.destroy(); } catch { /* ignore */ }
    try { radioHost?.unmount(); } catch { /* ignore */ }
    if (!uiMounted) {
      try { audioEngine.destroy(); } catch { /* ignore */ }
    }
  }

  disposables.add(teardown);

  return {
    attachMvuListener,
    onChatChanged,
    teardown,
    ensureUiMounted,
    isUiMounted: () => uiMounted,
    getAudioEngine: () => audioEngine,
    getAutoBgm: () => autoBgm,
    getRadioApp: () => radioApp,
    getRadioHost: () => radioHost,
  };
}
