/**
 * @file ui/radio-controller-helpers.js
 * @description 先约电台根控制器辅助：唯一顶栏状态同步、主题色计算与状态快照构造
 */

import { canHandlePanelKeyboard } from '../../../shared/utils/panel-keyboard.js';
import { uiState } from '../core/state.js';
import { showToast } from './kit/toast.js';
import { hasAnyOpenOverlay } from './kit/overlay.js';
import { getDefaultOverlayStack, ownsTerminalKey } from './kit/overlay-stack.js';
import { ALL_CTX_HDR_BTNS_SEL } from './kit/view-routes.js';
import { setHeaderState } from './shell/shell-header.js';
import { resolveViewShowBack } from './shell/nav-topology.js';
import { isPanelMorphing } from './shell/pc-window-morph.js';

const SEARCH_ICON_SVG =
  '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.8-3.8"/></svg>';

const SETTINGS_ICON_SVG =
  '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<circle cx="12" cy="12" r="3"/>' +
  '<path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.77 1.02 1.41 1.09H21a2 2 0 1 1 0 4h-.09c-.66.06-1.21.48-1.51 1.09z"/></svg>';

export function getRadioHeaderActions({ isSearchActive = false, onSearch, onSettings } = {}) {
  return [
    {
      id: 'fx-radio-search-btn',
      className: isSearchActive ? 'is-active' : '',
      title: '搜索曲库',
      ariaLabel: '搜索曲库',
      iconHtml: SEARCH_ICON_SVG,
      handler: onSearch,
    },
    {
      id: 'fxRadioSettingsBtn',
      title: '电台设置',
      ariaLabel: '电台设置',
      iconHtml: SETTINGS_ICON_SVG,
      handler: onSettings,
    },
  ];
}

export function detectRadioPanelVisible(hostPanelEl, hw) {
  if (!hostPanelEl) return true;
  if (hostPanelEl.style?.display === 'none' || hostPanelEl.classList?.contains('fx-anim-down')) return false;
  if (hostPanelEl.style?.display) return true;
  try { const cs = hw?.getComputedStyle?.(hostPanelEl); if (cs && cs.display === 'none') return false; } catch { /* ignore */ }
  return true;
}

export function resetRadioViewInline(viewEl) {
  if (!viewEl) return;
  delete viewEl.dataset.swipeExit;
  Object.assign(viewEl.style, { transition: '', transform: '', opacity: '' });
  viewEl.style.removeProperty('--fx-radio-top');
}

export function applyRadioOpenMotion({ viewEl, appEl, hostPanelEl, source, openNP, isBackFromOverlay, isNpOpen, skipOpenMotion = false, scheduleClear }) {
  viewEl?.classList.remove('is-exiting', 'is-swiping-back', 'fx-radio-exit-back', 'fx-anim-slide-in', 'fx-anim-slide-back', 'fx-anim-fade-up');
  resetRadioViewInline(viewEl);
  viewEl?.classList.add('active');
  appEl?.classList.remove('exiting-to-island', 'launch-from-icon', 'launch-from-island', 'return-from-overlay');
  appEl?.classList.add('is-open');
  if (skipOpenMotion) return;
  const isPcExpandingFromHome = Boolean(
    hostPanelEl?.classList?.contains?.('fx-desktop') &&
    !hostPanelEl?.hasAttribute?.('data-pc-companion') &&
    (hostPanelEl?.classList?.contains?.('fx-phone-home') || isPanelMorphing(hostPanelEl))
  );
  if (isBackFromOverlay) {
    if (!isNpOpen) {
      appEl?.classList.add('return-from-overlay');
      scheduleClear('return-from-overlay');
    }
  } else if (!(openNP && source === 'island') && !(isPcExpandingFromHome && source !== 'island')) {
    const cls = source === 'island' ? 'launch-from-island' : 'launch-from-icon';
    appEl?.classList.add(cls);
    scheduleClear(cls);
  }
}

export function isTypingTarget(el) {
  if (!el || el.nodeType !== 1) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(el.isContentEditable) || Boolean(el.closest?.('[contenteditable]'));
}

export function applyTrackAccent(track, { hostPanelEl, viewEl, islandRootEl, utils }) {
  const rgb = (Array.isArray(track?.accent) && track.accent.length >= 3)
    ? track.accent.slice(0, 3)
    : (track?.albumId ? utils.getAlbumAccent(track.albumId) : [250, 45, 72]);
  const hex = `#${rgb.map((n) => n.toString(16).padStart(2, '0')).join('')}`;
  const targets = hostPanelEl ? [hostPanelEl] : [viewEl, islandRootEl].filter(Boolean);
  targets.forEach((el) => {
    el.style.setProperty('--album-accent', hex);
    el.style.setProperty('--album-accent-rgb', rgb.join(', '));
  });
}

export function buildRadioStateSnapshot({ audio, catalogApi, configApi, libraryUI, nowPlayingUI, islandUI, appOpen, theme, activeLyric }) {
  const cat = catalogApi.getCatalogState();
  const cfg = configApi.getRadioConfig();
  return {
    track: audio.getCurrentTrack(),
    isPlaying: audio.isPlaying,
    isLoading: audio.isLoading,
    currentTime: audio.audio?.currentTime || 0,
    duration: audio.audio?.duration || 0,
    bufferedRatio: audio.bufferedRatio,
    volume: audio.getVolume(),
    appOpen,
    nowPlayingOpen: Boolean(nowPlayingUI?.isOpen()),
    npMode: nowPlayingUI?.getMode() || 'cover',
    activeTab: libraryUI?.getActiveTab() || 'home',
    theme,
    activeLyric,
    islandState: islandUI?.getState() || 'idle',
    catalogTrackCount: cat.tracks.length,
    catalogAlbumCount: cat.albums.length,
    mediaSource: cfg.mediaSource,
    assetBaseUrl: configApi.getEffectiveRadioBaseUrl(cfg),
  };
}

export function resolveRadioShowBack(hostPanelEl, inDetail = false) {
  return resolveViewShowBack('radio:main', { panel: hostPanelEl, radioInDetail: Boolean(inDetail) });
}

export function syncRadioShellHeader({ title = '先约电台', animateTitle = false, isSearchActive = false, showBack, onSearch, onSettings } = {}) {
  if (uiState.activeOverlayView) return;
  setHeaderState({
    title: title || '先约电台',
    subtitle: '',
    animateTitle: Boolean(animateTitle),
    allBtnSelector: ALL_CTX_HDR_BTNS_SEL,
    visibleSelectors: ['#fx-back-btn'],
    showBack: typeof showBack === 'boolean' ? showBack : undefined,
    actions: getRadioHeaderActions({ isSearchActive, onSearch, onSettings }),
  });
}

export function startRadioCloseExitAnimation({ viewEl, appEl, hostPanelEl, viaBack, islandEnabled, hasCurrentTrack, fromSwipe, hw, onFinish }) {
  const hdrHeight = hostPanelEl?.classList?.contains?.('fx-pc-unified-bar')
    ? hostPanelEl?.querySelector?.('#fx-pc-titlebar')?.offsetHeight
    : hostPanelEl?.querySelector?.('.fx-header')?.offsetHeight;
  const topPx = viewEl ? (viewEl.offsetTop || hdrHeight || 68) : 68;
  viewEl?.style?.setProperty('--fx-radio-top', `${topPx}px`);
  const useBackSlide = Boolean(viaBack) || !islandEnabled || !hasCurrentTrack;
  viewEl?.classList.remove('is-swiping-back');
  viewEl?.classList.add('is-exiting');
  appEl?.classList.remove('launch-from-icon', 'launch-from-island', 'return-from-overlay');

  if (fromSwipe && viewEl) {
    viewEl.classList.remove('fx-radio-exit-back');
    appEl?.classList.remove('exiting-to-island');
    void viewEl.offsetWidth;
    viewEl.style.transition = 'transform 0.24s cubic-bezier(0.16, 1, 0.3, 1)';
    viewEl.style.transform = 'translate3d(100%, 0, 0)';
  } else {
    viewEl?.classList.toggle('fx-radio-exit-back', useBackSlide);
    appEl?.classList.add('exiting-to-island');
  }

  let settled = false;
  let timer = null;
  const targetEl = fromSwipe ? viewEl : appEl;
  const evName = fromSwipe ? 'transitionend' : 'animationend';
  const cleanup = () => {
    if (timer) { clearTimeout(timer); timer = null; }
    targetEl?.removeEventListener?.(evName, onEnd);
  };
  const settle = () => {
    if (settled) return;
    settled = true;
    cleanup();
    onFinish?.();
  };
  const onEnd = (e) => {
    if (e.target !== targetEl) return;
    if (fromSwipe && e.propertyName && e.propertyName !== 'transform') return;
    settle();
  };
  const reduced = Boolean(hw?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
  if (!targetEl || reduced) {
    timer = setTimeout(settle, 0);
  } else {
    targetEl.addEventListener?.(evName, onEnd);
    timer = setTimeout(settle, 300);
  }
  return () => { settled = true; cleanup(); };
}

export function bindRadioAudioEvents({ audio, store, getDeps, isPanelVisible = () => true, isSheetVisible = () => true, onSyncTrack, onSyncPlay, emitState }) {
  [
    ['trackchange', (track, meta) => { onSyncTrack(track, meta); emitState(); }],
    ['playstate', () => {
      onSyncPlay();
      if (isPanelVisible()) {
        const { nowPlayingUI, islandUI, lyricsUI } = getDeps();
        const [cur, dur, sheetVis, islandExp] = [audio.audio?.currentTime || 0, audio.audio?.duration || 0, isSheetVisible(), islandUI?.getState?.() === 'expanded'];
        if (sheetVis) nowPlayingUI?.updateProgress(cur, dur);
        if (islandExp) islandUI?.updateProgress(cur, dur);
        if (sheetVis || islandExp) lyricsUI?.updateByTime(cur);
      }
      emitState();
    }],
    ['loading', onSyncPlay],
    ['timeupdate', ({ currentTime, duration }) => {
      if (!isPanelVisible()) return;
      const { nowPlayingUI, islandUI, lyricsUI } = getDeps();
      const sheetVis = isSheetVisible();
      const islandExp = islandUI?.getState?.() === 'expanded';
      if (sheetVis) nowPlayingUI?.updateProgress(currentTime, duration);
      if (islandExp) islandUI?.updateProgress(currentTime, duration);
      if (sheetVis || islandExp) lyricsUI?.updateByTime(currentTime);
    }],
    ['bufferupdate', ({ bufferedRatio }) => {
      if (!isPanelVisible()) return;
      const { nowPlayingUI, islandUI } = getDeps();
      if (isSheetVisible()) nowPlayingUI?.updateBuffer(bufferedRatio);
      if (islandUI?.getState?.() === 'expanded') islandUI?.updateBuffer(bufferedRatio);
    }],
    ['volumechange', ({ volume }) => { getDeps().nowPlayingUI?.updateVolumeUI(volume); emitState(); }],
    ['queuechange', () => getDeps().nowPlayingUI?.renderQueue()],
    ['modechange', () => getDeps().nowPlayingUI?.renderQueue()],
    ['loaderror', () => showToast('音频加载失败', { type: 'warning', duration: 3800, actionText: '重试', onAction: () => audio.retryCurrent() })],
  ].forEach(([ev, fn]) => store.add(audio.on(ev, fn)));
}

export function bindRadioKeyboardShortcuts({ doc, store, audio, isOpenOrExpanded, handleBack }) {
  store.listen(doc, 'keydown', (e) => {
    if (e.defaultPrevented || e.isComposing) return;
    const panelEl = doc?.getElementById?.('fx-main-panel');
    if (panelEl && (panelEl.classList?.contains?.('fx-suspended') || !canHandlePanelKeyboard(panelEl))) return;
    if (!ownsTerminalKey(e) || isTypingTarget(doc?.activeElement) || isTypingTarget(e.target)) return;
    if (uiState.activeOverlayView || hasAnyOpenOverlay() || getDefaultOverlayStack().size() > 0) return;
    if (!isOpenOrExpanded()) return;
    if (e.code === 'Space' || e.key === ' ') { e.preventDefault(); audio.togglePlay(); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation?.(); handleBack(); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); audio.prev(); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); audio.next(); }
  });
}

export function subscribeRadioRuntimeStores({ store, catalogApi, configApi, audio, initCfg, getDeps, paintAccent, emitState }) {
  let [lastMediaSource, lastR2BaseUrl] = [initCfg.mediaSource, initCfg.r2BaseUrl];
  store.add(catalogApi.subscribeRadioCatalog((snap) => {
    const { libraryUI, nowPlayingUI } = getDeps();
    libraryUI?.updateCatalog();
    const cur = audio.getCurrentTrack();
    const fresh = cur?.id ? snap?.trackById?.get?.(cur.id) : null;
    if (fresh) { paintAccent(fresh); nowPlayingUI?.refreshTrackTags?.(fresh); audio.syncMediaSession?.(); }
    emitState();
  }));
  store.add(configApi.subscribeRadioConfig((nextCfg) => {
    const { nowPlayingUI, islandUI, libraryUI } = getDeps();
    nowPlayingUI?.updateVolumeUI(nextCfg.volume);
    islandUI?.setEnabled?.(nextCfg.islandEnabled !== false);
    if (nextCfg.mediaSource !== lastMediaSource || nextCfg.r2BaseUrl !== lastR2BaseUrl) {
      [lastMediaSource, lastR2BaseUrl] = [nextCfg.mediaSource, nextCfg.r2BaseUrl];
      libraryUI?.refreshAll();
    }
  }));
}
