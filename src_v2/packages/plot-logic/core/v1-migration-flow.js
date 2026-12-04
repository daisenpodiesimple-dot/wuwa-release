/**
 * @file v1-migration-flow.js
 * @description 剧情控制台侧 V1 → V2 旧版变量结构静默自动检测与迁移落盘流程
 */

import { isV1StatData, migrateV1ToV2 } from '../../../shared/migration/v1-to-v2.js';
import {
  readMvuMessage,
  replaceMvuMessage,
  toast,
} from './host-env.js';
import { calculateStoryLogic } from './story-calculator.js';
import { syncInjections } from './prompt-injections.js';
import { plotRuntimeState } from './manual-actions.js';

let isMigrating = false;

/**
 * 检测最新楼层是否为 V1 旧版变量；若命中则静默自动迁移至 V2 并提示用户
 * @param {{ onUiUpdate?: (data: Record<string, any>) => void, isDisposed?: () => boolean }} [hooks]
 * @param {{ trigger?: string }} [options]
 * @returns {Promise<{ migrated: boolean, reason?: string }>}
 */
export async function runV1AutoMigration(hooks = {}, options = {}) {
  if (isMigrating || hooks.isDisposed?.() || plotRuntimeState.isLogicUpdating) {
    return { migrated: false, reason: 'busy' };
  }

  let mvuData;
  try {
    mvuData = await readMvuMessage(-1);
  } catch (err) {
    console.warn('[WuWa Migration] 读取最新楼层变量失败:', err);
    return { migrated: false, reason: 'read-error' };
  }

  const statData = mvuData?.stat_data;
  if (!isV1StatData(statData)) {
    return { migrated: false, reason: 'not-v1' };
  }

  isMigrating = true;
  plotRuntimeState.isLogicUpdating = true;
  try {
    if (hooks.isDisposed?.()) {
      return { migrated: false, reason: 'disposed' };
    }

    const freshMvuData = await readMvuMessage(-1);
    if (!freshMvuData?.stat_data || !isV1StatData(freshMvuData.stat_data)) {
      return { migrated: false, reason: 'already-updated' };
    }

    const roleCount =
      freshMvuData.stat_data.女性角色 && typeof freshMvuData.stat_data.女性角色 === 'object'
        ? Object.keys(freshMvuData.stat_data.女性角色).length
        : 0;

    const migratedStat = migrateV1ToV2(freshMvuData.stat_data);
    const processedStat = calculateStoryLogic(migratedStat);
    freshMvuData.stat_data = processedStat;

    await replaceMvuMessage(freshMvuData, -1);
    syncInjections(processedStat);
    hooks.onUiUpdate?.(processedStat);

    console.log(
      `[WuWa Migration] V1 → V2 静默自动迁移完成 (trigger=${options.trigger || 'unknown'}, roles=${roleCount})`
    );
    toast('success', '检测到旧版 (V1) 存档，已自动迁移至 V2 变量结构');
    return { migrated: true };
  } catch (err) {
    console.error('[WuWa Migration] 自动迁移执行异常:', err);
    toast('error', `旧版变量自动迁移失败：${err?.message || err}`);
    return { migrated: false, reason: 'error' };
  } finally {
    plotRuntimeState.isLogicUpdating = false;
    isMigrating = false;
  }
}
