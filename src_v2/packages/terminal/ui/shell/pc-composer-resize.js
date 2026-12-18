/**
 * @file ui/shell/pc-composer-resize.js
 * @description PC 宽屏飞讯输入区紧凑默认高度、顶部拖拽调高、双击重置与键盘无障碍调整
 */

import { getHostDoc, getHostWin, safeLocalStorage } from '../../core/host-env.js';
import { bindMorphGuard } from './pc-window-morph.js';

export const PC_COMPOSER_DEFAULT_H = 118;
export const PC_COMPOSER_MIN_H = 104;
export const PC_COMPOSER_MAX_H = 340;
export const PC_COMPOSER_MAX_RATIO = 0.48;
export const PC_COMPOSER_HEIGHT_LS = 'wuwa.fx.pcComposerH';

export function resolveComposerMinHeight(inputArea) {
  let minH = PC_COMPOSER_MIN_H;
  if (inputArea) {
    try {
      const win = inputArea.ownerDocument?.defaultView || getHostWin?.();
      const raw = win?.getComputedStyle?.(inputArea)?.minHeight;
      const parsed = parseFloat(raw || '');
      if (Number.isFinite(parsed) && parsed > minH) minH = Math.ceil(parsed);
    } catch { /* ignore */ }
  }
  return minH;
}

export function clampComposerHeight(height, chatViewHeight = 0, minHeight = PC_COMPOSER_MIN_H) {
  const numeric = Number(height);
  const base = Number.isFinite(numeric) ? numeric : PC_COMPOSER_DEFAULT_H;
  const rawMin = Number(minHeight);
  const minH = Math.max(PC_COMPOSER_MIN_H, Number.isFinite(rawMin) ? Math.ceil(rawMin) : PC_COMPOSER_MIN_H);
  const viewH = Number(chatViewHeight);
  const maxByView = viewH > 0 ? Math.floor(viewH * PC_COMPOSER_MAX_RATIO) : PC_COMPOSER_MAX_H;
  const maxH = Math.max(minH, Math.min(PC_COMPOSER_MAX_H, maxByView));
  return Math.round(Math.min(maxH, Math.max(minH, base)));
}

export function readComposerHeightPref() {
  try {
    const raw = safeLocalStorage()?.getItem(PC_COMPOSER_HEIGHT_LS);
    if (raw === null || raw === undefined || raw === '') return PC_COMPOSER_DEFAULT_H;
    const n = Number(raw);
    return Number.isFinite(n) ? n : PC_COMPOSER_DEFAULT_H;
  } catch {
    return PC_COMPOSER_DEFAULT_H;
  }
}

export function writeComposerHeightPref(height) {
  try {
    const safe = clampComposerHeight(height, 0);
    safeLocalStorage()?.setItem(PC_COMPOSER_HEIGHT_LS, String(safe));
  } catch { /* ignore */ }
}

export function ensureComposerGripDom(panel) {
  const inputArea = panel?.querySelector?.('#fx-view-chat .fx-input-area') || panel?.querySelector?.('.fx-input-area');
  if (!inputArea) return null;
  let grip = inputArea.querySelector?.('#fx-pc-composer-grip') || null;
  if (grip) return grip;
  const doc = panel?.ownerDocument || getHostDoc();
  if (typeof doc?.createElement !== 'function') return null;
  grip = doc.createElement('div');
  grip.id = 'fx-pc-composer-grip';
  grip.className = 'fx-pc-composer-grip';
  grip.setAttribute?.('role', 'separator');
  grip.setAttribute?.('tabindex', '0');
  grip.setAttribute?.('aria-orientation', 'horizontal');
  grip.setAttribute?.('aria-controls', 'fx-input');
  grip.setAttribute?.('aria-label', '调整输入框高度');
  grip.setAttribute?.('aria-valuemin', String(PC_COMPOSER_MIN_H));
  grip.setAttribute?.('aria-valuemax', String(PC_COMPOSER_MAX_H));
  grip.setAttribute?.('aria-valuenow', String(PC_COMPOSER_DEFAULT_H));
  grip.setAttribute?.('title', '上下拖动调整输入区高度，双击恢复默认');
  if (typeof inputArea.prepend === 'function') inputArea.prepend(grip);
  else if (typeof inputArea.insertBefore === 'function') inputArea.insertBefore(grip, inputArea.firstChild || null);
  else inputArea.appendChild?.(grip);
  return grip;
}

function applyComposerHeight(chatView, grip, height, inputArea = null) {
  const area = inputArea || chatView?.querySelector?.('.fx-input-area') || null;
  const minH = resolveComposerMinHeight(area);
  const clamped = clampComposerHeight(height, chatView?.clientHeight || 0, minH);
  chatView?.style?.setProperty?.('--fx-pc-composer-h', `${clamped}px`);
  if (grip) {
    const viewH = Number(chatView?.clientHeight || 0);
    const maxH = viewH > 0
      ? Math.max(minH, Math.min(PC_COMPOSER_MAX_H, Math.floor(viewH * PC_COMPOSER_MAX_RATIO)))
      : PC_COMPOSER_MAX_H;
    grip.setAttribute?.('aria-valuemin', String(minH));
    grip.setAttribute?.('aria-valuemax', String(maxH));
    grip.setAttribute?.('aria-valuenow', String(clamped));
  }
  return clamped;
}

export function syncPcComposerResize(panel, splitAllowed) {
  if (!panel) return null;
  const chatView = panel.querySelector?.('#fx-view-chat');
  if (!chatView) return null;
  const active = Boolean(splitAllowed && panel.classList?.contains?.('fx-split'));
  if (!active) {
    chatView.style?.removeProperty?.('--fx-pc-composer-h');
    panel.classList?.remove?.('fx-composer-resizing');
    const inputEl = chatView.querySelector?.('#fx-input');
    if (inputEl?.style) {
      inputEl.style.height = '';
      inputEl.style.overflowY = '';
    }
    return null;
  }
  const grip = ensureComposerGripDom(panel);
  return applyComposerHeight(chatView, grip, readComposerHeightPref());
}

export function bindPcComposerResize(store, panel) {
  if (!store || !panel) return;
  const chatView = panel.querySelector?.('#fx-view-chat');
  const inputArea = chatView?.querySelector?.('.fx-input-area') || panel.querySelector?.('.fx-input-area');
  const grip = ensureComposerGripDom(panel);
  if (!chatView || !inputArea || !grip) return;

  let dragging = false;
  let startY = 0;
  let startH = PC_COMPOSER_DEFAULT_H;
  let lastH = PC_COMPOSER_DEFAULT_H;

  const currentHeight = () => {
    const minH = resolveComposerMinHeight(inputArea);
    const cssVal = parseFloat(chatView.style?.getPropertyValue?.('--fx-pc-composer-h') || '');
    if (Number.isFinite(cssVal) && cssVal > 0) return Math.max(minH, cssVal);
    const rendered = Number(inputArea.offsetHeight || 0);
    return Math.max(minH, rendered > 0 ? Math.round(rendered) : readComposerHeightPref());
  };

  const stopDrag = (persist) => {
    if (!dragging) return;
    dragging = false;
    panel.classList?.remove?.('fx-composer-resizing');
    if (persist) writeComposerHeightPref(lastH);
  };

  store.add?.(() => panel.classList?.remove?.('fx-composer-resizing'));

  store.listen(grip, 'pointerdown', (e) => {
    if (e.button || !e.isPrimary || !panel.classList?.contains?.('fx-split')) return;
    dragging = true;
    startY = Number(e.clientY || 0);
    startH = currentHeight();
    lastH = startH;
    panel.classList?.add?.('fx-composer-resizing');
    grip.setPointerCapture?.(e.pointerId);
  });

  store.listen(grip, 'pointermove', (e) => {
    if (!dragging) return;
    if (typeof grip.hasPointerCapture === 'function' && !grip.hasPointerCapture(e.pointerId)) return;
    lastH = applyComposerHeight(chatView, grip, startH + (startY - Number(e.clientY || 0)), inputArea);
  });

  store.listen(grip, 'pointerup', () => stopDrag(true));
  store.listen(grip, 'pointercancel', () => stopDrag(true));

  store.listen(grip, 'dblclick', () => {
    if (!panel.classList?.contains?.('fx-split')) return;
    lastH = applyComposerHeight(chatView, grip, PC_COMPOSER_DEFAULT_H, inputArea);
    writeComposerHeightPref(lastH);
  });

  store.listen(grip, 'keydown', (e) => {
    if (!panel.classList?.contains?.('fx-split')) return;
    let next;
    if (e.key === 'ArrowUp') next = currentHeight() + 16;
    else if (e.key === 'ArrowDown') next = currentHeight() - 16;
    else if (e.key === 'Home' || e.key === 'Enter') next = PC_COMPOSER_DEFAULT_H;
    else return;
    e.preventDefault?.();
    lastH = applyComposerHeight(chatView, grip, next, inputArea);
    writeComposerHeightPref(lastH);
  });

  const hw = getHostWin?.();
  const RO = hw?.ResizeObserver || globalThis.ResizeObserver;
  if (typeof RO === 'function') {
    let lastViewH = Number(chatView.clientHeight || 0);
    const syncViewHeight = () => {
      const nextViewH = Number(chatView.clientHeight || 0);
      if (nextViewH === lastViewH || !panel.classList?.contains?.('fx-split')) return;
      lastViewH = nextViewH;
      applyComposerHeight(chatView, grip, readComposerHeightPref());
    };
    const morphGuard = bindMorphGuard(store, panel, syncViewHeight);
    try {
      const ro = new RO(() => (morphGuard.isMorphing() ? morphGuard.defer() : syncViewHeight()));
      ro.observe(chatView);
      store.add?.(() => ro.disconnect());
    } catch { /* ignore */ }
  }
}
