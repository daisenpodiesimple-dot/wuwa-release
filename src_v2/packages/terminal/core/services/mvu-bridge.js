/**
 * @file mvu-bridge.js
 * @description 终端统一 MVU 变量读写通道（域锁串行、Mvu.replaceMvuData、派生剧情逻辑重算与事件广播）
 */

import {
  getMvuApi,
  applyHostStoryLogic,
  replaceMvuDataSafely,
} from '../../../../shared/contracts/mvu-keys.js';
import {
  getHostWin,
  apiGetVariables,
  apiInsertOrAssignVariables,
  resolveApiFn,
} from '../host-env.js';
import { STORE_LOCK_DOMAINS, withDomainLock } from './store-kit.js';

/**
 * 终端写回 MVU 后向宿主窗口派发同步事件，通知状态栏与顶栏即时重绘
 * @param {Record<string, any> | null} statData
 * @param {string} [source='terminal']
 */
export function emitMvuUpdated(statData, source = 'terminal') {
  const hw = getHostWin();
  const EvCtor = hw?.CustomEvent || (typeof CustomEvent === 'function' ? CustomEvent : null);
  if (!hw || typeof hw.dispatchEvent !== 'function' || !EvCtor) return;
  try {
    hw.dispatchEvent(
      new EvCtor('wuwa:mvu-updated', {
        detail: { stat_data: statData || null, source },
      })
    );
  } catch {
    // ignore dispatch failure in restricted test realms
  }
}

/**
 * 读取指定楼层（默认最新楼层 -1）的 MVU 快照；优先走 Mvu.getMvuData，回退 getVariables
 * @param {number} [messageId=-1]
 * @returns {{ mvu: any | null, data: Record<string, any> | null, statData: Record<string, any> | null }}
 */
export function readMvuSnapshot(messageId = -1) {
  try {
    const mvu = getMvuApi();
    if (mvu && typeof mvu.getMvuData === 'function') {
      const data = mvu.getMvuData({ type: 'message', message_id: messageId });
      if (data?.stat_data && typeof data.stat_data === 'object') {
        return { mvu, data, statData: data.stat_data };
      }
    }
  } catch {
    // fallback below
  }
  try {
    const raw = apiGetVariables({ type: 'message', message_id: messageId });
    if (raw?.stat_data && typeof raw.stat_data === 'object') {
      return { mvu: null, data: raw, statData: raw.stat_data };
    }
  } catch {
    // ignore
  }
  return { mvu: null, data: null, statData: null };
}

/**
 * 统一读取 MVU 剧情权重（兼容 V2 `剧情.剧情权重` 与顶层镜像 `剧情权重`）
 * @param {Record<string, any> | null | undefined} [statData]
 * @returns {number}
 */
export function getStoryWeight(statData) {
  const sd =
    statData && typeof statData === 'object'
      ? statData
      : readMvuSnapshot().statData;
  if (!sd || typeof sd !== 'object') return 0;
  const raw = sd['剧情']?.['剧情权重'] ?? sd['剧情权重'];
  const n = Number(raw);
  return Number.isFinite(n) ? n : 0;
}

/**
 * 将修改后的 MVU 数据规范写回指定楼层，依次执行可选派生剧情逻辑、replaceMvuData（失败回退 insertOrAssignVariables）与事件广播
 * @param {any | null} mvu
 * @param {Record<string, any>} mvuData
 * @param {{ messageId?: number, applyStoryLogic?: boolean, emitUpdate?: boolean, source?: string }} [options]
 * @returns {Promise<{ ok: boolean, reason?: string, error?: unknown }>}
 */
async function persistMvuSnapshot(mvu, mvuData, options = {}) {
  const {
    messageId = -1,
    applyStoryLogic = true,
    emitUpdate = true,
    source = 'terminal',
  } = options;

  if (!mvuData?.stat_data || typeof mvuData.stat_data !== 'object') {
    return { ok: false, reason: 'missing_stat_data' };
  }

  if (applyStoryLogic) {
    try {
      mvuData.stat_data = applyHostStoryLogic(mvuData.stat_data) || mvuData.stat_data;
    } catch (err) {
      console.warn('[mvu-bridge] 应用派生剧情逻辑失败（继续写回主数据）:', err);
    }
  }

  let lastErr = null;
  if (mvu && typeof mvu.replaceMvuData === 'function') {
    try {
      await replaceMvuDataSafely(mvu, mvuData, { type: 'message', message_id: messageId });
      if (emitUpdate) emitMvuUpdated(mvuData.stat_data, source);
      return { ok: true };
    } catch (err) {
      lastErr = err;
    }
  }

  const hasInsertFn = Boolean(resolveApiFn('insertOrAssignVariables'));
  if (hasInsertFn) {
    try {
      await apiInsertOrAssignVariables(
        { stat_data: mvuData.stat_data },
        { type: 'message', message_id: messageId }
      );
      if (emitUpdate) emitMvuUpdated(mvuData.stat_data, source);
      return { ok: true };
    } catch (err) {
      lastErr = err;
    }
  }

  return {
    ok: false,
    reason: lastErr ? 'write_failed' : 'no_mvu_writer',
    error: lastErr || undefined,
  };
}

/**
 * 在 `'mvu'` 域锁内原子读取并修改最新楼层 MVU 变量：
 * - 若 `mutatorFn(statData, mvuData)` 返回 `false` 或 `{ commit: false, result? }`，则跳过写入并返回 `{ ok: true, committed: false, skipped: true, ... }`；
 * - 若 `mutatorFn` 抛出异常，锁会正常释放并原样向外拒绝该异常；
 * - 提交时自动运行 `calculateStoryLogic`、`Mvu.replaceMvuData`（失败回退 `insertOrAssignVariables`）并派发 `wuwa:mvu-updated`。
 *
 * @template T
 * @param {(statData: Record<string, any>, mvuData: Record<string, any>) => T | Promise<T>} mutatorFn
 * @param {{ messageId?: number, applyStoryLogic?: boolean, emitUpdate?: boolean, source?: string, lockTimeoutMs?: number }} [options]
 * @returns {Promise<{ ok: boolean, committed: boolean, skipped?: boolean, reason?: string, error?: unknown, statData: Record<string, any> | null, data: Record<string, any> | null, result?: any }>}
 */
export async function mutateMvu(mutatorFn, options = {}) {
  const {
    messageId = -1,
    applyStoryLogic = true,
    emitUpdate = true,
    source = 'terminal',
    lockTimeoutMs = 15000,
  } = options || {};

  if (typeof mutatorFn !== 'function') {
    throw new TypeError('[mvu-bridge] mutateMvu 需要提供回调函数 mutatorFn');
  }

  return withDomainLock(
    STORE_LOCK_DOMAINS.MVU,
    async () => {
      const { mvu, data, statData } = readMvuSnapshot(messageId);
      if (!data || !statData) {
        return {
          ok: false,
          committed: false,
          skipped: false,
          reason: 'missing_stat_data',
          statData: null,
          data: null,
          result: undefined,
        };
      }

      const rawRet = await mutatorFn(statData, data);
      if (rawRet === false) {
        return {
          ok: true,
          committed: false,
          skipped: true,
          statData: data.stat_data,
          data,
          result: false,
        };
      }
      if (
        rawRet &&
        typeof rawRet === 'object' &&
        Object.prototype.hasOwnProperty.call(rawRet, 'commit') &&
        rawRet.commit === false
      ) {
        return {
          ok: true,
          committed: false,
          skipped: true,
          statData: data.stat_data,
          data,
          result: rawRet.result,
        };
      }

      const persisted = await persistMvuSnapshot(mvu, data, {
        messageId,
        applyStoryLogic,
        emitUpdate,
        source,
      });

      return {
        ok: persisted.ok,
        committed: persisted.ok,
        skipped: false,
        reason: persisted.reason,
        error: persisted.error,
        statData: data.stat_data,
        data,
        result: rawRet,
      };
    },
    { timeoutMs: lockTimeoutMs }
  );
}
