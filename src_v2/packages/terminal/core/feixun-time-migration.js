/**
 * @file feixun-time-migration.js
 * @description 终端启动 / 切换聊天时，静默迁移旧版飞讯记录 (`feixun_logs`) 与归档摘要 (`fx_summaries`) 的 `第N年` 纪年时间
 */

import {
  hasV1EraPrefix,
  migrateFeixunLogsTime,
  migrateFeixunSummariesTime,
} from '../../../shared/migration/feixun-time.js';
import { withStoreLock } from './state.js';
import {
  getFeixunLogs,
  saveFeixunLogs,
  getFxSummaries,
  saveFxSummaries,
} from './storage-config.js';

function hasAnyLegacyTimeInLogs(logsDict) {
  if (!logsDict || typeof logsDict !== 'object') return false;
  for (const list of Object.values(logsDict)) {
    if (!Array.isArray(list)) continue;
    for (const msg of list) {
      if (msg && hasV1EraPrefix(msg.gameTime)) return true;
    }
  }
  return false;
}

function hasAnyLegacyTimeInSummaries(summariesDict) {
  if (!summariesDict || typeof summariesDict !== 'object') return false;
  for (const list of Object.values(summariesDict)) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      if (item && (hasV1EraPrefix(item.startTime) || hasV1EraPrefix(item.endTime))) return true;
    }
  }
  return false;
}

/**
 * 锁外零开销快路径探测；仅命中旧版 `第N年` 时才进入存储锁批量转换并落盘
 */
export async function migrateLegacyFeixunTimesIfNeeded() {
  let needLogs = false;
  let needSummaries = false;
  try {
    needLogs = hasAnyLegacyTimeInLogs(getFeixunLogs());
    needSummaries = hasAnyLegacyTimeInSummaries(getFxSummaries());
  } catch {
    return { migratedLogs: 0, migratedSummaries: 0 };
  }
  if (!needLogs && !needSummaries) {
    return { migratedLogs: 0, migratedSummaries: 0 };
  }

  let migratedLogs = 0;
  let migratedSummaries = 0;
  await withStoreLock(async () => {
    if (needLogs) {
      const res = migrateFeixunLogsTime(getFeixunLogs());
      if (res.changed) {
        await saveFeixunLogs(res.data);
        migratedLogs = res.migratedCount;
      }
    }
    if (needSummaries) {
      const res = migrateFeixunSummariesTime(getFxSummaries());
      if (res.changed) {
        await saveFxSummaries(res.data);
        migratedSummaries = res.migratedCount;
      }
    }
  });

  if (migratedLogs > 0 || migratedSummaries > 0) {
    console.log(
      `[终端] 旧版飞讯纪年已静默迁移至新历 (logs=${migratedLogs}, summaries=${migratedSummaries})`
    );
  }
  return { migratedLogs, migratedSummaries };
}
