/**
 * @file index.js
 * @description 「终端」（飞讯 v3.3.0 + CG图鉴 v1.12.1 整合版）V2 主装配入口
 *
 * 契约保障：
 *   1. 顶层 0ms 暴露 `__FX_ASSETS__`、`FeixunShared`、`openCGGallery` 等全部跨模块全局契约
 *   2. 统一手机外壳 `#fx-main-panel` 承载底部「飞讯 / CG图鉴」双 Tab，同时保留 `#fx-global-status`
 *   3. 通过 `mountSingletonRuntime('terminal', ...)` 实现热重载与切聊天时的 100% 幂等卸载
 */

import { mountSingletonRuntime } from '../../shared/bridge/host.js';
import { DisposableStore } from '../../shared/utils/dom.js';
import { publishCgGalleryGlobals } from '../../shared/contracts/cg-gallery-api.js';
import { FEIXUN_DB } from './data/feixun-db.js';
import shellChatCss from './ui/styles/shell-chat.css';
import chatAppearanceCss from './ui/styles/chat-appearance.css';
import contactListCss from './ui/styles/contact-list.css';
import contactProfileCss from './ui/styles/contact-profile.css';
import wechatNavCss from './ui/styles/wechat-nav.css';
import meTabCss from './ui/styles/me-tab.css';
import modalsSettingsCss from './ui/styles/modals-settings.css';
import settingsTabsExtraCss from './ui/styles/settings-tabs-extra.css';
import cgGalleryCss from './ui/styles/cg-gallery.css';
import mainlineSmsCss from './ui/styles/mainline-sms.css';
import momentsCss from './ui/styles/moments.css';
import forumCss from './ui/styles/forum.css';
import forumDetailCss from './ui/styles/forum-detail.css';
import chatComposerCss from './ui/styles/chat-composer.css';
import chatMediaCardsCss from './ui/styles/chat-media-cards.css';
import paymentCss from './ui/styles/payment.css';
import paymentDetailCss from './ui/styles/payment-detail.css';
import bountyCss from './ui/styles/bounty.css';
import oracleCss from './ui/styles/oracle.css';
import motionCss from './ui/styles/motion.css';
import panelHtml from './ui/templates/panel.html';
import settingsViewsHtml from './ui/templates/settings-views.html';
import modalsHtml from './ui/templates/modals.html';

import { getHostWin, getHostDoc, getJQ, apiGetVariables } from './core/host-env.js';
import { sharedQueue, uiState, syncSharedQueueLength, registerTerminalUiHooks } from './core/state.js';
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

import {
  isPanelVisible,
  openTerminalPanel,
  updateFloatingBallBadge,
  applyUnifiedTheme,
  updateGlobalBannerUI,
  updateCurrentTimeBarUI,
  syncHeaderAndViews,
  openTerminalToChat,
  bindShellDragAndBall,
} from './ui/shell-layout.js';
import {
  applyLiveAvatarSrc,
  renderContactList,
  buildContactList,
  bindContactAndAddCharEvents,
} from './ui/contact-list-ui.js';
import {
  openChat,
  renderChatMessages,
  fxSyncTypingBubbleUI,
  triggerPokeShake,
  updateSendButtonIcon,
  fxRestoreDraftFromMessages,
  bindChatViewEvents,
} from './ui/chat-view-ui.js';
import { setPendingAttachment } from './ui/chat-composer-ui.js';
import { showBallNotify, dismissBallNotify, showRedPacketToast, dismissRedPacketToast } from './ui/ball-notify-bubble.js';
import { updateChatRelBarUI } from './ui/chat-rel-bar-ui.js';
import { fxRenderEmojiPanel, fxCloseEmojiPanel, bindEmojiPanelOutsideClick } from './ui/emoji-panel-ui.js';
import { closeMentionPopup } from './ui/chat-mention-ui.js';
import { bindGlobalOverlayHandlers } from './ui/kit/overlay.js';
import { bindGlobalEmojiPreview } from './ui/kit/emoji-preview.js';
import { bindGlobalInlineEmojiRetry } from './ui/kit/media.js';
import { bindGroupModalsEvents } from './ui/group-modals-ui.js';
import { bindSettingsModalsEvents } from './ui/settings-modals-ui.js';
import { bindChatAppearance } from './ui/chat-appearance.js';
import { renderCheckpointsMonitor } from './ui/mainline-settings-ui.js';
import { bindApiAndSummaryModalsEvents } from './ui/api-summary-modals-ui.js';
import {
  renderCgTab,
  openCGGallery,
  bindCgTabEvents,
} from './ui/cg-tab-ui.js';
import {
  renderMeTab,
  bindMeTabEvents,
} from './ui/me-tab-ui.js';
import { bindRootTabSwipe, bindSwipeBackViews } from './ui/tab-swipe.js';
import {
  showCgViewer,
  destroyCgViewer,
} from './ui/cg-viewer-ui.js';
import { revokeAllMomentBlobs } from './core/moments-media.js';
import { renderDiscoverTab, renderMomentsView, updateDiscoverBadge, mountAndBindMomentsUI, openMomentsSubView } from './ui/moments-tab-ui.js';
import { renderForumView, handleForumBack, mountAndBindForumUI, resetForumUiForChatChange, openForumSubView } from './ui/forum-tab-ui.js';
import {
  openMomentsSettingsView,
  bindMomentsSettingsEvents,
} from './ui/moments-settings-ui.js';
import { openForumSettingsView, bindForumSettingsEvents } from './ui/forum-settings-ui.js';
import { disposePaymentTimers } from './core/payment-engine.js';
import { renderWalletView } from './ui/payment-ui.js';
import { handleMainlineBountyDones } from './core/bounty-engine.js';
import { syncOracleGuardInjection } from './core/oracle-engine.js';
import { handleTerminalShieldSettingsReady } from './core/prompt-shield.js';
import { renderBountyView, mountAndBindBountyUI, openBountySubView } from './ui/bounty-tab-ui.js';
import { openBountySettingsView, bindBountySettingsEvents } from './ui/bounty-settings-ui.js';
import { renderOracleView, handleOracleBack, refreshOracleDiscoverDot, mountAndBindOracleUI } from './ui/oracle-tab-ui.js';
import { openOracleSettingsView, bindOracleSettingsEvents } from './ui/oracle-settings-ui.js';

// 保留 FEIXUN_DB 引用供构建器 verifyToken 校验
void FEIXUN_DB;

// 注入 UI 回调供 core/* 异步引擎调用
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

// 顶层 0ms 发布跨脚本/跨正则公共接口契约
registerTerminalFeixunAssets();
publishMainlineBridge();
publishCgGalleryGlobals({
  openCGGallery,
  recordCGUnlock,
  cgSwitchImg,
  openCGFull,
  cgImgOnLoad,
  matchCGCharacter,
  characters: cgState.characters,
});

function registerHostEvent(eventName, handler, disposables) {
  if (typeof eventOn !== 'function' || !eventName) return;
  try {
    const sub = eventOn(eventName, handler);
    disposables.add(() => {
      try {
        if (sub && typeof sub.stop === 'function') sub.stop();
        else if (typeof eventRemoveListener === 'function') eventRemoveListener(eventName, handler);
      } catch {
        // ignore
      }
    });
  } catch {
    // ignore
  }
}

async function waitMvuReadyOptional() {
  try {
    if (typeof waitGlobalInitialized === 'function') {
      await waitGlobalInitialized('Mvu');
      return;
    }
    const start = Date.now();
    while (!(getHostWin()?.Mvu || globalThis.Mvu) && Date.now() - start < 8000) {
      await new Promise((r) => setTimeout(r, 200));
    }
  } catch {
    // ignore
  }
}

function purgeHostDom(doc, p$) {
  const selectors =
    '#fx-main-panel, #fx-backdrop, #fx-panel-reset-pill, .fx-modal, #fx-style, #fx-floating-ball, #cg-phone, .cg-shell, #cg-fx-style, .cg-fx-entry';
  if (p$ && uiState.floatingBall) {
    try {
      uiState.floatingBall.off();
      if (uiState.floatingBall.data('ui-draggable')) uiState.floatingBall.draggable('destroy');
    } catch { /* ignore */ }
    uiState.floatingBall.remove();
    uiState.floatingBall = null;
  }
  if (p$) {
    try { p$(selectors).remove(); } catch { /* ignore */ }
  }
  if (doc) {
    try { doc.querySelectorAll(selectors).forEach((el) => el.remove()); } catch { /* ignore */ }
  }
  if (typeof document !== 'undefined' && document && document !== doc) {
    try { document.querySelectorAll(selectors).forEach((el) => el.remove()); } catch { /* ignore */ }
  }
  destroyCgViewer();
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
      if (uiState.heartbeatTimer) {
        clearInterval(uiState.heartbeatTimer);
        uiState.heartbeatTimer = null;
      }
      if (uiState.thinkPollTimer) {
        clearInterval(uiState.thinkPollTimer);
        uiState.thinkPollTimer = null;
      }
      uiState.currentChatChar = null;
      uiState.activeDiscoverSubView = null;
      disposePaymentTimers();
      revokeAllMomentBlobs();
      disposables.dispose();
      purgeHostDom(doc, p$);
    },
  };

  await mountSingletonRuntime('terminal', runtimeInstance);
  purgeHostDom(doc, p$);

  // 注入整合样式表与正文图卡公共样式表
  const styleEl = doc.createElement('style');
  styleEl.id = 'fx-style';
  styleEl.textContent = `${shellChatCss}\n${chatAppearanceCss}\n${contactListCss}\n${contactProfileCss}\n${wechatNavCss}\n${meTabCss}\n${modalsSettingsCss}\n${settingsTabsExtraCss}\n${cgGalleryCss}\n${mainlineSmsCss}\n${momentsCss}\n${forumCss}\n${forumDetailCss}\n${chatComposerCss}\n${chatMediaCardsCss}\n${paymentCss}\n${paymentDetailCss}\n${bountyCss}\n${oracleCss}\n${motionCss}`;
  (doc.head || doc.body).appendChild(styleEl);

  if (!doc.getElementById('cg-card-style')) {
    const cardStyle = doc.createElement('style');
    cardStyle.id = 'cg-card-style';
    const cardIdx = cgGalleryCss.indexOf('.cg-card');
    cardStyle.textContent = cardIdx >= 0 ? cgGalleryCss.slice(cardIdx) : cgGalleryCss;
    (doc.head || doc.body).appendChild(cardStyle);
  }

  // 挂载终端手机面板，并将二级设置视图与全部弹窗内嵌在主面板内跟随窗口移动
  p$('body').append(panelHtml);
  p$('#fx-bottom-tabs').before(settingsViewsHtml);
  p$('#fx-main-panel').append(modalsHtml);

  loadCustomCharsIntoDB();
  let initialTheme = cgState.theme || 'light';
  try {
    const savedFxTheme = apiGetVariables({ type: 'global' })?.fx_theme_mode;
    if (savedFxTheme === 'dark' || savedFxTheme === 'light') initialTheme = savedFxTheme;
  } catch { /* ignore */ }
  applyUnifiedTheme(initialTheme, false);

  // 绑定全部子模块交互
  bindShellDragAndBall(disposables);
  bindContactAndAddCharEvents();
  bindChatViewEvents(disposables);
  bindGroupModalsEvents();
  mountAndBindMomentsUI();
  mountAndBindForumUI();
  mountAndBindBountyUI();
  mountAndBindOracleUI();
  bindSettingsModalsEvents();
  bindChatAppearance(disposables);
  bindMomentsSettingsEvents();
  bindForumSettingsEvents();
  bindBountySettingsEvents();
  bindOracleSettingsEvents();
  bindApiAndSummaryModalsEvents(disposables);
  bindCgTabEvents(disposables);
  bindMeTabEvents(disposables);
  bindGlobalOverlayHandlers(disposables, {
    closeEmojiPanel: fxCloseEmojiPanel,
    closeMentionPanel: closeMentionPopup,
  });
  bindEmojiPanelOutsideClick(disposables);
  bindGlobalEmojiPreview(disposables);
  bindGlobalInlineEmojiRetry();
  bindRootTabSwipe(disposables);
  bindSwipeBackViews(disposables);
  initCgHostObservers(disposables);
  initMainlineSmsCardObserver(disposables);
  initMainlineCoordinator(disposables, registerHostEvent, myProactiveVer);

  const chatChangedEvent =
    (typeof tavern_events !== 'undefined' && tavern_events.CHAT_CHANGED) || 'chat_id_changed';
  registerHostEvent(
    chatChangedEvent,
    () => {
      if (uiState.disposed) return;
      disposePaymentTimers();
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
      if (isPanelVisible()) {
        uiState.activeOverlayView = null;
        if (uiState.activeRootTab === 'me') syncHeaderAndViews();
        else if (uiState.activeRootTab === 'feixun') renderContactList();
        else syncHeaderAndViews();
      }
    },
    disposables
  );

  // 1 秒心跳：异 UID 世界书清理 + 共享队列长度同步 + 非法继承飞讯楼层自净
  uiState.heartbeatTimer = setInterval(() => {
    if (uiState.disposed) return;
    checkAndCleanDirtyWorldbook();
    syncSharedQueueLength();
    cleanDirtyFeixunData();
  }, 1000);

  const settingsReadyEvent =
    (typeof tavern_events !== 'undefined' && tavern_events.CHAT_COMPLETION_SETTINGS_READY) ||
    'chat_completion_settings_ready';
  registerHostEvent(settingsReadyEvent, handleTerminalShieldSettingsReady, disposables);

  // 监听主聊天生成结束（最新 AI 楼层 CG 解锁与幻觉标签自净；主动消息与飞讯联动统一由 initMainlineCoordinator 仲裁）
  const genEndedEvent =
    (typeof tavern_events !== 'undefined' && tavern_events.GENERATION_ENDED) || 'generation_ended';
  registerHostEvent(
    genEndedEvent,
    () => {
      if (uiState.disposed || sharedQueue.proactiveVer !== myProactiveVer) return;
      scanLatestForUnlocks();
    },
    disposables
  );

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

  // 后台异步热更新表情包清单、CG 图鉴映射与 MVU 联动
  fxSyncEmojiMap(false);
  migrateLegacyFeixunTimesIfNeeded()
    .catch(() => {})
    .finally(() => {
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
    if (mvu?.events?.VARIABLE_UPDATE_ENDED) {
      registerHostEvent(
        mvu.events.VARIABLE_UPDATE_ENDED,
        () => {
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
        },
        disposables
      );
    }
    console.log('【WuWa 终端 v4.0.0-v2】飞讯 + CG图鉴双 Tab 整合版已挂载，支持 CG 角色:', cgState.characters.join('、'));
  })();
}

const initHostDoc = getHostDoc();
if (initHostDoc && initHostDoc.body) {
  bootTerminalRuntime();
} else {
  const jq = getJQ();
  if (jq) {
    jq(() => {
      bootTerminalRuntime();
    });
  } else if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => bootTerminalRuntime(), { once: true });
    } else {
      bootTerminalRuntime();
    }
  }
}
