/**
 * @file plot-trail-shell.js
 * @description 「漂泊行迹」全屏 Shadow DOM 主控制器（双主题、视图/模式切换、实时同步与幂等销毁）
 */

import { DisposableStore } from '../../../shared/utils/dom.js';
import { getRegionForVersion } from '../data/catalog.js';
import { getStoryMap } from '../data/story-db.js';
import { GLOBAL_DARK_MODE_KEY, getCurrentDepth, getHostWin, loadGlobalSetting, readMvuMessage } from '../core/host-env.js';
import { getSkippedSummariesState, subscribeTempSummariesChanged } from '../core/jump-handoff.js';
import { subscribeRuntimeEvents } from '../core/runtime-flow.js';
import { renderMapStage } from './atlas-region-view.js';
import { renderCompanionsView } from './companions-view.js';
import { renderFolioView } from './folio-view.js';
import { applyDialogSwipeShield } from './interaction-utils.js';
import { renderTourOrHelpOverlay } from './tour-search-ui.js';
import { executePlotCommand, promptJumpToChapter } from './trail-actions.js';
import {
  COMBINED_CSS,
  applySceneRegionBg,
  computeUiFingerprint,
  rebuildSnapshot,
  renderChrome,
  renderNoticeStrip,
  shouldSyncFocusCommand,
} from './trail-chrome.js';
import { bindShellDelegates, buildSkeletonDom } from './trail-delegates.js';
import { loadDisplayMode, loadTourSeen } from './ui-helpers.js';

const uiState = {
  shell: null, shadowRoot: null, rootDisposables: null, stageDisposables: null, folioDisposables: null,
  runtimeUnsub: null, wbUnsub: null, view: 'atlas', page: 'map', regionId: 'jin', focusTarget: null,
  companionFilter: 'all', ledgerTab: '分歧', darkMode: true, displayMode: 'full', minimalRegionFilter: 'all',
  expandedVersions: new Set(), searchOpen: false, searchQuery: '', tourOpen: false, tourStep: 0, helpOpen: false,
  tempWbState: null, lastJumpHandoff: null, brokenImageCount: 0, brokenBgPaths: new Set(), lastRenderedFingerprint: '',
  currentNoticeSig: '', dismissedNoticeSig: '', statData: null, rows: [], companionList: [],
  activeInfo: null, prevFocus: null, toastTimer: null, locatePulseTimer: null,
};

function isReducedMotion() {
  try {
    return Boolean(getHostWin()?.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  } catch {
    return false;
  }
}

function announce(msg) {
  const toastEl = uiState.shadowRoot?.querySelector('.status-toast');
  if (!toastEl) return;
  if (uiState.toastTimer) clearTimeout(uiState.toastTimer);
  uiState.toastTimer = null;
  toastEl.textContent = String(msg || '');
  if (msg) {
    uiState.toastTimer = setTimeout(() => {
      uiState.toastTimer = null;
      if (toastEl.isConnected) toastEl.textContent = '';
    }, 3800);
  }
}

function makeActionCtx() {
  return {
    announce,
    closePlotTrail,
    setLastJumpHandoff: (payload) => {
      uiState.lastJumpHandoff = payload || null;
    },
    onTempSummariesUpdated: (snap) => {
      uiState.tempWbState = snap || getSkippedSummariesState();
      if (!uiState.tempWbState?.active) uiState.lastJumpHandoff = null;
      if (!uiState.shell?.isConnected) return;
      renderNoticeStrip(uiState);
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
      uiState.page = 'map';
      uiState.view = 'companions';
      renderActiveStageAndPage();
    },
    refreshFromStore: async () => {
      try {
        const mvu = await readMvuMessage(-1);
        if (mvu?.stat_data) uiState.statData = mvu.stat_data;
      } catch { /* ignore */ }
      if (uiState.shell?.isConnected) refreshPlotTrailUI(uiState.statData);
    },
  };
}

function renderActiveStageAndPage(renderOpts = {}) {
  const root = uiState.shadowRoot;
  if (!root || !uiState.shell?.isConnected) return;
  const hostWin = getHostWin();
  uiState.brokenBgPaths.clear();
  const { roverVariant, rows, activeInfo, companionList } = rebuildSnapshot(uiState);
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
  const folioEl = root.querySelector('.detail.folio');

  if (uiState.view === 'companions') {
    if (stageEl) {
      stageEl.hidden = true;
      stageEl.querySelector('.rail-slot')?.replaceChildren();
    }
    if (compEl) compEl.hidden = false;
    applySceneRegionBg(root, uiState.regionId, isStale, handleBgError, true);
    renderCompanionsView({
      shadowRoot: root, companionList, activeCompanion: activeInfo.activeCompanion,
      isPostScript: activeInfo.isPostScript, roverVariant, filter: uiState.companionFilter, displayMode: uiState.displayMode,
    });
  } else {
    if (compEl) {
      compEl.hidden = true;
      compEl.replaceChildren();
    }
    if (stageEl) stageEl.hidden = false;
    const focusKey = uiState.focusTarget?.kind === 'main' ? uiState.focusTarget.row?.id : activeInfo.activeMainRow?.id;
    renderMapStage({
      shadowRoot: root, hostWin, view: uiState.view, regionId: uiState.regionId, rows, companionList,
      activeMainRow: activeInfo.activeMainRow, bookmarkRowId: activeInfo.activeCompanion ? activeInfo.activeMainRow?.id : null,
      focusKey, roverVariant, displayMode: uiState.displayMode, expandedVersions: uiState.expandedVersions,
      minimalRegionFilter: uiState.minimalRegionFilter, statData: uiState.statData, activeInfo, depth,
      isReducedMotion, isStale, stageDisposables: uiState.stageDisposables, onBgError: handleBgError,
      onRegionScrollSync: (nextRegId) => {
        if (uiState.regionId === nextRegId) return;
        uiState.regionId = nextRegId;
        renderChrome(uiState);
        applySceneRegionBg(root, nextRegId, isStale, handleBgError, false);
      },
    });
    const scroller = root.querySelector('.rail') || root.querySelector('.minimal-stage');
    if (scroller && renderOpts?.preserveScroll) {
      scroller.scrollLeft = renderOpts.preserveScroll.left || 0;
      scroller.scrollTop = renderOpts.preserveScroll.top || 0;
    }
    if (renderOpts?.scrollToVersion) {
      const targetGroup = [...root.querySelectorAll('.version-group-expanded, .min-ver-card')].find(
        (n) => n.dataset?.version === renderOpts.scrollToVersion
      );
      targetGroup?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    }
  }

  uiState.folioDisposables?.dispose();
  uiState.folioDisposables = new DisposableStore();
  if (folioEl) {
    folioEl.hidden = uiState.page !== 'chapter' || !uiState.focusTarget;
    if (!folioEl.hidden) {
      const actionCtx = makeActionCtx();
      renderFolioView({
        shadowRoot: root, hostWin, focusTarget: uiState.focusTarget, activeInfo, rows, companionList,
        statData: uiState.statData, depth, ledgerTab: uiState.ledgerTab,
        brokenImageCount: (uiState.brokenImageCount || 0) + uiState.brokenBgPaths.size,
        roverVariant, displayMode: uiState.displayMode, isStale, folioDisposables: uiState.folioDisposables,
        handlers: {
          onBgError: handleBgError,
          onSelectCompanionAct: (character, actIdx) => {
            uiState.focusTarget = { kind: 'companion', character, actIdx };
            renderActiveStageAndPage();
          },
          onJumpScene: (model, sceneLabel, nextSceneLabel) => {
            promptJumpToChapter({
              shadowRoot: root, row: model?.row || null, model, sceneLabel, nextSceneLabel,
              defaultPS: false, activeInfo, storyMap: getStoryMap(), ctx: actionCtx,
            });
          },
          onSaveOffset: async (payload) => {
            if (payload?.invalid) {
              announce('请完整填写三项偏移内容，名称勿含斜杠或竖线。');
              return;
            }
            await executePlotCommand({ 记录偏移: { title: payload.title, detail: payload.cause, forecast: payload.impact, addForeshadow: true } }, actionCtx);
          },
        },
      });
    } else {
      folioEl.replaceChildren();
      delete folioEl.dataset.folioKey;
    }
  }
  uiState.brokenImageCount = root.querySelectorAll('img[data-img-state="broken"]').length;
  renderNoticeStrip(uiState);
  uiState.lastRenderedFingerprint = computeUiFingerprint(uiState.statData);
}

function locateCurrentFocus(openFolio = true) {
  const { activeInfo, rows, companionList } = rebuildSnapshot(uiState);
  if (activeInfo.activeCompanion) {
    const ch = activeInfo.activeCompanion.character;
    const comp = companionList.find((c) => c.character === ch);
    uiState.regionId = getRegionForVersion(comp?.sourceVer || '1.0')?.id || 'jin';
    uiState.view = 'companions';
    uiState.focusTarget = { kind: 'companion', character: ch, actIdx: Number(activeInfo.activeCompanion.stepIdx) || 0 };
    uiState.page = openFolio ? 'chapter' : 'map';
  } else if (activeInfo.activeMainRow) {
    uiState.regionId = activeInfo.activeMainRow.regionId || 'jin';
    uiState.view = 'region';
    uiState.focusTarget = { kind: 'main', row: activeInfo.activeMainRow };
    uiState.page = openFolio ? 'chapter' : 'map';
  } else {
    uiState.view = 'atlas';
    uiState.page = 'map';
    uiState.focusTarget = rows[0] ? { kind: 'main', row: rows[0] } : null;
  }
  renderActiveStageAndPage();
}

function findMinimalActiveCard(root) {
  return (
    root?.querySelector('.minimal-stage [data-is-active="1"]') ||
    root?.querySelector('.minimal-stage .min-ver-card.is-active') ||
    root?.querySelector('.minimal-stage .min-card.is-active') ||
    root?.querySelector('.minimal-stage .min-ver-card.is-state-current') ||
    root?.querySelector('.minimal-stage .min-ver-card.is-state-postscript') ||
    root?.querySelector('.minimal-stage .min-ver-card.is-state-bookmarked') ||
    null
  );
}

function scrollMinimalToCurrent() {
  const root = uiState.shadowRoot;
  if (!root || !uiState.shell?.isConnected || uiState.displayMode !== 'minimal') return;
  if (uiState.view === 'companions' || uiState.page === 'chapter') {
    uiState.view = 'region';
    uiState.page = 'map';
    uiState.minimalRegionFilter = 'all';
    renderActiveStageAndPage();
  }
  let card = findMinimalActiveCard(root);
  if (!card && uiState.minimalRegionFilter !== 'all') {
    uiState.minimalRegionFilter = 'all';
    renderActiveStageAndPage();
    card = findMinimalActiveCard(root);
  }
  if (!card) {
    announce('未找到当前版本卡片。');
    return;
  }
  card.scrollIntoView?.({ block: 'center', behavior: isReducedMotion() ? 'instant' : 'smooth' });
  if (uiState.locatePulseTimer) clearTimeout(uiState.locatePulseTimer);
  root.querySelectorAll('.is-locate-pulse').forEach((n) => n.classList.remove('is-locate-pulse'));
  card.classList.add('is-locate-pulse');
  uiState.locatePulseTimer = setTimeout(() => {
    uiState.locatePulseTimer = null;
    if (card.isConnected) card.classList.remove('is-locate-pulse');
  }, 900);
}

function resetSessionTransientState() {
  uiState.expandedVersions.clear();
  uiState.searchOpen = false;
  uiState.searchQuery = '';
  uiState.tourOpen = false;
  uiState.tourStep = 0;
  uiState.helpOpen = false;
  uiState.tempWbState = null;
  uiState.brokenImageCount = 0;
  uiState.brokenBgPaths.clear();
  uiState.lastRenderedFingerprint = '';
  uiState.currentNoticeSig = '';
  uiState.dismissedNoticeSig = '';
}

export async function openPlotTrail(options = {}) {
  const hostWin = getHostWin();
  const doc = hostWin?.document;
  if (!doc?.body) return;

  const darkVal = await loadGlobalSetting(GLOBAL_DARK_MODE_KEY);
  if (darkVal !== undefined) uiState.darkMode = darkVal === true;

  try {
    const mvu = await readMvuMessage(-1);
    if (mvu?.stat_data) uiState.statData = mvu.stat_data;
  } catch { /* ignore */ }

  const requestedView = typeof options?.view === 'string' ? options.view.trim() : '';
  const targetView = requestedView || 'atlas';
  if (uiState.shell?.isConnected) {
    if (requestedView === 'current') locateCurrentFocus(true);
    else if (['atlas', 'region', 'companions'].includes(requestedView)) {
      uiState.page = 'map';
      uiState.view = requestedView;
      renderActiveStageAndPage();
    }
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

  uiState.shell = dialog;
  uiState.shadowRoot = root;
  uiState.rootDisposables = store;

  doc.body.append(dialog);
  dialog.showModal();

  bindShellDelegates(root, store, uiState, {
    actionCtx: makeActionCtx(),
    announce,
    closePlotTrail,
    isReducedMotion,
    locateCurrentFocus,
    scrollMinimalToCurrent,
    renderActiveStageAndPage,
    renderChrome: () => renderChrome(uiState),
    renderNoticeStrip: () => renderNoticeStrip(uiState),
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
    renderNoticeStrip(uiState);
    uiState.lastRenderedFingerprint = computeUiFingerprint(uiState.statData);
  });

  const { activeInfo } = rebuildSnapshot(uiState);
  uiState.regionId = activeInfo.activeMainRow?.regionId || 'jin';

  if (targetView === 'current') locateCurrentFocus(true);
  else if (targetView === 'companions') {
    uiState.view = 'companions';
    uiState.page = 'map';
    renderActiveStageAndPage();
  } else {
    uiState.view = targetView === 'region' ? 'region' : 'atlas';
    uiState.page = 'map';
    renderActiveStageAndPage();
  }

  if (!loadTourSeen() && options?.skipTour !== true) {
    uiState.tourOpen = true;
    uiState.tourStep = 0;
    renderTourOrHelpOverlay(root, uiState);
  }
}

export function closePlotTrail(opts = {}) {
  if (uiState.toastTimer) clearTimeout(uiState.toastTimer);
  uiState.toastTimer = null;
  if (uiState.locatePulseTimer) clearTimeout(uiState.locatePulseTimer);
  uiState.locatePulseTimer = null;
  uiState.wbUnsub?.();
  uiState.wbUnsub = null;
  uiState.runtimeUnsub?.();
  uiState.runtimeUnsub = null;
  uiState.folioDisposables?.dispose();
  uiState.folioDisposables = null;
  uiState.stageDisposables?.dispose();
  uiState.stageDisposables = null;
  uiState.rootDisposables?.dispose();
  uiState.rootDisposables = null;

  if (uiState.shell) {
    try { if (uiState.shell.open) uiState.shell.close(); } catch { /* ignore */ }
    uiState.shell.remove();
    uiState.shell = null;
  }
  uiState.shadowRoot = null;
  resetSessionTransientState();
  if (opts?.restoreFocus !== false && uiState.prevFocus?.isConnected) {
    uiState.prevFocus.focus?.({ preventScroll: true });
  }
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
  renderActiveStageAndPage();
}

export function isPlotTrailVisible() {
  return Boolean(uiState.shell?.isConnected);
}

export function destroyPlotTrail() {
  closePlotTrail();
}
