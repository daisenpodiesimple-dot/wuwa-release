/**
 * @file host-env.js
 * @description 跨 iframe 宿主环境桥接（互斥锁、字符隔离存储、Toast、角色身份与标准宿主事件派发）
 */

import {
  getHostWindow,
  getPersistentBucket,
  readStorageString,
  writeStorageString,
} from '../../../shared/bridge/host.js';
import {
  getCurrentCharIdentity,
  getJQ,
  isSameCharIdentity,
  showHostToast,
} from '../../../shared/bridge/tavern-api.js';
import { dispatchHostEvent, WUWA_EVENTS } from '../../../shared/contracts/events.js';

const LOCK_STALE_MS = 3 * 60 * 1000;

export { getCurrentCharIdentity, getJQ, isSameCharIdentity };

export function getHostWin() {
  return getHostWindow();
}

/**
 * 获取跨实例、跨热重载共享的云端同步全局互斥锁（挂载于宿主 runtime 注册表内）
 * 防止新旧 sync-hub 实例或多次触发并发弹出双窗口 / 并发覆盖世界书
 */
export function getSharedSyncLock() {
  const lock = getPersistentBucket('__syncHubLock', () => ({
    syncing: false,
    syncingAt: 0,
    popupOpen: false,
    popupOpenAt: 0,
    worldbookUpdating: false,
    worldbookUpdatingAt: 0,
    worldbookStatus: 'idle',
    handoffState: null,
  }));

  const now = Date.now();
  if (lock.syncing && lock.syncingAt && now - lock.syncingAt > LOCK_STALE_MS) {
    lock.syncing = false;
  }
  if (lock.popupOpen && lock.popupOpenAt && now - lock.popupOpenAt > LOCK_STALE_MS) {
    lock.popupOpen = false;
  }
  if (lock.worldbookUpdating && lock.worldbookUpdatingAt && now - lock.worldbookUpdatingAt > LOCK_STALE_MS) {
    lock.worldbookUpdating = false;
    lock.worldbookStatus = 'idle';
  }
  return lock;
}

export function readSyncStorage(key) {
  return readStorageString(key, '');
}

export function writeSyncStorage(key, value) {
  writeStorageString(key, value);
}

/**
 * 基于角色卡/群聊身份生成隔离存储键，防止多副本卡或重导旧 PNG 误命中全局缓存
 * @param {string} baseKey
 * @param {{ charId?: string, charName?: string, groupId?: string } | null | undefined} [identity]
 * @param {string} [extraScope='']
 * @returns {string}
 */
export function getCharStorageKey(baseKey, identity = getCurrentCharIdentity(), extraScope = '') {
  if (!baseKey) return '';
  const charId = String(identity?.charId ?? '').trim();
  const charName = String(identity?.charName ?? '').trim();
  const groupId = String(identity?.groupId ?? '').trim();
  const extra = String(extraScope ?? '').trim();
  if (!charId && !charName && !groupId && !extra) return '';
  const scope = [groupId, charId, charName, extra].map((part) => encodeURIComponent(part)).join('|');
  return `${baseKey}::${scope}`;
}

/**
 * 轻量 FNV-1a 53-bit 字符串摘要，用于比对本地正则/脚本树快照是否与上次同步时一致
 * @param {string} text
 * @returns {string}
 */
export function computeFastDigest(text) {
  const str = String(text ?? '');
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c ^ (i & 0xff);
    h2 = Math.imul(h2, 0x01000193);
  }
  return `${(h1 >>> 0).toString(36)}_${(h2 >>> 0).toString(36)}_${str.length}`;
}

export function toast(type, message, title = 'WuWa 云端同步') {
  showHostToast(type, message, title);
}

export function dispatchSyncPrefsChangedEvent(detail) {
  dispatchHostEvent(WUWA_EVENTS.SYNC_PREFS_CHANGED, detail);
}

export function dispatchWorldbookSyncedEvent(detail) {
  dispatchHostEvent(WUWA_EVENTS.WORLDBOOK_SYNCED, detail);
}

export function dispatchWorldbookStatusEvent(detail) {
  dispatchHostEvent(WUWA_EVENTS.WORLDBOOK_SYNC_STATUS, detail);
}
