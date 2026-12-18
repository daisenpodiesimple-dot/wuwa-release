/**
 * @file ui/shell/pc-rail-menu.js
 * @description PC 经典三栏左下角 ☰ 快捷菜单（Scheme P-A NTQQ 极简分工版，零重复入口与平滑退场）
 */

import { WUWA_EVENTS } from '../../../../shared/contracts/events.js';
import { asElement } from '../../../../shared/utils/dom.js';
import { getHostDoc, getHostWin } from '../../core/host-env.js';
import { uiHooks } from '../../core/state.js';
import { getFxGlobalConfig, saveFxGlobalConfig } from '../../core/storage-config.js';
import { closeAllHdrPopovers } from '../kit/overlay.js';
import { showToast } from '../kit/toast.js';
import { autoLight, hostAction } from './ios-widgets.js';
import { closePcProfilePopover } from './pc-profile-popover.js';

const EV_WORLDBOOK_STATE = WUWA_EVENTS.WORLDBOOK_STATE || 'wuwa:worldbook-state';
const popSvg = (d, s = 16, cls = '') =>
  `<svg${cls ? ` class="${cls}"` : ''} width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;

export const RAIL_POPOVER_HTML =
  '<div class="fx-rail-pop-tiles">' +
  `<button type="button" class="fx-rail-pop-tile" role="menuitem" data-rail-pop="wallet">${popSvg('<path d="M4.5 7.5A2.5 2.5 0 0 1 7 5h10.5a2 2 0 0 1 2 2v1.5M4.5 7.5v10A2.5 2.5 0 0 0 7 20h11a2 2 0 0 0 2-2v-7.5a2 2 0 0 0-2-2H7a2.5 2.5 0 0 1-2.5-1Z"/><circle cx="16" cy="14" r="1" fill="currentColor" stroke="none"/>', 18)}<span>贝币钱包</span></button>` +
  `<button type="button" class="fx-rail-pop-tile" role="menuitemcheckbox" aria-pressed="false" data-rail-pop="api-toggle">${popSvg('<path d="M9 4v4M15 4v4M6.5 8h11v3a5.5 5.5 0 0 1-11 0V8ZM12 16.5V20.5"/>', 18)}<span>独立 API</span><small class="fx-rail-pop-sub" id="fx-rail-pop-api-state">已关</small></button>` +
  `<button type="button" class="fx-rail-pop-tile" role="menuitem" data-rail-pop="theme">${popSvg('<path d="M12.2 4.2A7.8 7.8 0 1 0 19.8 12.8A6 6 0 0 1 12.2 4.2Z"/>', 18, 'fx-rail-ico-moon')}${popSvg('<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M3 12h2M19 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>', 18, 'fx-rail-ico-sun')}<span>外观</span><small class="fx-rail-pop-sub" id="fx-rail-pop-theme-lbl">浅色</small></button>` +
  '</div><div class="fx-rail-pop-sep"></div><div class="fx-rail-pop-list">' +
  `<button type="button" class="fx-rail-pop-row" role="menuitem" data-rail-pop="switch-home">${popSvg('<rect x="6" y="3" width="12" height="18" rx="2.5"/><path d="M10.5 17.5h3"/>')}<span>切换为手机桌面</span></button>` +
  `<button type="button" class="fx-rail-pop-row" role="menuitemcheckbox" aria-pressed="false" data-rail-pop="wb-auto">${popSvg('<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.85c.65.48 1 1.24 1 2.05V16h5v-.1c0-.81.35-1.57 1-2.05A6 6 0 0 0 12 3Z"/>')}<span>世界书自动控灯</span><span class="fx-rail-pop-badge" id="fx-rail-pop-wb-badge">关</span></button>` +
  `<button type="button" class="fx-rail-pop-row" role="menuitem" data-rail-pop="check-update">${popSvg('<path d="M20 12a8 8 0 0 1-13.66 5.66L4 15.5M4 12a8 8 0 0 1 13.66-5.66L20 8.5"/><path d="M20 4.5v4h-4M4 19.5v-4h4"/>')}<span>立即检查更新</span></button>` +
  `<button type="button" class="fx-rail-pop-row" role="menuitem" data-rail-pop="changelog">${popSvg('<rect x="5" y="3.5" width="14" height="17" rx="2"/><path d="M9 8.5h6M9 12h6M9 15.5h4"/>')}<span>查看更新日志</span></button>` +
  `<button type="button" class="fx-rail-pop-row" role="menuitem" data-rail-pop="settings">${popSvg('<circle cx="12" cy="12" r="2.75"/><path d="M10.06 5.85L10.8 3.43Q12 3.2 13.2 3.43L13.94 5.85A6.45 6.45 0 0 1 16.36 7.24L18.82 6.67Q19.62 7.6 20.02 8.76L18.3 10.6A6.45 6.45 0 0 1 18.3 13.4L20.02 15.24Q19.62 16.4 18.82 17.33L16.36 16.76A6.45 6.45 0 0 1 13.94 18.15L13.2 20.57Q12 20.8 10.8 20.57L10.06 18.15A6.45 6.45 0 0 1 7.64 16.76L5.18 17.33Q4.38 16.4 3.98 15.24L5.7 13.4A6.45 6.45 0 0 1 5.7 10.6L3.98 8.76Q4.38 7.6 5.18 6.67L7.64 7.24A6.45 6.45 0 0 1 10.06 5.85Z"/>')}<span>设置</span></button></div>`;

const safeRead = (fn, fb) => { try { return fn(); } catch { return fb; } };
const getSyncHub = () => getHostWin()?.__WUWA_V2_SYNC_HUB__ || globalThis.__WUWA_V2_SYNC_HUB__ || null;
const syncPopoverPanelFlag = (panel) => {
  panel?.classList?.toggle?.(
    'fx-has-popover-open',
    Boolean(panel.querySelector?.('.fx-hdr-popover.is-open, #fx-pc-profile-popover.is-open'))
  );
  panel?.classList?.toggle?.('fx-rail-pop-open', Boolean(panel.querySelector?.('#fx-pc-rail-popover.is-open')));
};

/** 动态创建并挂载左下角 ☰ 快捷菜单与全屏透明交互隔离层（复用 .fx-hdr-popover 契约） */
export function ensurePcRailPopoverMounted(panel = getHostDoc()?.getElementById?.('fx-main-panel')) {
  if (!panel) return null;
  const doc = panel.ownerDocument || getHostDoc();
  const rail = panel.querySelector?.('#fx-pc-rail');
  let shield = panel.querySelector?.('#fx-pc-rail-shield');
  if (!shield && doc?.createElement) {
    shield = doc.createElement('div');
    shield.id = 'fx-pc-rail-shield';
    shield.className = 'fx-pc-rail-shield';
    shield.setAttribute('aria-hidden', 'true');
    if (rail?.after) rail.after(shield);
    else panel.appendChild?.(shield);
  }
  let pop = panel.querySelector?.('#fx-pc-rail-popover');
  if (pop) return pop;
  if (!doc?.createElement) return null;
  pop = doc.createElement('div');
  pop.id = 'fx-pc-rail-popover';
  pop.className = 'fx-pc-rail-popover fx-hdr-popover';
  pop.setAttribute('role', 'menu');
  pop.setAttribute('aria-label', '快捷菜单');
  pop.innerHTML = RAIL_POPOVER_HTML;
  const anchor = shield || rail;
  if (anchor?.after) anchor.after(pop);
  else panel.appendChild?.(pop);
  return pop;
}

/** 实时同步 ☰ 快捷菜单内的独立 API、外观主题、世界书控灯徽标与左栏世界书绿点 */
export function syncPcRailPopoverState(panel = getHostDoc()?.getElementById?.('fx-main-panel'), opts = {}) {
  if (!panel) return false;
  const wbOn = typeof opts?.wbAuto === 'boolean' ? opts.wbAuto : Boolean(safeRead(autoLight, null));
  const wbDot = panel.querySelector?.('#fx-rail-wb-dot');
  if (wbDot) wbDot.hidden = true;
  const pop = panel.querySelector?.('#fx-pc-rail-popover');
  if (!pop) return false;

  const apiCfg = safeRead(() => getFxGlobalConfig()?.fx_custom_api, null) || {};
  const apiOn = Boolean(apiCfg.enabled && String(apiCfg.apiurl || '').trim());
  const apiTile = pop.querySelector?.('[data-rail-pop="api-toggle"]');
  if (apiTile) {
    apiTile.classList?.toggle?.('is-on', apiOn);
    apiTile.setAttribute?.('aria-pressed', String(apiOn));
  }
  const apiStateEl = pop.querySelector?.('#fx-rail-pop-api-state');
  if (apiStateEl) apiStateEl.textContent = apiOn ? '已开' : '已关';

  const isDark = panel.dataset?.theme === 'dark';
  const themeLbl = pop.querySelector?.('#fx-rail-pop-theme-lbl');
  if (themeLbl) themeLbl.textContent = isDark ? '深色' : '浅色';

  const wbRow = pop.querySelector?.('[data-rail-pop="wb-auto"]');
  if (wbRow) wbRow.setAttribute?.('aria-pressed', String(wbOn));
  const wbBadge = pop.querySelector?.('#fx-rail-pop-wb-badge');
  if (wbBadge) {
    wbBadge.textContent = wbOn ? '开' : '关';
    wbBadge.classList?.toggle?.('is-on', wbOn);
  }
  return true;
}

/** 关闭左下角 ☰ 快捷菜单（含防重入守卫与 190ms 平滑淡出） */
export function closePcRailPopover(panel = getHostDoc()?.getElementById?.('fx-main-panel'), immediate = false) {
  if (!panel) return false;
  panel.querySelector?.('#fx-rail-menu-btn')?.setAttribute('aria-expanded', 'false');
  const pop = panel.querySelector?.('#fx-pc-rail-popover');
  if (!pop) return false;
  const wasOpen = Boolean(pop.classList?.contains?.('is-open'));
  if (!immediate && !wasOpen) return false;
  if (pop._fxPopCloseTimer) { clearTimeout(pop._fxPopCloseTimer); pop._fxPopCloseTimer = null; }
  if (immediate || !wasOpen) {
    pop.classList?.remove?.('is-open', 'is-closing');
    syncPopoverPanelFlag(panel);
    return wasOpen;
  }
  pop.classList.remove('is-open');
  pop.classList.add('is-closing');
  syncPopoverPanelFlag(panel);
  pop._fxPopCloseTimer = setTimeout(() => {
    pop._fxPopCloseTimer = null;
    pop.classList?.remove?.('is-closing');
  }, 190);
  return true;
}

/** 打开或切换左下角 ☰ 快捷菜单（与 .fx-hdr-popover 共享 .is-open 契约） */
export function togglePcRailPopover(panel = getHostDoc()?.getElementById?.('fx-main-panel')) {
  const pop = ensurePcRailPopoverMounted(panel);
  if (!pop) return false;
  if (pop.classList?.contains?.('is-open')) { closePcRailPopover(panel, false); return false; }
  uiHooks.closeControlCenter?.(false);
  closePcProfilePopover(panel, false);
  safeRead(() => closeAllHdrPopovers(false), null);
  for (const other of panel.querySelectorAll?.('.fx-hdr-popover.is-open') || []) {
    if (other !== pop) other.classList.remove('is-open');
  }
  if (pop._fxPopCloseTimer) { clearTimeout(pop._fxPopCloseTimer); pop._fxPopCloseTimer = null; }
  syncPcRailPopoverState(panel);
  pop.classList.remove('is-closing');
  pop.classList.add('is-open');
  panel.querySelector?.('#fx-rail-menu-btn')?.setAttribute('aria-expanded', 'true');
  syncPopoverPanelFlag(panel);
  return true;
}

async function handleRailMenuAction(act, panel, handlers, openPcSettingsCategory) {
  if (act === 'wallet') {
    closePcRailPopover(panel, false);
    if (typeof uiHooks.openWalletView === 'function') return uiHooks.openWalletView();
    return panel.querySelector?.('#fx-me-open-wallet')?.click?.();
  }
  if (act === 'api-toggle') {
    const cfg = safeRead(getFxGlobalConfig, null) || {};
    const apiCfg = cfg.fx_custom_api || {};
    const hasUrl = Boolean(String(apiCfg.apiurl || '').trim());
    const isOn = Boolean(apiCfg.enabled && hasUrl);
    if (!isOn && !hasUrl) {
      closePcRailPopover(panel, false);
      showToast('请先填写独立 API 地址', { type: 'info' });
      return openPcSettingsCategory?.('api', panel, handlers, { root: true });
    }
    const enabled = !apiCfg.enabled;
    await saveFxGlobalConfig({ ...cfg, fx_custom_api: { ...apiCfg, enabled } });
    syncPcRailPopoverState(panel);
    showToast(enabled ? '已开启独立 API' : '已切换为酒馆主 API', { type: 'info' });
    return true;
  }
  if (act === 'theme') {
    const next = panel.dataset?.theme === 'dark' ? 'light' : 'dark';
    handlers?.applyUnifiedTheme?.(next, true);
    syncPcRailPopoverState(panel);
    return true;
  }
  if (act === 'switch-home') {
    closePcRailPopover(panel, false);
    return (handlers?.switchHomeMode || uiHooks.switchHomeMode)?.('ios');
  }
  if (act === 'wb-auto') {
    await hostAction('auto', { panel });
    syncPcRailPopoverState(panel);
    return true;
  }
  if (act === 'check-update') {
    closePcRailPopover(panel, false);
    const hub = getSyncHub();
    if (hub?.runSyncCheck) return hub.runSyncCheck({ manual: true });
    showToast('当前环境未加载云端同步模块', { type: 'info' });
    return false;
  }
  if (act === 'changelog') {
    closePcRailPopover(panel, false);
    const hub = getSyncHub();
    if (hub?.openChangelogViewer) return hub.openChangelogViewer();
    showToast('当前环境未加载云端同步模块', { type: 'info' });
    return false;
  }
  if (act === 'settings') {
    closePcRailPopover(panel, false);
    return openPcSettingsCategory?.('set-general', panel, handlers, { root: true });
  }
  return false;
}

/** 绑定左下角 ☰ 快捷菜单交互、防双关外点/Esc 关闭与世界书状态实时同步 */
export function bindPcRailMenu(disposables, panel, { handlers = {}, openPcSettingsCategory } = {}) {
  if (!disposables || !panel) return null;
  const pop = ensurePcRailPopoverMounted(panel);
  const shield = panel.querySelector?.('#fx-pc-rail-shield');
  const doc = panel.ownerDocument || getHostDoc();
  if (shield) {
    disposables.listen(shield, 'pointerdown', (ev) => { ev.stopPropagation?.(); });
    disposables.listen(shield, 'click', (ev) => { ev.preventDefault?.(); ev.stopPropagation?.(); closePcRailPopover(panel, false); });
  }
  if (pop) {
    disposables.listen(pop, 'click', (ev) => {
      const item = asElement(ev.target)?.closest?.('[data-rail-pop]');
      if (!item || !pop.contains(item)) return;
      ev.stopPropagation();
      const act = item.getAttribute('data-rail-pop');
      Promise.resolve(handleRailMenuAction(act, panel, handlers, openPcSettingsCategory)).catch(() => {});
    });
  }
  if (doc) {
    disposables.listen(doc, 'click', (ev) => {
      const curPop = panel.querySelector?.('#fx-pc-rail-popover');
      if (!curPop) return;
      if (!curPop.classList.contains('is-open')) {
        panel.querySelector?.('#fx-rail-menu-btn')?.setAttribute('aria-expanded', 'false');
        return;
      }
      const targetEl = asElement(ev.target);
      if (!targetEl?.closest?.('#fx-pc-rail-popover, #fx-rail-menu-btn')) {
        closePcRailPopover(panel, false);
        if (targetEl?.closest?.('#fx-main-panel, #fx-backdrop') && !targetEl?.closest?.('#fx-pc-cc-btn, #fx-pc-companion-btn, [data-action="pc-companion-toggle"], #fx-pc-win-profile, [data-popover-target]')) {
          ev.preventDefault?.();
          ev.stopPropagation?.();
          ev.stopImmediatePropagation?.();
        }
      }
    }, true);
    disposables.listen(doc, 'keydown', (ev) => {
      if (ev.key !== 'Escape') return;
      const curPop = panel.querySelector?.('#fx-pc-rail-popover');
      if (curPop?.classList.contains('is-open')) {
        ev.preventDefault?.();
        ev.stopPropagation?.();
        ev.stopImmediatePropagation?.();
        closePcRailPopover(panel, false);
      } else {
        panel.querySelector?.('#fx-rail-menu-btn')?.setAttribute('aria-expanded', 'false');
      }
    });
  }
  const hostWin = getHostWin();
  if (hostWin?.addEventListener) {
    disposables.listen(hostWin, EV_WORLDBOOK_STATE, (ev) => syncPcRailPopoverState(panel, { wbAuto: ev?.detail?.autoMode }));
  }
  disposables.add(() => closePcRailPopover(panel, true));
  return pop;
}
