/**
 * @file host-env.js
 * @description 终端宿主环境安全封装（窗口/文档/jQuery、通知防抖、TavernHelper 变量与消息 API、串行锁）
 */

import { getHostWindow } from '../../../shared/bridge/host.js';

export function getHostWin() {
  return getHostWindow();
}

export const PHONE_VIEWPORT = '(max-width: 640px), (max-width: 960px) and (orientation: landscape) and (pointer: coarse)';
export function isPhoneViewport() {
  return Boolean(getHostWin()?.matchMedia?.(PHONE_VIEWPORT)?.matches);
}

export function getHostDoc() {
  const hw = getHostWin();
  return hw.document || (typeof document !== 'undefined' ? document : null);
}

/**
 * 强制优先获取主窗口（宿主环境 window.parent.$）的 jQuery 实例
 * 注意：酒馆助手脚本运行在隐藏 <iframe style="display:none"> 中，子窗口自身的 globalThis.$ / window.$
 * 绑定的是隐藏 iframe 内部空文档且不含 jQuery UI draggable，绝不能排在宿主窗口之前！
 */
export function getJQ() {
  const hw = getHostWin();
  if (hw && typeof hw.$ === 'function') return hw.$;
  if (typeof $ === 'function') return $;
  if (typeof window !== 'undefined' && typeof window.$ === 'function') return window.$;
  if (typeof globalThis !== 'undefined' && typeof globalThis.$ === 'function') {
    return globalThis.$;
  }
  return null;
}

export function safeLocalStorage() {
  try {
    const hw = getHostWin();
    if (hw && hw.localStorage) return hw.localStorage;
  } catch {
    // ignore
  }
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch {
    // ignore
  }
  return null;
}

export function getIndexedDB() {
  try {
    const hw = getHostWin();
    if (hw && hw.indexedDB) return hw.indexedDB;
  } catch {
    // ignore
  }
  try {
    if (typeof indexedDB !== 'undefined') return indexedDB;
  } catch {
    // ignore
  }
  return null;
}

let lastNotifyMsg = '';
let lastNotifyTime = 0;
let notifyHandler = null;

/** 注册面板内轻提示呈现器（返回 true 表示已接管展示；传入 null 卸载） */
export function registerNotifyHandler(handler) {
  notifyHandler = typeof handler === 'function' ? handler : null;
}

/**
 * 统一防抖通知（1 秒内相同文案去重，面板可见时优先走内置轻提示胶囊，收起时回退酒馆 toastr）
 * @param {'info' | 'success' | 'warning' | 'error'} type
 * @param {string} msg
 * @param {any} [opts]
 * @param {string} [titleOverride]
 */
export function notify(type, msg, opts, titleOverride = '终端') {
  const now = Date.now();
  if (msg === lastNotifyMsg && now - lastNotifyTime < 1000) return;
  lastNotifyMsg = msg;
  lastNotifyTime = now;

  if (notifyHandler) {
    try {
      if (notifyHandler(type, msg, opts, titleOverride) === true) return;
    } catch {
      // fallback to host toastr
    }
  }

  try {
    const t =
      (typeof globalThis.toastr !== 'undefined' && globalThis.toastr) ||
      getHostWin()?.toastr;
    if (t && typeof t[type] === 'function') {
      t[type](msg, titleOverride, opts);
      return;
    }
  } catch {
    // fallback to console
  }
  console.log(`[${titleOverride} - ${type}] ${msg}`);
}

export function generateUUID() {
  return 'fx_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 11);
}

export function getPlayerName() {
  try {
    const st = globalThis.SillyTavern || getHostWin()?.SillyTavern;
    const ctx = st && typeof st.getContext === 'function' ? st.getContext() : null;
    if (ctx && ctx.name1) return ctx.name1;
  } catch {
    // ignore
  }
  return '{{user}}';
}

export function getNextMsgId(logsArray) {
  if (!Array.isArray(logsArray) || logsArray.length === 0) return 'No.001';
  let maxNo = 0;
  for (let i = 0; i < logsArray.length; i++) {
    const match = String(logsArray[i]?.msgId || '').match(/No\.(\d+)/);
    if (match && match[1]) {
      const n = parseInt(match[1], 10);
      if (n > maxNo) maxNo = n;
    }
  }
  const nextNum = maxNo > 0 ? maxNo + 1 : logsArray.length + 1;
  return `No.${String(nextNum).padStart(3, '0')}`;
}

/**
 * 解析 TavernHelper API 函数（优先当前脚本沙盒全局，回退宿主窗口与 TavernHelper 对象）
 */
export function resolveApiFn(fnName) {
  if (typeof globalThis[fnName] === 'function') return globalThis[fnName];
  const hw = getHostWin();
  if (hw && typeof hw[fnName] === 'function') return hw[fnName];
  const th = globalThis.TavernHelper || hw?.TavernHelper;
  if (th && typeof th[fnName] === 'function') return th[fnName].bind(th);
  return null;
}

export function apiGetVariables(opts) {
  const fn = resolveApiFn('getVariables');
  return fn ? fn(opts) : null;
}

export async function apiInsertOrAssignVariables(patch, opts) {
  const fn = resolveApiFn('insertOrAssignVariables');
  if (fn) return await fn(patch, opts);
  return null;
}

export async function apiUpdateVariablesWith(updater, opts) {
  const fn = resolveApiFn('updateVariablesWith');
  if (fn) return await fn(updater, opts);
  const rep = resolveApiFn('replaceVariables');
  if (rep) {
    const cur = apiGetVariables(opts) || {};
    const next = updater(cur);
    return await rep(next, opts);
  }
  return null;
}

export async function apiDeleteVariable(keyPath, opts) {
  const fn = resolveApiFn('deleteVariable');
  if (fn) return await fn(keyPath, opts);
  return null;
}

export function apiGetChatMessages(range, opts) {
  const fn = resolveApiFn('getChatMessages');
  return fn ? fn(range, opts) : [];
}

export async function apiSetChatMessages(items, opts) {
  const fn = resolveApiFn('setChatMessages');
  if (fn) return await fn(items, opts);
  return null;
}

export async function apiCreateChatMessages(items, opts) {
  const fn = resolveApiFn('createChatMessages');
  if (fn) return await fn(items, opts);
  return null;
}

export async function apiDeleteChatMessages(ids, opts) {
  const fn = resolveApiFn('deleteChatMessages');
  if (fn) return await fn(ids, opts);
  return null;
}

export function apiGetLastMessageId() {
  const fn = resolveApiFn('getLastMessageId');
  if (fn) return fn();
  const last = apiGetChatMessages(-1);
  return last && last[0] && typeof last[0].message_id === 'number' ? last[0].message_id : -1;
}

export function hostConfirm(message) {
  const hw = getHostWin();
  const fn = hw?.confirm || (typeof confirm === 'function' ? confirm : null);
  return fn ? Boolean(fn.call(hw || globalThis, message)) : true;
}

export function hostPrompt(message, defaultVal = '') {
  const hw = getHostWin();
  const fn = hw?.prompt || (typeof prompt === 'function' ? prompt : null);
  return fn ? fn.call(hw || globalThis, message, defaultVal) : null;
}
