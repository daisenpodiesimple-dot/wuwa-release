/**
 * @file common.js
 * @description 跨模块通用纯函数工具集（深拷贝、点路径读写、防抖、智能布尔、版本号与 UID 校验）
 */

const UNSAFE_PATH_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * 纯函数 JSON 安全深拷贝（零外部依赖，兼容 Node 单测与跨域沙盒）
 * @template T
 * @param {T} val
 * @returns {T}
 */
export function cloneJsonSafe(val) {
  if (val === null || val === undefined || typeof val !== 'object') return val;
  if (Array.isArray(val)) return /** @type {T} */ (val.map((item) => cloneJsonSafe(item)));
  const out = {};
  for (const key of Object.keys(val)) {
    out[key] = cloneJsonSafe(/** @type {Record<string, any>} */ (val)[key]);
  }
  return /** @type {T} */ (out);
}

/**
 * 按点号路径安全读取对象属性
 * @param {any} obj
 * @param {string | string[]} pathStr
 * @param {any} [defaultVal=undefined]
 * @returns {any}
 */
export function getByPath(obj, pathStr, defaultVal = undefined) {
  if (!obj || typeof obj !== 'object') return defaultVal;
  if (pathStr === undefined || pathStr === null || pathStr === '') return defaultVal;
  const parts = Array.isArray(pathStr) ? pathStr : String(pathStr).split('.');
  let cur = obj;
  for (const rawKey of parts) {
    const k = String(rawKey);
    if (cur == null || typeof cur !== 'object' || !(k in cur)) return defaultVal;
    cur = cur[k];
  }
  return cur === undefined ? defaultVal : cur;
}

/**
 * 按点号路径安全写入对象属性（带原型链键防护）
 * @template T
 * @param {T} obj
 * @param {string | string[]} pathStr
 * @param {any} value
 * @returns {T}
 */
export function setByPath(obj, pathStr, value) {
  if (!obj || typeof obj !== 'object') return obj;
  const parts = Array.isArray(pathStr) ? pathStr : String(pathStr).split('.');
  if (parts.length === 0) return obj;
  /** @type {any} */
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    const k = String(parts[i]);
    if (UNSAFE_PATH_KEYS.has(k)) return obj;
    if (!cur[k] || typeof cur[k] !== 'object') cur[k] = {};
    cur = cur[k];
  }
  const last = String(parts[parts.length - 1]);
  if (!UNSAFE_PATH_KEYS.has(last)) {
    cur[last] = value;
  }
  return obj;
}

/**
 * 按点号路径安全删除对象属性（带原型链键防护）
 * @param {any} obj
 * @param {string | string[]} pathStr
 * @returns {boolean}
 */
export function unsetByPath(obj, pathStr) {
  if (!obj || typeof obj !== 'object') return true;
  const parts = Array.isArray(pathStr) ? pathStr : String(pathStr).split('.');
  if (parts.length === 0) return true;
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    const k = String(parts[i]);
    if (UNSAFE_PATH_KEYS.has(k) || !cur || typeof cur !== 'object' || !(k in cur)) return true;
    cur = cur[k];
  }
  const last = String(parts[parts.length - 1]);
  if (!UNSAFE_PATH_KEYS.has(last) && cur && typeof cur === 'object') {
    delete cur[last];
  }
  return true;
}

/**
 * 创建带 `.cancel()` 的防抖函数
 * @template {(...args: any[]) => any} F
 * @param {F} fn
 * @param {number} [delayMs=200]
 * @returns {F & { cancel: () => void }}
 */
export function debounce(fn, delayMs = 200) {
  /** @type {ReturnType<typeof setTimeout> | null} */
  let timer = null;
  const debounced = /** @type {any} */ (function (...args) {
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      fn.apply(this, args);
    }, delayMs);
  });
  debounced.cancel = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };
  return debounced;
}

/**
 * 智能布尔转换（兼容布尔值、0/1 及 `'true'/'false'/'yes'/'no'/'1'/'0'` 字符串）
 * @param {any} val
 * @param {boolean} [fallback=false]
 * @returns {boolean}
 */
export function toSmartBool(val, fallback = false) {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'number') return val === 1 ? true : val === 0 ? false : fallback;
  if (typeof val === 'string') {
    const lower = val.toLowerCase().trim();
    if (lower === 'true' || lower === 'yes' || lower === '1') return true;
    if (lower === 'false' || lower === 'no' || lower === '0') return false;
  }
  return fallback;
}

/**
 * 规范化版本号字符串（去除首尾空白及前缀 `v`/`V`）
 * @param {any} raw
 * @returns {string}
 */
export function normalizeVersion(raw) {
  return String(raw ?? '').trim().replace(/^v/i, '').trim();
}

/**
 * 校验世界书条目 UID 是否有效（严格放行数值 `0` 与非空字符串，拦截 `null`/`undefined`/`''`/负数）
 * @param {any} uid
 * @returns {boolean}
 */
export function isValidUid(uid) {
  if (typeof uid === 'number') return Number.isFinite(uid) && uid >= 0;
  if (typeof uid === 'string') {
    const trimmed = uid.trim();
    if (!trimmed) return false;
    const n = Number(trimmed);
    return Number.isFinite(n) ? n >= 0 : true;
  }
  return false;
}
