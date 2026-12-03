/**
 * @file shell-layout.js
 * @description 终端主面板外壳控制：明暗双主题联动、高度占比与无遮罩模式、多级视图路由
 */

import {
  getHostWin,
  getJQ,
  safeLocalStorage,
  apiInsertOrAssignVariables,
  apiGetChatMessages,
} from '../core/host-env.js';
import { sharedQueue, uiState, uiHooks } from '../core/state.js';
import { getFxGlobalConfig, getUnreadCounts, saveUnreadCounts } from '../core/storage-config.js';
import { getDisplayName } from '../core/time-quote.js';
import { dispatchFeixunSync } from '../core/worldbook-sync.js';
import { fxExitBatchMode } from '../core/send-delete.js';
import { LS_THEME } from '../data/cg-embedded-map.js';
import { cgState, writeGlobalCgConfig, refreshAffections } from '../core/cg-store.js';
import { ensureMainlineCharsUnlocked } from '../core/mainline-sync-store.js';
import { renderAllMainlineSmsCards } from '../core/mainline-sms-cards.js';
import {
  fxApplyTerminalIcon,
  syncFloatingBallElevation,
  updateFloatingBallBadge,
  fxSyncResetPill,
  fxApplyPanelPosition,
  fxResetPanelPosition,
  initPanelDragAndFloatingBall,
} from './shell-drag-ball.js';
import {
  updateGlobalBannerUI,
  updateCurrentTimeBarUI,
  fxInitBatteryStatus,
  fxEditGlobalCurrentTime,
} from './shell-statusbar.js';
import { closeAllHdrPopovers } from './drag-tabs-helper.js';
import { fxRestoreEmojiPanelToChat } from './emoji-panel-ui.js';

export {
  fxApplyTerminalIcon,
  updateFloatingBallBadge,
  fxSyncResetPill,
  fxApplyPanelPosition,
  fxResetPanelPosition,
  updateGlobalBannerUI,
  updateCurrentTimeBarUI,
};

function clearThinkPolling() {
  if (uiState.thinkPollTimer) {
    clearInterval(uiState.thinkPollTimer);
    uiState.thinkPollTimer = null;
  }
}

export function isPanelVisible() {
  const p$ = getJQ();
  return Boolean(p$ && p$('#fx-main-panel').is(':visible'));
}

export function fxApplyAppearanceConfig(override) {
  const p$ = getJQ();
  if (!p$) return;
  const $panel = p$('#fx-main-panel');
  if (!$panel.length) return;
  const cfg = getFxGlobalConfig();
  const opacityPct = Math.max(50, Math.min(100, Math.round(typeof override?.panel_opacity === 'number' ? override.panel_opacity : cfg.panel_opacity)));
  const fontSize = Math.max(11, Math.min(20, Math.round(typeof override?.ui_font_size === 'number' ? override.ui_font_size : cfg.ui_font_size)));
  const heightVh = Math.max(55, Math.min(100, Math.round(typeof override?.panel_height_vh === 'number' ? override.panel_height_vh : cfg.panel_height_vh)));
  const hideBackdrop = typeof override?.hide_backdrop === 'boolean' ? override.hide_backdrop : Boolean(cfg.hide_backdrop);

  const alpha = +(opacityPct / 100).toFixed(2);
  const subAlpha = +Math.min(1, alpha + 0.04).toFixed(2);
  const isDark = $panel.attr('data-theme') === 'dark';
  const el = $panel[0];
  if (isDark) {
    el.style.setProperty('--fx-bg', alpha >= 1 ? '#1e2026' : `rgba(30, 32, 38, ${alpha})`);
    el.style.setProperty('--fx-header-bg', alpha >= 1 ? '#16181d' : `rgba(22, 24, 29, ${subAlpha})`);
    el.style.setProperty('--fx-input-bg', alpha >= 1 ? '#1a202c' : `rgba(26, 32, 44, ${subAlpha})`);
    el.style.setProperty('--fx-list-item-bg', alpha >= 1 ? '#262c36' : `rgba(38, 44, 54, ${alpha})`);
  } else {
    el.style.setProperty('--fx-bg', alpha >= 1 ? '#f5f6fa' : `rgba(245, 246, 250, ${alpha})`);
    el.style.setProperty('--fx-header-bg', alpha >= 1 ? '#ffffff' : `rgba(255, 255, 255, ${subAlpha})`);
    el.style.setProperty('--fx-input-bg', alpha >= 1 ? '#ffffff' : `rgba(255, 255, 255, ${subAlpha})`);
    el.style.setProperty('--fx-list-item-bg', alpha >= 1 ? '#ffffff' : `rgba(255, 255, 255, ${alpha})`);
  }
  el.style.backdropFilter = alpha < 1 ? 'blur(18px)' : 'none';
  el.style.webkitBackdropFilter = alpha < 1 ? 'blur(18px)' : 'none';
  el.style.setProperty('--fx-font-size', `${fontSize}px`);
  el.style.setProperty('--fx-font-scale', (fontSize / 13).toFixed(4));
  el.style.setProperty('--fx-panel-vh', `${heightVh}vh`);
  el.style.setProperty('--fx-panel-max-h', `${heightVh}vh`);

  p$('#fx-float-close-btn').css('display', hideBackdrop ? 'inline-flex' : 'none');
  if ($panel.is(':visible')) {
    p$('#fx-backdrop').toggleClass('fx-backdrop-show', !hideBackdrop);
    fxApplyPanelPosition({ hideBackdrop });
  } else {
    fxSyncResetPill(true);
  }
  fxApplyTerminalIcon(override);
}

export function applyUnifiedTheme(nextTheme, persist = true) {
  const theme = nextTheme === 'dark' ? 'dark' : 'light';
  cgState.theme = theme;
  const p$ = getJQ();
  if (p$) {
    p$('#fx-theme-switch').prop('checked', theme === 'dark');
    p$('#fx-main-panel').attr('data-theme', theme);
    p$('.fx-set-scope').attr('data-theme', theme);
    if (uiState.floatingBall) uiState.floatingBall.attr('data-theme', theme);
    fxApplyAppearanceConfig();
  }
  renderAllMainlineSmsCards(false);
  if (persist) {
    try { safeLocalStorage()?.setItem(LS_THEME, theme); } catch { /* ignore */ }
    apiInsertOrAssignVariables({ fx_theme_mode: theme }, { type: 'global' }).catch(() => {});
    writeGlobalCgConfig(cgState.cgMap, theme);
  }
}

let lastNavViewId = '';
let lastNavDepth = 0;

function resolveTargetViewInfo() {
  const fromMomentsChat = uiState.chatReturnTarget?.type === 'moments';
  if (uiState.activeOverlayView) {
    const map = {
      'set-general': { id: 'fx-view-set-general', title: '通用设置' },
      'set-feixun': { id: 'fx-view-set-feixun', title: '飞讯设置' },
      'set-moments': { id: 'fx-view-set-moments', title: '动态设置' },
      api: { id: 'fx-view-api', title: '独立 API 设置' },
      about: { id: 'fx-view-about', title: '关于角色卡' },
    };
    const info = map[uiState.activeOverlayView] || { id: 'fx-view-set-general', title: '设置' };
    return { ...info, depth: fromMomentsChat ? 3 : 2 };
  }
  if (uiState.activeRootTab === 'cg') return { id: 'fx-view-cg', title: 'CG图鉴', depth: 0 };
  if (uiState.activeRootTab === 'discover') {
    if (uiState.activeDiscoverSubView === 'moments') {
      return { id: 'fx-view-moments', title: '好友动态', depth: 1 };
    }
    if (uiState.activeDiscoverSubView === 'forum') {
      return { id: 'fx-view-forum', title: '匿名论坛', depth: 1 };
    }
    return { id: 'fx-view-discover', title: '发现', depth: 0 };
  }
  if (uiState.activeRootTab === 'me') return { id: 'fx-view-me', title: '我', depth: 0 };
  const sub = uiState.activeSubView || 'list';
  if (sub === 'chat') {
    return { id: 'fx-view-chat', title: getDisplayName(uiState.currentChatChar || ''), depth: fromMomentsChat ? 2 : 1 };
  }
  if (sub === 'add-char') return { id: 'fx-view-add-char', title: '添加角色', depth: 1 };
  return { id: 'fx-view-list', title: '飞讯', depth: 0 };
}

export function syncHeaderAndViews() {
  const p$ = getJQ();
  if (!p$) return;
  closeAllHdrPopovers(true);
  fxRestoreEmojiPanelToChat();
  const $panel = p$('#fx-main-panel');
  const target = resolveTargetViewInfo();
  $panel.toggleClass('fx-in-chat', target.id === 'fx-view-chat');
  const isFirstNav = !lastNavViewId;
  const viewChanged = lastNavViewId !== target.id;
  const swipeDir = uiState.pendingTabSwipeDir;
  uiState.pendingTabSwipeDir = '';
  const tabAnim = swipeDir === 'next' ? 'fx-anim-tab-next' : swipeDir === 'prev' ? 'fx-anim-tab-prev' : 'fx-anim-tab-in';
  const animCls = isFirstNav || !viewChanged ? '' : target.depth > lastNavDepth ? 'fx-anim-slide-in' : target.depth < lastNavDepth ? 'fx-anim-slide-back' : tabAnim;
  syncFloatingBallElevation(uiState.activeOverlayView === 'set-general' && $panel.is(':visible'));
  lastNavViewId = target.id;
  lastNavDepth = target.depth;

  const wasImmersive = $panel.hasClass('fx-moments-immersive') || $panel.hasClass('fx-forum-immersive');
  const willBeImmersive = target.id === 'fx-view-moments' || target.id === 'fx-view-forum';
  const suppressHdrTrans = wasImmersive !== willBeImmersive;
  if (suppressHdrTrans) $panel.addClass('fx-no-hdr-trans');
  const releaseHdrTrans = () => {
    if (!suppressHdrTrans) return;
    void $panel[0]?.offsetHeight;
    const hw = getHostWin();
    const raf = hw?.requestAnimationFrame || globalThis.requestAnimationFrame || ((fn) => setTimeout(fn, 16));
    raf(() => raf(() => $panel.removeClass('fx-no-hdr-trans')));
  };
  const setHeaderTitle = (nextTitle) => {
    const $t = p$('#fx-header-title');
    const prev = $t.text();
    $t.text(nextTitle);
    if (!suppressHdrTrans && viewChanged && prev !== nextTitle) {
      $t.removeClass('fx-title-swap');
      void $t[0]?.offsetWidth;
      $t.addClass('fx-title-swap');
    }
  };

  p$('.fx-bottom-tab').each(function () {
    p$(this).toggleClass('active', p$(this).attr('data-root-tab') === uiState.activeRootTab);
  });
  p$('.fx-view').removeClass('active fx-anim-fade-up fx-anim-slide-in fx-anim-slide-back fx-anim-tab-in fx-anim-tab-next fx-anim-tab-prev');
  $panel.removeClass('fx-moments-immersive fx-moments-scrolled fx-forum-immersive fx-forum-scrolled fx-forum-in-detail');
  const hideHdr = () => {
    p$('#fx-header-sign, #fx-back-btn, #fx-header-search-btn, #fx-header-plus-btn, #cg-header-search-btn, #cg-header-plus-btn, #fx-chat-more-btn, #fx-moments-search-btn, #fx-moments-plus-btn, #fx-forum-search-btn, #fx-forum-plus-btn').hide();
    p$('#fx-float-close-btn').css('display', getFxGlobalConfig().hide_backdrop ? 'inline-flex' : 'none');
  };
  const activateTarget = () => {
    const $v = p$(`#${target.id}`);
    $v.addClass('active');
    if (animCls) {
      void $v[0]?.offsetWidth;
      $v.addClass(animCls);
    }
  };

  if (uiState.activeOverlayView) {
    if (uiState.batchMode) fxExitBatchMode();
    hideHdr();
    p$('#fx-bottom-tabs').hide();
    p$('#fx-back-btn').show();
    setHeaderTitle(target.title);
    activateTarget();
    releaseHdrTrans();
    return;
  }

  if (uiState.activeRootTab === 'cg') {
    if (uiState.batchMode) fxExitBatchMode();
    activateTarget();
    p$('#fx-bottom-tabs').css('display', 'flex');
    setHeaderTitle(target.title);
    hideHdr();
    p$('#cg-header-search-btn').show().toggleClass('is-active', p$('#cg-search-bar').hasClass('is-open'));
    p$('#cg-header-plus-btn').show();
    releaseHdrTrans();
    return;
  }

  if (uiState.activeRootTab === 'discover') {
    if (uiState.batchMode) fxExitBatchMode();
    hideHdr();
    if (uiState.activeDiscoverSubView === 'moments') {
      activateTarget();
      $panel.addClass('fx-moments-immersive');
      p$('#fx-bottom-tabs').hide();
      setHeaderTitle(target.title);
      p$('#fx-back-btn, #fx-moments-plus-btn').show();
      p$('#fx-moments-search-btn').show().toggleClass('is-active', p$('#fx-mom-search-bar').hasClass('is-open'));
      uiHooks.renderMomentsView();
    } else if (uiState.activeDiscoverSubView === 'forum') {
      activateTarget();
      $panel.addClass('fx-forum-immersive');
      p$('#fx-bottom-tabs').hide();
      setHeaderTitle(target.title);
      p$('#fx-back-btn, #fx-forum-search-btn, #fx-forum-plus-btn').show();
      uiHooks.renderForumView();
    } else {
      activateTarget();
      p$('#fx-bottom-tabs').css('display', 'flex');
      setHeaderTitle(target.title);
      uiHooks.renderDiscoverTab();
    }
    releaseHdrTrans();
    return;
  }

  if (uiState.activeRootTab === 'me') {
    if (uiState.batchMode) fxExitBatchMode();
    hideHdr();
    p$('#fx-bottom-tabs').css('display', 'flex');
    setHeaderTitle(target.title);
    activateTarget();
    uiHooks.renderMeTab();
    releaseHdrTrans();
    return;
  }

  const sub = uiState.activeSubView || 'list';
  if (sub !== 'chat' && uiState.batchMode) fxExitBatchMode();
  activateTarget();
  hideHdr();
  setHeaderTitle(target.title);

  if (sub === 'list') {
    p$('#fx-bottom-tabs').css('display', 'flex');
    p$('#fx-header-search-btn').show().toggleClass('is-active', p$('#fx-list-search-bar').hasClass('is-open'));
    p$('#fx-header-plus-btn').show();
  } else if (sub === 'chat') {
    const ck = uiState.currentChatChar || '';
    const isGroup = ck.startsWith('group_');
    p$('#fx-bottom-tabs').hide();
    p$('#fx-back-btn, #fx-header-sign, #fx-chat-more-btn').show();
    p$('#fx-group-mgr-btn').toggle(isGroup);
    p$('#fx-char-tags-btn').toggle(!isGroup && Boolean(ck));
  } else if (sub === 'add-char') {
    p$('#fx-bottom-tabs').hide();
    p$('#fx-back-btn').show();
  }
  releaseHdrTrans();
}

export function handleHeaderBack() {
  if (uiState.activeOverlayView) {
    clearThinkPolling();
    uiState.activeOverlayView = null;
    syncHeaderAndViews();
    if (uiState.activeRootTab === 'feixun') {
      if (uiState.activeSubView === 'chat' && uiState.currentChatChar) {
        const ck = uiState.currentChatChar;
        const unreads = getUnreadCounts();
        if (unreads[ck]) {
          unreads[ck] = 0;
          saveUnreadCounts(unreads).then(() => updateFloatingBallBadge()).catch(() => {});
        }
        uiHooks.renderChatMessages(ck, false, 1, false);
      } else if (uiState.activeSubView === 'list') {
        uiHooks.buildContactList();
      }
    }
    return;
  }
  if (uiState.activeRootTab === 'discover' && uiState.activeDiscoverSubView === 'moments') {
    uiState.activeDiscoverSubView = null;
    syncHeaderAndViews();
    return;
  }
  if (uiState.activeRootTab === 'discover' && uiState.activeDiscoverSubView === 'forum') {
    if (uiHooks.handleForumBack()) return;
    uiState.activeDiscoverSubView = null;
    syncHeaderAndViews();
    return;
  }
  if (
    uiState.activeRootTab === 'feixun' &&
    uiState.activeSubView === 'chat' &&
    uiState.chatReturnTarget?.type === 'moments'
  ) {
    const savedTop = Number(uiState.chatReturnTarget.scrollTop) || 0;
    uiState.chatReturnTarget = null;
    uiState.currentChatChar = null;
    uiState.activeSubView = 'list';
    uiState.activeRootTab = 'discover';
    uiState.activeDiscoverSubView = 'moments';
    uiState.pendingMomentsScrollTop = savedTop;
    syncHeaderAndViews();
    return;
  }
  uiState.chatReturnTarget = null;
  uiState.currentChatChar = null;
  uiHooks.renderContactList();
}

export function switchSubView(subView) {
  clearThinkPolling();
  uiState.activeOverlayView = null;
  uiState.activeRootTab = 'feixun';
  uiState.activeSubView = subView;
  syncHeaderAndViews();
}

export function switchRootTab(nextTab) {
  const target = ['feixun', 'cg', 'discover', 'me'].includes(nextTab) ? nextTab : 'feixun';
  const p$ = getJQ();
  if (p$) p$('#fx-unauth-mask').css('display', detectUnauthOpeningState() ? 'flex' : 'none');
  clearThinkPolling();
  const hadOverlay = Boolean(uiState.activeOverlayView);
  uiState.activeOverlayView = null;
  uiState.chatReturnTarget = null;
  if (target === 'cg') {
    if (uiState.activeRootTab === 'cg' && !hadOverlay) return;
    uiState.activeRootTab = 'cg';
    syncHeaderAndViews();
    refreshAffections().then(() => uiHooks.renderCgTab());
    return;
  }
  if (target === 'discover') {
    if (uiState.activeRootTab === 'discover' && !hadOverlay && !uiState.activeDiscoverSubView) return;
    uiState.activeRootTab = 'discover';
    uiState.activeDiscoverSubView = null;
    syncHeaderAndViews();
    return;
  }
  if (target === 'me') {
    if (uiState.activeRootTab === 'me' && !hadOverlay) return;
    uiState.activeRootTab = 'me';
    syncHeaderAndViews();
    return;
  }
  if (uiState.activeRootTab === 'feixun' && uiState.activeSubView === 'list' && !hadOverlay) return;
  uiState.activeRootTab = 'feixun';
  uiState.currentChatChar = null;
  uiHooks.renderContactList();
}

function detectUnauthOpeningState() {
  try {
    const msg0 = apiGetChatMessages(0);
    const msgLatest = apiGetChatMessages(-1);
    const firstMsg = String(msg0?.[0]?.message || '');
    if (!firstMsg) return false;
    if (firstMsg.includes('【鸣潮封面】') || firstMsg.includes('data-opening-index-panel') || firstMsg.includes('AI_HIDE_OPENING_INDEX_START')) {
      return true;
    }
    if (firstMsg.includes('[角色创建与故事开场]') && msgLatest?.[0]?.message_id <= 1) return true;
  } catch { /* ignore */ }
  return false;
}

export function openTerminalPanel({ tab = 'feixun', cgCharacter = null, skipUnauth = false } = {}) {
  const p$ = getJQ();
  if (!p$) return;
  p$('#fx-unauth-mask').css('display', !skipUnauth && detectUnauthOpeningState() ? 'flex' : 'none');

  if (cgCharacter && cgState.cgMap.角色[cgCharacter]) {
    cgState.curChar = cgCharacter;
    cgState.curForm = (cgState.cgMap.角色[cgCharacter].形态 || ['默认'])[0];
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

  const validTabs = ['feixun', 'cg', 'discover', 'me'];
  clearThinkPolling();
  uiState.activeOverlayView = null;
  uiState.activeRootTab = validTabs.includes(tab) ? tab : 'feixun';
  if (uiState.activeRootTab === 'feixun' && wasHidden) {
    uiState.currentChatChar = null;
    uiHooks.renderContactList();
  } else {
    syncHeaderAndViews();
    if (uiState.activeRootTab === 'cg') refreshAffections().then(() => uiHooks.renderCgTab());
  }
  updateGlobalBannerUI();
}

export async function openTerminalToChat(targetKey, opts = {}) {
  if (!targetKey) return;
  if (!targetKey.startsWith('group_')) {
    await ensureMainlineCharsUnlocked([targetKey]);
  }
  uiState.chatReturnTarget = opts?.returnToMoments
    ? { type: 'moments', scrollTop: Math.max(0, Number(opts.momentsScrollTop) || 0) }
    : null;
  openTerminalPanel({ tab: 'feixun', skipUnauth: false });
  await uiHooks.openChat(targetKey);
}

export async function executeCloseTerminal() {
  sharedQueue.maskedCharKey = null;
  clearThinkPolling();
  uiState.activeOverlayView = null;
  uiState.chatReturnTarget = null;
  uiState.pendingMomentsScrollTop = null;
  syncFloatingBallElevation(false);
  await dispatchFeixunSync();
  const p$ = getJQ();
  if (!p$) return;
  closeAllHdrPopovers(true);
  const $panel = p$('#fx-main-panel');
  $panel.removeClass('fx-anim-up').addClass('fx-anim-down');
  p$('#fx-backdrop').removeClass('fx-backdrop-show');
  fxSyncResetPill(true);
  lastNavViewId = '';
  lastNavDepth = 0;
  setTimeout(() => $panel.hide().removeClass('fx-anim-down'), 270);
  uiState.currentChatChar = null;
  fxExitBatchMode();
}

export function bindShellDragAndBall(disposables) {
  const p$ = getJQ();
  if (!p$) return;
  initPanelDragAndFloatingBall(disposables, openTerminalPanel);
  fxApplyTerminalIcon();
  p$('#fx-bottom-tabs')
    .on('mousedown', '.fx-bottom-tab', (e) => e.preventDefault())
    .on('click', '.fx-bottom-tab', function () { switchRootTab(p$(this).attr('data-root-tab')); });
  p$('#fx-back-btn').on('click', (e) => { e.stopPropagation(); handleHeaderBack(); });
  p$('#fx-float-close-btn').on('click', (e) => { e.stopPropagation(); executeCloseTerminal(); });
  p$('#fx-theme-switch').on('change', function () { applyUnifiedTheme(p$(this).is(':checked') ? 'dark' : 'light', true); });
  p$('#fx-backdrop').on('click', () => executeCloseTerminal());
  p$('#fx-unauth-close-btn').on('click', () => executeCloseTerminal());
  p$('#fx-panel-reset-pill').on('click', (e) => { e.stopPropagation(); fxResetPanelPosition(true); });
  p$('#fx-header-time').on('click', (e) => { e.stopPropagation(); fxEditGlobalCurrentTime(); });
  fxInitBatteryStatus();
  updateCurrentTimeBarUI();
  updateFloatingBallBadge();
}
