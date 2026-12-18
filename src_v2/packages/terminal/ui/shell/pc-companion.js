/**
 * @file ui/shell/pc-companion.js
 * @description PC 侧边伴随模式（#sheld 三档水平空间协调、无遮罩停靠、同步清理）、双桌面模式归一化与跨包挂起/返回生命周期
 */
import { WUWA_EVENTS, dispatchHostEvent, listenHostEvent } from '../../../../shared/contracts/events.js';
import { getHostDoc, getHostWin, isPhoneViewport, safeLocalStorage } from '../../core/host-env.js';
import { getFxGlobalConfig } from '../../core/storage-config.js';
import { uiHooks, uiState } from '../../core/state.js';
import { resetOverlayStack, setTerminalKeyScope } from '../kit/overlay-stack.js';
import { attachBackdropClickGuard, closeAllHdrPopovers, closeTopOverlay, hasBlockingOverlay } from '../kit/overlay.js';
import { showToast } from '../kit/toast.js';
import { syncWindowSettingsVisibility } from './window-pos-visibility.js';
import { resumePhoneScreen, suspendPhoneScreen } from './phone-screen.js';
export const PC_COMPANION_KEY = 'wuwa.fx.pcCompanion';
export const COMPANION_DOCK_LEFT_CLS = 'wuwa-companion-docked-left';
export const COMPANION_DOCK_RIGHT_CLS = 'wuwa-companion-docked-right';
export const COMPANION_RESERVE_VAR = '--wuwa-companion-reserve';
export const COMPANION_SHELD_STYLE_ID = 'wuwa-pc-companion-sheld-style';
export const [COMPANION_GUTTER, COMPANION_GAP, COMPANION_MIN_WIDTH, COMPANION_MAX_WIDTH] = [12, 12, 350, 400];
export const [COMPANION_VW_RATIO, COMPANION_TIER2_MIN_VP, COMPANION_SHELD_MIN_W] = [0.265, 1024, 580];
export const PC_WINDOW_MODE_CYCLE = ['off', 'float', 'left', 'right'];
const PC_WINDOW_MODE_META = {
  off: { short: '居中', label: '居中大窗', hint: '点击背景可退出' },
  float: { short: '悬浮', label: '自由悬浮', hint: '可同时操作酒馆' },
  left: { short: '左伴', label: '左侧伴随', hint: '可同时操作酒馆' },
  right: { short: '右伴', label: '右侧伴随', hint: '可同时操作酒馆' },
};
const EVT_WORLDBOOK_OPEN = WUWA_EVENTS.WORLDBOOK_OPEN || 'wuwa:worldbook-open';
const EVT_PLOT_OPEN = WUWA_EVENTS.PLOT_OPEN || 'wuwa:plot-open';
const EVT_TERMINAL_RETURN = WUWA_EVENTS.TERMINAL_RETURN || 'wuwa:terminal-return';
const SHELD_DOCK_CSS = `
html.${COMPANION_DOCK_RIGHT_CLS} #sheld { margin-right: var(${COMPANION_RESERVE_VAR}) !important; margin-left: auto !important; max-width: calc(100vw - var(${COMPANION_RESERVE_VAR}) - 16px) !important; }
html.${COMPANION_DOCK_LEFT_CLS} #sheld { margin-left: var(${COMPANION_RESERVE_VAR}) !important; margin-right: auto !important; max-width: calc(100vw - var(${COMPANION_RESERVE_VAR}) - 16px) !important; }`.trim();

let sheldSyncRaf = 0, resumeTimer = null, scrimOutTimer = null;
const clearScrimOutTimer = () => { if (scrimOutTimer) { clearTimeout(scrimOutTimer); scrimOutTimer = null; } };
export function normalizeHomeMode(value, fallback = 'ios') { return value === 'classic' ? 'classic' : (value === 'ios' || value === 'wind' || value === 'apps' ? 'ios' : (fallback === 'classic' ? 'classic' : 'ios')); }
export function normalizePcCompanionMode(value) { return value === 'float' || value === 'left' || value === 'right' ? value : 'off'; }
export function getNextPcWindowMode(current) {
  const idx = PC_WINDOW_MODE_CYCLE.indexOf(normalizePcCompanionMode(current));
  return PC_WINDOW_MODE_CYCLE[(idx + 1) % PC_WINDOW_MODE_CYCLE.length];
}
export function readPcCompanionMode() {
  try {
    const raw = safeLocalStorage()?.getItem(PC_COMPANION_KEY);
    if (raw === null || raw === undefined || raw === '') return getFxGlobalConfig()?.hide_backdrop === true ? 'float' : 'off';
    return normalizePcCompanionMode(raw);
  } catch { return 'off'; }
}
export function cyclePcCompanionMode(panel = getHostDoc()?.getElementById?.('fx-main-panel'), persist = true) {
  return setPcCompanionMode(panel, getNextPcWindowMode(getPcCompanionMode(panel)), persist);
}
export function getPcCompanionMode(panel = getHostDoc()?.getElementById?.('fx-main-panel')) {
  return normalizePcCompanionMode(panel?.dataset?.pcCompanion);
}
export function isPcCompanionActive(panel = getHostDoc()?.getElementById?.('fx-main-panel'), desktop = !isPhoneViewport()) {
  const mode = getPcCompanionMode(panel);
  return Boolean(desktop && (mode === 'left' || mode === 'right'));
}
export function isPcFloatMode(panel = getHostDoc()?.getElementById?.('fx-main-panel'), desktop = !isPhoneViewport()) {
  return Boolean(desktop && getPcCompanionMode(panel) === 'float');
}
export function isPcCompactMode(panel = getHostDoc()?.getElementById?.('fx-main-panel'), desktop = !isPhoneViewport()) {
  return Boolean(desktop && getPcCompanionMode(panel) !== 'off');
}
export function syncHomeModeDataset(panel, desktop = !isPhoneViewport()) {
  if (!panel?.dataset) return desktop ? 'classic' : 'ios';
  const phoneMode = normalizeHomeMode(panel.dataset.phoneHome, 'ios');
  const desktopMode = normalizeHomeMode(panel.dataset.desktopHome, 'classic');
  if (panel.dataset.phoneHome !== phoneMode) panel.dataset.phoneHome = phoneMode;
  if (panel.dataset.desktopHome !== desktopMode) panel.dataset.desktopHome = desktopMode;
  const nextMode = desktop ? desktopMode : phoneMode; if (panel.dataset.homeMode !== nextMode) panel.dataset.homeMode = nextMode; return nextMode;
}

/** 计算伴随模式面板像素宽度（clamp(350px, 26.5vw, 400px)） */
export function computeCompanionPanelWidth(vpW) {
  const w = Number(vpW) || 1280;
  return Math.round(Math.max(COMPANION_MIN_WIDTH, Math.min(COMPANION_MAX_WIDTH, w * COMPANION_VW_RATIO)));
}

/** 纯函数：计算 PC 伴随模式与酒馆 #sheld 的三档水平协调结果（Tier 1 充足 / Tier 2 让位 / Tier 3 悬浮覆盖） */
export function computeCompanionCoordination({ vpW, sheldRect = null, side = 'off', panelW = computeCompanionPanelWidth(vpW), currentlyDocked = false } = {}) {
  const normSide = normalizePcCompanionMode(side);
  if (normSide !== 'left' && normSide !== 'right') return { tier: 0, side: 'off', panelW: 0, reserve: 0, dockClass: '' };
  const reserve = panelW + COMPANION_GUTTER + COMPANION_GAP;
  if (vpW < COMPANION_TIER2_MIN_VP || (vpW - reserve - 16) < COMPANION_SHELD_MIN_W) return { tier: 3, side: normSide, panelW, reserve: 0, dockClass: '' };
  if (!sheldRect || !Number.isFinite(sheldRect.width) || sheldRect.width <= 0) return { tier: 1, side: normSide, panelW, reserve: 0, dockClass: '' };
  const rawFree = normSide === 'right' ? (vpW - sheldRect.right) : sheldRect.left;
  const effectiveFree = currentlyDocked ? Math.min(rawFree, (vpW - sheldRect.width) / 2) : rawFree;
  if (effectiveFree >= reserve) return { tier: 1, side: normSide, panelW, reserve: 0, dockClass: '' };
  return { tier: 2, side: normSide, panelW, reserve, dockClass: normSide === 'right' ? COMPANION_DOCK_RIGHT_CLS : COMPANION_DOCK_LEFT_CLS };
}

function ensureSheldDockStyle(doc) {
  const host = doc && !doc.getElementById?.(COMPANION_SHELD_STYLE_ID) ? (doc.head || doc.body) : null;
  if (!host) return;
  const styleEl = doc.createElement('style');
  styleEl.id = COMPANION_SHELD_STYLE_ID; styleEl.textContent = SHELD_DOCK_CSS;
  host.appendChild(styleEl);
}

function cancelPendingSheldRaf() {
  if (!sheldSyncRaf) return;
  const caf = getHostWin()?.cancelAnimationFrame || globalThis.cancelAnimationFrame || clearTimeout;
  try { caf(sheldSyncRaf); } catch { /* ignore */ }
  sheldSyncRaf = 0;
}

function clearSheldDockClasses(doc) {
  const root = doc?.documentElement;
  root?.classList?.remove?.(COMPANION_DOCK_LEFT_CLS, COMPANION_DOCK_RIGHT_CLS);
  try { root?.style?.removeProperty?.(COMPANION_RESERVE_VAR); } catch { /* ignore */ }
}

export function syncCompanionBallHidden(doc = getHostDoc(), hidden = false) {
  doc?.getElementById?.('fx-floating-ball')?.classList?.toggle?.('fx-ball-hidden-companion', Boolean(hidden));
}

export function clearPcCompanionSheldDock(doc = getHostDoc()) {
  cancelPendingSheldRaf(); clearSheldDockClasses(doc); syncCompanionBallHidden(doc, false);
}

/** 立即执行一次三档 #sheld 空间协调，并同步 PC 悬浮球显隐 */
export function applyPcCompanionSheldDock(panel = getHostDoc()?.getElementById?.('fx-main-panel'), { vpW } = {}) {
  const doc = panel?.ownerDocument || getHostDoc();
  if (!doc || !panel) { clearPcCompanionSheldDock(doc); return { tier: 0, side: 'off', panelW: 0, reserve: 0, dockClass: '' }; }
  const desktop = !isPhoneViewport();
  const side = desktop ? getPcCompanionMode(panel) : 'off';
  const visible = panel.style?.display !== 'none' && !panel.classList?.contains?.('fx-anim-down');
  const suspended = Boolean(panel.classList?.contains?.('fx-suspended'));
  syncCompanionBallHidden(doc, Boolean(desktop && visible && !suspended && uiState.activeOverlayView !== 'set-general'));
  if (!desktop || (side !== 'left' && side !== 'right') || !visible) {
    cancelPendingSheldRaf(); clearSheldDockClasses(doc);
    if (!desktop || (side !== 'left' && side !== 'right')) panel.style?.removeProperty?.('--fx-companion-width');
    return { tier: 0, side: 'off', panelW: 0, reserve: 0, dockClass: '' };
  }
  const hw = getHostWin();
  const width = Number.isFinite(vpW) ? vpW : Math.round(hw?.visualViewport?.width || hw?.innerWidth || 1280);
  const sheldRect = doc.getElementById?.('sheld')?.getBoundingClientRect?.() || null;
  const root = doc.documentElement;
  const currentlyDocked = Boolean(root?.classList?.contains?.(COMPANION_DOCK_LEFT_CLS) || root?.classList?.contains?.(COMPANION_DOCK_RIGHT_CLS));
  const result = computeCompanionCoordination({ vpW: width, sheldRect, side, currentlyDocked });
  panel.style?.setProperty?.('--fx-companion-width', `${result.panelW}px`);
  if (result.tier === 2 && result.dockClass) {
    ensureSheldDockStyle(doc);
    root?.style?.setProperty?.(COMPANION_RESERVE_VAR, `${result.reserve}px`);
    root?.classList?.toggle?.(COMPANION_DOCK_RIGHT_CLS, result.dockClass === COMPANION_DOCK_RIGHT_CLS);
    root?.classList?.toggle?.(COMPANION_DOCK_LEFT_CLS, result.dockClass === COMPANION_DOCK_LEFT_CLS);
  } else clearSheldDockClasses(doc);
  return result;
}

export function schedulePcCompanionSheldDock(panel = getHostDoc()?.getElementById?.('fx-main-panel')) {
  if (sheldSyncRaf) return;
  const raf = getHostWin()?.requestAnimationFrame || globalThis.requestAnimationFrame;
  if (typeof raf !== 'function') { applyPcCompanionSheldDock(panel); return; }
  sheldSyncRaf = raf(() => { sheldSyncRaf = 0; applyPcCompanionSheldDock(panel); });
}

export function setPcCompanionMode(panel, mode, persist = true) {
  const norm = normalizePcCompanionMode(mode);
  if (panel?.dataset) { if (norm === 'off') delete panel.dataset.pcCompanion; else panel.dataset.pcCompanion = norm; }
  if (norm !== 'left' && norm !== 'right' && panel?.style) { panel.style.removeProperty?.('--fx-companion-width'); Object.assign(panel.style, { width: '', height: '', bottom: '' }); }
  if (persist) { try { safeLocalStorage()?.setItem(PC_COMPANION_KEY, norm); } catch { /* ignore */ } }
  syncPcCompanionUi(panel, !isPhoneViewport());
  applyPcCompanionSheldDock(panel);
  return norm;
}

export function syncPcCompanionUi(panel = getHostDoc()?.getElementById?.('fx-main-panel'), desktop = !isPhoneViewport()) {
  if (!panel) return;
  const savedMode = getPcCompanionMode(panel);
  const mode = desktop ? savedMode : 'off';
  const active = mode !== 'off';
  if (panel.dataset && savedMode !== 'off' && panel.dataset.pcCompanion !== savedMode) panel.dataset.pcCompanion = savedMode;
  const btn = panel.querySelector?.('#fx-pc-companion-btn');
  if (btn) {
    const meta = PC_WINDOW_MODE_META[mode] || PC_WINDOW_MODE_META.off;
    const label = `窗口模式：${meta.label}（点击切换）`;
    btn.classList.toggle('is-active', active);
    if (btn.dataset) btn.dataset.mode = mode;
    btn.setAttribute('title', label); btn.setAttribute('aria-label', label); btn.setAttribute('aria-pressed', String(active));
    const txt = btn.querySelector?.('.fx-pc-mode-txt');
    if (txt) txt.textContent = meta.short;
  }
  for (const opt of panel.querySelector?.('#fx-pc-companion-seg')?.querySelectorAll?.('button[data-val]') || []) {
    const on = opt.getAttribute('data-val') === savedMode;
    opt.classList.toggle('on', on); opt.setAttribute('aria-pressed', String(on));
  }
  for (const opt of panel.querySelector?.('#fx-pc-mode-popover')?.querySelectorAll?.('[data-action="pc-companion-mode"]') || []) {
    const on = opt.getAttribute('data-val') === savedMode;
    opt.classList.toggle('is-current', on); opt.setAttribute('aria-checked', String(on));
  }
  if (desktop) syncWindowSettingsVisibility(panel, { desktop: true });
}

/** 开始 PC 居中遮罩平滑淡出（仅当前存在 .fx-pc-scrim 时启用，避免悬浮/伴随态闪现） */
export function beginPcBackdropScrimExit(panel = getHostDoc()?.getElementById?.('fx-main-panel')) {
  const backdrop = panel?.ownerDocument?.getElementById?.('fx-backdrop') || getHostDoc()?.getElementById?.('fx-backdrop');
  if (!backdrop?.classList?.contains?.('fx-pc-scrim')) return false;
  clearScrimOutTimer(); backdrop.classList.remove('fx-pc-scrim-mode-out'); backdrop.classList.add('fx-pc-scrim-out'); return true;
}
/** 统一 PC 居中大窗背景遮罩（与页面无关：居中大窗始终开启，悬浮/伴随/挂起态始终关闭；切往悬浮/伴随时 180ms 轻淡出） */
export function syncPcBackdropScrim(panel, { desktop = !isPhoneViewport(), visible = true } = {}) {
  const backdrop = panel?.ownerDocument?.getElementById?.('fx-backdrop') || getHostDoc()?.getElementById?.('fx-backdrop');
  if (!backdrop?.classList) return;
  const compact = isPcCompactMode(panel, desktop), suspended = Boolean(panel?.classList?.contains?.('fx-suspended'));
  const showScrim = Boolean(desktop && visible && !compact && !suspended);
  const reduced = Boolean((panel?.ownerDocument?.defaultView || getHostWin())?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
  if (!showScrim && desktop && visible && compact && !suspended && backdrop.classList.contains('fx-pc-scrim') && !reduced) {
    if (backdrop.classList.contains('fx-pc-scrim-mode-out')) return;
    clearScrimOutTimer(); backdrop.classList.add('fx-pc-scrim-out', 'fx-pc-scrim-mode-out');
    scrimOutTimer = setTimeout(() => { scrimOutTimer = null; backdrop.classList?.remove?.('fx-pc-scrim', 'fx-pc-ios-scrim', 'fx-pc-scrim-out', 'fx-pc-scrim-mode-out'); }, 185);
    scrimOutTimer?.unref?.(); return;
  }
  clearScrimOutTimer(); backdrop.classList.remove('fx-pc-scrim-out', 'fx-pc-scrim-mode-out');
  backdrop.classList.toggle('fx-pc-scrim', showScrim); backdrop.classList.toggle('fx-pc-ios-scrim', showScrim);
}

/** 挂起终端主面板，保留当前导航与草稿（手机端同步退出原生全屏并解除宿主 inert） */
export function suspendTerminalPanel(panel = getHostDoc()?.getElementById?.('fx-main-panel')) {
  if (!panel?.classList) return false;
  if (resumeTimer) { clearTimeout(resumeTimer); resumeTimer = null; }
  panel.classList.remove?.('fx-resuming');
  panel.classList.add?.('fx-suspended');
  const doc = panel.ownerDocument || getHostDoc();
  const backdrop = doc?.getElementById?.('fx-backdrop');
  backdrop?.classList?.add?.('fx-backdrop-suspended');
  suspendPhoneScreen(panel);
  syncPcBackdropScrim(panel, { visible: false });
  syncCompanionBallHidden(doc, false);
  return true;
}

export function restoreTerminalPanel(panel = getHostDoc()?.getElementById?.('fx-main-panel'), detail = null) {
  if (!panel?.classList || !panel.classList.contains('fx-suspended')) return false;
  panel.classList.remove('fx-suspended');
  panel.classList.add('fx-resuming');
  const doc = panel.ownerDocument || getHostDoc();
  doc?.getElementById?.('fx-backdrop')?.classList?.remove?.('fx-backdrop-suspended');
  if (isPhoneViewport()) resumePhoneScreen(panel);
  if (resumeTimer) clearTimeout(resumeTimer);
  resumeTimer = setTimeout(() => { resumeTimer = null; panel.classList?.remove?.('fx-resuming'); }, 260);
  const desktop = !isPhoneViewport();
  syncPcBackdropScrim(panel, { desktop, visible: panel.style?.display !== 'none' });
  if (desktop) applyPcCompanionSheldDock(panel);
  setTerminalKeyScope(true);
  try {
    if (panel.tabIndex < 0 && !panel.hasAttribute?.('tabindex')) panel.setAttribute?.('tabindex', '-1');
    panel.focus?.({ preventScroll: true });
  } catch { /* ignore */ }
  uiHooks.updateFloatingBallBadge?.();
  if (uiState.activeRootTab === 'home') uiHooks.renderMobileHome?.();
  void detail;
  return true;
}

export function dispatchTerminalHandoff(targetKind, triggerEl = null, { returnTab } = {}) {
  const eventName = targetKind === 'worldbook' ? EVT_WORLDBOOK_OPEN : EVT_PLOT_OPEN;
  const panel = triggerEl?.closest?.('#fx-main-panel') || getHostDoc()?.getElementById?.('fx-main-panel');
  const r = triggerEl?.getBoundingClientRect?.();
  const anchorRect = r ? { left: Math.round(r.left), top: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) } : null;
  const detail = {
    source: 'terminal', anchorRect, returnToTerminal: true,
    returnTab: returnTab || uiState.activeRootTab || 'home', theme: panel?.dataset?.theme === 'dark' ? 'dark' : 'light',
  };
  if (dispatchHostEvent(eventName, detail, { allTargets: true, cancelable: true }).defaultPrevented) { suspendTerminalPanel(panel); return true; }
  showToast('请先在酒馆加载对应模块', { type: 'info' });
  return false;
}

export function bindTerminalReturnHandoff(disposables, panel, onRestore = null) {
  if (!disposables || !panel) return;
  listenHostEvent(disposables, EVT_TERMINAL_RETURN, (ev) => {
    const detail = ev?.detail || null;
    if (detail?.reason === 'navigate-statusbar') {
      if (panel.classList?.contains?.('fx-suspended')) { if (resumeTimer) { clearTimeout(resumeTimer); resumeTimer = null; } onRestore?.(detail); }
      return;
    }
    if (restoreTerminalPanel(panel, detail)) onRestore?.(detail);
  }, { allTargets: true });
  disposables.add(() => {
    if (resumeTimer) { clearTimeout(resumeTimer); resumeTimer = null; }
    panel.classList?.remove?.('fx-suspended', 'fx-resuming');
    (panel.ownerDocument?.getElementById?.('fx-backdrop') || getHostDoc()?.getElementById?.('fx-backdrop'))?.classList?.remove?.('fx-backdrop-suspended');
  });
}

function ensurePcModePopover(panel) {
  let pop = panel?.querySelector?.('#fx-pc-mode-popover');
  if (pop) return pop;
  const doc = panel?.ownerDocument || getHostDoc();
  if (!doc?.createElement) return null;
  pop = doc.createElement('div');
  pop.id = 'fx-pc-mode-popover'; pop.className = 'fx-hdr-popover fx-pc-mode-popover';
  pop.classList?.add?.('fx-hdr-popover', 'fx-pc-mode-popover');
  pop.setAttribute('role', 'menu'); pop.setAttribute('aria-label', '窗口模式');
  const saved = getPcCompanionMode(panel);
  for (const val of PC_WINDOW_MODE_CYCLE) {
    const meta = PC_WINDOW_MODE_META[val];
    const btn = doc.createElement('button');
    btn.type = 'button';
    btn.className = `fx-popover-item fx-pc-mode-opt${val === saved ? ' is-current' : ''}`;
    btn.classList?.add?.('fx-popover-item', 'fx-pc-mode-opt', ...(val === saved ? ['is-current'] : []));
    btn.setAttribute('role', 'menuitemradio'); btn.setAttribute('aria-checked', String(val === saved));
    btn.setAttribute('data-action', 'pc-companion-mode'); btn.setAttribute('data-val', val);
    btn.innerHTML = `<span class="fx-pc-mode-main"><span class="fx-pc-mode-lbl">${meta.label}</span><span class="fx-pc-mode-hint">${meta.hint}</span></span><span class="fx-pc-mode-chk" aria-hidden="true">✓</span>`;
    pop.appendChild(btn);
  }
  panel.appendChild?.(pop);
  return pop;
}

export function setPcModePopoverOpen(panel, open, triggerBtn = null, { immediate = false } = {}) {
  const pop = open ? ensurePcModePopover(panel) : panel?.querySelector?.('#fx-pc-mode-popover');
  if (!pop?.classList) return false;
  const clearPopTimer = () => { if (pop._fxPopCloseTimer) { clearTimeout(pop._fxPopCloseTimer); pop._fxPopCloseTimer = null; } };
  if (!open) {
    triggerBtn?.setAttribute?.('aria-expanded', 'false');
    if (!immediate && !pop.classList.contains('is-open')) return false;
    clearPopTimer();
    if (immediate) pop.classList.remove('is-open', 'is-closing');
    else { pop.classList.remove('is-open'); pop.classList.add('is-closing'); pop._fxPopCloseTimer = setTimeout(() => { pop._fxPopCloseTimer = null; pop.classList.remove('is-closing'); }, 205); }
    panel?.classList?.toggle?.('fx-has-popover-open', Boolean(panel.querySelector?.('.fx-hdr-popover.is-open')));
    return false;
  }
  uiHooks.closeControlCenter?.(false); closeAllHdrPopovers(false); clearPopTimer();
  const alignLeft = Boolean(panel.classList?.contains?.('fx-pc-compact-bar') || isPcCompactMode(panel, !isPhoneViewport()));
  pop.classList.toggle('is-align-left', alignLeft);
  if (triggerBtn?.getBoundingClientRect && panel?.getBoundingClientRect) {
    const [pr, br] = [panel.getBoundingClientRect(), triggerBtn.getBoundingClientRect()];
    if (pr.width > 0 && br.width > 0) {
      pop.style?.setProperty?.('--pop-top', `${Math.max(32, Math.round(br.bottom - pr.top + 6))}px`);
      if (alignLeft) {
        const btnCx = br.left + br.width / 2 - pr.left;
        pop.style?.setProperty?.('--pop-left', '12px'); pop.style?.setProperty?.('--arrow-left', `${Math.max(12, Math.round(btnCx - 12 - 5))}px`);
      } else {
        const cfr = pr.right - (br.left + br.width / 2);
        const popRight = Math.max(8, Math.min(72, Math.round(cfr - 22)));
        pop.style?.setProperty?.('--pop-right', `${popRight}px`); pop.style?.setProperty?.('--arrow-right', `${Math.max(10, Math.round(cfr - popRight - 6))}px`);
      }
    }
  }
  syncPcCompanionUi(panel, !isPhoneViewport());
  pop.classList.remove('is-closing'); pop.classList.add('is-open'); panel?.classList?.add?.('fx-has-popover-open');
  triggerBtn?.setAttribute?.('aria-expanded', 'true'); return true;
}

/** 绑定 PC 窗口模式控件、居中遮罩点击关闭与桌面样式即时切换 */
export function bindPcCompanionControls(disposables, panel, { onModeChanged, onHomeModeChanged, onClose, runWithMorph } = {}) {
  if (!disposables || !panel) return;
  const wrap = typeof runWithMorph === 'function' ? runWithMorph : (fn) => fn();
  setPcCompanionMode(panel, readPcCompanionMode(), false);
  disposables.listen(panel, 'click', (ev) => {
    const toggleBtn = ev.target?.closest?.('[data-action="pc-companion-toggle"]');
    if (toggleBtn && panel.contains(toggleBtn)) {
      ev.stopPropagation(); setPcModePopoverOpen(panel, !panel.querySelector?.('#fx-pc-mode-popover')?.classList?.contains?.('is-open'), toggleBtn); return;
    }
    const modeBtn = ev.target?.closest?.('[data-action="pc-companion-mode"]');
    if (modeBtn && panel.contains(modeBtn)) {
      ev.stopPropagation();
      const targetVal = modeBtn.getAttribute('data-val');
      setPcModePopoverOpen(panel, false, panel.querySelector?.('#fx-pc-companion-btn'));
      if (normalizePcCompanionMode(targetVal) === getPcCompanionMode(panel)) return;
      wrap(() => { const next = setPcCompanionMode(panel, targetVal, true); onModeChanged?.(next); });
    }
  });
  disposables.listen(panel, 'change', (ev) => {
    const t = ev.target;
    if (!t?.checked || (t.name !== 'fx-desktop-home' && t.name !== 'fx-phone-home')) return;
    const norm = normalizeHomeMode(t.value, t.name === 'fx-desktop-home' ? 'classic' : 'ios');
    wrap(() => {
      if (t.name === 'fx-desktop-home') panel.dataset.desktopHome = norm; else panel.dataset.phoneHome = norm;
      syncHomeModeDataset(panel, !isPhoneViewport()); onHomeModeChanged?.(norm);
    });
  });
  const backdrop = panel.ownerDocument?.getElementById?.('fx-backdrop');
  if (backdrop) {
    const backdropGuard = attachBackdropClickGuard(backdrop, { store: disposables });
    disposables.listen(backdrop, 'click', (ev) => {
      if (ev.target !== backdrop || !backdropGuard.consume(ev) || !backdrop.classList.contains('fx-pc-scrim') || backdrop.classList.contains('fx-pc-scrim-out') || backdrop.classList.contains('fx-pc-scrim-mode-out')) return;
      if (hasBlockingOverlay() || panel.querySelector?.('.fx-hdr-popover.is-open')) {
        closeAllHdrPopovers(false);
        if (panel.querySelector?.('#fx-pc-mode-popover.is-open')) setPcModePopoverOpen(panel, false, panel.querySelector?.('#fx-pc-companion-btn'));
        closeTopOverlay({ includeTransient: true });
        return;
      }
      resetOverlayStack('panel_close');
      onClose?.();
    });
  }
  disposables.add(() => {
    const doc = panel.ownerDocument || getHostDoc();
    setPcModePopoverOpen(panel, false, null, { immediate: true }); panel.querySelector?.('#fx-pc-mode-popover')?.remove?.();
    clearPcCompanionSheldDock(doc); try { doc?.getElementById?.(COMPANION_SHELD_STYLE_ID)?.remove?.(); } catch { /* ignore */ }
    clearScrimOutTimer(); backdrop?.classList?.remove?.('fx-pc-scrim', 'fx-pc-ios-scrim', 'fx-pc-scrim-out', 'fx-pc-scrim-mode-out');
  });
}
