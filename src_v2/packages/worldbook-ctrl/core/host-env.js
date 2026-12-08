/**
 * @file host-env.js
 * @description 世界书控制宿主环境、TavernHelper / SillyTavern API 安全封装与世界书串行写队列
 */

import { getHostWindow } from '../../../shared/bridge/host.js';

export function getHostWin() {
  return getHostWindow();
}

export function getHostDoc() {
  const hostWin = getHostWin();
  if (hostWin && hostWin.document) return hostWin.document;
  return typeof document !== 'undefined' ? document : null;
}

/**
 * 获取主窗口（宿主环境）jQuery 实例（优先 window.parent.$，避免误取脚本隐藏 iframe 内部自身的 window.$）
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
 * 按需异步补齐 jQuery UI Draggable
 */
export function ensureJqueryDraggable() {
  try {
    const $ = getJQ();
    if ($ && $.fn && typeof $.fn.draggable === 'undefined') {
      const dynamicImport = new Function('u', 'return import(u)');
      dynamicImport('https://testingcf.jsdelivr.net/npm/jquery-ui/ui/widgets/draggable/+esm')
        .then(() => console.log('JQUI Draggable Loaded'))
        .catch((err) => console.error('Auto-import draggable failed:', err));
    }
  } catch (err) {
    console.error('Auto-import draggable failed:', err);
  }
}

export function getByPath(obj, pathStr, defaultVal = undefined) {
  const lodash = globalThis._ || getHostWin()?._;
  if (lodash && typeof lodash.get === 'function') {
    return lodash.get(obj, pathStr, defaultVal);
  }
  if (!obj || typeof obj !== 'object') return defaultVal;
  const parts = String(pathStr).split('.');
  let cur = obj;
  for (const p of parts) {
    if (cur == null || typeof cur !== 'object' || !(p in cur)) return defaultVal;
    cur = cur[p];
  }
  return cur === undefined ? defaultVal : cur;
}

export function setByPath(obj, pathStr, value) {
  const lodash = globalThis._ || getHostWin()?._;
  if (lodash && typeof lodash.set === 'function') {
    return lodash.set(obj, pathStr, value);
  }
  if (!obj || typeof obj !== 'object') return obj;
  const parts = String(pathStr).split('.');
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    const k = parts[i];
    if (!cur[k] || typeof cur[k] !== 'object') cur[k] = {};
    cur = cur[k];
  }
  cur[parts[parts.length - 1]] = value;
  return obj;
}

export function unsetByPath(obj, pathStr) {
  const lodash = globalThis._ || getHostWin()?._;
  if (lodash && typeof lodash.unset === 'function') {
    return lodash.unset(obj, pathStr);
  }
  if (!obj || typeof obj !== 'object') return true;
  const parts = String(pathStr).split('.');
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    const k = parts[i];
    if (!cur || typeof cur !== 'object' || !(k in cur)) return true;
    cur = cur[k];
  }
  if (cur && typeof cur === 'object') {
    delete cur[parts[parts.length - 1]];
  }
  return true;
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

export function promptDialog(message, defaultVal = '') {
  if (typeof prompt === 'function') return prompt(message, defaultVal);
  const hostWin = getHostWin();
  if (hostWin && typeof hostWin.prompt === 'function') return hostWin.prompt(message, defaultVal);
  return null;
}

export function alertDialog(message) {
  if (typeof alert === 'function') return alert(message);
  const hostWin = getHostWin();
  if (hostWin && typeof hostWin.alert === 'function') hostWin.alert(message);
}

export function resolveHelperFn(fnName) {
  if (typeof globalThis[fnName] === 'function') return globalThis[fnName];
  const th =
    (typeof TavernHelper !== 'undefined' && TavernHelper) ||
    globalThis.TavernHelper ||
    getHostWin()?.TavernHelper;
  if (th && typeof th[fnName] === 'function') return th[fnName].bind(th);
  const hostWin = getHostWin();
  if (hostWin && typeof hostWin[fnName] === 'function') return hostWin[fnName];
  return null;
}

export async function getGlobalVars() {
  try {
    const fn = resolveHelperFn('getVariables');
    if (fn) return (await fn({ type: 'global' })) || {};
  } catch {
    // ignore
  }
  return {};
}

export async function updateGlobalVars(updater) {
  const fn = resolveHelperFn('updateVariablesWith');
  if (fn) return await fn(updater, { type: 'global' });
}

export async function assignGlobalVars(patch) {
  const fn = resolveHelperFn('insertOrAssignVariables');
  if (fn) return await fn(patch, { type: 'global' });
  return await updateGlobalVars((v) => {
    Object.assign(v, patch);
    return v;
  });
}

export async function getChatVars() {
  try {
    const fn = resolveHelperFn('getVariables');
    if (fn) return (await fn({ type: 'chat' })) || {};
  } catch {
    // ignore
  }
  return {};
}

export async function getMessageVars(messageId = -1) {
  try {
    const th = globalThis.TavernHelper || getHostWin()?.TavernHelper;
    if (th && typeof th.getVariables === 'function') {
      return await th.getVariables({ type: 'message', message_id: messageId });
    }
    const fn = resolveHelperFn('getVariables');
    if (fn) return await fn({ type: 'message', message_id: messageId });
    const allFn = resolveHelperFn('getAllVariables');
    if (allFn) return allFn();
  } catch {
    // ignore
  }
  return null;
}

export function getChatMessagesSafe(range = -1) {
  try {
    const fn = resolveHelperFn('getChatMessages');
    if (fn) return fn(range);
  } catch {
    // ignore
  }
  return [];
}

export function getPrimaryWorldbookName() {
  try {
    const fn = resolveHelperFn('getCharWorldbookNames');
    if (fn) {
      const charBooks = fn('current');
      if (charBooks && charBooks.primary) return charBooks.primary;
    }
  } catch (e) {
    console.warn('无法获取角色世界书:', e);
  }
  return null;
}

export async function getWorldbookSafe(bookName) {
  const fn = resolveHelperFn('getWorldbook');
  if (!fn || !bookName) return [];
  return (await fn(bookName)) || [];
}

/**
 * 世界书串行写入队列：保证任何时刻只有一个 updateWorldbookWith 在执行，避免并发深克隆覆盖或内存峰值
 */
let wbWriteChain = Promise.resolve();
export function wbWriteQueue(taskFn) {
  const p = wbWriteChain.then(taskFn, taskFn);
  wbWriteChain = p.catch(() => {});
  return p;
}

export async function updateWorldbookQueued(bookName, updater, options) {
  const fn = resolveHelperFn('updateWorldbookWith');
  if (!fn || !bookName) return;
  return await wbWriteQueue(() =>
    options !== undefined ? fn(bookName, updater, options) : fn(bookName, updater)
  );
}

export function getContextSafe() {
  try {
    if (typeof getContext === 'function') return getContext();
    const st = globalThis.SillyTavern || getHostWin()?.SillyTavern;
    if (st && typeof st.getContext === 'function') return st.getContext();
    const hostFn = getHostWin()?.getContext;
    if (typeof hostFn === 'function') return hostFn();
  } catch {
    // ignore
  }
  return null;
}

export function getSillyTavernObj() {
  return globalThis.SillyTavern || getHostWin()?.SillyTavern || null;
}

export function getSendTextareaValue() {
  const $ = getJQ();
  if ($) {
    const val = $('#send_textarea').val();
    return typeof val === 'string' ? val : '';
  }
  const doc = getHostDoc();
  const el = doc ? doc.querySelector('#send_textarea') : null;
  return el && typeof el.value === 'string' ? el.value : '';
}

export function getCurrentDepth() {
  try {
    const fn = resolveHelperFn('getLastMessageId');
    if (fn) {
      const n = Number(fn());
      if (Number.isFinite(n) && n >= 0) return n;
    }
    const msgs = getChatMessagesSafe(-1);
    if (Array.isArray(msgs) && msgs[0] && typeof msgs[0].message_id === 'number') {
      return Math.max(0, msgs[0].message_id);
    }
    const ctx = getContextSafe();
    if (ctx && Array.isArray(ctx.chat) && ctx.chat.length > 0) {
      return ctx.chat.length - 1;
    }
  } catch {
    // ignore
  }
  return 0;
}

export async function saveChatVar(key, value) {
  try {
    const updateFn = resolveHelperFn('updateVariablesWith');
    if (updateFn) {
      return await updateFn(
        (v) => {
          const next = v && typeof v === 'object' ? v : {};
          setByPath(next, key, value);
          return next;
        },
        { type: 'chat' }
      );
    }
    const assignFn = resolveHelperFn('insertOrAssignVariables');
    if (assignFn) return await assignFn({ [key]: value }, { type: 'chat' });
    const replaceFn = resolveHelperFn('replaceVariables');
    if (replaceFn) {
      const cur = await getChatVars();
      setByPath(cur, key, value);
      return await replaceFn(cur, { type: 'chat' });
    }
  } catch {
    // ignore
  }
  return null;
}

export async function clearChatVar(key) {
  try {
    const updateFn = resolveHelperFn('updateVariablesWith');
    if (updateFn) {
      return await updateFn(
        (v) => {
          if (v && typeof v === 'object') unsetByPath(v, key);
          return v;
        },
        { type: 'chat' }
      );
    }
    const delFn = resolveHelperFn('deleteVariable');
    if (delFn) return await delFn(key, { type: 'chat' });
    const assignFn = resolveHelperFn('insertOrAssignVariables');
    if (assignFn) return await assignFn({ [key]: null }, { type: 'chat' });
  } catch {
    // ignore
  }
  return null;
}

export function dispatchHostEvent(eventName, detail) {
  const targets = [];
  const hostWin = getHostWin();
  if (hostWin) targets.push(hostWin);
  if (typeof window !== 'undefined' && !targets.includes(window)) targets.push(window);
  if (typeof globalThis !== 'undefined' && !targets.includes(globalThis)) targets.push(globalThis);
  for (const target of targets) {
    try {
      const CustomEv =
        target.CustomEvent || (typeof CustomEvent !== 'undefined' ? CustomEvent : null);
      if (typeof target.dispatchEvent === 'function' && CustomEv) {
        target.dispatchEvent(new CustomEv(eventName, { detail }));
      }
    } catch {
      // ignore
    }
  }
}
