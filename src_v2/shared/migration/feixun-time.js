/**
 * @file feixun-time.js
 * @description 飞讯聊天记录 (`feixun_logs`) 与记忆归档 (`fx_summaries`) 旧版 `第N年` 纪年纯函数迁移模块
 */

import { convertV1TimeToV2 } from './v1-to-v2.js';

function cloneJsonSafe(val) {
  if (val === null || val === undefined || typeof val !== 'object') return val;
  if (Array.isArray(val)) return val.map((item) => cloneJsonSafe(item));
  const out = {};
  for (const key of Object.keys(val)) {
    out[key] = cloneJsonSafe(val[key]);
  }
  return out;
}

/**
 * 判断时间字符串是否为 V1 `第N年` 前缀格式
 * @param {any} rawTime
 * @returns {boolean}
 */
export function hasV1EraPrefix(rawTime) {
  return typeof rawTime === 'string' && /^第\d+年/.test(rawTime.trim());
}

/**
 * 批量将飞讯聊天记录 (`feixun_logs`) 中的旧版 `第N年` `gameTime` 转为 `新历(623+N)年`
 * 无命中时零拷贝原样返回
 * @param {Record<string, Array<Record<string, any>>>} logsDict
 */
export function migrateFeixunLogsTime(logsDict) {
  if (!logsDict || typeof logsDict !== 'object' || Array.isArray(logsDict)) {
    return { changed: false, migratedCount: 0, data: logsDict };
  }
  let hasLegacy = false;
  for (const list of Object.values(logsDict)) {
    if (!Array.isArray(list)) continue;
    for (const msg of list) {
      if (msg && hasV1EraPrefix(msg.gameTime)) {
        hasLegacy = true;
        break;
      }
    }
    if (hasLegacy) break;
  }
  if (!hasLegacy) {
    return { changed: false, migratedCount: 0, data: logsDict };
  }

  let migratedCount = 0;
  const next = {};
  for (const [charKey, list] of Object.entries(logsDict)) {
    if (!Array.isArray(list)) {
      next[charKey] = cloneJsonSafe(list);
      continue;
    }
    next[charKey] = list.map((msg) => {
      if (!msg || typeof msg !== 'object') return msg;
      if (!hasV1EraPrefix(msg.gameTime)) return cloneJsonSafe(msg);
      migratedCount++;
      return {
        ...cloneJsonSafe(msg),
        gameTime: convertV1TimeToV2(msg.gameTime),
      };
    });
  }
  return { changed: migratedCount > 0, migratedCount, data: next };
}

/**
 * 批量将飞讯记忆归档 (`fx_summaries`) 中的旧版 `第N年` `startTime`/`endTime` 转为 `新历(623+N)年`
 * 无命中时零拷贝原样返回
 * @param {Record<string, Array<Record<string, any>>>} summariesDict
 */
export function migrateFeixunSummariesTime(summariesDict) {
  if (!summariesDict || typeof summariesDict !== 'object' || Array.isArray(summariesDict)) {
    return { changed: false, migratedCount: 0, data: summariesDict };
  }
  let hasLegacy = false;
  for (const list of Object.values(summariesDict)) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      if (item && (hasV1EraPrefix(item.startTime) || hasV1EraPrefix(item.endTime))) {
        hasLegacy = true;
        break;
      }
    }
    if (hasLegacy) break;
  }
  if (!hasLegacy) {
    return { changed: false, migratedCount: 0, data: summariesDict };
  }

  let migratedCount = 0;
  const next = {};
  for (const [charKey, list] of Object.entries(summariesDict)) {
    if (!Array.isArray(list)) {
      next[charKey] = cloneJsonSafe(list);
      continue;
    }
    next[charKey] = list.map((item) => {
      if (!item || typeof item !== 'object') return item;
      const startLegacy = hasV1EraPrefix(item.startTime);
      const endLegacy = hasV1EraPrefix(item.endTime);
      if (!startLegacy && !endLegacy) return cloneJsonSafe(item);
      migratedCount++;
      const copy = cloneJsonSafe(item);
      if (startLegacy) copy.startTime = convertV1TimeToV2(copy.startTime);
      if (endLegacy) copy.endTime = convertV1TimeToV2(copy.endTime);
      return copy;
    });
  }
  return { changed: migratedCount > 0, migratedCount, data: next };
}
