/**
 * @file host.js
 * @description 酒馆宿主环境桥接（Host Window / Storage / Lifecycle Guard / TavernHelper API）
 */

import {
  ALLOWED_GLOBAL_KEYS,
  ALLOWED_GLOBAL_KEY_SET,
  RESERVED_RUNTIME_BUCKETS,
} from '../contracts/registry.js';

const MOUNT_QUEUE_SYM = Symbol.for('wuwa.v2.runtimeMountQueues');
const PERSISTENT_BUCKETS_KEY = '__persistentBuckets__';
const RESERVED_BUCKET_SET = new Set(RESERVED_RUNTIME_BUCKETS);

/**
 * 安全获取酒馆顶层同源宿主窗口（兼容多层嵌套 iframe；仅在同源父窗口链中停留在拥有 SillyTavern 或 TavernHelper 的最顶层窗口）
 * @returns {Window & typeof globalThis}
 */
export function getHostWindow() {
  if (typeof window === 'undefined') return globalThis;
  let cur = window;
  let topAccessible = window;
  let tavernHost = (cur.SillyTavern || cur.TavernHelper) ? cur : null;
  try {
    while (cur.parent && cur.parent !== cur && cur.parent.document) {
      cur = cur.parent;
      topAccessible = cur;
      if (cur.SillyTavern || cur.TavernHelper) {
        tavernHost = cur;
      }
    }
  } catch {
    // 若运行于严格跨域沙盒则安全停止于最近可达同源宿主
  }
  return tavernHost || topAccessible;
}

function getStorageSafe() {
  try {
    const hostWin = getHostWindow();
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

/**
 * 安全读取字符串配置（优先宿主 localStorage，回退当前窗口）
 * @param {string} key
 * @param {string} [fallback='']
 * @returns {string}
 */
export function readStorageString(key, fallback = '') {
  try {
    const store = getStorageSafe();
    const raw = store?.getItem(key);
    return raw === null || raw === undefined ? fallback : String(raw);
  } catch {
    return fallback;
  }
}

/**
 * 安全写入字符串配置（传入 `null` / `undefined` / `''` 时移除键）
 * @param {string} key
 * @param {string | null | undefined} value
 * @returns {boolean}
 */
export function writeStorageString(key, value) {
  try {
    const store = getStorageSafe();
    if (!store) return false;
    if (value === null || value === undefined || value === '') {
      store.removeItem(key);
    } else {
      store.setItem(key, String(value));
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * 安全读取 JSON 配置（优先读宿主 localStorage，回退当前窗口）
 * @template T
 * @param {string} key
 * @param {T} fallback
 * @returns {T}
 */
export function readStorageJson(key, fallback) {
  try {
    const raw = readStorageString(key, '');
    if (!raw) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

/**
 * 安全写入 JSON 配置
 * @param {string} key
 * @param {any} value
 * @returns {boolean}
 */
export function writeStorageJson(key, value) {
  try {
    const str = JSON.stringify(value);
    const store = getStorageSafe();
    if (!store) return false;
    store.setItem(key, str);
    return true;
  } catch {
    return false;
  }
}

function getRuntimeHub() {
  const hostWin = getHostWindow();
  const hubKey = ALLOWED_GLOBAL_KEYS.WUWA_V2_RUNTIME;
  if (!hostWin[hubKey] || typeof hostWin[hubKey] !== 'object') {
    hostWin[hubKey] = Object.create(null);
  }
  return hostWin[hubKey];
}

/**
 * 获取跨热重载持久状态桶（保留桶键直挂于运行时注册表兼容旧消费方；其余新桶收纳于受管子容器）
 * @template T
 * @param {string} name
 * @param {() => T} [factory]
 * @returns {T}
 */
export function getPersistentBucket(name, factory) {
  if (!name || typeof name !== 'string') {
    throw new TypeError('[WuWa V2] getPersistentBucket 需要非空字符串桶名');
  }
  const hub = getRuntimeHub();
  const container = RESERVED_BUCKET_SET.has(name)
    ? hub
    : (hub[PERSISTENT_BUCKETS_KEY] && typeof hub[PERSISTENT_BUCKETS_KEY] === 'object'
        ? hub[PERSISTENT_BUCKETS_KEY]
        : (hub[PERSISTENT_BUCKETS_KEY] = Object.create(null)));
  if (!(name in container) || container[name] === undefined) {
    container[name] = typeof factory === 'function' ? factory() : /** @type {any} */ ({});
  }
  return container[name];
}

/**
 * 幂等挂载模块运行时实例（按 packageName 串行排队，若存在旧实例先安全调用其 teardown 卸载防竞态与泄漏）
 * @template T
 * @param {string} packageName
 * @param {T & { teardown?: (reason?: string) => void | Promise<void> }} instance
 * @returns {Promise<T>}
 */
export async function mountSingletonRuntime(packageName, instance) {
  if (!packageName || typeof packageName !== 'string') {
    throw new TypeError('[WuWa V2] mountSingletonRuntime 需要非空字符串 packageName');
  }
  if (RESERVED_BUCKET_SET.has(packageName) || packageName === PERSISTENT_BUCKETS_KEY) {
    throw new Error(`[WuWa V2] 禁止将保留运行时桶名 "${packageName}" 用作实例挂载名`);
  }

  const hub = getRuntimeHub();
  /** @type {Map<string, Promise<void>>} */
  const queues = hub[MOUNT_QUEUE_SYM] || (hub[MOUNT_QUEUE_SYM] = new Map());
  const prevChain = queues.get(packageName) || Promise.resolve();

  const runMount = prevChain
    .catch(() => {})
    .then(async () => {
      const prev = hub[packageName];
      if (prev && typeof prev.teardown === 'function') {
        try {
          await prev.teardown('hmr_or_reload_takeover');
        } catch (err) {
          console.warn(`[WuWa V2] 卸载旧实例 ${packageName} 时出现警告:`, err);
        }
      }
      hub[packageName] = instance;
      return instance;
    });

  const settled = runMount.then(
    () => undefined,
    () => undefined
  );
  queues.set(packageName, settled);
  try {
    return await runMount;
  } finally {
    if (queues.get(packageName) === settled) {
      queues.delete(packageName);
    }
  }
}

function getCrossRealmTargets() {
  const hostWin = getHostWindow();
  const raw = [
    typeof globalThis !== 'undefined' ? globalThis : null,
    typeof window !== 'undefined' ? window : null,
    hostWin,
    typeof top !== 'undefined' ? top : null,
  ];
  const unique = [];
  for (const item of raw) {
    if (item && !unique.includes(item)) {
      unique.push(item);
    }
  }
  return unique;
}

/**
 * 向同源可达全局对象安全发布已登记的全局契约键
 * @param {string} key
 * @param {any} value
 * @returns {number}
 */
export function publishGlobalContract(key, value) {
  if (!ALLOWED_GLOBAL_KEY_SET.has(key)) {
    throw new Error(`[WuWa V2] 拒绝发布未在 registry.js 登记的全局键: "${String(key)}"`);
  }
  let count = 0;
  for (const target of getCrossRealmTargets()) {
    try {
      /** @type {any} */ (target)[key] = value;
      count++;
    } catch {
      // 忽略跨域顶层窗口访问异常
    }
  }
  return count;
}

/**
 * 从同源可达全局对象安全卸载已登记的全局契约键（传 expectedValue 时仅在严格相等时卸载，防误删新实例）
 * @param {string} key
 * @param {any} [expectedValue]
 * @returns {number}
 */
export function unpublishGlobalContract(key, expectedValue) {
  if (!ALLOWED_GLOBAL_KEY_SET.has(key)) {
    throw new Error(`[WuWa V2] 拒绝卸载未在 registry.js 登记的全局键: "${String(key)}"`);
  }
  const hasExpected = arguments.length >= 2;
  let count = 0;
  for (const target of getCrossRealmTargets()) {
    try {
      const box = /** @type {any} */ (target);
      if (hasExpected && box[key] !== expectedValue) continue;
      if (!Object.prototype.hasOwnProperty.call(box, key) && box[key] === undefined) continue;
      try {
        delete box[key];
      } catch {
        box[key] = undefined;
      }
      count++;
    } catch {
      // ignore
    }
  }
  return count;
}

/**
 * 获取当前角色唯一上下文标识（优先读取 SillyTavern.getContext() 与辅助函数，再回退顶层属性）
 * @param {{ includeChatId?: boolean }} [opts]
 * @returns {string}
 */
export function getCurrentTargetKey(opts = {}) {
  const hostWin = getHostWindow();
  const st = hostWin?.SillyTavern || globalThis.SillyTavern || {};
  let ctx = null;
  try {
    ctx = typeof st.getContext === 'function' ? st.getContext() : null;
  } catch {
    ctx = null;
  }

  let groupId = ctx?.groupId ?? '';
  let charId = ctx?.characterId ?? '';
  let charName = ctx?.name2 ?? '';

  try {
    const getIdFn =
      typeof hostWin?.getCurrentCharacterId === 'function'
        ? hostWin.getCurrentCharacterId
        : typeof globalThis.getCurrentCharacterId === 'function'
          ? globalThis.getCurrentCharacterId
          : null;
    if ((charId === '' || charId === null || charId === undefined) && getIdFn) {
      charId = getIdFn();
    }
  } catch {
    // ignore
  }

  try {
    const getNameFn =
      typeof hostWin?.getCurrentCharacterName === 'function'
        ? hostWin.getCurrentCharacterName
        : typeof globalThis.getCurrentCharacterName === 'function'
          ? globalThis.getCurrentCharacterName
          : null;
    if ((charName === '' || charName === null || charName === undefined) && getNameFn) {
      charName = getNameFn();
    }
  } catch {
    // ignore
  }

  if (groupId === '' || groupId === null || groupId === undefined) groupId = st.groupId ?? '';
  if (charId === '' || charId === null || charId === undefined) charId = st.characterId ?? '';
  if (charName === '' || charName === null || charName === undefined) charName = st.name2 ?? '';

  const base = `group:${String(groupId ?? '')}|char:${String(charId ?? '')}|name:${String(charName ?? '')}`;
  if (opts && opts.includeChatId) {
    const chatId = ctx?.chatId ?? st.chatId ?? '';
    return `${base}|chat:${String(chatId ?? '')}`;
  }
  return base;
}
