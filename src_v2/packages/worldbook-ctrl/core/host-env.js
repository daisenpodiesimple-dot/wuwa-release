/**
 * @file host-env.js
 * @description 世界书控制宿主环境薄桥接（复用 shared/bridge 与 shared/utils）
 */

import { getHostWindow } from '../../../shared/bridge/host.js';
import {
  getHostDoc, getJQ, resolveTavernFn, showHostToast, getGlobalVars,
  updateGlobalVars, getChatVars, saveChatVar, clearChatVar, getMessageVars, enqueueWorldbookWrite,
} from '../../../shared/bridge/tavern-api.js';
import { getByPath, setByPath, unsetByPath } from '../../../shared/utils/common.js';
import { WUWA_EVENTS, dispatchHostEvent as sharedDispatchHostEvent } from '../../../shared/contracts/events.js';

export const getHostWin = getHostWindow;
export const resolveHelperFn = resolveTavernFn;
export const wbWriteQueue = enqueueWorldbookWrite;
export {
  getHostDoc, getJQ, getGlobalVars, updateGlobalVars, getChatVars,
  saveChatVar, clearChatVar, getMessageVars, getByPath, setByPath, unsetByPath,
};

export const toast = (type, message) => showHostToast(type, message);
export const dispatchHostEvent = (eventName, detail) =>
  sharedDispatchHostEvent(eventName, detail, { allTargets: true });
export const dispatchWorldbookState = (state) =>
  dispatchHostEvent(WUWA_EVENTS.WORLDBOOK_STATE, {
    autoMode: Boolean(state?.autoMode),
    floatVisible: Boolean(state?.floatVisible),
  });

export function confirmDialog(msg) {
  return typeof confirm === 'function' ? confirm(msg) : Boolean(getHostWin()?.confirm?.(msg));
}
export function promptDialog(msg, def = '') {
  return typeof prompt === 'function' ? prompt(msg, def) : (getHostWin()?.prompt?.(msg, def) ?? null);
}
export function alertDialog(msg) {
  if (typeof alert === 'function') alert(msg);
  else getHostWin()?.alert?.(msg);
}

export async function assignGlobalVars(patch) {
  const fn = resolveTavernFn('insertOrAssignVariables');
  return fn ? await fn(patch, { type: 'global' }) : await updateGlobalVars((v) => Object.assign(v, patch));
}

export function getChatMessagesSafe(range = -1) {
  try { return resolveTavernFn('getChatMessages')?.(range) ?? []; } catch { return []; }
}

export function getPrimaryWorldbookName() {
  try { return resolveTavernFn('getCharWorldbookNames')?.('current')?.primary || null; }
  catch (e) { console.warn('无法获取角色世界书:', e); return null; }
}

export async function getWorldbookSafe(bookName) {
  const fn = resolveTavernFn('getWorldbook');
  return fn && bookName ? (await fn(bookName)) || [] : [];
}

export async function updateWorldbookQueued(bookName, updater, options) {
  const fn = resolveTavernFn('updateWorldbookWith');
  if (!fn || !bookName) return;
  return await enqueueWorldbookWrite(() => (options !== undefined ? fn(bookName, updater, options) : fn(bookName, updater)));
}

export const getSillyTavernObj = () => globalThis.SillyTavern || getHostWin()?.SillyTavern || null;

export function getContextSafe() {
  try {
    if (typeof getContext === 'function') return getContext();
    return getSillyTavernObj()?.getContext?.() || getHostWin()?.getContext?.() || null;
  } catch { return null; }
}

export function getSendTextareaValue() {
  const el = getHostDoc()?.querySelector('#send_textarea');
  if (el && typeof el.value === 'string') return el.value;
  const $ = getJQ();
  const val = $ ? $('#send_textarea').val() : '';
  return typeof val === 'string' ? val : '';
}

export function getCurrentDepth() {
  try {
    const n = Number(resolveTavernFn('getLastMessageId')?.());
    if (Number.isFinite(n) && n >= 0) return n;
    const msgs = getChatMessagesSafe(-1);
    if (Array.isArray(msgs) && typeof msgs[0]?.message_id === 'number') return Math.max(0, msgs[0].message_id);
    const ctx = getContextSafe();
    if (ctx && Array.isArray(ctx.chat) && ctx.chat.length > 0) return ctx.chat.length - 1;
  } catch { /* ignore */ }
  return 0;
}
