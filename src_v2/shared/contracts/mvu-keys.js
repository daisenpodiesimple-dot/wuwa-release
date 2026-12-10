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
import { WUWA_EVENTS, dispatchHostEvent } from './events.js';
import { getHostWindow, getPersistentBucket } from '../bridge/host.js';
import { resolveTavernFn } from '../bridge/tavern-api.js';
import { cloneJsonSafe } from '../utils/common.js';

/** 物理飞讯楼层变量键（MVU 整份覆写目标楼层时必须按目标楼层实况保留） */
export const FEIXUN_FLOOR_VAR_KEYS = Object.freeze([
  'is_feixun_record',
  'is_consolidated',
  'fx_owner_floor_id',
  'fx_records_map',
  'fx_char',
  'fx_records',
]);

/** 状态栏全局设置存储键（存于 getVariables({ type: 'global' }).statusBarSettings，严禁改名） */
export const STATUS_BAR_GLOBAL_SETTINGS_KEY = 'statusBarSettings';

/** 主角自设档案存储键（存于 getVariables({ type: 'chat' }).主角档案，状态栏与开场白共用，严禁改名） */
export const CHAT_PROTAGONIST_PROFILE_KEY = '主角档案';

function markUserEditFlag(globalKey) {
  const now = Date.now();
  try {
    if (typeof window !== 'undefined') window[globalKey] = now;
  } catch {
    // ignore
  }
  try {
    getHostWindow()[globalKey] = now;
  } catch {
    // ignore
  }
}

/**
 * 标记用户主动修改了 NPC 漂泊者设定（通知剧情逻辑脚本放行本次修改）
 */
export function markUserNpcRoverEdit() {
  markUserEditFlag(ALLOWED_GLOBAL_KEYS.FX_USER_NPC_EDIT);
}

/**
 * 标记用户主动修改了主角身份与额外设定（通知剧情逻辑脚本放行本次修改）
 */
export function markUserIdentityEdit() {
  markUserEditFlag(ALLOWED_GLOBAL_KEYS.FX_USER_IDENTITY_EDIT);
}

/**
 * 标记用户主动切换了角色归属（牵绊 / 同伴，通知剧情逻辑脚本放行本次修改）
 */
export function markUserBondEdit() {
  markUserEditFlag(ALLOWED_GLOBAL_KEYS.FX_USER_BOND_EDIT);
}

const ORACLE_PATCH_TTL_MS = 15000;
let oraclePatchSeq = 0;

function getOraclePatchRoots(explicitHost) {
  const roots = [];
  const pushUnique = (w) => {
    if (w && typeof w === 'object' && !roots.includes(w)) roots.push(w);
  };
  pushUnique(explicitHost);
  try {
    pushUnique(getHostWindow());
  } catch {
    // ignore
  }
  try {
    if (typeof window !== 'undefined') pushUnique(window);
  } catch {
    // ignore
  }
  try {
    if (typeof globalThis !== 'undefined') pushUnique(globalThis);
  } catch {
    // ignore
  }
  return roots;
}

/**
 * 开启故事神谕 MVU 补丁作用域（带 TTL 与令牌计数，防止 parseMessage 期间被 plot-logic 误拦截）
 * @param {any} [host]
 * @param {number} [ttlMs=15000]
 * @returns {{ id: string, host: any }}
 */
export function beginOracleMvuPatch(host, ttlMs = ORACLE_PATCH_TTL_MS) {
  const key = ALLOWED_GLOBAL_KEYS.FX_ORACLE_PATCH_ACTIVE;
  const now = Date.now();
  const expiresAt = now + Math.max(1000, Number(ttlMs) || ORACLE_PATCH_TTL_MS);
  const tokenId = `ora_${now}_${++oraclePatchSeq}`;
  const roots = getOraclePatchRoots(host);
  const primary = roots[0] || null;
  if (primary) {
    const prev = primary[key] && typeof primary[key] === 'object' ? primary[key] : null;
    const activeTokens = prev && Array.isArray(prev.tokens)
      ? prev.tokens.filter((t) => t && Number(t.expiresAt) > now)
      : [];
    activeTokens.push({ id: tokenId, expiresAt });
    const state = { tokens: activeTokens, expiresAt: Math.max(...activeTokens.map((t) => t.expiresAt)) };
    for (const root of roots) {
      try {
        root[key] = state;
      } catch {
        // ignore
      }
    }
  }
  return { id: tokenId, host: primary };
}

/**
 * 结束故事神谕 MVU 补丁作用域（仅移除对应令牌，归零后立即删除全局键）
 * @param {{ id?: string, host?: any } | string | null} token
 * @param {any} [host]
 */
export function endOracleMvuPatch(token, host) {
  const key = ALLOWED_GLOBAL_KEYS.FX_ORACLE_PATCH_ACTIVE;
  const tokenId = typeof token === 'string' ? token : token?.id;
  const roots = getOraclePatchRoots(host || (typeof token === 'object' ? token?.host : null));
  const now = Date.now();
  for (const root of roots) {
    try {
      const cur = root[key];
      if (!cur || typeof cur !== 'object') {
        delete root[key];
        continue;
      }
      const nextTokens = Array.isArray(cur.tokens)
        ? cur.tokens.filter((t) => t && t.id !== tokenId && Number(t.expiresAt) > now)
        : [];
      if (nextTokens.length === 0) {
        delete root[key];
      } else {
        root[key] = {
          tokens: nextTokens,
          expiresAt: Math.max(...nextTokens.map((t) => t.expiresAt)),
        };
      }
    } catch {
      // ignore
    }
  }
}

/**
 * 检查当前是否处于故事神谕经门禁校验后的 MVU 补丁解析作用域内（自动清理过期状态）
 * @param {any} [host]
 * @returns {boolean}
 */
export function isOracleMvuPatchActive(host) {
  const key = ALLOWED_GLOBAL_KEYS.FX_ORACLE_PATCH_ACTIVE;
  const roots = getOraclePatchRoots(host);
  const now = Date.now();
  for (const root of roots) {
    try {
      const cur = root[key];
      if (!cur || typeof cur !== 'object') continue;
      const validTokens = Array.isArray(cur.tokens)
        ? cur.tokens.filter((t) => t && Number(t.expiresAt) > now)
        : [];
      if (validTokens.length > 0) return true;
      if (Number(cur.expiresAt) > now && !Array.isArray(cur.tokens)) return true;
      delete root[key];
    } catch {
      // ignore
    }
  }
  return false;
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
 * 等待宿主 Mvu API 就绪（带超时保护，超时返回 null）
 * @param {number} [timeoutMs=8000]
 * @returns {Promise<any | null>}
 */
export async function waitForMvuApi(timeoutMs = 8000) {
  const immediate = getMvuApi();
  if (immediate) return immediate;

  const hostWin = getHostWindow();
  const waitFn =
    typeof waitGlobalInitialized === 'function'
      ? waitGlobalInitialized
      : typeof hostWin?.waitGlobalInitialized === 'function'
        ? hostWin.waitGlobalInitialized
        : null;
  const deadline = Date.now() + Math.max(0, Number(timeoutMs) || 0);

  if (waitFn) {
    let timer = null;
    try {
      const rem = Math.max(0, deadline - Date.now());
      await Promise.race([
        Promise.resolve(waitFn('Mvu')).catch(() => {}),
        new Promise((resolve) => {
          timer = setTimeout(resolve, rem);
        }),
      ]).finally(() => {
        if (timer !== null) clearTimeout(timer);
      });
      const ready = getMvuApi();
      if (ready) return ready;
    } catch {
      // 回退轮询探测
    }
  }

  while (Date.now() < deadline) {
    const api = getMvuApi();
    if (api) return api;
    await new Promise((resolve) =>
      setTimeout(resolve, Math.min(150, Math.max(10, deadline - Date.now())))
    );
  }
  return getMvuApi();
}

/**
 * 在跨脚本共享的 MVU 领域串行互斥锁内执行异步任务，防止并发读写竞态
 * @template T
 * @param {() => Promise<T> | T} fn
 * @returns {Promise<T>}
 */
export function withMvuDomainLock(fn) {
  if (typeof fn !== 'function') return Promise.resolve(/** @type {any} */ (undefined));
  const bucket = getPersistentBucket('__mvuDomainLock', () => ({ chain: Promise.resolve() }));
  const prev =
    bucket.chain && typeof bucket.chain.then === 'function' ? bucket.chain : Promise.resolve();
  const run = prev.then(
    () => fn(),
    () => fn()
  );
  bucket.chain = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

/**
 * 广播 MVU 数据更新事件（供状态栏 / 终端跨模块实时同步）
 * @param {Record<string, any> | null} statData
 * @param {string} [source='']
 */
export function emitMvuUpdated(statData, source = '') {
  return dispatchHostEvent(WUWA_EVENTS.MVU_UPDATED, {
    stat_data: statData || null,
    source: String(source || ''),
  });
}

async function readTargetMessageFloorVars(messageId = -1) {
  const msgId = messageId !== undefined && messageId !== null ? messageId : -1;
  if (msgId === 0) return null;
  const getChat = resolveTavernFn('getChatMessages');
  if (getChat) {
    try {
      const msgs = await getChat(msgId, { role: 'all', hide_state: 'all', include_swipes: false });
      if (Array.isArray(msgs) && msgs.length > 0) {
        const targetFloor =
          msgId === -1
            ? msgs[msgs.length - 1]
            : msgs.find((m) => m && m.message_id === msgId) ||
              (msgs.length === 1 && msgs[0]?.message_id === undefined ? msgs[0] : null);
        if (targetFloor) {
          if (targetFloor.message_id === 0 || (targetFloor.role && targetFloor.role !== 'user')) {
            return null;
          }
          if (targetFloor.data && typeof targetFloor.data === 'object') {
            return targetFloor.data;
          }
        }
      }
    } catch {
      // ignore and fall back to getVariables below
    }
  }
  const getVars = resolveTavernFn('getVariables');
  if (getVars) {
    try {
      const vars = await getVars({ type: 'message', message_id: msgId });
      if (vars && typeof vars === 'object') return vars;
    } catch {
      // ignore
    }
  }
  return null;
}

/**
 * 若实际目标楼层本身是飞讯记录楼层，将目标楼层现有的飞讯元数据合并到待写回信封中，
 * 绝不覆盖 stat_data / display_data / delta_data，也绝不从前序楼层继承。
 * @param {Record<string, any>} envelope
 * @param {Record<string, any> | null} targetVars
 * @returns {Record<string, any>}
 */
export function mergeFeixunFloorVars(envelope, targetVars) {
  if (!envelope || typeof envelope !== 'object') return envelope;
  const next = { ...envelope };
  for (const key of FEIXUN_FLOOR_VAR_KEYS) {
    delete next[key];
  }
  if (!targetVars || typeof targetVars !== 'object' || !targetVars.is_feixun_record) {
    return next;
  }
  for (const key of FEIXUN_FLOOR_VAR_KEYS) {
    if (Object.prototype.hasOwnProperty.call(targetVars, key) && targetVars[key] !== undefined) {
      next[key] = cloneJsonSafe(targetVars[key]);
    }
  }
  return next;
}

/**
 * 安全调用 Mvu.replaceMvuData：写入 message 作用域前先读取实际目标楼层变量，
 * 保留该楼层已有的飞讯字段，防止覆盖擦除 is_feixun_record 与 fx_records_map。
 * @param {any} mvu
 * @param {Record<string, any>} envelope
 * @param {{ type?: string, message_id?: number }} [opts]
 * @returns {Promise<any>}
 */
export async function replaceMvuDataSafely(mvu, envelope, opts = {}) {
  if (!mvu || typeof mvu.replaceMvuData !== 'function' || !envelope || typeof envelope !== 'object') {
    return false;
  }
  const targetType = opts?.type || 'message';
  const messageId = opts?.message_id !== undefined ? opts.message_id : -1;
  let safeEnvelope = envelope;
  if (targetType === 'message') {
    const targetVars = await readTargetMessageFloorVars(messageId);
    safeEnvelope = mergeFeixunFloorVars(envelope, targetVars);
  }
  return await mvu.replaceMvuData(safeEnvelope, { ...opts, type: targetType, message_id: messageId });
}

/**
 * 统一通过 Mvu.replaceMvuData 写回整份信封（可选持锁、可选写回后派发 `wuwa:mvu-updated`）
 * @param {Record<string, any>} envelope
 * @param {{ messageId?: number, type?: string, emit?: boolean, source?: string, lock?: boolean }} [opts]
 * @returns {Promise<boolean>}
 */
export async function writeMvuData(envelope, opts = {}) {
  const exec = async () => {
    const mvu = getMvuApi();
    if (!mvu || typeof mvu.replaceMvuData !== 'function' || !envelope || typeof envelope !== 'object') {
      return false;
    }
    const targetType = opts.type || 'message';
    const messageId = opts.messageId !== undefined ? opts.messageId : -1;
    try {
      const res = await replaceMvuDataSafely(mvu, envelope, { type: targetType, message_id: messageId });
      if (res === false) return false;
      if (opts.emit) {
        emitMvuUpdated(envelope.stat_data ?? null, opts.source || '');
      }
      return true;
    } catch (err) {
      console.warn('[WuWa V2] writeMvuData 写回异常:', err);
      return false;
    }
  };
  return opts.lock ? withMvuDomainLock(exec) : exec();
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
