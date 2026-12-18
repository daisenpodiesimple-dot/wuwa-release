/**
 * @file jump-summary-bridge.js
 * @description 跨版本剧情跳转与世界书梗概 (🎬️) 临时蓝灯联动桥接器及 WUWA_WB_CTRL 契约发布
 */

import { ALLOWED_GLOBAL_KEYS } from '../../../shared/contracts/registry.js';
import {
  publishGlobalContract,
  unpublishGlobalContract,
} from '../../../shared/bridge/host.js';
import { WUWA_EVENTS } from '../../../shared/contracts/events.js';
import { dispatchHostEvent, getCurrentDepth } from './host-env.js';
import {
  SWITCHER_STATE,
  createEmptyTempJumpBlue,
  currentData,
  runtimeState,
  saveAutoBlueUids,
  saveTempJumpBlue,
  setCurrentData,
  uiHooks,
} from './state.js';
import {
  extractSummaryVersion,
  isAutoBlueKeywordHit,
  matchSimpTradMode,
  scanAndPairEntries,
} from './entry-scanner.js';
import { EXCLUDED_MAINLINE_VERSIONS } from './entry-meta.js';
import { normalizeJumpPayload, selectTempJumpEntries } from './jump-selector.js';
import { applyStrategyChanges } from './worldbook-ops.js';

export const TEMP_SUMMARIES_CHANGED_EVENT = WUWA_EVENTS.WB_TEMP_SUMMARIES_CHANGED;

let tempJumpOpChain = Promise.resolve();
let publishedApiRef = null;

function enqueueTempJumpOp(taskFn) {
  const next = tempJumpOpChain.then(taskFn, taskFn);
  tempJumpOpChain = next.catch(() => {});
  return next;
}

export function normalizeVersionList(versions) {
  if (!Array.isArray(versions)) return [];
  const out = [];
  const seen = new Set();
  for (const raw of versions) {
    const clean = String(raw ?? '')
      .replace(/^v/i, '')
      .trim();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out;
}

export function getTempJumpSummaryState() {
  const cur = runtimeState.tempJumpBlue || createEmptyTempJumpBlue();
  const uids = Array.isArray(cur.uids) ? [...cur.uids] : [];
  return {
    active: uids.length > 0,
    uids,
    names: Array.isArray(cur.names) ? [...cur.names] : [],
    versions: Array.isArray(cur.versions) ? [...cur.versions] : [],
    armedAtDepth: Number(cur.armedAtDepth) || 0,
    expireAtDepth: Number(cur.expireAtDepth) || 0,
    sourceLabel: String(cur.sourceLabel || ''),
  };
}

function notifyTempSummariesChanged() {
  const snapshot = getTempJumpSummaryState();
  dispatchHostEvent(TEMP_SUMMARIES_CHANGED_EVENT, snapshot);
  return snapshot;
}

async function runActivateTempJumpSummaries(payload, opts = {}) {
  const { versions: targetVersions, parts: targetParts, exactStories: targetExactStories } =
    normalizeJumpPayload(payload);
  const roundsRaw = Number(opts?.ttlRounds);
  const ttlRounds = Number.isFinite(roundsRaw) && roundsRaw >= 1 ? Math.floor(roundsRaw) : 1;
  const sourceLabel = typeof opts?.sourceLabel === 'string' ? opts.sourceLabel.trim() : '';
  const armedAtDepth = Math.max(0, Number(getCurrentDepth()) || 0);
  const expireAtDepth = armedAtDepth + ttlRounds * 2;

  const scanRes = await scanAndPairEntries();
  if (
    !scanRes.success &&
    (!currentData.summaries || currentData.summaries.length === 0) &&
    (!currentData.stories || currentData.stories.length === 0)
  ) {
    return {
      ok: false,
      activatedCount: 0,
      activatedNames: [],
      versions: [],
      skippedReason: scanRes.message || 'worldbook-unavailable',
    };
  }
  if (scanRes.success) setCurrentData(scanRes);
  const allSummaries = scanRes.success ? scanRes.summaries : currentData.summaries || [];
  const allStories = scanRes.success ? scanRes.stories : currentData.stories || [];

  const prevUids = [...(runtimeState.tempJumpBlue?.uids || [])];
  const mode = SWITCHER_STATE.simpTradMode;
  const { matchedItems, partVersions } = selectTempJumpEntries({
    allSummaries,
    allStories,
    targetVersions,
    targetParts,
    exactStories: targetExactStories,
    mode,
    manualBlueUids: runtimeState.manualBlueUids,
    matchSimpTradMode,
    isKeywordHit: isAutoBlueKeywordHit,
  });

  const nextUidSet = new Set(matchedItems.map((i) => i.uid));
  const entryByUid = new Map([...allSummaries, ...allStories].map((entry) => [entry.uid, entry]));
  const mergedOpsByBook = {};

  const pushMergedOp = (item, nextType) => {
    const nextStrategy = { ...(item.strategy || {}), type: nextType };
    item.strategy = nextStrategy;
    if (!mergedOpsByBook[item.bookName]) mergedOpsByBook[item.bookName] = [];
    mergedOpsByBook[item.bookName].push({ uid: item.uid, strategy: nextStrategy });
  };

  for (const oldUid of prevUids) {
    if (nextUidSet.has(oldUid) || runtimeState.manualBlueUids.includes(oldUid)) continue;
    const item = entryByUid.get(oldUid);
    if (item && (item.strategy?.type || 'selective') === 'constant') {
      pushMergedOp(item, 'selective');
    }
  }

  for (const item of matchedItems) {
    if ((item.strategy?.type || 'selective') === 'constant') continue;
    pushMergedOp(item, 'constant');
  }

  const targetVerSet = new Set(targetVersions);
  const matchedVerSet = new Set(
    matchedItems
      .map((i) => i.metaVer || extractSummaryVersion(i.name))
      .filter((v) => v && (targetExactStories.length > 0 || !EXCLUDED_MAINLINE_VERSIONS.has(v)))
  );
  const matchedVersions = [
    ...targetVersions.filter((v) => matchedVerSet.has(v)),
    ...partVersions.filter((v) => !targetVerSet.has(v) && matchedVerSet.has(v)),
  ];

  runtimeState.tempJumpBlue =
    matchedItems.length > 0
      ? {
          uids: matchedItems.map((i) => i.uid),
          names: matchedItems.map((i) => i.name),
          versions: matchedVersions,
          armedAtDepth,
          expireAtDepth,
          sourceLabel,
        }
      : createEmptyTempJumpBlue();

  if (runtimeState.autoBlueUids.length > 0 && nextUidSet.size > 0) {
    const filteredAuto = runtimeState.autoBlueUids.filter((u) => !nextUidSet.has(u));
    if (filteredAuto.length !== runtimeState.autoBlueUids.length) {
      runtimeState.autoBlueUids = filteredAuto;
      await saveAutoBlueUids();
    }
  }

  for (const bookName of Object.keys(mergedOpsByBook)) {
    await applyStrategyChanges(bookName, mergedOpsByBook[bookName], true, { skipUiRefresh: true });
  }

  await saveTempJumpBlue();

  if (prevUids.length > 0 || matchedItems.length > 0) {
    setCurrentData({
      pairs: currentData.pairs,
      stories: allStories,
      summaries: allSummaries,
    });
    await uiHooks.refreshFloatingWindowContent(currentData);
    uiHooks.refreshUIIfOpen();
    notifyTempSummariesChanged();
  }

  if (matchedItems.length === 0) {
    return {
      ok: true,
      activatedCount: 0,
      activatedNames: [],
      versions: [],
      armedAtDepth: 0,
      expireAtDepth: 0,
      sourceLabel: '',
      skippedReason:
        targetVersions.length === 0 && targetParts.length === 0 && targetExactStories.length === 0
          ? 'empty-versions'
          : 'no-matching-summaries',
    };
  }

  return {
    ok: true,
    activatedCount: matchedItems.length,
    activatedNames: matchedItems.map((i) => i.name),
    versions: matchedVersions,
    armedAtDepth,
    expireAtDepth,
    sourceLabel,
  };
}

export async function activateTempJumpSummaries(payload, opts = {}) {
  return await enqueueTempJumpOp(() => runActivateTempJumpSummaries(payload, opts));
}

async function runClearTempJumpSummaries() {
  const prevUids = [...(runtimeState.tempJumpBlue?.uids || [])];
  if (prevUids.length === 0) {
    runtimeState.tempJumpBlue = createEmptyTempJumpBlue();
    return { ok: true, restoredCount: 0 };
  }

  const scanRes = await scanAndPairEntries();
  if (scanRes.success) setCurrentData(scanRes);
  const allSummaries = scanRes.success ? scanRes.summaries : currentData.summaries || [];
  const allStories = scanRes.success ? scanRes.stories : currentData.stories || [];
  const entryByUid = new Map([...allSummaries, ...allStories].map((entry) => [entry.uid, entry]));

  const opsByBook = {};
  let restoredCount = 0;

  for (const uid of prevUids) {
    if (runtimeState.manualBlueUids.includes(uid)) continue;
    const item = entryByUid.get(uid);
    if (item && (item.strategy?.type || 'selective') === 'constant') {
      const nextStrategy = { ...(item.strategy || {}), type: 'selective' };
      item.strategy = nextStrategy;
      if (!opsByBook[item.bookName]) opsByBook[item.bookName] = [];
      opsByBook[item.bookName].push({ uid: item.uid, strategy: nextStrategy });
      restoredCount++;
    }
  }

  runtimeState.tempJumpBlue = createEmptyTempJumpBlue();

  for (const bookName of Object.keys(opsByBook)) {
    await applyStrategyChanges(bookName, opsByBook[bookName], true, { skipUiRefresh: true });
  }

  await saveTempJumpBlue();

  setCurrentData({
    pairs: currentData.pairs,
    stories: allStories,
    summaries: allSummaries,
  });
  await uiHooks.refreshFloatingWindowContent(currentData);
  uiHooks.refreshUIIfOpen();
  notifyTempSummariesChanged();

  return { ok: true, restoredCount };
}

export async function clearTempJumpSummaries() {
  return await enqueueTempJumpOp(() => runClearTempJumpSummaries());
}

export async function checkTempJumpBlueExpiry() {
  const cur = runtimeState.tempJumpBlue;
  if (!cur || !Array.isArray(cur.uids) || cur.uids.length === 0) return false;
  const currentDepth = getCurrentDepth();
  const expireAt = Number(cur.expireAtDepth) || 0;
  if (currentDepth < expireAt) return false;

  console.log(
    `[WuWa TempJump] ⏰ 临时梗概蓝灯已达回收楼层 (depth=${currentDepth} >= expireAtDepth=${expireAt})，自动恢复绿灯`
  );
  await clearTempJumpSummaries();
  return true;
}

export function publishWuwaWbCtrl() {
  const api = Object.freeze({
    activateTempJumpSummaries,
    clearTempJumpSummaries,
    getTempJumpSummaryState,
    getState: () => ({ autoMode: Boolean(SWITCHER_STATE.autoMode), floatVisible: Boolean(SWITCHER_STATE.floatVisible) }),
  });
  publishedApiRef = api;
  publishGlobalContract(ALLOWED_GLOBAL_KEYS.WUWA_WB_CTRL, api);
  return api;
}

export function unpublishWuwaWbCtrl() {
  if (publishedApiRef) {
    unpublishGlobalContract(ALLOWED_GLOBAL_KEYS.WUWA_WB_CTRL, publishedApiRef);
  } else {
    unpublishGlobalContract(ALLOWED_GLOBAL_KEYS.WUWA_WB_CTRL);
  }
  publishedApiRef = null;
}
