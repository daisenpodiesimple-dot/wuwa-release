/**
 * @file state.js
 * @description 终端全局运行时状态中心、串行写盘互斥锁与 UI 回调桥（消除循环依赖与隐式全局污染）
 */

import { ALLOWED_GLOBAL_KEYS } from '../../../shared/contracts/registry.js';
import { publishFeixunShared } from '../../../shared/contracts/cg-gallery-api.js';
import { getHostWin } from './host-env.js';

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
      currentTaskDesc: '',
      activeTaskId: null,
      maskedCharKey: null,
      summaryQueue: [],
      isSummaryRunning: false,
      isSyncing: false,
      lastWbSyncSig: null,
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
 * 飞讯 feixun_logs / fx_summaries 读写串行互斥锁（10 秒超时防死锁）
 * @template T
 * @param {() => Promise<T>} fn
 * @returns {Promise<T>}
 */
export async function withStoreLock(fn) {
  const prev = sharedQueue.storeLock || Promise.resolve();
  let release;
  const cur = new Promise((r) => {
    release = r;
  });
  sharedQueue.storeLock = cur;
  await Promise.race([
    prev.catch(() => {}),
    new Promise((r) => setTimeout(r, 10000)),
  ]);
  try {
    return await fn();
  } finally {
    release();
  }
}

/** 本实例 UI 与会话瞬态状态 */
export const uiState = {
  /** 底部一级页签：'feixun' | 'cg' | 'discover' | 'me' */
  activeRootTab: 'feixun',
  /** 飞讯内部子视图：'list' | 'chat' | 'add-char' */
  activeSubView: 'list',
  /** 「我」内部子视图：null | 'settings' | 'settings-sub' | 'api' */
  activeMeSubView: null,
  /** 当前二级设置分组：'appearance' | 'icon' | 'storage' | 'memory' | 'inject' | 'proactive' */
  activeSettingsSec: 'appearance',
  currentChatChar: null,
  pageSize: 20,
  loadedCount: {},
  batchMode: false,
  batchCharKey: null,
  batchSelected: new Set(),
  pendingReply: null,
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
  syncTypingBubbleUI: () => {},
  triggerPokeShake: () => {},
  updateSendButtonIcon: () => {},
  renderEmojiPanel: () => {},
  applyLiveAvatarSrc: () => {},
  renderCgTab: () => {},
  renderMeTab: () => {},
  openCGGallery: () => {},
  showCgViewer: () => {},
  isPanelVisible: () => false,
};

export function registerTerminalUiHooks(partial) {
  Object.assign(uiHooks, partial);
}

export function isWatchingChat(charKey) {
  return (
    Boolean(charKey) &&
    uiState.activeRootTab === 'feixun' &&
    uiState.activeSubView === 'chat' &&
    uiState.currentChatChar === charKey &&
    Boolean(uiHooks.isPanelVisible())
  );
}
