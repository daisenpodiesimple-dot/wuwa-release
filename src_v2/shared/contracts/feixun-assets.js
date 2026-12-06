/**
 * @file feixun-assets.js
 * @description 跨模块契约：飞讯主脚本 (Provider) ↔ 飞讯记录小手机正则 (Consumer)
 *
 * 插座键名：window.parent.__FX_ASSETS__
 * 父窗口联动事件：
 *   - 'fx-phone-prefs-changed' (detail: { theme, defaultCollapsed })
 *   - 'fx-assets-ready'
 * 警告：修改本契约任何方法名、事件名或返回结构前，必须同时核对 `feixun` 与 `regex-feixun-phone` 两个包！
 */

import { ALLOWED_GLOBAL_KEYS } from './registry.js';
import { getHostWindow } from '../bridge/host.js';

/** 跨楼层小手机偏好同步事件名 */
export const FX_EVENT_PHONE_PREFS_CHANGED = 'fx-phone-prefs-changed';

/** 飞讯主脚本资源表初始化完成事件名 */
export const FX_EVENT_ASSETS_READY = 'fx-assets-ready';

/** 飞讯小手机向主脚本请求当前会话外观（壁纸/气泡）事件名 */
export const FX_EVENT_APPEARANCE_REQUEST = 'fx-phone-appearance-request';

/** 飞讯主脚本会话外观变更或就绪广播事件名 */
export const FX_EVENT_APPEARANCE_CHANGED = 'fx-phone-appearance-changed';

/** 小手机本地偏好存储键名（严禁更改以兼容老存档） */
export const FX_PHONE_PREFS_LS_KEY = 'fx_phone_card_prefs';

/**
 * @typedef {Object} ResolvedEmojiInfo
 * @property {string} url - 表情包完整图片 URL
 * @property {string} [key] - 标准「组-名称」标识
 */

/**
 * @typedef {Object} FeixunPhonePrefs
 * @property {'dark' | 'light'} theme
 * @property {boolean} defaultCollapsed
 */

/**
 * @typedef {Object} FeixunAssetsContract
 * @property {(characterName: string) => string} [resolveAvatar] - 解析单聊角色头像 URL
 * @property {(groupName: string) => string} [resolveGroupAvatar] - 解析群聊头像 URL
 * @property {() => string} [resolveUserAvatar] - 解析当前聊天存档下用户自定义的本人头像（未设置时返回空串）
 * @property {(rawEmojiName: string) => (ResolvedEmojiInfo | null)} [resolveEmoji] - 解析表情标签图片信息
 * @property {() => string} [getCurrentGameTime] - 获取当前索拉里斯游戏内时间文本
 * @property {() => FeixunPhonePrefs} [getPhonePrefs] - 读取飞讯全局变量中的小手机偏好
 * @property {(prefs: FeixunPhonePrefs) => (void | Promise<void>)} [setPhonePrefs] - 写入小手机偏好至飞讯全局变量
 */

/**
 * 消费端（如飞讯小手机正则）安全读取宿主上的飞讯资源解析接口
 * @returns {FeixunAssetsContract | null}
 */
export function getFeixunAssets() {
  try {
    const hostWin = getHostWindow();
    const assets = hostWin[ALLOWED_GLOBAL_KEYS.FEIXUN_ASSETS];
    return assets && typeof assets === 'object' ? assets : null;
  } catch {
    return null;
  }
}

/**
 * 提供端（飞讯主脚本）向宿主注册飞讯资源解析接口
 * @param {FeixunAssetsContract} implementation
 */
export function registerFeixunAssets(implementation) {
  const hostWin = getHostWindow();
  hostWin[ALLOWED_GLOBAL_KEYS.FEIXUN_ASSETS] = Object.freeze({
    ready: true,
    resolveAvatar: (name) => String(implementation?.resolveAvatar?.(name) || ''),
    resolveGroupAvatar: (name) => String(implementation?.resolveGroupAvatar?.(name) || ''),
    resolveUserAvatar: () => String(implementation?.resolveUserAvatar?.() || ''),
    resolveEmoji: (rawName) => implementation?.resolveEmoji?.(rawName) || null,
    getDefaultAvatar: () => String(implementation?.getDefaultAvatar?.() || ''),
    getCurrentGameTime: () => String(implementation?.getCurrentGameTime?.() || ''),
    getPhonePrefs: () => implementation?.getPhonePrefs?.() || { theme: 'dark', defaultCollapsed: false },
    setPhonePrefs: (prefs) => implementation?.setPhonePrefs?.(prefs),
  });
  try {
    hostWin.dispatchEvent(new hostWin.CustomEvent(FX_EVENT_ASSETS_READY));
  } catch {
    // ignore cross-realm event dispatch error in headless VM
  }
}
