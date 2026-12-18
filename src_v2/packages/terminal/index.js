/**
 * @file index.js
 * @description 「终端」（飞讯 v3.3.0 + CG图鉴 v1.12.1 + 先约电台整合版）V2 主装配入口
 *
 * 契约保障：
 *   1. 顶层 0ms 暴露 `__FX_ASSETS__`、`FeixunShared`、`openCGGallery` 等全部跨模块全局契约
 *   2. 统一手机外壳 `#fx-main-panel` 承载底部「飞讯 / CG图鉴 / 发现 / 我」与按需懒挂载子应用
 *   3. 通过 `mountSingletonRuntime('terminal', ...)` 实现热重载、全链路缓存释放与 0 后台空转
 */

import { bindBallVisibility } from './ui/quick-settings.js';
import { mountSingletonRuntime } from '../../shared/bridge/host.js';
import { DisposableStore } from '../../shared/utils/dom.js';
import { WUWA_EVENTS, listenHostEvent } from '../../shared/contracts/events.js';
import { publishCgGalleryGlobals } from '../../shared/contracts/cg-gallery-api.js';
import { FEIXUN_DB } from './data/feixun-db.js';
import { panelHtml } from './ui/templates/index.js';
import * as stylesBundle from './ui/styles-bundle.js';

import { getHostWin, getHostDoc, getJQ, apiGetVariables, registerNotifyHandler } from './core/host-env.js';
import { sharedQueue, uiState, uiHooks, syncSharedQueueLength, registerTerminalUiHooks } from './core/state.js';
import { closeAllIdbStores } from './core/services/idb-kit.js';
import { runAllRuntimeResets } from './core/services/store-kit.js';
import { loadCustomCharsIntoDB } from './core/storage-config.js';
import { disposeImageCache } from './core/image-cache.js';
import { disposeEmojiLoader } from './core/emoji-loader.js';
import { fxSyncEmojiMap } from './core/emoji-system.js';
import { registerTerminalFeixunAssets } from './core/group-assets-bridge.js';
import { cleanDirtyFeixunData, syncAllPendingFeixunRecords } from './core/physical-sync.js';
import { checkAndCleanDirtyWorldbook, syncBountyToWorldbook } from './core/worldbook-sync.js';
import { checkAndEnqueueSummaries } from './core/summary-engine.js';
import { migrateLegacyFeixunTimesIfNeeded } from './core/feixun-time-migration.js';
import { syncChattedContactsForRover } from './core/proactive-candidates.js';
import { reconcileUnavailableWithPresence } from './core/availability-store.js';
import { syncMvuOnSceneNpcContacts } from './core/contact-unlock.js';
import { resetMomentsPageLimit, resetForumPageLimit } from './core/feed-time-pager.js';
import { publishMainlineBridge, initMainlineCoordinator } from './core/mainline-coordinator.js';
import { renderAllMainlineSmsCards, initMainlineSmsCardObserver } from './core/mainline-sms-cards.js';
import { cgState, recordCGUnlock, matchCGCharacter, refreshAffections, syncCgToVariables, initCgConfig } from './core/cg-store.js';
import { cgImgOnLoad, cgSwitchImg, openCGFull, scanLatestForUnlocks, initCgHostObservers } from './core/cg-floor-cards.js';
import { disposePaymentTimers } from './core/payment-engine.js';
import { revokeAllMomentBlobs } from './core/moments-media.js';
import { handleMainlineBountyDones } from './core/bounty-engine.js';
import { syncOracleGuardInjection } from './core/oracle-engine.js';
import {
  handleTerminalShieldSettingsReady, getInFlightMarkers, findMatchingInFlightEntry, resolveFallbackChannelInfo, applyShieldToOutgoingMessages,
} from './core/prompt-shield.js';
import { installToolCallFetchBridge } from './core/tool-call-bridge.js';
import { mountRadioIntegration } from './core/radio-wiring.js';

import {
  isPanelVisible, openTerminalPanel, updateFloatingBallBadge, applyUnifiedTheme,
  fxApplyAppearanceConfig, updateGlobalBannerUI, updateCurrentTimeBarUI,
  syncHeaderAndViews, openTerminalToChat, executeCloseTerminal, handleTerminalEscape, bindShellDragAndBall,
  markTabsDirty, clearDirtyTabs,
} from './ui/shell-layout.js';
import { createLazyMountController } from './ui/shell/lazy-mount.js';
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
import { createPanelNotifyBridge } from './ui/kit/toast.js';
import { stopEmojiAnchorTracker } from './ui/kit/emoji-anchor.js';
import { bindGlobalEmojiPreview } from './ui/kit/emoji-preview.js';
import { bindGlobalInlineEmojiRetry } from './ui/kit/media.js';
import { bindSettingsModalsEvents } from './ui/settings-modals-ui.js';
import { renderCheckpointsMonitor } from './ui/mainline-settings-ui.js';
import { bindSummaryModalEvents } from './ui/summary-modal-ui.js';
import { renderCgTab, openCGGallery, bindCgTabEvents } from './ui/cg-tab-ui.js';
import { renderMeTab, bindMeTabEvents } from './ui/me-tab-ui.js';
import { bindRootTabSwipe, bindSwipeBackViews } from './ui/tab-swipe.js';
import { showCgViewer, destroyCgViewer } from './ui/cg-viewer-ui.js';
import { renderDiscoverTab, renderMomentsView, updateDiscoverBadge, openMomentsSubView } from './ui/moments-tab-ui.js';
import { renderForumView, handleForumBack, resetForumUiForChatChange, openForumSubView } from './ui/forum-tab-ui.js';
import { openMomentsSettingsView } from './ui/moments-settings-ui.js';
import { openForumSettingsView } from './ui/forum-settings-ui.js';
import { openWalletView, renderWalletView } from './ui/payment-ui.js';
import { renderBountyView, openBountySubView } from './ui/bounty-tab-ui.js';
import { openBountySettingsView } from './ui/bounty-settings-ui.js';
import { renderOracleView, handleOracleBack, refreshOracleDiscoverDot } from './ui/oracle-tab-ui.js';
import { openOracleSettingsView } from './ui/oracle-settings-ui.js';
import { createRadioHost } from './ui/radio-host.js';
import { createRadioApp } from './ui/radio-controller.js';
import { openRadioSettingsView, closeRadioSettingsOverlay, syncRadioSetHeaderStatus, bindRadioSettingsEvents } from './ui/radio-settings-ui.js';

import { renderMobileHome, updateHomeArt, updateHomeRecord, updateHomeMessages } from './ui/shell/mobile-home.js';
import { resolveNavTopology } from './ui/shell/nav-topology.js';

void FEIXUN_DB;

let activeLazyMount = null;
const ensureApp = (appKey) => activeLazyMount?.ensureAppMounted(appKey);
const openCGGallerySafe = (charName) => { stylesBundle.ensureSubAppStyle?.('cg'); return openCGGallery(charName); };
const showCgViewerSafe = (...args) => { stylesBundle.ensureSubAppStyle?.('cg'); return showCgViewer(...args); };

function openDiscoverEntry(appKey, openFn, opts = {}) {
  ensureApp(appKey);
  const topology = resolveNavTopology();
  let finalOpts = opts && typeof opts === 'object' ? { ...opts } : {};
  if (!isPanelVisible()) {
    const openTab = topology === 'ios' ? 'home' : topology === 'pc-classic-wide' ? 'feixun' : 'discover';
    openTerminalPanel({ tab: openTab, skipUnauth: true });
    if (topology === 'pc-classic-wide') finalOpts = { root: true, ...finalOpts };
    else if (topology === 'ios' && !finalOpts.root) finalOpts = { fromHome: true, ...finalOpts };
  }
  return openFn(finalOpts);
}

registerTerminalUiHooks({
  renderMobileHome, updateHomeArt, updateHomeRecord, updateHomeMessages,
  updateGlobalBannerUI, updateCurrentTimeBarUI, updateFloatingBallBadge,
  buildContactList, renderContactList, openChat, renderChatMessages, updateChatRelBarUI,
  syncTypingBubbleUI: fxSyncTypingBubbleUI, triggerPokeShake, updateSendButtonIcon,
  setPendingAttachment, restoreDraftFromMessages: fxRestoreDraftFromMessages, renderEmojiPanel: fxRenderEmojiPanel,
  applyLiveAvatarSrc, renderCgTab, renderMeTab, renderDiscoverTab,
  renderMomentsView, renderForumView, renderBountyView, renderOracleView,
  handleOracleBack, refreshOracleDiscoverDot, handleForumBack, updateDiscoverBadge, openWalletView, renderWalletView,
  openMomentsSubView: (opts) => openDiscoverEntry('moments', (o) => openMomentsSubView(o).catch(() => {}), opts),
  openForumSubView: (opts) => openDiscoverEntry('forum', (o) => openForumSubView(o).catch(() => {}), opts),
  openBountySubView: (opts) => openDiscoverEntry('bounty', (o) => openBountySubView(o), opts),
  openRadioSubView: (opts) => openDiscoverEntry('radio', (o) => uiHooks.openRadioView?.({ source: resolveNavTopology() === 'ios' ? 'home' : 'discover', ...o }), opts),
  handleMainlineBountyDones,
  refreshWalletBalanceUI: () => {
    if (!isPanelVisible()) { markTabsDirty('me', 'wallet', 'bounty'); return; }
    renderMeTab();
    if (uiState.activeOverlayView === 'wallet') renderWalletView();
    if (uiState.activeRootTab === 'discover' && uiState.activeDiscoverSubView === 'bounty') renderBountyView();
  },
  openMomentsSettingsView: () => { ensureApp('moments'); openMomentsSettingsView(); },
  openForumSettingsView: () => { ensureApp('forum'); openForumSettingsView(); },
  openBountySettingsView: () => { ensureApp('bounty'); openBountySettingsView(); },
  openOracleSettingsView: () => { ensureApp('oracle'); openOracleSettingsView(); },
  openRadioSettingsView, renderCheckpointsMonitor, openTerminalToChat, openTerminalPanel,
  openCGGallery: openCGGallerySafe, showCgViewer: showCgViewerSafe,
  showBallNotify, dismissBallNotify, showRedPacketToast, dismissRedPacketToast, isPanelVisible,
  markTabsDirty, ensureRouteMounted: (routeId) => activeLazyMount?.ensureRouteMounted(routeId),
  ensureModalsMounted: () => activeLazyMount?.ensureModalsMounted(),
  onTerminalPanelOpen: () => { syncSharedQueueLength(); cleanDirtyFeixunData().catch(() => {}); },
});

registerTerminalFeixunAssets();
publishMainlineBridge();
publishCgGalleryGlobals({ openCGGallery: openCGGallerySafe, recordCGUnlock, cgSwitchImg, openCGFull, cgImgOnLoad, matchCGCharacter, characters: cgState.characters });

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

function flushVisibleTurnUi() {
  refreshAffections();
  updateCurrentTimeBarUI();
  const inactiveTabs = ['feixun', 'cg', 'discover', 'me', 'moments', 'forum', 'bounty', 'oracle', 'wallet'];
  if (uiState.activeRootTab === 'home') { renderMobileHome(); markTabsDirty(...inactiveTabs); return; }
  updateDiscoverBadge();
  if (!uiState.activeOverlayView && uiState.activeRootTab === 'discover') {
    if (!uiState.activeDiscoverSubView) { renderDiscoverTab(); markTabsDirty(...inactiveTabs.filter((k) => k !== 'discover')); return; }
    const subRenderers = { oracle: renderOracleView, moments: renderMomentsView, forum: renderForumView, bounty: renderBountyView };
    subRenderers[uiState.activeDiscoverSubView]?.();
    markTabsDirty(...inactiveTabs.filter((k) => k !== uiState.activeDiscoverSubView));
    return;
  }
  if (uiState.activeOverlayView === 'wallet') { renderWalletView(); markTabsDirty(...inactiveTabs.filter((k) => k !== 'wallet')); return; }
  if (uiState.activeRootTab === 'me') { renderMeTab(); markTabsDirty(...inactiveTabs.filter((k) => k !== 'me')); return; }
  if (uiState.activeRootTab === 'cg') { renderCgTab(); markTabsDirty(...inactiveTabs.filter((k) => k !== 'cg')); return; }
  if (uiState.currentChatChar) updateChatRelBarUI(uiState.currentChatChar);
  markTabsDirty(...inactiveTabs.filter((k) => k !== 'feixun'));
}

async function bootTerminalRuntime() {
  const [hw, doc, p$] = [getHostWin(), getHostDoc(), getJQ()];
  if (!doc || !doc.body || !p$) return;

  const disposables = new DisposableStore();
  const myProactiveVer = sharedQueue.proactiveVer;
  let unlockScanTimer = null;
  uiState.disposed = false;

  const scheduleUnlockScan = (delay = 80) => {
    if (uiState.disposed) return;
    if (unlockScanTimer) clearTimeout(unlockScanTimer);
    unlockScanTimer = setTimeout(() => { unlockScanTimer = null; if (!uiState.disposed) scanLatestForUnlocks(); }, delay);
  };

  const runtimeInstance = {
    teardown() {
      if (uiState.disposed) return;
      uiState.disposed = true;
      if (unlockScanTimer) { clearTimeout(unlockScanTimer); unlockScanTimer = null; }
      if (uiState.heartbeatTimer) { clearInterval(uiState.heartbeatTimer); uiState.heartbeatTimer = null; }
      if (uiState.thinkPollTimer) { clearInterval(uiState.thinkPollTimer); uiState.thinkPollTimer = null; }
      activeLazyMount = null;
      clearDirtyTabs();
      uiState.currentChatChar = null;
      uiState.activeDiscoverSubView = null;
      disposePaymentTimers();
      stopEmojiAnchorTracker();
      revokeAllMomentBlobs();
      disposeImageCache();
      disposeEmojiLoader();
      closeAllIdbStores();
      runAllRuntimeResets('teardown');
      disposables.dispose();
      stylesBundle.purgeTerminalHostDom(doc, p$, destroyCgViewer);
    },
  };

  await mountSingletonRuntime('terminal', runtimeInstance);
  stylesBundle.purgeTerminalHostDom(doc, p$, destroyCgViewer);
  stylesBundle.injectTerminalStyles(doc);
  p$('body').append(panelHtml);

  loadCustomCharsIntoDB();
  let initialTheme = cgState.theme || 'light';
  try {
    const savedFxTheme = apiGetVariables({ type: 'global' })?.fx_theme_mode;
    if (savedFxTheme === 'dark' || savedFxTheme === 'light') initialTheme = savedFxTheme;
  } catch { /* ignore */ }

  bindShellDragAndBall(disposables);
  bindBallVisibility(doc, disposables);
  bindContactAndAddCharEvents(disposables);
  bindChatViewEvents(disposables);
  bindSettingsModalsEvents(disposables);
  bindSummaryModalEvents(disposables);
  bindCgTabEvents(disposables);
  bindMeTabEvents(disposables);

  const radioWiring = mountRadioIntegration({
    panelEl: doc.getElementById('fx-main-panel'),
    disposables,
    registerHostEvent,
    lazyUi: true,
    ui: {
      prepareRadioMount: () => activeLazyMount?.prepareRadioMount(),
      createRadioHost, createRadioApp, openRadioSettingsView, closeRadioSettingsOverlay,
      syncRadioSetHeaderStatus, bindRadioSettingsEvents, fxApplyAppearanceConfig, executeCloseTerminal,
    },
  });

  activeLazyMount = createLazyMountController({ disposables, radioWiring, syncHeaderAndViews });
  bindGlobalOverlayHandlers(disposables, { closeEmojiPanel: fxCloseEmojiPanel, closeMentionPanel: closeMentionPopup, navigateBack: handleTerminalEscape });
  bindEmojiPanelOutsideClick(disposables);
  bindGlobalEmojiPreview(disposables);
  bindGlobalInlineEmojiRetry(disposables);
  bindRootTabSwipe(disposables);
  bindSwipeBackViews(disposables);
  initCgHostObservers(disposables);
  initMainlineSmsCardObserver(disposables);
  initMainlineCoordinator(disposables, registerHostEvent, myProactiveVer);
  applyUnifiedTheme(initialTheme, false);
  registerNotifyHandler(createPanelNotifyBridge(isPanelVisible));
  disposables.add(() => registerNotifyHandler(null));

  const te = typeof tavern_events !== 'undefined' ? tavern_events : {};
  registerHostEvent(te.CHAT_CHANGED || 'chat_id_changed', () => {
    if (uiState.disposed) return;
    disposePaymentTimers();
    runAllRuntimeResets('chat_changed');
    loadCustomCharsIntoDB();
    migrateLegacyFeixunTimesIfNeeded().catch(() => {});
    Object.assign(uiState, { activeDiscoverSubView: null, momentsStatusText: '', forumStatusText: '', bountyStatusText: '' });
    resetMomentsPageLimit();
    resetForumPageLimit();
    resetForumUiForChatChange();
    syncOracleGuardInjection();
    checkAndCleanDirtyWorldbook(true).catch(() => {});
    sharedQueue.pendingPhysicalResync = false;
    sharedQueue.pendingPhysicalSyncAfterMainGen = false;
    syncSharedQueueLength();
    cleanDirtyFeixunData().catch(() => {});
    updateFloatingBallBadge();
    renderAllMainlineSmsCards(true);
    radioWiring.onChatChanged();
    if (isPanelVisible()) {
      updateCurrentTimeBarUI();
      updateDiscoverBadge();
      refreshOracleDiscoverDot();
      renderCheckpointsMonitor();
      uiState.activeOverlayView = null;
      if (uiState.activeRootTab === 'feixun') renderContactList();
      else syncHeaderAndViews();
    } else {
      markTabsDirty('header', 'discover-badge', 'checkpoints', 'feixun', 'cg', 'discover', 'me');
    }
  }, disposables);

  registerHostEvent(te.CHAT_COMPLETION_SETTINGS_READY || 'chat_completion_settings_ready', handleTerminalShieldSettingsReady, disposables);
  disposables.add(installToolCallFetchBridge({
    getHostWin, getMarkers: getInFlightMarkers, matchEntry: findMatchingInFlightEntry,
    shieldMessages: applyShieldToOutgoingMessages, getFallbackChannelInfo: resolveFallbackChannelInfo,
  }));
  registerHostEvent(te.MESSAGE_RECEIVED || 'message_received', () => {
    if (uiState.disposed) return;
    syncSharedQueueLength();
    cleanDirtyFeixunData().catch(() => {});
    scheduleUnlockScan();
  }, disposables);
  const flushDeferredPhysicalSync = () => {
    if (!sharedQueue.pendingPhysicalSyncAfterMainGen || sharedQueue.isMainGenerating) return;
    sharedQueue.pendingPhysicalSyncAfterMainGen = false;
    syncAllPendingFeixunRecords().catch(() => {});
  };
  registerHostEvent(te.GENERATION_ENDED || 'generation_ended', () => {
    if (uiState.disposed || sharedQueue.proactiveVer !== myProactiveVer) return;
    syncSharedQueueLength();
    cleanDirtyFeixunData().catch(() => {}).finally(flushDeferredPhysicalSync);
    scheduleUnlockScan();
  }, disposables);
  registerHostEvent(te.GENERATION_STOPPED || 'generation_stopped', () => {
    if (uiState.disposed || sharedQueue.proactiveVer !== myProactiveVer) return;
    flushDeferredPhysicalSync();
  }, disposables);
  if (typeof iframe_events !== 'undefined' && iframe_events.GENERATION_ENDED) {
    registerHostEvent(iframe_events.GENERATION_ENDED, () => { if (!uiState.disposed) scheduleUnlockScan(); }, disposables);
  }
  listenHostEvent(disposables, WUWA_EVENTS.MVU_UPDATED, (ev) => {
    if (uiState.disposed || ev?.detail?.source === 'terminal') return;
    syncOracleGuardInjection();
    if (!isPanelVisible()) { markTabsDirty('oracle'); return; }
    if (!uiState.activeOverlayView && uiState.activeRootTab === 'discover' && uiState.activeDiscoverSubView === 'oracle') {
      renderOracleView();
    } else {
      markTabsDirty('oracle');
    }
  });

  if (typeof window !== 'undefined') {
    const handlePageHide = () => { sharedQueue.generationQueue = []; sharedQueue.isQueueRunning = false; syncSharedQueueLength(); runtimeInstance.teardown(); };
    disposables.listen(window, 'pagehide', handlePageHide);
  }

  fxSyncEmojiMap(false);
  migrateLegacyFeixunTimesIfNeeded().catch(() => {}).finally(() => { if (!uiState.disposed) checkAndEnqueueSummaries(); });

  (async () => {
    await waitMvuReadyOptional();
    if (uiState.disposed) return;
    await syncMvuOnSceneNpcContacts(null, { silent: true });
    await initCgConfig();
    await syncCgToVariables();
    await refreshAffections();
    scheduleUnlockScan(0);
    updateCurrentTimeBarUI();

    const mvu = hw?.Mvu || globalThis.Mvu;
    radioWiring.attachMvuListener(mvu);
    if (mvu?.events?.VARIABLE_UPDATE_ENDED) {
      registerHostEvent(mvu.events.VARIABLE_UPDATE_ENDED, () => {
        if (uiState.disposed) return;
        reconcileUnavailableWithPresence().catch(() => {});
        syncChattedContactsForRover().catch(() => {});
        scheduleUnlockScan();
        syncBountyToWorldbook().catch(() => {});
        syncOracleGuardInjection();
        if (!isPanelVisible()) {
          markTabsDirty('header', 'feixun', 'cg', 'discover', 'discover-badge', 'me', 'moments', 'forum', 'bounty', 'oracle', 'wallet');
          return;
        }
        flushVisibleTurnUi();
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
