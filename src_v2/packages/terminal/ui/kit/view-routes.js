/**
 * @file kit/view-routes.js
 * @description 终端声明式视图路由与顶栏按钮映射表（供 shell-layout 统一消费）
 */

import { uiState, uiHooks } from '../../core/state.js';
import { getDisplayName } from '../../core/time-quote.js';

export const OVERLAY_VIEW_MAP = {
  'set-general': { id: 'fx-view-set-general', title: '通用设置' },
  'set-features': { id: 'fx-view-set-features', title: '功能设置' },
  'set-feixun': { id: 'fx-view-set-feixun', title: '飞讯设置' },
  'set-moments': { id: 'fx-view-set-moments', title: '动态设置' },
  'set-forum': { id: 'fx-view-set-forum', title: '论坛设置' },
  'set-bounty': { id: 'fx-view-set-bounty', title: '委托设置' },
  'set-oracle': { id: 'fx-view-set-oracle', title: '神鱼设置' },
  transfer: { id: 'fx-view-transfer', title: '转账' },
  redpacket: { id: 'fx-view-redpacket', title: '发红包' },
  'rp-detail': { id: 'fx-view-rp-detail', title: '红包详情', panelCls: 'fx-rp-detail-hdr' },
  wallet: { id: 'fx-view-wallet', title: '贝币钱包' },
  api: { id: 'fx-view-api', title: '独立 API 设置' },
  about: { id: 'fx-view-about', title: '关于角色卡' },
};

export const ALL_CTX_HDR_BTNS_SEL =
  '#fx-header-sign, #fx-back-btn, #fx-header-search-btn, #fx-header-plus-btn, ' +
  '#cg-header-search-btn, #cg-header-plus-btn, #fx-chat-more-btn, ' +
  '#fx-moments-search-btn, #fx-moments-plus-btn, #fx-forum-search-btn, #fx-forum-plus-btn, #fx-bounty-more-btn, #fx-oracle-settings-btn';

/** 声明式解析当前应激活视图与顶栏布局配置 */
export function resolveTargetViewConfig() {
  const fromMomentsChat = uiState.chatReturnTarget?.type === 'moments';
  if (uiState.activeOverlayView) {
    const info = OVERLAY_VIEW_MAP[uiState.activeOverlayView] || { id: 'fx-view-set-general', title: '设置' };
    const baseDepth = fromMomentsChat ? 3 : 2;
    return {
      ...info,
      depth: uiState.overlayReturnView ? baseDepth + 1 : baseDepth,
      showTabs: false,
      hdrBtns: ['#fx-back-btn'],
    };
  }
  if (uiState.activeRootTab === 'cg') {
    return {
      id: 'fx-view-cg',
      title: 'CG图鉴',
      depth: 0,
      showTabs: true,
      hdrBtns: ['#cg-header-search-btn', '#cg-header-plus-btn'],
      searchPair: ['#cg-header-search-btn', '#cg-search-bar'],
    };
  }
  if (uiState.activeRootTab === 'discover') {
    if (uiState.activeDiscoverSubView === 'moments') {
      return {
        id: 'fx-view-moments',
        title: '好友动态',
        depth: 1,
        immersiveCls: 'fx-moments-immersive',
        showTabs: false,
        hdrBtns: ['#fx-back-btn', '#fx-moments-plus-btn', '#fx-moments-search-btn'],
        searchPair: ['#fx-moments-search-btn', '#fx-mom-search-bar'],
        onRender: () => uiHooks.renderMomentsView(),
      };
    }
    if (uiState.activeDiscoverSubView === 'forum') {
      return {
        id: 'fx-view-forum',
        title: '索拉论坛',
        depth: 1,
        immersiveCls: 'fx-forum-immersive',
        showTabs: false,
        hdrBtns: ['#fx-back-btn', '#fx-forum-search-btn', '#fx-forum-plus-btn'],
        searchPair: ['#fx-forum-search-btn', '#fx-frm-search-bar'],
        onRender: () => uiHooks.renderForumView(),
      };
    }
    if (uiState.activeDiscoverSubView === 'bounty') {
      return {
        id: 'fx-view-bounty',
        title: '地区委托',
        depth: 1,
        immersiveCls: 'fx-forum-immersive',
        showTabs: false,
        hdrBtns: ['#fx-back-btn', '#fx-bounty-more-btn'],
        onRender: () => uiHooks.renderBountyView?.(),
      };
    }
    if (uiState.activeDiscoverSubView === 'oracle') {
      return {
        id: 'fx-view-oracle',
        title: '故事神鱼',
        depth: 1,
        showTabs: false,
        hdrBtns: ['#fx-back-btn', '#fx-header-sign', '#fx-oracle-settings-btn'],
        onRender: () => uiHooks.renderOracleView?.(),
      };
    }
    return {
      id: 'fx-view-discover',
      title: '发现',
      depth: 0,
      showTabs: true,
      hdrBtns: [],
      onRender: () => uiHooks.renderDiscoverTab(),
    };
  }
  if (uiState.activeRootTab === 'me') {
    return {
      id: 'fx-view-me',
      title: '我',
      hideTitle: true,
      depth: 0,
      panelCls: 'fx-me-seamless',
      showTabs: true,
      hdrBtns: [],
      onRender: () => uiHooks.renderMeTab(),
    };
  }
  const sub = uiState.activeSubView || 'list';
  if (sub === 'chat') {
    return {
      id: 'fx-view-chat',
      title: getDisplayName(uiState.currentChatChar || ''),
      depth: fromMomentsChat ? 2 : 1,
      keepBatchMode: true,
      showTabs: false,
      hdrBtns: ['#fx-back-btn', '#fx-header-sign', '#fx-chat-more-btn'],
      onRender: (p$) => {
        const ck = uiState.currentChatChar || '';
        const isGroup = ck.startsWith('group_');
        p$('#fx-group-mgr-btn').toggle(isGroup);
        p$('#fx-char-tags-btn').toggle(!isGroup && Boolean(ck));
      },
    };
  }
  if (sub === 'add-char') {
    return {
      id: 'fx-view-add-char',
      title: '添加角色',
      depth: 1,
      showTabs: false,
      hdrBtns: ['#fx-back-btn'],
    };
  }
  return {
    id: 'fx-view-list',
    title: '飞讯',
    depth: 0,
    showTabs: true,
    hdrBtns: ['#fx-header-search-btn', '#fx-header-plus-btn'],
    searchPair: ['#fx-header-search-btn', '#fx-list-search-bar'],
  };
}
