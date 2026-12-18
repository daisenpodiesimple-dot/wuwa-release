/**
 * @file economy-constants.js
 * @description 跨模块共享经济常量与老存档安全兜底解析器（var-schema / regex-opening / regex-status-bar / terminal 共用）
 */

/** 默认初始贝币与老存档静默兜底金额 */
export const DEFAULT_SHELL_CREDITS = 200000;

/** 开局大厅可选初始贝币预设档位 */
export const OPENING_CREDITS_PRESETS = Object.freeze([50000, 200000, 600000, 2000000]);

/** MVU 只读账本 `玩家._贝币账本` 最多保留的终端结算条数（极省 Token） */
export const MAX_MVU_LEDGER_ENTRIES = 5;

/** 飞讯红包单次发送金额上限（私聊与群聊同步为 50,000 贝币） */
export const MAX_REDPACKET_AMOUNT = 50000;

/**
 * 将任意输入钳制为非负整贝币数
 * @param {any} val
 * @param {number} [fallback=DEFAULT_SHELL_CREDITS]
 * @returns {number}
 */
export function clampShellCredits(val, fallback = DEFAULT_SHELL_CREDITS) {
  if (val === null || val === undefined || val === '') return fallback;
  const n = Number(typeof val === 'string' ? val.replace(/[,，\s]/g, '') : val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.round(n));
}

/**
 * 从 stat_data 安全读取玩家当前贝币（老存档缺失字段时静默返回默认值 200000）
 * @param {any} statData
 * @returns {number}
 */
export function resolvePlayerShellCredits(statData) {
  const raw = statData?.['玩家']?.['贝币'];
  if (raw === null || raw === undefined || raw === '') return DEFAULT_SHELL_CREDITS;
  return clampShellCredits(raw, DEFAULT_SHELL_CREDITS);
}

/**
 * 千分位格式化贝币数值（如 50000 -> "50,000"）
 * @param {number} amount
 * @returns {string}
 */
export function formatShellCredits(amount) {
  const n = clampShellCredits(amount, 0);
  return n.toLocaleString('en-US');
}
