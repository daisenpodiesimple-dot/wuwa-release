/**
 * @file ui/shell/nav-topology.js
 * @description 终端三态导航拓扑真源（ios / pc-classic-wide / classic-compact）、栈重建纯函数与顶栏返回键真值表
 */

import { getHostDoc, isPhoneViewport } from '../../core/host-env.js';
import { uiState } from '../../core/state.js';
import { isPcCompactMode } from './pc-companion.js';
import { SETTINGS_PC_KEY_SET } from './pc-settings-split.js';
import { getNavStack, getRouteDef } from './shell-router.js';

export const CLASSIC_ROOT_ROUTES = new Set([
  'feixun:list', 'cg:main', 'discover:main', 'discover:moments', 'discover:forum',
  'discover:bounty', 'discover:oracle', 'me:main', 'mobile:settings',
]);

export const isSettingsStackFrame = (id = '') => id === 'me:main' || id === 'mobile:settings'
  || (id.startsWith('overlay:') && (id === 'overlay:set-features' || SETTINGS_PC_KEY_SET.has(id.slice(8))));

/** 解析当前面板与视口的三态导航拓扑：'ios' | 'pc-classic-wide' | 'classic-compact' */
export function resolveNavTopology(
  panel = getHostDoc()?.getElementById?.('fx-main-panel'),
  desktop = !isPhoneViewport(),
) {
  if (!panel) return 'classic-compact';
  let isClassic = false;
  if (panel.dataset?.homeMode) isClassic = panel.dataset.homeMode === 'classic';
  else if (panel.classList?.contains?.('fx-classic') || panel.classList?.contains?.('fx-pc-classic')) isClassic = true;
  if (!isClassic) return 'ios';
  const isCompact = Boolean(!desktop || isPcCompactMode(panel, true));
  return isCompact ? 'classic-compact' : 'pc-classic-wide';
}

/** 推导子视图缺省父级路由（pc-classic-wide 发现类应用直挂根栈返回 null，不注入幽灵 discover:main） */
export function resolveParentRouteId(def, { topology = resolveNavTopology(), navStack = [], hasHomeRoute = true } = {}) {
  if (!def) return 'feixun:list';
  if (def.id === 'discover:oracle' && navStack[0]?.routeId === 'mobile:settings') return 'mobile:settings';
  if (def.rootTab === 'discover') {
    if (topology === 'pc-classic-wide') return null;
    if ((topology === 'ios' || navStack[0]?.routeId === 'mobile:home') && hasHomeRoute) return 'mobile:home';
    return 'discover:main';
  }
  return 'feixun:list';
}

/** 拓扑或布局切换时纯函数重建导航栈（处理去根/补根、裸 discover:main 改道与设置栈收敛） */
export function computeRebasedNavStack({
  navStack = [],
  topology = 'ios',
  pcWide = topology === 'pc-classic-wide',
  settingsRoute = false,
  getRouteDef: resolveDef = getRouteDef,
  makeFrame,
} = {}) {
  let stack = Array.isArray(navStack) ? navStack.map((f) => ({ ...f, params: { ...(f.params || {}) } })) : [];
  let redirectedToTop = false;
  let clearOverlayReturn = false;
  if (!stack.length || typeof makeFrame !== 'function') return { stack, redirectedToTop, clearOverlayReturn };

  const origTopId = stack[stack.length - 1]?.routeId || '';
  const hasNonSettingsCaller = (list) => list.slice(0, -1).some((f) => f && f.routeId !== 'mobile:home' && !isSettingsStackFrame(f.routeId));

  if (topology === 'pc-classic-wide') {
    stack = stack.filter((f) => f && f.routeId !== 'mobile:home' && f.routeId !== 'discover:main');
    if (!stack.length) {
      const targetDef = origTopId === 'discover:main'
        ? (resolveDef('discover:moments') || resolveDef('feixun:list'))
        : resolveDef('feixun:list');
      if (targetDef) stack = [makeFrame(targetDef)];
      redirectedToTop = true;
    } else if (settingsRoute && !hasNonSettingsCaller(stack)) {
      stack = [stack[stack.length - 1]];
      clearOverlayReturn = true;
    }
  } else if (topology === 'classic-compact') {
    stack = stack.filter((f) => f && f.routeId !== 'mobile:home');
    if (!stack.length) {
      const fb = resolveDef('feixun:list');
      if (fb) stack = [makeFrame(fb)];
      redirectedToTop = true;
    } else if (stack.length === 1) {
      const top = stack[0];
      const topDef = resolveDef(top.routeId);
      if (topDef && !topDef.showTabs) {
        let baseId = '';
        if ((top.routeId.startsWith('discover:') && top.routeId !== 'discover:main') || top.routeId === 'radio:main') {
          baseId = 'discover:main';
        } else if (settingsRoute || top.routeId === 'overlay:set-features' || top.routeId === 'overlay:wallet' || top.routeId === 'me:main') {
          baseId = 'mobile:settings';
        } else if (
          top.routeId === 'feixun:chat' || top.routeId === 'feixun:add-char'
          || top.routeId === 'overlay:transfer' || top.routeId === 'overlay:rp-detail' || top.routeId === 'overlay:redpacket'
        ) {
          baseId = 'feixun:list';
        }
        const baseDef = baseId ? resolveDef(baseId) : null;
        if (baseDef) stack.unshift(makeFrame(baseDef));
      }
    }
  } else {
    const homeDef = resolveDef('mobile:home');
    if (homeDef) {
      stack = stack.filter((f) => f && f.routeId !== 'discover:main');
      if (!stack.length) {
        stack = [makeFrame(homeDef)];
        redirectedToTop = true;
      } else {
        const top = stack[stack.length - 1];
        if (settingsRoute && top.routeId !== 'mobile:home' && pcWide && !hasNonSettingsCaller(stack)) {
          stack = [makeFrame(homeDef), top];
          clearOverlayReturn = true;
        } else if (stack[0]?.routeId !== 'mobile:home') {
          stack.unshift(makeFrame(homeDef));
        }
      }
    }
  }

  stack.forEach((f, idx) => { f.depth = idx; });
  return { stack, redirectedToTop, clearOverlayReturn };
}

/** 提取当前导航栈返回判定标记（供顶栏返回键、深栈样式与 ESC 键共用） */
export function getNavStackFlags(stack = getNavStack(), routeId = '') {
  const curId = routeId || stack[stack.length - 1]?.routeId || '';
  const prevId = stack.length >= 2 ? stack[stack.length - 2]?.routeId || '' : '';
  const isStacked = stack.length > 1;
  const hasNonSettingsCaller = stack.slice(0, -1).some((f) => f && f.routeId !== 'mobile:home' && !isSettingsStackFrame(f.routeId));
  const hasPushedChatCaller = curId === 'feixun:chat' && Boolean(prevId) && prevId !== 'feixun:list' && prevId !== 'mobile:home';
  return { isStacked, hasNonSettingsCaller, hasPushedChatCaller, isStackedClassicRoot: CLASSIC_ROOT_ROUTES.has(curId) && isStacked };
}

/** 统一返回键显隐真值表（覆盖 PC iOS 宽屏、PC 经典三栏与紧凑/手机端所有路由） */
export function shouldShowHeaderBack(def, {
  desktop = false, classic = false, compact = false, hasChatReturn = false, radioInDetail = false,
  isStacked = false, hasNonSettingsCaller = false, hasPushedChatCaller = false,
} = {}) {
  if (!def || def.id === 'mobile:home') return false;
  if (desktop && !compact) {
    if (!classic) return true;
    if (def.id === 'radio:main') return Boolean(radioInDetail || isStacked);
    if (def.id === 'feixun:chat') return Boolean(hasChatReturn || hasPushedChatCaller);
    if (def.overlayKey && (def.overlayKey === 'set-features' || SETTINGS_PC_KEY_SET.has(def.overlayKey))) return Boolean(hasNonSettingsCaller);
    if (def.id === 'me:main' && !uiState.meStandalone) return Boolean(hasNonSettingsCaller);
    if (CLASSIC_ROOT_ROUTES.has(def.id)) return Boolean(isStacked);
    return true;
  }
  if (isStacked) return true;
  return def.showTabs ? !classic : (Array.isArray(def.hdrBtns) && def.hdrBtns.includes('#fx-back-btn'));
}

/** 各子视图共享的顶栏返回键显隐查询（统一委托 shouldShowHeaderBack 真值表） */
export function resolveViewShowBack(routeId, extra = {}) {
  const panel = extra.panel || getHostDoc()?.getElementById?.('fx-main-panel') || null;
  const desktop = extra.desktop !== undefined ? Boolean(extra.desktop) : !isPhoneViewport();
  const topology = resolveNavTopology(panel, desktop);
  const classic = topology !== 'ios';
  const compact = Boolean(desktop && isPcCompactMode(panel, desktop));
  const stack = Array.isArray(extra.navStack) ? extra.navStack : getNavStack();
  const def = extra.def || getRouteDef(routeId) || {
    id: routeId,
    showTabs: routeId === 'cg:main' || routeId === 'feixun:list' || routeId === 'discover:main' || routeId === 'mobile:settings',
    hdrBtns: routeId === 'cg:main' ? [] : ['#fx-back-btn'],
  };
  const navFlags = getNavStackFlags(stack, routeId);
  return shouldShowHeaderBack(def, {
    desktop,
    classic,
    compact,
    hasChatReturn: Boolean(uiState.chatReturnTarget),
    radioInDetail: Boolean(extra.radioInDetail ?? panel?.querySelector?.('#fx-view-radio.fx-radio-detail-open')),
    ...navFlags,
    ...extra,
  });
}
