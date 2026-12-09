/**
 * @file blue-strategy-sync.js
 * @description 剧情/梗概词条自动蓝灯 (autoBlue) 与手动常驻蓝灯 (manualBlue) 状态机同步
 */

import { toast, updateWorldbookQueued, dispatchHostEvent } from './host-env.js';
import {
  SWITCHER_STATE,
  runtimeState,
  saveAutoBlueUids,
  saveTempJumpBlue,
  isProtectedBlueUid,
  createEmptyTempJumpBlue,
  scheduleUiRefresh,
} from './state.js';
import { matchSimpTradMode, isAutoBlueKeywordHit, extractSummaryVersion } from './entry-scanner.js';
import { getNormalizedStoryMeta, getNormalizedSummaryMeta } from './jump-selector.js';
import { getTempJumpSummaryState, TEMP_SUMMARIES_CHANGED_EVENT } from './jump-summary-bridge.js';
import { applyStrategyChanges } from './worldbook-ops.js';

/**
 * 清理残留自动蓝灯（导入/重置后非手动蓝灯却处于 constant 的剧情/梗概词条降回 selective）
 */
export async function cleanupResidualAutoBlue(localData, roundWb = null) {
  const stories = (localData && localData.stories) || [];
  const summaries = (localData && localData.summaries) || [];
  const allItems = [...stories, ...summaries];
  if (allItems.length === 0) return false;

  const mode = SWITCHER_STATE.simpTradMode;
  const opsByBook = {};
  allItems.forEach((item) => {
    if (isProtectedBlueUid(item.uid)) return;
    const strategy = item.strategy || {};
    if (strategy.type === 'constant') {
      if (!matchSimpTradMode(item.simpTrad, mode)) return;
      const nextStrategy = { ...strategy, type: 'selective' };
      item.strategy = nextStrategy;
      if (!opsByBook[item.bookName]) opsByBook[item.bookName] = [];
      opsByBook[item.bookName].push({ uid: item.uid, strategy: nextStrategy });
    }
  });

  const bookNames = Object.keys(opsByBook);
  for (const bookName of bookNames) {
    if (roundWb) {
      opsByBook[bookName].forEach((op) => roundWb.strategies.set(op.uid, op.strategy));
    } else {
      await applyStrategyChanges(bookName, opsByBook[bookName], true);
    }
  }
  return bookNames.length > 0;
}

/**
 * 自动蓝灯策略同步：剧情优先于梗概，仅保留唯一命中项为 constant（支持写入 roundWb 合并提交）
 */
export async function syncAutoBlueStrategies(localData, displayText, roundWb = null) {
  const stories = (localData && localData.stories) || [];
  const summaries = (localData && localData.summaries) || [];
  if (stories.length === 0 && summaries.length === 0) return false;

  const mode = SWITCHER_STATE.simpTradMode;
  const displayStr = String(displayText || '');
  const isPostScriptDisplay = /后日谈/.test(displayStr);

  const storyHits = stories
    .map((s) => ({ item: s, meta: getNormalizedStoryMeta(s) }))
    .filter(({ item: s, meta }) => {
      if (!s.enabled || !matchSimpTradMode(meta.simpTrad, mode) || isProtectedBlueUid(s.uid)) {
        return false;
      }
      if (!isAutoBlueKeywordHit(s, displayText)) return false;
      if (meta.kind === 'side') {
        if (isPostScriptDisplay) return false;
        if (meta.ver && meta.act) {
          const escapedVer = meta.ver.replace(/\./g, '\\.');
          const exactPartRe = new RegExp(`v${escapedVer}\\s*(?:Part|P)\\s*${meta.act}(?!\\d)`, 'i');
          if (!exactPartRe.test(displayStr)) return false;
        }
      }
      return true;
    })
    .sort((a, b) => {
      const sideRankA = a.meta.kind === 'side' ? 1 : 0;
      const sideRankB = b.meta.kind === 'side' ? 1 : 0;
      if (sideRankA !== sideRankB) return sideRankA - sideRankB;
      return a.item.name.localeCompare(b.item.name, 'zh-CN');
    })
    .map(({ item }) => item);

  const summaryHits = summaries
    .filter((s) => {
      if (!s.enabled) return false;
      const meta = getNormalizedSummaryMeta(s);
      if (meta.kind === 'side-summary') return false;
      return (
        matchSimpTradMode(meta.simpTrad, mode) &&
        !isProtectedBlueUid(s.uid) &&
        isAutoBlueKeywordHit(s, displayText)
      );
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));

  const candidates = [...storyHits, ...summaryHits];
  const keepUid = candidates.length > 0 ? candidates[0].uid : null;

  const opsByBook = {};
  const nextAutoBlueUids = [];
  const allItems = [...stories, ...summaries];

  allItems.forEach((item) => {
    if (isProtectedBlueUid(item.uid)) return;
    const strategy = item.strategy || {};
    const isAutoBlueNow = runtimeState.autoBlueUids.includes(item.uid);
    let nextStrategy = null;

    if (item.uid === keepUid) {
      nextAutoBlueUids.push(item.uid);
      if (strategy.type !== 'constant') {
        nextStrategy = { ...strategy, type: 'constant' };
      }
    } else if (isAutoBlueNow && strategy.type === 'constant') {
      nextStrategy = { ...strategy, type: 'selective' };
    }

    if (!nextStrategy) return;
    item.strategy = nextStrategy;
    if (!opsByBook[item.bookName]) opsByBook[item.bookName] = [];
    opsByBook[item.bookName].push({ uid: item.uid, strategy: nextStrategy });
  });

  const bookNames = Object.keys(opsByBook);
  for (const bookName of bookNames) {
    if (roundWb) {
      opsByBook[bookName].forEach((op) => roundWb.strategies.set(op.uid, op.strategy));
    } else {
      await applyStrategyChanges(bookName, opsByBook[bookName], true);
    }
  }

  const changed =
    bookNames.length > 0 || runtimeState.autoBlueUids.join(',') !== nextAutoBlueUids.join(',');
  runtimeState.autoBlueUids = nextAutoBlueUids;
  if (changed) await saveAutoBlueUids();
  return changed;
}

/**
 * 手动切换条目触发策略（自动绿灯/自动蓝灯 ↔ 手动常驻蓝灯）
 */
export async function toggleStrategy(bookName, uid) {
  try {
    const isManualBlue = runtimeState.manualBlueUids.includes(uid);
    if (!isManualBlue) {
      await updateWorldbookQueued(
        bookName,
        (entries) =>
          entries.map((e) => {
            if (e.uid !== uid) return e;
            const currentType = e.strategy?.type || 'selective';
            if (currentType === 'constant') return e;
            return { ...e, strategy: { ...e.strategy, type: 'constant' } };
          }),
        { render: 'immediate' }
      );
      runtimeState.autoBlueUids = runtimeState.autoBlueUids.filter((x) => x !== uid);
      if (!runtimeState.manualBlueUids.includes(uid)) {
        runtimeState.manualBlueUids.push(uid);
      }
      if (Array.isArray(runtimeState.tempJumpBlue?.uids) && runtimeState.tempJumpBlue.uids.includes(uid)) {
        const nextUids = [];
        const nextNames = [];
        const nextVers = new Set();
        runtimeState.tempJumpBlue.uids.forEach((u, idx) => {
          if (u === uid) return;
          nextUids.push(u);
          const nm = runtimeState.tempJumpBlue.names?.[idx] || '';
          if (nm) {
            nextNames.push(nm);
            const ver = extractSummaryVersion(nm);
            if (ver) nextVers.add(ver);
          }
        });
        runtimeState.tempJumpBlue =
          nextUids.length > 0
            ? {
                ...runtimeState.tempJumpBlue,
                uids: nextUids,
                names: nextNames,
                versions: [...nextVers],
              }
            : createEmptyTempJumpBlue();
        await saveTempJumpBlue();
        dispatchHostEvent(TEMP_SUMMARIES_CHANGED_EVENT, getTempJumpSummaryState());
      }
    } else {
      await updateWorldbookQueued(
        bookName,
        (entries) =>
          entries.map((e) =>
            e.uid !== uid ? e : { ...e, strategy: { ...e.strategy, type: 'selective' } }
          ),
        { render: 'immediate' }
      );
      runtimeState.manualBlueUids = runtimeState.manualBlueUids.filter((x) => x !== uid);
    }

    await saveAutoBlueUids();
    toast('success', '触发策略已切换');
    scheduleUiRefresh(100, { loadPanel: true });
  } catch (e) {
    toast('error', '策略切换失败: ' + e.message);
  }
}
