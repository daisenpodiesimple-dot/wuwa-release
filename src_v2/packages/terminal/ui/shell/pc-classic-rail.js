/**
 * @file ui/shell/pc-classic-rail.js
 * @description PC 经典微信三栏模式的左侧 60px 导航栏控制器（导航高亮、未读红点、世界书控灯绿点与跨包直达）
 */

import { WUWA_EVENTS } from '../../../../shared/contracts/events.js';
import { getHostDoc, getHostWin, isPhoneViewport } from '../../core/host-env.js';
import { uiHooks, uiState } from '../../core/state.js';
import { getUnreadCounts } from '../../core/storage-config.js';
import { isPostludeModeActive } from '../../core/time-quote.js';
import { showToast } from '../kit/toast.js';
import { fxBallViewport } from './panel-geometry.js';
import { dispatchTerminalHandoff, isPcCompactMode } from './pc-companion.js';
import { closePcRailPopover, openPcSettingsCategory, resolveActiveSettingsKey, togglePcRailPopover } from './pc-settings-split.js';
import { getCurrentRoute, getNavStack, navigateTo } from './shell-router.js';

export const PC_CLASSIC_MID_MAX_W = 899;
const EV_WORLDBOOK_STATE = WUWA_EVENTS.WORLDBOOK_STATE || 'wuwa:worldbook-state';

/** 根据当前路由状态推导左侧导航栏的高亮键 */
export function resolveActiveRailKey(state = uiState, panel = getHostDoc()?.getElementById?.('fx-main-panel')) {
  if (state.activeOverlayView) {
    if (String(state.activeOverlayView).startsWith('set-') || resolveActiveSettingsKey(state, panel)) {
      return 'settings';
    }
    if (state.activeOverlayView === 'wallet') return 'me';
  }
  if (state.activeRootTab === 'discover') {
    if (state.activeDiscoverSubView === 'moments') return 'moments';
    if (state.activeDiscoverSubView === 'forum') return 'forum';
    if (state.activeDiscoverSubView === 'bounty') return 'bounty';
    if (state.activeDiscoverSubView === 'oracle') return 'oracle';
    return 'moments';
  }
  if (state.activeRootTab === 'cg') return 'cg';
  if (state.activeRootTab === 'me') return panel?.classList?.contains?.('fx-pc-settings-split') ? 'settings' : 'me';
  if (state.activeRootTab === 'settings') return 'settings';
  return 'feixun';
}

/** 同步左侧导航栏的飞讯未读红点、动态/神鱼提醒点与世界书控灯绿点 */
export function syncPcRailBadges(panel = getHostDoc()?.getElementById?.('fx-main-panel'), opts = {}) {
  if (!panel) return;
  const badge = panel.querySelector?.('#fx-rail-unread-badge');
  if (badge) {
    let total = 0;
    try {
      for (const n of Object.values(getUnreadCounts() || {})) {
        if (typeof n === 'number' && n > 0) total += n;
      }
    } catch { /* ignore */ }
    badge.hidden = total <= 0;
    badge.textContent = total > 99 ? '99+' : String(total);
  }
  const discDot = panel.querySelector?.('#fx-classic-discover-badge');
  const railDot = panel.querySelector?.('#fx-rail-moments-badge');
  if (railDot) {
    const show = Boolean(discDot && discDot.style?.display && discDot.style.display !== 'none');
    railDot.hidden = !show;
  }
  const oraSrc = panel.querySelector?.('#fx-app-oracle-dot, #fx-oracle-discover-dot');
  const railOraDot = panel.querySelector?.('#fx-rail-oracle-dot');
  if (railOraDot) {
    const showOra = Boolean(oraSrc && !oraSrc.hidden && oraSrc.style?.display !== 'none');
    railOraDot.hidden = !showOra;
  }
  const wbDot = panel.querySelector?.('#fx-rail-wb-dot');
  if (wbDot) wbDot.hidden = true;
}

/** 同步 PC 经典三栏模式样式类、中屏抽屉断点与左侧栏激活态 */
export function syncPcClassicRail(panel = getHostDoc()?.getElementById?.('fx-main-panel'), { desktop = !isPhoneViewport(), classic = false, companion = isPcCompactMode(panel, desktop), vpW } = {}) {
  if (!panel?.classList) return false;
  const enabled = Boolean(desktop && classic && !companion);
  panel.classList.toggle('fx-pc-classic', enabled);
  const width = Number.isFinite(vpW) ? vpW : fxBallViewport().w;
  panel.classList.toggle('fx-pc-mid', enabled && width <= PC_CLASSIC_MID_MAX_W);
  if (!enabled) {
    panel.querySelector?.('.fx-thread-pages')?.classList?.remove?.('fx-drawer-open');
    closePcRailPopover(panel, true);
    return false;
  }
  const curRouteId = getCurrentRoute()?.routeId || '';
  const radioEl = panel.querySelector?.('#fx-view-radio');
  const radioDomOpen = Boolean((panel.getAttribute?.('data-radio-open') === '1' || radioEl?.classList?.contains?.('active')) && !radioEl?.classList?.contains?.('is-exiting'));
  const radioOpen = !uiState.activeOverlayView && (curRouteId === 'radio:main' || radioDomOpen);
  const activeKey = radioOpen ? 'radio' : (!uiState.activeOverlayView && (uiState.activeRootTab === 'settings' || (uiState.activeRootTab === 'me' && !panel.classList.contains('fx-phone-home'))) ? 'settings' : resolveActiveRailKey(uiState, panel));
  const railButtons = [...(panel.querySelectorAll?.('#fx-pc-rail [data-rail-action]') || [])];
  const hasSettingsBtn = railButtons.some((b) => b.getAttribute('data-rail-action') === 'settings');
  const highlightKey = activeKey === 'settings' && !hasSettingsBtn ? 'rail-menu' : activeKey;
  for (const btn of railButtons) {
    const on = btn.getAttribute('data-rail-action') === highlightKey;
    btn.classList.toggle('is-active', on);
    btn.setAttribute('aria-current', on ? 'page' : 'false');
  }
  syncPcRailBadges(panel);
  return true;
}

/** 绑定左侧导航栏点击委托（零内联事件）与世界书控灯状态监听 */
export function bindPcClassicRail(disposables, panel, { switchRootTab, openOverlayView } = {}) {
  if (!disposables || !panel) return;
  const rail = panel.querySelector?.('#fx-pc-rail');
  if (!rail) return;
  disposables.listen(rail, 'click', (ev) => {
    const btn = ev.target?.closest?.('[data-rail-action]');
    if (!btn || !rail.contains(btn)) return;
    ev.stopPropagation();
    const action = btn.getAttribute('data-rail-action');
    if (action === 'rail-menu') {
      togglePcRailPopover(panel);
      return;
    }
    closePcRailPopover(panel, false);
    const stack = getNavStack();
    const curRoute = getCurrentRoute()?.routeId || '';
    const inSplitDesktop = Boolean(panel.classList?.contains?.('fx-split') && !panel.classList?.contains?.('fx-pc-mid'));
    const isSplitRootFeixun = curRoute === 'feixun:chat' && inSplitDesktop && stack.length === 2 && stack[0]?.routeId === 'feixun:list';
    const atRoot = stack.length <= 1;
    const atDiscoverRoot = atRoot;
    const isSameRailTarget =
      (action === 'radio' && curRoute === 'radio:main' && !uiState.activeOverlayView) ||
      (action === 'feixun' && ((atRoot && curRoute === 'feixun:list') || isSplitRootFeixun) && !uiState.activeOverlayView) ||
      (action === 'cg' && atRoot && curRoute === 'cg:main' && !uiState.activeOverlayView) ||
      (action === 'moments' && atDiscoverRoot && curRoute === 'discover:moments' && !uiState.activeOverlayView) ||
      (action === 'forum' && atDiscoverRoot && curRoute === 'discover:forum' && !uiState.activeOverlayView) ||
      (action === 'bounty' && atDiscoverRoot && curRoute === 'discover:bounty' && !uiState.activeOverlayView) ||
      (action === 'oracle' && atDiscoverRoot && curRoute === 'discover:oracle' && !uiState.activeOverlayView) ||
      (action === 'me' && atRoot && curRoute === 'me:main' && !uiState.activeOverlayView);
    if (isSameRailTarget) return;
    if (['feixun', 'cg', 'me', 'moments', 'forum', 'radio', 'bounty', 'oracle'].includes(action)) {
      uiState.pendingRailSwitch = true;
    }
    if (action === 'feixun') return switchRootTab?.('feixun', { root: true });
    if (action === 'cg') return switchRootTab?.('cg', { root: true });
    if (action === 'me') return openPcSettingsCategory('me', panel, { switchRootTab, openOverlayView }, { root: true });
    if (action === 'moments') return uiHooks.openMomentsSubView?.({ root: true });
    if (action === 'forum') return uiHooks.openForumSubView?.({ root: true });
    if (action === 'radio') {
      uiHooks.ensureRouteMounted?.('radio:main');
      return uiHooks.openRadioView?.({ source: 'discover', root: true });
    }
    if (action === 'bounty') {
      if (!isPostludeModeActive()) return showToast('地区委托仅在后日谈模式下可用', { type: 'info' });
      return uiHooks.openBountySubView?.({ root: true });
    }
    if (action === 'oracle') {
      uiHooks.ensureRouteMounted?.('discover:oracle');
      return navigateTo('discover:oracle', { root: true });
    }
    if (action === 'plot') {
      return dispatchTerminalHandoff('plot', btn, { returnTab: uiState.activeRootTab || 'feixun' });
    }
    if (action === 'worldbook') {
      return dispatchTerminalHandoff('worldbook', btn, { returnTab: uiState.activeRootTab || 'feixun' });
    }
  });
  const hostWin = getHostWin();
  if (hostWin?.addEventListener) {
    disposables.listen(hostWin, EV_WORLDBOOK_STATE, (ev) => syncPcRailBadges(panel, { wbAuto: ev?.detail?.autoMode }));
  }
}
