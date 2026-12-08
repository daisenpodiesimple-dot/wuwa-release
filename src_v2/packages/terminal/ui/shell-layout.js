/**
 * @file shell-layout.js
 * @description 终端主面板外壳控制：明暗双主题联动、外观参数与统一路由器/顶栏装配
 */
import { getHostWin, getJQ, safeLocalStorage, apiInsertOrAssignVariables, apiGetChatMessages } from '../core/host-env.js';
import { sharedQueue, uiState, uiHooks } from '../core/state.js';
import { getFxGlobalConfig, getUnreadCounts, saveUnreadCounts } from '../core/storage-config.js';
import { dismissBallNotify } from './ball-notify-bubble.js';
import { dispatchFeixunSync } from '../core/worldbook-sync.js';
import { fxExitBatchMode } from '../core/send-delete.js';
import { LS_THEME } from '../data/cg-embedded-map.js';
import { cgState, writeGlobalCgConfig, refreshAffections } from '../core/cg-store.js';
import { ensureMainlineCharsUnlocked } from '../core/mainline-sync-store.js';
import { renderAllMainlineSmsCards } from '../core/mainline-sms-cards.js';
import { fxApplyTerminalIcon, syncFloatingBallElevation, updateFloatingBallBadge, fxSyncResetPill, fxApplyPanelPosition, fxResetPanelPosition, initPanelDragAndFloatingBall } from './shell-drag-ball.js';
import { updateGlobalBannerUI, updateCurrentTimeBarUI, fxInitBatteryStatus, fxEditGlobalCurrentTime } from './shell-statusbar.js';
import { closeAllHdrPopovers, hasBlockingOverlay, closeTopOverlay } from './kit/overlay.js';
import { OVERLAY_VIEW_MAP, ALL_CTX_HDR_BTNS_SEL, ensureTerminalRoutesRegistered } from './kit/view-routes.js';
import { bindShellHeader, invokeHeaderBackOverride, setHeaderState } from './shell/shell-header.js';
import { setRouteRenderer, reconcileUiState, goBack as routerGoBack, getCurrentRoute, onTerminalClose, clearThinkPolling } from './shell/shell-router.js';
import { fxRestoreEmojiPanelToChat } from './emoji-panel-ui.js';

export { fxApplyTerminalIcon, updateFloatingBallBadge, fxSyncResetPill, fxApplyPanelPosition, fxResetPanelPosition, updateGlobalBannerUI, updateCurrentTimeBarUI };

const FEATURE_SUB_OVERLAYS = new Set(['set-feixun', 'set-moments', 'set-forum', 'set-bounty', 'set-oracle', 'set-radio']);
const APPEAR_SLOTS = [
  ['--fx-bg', '#1e2026', '30, 32, 38', '#f5f6fa', '245, 246, 250', 0], ['--fx-header-bg', '#16181d', '22, 24, 29', '#ffffff', '255, 255, 255', 1],
  ['--fx-input-bg', '#1a202c', '26, 32, 44', '#ffffff', '255, 255, 255', 1], ['--fx-list-item-bg', '#262c36', '38, 44, 54', '#ffffff', '255, 255, 255', 0],
];
let closeHideTimer = null;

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
  const hideBackdrop = typeof override?.hide_backdrop === 'boolean' ? override.hide_backdrop : Boolean(cfg.hide_backdrop);
  const isDark = $panel.attr('data-theme') === 'dark';
  const el = $panel[0];
  const vars = {
    '--fx-panel-alpha': String(alpha), '--fx-solid-bg': isDark ? '#1e2026' : '#f5f6fa',
    '--fx-radio-bg': isDark ? (alpha >= 1 ? '#0c0c0f' : `rgba(12, 12, 15, ${alpha})`) : (alpha >= 1 ? '#ffffff' : `rgba(255, 255, 255, ${alpha})`),
    '--fx-font-size': `${fontSize}px`, '--fx-font-scale': (fontSize / 13).toFixed(4),
    '--fx-panel-vh': `${heightVh}vh`, '--fx-panel-max-h': `${heightVh}vh`,
  };
  for (const [prop, dHex, dRgb, lHex, lRgb, useSub] of APPEAR_SLOTS) {
    vars[prop] = alpha >= 1 ? (isDark ? dHex : lHex) : `rgba(${isDark ? dRgb : lRgb}, ${useSub ? subAlpha : alpha})`;
  }
  for (const [k, v] of Object.entries(vars)) el.style.setProperty(k, v);
  el.style.backdropFilter = alpha < 1 ? 'blur(18px)' : 'none';
  el.style.webkitBackdropFilter = el.style.backdropFilter;
  $panel.toggleClass('fx-no-backdrop', hideBackdrop);
  p$('#fx-float-close-btn').css('display', hideBackdrop ? 'inline-flex' : 'none');
  if ($panel.is(':visible')) {
    p$('#fx-backdrop').toggleClass('fx-backdrop-show', !hideBackdrop);
    fxApplyPanelPosition({ hideBackdrop });
  } else fxSyncResetPill(true);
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

function renderActiveRoute({ current, def, isFirstNav, viewChanged, prevDepth }) {
  const p$ = getJQ();
  if (!p$ || !def) return;
  const $panel = p$('#fx-main-panel');
  const swipeDir = uiState.pendingTabSwipeDir;
  uiState.pendingTabSwipeDir = '';
  const tabAnim = swipeDir === 'next' ? 'fx-anim-tab-next' : swipeDir === 'prev' ? 'fx-anim-tab-prev' : 'fx-anim-tab-in';
  const animCls = isFirstNav || !viewChanged ? '' : current.depth > prevDepth ? 'fx-anim-slide-in' : current.depth < prevDepth ? 'fx-anim-slide-back' : tabAnim;
  syncFloatingBallElevation(uiState.activeOverlayView === 'set-general' && $panel.is(':visible'));
  p$('.fx-bottom-tab').each(function () { p$(this).toggleClass('active', p$(this).attr('data-root-tab') === uiState.activeRootTab); });
  p$('.fx-view').not('.is-radio-overlay').removeClass('active fx-anim-fade-up fx-anim-slide-in fx-anim-slide-back fx-anim-tab-in fx-anim-tab-next fx-anim-tab-prev');
  if (!def.keepBatchMode && uiState.batchMode) fxExitBatchMode();
  const $v = p$(`#${def.domId}`).addClass('active');
  if (animCls) { void $v[0]?.offsetWidth; $v.addClass(animCls); }
  const hideBd = Boolean(getFxGlobalConfig().hide_backdrop);
  $panel.toggleClass('fx-no-backdrop', hideBd);
  setHeaderState({
    title: typeof def.getTitle === 'function' ? def.getTitle() : def.title, hideTitle: Boolean(def.hideTitle),
    animateTitle: viewChanged, visibleSelectors: def.hdrBtns || [], allBtnSelector: ALL_CTX_HDR_BTNS_SEL,
    floatCloseVisible: hideBd, searchPair: def.searchPair || null, immersiveCls: def.immersiveCls || '',
    panelCls: def.panelCls || '', inNarrowHeader: Boolean(def.inNarrowHeader),
  });
  if (def.showTabs) p$('#fx-bottom-tabs').css('display', 'flex'); else p$('#fx-bottom-tabs').hide();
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
  if (typeof beforeSync === 'function') beforeSync();
  const meta = OVERLAY_VIEW_MAP[viewKey];
  const scrollEl = meta ? p$(`#${meta.id} .fx-set-sub-scroll`)[0] : null;
  if (scrollEl) scrollEl.scrollTop = 0;
  syncHeaderAndViews();
  if (typeof afterSync === 'function') afterSync();
}

export function handleHeaderBack() {
  if ((hasBlockingOverlay() && closeTopOverlay({ includeTransient: false })) || invokeHeaderBackOverride() || uiHooks.handleRadioBack?.()) return;
  ensureRouterWired();
  const [prevRoute, hadOverlay] = [getCurrentRoute(), Boolean(uiState.activeOverlayView)];
  if (!routerGoBack()) { uiState.chatReturnTarget = null; uiState.currentChatChar = null; uiHooks.renderContactList(); return; }
  const cur = getCurrentRoute();
  if (hadOverlay && !uiState.activeOverlayView && uiState.activeRootTab === 'feixun') {
    if (uiState.activeSubView === 'chat' && uiState.currentChatChar) {
      const ck = uiState.currentChatChar;
      const unreads = getUnreadCounts();
      if (unreads[ck]) { unreads[ck] = 0; saveUnreadCounts(unreads).then(() => updateFloatingBallBadge()).catch(() => {}); }
      uiHooks.renderChatMessages(ck, false, 1, false);
    } else if (uiState.activeSubView === 'list') uiHooks.buildContactList();
  } else if (prevRoute?.routeId === 'feixun:chat' && cur?.routeId === 'feixun:list') uiHooks.renderContactList();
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
  uiHooks.closeRadioIfOpen?.('back');
  const target = ['feixun', 'cg', 'discover', 'me'].includes(nextTab) ? nextTab : 'feixun';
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
  if (target === 'discover') uiState.activeDiscoverSubView = null;
  syncHeaderAndViews();
  if (target === 'cg') refreshAffections().then(() => uiHooks.renderCgTab());
}

export function openTerminalPanel({ tab = 'feixun', cgCharacter = null, skipUnauth = false } = {}) {
  const p$ = getJQ();
  if (!p$) return;
  if (closeHideTimer) { clearTimeout(closeHideTimer); closeHideTimer = null; }
  uiHooks.closeRadioIfOpen?.('back');
  dismissBallNotify();
  syncUnauthMask(p$, skipUnauth);
  if (cgCharacter && cgState.cgMap.角色[cgCharacter]) {
    cgState.curChar = cgCharacter; cgState.curForm = (cgState.cgMap.角色[cgCharacter].形态 || ['默认'])[0];
  }
  const cfg = getFxGlobalConfig();
  const $panel = p$('#fx-main-panel');
  const wasHidden = $panel.is(':hidden');
  if (wasHidden) {
    p$('#fx-backdrop').toggleClass('fx-backdrop-show', !cfg.hide_backdrop);
    p$('#fx-float-close-btn').css('display', cfg.hide_backdrop ? 'inline-flex' : 'none');
    $panel.removeClass('fx-anim-up fx-anim-down').css('display', 'flex');
    fxApplyPanelPosition({ reload: true });
    void $panel[0].offsetWidth;
    $panel.addClass('fx-anim-up');
  }
  clearThinkPolling();
  uiState.activeOverlayView = null;
  uiState.activeRootTab = ['feixun', 'cg', 'discover', 'me'].includes(tab) ? tab : 'feixun';
  if (uiState.activeRootTab === 'feixun' && wasHidden) { uiState.currentChatChar = null; uiHooks.renderContactList(); }
  else { syncHeaderAndViews(); if (uiState.activeRootTab === 'cg') refreshAffections().then(() => uiHooks.renderCgTab()); }
  updateGlobalBannerUI();
}

export async function openTerminalToChat(targetKey, opts = {}) {
  if (!targetKey) return;
  if (!targetKey.startsWith('group_')) await ensureMainlineCharsUnlocked([targetKey]);
  uiState.chatReturnTarget = opts?.returnToMoments ? { type: 'moments', scrollTop: Math.max(0, Number(opts.momentsScrollTop) || 0) }
    : opts?.returnToForum ? { type: 'forum', listScrollTop: Math.max(0, Number(opts.forumListScrollTop) || 0), detailPostId: opts.forumDetailPostId || null, detailScrollTop: Math.max(0, Number(opts.forumDetailScrollTop) || 0) } : null;
  openTerminalPanel({ tab: 'feixun', skipUnauth: false });
  await uiHooks.openChat(targetKey);
}

export async function executeCloseTerminal() {
  onTerminalClose();
  sharedQueue.maskedCharKey = null; uiState.pendingMomentsScrollTop = null; uiState.pendingForumReturnState = null;
  syncFloatingBallElevation(false);
  await dispatchFeixunSync();
  const p$ = getJQ();
  if (!p$) return;
  closeAllHdrPopovers(true);
  const $panel = p$('#fx-main-panel').removeClass('fx-anim-up').addClass('fx-anim-down');
  p$('#fx-backdrop').removeClass('fx-backdrop-show');
  fxSyncResetPill(true);
  if (closeHideTimer) clearTimeout(closeHideTimer);
  closeHideTimer = setTimeout(() => {
    closeHideTimer = null;
    $panel.hide().removeClass('fx-anim-down').removeAttr('data-radio-open');
    p$('#fx-view-radio').removeClass('active is-exiting fx-radio-exit-back');
  }, 270);
  uiState.currentChatChar = null;
  fxExitBatchMode();
}

export function bindShellDragAndBall(disposables) {
  const p$ = getJQ();
  if (!p$) return;
  ensureRouterWired();
  bindShellHeader(disposables);
  initPanelDragAndFloatingBall(disposables, openTerminalPanel);
  fxApplyTerminalIcon();
  p$('#fx-bottom-tabs').on('mousedown', '.fx-bottom-tab', (e) => e.preventDefault()).on('click', '.fx-bottom-tab', function () { switchRootTab(p$(this).attr('data-root-tab')); });
  p$('#fx-back-btn').on('click', (e) => { e.stopPropagation(); handleHeaderBack(); });
  p$('#fx-float-close-btn').on('click', (e) => { e.stopPropagation(); executeCloseTerminal(); });
  p$('#fx-theme-switch').on('change', function () { applyUnifiedTheme(p$(this).is(':checked') ? 'dark' : 'light', true); });
  p$('#fx-backdrop, #fx-unauth-close-btn').on('click', () => executeCloseTerminal());
  p$('#fx-panel-reset-pill').on('click', (e) => { e.stopPropagation(); fxResetPanelPosition(true); });
  p$('#fx-header-time').on('click', (e) => { e.stopPropagation(); fxEditGlobalCurrentTime(); });
  disposables.listen(getHostWin(), 'wuwa:terminal', (ev) => { ev.preventDefault(); openTerminalPanel({ tab: ev?.detail?.tab || 'feixun', skipUnauth: false }); });
  disposables.add(() => { if (closeHideTimer) { clearTimeout(closeHideTimer); closeHideTimer = null; } });
  fxInitBatteryStatus(disposables);
  updateCurrentTimeBarUI();
  updateFloatingBallBadge();
}
