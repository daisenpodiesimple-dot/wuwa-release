/**
 * @file host-env.js
 * @description 剧情控制台宿主环境与 TavernHelper / MVU / 全局变量 API 安全桥接层
 */

import { getHostWindow } from '../../../shared/bridge/host.js';

/** 全局变量存储键（严禁改名，保持旧存档 100% 兼容） */
export const GLOBAL_DARK_MODE_KEY = 'wuwa_story_ui_dark';
export const GLOBAL_SIZE_MODE_KEY = 'wuwa_story_ui_size';
export const GLOBAL_JUMP_POS_KEY = 'wuwa_story_jump_pos';

export function getHostWin() {
  return getHostWindow();
}

/**
 * 强制优先获取主窗口（宿主环境 window.parent.$）的 jQuery 实例，避免误取脚本隐藏 iframe 内部自身的 window.$
 */
export function getJQ() {
  const hostWin = getHostWin();
  if (hostWin && typeof hostWin.$ === 'function') return hostWin.$;
  if (typeof $ === 'function') return $;
  if (typeof globalThis.$ === 'function') return globalThis.$;
  if (typeof window !== 'undefined' && typeof window.$ === 'function') return window.$;
  return null;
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
  if (val === null || typeof val !== 'object') return val;
  if (Array.isArray(val)) return val.map((item) => cloneDeep(item));
  const copy = {};
  for (const key of Object.keys(val)) {
    copy[key] = cloneDeep(val[key]);
  }
  return copy;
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
  if (!obj || typeof obj !== 'object') return obj;
  const parts = String(pathStr).split('.');
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    const key = parts[i];
    if (!cur[key] || typeof cur[key] !== 'object') cur[key] = {};
    cur = cur[key];
  }
  cur[parts[parts.length - 1]] = value;
  return obj;
}

export function toast(type, message) {
  try {
    const t = globalThis.toastr || getHostWin()?.toastr;
    if (t && typeof t[type] === 'function') {
      t[type](message);
    }
  } catch {
    // ignore
  }
}

export function confirmDialog(message) {
  if (typeof confirm === 'function') return confirm(message);
  const hostWin = getHostWin();
  if (hostWin && typeof hostWin.confirm === 'function') return hostWin.confirm(message);
  return false;
}

export function getCurrentDepth() {
  try {
    if (typeof getLastMessageId === 'function') return getLastMessageId();
    const hostFn = getHostWin()?.getLastMessageId;
    if (typeof hostFn === 'function') return hostFn();
  } catch {
    // ignore
  }
  return 0;
}

export function getChatMessageCount() {
  try {
    const fn =
      typeof getLastMessageId === 'function' ? getLastMessageId : getHostWin()?.getLastMessageId;
    if (typeof fn === 'function') {
      const lastId = Number(fn());
      if (Number.isFinite(lastId) && lastId >= 0) return lastId + 1;
    }
    const getMsgsFn =
      typeof getChatMessages === 'function' ? getChatMessages : getHostWin()?.getChatMessages;
    if (typeof getMsgsFn === 'function') {
      const latest = getMsgsFn(-1);
      if (Array.isArray(latest) && latest[0] && typeof latest[0].message_id === 'number') {
        return Math.max(0, latest[0].message_id + 1);
      }
    }
    const ctx = getHostWin()?.SillyTavern?.getContext?.() || globalThis.SillyTavern?.getContext?.();
    if (ctx && Array.isArray(ctx.chat)) return ctx.chat.length;
  } catch {
    // ignore
  }
  return 0;
}

export function getSendTextareaEl() {
  try {
    const hostDoc = getHostWin()?.document;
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

export function getSendTextareaValue() {
  const el = getSendTextareaEl();
  return el && typeof el.value === 'string' ? el.value : '';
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
  return globalThis.Mvu || getHostWin()?.Mvu || null;
}

export async function readMvuMessage(messageId = -1) {
  const mvu = getMvuInstance();
  if (!mvu || typeof mvu.getMvuData !== 'function') return null;
  return await mvu.getMvuData({ type: 'message', message_id: messageId });
}

export async function replaceMvuMessage(mvuData, messageId = -1) {
  const mvu = getMvuInstance();
  if (!mvu || typeof mvu.replaceMvuData !== 'function') return;
  await mvu.replaceMvuData(mvuData, { type: 'message', message_id: messageId });
}

export async function loadGlobalSetting(key) {
  try {
    const fn = typeof getVariables === 'function' ? getVariables : getHostWin()?.getVariables;
    if (typeof fn === 'function') {
      const g = await fn({ type: 'global' });
      return g ? g[key] : undefined;
    }
  } catch {
    // ignore
  }
  return undefined;
}

export async function saveGlobalSetting(key, value) {
  try {
    const fn = typeof updateVariablesWith === 'function' ? updateVariablesWith : getHostWin()?.updateVariablesWith;
    if (typeof fn === 'function') {
      await fn((v) => {
        setByPath(v, key, value);
        return v;
      }, { type: 'global' });
    }
  } catch {
    // ignore
  }
}

export function loadGlobalSettingSync(key) {
  try {
    const fn = typeof getVariables === 'function' ? getVariables : getHostWin()?.getVariables;
    if (typeof fn === 'function') {
      const g = fn({ type: 'global' });
      if (g && typeof g.then !== 'function') return g[key];
    }
  } catch {
    // ignore
  }
  return undefined;
}

export function assignGlobalSettingSync(key, value) {
  try {
    const fn = typeof insertOrAssignVariables === 'function'
      ? insertOrAssignVariables
      : getHostWin()?.insertOrAssignVariables;
    if (typeof fn === 'function') {
      fn({ [key]: value }, { type: 'global' });
    }
  } catch {
    // ignore
  }
}

export function safeInjectPrompts(entries) {
  const fn = typeof injectPrompts === 'function' ? injectPrompts : getHostWin()?.injectPrompts;
  if (typeof fn === 'function') fn(entries);
}

export function safeUninjectPrompts(ids) {
  const fn = typeof uninjectPrompts === 'function' ? uninjectPrompts : getHostWin()?.uninjectPrompts;
  if (typeof fn === 'function') fn(ids);
}

/**
 * 读取当前角色卡绑定的主世界书全部条目（供动态解析 `✍️` 剧情章节树使用）
 * @returns {Promise<{ bookName: string, entries: Array<Record<string, any>> } | null>}
 */
export async function readPrimaryWorldbookEntries() {
  try {
    const hostWin = getHostWin();
    const getCharWb =
      typeof getCharWorldbookNames === 'function' ? getCharWorldbookNames : hostWin?.getCharWorldbookNames;
    const getWb = typeof getWorldbook === 'function' ? getWorldbook : hostWin?.getWorldbook;
    const getWbNames = typeof getWorldbookNames === 'function' ? getWorldbookNames : hostWin?.getWorldbookNames;
    if (typeof getWb !== 'function') return null;

    let bookName = '';
    if (typeof getCharWb === 'function') {
      const bound = getCharWb('current');
      if (bound && typeof bound.primary === 'string' && bound.primary.trim()) {
        bookName = bound.primary.trim();
      }
    }
    if (!bookName && typeof getWbNames === 'function') {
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
