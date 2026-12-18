/**
 * @file ui/shell/pc-shell-wiring.js
 * @description PC 模式外壳装配与外观/路由同步助手（保持 shell-layout.js 精简 <= 390L）
 */

import { getHostDoc, isPhoneViewport } from '../../core/host-env.js';
import { uiHooks, uiState } from '../../core/state.js';
import { setDesktopHome, setPhoneHome, usesClassicHome } from './mobile-home.js';
import { syncDesktopChat } from './desktop-chat.js';
import { fxBallViewport } from './panel-geometry.js';
import { bindMorphGuard, cancelPanelMorph, isPanelMorphing, morphPanelGeometry, shouldMorphPanelRoute } from './pc-window-morph.js';
import {
  applyPcCompanionSheldDock, beginPcBackdropScrimExit, bindPcCompanionControls, bindTerminalReturnHandoff,
  clearPcCompanionSheldDock, getNextPcWindowMode, getPcCompanionMode, isPcCompactMode, isPcCompanionActive,
  setPcCompanionMode, syncHomeModeDataset, syncPcBackdropScrim, syncPcCompanionUi,
} from './pc-companion.js';
import { bindPcClassicRail, syncPcClassicRail, syncPcRailBadges } from './pc-classic-rail.js';
import { beginMobileBackdropExit, bindMobileModeControls, setMobileModePopoverOpen, syncMobileBackdropScrim, syncMobileModeUi } from './mobile-window-mode.js';
import { SETTINGS_PC_KEY_SET, bindPcSettingsAndChrome, closePcRailPopover, syncPcSettingsSplit, syncPcTitlebarInfo } from './pc-settings-split.js';
import { fxSyncResetPill } from '../shell-drag-ball.js';
import { playHomeModeTransition, stripStalePanelAnimations } from '../kit/anim-cleanup.js';
import { setConditionalVisible } from '../kit/conditional-fold.js';
import { syncPanelHeaderHeight } from '../kit/media.js';
import { getCurrentRoute, getNavStack, rebaseNavStackForLayout } from './shell-router.js';
import { getNavStackFlags, isSettingsStackFrame, shouldShowHeaderBack } from './nav-topology.js';

export { getNavStackFlags, shouldShowHeaderBack };

const PC_PEER_ROUTES = new Set([
  'mobile:home', 'mobile:settings', 'feixun:list', 'cg:main',
  'discover:main', 'discover:moments', 'discover:forum', 'discover:bounty', 'discover:oracle',
  'me:main', 'radio:main',
]);

function moveBeforeOrPrepend(parent, node, ref) {
  if (!parent || !node) return;
  if (ref && ref.parentNode === parent) {
    if (ref.previousSibling === node) return;
    if (typeof ref.before === 'function') { ref.before(node); return; }
    if (typeof parent.insertBefore === 'function') { parent.insertBefore(node, ref); return; }
  }
  if (parent.firstChild === node) return;
  if (typeof parent.prepend === 'function') { parent.prepend(node); return; }
  if (typeof parent.insertBefore === 'function') { parent.insertBefore(node, parent.firstChild || null); return; }
  parent.appendChild?.(node);
}

function moveAfterOrAppend(parent, node, ref) {
  if (!parent || !node) return;
  if (ref && ref.parentNode === parent) {
    if (ref.nextSibling === node) return;
    if (typeof ref.after === 'function') { ref.after(node); return; }
    if (typeof parent.insertBefore === 'function') { parent.insertBefore(node, ref.nextSibling || null); return; }
  }
  if (node.parentNode !== parent) parent.appendChild?.(node);
}

/** 同步统一 44px 顶栏右侧应用动作可见标记（仅当存在实际可见的非关闭动作按钮时绘制竖分隔线） */
export function syncPcUnifiedRightActions(panel = getHostDoc()?.getElementById?.('fx-main-panel')) {
  if (isPanelMorphing(panel)) return false;
  const hdrRight = panel?.querySelector?.('.fx-header-right');
  if (!hdrRight?.classList) return false;
  const unified = Boolean(panel.classList?.contains?.('fx-pc-unified-bar'));
  let hasVisible = false;
  if (unified) {
    const win = panel.ownerDocument?.defaultView || globalThis;
    const getCS = typeof win?.getComputedStyle === 'function' ? (el) => win.getComputedStyle(el) : null;
    for (const child of hdrRight.children || []) {
      if (String(child?.tagName || '').toUpperCase() !== 'BUTTON' || child.id === 'fx-float-close-btn') continue;
      if (child.hidden || child.hasAttribute?.('hidden') || child.style?.display === 'none') continue;
      if (getCS) {
        try { if (getCS(child)?.display === 'none') continue; } catch { /* ignore */ }
      }
      hasVisible = true;
      break;
    }
  }
  if (hdrRight.classList.contains('has-right-actions') !== hasVisible) {
    hdrRight.classList.toggle('has-right-actions', hasVisible);
  }
  return hasVisible;
}

/** PC 宽屏非分栏统一 44px 单行顶栏 DOM 融合与严格逆向还原（与 fx-split 共享 #fx-back-btn 槽位 0） */
export function syncPcUnifiedBar(panel, unified, { split = Boolean(panel?.classList?.contains?.('fx-split')) } = {}) {
  if (!panel?.querySelector) return false;
  const on = Boolean(unified && !split);
  panel.classList?.toggle?.('fx-pc-unified-bar', on);
  const [titlebar, winLeft, winRight] = ['#fx-pc-titlebar', '#fx-pc-win-left', '#fx-pc-win-right'].map((s) => panel.querySelector(s));
  const [hdrMain, hdrLeft, hdrCenter, hdrRight, backBtn] = ['.fx-header-main', '.fx-header-left', '.fx-header-center', '.fx-header-right', '#fx-back-btn'].map((s) => panel.querySelector(s));
  if (on) {
    if (backBtn && winLeft) {
      const anchor = winLeft.querySelector?.('#fx-pc-list-expand') || winLeft.querySelector?.('.fx-window-title') || winLeft.querySelector?.('#fx-pc-win-profile');
      moveBeforeOrPrepend(winLeft, backBtn, anchor);
    }
    if (hdrCenter && titlebar) {
      const grab = titlebar.querySelector?.('.fx-pc-win-grab');
      if (grab) moveAfterOrAppend(titlebar, hdrCenter, grab);
      else moveBeforeOrPrepend(titlebar, hdrCenter, winRight);
    }
    if (hdrRight && winRight) {
      const weather = winRight.querySelector?.('#fx-pc-win-weather') || winRight.querySelector?.('#fx-pc-companion-btn');
      moveBeforeOrPrepend(winRight, hdrRight, weather);
    }
    syncPcUnifiedRightActions(panel);
    return true;
  }
  if (!split && backBtn && hdrLeft && backBtn.parentNode !== hdrLeft) hdrLeft.appendChild?.(backBtn);
  if (hdrMain) {
    if (hdrCenter && hdrCenter.parentNode !== hdrMain) moveAfterOrAppend(hdrMain, hdrCenter, hdrLeft);
    if (hdrRight && hdrRight.parentNode !== hdrMain) moveAfterOrAppend(hdrMain, hdrRight, hdrCenter || hdrLeft);
  }
  syncPcUnifiedRightActions(panel);
  return false;
}

/** PC 紧凑模式（float/left/right）与移动端内联状态栏关闭按钮 DOM 迁移及严格逆向还原 */
export function syncPcCompactBar(panel, compact, { mobileClose = false } = {}) {
  if (!panel?.querySelector) return false;
  const on = Boolean(compact);
  panel.classList?.toggle?.('fx-pc-compact-bar', on);
  const [statusbar, winRight, timeEl, iconsEl, compBtn, closeBtn] = [
    '.fx-statusbar', '#fx-pc-win-right', '#fx-header-time', '.fx-status-icons', '#fx-pc-companion-btn', '#fx-ios-home-close-btn',
  ].map((s) => panel.querySelector(s));
  if ((on || mobileClose) && statusbar) {
    if (compBtn) (timeEl && timeEl.parentNode === statusbar ? moveAfterOrAppend(statusbar, compBtn, timeEl) : moveBeforeOrPrepend(statusbar, compBtn, iconsEl || null));
    if (closeBtn) (iconsEl && iconsEl.parentNode === statusbar ? moveAfterOrAppend(statusbar, closeBtn, iconsEl) : statusbar.appendChild?.(closeBtn));
    return on;
  }
  if (winRight) {
    const anchor = winRight.querySelector?.('#fx-pc-cc-btn') || winRight.querySelector?.('#fx-pc-win-weather');
    if (compBtn && compBtn.parentNode !== winRight) moveAfterOrAppend(winRight, compBtn, anchor);
    if (closeBtn && closeBtn.parentNode !== winRight) moveAfterOrAppend(winRight, closeBtn, compBtn || anchor);
  }
  return false;
}

/** 同步 PC 宽屏灵动岛左侧锚点（紧贴 #fx-pc-win-profile 右侧 +8px，并严格避让居中标题与右边界） */
export function syncPcWideIslandAnchor(panel = getHostDoc()?.getElementById?.('fx-main-panel')) {
  if (!panel?.style || isPanelMorphing(panel)) return 0;
  if (!panel.classList?.contains?.('fx-pc-wide')) { panel.style.removeProperty?.('--fx-island-left'); return 0; }
  const classic = panel.classList.contains('fx-pc-classic');
  const [minLeft, fallback] = [classic ? 72 : 12, classic ? 168 : 136];
  const pRect = panel.getBoundingClientRect?.();
  const pProf = panel.querySelector?.('#fx-pc-win-profile')?.getBoundingClientRect?.();
  const aRect = pProf && pProf.width > 0 ? pProf : panel.querySelector?.('#fx-pc-win-left')?.getBoundingClientRect?.();
  if (!pRect || !aRect || pRect.width <= 0 || aRect.width <= 0) { panel.style.setProperty('--fx-island-left', `${fallback}px`); return fallback; }
  let left = Math.round(aRect.right - pRect.left + 8);
  const cRect = panel.querySelector?.('#fx-pc-titlebar .fx-header-center')?.getBoundingClientRect?.();
  if (cRect && cRect.width > 0) {
    const maxBeforeTitle = Math.floor(cRect.left - pRect.left - 92 - 10);
    if (maxBeforeTitle >= minLeft) left = Math.min(left, maxBeforeTitle);
  }
  const expW = Math.min(340, Math.max(240, Math.round(pRect.width - 20)));
  left = Math.max(minLeft, Math.min(left, Math.max(minLeft, Math.floor(pRect.width - expW - 12))));
  panel.style.setProperty('--fx-island-left', `${left}px`);
  return left;
}

/** 判断当前设备/面板是否启用经典桌面 */
export function resolveIsClassicMode(panel = getHostDoc()?.getElementById?.('fx-main-panel'), desktop = !isPhoneViewport()) {
  if (panel?.dataset) return syncHomeModeDataset(panel, desktop) === 'classic';
  return usesClassicHome(panel, desktop);
}

const isPcSettingsRoute = (id) => id === 'me:main' || (String(id).startsWith('overlay:') && SETTINGS_PC_KEY_SET.has(String(id).slice(8)));

/** 统一计算视图切换动效类：PC 宽屏平级微抬淡入/设置切页轻淡，手机与 PC 紧凑模式统一 240ms 方向推拉与回主屏缩放 */
export function resolveRouteTransitionAnim({
  desktop = false, compactMode = false, prevRouteId = '', nextRouteId = '', prevDepth = 0, nextDepth = 0,
  isFirstNav = false, viewChanged = false, skipEnterAnim = false, swipeDir = '',
  prevHome = false, home = false, willMorph = false, isBack = false, inSettingsSplit = false,
} = {}) {
  const wasRail = Boolean(uiState.pendingRailSwitch);
  uiState.pendingRailSwitch = false;
  if (isFirstNav || !viewChanged || skipEnterAnim || willMorph) return '';
  if (home) return prevHome ? '' : 'fx-nav-home-return';
  const desktopWide = Boolean(desktop && !compactMode);
  if (desktopWide) {
    if (inSettingsSplit && !prevHome && isPcSettingsRoute(nextRouteId)) return 'fx-anim-set-switch';
    const isSettingsMeDrill = (prevRouteId === 'mobile:settings' && nextRouteId === 'me:main')
      || (prevRouteId === 'me:main' && nextRouteId === 'mobile:settings');
    const isPeerSwitch = wasRail || (PC_PEER_ROUTES.has(prevRouteId) && PC_PEER_ROUTES.has(nextRouteId) && !isSettingsMeDrill);
    if (isPeerSwitch) return 'fx-anim-peer-in';
    if (isBack || nextDepth < prevDepth) return 'fx-anim-slide-back';
    if (nextDepth > prevDepth) return 'fx-anim-slide-in';
    return 'fx-anim-peer-in';
  }
  if (prevHome && !home) return desktop ? 'fx-nav-push' : '';
  if (isBack || nextDepth < prevDepth) return 'fx-anim-slide-back';
  if (nextDepth > prevDepth) return 'fx-anim-slide-in';
  return swipeDir === 'next' ? 'fx-anim-tab-next' : swipeDir === 'prev' ? 'fx-anim-tab-prev' : 'fx-anim-tab-in';
}

/** 路由切换时按需执行 PC 面板几何平滑变形（iOS 主屏 ↔ 飞讯分栏/子应用） */
export function runPanelRouteMorph(panel, mutateFn, opts = {}) {
  if (!shouldMorphPanelRoute(opts)) { mutateFn(); return false; }
  const settle = () => { syncPanelHeaderHeight(); syncPcWideIslandAnchor(panel); syncPcUnifiedRightActions(panel); };
  const started = morphPanelGeometry(panel, mutateFn, {
    contracting: Boolean(!opts.prevHome && opts.home), anchorLeft: Boolean(opts.prevHome && !opts.home),
    hasCustomPos: Boolean(uiState.panelCustomPos), vp: fxBallViewport(), contentFade: Boolean(opts.viewChanged && !opts.home), onFinish: settle,
  });
  if (!started) settle();
  return started;
}

const homeGroupShown = new WeakMap();
const collapseAppPaper = (p) => { if (p) { p.open = false; p.classList?.remove?.('is-expanded'); } };
function syncHomeSubGroup(panel, show, immediate) {
  const [sub, paper] = [panel?.querySelector?.('.fx-home-sub-group'), panel?.querySelector?.('#fx-app-paper')];
  if (!sub) { if (!show) collapseAppPaper(paper); setConditionalVisible(panel?.querySelector?.('.fx-home-reset-row'), show, { display: 'flex', immediate }); setConditionalVisible(paper, show, { display: 'block', immediate }); return; }
  const wasOff = homeGroupShown.get(sub) === false || sub.style?.display === 'none' || Boolean(sub.hidden);
  homeGroupShown.set(sub, show); if (show && wasOff) collapseAppPaper(paper);
  setConditionalVisible(sub, show, { display: 'block', immediate, onAfterHide: () => { if (!homeGroupShown.get(sub)) collapseAppPaper(paper); } });
  if (!show && sub.style?.display === 'none') collapseAppPaper(paper);
}

/** 同步 PC 外壳状态（宽屏标记、经典三栏、统一顶栏、窗口模式控件、分栏布局、深栈返回标记与居中遮罩） */
export function syncPcShellState(panel, { desktop = !isPhoneViewport(), home = Boolean(panel?.classList?.contains?.('fx-phone-home')), visible = false, updateScrim = false, navStackLen = getNavStack().length, routeId = '', immediate = false } = {}) {
  const classic = resolveIsClassicMode(panel, desktop);
  const companion = isPcCompanionActive(panel, desktop);
  const compact = isPcCompactMode(panel, desktop);
  const mergedBar = Boolean(desktop && (compact || (home && !classic)));
  const pcWide = Boolean(desktop && !home && !compact);
  const curRouteId = routeId || getCurrentRoute()?.routeId || '';
  panel?.classList?.toggle?.('fx-pc-wide', pcWide);
  syncHomeSubGroup(panel, !classic && panel?.dataset?.homeMode === 'ios', immediate);
  syncPcCompanionUi(panel, desktop); syncMobileModeUi(panel, desktop);
  syncPcClassicRail(panel, { desktop, classic, companion: compact });
  if (!mergedBar) syncPcCompactBar(panel, false, { mobileClose: !desktop });
  const settingsSplit = syncPcSettingsSplit(panel, { desktop, home, routeId: curRouteId });
  const splitChanged = syncDesktopChat(panel, desktop && !compact);
  const split = Boolean(panel?.classList?.contains?.('fx-split'));
  const unifiedBar = syncPcUnifiedBar(panel, pcWide && !split, { split });
  if (mergedBar) syncPcCompactBar(panel, true);
  if (!isPanelMorphing(panel)) { syncPcWideIslandAnchor(panel); syncPanelHeaderHeight(); }
  if (panel?.classList) {
    const stack = getNavStack();
    const { hasNonSettingsCaller, hasPushedChatCaller, isStackedClassicRoot } = getNavStackFlags(stack, curRouteId);
    const radioRoot = curRouteId === 'radio:main' && !panel.querySelector?.('#fx-view-radio.fx-radio-detail-open');
    const deepStack = !radioRoot && Boolean(uiState.chatReturnTarget || hasPushedChatCaller || (settingsSplit ? hasNonSettingsCaller : (classic && isStackedClassicRoot) || navStackLen > 2));
    panel.classList.toggle('fx-has-deep-stack', deepStack);
  }
  if (updateScrim) { syncPcBackdropScrim(panel, { desktop, home, visible }); syncMobileBackdropScrim(panel, { visible }); }
  fxSyncResetPill();
  return { classic, companion, compact, pcWide, unifiedBar, splitChanged, settingsSplit };
}

/** 处理终端 ESC 键优先级（挂起态立即透传给前台世界书/行迹；iOS 分栏/设置双栏一键退出） */
export function resolvePcEscapeAction(panel) {
  if (panel?.classList?.contains?.('fx-suspended')) return 'ignore';
  const [classic, stack] = [resolveIsClassicMode(panel), getNavStack()];
  const { hasNonSettingsCaller, hasPushedChatCaller } = getNavStackFlags(stack);
  if (panel?.classList?.contains?.('fx-pc-settings-split') && !hasNonSettingsCaller) {
    const prev = stack.length >= 2 ? stack[stack.length - 2] : null;
    if (!classic && (!prev || prev.routeId === 'me:main' || prev.routeId === 'mobile:settings')) return 'home';
    if (classic && prev && (prev.routeId === 'me:main' || prev.routeId === 'mobile:settings')) return 'home';
  }
  if (!classic && panel?.classList?.contains?.('fx-split') && !uiState.activeOverlayView && !uiState.chatReturnTarget && !hasPushedChatCaller) return 'home';
  return classic ? 'classic' : 'ios';
}

/** 面板打开后刷新伴随 #sheld 停靠与居中遮罩 */
export function onPcPanelOpened(panel, targetTab) {
  applyPcCompanionSheldDock(panel);
  syncPcBackdropScrim(panel, { desktop: !isPhoneViewport(), home: targetTab === 'home', visible: true });
  syncMobileBackdropScrim(panel, { visible: true }); fxSyncResetPill();
}

/** 面板开始关闭（t=0ms）：立即收起快捷菜单、取消变形、释放 #sheld 停靠并启动居中/手机遮罩同步淡出 */
export function onPcPanelClosing(panel) {
  closePcRailPopover(panel, true); setMobileModePopoverOpen(panel, false, null, { immediate: true });
  cancelPanelMorph(panel, { settle: false }); clearPcCompanionSheldDock(panel?.ownerDocument || getHostDoc());
  if (panel) { beginPcBackdropScrimExit(panel); beginMobileBackdropExit(panel); }
  fxSyncResetPill(true);
}

/** 面板关闭收尾（finalizeClose）：彻底移除居中/手机遮罩与残余态 */
export function onPcPanelClosed(panel) {
  closePcRailPopover(panel, true); setMobileModePopoverOpen(panel, false, null, { immediate: true });
  cancelPanelMorph(panel, { settle: false }); clearPcCompanionSheldDock(panel?.ownerDocument || getHostDoc());
  if (panel) { syncPcBackdropScrim(panel, { visible: false }); syncMobileBackdropScrim(panel, { visible: false }); }
  fxSyncResetPill(true);
}

function rebaseForCurrentLayout(panelEl, forcedMode) {
  const desktop = !isPhoneViewport();
  const activeMode = forcedMode || (panelEl?.dataset ? (resolveIsClassicMode(panelEl, desktop) ? 'classic' : 'ios') : (desktop ? 'classic' : 'ios'));
  const pcWide = Boolean(desktop && !isPcCompactMode(panelEl, desktop));
  const curId = getCurrentRoute()?.routeId || (uiState.activeOverlayView ? `overlay:${uiState.activeOverlayView}` : '');
  const settingsRoute = Boolean((curId !== 'me:main' || !uiState.meStandalone) && (isSettingsStackFrame(curId) || (!curId && uiState.activeRootTab === 'settings')));
  rebaseNavStackForLayout({ mode: activeMode, pcWide, settingsRoute });
  return { desktop, activeMode, pcWide };
}

/** 视口断点切换（PC ↔ 手机）时统一重建导航栈并刷新外观与伴随停靠 */
export function handleViewportChange(panelEl, { fxApplyAppearanceConfig, isPanelVisible, syncHeaderAndViews, fxApplyPanelPosition, switchRootTab } = {}) {
  stripStalePanelAnimations(panelEl);
  const desktop = !isPhoneViewport();
  const activeMode = panelEl?.dataset ? (resolveIsClassicMode(panelEl, desktop) ? 'classic' : 'ios') : (desktop ? 'classic' : 'ios');
  const leavingHomeForClassic = activeMode === 'classic' && uiState.activeRootTab === 'home' && !uiState.activeOverlayView;
  if (!leavingHomeForClassic) rebaseForCurrentLayout(panelEl, activeMode);
  fxApplyAppearanceConfig?.();
  if (!isPanelVisible?.()) return;
  if (leavingHomeForClassic) switchRootTab?.('feixun', { skipEnterAnim: true });
  else syncHeaderAndViews?.({ skipEnterAnim: true, preserveFullscreen: true });
  fxApplyPanelPosition?.({ reload: true });
  applyPcCompanionSheldDock(panelEl);
}

/** 统一装配 PC 窗口模式控件、微信经典左栏与跨包返回监听 */
export function bindPcShellFeatures(disposables, panelEl, handlers) {
  const {
    fxApplyAppearanceConfig, isPanelVisible, syncHeaderAndViews, fxApplyPanelPosition,
    executeCloseTerminal, switchRootTab, applyUnifiedTheme, openOverlayView,
  } = handlers;
  syncHomeModeDataset(panelEl, !isPhoneViewport());
  const settleAfterMorph = () => { syncPanelHeaderHeight(); syncPcWideIslandAnchor(panelEl); syncPcUnifiedRightActions(panelEl); if (isPanelVisible() && !isPhoneViewport()) fxApplyPanelPosition(); };
  const runWithMorph = (fn) => {
    stripStalePanelAnimations(panelEl);
    if (isPanelVisible() && !isPhoneViewport()) {
      if (!morphPanelGeometry(panelEl, fn, { vp: fxBallViewport(), contentFade: false, onFinish: settleAfterMorph })) settleAfterMorph();
    } else fn();
  };
  const onModeChanged = () => {
    stripStalePanelAnimations(panelEl);
    rebaseForCurrentLayout(panelEl);
    fxApplyAppearanceConfig();
    if (isPanelVisible()) { syncHeaderAndViews({ skipEnterAnim: true, preserveFullscreen: true }); fxApplyPanelPosition({ reload: true }); }
  };
  const onHomeModeChanged = (mode) => {
    stripStalePanelAnimations(panelEl);
    const desktop = !isPhoneViewport();
    const activeMode = panelEl?.dataset ? (resolveIsClassicMode(panelEl, desktop) ? 'classic' : 'ios') : (mode === 'classic' ? 'classic' : 'ios');
    const leftHome = uiState.activeRootTab === 'home' && !uiState.activeOverlayView;
    if (activeMode === 'classic' && leftHome) {
      fxApplyAppearanceConfig();
      switchRootTab('feixun', { skipEnterAnim: true });
      if (isPanelVisible()) { fxApplyPanelPosition({ reload: true }); playHomeModeTransition(panelEl, { toMode: activeMode, leftHome, desktop }); }
      return;
    }
    rebaseForCurrentLayout(panelEl, activeMode);
    fxApplyAppearanceConfig();
    if (isPanelVisible()) { syncHeaderAndViews({ skipEnterAnim: true, preserveFullscreen: true }); fxApplyPanelPosition({ reload: true }); playHomeModeTransition(panelEl, { toMode: activeMode, leftHome, desktop }); }
  };
  const switchHomeMode = (nextMode) => {
    const norm = nextMode === 'classic' ? 'classic' : 'ios';
    const desktop = !isPhoneViewport();
    const prevMode = resolveIsClassicMode(panelEl, desktop) ? 'classic' : 'ios';
    if (prevMode === norm) return;
    runWithMorph(() => {
      if (desktop) setDesktopHome(panelEl, norm, true);
      else setPhoneHome(panelEl, norm, true);
      syncHomeModeDataset(panelEl, desktop);
      const radioName = desktop ? 'fx-desktop-home' : 'fx-phone-home';
      for (const r of panelEl?.querySelectorAll?.(`input[name="${radioName}"]`) || []) r.checked = r.value === norm;
      onHomeModeChanged(norm);
    });
  };
  uiHooks.switchHomeMode = switchHomeMode;
  const cycleWindowMode = () => {
    const next = getNextPcWindowMode(getPcCompanionMode(panelEl));
    runWithMorph(() => { setPcCompanionMode(panelEl, next, true); onModeChanged(); });
  };
  bindPcCompanionControls(disposables, panelEl, { runWithMorph, onModeChanged, onHomeModeChanged, onClose: () => executeCloseTerminal() });
  bindMobileModeControls(disposables, panelEl, { onMobileModeChanged: onModeChanged, onClose: () => executeCloseTerminal() });
  const hdrRightEl = panelEl?.querySelector?.('.fx-header-right');
  const MO = panelEl?.ownerDocument?.defaultView?.MutationObserver || globalThis.MutationObserver;
  const hdrGuard = bindMorphGuard(disposables, panelEl, () => syncPcUnifiedRightActions(panelEl));
  if (hdrRightEl && typeof MO === 'function') {
    const mo = new MO(() => (hdrGuard.isMorphing() ? hdrGuard.defer() : syncPcUnifiedRightActions(panelEl)));
    mo.observe(hdrRightEl, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'hidden', 'class'] });
    disposables.add(() => mo.disconnect());
  }
  const RO = panelEl?.ownerDocument?.defaultView?.ResizeObserver || globalThis.ResizeObserver;
  const anchorGuard = bindMorphGuard(disposables, panelEl, () => syncPcWideIslandAnchor(panelEl));
  if (typeof RO === 'function') {
    const targets = ['#fx-pc-win-left', '#fx-pc-win-profile', '#fx-pc-titlebar'].map((s) => panelEl?.querySelector?.(s)).filter(Boolean);
    if (targets.length) {
      const ro = new RO(() => (anchorGuard.isMorphing() ? anchorGuard.defer() : syncPcWideIslandAnchor(panelEl)));
      targets.forEach((t) => ro.observe(t)); disposables.add(() => ro.disconnect());
    }
  }
  bindPcClassicRail(disposables, panelEl, { switchRootTab, applyUnifiedTheme, openOverlayView });
  bindPcSettingsAndChrome(disposables, panelEl, { switchRootTab, applyUnifiedTheme, openOverlayView, syncHeaderAndViews, cycleWindowMode, switchHomeMode });
  bindTerminalReturnHandoff(disposables, panelEl, (detail) => {
    if (detail?.reason === 'navigate-statusbar') { executeCloseTerminal({ immediate: true }); return; }
    syncPcRailBadges(panelEl);
    syncPcTitlebarInfo(panelEl);
    syncPcWideIslandAnchor(panelEl);
    fxSyncResetPill();
  });
  disposables.add(() => {
    if (uiHooks.switchHomeMode === switchHomeMode) uiHooks.switchHomeMode = null;
    cancelPanelMorph(panelEl, { settle: false });
    clearPcCompanionSheldDock(panelEl?.ownerDocument || getHostDoc());
  });
}
