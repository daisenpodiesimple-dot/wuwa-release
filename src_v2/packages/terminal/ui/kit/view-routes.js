/**
 * @file kit/view-routes.js
 * @description 终端声明式视图路由注册表与顶栏按钮映射（接入 shell-router 与 shell-header）
 */

import { uiState, uiHooks } from '../../core/state.js';
import { getDisplayName } from '../../core/time-quote.js';
import { getRouteDef, registerRoute, resolveRouteFromUiState } from '../shell/shell-router.js';

export const OVERLAY_VIEW_MAP = {
  'set-general': { id: 'fx-view-set-general', title: '通用设置' },
  'set-features': { id: 'fx-view-set-features', title: '功能设置' },
  'set-feixun': { id: 'fx-view-set-feixun', title: '飞讯设置' },
  'set-moments': { id: 'fx-view-set-moments', title: '动态设置' },
  'set-forum': { id: 'fx-view-set-forum', title: '论坛设置' },
  'set-bounty': { id: 'fx-view-set-bounty', title: '委托设置' },
  'set-oracle': { id: 'fx-view-set-oracle', title: '神鱼设置' },
  'set-radio': { id: 'fx-view-set-radio', title: '电台设置' },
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

const hasDiscoverChatReturn = (st) => ['moments', 'forum', 'bounty'].includes(st?.chatReturnTarget?.type);

const BASE_ROUTE_DEFS = [
  {
    id: 'mobile:home', domId: 'fx-view-home', kind: 'tab', rootTab: 'home',
    title: '终端', depth: 0, showTabs: false, hdrBtns: [],
  },
  {
    id: 'mobile:settings', domId: 'fx-view-me', kind: 'tab', rootTab: 'settings',
    title: '设置', depth: 0, showTabs: false, hdrBtns: ['#fx-back-btn'],
  },
  {
    id: 'feixun:list', aliases: ['list'], domId: 'fx-view-list', kind: 'tab', rootTab: 'feixun', subView: 'list',
    title: '飞讯', depth: 0, showTabs: true,
    hdrBtns: ['#fx-header-search-btn', '#fx-header-plus-btn'],
    searchPair: ['#fx-header-search-btn', '#fx-list-search-bar'],
  },
  {
    id: 'feixun:chat', aliases: ['chat'], domId: 'fx-view-chat', kind: 'subview', rootTab: 'feixun', subView: 'chat',
    getTitle: () => getDisplayName(uiState.currentChatChar || ''),
    depth: ({ uiState: st }) => (hasDiscoverChatReturn(st) ? 2 : 1),
    keepBatchMode: true, inNarrowHeader: true, showTabs: false,
    hdrBtns: ['#fx-back-btn', '#fx-header-sign', '#fx-chat-more-btn'],
    onRender: (p$) => {
      const ck = uiState.currentChatChar || '';
      const isGroup = ck.startsWith('group_');
      p$('#fx-group-mgr-btn').css('display', isGroup ? 'flex' : 'none');
      p$('#fx-char-tags-btn').css('display', !isGroup && Boolean(ck) ? 'flex' : 'none');
    },
  },
  {
    id: 'feixun:add-char', aliases: ['add-char'], domId: 'fx-view-add-char', kind: 'subview', rootTab: 'feixun', subView: 'add-char',
    title: '添加角色', depth: 1, showTabs: false, hdrBtns: ['#fx-back-btn'],
  },
  {
    id: 'cg:main', aliases: ['cg'], domId: 'fx-view-cg', kind: 'tab', rootTab: 'cg',
    title: 'CG图鉴', depth: 0, showTabs: true,
    hdrBtns: ['#cg-header-search-btn', '#cg-header-plus-btn'],
    searchPair: ['#cg-header-search-btn', '#cg-search-bar'],
  },
  {
    id: 'discover:main', aliases: ['discover'], domId: 'fx-view-discover', kind: 'tab', rootTab: 'discover',
    title: '发现', depth: 0, showTabs: true, hdrBtns: [],
    onRender: () => uiHooks.renderDiscoverTab(),
  },
  {
    id: 'discover:moments', aliases: ['moments'], domId: 'fx-view-moments', kind: 'subview', rootTab: 'discover', discoverSubView: 'moments',
    title: '好友动态', depth: 1, immersiveCls: 'fx-moments-immersive', showTabs: false,
    hdrBtns: ['#fx-back-btn', '#fx-moments-plus-btn', '#fx-moments-search-btn'],
    searchPair: ['#fx-moments-search-btn', '#fx-mom-search-bar'],
    onRender: () => uiHooks.renderMomentsView(),
  },
  {
    id: 'discover:forum', aliases: ['forum'], domId: 'fx-view-forum', kind: 'subview', rootTab: 'discover', discoverSubView: 'forum',
    title: '索拉论坛', depth: 1, immersiveCls: 'fx-forum-immersive', showTabs: false,
    hdrBtns: ['#fx-back-btn', '#fx-forum-search-btn', '#fx-forum-plus-btn'],
    searchPair: ['#fx-forum-search-btn', '#fx-frm-search-bar'],
    onRender: () => uiHooks.renderForumView(),
    onBack: () => Boolean(uiHooks.handleForumBack?.()),
  },
  {
    id: 'discover:bounty', aliases: ['bounty'], domId: 'fx-view-bounty', kind: 'subview', rootTab: 'discover', discoverSubView: 'bounty',
    title: '地区委托', depth: 1, immersiveCls: 'fx-forum-immersive', showTabs: false,
    hdrBtns: ['#fx-back-btn', '#fx-bounty-more-btn'],
    onRender: () => uiHooks.renderBountyView?.(),
  },
  {
    id: 'discover:oracle', aliases: ['oracle'], domId: 'fx-view-oracle', kind: 'subview', rootTab: 'discover', discoverSubView: 'oracle',
    title: '故事神鱼', depth: 1, inNarrowHeader: true, showTabs: false,
    hdrBtns: ['#fx-back-btn', '#fx-header-sign', '#fx-oracle-settings-btn'],
    onRender: () => uiHooks.renderOracleView?.(),
    onBack: () => Boolean(uiHooks.handleOracleBack?.()),
  },
  {
    id: 'me:main', aliases: ['me'], domId: 'fx-view-me', kind: 'tab', rootTab: 'me',
    title: '我', hideTitle: true, depth: 0, panelCls: 'fx-me-seamless', showTabs: true, hdrBtns: [],
    onRender: () => uiHooks.renderMeTab(),
  },
  {
    id: 'radio:main', aliases: ['radio'], domId: 'fx-view-radio', kind: 'fullscreen', rootTab: 'discover',
    title: '先约电台',
    getTitle: () => uiHooks.getRadioHeaderTitle?.() || '先约电台',
    getActions: () => uiHooks.getRadioHeaderActions?.() || [],
    depth: 1, fullscreen: true, showTabs: false, hdrBtns: ['#fx-back-btn'],
    onEnter: ({ params, reason }) => uiHooks.openRadioView?.({ ...(params || {}), source: params?.source || 'discover', reason, fromRouter: true }),
    onExit: ({ immediate, reason }) => {
      if (immediate) uiHooks.closeRadioSettingsOverlay?.({ immediate: true });
      uiHooks.closeRadioIfOpen?.(immediate ? { viaBack: true, immediate: true } : (reason === 'minimize' ? 'minimize' : 'back'));
    },
    onBack: () => Boolean(uiHooks.handleRadioBack?.()),
  },
];

let routesRegistered = false;

/** 注册终端全量声明式路由（幂等，支持电台及设置页无缝接入） */
export function ensureTerminalRoutesRegistered(regFn = registerRoute) {
  if (routesRegistered && getRouteDef('feixun:list')) return;
  routesRegistered = true;
  for (const def of BASE_ROUTE_DEFS) regFn(def.id, def);
  for (const [key, meta] of Object.entries(OVERLAY_VIEW_MAP)) {
    regFn(`overlay:${key}`, {
      aliases: [key],
      domId: meta.id,
      kind: 'overlay',
      overlayKey: key,
      title: meta.title,
      panelCls: meta.panelCls || '',
      depth: ({ uiState: st }) => (hasDiscoverChatReturn(st) ? 3 : 2) + (st.overlayReturnView ? 1 : 0),
      showTabs: false,
      hdrBtns: ['#fx-back-btn'],
    });
  }
}

/** 声明式解析当前应激活视图与顶栏布局配置（兼容外部直接读取） */
export function resolveTargetViewConfig() {
  ensureTerminalRoutesRegistered();
  const routeId = resolveRouteFromUiState(uiState);
  const def = getRouteDef(routeId) || { domId: 'fx-view-set-general', title: '设置', depth: 2, showTabs: false, hdrBtns: ['#fx-back-btn'] };
  const depth = typeof def.depth === 'function' ? def.depth({ uiState }) : def.depth;
  return {
    id: def.domId,
    title: typeof def.getTitle === 'function' ? def.getTitle() : def.title,
    hideTitle: Boolean(def.hideTitle),
    depth,
    immersiveCls: def.immersiveCls || undefined,
    panelCls: def.panelCls || undefined,
    keepBatchMode: Boolean(def.keepBatchMode),
    inNarrowHeader: Boolean(def.inNarrowHeader),
    showTabs: Boolean(def.showTabs),
    hdrBtns: def.hdrBtns || [],
    actions: typeof def.getActions === 'function' ? def.getActions() : def.actions,
    searchPair: def.searchPair || undefined,
    onRender: def.onRender || undefined,
  };
}
