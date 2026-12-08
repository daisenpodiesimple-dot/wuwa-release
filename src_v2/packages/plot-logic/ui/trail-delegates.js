/**
 * @file trail-delegates.js
 * @description 漂泊行迹骨架 DOM 构建与全交互事件委托
 */

import { ALLOWED_GLOBAL_KEYS } from '../../../shared/contracts/registry.js';
import { clearBgUrlCache } from '../../../shared/utils/cdn-image.js';
import { getStoryMap } from '../data/story-db.js';
import { GLOBAL_DARK_MODE_KEY, getHostWin, saveGlobalSetting } from '../core/host-env.js';
import { resolveAdjacentFolioTarget } from './folio-view.js';
import { renderSearchDrawer, renderTourOrHelpOverlay } from './tour-search-ui.js';
import {
  executeClearTempSummaries,
  promptAdvanceLive,
  promptExitCompanion,
  promptJumpToChapter,
  promptOpenJumpModal,
  promptReviewAiOffer,
  promptStartCompanion,
  promptToggleCompanionDone,
  promptTogglePostscript,
  promptUndoAction,
  reopenJumpHandoff,
} from './trail-actions.js';
import { bindShadowImageGuard, btn, el, retryAllShadowImages, saveDisplayMode, saveTourSeen } from './ui-helpers.js';

function setSvgHidden(svg, hidden) {
  if (!svg) return;
  if (hidden) svg.setAttribute('hidden', '');
  else svg.removeAttribute('hidden');
  svg.classList?.toggle?.('is-hidden', Boolean(hidden));
}

function makeToolbarSvg(doc, cls, shapes) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = doc.createElementNS(ns, 'svg');
  const baseAttrs = {
    class: `icon-svg ${cls}`, viewBox: '0 0 16 16', width: 16, height: 16,
    fill: 'none', stroke: 'currentColor', 'stroke-width': 1.6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true',
  };
  for (const [k, v] of Object.entries(baseAttrs)) svg.setAttribute(k, String(v));
  for (const [tag, attrs] of shapes) {
    const node = doc.createElementNS(ns, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
    svg.append(node);
  }
  return svg;
}

function createDualLabelPill(doc, fullText, shortText, action) {
  const node = btn(doc, '', 'pill-btn', action);
  node.append(el(doc, 'span', 'btn-label-full', fullText), el(doc, 'span', 'btn-label-short', shortText));
  return node;
}

/**
 * 构建 Shadow DOM 内主容器骨架（Layers / Header / Notice / Search / Stage / Companions / Folio / Guide / Footer / Toast）
 */
export function buildSkeletonDom(doc, darkMode, displayMode = 'full') {
  const main = el(doc, 'main', 'scene');
  main.dataset.view = 'atlas';
  main.dataset.page = 'map';
  main.dataset.theme = darkMode ? 'dark' : 'light';
  main.dataset.displayMode = displayMode === 'minimal' ? 'minimal' : 'full';

  const layers = el(doc, 'div', 'layers');
  layers.setAttribute('aria-hidden', 'true');
  layers.append(el(doc, 'div', 'land'), el(doc, 'div', 'rover-veil'), el(doc, 'div', 'fog'), el(doc, 'div', 'terrain'), el(doc, 'div', 'dust'));

  const header = el(doc, 'header', 'top-bar');
  const heading = el(doc, 'div', 'heading');
  const backBtn = btn(doc, '‹', 'icon-btn back', 'nav-back');
  backBtn.setAttribute('aria-label', '返回地区总览');
  heading.append(backBtn, el(doc, 'span', 'brand', '✧'), el(doc, 'b', '', '漂泊行迹'), el(doc, 'span', 'crumb', '索拉里斯'));

  const tools = el(doc, 'div', 'tools');
  const toolsNav = el(doc, 'div', 'tools-nav');
  const compBtn = createDualLabelPill(doc, '伴星支线', '伴星', 'open-companions');
  const compBadge = el(doc, 'span', 'badge-count', '0');
  compBadge.hidden = true;
  compBtn.append(compBadge);
  const locateBtn = createDualLabelPill(doc, '定位当前', '定位', 'locate-current');
  const isMin = displayMode === 'minimal';
  const modeBtn = createDualLabelPill(doc, isMin ? '完整视图' : '简洁模式', isMin ? '完整' : '简洁', 'toggle-display-mode');
  toolsNav.append(compBtn, locateBtn, modeBtn);

  const toolsUtil = el(doc, 'div', 'tools-util');
  const searchBtn = btn(doc, '', 'icon-btn', 'toggle-search');
  searchBtn.append(makeToolbarSvg(doc, 'icon-search', [['circle', { cx: 7, cy: 7, r: 4.5 }], ['path', { d: 'M10.4 10.4L14 14' }]]));
  searchBtn.setAttribute('aria-label', '搜索章节与伴星');
  searchBtn.title = '搜索章节与伴星 (/)';
  const helpBtn = btn(doc, '?', 'icon-btn', 'open-help-guide');
  helpBtn.setAttribute('aria-label', '操作速查指南');
  helpBtn.title = '操作速查指南';
  const themeBtn = btn(doc, '', 'icon-btn', 'toggle-theme');
  const sunIcon = makeToolbarSvg(doc, 'icon-sun', [
    ['circle', { cx: 8, cy: 8, r: 3 }],
    ['path', { d: 'M8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.15 1.15M11.45 11.45l1.15 1.15M12.6 3.4l-1.15 1.15M4.55 11.45L3.4 12.6' }],
  ]);
  const moonIcon = makeToolbarSvg(doc, 'icon-moon', [['path', { d: 'M14 8.53A6 6 0 1 1 7.47 2 4.67 4.67 0 0 0 14 8.53Z' }]]);
  setSvgHidden(sunIcon, !darkMode);
  setSvgHidden(moonIcon, Boolean(darkMode));
  themeBtn.append(sunIcon, moonIcon);
  themeBtn.setAttribute('aria-label', darkMode ? '切换为浅色手账模式' : '切换为深海暗色模式');
  themeBtn.title = darkMode ? '切换为浅色手账模式' : '切换为深海暗色模式';
  const exitBtn = btn(doc, '×', 'icon-btn', 'close-trail');
  exitBtn.setAttribute('aria-label', '关闭漂泊行迹');
  toolsUtil.append(searchBtn, helpBtn, themeBtn, exitBtn);

  tools.append(toolsNav, toolsUtil);
  header.append(heading, tools);

  const notice = el(doc, 'div', 'notice-strip');
  notice.hidden = true;

  const searchDrawer = el(doc, 'div', 'search-drawer');
  searchDrawer.hidden = true;

  const stage = el(doc, 'section', 'stage');
  stage.append(el(doc, 'div', 'rail-slot'));

  const compView = el(doc, 'section', 'companions-view');
  compView.setAttribute('aria-label', '伴星支线');
  compView.hidden = true;

  const folio = el(doc, 'section', 'detail folio');
  folio.setAttribute('aria-label', '剧情卷宗');
  folio.hidden = true;

  const guideLayer = el(doc, 'div', 'guide-layer');
  guideLayer.hidden = true;

  const footer = el(doc, 'footer', 'bottom-bar');
  const sign = el(doc, 'div', 'sign');
  sign.append(el(doc, 'span', 'footer-name', '索拉里斯'), el(doc, 'span', 'footer-sub', ''));
  const footTools = el(doc, 'div', 'foot-tools');
  const leftBtn = btn(doc, '‹', 'icon-btn', 'scroll-left');
  leftBtn.setAttribute('aria-label', '向前翻阅');
  const rightBtn = btn(doc, '›', 'icon-btn', 'scroll-right');
  rightBtn.setAttribute('aria-label', '向后翻阅');
  footTools.append(leftBtn, el(doc, 'div', 'bar'), rightBtn);
  footer.append(sign, footTools);

  const toastEl = el(doc, 'div', 'status-toast');
  toastEl.setAttribute('role', 'status');
  toastEl.setAttribute('aria-live', 'polite');

  main.append(layers, header, notice, searchDrawer, stage, compView, folio, guideLayer, footer, toastEl);
  return main;
}

function isEditableNode(node) {
  if (!node || node.nodeType !== 1) return false;
  const tag = String(node.tagName || '').toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (node.isContentEditable === true) return true;
  const ce = node.getAttribute?.('contenteditable');
  if (ce !== null && ce !== undefined && ['true', '', 'plaintext-only'].includes(String(ce).toLowerCase())) return true;
  return Boolean(node.closest?.('[contenteditable="true"], [contenteditable=""], [contenteditable="plaintext-only"]'));
}

function isEditableEventTarget(e, root, doc) {
  const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
  const hostActive = doc?.activeElement && doc.activeElement !== root?.host ? doc.activeElement : null;
  return [...path, e.target, root?.activeElement, hostActive].some((n) => isEditableNode(n));
}

function hasOpenModalDialog(root) {
  return [...(root?.querySelectorAll?.('dialog') || [])].some((d) => Boolean(d.open || d.hasAttribute?.('open')));
}

/**
 * 绑定 Shadow DOM 内部所有按钮、搜索输入与弹窗事件委托
 */
export function bindShellDelegates(root, store, uiState, ops) {
  const { actionCtx, announce, closePlotTrail, isReducedMotion, locateCurrentFocus, scrollMinimalToCurrent, renderActiveStageAndPage, renderChrome, renderNoticeStrip } = ops;

  const openSearchDrawer = () => {
    uiState.searchOpen = true;
    uiState.helpOpen = false;
    uiState.tourOpen = false;
    renderTourOrHelpOverlay(root, uiState);
    renderChrome();
    renderSearchDrawer(root, uiState);
    root.querySelector('.search-input')?.focus?.();
  };

  const closeSearchDrawer = () => {
    uiState.searchOpen = false;
    renderChrome();
    renderSearchDrawer(root, uiState);
  };
  const closeGuideOverlays = () => {
    uiState.helpOpen = false;
    uiState.tourOpen = false;
    renderChrome();
    renderTourOrHelpOverlay(root, uiState);
  };
  const openMainFolio = (elNode, fromSearch = false) => {
    const vi = parseInt(elNode.dataset.vi || '0', 10);
    const pi = parseInt(elNode.dataset.pi || '0', 10);
    const row = uiState.rows.find((r) => r.vi === vi && r.pi === pi);
    if (!row) return;
    if (fromSearch) {
      closeSearchDrawer();
      if (row.version && !row.isOptional) uiState.expandedVersions.add(row.version);
      uiState.regionId = row.regionId || uiState.regionId;
    }
    uiState.focusTarget = { kind: 'main', row };
    uiState.page = 'chapter';
    renderActiveStageAndPage();
  };
  const openCompanionFolio = (elNode, fromSearch = false) => {
    const character = elNode.dataset.character || '';
    if (!character) return;
    if (fromSearch) closeSearchDrawer();
    const activeStep = uiState.activeInfo?.activeCompanion?.character === character ? Number(uiState.activeInfo.activeCompanion.stepIdx) || 0 : 0;
    uiState.focusTarget = { kind: 'companion', character, actIdx: activeStep };
    uiState.page = 'chapter';
    renderActiveStageAndPage();
  };

  store.delegateActions(root, 'click', {
    'close-trail': () => closePlotTrail(),
    'nav-back': () => {
      uiState.page = 'map';
      uiState.view = 'atlas';
      renderActiveStageAndPage();
    },
    'folio-back': () => {
      const row = uiState.focusTarget?.kind === 'main' ? uiState.focusTarget.row : null;
      if (row?.version && !row.isOptional) uiState.expandedVersions.add(row.version);
      uiState.page = 'map';
      renderActiveStageAndPage();
    },
    'folio-prev': () => {
      const nextTarget = resolveAdjacentFolioTarget(uiState.focusTarget, uiState.rows, uiState.companionList, -1);
      if (!nextTarget) return;
      uiState.focusTarget = nextTarget;
      renderActiveStageAndPage();
    },
    'folio-next': () => {
      const nextTarget = resolveAdjacentFolioTarget(uiState.focusTarget, uiState.rows, uiState.companionList, 1);
      if (!nextTarget) return;
      uiState.focusTarget = nextTarget;
      renderActiveStageAndPage();
    },
    'dismiss-notice': () => {
      uiState.dismissedNoticeSig = uiState.currentNoticeSig || '';
      renderNoticeStrip();
    },
    'clear-temp-wb-summaries': () => executeClearTempSummaries(actionCtx),
    'reopen-jump-handoff': () => reopenJumpHandoff({ shadowRoot: root, uiState, ctx: actionCtx }),
    'minimal-scroll-current': () => scrollMinimalToCurrent?.(),
    'select-region': (_e, elNode) => {
      uiState.regionId = elNode.dataset.regionId || 'jin';
      uiState.view = 'region';
      uiState.page = 'map';
      renderActiveStageAndPage();
    },
    'open-companions': () => {
      uiState.page = 'map';
      uiState.view = 'companions';
      renderActiveStageAndPage();
    },
    'locate-current': () => locateCurrentFocus(true),
    'toggle-display-mode': () => {
      uiState.displayMode = uiState.displayMode === 'minimal' ? 'full' : 'minimal';
      saveDisplayMode(uiState.displayMode);
      renderActiveStageAndPage();
    },
    'toggle-version-stack': (_e, elNode) => {
      const ver = elNode.dataset.version || '';
      if (!ver) return;
      const scroller = root.querySelector('.rail') || root.querySelector('.minimal-stage');
      const prevScroll = scroller ? { left: scroller.scrollLeft || 0, top: scroller.scrollTop || 0 } : null;
      const expanding = !uiState.expandedVersions.has(ver);
      if (expanding) uiState.expandedVersions.add(ver);
      else uiState.expandedVersions.delete(ver);
      renderActiveStageAndPage({ preserveScroll: prevScroll, scrollToVersion: expanding ? ver : '' });
    },
    'filter-minimal-region': (_e, elNode) => {
      uiState.minimalRegionFilter = elNode.dataset.regionId || 'all';
      renderActiveStageAndPage();
    },
    'toggle-search': () => {
      if (uiState.searchOpen) closeSearchDrawer();
      else openSearchDrawer();
    },
    'clear-search': () => {
      uiState.searchQuery = '';
      const inputEl = root.querySelector('.search-drawer .search-input');
      if (inputEl) inputEl.value = '';
      renderSearchDrawer(root, uiState);
      root.querySelector('.search-input')?.focus?.();
    },
    'close-search': closeSearchDrawer,
    'search-pick-main': (_e, elNode) => openMainFolio(elNode, true),
    'search-pick-comp': (_e, elNode) => openCompanionFolio(elNode, true),
    'open-help-guide': () => {
      uiState.helpOpen = !uiState.helpOpen;
      if (uiState.helpOpen) {
        uiState.tourOpen = false;
        uiState.searchOpen = false;
        renderSearchDrawer(root, uiState);
      }
      renderChrome();
      renderTourOrHelpOverlay(root, uiState);
    },
    'help-close': closeGuideOverlays,
    'tour-restart': () => {
      uiState.helpOpen = false;
      uiState.tourOpen = true;
      uiState.tourStep = 0;
      renderChrome();
      renderTourOrHelpOverlay(root, uiState);
    },
    'tour-prev': () => {
      uiState.tourStep = Math.max(0, (Number(uiState.tourStep) || 0) - 1);
      renderTourOrHelpOverlay(root, uiState);
    },
    'tour-next': () => {
      const step = Number(uiState.tourStep) || 0;
      if (step < 3) uiState.tourStep = step + 1;
      else {
        saveTourSeen(true);
        uiState.tourOpen = false;
      }
      renderTourOrHelpOverlay(root, uiState);
    },
    'tour-skip': () => {
      saveTourSeen(true);
      uiState.tourOpen = false;
      renderTourOrHelpOverlay(root, uiState);
    },
    'toggle-theme': async () => {
      uiState.darkMode = !uiState.darkMode;
      await saveGlobalSetting(GLOBAL_DARK_MODE_KEY, uiState.darkMode);
      renderChrome();
    },
    'scroll-left': () => root.querySelector('.rail')?.scrollBy({ left: -Math.max(180, root.querySelector('.rail').clientWidth * 0.64), behavior: isReducedMotion() ? 'instant' : 'smooth' }),
    'scroll-right': () => root.querySelector('.rail')?.scrollBy({ left: Math.max(180, root.querySelector('.rail').clientWidth * 0.64), behavior: isReducedMotion() ? 'instant' : 'smooth' }),
    'open-main-folio': (_e, elNode) => openMainFolio(elNode, false),
    'open-companion-folio': (_e, elNode) => openCompanionFolio(elNode, false),
    'filter-companions': (_e, elNode) => {
      uiState.companionFilter = elNode.dataset.filter || 'all';
      renderActiveStageAndPage();
    },
    'switch-ledger-tab': (_e, elNode) => {
      uiState.ledgerTab = elNode.dataset.tab || '分歧';
      renderActiveStageAndPage();
    },
    'start-companion': (_e, elNode) => {
      const character = elNode.dataset.character || '';
      if (character) promptStartCompanion({ shadowRoot: root, character, actIdx: 0, activeInfo: uiState.activeInfo, companionList: uiState.companionList, ctx: actionCtx });
    },
    'dock-start-companion': (_e, elNode) => {
      const character = elNode.dataset.character || '';
      const actIdx = parseInt(elNode.dataset.actIdx || '0', 10) || 0;
      if (character) promptStartCompanion({ shadowRoot: root, character, actIdx, activeInfo: uiState.activeInfo, companionList: uiState.companionList, ctx: actionCtx });
    },
    'exit-companion': () => promptExitCompanion({ shadowRoot: root, activeCompanion: uiState.activeInfo?.activeCompanion, activeMainRow: uiState.activeInfo?.activeMainRow, ctx: actionCtx }),
    'toggle-companion-done': (_e, elNode) => {
      const character = elNode.dataset.character || '';
      if (character) promptToggleCompanionDone({ shadowRoot: root, character, completed: elNode.dataset.completed === 'true', ctx: actionCtx });
    },
    'dock-advance-live': () => promptAdvanceLive({ shadowRoot: root, activeInfo: uiState.activeInfo, companionList: uiState.companionList, statData: uiState.statData, ctx: actionCtx }),
    'dock-review-ai-offer': () => promptReviewAiOffer({ shadowRoot: root, pendingOffer: uiState.activeInfo?.pendingOffer, activeInfo: uiState.activeInfo, statData: uiState.statData, ctx: actionCtx }),
    'dock-jump-this-chapter': (_e, elNode) => {
      const vi = parseInt(elNode.dataset.vi || '0', 10);
      const pi = parseInt(elNode.dataset.pi || '0', 10);
      const row = uiState.rows.find((r) => r.vi === vi && r.pi === pi);
      promptJumpToChapter({ shadowRoot: root, row, defaultPS: false, activeInfo: uiState.activeInfo, storyMap: getStoryMap(), ctx: actionCtx });
    },
    'open-jump-modal': () => promptOpenJumpModal({ shadowRoot: root, storyMap: getStoryMap(), activeInfo: uiState.activeInfo, rows: uiState.rows, ctx: actionCtx }),
    'toggle-postscript': () => promptTogglePostscript({ shadowRoot: root, activeInfo: uiState.activeInfo, ctx: actionCtx }),
    'undo-last-action': () => promptUndoAction({ shadowRoot: root, ctx: actionCtx }),
    'retry-all-images': () => {
      clearBgUrlCache();
      uiState.brokenBgPaths?.clear?.();
      uiState.brokenImageCount = 0;
      retryAllShadowImages(root);
      renderActiveStageAndPage();
      announce('正在重新加载图片资源...');
    },
    'open-statusbar-story': () => {
      const sbApi = getHostWin()?.[ALLOWED_GLOBAL_KEYS.WUWA_STATUS_BAR_READY];
      if (sbApi && typeof sbApi.switchTab === 'function') {
        closePlotTrail();
        sbApi.switchTab('page-story', null, 'theme-purple', { forceExpand: true });
        sbApi.getMountHost?.()?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
      } else {
        announce('请先在最新对话楼层展开状态栏。');
      }
    },
  });

  store.listen(root, 'input', (e) => {
    const target = e.target;
    if (!target?.classList?.contains?.('search-input')) return;
    uiState.searchQuery = target.value || '';
    renderSearchDrawer(root, uiState, { resultsOnly: true });
  });

  const handleKeydown = (e) => {
    if (e.defaultPrevented) return;
    if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.isComposing) {
      if (!uiState.shell?.isConnected || hasOpenModalDialog(root) || isEditableEventTarget(e, root, root.ownerDocument)) return;
      e.preventDefault();
      e.stopPropagation();
      openSearchDrawer();
      return;
    }
    if (e.key !== 'Escape') return;
    if (uiState.searchOpen) {
      e.preventDefault();
      e.stopPropagation();
      closeSearchDrawer();
    } else if (uiState.helpOpen || uiState.tourOpen) {
      e.preventDefault();
      e.stopPropagation();
      closeGuideOverlays();
    }
  };
  store.listen(root, 'keydown', handleKeydown);
  store.listen(uiState.shell, 'keydown', handleKeydown);

  bindShadowImageGuard(root, store, (brokenCnt) => {
    uiState.brokenImageCount = brokenCnt;
    renderNoticeStrip();
  });

  store.listen(uiState.shell, 'cancel', (e) => {
    e.preventDefault();
    if (uiState.searchOpen) closeSearchDrawer();
    else if (uiState.helpOpen || uiState.tourOpen) closeGuideOverlays();
    else if (uiState.page === 'chapter') {
      uiState.page = 'map';
      renderActiveStageAndPage();
    } else {
      closePlotTrail();
    }
  });
}
