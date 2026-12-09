/**
 * @file primitives.js
 * @description MVU V2 变量结构基础类型转换与边界钳制原语
 */

import { clampShellCredits } from '../../../shared/contracts/economy-constants.js';

/**
 * 将任意输入安全钳制为区间整数；遇到非法字符串（如 "较高"）、空值或对象时回落 fallback
 * @param {any} val
 * @param {number} min
 * @param {number} max
 * @param {number} fallback
 * @returns {number}
 */
export function coerceClampedInt(val, min, max, fallback) {
  if (val === '' || val === null || val === undefined) return fallback;
  if (typeof val === 'boolean' || typeof val === 'object') return fallback;
  if (typeof val === 'string' && val.trim() === '') return fallback;
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

/**
 * 将输入预处理为布尔值；保留 null/undefined 以便外层 .nullable()/.optional()/.prefault() 生效
 * @param {any} val
 * @returns {any}
 */
export function coerceSmartBoolean(val) {
  if (val === null || val === undefined) return val;
  if (typeof val === 'boolean') return val;
  if (typeof val === 'number') return val === 1;
  if (typeof val === 'string') {
    const lower = val.toLowerCase().trim();
    return lower === 'true' || lower === 'yes' || lower === '1';
  }
  return false;
}

/**
 * 将输入预处理为可空布尔值；null、空串、未知文本及非法对象统一归为 null
 * @param {any} val
 * @returns {boolean | null}
 */
export function coerceSmartNullableBoolean(val) {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'boolean') return val;
  if (typeof val === 'number') {
    if (val === 1) return true;
    if (val === 0) return false;
    return null;
  }
  if (typeof val === 'string') {
    const lower = val.toLowerCase().trim();
    if (lower === 'true' || lower === 'yes' || lower === '1') return true;
    if (lower === 'false' || lower === 'no' || lower === '0') return false;
    return null;
  }
  return null;
}

/**
 * 基于宿主 Zod 实例构造通用基础 Schema 原语集
 * @param {any} z
 */
export function createSchemaPrimitives(z) {
  const nonNegInt = (fallback = 0) =>
    z.preprocess((val) => clampShellCredits(val, fallback), z.number().min(0));

  const smartBoolean = z.preprocess(coerceSmartBoolean, z.boolean());

  const smartNullableBoolean = z.preprocess(
    coerceSmartNullableBoolean,
    z.boolean().nullable()
  );

  const clampIntSafe = (min, max, fallback) =>
    z.preprocess(
      (val) => coerceClampedInt(val, min, max, fallback),
      z.number().min(min).max(max)
    );

  const createLooseObject =
    typeof z.looseObject === 'function'
      ? z.looseObject.bind(z)
      : (shape) => z.object(shape).passthrough();

  const anyValue = () => (typeof z.any === 'function' ? z.any() : z.object({}));

  return {
    nonNegInt,
    smartBoolean,
    smartNullableBoolean,
    clampIntSafe,
    createLooseObject,
    anyValue,
  };
}
