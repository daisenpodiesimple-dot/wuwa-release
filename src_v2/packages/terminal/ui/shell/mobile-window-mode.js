/**
 * @file ui/shell/mobile-window-mode.js
 * @description 手机端三档窗口模式（铺满屏幕 / 遮罩悬浮 / 无遮罩悬浮）、左上角切换浮层与遮罩点击退出
 */

import { getHostDoc, isPhoneViewport, safeLocalStorage } from '../../core/host-env.js';
import { uiHooks } from '../../core/state.js';
import { closeAllHdrPopovers, closeTopOverlay, hasBlockingOverlay } from '../kit/overlay.js';
import { resetOverlayStack } from '../kit/overlay-stack.js';
import { syncWindowSettingsVisibility } from './window-pos-visibility.js';

export const MOBILE_WINDOW_MODE_KEY = 'wuwa.fx.mobileWindowMode';
export const MOBILE_FLOAT_POS_KEY = 'wuwa.feixun.mobile-float-pos.v1';
export const MOBILE_WINDOW_MODE_CYCLE = ['screen', 'float-mask', 'float-free'];

const MOBILE_WINDOW_MODE_META = {
  screen: { short: '铺满', label: '铺满屏幕', hint: '占满网页视口' },
  'float-mask': { short: '遮罩', label: '遮罩悬浮', hint: '点击背景可退出，可拖动' },
  'float-free': { short: '悬浮', label: '无遮罩悬浮', hint: '可同时操作酒馆，可拖动' },
};

export function normalizeMobileWindowMode(value) {
  return value === 'float-mask' || value === 'float-free' ? value : 'screen';
}

export function readMobileWindowMode() {
  try {
    return normalizeMobileWindowMode(safeLocalStorage()?.getItem(MOBILE_WINDOW_MODE_KEY));
  } catch {
    return 'screen';
  }
}

export function getMobileWindowMode(panel = getHostDoc()?.getElementById?.('fx-main-panel')) {
  return normalizeMobileWindowMode(panel?.dataset?.mobileMode);
}

export function isPhoneFloatMode(panel = getHostDoc()?.getElementById?.('fx-main-panel'), phone = isPhoneViewport()) {
  return Boolean(phone && getMobileWindowMode(panel) !== 'screen');
}

export function isPhoneMaskedFloat(panel = getHostDoc()?.getElementById?.('fx-main-panel'), phone = isPhoneViewport()) {
  return Boolean(phone && getMobileWindowMode(panel) === 'float-mask');
}

export function isPhoneFreeFloat(panel = getHostDoc()?.getElementById?.('fx-main-panel'), phone = isPhoneViewport()) {
  return Boolean(phone && getMobileWindowMode(panel) === 'float-free');
}

export function setMobileWindowMode(panel, mode, persist = true) {
  const norm = normalizeMobileWindowMode(mode);
  if (panel?.dataset) panel.dataset.mobileMode = norm;
  const phone = isPhoneViewport();
  panel?.classList?.toggle?.('fx-mobile-float', Boolean(phone && norm !== 'screen'));
  if (persist) {
    try { safeLocalStorage()?.setItem(MOBILE_WINDOW_MODE_KEY, norm); } catch { /* ignore */ }
  }
  syncMobileModeUi(panel, !phone);
  return norm;
}

export function syncMobileModeUi(panel = getHostDoc()?.getElementById?.('fx-main-panel'), desktop = !isPhoneViewport(), { immediate = false } = {}) {
  if (!panel) return;
  const saved = getMobileWindowMode(panel);
  if (panel.dataset && panel.dataset.mobileMode !== saved) panel.dataset.mobileMode = saved;
  panel.classList?.toggle?.('fx-mobile-float', Boolean(!desktop && saved !== 'screen'));
  if (!desktop) syncWindowSettingsVisibility(panel, { desktop: false, immediate });

  for (const opt of panel.querySelector?.('#fx-mobile-mode-seg')?.querySelectorAll?.('button[data-val]') || []) {
    const on = opt.getAttribute('data-val') === saved;
    opt.classList.toggle('on', on);
    opt.setAttribute('aria-pressed', String(on));
  }
  for (const opt of panel.querySelector?.('#fx-mobile-mode-popover')?.querySelectorAll?.('[data-action="mobile-window-mode"]') || []) {
    const on = opt.getAttribute('data-val') === saved;
    opt.classList.toggle('is-current', on);
    opt.setAttribute('aria-checked', String(on));
  }
  if (desktop) {
    setMobileModePopoverOpen(panel, false, null, { immediate: true });
    return;
  }
  const btn = panel.querySelector?.('#fx-pc-companion-btn');
  if (!btn) return;
  const meta = MOBILE_WINDOW_MODE_META[saved] || MOBILE_WINDOW_MODE_META.screen;
  const active = saved !== 'screen';
  const label = `窗口模式：${meta.label}（点击切换）`;
  btn.classList.toggle('is-active', active);
  if (btn.dataset) btn.dataset.mode = saved;
  btn.setAttribute('title', label);
  btn.setAttribute('aria-label', label);
  btn.setAttribute('aria-pressed', String(active));
  const txt = btn.querySelector?.('.fx-pc-mode-txt');
  if (txt) txt.textContent = meta.short;
}

export function syncMobileBackdropScrim(panel = getHostDoc()?.getElementById?.('fx-main-panel'), { visible = true } = {}) {
  const backdrop = panel?.ownerDocument?.getElementById?.('fx-backdrop') || getHostDoc()?.getElementById?.('fx-backdrop');
  if (!backdrop?.classList) return false;
  const suspended = Boolean(panel?.classList?.contains?.('fx-suspended'));
  const show = Boolean(isPhoneViewport() && visible && !suspended && isPhoneMaskedFloat(panel, true));
  backdrop.classList.remove('fx-pc-scrim-out');
  backdrop.classList.toggle('fx-mobile-scrim', show);
  return show;
}

export function beginMobileBackdropExit(panel = getHostDoc()?.getElementById?.('fx-main-panel')) {
  const backdrop = panel?.ownerDocument?.getElementById?.('fx-backdrop') || getHostDoc()?.getElementById?.('fx-backdrop');
  if (!backdrop?.classList) return false;
  if (!backdrop.classList.contains('fx-mobile-scrim') && !backdrop.classList.contains('fx-screen')) return false;
  backdrop.classList.add('fx-pc-scrim-out');
  return true;
}

function ensureMobileModePopover(panel) {
  let pop = panel?.querySelector?.('#fx-mobile-mode-popover');
  if (pop) return pop;
  const doc = panel?.ownerDocument || getHostDoc();
  if (!doc?.createElement) return null;
  pop = doc.createElement('div');
  pop.id = 'fx-mobile-mode-popover';
  pop.className = 'fx-hdr-popover fx-pc-mode-popover is-align-left';
  pop.classList?.add?.('fx-hdr-popover', 'fx-pc-mode-popover', 'is-align-left');
  pop.setAttribute('role', 'menu');
  pop.setAttribute('aria-label', '手机窗口模式');
  const saved = getMobileWindowMode(panel);
  for (const val of MOBILE_WINDOW_MODE_CYCLE) {
    const meta = MOBILE_WINDOW_MODE_META[val];
    const btn = doc.createElement('button');
    btn.type = 'button';
    btn.className = `fx-popover-item fx-pc-mode-opt${val === saved ? ' is-current' : ''}`;
    btn.classList?.add?.('fx-popover-item', 'fx-pc-mode-opt', ...(val === saved ? ['is-current'] : []));
    btn.setAttribute('role', 'menuitemradio');
    btn.setAttribute('aria-checked', String(val === saved));
    btn.setAttribute('data-action', 'mobile-window-mode');
    btn.setAttribute('data-val', val);
    btn.innerHTML = `<span class="fx-pc-mode-main"><span class="fx-pc-mode-lbl">${meta.label}</span><span class="fx-pc-mode-hint">${meta.hint}</span></span><span class="fx-pc-mode-chk" aria-hidden="true">✓</span>`;
    pop.appendChild(btn);
  }
  panel.appendChild?.(pop);
  return pop;
}

export function setMobileModePopoverOpen(panel, open, triggerBtn = null, { immediate = false } = {}) {
  const pop = open ? ensureMobileModePopover(panel) : panel?.querySelector?.('#fx-mobile-mode-popover');
  if (!pop?.classList) return false;
  const clearPopTimer = () => { if (pop._fxPopCloseTimer) { clearTimeout(pop._fxPopCloseTimer); pop._fxPopCloseTimer = null; } };
  if (!open) {
    triggerBtn?.setAttribute?.('aria-expanded', 'false');
    if (!immediate && !pop.classList.contains('is-open')) return false;
    clearPopTimer();
    if (immediate) pop.classList.remove('is-open', 'is-closing');
    else {
      pop.classList.remove('is-open');
      pop.classList.add('is-closing');
      pop._fxPopCloseTimer = setTimeout(() => { pop._fxPopCloseTimer = null; pop.classList.remove('is-closing'); }, 205);
    }
    panel?.classList?.toggle?.('fx-has-popover-open', Boolean(panel.querySelector?.('.fx-hdr-popover.is-open')));
    return false;
  }
  uiHooks.closeControlCenter?.(false);
  closeAllHdrPopovers(false);
  clearPopTimer();
  pop.classList.add('is-align-left');
  if (triggerBtn?.getBoundingClientRect && panel?.getBoundingClientRect) {
    const [pr, br] = [panel.getBoundingClientRect(), triggerBtn.getBoundingClientRect()];
    if (pr.width > 0 && br.width > 0) {
      pop.style?.setProperty?.('--pop-top', `${Math.max(32, Math.round(br.bottom - pr.top + 6))}px`);
      const btnCx = br.left + br.width / 2 - pr.left;
      pop.style?.setProperty?.('--pop-left', '12px');
      pop.style?.setProperty?.('--arrow-left', `${Math.max(12, Math.round(btnCx - 12 - 5))}px`);
    }
  }
  syncMobileModeUi(panel, false);
  pop.classList.remove('is-closing');
  pop.classList.add('is-open');
  panel?.classList?.add?.('fx-has-popover-open');
  triggerBtn?.setAttribute?.('aria-expanded', 'true');
  return true;
}

export function bindMobileModeControls(disposables, panel, { onMobileModeChanged, onClose } = {}) {
  if (!disposables || !panel) return;
  setMobileWindowMode(panel, readMobileWindowMode(), false);

  disposables.listen(panel, 'click', (ev) => {
    if (!isPhoneViewport()) return;
    const toggleBtn = ev.target?.closest?.('[data-action="pc-companion-toggle"]');
    if (!toggleBtn || !panel.contains(toggleBtn)) return;
    ev.stopPropagation();
    const isOpen = Boolean(panel.querySelector?.('#fx-mobile-mode-popover')?.classList?.contains?.('is-open'));
    setMobileModePopoverOpen(panel, !isOpen, toggleBtn);
  }, true);

  disposables.listen(panel, 'click', (ev) => {
    const modeBtn = ev.target?.closest?.('[data-action="mobile-window-mode"]');
    if (!modeBtn || !panel.contains(modeBtn)) return;
    ev.stopPropagation();
    const targetVal = modeBtn.getAttribute('data-val');
    setMobileModePopoverOpen(panel, false, panel.querySelector?.('#fx-pc-companion-btn'));
    if (normalizeMobileWindowMode(targetVal) === getMobileWindowMode(panel)) return;
    const next = setMobileWindowMode(panel, targetVal, true);
    onMobileModeChanged?.(next);
  });

  const backdrop = panel.ownerDocument?.getElementById?.('fx-backdrop');
  if (backdrop) {
    disposables.listen(backdrop, 'click', (ev) => {
      if (ev.target !== backdrop || !backdrop.classList.contains('fx-mobile-scrim') || backdrop.classList.contains('fx-pc-scrim-out')) return;
      if (hasBlockingOverlay() || panel.querySelector?.('.fx-hdr-popover.is-open')) {
        closeAllHdrPopovers(false);
        setMobileModePopoverOpen(panel, false, panel.querySelector?.('#fx-pc-companion-btn'));
        closeTopOverlay({ includeTransient: true });
        return;
      }
      resetOverlayStack('panel_close');
      onClose?.();
    });
  }

  disposables.add(() => {
    setMobileModePopoverOpen(panel, false, null, { immediate: true });
    panel.querySelector?.('#fx-mobile-mode-popover')?.remove?.();
    panel.classList?.remove?.('fx-mobile-float');
    backdrop?.classList?.remove?.('fx-mobile-scrim', 'fx-pc-scrim-out');
  });
}
