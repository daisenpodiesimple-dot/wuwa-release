/**
 * @file plot-entry.js
 * @description 状态栏全链路「漂泊行迹」入口状态摘要与统一事件派发封装
 */

import {
  BUILTIN_COMPANIONS,
  getCompanionStatusList,
  getCompletedSideQuestsMap,
  getCurrentSideQuest,
} from '../../../shared/contracts/companion.js';
import { WUWA_EVENTS } from '../../../shared/contracts/events.js';
import { ALLOWED_GLOBAL_KEYS } from '../../../shared/contracts/registry.js';
import { getHostWindow } from '../../../shared/bridge/host.js';
import { toast } from './state-settings.js';

const VALID_VIEWS = new Set(['current', 'atlas', 'companions', 'region']);
const SHARED_KEY = ALLOWED_GLOBAL_KEYS.WUWA_SHARED || 'WuWaShared';

function toBoolFlag(val) {
  if (val === true || val === 1) return true;
  if (typeof val === 'string') {
    const low = val.trim().toLowerCase();
    return low === 'true' || low === '1' || low === 'yes';
  }
  return false;
}

function getSharedNamespace() {
  const hostWin = getHostWindow();
  const candidates = [hostWin, typeof globalThis !== 'undefined' ? globalThis : null];
  for (const win of candidates) {
    try {
      const shared = win?.[SHARED_KEY];
      if (shared && typeof shared === 'object') return shared;
    } catch {
      // ignore cross-realm read
    }
  }
  return null;
}

/**
 * 解析当前生效的支线列表（优先复用 WuWaShared.COMPANION_MAP，回退 shared/contracts/companion.js）
 * @returns {Array<Record<string, any>>}
 */
export function resolveCompanionCatalog() {
  const shared = getSharedNamespace();
  if (Array.isArray(shared?.COMPANION_MAP) && shared.COMPANION_MAP.length > 0) {
    return shared.COMPANION_MAP;
  }
  return BUILTIN_COMPANIONS;
}

/**
 * 从 MVU 状态解析当前主线版本号（供版本标签与支线解锁统计使用）
 * @param {Record<string, any> | null | undefined} sd
 * @returns {string}
 */
export function resolveCurrentMainVersion(sd) {
  const data = sd && typeof sd === 'object' ? sd : {};
  const plot = data.剧情 && typeof data.剧情 === 'object' ? data.剧情 : {};
  const st = data._storyState && typeof data._storyState === 'object' ? data._storyState : {};

  const candidates = [
    st.activeCompanion?.returnMain?._anchorVer,
    st._anchorVer,
  ];
  for (const raw of candidates) {
    const clean = String(raw || '').trim().replace(/^v/i, '');
    if (clean) return clean;
  }

  const shared = getSharedNamespace();
  const storyMap = Array.isArray(shared?.STORY_MAP) ? shared.STORY_MAP : [];
  const majorIdx = parseInt(st.majorVerIdx, 10);
  if (Number.isInteger(majorIdx) && majorIdx >= 0 && storyMap[majorIdx]?.version) {
    return String(storyMap[majorIdx].version).trim().replace(/^v/i, '');
  }

  const dispMatch = String(plot.剧情显示 || '').match(/v?(\d+\.\d+)/i);
  return dispMatch ? dispMatch[1] : '';
}

/**
 * 汇总状态栏各入口所需的「漂泊行迹」版本、支线统计与角标提醒状态
 * @param {Record<string, any> | null | undefined} sd
 */
export function getPlotTrailEntrySummary(sd) {
  const data = sd && typeof sd === 'object' ? sd : {};
  const plot = data.剧情 && typeof data.剧情 === 'object' ? data.剧情 : {};
  const st = data._storyState && typeof data._storyState === 'object' ? data._storyState : {};

  const version = resolveCurrentMainVersion(data);
  const activeCompanionChar = String(getCurrentSideQuest(data) || st.activeCompanion?.character || '').trim();
  const isPostScript = !activeCompanionChar && (toBoolFlag(plot.是否为后日谈) || toBoolFlag(st.isPostScript));
  const pendingAiAdvance = toBoolFlag(data.指令?.推进剧情);

  const completedMap = getCompletedSideQuestsMap(data);
  const companionCatalog = resolveCompanionCatalog();
  const statusList = getCompanionStatusList(version, companionCatalog, completedMap, { isPostScript });
  const totalCount = statusList.length;
  const completedCount = statusList.filter((item) => item.completed).length;
  const unlockedPendingCount = statusList.filter(
    (item) => !item.completed && (item.isNewThisVersion || item.unlocked)
  ).length;
  const newlyUnlockedCount = statusList.filter((item) => item.isNewThisVersion).length;

  let phaseLabel = '主线探索';
  if (activeCompanionChar) {
    phaseLabel = activeCompanionChar.startsWith('支线')
      ? activeCompanionChar
      : `支线 · ${activeCompanionChar}`;
  } else if (isPostScript) {
    phaseLabel = version ? `v${version} · 后日谈` : '后日谈';
  } else if (version) {
    phaseLabel = `v${version} · 主线`;
  }

  const companionStatLabel =
    unlockedPendingCount > 0
      ? `已完成支线 ${completedCount}/${totalCount} · 待体验 ${unlockedPendingCount}`
      : `已完成支线 ${completedCount}/${totalCount}`;

  const showDockDot = Boolean((isPostScript && unlockedPendingCount > 0) || pendingAiAdvance);

  return {
    version,
    isPostScript,
    activeCompanionChar,
    pendingAiAdvance,
    phaseLabel,
    completedCount,
    totalCount,
    unlockedPendingCount,
    newlyUnlockedCount,
    companionStatLabel,
    showDockDot,
  };
}

function tryDispatchPlotOpenOnTarget(targetWin, view) {
  if (!targetWin || typeof targetWin.dispatchEvent !== 'function') return false;
  const EvCtor = targetWin.CustomEvent || (typeof CustomEvent === 'function' ? CustomEvent : null);
  if (!EvCtor) return false;
  try {
    const ev = new EvCtor(WUWA_EVENTS.PLOT_OPEN, { cancelable: true, detail: { view } });
    const notCanceled = targetWin.dispatchEvent(ev);
    return !notCanceled || Boolean(ev.defaultPrevented);
  } catch {
    return false;
  }
}

/**
 * 统一派发 `wuwa:plot-open` 唤起漂泊行迹（hostWin 优先，回退当前 window，未消费时优雅降级提示）
 * @param {'current' | 'atlas' | 'companions' | 'region'} [view='current']
 * @returns {boolean} 是否成功被漂泊行迹脚本消费处理
 */
export function dispatchOpenPlotTrail(view = 'current') {
  const cleanView = typeof view === 'string' && VALID_VIEWS.has(view.trim()) ? view.trim() : 'current';
  const hostWin = getHostWindow();
  if (tryDispatchPlotOpenOnTarget(hostWin, cleanView)) return true;

  const curWin = typeof window !== 'undefined' ? window : null;
  if (curWin && curWin !== hostWin && tryDispatchPlotOpenOnTarget(curWin, cleanView)) return true;

  toast('漂泊行迹脚本未就绪', 'warning');
  return false;
}
