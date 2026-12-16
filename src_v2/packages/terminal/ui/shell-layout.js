/**
 * @file shell-layout.js
 * @description 终端主面板外壳控制：明暗双主题联动、外观参数与统一路由器/顶栏装配
 */
import { getHostWin, isPhoneViewport, PHONE_VIEWPORT, getJQ, safeLocalStorage, apiInsertOrAssignVariables, apiGetChatMessages } from '../core/host-env.js';
import { sharedQueue, uiState, uiHooks } from '../core/state.js';
import { getFxGlobalConfig, getUnreadCounts, saveUnreadCounts } from '../core/storage-config.js';
import { dismissBallNotify } from './ball-notify-bubble.js';
import { dispatchFeixunSync } from '../core/worldbook-sync.js';
import { fxExitBatchMode } from '../core/send-delete.js';
import { LS_THEME } from '../data/cg-embedded-map.js';
import { cgState, writeGlobalCgConfig, refreshAffections } from '../core/cg-store.js';
import { ensureMainlineCharsUnlocked } from '../core/mainline-sync-store.js';
import { renderAllMainlineSmsCards } from '../core/mainline-sms-cards.js';
import { fxApplyTerminalIcon, syncFloatingBallElevation, updateFloatingBallBadge, fxApplyPanelPosition, fxResetPanelPosition, initPanelDragAndFloatingBall } from './shell-drag-ball.js';
import { updateGlobalBannerUI, updateCurrentTimeBarUI, fxInitBatteryStatus, fxEditGlobalCurrentTime } from './shell-statusbar.js';
import { resetOverlayStack } from './kit/overlay-stack.js';
import { closeAllHdrPopovers, hasBlockingOverlay, closeTopOverlay } from './kit/overlay.js';
import { OVERLAY_VIEW_MAP, ALL_CTX_HDR_BTNS_SEL, ensureTerminalRoutesRegistered } from './kit/view-routes.js';
import { bindShellHeader, invokeHeaderBackOverride, setHeaderState } from './shell/shell-header.js';
import { bindMobileHome, stopHomeMotion, unfoldHome, usesClassicHome } from './shell/mobile-home.js';
import { syncIconOptions } from './shell/app-icons.js';
import { bindPhoneExit, releasePhoneScreen } from './shell/phone-screen.js';
import { bindContactDivider, syncDesktopChat } from './shell/desktop-chat.js';
import { setRouteRenderer, reconcileUiState, goBack as routerGoBack, getCurrentRoute, getNavStack, onTerminalClose, clearThinkPolling } from './shell/shell-router.js';
import { fxRestoreEmojiPanelToChat } from './emoji-panel-ui.js';
import { syncChatWallpaper } from './chat-appearance.js';

export { fxApplyTerminalIcon, updateFloatingBallBadge, fxApplyPanelPosition, fxResetPanelPosition, updateGlobalBannerUI, updateCurrentTimeBarUI };

const FEATURE_SUB_OVERLAYS = new Set(['set-feixun', 'set-moments', 'set-forum', 'set-bounty', 'set-oracle', 'set-radio']);
const APPEAR_SLOTS = [
  ['--fx-bg', '#1e2026', '30, 32, 38', '#f5f6fa', '245, 246, 250', 0], ['--fx-header-bg', '#16181d', '22, 24, 29', '#ffffff', '255, 255, 255', 1],
  ['--fx-input-bg', '#1a202c', '26, 32, 44', '#ffffff', '255, 255, 255', 1], ['--fx-list-item-bg', '#262c36', '38, 44, 54', '#ffffff', '255, 255, 255', 0],
];
const dirtyTabs = new Set();
let closeHideTimer = null;

export function markTabsDirty(...keys) {
  for (const k of keys) if (k) dirtyTabs.add(String(k));
}

export function clearDirtyTabs() {
  dirtyTabs.clear();
}

const clampInt = (val, min, max, fb) => Math.max(min, Math.min(max, Math.round(typeof val === 'number' ? val : fb)));

export function isPanelVisible() {
  const p$ = getJQ();
  return Boolean(p$ && p$('#fx-main-panel').is(':visible'));
}

export function fxApplyAppearanceConfig(override) {
  const p$ = getJQ();
  const $panel = p$ ? p$('#fx-main-panel') : null;
  if (!$panel?.length) return;
  const cfg = getFxGlobalConfig();
  const alpha = +(clampInt(override?.panel_opacity, 50, 100, cfg.panel_opacity) / 100).toFixed(2);
  const subAlpha = +Math.min(1, alpha + 0.04).toFixed(2);
  const fontSize = clampInt(override?.ui_font_size, 11, 20, cfg.ui_font_size);
  const heightVh = clampInt(override?.panel_height_vh, 55, 100, cfg.panel_height_vh);
  const desktop = !isPhoneViewport();
  $panel.toggleClass('fx-desktop', desktop);
  const isDark = $panel.attr('data-theme') === 'dark';
  const el = $panel[0];
  const vars = {
    '--fx-panel-alpha': String(alpha), '--fx-solid-bg': isDark ? '#1e2026' : '#f5f6fa',
    '--fx-radio-bg': isDark ? (alpha >= 1 ? '#0c0c0f' : `rgba(12, 12, 15, ${alpha})`) : (alpha >= 1 ? '#ffffff' : `rgba(255, 255, 255, ${alpha})`),
    '--fx-font-size': `${fontSize}px`, '--fx-font-scale': (fontSize / 13).toFixed(4),
    '--fx-panel-vh': `${heightVh}vh`, '--fx-panel-dvh': `${heightVh}dvh`,
    '--fx-panel-max-h': `${heightVh}vh`, '--fx-panel-max-dh': `${heightVh}dvh`,
  };
  for (const [prop, dHex, dRgb, lHex, lRgb, useSub] of APPEAR_SLOTS) {
    vars[prop] = alpha >= 1 ? (isDark ? dHex : lHex) : `rgba(${isDark ? dRgb : lRgb}, ${useSub ? subAlpha : alpha})`;
  }
  for (const [k, v] of Object.entries(vars)) el.style.setProperty(k, v);
  el.style.backdropFilter = alpha < 1 ? 'blur(18px)' : 'none';
  el.style.webkitBackdropFilter = el.style.backdropFilter;
  syncDesktopChat(el, desktop && !usesClassicHome(el, desktop));
  if ($panel.is(':visible')) fxApplyPanelPosition();
  fxApplyTerminalIcon(override);
}

export function applyUnifiedTheme(nextTheme, persist = true) {
  const theme = nextTheme === 'dark' ? 'dark' : 'light';
  cgState.theme = theme;
  const p$ = getJQ();
  if (p$) {
    p$('#fx-theme-switch').prop('checked', theme === 'dark');
    p$('#fx-main-panel, .fx-set-scope').attr('data-theme', theme);
    uiState.floatingBall?.attr('data-theme', theme);
    fxApplyAppearanceConfig();
  }
  renderAllMainlineSmsCards(false);
  uiHooks.syncRadioTheme?.(theme);
  if (persist) {
    try { safeLocalStorage()?.setItem(LS_THEME, theme); } catch { /* ignore */ }
    apiInsertOrAssignVariables({ fx_theme_mode: theme }, { type: 'global' }).catch(() => {});
    writeGlobalCgConfig(cgState.cgMap, theme);
  }
}

function renderActiveRoute({ current, def, isFirstNav, viewChanged, prevDepth, params }) {
  const p$ = getJQ();
  if (!p$ || !def) return;
  uiHooks.ensureRouteMounted?.(def.id);
  const inChat = uiState.activeRootTab === 'feixun' && uiState.activeSubView === 'chat';
  syncChatWallpaper(inChat ? uiState.currentChatChar : '', def.overlayKey === 'set-feixun');
  dirtyTabs.delete(def.id);
  if (def.rootTab) dirtyTabs.delete(def.rootTab);
  if (def.discoverSubView) dirtyTabs.delete(def.discoverSubView);
  const $panel = p$('#fx-main-panel');
  const desktop = !isPhoneViewport();
  const classic = usesClassicHome($panel[0], desktop);
  const home = def.id === 'mobile:home';
  if (!home) stopHomeMotion();
  $panel.toggleClass('fx-desktop', desktop);
  $panel.toggleClass('fx-classic', classic);
  $panel.toggleClass('fx-phone-home', home);
  $panel.toggleClass('fx-phone-settings', def.id === 'mobile:settings');
  const swipeDir = uiState.pendingTabSwipeDir;
  uiState.pendingTabSwipeDir = '';
  const tabAnim = swipeDir === 'next' ? 'fx-anim-tab-next' : swipeDir === 'prev' ? 'fx-anim-tab-prev' : 'fx-anim-tab-in';
  const skipEnterAnim = Boolean(params?.skipEnterAnim || def.id === 'radio:main');
  const animCls = isFirstNav || !viewChanged || skipEnterAnim ? '' : current.depth > prevDepth ? 'fx-anim-slide-in' : current.depth < prevDepth ? 'fx-anim-slide-back' : tabAnim;
  syncFloatingBallElevation(uiState.activeOverlayView === 'set-general' && $panel.is(':visible'));
  p$('.fx-bottom-tab').each(function () { p$(this).toggleClass('active', p$(this).attr('data-root-tab') === uiState.activeRootTab); });
  p$('.is-swipe-underlay').removeClass('is-swipe-underlay');
  const animClasses = 'fx-anim-fade-up fx-anim-slide-in fx-anim-slide-back fx-anim-tab-in fx-anim-tab-next fx-anim-tab-prev';
  const $v = p$(`#${def.domId}`);
  if (viewChanged || isFirstNav) {
    p$('.fx-view').removeClass(`active ${animClasses}`);
    if (!def.keepBatchMode && uiState.batchMode) fxExitBatchMode();
    $v.addClass('active');
    if (animCls && !home) { void $v[0]?.offsetWidth; $v.addClass(animCls); }
  } else {
    p$('.fx-view').not(`#${def.domId}`).removeClass(`active ${animClasses}`);
    if (!def.keepBatchMode && uiState.batchMode) fxExitBatchMode();
    $v.addClass('active');
  }
  setHeaderState({
    title: typeof def.getTitle === 'function' ? def.getTitle() : def.title, hideTitle: Boolean(def.hideTitle),
    animateTitle: viewChanged, visibleSelectors: def.hdrBtns || [], allBtnSelector: ALL_CTX_HDR_BTNS_SEL,
    actions: typeof def.getActions === 'function' ? def.getActions() : def.actions,
    showBack: def.showTabs ? !classic : undefined,
    searchPair: def.searchPair || null, immersiveCls: def.immersiveCls || '',
    panelCls: def.panelCls || '', inNarrowHeader: Boolean(def.inNarrowHeader),
  });
  p$('#fx-bottom-tabs').css('display', classic && def.showTabs ? 'flex' : 'none');
  if (syncDesktopChat($panel[0], desktop && !classic) && $panel.is(':visible')) fxApplyPanelPosition();
  if (home) uiHooks.renderMobileHome?.();
  if (typeof def.onRender === 'function') def.onRender(p$, current);
}

function ensureRouterWired() { ensureTerminalRoutesRegistered(); setRouteRenderer(renderActiveRoute); }

export function syncHeaderAndViews() {
  if (!getJQ()) return;
  ensureRouterWired();
  closeAllHdrPopovers(true);
  fxRestoreEmojiPanelToChat();
  reconcileUiState();
}

export function openOverlayView(viewKey, { beforeSync = null, afterSync = null } = {}) {
  const p$ = getJQ();
  if (!p$ || !viewKey) return;
  uiState.overlayReturnView = uiState.activeOverlayView === 'set-features' && FEATURE_SUB_OVERLAYS.has(viewKey) ? 'set-features' : null;
  uiState.activeOverlayView = viewKey;
  uiHooks.ensureRouteMounted?.(`overlay:${viewKey}`);
  if (typeof beforeSync === 'function') beforeSync();
  const meta = OVERLAY_VIEW_MAP[viewKey];
  const scrollEl = meta ? p$(`#${meta.id} .fx-set-sub-scroll`)[0] : null;
  if (scrollEl) scrollEl.scrollTop = 0;
  syncHeaderAndViews();
  if (typeof afterSync === 'function') afterSync();
}

export function handleTerminalEscape() {
  ensureRouterWired();
  if (getNavStack().length > 1 || uiState.activeRootTab !== 'home') handleHeaderBack();
  else executeCloseTerminal();
  return true;
}

export function handleHeaderBack() {
  if ((hasBlockingOverlay() && closeTopOverlay({ includeTransient: false })) || invokeHeaderBackOverride()) return;
  ensureRouterWired();
  const [prevRoute, hadOverlay] = [getCurrentRoute(), Boolean(uiState.activeOverlayView)];
  const classic = usesClassicHome();
  if (!routerGoBack()) {
    if (classic && uiState.activeRootTab !== 'settings') return executeCloseTerminal();
    return switchRootTab('home');
  }
  const cur = getCurrentRoute();
  // 两种桌面的设置入口不同。切换后直接回新首页，避免退到没有入口的旧页面。
  if (prevRoute?.routeId === 'overlay:set-general' &&
      cur?.routeId === (classic ? 'mobile:settings' : 'me:main')) return switchRootTab('home');
  if (hadOverlay && !uiState.activeOverlayView && uiState.activeRootTab === 'feixun') {
    if (uiState.activeSubView === 'chat' && uiState.currentChatChar) {
      const ck = uiState.currentChatChar;
      const unreads = getUnreadCounts();
      if (unreads[ck]) { unreads[ck] = 0; saveUnreadCounts(unreads).then(() => updateFloatingBallBadge()).catch(() => {}); }
      uiHooks.renderChatMessages(ck, false, 1, false);
    } else if (uiState.activeSubView === 'list') uiHooks.buildContactList();
  } else if (prevRoute?.routeId === 'feixun:chat' && cur?.routeId === 'feixun:list') { updateCurrentTimeBarUI(); uiHooks.buildContactList(); }
}

export function switchSubView(subView) {
  clearThinkPolling();
  uiState.overlayReturnView = null;
  uiState.activeOverlayView = null;
  uiState.activeRootTab = 'feixun';
  uiState.activeSubView = subView;
  syncHeaderAndViews();
}

function syncUnauthMask(p$, skip = false) {
  if (!p$) return;
  let unauth = false;
  if (!skip) {
    try {
      const firstMsg = String(apiGetChatMessages(0)?.[0]?.message || '');
      unauth = Boolean(firstMsg && (firstMsg.includes('【鸣潮封面】') || firstMsg.includes('data-opening-index-panel') || firstMsg.includes('AI_HIDE_OPENING_INDEX_START') || (firstMsg.includes('[角色创建与故事开场]') && apiGetChatMessages(-1)?.[0]?.message_id <= 1)));
    } catch { unauth = false; }
  }
  p$('#fx-unauth-mask').css('display', unauth ? 'flex' : 'none');
}

export function switchRootTab(nextTab) {
  uiHooks.closeRadioIfOpen?.('immediate');
  const target = validRootTab(nextTab);
  syncUnauthMask(getJQ(), false);
  clearThinkPolling();
  const hadOverlay = Boolean(uiState.activeOverlayView);
  uiState.overlayReturnView = null;
  uiState.activeOverlayView = null;
  uiState.chatReturnTarget = null;
  if (target === 'feixun') {
    if (uiState.activeRootTab === 'feixun' && uiState.activeSubView === 'list' && !hadOverlay) return;
    uiState.activeRootTab = 'feixun'; uiState.currentChatChar = null; uiHooks.renderContactList(); return;
  }
  if (uiState.activeRootTab === target && !hadOverlay && (target !== 'discover' || !uiState.activeDiscoverSubView)) return;
  uiState.activeRootTab = target;
  if (target === 'home' || target === 'settings') resetMobileSelection();
  if (target === 'discover') uiState.activeDiscoverSubView = null;
  if (target === 'cg') uiHooks.ensureRouteMounted?.('cg:main');
  dirtyTabs.delete(target);
  syncHeaderAndViews();
  if (target === 'cg') refreshAffections().then(() => uiHooks.renderCgTab());
}

function flushDirtyTabsOnOpen(activeTab, didRenderContactList) {
  if (dirtyTabs.delete('header')) updateCurrentTimeBarUI();
  if (dirtyTabs.delete('ball')) updateFloatingBallBadge();
  if (dirtyTabs.delete('discover-badge')) { uiHooks.updateDiscoverBadge?.(); uiHooks.refreshOracleDiscoverDot?.(); }
  if (dirtyTabs.delete('checkpoints')) uiHooks.renderCheckpointsMonitor?.();
  if (activeTab === 'feixun' && dirtyTabs.delete('feixun') && !didRenderContactList) {
    if (uiState.activeSubView === 'chat' && uiState.currentChatChar) uiHooks.updateChatRelBarUI?.(uiState.currentChatChar);
    else uiHooks.buildContactList?.();
  } else if (didRenderContactList) {
    dirtyTabs.delete('feixun');
  }
  if (uiState.activeOverlayView === 'wallet' && dirtyTabs.delete('wallet')) uiHooks.renderWalletView?.();
  dirtyTabs.delete(activeTab);
}

function validRootTab(tab) {
  if (tab === 'home' && usesClassicHome()) return 'feixun';
  return ['home', 'settings', 'feixun', 'cg', 'discover', 'me'].includes(tab) ? tab : 'feixun';
}

function resetMobileSelection() {
  uiState.activeDiscoverSubView = null;
  uiState.activeSubView = 'list';
  uiState.currentChatChar = null;
  uiState.chatReturnTarget = null;
}

export function openTerminalPanel({ tab = 'feixun', cgCharacter = null, skipUnauth = false } = {}) {
  const p$ = getJQ();
  if (!p$) return;
  const $panel = p$('#fx-main-panel');
  const wasClosing = Boolean(closeHideTimer) || $panel.hasClass('fx-anim-down');
  if (closeHideTimer) { clearTimeout(closeHideTimer); closeHideTimer = null; }
  $panel.removeClass('fx-anim-down');
  uiHooks.closeRadioIfOpen?.('immediate');
  dismissBallNotify();
  syncUnauthMask(p$, skipUnauth);
  if (cgCharacter && cgState.cgMap.角色[cgCharacter]) {
    cgState.curChar = cgCharacter; cgState.curForm = (cgState.cgMap.角色[cgCharacter].形态 || ['默认'])[0];
  }
  const wasHidden = $panel.is(':hidden');
  clearThinkPolling();
  uiState.activeOverlayView = null;
  uiState.overlayReturnView = null;
  const targetTab = validRootTab(tab);
  if (tab === 'home' || targetTab === 'settings') resetMobileSelection();
  uiState.activeRootTab = targetTab;
  const initialRoutes = { cg: 'cg:main', discover: 'discover:main', me: 'me:main', feixun: 'feixun:list', home: 'mobile:home', settings: 'mobile:settings' };
  uiHooks.ensureRouteMounted?.(initialRoutes[targetTab]);
  uiHooks.onTerminalPanelOpen?.();
  let didRenderContactList = false;
  if (targetTab === 'feixun' && (wasHidden || wasClosing)) {
    uiState.currentChatChar = null;
    uiHooks.renderContactList();
    didRenderContactList = true;
  } else {
    syncHeaderAndViews();
    if (targetTab === 'cg') refreshAffections().then(() => uiHooks.renderCgTab());
  }
  if (wasHidden || wasClosing) {
    $panel.removeClass('fx-anim-up fx-anim-down').css('display', 'flex');
    fxApplyPanelPosition({ reload: true, opening: true });
    void $panel[0].offsetWidth;
    if (targetTab === 'home') unfoldHome($panel[0]);
    else $panel.addClass('fx-anim-up');
  }
  flushDirtyTabsOnOpen(targetTab, didRenderContactList);
  uiHooks.setRadioPanelVisible?.(true);
  updateGlobalBannerUI();
}

export async function openTerminalToChat(targetKey, opts = {}) {
  if (!targetKey) return;
  if (!targetKey.startsWith('group_')) await ensureMainlineCharsUnlocked([targetKey]);
  uiState.chatReturnTarget = opts?.returnToMoments ? { type: 'moments', scrollTop: Math.max(0, Number(opts.momentsScrollTop) || 0) }
    : opts?.returnToForum ? { type: 'forum', listScrollTop: Math.max(0, Number(opts.forumListScrollTop) || 0), detailPostId: opts.forumDetailPostId || null, detailScrollTop: Math.max(0, Number(opts.forumDetailScrollTop) || 0) } : null;
  const preserveDraft = opts?.preserveDraft === true && uiState.composerCharKey === targetKey;
  openTerminalPanel({ tab: 'feixun', skipUnauth: false });
  await uiHooks.openChat(targetKey, { preserveDraft });
}

export async function executeCloseTerminal() {
  stopHomeMotion();
  sharedQueue.maskedCharKey = null; uiState.pendingMomentsScrollTop = null; uiState.pendingForumReturnState = null;
  syncFloatingBallElevation(false);
  fxExitBatchMode();
  const p$ = getJQ();
  if (!p$) { onTerminalClose({ immediate: true }); await dispatchFeixunSync(); return; }
  closeAllHdrPopovers(true);
  const $panel = p$('#fx-main-panel').removeClass('fx-anim-up').addClass('fx-anim-down');
  if (closeHideTimer) clearTimeout(closeHideTimer);
  closeHideTimer = setTimeout(() => {
    closeHideTimer = null;
    releasePhoneScreen();
    $panel.hide().removeClass('fx-anim-down').removeAttr('data-radio-open');
    onTerminalClose({ immediate: true });
    uiHooks.setRadioPanelVisible?.(false);
    p$('#fx-view-radio').removeClass('active is-exiting is-swiping-back fx-radio-exit-back');
    uiState.currentChatChar = null;
  }, 270);
  await dispatchFeixunSync();
}

export function bindShellDragAndBall(disposables) {
  const p$ = getJQ();
  if (!p$) return;
  ensureRouterWired();
  bindShellHeader(disposables);
  bindContactDivider(disposables, p$('#fx-main-panel')[0]);
  bindMobileHome(disposables, p$('#fx-main-panel')[0], switchRootTab, executeCloseTerminal, () => fxEditGlobalCurrentTime(true));
  initPanelDragAndFloatingBall(disposables, () => openTerminalPanel({ tab: 'home' }));
  const viewport = getHostWin()?.matchMedia?.(PHONE_VIEWPORT);
  if (viewport?.addEventListener) disposables.listen(viewport, 'change', () => {
    // 两端共享导航。跨过宽度分界时只换外框和位置，保留当前会话与草稿。
    fxApplyAppearanceConfig();
    if (viewport.matches && uiState.activeOverlayView === 'set-general') syncIconOptions(p$('#fx-main-panel')[0]);
    if (isPanelVisible() && !uiState.activeOverlayView) {
      if (uiState.activeRootTab === 'home' && usesClassicHome(p$('#fx-main-panel')[0])) switchRootTab('home');
      else if (getNavStack().length === 1) syncHeaderAndViews();
    }
    if (isPanelVisible()) fxApplyPanelPosition({ reload: true });
  });
  fxApplyTerminalIcon();
  p$('#fx-bottom-tabs').on('mousedown', '.fx-bottom-tab', (e) => e.preventDefault()).on('click', '.fx-bottom-tab', function () { switchRootTab(p$(this).attr('data-root-tab')); });
  p$('#fx-back-btn').on('click', (e) => {
    e.stopPropagation();
    if (p$('#fx-main-panel').hasClass('fx-split') && !uiState.chatReturnTarget) switchRootTab('home');
    else handleHeaderBack();
  });
  p$('#fx-float-close-btn').on('click', (e) => { e.stopPropagation(); executeCloseTerminal(); });
  bindPhoneExit(disposables, p$('#fx-main-panel')[0], p$('#fx-phone-exit')[0], () => {
    if (closeHideTimer || !isPhoneViewport()) return;
    resetOverlayStack('panel_close');
    executeCloseTerminal();
  });
  p$('#fx-theme-switch').on('change', function () { applyUnifiedTheme(p$(this).is(':checked') ? 'dark' : 'light', true); });
  p$('#fx-unauth-close-btn').on('click', () => executeCloseTerminal());
  p$('#fx-header-time').on('click', (e) => { e.stopPropagation(); fxEditGlobalCurrentTime(); });
  disposables.listen(getHostWin(), 'wuwa:terminal', (ev) => { ev.preventDefault(); openTerminalPanel({ tab: ev?.detail?.tab || 'feixun', skipUnauth: false }); });
  disposables.add(() => { if (closeHideTimer) { clearTimeout(closeHideTimer); closeHideTimer = null; } });
  fxInitBatteryStatus(disposables);
  updateCurrentTimeBarUI();
  updateFloatingBallBadge();
}
