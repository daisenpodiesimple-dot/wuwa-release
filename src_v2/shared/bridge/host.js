/**
 * @file host.js
 * @description 酒馆宿主环境桥接（Host Window / Storage / Lifecycle Guard / TavernHelper API）
 */

import { ALLOWED_GLOBAL_KEYS } from '../contracts/registry.js';

/**
 * 安全获取酒馆顶层同源宿主窗口（兼容多层嵌套 iframe；仅在同源父窗口链中停留在拥有 SillyTavern 或 TavernHelper 的最顶层窗口）
 * @returns {Window & typeof globalThis}
 */
export function getHostWindow() {
  if (typeof window === 'undefined') return globalThis;
  let cur = window;
  let topAccessible = window;
  let tavernHost = (cur.SillyTavern || cur.TavernHelper) ? cur : null;
  try {
    while (cur.parent && cur.parent !== cur && cur.parent.document) {
      cur = cur.parent;
      topAccessible = cur;
      if (cur.SillyTavern || cur.TavernHelper) {
        tavernHost = cur;
      }
    }
  } catch {
    // 若运行于严格跨域沙盒则安全停止于最近可达同源宿主
  }
  return tavernHost || topAccessible;
}

/**
 * 安全读取 JSON 配置（优先读宿主 localStorage，回退当前窗口）
 * @template T
 * @param {string} key
 * @param {T} fallback
 * @returns {T}
 */
export function readStorageJson(key, fallback) {
  try {
    const raw = getHostWindow().localStorage?.getItem(key) ?? localStorage?.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

/**
 * 安全写入 JSON 配置
 * @param {string} key
 * @param {any} value
 * @returns {boolean}
 */
export function writeStorageJson(key, value) {
  try {
    const str = JSON.stringify(value);
    const store = getHostWindow().localStorage || localStorage;
    store?.setItem(key, str);
    return true;
  } catch {
    return false;
  }
}

/**
 * 幂等挂载模块运行时实例（若存在旧实例，先安全调用其 teardown 卸载防重入与事件泄漏）
 * @param {string} packageName
 * @param {{ teardown?: (reason?: string) => void | Promise<void> }} instance
 */
export async function mountSingletonRuntime(packageName, instance) {
  const hostWin = getHostWindow();
  const hubKey = ALLOWED_GLOBAL_KEYS.WUWA_V2_RUNTIME;
  if (!hostWin[hubKey]) {
    hostWin[hubKey] = Object.create(null);
  }
  const hub = hostWin[hubKey];
  const prev = hub[packageName];
  if (prev && typeof prev.teardown === 'function') {
    try {
      await prev.teardown('hmr_or_reload_takeover');
    } catch (err) {
      console.warn(`[WuWa V2] 卸载旧实例 ${packageName} 时出现警告:`, err);
    }
  }
  hub[packageName] = instance;
  return instance;
}

/**
 * 获取当前角色唯一上下文标识（用于异步同步世界书/正则前后校验，防切卡串台）
 * @returns {string}
 */
export function getCurrentTargetKey() {
  const st = getHostWindow().SillyTavern || globalThis.SillyTavern || {};
  const groupId = String(st.groupId ?? '');
  const charId = String(st.characterId ?? '');
  const charName = String(st.name2 ?? '');
  return `group:${groupId}|char:${charId}|name:${charName}`;
}
