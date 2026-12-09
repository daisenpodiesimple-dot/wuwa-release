/**
 * @file pro-queue-engine.js
 * @description 优先级 3：常规环境在场状态扫描与七类队列式惰性淘汰引擎 (logicScanContext)
 */

import { isValidUid } from '../../../shared/utils/common.js';
import {
  getHostWin,
  getByPath,
  setByPath,
  unsetByPath,
  getGlobalVars,
  updateGlobalVars,
  getMessageVars,
} from './host-env.js';
import { SWITCHER_STATE, runtimeState } from './state.js';
import {
  isRoverPairEntry,
  shouldBlockRoverEntries,
  shouldAbortChange,
} from './entry-scanner.js';
import { applyChanges } from './worldbook-ops.js';
import { matchFemalePresence } from './pro-scan-overrides.js';

const EVICTED_GRACE_MS = 3 * 60 * 1000;

export async function logicScanContext(localData, roundWb = null, roundCtx = null) {
  const hasHelper =
    Boolean(globalThis.TavernHelper || getHostWin()?.TavernHelper) ||
    typeof globalThis.getVariables === 'function';
  if (!hasHelper) return;

  try {
    if (runtimeState.inputOverrideActive) {
      console.log('[WuWa Logic] 🛡️ 输入覆盖活跃中，跳过变量上下文扫描');
      return;
    }

    let maxProCount = 3;
    let manualProKeys = [];
    let tempLiteChars = [];
    let manualProSeenPresent = [];
    let tempLiteSeenPresent = [];
    let nextEventSeen = [];
    let nextEventEvictedAt = {};

    const initialGlobals =
      roundCtx && roundCtx.globals ? roundCtx.globals : await getGlobalVars();
    if (initialGlobals.wuwa_max_pro_count !== undefined) {
      maxProCount = parseInt(initialGlobals.wuwa_max_pro_count, 10);
    }
    if (Array.isArray(initialGlobals.wuwa_manual_pro_chars)) {
      manualProKeys = [...initialGlobals.wuwa_manual_pro_chars];
    }
    if (Array.isArray(initialGlobals.wuwa_temp_lite_chars)) {
      tempLiteChars = [...initialGlobals.wuwa_temp_lite_chars];
    }
    if (Array.isArray(initialGlobals.wuwa_manual_pro_seen_present)) {
      manualProSeenPresent = [...initialGlobals.wuwa_manual_pro_seen_present];
    }
    if (Array.isArray(initialGlobals.wuwa_temp_lite_seen_present)) {
      tempLiteSeenPresent = [...initialGlobals.wuwa_temp_lite_seen_present];
    }
    if (Array.isArray(initialGlobals.wuwa_next_event_seen)) {
      nextEventSeen = [...initialGlobals.wuwa_next_event_seen];
    }
    if (
      initialGlobals.wuwa_next_event_evicted_at &&
      typeof initialGlobals.wuwa_next_event_evicted_at === 'object'
    ) {
      nextEventEvictedAt = { ...initialGlobals.wuwa_next_event_evicted_at };
    }

    const vars =
      roundCtx && roundCtx.msgVars !== undefined ? roundCtx.msgVars : await getMessageVars(-1);
    const allRoles = getByPath(vars, 'stat_data.角色') || {};
    const nextEventText = getByPath(vars, 'stat_data.剧情.主线进度.下一节点', '') || '';
    const ops = [];
    const mode = SWITCHER_STATE.simpTradMode;
    const customRoverActive = await shouldBlockRoverEntries(roundCtx);

    const allCharInfos = [];

    (localData.pairs || []).forEach((char) => {
      const manualProIndex = manualProKeys.indexOf(char.coreKey);
      const isManualPro = manualProIndex !== -1;
      const isTempLite = tempLiteChars.includes(char.coreKey);
      char.isManualPro = isManualPro;
      char.manualProIndex = manualProIndex;
      char.isTempLite = isTempLite;

      if (customRoverActive && isRoverPairEntry(char)) {
        if (char.proEnabled && isValidUid(char.proUid)) ops.push({ uid: char.proUid, enable: false });
        if (char.liteEnabled && isValidUid(char.liteUid)) ops.push({ uid: char.liteUid, enable: false });
        return;
      }
      if ((char.simpTrad === 'simp' && mode === 'trad') || (char.simpTrad === 'trad' && mode === 'simp')) {
        if (char.proEnabled && isValidUid(char.proUid)) ops.push({ uid: char.proUid, enable: false });
        if (char.liteEnabled && isValidUid(char.liteUid)) ops.push({ uid: char.liteUid, enable: false });
        return;
      }
      if (!char.proEnabled && !char.liteEnabled && (isValidUid(char.proUid) || isValidUid(char.liteUid))) {
        return;
      }

      const { isPresent, affinity, proKeys } = matchFemalePresence(char, allRoles);

      let category = 'autoCandidate';
      if (char.isPinned) {
        category = 'pinned';
      } else if (isManualPro) {
        if (isPresent) {
          category = 'manualPro';
          if (!manualProSeenPresent.includes(char.coreKey)) {
            manualProSeenPresent.push(char.coreKey);
          }
        } else if (manualProSeenPresent.includes(char.coreKey)) {
          category = char.proEnabled ? 'absentSticky' : 'absentLite';
        } else {
          category = 'manualPro';
        }
      } else if (isPresent && isTempLite) {
        category = 'tempLite';
        if (!tempLiteSeenPresent.includes(char.coreKey)) {
          tempLiteSeenPresent.push(char.coreKey);
        }
      } else if (!isPresent) {
        let mentionedInNextEvent = false;
        if (nextEventText) {
          mentionedInNextEvent =
            proKeys.length > 0
              ? proKeys.some((key) => nextEventText.includes(key))
              : nextEventText.includes(char.coreKey) || nextEventText.includes(char.displayName);

          if (mentionedInNextEvent) {
            const isRoverEntry =
              isRoverPairEntry(char) ||
              proKeys.some(
                (k) => k.includes('漂泊者') || k.includes('男漂') || k.includes('女漂')
              );
            if (isRoverEntry) {
              const npcRoverVar = getByPath(vars, 'stat_data.世界.NPC漂泊者.是否存在');
              const isNpcRoverExist = !(
                npcRoverVar === false ||
                (typeof npcRoverVar === 'string' &&
                  ['false', 'no', '0'].includes(npcRoverVar.toLowerCase().trim()))
              );
              if (!isNpcRoverExist) {
                mentionedInNextEvent = false;
                console.log('[WuWa Logic] 🛡️ 变量显示NPC漂泊者不存在，已拒绝下一节点中的漂泊者匹配');
              }
            }
          }
        }

        if (isTempLite) {
          category = 'absentLite';
          const tlIdx = nextEventSeen.indexOf(char.coreKey);
          if (tlIdx >= 0) nextEventSeen.splice(tlIdx, 1);
          delete nextEventEvictedAt[char.coreKey];
        } else if (mentionedInNextEvent) {
          category = 'nextEventCandidate';
          if (!nextEventSeen.includes(char.coreKey)) nextEventSeen.push(char.coreKey);
          delete nextEventEvictedAt[char.coreKey];
        } else if (char.proEnabled && nextEventSeen.includes(char.coreKey)) {
          const now = Date.now();
          const evictedAt = nextEventEvictedAt[char.coreKey];
          if (evictedAt && now - evictedAt >= EVICTED_GRACE_MS) {
            category = 'absentLite';
            const idx = nextEventSeen.indexOf(char.coreKey);
            if (idx >= 0) nextEventSeen.splice(idx, 1);
            delete nextEventEvictedAt[char.coreKey];
            console.log(`[WuWa Logic] ⏰ 降级宽限期到期：${char.displayName} 已强制降为 Lite`);
          } else {
            if (!evictedAt) nextEventEvictedAt[char.coreKey] = now;
            category = 'evictedNextEvent';
          }
        } else {
          category = char.proEnabled ? 'absentSticky' : 'absentLite';
        }
      }

      if (isPresent || (!char.proEnabled && nextEventSeen.includes(char.coreKey))) {
        const idx = nextEventSeen.indexOf(char.coreKey);
        if (idx >= 0) nextEventSeen.splice(idx, 1);
        delete nextEventEvictedAt[char.coreKey];
      }

      allCharInfos.push({ char, isPresent, affinity, category });
    });

    const sortByAffinityThenName = (a, b) =>
      b.affinity !== a.affinity
        ? b.affinity - a.affinity
        : a.char.displayName.localeCompare(b.char.displayName, 'zh-CN');

    const pinnedChars = allCharInfos.filter((c) => c.category === 'pinned');
    const allManualProChars = allCharInfos
      .filter((c) => c.category === 'manualPro')
      .sort((a, b) => a.char.manualProIndex - b.char.manualProIndex);

    const manualProChars = allManualProChars.slice(0, maxProCount);
    allManualProChars.slice(maxProCount).forEach((c) => {
      c.category = 'autoCandidate';
      c.isPresent = true;
    });

    const remainingSlots = Math.max(0, maxProCount - manualProChars.length);
    const autoCandidates = allCharInfos
      .filter((c) => c.category === 'autoCandidate')
      .sort(sortByAffinityThenName);
    const nextEventCandidates = allCharInfos
      .filter((c) => c.category === 'nextEventCandidate')
      .sort(sortByAffinityThenName);
    const evictedNextEventChars = allCharInfos
      .filter((c) => c.category === 'evictedNextEvent')
      .sort(sortByAffinityThenName);
    const absentStickyChars = allCharInfos
      .filter((c) => c.category === 'absentSticky')
      .sort(sortByAffinityThenName);

    const mergedCandidates = [...autoCandidates, ...nextEventCandidates].sort((a, b) => {
      if (a.isPresent !== b.isPresent) return a.isPresent ? -1 : 1;
      return sortByAffinityThenName(a, b);
    });

    const mergedProChars = mergedCandidates.slice(0, remainingSlots);
    const autoProChars = mergedProChars.filter((c) => c.category === 'autoCandidate');
    const nextEventProChars = mergedProChars.filter((c) => c.category === 'nextEventCandidate');

    const stickySlots = Math.max(0, remainingSlots - mergedProChars.length);
    const stickyProChars = absentStickyChars.slice(0, stickySlots);
    const evictedStickyChars = absentStickyChars.slice(stickySlots);
    const evictedNextRemainingSlots = Math.max(0, stickySlots - stickyProChars.length);
    const evictedNextProChars = evictedNextEventChars.slice(0, evictedNextRemainingSlots);

    const tempLiteToRemove = allCharInfos
      .filter(
        (info) =>
          tempLiteChars.includes(info.char.coreKey) &&
          !info.isPresent &&
          tempLiteSeenPresent.includes(info.char.coreKey)
      )
      .map((info) => info.char.coreKey);

    const manualProToRemove = allCharInfos
      .filter(
        (info) =>
          info.char.isManualPro &&
          !info.isPresent &&
          manualProSeenPresent.includes(info.char.coreKey)
      )
      .map((info) => info.char.coreKey);

    const updateVars = {};
    if (tempLiteToRemove.length > 0) {
      tempLiteChars = tempLiteChars.filter((k) => !tempLiteToRemove.includes(k));
      tempLiteSeenPresent = tempLiteSeenPresent.filter((k) => !tempLiteToRemove.includes(k));
      updateVars.wuwa_temp_lite_chars = tempLiteChars;
      updateVars.wuwa_temp_lite_seen_present = tempLiteSeenPresent;
      (localData.pairs || []).forEach((pair) => {
        pair.isTempLite = tempLiteChars.includes(pair.coreKey);
      });
      console.log('[WuWa Logic] 🧹 暂时Lite清理：已移除离场角色', tempLiteToRemove);
    }

    const existingTempLiteSeen = Array.isArray(initialGlobals.wuwa_temp_lite_seen_present)
      ? initialGlobals.wuwa_temp_lite_seen_present
      : [];
    if (
      tempLiteSeenPresent.some((k) => !existingTempLiteSeen.includes(k)) ||
      existingTempLiteSeen.some((k) => !tempLiteSeenPresent.includes(k))
    ) {
      updateVars.wuwa_temp_lite_seen_present = tempLiteSeenPresent;
    }

    if (manualProToRemove.length > 0) {
      const nextManualPro = manualProKeys.filter((k) => !manualProToRemove.includes(k));
      updateVars.wuwa_manual_pro_chars = nextManualPro;
      (localData.pairs || []).forEach((pair) => {
        const nextIdx = nextManualPro.indexOf(pair.coreKey);
        pair.isManualPro = nextIdx !== -1;
        pair.manualProIndex = nextIdx;
      });
      console.log('[WuWa Logic] 🔓 手动Pro离场降级：已移除', manualProToRemove);
    }

    const existingManualSeen = Array.isArray(initialGlobals.wuwa_manual_pro_seen_present)
      ? initialGlobals.wuwa_manual_pro_seen_present
      : [];
    const finalSeenPresent = manualProSeenPresent.filter((k) => !manualProToRemove.includes(k));
    if (
      finalSeenPresent.some((k) => !existingManualSeen.includes(k)) ||
      existingManualSeen.some((k) => !finalSeenPresent.includes(k))
    ) {
      updateVars.wuwa_manual_pro_seen_present = finalSeenPresent;
    }

    const nextEventSnap =
      JSON.stringify(nextEventSeen) +
      '|' +
      Object.keys(nextEventEvictedAt)
        .sort()
        .map((k) => `${k}:${nextEventEvictedAt[k]}`)
        .join(',');
    const nextEventChanged = nextEventSnap !== runtimeState.lastNextEventSnapshot;
    if (nextEventChanged) {
      runtimeState.lastNextEventSnapshot = nextEventSnap;
    }

    if (nextEventChanged || Object.keys(updateVars).length > 0) {
      await updateGlobalVars((v) => {
        if (nextEventChanged) {
          setByPath(v, 'wuwa_next_event_seen', [...nextEventSeen]);
          if (Object.keys(nextEventEvictedAt).length === 0) {
            unsetByPath(v, 'wuwa_next_event_evicted_at');
          } else {
            setByPath(v, 'wuwa_next_event_evicted_at', { ...nextEventEvictedAt });
          }
        }
        for (const k of Object.keys(updateVars)) {
          const val = updateVars[k];
          if (val === null || (Array.isArray(val) && val.length === 0)) {
            unsetByPath(v, k);
          } else {
            setByPath(v, k, val);
          }
        }
        return v;
      });
    }

    const shouldBePro = new Set([
      ...pinnedChars.map((c) => c.char.coreKey),
      ...manualProChars.map((c) => c.char.coreKey),
      ...autoProChars.map((c) => c.char.coreKey),
      ...nextEventProChars.map((c) => c.char.coreKey),
      ...stickyProChars.map((c) => c.char.coreKey),
      ...evictedNextProChars.map((c) => c.char.coreKey),
    ]);

    allCharInfos.forEach((info) => {
      const char = info.char;
      if (shouldBePro.has(char.coreKey)) {
        if (!char.proEnabled && isValidUid(char.proUid)) ops.push({ uid: char.proUid, enable: true });
        if (char.liteEnabled && isValidUid(char.liteUid)) ops.push({ uid: char.liteUid, enable: false });
      } else {
        if (!char.liteEnabled && isValidUid(char.liteUid)) ops.push({ uid: char.liteUid, enable: true });
        if (char.proEnabled && isValidUid(char.proUid)) ops.push({ uid: char.proUid, enable: false });
      }
    });

    if (ops.length > 0) {
      if (shouldAbortChange(localData, ops)) return;
      console.log(
        `[WuWa Loop] Variable Change Detected (Context): ${ops.length} 条更新 | 永久Pro:${pinnedChars.length} 手动Pro:${manualProChars.length} 自动Pro:${autoProChars.length} 事件节点Pro:${nextEventProChars.length} 粘性Pro:${stickyProChars.length} 降级Pro:${evictedNextProChars.length} 淘汰粘性:${evictedStickyChars.length} 暂时Lite:${allCharInfos.filter((c) => c.category === 'tempLite').length} 上限:${maxProCount}`
      );
      if (roundWb) {
        ops.forEach((op) => roundWb.enables.set(op.uid, op.enable));
      } else if (localData.pairs && localData.pairs[0]) {
        await applyChanges(localData.pairs[0].bookName, ops, true);
      }
    }
  } catch (error) {
    console.error('[WuWa Logic] Variable scan error:', error);
  }
}
