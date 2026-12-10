/**
 * @file host-env.js
 * @description 剧情控制台宿主环境与 TavernHelper / MVU / 全局变量 API 安全桥接层
 */

import { getHostWindow } from '../../../shared/bridge/host.js';
import {
  getGlobalVars,
  getHostDoc,
  getJQ as sharedGetJQ,
  resolveTavernFn,
  showHostToast,
  updateGlobalVars,
} from '../../../shared/bridge/tavern-api.js';
import {
  emitMvuUpdated,
  getMvuApi,
  readLatestMvuData,
  replaceMvuDataSafely,
} from '../../../shared/contracts/mvu-keys.js';
import { cloneJsonSafe, setByPath as sharedSetByPath } from '../../../shared/utils/common.js';

/** 全局变量存储键（严禁改名，保持旧存档 100% 兼容） */
export const GLOBAL_DARK_MODE_KEY = 'wuwa_story_ui_dark';

export function getHostWin() {
  return getHostWindow();
}

/**
 * 强制优先获取主窗口（宿主环境 window.parent.$）的 jQuery 实例，避免误取脚本隐藏 iframe 内部自身的 window.$
 */
export function getJQ() {
  return sharedGetJQ();
}

/**
 * 深拷贝（优先使用宿主 lodash `_.cloneDeep`，无依赖环境安全回退原生递归克隆）
 * @template T
 * @param {T} val
 * @returns {T}
 */
export function cloneDeep(val) {
  const lodash = globalThis._ || getHostWin()?._;
  if (lodash && typeof lodash.cloneDeep === 'function') {
    return lodash.cloneDeep(val);
  }
  return cloneJsonSafe(val);
}

/**
 * 深度相等比较（优先使用宿主 `_.isEqual`，无依赖环境回退递归比较）
 */
export function deepEqual(a, b) {
  const lodash = globalThis._ || getHostWin()?._;
  if (lodash && typeof lodash.isEqual === 'function') {
    return lodash.isEqual(a, b);
  }
  if (a === b) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') {
    return Number.isNaN(a) && Number.isNaN(b);
  }
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!deepEqual(a[i], b[i])) return false;
    }
    return true;
  }
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (const k of keysA) {
    if (!Object.prototype.hasOwnProperty.call(b, k) || !deepEqual(a[k], b[k])) {
      return false;
    }
  }
  return true;
}

/**
 * 按点号路径安全赋值（兼容 `_.set`）
 */
export function setByPath(obj, pathStr, value) {
  const lodash = globalThis._ || getHostWin()?._;
  if (lodash && typeof lodash.set === 'function') {
    return lodash.set(obj, pathStr, value);
  }
  return sharedSetByPath(obj, pathStr, value);
}

export function toast(type, message) {
  showHostToast(type, message);
}

export function confirmDialog(message) {
  if (typeof confirm === 'function') return confirm(message);
  const hostWin = getHostWin();
  if (hostWin && typeof hostWin.confirm === 'function') return hostWin.confirm(message);
  return false;
}

export function getCurrentDepth() {
  try {
    const fn = resolveTavernFn('getLastMessageId');
    if (fn) return fn();
  } catch {
    // ignore
  }
  return 0;
}

export function getSendTextareaEl() {
  try {
    const hostDoc = getHostDoc();
    const hostEl = hostDoc?.querySelector?.('#send_textarea');
    if (hostEl) return hostEl;
  } catch {
    // ignore
  }
  try {
    if (typeof document !== 'undefined') {
      return document.querySelector?.('#send_textarea') || null;
    }
  } catch {
    // ignore
  }
  return null;
}

export function setSendTextareaValue(nextValue, { focus = true } = {}) {
  const el = getSendTextareaEl();
  if (!el) return { ok: false, reason: '未找到酒馆输入框 (#send_textarea)' };
  const valStr = String(nextValue ?? '');
  el.value = valStr;

  const EvCtor = el.ownerDocument?.defaultView?.Event || globalThis.Event || null;
  if (typeof el.dispatchEvent === 'function') {
    for (const type of ['input', 'change']) {
      try {
        const ev = EvCtor ? new EvCtor(type, { bubbles: true }) : { type, bubbles: true };
        el.dispatchEvent(ev);
      } catch {
        // ignore
      }
    }
  }
  if (focus) {
    try {
      el.focus?.();
      if (typeof el.setSelectionRange === 'function') {
        el.setSelectionRange(valStr.length, valStr.length);
      }
    } catch {
      // ignore
    }
  }
  return { ok: true, value: valStr };
}

export function getMvuInstance() {
  return getMvuApi();
}

export async function readMvuMessage(messageId = -1) {
  const mvu = getMvuApi();
  if (!mvu || typeof mvu.getMvuData !== 'function') return null;
  return await readLatestMvuData(messageId);
}

export async function replaceMvuMessage(mvuData, messageId = -1) {
  const mvu = getMvuApi();
  if (!mvu || typeof mvu.replaceMvuData !== 'function') return;
  await replaceMvuDataSafely(mvu, mvuData, { type: 'message', message_id: messageId });
  if (mvuData?.stat_data && typeof mvuData.stat_data === 'object') {
    emitMvuUpdated(mvuData.stat_data, 'plot-logic');
  }
}

export async function loadGlobalSetting(key) {
  const g = await getGlobalVars();
  return g ? g[key] : undefined;
}

export async function saveGlobalSetting(key, value) {
  await updateGlobalVars((v) => {
    const next = v && typeof v === 'object' ? v : {};
    setByPath(next, key, value);
    return next;
  });
}

export function safeInjectPrompts(entries) {
  const fn = resolveTavernFn('injectPrompts');
  if (fn) fn(entries);
}

export function safeUninjectPrompts(ids) {
  const fn = resolveTavernFn('uninjectPrompts');
  if (fn) fn(ids);
}

/**
 * 读取当前角色卡绑定的主世界书全部条目（供动态解析 `✍️` 剧情章节树使用）
 * @returns {Promise<{ bookName: string, entries: Array<Record<string, any>> } | null>}
 */
export async function readPrimaryWorldbookEntries() {
  try {
    const getCharWb = resolveTavernFn('getCharWorldbookNames');
    const getWb = resolveTavernFn('getWorldbook');
    const getWbNames = resolveTavernFn('getWorldbookNames');
    if (!getWb) return null;

    let bookName = '';
    if (getCharWb) {
      const bound = getCharWb('current');
      if (bound && typeof bound.primary === 'string' && bound.primary.trim()) {
        bookName = bound.primary.trim();
      }
    }
    if (!bookName && getWbNames) {
      const allNames = getWbNames() || [];
      if (allNames.includes('WuWa World Info MVU')) {
        bookName = 'WuWa World Info MVU';
      }
    }
    if (!bookName) return null;

    const entries = await getWb(bookName);
    if (!Array.isArray(entries)) return null;
    return { bookName, entries };
  } catch (err) {
    console.warn('[StoryCtrl] 读取主世界书章节条目失败，使用内置兜底表:', err);
    return null;
  }
}
