/**
 * @file trail-delegates.js
 * @description 漂泊行迹全交互事件委托、搜索抽屉键盘流与面板快捷键处理
 */

import { bindTrailSwipeBack } from './trail-swipe-back.js';
import { ALLOWED_GLOBAL_KEYS } from '../../../shared/contracts/registry.js';
import { clearBgUrlCache } from '../../../shared/utils/cdn-image.js';
import { getStoryMap } from '../data/story-db.js';
import { GLOBAL_DARK_MODE_KEY, getHostWin, saveGlobalSetting } from '../core/host-env.js';
import { hasOpenModalDialog, isEditableEventTarget } from './dom-kit.js';
import { resolveAdjacentFolioTarget } from './folio-view.js';
import { bindShadowImageGuard, clearResolvedBgCache, retryAllShadowImages } from './media-loader.js';
import { saveDisplayMode, saveTourSeen } from './progress-model.js';
import { buildSkeletonDom } from './skeleton-dom.js';
import { TOUR_STEPS, bindTourRuntime, prepareTourStep } from './spotlight-tour.js';
import { getActiveSearchHit, moveSearchSelection, renderSearchDrawer, renderTourOrHelpOverlay } from './tour-search-ui.js';
import {
  executeClearTempSummaries, promptAdvanceLive, promptExitCompanion, promptJumpToChapter, promptOpenJumpModal,
  promptReviewAiOffer, promptStartCompanion, promptToggleCompanionDone, promptTogglePostscript, promptUndoAction, reopenJumpHandoff,
} from './trail-actions.js';

export { buildSkeletonDom };

function getVisibleMinimalStackVersions(uiState) {
  const filter = uiState.minimalRegionFilter || 'all';
  const counts = new Map();
  for (const row of uiState.rows || []) {
    if (!row || !row.version) continue;
    if (filter !== 'all' && row.regionId !== filter) continue;
    counts.set(row.version, (counts.get(row.version) || 0) + 1);
  }
  return [...counts.entries()].filter(([, n]) => n >= 2).map(([v]) => v);
}

/**
 * 绑定 Shadow DOM 内部所有按钮、搜索输入、聚光灯引导与弹窗事件委托
 */
export function bindShellDelegates(root, store, uiState, ops) {
  const {
    actionCtx, announce, closePlotTrail, isReducedMotion, locateCurrentFocus,
    scrollMinimalToCurrent, resetBgStagePaths, renderActiveStageAndPage, renderChrome, renderNoticeStrip,
    renderCompanionsResultsOnly, patchActiveFolioJournal,
  } = ops;

  const pendingCollapseTimers = new Set();
  store.add(() => {
    for (const tid of pendingCollapseTimers) clearTimeout(tid);
    pendingCollapseTimers.clear();
  });

  const readScrollPos = () => {
    const scroller = uiState.view === 'companions' ? root.querySelector('.companions-view') : (root.querySelector('.rail') || root.querySelector('.minimal-stage'));
    return scroller ? { left: scroller.scrollLeft || 0, top: scroller.scrollTop || 0 } : null;
  };
  const saveMapScroll = (fromSearch) => {
    if (fromSearch) { uiState.savedMapScroll = null; return; }
    if (uiState.page === 'map') { const pos = readScrollPos(); if (pos) uiState.savedMapScroll = { view: uiState.view, ...pos }; }
  };

  const tourOps = {
    isReducedMotion,
    renderActiveStageAndPage,
    goToStep: (nextIdx) => {
      prepareTourStep(root, uiState, nextIdx, tourOps);
      renderChrome();
      renderTourOrHelpOverlay(root, uiState, tourOps);
    },
    syncTourView: () => { renderChrome(); renderTourOrHelpOverlay(root, uiState, tourOps); },
  };
  bindTourRuntime(root, store, uiState, tourOps);

  const openSearchDrawer = () => {
    uiState.searchOpen = true; uiState.searchActiveIndex = 0; uiState.helpOpen = false; uiState.tourOpen = false; uiState.dockMoreOpen = false;
    renderTourOrHelpOverlay(root, uiState, tourOps);
    renderChrome();
    renderSearchDrawer(root, uiState);
    root.querySelector('.search-input')?.focus?.();
  };
  const closeSearchDrawer = () => { uiState.searchOpen = false; renderChrome(); renderSearchDrawer(root, uiState); };
  const closeGuideOverlays = () => {
    if (uiState.tourOpen) saveTourSeen(true);
    uiState.helpOpen = false; uiState.tourOpen = false; uiState.tourFeedback = '';
    renderChrome();
    renderTourOrHelpOverlay(root, uiState, tourOps);
  };
  const openMainFolio = (elNode, fromSearch = false) => {
    const row = uiState.rows.find((r) => r.vi === parseInt(elNode.dataset.vi || '0', 10) && r.pi === parseInt(elNode.dataset.pi || '0', 10));
    if (!row) return;
    saveMapScroll(fromSearch);
    if (fromSearch) { closeSearchDrawer(); if (row.version) uiState.expandedVersions.add(row.version); uiState.regionId = row.regionId || uiState.regionId; }
    uiState.dockMoreOpen = false; uiState.focusTarget = { kind: 'main', row }; uiState.page = 'chapter';
    renderActiveStageAndPage({ skipAutoCenter: !fromSearch });
  };
  const openCompanionFolio = (elNode, fromSearch = false) => {
    const character = elNode.dataset.character || '';
    if (!character) return;
    saveMapScroll(fromSearch);
    if (fromSearch) closeSearchDrawer();
    const activeStep = uiState.activeInfo?.activeCompanion?.character === character ? Number(uiState.activeInfo.activeCompanion.stepIdx) || 0 : 0;
    uiState.dockMoreOpen = false; uiState.focusTarget = { kind: 'companion', character, actIdx: activeStep }; uiState.page = 'chapter';
    renderActiveStageAndPage({ skipAutoCenter: !fromSearch });
  };
  const leaveFolio = () => {
    const row = uiState.focusTarget?.kind === 'main' ? uiState.focusTarget.row : null;
    if (row?.version) uiState.expandedVersions.add(row.version);
    uiState.page = 'map';
    const saved = uiState.savedMapScroll?.view === uiState.view ? uiState.savedMapScroll : null;
    uiState.savedMapScroll = null;
    renderActiveStageAndPage(saved ? { preserveScroll: saved, skipAutoCenter: true } : {});
  };
  const switchMapView = (nextView, regionId = null, extraOpts = {}) => {
    uiState.page = 'map'; uiState.view = nextView; uiState.dockMoreOpen = false;
    if (regionId) uiState.regionId = regionId;
    renderActiveStageAndPage({ animateStage: true, ...extraOpts });
  };
  const navigateBack = () => {
    if (uiState.searchOpen) closeSearchDrawer();
    else if (uiState.helpOpen || uiState.tourOpen) closeGuideOverlays();
    else if (uiState.dockMoreOpen) { uiState.dockMoreOpen = false; renderChrome(); }
    else if (uiState.page === 'chapter') leaveFolio();
    else if (uiState.view !== 'atlas') switchMapView('atlas');
    else closePlotTrail();
  };
  bindTrailSwipeBack(root, store, {
    canStart: () => uiState.shell?.isConnected && !hasOpenModalDialog(root) && !uiState.searchOpen && !uiState.helpOpen && !uiState.tourOpen && !uiState.dockMoreOpen && (uiState.page === 'chapter' || uiState.view !== 'atlas'),
    onBack: navigateBack,
  });
  const stepFolio = (dir) => {
    const t = resolveAdjacentFolioTarget(uiState.focusTarget, uiState.rows, uiState.companionList, dir);
    if (t) { uiState.focusTarget = t; renderActiveStageAndPage(); }
  };

  store.delegateActions(root, 'click', {
    'close-trail': () => closePlotTrail(),
    'nav-back': () => switchMapView('atlas'),
    'open-region-map': () => switchMapView('region', uiState.regionId || uiState.activeInfo?.activeMainRow?.regionId || 'jin'),
    'open-companions': (e) => { if (!e?.defaultPrevented) switchMapView('companions'); },
    'select-region': (_e, elNode) => {
      const reg = elNode.dataset.regionId || 'jin';
      if (uiState.displayMode === 'minimal') uiState.minimalRegionFilter = reg;
      if (uiState.focusTarget?.kind === 'main' && (uiState.focusTarget.row?.regionId || '') !== reg) uiState.focusTarget = null;
      switchMapView('region', reg, { animateStage: true, scrollToRegion: reg });
    },
    'open-current-folio': (e) => { if (e?.defaultPrevented) return; uiState.dockMoreOpen = false; locateCurrentFocus(true); },
    'locate-current': () => { uiState.dockMoreOpen = false; locateCurrentFocus(false); },
    'toggle-dock-more': () => { uiState.dockMoreOpen = !uiState.dockMoreOpen; renderChrome(); },
    'folio-back': leaveFolio,
    'folio-prev': () => stepFolio(-1),
    'folio-next': () => stepFolio(1),
    'dismiss-notice': () => { uiState.dismissedNoticeSig = uiState.currentNoticeSig || ''; renderNoticeStrip(); },
    'clear-temp-wb-summaries': () => executeClearTempSummaries(actionCtx),
    'reopen-jump-handoff': () => reopenJumpHandoff({ shadowRoot: root, uiState, ctx: actionCtx }),
    'minimal-scroll-current': () => scrollMinimalToCurrent?.(),
    'toggle-display-mode': () => {
      uiState.displayMode = uiState.displayMode === 'minimal' ? 'full' : 'minimal';
      uiState.dockMoreOpen = false; saveDisplayMode(uiState.displayMode); renderActiveStageAndPage({ animateStage: true });
    },
    'toggle-version-stack': (_e, elNode) => {
      const ver = elNode.dataset.version || '';
      if (!ver) return;
      const reg = elNode.dataset.regionId || elNode.closest?.('[data-region-id]')?.dataset?.regionId || uiState.rows.find((r) => r.version === ver)?.regionId || '';
      if (!uiState.expandedVersions.has(ver)) {
        uiState.expandedVersions.add(ver); if (reg) uiState.lastExpandedByRegion.set(reg, ver);
        renderActiveStageAndPage({ preserveScroll: readScrollPos(), scrollToVersion: ver, justExpandedVersion: ver, animateStage: false });
        return;
      }
      const finish = () => {
        uiState.expandedVersions.delete(ver);
        if (reg && uiState.lastExpandedByRegion.get(reg) === ver) uiState.lastExpandedByRegion.delete(reg);
        renderActiveStageAndPage({ preserveScroll: readScrollPos(), scrollToVersion: '', justExpandedVersion: '', animateStage: false });
      };
      const box = uiState.displayMode !== 'minimal' ? root.querySelector(`.version-group-expanded[data-version="${ver}"]`) : null;
      if (!box || typeof globalThis.requestAnimationFrame !== 'function') { finish(); return; }
      if (box.classList.contains('is-collapsing')) return;
      box.classList.remove('is-just-expanded'); box.classList.add('is-collapsing');
      const tid = setTimeout(() => {
        pendingCollapseTimers.delete(tid);
        if (uiState.expandedVersions.has(ver)) finish();
      }, 165);
      pendingCollapseTimers.add(tid);
    },
    'toggle-minimal-expand-all': () => {
      const stackVers = getVisibleMinimalStackVersions(uiState);
      if (!stackVers.length) return;
      const allExp = stackVers.every((v) => uiState.expandedVersions.has(v));
      stackVers.forEach((v) => (allExp ? uiState.expandedVersions.delete(v) : uiState.expandedVersions.add(v)));
      renderActiveStageAndPage({ preserveScroll: readScrollPos(), skipAutoCenter: true, animateStage: false });
    },
    'toggle-branch-group': (_e, elNode) => {
      const anchorVer = elNode.dataset.anchorVer || elNode.closest?.('[data-anchor-ver]')?.dataset?.anchorVer || '';
      if (!anchorVer) return;
      if (uiState.expandedBranchAnchors.has(anchorVer)) uiState.expandedBranchAnchors.delete(anchorVer);
      else uiState.expandedBranchAnchors.add(anchorVer);
      renderActiveStageAndPage({ preserveScroll: readScrollPos(), skipAutoCenter: true, animateStage: false });
    },
    'filter-minimal-region': (_e, elNode) => { uiState.minimalRegionFilter = elNode.dataset.regionId || 'all'; renderActiveStageAndPage(); },
    'toggle-search': () => (uiState.searchOpen ? closeSearchDrawer() : openSearchDrawer()),
    'clear-search': () => {
      uiState.searchQuery = '';
      uiState.searchActiveIndex = 0;
      const inputEl = root.querySelector('.search-drawer .search-input');
      if (inputEl) inputEl.value = '';
      renderSearchDrawer(root, uiState);
      root.querySelector('.search-input')?.focus?.();
    },
    'close-search': closeSearchDrawer,
    'search-pick-main': (_e, elNode) => openMainFolio(elNode, true),
    'search-pick-comp': (_e, elNode) => openCompanionFolio(elNode, true),
    'open-help-guide': () => {
      uiState.helpOpen = !uiState.helpOpen; uiState.dockMoreOpen = false;
      if (uiState.helpOpen) { uiState.tourOpen = false; uiState.searchOpen = false; renderSearchDrawer(root, uiState); }
      renderChrome(); renderTourOrHelpOverlay(root, uiState, tourOps);
    },
    'help-close': closeGuideOverlays,
    'tour-restart': () => {
      uiState.helpOpen = false; uiState.tourOpen = true; uiState.tourExpandedVersion = ''; uiState.tourStackVersion = '';
      prepareTourStep(root, uiState, 0, tourOps); renderChrome(); renderTourOrHelpOverlay(root, uiState, tourOps);
    },
    'tour-prev': () => tourOps.goToStep(Math.max(0, (Number(uiState.tourStep) || 0) - 1)),
    'tour-next': () => {
      const step = Number(uiState.tourStep) || 0;
      if (step === 1 && uiState.tourStackVersion && !uiState.expandedVersions.has(uiState.tourStackVersion)) {
        uiState.expandedVersions.add(uiState.tourStackVersion); uiState.tourExpandedVersion = uiState.tourStackVersion;
      }
      if (step === 2 && uiState.page === 'chapter') { uiState.page = 'map'; uiState.view = 'region'; }
      if (step < TOUR_STEPS.length - 1) { tourOps.goToStep(step + 1); return; }
      saveTourSeen(true); uiState.tourOpen = false; uiState.tourFeedback = '';
      renderChrome(); renderTourOrHelpOverlay(root, uiState, tourOps);
    },
    'tour-skip': closeGuideOverlays,
    'toggle-theme': async () => { uiState.darkMode = !uiState.darkMode; await saveGlobalSetting(GLOBAL_DARK_MODE_KEY, uiState.darkMode); renderChrome(); },
    'scroll-left': () => root.querySelector('.rail')?.scrollBy({ left: -Math.max(180, root.querySelector('.rail').clientWidth * 0.64), behavior: isReducedMotion() ? 'instant' : 'smooth' }),
    'scroll-right': () => root.querySelector('.rail')?.scrollBy({ left: Math.max(180, root.querySelector('.rail').clientWidth * 0.64), behavior: isReducedMotion() ? 'instant' : 'smooth' }),
    'open-main-folio': (_e, elNode) => openMainFolio(elNode, false),
    'open-companion-folio': (_e, elNode) => openCompanionFolio(elNode, false),
    'filter-companions': (_e, elNode) => { uiState.companionFilter = elNode.dataset.filter || 'all'; renderActiveStageAndPage(); },
    'switch-ledger-tab': (_e, elNode) => {
      uiState.ledgerTab = elNode.dataset.tab || '分歧';
      if (typeof patchActiveFolioJournal === 'function') {
        if (!patchActiveFolioJournal()) renderActiveStageAndPage();
      } else {
        renderActiveStageAndPage();
      }
    },
    'start-companion': (_e, elNode) => { const ch = elNode.dataset.character || ''; if (ch) promptStartCompanion({ shadowRoot: root, character: ch, actIdx: 0, activeInfo: uiState.activeInfo, companionList: uiState.companionList, ctx: actionCtx }); },
    'dock-start-companion': (_e, elNode) => { const ch = elNode.dataset.character || ''; if (ch) promptStartCompanion({ shadowRoot: root, character: ch, actIdx: parseInt(elNode.dataset.actIdx || '0', 10) || 0, activeInfo: uiState.activeInfo, companionList: uiState.companionList, ctx: actionCtx }); },
    'exit-companion': () => promptExitCompanion({ shadowRoot: root, activeCompanion: uiState.activeInfo?.activeCompanion, activeMainRow: uiState.activeInfo?.activeMainRow, ctx: actionCtx }),
    'toggle-companion-done': (_e, elNode) => { const ch = elNode.dataset.character || ''; if (ch) promptToggleCompanionDone({ shadowRoot: root, character: ch, completed: elNode.dataset.completed === 'true', ctx: actionCtx }); },
    'dock-advance-live': (e) => { if (!e?.defaultPrevented) promptAdvanceLive({ shadowRoot: root, activeInfo: uiState.activeInfo, companionList: uiState.companionList, statData: uiState.statData, ctx: actionCtx }); },
    'dock-review-ai-offer': (e) => { if (!e?.defaultPrevented) promptReviewAiOffer({ shadowRoot: root, pendingOffer: uiState.activeInfo?.pendingOffer, activeInfo: uiState.activeInfo, statData: uiState.statData, ctx: actionCtx }); },
    'dock-jump-this-chapter': (_e, elNode) => {
      const row = uiState.rows.find((r) => r.vi === parseInt(elNode.dataset.vi || '0', 10) && r.pi === parseInt(elNode.dataset.pi || '0', 10));
      promptJumpToChapter({ shadowRoot: root, row, defaultPS: false, activeInfo: uiState.activeInfo, storyMap: getStoryMap(), ctx: actionCtx });
    },
    'open-jump-modal': () => { uiState.dockMoreOpen = false; promptOpenJumpModal({ shadowRoot: root, storyMap: getStoryMap(), activeInfo: uiState.activeInfo, rows: uiState.rows, ctx: actionCtx }); },
    'toggle-postscript': () => { uiState.dockMoreOpen = false; promptTogglePostscript({ shadowRoot: root, activeInfo: uiState.activeInfo, ctx: actionCtx }); },
    'undo-last-action': () => { uiState.dockMoreOpen = false; promptUndoAction({ shadowRoot: root, ctx: actionCtx }); },
    'retry-all-images': () => {
      clearBgUrlCache(); clearResolvedBgCache(); resetBgStagePaths?.(uiState);
      uiState.brokenBgPaths?.clear?.(); uiState.brokenImageCount = 0;
      retryAllShadowImages(root);
      renderActiveStageAndPage();
      announce('正在重新加载图片资源...');
    },
    'open-statusbar-story': () => {
      const sbApi = getHostWin()?.[ALLOWED_GLOBAL_KEYS.WUWA_STATUS_BAR_READY];
      if (sbApi && typeof sbApi.switchTab === 'function') {
        closePlotTrail({ reason: 'navigate-statusbar', restoreFocus: false });
        sbApi.switchTab('page-story', null, 'theme-purple', { forceExpand: true });
        sbApi.getMountHost?.()?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
      } else announce('请先在最新对话楼层展开状态栏。');
    },
  });

  store.listen(root, 'click', (e) => {
    const raw = e.target;
    const node = raw?.nodeType === 3 ? raw.parentElement : raw;
    if (uiState.dockMoreOpen && !node?.closest?.('.dock-more-wrap')) { uiState.dockMoreOpen = false; renderChrome(); }
    if (uiState.helpOpen && node?.classList?.contains?.('guide-layer')) closeGuideOverlays();
  });

  store.listen(root, 'input', (e) => {
    const cls = e.target?.classList;
    if (cls?.contains?.('comp-search-input') || e.target?.dataset?.action === 'search-companions') {
      uiState.companionSearchQuery = e.target.value || '';
      if (typeof renderCompanionsResultsOnly === 'function') renderCompanionsResultsOnly();
      else renderActiveStageAndPage({ companionResultsOnly: true, animateStage: false });
      return;
    }
    if (!cls?.contains?.('search-input')) return;
    uiState.searchQuery = e.target.value || '';
    uiState.searchActiveIndex = 0;
    renderSearchDrawer(root, uiState, { resultsOnly: true });
  });

  // 同一键盘事件只处理一次（兼容 Shadow DOM 冒泡到 shell 与单元测试直接派发到 root）
  const handledKeyEvents = new WeakSet();
  const handleKeydown = (e) => {
    if (!e || e.defaultPrevented || handledKeyEvents.has(e)) return;
    handledKeyEvents.add(e);
    if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.isComposing) {
      if (!uiState.shell?.isConnected || hasOpenModalDialog(root) || isEditableEventTarget(e, root, root.ownerDocument)) return;
      e.preventDefault(); e.stopPropagation(); openSearchDrawer(); return;
    }
    if (uiState.searchOpen && !uiState.helpOpen && !uiState.tourOpen && !hasOpenModalDialog(root) && !e.isComposing && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault(); e.stopPropagation();
        moveSearchSelection(root, uiState, e.key === 'ArrowDown' ? 1 : -1);
        return;
      }
      if (e.key === 'Enter' && e.target?.classList?.contains?.('search-input')) {
        const hit = getActiveSearchHit(root, uiState);
        if (hit) {
          e.preventDefault(); e.stopPropagation();
          if (hit.dataset?.action === 'search-pick-comp') openCompanionFolio(hit, true);
          else openMainFolio(hit, true);
          return;
        }
      }
    }
    if (
      (e.key === 'ArrowLeft' || e.key === 'ArrowRight') &&
      !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && !e.isComposing &&
      uiState.shell?.isConnected && uiState.page === 'chapter' &&
      !uiState.searchOpen && !uiState.helpOpen && !uiState.tourOpen &&
      !hasOpenModalDialog(root) && !isEditableEventTarget(e, root, root.ownerDocument)
    ) {
      e.preventDefault(); e.stopPropagation();
      stepFolio(e.key === 'ArrowLeft' ? -1 : 1);
      return;
    }
    if (e.key !== 'Escape' || e.isComposing || hasOpenModalDialog(root)) return;
    e.preventDefault(); e.stopPropagation();
    if (!e.repeat) navigateBack();
  };
  store.listen(uiState.shell, 'keydown', handleKeydown);
  store.listen(root, 'keydown', handleKeydown);

  bindShadowImageGuard(root, store, (brokenCnt) => { uiState.brokenImageCount = brokenCnt; renderNoticeStrip(); });

  store.listen(uiState.shell, 'cancel', (e) => {
    e.preventDefault();
    if (e.target !== uiState.shell || hasOpenModalDialog(root)) return;
    navigateBack();
  });
}
