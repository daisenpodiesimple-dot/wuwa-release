/**
 * @file tavern-api.js
 * @description 酒馆助手正则 / 脚本树 / 世界书 API 与原生确认/日志弹窗封装
 */

import { getHostWindow } from '../../../shared/bridge/host.js';
import { callHostPopup, resolveTavernFn } from '../../../shared/bridge/tavern-api.js';
import { getSharedSyncLock } from './host-env.js';

export function isCharRegexEnabled() {
  try {
    const fn = resolveTavernFn('isCharacterTavernRegexesEnabled');
    if (fn) return Boolean(fn());
  } catch {
    // ignore
  }
  return true;
}

export function readCharRegexes() {
  const fn = resolveTavernFn('getTavernRegexes');
  if (!fn) return null;
  return fn({ type: 'character' });
}

export async function updateCharRegexes(updater) {
  const fn = resolveTavernFn('updateTavernRegexesWith');
  if (!fn) throw new Error('未找到酒馆助手 updateTavernRegexesWith 接口');
  return await fn(updater, { type: 'character' });
}

export function readCharScriptTrees() {
  const fn = resolveTavernFn('getScriptTrees');
  if (!fn) return null;
  return fn({ type: 'character' });
}

export async function updateCharScriptTrees(updater) {
  const fn = resolveTavernFn('updateScriptTreesWith');
  if (!fn) return null;
  return await fn(updater, { type: 'character' });
}

export function getBoundWorldbooksStrict() {
  try {
    const fn = resolveTavernFn('getCharWorldbookNames');
    if (!fn) {
      return { ok: false, primary: null, additional: [], error: 'getCharWorldbookNames unavailable' };
    }
    const res = fn('current');
    if (!res || typeof res !== 'object') {
      return { ok: false, primary: null, additional: [], error: 'invalid bound worldbooks result' };
    }
    return {
      ok: true,
      primary: typeof res.primary === 'string' && res.primary.trim() ? res.primary.trim() : null,
      additional: Array.isArray(res.additional) ? res.additional : [],
    };
  } catch (err) {
    return { ok: false, primary: null, additional: [], error: err?.message || String(err) };
  }
}

export function getBoundWorldbooks() {
  const res = getBoundWorldbooksStrict();
  return { primary: res.primary, additional: res.additional };
}

export function getAllWorldbookNamesStrict() {
  try {
    const fn = resolveTavernFn('getWorldbookNames');
    if (!fn) {
      return { ok: false, names: [], error: 'getWorldbookNames unavailable' };
    }
    const names = fn();
    if (!Array.isArray(names)) {
      return { ok: false, names: [], error: 'invalid worldbook names list' };
    }
    return { ok: true, names };
  } catch (err) {
    return { ok: false, names: [], error: err?.message || String(err) };
  }
}

export function getAllWorldbookNames() {
  return getAllWorldbookNamesStrict().names;
}

export async function readWorldbookEntries(bookName) {
  const fn = resolveTavernFn('getWorldbook');
  if (!fn || !bookName) return null;
  return await fn(bookName);
}

export async function replaceFullWorldbook(bookName, entries) {
  const fn = resolveTavernFn('createOrReplaceWorldbook');
  if (!fn) throw new Error('未找到酒馆助手 createOrReplaceWorldbook 接口');
  return await fn(bookName, entries, { render: 'debounced' });
}

export async function rebindPrimaryWorldbook(primaryName, additional = []) {
  const fn = resolveTavernFn('rebindCharWorldbooks');
  if (!fn) return;
  await fn('current', { primary: primaryName, additional });
}

/**
 * 调用酒馆原生确认弹窗展示 HTML 更新公告（不可用时降级原生 confirm）
 * @param {string} htmlContent
 * @param {string} plainFallbackText
 * @param {{ okText?: string, cancelText?: string }} [btnLabels]
 * @returns {Promise<boolean>}
 */
export async function showSyncConfirmPopup(htmlContent, plainFallbackText, btnLabels = {}) {
  const lock = getSharedSyncLock();
  if (lock.popupOpen) return false;
  lock.popupOpen = true;
  lock.popupOpenAt = Date.now();

  const hostWin = getHostWindow();
  const okButton = btnLabels.okText || '我已备份，立即替换';
  const cancelButton = btnLabels.cancelText || '暂不更新';

  try {
    const result = await callHostPopup(htmlContent, 'confirm', '', {
      okButton,
      cancelButton,
      wide: true,
      large: false,
    });
    if (result !== undefined) {
      return Boolean(result === true || result === 1);
    }

    const confirmFn =
      typeof confirm === 'function'
        ? confirm
        : typeof hostWin?.confirm === 'function'
          ? hostWin.confirm.bind(hostWin)
          : null;
    return confirmFn ? Boolean(confirmFn(plainFallbackText)) : false;
  } finally {
    lock.popupOpen = false;
    lock.popupOpenAt = 0;
  }
}

/**
 * 调用酒馆原生信息弹窗展示更新日志（支持可选「以后不再自动弹出」勾选回调）
 * @param {string} htmlContent
 * @param {string} plainFallbackText
 * @param {{ okText?: string, muteCheckboxId?: string, onMuteChange?: (muted: boolean) => void }} [opts]
 */
export async function showChangelogPopup(htmlContent, plainFallbackText, opts = {}) {
  const lock = getSharedSyncLock();
  if (lock.popupOpen) return false;
  lock.popupOpen = true;
  lock.popupOpenAt = Date.now();

  const hostWin = getHostWindow();
  const hostDoc = hostWin?.document || (typeof document !== 'undefined' ? document : null);
  const okButton = opts.okText || '知道了';
  const muteId = opts.muteCheckboxId || '';
  const onMuteChange = typeof opts.onMuteChange === 'function' ? opts.onMuteChange : null;

  const changeHandler = (ev) => {
    const target = ev?.target;
    if (muteId && target && target.id === muteId && onMuteChange) {
      onMuteChange(Boolean(target.checked));
    }
  };

  if (hostDoc && muteId && onMuteChange) {
    hostDoc.addEventListener('change', changeHandler, true);
  }

  try {
    const result = await callHostPopup(htmlContent, 'text', '', {
      okButton,
      wide: true,
      large: false,
    });
    if (result !== undefined) return true;

    const alertFn =
      typeof alert === 'function'
        ? alert
        : typeof hostWin?.alert === 'function'
          ? hostWin.alert.bind(hostWin)
          : null;
    if (alertFn) {
      alertFn(plainFallbackText);
      return true;
    }
    return false;
  } finally {
    if (hostDoc && muteId && onMuteChange) {
      hostDoc.removeEventListener('change', changeHandler, true);
    }
    lock.popupOpen = false;
    lock.popupOpenAt = 0;
  }
}
