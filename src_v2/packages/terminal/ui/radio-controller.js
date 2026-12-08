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
import { createRadioIslandUI, createRadioUiKit } from './radio-island-ui.js';
import { bindHorizontalDragScroll } from './radio-gestures.js';
import { createNowPlayingMorph } from './radio-now-playing-morph.js';
import { createNowPlayingLyrics } from './radio-now-playing-lyrics.js';
import { createRadioLibraryUI } from './radio-library-ui.js';
import { createRadioNowPlayingUI } from './radio-now-playing-ui.js';
import {
  applyTrackAccent, buildRadioStateSnapshot, syncRadioShellHeader,
  startRadioCloseExitAnimation, bindRadioAudioEvents, bindRadioKeyboardShortcuts, subscribeRadioRuntimeStores,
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
  let initialized = false;
  let appOpen = false;
  let theme = hostBridge.getTheme?.() || hostPanelEl?.getAttribute('data-theme') || 'light';
  let activeLyric = null;
  let currentHeaderTitle = '先约电台';
  let lastRecordedRecentId = '';
  let pendingRouterOpen = null;
  let [exitTimer, launchTimer] = [null, null];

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

  function syncHeader(animateTitle = false) {
    if (!appOpen || uiState.activeOverlayView) return;
    const isSearchActive = libraryUI?.getActiveTab?.() === 'search' && !libraryUI?.isDetailOpen?.();
    syncRadioShellHeader({
      title: currentHeaderTitle,
      animateTitle,
      isSearchActive,
      onSearch: openSearchFromHeader,
      onSettings: () => hostBridge.onOpenSettings?.(),
    });
  }

  function setTheme(nextTheme) {
    theme = nextTheme === 'dark' ? 'dark' : 'light';
    if (viewEl) viewEl.setAttribute('data-theme', theme);
    emitState();
  }

  function clearMotionTimers() {
    if (launchTimer) { clearTimeout(launchTimer); launchTimer = null; }
    if (exitTimer) { clearTimeout(exitTimer); exitTimer = null; }
  }

  function open(optsOrSource = 'discover', openNP = false, npMode = 'cover') {
    if (!initialized) init();
    const parsed = typeof optsOrSource === 'object' && optsOrSource !== null
      ? optsOrSource
      : { source: optsOrSource, openNP, mode: npMode };

    if (!pendingRouterOpen && hostPanelEl && getRouteDef('radio:main') && getCurrentRoute()?.routeId !== 'radio:main') {
      pendingRouterOpen = parsed;
      navigateTo('radio:main', { source: parsed.source || 'discover' });
      return;
    }
    const o = pendingRouterOpen || parsed;
    pendingRouterOpen = null;
    const source = o.source || 'discover';
    clearMotionTimers();

    appOpen = true;
    setTheme(hostBridge.getTheme?.() || hostPanelEl?.getAttribute('data-theme') || theme);
    islandUI?.setAppOpen(true);

    viewEl?.classList.remove('is-exiting', 'fx-radio-exit-back', 'fx-anim-slide-in', 'fx-anim-slide-back', 'fx-anim-fade-up');
    if (viewEl) {
      delete viewEl.dataset.swipeExit;
      Object.assign(viewEl.style, { transition: '', transform: '', opacity: '' });
      viewEl.style.removeProperty('--fx-radio-top');
    }
    viewEl?.classList.add('active');
    appEl?.classList.remove('exiting-to-island', 'launch-from-icon', 'launch-from-island');
    appEl?.classList.add('is-open', source === 'island' ? 'launch-from-island' : 'launch-from-icon');
    launchTimer = setTimeout(() => { launchTimer = null; appEl?.classList.remove('launch-from-icon', 'launch-from-island'); }, 340);

    if (o.tab) libraryUI?.switchTab?.(o.tab);
    if (o.openNP) nowPlayingUI?.open(o.mode || 'cover', { animate: false, preserveControls: true });
    else if (!nowPlayingUI?.isOpen()) viewEl?.classList.remove('fx-radio-np-open');

    syncHeader(false);
    queueMicrotask(() => {
      if (!appOpen || uiState.activeOverlayView) return;
      viewEl?.classList.remove('fx-anim-slide-in', 'fx-anim-slide-back', 'fx-anim-fade-up');
      syncHeader(false);
    });
    emitState();
  }

  function finishClosedDom(viaBack) {
    appEl?.classList.remove('is-open', 'exiting-to-island', 'launch-from-icon', 'launch-from-island', 'np-open', 'np-dragging');
    viewEl?.classList.remove('active', 'is-exiting', 'fx-radio-exit-back', 'fx-radio-np-open', 'fx-radio-detail-open', 'fx-radio-scrolled');
    if (viewEl) {
      delete viewEl.dataset.swipeExit;
      Object.assign(viewEl.style, { transition: '', transform: '', opacity: '' });
      viewEl.style.removeProperty('--fx-radio-top');
    }
    emitState();
    hostBridge.onClosed?.(viaBack ? 'back' : 'minimize');
  }

  function close(o = {}) {
    const isActiveDom = Boolean(viewEl?.classList.contains('active') || viewEl?.classList.contains('is-exiting') || nowPlayingUI?.isOpen());
    if (!appOpen && !isActiveDom) return;
    clearMotionTimers();
    appOpen = false;
    const immediate = Boolean(o.immediate);
    const fromSwipe = !immediate && Boolean(viewEl?.dataset?.swipeExit === '1');
    if (viewEl) delete viewEl.dataset.swipeExit;

    if (immediate) {
      currentHeaderTitle = '先约电台';
      libraryUI?.closeDetail?.(true);
      nowPlayingUI?.close({ animate: false });
    } else if (nowPlayingUI?.isOpen()) {
      nowPlayingUI.close({ animate: false });
    }

    const islandEnabled = configApi.getRadioConfig().islandEnabled !== false;
    islandUI?.setAppOpen(false);
    if (islandEnabled && audio.getCurrentTrack() && (audio.isPlaying || islandUI?.getState?.() === 'compact')) {
      if (audio.isPlaying) islandUI?.markPlaybackActive();
      islandUI?.triggerAbsorb();
    }

    if (immediate) {
      finishClosedDom(Boolean(o.viaBack));
      return;
    }

    startRadioCloseExitAnimation({
      viewEl, appEl, hostPanelEl,
      viaBack: Boolean(o.viaBack), islandEnabled, hasCurrentTrack: Boolean(audio.getCurrentTrack()), fromSwipe,
    });

    exitTimer = setTimeout(() => {
      exitTimer = null;
      if (!appOpen) finishClosedDom(Boolean(o.viaBack));
    }, 260);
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

  function syncActiveTrackUI(track) {
    if (!track) return;
    paintAccent(track);
    const fav = Boolean(libraryUI?.isFavorite(track.id));
    if (audio.isPlaying && track.id && track.id !== lastRecordedRecentId) {
      lastRecordedRecentId = track.id;
      libraryUI?.recordRecent(track.id);
    }
    libraryUI?.refreshPlayingState();
    nowPlayingUI?.updateTrack(track, fav);
    islandUI?.updateTrack(track, { favorited: fav, triggerEnter: audio.isPlaying });
    lyricsUI?.loadForTrack(track);
    const next = audio.getNextTrack();
    if (next) lyricsMgr?.prefetchTrackLyrics(next);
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
      callbacks: { getScale, onOpenApp: (p) => open(p), onToggleFavorite: toggleFavorite, onStateChange: emitState },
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
        onGoToAlbum: (id) => libraryUI?.openAlbum(id),
        onTagJump: (tag) => libraryUI?.openTagSearch(tag),
        onOpenSettings: () => hostBridge.onOpenSettings?.(),
        onStateChange: emitState,
      },
    });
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
    bindRadioAudioEvents({ audio, store, getDeps, onSyncTrack: syncActiveTrackUI, onSyncPlay: syncPlayState, emitState });
    bindRadioKeyboardShortcuts({ doc, store, audio, isOpenOrExpanded: () => appOpen || islandUI?.getState() === 'expanded', handleBack });
    bindHorizontalDragScroll({ rootEl: viewEl, store, hw, getScale });
    setTheme(theme);
    const cat = catalogApi.getCatalogState();
    if (!audio.getCurrentTrack() && cat.tracks.length) audio.setQueue(cat.albums[0]?.tracks?.length ? cat.albums[0].tracks : cat.tracks, 0, false);
    else if (audio.getCurrentTrack()) syncActiveTrackUI(audio.getCurrentTrack());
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
    init, destroy, open, close, handleBack, setTheme, getState, playTrackById,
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
