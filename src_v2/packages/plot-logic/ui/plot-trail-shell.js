/**
 * @file plot-trail-shell.js
 * @description 「漂泊行迹」全屏 Shadow DOM 主控制器（双缓冲背景、指令舱、聚光灯引导、心跳防重置与幂等销毁）
 */

import { WUWA_EVENTS, dispatchHostEvent } from '../../../shared/contracts/events.js';
import { DisposableStore } from '../../../shared/utils/dom.js';
import { GLOBAL_DARK_MODE_KEY, getCurrentDepth, getHostWin, loadGlobalSetting, readMvuMessage } from '../core/host-env.js';
import { getSkippedSummariesState } from '../core/jump-handoff.js';
import { subscribeRuntimeEvents } from '../core/runtime-flow.js';
import { renderMapStage, scrollTileToCenter } from './atlas-region-view.js';
import {
  disposeBgStage, resetBgStagePaths, resolveBgPathForState,
  scheduleBgTransition, syncBgAuxVars, syncBgStageForView,
} from './bg-stage-controller.js';
import { renderCompanionsView } from './companions-view.js';
import { applyDialogSwipeShield } from './interaction-utils.js';
import { disposeMediaLazySession } from './media-loader.js';
import { loadDisplayMode, loadTourSeen } from './progress-model.js';
import { disposeTourRuntime, prepareTourStep } from './spotlight-tour.js';
import { renderTourOrHelpOverlay, syncSpotlightLayout } from './tour-search-ui.js';
import {
  computeUiFingerprint, mountCombinedStyles, rebuildSnapshot, renderChrome,
  renderNoticeStrip, shouldSyncFocusCommand,
} from './trail-chrome.js';
import { bindShellDelegates, buildSkeletonDom } from './trail-delegates.js';
import {
  applyLocatePulse, locateCurrentFocus, patchActiveFolioJournal,
  renderActiveFolio, renderCompanionsResultsOnly, scrollMinimalToCurrent,
} from './trail-stage-ops.js';

const uiState = {
  shell: null, shadowRoot: null, rootDisposables: null, stageDisposables: null, folioDisposables: null,
  folioJournalDisposables: null, runtimeUnsub: null, view: 'atlas', page: 'map', regionId: 'jin', focusTarget: null,
  companionFilter: 'all', ledgerTab: '分歧', darkMode: true, displayMode: 'full', minimalRegionFilter: 'all',
  expandedVersions: new Set(), expandedBranchAnchors: new Set(), lastExpandedByRegion: new Map(),
  searchOpen: false, searchQuery: '', companionSearchQuery: '', searchActiveIndex: 0, tourOpen: false, tourStep: 0, helpOpen: false,
  dockMoreOpen: false, bgState: null, tourStackVersion: '', tourExpandedVersion: '', tourFeedback: '',
  tourAdvanceTimer: null, tourLayoutTimer: null, tourWatchers: null, tempWbState: null, lastJumpHandoff: null,
  brokenImageCount: 0, brokenBgPaths: new Set(), lastRenderedFingerprint: '', currentNoticeSig: '', dismissedNoticeSig: '',
  statData: null, rows: [], companionList: [], activeInfo: null, prevFocus: null, toastTimer: null, locatePulseTimer: null,
  handoffReturn: null,
};

function isReducedMotion() {
  try { return Boolean(getHostWin()?.matchMedia?.('(prefers-reduced-motion: reduce)').matches); } catch { return false; }
}

function announce(msg) {
  const toastEl = uiState.shadowRoot?.querySelector('.status-toast');
  if (!toastEl) return;
  if (uiState.toastTimer) clearTimeout(uiState.toastTimer);
  uiState.toastTimer = null;
  toastEl.textContent = String(msg || '');
  if (msg) uiState.toastTimer = setTimeout(() => { uiState.toastTimer = null; if (toastEl.isConnected) toastEl.textContent = ''; }, 3800);
}

function getActiveScroller(root) {
  if (!root) return null;
  if (uiState.view === 'companions') return root.querySelector('.companions-view');
  return root.querySelector('.rail') || root.querySelector('.minimal-stage');
}

function makeActionCtx() {
  return {
    announce,
    closePlotTrail,
    setLastJumpHandoff: (payload) => { uiState.lastJumpHandoff = payload || null; },
    onTempSummariesUpdated: (snap) => {
      uiState.tempWbState = snap || getSkippedSummariesState();
      if (!uiState.tempWbState?.active) uiState.lastJumpHandoff = null;
      if (!uiState.shell?.isConnected) return;
      renderChrome(uiState);
      uiState.lastRenderedFingerprint = computeUiFingerprint(uiState.statData);
    },
    onStateUpdated: (stat, commandObj) => {
      if (stat) uiState.statData = stat;
      if (!uiState.shell?.isConnected) return;
      const follow = shouldSyncFocusCommand(commandObj) && (uiState.page === 'chapter' || (Boolean(commandObj?.开启支线 || commandObj?.开启伴星) && uiState.view === 'companions'));
      if (follow) locateCurrentFocus(uiState, true, { isReducedMotion, renderActiveStageAndPage, announce });
      else renderActiveStageAndPage();
    },
    openCompanionsView: () => {
      if (!uiState.shell?.isConnected) return;
      uiState.page = 'map'; uiState.view = 'companions';
      renderActiveStageAndPage({ animateStage: true });
    },
    refreshFromStore: async () => {
      try { const mvu = await readMvuMessage(-1); if (mvu?.stat_data) uiState.statData = mvu.stat_data; } catch { /* ignore */ }
      if (uiState.shell?.isConnected) refreshPlotTrailUI(uiState.statData);
    },
  };
}

function renderActiveStageAndPage(renderOpts = {}) {
  const root = uiState.shadowRoot;
  if (!root || !uiState.shell?.isConnected) return;
  const hostWin = getHostWin();
  const {
    isHeartbeat = false, preserveScroll = null, scrollToVersion = '', justExpandedVersion = '',
    animateStage = false, scrollToKey = '', pulseKey = '', skipAutoCenter = false,
    forceCenterPicked = false, scrollToRegion = '', companionResultsOnly = false,
  } = renderOpts;
  if (companionResultsOnly && uiState.view === 'companions') { renderCompanionsResultsOnly(uiState); return; }

  uiState.brokenBgPaths.clear();
  const prevActiveId = uiState.activeInfo?.activeMainRow?.id || '';
  const { roverVariant, rows, activeInfo, companionList } = rebuildSnapshot(uiState);
  uiState.activeRoverVariant = roverVariant;
  const nextActiveId = activeInfo.activeMainRow?.id || '';
  const activeProgressed = Boolean(prevActiveId && nextActiveId && prevActiveId !== nextActiveId);
  if (isHeartbeat && activeProgressed && uiState.view === 'region' && activeInfo.activeMainRow?.regionId) {
    uiState.regionId = activeInfo.activeMainRow.regionId;
  }

  const depth = getCurrentDepth();
  const isStale = () => !uiState.shell?.isConnected || !uiState.shadowRoot;
  const handleBgError = (relPath) => {
    if (isStale() || !relPath) return;
    const prevSize = uiState.brokenBgPaths.size;
    uiState.brokenBgPaths.add(relPath);
    if (uiState.brokenBgPaths.size !== prevSize) renderNoticeStrip(uiState);
  };

  renderChrome(uiState);
  uiState.stageDisposables?.dispose();
  uiState.stageDisposables = new DisposableStore();

  const stageEl = root.querySelector('.stage');
  const compEl = root.querySelector('.companions-view');
  const shouldPlayEnter = Boolean(animateStage && !isHeartbeat && !isReducedMotion());
  void syncBgStageForView(root, uiState, { hostWin, isReducedMotion, isStale, onBgError: handleBgError });

  if (uiState.view === 'companions') {
    if (stageEl) { stageEl.hidden = true; stageEl.querySelector('.rail-slot')?.replaceChildren(); }
    if (compEl) compEl.hidden = false;
    renderCompanionsView({
      shadowRoot: root, companionList, activeCompanion: activeInfo.activeCompanion,
      isPostScript: activeInfo.isPostScript, roverVariant, filter: uiState.companionFilter,
      displayMode: uiState.displayMode, animateStage: shouldPlayEnter,
      currentMainVer: activeInfo.activeMainRow?.version || '', state: uiState.statData,
      searchQuery: uiState.companionSearchQuery, resultsOnly: false,
    });
    if (compEl && preserveScroll) compEl.scrollTop = preserveScroll.top || 0;
  } else {
    if (compEl) { compEl.hidden = true; compEl.replaceChildren(); }
    if (stageEl) stageEl.hidden = false;
    const focusKey = uiState.focusTarget?.kind === 'main'
      ? uiState.focusTarget.row?.id
      : uiState.focusTarget?.kind === 'companion' ? `side:${uiState.focusTarget.character}` : activeInfo.activeMainRow?.id;
    const handleRegionSync = (nextRegId) => {
      if (!nextRegId || uiState.regionId === nextRegId) return;
      uiState.regionId = nextRegId;
      renderChrome(uiState);
      if (uiState.displayMode !== 'minimal') {
        syncBgAuxVars(root, uiState, { isStale, onBgError: handleBgError });
        scheduleBgTransition(root, uiState, resolveBgPathForState(uiState), { hostWin, isReducedMotion, isStale, onBgError: handleBgError, debounceMs: 120 });
      }
    };
    renderMapStage({
      shadowRoot: root, hostWin, view: uiState.view, regionId: uiState.regionId, rows, companionList,
      activeMainRow: activeInfo.activeMainRow, bookmarkRowId: activeInfo.activeCompanion ? activeInfo.activeMainRow?.id : null,
      focusKey, roverVariant, displayMode: uiState.displayMode, expandedVersions: uiState.expandedVersions,
      expandedBranchAnchors: uiState.expandedBranchAnchors, lastExpandedByRegion: uiState.lastExpandedByRegion,
      minimalRegionFilter: uiState.minimalRegionFilter, scrollToRegion, statData: uiState.statData, activeInfo, depth,
      animateStage: shouldPlayEnter, justExpandedVersion, forceCenterPicked: Boolean(forceCenterPicked),
      skipAutoCenter: Boolean(skipAutoCenter || (isHeartbeat && !activeProgressed && !scrollToVersion && !scrollToKey && !scrollToRegion)),
      isReducedMotion, isStale, stageDisposables: uiState.stageDisposables, onBgError: handleBgError, onRegionScrollSync: handleRegionSync,
    });

    const scroller = root.querySelector('.rail') || root.querySelector('.minimal-stage');
    if (scroller && preserveScroll && typeof preserveScroll === 'object' && (!isHeartbeat || !activeProgressed)) {
      scroller.scrollLeft = preserveScroll.left || 0;
      scroller.scrollTop = preserveScroll.top || 0;
      if (typeof Event === 'function') scroller.dispatchEvent(new Event('scroll'));
    }
    if (scrollToVersion) {
      [...root.querySelectorAll('.version-group-expanded, .min-ver-card')].find((n) => n.dataset?.version === scrollToVersion)?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    }
    if (scrollToKey || pulseKey) {
      const key = scrollToKey || pulseKey;
      const rail = root.querySelector('.rail');
      const tile = rail?.querySelector(`.tile[data-key="${key}"]`) || rail?.querySelector('.tile.is-tracked') || rail?.querySelector('.tile.picked');
      if (tile && rail) scrollTileToCenter(rail, tile, isReducedMotion());
      if (tile && pulseKey) applyLocatePulse(uiState, root, tile, 1200);
    }
  }

  renderActiveFolio(uiState, { root, hostWin, depth, isStale, handleBgError, actionCtx: makeActionCtx(), announce, renderActiveStageAndPage });
  uiState.brokenImageCount = root.querySelectorAll('img[data-img-state="broken"]').length;
  uiState.lastRenderedFingerprint = computeUiFingerprint(uiState.statData);
  if (uiState.tourOpen) syncSpotlightLayout(root, uiState);
}

function resetSessionTransientState() {
  uiState.expandedVersions.clear(); uiState.expandedBranchAnchors.clear(); uiState.lastExpandedByRegion.clear(); uiState.brokenBgPaths.clear();
  Object.assign(uiState, {
    searchOpen: false, searchQuery: '', companionSearchQuery: '', searchActiveIndex: 0, tourOpen: false, tourStep: 0, tourStackVersion: '', tourExpandedVersion: '',
    tourFeedback: '', helpOpen: false, dockMoreOpen: false, tempWbState: null, brokenImageCount: 0,
    lastRenderedFingerprint: '', currentNoticeSig: '', dismissedNoticeSig: '',
  });
}

export async function openPlotTrail(options = {}) {
  const hostWin = getHostWin();
  const doc = hostWin?.document;
  if (!doc?.body) return;

  const darkVal = await loadGlobalSetting(GLOBAL_DARK_MODE_KEY);
  if (darkVal !== undefined) uiState.darkMode = darkVal === true;
  if (options?.theme === 'dark' || options?.theme === 'light') {
    uiState.darkMode = options.theme === 'dark';
  }
  try { const mvu = await readMvuMessage(-1); if (mvu?.stat_data) uiState.statData = mvu.stat_data; } catch { /* ignore */ }

  const nextHandoff = options?.returnToTerminal
    ? { returnTab: typeof options.returnTab === 'string' && options.returnTab ? options.returnTab : 'home' }
    : null;
  const requestedView = typeof options?.view === 'string' ? options.view.trim() : '';
  const targetView = requestedView || 'atlas';
  const navOps = { isReducedMotion, renderActiveStageAndPage, announce };
  if (uiState.shell?.isConnected) {
    if (nextHandoff) uiState.handoffReturn = nextHandoff;
    if (requestedView === 'current') locateCurrentFocus(uiState, true, navOps);
    else if (['atlas', 'region', 'companions'].includes(requestedView)) { uiState.page = 'map'; uiState.view = requestedView; renderActiveStageAndPage({ animateStage: true }); }
    uiState.shell.focus?.();
    return;
  }

  uiState.prevFocus = doc.activeElement;
  resetSessionTransientState();
  uiState.handoffReturn = nextHandoff;
  uiState.displayMode = loadDisplayMode();
  uiState.tempWbState = getSkippedSummariesState();
  if (!uiState.tempWbState?.active) uiState.lastJumpHandoff = null;

  const dialog = doc.createElement('dialog');
  dialog.className = 'wuwa-plot-trail-dialog';
  dialog.setAttribute('aria-label', '漂泊行迹');
  dialog.style.cssText = 'padding:0;border:0;background:transparent;max-width:none;max-height:none;width:100vw;height:100dvh;margin:0;overflow:hidden;box-sizing:border-box;';
  const animateEnter = !isReducedMotion() && typeof hostWin?.requestAnimationFrame === 'function';
  if (animateEnter) {
    dialog.style.opacity = '0';
    dialog.style.transform = 'scale(0.96) translateY(8px)';
    dialog.style.transition = 'opacity 240ms cubic-bezier(0.22, 1, 0.36, 1), transform 240ms cubic-bezier(0.22, 1, 0.36, 1)';
  }
  const store = new DisposableStore();
  applyDialogSwipeShield(dialog, store);

  const mountNode = doc.createElement('div');
  mountNode.dataset.theme = uiState.darkMode ? 'dark' : 'light';
  dialog.append(mountNode);
  const root = mountNode.attachShadow({ mode: 'open' });
  mountCombinedStyles(doc, root);
  root.append(buildSkeletonDom(doc, uiState.darkMode, uiState.displayMode));

  Object.assign(uiState, { shell: dialog, shadowRoot: root, rootDisposables: store });
  doc.body.append(dialog);
  dialog.showModal();
  if (animateEnter) {
    let raf2 = null;
    const raf1 = hostWin.requestAnimationFrame(() => {
      if (!dialog.isConnected) return;
      raf2 = hostWin.requestAnimationFrame(() => {
        if (!dialog.isConnected) return;
        dialog.style.opacity = '1';
        dialog.style.transform = 'none';
      });
    });
    store.add(() => {
      try { hostWin.cancelAnimationFrame?.(raf1); } catch { /* ignore */ }
      try { if (raf2 !== null) hostWin.cancelAnimationFrame?.(raf2); } catch { /* ignore */ }
    });
  }

  const actionCtx = makeActionCtx();
  bindShellDelegates(root, store, uiState, {
    actionCtx, announce, closePlotTrail, isReducedMotion, resetBgStagePaths, renderActiveStageAndPage,
    locateCurrentFocus: (openFolio) => locateCurrentFocus(uiState, openFolio, navOps),
    scrollMinimalToCurrent: () => scrollMinimalToCurrent(uiState, navOps),
    renderCompanionsResultsOnly: () => renderCompanionsResultsOnly(uiState),
    patchActiveFolioJournal: () => patchActiveFolioJournal(uiState, actionCtx, announce),
    renderChrome: () => renderChrome(uiState), renderNoticeStrip: () => renderNoticeStrip(uiState),
  });

  uiState.runtimeUnsub = subscribeRuntimeEvents((ev) => {
    if (!uiState.shell?.isConnected || ev?.kind === 'jump') return;
    if (ev?.type === 'chat-changed') {
      uiState.lastJumpHandoff = null;
      uiState.focusTarget = null;
      uiState.statData = ev.statData ?? null;
      uiState.lastRenderedFingerprint = '';
      disposeTourRuntime(uiState);
      resetSessionTransientState();
      return;
    }
    if (ev?.statData) uiState.statData = ev.statData;
    if (ev?.type === 'story-map-updated' || ev?.type === 'temp-summaries-changed') uiState.lastRenderedFingerprint = '';
    refreshPlotTrailUI(uiState.statData);
  });

  const { activeInfo } = rebuildSnapshot(uiState);
  uiState.regionId = activeInfo.activeMainRow?.regionId || 'jin';
  if (!loadTourSeen() && options?.skipTour !== true) {
    Object.assign(uiState, { tourOpen: true, tourStep: 0, displayMode: 'full', page: 'map', view: 'region' });
    renderActiveStageAndPage();
    prepareTourStep(root, uiState, 0, { isReducedMotion, renderActiveStageAndPage });
    renderChrome(uiState);
    renderTourOrHelpOverlay(root, uiState, { isReducedMotion, renderActiveStageAndPage });
  } else if (targetView === 'current') locateCurrentFocus(uiState, true, navOps);
  else if (targetView === 'companions') { uiState.view = 'companions'; uiState.page = 'map'; renderActiveStageAndPage(); }
  else { uiState.view = targetView === 'region' ? 'region' : 'atlas'; uiState.page = 'map'; renderActiveStageAndPage(); }
}

export function closePlotTrail(opts = {}) {
  const pendingHandoff = uiState.handoffReturn;
  uiState.handoffReturn = null;
  if (uiState.toastTimer) clearTimeout(uiState.toastTimer);
  if (uiState.locatePulseTimer) clearTimeout(uiState.locatePulseTimer);
  uiState.toastTimer = null; uiState.locatePulseTimer = null;
  disposeBgStage(uiState); disposeTourRuntime(uiState); disposeMediaLazySession();
  uiState.runtimeUnsub?.();
  uiState.folioJournalDisposables?.dispose(); uiState.folioDisposables?.dispose();
  uiState.stageDisposables?.dispose(); uiState.rootDisposables?.dispose();
  Object.assign(uiState, {
    runtimeUnsub: null, folioJournalDisposables: null, folioDisposables: null,
    stageDisposables: null, rootDisposables: null,
  });
  if (uiState.shell) { try { if (uiState.shell.open) uiState.shell.close(); } catch { /* ignore */ } uiState.shell.remove(); uiState.shell = null; }
  uiState.shadowRoot = null;
  resetSessionTransientState();
  if (opts?.restoreFocus !== false && uiState.prevFocus?.isConnected) uiState.prevFocus.focus?.({ preventScroll: true });
  uiState.prevFocus = null;
  if (pendingHandoff && opts?.suppressReturn !== true) {
    const payload = { from: 'plot', returnTab: pendingHandoff.returnTab };
    if (opts?.reason) payload.reason = opts.reason;
    dispatchHostEvent(
      WUWA_EVENTS.TERMINAL_RETURN,
      payload,
      { allTargets: true }
    );
  }
}

export async function togglePlotTrail() {
  if (isPlotTrailVisible()) closePlotTrail();
  else await openPlotTrail({ view: 'atlas' });
}

export function refreshPlotTrailUI(statData) {
  if (statData) uiState.statData = statData;
  if (!uiState.shell?.isConnected) return;
  const nextFp = computeUiFingerprint(uiState.statData);
  if (nextFp === uiState.lastRenderedFingerprint) return;
  const scroller = getActiveScroller(uiState.shadowRoot);
  const preserveScroll = scroller ? { left: scroller.scrollLeft || 0, top: scroller.scrollTop || 0 } : null;
  renderActiveStageAndPage({ isHeartbeat: true, preserveScroll, animateStage: false });
}

export function isPlotTrailVisible() { return Boolean(uiState.shell?.isConnected); }
export function destroyPlotTrail(opts = {}) {
  closePlotTrail({
    suppressReturn: opts?.suppressReturn === true,
    reason: opts?.reason || 'teardown',
    restoreFocus: false,
  });
}
