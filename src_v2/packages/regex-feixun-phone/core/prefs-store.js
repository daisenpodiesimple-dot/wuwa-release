/**
 * @file prefs-store.js
 * @description 飞讯小手机主题（深/浅色）与默认折叠状态的读取与保存
 *              优先读写飞讯主脚本 __FX_ASSETS__ 全局偏好，回退至父窗口 localStorage 并广播跨楼层同步事件。
 */

import { getHostWindow, readStorageJson, writeStorageJson } from '../../../shared/bridge/host.js';
import {
  FX_EVENT_PHONE_PREFS_CHANGED,
  FX_PHONE_PREFS_LS_KEY,
  getFeixunAssets,
} from '../../../shared/contracts/feixun-assets.js';

/**
 * 归一化偏好对象
 * @param {any} raw
 * @returns {{ theme: 'dark' | 'light', defaultCollapsed: boolean }}
 */
export function normalizePhonePrefs(raw) {
  return {
    theme: raw && raw.theme === 'light' ? 'light' : 'dark',
    defaultCollapsed: Boolean(raw && raw.defaultCollapsed),
  };
}

/**
 * 读取小手机偏好
 * @returns {{ theme: 'dark' | 'light', defaultCollapsed: boolean }}
 */
export function readPhonePrefs() {
  const assets = getFeixunAssets();
  if (assets && typeof assets.getPhonePrefs === 'function') {
    try {
      return normalizePhonePrefs(assets.getPhonePrefs());
    } catch {
      // 忽略异常回退 localStorage
    }
  }
  const stored = readStorageJson(FX_PHONE_PREFS_LS_KEY, null);
  return normalizePhonePrefs(stored);
}

/**
 * 保存小手机偏好并同步通知同页其他楼层的小手机实例
 * @param {Partial<{ theme: 'dark' | 'light', defaultCollapsed: boolean }>} patch
 * @returns {Promise<{ theme: 'dark' | 'light', defaultCollapsed: boolean }>}
 */
export async function savePhonePrefs(patch) {
  const next = normalizePhonePrefs({ ...readPhonePrefs(), ...(patch || {}) });
  try {
    const assets = getFeixunAssets();
    if (assets && typeof assets.setPhonePrefs === 'function') {
      await assets.setPhonePrefs(next);
      return next;
    }
  } catch {
    // 忽略异常回退 localStorage
  }

  writeStorageJson(FX_PHONE_PREFS_LS_KEY, next);
  try {
    const hostWin = getHostWindow();
    hostWin.dispatchEvent(new CustomEvent(FX_EVENT_PHONE_PREFS_CHANGED, { detail: next }));
  } catch {
    // 忽略沙盒事件派发异常
  }
  return next;
}
