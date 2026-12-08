/**
 * @file entry-scanner.js
 * @description 世界书词条解析、Pro/Lite 配对、简繁/MVU 标签识别、剧情三态激活判定与防全灭守卫
 */

import {
  getByPath, getGlobalVars, getChatVars, getMessageVars, getPrimaryWorldbookName, getWorldbookSafe,
} from './host-env.js';
import { SWITCHER_STATE, runtimeState } from './state.js';
import {
  extractEntryVersion,
  getSimpTradType,
  resolveStoryEntryMeta,
  resolveSummaryEntryMeta,
} from './wuwa-meta.js';

export { getSimpTradType, resolveStoryEntryMeta, resolveSummaryEntryMeta };

export function getCoreName(entryName) {
  if (!entryName) return '';
  let clean = entryName.replace(/\[\s*(pro|lite)\s*\]/gi, '');
  clean = clean.replace(/[^\u4e00-\u9fa5a-zA-Z0-9.()（）]/g, '');
  return clean;
}

export function getEntryType(entryName) {
  if (/\[\s*pro\s*\]/i.test(entryName)) return 'pro';
  if (/\[\s*lite\s*\]/i.test(entryName)) return 'lite';
  return 'other';
}

export function getMvuModeType(entryName) {
  if (/\[\s*默认\s*\]/.test(entryName)) return 'default';
  if (/\[\s*精简\s*\]/.test(entryName)) return 'minimal';
  return 'none';
}

export function matchSimpTradMode(simpTrad, mode) {
  if (simpTrad === 'none') return true;
  return simpTrad === mode;
}

export function extractSummaryVersion(entryName) { return extractEntryVersion(entryName); }

export function isRoverPairEntry(pair) {
  const name = pair.displayName || '';
  const core = pair.coreKey || '';
  return (
    name.includes('漂泊者') ||
    name.includes('男漂') ||
    name.includes('女漂') ||
    core.includes('漂泊者')
  );
}

/**
 * 自定义漂泊者模式且 NPC 漂泊者不存在时，屏蔽漂泊者 Pro/Lite 配对词条（3 秒缓存）
 */
export async function shouldBlockRoverEntries() {
  const now = Date.now();
  if (now - runtimeState.customRoverModeCache.at < 3000) {
    return runtimeState.customRoverModeCache.block;
  }
  let block = false;
  try {
    const chatVars = await getChatVars();
    if (getByPath(chatVars, '主角档案.模式') === '自定义漂泊者') {
      const msgVars = await getMessageVars(-1);
      const npcVar = getByPath(msgVars, 'stat_data.世界.NPC漂泊者.是否存在');
      const npcExists = !(
        npcVar === false ||
        (typeof npcVar === 'string' &&
          ['false', 'no', '0'].includes(npcVar.toLowerCase().trim()))
      );
      block = !npcExists;
    }
  } catch {
    // ignore
  }
  runtimeState.customRoverModeCache = { block, at: now };
  return block;
}

/**
 * 读取剧情显示 + 主线下一节点，用于绿灯预扫描
 */
export async function getFullContextVar() {
  try {
    const vars = await getMessageVars(-1);
    if (vars && vars.stat_data) {
      const display = getByPath(vars, 'stat_data.剧情.剧情显示', '');
      const next = getByPath(vars, 'stat_data.剧情.主线进度.下一节点', '');
      return `${display}\n${next}`;
    }
  } catch {
    // ignore
  }
  return '';
}

/**
 * 仅读取剧情显示变量，用于自动蓝灯判定
 */
export async function getStoryDisplayText() {
  try {
    const vars = await getMessageVars(-1);
    if (vars && vars.stat_data) {
      return getByPath(vars, 'stat_data.剧情.剧情显示', '') || '';
    }
  } catch {
    // ignore
  }
  return '';
}

export function checkStoryActivation(entry, scanText) {
  if (!entry || !entry.enabled) return false;
  const strategy = entry.strategy;
  if (!strategy) return false;
  if (strategy.type === 'constant') return true;
  if (strategy.type === 'selective') {
    const keys = strategy.keys || [];
    if (keys.length === 0) return false;
    const textLower = (scanText || '').toLowerCase();
    return keys.some((key) => typeof key === 'string' && textLower.includes(key.toLowerCase()));
  }
  return false;
}

function matchKeywordWithBoundary(textLower, keyLower) {
  let idx = textLower.indexOf(keyLower);
  while (idx !== -1) {
    const afterChar = textLower[idx + keyLower.length] || '';
    const endsWithDigit = /\d$/.test(keyLower);
    if (!endsWithDigit || !/\d/.test(afterChar)) return true;
    idx = textLower.indexOf(keyLower, idx + 1);
  }
  return false;
}

export function isAutoBlueKeywordHit(entry, displayText) {
  if (!entry || !entry.enabled) return false;
  const strategy = entry.strategy;
  if (!strategy) return false;
  const keys = strategy.keys || [];
  if (keys.length === 0) return false;
  const textLower = (displayText || '').toLowerCase();
  return keys.some(
    (key) => typeof key === 'string' && key.trim() && matchKeywordWithBoundary(textLower, key.toLowerCase())
  );
}

export function checkAutoBlueActivation(entry, displayText) {
  if (!entry || !entry.enabled) return false;
  const strategy = entry.strategy;
  if (!strategy || strategy.type === 'constant') return false;
  return isAutoBlueKeywordHit(entry, displayText);
}

/**
 * 综合激活判定：返回 { active, mode: 'manualBlue' | 'tempBlue' | 'autoBlue' | 'green' | null }
 */
export function getStoryActivationState(entry, scanText, displayText) {
  if (!entry || !entry.enabled) return { active: false, mode: null };
  if (runtimeState.manualBlueUids.includes(entry.uid)) {
    return { active: true, mode: 'manualBlue' };
  }
  const tempUids = runtimeState.tempJumpBlue?.uids;
  if (Array.isArray(tempUids) && tempUids.includes(entry.uid)) {
    return { active: true, mode: 'tempBlue' };
  }
  const strategy = entry.strategy;
  if (strategy && strategy.type === 'constant') {
    if (runtimeState.autoBlueUids.includes(entry.uid)) {
      return { active: true, mode: 'autoBlue' };
    }
    return { active: true, mode: 'manualBlue' };
  }
  if (SWITCHER_STATE.autoMode && checkAutoBlueActivation(entry, displayText)) {
    return { active: true, mode: 'autoBlue' };
  }
  if (checkStoryActivation(entry, scanText)) {
    return { active: true, mode: 'green' };
  }
  return { active: false, mode: null };
}

/**
 * 扫描当前绑定世界书，配对 [Pro]/[Lite] 角色词条，提取 ✍️ 剧情与 🎬️ 梗概条目
 */
export async function scanAndPairEntries() {
  try {
    const targetBook = getPrimaryWorldbookName();
    if (!targetBook) {
      return { success: false, message: '未检测到绑定世界书' };
    }

    const entries = await getWorldbookSafe(targetBook);
    if (!entries || entries.length === 0) {
      return { success: false, message: '世界书为空' };
    }

    let pinnedChars = [];
    let manualProChars = [];
    let tempLiteChars = [];
    try {
      const globals = await getGlobalVars();
      if (globals && Array.isArray(globals.wuwa_pinned_chars)) {
        pinnedChars = globals.wuwa_pinned_chars;
      }
      if (globals && Array.isArray(globals.wuwa_manual_pro_chars)) {
        manualProChars = globals.wuwa_manual_pro_chars;
      }
      if (globals && Array.isArray(globals.wuwa_temp_lite_chars)) {
        tempLiteChars = globals.wuwa_temp_lite_chars;
      }
    } catch {
      // ignore
    }

    const pairs = {};
    const stories = [];
    const summaries = [];

    entries.forEach((entry) => {
      const name = entry.name || '';
      if (name.includes('✍️')) {
        const storyMeta = resolveStoryEntryMeta(entry);
        stories.push({
          uid: entry.uid,
          name,
          enabled: entry.enabled,
          bookName: targetBook,
          strategy: entry.strategy,
          simpTrad: storyMeta.simpTrad,
          metaKind: storyMeta.kind,
          metaVer: storyMeta.ver,
          metaAct: storyMeta.act,
          metaWeightPart: storyMeta.weightPart,
          metaQuest: storyMeta.quest,
        });
        return;
      }
      if (name.includes('🎬')) {
        const sumMeta = resolveSummaryEntryMeta(entry);
        summaries.push({
          uid: entry.uid,
          name,
          enabled: entry.enabled,
          bookName: targetBook,
          strategy: entry.strategy,
          simpTrad: sumMeta.simpTrad,
          metaKind: sumMeta.kind,
          metaVer: sumMeta.ver,
          metaPartStart: sumMeta.partStart,
          metaPartEnd: sumMeta.partEnd,
        });
        return;
      }

      const type = getEntryType(name);
      if (type === 'other') return;
      const coreName = getCoreName(name);
      if (!coreName) return;

      if (!pairs[coreName]) {
        pairs[coreName] = {
          displayName: name.replace(/\[\s*(pro|lite)\s*\]/gi, '').trim(),
          coreKey: coreName,
          bookName: targetBook,
          simpTrad: getSimpTradType(name),
          isPinned: pinnedChars.includes(coreName),
          pinIndex: pinnedChars.indexOf(coreName),
          isManualPro: manualProChars.includes(coreName),
          manualProIndex: manualProChars.indexOf(coreName),
          isTempLite: tempLiteChars.includes(coreName),
          _proContent: '',
          _liteContent: '',
        };
      }

      if (type === 'pro') {
        pairs[coreName].proUid = entry.uid;
        pairs[coreName].proEnabled = entry.enabled;
        pairs[coreName]._proContent = entry.content || '';
        pairs[coreName].proStrategy = entry.strategy;
      } else {
        pairs[coreName].liteUid = entry.uid;
        pairs[coreName].liteEnabled = entry.enabled;
        pairs[coreName]._liteContent = entry.content || '';
      }
    });

    const processedPairs = Object.values(pairs).map((pair) => {
      if (pair.proUid && pair.liteUid) {
        const proHasKey = pair._proContent.includes('处女');
        const liteHasKey = pair._liteContent.includes('处女');
        if (proHasKey && liteHasKey) {
          pair.virginModifiable = true;
          pair.isVirgin = !pair._proContent.includes('非处女');
        } else {
          pair.virginModifiable = false;
        }
      }
      delete pair._proContent;
      delete pair._liteContent;
      return pair;
    });

    processedPairs.sort((a, b) => {
      if (a.isPinned && b.isPinned) return a.pinIndex - b.pinIndex;
      if (a.isPinned && !b.isPinned) return -1;
      if (!a.isPinned && b.isPinned) return 1;
      if (a.proEnabled && !b.proEnabled) return -1;
      if (!a.proEnabled && b.proEnabled) return 1;
      return b.displayName.localeCompare(a.displayName, 'zh-CN');
    });

    stories.sort((a, b) => b.name.localeCompare(a.name, 'zh-CN'));
    summaries.sort((a, b) => b.name.localeCompare(a.name, 'zh-CN'));

    return {
      success: true,
      bookName: targetBook,
      pairs: processedPairs,
      stories,
      summaries,
    };
  } catch (error) {
    return { success: false, message: error.message };
  }
}

/**
 * 防全灭 & 防关置顶拦截器：
 * 1) 禁止自动关闭永久 Pro (isPinned) 角色；
 * 2) 当前非置顶 Pro > 0 且本轮操作将使其变为 0 时拦截。
 */
export function shouldAbortChange(localData, ops) {
  const mode = SWITCHER_STATE.simpTradMode;
  const visiblePairs = (localData.pairs || []).filter((p) => {
    if (p.simpTrad === 'simp' && mode === 'trad') return false;
    if (p.simpTrad === 'trad' && mode === 'simp') return false;
    return true;
  });

  const currentNonPinnedProCount = visiblePairs.filter((p) => p.proEnabled && !p.isPinned).length;
  if (currentNonPinnedProCount === 0) return false;

  let nextNonPinnedProCount = currentNonPinnedProCount;
  const changes = {};
  ops.forEach((op) => {
    changes[op.uid] = op.enable;
  });

  let pinnedViolation = false;
  visiblePairs.forEach((p) => {
    if (
      p.isPinned &&
      p.proUid &&
      Object.prototype.hasOwnProperty.call(changes, p.proUid) &&
      changes[p.proUid] === false
    ) {
      console.log(`[WuWa Logic] 🛡️ 拦截：禁止关闭永久Pro角色 ${p.displayName}`);
      pinnedViolation = true;
      return;
    }
    if (p.proUid && Object.prototype.hasOwnProperty.call(changes, p.proUid) && !p.isPinned) {
      const willBeEnabled = changes[p.proUid];
      const isCurrentlyEnabled = p.proEnabled;
      if (isCurrentlyEnabled && !willBeEnabled) nextNonPinnedProCount--;
      else if (!isCurrentlyEnabled && willBeEnabled) nextNonPinnedProCount++;
    }
  });

  if (pinnedViolation) {
    console.log('[WuWa Logic] 🛡️ 拦截生效：检测到尝试关闭永久Pro角色，已忽略。');
    return true;
  }

  if (nextNonPinnedProCount === 0 && currentNonPinnedProCount > 0) {
    console.log('[WuWa Logic] 🛡️ 拦截生效：检测到所有非永久Pro角色即将离场，已忽略。');
    return true;
  }
  return false;
}
