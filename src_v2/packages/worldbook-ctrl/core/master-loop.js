/**
 * @file master-loop.js
 * @description 3 秒主心跳调度器、悬浮窗脏检查刷新与关闭自动模式时的自动蓝灯回退
 */

import {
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

/**
 * 悬浮窗激活条目脏检查刷新（自动/手动模式共用）
 */
export async function floatScanAndRefresh(data, scanText, displayText) {
  try {
    const actualScan = scanText !== undefined ? scanText : await getFullContextVar();
    const actualDisplay = displayText !== undefined ? displayText : await getStoryDisplayText();
    let targetData = data;

    if (!targetData || !targetData.stories || !targetData.summaries) {
      const scanRes = await scanAndPairEntries();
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

    if (currentActiveIds !== runtimeState.lastActiveStoryIds) {
      runtimeState.lastActiveStoryIds = currentActiveIds;
      uiHooks.refreshFloatingWindowContent();
      uiHooks.refreshUIIfOpen();
    }
  } catch (e) {
    console.error('Float scan refresh failed', e);
  }
}

async function runPeriodicModeSync() {
  runtimeState.heartbeatTick = (runtimeState.heartbeatTick + 1) % 2;
  if (runtimeState.heartbeatTick !== 0) return null;

  let sharedEntries = null;
  try {
    const primaryBook = getPrimaryWorldbookName();
    if (primaryBook) sharedEntries = await getWorldbookSafe(primaryBook);
  } catch {
    // ignore
  }

  const cleanRes = await cleanupSimpTradEntries(sharedEntries);
  if (cleanRes) {
    setCurrentData(cleanRes);
  }
  await cleanupMvuModeEntries(sharedEntries);
  return cleanRes;
}

/**
 * 3 秒全局心跳循环
 */
export async function masterLoop() {
  try {
    await checkTempJumpBlueExpiry();
  } catch (e) {
    console.warn('[WuWa TempJump] 到期回收检查异常:', e);
  }

  if (!SWITCHER_STATE.autoMode) {
    await floatScanAndRefresh(currentData);
    await runPeriodicModeSync();
    return;
  }

  const roundWb = { enables: new Map(), strategies: new Map() };
  if (!currentData.pairs || currentData.pairs.length === 0) {
    const scanRes = await scanAndPairEntries();
    if (scanRes.success) {
      setCurrentData(scanRes);
    } else {
      return;
    }
  }

  await runPeriodicModeSync();

  const currentInput = getSendTextareaValue();
  if (
    runtimeState.inputOverrideActive &&
    (!currentInput || !currentInput.includes('[系统指令：生成开场剧情]'))
  ) {
    runtimeState.inputOverrideActive = false;
    console.log('[WuWa Logic] 🔓 输入覆盖已释放，恢复变量上下文扫描');
  }

  const inputOverride = await logicScanInput(currentData);
  if (!inputOverride) {
    const floorZeroOverride = await logicScanFloorZero(currentData);
    if (!floorZeroOverride) {
      await logicScanContext(currentData, roundWb);
    }
  }

  try {
    const scanText = await getFullContextVar();
    const displayText = await getStoryDisplayText();

    if (!runtimeState.autoBlueInitDone) {
      runtimeState.autoBlueInitDone = true;
      const cleaned = await cleanupResidualAutoBlue(currentData);
      if (cleaned) {
        const scanRes0 = await scanAndPairEntries();
        if (scanRes0.success) {
          setCurrentData(scanRes0);
        }
      }
    }

    const autoBlueChanged = await syncAutoBlueStrategies(currentData, displayText);
    if (autoBlueChanged) {
      const scanRes = await scanAndPairEntries();
      if (scanRes.success) {
        setCurrentData(scanRes);
      }
    }
    await floatScanAndRefresh(currentData, scanText, displayText);
  } catch (e) {
    console.error('Loop check failed', e);
  }

  await flushRoundWorldbookPatch(roundWb);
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
        if (!opsByBook[item.bookName]) opsByBook[item.bookName] = [];
        opsByBook[item.bookName].push({
          uid: item.uid,
          strategy: { ...strategy, type: 'selective' },
        });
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
      const scanRes = await scanAndPairEntries();
      if (scanRes.success) {
        setCurrentData(scanRes);
      }
      uiHooks.refreshFloatingWindowContent();
      uiHooks.refreshUIIfOpen();
    }
  } catch (e) {
    console.error('关闭自动模式清理蓝灯失败:', e);
  }
}
