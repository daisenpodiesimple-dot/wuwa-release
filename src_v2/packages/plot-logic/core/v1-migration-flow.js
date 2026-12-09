/**
 * @file v1-migration-flow.js
 * @description 剧情控制台侧 V1 → V2 旧版变量结构静默自动检测与迁移落盘流程
 */

import {
  migrateV1ToV2,
  needsFullV1Migration,
  needsV1MigrationOrCleanup,
} from '../../../shared/migration/v1-to-v2.js';
import {
  hasLegacyCompanionKeys,
  migrateLegacyCompanionKeys,
} from '../../../shared/contracts/companion.js';
import {
  cloneDeep,
  getHostWin,
  readMvuMessage,
  replaceMvuMessage,
  toast,
} from './host-env.js';
import { calculateStoryLogic } from './story-calculator.js';
import { createCleanCommandBag, restorePreservedAiCommands } from './backup-context.js';
import { syncInjections } from './prompt-injections.js';
import { plotRuntimeState, syncPlotRuntimeFlags } from './manual-actions.js';
import { bumpStoryStateEpoch, emitRuntimeEvent } from './runtime-events.js';

let isMigrating = false;
let lastErrorAt = 0;
const ERROR_COOLDOWN_MS = 60000;

function notifyStatusBarMigrated(statData) {
  try {
    const hostWin = getHostWin();
    if (hostWin && typeof hostWin.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
      hostWin.dispatchEvent(new CustomEvent('wuwa:v1-migrated', { detail: { stat_data: statData } }));
    }
  } catch {
    // ignore
  }
}

function needsArchiveMigration(statData) {
  return needsV1MigrationOrCleanup(statData) || hasLegacyCompanionKeys(statData);
}

/**
 * 检测最新楼层是否为 V1 旧版变量、含 V1 残留旧键或含旧「伴星」键名；命中则静默自动迁移/归一化落盘
 * @param {{ onUiUpdate?: (data: Record<string, any>) => void, isDisposed?: () => boolean }} [hooks]
 * @param {{ trigger?: string }} [options]
 * @returns {Promise<{ migrated: boolean, reason?: string }>}
 */
export async function runV1AutoMigration(hooks = {}, options = {}) {
  if (isMigrating || hooks.isDisposed?.() || plotRuntimeState.isLogicUpdating) {
    return { migrated: false, reason: 'busy' };
  }
  if (options.trigger === 'heartbeat' && Date.now() - lastErrorAt < ERROR_COOLDOWN_MS) {
    return { migrated: false, reason: 'cooldown' };
  }

  let mvuData;
  try {
    mvuData = await readMvuMessage(-1);
  } catch (err) {
    console.warn('[WuWa Migration] 读取最新楼层变量失败:', err);
    return { migrated: false, reason: 'read-error' };
  }

  const statData = mvuData?.stat_data;
  if (!needsArchiveMigration(statData)) {
    return { migrated: false, reason: 'not-v1' };
  }

  isMigrating = true;
  plotRuntimeState.isLogicUpdating = true;
  try {
    if (hooks.isDisposed?.()) {
      return { migrated: false, reason: 'disposed' };
    }

    const freshMvuData = await readMvuMessage(-1);
    if (!freshMvuData?.stat_data || !needsArchiveMigration(freshMvuData.stat_data)) {
      return { migrated: false, reason: 'already-updated' };
    }

    const isFullV1 = needsFullV1Migration(freshMvuData.stat_data);
    const needsV1 = needsV1MigrationOrCleanup(freshMvuData.stat_data);
    const roleCount =
      freshMvuData.stat_data.女性角色 && typeof freshMvuData.stat_data.女性角色 === 'object'
        ? Object.keys(freshMvuData.stat_data.女性角色).length
        : 0;

    let migratedStat = needsV1 ? migrateV1ToV2(freshMvuData.stat_data) : freshMvuData.stat_data;
    migratedStat = migrateLegacyCompanionKeys(migratedStat);
    const preservedCmdBag =
      !isFullV1 && migratedStat?.指令 && typeof migratedStat.指令 === 'object'
        ? cloneDeep(migratedStat.指令)
        : null;
    if (preservedCmdBag) {
      migratedStat = { ...migratedStat, 指令: createCleanCommandBag() };
    }

    const processedStat = calculateStoryLogic(migratedStat);
    if (preservedCmdBag) {
      restorePreservedAiCommands(processedStat, preservedCmdBag);
    }
    freshMvuData.stat_data = processedStat;

    const actionLabel = needsV1 ? 'V1 存档自动迁移' : '支线字段自动迁移';
    await replaceMvuMessage(freshMvuData, -1);
    syncInjections(processedStat);
    syncPlotRuntimeFlags(processedStat, actionLabel);
    bumpStoryStateEpoch();
    hooks.onUiUpdate?.(processedStat);
    emitRuntimeEvent('state-updated', { statData: processedStat, actionLabel });
    notifyStatusBarMigrated(processedStat);

    const logLabel = isFullV1
      ? 'V1 → V2 静默自动迁移完成'
      : needsV1
        ? '已清理 V1 残留旧键'
        : '已完成旧支线字段静默归一化';
    console.log(
      `[WuWa Migration] ${logLabel} (trigger=${options.trigger || 'unknown'}, roles=${roleCount})`
    );
    if (isFullV1) {
      toast('success', '检测到旧版存档，已自动迁移至新版数据结构');
    }
    return { migrated: true };
  } catch (err) {
    lastErrorAt = Date.now();
    console.error('[WuWa Migration] 自动迁移执行异常:', err);
    toast('error', `旧版存档自动迁移失败：${err?.message || err}`);
    return { migrated: false, reason: 'error' };
  } finally {
    plotRuntimeState.isLogicUpdating = false;
    isMigrating = false;
  }
}
