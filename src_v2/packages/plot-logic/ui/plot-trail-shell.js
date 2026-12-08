/**
 * @file plot-trail-shell.js
 * @description 「漂泊行迹」全屏 Shadow DOM 主控制器（双缓冲背景、指令舱、聚光灯引导、心跳防重置与幂等销毁）
 */

import { DisposableStore } from '../../../shared/utils/dom.js';
import { getRegionForVersion } from '../data/catalog.js';
import { getStoryMap } from '../data/story-db.js';
import { GLOBAL_DARK_MODE_KEY, getCurrentDepth, getHostWin, loadGlobalSetting, readMvuMessage } from '../core/host-env.js';
import { getSkippedSummariesState, subscribeTempSummariesChanged } from '../core/jump-handoff.js';
import { subscribeRuntimeEvents } from '../core/runtime-flow.js';
import { renderMapStage, scrollTileToCenter } from './atlas-region-view.js';
import {
  disposeBgStage, resetBgStagePaths, resolveBgPathForState,
  scheduleBgTransition, syncBgAuxVars, syncBgStageForView,
} from './bg-stage-controller.js';
import { renderCompanionsView } from './companions-view.js';
import { renderFolioView } from './folio-view.js';
import { applyDialogSwipeShield } from './interaction-utils.js';
import { disposeTourRuntime, prepareTourStep } from './spotlight-tour.js';
import { renderTourOrHelpOverlay, syncSpotlightLayout } from './tour-search-ui.js';
import { executePlotCommand, promptJumpToChapter } from './trail-actions.js';
import { COMBINED_CSS, computeUiFingerprint, rebuildSnapshot, renderChrome, renderNoticeStrip, shouldSyncFocusCommand } from './trail-chrome.js';
import { bindShellDelegates, buildSkeletonDom } from './trail-delegates.js';
import { loadDisplayMode, loadTourSeen } from './ui-helpers.js';

const uiState = {
  shell: null, shadowRoot: null, rootDisposables: null, stageDisposables: null, folioDisposables: null,
  runtimeUnsub: null, wbUnsub: null, view: 'atlas', page: 'map', regionId: 'jin', focusTarget: null,
  companionFilter: 'all', ledgerTab: '分歧', darkMode: true, displayMode: 'full', minimalRegionFilter: 'all',
  expandedVersions: new Set(), expandedBranchAnchors: new Set(), lastExpandedByRegion: new Map(),
  searchOpen: false, searchQuery: '', companionSearchQuery: '', searchActiveIndex: 0, tourOpen: false, tourStep: 0, helpOpen: false,
  dockMoreOpen: false, bgState: null, tourStackVersion: '', tourExpandedVersion: '', tourFeedback: '',
  tourAdvanceTimer: null, tourLayoutTimer: null, tourWatchers: null, tempWbState: null, lastJumpHandoff: null,
  brokenImageCount: 0, brokenBgPaths: new Set(), lastRenderedFingerprint: '', currentNoticeSig: '', dismissedNoticeSig: '',
  statData: null, rows: [], companionList: [], activeInfo: null, prevFocus: null, toastTimer: null, locatePulseTimer: null,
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

function applyLocatePulse(root, targetEl, durationMs = 1200) {
  if (!root || !targetEl) return;
  if (uiState.locatePulseTimer) clearTimeout(uiState.locatePulseTimer);
  root.querySelectorAll('.is-locate-pulse').forEach((n) => n.classList.remove('is-locate-pulse'));
  targetEl.classList.add('is-locate-pulse');
  uiState.locatePulseTimer = setTimeout(() => { uiState.locatePulseTimer = null; if (targetEl.isConnected) targetEl.classList.remove('is-locate-pulse'); }, durationMs);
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
      const follow = shouldSyncFocusCommand(commandObj) && (uiState.page === 'chapter' || (Boolean(commandObj?.开启伴星) && uiState.view === 'companions'));
      if (follow) locateCurrentFocus(true);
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

function renderActiveFolio(root, hostWin, depth, isStale, handleBgError) {
  const folioEl = root.querySelector('.detail.folio');
  if (!folioEl) return;
  uiState.folioDisposables?.dispose();
  uiState.folioDisposables = new DisposableStore();
  folioEl.hidden = uiState.page !== 'chapter' || !uiState.focusTarget;
  if (folioEl.hidden) { folioEl.replaceChildren(); delete folioEl.dataset.folioKey; return; }
  const actionCtx = makeActionCtx();
  renderFolioView({
    shadowRoot: root, hostWin, focusTarget: uiState.focusTarget, activeInfo: uiState.activeInfo,
    rows: uiState.rows, companionList: uiState.companionList, statData: uiState.statData, depth,
    ledgerTab: uiState.ledgerTab, brokenImageCount: (uiState.brokenImageCount || 0) + uiState.brokenBgPaths.size,
    roverVariant: uiState.activeRoverVariant, displayMode: uiState.displayMode, isStale, folioDisposables: uiState.folioDisposables,
    handlers: {
      onBgError: handleBgError,
      onSelectCompanionAct: (character, actIdx) => { uiState.focusTarget = { kind: 'companion', character, actIdx }; renderActiveStageAndPage(); },
      onJumpScene: (model, sceneLabel, nextSceneLabel) => promptJumpToChapter({
        shadowRoot: root, row: model?.row || null, model, sceneLabel, nextSceneLabel,
        defaultPS: false, activeInfo: uiState.activeInfo, storyMap: getStoryMap(), ctx: actionCtx,
      }),
      onSaveOffset: async (payload) => {
        if (payload?.invalid) { announce('请完整填写三项偏移内容，名称勿含斜杠或竖线。'); return; }
        await executePlotCommand({ 记录偏移: { title: payload.title, detail: payload.cause, forecast: payload.impact, addForeshadow: true } }, actionCtx);
      },
    },
  });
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
      searchQuery: uiState.companionSearchQuery, sideSearchQuery: uiState.companionSearchQuery,
      resultsOnly: Boolean(companionResultsOnly),
    });
    if (compEl && preserveScroll) compEl.scrollTop = preserveScroll.top || 0;
  } else {
    if (compEl) { compEl.hidden = true; compEl.replaceChildren(); }
    if (stageEl) stageEl.hidden = false;
    const focusKey = uiState.focusTarget?.kind === 'main'
      ? uiState.focusTarget.row?.id
      : uiState.focusTarget?.kind === 'companion'
        ? `side:${uiState.focusTarget.character}`
        : activeInfo.activeMainRow?.id;
    const handleRegionSync = (nextRegId) => {
      if (!nextRegId || uiState.regionId === nextRegId) return;
      uiState.regionId = nextRegId;
      renderChrome(uiState);
      syncBgAuxVars(root, uiState, { isStale });
      scheduleBgTransition(root, uiState, resolveBgPathForState(uiState), { hostWin, isReducedMotion, isStale, onBgError: handleBgError, debounceMs: 120 });
    };
    renderMapStage({
      shadowRoot: root, hostWin, view: uiState.view, regionId: uiState.regionId, rows, companionList,
      activeMainRow: activeInfo.activeMainRow, bookmarkRowId: activeInfo.activeCompanion ? activeInfo.activeMainRow?.id : null,
      focusKey, roverVariant, displayMode: uiState.displayMode, expandedVersions: uiState.expandedVersions,
      expandedBranchAnchors: uiState.expandedBranchAnchors, lastExpandedByRegion: uiState.lastExpandedByRegion,
      minimalRegionFilter: uiState.minimalRegionFilter, scrollToRegion, statData: uiState.statData, activeInfo, depth,
      animateStage: shouldPlayEnter, justExpandedVersion, forceCenterPicked: Boolean(forceCenterPicked),
      skipAutoCenter: Boolean(skipAutoCenter || (isHeartbeat && !activeProgressed && !scrollToVersion && !scrollToKey && !scrollToRegion)),
      isReducedMotion, isStale, stageDisposables: uiState.stageDisposables, onBgError: handleBgError,
      onRegionScrollSync: handleRegionSync, onRegionBgSync: handleRegionSync,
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
      if (tile && pulseKey) applyLocatePulse(root, tile, 1200);
    }
  }

  renderActiveFolio(root, hostWin, depth, isStale, handleBgError);
  uiState.brokenImageCount = root.querySelectorAll('img[data-img-state="broken"]').length;
  renderNoticeStrip(uiState);
  uiState.lastRenderedFingerprint = computeUiFingerprint(uiState.statData);
  if (uiState.tourOpen) syncSpotlightLayout(root, uiState);
}

function locateCurrentFocus(openFolio = false) {
  const { activeInfo, rows, companionList } = rebuildSnapshot(uiState);
  if (!openFolio && uiState.displayMode === 'minimal') { scrollMinimalToCurrent(); return; }

  if (openFolio) {
    if (activeInfo.activeCompanion) {
      const ch = activeInfo.activeCompanion.character;
      const comp = companionList.find((c) => c.character === ch);
      uiState.regionId = getRegionForVersion(comp?.sourceVer || '1.0')?.id || 'jin';
      uiState.view = 'companions';
      uiState.focusTarget = { kind: 'companion', character: ch, actIdx: Number(activeInfo.activeCompanion.stepIdx) || 0 };
      uiState.page = 'chapter';
    } else if (activeInfo.activeMainRow) {
      uiState.regionId = activeInfo.activeMainRow.regionId || 'jin';
      uiState.view = 'region';
      uiState.focusTarget = { kind: 'main', row: activeInfo.activeMainRow };
      uiState.page = 'chapter';
    } else {
      uiState.view = 'atlas'; uiState.page = 'map'; uiState.focusTarget = rows[0] ? { kind: 'main', row: rows[0] } : null;
    }
    renderActiveStageAndPage();
    return;
  }

  if (activeInfo.activeCompanion && uiState.view === 'companions') {
    uiState.page = 'map';
    renderActiveStageAndPage({ animateStage: false });
    const card = uiState.shadowRoot?.querySelector('.comp-card.is-running, .comp-active-banner');
    if (card) { card.scrollIntoView?.({ block: 'center', behavior: isReducedMotion() ? 'instant' : 'smooth' }); applyLocatePulse(uiState.shadowRoot, card, 1200); }
    return;
  }
  if (activeInfo.activeMainRow) {
    const row = activeInfo.activeMainRow;
    uiState.regionId = row.regionId || 'jin'; uiState.view = 'region'; uiState.page = 'map';
    if (!row.isOptional && row.version) uiState.expandedVersions.add(row.version);
    renderActiveStageAndPage({ scrollToKey: row.id, pulseKey: row.id, animateStage: false });
    return;
  }
  uiState.view = 'atlas'; uiState.page = 'map'; renderActiveStageAndPage({ animateStage: false });
}

function findMinimalActiveCard(root) {
  return (
    root?.querySelector('.minimal-stage [data-is-active="1"]') || root?.querySelector('.minimal-stage .min-ver-card.is-active') ||
    root?.querySelector('.minimal-stage .min-card.is-active') || root?.querySelector('.minimal-stage .min-ver-card.is-state-current') ||
    root?.querySelector('.minimal-stage .min-ver-card.is-state-postscript') || root?.querySelector('.minimal-stage .min-ver-card.is-state-bookmarked') || null
  );
}

function scrollMinimalToCurrent() {
  const root = uiState.shadowRoot;
  if (!root || !uiState.shell?.isConnected || uiState.displayMode !== 'minimal') return;
  if (uiState.view === 'companions' || uiState.page === 'chapter') {
    uiState.view = 'region'; uiState.page = 'map'; uiState.minimalRegionFilter = 'all';
    renderActiveStageAndPage();
  }
  let card = findMinimalActiveCard(root);
  if (!card && uiState.minimalRegionFilter !== 'all') { uiState.minimalRegionFilter = 'all'; renderActiveStageAndPage(); card = findMinimalActiveCard(root); }
  if (!card) { announce('未找到当前版本卡片。'); return; }
  card.scrollIntoView?.({ block: 'center', behavior: isReducedMotion() ? 'instant' : 'smooth' });
  applyLocatePulse(root, card, 1200);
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
  try { const mvu = await readMvuMessage(-1); if (mvu?.stat_data) uiState.statData = mvu.stat_data; } catch { /* ignore */ }

  const requestedView = typeof options?.view === 'string' ? options.view.trim() : '';
  const targetView = requestedView || 'atlas';
  if (uiState.shell?.isConnected) {
    if (requestedView === 'current') locateCurrentFocus(true);
    else if (['atlas', 'region', 'companions'].includes(requestedView)) { uiState.page = 'map'; uiState.view = requestedView; renderActiveStageAndPage({ animateStage: true }); }
    uiState.shell.focus?.();
    return;
  }

  uiState.prevFocus = doc.activeElement;
  resetSessionTransientState();
  uiState.displayMode = loadDisplayMode();
  uiState.tempWbState = getSkippedSummariesState();
  if (!uiState.tempWbState?.active) uiState.lastJumpHandoff = null;

  const dialog = doc.createElement('dialog');
  dialog.className = 'wuwa-plot-trail-dialog';
  dialog.setAttribute('aria-label', '漂泊行迹');
  dialog.style.cssText = 'padding:0;border:0;background:transparent;max-width:none;max-height:none;width:100vw;height:100dvh;margin:0;overflow:hidden;box-sizing:border-box;';
  const store = new DisposableStore();
  applyDialogSwipeShield(dialog, store);

  const mountNode = doc.createElement('div');
  mountNode.dataset.theme = uiState.darkMode ? 'dark' : 'light';
  dialog.append(mountNode);
  const root = mountNode.attachShadow({ mode: 'open' });
  const styleEl = doc.createElement('style');
  styleEl.textContent = COMBINED_CSS;
  root.append(styleEl, buildSkeletonDom(doc, uiState.darkMode, uiState.displayMode));

  Object.assign(uiState, { shell: dialog, shadowRoot: root, rootDisposables: store });
  doc.body.append(dialog);
  dialog.showModal();

  bindShellDelegates(root, store, uiState, {
    actionCtx: makeActionCtx(), announce, closePlotTrail, isReducedMotion, locateCurrentFocus,
    scrollMinimalToCurrent, resetBgStagePaths, renderActiveStageAndPage,
    renderChrome: () => renderChrome(uiState), renderNoticeStrip: () => renderNoticeStrip(uiState),
  });

  uiState.runtimeUnsub = subscribeRuntimeEvents((ev) => {
    if (!uiState.shell?.isConnected || ev?.kind === 'jump') return;
    if (ev?.statData) uiState.statData = ev.statData;
    if (ev?.type === 'story-map-updated') uiState.lastRenderedFingerprint = '';
    refreshPlotTrailUI(uiState.statData);
  });
  uiState.wbUnsub = subscribeTempSummariesChanged((snap) => {
    uiState.tempWbState = snap;
    if (!snap?.active) uiState.lastJumpHandoff = null;
    if (!uiState.shell?.isConnected) return;
    renderChrome(uiState);
    uiState.lastRenderedFingerprint = computeUiFingerprint(uiState.statData);
  });

  const { activeInfo } = rebuildSnapshot(uiState);
  uiState.regionId = activeInfo.activeMainRow?.regionId || 'jin';
  if (!loadTourSeen() && options?.skipTour !== true) {
    Object.assign(uiState, { tourOpen: true, tourStep: 0, displayMode: 'full', page: 'map', view: 'region' });
    renderActiveStageAndPage();
    prepareTourStep(root, uiState, 0, { isReducedMotion, renderActiveStageAndPage });
    renderChrome(uiState);
    renderTourOrHelpOverlay(root, uiState, { isReducedMotion, renderActiveStageAndPage });
  } else if (targetView === 'current') locateCurrentFocus(true);
  else if (targetView === 'companions') { uiState.view = 'companions'; uiState.page = 'map'; renderActiveStageAndPage(); }
  else { uiState.view = targetView === 'region' ? 'region' : 'atlas'; uiState.page = 'map'; renderActiveStageAndPage(); }
}

export function closePlotTrail(opts = {}) {
  if (uiState.toastTimer) clearTimeout(uiState.toastTimer);
  if (uiState.locatePulseTimer) clearTimeout(uiState.locatePulseTimer);
  uiState.toastTimer = null; uiState.locatePulseTimer = null;
  disposeBgStage(uiState); disposeTourRuntime(uiState);
  uiState.wbUnsub?.(); uiState.runtimeUnsub?.();
  uiState.folioDisposables?.dispose(); uiState.stageDisposables?.dispose(); uiState.rootDisposables?.dispose();
  Object.assign(uiState, { wbUnsub: null, runtimeUnsub: null, folioDisposables: null, stageDisposables: null, rootDisposables: null });
  if (uiState.shell) { try { if (uiState.shell.open) uiState.shell.close(); } catch { /* ignore */ } uiState.shell.remove(); uiState.shell = null; }
  uiState.shadowRoot = null;
  resetSessionTransientState();
  if (opts?.restoreFocus !== false && uiState.prevFocus?.isConnected) uiState.prevFocus.focus?.({ preventScroll: true });
  uiState.prevFocus = null;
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
export function destroyPlotTrail() { closePlotTrail(); }
