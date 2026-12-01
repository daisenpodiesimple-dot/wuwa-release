/**
 * @file story-shared.js
 * @description 跨模块契约：剧情数据库（WuWaShared）与剧情逻辑重算函数（calculateStoryLogic）全局挂载封装
 *
 * 关联模块：
 *   - 提供方：`src_v2/packages/plot-logic`（含 `剧情数据库.js` 与 `剧情逻辑.js`）
 *   - 消费方：`regex-opening`（读取 `WuWaShared.STORY_MAP` 与探测 `calculateStoryLogic`）、
 *            `regex-status-bar`（编辑 MVU 后调用 `calculateStoryLogic` 重算派生字段）
 */

import { ALLOWED_GLOBAL_KEYS } from './registry.js';
import { getHostWindow } from '../bridge/host.js';

/**
 * 统计 STORY_MAP 中的总小节数（用于比较新旧版本丰富度，防止旧缓存覆盖新热更数据）
 * @param {Array<{ version: string, parts: string[] }>} storyMap
 * @returns {number}
 */
export function countStoryParts(storyMap) {
  if (!Array.isArray(storyMap)) return 0;
  let total = 0;
  for (const item of storyMap) {
    if (item && Array.isArray(item.parts)) {
      total += item.parts.length;
    }
  }
  return total;
}

/**
 * 获取跨上下文候选全局对象列表（globalThis / window / parent / top）
 * @returns {Array<Window & typeof globalThis>}
 */
function getGlobalTargets() {
  const raw = [
    typeof globalThis !== 'undefined' ? globalThis : null,
    typeof window !== 'undefined' ? window : null,
    typeof parent !== 'undefined' ? parent : null,
    typeof top !== 'undefined' ? top : null,
    getHostWindow(),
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
 * 将剧情数据库挂载到所有同源可达全局对象的 `WuWaShared` 命名空间
 * @param {{ STORY_MAP: Array<{ version: string, parts: string[] }>, rawStoryText: string, isReady: boolean, source?: string }} sharedData
 * @param {{ force?: boolean }} [options] `force: true` 表示来自当前绑定世界书的权威章节树，强制覆盖
 * @returns {number} 成功挂载的目标数量
 */
export function publishWuWaShared(sharedData, options = {}) {
  const key = ALLOWED_GLOBAL_KEYS.WUWA_SHARED;
  const force = Boolean(options?.force);
  const incomingCount = countStoryParts(sharedData?.STORY_MAP);
  let successCount = 0;

  for (const target of getGlobalTargets()) {
    try {
      if (!force) {
        const existing = target[key];
        const existingCount = countStoryParts(existing?.STORY_MAP);
        if (existing?.source === 'worldbook' || existingCount > incomingCount) {
          successCount++;
          continue;
        }
      }
      target[key] = sharedData;
      successCount++;
    } catch {
      // 忽略跨域沙盒访问异常
    }
  }
  return successCount;
}

/**
 * 从可达全局对象中读取当前生效的 `STORY_MAP`（优先采用世界书动态扫描源）
 * @param {Array<{ version: string, parts: string[] }>} fallbackMap
 * @returns {Array<{ version: string, parts: string[] }>}
 */
export function resolveActiveStoryMap(fallbackMap = []) {
  const key = ALLOWED_GLOBAL_KEYS.WUWA_SHARED;
  let best = Array.isArray(fallbackMap) ? fallbackMap : [];
  let bestCount = countStoryParts(best);

  for (const target of getGlobalTargets()) {
    try {
      const shared = target[key];
      const candidate = shared?.STORY_MAP;
      const count = countStoryParts(candidate);
      if (shared?.source === 'worldbook' && count > 0) {
        return candidate;
      }
      if (count > bestCount) {
        best = candidate;
        bestCount = count;
      }
    } catch {
      // ignore
    }
  }
  return best;
}

/**
 * 将 `calculateStoryLogic` 派生重算函数挂载到所有同源可达全局对象
 * @param {(statData: Record<string, any>) => Record<string, any>} fn
 */
export function publishCalculateStoryLogic(fn) {
  const key = ALLOWED_GLOBAL_KEYS.CALCULATE_STORY_LOGIC;
  for (const target of getGlobalTargets()) {
    try {
      target[key] = fn;
    } catch {
      // ignore
    }
  }
}
