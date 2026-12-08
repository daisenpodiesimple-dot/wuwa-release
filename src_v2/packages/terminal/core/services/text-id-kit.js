/**
 * @file text-id-kit.js
 * @description 终端通用基础纯函数：FNV-1a 哈希、整数夹紧、Fisher-Yates 洗牌、前缀唯一 ID、HTML 转义与表情目录拼接
 */

import { escHtml } from '../../../../shared/utils/dom.js';

let monotonicIdSeq = 0;

/**
 * 32 位 FNV-1a 字符串稳定哈希（无符号整数）
 * @param {unknown} input
 * @returns {number}
 */
export function fnv1aHash(input) {
  let h = 2166136261;
  const s = String(input ?? '');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * 32 位 FNV-1a 十六进制摘要（固定 8 位小写十六进制串）
 * @param {unknown} input
 * @returns {string}
 */
export function fnv1aHex(input) {
  return fnv1aHash(input).toString(16).padStart(8, '0');
}

/**
 * 将输入夹紧为闭区间 `[min, max]` 内的整数；非法值返回 `fallback`（缺省为夹紧后的 0）
 * @param {unknown} value
 * @param {number} min
 * @param {number} max
 * @param {number} [fallback]
 * @returns {number}
 */
export function clampInt(value, min, max, fallback) {
  const lo = Math.min(min, max);
  const hi = Math.max(min, max);
  const fb = fallback !== undefined ? fallback : Math.max(lo, Math.min(hi, 0));
  if (
    value === '' ||
    value === null ||
    value === undefined ||
    typeof value === 'boolean'
  ) {
    return fb;
  }
  const num = Number(value);
  if (!Number.isFinite(num)) return fb;
  return Math.max(lo, Math.min(hi, Math.trunc(num)));
}

/**
 * 无偏 Fisher-Yates 洗牌（默认返回新数组，可传 `{ inPlace: true }` 原地打乱）
 * @template T
 * @param {readonly T[]} items
 * @param {{ inPlace?: boolean, rng?: () => number }} [options]
 * @returns {T[]}
 */
export function shuffleArray(items, options = {}) {
  if (!Array.isArray(items)) return [];
  const { inPlace = false, rng = Math.random } = options || {};
  const arr = inPlace ? /** @type {T[]} */ (items) : items.slice();
  const rand = typeof rng === 'function' ? rng : Math.random;
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * 生成带前缀与单调序号的唯一 ID，并可选避开已有 ID 集合
 * @param {string} [prefix='id']
 * @param {{ existingIds?: Set<string> | string[] | null }} [options]
 * @returns {string}
 */
export function createPrefixedId(prefix = 'id', options = {}) {
  const cleanPrefix = String(prefix || 'id').replace(/[^A-Za-z0-9_-]/g, '') || 'id';
  const existing = options?.existingIds;
  const hasConflict = (id) => {
    if (!existing) return false;
    if (typeof existing.has === 'function') return existing.has(id);
    if (Array.isArray(existing)) return existing.includes(id);
    return false;
  };

  let candidate = '';
  do {
    monotonicIdSeq = (monotonicIdSeq + 1) % 1679616;
    const ts = Date.now().toString(36);
    const seq = monotonicIdSeq.toString(36).padStart(4, '0');
    const rnd = Math.random().toString(36).slice(2, 8);
    candidate = `${cleanPrefix}_${ts}_${seq}_${rnd}`;
  } while (hasConflict(candidate));
  return candidate;
}

/**
 * 安全转义 HTML 五大特殊字符（`& < > " '`），复用 shared/utils/dom.js 实体防折叠实现
 * @param {unknown} input
 * @returns {string}
 */
export function escapeHtml(input) {
  return escHtml(input);
}

/**
 * 根据表情包字典构造提示词内可用的 `[表情: 名称]` 清单文本
 * @param {Record<string, unknown> | null | undefined} emojisDict
 * @param {((rawKey: string) => string) | null} [normalizeNameFn]
 * @param {string} [separator='、']
 * @returns {string}
 */
export function buildEmojiPromptLine(emojisDict, normalizeNameFn = null, separator = '、') {
  const dict = emojisDict && typeof emojisDict === 'object' ? emojisDict : {};
  const norm =
    typeof normalizeNameFn === 'function' ? normalizeNameFn : (k) => String(k || '').trim();
  return Object.keys(dict)
    .map((k) => norm(k))
    .filter(Boolean)
    .map((name) => `[表情: ${name}]`)
    .join(separator);
}
