/**
 * @file pro-scan-overrides.js
 * @description 角色在场匹配辅助函数、优先级 1（开场指令接管）与优先级 2（楼层 0 强制同步）
 */

import { isValidUid, toSmartBool } from '../../../shared/utils/common.js';
import {
  getByPath,
  setByPath,
  unsetByPath,
  updateGlobalVars,
  getChatMessagesSafe,
  getSendTextareaValue,
} from './host-env.js';
import { SWITCHER_STATE, runtimeState } from './state.js';
import { isRoverPairEntry, shouldBlockRoverEntries } from './entry-scanner.js';
import { applyChanges } from './worldbook-ops.js';

const QUEUE_GLOBAL_KEYS = [
  'wuwa_manual_pro_chars',
  'wuwa_temp_lite_chars',
  'wuwa_manual_pro_seen_present',
  'wuwa_temp_lite_seen_present',
  'wuwa_next_event_seen',
];

export function parsePresentFlag(rawVal) {
  return toSmartBool(rawVal, typeof rawVal === 'string' ? false : Boolean(rawVal));
}

function hasAnyQueueGlobalData(globals) {
  if (!globals || typeof globals !== 'object') return true;
  if (globals.wuwa_next_event_evicted_at && Object.keys(globals.wuwa_next_event_evicted_at).length > 0) {
    return true;
  }
  return QUEUE_GLOBAL_KEYS.some((k) => Array.isArray(globals[k]) && globals[k].length > 0);
}

async function clearQueueGlobalsIfNeeded(roundCtx, logMsg) {
  const globals = roundCtx?.globals;
  if (globals && !hasAnyQueueGlobalData(globals)) return false;

  await updateGlobalVars((v) => {
    for (const k of QUEUE_GLOBAL_KEYS) setByPath(v, k, []);
    unsetByPath(v, 'wuwa_next_event_evicted_at');
    return v;
  });
  if (globals) {
    for (const k of QUEUE_GLOBAL_KEYS) globals[k] = [];
    delete globals.wuwa_next_event_evicted_at;
  }
  console.log(logMsg);
  return true;
}

export function matchFemalePresence(char, allRoles) {
  const proKeys =
    char.proStrategy && Array.isArray(char.proStrategy.keys) ? char.proStrategy.keys : [];
  let isPresent = false;
  let affinity = 40;

  if (proKeys.length > 0) {
    const roleNames = Object.keys(allRoles);
    for (const name of roleNames) {
      const nameLower = name.toLowerCase();
      if (proKeys.some((key) => typeof key === 'string' && nameLower.includes(key.toLowerCase()))) {
        const charData = allRoles[name];
        const charPresent = parsePresentFlag(getByPath(charData, '是否在场', false));
        if (charPresent) {
          isPresent = true;
          const charAffinity = Number(getByPath(charData, '对主角关系.好感度', 40)) || 40;
          if (charAffinity > affinity) affinity = charAffinity;
        }
      }
    }
  } else {
    const charName = char.coreKey;
    let charData = allRoles[charName];
    if (!charData) {
      const fuzzyKey = Object.keys(allRoles).find(
        (key) => key.includes(charName) || charName.includes(key)
      );
      if (fuzzyKey) charData = allRoles[fuzzyKey];
    }
    if (charData) {
      isPresent = parsePresentFlag(getByPath(charData, '是否在场', false));
      affinity = Number(getByPath(charData, '对主角关系.好感度', 40)) || 40;
    }
  }
  return { isPresent, affinity, proKeys };
}

/**
 * 优先级 1：开场剧情指令扫描（#send_textarea 含 [系统指令：生成开场剧情]）
 */
export async function logicScanInput(localData, roundWb = null, roundCtx = null) {
  const val = getSendTextareaValue();
  if (!val || !val.includes('[系统指令：生成开场剧情]')) {
    if (runtimeState.lastInputMemory !== '' && (!val || val.trim() === '')) {
      runtimeState.lastInputMemory = '';
      runtimeState.inputOverrideActive = false;
    }
    return false;
  }

  const charMatch = val.match(/5\.\s*互动角色：(.*?)\n/);
  const targetStr = charMatch && charMatch[1] ? charMatch[1].trim() : '';

  if (runtimeState.inputOverrideActive && targetStr === runtimeState.lastInputMemory) {
    return true;
  }

  const wasActive = runtimeState.inputOverrideActive;
  runtimeState.inputOverrideActive = true;
  runtimeState.lastInputMemory = targetStr;

  if (!wasActive || targetStr) {
    try {
      await clearQueueGlobalsIfNeeded(
        roundCtx,
        '[WuWa Logic] 🧹 开场指令触发，已清空手动Pro队列、暂时Lite名单、已见在场记录、下一节点历史和降级计时'
      );
    } catch {
      // ignore
    }
  }

  if (!targetStr || targetStr === '暂无') {
    return true;
  }

  const targets = targetStr
    .split(/[,，、]/)
    .map((s) => s.trim())
    .filter(Boolean);
  const ops = [];
  const customRoverActive = await shouldBlockRoverEntries(roundCtx);
  const mode = SWITCHER_STATE.simpTradMode;

  (localData.pairs || []).forEach((p) => {
    if (customRoverActive && isRoverPairEntry(p)) {
      if (p.proEnabled && isValidUid(p.proUid)) ops.push({ uid: p.proUid, enable: false });
      if (p.liteEnabled && isValidUid(p.liteUid)) ops.push({ uid: p.liteUid, enable: false });
      return;
    }
    if (p.simpTrad === 'simp' && mode === 'trad') return;
    if (p.simpTrad === 'trad' && mode === 'simp') return;

    const proKeys =
      p.proStrategy && Array.isArray(p.proStrategy.keys) ? p.proStrategy.keys : [];
    const isTarget =
      proKeys.length > 0
        ? targets.some((t) => proKeys.some((key) => t.includes(key)))
        : targets.some((t) => p.displayName.includes(t) || p.coreKey.includes(t));

    if (isTarget) {
      if (!p.proEnabled && isValidUid(p.proUid)) ops.push({ uid: p.proUid, enable: true });
      if (p.liteEnabled && isValidUid(p.liteUid)) ops.push({ uid: p.liteUid, enable: false });
    } else {
      if (!p.liteEnabled && isValidUid(p.liteUid)) ops.push({ uid: p.liteUid, enable: true });
      if (p.proEnabled && isValidUid(p.proUid)) ops.push({ uid: p.proUid, enable: false });
    }
  });

  if (ops.length > 0) {
    console.log(
      `[WuWa Logic] 🎯 开场指令接管：互动角色 [${targets.join(', ')}]，共${ops.length}条更新（不受Pro上限约束）`
    );
    if (roundWb) {
      ops.forEach((op) => roundWb.enables.set(op.uid, op.enable));
    } else if (localData.pairs && localData.pairs[0]) {
      await applyChanges(localData.pairs[0].bookName, ops, true);
    }
  }
  return true;
}

/**
 * 优先级 2：楼层 0 强制同步（最新楼层为 0 层且存在在场女性角色时）
 */
export async function logicScanFloorZero(localData, roundWb = null, roundCtx = null) {
  try {
    const latestMessages = getChatMessagesSafe(-1);
    if (!latestMessages || latestMessages.length === 0) return false;
    const latestMsg = latestMessages[0];
    if (latestMsg.message_id !== 0) return false;

    const floorZeroVars = latestMsg.data || {};
    const allRoles = getByPath(floorZeroVars, 'stat_data.角色') || {};

    const presentNames = [];
    for (const charName of Object.keys(allRoles)) {
      if (parsePresentFlag(getByPath(allRoles[charName], '是否在场', false))) {
        presentNames.push(charName);
      }
    }
    if (presentNames.length === 0) return false;

    const customRoverActive = await shouldBlockRoverEntries(roundCtx);
    const ops = [];
    const mode = SWITCHER_STATE.simpTradMode;

    (localData.pairs || []).forEach((char) => {
      if (customRoverActive && isRoverPairEntry(char)) {
        if (char.proEnabled && isValidUid(char.proUid)) ops.push({ uid: char.proUid, enable: false });
        if (char.liteEnabled && isValidUid(char.liteUid)) ops.push({ uid: char.liteUid, enable: false });
        return;
      }
      if (char.simpTrad === 'simp' && mode === 'trad') return;
      if (char.simpTrad === 'trad' && mode === 'simp') return;
      if (char.isPinned) return;

      const { isPresent } = matchFemalePresence(char, allRoles);
      if (isPresent) {
        if (!char.proEnabled && isValidUid(char.proUid)) ops.push({ uid: char.proUid, enable: true });
        if (char.liteEnabled && isValidUid(char.liteUid)) ops.push({ uid: char.liteUid, enable: false });
      } else {
        if (!char.liteEnabled && isValidUid(char.liteUid)) ops.push({ uid: char.liteUid, enable: true });
        if (char.proEnabled && isValidUid(char.proUid)) ops.push({ uid: char.proUid, enable: false });
      }
    });

    const sig = `${mode}|${customRoverActive ? 1 : 0}|${presentNames.sort().join(',')}`;
    if (ops.length > 0 || sig !== runtimeState.lastFloorZeroSig) {
      await clearQueueGlobalsIfNeeded(
        roundCtx,
        '[WuWa Logic] 🏠 楼层0强制同步：已清空手动Pro队列、暂时Lite名单、已见在场记录、下一节点历史和降级计时'
      );
      runtimeState.lastFloorZeroSig = sig;
    }

    if (ops.length > 0) {
      console.log(`[WuWa Logic] 🏠 楼层0强制同步：${ops.length} 条更新`);
      if (roundWb) {
        ops.forEach((op) => roundWb.enables.set(op.uid, op.enable));
      } else if (localData.pairs && localData.pairs[0]) {
        await applyChanges(localData.pairs[0].bookName, ops, true);
      }
    }
    return true;
  } catch (e) {
    console.error('[WuWa Logic] Floor zero scan error:', e);
    return false;
  }
}
