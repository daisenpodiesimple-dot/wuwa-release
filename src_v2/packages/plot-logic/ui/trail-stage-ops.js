/**
 * @file trail-stage-ops.js
 * @description 漂泊行迹卷宗渲染/局部切换、支线局部检索刷新、当前进度定位与简洁模式滚动定位
 */

import { DisposableStore } from '../../../shared/utils/dom.js';
import { getRegionForVersion } from '../data/catalog.js';
import { getStoryMap } from '../data/story-db.js';
import { getCurrentDepth, getHostWin } from '../core/host-env.js';
import { renderCompanionsView } from './companions-view.js';
import { patchFolioJournal } from './folio-ledger.js';
import { resolveFolioModel } from './folio-model.js';
import { renderFolioView } from './folio-view.js';
import { executePlotCommand, promptJumpToChapter } from './trail-actions.js';
import { rebuildSnapshot } from './trail-snapshot.js';

export function applyLocatePulse(uiState, root, targetEl, durationMs = 1200) {
  if (!root || !targetEl) return;
  if (uiState.locatePulseTimer) clearTimeout(uiState.locatePulseTimer);
  root.querySelectorAll('.is-locate-pulse').forEach((n) => n.classList.remove('is-locate-pulse'));
  targetEl.classList.add('is-locate-pulse');
  uiState.locatePulseTimer = setTimeout(() => {
    uiState.locatePulseTimer = null;
    if (targetEl.isConnected) targetEl.classList.remove('is-locate-pulse');
  }, durationMs);
}

export async function saveFolioOffset(payload, actionCtx, announce) {
  if (payload?.invalid) { announce('请完整填写三项偏移内容，名称勿含斜杠或竖线。'); return; }
  await executePlotCommand({ 记录偏移: { title: payload.title, detail: payload.cause, forecast: payload.impact, addForeshadow: true } }, actionCtx);
}

export function renderActiveFolio(uiState, { root, hostWin, depth, isStale, handleBgError, actionCtx, announce, renderActiveStageAndPage }) {
  const folioEl = root.querySelector('.detail.folio');
  if (!folioEl) return;
  uiState.folioJournalDisposables?.dispose();
  uiState.folioJournalDisposables = new DisposableStore();
  uiState.folioDisposables?.dispose();
  uiState.folioDisposables = new DisposableStore();
  folioEl.hidden = uiState.page !== 'chapter' || !uiState.focusTarget;
  if (folioEl.hidden) { folioEl.replaceChildren(); delete folioEl.dataset.folioKey; return; }
  renderFolioView({
    shadowRoot: root, hostWin, focusTarget: uiState.focusTarget, activeInfo: uiState.activeInfo, returnView: uiState.view,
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
      onSaveOffset: (payload) => saveFolioOffset(payload, actionCtx, announce),
    },
  });
}

export function renderCompanionsResultsOnly(uiState) {
  const root = uiState.shadowRoot;
  if (!root || !uiState.shell?.isConnected || uiState.view !== 'companions') return;
  if (!uiState.activeInfo) rebuildSnapshot(uiState);
  renderCompanionsView({
    shadowRoot: root, companionList: uiState.companionList, activeCompanion: uiState.activeInfo?.activeCompanion,
    isPostScript: Boolean(uiState.activeInfo?.isPostScript), roverVariant: uiState.activeRoverVariant || 'm',
    filter: uiState.companionFilter, displayMode: uiState.displayMode, animateStage: false,
    currentMainVer: uiState.activeInfo?.activeMainRow?.version || '', state: uiState.statData,
    searchQuery: uiState.companionSearchQuery, resultsOnly: true,
  });
}

export function patchActiveFolioJournal(uiState, actionCtx, announce) {
  const root = uiState.shadowRoot;
  if (!root || !uiState.shell?.isConnected || uiState.page !== 'chapter' || !uiState.focusTarget) return false;
  uiState.folioJournalDisposables?.dispose();
  uiState.folioJournalDisposables = new DisposableStore();
  const model = resolveFolioModel(uiState.focusTarget, uiState.activeInfo, uiState.companionList, uiState.activeRoverVariant);
  return patchFolioJournal({
    shadowRoot: root, hostWin: getHostWin(), plot: uiState.statData?.剧情 || {},
    isLive: model.isLive, ledgerTab: uiState.ledgerTab, depth: getCurrentDepth(),
    disposables: uiState.folioJournalDisposables, onSaveOffset: (payload) => saveFolioOffset(payload, actionCtx, announce),
  });
}

function findMinimalActiveCard(root) {
  return (
    root?.querySelector('.minimal-stage [data-is-active="1"]') || root?.querySelector('.minimal-stage .min-ver-card.is-active') ||
    root?.querySelector('.minimal-stage .min-card.is-active') || root?.querySelector('.minimal-stage .min-ver-card.is-state-current') ||
    root?.querySelector('.minimal-stage .min-ver-card.is-state-postscript') || root?.querySelector('.minimal-stage .min-ver-card.is-state-bookmarked') || null
  );
}

export function scrollMinimalToCurrent(uiState, { isReducedMotion, renderActiveStageAndPage, announce }) {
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
  applyLocatePulse(uiState, root, card, 1200);
}

export function locateCurrentFocus(uiState, openFolio, { isReducedMotion, renderActiveStageAndPage, announce }) {
  const { activeInfo, rows, companionList } = rebuildSnapshot(uiState);
  if (!openFolio && uiState.displayMode === 'minimal') {
    scrollMinimalToCurrent(uiState, { isReducedMotion, renderActiveStageAndPage, announce });
    return;
  }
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
    if (card) { card.scrollIntoView?.({ block: 'center', behavior: isReducedMotion() ? 'instant' : 'smooth' }); applyLocatePulse(uiState, uiState.shadowRoot, card, 1200); }
    return;
  }
  if (activeInfo.activeMainRow) {
    const row = activeInfo.activeMainRow;
    uiState.regionId = row.regionId || 'jin'; uiState.view = 'region'; uiState.page = 'map';
    if (row.version) uiState.expandedVersions.add(row.version);
    renderActiveStageAndPage({ scrollToKey: row.id, pulseKey: row.id, animateStage: false });
    return;
  }
  uiState.view = 'atlas'; uiState.page = 'map'; renderActiveStageAndPage({ animateStage: false });
}
