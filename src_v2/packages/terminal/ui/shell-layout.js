/**
 * @file shell-layout.js
 * @description 终端主面板外壳控制：明暗双主题联动、外观参数与统一路由器/顶栏装配
 */
import { getHostDoc, getHostWin, isPhoneViewport, PHONE_VIEWPORT, getJQ, safeLocalStorage, apiInsertOrAssignVariables, apiGetChatMessages } from '../core/host-env.js';
import { sharedQueue, uiState, uiHooks } from '../core/state.js';
import { getFxGlobalConfig, getUnreadCounts, saveUnreadCounts } from '../core/storage-config.js';
import { dismissBallNotify } from './ball-notify-bubble.js';
import { dispatchFeixunSync } from '../core/worldbook-sync.js';
import { fxExitBatchMode } from '../core/send-delete.js';
import { LS_THEME } from '../data/cg-embedded-map.js';
import { cgState, writeGlobalCgConfig, refreshAffections } from '../core/cg-store.js';
import { ensureMainlineCharsUnlocked } from '../core/mainline-sync-store.js';
import { renderAllMainlineSmsCards } from '../core/mainline-sms-cards.js';
import { fxApplyTerminalIcon, fxClampBall, syncFloatingBallElevation, updateFloatingBallBadge, fxApplyPanelPosition, fxResetPanelPosition, fxSyncResetPill, initPanelDragAndFloatingBall } from './shell-drag-ball.js';
import { updateGlobalBannerUI, updateCurrentTimeBarUI, fxInitBatteryStatus, fxEditGlobalCurrentTime } from './shell-statusbar.js';
import { resetOverlayStack, setTerminalKeyScope } from './kit/overlay-stack.js';
import { closeAllHdrPopovers, hasBlockingOverlay, closeTopOverlay, focusActiveTerminalSearch } from './kit/overlay.js';
import { OVERLAY_VIEW_MAP, ALL_CTX_HDR_BTNS_SEL, ensureTerminalRoutesRegistered } from './kit/view-routes.js';
import { VIEW_ANIM_CLASSES, armAnimClassCleanup, stripStalePanelAnimations } from './kit/anim-cleanup.js';
import { bindShellHeader, invokeHeaderBackOverride, setHeaderState } from './shell/shell-header.js';
import { animateAppOpen, bindMobileHome, stopHomeMotion, unfoldHome } from './shell/mobile-home.js';
import { releasePhoneScreen } from './shell/phone-screen.js';
import { bindContactDivider, expandSplitContactList } from './shell/desktop-chat.js';
import { isPcCompactMode } from './shell/pc-companion.js';
import { syncPcRailBadges } from './shell/pc-classic-rail.js';
import { bindPcShellFeatures, getNavStackFlags, handleViewportChange, onPcPanelClosed, onPcPanelClosing, onPcPanelOpened, resolveIsClassicMode, resolvePcEscapeAction, resolveRouteTransitionAnim, runPanelRouteMorph, shouldShowHeaderBack, syncPcShellState, syncPcUnifiedRightActions } from './shell/pc-shell-wiring.js';
import { setRouteRenderer, reconcileUiState, goBack as routerGoBack, getCurrentRoute, getNavStack, getRouteDef, onTerminalClose, clearThinkPolling } from './shell/shell-router.js';
import { syncPcDialogHost, closePcDialogHost, isPcDialogOpen } from './shell/pc-dialog-host.js';
import { fxRestoreEmojiPanelToChat } from './emoji-panel-ui.js';
import { syncChatWallpaper } from './chat-appearance.js';
import { computeAppearanceTokens } from './shell/appearance-tokens.js';
import { isPanelShown } from './shell/pc-window-morph.js';

export { fxApplyTerminalIcon, updateFloatingBallBadge, fxApplyPanelPosition, fxResetPanelPosition, fxSyncResetPill, updateGlobalBannerUI, updateCurrentTimeBarUI, focusActiveTerminalSearch, shouldShowHeaderBack };

const dirtyTabs = new Set();
let [closeHideTimer, syncSeq] = [null, 0];

export function markTabsDirty(...keys) { for (const k of keys) if (k) dirtyTabs.add(String(k)); }
export function clearDirtyTabs() { dirtyTabs.clear(); }

export function isPanelVisible() { const p$ = getJQ(); return Boolean(p$ && isPanelShown(p$('#fx-main-panel'))); }

export function fxApplyAppearanceConfig(override) {
  const p$ = getJQ();
  const $panel = p$ ? p$('#fx-main-panel') : null;
  if (!$panel?.length) return;
  const cfg = getFxGlobalConfig();
  const [desktop, isDark, el] = [!isPhoneViewport(), $panel.attr('data-theme') === 'dark', $panel[0]];
  $panel.toggleClass('fx-desktop', desktop);
  const tok = computeAppearanceTokens({
    panelOpacity: override?.panel_opacity ?? cfg.panel_opacity,
    uiFontSize: override?.ui_font_size ?? cfg.ui_font_size,
    panelHeightVh: override?.panel_height_vh ?? cfg.panel_height_vh,
    isDark,
  });
  for (const [k, v] of Object.entries(tok.vars)) el.style.setProperty(k, v);
  el.classList?.toggle?.('fx-is-translucent', tok.translucent);
  el.parentElement?.classList?.toggle?.('fx-backdrop-translucent', tok.translucent);
  el.style.webkitBackdropFilter = el.style.backdropFilter = tok.backdropFilter;
  for (const h of [el.parentElement, getHostDoc()?.getElementById?.('cg-viewer'), uiState.floatingBall?.[0]]) {
    if (h?.style) { h.style.setProperty('--fx-font-scale', tok.vars['--fx-font-scale']); h.style.setProperty('--fx-font-size', tok.vars['--fx-font-size']); }
  }
  $panel.toggleClass('fx-classic', syncPcShellState(el, { desktop }).classic);
  if (isPanelShown($panel)) fxApplyPanelPosition();
  fxApplyTerminalIcon(override);
}

export function applyUnifiedTheme(nextTheme, persist = true) {
  const theme = nextTheme === 'dark' ? 'dark' : 'light';
  cgState.theme = theme;
  const p$ = getJQ();
  if (p$) {
    p$('#fx-theme-switch').prop('checked', theme === 'dark');
    p$('#fx-theme-seg [data-action="fx-theme-mode"]').each(function () { const on = p$(this).attr('data-val') === theme; p$(this).toggleClass('on', on).attr('aria-pressed', String(on)); });
    p$('#fx-main-panel, .fx-set-scope').attr('data-theme', theme);
    uiState.floatingBall?.attr('data-theme', theme);
    stripStalePanelAnimations(p$('#fx-main-panel')[0]); fxApplyAppearanceConfig();
  }
  renderAllMainlineSmsCards(false);
  uiHooks.syncRadioTheme?.(theme);
  if (persist) {
    try { safeLocalStorage()?.setItem(LS_THEME, theme); } catch { /* ignore */ }
    apiInsertOrAssignVariables({ fx_theme_mode: theme }, { type: 'global' }).catch(() => {});
    writeGlobalCgConfig(cgState.cgMap, theme);
  }
}

function renderActiveRoute({ prev, current, def, isFirstNav, viewChanged, prevDepth, params }) {
  const p$ = getJQ(); if (!p$ || !def) return;
  uiHooks.ensureRouteMounted?.(def.id);
  syncChatWallpaper(uiState.activeRootTab === 'feixun' && uiState.activeSubView === 'chat' ? uiState.currentChatChar : '', def.overlayKey === 'set-feixun');
  [def.id, def.rootTab, def.discoverSubView].forEach((k) => k && dirtyTabs.delete(k));
  const $panel = p$('#fx-main-panel');
  const [el, desktop, visible, home] = [$panel[0], !isPhoneViewport(), isPanelShown($panel), def.id === 'mobile:home'];
  const [classic, compactMode] = [resolveIsClassicMode(el, desktop), isPcCompactMode(el, desktop)];
  const [isPcWide, prevHome, prevClassic, prevSplit] = [Boolean(desktop && !compactMode && !home), Boolean(el?.classList?.contains?.('fx-phone-home')), Boolean(el?.classList?.contains?.('fx-classic')), Boolean(el?.classList?.contains?.('fx-split'))];
  const isPcDialog = Boolean(isPcWide && def.pcDialog);
  const baseDef = isPcDialog ? getRouteDef(getNavStack().slice(0, -1).reverse().find((f) => f && f.routeId !== def.id && !getRouteDef(f.routeId)?.pcDialog)?.routeId) : null;
  const nextSplit = Boolean(desktop && !compactMode && el?.querySelector?.('.fx-thread-pages') && (isPcDialog ? (prevSplit || baseDef?.id === 'feixun:list' || baseDef?.id === 'feixun:chat') : (def.id === 'feixun:list' || def.id === 'feixun:chat')));
  const morphOpts = { desktop, visible, isFirstNav, compactMode, prevHome, home, prevClassic, classic, prevSplit, nextSplit, viewChanged };
  if (!home) stopHomeMotion();
  const swipeDir = uiState.pendingTabSwipeDir; uiState.pendingTabSwipeDir = '';
  const willMorph = Boolean(desktop && visible && !isFirstNav && !compactMode && (prevHome !== home || prevClassic !== classic || (!classic && prevSplit !== nextSplit)));
  const animCls = resolveRouteTransitionAnim({
    desktop, compactMode, prevRouteId: prev?.routeId || '', nextRouteId: current?.routeId || def.id,
    prevDepth, nextDepth: current.depth, isFirstNav, viewChanged, swipeDir, prevHome, home, willMorph,
    skipEnterAnim: Boolean(params?.skipEnterAnim || def.id === 'radio:main' || isPcDialog), isBack: Boolean(params?.isBack),
    inSettingsSplit: Boolean(el?.classList?.contains?.('fx-pc-settings-split')),
  });
  syncFloatingBallElevation(uiState.activeOverlayView === 'set-general' && visible);
  p$('.fx-bottom-tab').each(function () { p$(this).toggleClass('active', p$(this).attr('data-root-tab') === uiState.activeRootTab); });
  p$('.is-swipe-underlay').removeClass('is-swipe-underlay');
  const $v = p$(`#${def.domId}`);
  const applyLayoutAndPosition = () => {
    [['fx-desktop', desktop], ['fx-classic', classic], ['fx-phone-home', home]].forEach(([c, v]) => $panel.toggleClass?.(c, v));
    if (isPcDialog) p$('.fx-view.fx-pc-dialog-view').not(`#${def.domId}`).removeClass(`active ${VIEW_ANIM_CLASSES}`);
    const hostedDialog = Boolean(syncPcDialogHost(el, def, { isPcWide, onBackdropClose: handleHeaderBack }));
    if (hostedDialog) { if (baseDef?.domId) p$(`#${baseDef.domId}`).addClass('active'); $panel.removeClass('fx-rp-detail-hdr'); }
    else if (viewChanged || isFirstNav) p$('.fx-view').removeClass(`active ${VIEW_ANIM_CLASSES}`);
    else { p$('.fx-view').not(`#${def.domId}`).removeClass(`active ${VIEW_ANIM_CLASSES}`); if (params?.skipEnterAnim) $v.removeClass(VIEW_ANIM_CLASSES); }
    if (!def.keepBatchMode && uiState.batchMode) fxExitBatchMode();
    $v.addClass('active');
    const stack = getNavStack(), navFlags = getNavStackFlags(stack, def.id);
    if (!hostedDialog) setHeaderState({
      title: typeof def.getTitle === 'function' ? def.getTitle() : def.title, hideTitle: Boolean(def.hideTitle), animateTitle: viewChanged && !params?.skipEnterAnim,
      visibleSelectors: def.hdrBtns || [], allBtnSelector: ALL_CTX_HDR_BTNS_SEL, actions: typeof def.getActions === 'function' ? def.getActions() : def.actions,
      showBack: shouldShowHeaderBack(def, { desktop, classic, compact: compactMode, hasChatReturn: Boolean(uiState.chatReturnTarget), radioInDetail: Boolean(el?.querySelector?.('#fx-view-radio.fx-radio-detail-open')), ...navFlags }),
      searchPair: def.searchPair || null, immersiveCls: def.immersiveCls || '', panelCls: def.panelCls || '', inNarrowHeader: Boolean(def.inNarrowHeader),
      ...(prevHome !== home ? { suppressTransition: true } : {}),
    });
    if (!hostedDialog && (viewChanged || isFirstNav) && animCls) { void $v[0]?.offsetWidth; $v.addClass(animCls); armAnimClassCleanup($v[0], animCls, 380); }
    const pcState = syncPcShellState(el, { desktop, home, visible, updateScrim: true, navStackLen: stack.length, routeId: hostedDialog && baseDef?.id ? baseDef.id : def.id });
    p$('#fx-bottom-tabs').css('display', classic && def.showTabs && !navFlags.isStacked && (!desktop || pcState.compact) ? 'flex' : 'none');
    if ((pcState.splitChanged || prevHome !== home || prevClassic !== classic) && visible) fxApplyPanelPosition();
    if (home) uiHooks.renderMobileHome?.();
    def.onRender?.(p$, current);
  };
  runPanelRouteMorph(el, applyLayoutAndPosition, morphOpts);
  if (!desktop && prevHome && !home && !isFirstNav && !params?.skipEnterAnim) animateAppOpen(el, $v[0]);
  syncPcUnifiedRightActions(el);
}

function ensureRouterWired() { ensureTerminalRoutesRegistered(); setRouteRenderer(renderActiveRoute); }

export function syncHeaderAndViews(navOpts = {}) {
  if (!getJQ()) return;
  syncSeq++; ensureRouterWired(); closeAllHdrPopovers(false); fxRestoreEmojiPanelToChat();
  const mode = uiState.pendingNavMode;
  const opts = { ...(uiState.pendingSkipEnterAnim ? { skipEnterAnim: true } : {}), ...navOpts, ...(mode === 'replace' ? { replace: true, push: false } : mode === 'root' ? { root: true, push: false } : {}) };
  uiState.pendingSkipEnterAnim = false; uiState.pendingNavMode = null; reconcileUiState(opts);
}

export function openOverlayView(viewKey, { beforeSync = null, afterSync = null, skipEnterAnim = false, replace = false } = {}) {
  const p$ = getJQ(); if (!p$ || !viewKey) return;
  uiState.overlayReturnView = !replace && uiState.activeOverlayView && uiState.activeOverlayView !== viewKey ? uiState.activeOverlayView : null;
  uiState.activeOverlayView = viewKey;
  uiHooks.ensureRouteMounted?.(`overlay:${viewKey}`);
  if (typeof beforeSync === 'function') beforeSync();
  const scrollEl = OVERLAY_VIEW_MAP[viewKey] ? p$(`#${OVERLAY_VIEW_MAP[viewKey].id} .fx-set-sub-scroll`)[0] : null;
  if (scrollEl) scrollEl.scrollTop = 0;
  syncHeaderAndViews({ ...(skipEnterAnim ? { skipEnterAnim: true } : {}), ...(replace ? { replace: true } : { push: true }) });
  if (typeof afterSync === 'function') afterSync();
  syncPcUnifiedRightActions(p$('#fx-main-panel')[0]);
}

export function handleTerminalEscape() {
  const panel = getHostDoc()?.getElementById?.('fx-main-panel');
  const action = resolvePcEscapeAction(panel);
  if (action === 'ignore') return false;
  if (isPcDialogOpen(panel)) { handleHeaderBack(); return true; }
  const pages = panel?.querySelector?.('.fx-thread-pages');
  if (pages?.classList?.contains?.('fx-drawer-open')) {
    pages.classList.remove('fx-drawer-open');
    for (const b of panel.querySelectorAll?.('[data-action="pc-list-toggle"]') || []) { b.setAttribute('aria-expanded', 'false'); b.setAttribute('title', '展开联系人列表'); b.setAttribute('aria-label', '展开联系人列表'); }
    return true;
  }
  if (!uiState.activeOverlayView && uiHooks.handleRadioBack?.()) return true;
  ensureRouterWired();
  if (action === 'home') { switchRootTab('home', { isBack: true }); return true; }
  if (getNavStack().length > 1 || (action === 'ios' && uiState.activeRootTab !== 'home')) handleHeaderBack();
  else executeCloseTerminal();
  return true;
}

export function handleHeaderBack() {
  if ((hasBlockingOverlay() && closeTopOverlay({ includeTransient: false })) || invokeHeaderBackOverride()) return;
  ensureRouterWired();
  const [prevRoute, hadOverlay] = [getCurrentRoute(), Boolean(uiState.activeOverlayView)];
  const panel = getHostDoc()?.getElementById?.('fx-main-panel');
  const classic = resolveIsClassicMode(panel);
  if (panel?.classList?.contains?.('fx-pc-settings-split') && !getNavStackFlags(getNavStack()).hasNonSettingsCaller) {
    const prev = getNavStack().at(-2) || null;
    if (!prev || prev.routeId === 'me:main' || prev.routeId === 'mobile:settings') { if (!classic) switchRootTab('home', { isBack: true }); return; }
  }
  if (!routerGoBack()) { if (!classic) switchRootTab('home', { isBack: true }); return; }
  const cur = getCurrentRoute();
  if (cur?.routeId === 'feixun:chat' && uiState.currentChatChar) {
    const ck = uiState.currentChatChar, unreads = getUnreadCounts();
    if (unreads[ck]) { unreads[ck] = 0; saveUnreadCounts(unreads).then(() => { updateFloatingBallBadge(); syncPcRailBadges(); }).catch(() => {}); }
    uiHooks.updateChatRelBarUI?.(ck); uiHooks.renderChatMessages?.(ck, false, 1, false);
  } else if (hadOverlay && cur?.routeId === 'feixun:list') uiHooks.buildContactList?.();
  else if (prevRoute?.routeId === 'feixun:add-char' && cur?.routeId === 'feixun:list') {
    if (!isPhoneViewport() && !isPcCompactMode(panel, true) && uiState.currentChatChar) uiHooks.openChat?.(uiState.currentChatChar, { preserveDraft: true });
    else uiHooks.buildContactList?.();
  } else if (prevRoute?.routeId === 'feixun:chat' && cur?.routeId === 'feixun:list') { updateCurrentTimeBarUI(); uiHooks.buildContactList?.(); }
  else if (cur?.routeId === 'cg:main') uiHooks.renderCgTab?.();
}

export function switchSubView(subView, navOpts = {}) {
  clearThinkPolling();
  Object.assign(uiState, { overlayReturnView: null, activeOverlayView: null, activeRootTab: 'feixun', activeSubView: subView });
  syncHeaderAndViews(navOpts);
}

function syncUnauthMask(p$, skip = false) {
  if (!p$) return;
  let unauth = false;
  if (!skip) try {
    const m = String(apiGetChatMessages(0)?.[0]?.message || '');
    unauth = Boolean(m && (m.includes('【鸣潮封面】') || m.includes('data-opening-index-panel') || m.includes('AI_HIDE_OPENING_INDEX_START') || (m.includes('[角色创建与故事开场]') && apiGetChatMessages(-1)?.[0]?.message_id <= 1)));
  } catch { unauth = false; }
  p$('#fx-unauth-mask').css('display', unauth ? 'flex' : 'none');
}
function syncPcPreSettings(panelEl, navOpts = {}) {
  const [before, btn] = [syncSeq, panelEl?.querySelector?.('#fx-me-open-general')];
  if (btn && typeof btn.click === 'function') { if (navOpts?.skipEnterAnim) uiState.pendingSkipEnterAnim = true; try { btn.click(); } finally { uiState.pendingSkipEnterAnim = false; } }
  if (syncSeq === before) syncHeaderAndViews(navOpts);
}

export function switchRootTab(nextTab, navOpts = {}) {
  const panelEl = getHostDoc()?.getElementById?.('fx-main-panel');
  const wasRadioOpen = Boolean(getCurrentRoute()?.routeId === 'radio:main' || panelEl?.getAttribute?.('data-radio-open') === '1' || panelEl?.querySelector?.('#fx-view-radio')?.classList?.contains?.('active'));
  uiHooks.closeRadioIfOpen?.('immediate');
  const [target, hadOverlay] = [validRootTab(nextTab), Boolean(uiState.activeOverlayView)];
  syncUnauthMask(getJQ(), false); clearThinkPolling();
  const nextMeStandalone = Boolean(target === 'me' && navOpts?.standalone);
  const meModeChanged = target === 'me' && Boolean(uiState.meStandalone) !== nextMeStandalone;
  const stackedReset = getNavStack().length > 1 && !navOpts?.push && !navOpts?.fromHome;
  const finalNavOpts = navOpts?.push || navOpts?.fromHome || navOpts?.replace ? navOpts : { root: true, ...navOpts };
  Object.assign(uiState, { overlayReturnView: null, activeOverlayView: null, chatReturnTarget: null, meStandalone: nextMeStandalone });
  if (target === 'feixun') {
    if (uiState.activeRootTab === 'feixun' && uiState.activeSubView === 'list' && !hadOverlay && !wasRadioOpen && !stackedReset && !navOpts?.fromHome && !navOpts?.push) return;
    uiState.activeRootTab = 'feixun'; uiState.currentChatChar = null; uiHooks.renderContactList(finalNavOpts); return;
  }
  if (uiState.activeRootTab === target && !hadOverlay && !wasRadioOpen && !meModeChanged && !stackedReset && !navOpts?.fromHome && !navOpts?.push && (target !== 'discover' || !uiState.activeDiscoverSubView)) return;
  uiState.activeRootTab = target;
  if (target === 'home' || target === 'settings') resetMobileSelection();
  if (target === 'discover') uiState.activeDiscoverSubView = null;
  const pcSetPre = target === 'settings' && !isPhoneViewport() && !isPcCompactMode(panelEl, true);
  if (pcSetPre) { Object.assign(uiState, { activeOverlayView: 'set-general', overlayReturnView: null }); uiHooks.ensureRouteMounted?.('overlay:set-general'); }
  else if (target === 'cg') uiHooks.ensureRouteMounted?.('cg:main');
  dirtyTabs.delete(target);
  if (pcSetPre) syncPcPreSettings(panelEl, finalNavOpts);
  else { syncHeaderAndViews(finalNavOpts); if (target === 'cg') refreshAffections().then(() => uiHooks.renderCgTab()); }
}

function flushDirtyTabsOnOpen(activeTab, didRenderContactList) {
  if (dirtyTabs.delete('header')) updateCurrentTimeBarUI();
  if (dirtyTabs.delete('ball')) { updateFloatingBallBadge(); syncPcRailBadges(); }
  if (dirtyTabs.delete('discover-badge')) { uiHooks.updateDiscoverBadge?.(); uiHooks.refreshOracleDiscoverDot?.(); }
  if (dirtyTabs.delete('checkpoints')) uiHooks.renderCheckpointsMonitor?.();
  if (activeTab === 'feixun' && dirtyTabs.delete('feixun') && !didRenderContactList) {
    if (uiState.activeSubView === 'chat' && uiState.currentChatChar) uiHooks.updateChatRelBarUI?.(uiState.currentChatChar);
    else uiHooks.buildContactList?.();
  } else if (didRenderContactList) dirtyTabs.delete('feixun');
  if (uiState.activeOverlayView === 'wallet' && dirtyTabs.delete('wallet')) uiHooks.renderWalletView?.();
  dirtyTabs.delete(activeTab);
}

function validRootTab(tab) {
  if (tab === 'home' && resolveIsClassicMode()) return 'feixun';
  return ['home', 'settings', 'feixun', 'cg', 'discover', 'me'].includes(tab) ? tab : 'feixun';
}

function resetMobileSelection() {
  uiState.activeDiscoverSubView = null; uiState.activeSubView = 'list'; uiState.currentChatChar = null; uiState.chatReturnTarget = null;
}

export function openTerminalPanel({ tab = 'feixun', cgCharacter = null, skipUnauth = false } = {}) {
  const p$ = getJQ();
  if (!p$) return;
  const $panel = p$('#fx-main-panel');
  const el = $panel[0];
  const wasClosing = Boolean(closeHideTimer) || $panel.hasClass('fx-anim-down');
  if (closeHideTimer) { clearTimeout(closeHideTimer); closeHideTimer = null; }
  $panel.removeClass('fx-anim-down fx-suspended fx-resuming');
  p$('#fx-backdrop').removeClass('fx-backdrop-suspended fx-pc-scrim-out');
  uiHooks.closeRadioIfOpen?.('immediate');
  dismissBallNotify();
  syncUnauthMask(p$, skipUnauth);
  if (cgCharacter && cgState.cgMap.角色[cgCharacter]) {
    cgState.curChar = cgCharacter; cgState.curForm = (cgState.cgMap.角色[cgCharacter].形态 || ['默认'])[0];
  }
  const wasHidden = !isPanelShown($panel);
  clearThinkPolling();
  Object.assign(uiState, { activeOverlayView: null, overlayReturnView: null, meStandalone: false });
  const targetTab = validRootTab(tab);
  if (tab === 'home' || targetTab === 'settings') resetMobileSelection();
  uiState.activeRootTab = targetTab;
  const pcSetPre = targetTab === 'settings' && !isPhoneViewport() && !isPcCompactMode(el, true);
  if (pcSetPre) Object.assign(uiState, { activeOverlayView: 'set-general', overlayReturnView: null });
  const initialRoutes = { cg: 'cg:main', discover: 'discover:main', me: 'me:main', feixun: 'feixun:list', home: 'mobile:home', settings: pcSetPre ? 'overlay:set-general' : 'mobile:settings' };
  uiHooks.ensureRouteMounted?.(initialRoutes[targetTab]);
  uiHooks.onTerminalPanelOpen?.();
  let didRenderContactList = false;
  if (targetTab === 'feixun' && (wasHidden || wasClosing)) { uiState.currentChatChar = null; uiHooks.renderContactList(); didRenderContactList = true; }
  else if (pcSetPre) syncPcPreSettings(el);
  else { syncHeaderAndViews(); if (targetTab === 'cg') refreshAffections().then(() => uiHooks.renderCgTab()); }
  if (wasHidden || wasClosing) {
    $panel.removeClass('fx-anim-up fx-anim-down').css('display', 'flex');
    fxApplyPanelPosition({ reload: true, opening: true }); void el.offsetWidth;
    if (targetTab === 'home' && isPhoneViewport()) unfoldHome(el); else { $panel.addClass('fx-anim-up'); armAnimClassCleanup(el, 'fx-anim-up', 420); }
  }
  onPcPanelOpened(el, targetTab); setTerminalKeyScope(true);
  syncFloatingBallElevation(uiState.activeOverlayView === 'set-general');
  flushDirtyTabsOnOpen(targetTab, didRenderContactList); uiHooks.setRadioPanelVisible?.(true); updateGlobalBannerUI();
}

export async function openTerminalToChat(targetKey, opts = {}) {
  if (!targetKey) return;
  if (!targetKey.startsWith('group_')) await ensureMainlineCharsUnlocked([targetKey]);
  uiState.chatReturnTarget = opts?.returnToMoments ? { type: 'moments', scrollTop: Math.max(0, Number(opts.momentsScrollTop) || 0) }
    : opts?.returnToForum ? { type: 'forum', listScrollTop: Math.max(0, Number(opts.forumListScrollTop) || 0), detailPostId: opts.forumDetailPostId || null, detailScrollTop: Math.max(0, Number(opts.forumDetailScrollTop) || 0) } : null;
  const preserveDraft = opts?.preserveDraft === true && uiState.composerCharKey === targetKey;
  const curId = getCurrentRoute()?.routeId || '';
  if (isPanelVisible() && Boolean(opts?.push || opts?.returnToMoments || opts?.returnToForum || opts?.returnToBounty || (getNavStack().length > 0 && curId && curId !== 'mobile:home' && curId !== 'feixun:list'))) {
    await uiHooks.openChat(targetKey, { preserveDraft, push: true }); return;
  }
  uiState.preserveHomeRoot = !resolveIsClassicMode();
  try { openTerminalPanel({ tab: 'feixun', skipUnauth: false }); } finally { uiState.preserveHomeRoot = false; }
  await uiHooks.openChat(targetKey, { preserveDraft });
}

export async function executeCloseTerminal(opts = {}) {
  stopHomeMotion();
  sharedQueue.maskedCharKey = null; uiState.pendingMomentsScrollTop = null; uiState.pendingForumReturnState = null;
  syncFloatingBallElevation(false); fxSyncResetPill(true); fxExitBatchMode();
  const p$ = getJQ();
  if (!p$) { closePcDialogHost(null); onPcPanelClosed(null); onTerminalClose({ immediate: true }); await dispatchFeixunSync(); return; }
  closeAllHdrPopovers(true); const $panel = p$('#fx-main-panel'); closePcDialogHost($panel[0]);
  const immediate = Boolean(opts?.immediate || getHostWin()?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches || $panel.hasClass('fx-suspended'));
  p$('#fx-backdrop').removeClass('fx-backdrop-suspended');
  if (closeHideTimer) { clearTimeout(closeHideTimer); closeHideTimer = null; }
  const finalizeClose = () => {
    onPcPanelClosed($panel[0]); releasePhoneScreen($panel[0]);
    fxClampBall(); getHostWin()?.requestAnimationFrame?.(() => fxClampBall());
    $panel.hide().removeClass('fx-anim-down fx-suspended fx-resuming').removeAttr('data-radio-open');
    onTerminalClose({ immediate: true }); uiHooks.setRadioPanelVisible?.(false);
    p$('#fx-view-radio').removeClass('active is-exiting is-swiping-back fx-radio-exit-back'); uiState.currentChatChar = null;
  };
  if (immediate) { $panel.removeClass('fx-anim-up fx-anim-down fx-suspended fx-resuming'); finalizeClose(); }
  else { $panel.removeClass('fx-anim-up fx-suspended fx-resuming').addClass('fx-anim-down'); onPcPanelClosing($panel[0]); closeHideTimer = setTimeout(() => { closeHideTimer = null; finalizeClose(); }, $panel.hasClass('fx-desktop') ? 250 : 270); }
  await dispatchFeixunSync();
}

export function bindShellDragAndBall(disposables) {
  const p$ = getJQ(); if (!p$) return;
  const panelEl = p$('#fx-main-panel')[0];
  ensureRouterWired(); bindShellHeader(disposables); bindContactDivider(disposables, panelEl);
  bindMobileHome(disposables, panelEl, switchRootTab, executeCloseTerminal, () => fxEditGlobalCurrentTime(true));
  bindPcShellFeatures(disposables, panelEl, { fxApplyAppearanceConfig, isPanelVisible, syncHeaderAndViews, fxApplyPanelPosition, executeCloseTerminal, switchRootTab, applyUnifiedTheme, openOverlayView });
  initPanelDragAndFloatingBall(disposables, () => openTerminalPanel({ tab: 'home' }));
  const viewport = getHostWin()?.matchMedia?.(PHONE_VIEWPORT);
  if (viewport?.addEventListener) disposables.listen(viewport, 'change', () => handleViewportChange(panelEl, { fxApplyAppearanceConfig, isPanelVisible, syncHeaderAndViews, fxApplyPanelPosition, switchRootTab }));
  fxApplyTerminalIcon();
  p$('#fx-bottom-tabs').on('mousedown', '.fx-bottom-tab', (e) => e.preventDefault()).on('click', '.fx-bottom-tab', function () { switchRootTab(p$(this).attr('data-root-tab')); });
  p$('#fx-back-btn').on('click', (e) => {
    e.stopPropagation();
    if (p$('#fx-main-panel').hasClass('fx-split') && !uiState.chatReturnTarget && !getNavStackFlags(getNavStack()).hasPushedChatCaller) {
      if (!resolveIsClassicMode(panelEl)) { switchRootTab('home', { isBack: true }); return; }
      if (uiState.activeSubView === 'chat' && expandSplitContactList(panelEl)) return;
    }
    handleHeaderBack();
  });
  p$('#fx-float-close-btn, #fx-ios-home-close-btn').on('click', (e) => { e.stopPropagation(); if (closeHideTimer) return; resetOverlayStack('panel_close'); executeCloseTerminal(); });
  disposables.listen(panelEl, 'click', () => setTerminalKeyScope(true), true);
  p$('#fx-theme-switch').on('change', function () { applyUnifiedTheme(p$(this).is(':checked') ? 'dark' : 'light', true); });
  p$('#fx-unauth-close-btn').on('click', () => executeCloseTerminal());
  p$('#fx-header-time').on('click', (e) => { e.stopPropagation(); fxEditGlobalCurrentTime(); });
  disposables.listen(getHostWin(), 'wuwa:terminal', (ev) => { ev.preventDefault(); openTerminalPanel({ tab: ev?.detail?.tab || 'feixun', skipUnauth: false }); });
  disposables.add(() => { if (closeHideTimer) { clearTimeout(closeHideTimer); closeHideTimer = null; } });
  fxInitBatteryStatus(disposables); updateCurrentTimeBarUI(); updateFloatingBallBadge();
}
