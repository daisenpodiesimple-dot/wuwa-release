/**
 * @file store-kit.js
 * @description 分域细粒度异步互斥锁、Chat/Global 仓库辅助、`fx_global_config` 原子补丁与运行时可重置注册表
 */

import { ALLOWED_GLOBAL_KEYS } from '../../../../shared/contracts/registry.js';
import {
  getHostWindow,
  readStorageJson,
  writeStorageJson,
} from '../../../../shared/bridge/host.js';
import { apiGetVariables, apiInsertOrAssignVariables } from '../host-env.js';

export { readStorageJson, writeStorageJson };

/** 预定义持久化域锁键名（不同域互不阻塞，同域严格串行） */
export const STORE_LOCK_DOMAINS = Object.freeze({
  FEIXUN_LOGS: 'feixun_logs',
  MVU: 'mvu',
  GLOBAL_CONFIG: 'fx_global_config',
  WALLET: 'wallet',
  MOMENTS: 'moments',
  FORUM: 'forum',
  BOUNTY: 'bounty',
  ORACLE: 'oracle',
  CG: 'cg',
});

/**
 * 获取跨热重载存活的 store-kit 运行时桶（存于 __WUWA_V2_RUNTIME__.terminalStoreKit）
 * @returns {{ domainLocks: Map<string, Promise<void>>, resettables: Map<string, { fn: (reason?: string) => unknown, scope: 'both' | 'chat_changed' | 'teardown' } | ((reason?: string) => unknown)> }}
 */
function getStoreKitBucket() {
  const hw = getHostWindow();
  const rootKey = ALLOWED_GLOBAL_KEYS.WUWA_V2_RUNTIME;
  if (!hw[rootKey]) hw[rootKey] = Object.create(null);
  const hub = hw[rootKey];
  if (!hub.terminalStoreKit) {
    hub.terminalStoreKit = {
      domainLocks: new Map(),
      resettables: new Map(),
    };
  }
  return hub.terminalStoreKit;
}

/**
 * 深拷贝纯 JSON 值（保留无法 JSON 序列化的回退）
 * @template T
 * @param {T} val
 * @returns {T}
 */
function cloneSafe(val) {
  if (val === null || val === undefined || typeof val !== 'object') return val;
  try {
    return JSON.parse(JSON.stringify(val));
  } catch {
    return Array.isArray(val) ? val.slice() : { ...val };
  }
}

/**
 * 分域异步互斥锁：
 * - 不同 domain 完全并发、互不阻塞；
 * - 同一 domain 严格 FIFO 串行；
 * - 若等待超时：默认中止当前等待者并抛出带 `WUWA_LOCK_TIMEOUT` 码的错误，同时保持队列尾指针绑定到前序持有者，
 *   确保在持有者未释放前绝不让后续任务并发闯入临界区；
 * - 若显式传 `onTimeout: 'wait'`，仅打印告警日志并继续安全排队等待。
 *
 * @template T
 * @param {string} domain
 * @param {() => Promise<T> | T} fn
 * @param {{ timeoutMs?: number, warnOnTimeout?: boolean, onTimeout?: 'reject' | 'wait' }} [options]
 * @returns {Promise<T>}
 */
export async function withDomainLock(domain, fn, options = {}) {
  if (typeof fn !== 'function') return undefined;
  const domainKey = String(domain || 'default').trim() || 'default';
  const {
    timeoutMs = 15000,
    warnOnTimeout = true,
    onTimeout = 'reject',
  } = options || {};

  const { domainLocks } = getStoreKitBucket();
  const prev = domainLocks.get(domainKey) || Promise.resolve();
  let release;
  const cur = new Promise((resolve) => {
    release = resolve;
  });
  domainLocks.set(domainKey, cur);

  let timer = null;
  let acquired = false;
  let aborted = false;

  try {
    if (onTimeout === 'wait') {
      if (Number.isFinite(timeoutMs) && timeoutMs > 0 && warnOnTimeout) {
        timer = setTimeout(() => {
          if (!acquired) {
            console.warn(`[store-kit] 域锁 "${domainKey}" 等待已超过 ${timeoutMs}ms，继续安全排队等待`);
          }
        }, timeoutMs);
      }
      await prev.catch(() => {});
      acquired = true;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    } else {
      await new Promise((resolve, reject) => {
        if (Number.isFinite(timeoutMs) && timeoutMs > 0) {
          timer = setTimeout(() => {
            if (acquired) return;
            aborted = true;
            const msg = `[store-kit] 域锁 "${domainKey}" 获取超时 (${timeoutMs}ms)，已中止等待以防并发冲突`;
            if (warnOnTimeout) console.warn(msg);
            const err = new Error(msg);
            err.code = 'WUWA_LOCK_TIMEOUT';
            err.domain = domainKey;
            reject(err);
          }, timeoutMs);
        }
        prev
          .catch(() => {})
          .then(() => {
            if (aborted) return;
            acquired = true;
            if (timer) {
              clearTimeout(timer);
              timer = null;
            }
            resolve();
          });
      });
    }
  } catch (err) {
    // 等待中止时必须等前序持有者真正结束后才释放 cur，绝不提前放行后续排队者
    prev
      .catch(() => {})
      .finally(() => {
        release();
        if (domainLocks.get(domainKey) === cur) domainLocks.delete(domainKey);
      });
    throw err;
  }

  try {
    return await fn();
  } finally {
    release();
    if (domainLocks.get(domainKey) === cur) domainLocks.delete(domainKey);
  }
}

/**
 * 构建指定作用域的变量仓库（Chat / Global），读写统一可选域锁串行化
 * @template T
 * @param {'chat' | 'global'} scope
 * @param {string} key
 * @param {T | (() => T)} defaultValueOrFactory
 * @param {{ domain?: string, clone?: boolean, normalize?: (raw: unknown) => T }} [options]
 */
function createScopedVarRepo(scope, key, defaultValueOrFactory, options = {}) {
  const varKey = String(key || '').trim();
  const domain = options.domain || `${scope}:${varKey}`;
  const shouldClone = options.clone !== false;
  const normalize = typeof options.normalize === 'function' ? options.normalize : null;
  const getDefault = () =>
    typeof defaultValueOrFactory === 'function'
      ? defaultValueOrFactory()
      : cloneSafe(defaultValueOrFactory);

  const read = () => {
    try {
      const raw = apiGetVariables({ type: scope })?.[varKey];
      const base = raw === undefined ? getDefault() : shouldClone ? cloneSafe(raw) : raw;
      return normalize ? normalize(base) : base;
    } catch {
      const fb = getDefault();
      return normalize ? normalize(fb) : fb;
    }
  };

  const write = async (value) => {
    const next = normalize ? normalize(value) : value;
    await apiInsertOrAssignVariables({ [varKey]: next }, { type: scope });
    return next;
  };

  const mutate = async (mutator, lockOptions) =>
    withDomainLock(
      domain,
      async () => {
        const draft = read();
        const res = typeof mutator === 'function' ? await mutator(draft) : draft;
        const next = res === undefined ? draft : res;
        return write(next);
      },
      lockOptions
    );

  return { key: varKey, scope, domain, read, write, mutate };
}

/**
 * 创建 Chat 作用域变量仓库
 * @template T
 * @param {string} key
 * @param {T | (() => T)} defaultValueOrFactory
 * @param {{ domain?: string, clone?: boolean, normalize?: (raw: unknown) => T }} [options]
 */
export function createChatVarRepo(key, defaultValueOrFactory, options) {
  return createScopedVarRepo('chat', key, defaultValueOrFactory, options);
}

/**
 * 创建 Global 作用域变量仓库
 * @template T
 * @param {string} key
 * @param {T | (() => T)} defaultValueOrFactory
 * @param {{ domain?: string, clone?: boolean, normalize?: (raw: unknown) => T }} [options]
 */
export function createGlobalVarRepo(key, defaultValueOrFactory, options) {
  return createScopedVarRepo('global', key, defaultValueOrFactory, options);
}

/**
 * 原子修改 Global 变量 `fx_global_config`（通过域锁串行化防止多子系统写覆盖竞态）
 * @param {(draft: Record<string, any>) => Record<string, any> | void | Promise<Record<string, any> | void>} mutator
 * @param {{ normalize?: (raw: any) => Record<string, any>, lockOptions?: Record<string, any> }} [options]
 * @returns {Promise<Record<string, any>>}
 */
export async function patchGlobalConfig(mutator, options = {}) {
  const normalize = typeof options?.normalize === 'function' ? options.normalize : (x) => x;
  if (typeof mutator !== 'function') {
    const raw = apiGetVariables({ type: 'global' })?.fx_global_config;
    return normalize(cloneSafe(raw && typeof raw === 'object' ? raw : {}));
  }
  return withDomainLock(
    STORE_LOCK_DOMAINS.GLOBAL_CONFIG,
    async () => {
      const raw = apiGetVariables({ type: 'global' })?.fx_global_config;
      const base = cloneSafe(raw && typeof raw === 'object' ? raw : {});
      const draft = normalize(base);
      const res = await mutator(draft);
      const next = normalize(res && typeof res === 'object' ? res : draft);
      await apiInsertOrAssignVariables({ fx_global_config: next }, { type: 'global' });
      return next;
    },
    options?.lockOptions
  );
}

/**
 * 原子更新 `fx_global_config[sliceKey]` 子配置（如 `proactive`、`moments`、`forum`、`bounty`），
 * 绝不影响同时并发保存的其他子配置切片
 * @param {string} sliceKey
 * @param {((curSlice: any, draft: Record<string, any>) => any) | Record<string, any>} updater
 * @param {{ normalize?: (raw: any) => Record<string, any>, lockOptions?: Record<string, any> }} [options]
 * @returns {Promise<Record<string, any>>}
 */
export async function patchGlobalConfigSlice(sliceKey, updater, options = {}) {
  const key = String(sliceKey || '').trim();
  if (!key) {
    throw new Error('[store-kit] patchGlobalConfigSlice 需要有效的 sliceKey');
  }
  return patchGlobalConfig(async (draft) => {
    const prevSlice =
      draft[key] && typeof draft[key] === 'object' && !Array.isArray(draft[key])
        ? cloneSafe(draft[key])
        : draft[key];
    let nextSlice;
    if (typeof updater === 'function') {
      nextSlice = await updater(prevSlice, draft);
    } else if (updater && typeof updater === 'object' && !Array.isArray(updater)) {
      const baseObj = prevSlice && typeof prevSlice === 'object' && !Array.isArray(prevSlice) ? prevSlice : {};
      nextSlice = { ...baseObj, ...cloneSafe(updater) };
    } else {
      nextSlice = updater;
    }
    if (nextSlice === undefined) delete draft[key];
    else draft[key] = nextSlice;
  }, options);
}

const VALID_RESET_SCOPES = new Set(['both', 'chat_changed', 'teardown']);

function normalizeResetScope(opts) {
  const raw = opts && typeof opts === 'object' ? opts.scope : undefined;
  return VALID_RESET_SCOPES.has(raw) ? raw : 'both';
}

function shouldRunResetEntry(scope, reason) {
  if (reason === 'teardown') return true;
  if (reason === 'chat_changed') return scope !== 'teardown';
  return scope !== 'chat_changed';
}

/**
 * 注册模块级状态/定时器/缓存清理回调，供 CHAT_CHANGED 与 teardown 按 scope 分流重置
 * @param {string} name
 * @param {(reason?: string) => unknown} resetFn
 * @param {{ scope?: 'both' | 'chat_changed' | 'teardown' }} [opts]
 * @returns {() => void} 取消注册函数
 */
export function registerRuntimeResettable(name, resetFn, opts = {}) {
  const key = String(name || '').trim();
  if (!key || typeof resetFn !== 'function') return () => {};
  const scope = normalizeResetScope(opts);
  const entry = { fn: resetFn, scope };
  const { resettables } = getStoreKitBucket();
  resettables.set(key, entry);
  return () => {
    if (resettables.get(key) === entry) {
      resettables.delete(key);
    }
  };
}

/**
 * 触发匹配作用域的运行时状态重置回调（按注册逆序执行，单个异常不阻断其余重置）
 * @param {string} [reason='teardown']
 * @returns {{ total: number, skipped: number, failed: Array<{ name: string, error: unknown }> }}
 */
export function runAllRuntimeResets(reason = 'teardown') {
  const activeReason = reason ? String(reason) : 'teardown';
  const { resettables } = getStoreKitBucket();
  const entries = Array.from(resettables.entries()).reverse();
  const failed = [];
  let executed = 0;
  for (const [name, raw] of entries) {
    const fn = typeof raw === 'function' ? raw : raw?.fn;
    const scope = typeof raw === 'function' ? 'both' : normalizeResetScope(raw);
    if (typeof fn !== 'function' || !shouldRunResetEntry(scope, activeReason)) continue;
    executed += 1;
    try {
      const ret = fn(activeReason);
      if (ret && typeof ret.catch === 'function') {
        ret.catch((err) => console.warn(`[store-kit] 异步重置 "${name}" 失败:`, err));
      }
    } catch (err) {
      console.warn(`[store-kit] 重置 "${name}" 异常:`, err);
      failed.push({ name, error: err });
    }
  }
  return { total: executed, skipped: entries.length - executed, failed };
}

/**
 * 获取当前已注册重置项名称列表（主要供诊断与单测使用）
 * @returns {string[]}
 */
export function listRuntimeResettables() {
  return Array.from(getStoreKitBucket().resettables.keys());
}
