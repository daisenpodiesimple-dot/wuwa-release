/**
 * @file kit/toast.js
 * @description 终端面板内统一轻提示胶囊（基于 `.fx-toast-pill` 与 `--fx-z-toast`，自动清定时器与热重载销毁）
 */

import { asElement } from '../../../../shared/utils/dom.js';
import { getHostDoc } from '../../core/host-env.js';
import { registerRuntimeResettable } from '../../core/services/store-kit.js';

const TYPE_CLASSES = ['is-success', 'is-warning', 'is-danger'];
const typeClassOf = (t) => (t === 'success' ? 'is-success' : t === 'warning' || t === 'warn' ? 'is-warning' : t === 'danger' || t === 'error' ? 'is-danger' : '');

/** 创建独立的面板内轻提示控制器 */
export function createToastController({ container = null, getContainer = null, doc = null, id = 'fx-kit-toast-pill' } = {}) {
  let toastEl = null;
  let hideTimer = null;
  let actionCleanup = null;
  let seq = 0;

  const resolveDoc = () => doc || getHostDoc() || (typeof document !== 'undefined' ? document : null);
  const resolveRoot = () => {
    const explicit = asElement(container) || asElement(getContainer?.());
    if (explicit) return explicit;
    const d = resolveDoc();
    return d?.getElementById?.('fx-main-panel') || d?.body || d?.documentElement || null;
  };

  const clearTimer = () => { if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; } };
  const clearAction = () => { if (actionCleanup) { actionCleanup(); actionCleanup = null; } };

  function ensureEl() {
    const root = resolveRoot();
    const d = root?.ownerDocument || resolveDoc();
    if (!root || !d) return null;
    if (toastEl && toastEl.parentNode === root) return toastEl;
    const existing = root.querySelector?.(`#${id}`);
    if (existing) { toastEl = existing; return toastEl; }
    toastEl = d.createElement('div');
    toastEl.id = id;
    toastEl.className = 'fx-toast-pill';
    toastEl.setAttribute('role', 'status');
    toastEl.setAttribute('aria-live', 'polite');
    root.appendChild(toastEl);
    return toastEl;
  }

  function hide() {
    clearTimer();
    clearAction();
    toastEl?.classList?.remove?.('is-show');
  }

  function show(msg, opts = {}) {
    const text = String(msg ?? '').trim();
    if (!text) { hide(); return null; }

    const el = ensureEl();
    const d = el?.ownerDocument || resolveDoc();
    if (!el || !d) return null;

    clearTimer();
    clearAction();
    const mySeq = ++seq;
    TYPE_CLASSES.forEach((cls) => el.classList?.remove?.(cls));
    const cls = typeClassOf(opts.type);
    if (cls) el.classList?.add?.(cls);
    if (el.style) el.style.zIndex = Number.isFinite(opts.zIndex) ? String(opts.zIndex) : 'var(--fx-z-toast, 165)';

    el.textContent = '';
    const msgSpan = d.createElement('span');
    msgSpan.className = 'fx-toast-msg';
    msgSpan.textContent = text;
    el.appendChild(msgSpan);

    if (opts.actionText && typeof opts.onAction === 'function') {
      const btn = d.createElement('button');
      btn.type = 'button';
      btn.className = 'fx-toast-action';
      btn.textContent = String(opts.actionText);
      const handleActionBtn = (ev) => {
        ev.stopPropagation?.();
        if (opts.closeOnAction !== false && seq === mySeq) hide();
        opts.onAction(ev);
      };
      btn.addEventListener('click', handleActionBtn);
      actionCleanup = () => btn.removeEventListener('click', handleActionBtn);
      el.appendChild(btn);
    }

    el.classList?.add?.('is-show');
    const duration = opts.keepOpen ? 0 : (opts.duration === undefined ? 2400 : Number(opts.duration));
    if (Number.isFinite(duration) && duration > 0) {
      hideTimer = setTimeout(() => {
        hideTimer = null;
        if (seq === mySeq) { hide(); opts.onAutoHide?.(); }
      }, duration);
    }
    return { el, hide: () => { if (seq === mySeq) hide(); } };
  }

  function teardown() {
    seq += 1;
    hide();
    if (toastEl) { toastEl.remove?.(); toastEl = null; }
  }

  return { show, hide, teardown, getElement: () => toastEl };
}

let defaultToast = null;

function getDefaultToast() {
  if (!defaultToast) {
    defaultToast = createToastController();
    registerRuntimeResettable('terminal-toast', () => defaultToast.teardown());
  }
  return defaultToast;
}

export const showToast = (msg, opts = {}) => getDefaultToast().show(msg, opts);
export const hideToast = () => getDefaultToast().hide();
export const teardownToast = () => getDefaultToast().teardown();

/** 桥接核心层 notify()：面板可见时走面板内胶囊，收起时交回宿主 toastr */
export function createPanelNotifyBridge(isPanelVisibleFn) {
  return (type, msg, opts) => {
    if (typeof isPanelVisibleFn === 'function' && !isPanelVisibleFn()) return false;
    const rawDur = Number(opts?.timeOut);
    const toastOpts = Number.isFinite(rawDur) && rawDur > 0 ? { type, duration: rawDur } : { type };
    return Boolean(showToast(msg, toastOpts));
  };
}
