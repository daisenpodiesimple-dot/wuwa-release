/**
 * @file mvu-keys.js
 * @description 跨模块契约：MVU 变量读写标准入口封装
 *
 * 关联模块：状态栏正则、剧情逻辑、世界书控制、飞讯系统
 * 铁律（见 AGENTS.md §4.4）：
 *   1. 统一通过 Mvu.getMvuData({ type: 'message', message_id: -1 }) 读取最新楼层变量
 *   2. 统一通过 Mvu.replaceMvuData(...) 整份写回，注意保留防重入互斥锁
 */

import { ALLOWED_GLOBAL_KEYS } from './registry.js';
import { getHostWindow } from '../bridge/host.js';

/** 状态栏全局设置存储键（存于 getVariables({ type: 'global' }).statusBarSettings，严禁改名） */
export const STATUS_BAR_GLOBAL_SETTINGS_KEY = 'statusBarSettings';

/** 主角自设档案存储键（存于 getVariables({ type: 'chat' }).主角档案，状态栏与开场白共用，严禁改名） */
export const CHAT_PROTAGONIST_PROFILE_KEY = '主角档案';

/**
 * 标记用户主动修改了 NPC 漂泊者设定（通知剧情逻辑脚本放行本次修改）
 */
export function markUserNpcRoverEdit() {
  const now = Date.now();
  try {
    window[ALLOWED_GLOBAL_KEYS.FX_USER_NPC_EDIT] = now;
  } catch {
    // ignore
  }
  try {
    getHostWindow()[ALLOWED_GLOBAL_KEYS.FX_USER_NPC_EDIT] = now;
  } catch {
    // ignore
  }
}

/**
 * 标记用户主动修改了主角身份与额外设定（通知剧情逻辑脚本放行本次修改）
 */
export function markUserIdentityEdit() {
  const now = Date.now();
  try {
    window[ALLOWED_GLOBAL_KEYS.FX_USER_IDENTITY_EDIT] = now;
  } catch {
    // ignore
  }
  try {
    getHostWindow()[ALLOWED_GLOBAL_KEYS.FX_USER_IDENTITY_EDIT] = now;
  } catch {
    // ignore
  }
}

/**
 * 标记用户主动切换了角色归属（牵绊 / 同伴，通知剧情逻辑脚本放行本次修改）
 */
export function markUserBondEdit() {
  const now = Date.now();
  try {
    window[ALLOWED_GLOBAL_KEYS.FX_USER_BOND_EDIT] = now;
  } catch {
    // ignore
  }
  try {
    getHostWindow()[ALLOWED_GLOBAL_KEYS.FX_USER_BOND_EDIT] = now;
  } catch {
    // ignore
  }
}

/**
 * 调用剧情逻辑脚本暴露的 calculateStoryLogic 派生修正函数（若已加载）
 * @param {Record<string, any>} statData
 * @returns {Record<string, any>}
 */
export function applyHostStoryLogic(statData) {
  const candidates = [
    typeof globalThis !== 'undefined' ? globalThis : null,
    typeof window !== 'undefined' ? window : null,
    getHostWindow(),
  ];
  for (const win of candidates) {
    try {
      if (win && typeof win.calculateStoryLogic === 'function') {
        return win.calculateStoryLogic(statData);
      }
    } catch (err) {
      console.warn('[WuWa V2] calculateStoryLogic 调用异常:', err);
      break;
    }
  }
  return statData;
}

/**
 * 获取宿主窗口上的 Mvu 实例
 * @returns {any | null}
 */
export function getMvuApi() {
  const hostWin = getHostWindow();
  return hostWin.Mvu || globalThis.Mvu || null;
}

/**
 * 安全读取指定楼层（默认最新楼层 -1）的 MVU 数据
 * @param {number} [messageId=-1]
 * @returns {Record<string, any> | null}
 */
export function readLatestMvuData(messageId = -1) {
  const mvu = getMvuApi();
  if (!mvu || typeof mvu.getMvuData !== 'function') return null;
  try {
    return mvu.getMvuData({ type: 'message', message_id: messageId }) || null;
  } catch {
    return null;
  }
}
