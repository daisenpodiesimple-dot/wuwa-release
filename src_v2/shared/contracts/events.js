/**
 * @file events.js
 * @description 跨包自定义宿主事件常量表与统一派发/监听桥接
 */

import { getHostWindow } from '../bridge/host.js';

/**
 * 跨脚本 / 正则标准 `wuwa:*` 自定义事件常量（唯一真源）
 */
export const WUWA_EVENTS = Object.freeze({
  MVU_UPDATED: 'wuwa:mvu-updated',
  TERMINAL: 'wuwa:terminal',
  QUICK_CHANGED: 'wuwa:quick-buttons-changed',
  WORLDBOOK_SYNCED: 'wuwa:worldbook-synced',
  SYNC_PREFS_CHANGED: 'wuwa:sync-prefs-changed',
  WORLDBOOK_SYNC_STATUS: 'wuwa:worldbook-sync-status',
  PLOT_OPEN: 'wuwa:plot-open',
  WORLDBOOK_OPEN: 'wuwa:worldbook-open',
  WORLDBOOK_STATE: 'wuwa:worldbook-state',
  TERMINAL_RETURN: 'wuwa:terminal-return',
  V1_MIGRATED: 'wuwa:v1-migrated',
  WB_TEMP_SUMMARIES_CHANGED: 'wuwa:wb-temp-summaries-changed',
});

/**
 * 向宿主窗口（或指定目标列表）安全派发自定义事件
 * @param {string} eventName
 * @param {any} [detail]
 * @param {{ cancelable?: boolean, bubbles?: boolean, allTargets?: boolean, targets?: EventTarget[] }} [opts]
 * @returns {{ dispatched: boolean, defaultPrevented: boolean }}
 */
export function dispatchHostEvent(eventName, detail, opts = {}) {
  if (!eventName) return { dispatched: false, defaultPrevented: false };
  const hostWin = getHostWindow();
  const curWin = typeof window !== 'undefined' ? window : null;
  const rawTargets = Array.isArray(opts.targets)
    ? opts.targets
    : opts.allTargets
      ? [hostWin, curWin, typeof globalThis !== 'undefined' ? globalThis : null]
      : [hostWin || curWin || (typeof globalThis !== 'undefined' ? globalThis : null)];

  const targets = [];
  for (const t of rawTargets) {
    if (t && typeof t.dispatchEvent === 'function' && !targets.includes(t)) {
      targets.push(t);
    }
  }

  let dispatched = false;
  let defaultPrevented = false;
  for (const target of targets) {
    try {
      const EvCtor =
        /** @type {any} */ (target).CustomEvent ||
        (typeof CustomEvent === 'function' ? CustomEvent : null);
      if (!EvCtor) continue;
      const ev = new EvCtor(eventName, {
        detail,
        cancelable: Boolean(opts.cancelable),
        bubbles: Boolean(opts.bubbles),
      });
      const notCanceled = target.dispatchEvent(ev);
      dispatched = true;
      if (!notCanceled || ev.defaultPrevented) {
        defaultPrevented = true;
      }
    } catch {
      // 忽略跨域沙盒事件派发异常
    }
  }
  return { dispatched, defaultPrevented };
}

/**
 * 在宿主窗口（或指定目标）订阅自定义事件并自动纳入 DisposableStore 管理
 * @param {{ listen?: Function, add?: Function, _disposed?: boolean } | null | undefined} store
 * @param {string} eventName
 * @param {EventListenerOrEventListenerObject} handler
 * @param {{ allTargets?: boolean, target?: EventTarget, capture?: boolean, listenerOptions?: boolean | AddEventListenerOptions }} [opts]
 * @returns {() => void}
 */
export function listenHostEvent(store, eventName, handler, opts = {}) {
  if (!eventName || typeof handler !== 'function' || store?._disposed) {
    return () => {};
  }
  const hostWin = getHostWindow();
  const curWin = typeof window !== 'undefined' ? window : null;
  const rawTargets = opts.target
    ? [opts.target]
    : opts.allTargets
      ? [hostWin, curWin]
      : [hostWin || curWin || (typeof globalThis !== 'undefined' ? globalThis : null)];

  const targets = [];
  for (const t of rawTargets) {
    if (t && typeof t.addEventListener === 'function' && !targets.includes(t)) {
      targets.push(t);
    }
  }

  const listenerOpts = opts.listenerOptions !== undefined ? opts.listenerOptions : opts.capture;
  const cleanups = [];
  for (const target of targets) {
    if (store && typeof store.listen === 'function') {
      store.listen(target, eventName, handler, listenerOpts);
      cleanups.push(() => {
        try {
          target.removeEventListener(eventName, handler, listenerOpts);
        } catch {
          // ignore
        }
      });
    } else {
      target.addEventListener(eventName, handler, listenerOpts);
      const off = () => {
        try {
          target.removeEventListener(eventName, handler, listenerOpts);
        } catch {
          // ignore
        }
      };
      if (store && typeof store.add === 'function') store.add(off);
      cleanups.push(off);
    }
  }

  return () => {
    for (const off of cleanups) off();
  };
}
