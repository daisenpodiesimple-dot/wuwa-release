/**
 * @file radio-controller.js
 * @description 先约电台根控制器（导出 createRadioApp，接入唯一 .fx-header / shell-router、kit/toast、安全快捷键与同步收起）
 */

import { getHostDoc, getHostWin } from '../core/host-env.js';
import { uiState } from '../core/state.js';
import { DisposableStore } from '../../../shared/utils/dom.js';
import * as defaultConfigApi from '../core/radio-config.js';
import * as defaultCatalogApi from '../core/radio-catalog.js';
import * as defaultLyricsApi from '../core/radio-lyrics.js';
import { createRadioAudioEngine } from '../core/radio-audio-engine.js';
import * as defaultUtilsApi from '../core/radio-utils.js';
import { navigateTo, goBack as routerGoBack, getCurrentRoute, getRouteDef } from './shell/shell-router.js';
import { syncPcUnifiedRightActions } from './shell/pc-shell-wiring.js';
import { createRadioIslandUI, createRadioUiKit } from './radio-island-ui.js';
import { bindHorizontalDragScroll } from './radio-gestures.js';
import { createNowPlayingMorph } from './radio-now-playing-morph.js';
import { createNowPlayingLyrics } from './radio-now-playing-lyrics.js';
import { createRadioLibraryUI } from './radio-library-ui.js';
import { createRadioNowPlayingUI } from './radio-now-playing-ui.js';
import {
  applyTrackAccent, buildRadioStateSnapshot, detectRadioPanelVisible, resetRadioViewInline, applyRadioOpenMotion,
  getRadioHeaderActions, resolveRadioShowBack, syncRadioShellHeader, startRadioCloseExitAnimation,
  bindRadioAudioEvents, bindRadioKeyboardShortcuts, subscribeRadioRuntimeStores,
} from './radio-controller-helpers.js';

export function createRadioApp({ rootEl, islandRootEl, hostBridge = {}, core = {} } = {}) {
  const doc = getHostDoc() || rootEl?.ownerDocument;
  const hw = getHostWin() || doc?.defaultView || globalThis;
  const configApi = core.config || defaultConfigApi;
  const catalogApi = core.catalog || defaultCatalogApi;
  const lyricsApi = core.lyrics || defaultLyricsApi;
  const utils = core.utils || defaultUtilsApi;
  const audio = core.audioEngine || core.audio || createRadioAudioEngine({ initialVolume: configApi.getRadioConfig().volume });

  const viewEl = rootEl?.id === 'fx-view-radio' ? rootEl : (rootEl?.querySelector?.('#fx-view-radio') || rootEl);
  const appEl = viewEl?.querySelector?.('#appleMusicApp') || viewEl;
  const sheetEl = viewEl?.querySelector?.('#nowPlayingSheet') || null;
  const hostPanelEl = hostBridge.panelEl || viewEl?.closest?.('#fx-main-panel') || viewEl?.parentElement || null;

  const store = new DisposableStore();
  const stateListeners = new Set();
  const uiKit = createRadioUiKit();

  let [lyricsMgr, islandUI, morph, lyricsUI, libraryUI, nowPlayingUI] = [null, null, null, null, null, null];
  let [initialized, appOpen, panelVisible, entryOrigin] = [false, false, detectRadioPanelVisible(hostPanelEl, hw), 'app'];
  let theme = hostBridge.getTheme?.() || hostPanelEl?.getAttribute('data-theme') || 'light';
  let [activeLyric, currentHeaderTitle, lastRecordedRecentId, pendingRouterOpen] = [null, '先约电台', '', null];
  let [exitCleanup, launchTimer] = [null, null];

  const getScale = () => Number(hostBridge.getScale?.()) || (hostPanelEl?.offsetWidth
    ? hostPanelEl.getBoundingClientRect().width / hostPanelEl.offsetWidth : 1) || 1;
  const paintAccent = (track) => applyTrackAccent(track, { hostPanelEl, viewEl, islandRootEl, utils });
  const getState = () => buildRadioStateSnapshot({ audio, catalogApi, configApi, libraryUI, nowPlayingUI, islandUI, appOpen, theme, activeLyric });

  function emitState() {
    const snap = getState();
    hostBridge.onPlaybackChange?.(snap);
    stateListeners.forEach((fn) => { try { fn(snap); } catch { /* ignore */ } });
  }

  function openSearchFromHeader() {
    if (!appOpen || !libraryUI) return;
    libraryUI.switchTab('search');
    libraryUI.focusSearchInput?.();
    syncHeader();
  }

  function getHeaderMeta() {
    const isSearchActive = libraryUI?.getActiveTab?.() === 'search' && !libraryUI?.isDetailOpen?.();
    return {
      title: currentHeaderTitle || '先约电台',
      actions: getRadioHeaderActions({ isSearchActive, onSearch: openSearchFromHeader, onSettings: () => hostBridge.onOpenSettings?.() }),
    };
  }

  function syncHeader(animateTitle = false) {
    if (!appOpen || uiState.activeOverlayView) return;
    const inDetail = Boolean(libraryUI?.isDetailOpen?.());
    const isSearchActive = libraryUI?.getActiveTab?.() === 'search' && !inDetail;
    syncRadioShellHeader({
      title: currentHeaderTitle,
      animateTitle,
      isSearchActive,
      showBack: resolveRadioShowBack(hostPanelEl, inDetail),
      onSearch: openSearchFromHeader,
      onSettings: () => hostBridge.onOpenSettings?.(),
    });
    if (!inDetail && hostPanelEl?.classList?.contains?.('fx-pc-classic')) hostPanelEl.classList.remove('fx-has-deep-stack');
    syncPcUnifiedRightActions(hostPanelEl);
  }

  function setPanelVisible(visible) {
    panelVisible = Boolean(visible);
    islandUI?.setPanelVisible?.(panelVisible);
    nowPlayingUI?.setPanelVisible?.(panelVisible);
    lyricsUI?.setPanelVisible?.(panelVisible);
    if (!panelVisible) return;
    if (nowPlayingUI?.isOpen?.()) nowPlayingUI.syncProgressNow?.();
    if (islandUI?.getState?.() === 'expanded' || nowPlayingUI?.isOpen?.()) lyricsUI?.updateByTime?.(audio.audio?.currentTime || 0, true);
  }

  function setTheme(nextTheme) {
    theme = nextTheme === 'dark' ? 'dark' : 'light';
    if (viewEl) viewEl.setAttribute('data-theme', theme);
    emitState();
  }

  function clearMotionTimers() {
    if (launchTimer) { clearTimeout(launchTimer); launchTimer = null; }
    if (exitCleanup) { exitCleanup(); exitCleanup = null; }
  }

  function open(optsOrSource = 'discover', openNP = false, npMode = 'cover') {
    if (!initialized) init();
    const parsed = typeof optsOrSource === 'object' && optsOrSource !== null
      ? optsOrSource
      : { source: optsOrSource, openNP, mode: npMode };

    if (!pendingRouterOpen && hostPanelEl && getRouteDef('radio:main') && getCurrentRoute()?.routeId !== 'radio:main') {
      pendingRouterOpen = parsed;
      navigateTo('radio:main', { source: parsed.source || 'discover', ...(parsed.root ? { root: true } : {}) });
      return;
    }
    const o = pendingRouterOpen
      ? { ...parsed, ...pendingRouterOpen, fromRouter: Boolean(parsed.fromRouter || pendingRouterOpen.fromRouter) }
      : parsed;
    pendingRouterOpen = null;
    const source = o.source || 'discover';
    const isBackFromOverlay = o.reason === 'back';
    if (!panelVisible && detectRadioPanelVisible(hostPanelEl, hw)) setPanelVisible(true);
    if (!isBackFromOverlay) entryOrigin = source === 'island' && o.openNP ? 'island' : 'app';
    clearMotionTimers();

    appOpen = true;
    if (!audio.getCurrentTrack()) {
      const cat = catalogApi.getCatalogState();
      if (cat.tracks.length) audio.setQueue(cat.albums[0]?.tracks?.length ? cat.albums[0].tracks : cat.tracks, 0, false);
    }
    const nextTheme = hostBridge.getTheme?.() || hostPanelEl?.getAttribute('data-theme') || theme;
    if (nextTheme !== theme) setTheme(nextTheme);
    else if (viewEl) viewEl.setAttribute('data-theme', theme);
    islandUI?.setAppOpen(true);

    applyRadioOpenMotion({
      viewEl, appEl, hostPanelEl, source, openNP: Boolean(o.openNP), isBackFromOverlay, isNpOpen: Boolean(nowPlayingUI?.isOpen()), skipOpenMotion: Boolean(o.skipOpenMotion),
      scheduleClear: (cls) => { launchTimer = setTimeout(() => { launchTimer = null; appEl?.classList.remove(cls); }, 340); },
    });

    if (o.tab) libraryUI?.switchTab?.(o.tab);
    if (o.openNP) {
      nowPlayingUI?.open(o.mode || 'cover', { animate: !isBackFromOverlay, fromIsland: source === 'island' && !isBackFromOverlay, preserveControls: true });
    } else if (!nowPlayingUI?.isOpen()) {
      viewEl?.classList.remove('fx-radio-np-open');
    }

    if (!o.fromRouter || (o.skipOpenMotion && libraryUI?.isDetailOpen?.())) syncHeader(false);
    emitState();
  }

  function finishClosedDom(viaBack) {
    entryOrigin = 'app';
    nowPlayingUI?.close?.({ animate: false });
    appEl?.classList.remove('is-open', 'exiting-to-island', 'launch-from-icon', 'launch-from-island', 'return-from-overlay', 'np-open', 'np-dragging');
    viewEl?.classList.remove('active', 'is-exiting', 'is-swiping-back', 'fx-radio-exit-back', 'fx-radio-np-open', 'fx-radio-detail-open', 'fx-radio-scrolled');
    resetRadioViewInline(viewEl);
    emitState();
    hostBridge.onClosed?.(viaBack ? 'back' : 'minimize');
  }

  function close(o = {}) {
    const isActiveDom = Boolean(viewEl?.classList.contains('active') || viewEl?.classList.contains('is-exiting') || nowPlayingUI?.isOpen());
    if (!appOpen && !isActiveDom) return;
    clearMotionTimers();
    appOpen = false;
    const viaBack = Boolean(o.viaBack);
    const immediate = Boolean(o.immediate);
    const fromSwipe = !immediate && Boolean(viewEl?.dataset?.swipeExit === '1');
    if (viewEl) delete viewEl.dataset.swipeExit;

    if (immediate) {
      entryOrigin = 'app';
      currentHeaderTitle = '先约电台';
      libraryUI?.closeDetail?.(true);
      nowPlayingUI?.close({ animate: false });
    } else if (nowPlayingUI?.isOpen()) {
      if (viaBack) nowPlayingUI.close({ animate: false });
      else morph?.clearDragState?.();
    }

    const islandEnabled = configApi.getRadioConfig().islandEnabled !== false;
    islandUI?.setAppOpen(false);
    if (islandEnabled && audio.getCurrentTrack() && (audio.isPlaying || islandUI?.getState?.() === 'compact')) {
      if (audio.isPlaying) islandUI?.markPlaybackActive();
      islandUI?.triggerAbsorb();
    }

    if (immediate) {
      finishClosedDom(viaBack);
      return;
    }

    exitCleanup = startRadioCloseExitAnimation({
      viewEl, appEl, hostPanelEl, viaBack, islandEnabled, hasCurrentTrack: Boolean(audio.getCurrentTrack()), fromSwipe, hw,
      onFinish: () => { exitCleanup = null; if (!appOpen) finishClosedDom(viaBack); },
    });
    emitState();
  }

  function handleBack({ fromHeaderBack = false } = {}) {
    if (uiState.activeOverlayView) return false;
    if (hostBridge.handleOverlayBack?.()) return true;
    if (!appOpen) {
      if (islandUI?.getState() === 'expanded') { islandUI.collapse(); return true; }
      return false;
    }
    if (nowPlayingUI?.isMoreOpen()) { nowPlayingUI.closeOverlays(); return true; }
    if (nowPlayingUI?.isQueueOpen()) { nowPlayingUI.setMode('cover'); return true; }
    if (nowPlayingUI?.isOpen()) { nowPlayingUI.close({ animate: true }); return true; }
    if (libraryUI?.isDetailOpen()) { libraryUI.closeDetail(); return true; }
    if (getRouteDef('radio:main') && getCurrentRoute()?.routeId === 'radio:main') {
      if (fromHeaderBack) return false;
      return Boolean(routerGoBack());
    }
    close({ viaBack: true });
    return true;
  }

  function playTrackById(id, o = {}) {
    if (!initialized) init();
    const { tracks, trackById, albumById } = catalogApi.getCatalogState();
    const track = trackById.get(id);
    if (!track) return false;
    const queue = Array.isArray(o.queue) && o.queue.length ? o.queue : (albumById.get(track.albumId)?.tracks || tracks);
    if (audio.getCurrentTrack()?.id === track.id && !o.forceReload) {
      if (!audio.isPlaying && o.autoplay !== false) audio.play();
    } else {
      audio.loadTrack(track, { autoplay: o.autoplay !== false, fadeInMs: Number(o.fadeInMs) || 0, fadeOutMs: o.fadeOutMs, queue });
    }
    if (o.openNP) {
      if (!appOpen) open('discover', true, o.npMode || 'cover');
      else nowPlayingUI?.open(o.npMode || 'cover', { animate: true });
    }
    return true;
  }

  function setVolume(v) {
    const next = audio.setVolume(v, { persist: true });
    nowPlayingUI?.updateVolumeUI(next);
    emitState();
    return next;
  }

  function syncActiveTrackUI(track, meta) {
    if (!track) return;
    paintAccent(track);
    const fav = Boolean(libraryUI?.isFavorite(track.id));
    if (audio.isPlaying && track.id && track.id !== lastRecordedRecentId) {
      lastRecordedRecentId = track.id;
      libraryUI?.recordRecent(track.id);
    }
    libraryUI?.refreshPlayingState();
    nowPlayingUI?.updateTrack(track, fav, meta);
    islandUI?.updateTrack(track, { favorited: fav, triggerEnter: audio.isPlaying, direction: meta?.direction });
    lyricsUI?.loadForTrack(track);
  }

  function syncPlayState() {
    const tr = audio.getCurrentTrack();
    if (audio.isPlaying && tr?.id && tr.id !== lastRecordedRecentId) {
      lastRecordedRecentId = tr.id;
      libraryUI?.recordRecent(tr.id);
    }
    libraryUI?.refreshPlayingState();
    nowPlayingUI?.updatePlayState(audio.isPlaying, audio.isLoading);
    islandUI?.updatePlayState(audio.isPlaying, audio.isLoading);
  }

  function init() {
    if (initialized) return;
    initialized = true;
    audio.init();
    if (!catalogApi.getCatalogState()?.tracks?.length) catalogApi.initRadioCatalog?.();
    lyricsMgr = lyricsApi.createLyricsManager({ resolveUrl: (p) => utils.resolveAssetUrl(p), getAltUrl: (u, p) => utils.getAlternateAssetUrl(u, p) });
    const toggleFavorite = (track) => {
      if (!track?.id || !libraryUI) return false;
      const added = libraryUI.toggleFavorite(track.id);
      if (audio.getCurrentTrack()?.id === track.id) { nowPlayingUI?.updateFavorite(added); islandUI?.updateFavorite(added); }
      return added;
    };

    const initCfg = configApi.getRadioConfig();
    islandUI = createRadioIslandUI({
      islandRootEl: islandRootEl || hostPanelEl || viewEl, hostPanelEl, audio, utils, uiKit,
      initialEnabled: initCfg.islandEnabled !== false,
      callbacks: {
        getScale, onOpenApp: (p) => open(p), onToggleFavorite: toggleFavorite,
        onStateChange: (nextState) => { if (nextState === 'expanded') lyricsUI?.updateByTime?.(audio.audio?.currentTime || 0, true); emitState(); },
      },
    });
    morph = createNowPlayingMorph({ appEl, sheetEl, getScale, isPlayingFn: () => audio.isPlaying });
    lyricsUI = createNowPlayingLyrics({
      sheetEl, scrollEl: appEl?.querySelector('#npLyricsScroll'), fullcoverPillEl: appEl?.querySelector('#npFullcoverLyricPill'), audio, lyricsMgr, islandUI,
      callbacks: {
        onWakeControls: () => nowPlayingUI?.wakeControls(),
        onHideControls: () => nowPlayingUI?.hideControls(),
        isControlsBusy: () => Boolean(nowPlayingUI?.isBusy?.()),
        onLyricsLoaded: (payload) => nowPlayingUI?.onLyricsLoaded?.(payload),
        onActiveLyricChange: (line) => { activeLyric = line ? { time: line.time, text: line.text, subText: line.subText || line.translation || '' } : null; },
      },
    });
    nowPlayingUI = createRadioNowPlayingUI({
      viewEl, appEl, sheetEl, audio, lyricsUI, morph, utils, uiKit, catalogApi,
      callbacks: {
        getScale, onToggleFavorite: toggleFavorite,
        onGoToAlbum: (id) => { entryOrigin = 'app'; libraryUI?.openAlbum(id); },
        onTagJump: (tag) => { entryOrigin = 'app'; libraryUI?.openTagSearch(tag); },
        onOpenSettings: () => hostBridge.onOpenSettings?.(),
        onBeforeClose: ({ animate }) => {
          if (entryOrigin !== 'island' || animate === false) return false;
          entryOrigin = 'app';
          if (getRouteDef('radio:main') && getCurrentRoute()?.routeId === 'radio:main') routerGoBack({ exitMode: 'minimize' });
          else close({ viaBack: false });
          return true;
        },
        onStateChange: emitState,
      },
    });
    nowPlayingUI?.setPanelVisible?.(panelVisible);
    lyricsUI?.setPanelVisible?.(panelVisible);
    islandUI?.setPanelVisible?.(panelVisible);
    libraryUI = createRadioLibraryUI({
      viewEl, appEl, audio, getCatalogState: catalogApi.getCatalogState, catalogApi, utils, uiKit,
      callbacks: {
        onOpenSettings: () => hostBridge.onOpenSettings?.(),
        onPlayTrackRequest: (tid, queue) => playTrackById(tid, { queue, autoplay: true }),
        onHeaderTitleChange: (title) => {
          currentHeaderTitle = title || '先约电台';
          if (appOpen && !uiState.activeOverlayView) syncHeader(true);
        },
        onTabChange: () => syncHeader(false),
        onScrollTop: (top) => viewEl?.classList.toggle('fx-radio-scrolled', top > 18),
        onFavoritesChange: (tid, added) => { if (audio.getCurrentTrack()?.id === tid) { nowPlayingUI?.updateFavorite(added); islandUI?.updateFavorite(added); } },
      },
    });

    const getDeps = () => ({ nowPlayingUI, islandUI, lyricsUI, libraryUI });
    subscribeRadioRuntimeStores({ store, catalogApi, configApi, audio, initCfg, getDeps, paintAccent, emitState });
    bindRadioAudioEvents({
      audio, store, getDeps, isPanelVisible: () => panelVisible, isSheetVisible: () => Boolean(appOpen && nowPlayingUI?.isOpen?.()),
      onSyncTrack: syncActiveTrackUI, onSyncPlay: syncPlayState, emitState,
    });
    bindRadioKeyboardShortcuts({ doc, store, audio, isOpenOrExpanded: () => appOpen || islandUI?.getState() === 'expanded', handleBack });
    bindHorizontalDragScroll({ rootEl: viewEl, store, hw, getScale });
    store.add(audio.on('prefetchnext', (nextTrack) => { if (nextTrack) lyricsMgr?.prefetchTrackLyrics(nextTrack); }));
    setTheme(theme);
    if (audio.getCurrentTrack()) syncActiveTrackUI(audio.getCurrentTrack());
    emitState();
  }

  function destroy() {
    if (!initialized) return;
    initialized = false;
    clearMotionTimers();
    stateListeners.clear();
    islandUI?.destroy();
    lyricsUI?.destroy();
    nowPlayingUI?.destroy();
    libraryUI?.destroy();
    audio.destroy();
    store.dispose();
  }

  return {
    init, destroy, open, close, handleBack, setTheme, setPanelVisible, getHeaderMeta, getState, playTrackById,
    isDetailOpen: () => Boolean(libraryUI?.isDetailOpen?.()),
    togglePlay: () => audio.togglePlay(), nextTrack: () => audio.next(), prevTrack: () => audio.prev(),
    setVolume, getAudioEngine: () => audio,
    pulseAutoBgmFeedback: () => { if (!appOpen) islandUI?.pulseAutoBgmFeedback?.(); },
    onStateChange: (fn) => {
      if (typeof fn !== 'function') return () => {};
      stateListeners.add(fn);
      return () => stateListeners.delete(fn);
    },
  };
}
