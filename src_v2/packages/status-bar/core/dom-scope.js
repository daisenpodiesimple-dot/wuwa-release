/**
 * @file dom-scope.js
 * @description 状态栏 Shadow DOM 查询作用域、玩家名称运行时解析与宿主窗口 API 安全桥接
 */

import { getHostWindow } from '../../../shared/bridge/host.js';

/** @type {ShadowRoot | HTMLElement | null} */
let activeShadowRoot = null;

/**
 * 注册当前状态栏挂载的 ShadowRoot 实例
 * @param {ShadowRoot | HTMLElement | null} root
 */
export function setShadowRoot(root) {
  activeShadowRoot = root || null;
}

/**
 * 获取当前状态栏 ShadowRoot 实例
 * @returns {ShadowRoot | HTMLElement | null}
 */
export function getShadowRoot() {
  return activeShadowRoot;
}

/**
 * 返回 ShadowRoot 内部的 `#sb-root` 根元素
 * @returns {HTMLElement | null}
 */
export function getSbRoot() {
  if (!activeShadowRoot || typeof activeShadowRoot.querySelector !== 'function') return null;
  if (/** @type {HTMLElement} */ (activeShadowRoot).id === 'sb-root') {
    return /** @type {HTMLElement} */ (activeShadowRoot);
  }
  return /** @type {HTMLElement | null} */ (activeShadowRoot.querySelector('#sb-root'));
}

/**
 * 在 ShadowRoot 内查询首个匹配元素（严禁查宿主 document）
 * @param {string} sel
 * @returns {Element | null}
 */
export function q(sel) {
  if (!activeShadowRoot || !sel || typeof activeShadowRoot.querySelector !== 'function') return null;
  return activeShadowRoot.querySelector(sel);
}

/**
 * 在 ShadowRoot 内查询全部匹配元素数组（严禁查宿主 document）
 * @param {string} sel
 * @returns {Element[]}
 */
export function qa(sel) {
  if (!activeShadowRoot || !sel || typeof activeShadowRoot.querySelectorAll !== 'function') return [];
  return Array.from(activeShadowRoot.querySelectorAll(sel));
}

/**
 * 在 ShadowRoot 内按 ID 查找元素（严禁查宿主 document）
 * @param {string} id
 * @returns {HTMLElement | null}
 */
export function byId(id) {
  if (!activeShadowRoot || !id) return null;
  const cleanId = String(id).replace(/^#/, '');
  if (!cleanId) return null;
  if ('getElementById' in activeShadowRoot && typeof activeShadowRoot.getElementById === 'function') {
    return /** @type {HTMLElement | null} */ (activeShadowRoot.getElementById(cleanId));
  }
  const escaped =
    typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
      ? CSS.escape(cleanId)
      : cleanId.replace(/([^\w-])/g, '\\$1');
  return typeof activeShadowRoot.querySelector === 'function'
    ? /** @type {HTMLElement | null} */ (activeShadowRoot.querySelector(`#${escaped}`))
    : null;
}

/**
 * 运行时安全读取玩家名称（绝不输出字面量 `{{user}}`）
 * @returns {string}
 */
export function getUserName() {
  try {
    const hostWin = getHostWindow();
    const ctxName =
      hostWin?.SillyTavern?.getContext?.()?.name1 ??
      globalThis.SillyTavern?.getContext?.()?.name1;
    if (typeof ctxName === 'string') {
      const trimmed = ctxName.trim();
      if (trimmed && !trimmed.includes('{{')) return trimmed;
    }
    const subFn = hostWin?.substituteParams || globalThis.substituteParams;
    if (typeof subFn === 'function') {
      const resolved = String(subFn('{{user}}') ?? '').trim();
      if (resolved && !resolved.includes('{{')) return resolved;
    }
  } catch {
    // ignore
  }
  return '漂泊者';
}

/**
 * 安全获取宿主 Document（用于 #send_textarea 注入等宿主交互）
 * @returns {Document | null}
 */
export function getHostDocument() {
  try {
    const hostWin = getHostWindow();
    if (hostWin && hostWin.document) return hostWin.document;
  } catch {
    // ignore
  }
  return typeof document !== 'undefined' ? document : null;
}

/**
 * 解析 TavernHelper 全局 API 函数（优先脚本沙盒全局，回退宿主窗口及 TavernHelper 对象）
 * @param {string} fnName
 * @returns {Function | null}
 */
export function resolveApiFn(fnName) {
  try {
    if (typeof globalThis[fnName] === 'function') return globalThis[fnName];
    const hw = getHostWindow();
    if (hw && typeof hw[fnName] === 'function') return hw[fnName];
    const th = globalThis.TavernHelper || hw?.TavernHelper;
    if (th && typeof th[fnName] === 'function') return th[fnName].bind(th);
  } catch {
    // ignore
  }
  return null;
}

// 原生弹窗桥接（hostConfirm / hostPrompt / hostAlert）已移除，统一使用 ../ui/edit-modal.js 与 toast
