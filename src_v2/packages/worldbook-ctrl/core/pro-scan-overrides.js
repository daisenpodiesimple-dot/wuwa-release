/**
 * @file pro-scan-overrides.js
 * @description 角色在场匹配辅助函数、优先级 1（开场指令接管）与优先级 2（楼层 0 强制同步）
 */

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

export function parsePresentFlag(rawVal) {
  if (typeof rawVal === 'boolean') return rawVal;
  if (typeof rawVal === 'string') {
    const lower = rawVal.toLowerCase().trim();
    return lower === 'true' || lower === 'yes' || lower === '1';
  }
  return Boolean(rawVal);
}

export function matchFemalePresence(char, femaleChars) {
  const proKeys =
    char.proStrategy && Array.isArray(char.proStrategy.keys) ? char.proStrategy.keys : [];
  let isPresent = false;
  let affinity = 40;

  if (proKeys.length > 0) {
    const femaleNames = Object.keys(femaleChars);
    for (const name of femaleNames) {
      const nameLower = name.toLowerCase();
      if (proKeys.some((key) => typeof key === 'string' && nameLower.includes(key.toLowerCase()))) {
        const charData = femaleChars[name];
        const charPresent = parsePresentFlag(getByPath(charData, '是否在场', false));
        if (charPresent) {
          isPresent = true;
          const charAffinity = Number(getByPath(charData, '好感度', 40)) || 40;
          if (charAffinity > affinity) affinity = charAffinity;
        }
      }
    }
  } else {
    const charName = char.coreKey;
    let charData = femaleChars[charName];
    if (!charData) {
      const fuzzyKey = Object.keys(femaleChars).find(
        (key) => key.includes(charName) || charName.includes(key)
      );
      if (fuzzyKey) charData = femaleChars[fuzzyKey];
    }
    if (charData) {
      isPresent = parsePresentFlag(getByPath(charData, '是否在场', false));
      affinity = Number(getByPath(charData, '好感度', 40)) || 40;
    }
  }
  return { isPresent, affinity, proKeys };
}

/**
 * 优先级 1：开场剧情指令扫描（#send_textarea 含 [系统指令：生成开场剧情]）
 */
export async function logicScanInput(localData) {
  const val = getSendTextareaValue();
  if (!val || !val.includes('[系统指令：生成开场剧情]')) {
    if (runtimeState.lastInputMemory !== '' && (!val || val.trim() === '')) {
      runtimeState.lastInputMemory = '';
      runtimeState.inputOverrideActive = false;
    }
    return false;
  }

  try {
    await updateGlobalVars((v) => {
      setByPath(v, 'wuwa_manual_pro_chars', []);
      setByPath(v, 'wuwa_temp_lite_chars', []);
      setByPath(v, 'wuwa_manual_pro_seen_present', []);
      setByPath(v, 'wuwa_temp_lite_seen_present', []);
      setByPath(v, 'wuwa_next_event_seen', []);
      unsetByPath(v, 'wuwa_next_event_evicted_at');
      return v;
    });
    console.log(
      '[WuWa Logic] 🧹 开场指令触发，已清空手动Pro队列、暂时Lite名单、已见在场记录、下一节点历史和降级计时'
    );
  } catch {
    // ignore
  }

  const charMatch = val.match(/5\.\s*互动角色：(.*?)\n/);
  if (charMatch && charMatch[1]) {
    const targetStr = charMatch[1].trim();
    if (targetStr === runtimeState.lastInputMemory) return true;
    if (targetStr === '暂无' || !targetStr) {
      runtimeState.inputOverrideActive = true;
      return true;
    }

    runtimeState.lastInputMemory = targetStr;
    runtimeState.inputOverrideActive = true;

    const targets = targetStr
      .split(/[,，、]/)
      .map((s) => s.trim())
      .filter(Boolean);
    const ops = [];
    const customRoverActive = await shouldBlockRoverEntries();
    const mode = SWITCHER_STATE.simpTradMode;

    (localData.pairs || []).forEach((p) => {
      if (customRoverActive && isRoverPairEntry(p)) {
        if (p.proEnabled && p.proUid) ops.push({ uid: p.proUid, enable: false });
        if (p.liteEnabled && p.liteUid) ops.push({ uid: p.liteUid, enable: false });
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
        if (p.proUid) ops.push({ uid: p.proUid, enable: true });
        if (p.liteUid) ops.push({ uid: p.liteUid, enable: false });
      } else {
        if (p.liteUid) ops.push({ uid: p.liteUid, enable: true });
        if (p.proUid) ops.push({ uid: p.proUid, enable: false });
      }
    });

    if (ops.length > 0 && localData.pairs && localData.pairs[0]) {
      console.log(
        `[WuWa Logic] 🎯 开场指令接管：互动角色 [${targets.join(', ')}]，共${ops.length}条更新（不受Pro上限约束）`
      );
      await applyChanges(localData.pairs[0].bookName, ops, true);
    }
    return true;
  }

  runtimeState.inputOverrideActive = true;
  return true;
}

/**
 * 优先级 2：楼层 0 强制同步（最新楼层为 0 层且存在在场女性角色时）
 */
export async function logicScanFloorZero(localData) {
  try {
    const latestMessages = getChatMessagesSafe(-1);
    if (!latestMessages || latestMessages.length === 0) return false;
    const latestMsg = latestMessages[0];
    if (latestMsg.message_id !== 0) return false;

    const floorZeroVars = latestMsg.data || {};
    const femaleChars = getByPath(floorZeroVars, 'stat_data.女性角色') || {};

    let hasPresent = false;
    for (const charName of Object.keys(femaleChars)) {
      if (parsePresentFlag(getByPath(femaleChars[charName], '是否在场', false))) {
        hasPresent = true;
        break;
      }
    }
    if (!hasPresent) return false;

    await updateGlobalVars((v) => {
      setByPath(v, 'wuwa_manual_pro_chars', []);
      setByPath(v, 'wuwa_temp_lite_chars', []);
      setByPath(v, 'wuwa_manual_pro_seen_present', []);
      setByPath(v, 'wuwa_temp_lite_seen_present', []);
      setByPath(v, 'wuwa_next_event_seen', []);
      unsetByPath(v, 'wuwa_next_event_evicted_at');
      return v;
    });
    console.log(
      '[WuWa Logic] 🏠 楼层0强制同步：已清空手动Pro队列、暂时Lite名单、已见在场记录、下一节点历史和降级计时'
    );

    const customRoverActive = await shouldBlockRoverEntries();
    const ops = [];
    const mode = SWITCHER_STATE.simpTradMode;

    (localData.pairs || []).forEach((char) => {
      if (customRoverActive && isRoverPairEntry(char)) {
        if (char.proEnabled && char.proUid) ops.push({ uid: char.proUid, enable: false });
        if (char.liteEnabled && char.liteUid) ops.push({ uid: char.liteUid, enable: false });
        return;
      }
      if (char.simpTrad === 'simp' && mode === 'trad') return;
      if (char.simpTrad === 'trad' && mode === 'simp') return;
      if (char.isPinned) return;

      const { isPresent } = matchFemalePresence(char, femaleChars);
      if (isPresent) {
        if (!char.proEnabled && char.proUid) ops.push({ uid: char.proUid, enable: true });
        if (char.liteEnabled && char.liteUid) ops.push({ uid: char.liteUid, enable: false });
      } else {
        if (!char.liteEnabled && char.liteUid) ops.push({ uid: char.liteUid, enable: true });
        if (char.proEnabled && char.proUid) ops.push({ uid: char.proUid, enable: false });
      }
    });

    if (ops.length > 0 && localData.pairs && localData.pairs[0]) {
      console.log(`[WuWa Logic] 🏠 楼层0强制同步：${ops.length} 条更新`);
      await applyChanges(localData.pairs[0].bookName, ops, true);
    }
    return true;
  } catch (e) {
    console.error('[WuWa Logic] Floor zero scan error:', e);
    return false;
  }
}
