/**
 * @file kit/overlay-stack.js
 * @description 终端统一 LIFO 浮层栈管理（Z-Index 层级令牌、焦点/滚动锁定、冒泡期单次 Escape 退出与热重载复位）
 */

import { asElement } from '../../../../shared/utils/dom.js';
import { getHostDoc, getHostWin, isPhoneViewport } from '../../core/host-env.js';
import { registerRuntimeResettable } from '../../core/services/store-kit.js';

// 点过空白处、切换视图时浏览器可能把焦点放回 body，这时沿用最后一次点按的位置。
let pressedInside = false;
const isTerminalTarget = target => Boolean(target?.closest?.('#fx-main-panel, #fx-floating-ball'));

export function bindTerminalKeyScope(store, doc) {
  store.listen(doc, 'pointerdown', ev => { pressedInside = isTerminalTarget(ev.target); }, true);
  store.add(() => { pressedInside = false; });
}

export function setTerminalKeyScope(inside = true) {
  pressedInside = Boolean(inside);
}

export function ownsTerminalKey(ev) {
  const target = ev.target;
  return isPhoneViewport() || isTerminalTarget(target) || (target === getHostDoc()?.body && pressedInside);
}

export const OVERLAY_LAYER_TOKENS = Object.freeze({
  popover: { cssVar: 'var(--fx-z-popover, 60)', rank: 60 },
  'island-backdrop': { cssVar: 'var(--fx-z-island-backdrop, 64)', rank: 64 },
  island: { cssVar: 'var(--fx-z-island, 66)', rank: 66 },
  sheet: { cssVar: 'var(--fx-z-sheet, 100)', rank: 100 },
  'sheet-nested': { cssVar: 'var(--fx-z-sheet-nested, 106)', rank: 106 },
  modal: { cssVar: 'var(--fx-z-modal, 112)', rank: 112 },
  mention: { cssVar: 'var(--fx-z-mention, 118)', rank: 118 },
  emoji: { cssVar: 'var(--fx-z-emoji, 124)', rank: 124 },
  lightbox: { cssVar: 'var(--fx-z-lightbox, 150)', rank: 150 },
  toast: { cssVar: 'var(--fx-z-toast, 165)', rank: 165 },
  unauth: { cssVar: 'var(--fx-z-unauth, 180)', rank: 180 },
  'host-viewer': { cssVar: 'var(--fx-z-host-viewer, 10200)', rank: 10200 },
});

export function resolveLayerZIndex(layer, explicitZIndex, sameLayerIndex = 0) {
  if (Number.isFinite(explicitZIndex)) return String(explicitZIndex);
  const spec = OVERLAY_LAYER_TOKENS[layer];
  if (!spec) return '';
  if (sameLayerIndex <= 0 || layer === 'host-viewer') return spec.cssVar;
  return `calc(${spec.cssVar} + ${Math.min(4, sameLayerIndex)})`;
}

/** 创建独立的 LIFO 浮层栈管理器（支持测试隔离与全局单例复用） */
export function createOverlayStack({ getDoc, getPanel, getWin } = {}) {
  const resolveDoc = () => getDoc?.() || getHostDoc() || (typeof document !== 'undefined' ? document : null);
  const resolveWin = () => getWin?.() || getHostWin() || (typeof globalThis !== 'undefined' ? globalThis : null);
  const resolvePanel = (fallbackEl = null) =>
    getPanel ? getPanel(fallbackEl) : resolveDoc()?.getElementById?.('fx-main-panel') || fallbackEl?.closest?.('#fx-main-panel') || null;

  const stack = [];
  const removeTimers = new Map();
  const scrollLocks = new Map();
  let seq = 0;

  const cancelRemoveTimer = (id) => {
    const t = removeTimers.get(id);
    if (t) { clearTimeout(t); removeTimers.delete(id); }
  };

  function setScrollLock(lockEl, acquire) {
    const el = asElement(lockEl);
    if (!el) return null;
    const rec = scrollLocks.get(el);
    if (acquire) {
      if (rec) { rec.count += 1; return el; }
      const prevOverflow = el.style?.overflow || '';
      if (el.style) el.style.overflow = 'hidden';
      scrollLocks.set(el, { count: 1, prevOverflow });
      return el;
    }
    if (rec && --rec.count <= 0) {
      if (el.style) el.style.overflow = rec.prevOverflow;
      scrollLocks.delete(el);
    }
    return null;
  }

  function syncPanelIndicators(anchorEl = null) {
    const panel = resolvePanel(anchorEl);
    if (!panel) return;
    const blockingCount = stack.filter((e) => e.blocking !== false).length;
    panel.classList?.toggle?.('fx-has-blocking-overlay', blockingCount > 0);
    if (panel.dataset) {
      if (blockingCount > 0) panel.dataset.fxOverlayCount = String(blockingCount);
      else delete panel.dataset.fxOverlayCount;
    }
  }

  function findEntryIndex(idOrEl) {
    if (!idOrEl) return -1;
    if (typeof idOrEl === 'string') return stack.findIndex((e) => e.id === idOrEl);
    const el = asElement(idOrEl) || idOrEl?.[0] || idOrEl;
    return stack.findIndex((e) => e.el === el || e.id === el?.dataset?.fxOverlayId);
  }

  function restoreFocusFor(entry) {
    const target = entry.returnFocusEl;
    if (!target || typeof target.focus !== 'function' || target.isConnected === false) return;
    const doc = resolveDoc();
    const active = doc?.activeElement;
    if (!active || active === doc?.body || (entry.el && entry.el.contains?.(active))) {
      try { target.focus(); } catch { /* ignore */ }
    }
  }

  function push(opts = {}) {
    const el = asElement(opts.el) || null;
    const id = String(opts.id || el?.id || `fx_ov_${++seq}`);
    cancelRemoveTimer(id);

    for (const key of el ? [el, id] : [id]) {
      const existingIdx = findEntryIndex(key);
      if (existingIdx !== -1) {
        const prev = stack.splice(existingIdx, 1)[0];
        setScrollLock(prev.lockedScrollEl, false);
        if (prev.el && prev.el !== el && prev.openClass) prev.el.classList?.remove?.(prev.openClass);
        if (prev.backdropEl && prev.openClass) prev.backdropEl.classList?.remove?.(prev.openClass);
        try { prev.disposables?.dispose?.(); } catch {}
      }
    }

    const doc = resolveDoc();
    const openClass = opts.openClass === false ? '' : String(opts.openClass || 'is-open');
    const entry = {
      id, el,
      kind: opts.kind || 'modal',
      layer: opts.layer || (opts.kind === 'sheet' ? 'sheet' : opts.kind === 'lightbox' ? 'lightbox' : 'modal'),
      zIndex: opts.zIndex,
      blocking: opts.blocking !== false,
      dismissible: opts.dismissible !== false,
      closeOnBackdrop: opts.closeOnBackdrop !== false,
      removeOnClose: Boolean(opts.removeOnClose || el?.dataset?.fxDynamic === '1'),
      removeDelayMs: Number.isFinite(opts.removeDelayMs) ? opts.removeDelayMs : 340,
      openClass,
      backdropEl: asElement(opts.backdropEl),
      lockedScrollEl: opts.blocking !== false ? setScrollLock(opts.lockScrollEl, true) : null,
      prevZIndex: el?.style ? el.style.zIndex : '',
      returnFocusEl: opts.returnFocusEl !== undefined ? opts.returnFocusEl : (doc?.activeElement || null),
      disposables: opts.disposables || null,
      onDismiss: typeof opts.onDismiss === 'function' ? opts.onDismiss : null,
      onClose: typeof opts.onClose === 'function' ? opts.onClose : null,
      seq: ++seq,
    };

    stack.push(entry);
    if (el) {
      if (el.style && (entry.layer || Number.isFinite(entry.zIndex))) {
        const sameIdx = stack.filter((it) => it !== entry && it.layer === entry.layer).length;
        const zVal = resolveLayerZIndex(entry.layer, entry.zIndex, sameIdx);
        if (zVal) el.style.zIndex = zVal;
      }
      if (el.dataset) {
        el.dataset.fxOverlaySeq = String(entry.seq);
        el.dataset.fxOverlayId = entry.id;
        if (entry.layer) el.dataset.fxLayer = entry.layer;
      }
      // 提交新挂载节点的隐藏态，让同一套 transition 支持入场、退场与中途反转。
      if (openClass && (el.classList?.contains('fx-modal') || el.classList?.contains('fx-sheet-mask'))) el.getBoundingClientRect?.();
      if (openClass) el.classList?.add?.(openClass);
    }
    if (entry.backdropEl && openClass) entry.backdropEl.classList?.add?.(openClass);
    syncPanelIndicators(el);
    return { id, el, close: (closeOpts) => close(id, closeOpts) };
  }

  function close(idOrEl, opts = {}) {
    const idx = findEntryIndex(idOrEl);
    if (idx === -1) return false;
    const [entry] = stack.splice(idx, 1);
    cancelRemoveTimer(entry.id);

    const el = entry.el;
    if (el && entry.openClass) el.classList?.remove?.(entry.openClass);
    if (entry.backdropEl && entry.openClass) entry.backdropEl.classList?.remove?.(entry.openClass);
    setScrollLock(entry.lockedScrollEl, false);
    syncPanelIndicators(el);

    if (opts.reason === 'escape' || opts.reason === 'backdrop') {
      try { entry.onDismiss?.(entry, opts); } catch { /* ignore */ }
    }
    try { entry.onClose?.(entry, opts); } catch { /* ignore */ }
    try { entry.disposables?.dispose?.(); } catch { /* ignore */ }
    if (opts.restoreFocus !== false) restoreFocusFor(entry);

    const shouldRemove = opts.remove !== undefined ? Boolean(opts.remove) : entry.removeOnClose;
    if (el) {
      if (shouldRemove) {
        if (opts.immediate || entry.removeDelayMs <= 0) el.remove?.();
        else removeTimers.set(entry.id, setTimeout(() => { removeTimers.delete(entry.id); el.remove?.(); }, entry.removeDelayMs));
      } else if (el.style) {
        el.style.zIndex = entry.prevZIndex;
      }
    }
    return true;
  }

  function closeTop(opts = {}) {
    if (!stack.length) return false;
    const top = stack[stack.length - 1];
    if (opts.respectDismissible && top.blocking !== false && top.dismissible === false) return false;
    return close(top.id, opts);
  }

  function handleEscape(ev, { isActive = null, onBeforeEscape = null, onFallbackEscape = null } = {}) {
    if (!ev || ev.key !== 'Escape' || ev.defaultPrevented) return false;
    if (typeof isActive === 'function' && !isActive(ev)) return false;
    if (ev.isComposing) return false;
    if (ev.repeat) { ev.preventDefault?.(); ev.stopPropagation?.(); ev.stopImmediatePropagation?.(); return true; }
    if (typeof onBeforeEscape === 'function' && onBeforeEscape(ev)) {
      ev.preventDefault?.(); ev.stopPropagation?.(); ev.stopImmediatePropagation?.(); return true;
    }
    for (let i = stack.length - 1; i >= 0; i--) {
      const entry = stack[i];
      if (entry.dismissible !== false) {
        close(entry.id, { reason: 'escape' });
        ev.preventDefault?.(); ev.stopPropagation?.(); ev.stopImmediatePropagation?.();
        return true;
      }
      if (entry.blocking !== false) return false;
    }
    if (typeof onFallbackEscape === 'function' && onFallbackEscape(ev)) {
      ev.preventDefault?.(); ev.stopPropagation?.(); ev.stopImmediatePropagation?.(); return true;
    }
    return false;
  }

  function bindEscape(disposables, opts = {}) {
    const targetDoc = opts.doc || resolveDoc();
    if (!disposables || !targetDoc) return () => {};
    const listener = (ev) => handleEscape(ev, opts);
    disposables.listen(targetDoc, 'keydown', listener, false);
    const win = resolveWin();
    if (win && win !== targetDoc && opts.listenWindow) disposables.listen(win, 'keydown', listener, false);
    return () => targetDoc.removeEventListener?.('keydown', listener, false);
  }

  function reset(reason = 'reset') {
    while (stack.length > 0) close(stack[stack.length - 1].id, { immediate: true, reason, restoreFocus: false });
    for (const timer of removeTimers.values()) clearTimeout(timer);
    removeTimers.clear();
    for (const [el, rec] of scrollLocks.entries()) { if (el?.style) el.style.overflow = rec.prevOverflow; }
    scrollLocks.clear();
    syncPanelIndicators();
  }

  return {
    push, close, closeTop, handleEscape, bindEscape, reset,
    has: (idOrEl) => findEntryIndex(idOrEl) !== -1,
    hasBlocking: () => stack.some((e) => e.blocking !== false),
    getTop: () => (stack.length ? stack[stack.length - 1] : null),
    size: () => stack.length,
    getSnapshot: () => stack.map(({ id, kind, layer, seq: s, blocking, dismissible }) => ({ id, kind, layer, seq: s, blocking, dismissible })),
  };
}

let defaultStack = null;

export function getDefaultOverlayStack() {
  if (!defaultStack) {
    defaultStack = createOverlayStack();
    registerRuntimeResettable('terminal-overlay-stack', (reason) => defaultStack.reset(reason));
  }
  return defaultStack;
}

export const pushOverlay = (opts) => getDefaultOverlayStack().push(opts);
export const closeOverlay = (idOrEl, opts) => getDefaultOverlayStack().close(idOrEl, opts);
export const closeTopOverlayEntry = (opts) => getDefaultOverlayStack().closeTop(opts);
export const hasBlockingOverlayInStack = () => getDefaultOverlayStack().hasBlocking();
export const bindOverlayStackEscape = (disposables, opts) => getDefaultOverlayStack().bindEscape(disposables, opts);
export const resetOverlayStack = (reason) => getDefaultOverlayStack().reset(reason);
