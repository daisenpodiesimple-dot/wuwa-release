/**
 * @file jump-summary-bridge.js
 * @description 跨版本剧情跳转与世界书梗概 (🎬️) 临时蓝灯联动桥接器及 WUWA_WB_CTRL 契约发布
 */

import { ALLOWED_GLOBAL_KEYS } from '../../../shared/contracts/registry.js';
import { dispatchHostEvent, getCurrentDepth, getHostWin } from './host-env.js';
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
import {
  EXCLUDED_MAINLINE_VERSIONS,
  normalizeJumpPayload,
  selectTempJumpEntries,
} from './wuwa-meta.js';
import { applyStrategyChanges } from './worldbook-ops.js';

export const TEMP_SUMMARIES_CHANGED_EVENT = 'wuwa:wb-temp-summaries-changed';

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

function getContractTargets() {
  const raw = [typeof globalThis !== 'undefined' ? globalThis : null, typeof window !== 'undefined' ? window : null, getHostWin()];
  return [...new Set(raw.filter(Boolean))];
}

function notifyTempSummariesChanged() {
  const snapshot = getTempJumpSummaryState();
  dispatchHostEvent(TEMP_SUMMARIES_CHANGED_EVENT, snapshot);
  return snapshot;
}

async function runActivateTempJumpSummaries(payload, opts = {}) {
  const { versions: targetVersions, parts: targetParts, exactStories: targetExactStories } = normalizeJumpPayload(payload);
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
  const downgradeByBook = {};

  for (const oldUid of prevUids) {
    if (nextUidSet.has(oldUid) || runtimeState.manualBlueUids.includes(oldUid)) continue;
    const item = entryByUid.get(oldUid);
    if (item && (item.strategy?.type || 'selective') === 'constant') {
      if (!downgradeByBook[item.bookName]) downgradeByBook[item.bookName] = [];
      downgradeByBook[item.bookName].push({
        uid: item.uid,
        strategy: { ...(item.strategy || {}), type: 'selective' },
      });
    }
  }

  const upgradeByBook = {};
  for (const item of matchedItems) {
    if ((item.strategy?.type || 'selective') === 'constant') continue;
    if (!upgradeByBook[item.bookName]) upgradeByBook[item.bookName] = [];
    upgradeByBook[item.bookName].push({
      uid: item.uid,
      strategy: { ...(item.strategy || {}), type: 'constant' },
    });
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

  for (const bookName of Object.keys(downgradeByBook)) {
    await applyStrategyChanges(bookName, downgradeByBook[bookName], true);
  }
  for (const bookName of Object.keys(upgradeByBook)) {
    await applyStrategyChanges(bookName, upgradeByBook[bookName], true);
  }

  await saveTempJumpBlue();

  if (prevUids.length > 0 || matchedItems.length > 0) {
    const postScan = await scanAndPairEntries();
    if (postScan.success) setCurrentData(postScan);
    await uiHooks.refreshFloatingWindowContent();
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
      if (!opsByBook[item.bookName]) opsByBook[item.bookName] = [];
      opsByBook[item.bookName].push({
        uid: item.uid,
        strategy: { ...(item.strategy || {}), type: 'selective' },
      });
      restoredCount++;
    }
  }

  runtimeState.tempJumpBlue = createEmptyTempJumpBlue();

  for (const bookName of Object.keys(opsByBook)) {
    await applyStrategyChanges(bookName, opsByBook[bookName], true);
  }

  await saveTempJumpBlue();

  const postScan = await scanAndPairEntries();
  if (postScan.success) setCurrentData(postScan);
  await uiHooks.refreshFloatingWindowContent();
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
  const api = Object.freeze({ activateTempJumpSummaries, clearTempJumpSummaries, getTempJumpSummaryState });
  publishedApiRef = api;
  const key = ALLOWED_GLOBAL_KEYS.WUWA_WB_CTRL;
  for (const target of getContractTargets()) {
    try {
      target[key] = api;
    } catch {
      // ignore cross-origin
    }
  }
  return api;
}

export function unpublishWuwaWbCtrl() {
  const key = ALLOWED_GLOBAL_KEYS.WUWA_WB_CTRL;
  for (const target of getContractTargets()) {
    try {
      if (!publishedApiRef || target[key] === publishedApiRef) {
        delete target[key];
      }
    } catch {
      try {
        if (!publishedApiRef || target[key] === publishedApiRef) {
          target[key] = undefined;
        }
      } catch {
        // ignore
      }
    }
  }
  publishedApiRef = null;
}
