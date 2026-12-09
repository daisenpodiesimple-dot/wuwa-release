/**
 * @file dom.js
 * @description 通用安全 DOM 工具、HTML 转义、生命周期清理器与根容器事件委托
 *
 * 设计目的：彻底淘汰内联 onclick="..."，杜绝重渲染与切卡时的事件监听泄漏。
 */

// 使用运行时字符拼接构造 HTML 实体，防止 esbuild 常量折叠成 "&quot;" 后被酒馆正则管道提前解码为 """ 导致语法崩溃
const AMP = String.fromCharCode(38);
const HTML_ESCAPE_MAP = {
  '&': AMP + 'amp;',
  '<': AMP + 'lt;',
  '>': AMP + 'gt;',
  '"': AMP + 'quot;',
  "'": AMP + '#39;',
};

/**
 * 安全转义 HTML 文本
 * @param {unknown} input
 * @returns {string}
 */
export function escHtml(input) {
  return String(input ?? '').replace(/[&<>"']/g, (ch) => HTML_ESCAPE_MAP[ch]);
}

/**
 * 跨 iframe / 跨 Realm 安全的 Element 判定辅助函数
 * （酒馆助手脚本运行在隐藏 iframe 中，宿主 document 元素使用 instanceof Element 会返回 false）
 * @param {unknown} node
 * @returns {Element | null}
 */
export function asElement(node) {
  return node && typeof node === 'object' && /** @type {Node} */ (node).nodeType === 1 && typeof (/** @type {Element} */ (node).closest) === 'function'
    ? /** @type {Element} */ (node)
    : null;
}

/**
 * 跨 Realm 安全的 HTMLImageElement 判定辅助函数
 * @param {unknown} node
 * @returns {node is HTMLImageElement}
 */
export function isImgElement(node) {
  const el = asElement(node);
  return Boolean(el && el.tagName === 'IMG');
}

/**
 * 创建可统一销毁的资源收集器（管理事件监听、定时器、MutationObserver 等）
 */
export class DisposableStore {
  constructor() {
    /** @type {Array<() => void>} */
    this._cleanups = [];
    this._disposed = false;
  }

  /**
   * 注册任意清理回调
   * @param {() => void} fn
   */
  add(fn) {
    if (typeof fn !== 'function') return;
    if (this._disposed) {
      try {
        fn();
      } catch (err) {
        console.warn('[DisposableStore] 已销毁态清理回调异常:', err);
      }
      return;
    }
    this._cleanups.push(fn);
  }

  /**
   * 注册一次性定时器并自动纳入销毁管理（触发后自动移除清理项防累积）
   * @param {() => void} fn
   * @param {number} [ms=0]
   * @returns {ReturnType<typeof setTimeout> | null}
   */
  setTimeout(fn, ms = 0) {
    if (this._disposed || typeof fn !== 'function') return null;
    let active = true;
    const id = setTimeout(() => {
      active = false;
      const idx = this._cleanups.indexOf(cancel);
      if (idx !== -1) this._cleanups.splice(idx, 1);
      if (!this._disposed) fn();
    }, ms);
    const cancel = () => {
      if (!active) return;
      active = false;
      clearTimeout(id);
    };
    this.add(cancel);
    return id;
  }

  /**
   * 注册循环定时器并自动纳入销毁管理
   * @param {() => void} fn
   * @param {number} [ms=0]
   * @returns {ReturnType<typeof setInterval> | null}
   */
  setInterval(fn, ms = 0) {
    if (this._disposed || typeof fn !== 'function') return null;
    const id = setInterval(() => {
      if (!this._disposed) fn();
    }, ms);
    this.add(() => clearInterval(id));
    return id;
  }

  /**
   * 创建挂靠当前容器的子 DisposableStore（父销毁时联动销毁，子提前销毁时自动解绑）
   * @returns {DisposableStore}
   */
  createChild() {
    const child = new DisposableStore();
    if (this._disposed) {
      child.dispose();
      return child;
    }
    const disposeChild = () => child.dispose();
    this.add(disposeChild);
    const origDispose = child.dispose.bind(child);
    child.dispose = () => {
      const idx = this._cleanups.indexOf(disposeChild);
      if (idx !== -1) this._cleanups.splice(idx, 1);
      origDispose();
    };
    return child;
  }

  /**
   * 绑定 DOM 事件并自动纳入销毁管理
   * @param {EventTarget | null | undefined} target
   * @param {string} type
   * @param {EventListenerOrEventListenerObject} listener
   * @param {boolean | AddEventListenerOptions} [options]
   */
  listen(target, type, listener, options) {
    if (!target || typeof target.addEventListener !== 'function') return;
    target.addEventListener(type, listener, options);
    this.add(() => target.removeEventListener(type, listener, options));
  }

  /**
   * 在根容器上按 `[data-action]` 绑定委托事件（替代内联 onclick）
   * @param {HTMLElement | null | undefined} root
   * @param {string} eventType
   * @param {Record<string, (event: Event, actionEl: HTMLElement) => void>} actionHandlers
   */
  delegateActions(root, eventType, actionHandlers) {
    if (!root) return;
    this.listen(root, eventType, (event) => {
      const el = asElement(event.target);
      const target = /** @type {HTMLElement | null} */ (
        el ? el.closest('[data-action]') : null
      );
      if (!target || !root.contains(target)) return;
      const action = target.getAttribute('data-action') || '';
      const handler = actionHandlers[action];
      if (typeof handler === 'function') {
        handler(event, target);
      }
    });
  }

  /**
   * 逆序执行全部清理回调，幂等安全
   */
  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    while (this._cleanups.length > 0) {
      const fn = this._cleanups.pop();
      try {
        fn?.();
      } catch (err) {
        console.warn('[DisposableStore] 清理回调异常:', err);
      }
    }
  }
}
