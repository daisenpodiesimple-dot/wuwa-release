/**
 * @file state.js
 * @description 终端全局运行时状态中心、串行写盘互斥锁与 UI 回调桥（消除循环依赖与隐式全局污染）
 */

import { ALLOWED_GLOBAL_KEYS } from '../../../shared/contracts/registry.js';
import { publishFeixunShared } from '../../../shared/contracts/cg-gallery-api.js';
import { getHostWin } from './host-env.js';
import { STORE_LOCK_DOMAINS, withDomainLock } from './services/store-kit.js';

/**
 * 获取挂载在 __WUWA_V2_RUNTIME__.terminalSharedState 下的跨热重载存活状态桶
 * （保证脚本重载时未落盘缓冲与互斥锁不丢失）
 */
function getPersistentRuntimeBucket() {
  const hw = getHostWin();
  const rootKey = ALLOWED_GLOBAL_KEYS.WUWA_V2_RUNTIME;
  if (!hw[rootKey]) hw[rootKey] = Object.create(null);
  const hub = hw[rootKey];
  if (!hub.terminalSharedState) {
    hub.terminalSharedState = {
      storeLock: Promise.resolve(),
      pendingLogs: {},
      quietPending: {},
      generationQueue: [],
      isQueueRunning: false,
      queueProcessorToken: null,
      currentTaskDesc: '',
      activeTaskId: null,
      inFlightGenIds: new Set(),
      maskedCharKey: null,
      summaryQueue: [],
      isSummaryRunning: false,
      isSyncing: false,
      pendingPhysicalResync: false,
      pendingPhysicalSyncAfterMainGen: false,
      isMainGenerating: false,
      firedMainlineHashes: [],
      lastWbSyncSig: null,
      wbSyncSigs: {},
      proactiveVer: 0,
    };
  }
  return hub.terminalSharedState;
}

export const sharedQueue = getPersistentRuntimeBucket();
sharedQueue.proactiveVer = (sharedQueue.proactiveVer || 0) + 1;

export const FeixunShared = {
  isReady: true,
  queueLength: sharedQueue.generationQueue.length,
};
publishFeixunShared(FeixunShared);

export function syncSharedQueueLength() {
  FeixunShared.queueLength = sharedQueue.generationQueue.length;
}

/**
 * 飞讯 feixun_logs / fx_summaries 读写串行互斥锁（委托至 store-kit 分域锁，15 秒超时防死锁且绝不并发放行）
 * @template T
 * @param {() => Promise<T>} fn
 * @returns {Promise<T>}
 */
export async function withStoreLock(fn) {
  return withDomainLock(STORE_LOCK_DOMAINS.FEIXUN_LOGS, fn, { timeoutMs: 15000 });
}

/** 本实例 UI 与会话瞬态状态 */
export const uiState = {
  /** 底部一级页签：'feixun' | 'cg' | 'discover' | 'me' */
  activeRootTab: 'feixun',
  /** 一级页签左右滑切换方向提示：'' | 'next' | 'prev' */
  pendingTabSwipeDir: '',
  /** 飞讯内部子视图：'list' | 'chat' | 'add-char' */
  activeSubView: 'list',
  /** 发现页内部子视图：null | 'moments' | 'forum' */
  activeDiscoverSubView: null,
  /** 从好友动态跳入聊天时的返回目标（保留原滚动位置） */
  chatReturnTarget: null,
  /** 返回好友动态后待恢复的滚动高度 */
  pendingMomentsScrollTop: null,
  /** 好友动态状态提示文案 */
  momentsStatusText: '',
  /** 索拉论坛状态提示文案 */
  forumStatusText: '',
  /** 地区委托状态提示文案 */
  bountyStatusText: '',
  /** 覆盖式设置子页：null | 'set-general' | 'set-features' | 'set-feixun' | 'set-moments' | 'set-forum' | 'set-bounty' | 'set-oracle' | 'set-radio' | 'api' | 'about' | 'credits' */
  activeOverlayView: null,
  currentChatChar: null,
  composerCharKey: null,
  pageSize: 20,
  loadedCount: {},
  batchMode: false,
  batchCharKey: null,
  batchSelected: new Set(),
  pendingReply: null,
  pendingAttachment: null,
  activeEmojiTabId: null,
  emojiManageMode: false,
  emojiSearchOpen: false,
  emojiSearchQuery: '',
  emojiTabsExpanded: false,
  cgCharTabsExpanded: false,
  emojiRenderSeq: 0,
  proactiveSkippedByAffinity: 0,
  floatingBall: null,
  panelCustomPos: null,
  heartbeatTimer: null,
  thinkPollTimer: null,
  disposed: false,
};

/**
 * UI 钩子注册表（由 ui/* 模块注入，供 core/* 异步任务无环调用）
 */
export const uiHooks = {
  updateGlobalBannerUI: () => {},
  updateCurrentTimeBarUI: () => {},
  updateFloatingBallBadge: () => {},
  buildContactList: () => {},
  renderContactList: async () => {},
  openChat: async () => {},
  renderChatMessages: () => {},
  updateChatRelBarUI: () => {},
  syncTypingBubbleUI: () => {},
  triggerPokeShake: () => {},
  updateSendButtonIcon: () => {},
  setPendingAttachment: () => {},
  restoreDraftFromMessages: () => {},
  renderEmojiPanel: () => {},
  applyLiveAvatarSrc: () => {},
  renderCgTab: () => {},
  renderMeTab: () => {},
  renderDiscoverTab: () => {},
  renderMomentsView: () => {},
  renderForumView: () => {},
  handleForumBack: () => false,
  renderOracleView: () => {},
  handleOracleBack: () => false,
  refreshOracleDiscoverDot: () => {},
  updateDiscoverBadge: () => {},
  openMomentsSettingsView: () => {},
  openForumSettingsView: () => {},
  openBountySettingsView: () => {},
  openOracleSettingsView: () => {},
  openRadioSettingsView: () => {},
  openRadioView: () => {},
  handleRadioBack: () => false,
  closeRadioIfOpen: () => {},
  syncRadioTheme: () => {},
  syncRadioClock: () => {},
  syncDiscoverRadioPill: () => {},
  renderCheckpointsMonitor: () => {},
  openTerminalToChat: async () => {},
  openTerminalPanel: () => {},
  openMomentsSubView: () => {},
  openForumSubView: () => {},
  openBountySubView: () => {},
  openWalletView: () => {},
  openRadioSubView: () => {},
  openCGGallery: () => {},
  showCgViewer: () => {},
  showBallNotify: () => {},
  dismissBallNotify: () => {},
  showRedPacketToast: () => {},
  dismissRedPacketToast: () => {},
  isPanelVisible: () => false,
};

export function registerTerminalUiHooks(partial) {
  Object.assign(uiHooks, partial);
}

export function isWatchingChat(charKey) {
  return (
    Boolean(charKey) &&
    !uiState.activeOverlayView &&
    uiState.activeRootTab === 'feixun' &&
    uiState.activeSubView === 'chat' &&
    uiState.currentChatChar === charKey &&
    Boolean(uiHooks.isPanelVisible())
  );
}
