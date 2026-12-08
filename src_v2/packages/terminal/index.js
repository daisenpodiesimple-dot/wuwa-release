/**
 * @file index.js
 * @description 「终端」（飞讯 v3.3.0 + CG图鉴 v1.12.1 + 先约电台整合版）V2 主装配入口
 *
 * 契约保障：
 *   1. 顶层 0ms 暴露 `__FX_ASSETS__`、`FeixunShared`、`openCGGallery` 等全部跨模块全局契约
 *   2. 统一手机外壳 `#fx-main-panel` 承载底部「飞讯 / CG图鉴 / 发现 / 我」与电台覆盖层
 *   3. 通过 `mountSingletonRuntime('terminal', ...)` 实现热重载与切聊天时的 100% 幂等卸载
 */

import { mountSingletonRuntime } from '../../shared/bridge/host.js';
import { DisposableStore } from '../../shared/utils/dom.js';
import { publishCgGalleryGlobals } from '../../shared/contracts/cg-gallery-api.js';
import { FEIXUN_DB } from './data/feixun-db.js';
import panelHtml from './ui/templates/panel.html';
import settingsViewsHtml from './ui/templates/settings-views.html';
import modalsHtml from './ui/templates/modals.html';
import { injectTerminalStyles, purgeTerminalHostDom } from './ui/styles-bundle.js';

import { getHostWin, getHostDoc, getJQ, apiGetVariables } from './core/host-env.js';
import { sharedQueue, uiState, syncSharedQueueLength, registerTerminalUiHooks } from './core/state.js';
import { runAllRuntimeResets } from './core/services/store-kit.js';
import { loadCustomCharsIntoDB } from './core/storage-config.js';
import { fxSyncEmojiMap } from './core/emoji-system.js';
import { registerTerminalFeixunAssets } from './core/group-assets-bridge.js';
import { cleanDirtyFeixunData } from './core/physical-sync.js';
import { checkAndCleanDirtyWorldbook, syncBountyToWorldbook } from './core/worldbook-sync.js';
import { checkAndEnqueueSummaries } from './core/summary-engine.js';
import { migrateLegacyFeixunTimesIfNeeded } from './core/feixun-time-migration.js';
import { syncChattedContactsForRover } from './core/proactive-candidates.js';
import { reconcileUnavailableWithPresence } from './core/availability-store.js';
import { syncMvuOnSceneNpcContacts } from './core/contact-unlock.js';
import { resetMomentsPageLimit, resetForumPageLimit } from './core/feed-time-pager.js';
import { publishMainlineBridge, initMainlineCoordinator } from './core/mainline-coordinator.js';
import { renderAllMainlineSmsCards, initMainlineSmsCardObserver } from './core/mainline-sms-cards.js';
import { cgState, recordCGUnlock, matchCGCharacter, refreshAffections, syncCgToVariables, initCgConfig, fetchCgMap } from './core/cg-store.js';
import { cgImgOnLoad, cgSwitchImg, openCGFull, scanLatestForUnlocks, initCgHostObservers } from './core/cg-floor-cards.js';
import { disposePaymentTimers } from './core/payment-engine.js';
import { revokeAllMomentBlobs } from './core/moments-media.js';
import { handleMainlineBountyDones } from './core/bounty-engine.js';
import { syncOracleGuardInjection } from './core/oracle-engine.js';
import { handleTerminalShieldSettingsReady } from './core/prompt-shield.js';
import { mountRadioIntegration } from './core/radio-wiring.js';

import {
  isPanelVisible, openTerminalPanel, updateFloatingBallBadge, applyUnifiedTheme,
  fxApplyAppearanceConfig, updateGlobalBannerUI, updateCurrentTimeBarUI,
  syncHeaderAndViews, openTerminalToChat, executeCloseTerminal, bindShellDragAndBall,
} from './ui/shell-layout.js';
import { applyLiveAvatarSrc, renderContactList, buildContactList, bindContactAndAddCharEvents } from './ui/contact-list-ui.js';
import {
  openChat, renderChatMessages, fxSyncTypingBubbleUI, triggerPokeShake,
  updateSendButtonIcon, fxRestoreDraftFromMessages, bindChatViewEvents,
} from './ui/chat-view-ui.js';
import { setPendingAttachment } from './ui/chat-composer-ui.js';
import { showBallNotify, dismissBallNotify, showRedPacketToast, dismissRedPacketToast } from './ui/ball-notify-bubble.js';
import { updateChatRelBarUI } from './ui/chat-rel-bar-ui.js';
import { fxRenderEmojiPanel, fxCloseEmojiPanel, bindEmojiPanelOutsideClick } from './ui/emoji-panel-ui.js';
import { closeMentionPopup } from './ui/chat-mention-ui.js';
import { bindGlobalOverlayHandlers } from './ui/kit/overlay.js';
import { stopEmojiAnchorTracker } from './ui/kit/emoji-anchor.js';
import { bindGlobalEmojiPreview } from './ui/kit/emoji-preview.js';
import { bindGlobalInlineEmojiRetry } from './ui/kit/media.js';
import { bindGroupModalsEvents } from './ui/group-modals-ui.js';
import { bindSettingsModalsEvents } from './ui/settings-modals-ui.js';
import { bindChatAppearance } from './ui/chat-appearance.js';
import { renderCheckpointsMonitor } from './ui/mainline-settings-ui.js';
import { bindApiAndSummaryModalsEvents } from './ui/api-summary-modals-ui.js';
import { renderCgTab, openCGGallery, bindCgTabEvents } from './ui/cg-tab-ui.js';
import { renderMeTab, bindMeTabEvents } from './ui/me-tab-ui.js';
import { bindRootTabSwipe, bindSwipeBackViews } from './ui/tab-swipe.js';
import { showCgViewer, destroyCgViewer } from './ui/cg-viewer-ui.js';
import { renderDiscoverTab, renderMomentsView, updateDiscoverBadge, mountAndBindMomentsUI, openMomentsSubView } from './ui/moments-tab-ui.js';
import { renderForumView, handleForumBack, mountAndBindForumUI, resetForumUiForChatChange, openForumSubView } from './ui/forum-tab-ui.js';
import { openMomentsSettingsView, bindMomentsSettingsEvents } from './ui/moments-settings-ui.js';
import { openForumSettingsView, bindForumSettingsEvents } from './ui/forum-settings-ui.js';
import { renderWalletView } from './ui/payment-ui.js';
import { renderBountyView, mountAndBindBountyUI, openBountySubView } from './ui/bounty-tab-ui.js';
import { openBountySettingsView, bindBountySettingsEvents } from './ui/bounty-settings-ui.js';
import { renderOracleView, handleOracleBack, refreshOracleDiscoverDot, mountAndBindOracleUI } from './ui/oracle-tab-ui.js';
import { openOracleSettingsView, bindOracleSettingsEvents } from './ui/oracle-settings-ui.js';
import { createRadioHost } from './ui/radio-host.js';
import { createRadioApp } from './ui/radio-controller.js';
import { openRadioSettingsView, closeRadioSettingsOverlay, syncRadioSetHeaderStatus, bindRadioSettingsEvents } from './ui/radio-settings-ui.js';

void FEIXUN_DB;

registerTerminalUiHooks({
  updateGlobalBannerUI,
  updateCurrentTimeBarUI,
  updateFloatingBallBadge,
  buildContactList,
  renderContactList,
  openChat,
  renderChatMessages,
  updateChatRelBarUI,
  syncTypingBubbleUI: fxSyncTypingBubbleUI,
  triggerPokeShake,
  updateSendButtonIcon,
  setPendingAttachment,
  restoreDraftFromMessages: fxRestoreDraftFromMessages,
  renderEmojiPanel: fxRenderEmojiPanel,
  applyLiveAvatarSrc,
  renderCgTab,
  renderMeTab,
  renderDiscoverTab,
  renderMomentsView,
  renderForumView,
  renderBountyView,
  renderOracleView,
  handleOracleBack,
  refreshOracleDiscoverDot,
  openMomentsSubView: () => { openTerminalPanel({ tab: 'discover', skipUnauth: true }); openMomentsSubView().catch(() => {}); },
  openForumSubView: () => { openTerminalPanel({ tab: 'discover', skipUnauth: true }); openForumSubView().catch(() => {}); },
  openBountySubView: () => { openTerminalPanel({ tab: 'discover', skipUnauth: true }); openBountySubView(); },
  handleMainlineBountyDones,
  refreshWalletBalanceUI: () => {
    renderMeTab();
    if (uiState.activeOverlayView === 'wallet') renderWalletView();
    if (uiState.activeRootTab === 'discover' && uiState.activeDiscoverSubView === 'bounty') renderBountyView();
  },
  handleForumBack,
  updateDiscoverBadge,
  openMomentsSettingsView,
  openForumSettingsView,
  openBountySettingsView,
  openOracleSettingsView,
  openRadioSettingsView,
  renderCheckpointsMonitor,
  openTerminalToChat,
  openTerminalPanel,
  openCGGallery,
  showCgViewer,
  showBallNotify,
  dismissBallNotify,
  showRedPacketToast,
  dismissRedPacketToast,
  isPanelVisible,
});

registerTerminalFeixunAssets();
publishMainlineBridge();
publishCgGalleryGlobals({ openCGGallery, recordCGUnlock, cgSwitchImg, openCGFull, cgImgOnLoad, matchCGCharacter, characters: cgState.characters });

function registerHostEvent(eventName, handler, disposables) {
  if (typeof eventOn !== 'function' || !eventName) return;
  try {
    const sub = eventOn(eventName, handler);
    disposables.add(() => {
      try {
        if (sub && typeof sub.stop === 'function') sub.stop();
        else if (typeof eventRemoveListener === 'function') eventRemoveListener(eventName, handler);
      } catch { /* ignore */ }
    });
  } catch { /* ignore */ }
}

async function waitMvuReadyOptional() {
  try {
    if (typeof waitGlobalInitialized === 'function') { await waitGlobalInitialized('Mvu'); return; }
    const start = Date.now();
    while (!(getHostWin()?.Mvu || globalThis.Mvu) && Date.now() - start < 8000) {
      await new Promise((r) => setTimeout(r, 200));
    }
  } catch { /* ignore */ }
}

async function bootTerminalRuntime() {
  const hw = getHostWin();
  const doc = getHostDoc();
  const p$ = getJQ();
  if (!doc || !doc.body || !p$) return;

  const disposables = new DisposableStore();
  const myProactiveVer = sharedQueue.proactiveVer;
  uiState.disposed = false;

  const runtimeInstance = {
    teardown() {
      if (uiState.disposed) return;
      uiState.disposed = true;
      if (uiState.heartbeatTimer) { clearInterval(uiState.heartbeatTimer); uiState.heartbeatTimer = null; }
      if (uiState.thinkPollTimer) { clearInterval(uiState.thinkPollTimer); uiState.thinkPollTimer = null; }
      uiState.currentChatChar = null;
      uiState.activeDiscoverSubView = null;
      disposePaymentTimers();
      stopEmojiAnchorTracker();
      revokeAllMomentBlobs();
      runAllRuntimeResets('teardown');
      disposables.dispose();
      purgeTerminalHostDom(doc, p$, destroyCgViewer);
    },
  };

  await mountSingletonRuntime('terminal', runtimeInstance);
  purgeTerminalHostDom(doc, p$, destroyCgViewer);
  injectTerminalStyles(doc);

  p$('body').append(panelHtml);
  p$('#fx-bottom-tabs').before(settingsViewsHtml);
  p$('#fx-main-panel').append(modalsHtml);

  loadCustomCharsIntoDB();
  let initialTheme = cgState.theme || 'light';
  try {
    const savedFxTheme = apiGetVariables({ type: 'global' })?.fx_theme_mode;
    if (savedFxTheme === 'dark' || savedFxTheme === 'light') initialTheme = savedFxTheme;
  } catch { /* ignore */ }

  bindShellDragAndBall(disposables);
  bindContactAndAddCharEvents(disposables);
  bindChatViewEvents(disposables);
  bindGroupModalsEvents(disposables);
  mountAndBindMomentsUI(disposables);
  mountAndBindForumUI(disposables);
  mountAndBindBountyUI(disposables);
  mountAndBindOracleUI(disposables);

  const radioWiring = mountRadioIntegration({
    panelEl: doc.getElementById('fx-main-panel'),
    disposables,
    registerHostEvent,
    ui: {
      createRadioHost,
      createRadioApp,
      openRadioSettingsView,
      closeRadioSettingsOverlay,
      syncRadioSetHeaderStatus,
      bindRadioSettingsEvents,
      fxApplyAppearanceConfig,
      executeCloseTerminal,
    },
  });

  bindSettingsModalsEvents(disposables);
  bindChatAppearance(disposables);
  bindMomentsSettingsEvents(disposables);
  bindForumSettingsEvents(disposables);
  bindBountySettingsEvents(disposables);
  bindOracleSettingsEvents(disposables);
  bindApiAndSummaryModalsEvents(disposables);
  bindCgTabEvents(disposables);
  bindMeTabEvents(disposables);
  bindGlobalOverlayHandlers(disposables, { closeEmojiPanel: fxCloseEmojiPanel, closeMentionPanel: closeMentionPopup });
  bindEmojiPanelOutsideClick(disposables);
  bindGlobalEmojiPreview(disposables);
  bindGlobalInlineEmojiRetry();
  bindRootTabSwipe(disposables);
  bindSwipeBackViews(disposables);
  initCgHostObservers(disposables);
  initMainlineSmsCardObserver(disposables);
  initMainlineCoordinator(disposables, registerHostEvent, myProactiveVer);

  // 确保包括 #fx-view-set-radio 与先约电台在内全部子界面同步初始主题
  applyUnifiedTheme(initialTheme, false);

  const chatChangedEvent = (typeof tavern_events !== 'undefined' && tavern_events.CHAT_CHANGED) || 'chat_id_changed';
  registerHostEvent(chatChangedEvent, () => {
    if (uiState.disposed) return;
    disposePaymentTimers();
    runAllRuntimeResets('chat_changed');
    loadCustomCharsIntoDB();
    migrateLegacyFeixunTimesIfNeeded().catch(() => {});
    uiState.activeDiscoverSubView = null;
    uiState.momentsStatusText = '';
    uiState.forumStatusText = '';
    uiState.bountyStatusText = '';
    resetMomentsPageLimit();
    resetForumPageLimit();
    resetForumUiForChatChange();
    syncOracleGuardInjection();
    refreshOracleDiscoverDot();
    checkAndCleanDirtyWorldbook(true).catch(() => {});
    updateCurrentTimeBarUI();
    updateFloatingBallBadge();
    updateDiscoverBadge();
    renderCheckpointsMonitor();
    renderAllMainlineSmsCards(true);
    radioWiring.onChatChanged();
    if (isPanelVisible()) {
      uiState.activeOverlayView = null;
      if (uiState.activeRootTab === 'feixun') renderContactList();
      else syncHeaderAndViews();
    }
  }, disposables);

  uiState.heartbeatTimer = setInterval(() => {
    if (uiState.disposed) return;
    checkAndCleanDirtyWorldbook();
    syncSharedQueueLength();
    cleanDirtyFeixunData();
  }, 1000);

  const settingsReadyEvent = (typeof tavern_events !== 'undefined' && tavern_events.CHAT_COMPLETION_SETTINGS_READY) || 'chat_completion_settings_ready';
  registerHostEvent(settingsReadyEvent, handleTerminalShieldSettingsReady, disposables);

  const genEndedEvent = (typeof tavern_events !== 'undefined' && tavern_events.GENERATION_ENDED) || 'generation_ended';
  registerHostEvent(genEndedEvent, () => {
    if (uiState.disposed || sharedQueue.proactiveVer !== myProactiveVer) return;
    scanLatestForUnlocks();
  }, disposables);

  if (typeof iframe_events !== 'undefined' && iframe_events.GENERATION_ENDED) {
    registerHostEvent(iframe_events.GENERATION_ENDED, () => {
      if (!uiState.disposed) scanLatestForUnlocks();
    }, disposables);
  }

  if (typeof window !== 'undefined') {
    const handleUnload = () => {
      sharedQueue.generationQueue = [];
      sharedQueue.isQueueRunning = false;
      syncSharedQueueLength();
      runtimeInstance.teardown();
    };
    disposables.listen(window, 'unload', handleUnload);
    disposables.listen(window, 'pagehide', () => runtimeInstance.teardown());
  }

  fxSyncEmojiMap(false);
  migrateLegacyFeixunTimesIfNeeded().catch(() => {}).finally(() => {
    if (!uiState.disposed) checkAndEnqueueSummaries();
  });

  (async () => {
    await waitMvuReadyOptional();
    if (uiState.disposed) return;
    await syncMvuOnSceneNpcContacts(null, { silent: true });
    await initCgConfig();
    await fetchCgMap();
    await syncCgToVariables();
    await refreshAffections();
    await scanLatestForUnlocks();
    updateCurrentTimeBarUI();

    const mvu = hw?.Mvu || globalThis.Mvu;
    radioWiring.attachMvuListener(mvu);
    if (mvu?.events?.VARIABLE_UPDATE_ENDED) {
      registerHostEvent(mvu.events.VARIABLE_UPDATE_ENDED, () => {
        if (uiState.disposed) return;
        fetchCgMap();
        refreshAffections();
        reconcileUnavailableWithPresence().catch(() => {});
        syncChattedContactsForRover().catch(() => {});
        scanLatestForUnlocks();
        updateCurrentTimeBarUI();
        updateDiscoverBadge();
        renderDiscoverTab();
        syncBountyToWorldbook().catch(() => {});
        syncOracleGuardInjection();
        if (!uiState.activeOverlayView && uiState.activeRootTab === 'discover' && uiState.activeDiscoverSubView === 'oracle') renderOracleView();
        if (uiState.currentChatChar) updateChatRelBarUI(uiState.currentChatChar);
        if (uiState.activeRootTab === 'discover' && uiState.activeDiscoverSubView === 'moments') renderMomentsView();
        if (uiState.activeRootTab === 'discover' && uiState.activeDiscoverSubView === 'forum') renderForumView();
        if (uiState.activeRootTab === 'discover' && uiState.activeDiscoverSubView === 'bounty') renderBountyView();
        if (uiState.activeRootTab === 'me') renderMeTab();
        if (uiState.activeOverlayView === 'wallet') renderWalletView();
      }, disposables);
    }
    console.log('【WuWa 终端 v4.0.0-v2】飞讯 + CG图鉴 + 先约电台整合版已挂载，支持 CG 角色:', cgState.characters.join('、'));
  })();
}

const initHostDoc = getHostDoc();
if (initHostDoc && initHostDoc.body) bootTerminalRuntime();
else if (getJQ()) getJQ()(() => bootTerminalRuntime());
else if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => bootTerminalRuntime(), { once: true });
  else bootTerminalRuntime();
}
