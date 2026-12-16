/**
 * @file tavern-api.js
 * @description 跨脚本统一酒馆宿主 API、DOM/jQuery/Toast/弹窗、变量读写、角色身份判定与世界书串行写队列
 */

import { getHostWindow, getPersistentBucket } from './host.js';
import { setByPath, unsetByPath } from '../utils/common.js';

const TOAST_LEVELS = new Set(['info', 'success', 'warning', 'error']);

/**
 * 安全获取宿主 Document（优先宿主窗口，回退当前文档）
 * @returns {Document | null}
 */
export function getHostDoc() {
  try {
    const hostWin = getHostWindow();
    if (hostWin && hostWin.document) return hostWin.document;
  } catch {
    // ignore
  }
  return typeof document !== 'undefined' ? document : null;
}

/**
 * 获取宿主 jQuery 实例（优先宿主窗口 `$`，避免误取隐藏 iframe 内私有 `$`）
 * @returns {any | null}
 */
export function getJQ() {
  const hostWin = getHostWindow();
  if (hostWin && typeof /** @type {any} */ (hostWin).$ === 'function') {
    return /** @type {any} */ (hostWin).$;
  }
  if (typeof globalThis.$ === 'function') return globalThis.$;
  if (typeof window !== 'undefined' && typeof /** @type {any} */ (window).$ === 'function') {
    return /** @type {any} */ (window).$;
  }
  return null;
}

/**
 * 解析 TavernHelper / 宿主暴露的酒馆 API 函数
 * @param {string} fnName
 * @returns {Function | null}
 */
export function resolveTavernFn(fnName) {
  if (!fnName) return null;
  try {
    if (typeof /** @type {any} */ (globalThis)[fnName] === 'function') {
      return /** @type {any} */ (globalThis)[fnName];
    }
    const hostWin = getHostWindow();
    const th =
      (typeof TavernHelper !== 'undefined' && TavernHelper) ||
      /** @type {any} */ (globalThis).TavernHelper ||
      /** @type {any} */ (hostWin)?.TavernHelper ||
      null;
    if (th && typeof th[fnName] === 'function') return th[fnName].bind(th);
    if (hostWin && typeof /** @type {any} */ (hostWin)[fnName] === 'function') {
      return /** @type {any} */ (hostWin)[fnName];
    }
  } catch {
    // ignore
  }
  return null;
}

/**
 * 调用宿主 `toastr` 弹出提示（绝不覆写全局 `toastr.options`）
 * @param {'info' | 'success' | 'warning' | 'error' | string} type
 * @param {string} message
 * @param {string} [title='']
 * @param {Record<string, any>} [options]
 * @returns {boolean}
 */
export function showHostToast(type, message, title = '', options = undefined) {
  try {
    const level = TOAST_LEVELS.has(type) ? type : 'info';
    const hostWin = getHostWindow();
    const t =
      (typeof toastr !== 'undefined' && toastr) ||
      /** @type {any} */ (hostWin)?.toastr ||
      /** @type {any} */ (globalThis).toastr;
    if (!t || typeof t[level] !== 'function') return false;
    if (options !== undefined) {
      t[level](message, title || undefined, options);
    } else if (title) {
      t[level](message, title);
    } else {
      t[level](message);
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * 调用酒馆原生 `callGenericPopup` 弹窗（不可用或异常时返回 `undefined` 以便调用方降级）
 * @param {string | HTMLElement} content
 * @param {'text' | 'confirm' | 'input' | number} [popupType='text']
 * @param {string} [inputValue='']
 * @param {Record<string, any>} [options={}]
 * @returns {Promise<any>}
 */
export async function callHostPopup(content, popupType = 'text', inputValue = '', options = {}) {
  try {
    const hostWin = getHostWindow();
    const st =
      (typeof SillyTavern !== 'undefined' && SillyTavern) ||
      /** @type {any} */ (hostWin)?.SillyTavern ||
      /** @type {any} */ (globalThis).SillyTavern;
    const ctx = typeof st?.getContext === 'function' ? st.getContext() : null;
    const popupFn =
      ctx?.callGenericPopup ||
      /** @type {any} */ (hostWin)?.callGenericPopup ||
      (typeof callGenericPopup === 'function' ? callGenericPopup : null) ||
      /** @type {any} */ (globalThis).callGenericPopup;
    if (typeof popupFn !== 'function') return undefined;

    const popupEnum =
      ctx?.POPUP_TYPE ||
      /** @type {any} */ (hostWin)?.POPUP_TYPE ||
      /** @type {any} */ (globalThis).POPUP_TYPE ||
      {};
    let resolvedType = popupType;
    if (typeof popupType === 'string') {
      const upper = popupType.toUpperCase();
      resolvedType = popupEnum[upper] ?? (upper === 'CONFIRM' ? 2 : upper === 'INPUT' ? 3 : 1);
    }
    return await popupFn(content, resolvedType, inputValue, options);
  } catch (err) {
    console.warn('[WuWa V2] callGenericPopup 调用异常:', err);
    return undefined;
  }
}

/**
 * 读取酒馆全局变量表 (`{ type: 'global' }`)
 * @returns {Promise<Record<string, any>>}
 */
export async function getGlobalVars() {
  try {
    const fn = resolveTavernFn('getVariables');
    if (fn) return (await fn({ type: 'global' })) || {};
  } catch {
    // ignore
  }
  return {};
}

/**
 * 原子更新酒馆全局变量表 (`{ type: 'global' }`)
 * @param {(vars: Record<string, any>) => Record<string, any>} updater
 * @returns {Promise<any>}
 */
export async function updateGlobalVars(updater) {
  try {
    const fn = resolveTavernFn('updateVariablesWith');
    if (fn) return await fn(updater, { type: 'global' });
    if (typeof updater === 'function') {
      const replaceFn = resolveTavernFn('replaceVariables');
      if (replaceFn) {
        const cur = await getGlobalVars();
        const next = updater(cur) || cur;
        return await replaceFn(next, { type: 'global' });
      }
    }
  } catch {
    // ignore
  }
  return null;
}

/**
 * 读取酒馆当前聊天变量表 (`{ type: 'chat' }`)
 * @returns {Promise<Record<string, any>>}
 */
export async function getChatVars() {
  try {
    const fn = resolveTavernFn('getVariables');
    if (fn) return (await fn({ type: 'chat' })) || {};
  } catch {
    // ignore
  }
  return {};
}

/**
 * 写入酒馆聊天变量（支持点路径）
 * @param {string} key
 * @param {any} value
 * @returns {Promise<any>}
 */
export async function saveChatVar(key, value) {
  try {
    const updateFn = resolveTavernFn('updateVariablesWith');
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
    const assignFn = resolveTavernFn('insertOrAssignVariables');
    if (assignFn && !String(key).includes('.')) {
      return await assignFn({ [key]: value }, { type: 'chat' });
    }
    const replaceFn = resolveTavernFn('replaceVariables');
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

/**
 * 删除酒馆聊天变量（支持点路径）
 * @param {string} key
 * @returns {Promise<any>}
 */
export async function clearChatVar(key) {
  try {
    const updateFn = resolveTavernFn('updateVariablesWith');
    if (updateFn) {
      return await updateFn(
        (v) => {
          if (v && typeof v === 'object') unsetByPath(v, key);
          return v;
        },
        { type: 'chat' }
      );
    }
    const delFn = resolveTavernFn('deleteVariable');
    if (delFn) return await delFn(key, { type: 'chat' });
    const assignFn = resolveTavernFn('insertOrAssignVariables');
    if (assignFn && !String(key).includes('.')) {
      return await assignFn({ [key]: null }, { type: 'chat' });
    }
  } catch {
    // ignore
  }
  return null;
}

/**
 * 读取指定楼层变量 (`{ type: 'message', message_id }`)
 * @param {number} [messageId=-1]
 * @returns {Promise<Record<string, any> | null>}
 */
export async function getMessageVars(messageId = -1) {
  try {
    const fn = resolveTavernFn('getVariables');
    if (fn) return await fn({ type: 'message', message_id: messageId });
    const allFn = resolveTavernFn('getAllVariables');
    if (allFn) return await allFn();
  } catch {
    // ignore
  }
  return null;
}

/**
 * 获取当前打开角色卡或群聊的唯一标识（用于异步操作前后防切卡串台校验）
 * @returns {{ charId: string, charName: string, groupId: string }}
 */
export function getCurrentCharIdentity() {
  const hostWin = getHostWindow();
  let charId = '';
  let charName = '';
  let groupId = '';

  try {
    const getIdFn = resolveTavernFn('getCurrentCharacterId');
    const getNameFn = resolveTavernFn('getCurrentCharacterName');
    if (getIdFn) charId = String(getIdFn() ?? '').trim();
    if (getNameFn) charName = String(getNameFn() ?? '').trim();
  } catch {
    // ignore
  }

  try {
    const st =
      (typeof SillyTavern !== 'undefined' && SillyTavern) ||
      /** @type {any} */ (hostWin)?.SillyTavern ||
      /** @type {any} */ (globalThis).SillyTavern ||
      null;
    const ctx = typeof st?.getContext === 'function' ? st.getContext() : null;
    if (ctx) {
      if (!charId && ctx.characterId !== undefined && ctx.characterId !== null) {
        charId = String(ctx.characterId).trim();
      }
      if (!charName && ctx.name2 !== undefined && ctx.name2 !== null) {
        charName = String(ctx.name2).trim();
      }
      if (ctx.groupId !== undefined && ctx.groupId !== null) {
        groupId = String(ctx.groupId).trim();
      }
    }
    if (!groupId && st?.groupId !== undefined && st?.groupId !== null) {
      groupId = String(st.groupId).trim();
    }
    if (!charId && st?.characterId !== undefined && st?.characterId !== null) {
      charId = String(st.characterId).trim();
    }
    if (!charName && st?.name2 !== undefined && st?.name2 !== null) {
      charName = String(st.name2).trim();
    }
  } catch {
    // ignore
  }

  return { charId, charName, groupId };
}

/**
 * 严格比对两个角色卡/群聊标识是否为同一上下文（两侧全空时返回 false 防盲放）
 * @param {{ charId?: string, charName?: string, groupId?: string } | null | undefined} a
 * @param {{ charId?: string, charName?: string, groupId?: string } | null | undefined} b
 * @returns {boolean}
 */
export function isSameCharIdentity(a, b) {
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  const aId = String(a.charId ?? '').trim();
  const bId = String(b.charId ?? '').trim();
  const aName = String(a.charName ?? '').trim();
  const bName = String(b.charName ?? '').trim();
  const aGroup = String(a.groupId ?? '').trim();
  const bGroup = String(b.groupId ?? '').trim();

  if (aId || bId) {
    return Boolean(aId && bId && aId === bId && aGroup === bGroup);
  }
  if (!aName && !bName && !aGroup && !bGroup) return false;
  if (aGroup || bGroup) {
    return Boolean(aGroup && bGroup && aGroup === bGroup && aName === bName);
  }
  return Boolean(aName && bName && aName === bName);
}

/**
 * 跨包串行化世界书写入队列（避免并发 `updateWorldbookWith` / `createOrReplaceWorldbook` 覆写竞态）
 * @template T
 * @param {() => Promise<T> | T} taskFn
 * @returns {Promise<T>}
 */
export function enqueueWorldbookWrite(taskFn) {
  if (typeof taskFn !== 'function') return Promise.resolve(/** @type {any} */ (undefined));
  const bucket = getPersistentBucket('__worldbookWriteQueue', () => ({ chain: Promise.resolve() }));
  const prev =
    bucket.chain && typeof bucket.chain.then === 'function' ? bucket.chain : Promise.resolve();
  const run = prev.then(taskFn, taskFn);
  bucket.chain = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

/**
 * 运行时安全读取玩家名称（绝不输出字面量 `{{user}}`）
 * @returns {string}
 */
export function getUserName(hostWin = getHostWindow(), fallback = '漂泊者') {
  try {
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
  return fallback;
}
