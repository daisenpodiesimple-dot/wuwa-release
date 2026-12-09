/**
 * @file master-loop.js
 * @description 事件+低频兜底主调度器（防重入互斥锁、页面可见性守卫、单轮共享 roundCtx 读盘与合并提交）
 */

import {
  getHostDoc,
  getGlobalVars,
  getMessageVars,
  getPrimaryWorldbookName,
  getWorldbookSafe,
  getSendTextareaValue,
} from './host-env.js';
import {
  SWITCHER_STATE,
  currentData,
  setCurrentData,
  runtimeState,
  uiHooks,
  saveAutoBlueUids,
} from './state.js';
import {
  matchSimpTradMode,
  getFullContextVar,
  getStoryDisplayText,
  getStoryActivationState,
  scanAndPairEntries,
} from './entry-scanner.js';
import {
  applyStrategyChanges,
  flushRoundWorldbookPatch,
  cleanupSimpTradEntries,
  cleanupMvuModeEntries,
} from './worldbook-ops.js';
import {
  cleanupResidualAutoBlue,
  syncAutoBlueStrategies,
} from './blue-strategy-sync.js';
import { checkTempJumpBlueExpiry } from './jump-summary-bridge.js';
import { logicScanInput, logicScanFloorZero } from './pro-scan-overrides.js';
import { logicScanContext } from './pro-queue-engine.js';

const MODE_SYNC_INTERVAL_MS = 6000;

let isLoopRunning = false;
let pendingRerun = false;

/**
 * 悬浮窗激活条目脏检查刷新（自动/手动模式共用）
 */
export async function floatScanAndRefresh(data, scanText, displayText, roundCtx = null) {
  if (runtimeState.disposed) return;
  try {
    const actualScan =
      scanText !== undefined ? scanText : await getFullContextVar(roundCtx?.msgVars);
    if (runtimeState.disposed) return;
    const actualDisplay =
      displayText !== undefined ? displayText : await getStoryDisplayText(roundCtx?.msgVars);
    if (runtimeState.disposed) return;
    let targetData = data;

    if (!targetData || !targetData.stories || !targetData.summaries || targetData.stories.length === 0) {
      const scanRes = await scanAndPairEntries(roundCtx?.entries, roundCtx?.globals);
      if (runtimeState.disposed) return;
      if (scanRes.success) {
        setCurrentData(scanRes);
        targetData = currentData;
      } else {
        return;
      }
    }

    const mode = SWITCHER_STATE.simpTradMode;
    const activeStories = targetData.stories.filter(
      (s) =>
        s.enabled &&
        matchSimpTradMode(s.simpTrad, mode) &&
        getStoryActivationState(s, actualScan, actualDisplay).active
    );
    const activeSummaries = targetData.summaries.filter(
      (s) =>
        s.enabled &&
        matchSimpTradMode(s.simpTrad, mode) &&
        getStoryActivationState(s, actualScan, actualDisplay).active
    );

    const currentActiveIds = [
      ...activeStories.map((s) => s.uid),
      ...activeSummaries.map((s) => s.uid),
    ]
      .sort()
      .join(',');

    if (currentActiveIds !== runtimeState.lastActiveStoryIds && !runtimeState.disposed) {
      runtimeState.lastActiveStoryIds = currentActiveIds;
      uiHooks.refreshFloatingWindowContent(targetData, actualScan, actualDisplay);
      uiHooks.refreshUIIfOpen();
    }
  } catch (e) {
    console.error('Float scan refresh failed', e);
  }
}

async function runPeriodicModeSync(roundCtx) {
  if (runtimeState.disposed) return null;
  const now = Date.now();
  if (now - runtimeState.lastModeSyncAt < MODE_SYNC_INTERVAL_MS) return null;
  runtimeState.lastModeSyncAt = now;

  if (!roundCtx.entries && roundCtx.bookName) {
    try {
      roundCtx.entries = await getWorldbookSafe(roundCtx.bookName);
    } catch {
      // ignore
    }
    if (runtimeState.disposed) return null;
  }

  const cleanRes = await cleanupSimpTradEntries(roundCtx.entries, roundCtx.globals);
  if (runtimeState.disposed) return null;
  if (cleanRes) {
    setCurrentData(cleanRes);
  }
  await cleanupMvuModeEntries(roundCtx.entries, roundCtx.globals);
  return cleanRes;
}

async function runMasterLoopPass() {
  if (runtimeState.disposed) return;
  const doc = getHostDoc();
  if (doc && doc.hidden === true) return;

  try {
    await checkTempJumpBlueExpiry();
  } catch (e) {
    console.warn('[WuWa TempJump] 到期回收检查异常:', e);
  }
  if (runtimeState.disposed) return;

  const [msgVars, globals] = await Promise.all([getMessageVars(-1), getGlobalVars()]);
  if (runtimeState.disposed) return;
  const primaryBook = getPrimaryWorldbookName();
  const roundCtx = {
    msgVars,
    globals,
    chatVars: null,
    bookName: primaryBook,
    entries: null,
  };

  if (!SWITCHER_STATE.autoMode) {
    const scanText = await getFullContextVar(roundCtx.msgVars);
    if (runtimeState.disposed) return;
    const displayText = await getStoryDisplayText(roundCtx.msgVars);
    if (runtimeState.disposed) return;
    await floatScanAndRefresh(currentData, scanText, displayText, roundCtx);
    if (runtimeState.disposed) return;
    await runPeriodicModeSync(roundCtx);
    return;
  }

  const roundWb = { enables: new Map(), strategies: new Map() };
  if (!currentData.pairs || currentData.pairs.length === 0) {
    if (primaryBook) {
      try {
        roundCtx.entries = await getWorldbookSafe(primaryBook);
      } catch {
        // ignore
      }
      if (runtimeState.disposed) return;
    }
    const scanRes = await scanAndPairEntries(roundCtx.entries, roundCtx.globals);
    if (runtimeState.disposed) return;
    if (scanRes.success) {
      setCurrentData(scanRes);
    } else {
      return;
    }
  }

  await runPeriodicModeSync(roundCtx);
  if (runtimeState.disposed) return;

  const currentInput = getSendTextareaValue();
  if (
    runtimeState.inputOverrideActive &&
    (!currentInput || !currentInput.includes('[系统指令：生成开场剧情]'))
  ) {
    runtimeState.inputOverrideActive = false;
    console.log('[WuWa Logic] 🔓 输入覆盖已释放，恢复变量上下文扫描');
  }

  const inputOverride = await logicScanInput(currentData, roundWb, roundCtx);
  if (runtimeState.disposed) return;
  if (!inputOverride) {
    const floorZeroOverride = await logicScanFloorZero(currentData, roundWb, roundCtx);
    if (runtimeState.disposed) return;
    if (!floorZeroOverride) {
      await logicScanContext(currentData, roundWb, roundCtx);
      if (runtimeState.disposed) return;
    }
  }

  try {
    const scanText = await getFullContextVar(roundCtx.msgVars);
    if (runtimeState.disposed) return;
    const displayText = await getStoryDisplayText(roundCtx.msgVars);
    if (runtimeState.disposed) return;

    if (!runtimeState.autoBlueInitDone) {
      runtimeState.autoBlueInitDone = true;
      await cleanupResidualAutoBlue(currentData, roundWb);
      if (runtimeState.disposed) return;
    }

    await syncAutoBlueStrategies(currentData, displayText, roundWb);
    if (runtimeState.disposed) return;
    await flushRoundWorldbookPatch(roundWb);
    if (runtimeState.disposed) return;
    await floatScanAndRefresh(currentData, scanText, displayText, roundCtx);
  } catch (e) {
    console.error('Loop check failed', e);
  }
}

/**
 * 主调度入口（带防重入互斥锁与 pendingRerun 合并重跑）
 */
export async function masterLoop() {
  if (runtimeState.disposed) {
    pendingRerun = false;
    return;
  }
  if (isLoopRunning) {
    pendingRerun = true;
    return;
  }
  isLoopRunning = true;
  try {
    do {
      pendingRerun = false;
      if (runtimeState.disposed) break;
      await runMasterLoopPass();
    } while (pendingRerun && !runtimeState.disposed);
  } finally {
    isLoopRunning = false;
  }
}

/**
 * 用户手动关闭自动模式时：将自动升为蓝灯的条目退回绿灯（保留手动蓝灯不动）
 */
export async function turnOffAutoModeCleanup() {
  try {
    const allItems = [...(currentData.stories || []), ...(currentData.summaries || [])];
    const opsByBook = {};
    allItems.forEach((item) => {
      const strategy = item.strategy || {};
      const isTempBlue = (runtimeState.tempJumpBlue?.uids || []).includes(item.uid);
      if (strategy.type === 'constant' && runtimeState.autoBlueUids.includes(item.uid) && !isTempBlue) {
        const nextStrategy = { ...strategy, type: 'selective' };
        item.strategy = nextStrategy;
        if (!opsByBook[item.bookName]) opsByBook[item.bookName] = [];
        opsByBook[item.bookName].push({ uid: item.uid, strategy: nextStrategy });
      }
    });

    const bookNames = Object.keys(opsByBook);
    for (const bookName of bookNames) {
      await applyStrategyChanges(bookName, opsByBook[bookName], true);
    }
    if (runtimeState.autoBlueUids.length > 0) {
      runtimeState.autoBlueUids = [];
      await saveAutoBlueUids();
    }
    if (bookNames.length > 0) {
      uiHooks.refreshFloatingWindowContent(currentData);
      uiHooks.refreshUIIfOpen();
    }
  } catch (e) {
    console.error('关闭自动模式清理蓝灯失败:', e);
  }
}
