/**
 * @file host-bridge.js
 * @description 跨 iframe 宿主环境与酒馆助手正则 / 世界书 / 脚本树 / 确认弹窗 API 安全封装
 */

import { getHostWindow } from '../../../shared/bridge/host.js';
import { ALLOWED_GLOBAL_KEYS } from '../../../shared/contracts/registry.js';

const LOCK_STALE_MS = 3 * 60 * 1000;

/**
 * 获取跨实例、跨热重载共享的云端同步全局互斥锁（挂载于宿主 runtime 注册表内）
 * 防止新旧 sync-hub 实例或多次触发并发弹出双窗口 / 并发覆盖世界书
 */
export function getSharedSyncLock() {
  const hostWin = getHostWindow();
  const rtKey = ALLOWED_GLOBAL_KEYS.WUWA_V2_RUNTIME;
  let bag = null;
  try {
    if (hostWin) {
      if (!hostWin[rtKey] || typeof hostWin[rtKey] !== 'object') hostWin[rtKey] = {};
      bag = hostWin[rtKey];
    }
  } catch {
    bag = null;
  }
  if (!bag) {
    if (!globalThis[rtKey] || typeof globalThis[rtKey] !== 'object') globalThis[rtKey] = {};
    bag = globalThis[rtKey];
  }
  if (!bag.__syncHubLock || typeof bag.__syncHubLock !== 'object') {
    bag.__syncHubLock = {
      syncing: false,
      syncingAt: 0,
      popupOpen: false,
      popupOpenAt: 0,
      worldbookUpdating: false,
      worldbookUpdatingAt: 0,
      worldbookStatus: 'idle',
      handoffState: null,
    };
  }
  const lock = bag.__syncHubLock;
  const now = Date.now();
  if (lock.syncing && lock.syncingAt && now - lock.syncingAt > LOCK_STALE_MS) lock.syncing = false;
  if (lock.popupOpen && lock.popupOpenAt && now - lock.popupOpenAt > LOCK_STALE_MS) lock.popupOpen = false;
  if (lock.worldbookUpdating && lock.worldbookUpdatingAt && now - lock.worldbookUpdatingAt > LOCK_STALE_MS) {
    lock.worldbookUpdating = false;
    lock.worldbookStatus = 'idle';
  }
  return lock;
}

export function getHostWin() {
  return getHostWindow();
}

export function getJQ() {
  const hostWin = getHostWin();
  if (hostWin && typeof hostWin.$ === 'function') return hostWin.$;
  if (typeof $ === 'function') return $;
  if (typeof globalThis.$ === 'function') return globalThis.$;
  if (typeof window !== 'undefined' && typeof window.$ === 'function') return window.$;
  return null;
}

function getStorage() {
  try {
    const hostWin = getHostWin();
    if (hostWin && hostWin.localStorage) return hostWin.localStorage;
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

export function readSyncStorage(key) {
  try {
    const store = getStorage();
    return store ? store.getItem(key) || '' : '';
  } catch {
    return '';
  }
}

export function writeSyncStorage(key, value) {
  try {
    const store = getStorage();
    if (!store) return;
    if (value === null || value === undefined || value === '') {
      store.removeItem(key);
    } else {
      store.setItem(key, String(value));
    }
  } catch {
    // ignore
  }
}

export function toast(type, message, title = 'WuWa 云端同步') {
  try {
    const t = (typeof toastr !== 'undefined' && toastr) || getHostWin()?.toastr;
    if (t && typeof t[type] === 'function') {
      t[type](message, title);
    }
  } catch {
    // ignore
  }
}

/**
 * 获取当前打开角色卡或群聊的唯一标识（用于异步下载前后的防切卡串台双锁）
 * @returns {{ charId: string, charName: string, groupId: string }}
 */
export function getCurrentCharIdentity() {
  const hostWin = getHostWin();
  let charId = '';
  let charName = '';
  let groupId = '';

  try {
    const getIdFn = typeof getCurrentCharacterId === 'function' ? getCurrentCharacterId : hostWin?.getCurrentCharacterId;
    const getNameFn =
      typeof getCurrentCharacterName === 'function' ? getCurrentCharacterName : hostWin?.getCurrentCharacterName;
    if (typeof getIdFn === 'function') charId = String(getIdFn() ?? '').trim();
    if (typeof getNameFn === 'function') charName = String(getNameFn() ?? '').trim();
  } catch {
    // ignore
  }

  try {
    const st =
      (typeof SillyTavern !== 'undefined' && SillyTavern) ||
      hostWin?.SillyTavern ||
      globalThis?.SillyTavern ||
      null;
    const ctx = typeof st?.getContext === 'function' ? st.getContext() : null;
    if (ctx) {
      if (!charId && ctx.characterId !== undefined && ctx.characterId !== null) charId = String(ctx.characterId).trim();
      if (!charName && ctx.name2 !== undefined && ctx.name2 !== null) charName = String(ctx.name2).trim();
      if (ctx.groupId !== undefined && ctx.groupId !== null) groupId = String(ctx.groupId).trim();
    }
    if (!groupId && st?.groupId !== undefined && st?.groupId !== null) groupId = String(st.groupId).trim();
    if (!charId && st?.characterId !== undefined && st?.characterId !== null) charId = String(st.characterId).trim();
    if (!charName && st?.name2 !== undefined && st?.name2 !== null) charName = String(st.name2).trim();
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

export function isCharRegexEnabled() {
  try {
    const fn =
      typeof isCharacterTavernRegexesEnabled === 'function'
        ? isCharacterTavernRegexesEnabled
        : getHostWin()?.isCharacterTavernRegexesEnabled;
    if (typeof fn === 'function') return Boolean(fn());
  } catch {
    // ignore
  }
  return true;
}

export function readCharRegexes() {
  const fn = typeof getTavernRegexes === 'function' ? getTavernRegexes : getHostWin()?.getTavernRegexes;
  if (typeof fn !== 'function') return null;
  return fn({ type: 'character' });
}

export async function updateCharRegexes(updater) {
  const fn =
    typeof updateTavernRegexesWith === 'function' ? updateTavernRegexesWith : getHostWin()?.updateTavernRegexesWith;
  if (typeof fn !== 'function') throw new Error('未找到酒馆助手 updateTavernRegexesWith 接口');
  return await fn(updater, { type: 'character' });
}

export function readCharScriptTrees() {
  const fn = typeof getScriptTrees === 'function' ? getScriptTrees : getHostWin()?.getScriptTrees;
  if (typeof fn !== 'function') return null;
  return fn({ type: 'character' });
}

export async function updateCharScriptTrees(updater) {
  const fn = typeof updateScriptTreesWith === 'function' ? updateScriptTreesWith : getHostWin()?.updateScriptTreesWith;
  if (typeof fn !== 'function') return null;
  return await fn(updater, { type: 'character' });
}

export function getBoundWorldbooksStrict() {
  try {
    const fn = typeof getCharWorldbookNames === 'function' ? getCharWorldbookNames : getHostWin()?.getCharWorldbookNames;
    if (typeof fn !== 'function') {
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
    const fn = typeof getWorldbookNames === 'function' ? getWorldbookNames : getHostWin()?.getWorldbookNames;
    if (typeof fn !== 'function') {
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
  const fn = typeof getWorldbook === 'function' ? getWorldbook : getHostWin()?.getWorldbook;
  if (typeof fn !== 'function' || !bookName) return null;
  return await fn(bookName);
}

export async function replaceFullWorldbook(bookName, entries) {
  const fn =
    typeof createOrReplaceWorldbook === 'function' ? createOrReplaceWorldbook : getHostWin()?.createOrReplaceWorldbook;
  if (typeof fn !== 'function') throw new Error('未找到酒馆助手 createOrReplaceWorldbook 接口');
  return await fn(bookName, entries, { render: 'debounced' });
}

export async function rebindPrimaryWorldbook(primaryName, additional = []) {
  const fn = typeof rebindCharWorldbooks === 'function' ? rebindCharWorldbooks : getHostWin()?.rebindCharWorldbooks;
  if (typeof fn !== 'function') return;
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

  const hostWin = getHostWin();
  const okButton = btnLabels.okText || '我已备份，立即替换';
  const cancelButton = btnLabels.cancelText || '暂不更新';

  try {
    try {
      const ctx = hostWin?.SillyTavern?.getContext?.();
      const popupFn = ctx?.callGenericPopup || hostWin?.callGenericPopup;
      const confirmType = ctx?.POPUP_TYPE?.CONFIRM ?? hostWin?.POPUP_TYPE?.CONFIRM ?? 2;
      if (typeof popupFn === 'function') {
        const result = await popupFn(htmlContent, confirmType, '', {
          okButton,
          cancelButton,
          wide: true,
          large: false,
        });
        return Boolean(result === true || result === 1);
      }
    } catch (err) {
      console.warn('[WuWa SyncHub] callGenericPopup 调用异常，回退原生 confirm:', err);
    }

    const confirmFn = typeof confirm === 'function' ? confirm : hostWin?.confirm;
    return typeof confirmFn === 'function' ? Boolean(confirmFn(plainFallbackText)) : false;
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
  if (lock.popupOpen) return;
  lock.popupOpen = true;
  lock.popupOpenAt = Date.now();

  const hostWin = getHostWin();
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
    try {
      const ctx = hostWin?.SillyTavern?.getContext?.();
      const popupFn = ctx?.callGenericPopup || hostWin?.callGenericPopup;
      const textType = ctx?.POPUP_TYPE?.TEXT ?? hostWin?.POPUP_TYPE?.TEXT ?? 1;
      if (typeof popupFn === 'function') {
        await popupFn(htmlContent, textType, '', {
          okButton,
          wide: true,
          large: false,
        });
        return;
      }
    } catch (err) {
      console.warn('[WuWa SyncHub] callGenericPopup 展示更新日志异常，回退 alert:', err);
    }

    const alertFn = typeof alert === 'function' ? alert : hostWin?.alert;
    if (typeof alertFn === 'function') alertFn(plainFallbackText);
  } finally {
    if (hostDoc && muteId && onMuteChange) {
      hostDoc.removeEventListener('change', changeHandler, true);
    }
    lock.popupOpen = false;
    lock.popupOpenAt = 0;
  }
}

export function dispatchSyncPrefsChangedEvent(detail) {
  try {
    const hostWin = getHostWin();
    const CustomEv = hostWin?.CustomEvent || (typeof CustomEvent !== 'undefined' ? CustomEvent : null);
    if (hostWin && typeof hostWin.dispatchEvent === 'function' && CustomEv) {
      hostWin.dispatchEvent(new CustomEv('wuwa:sync-prefs-changed', { detail }));
    }
  } catch {
    // ignore
  }
}

export function dispatchWorldbookSyncedEvent(detail) {
  try {
    const hostWin = getHostWin();
    const CustomEv = hostWin?.CustomEvent || (typeof CustomEvent !== 'undefined' ? CustomEvent : null);
    if (hostWin && typeof hostWin.dispatchEvent === 'function' && CustomEv) {
      hostWin.dispatchEvent(new CustomEv('wuwa:worldbook-synced', { detail }));
    }
  } catch {
    // ignore
  }
}

export function dispatchWorldbookStatusEvent(detail) {
  try {
    const hostWin = getHostWin();
    const CustomEv = hostWin?.CustomEvent || (typeof CustomEvent !== 'undefined' ? CustomEvent : null);
    if (hostWin && typeof hostWin.dispatchEvent === 'function' && CustomEv) {
      hostWin.dispatchEvent(new CustomEv('wuwa:worldbook-sync-status', { detail }));
    }
  } catch {
    // ignore
  }
}
