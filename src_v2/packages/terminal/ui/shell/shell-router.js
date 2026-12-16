/**
 * @file ui/shell/shell-router.js
 * @description 终端声明式视图路由器：统一导航栈、生命周期钩子（onEnter/onExit/onBack）、遗留 uiState 协调与关窗清理
 */

import { getJQ } from '../../core/host-env.js';
import { uiState, uiHooks } from '../../core/state.js';
import { registerRuntimeResettable } from '../../core/services/store-kit.js';

const TRANSIENT_CLASSES =
  'fx-anim-fade-up fx-anim-slide-in fx-anim-slide-back fx-anim-tab-in fx-anim-tab-next fx-anim-tab-prev is-exiting';

const routerState = {
  defs: new Map(), aliases: new Map(), navStack: [], lastRenderedId: '', lastRenderedDepth: 0, renderFn: null,
};

/** 停止思考轮询定时器 */
export function clearThinkPolling() {
  if (uiState.thinkPollTimer) { clearInterval(uiState.thinkPollTimer); uiState.thinkPollTimer = null; }
}

function resolveRouteId(id) {
  const raw = String(id || '').trim();
  return raw ? (routerState.defs.has(raw) ? raw : routerState.aliases.get(raw) || null) : null;
}

function computeDepth(def, params = {}) {
  if (!def) return 0;
  return typeof def.depth === 'function' ? Number(def.depth({ uiState, navStack: routerState.navStack, params })) || 0 : Number(def.depth) || 0;
}

function makeFrame(def, params = {}) {
  return { routeId: def.id, domId: def.domId || '', kind: def.kind || 'subview', depth: computeDepth(def, params), params: { ...params } };
}

/** 登记声明式路由定义及可选别名 */
export function registerRoute(id, def = {}) {
  const canonical = String(id || '').trim();
  if (!canonical) return null;
  const entry = {
    domId: '', kind: 'subview', rootTab: null, subView: null, discoverSubView: null, overlayKey: null, depth: 0,
    showTabs: false, keepBatchMode: false, immersiveCls: '', panelCls: '', fullscreen: false, inNarrowHeader: false,
    title: '', hideTitle: false, hdrBtns: [], searchPair: null,
    ...def, id: canonical,
  };
  routerState.defs.set(canonical, entry);
  routerState.aliases.set(canonical, canonical);
  if (entry.overlayKey) routerState.aliases.set(entry.overlayKey, canonical);
  if (Array.isArray(def.aliases)) def.aliases.forEach((a) => { const k = String(a || '').trim(); if (k) routerState.aliases.set(k, canonical); });
  return entry;
}

export function getRouteDef(id) {
  const canonical = resolveRouteId(id);
  return canonical ? routerState.defs.get(canonical) || null : null;
}

export function setRouteRenderer(fn) {
  routerState.renderFn = typeof fn === 'function' ? fn : null;
}

/** 根据兼容字段 uiState 推导当前规范 routeId */
export function resolveRouteFromUiState(state = uiState) {
  if (state.activeOverlayView) return resolveRouteId(state.activeOverlayView) || resolveRouteId('set-general') || 'overlay:set-general';
  if (state.activeRootTab === 'home') return 'mobile:home';
  if (state.activeRootTab === 'settings') return 'mobile:settings';
  if (state.activeRootTab === 'cg') return resolveRouteId('cg:main') || 'cg:main';
  if (state.activeRootTab === 'discover') {
    const sub = state.activeDiscoverSubView;
    return (sub && resolveRouteId(`discover:${sub}`)) || resolveRouteId('discover:main') || 'discover:main';
  }
  if (state.activeRootTab === 'me') return resolveRouteId('me:main') || 'me:main';
  const sub = state.activeSubView || 'list';
  return resolveRouteId(sub === 'chat' ? 'feixun:chat' : sub === 'add-char' ? 'feixun:add-char' : 'feixun:list') || 'feixun:list';
}

function projectFrameToUiState(frame, def) {
  if (!frame || !def) return;
  if (def.kind === 'tab') {
    uiState.activeRootTab = def.rootTab || 'feixun';
    uiState.activeOverlayView = null;
    uiState.overlayReturnView = null;
    uiState.activeDiscoverSubView = null;
    if (uiState.activeRootTab === 'feixun') uiState.activeSubView = 'list';
  } else if (def.kind === 'subview') {
    uiState.activeOverlayView = null;
    uiState.overlayReturnView = null;
    uiState.activeRootTab = def.rootTab || 'feixun';
    uiState.activeDiscoverSubView = def.rootTab === 'discover' ? (def.discoverSubView || null) : null;
    if (def.rootTab === 'feixun') uiState.activeSubView = def.subView || 'list';
  } else if (def.kind === 'overlay') {
    uiState.activeOverlayView = def.overlayKey || frame.routeId;
    const prev = routerState.navStack.length >= 2 ? routerState.navStack[routerState.navStack.length - 2] : null;
    const prevDef = prev ? routerState.defs.get(prev.routeId) : null;
    uiState.overlayReturnView = prevDef?.kind === 'overlay' ? (prevDef.overlayKey || prev.routeId) : null;
  } else if (def.kind === 'fullscreen') {
    uiState.activeOverlayView = null;
    uiState.overlayReturnView = null;
  }
}

function exitFramesReverse(frames, nextFrame, reason, immediate = false) {
  for (let i = frames.length - 1; i >= 0; i--) {
    const frame = frames[i];
    const def = routerState.defs.get(frame.routeId);
    if (frame.routeId === 'overlay:api' || def?.overlayKey === 'api') clearThinkPolling();
    try { def?.onExit?.({ frame, next: nextFrame || null, reason, immediate, uiState }); }
    catch (err) { console.warn('[shell-router] onExit 异常:', frame.routeId, err); }
  }
}

function emitRender(prevFrame, nextFrame, params = {}) {
  const isFirstNav = !routerState.lastRenderedId;
  const viewChanged = routerState.lastRenderedId !== nextFrame.domId;
  const prevDepth = routerState.lastRenderedDepth;
  routerState.lastRenderedId = nextFrame.domId;
  routerState.lastRenderedDepth = nextFrame.depth;
  routerState.renderFn?.({ prev: prevFrame || null, current: nextFrame, def: routerState.defs.get(nextFrame.routeId) || null, isFirstNav, viewChanged, prevDepth, params });
}

function ensureBaseFrame() {
  if (routerState.navStack.length > 0) return;
  const tab = uiState.activeRootTab || 'feixun';
  const baseDef = getRouteDef(`${tab}:list`) || getRouteDef(`${tab}:main`) || getRouteDef('feixun:list');
  if (baseDef) routerState.navStack.push(makeFrame(baseDef));
}

// 从应用桌面直达的子页，返回时保留原入口。通过设置和发现进入的路径保持不变。
function parentTab(def) {
  if (def.rootTab === 'discover' && routerState.navStack[0]?.routeId === 'mobile:home') return 'mobile:home';
  if (def.id === 'discover:oracle' && routerState.navStack[0]?.routeId !== 'discover:main') return 'mobile:settings';
  return def.rootTab === 'discover' ? 'discover:main' : 'feixun:list';
}

/** 声明式导航到指定路由（入栈/切根并触发生命周期） */
export function navigateTo(id, params = {}) {
  const def = getRouteDef(id);
  if (!def) return null;
  ensureBaseFrame();
  const prevTop = routerState.navStack[routerState.navStack.length - 1] || null;
  const nextFrame = makeFrame(def, params);
  let popped = [];
  if (def.kind === 'tab') {
    popped = routerState.navStack.filter((f) => f.routeId !== nextFrame.routeId);
    routerState.navStack = [nextFrame];
  } else if (def.kind === 'subview') {
    const baseId = parentTab(def);
    const baseDef = getRouteDef(baseId);
    popped = prevTop?.routeId === nextFrame.routeId && !params.replace ? [] : routerState.navStack.filter((f, idx) => !(idx === 0 && f.routeId === baseId));
    routerState.navStack = [...(baseDef ? [makeFrame(baseDef)] : []), nextFrame];
  } else if (prevTop && (prevTop.routeId === nextFrame.routeId || params.replace)) {
    popped = prevTop.routeId !== nextFrame.routeId ? [routerState.navStack.pop()] : [];
    if (prevTop.routeId === nextFrame.routeId) routerState.navStack[routerState.navStack.length - 1] = nextFrame;
    else routerState.navStack.push(nextFrame);
  } else {
    routerState.navStack.push(nextFrame);
  }
  exitFramesReverse(popped, nextFrame, params.reason || 'navigate', Boolean(params.immediate));
  projectFrameToUiState(nextFrame, def);
  if (!prevTop || prevTop.routeId !== nextFrame.routeId || params.forceEnter) {
    def.onEnter?.({ frame: nextFrame, prev: prevTop, reason: params.reason || 'navigate', params, uiState });
  }
  const skipFromRadio = prevTop?.routeId === 'radio:main' && def.kind !== 'overlay' && def.id !== 'radio:main';
  emitRender(prevTop, nextFrame, skipFromRadio ? { skipEnterAnim: true, ...params } : params);
  return getCurrentRoute();
}

function buildExpectedChain(effectiveId) {
  const def = routerState.defs.get(effectiveId);
  if (!def) return [];
  if (def.kind === 'tab') return [makeFrame(def)];

  const ret = uiState.chatReturnTarget;
  const fromDiscover = ret?.type === 'moments' || ret?.type === 'forum' || ret?.type === 'bounty';
  if (def.kind === 'subview') {
    const chain = [];
    if (fromDiscover && effectiveId === 'feixun:chat') {
      const d1 = getRouteDef(`discover:${ret.type}`);
      const d0 = getRouteDef(d1 ? parentTab(d1) : 'discover:main');
      if (d0) chain.push(makeFrame(d0));
      if (d1) chain.push(makeFrame(d1));
    } else {
      const b = getRouteDef(parentTab(def));
      if (b) chain.push(makeFrame(b));
    }
    return [...chain, makeFrame(def)];
  }

  const savedBg = routerState.navStack.filter((f) => f.kind !== 'overlay' && f.kind !== 'fullscreen');
  let chain = savedBg.length > 0 ? savedBg.map((f) => ({ ...f })) : [];
  if (!chain.length) {
    const bgId = uiState.activeDiscoverSubView ? `discover:${uiState.activeDiscoverSubView}` : uiState.activeSubView === 'chat' ? 'feixun:chat' : `${uiState.activeRootTab || 'feixun'}:list`;
    const subDef = getRouteDef(bgId) || getRouteDef(`${uiState.activeRootTab || 'feixun'}:main`);
    if (subDef) chain = buildExpectedChain(subDef.id);
  }
  if (uiState.overlayReturnView) {
    const parentDef = getRouteDef(uiState.overlayReturnView);
    if (parentDef && parentDef.id !== def.id) chain.push(makeFrame(parentDef));
  }
  return [...chain, makeFrame(def)];
}

/** 将直接修改 uiState 的遗留跳转同步到路由栈并渲染 */
export function reconcileUiState(params = {}) {
  const effectiveId = resolveRouteFromUiState(uiState);
  const def = routerState.defs.get(effectiveId);
  if (!def) return null;
  const prevTop = routerState.navStack[routerState.navStack.length - 1] || null;
  if (prevTop && prevTop.routeId === effectiveId) {
    prevTop.depth = computeDepth(def, params);
    emitRender(prevTop, prevTop, params);
    return getCurrentRoute();
  }
  const nextChain = buildExpectedChain(effectiveId);
  const nextTop = nextChain[nextChain.length - 1] || makeFrame(def, params);
  const nextIds = new Set(nextChain.map((f) => f.routeId));
  const removed = routerState.navStack.filter((f) => !nextIds.has(f.routeId));
  routerState.navStack = nextChain;
  exitFramesReverse(removed, nextTop, params.reason || 'sync', Boolean(params.immediate));
  def.onEnter?.({ frame: nextTop, prev: prevTop, reason: params.reason || 'sync', params, uiState });
  const skipFromRadio = prevTop?.routeId === 'radio:main' && def.kind !== 'overlay' && def.id !== 'radio:main';
  emitRender(prevTop, nextTop, skipFromRadio ? { skipEnterAnim: true, ...params } : params);
  return getCurrentRoute();
}

/** 统一返回上一层路由（优先触发当前路由 onBack 钩子） */
export function goBack(params = {}) {
  ensureBaseFrame();
  const top = routerState.navStack[routerState.navStack.length - 1] || null;
  const topDef = top ? routerState.defs.get(top.routeId) : null;
  const prev = routerState.navStack.length >= 2 ? routerState.navStack[routerState.navStack.length - 2] : null;
  if (topDef?.onBack?.({ frame: top, prev, params, uiState })) return true;
  if (routerState.navStack.length <= 1) return false;

  const popped = routerState.navStack.pop();
  const target = routerState.navStack[routerState.navStack.length - 1];
  const targetDef = routerState.defs.get(target.routeId);
  if (popped.routeId === 'feixun:chat') {
    const ret = uiState.chatReturnTarget;
    if (ret?.type === 'moments') uiState.pendingMomentsScrollTop = Number(ret.scrollTop) || 0;
    if (ret?.type === 'forum') uiState.pendingForumReturnState = { ...ret };
    uiState.chatReturnTarget = null;
    uiState.currentChatChar = null;
  }
  exitFramesReverse([popped], target, params.exitMode || 'back', false);
  projectFrameToUiState(target, targetDef);
  targetDef?.onEnter?.({ frame: target, prev: popped, reason: 'back', params, uiState });
  const skipEnterAnim = popped.routeId === 'radio:main';
  emitRender(popped, target, { isBack: true, poppedId: popped.routeId, ...(skipEnterAnim ? { skipEnterAnim: true } : {}), ...params });
  return true;
}

export function getCurrentRoute() {
  const top = routerState.navStack[routerState.navStack.length - 1] || null;
  return top ? { ...top, params: { ...top.params }, def: routerState.defs.get(top.routeId) || null } : null;
}

export function getNavStack() {
  return routerState.navStack.map((f) => ({ ...f, params: { ...f.params } }));
}

/** 清理叠层/全屏/子视图并剥离遗留转场动画类（防止重开终端闪烁） */
export function closeAllViews({ immediate = true, includeSubViews = false, clearRadioDom = true, reason = 'close' } = {}) {
  const keepKinds = includeSubViews ? new Set(['tab']) : new Set(['tab', 'subview']);
  const toExit = routerState.navStack.filter((f) => !keepKinds.has(f.kind));
  routerState.navStack = routerState.navStack.filter((f) => keepKinds.has(f.kind));
  exitFramesReverse(toExit, routerState.navStack[routerState.navStack.length - 1] || null, reason, immediate);

  const p$ = getJQ();
  if (immediate && p$) {
    p$('.fx-view, #fx-view-set-radio').removeClass(TRANSIENT_CLASSES);
    p$('#fx-view-set-radio').removeClass('active');
    if (clearRadioDom) {
      p$('#fx-view-radio').removeClass(`${TRANSIENT_CLASSES} active fx-radio-exit-back`);
      p$('#fx-main-panel').removeAttr('data-radio-open');
    }
  }
  routerState.lastRenderedId = '';
  routerState.lastRenderedDepth = 0;
}

/** 面板关闭专用清理钩子（避免电台或覆盖层在重开终端时残留滑出动画） */
export function onTerminalClose(opts = {}) {
  clearThinkPolling();
  const immediate = opts.immediate !== false;
  uiHooks.closeRadioSettingsOverlay?.({ immediate: true });
  const p$ = getJQ();
  const radioOpen = Boolean(p$ && (p$('#fx-view-radio').hasClass('active') || p$('#fx-main-panel').attr('data-radio-open') === '1'));
  if (radioOpen) { try { uiHooks.closeRadioIfOpen?.(immediate ? 'immediate' : 'back'); } catch { /* ignore */ } }
  closeAllViews({ immediate, includeSubViews: Boolean(opts.includeSubViews), clearRadioDom: !radioOpen || immediate, reason: 'panel_close' });
  uiState.activeOverlayView = null;
  uiState.overlayReturnView = null;
  uiState.chatReturnTarget = null;
}

/** 重置路由器状态（用于切聊天或 runtime teardown） */
export function resetRouter(reason = 'reset') {
  closeAllViews({ immediate: true, includeSubViews: true, clearRadioDom: true, reason });
  routerState.navStack = [];
  routerState.lastRenderedId = '';
  routerState.lastRenderedDepth = 0;
  uiState.activeRootTab = 'feixun';
  uiState.activeSubView = 'list';
  for (const key of ['activeDiscoverSubView', 'activeOverlayView', 'overlayReturnView', 'chatReturnTarget', 'currentChatChar']) {
    uiState[key] = null;
  }
}

registerRuntimeResettable('terminal:shell-router', (reason) => resetRouter(reason));
