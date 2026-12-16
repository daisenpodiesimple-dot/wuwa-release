/**
 * @file lifecycle.js
 * @description 跨脚本生命周期工具（TavernHelper 事件订阅自动释放、原生 pagehide 卸载监听、跨 Realm RAF）
 */

import { getHostWindow } from './host.js';
import { resolveTavernFn } from './tavern-api.js';

/**
 * 订阅 TavernHelper `eventOn` 事件并自动登记到 `DisposableStore`
 * @param {{ add?: Function, _disposed?: boolean } | null | undefined} store
 * @param {string} eventName
 * @param {(...args: any[]) => any} handler
 * @returns {() => void}
 */
export function listenTavernEvent(store, eventName, handler) {
  if (!eventName || typeof handler !== 'function' || store?._disposed) {
    return () => {};
  }
  const evtOn = resolveTavernFn('eventOn');
  if (!evtOn) return () => {};

  const sub = evtOn(eventName, handler);
  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    try {
      if (sub && typeof sub.stop === 'function') {
        sub.stop();
      } else {
        const evtOff = resolveTavernFn('eventRemoveListener') || resolveTavernFn('eventOff');
        if (evtOff) evtOff(eventName, handler);
      }
    } catch {
      // ignore
    }
  };
  if (store && typeof store.add === 'function') {
    store.add(stop);
  }
  return stop;
}

/**
 * 绑定原生 `pagehide` 卸载回调（零 jQuery 依赖，不绑定破坏 BFCache 的 `unload`）
 * @param {{ listen?: Function, add?: Function, _disposed?: boolean } | null | undefined} store
 * @param {(reason?: string) => void} teardown
 * @returns {() => void}
 */
export function bindRuntimeUnload(store, teardown) {
  if (typeof teardown !== 'function' || store?._disposed) return () => {};
  let called = false;
  // 往返缓存会恢复同一份 DOM 和监听器，只在真正离开时销毁。
  const onPageHide = (event) => {
    if (event?.persisted || called) return;
    called = true;
    try {
      teardown('pagehide');
    } catch (err) {
      console.warn('[WuWa V2] pagehide teardown 异常:', err);
    }
  };

  const target = typeof window !== 'undefined' ? window : getHostWindow();
  if (store && typeof store.listen === 'function' && target) {
    store.listen(target, 'pagehide', onPageHide);
  } else if (target && typeof target.addEventListener === 'function') {
    target.addEventListener('pagehide', onPageHide);
    if (store && typeof store.add === 'function') {
      store.add(() => target.removeEventListener('pagehide', onPageHide));
    }
  }
  return onPageHide;
}

/**
 * 宿主安全的 `requestAnimationFrame`（自动绑定宿主上下文，无 RAF 时回退 `setTimeout`）
 * @param {FrameRequestCallback} fn
 * @returns {{ kind: 'raf' | 'timer', id: any }}
 */
export function hostRaf(fn) {
  if (typeof fn !== 'function') return { kind: 'timer', id: 0 };
  const hostWin = getHostWindow();
  if (hostWin && typeof hostWin.requestAnimationFrame === 'function') {
    return { kind: 'raf', id: hostWin.requestAnimationFrame(fn) };
  }
  if (typeof requestAnimationFrame === 'function') {
    return { kind: 'raf', id: requestAnimationFrame(fn) };
  }
  return { kind: 'timer', id: setTimeout(() => fn(Date.now()), 16) };
}

/**
 * 取消由 `hostRaf` 调度返回的句柄（同时兼容原始数字句柄与 `{ kind, id }` 描述符）
 * @param {{ kind: 'raf' | 'timer', id: any } | number | null | undefined} handle
 */
export function hostCancelRaf(handle) {
  if (handle === null || handle === undefined) return;
  if (typeof handle === 'object') {
    if (handle.kind === 'timer') {
      clearTimeout(handle.id);
      return;
    }
    const hostWin = getHostWindow();
    if (hostWin && typeof hostWin.cancelAnimationFrame === 'function') {
      hostWin.cancelAnimationFrame(handle.id);
      return;
    }
    if (typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(handle.id);
      return;
    }
    clearTimeout(handle.id);
    return;
  }
  const hostWin = getHostWindow();
  if (hostWin && typeof hostWin.cancelAnimationFrame === 'function') {
    hostWin.cancelAnimationFrame(handle);
  } else if (typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(handle);
  } else {
    clearTimeout(handle);
  }
}
