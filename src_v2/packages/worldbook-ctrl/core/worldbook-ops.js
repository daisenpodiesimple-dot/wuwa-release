/**
 * @file worldbook-ops.js
 * @description 世界书条目开关/策略写入、轮末合并提交、简繁切换、MVU 简约同步、处女改写与置顶管理
 */

import { isValidUid } from '../../../shared/utils/common.js';
import {
  toast,
  setByPath,
  getGlobalVars,
  updateGlobalVars,
  getPrimaryWorldbookName,
  getWorldbookSafe,
  updateWorldbookQueued,
} from './host-env.js';
import { SWITCHER_STATE, currentData, runtimeState, uiHooks, scheduleUiRefresh } from './state.js';
import {
  getEntryType,
  getSimpTradType,
  getMvuModeType,
  scanAndPairEntries,
} from './entry-scanner.js';

function applyRoundPatchInMemory(roundWb) {
  for (const p of currentData.pairs || []) {
    if (isValidUid(p.proUid) && roundWb.enables.has(p.proUid)) {
      p.proEnabled = roundWb.enables.get(p.proUid);
    }
    if (isValidUid(p.liteUid) && roundWb.enables.has(p.liteUid)) {
      p.liteEnabled = roundWb.enables.get(p.liteUid);
    }
  }
  for (const item of [...(currentData.stories || []), ...(currentData.summaries || [])]) {
    if (roundWb.enables.has(item.uid)) {
      item.enabled = roundWb.enables.get(item.uid);
    }
    if (roundWb.strategies.has(item.uid)) {
      item.strategy = roundWb.strategies.get(item.uid);
    }
  }
}

export async function applyChanges(bookName, targetOps, silent = false, opts = {}) {
  if (runtimeState.disposed) return;
  if (!targetOps || targetOps.length === 0) return;
  const uidMap = new Map();
  targetOps.forEach((op) => {
    if (op && isValidUid(op.uid)) uidMap.set(op.uid, op.enable);
  });
  if (uidMap.size === 0) return;

  try {
    await updateWorldbookQueued(
      bookName,
      (entries) =>
        entries.map((e) => (uidMap.has(e.uid) ? { ...e, enabled: uidMap.get(e.uid) } : e)),
      { render: 'immediate' }
    );
    if (runtimeState.disposed) return;
    if (!opts.skipUiRefresh) {
      scheduleUiRefresh(300);
    }
    if (!silent) toast('info', `已更新 ${uidMap.size} 项条目状态`);
  } catch (e) {
    if (!runtimeState.disposed) toast('error', '更新失败: ' + e.message);
  }
}

export async function applyStrategyChanges(bookName, strategyOps, silent = false, opts = {}) {
  if (runtimeState.disposed) return;
  if (!strategyOps || strategyOps.length === 0) return;
  const strategyMap = new Map();
  strategyOps.forEach((op) => {
    if (op && isValidUid(op.uid)) strategyMap.set(op.uid, op.strategy);
  });
  if (strategyMap.size === 0) return;

  try {
    await updateWorldbookQueued(
      bookName,
      (entries) =>
        entries.map((e) =>
          strategyMap.has(e.uid) ? { ...e, strategy: strategyMap.get(e.uid) } : e
        ),
      { render: 'immediate' }
    );
    if (runtimeState.disposed) return;
    if (!silent && !opts.skipUiRefresh) {
      scheduleUiRefresh(300);
      toast('info', `已更新 ${strategyMap.size} 项触发策略`);
    }
  } catch (e) {
    if (!runtimeState.disposed) toast('error', '策略更新失败: ' + e.message);
  }
}

export async function flushRoundWorldbookPatch(roundWb) {
  if (runtimeState.disposed) return false;
  if (!roundWb || (roundWb.enables.size === 0 && roundWb.strategies.size === 0)) return false;
  const bookName =
    currentData.pairs && currentData.pairs.length > 0
      ? currentData.pairs[0].bookName
      : getPrimaryWorldbookName();
  if (!bookName) return false;

  try {
    await updateWorldbookQueued(
      bookName,
      (entries) =>
        entries.map((e) => {
          let out = e;
          if (roundWb.enables.has(e.uid)) {
            out = { ...out, enabled: roundWb.enables.get(e.uid) };
          }
          if (roundWb.strategies.has(e.uid)) {
            out = { ...out, strategy: roundWb.strategies.get(e.uid) };
          }
          return out;
        }),
      { render: 'immediate' }
    );
    if (runtimeState.disposed) return false;
    applyRoundPatchInMemory(roundWb);
    scheduleUiRefresh(300);
    return true;
  } catch (e) {
    console.error('[WuWa Logic] 心跳轮内世界书合并写入失败:', e);
    return false;
  }
}

function isCyberpunkTermEntry(name) {
  return Boolean(
    name &&
      (name.includes('游戏术语表') || name.includes('術語表') || name.includes('術語糾正'))
  );
}

export async function executeSimpTradSwitch(targetMode, silent = false, cachedEntries = null) {
  if (runtimeState.disposed) return;
  try {
    const targetBook = getPrimaryWorldbookName();
    if (!targetBook) {
      if (silent) return console.warn('[WuWa 简繁] 无绑定世界书，跳过切换');
      return toast('error', '未检测到绑定世界书');
    }

    const entries =
      Array.isArray(cachedEntries) && cachedEntries.length > 0
        ? cachedEntries
        : await getWorldbookSafe(targetBook);
    if (runtimeState.disposed) return;
    if (!entries || entries.length === 0) {
      if (silent) return console.warn('[WuWa 简繁] 世界书为空，跳过切换');
      return toast('error', '世界书为空');
    }

    const opsByUid = new Map();
    let termEntry = null;

    entries.forEach((entry) => {
      const name = entry.name || '';
      if (isCyberpunkTermEntry(name)) {
        if (!termEntry) termEntry = entry;
        return;
      }
      const eSimpTrad = getSimpTradType(name);
      if (eSimpTrad === 'none') return;
      if (eSimpTrad !== targetMode) {
        opsByUid.set(entry.uid, false);
        return;
      }
      const type = getEntryType(name);
      opsByUid.set(entry.uid, type !== 'pro');
    });

    if (targetMode === 'trad') {
      if (termEntry) {
        opsByUid.set(termEntry.uid, true);
        console.log('[WuWa 简繁] 🎮 已启用游戏术语表（繁体Cyberpunk术语）');
      } else {
        console.warn('[WuWa 简繁] ⚠️ 未找到"游戏术语表"条目');
      }
    } else if (termEntry) {
      opsByUid.set(termEntry.uid, false);
    }

    const ops = [...opsByUid.entries()].map(([uid, enable]) => ({ uid, enable }));
    if (ops.length > 0) {
      await applyChanges(targetBook, ops, true, { skipUiRefresh: true });
      if (runtimeState.disposed) return;
      if (!silent) toast('success', `🌙 已切换至：${targetMode === 'simp' ? '简体词条' : '繁體詞條'}`);
    } else if (!silent) {
      toast('info', '未找到需要切换的简繁词条');
    }

    if (runtimeState.disposed) return;
    scheduleUiRefresh(300, { loadPanel: true });
  } catch (e) {
    toast('error', '简繁切换失败: ' + e.message);
  }
}

export async function cleanupSimpTradEntries(cachedEntries = null, cachedGlobals = null) {
  if (runtimeState.disposed) return null;
  try {
    let entries = cachedEntries;
    const myBook = getPrimaryWorldbookName();
    if (!entries && myBook) {
      entries = await getWorldbookSafe(myBook);
      if (runtimeState.disposed) return null;
    }

    let actualMode = null;
    const termEntry = entries && entries.find((e) => e.name && e.name.includes('術語糾正'));
    if (termEntry) actualMode = termEntry.enabled ? 'trad' : 'simp';

    const expectMode = SWITCHER_STATE.simpTradMode;
    let switched = false;
    if (actualMode && actualMode !== expectMode) {
      console.log(
        `[WuWa 简繁] 🔄 检测到模式不一致(世界书=${actualMode === 'simp' ? '简体' : '繁体'}, 期望=${expectMode === 'simp' ? '简体' : '繁体'})，执行全量修正`
      );
      await executeSimpTradSwitch(expectMode, true, entries);
      if (runtimeState.disposed) return null;
      switched = true;
    }

    const scanRes = await scanAndPairEntries(switched ? null : entries, cachedGlobals);
    if (runtimeState.disposed) return null;
    return scanRes.success ? scanRes : null;
  } catch (e) {
    console.warn('[WuWa 简繁] 心跳清理失败:', e);
    return null;
  }
}

export async function executeMvuModeSwitch(targetMode, silent = true, cachedEntries = null) {
  if (runtimeState.disposed) return;
  try {
    const targetBook = getPrimaryWorldbookName();
    if (!targetBook) {
      if (!silent) toast('error', '未检测到绑定世界书');
      return;
    }

    const entries =
      Array.isArray(cachedEntries) && cachedEntries.length > 0
        ? cachedEntries
        : await getWorldbookSafe(targetBook);
    if (runtimeState.disposed) return;
    if (!entries || entries.length === 0) {
      if (!silent) toast('error', '世界书为空');
      return;
    }

    const wantDefault = targetMode === 'default';
    const ops = [];
    entries.forEach((entry) => {
      const m = getMvuModeType(entry.name || '');
      if (m === 'none') return;
      const shouldEnable = (m === 'default' && wantDefault) || (m === 'minimal' && !wantDefault);
      if (entry.enabled !== shouldEnable) {
        ops.push({ uid: entry.uid, enable: shouldEnable });
      }
    });

    if (ops.length > 0) {
      await applyChanges(targetBook, ops, true, { skipUiRefresh: true });
      if (runtimeState.disposed) return;
      console.log(`[WuWa MVU] 切换至 ${wantDefault ? '默认' : '精简'}模式，变更 ${ops.length} 条`);
      scheduleUiRefresh(300, { loadPanel: true });
    }
  } catch (e) {
    console.warn('[WuWa MVU] 切换失败:', e);
  }
}

export async function cleanupMvuModeEntries(cachedEntries = null, cachedGlobals = null) {
  if (runtimeState.disposed) return;
  try {
    let entries = cachedEntries;
    if (!entries) {
      const myBook = getPrimaryWorldbookName();
      if (!myBook) return;
      entries = await getWorldbookSafe(myBook);
      if (runtimeState.disposed) return;
    }
    if (!entries || entries.length === 0) return;

    let expectMinimal = SWITCHER_STATE.minimalMode;
    try {
      const g =
        cachedGlobals && typeof cachedGlobals === 'object' ? cachedGlobals : await getGlobalVars();
      if (runtimeState.disposed) return;
      const s = g && g.statusBarSettings;
      if (s && typeof s.minimalMode === 'boolean') {
        expectMinimal = s.minimalMode;
        SWITCHER_STATE.minimalMode = s.minimalMode;
      }
    } catch {
      // ignore
    }

    const expectMode = expectMinimal ? 'minimal' : 'default';
    const wantDefault = expectMode === 'default';

    let needSwitch = false;
    for (const entry of entries) {
      const m = getMvuModeType(entry.name || '');
      if (m === 'none') continue;
      const shouldEnable = (m === 'default' && wantDefault) || (m === 'minimal' && !wantDefault);
      if (entry.enabled !== shouldEnable) {
        needSwitch = true;
        break;
      }
    }

    if (needSwitch) {
      console.log(
        `[WuWa MVU] 🔄 心跳检测到模式不一致，执行全量切换至 ${wantDefault ? '默认' : '精简'}模式`
      );
      await executeMvuModeSwitch(expectMode, true, entries);
    }
  } catch (e) {
    console.warn('[WuWa MVU] 心跳同步失败:', e);
  }
}

export async function applyVirginUpdate(bookName, targetPairs, setVirgin) {
  if (!targetPairs || targetPairs.length === 0) return;
  const targetUids = new Set();
  targetPairs.forEach((p) => {
    if (isValidUid(p.proUid)) targetUids.add(p.proUid);
    if (isValidUid(p.liteUid)) targetUids.add(p.liteUid);
  });
  try {
    await updateWorldbookQueued(
      bookName,
      (entries) =>
        entries.map((entry) => {
          if (!targetUids.has(entry.uid)) return entry;
          const content = entry.content || '';
          let newContent = content;
          if (setVirgin) {
            if (content.includes('非处女')) newContent = content.replace(/非处女/g, '处女');
          } else if (/(?<!非)处女/.test(content)) {
            newContent = content.replace(/(?<!非)处女/g, '非处女');
          }
          return newContent !== content ? { ...entry, content: newContent } : entry;
        }),
      { render: 'immediate' }
    );
    toast('success', setVirgin ? '已更新为：处女 🌸' : '已更新为：非处女 👠');
    uiHooks.loadDataAndRender();
  } catch (e) {
    toast('error', '设定更新失败: ' + e.message);
  }
}

export async function togglePinStatus(coreKey, onAfterPin) {
  try {
    const globals = await getGlobalVars();
    const pinned = Array.isArray(globals.wuwa_pinned_chars) ? [...globals.wuwa_pinned_chars] : [];
    const idx = pinned.indexOf(coreKey);

    if (idx > -1) {
      pinned.splice(idx, 1);
      await updateGlobalVars((v) => {
        setByPath(v, 'wuwa_pinned_chars', pinned);
        return v;
      });
      toast('success', '已取消永久Pro ⭐');
    } else {
      pinned.unshift(coreKey);
      await updateGlobalVars((v) => {
        setByPath(v, 'wuwa_pinned_chars', pinned);
        return v;
      });

      const pair = (currentData.pairs || []).find((p) => p.coreKey === coreKey);
      if (pair && isValidUid(pair.proUid)) {
        const ops = [{ uid: pair.proUid, enable: true }];
        if (isValidUid(pair.liteUid)) ops.push({ uid: pair.liteUid, enable: false });
        await applyChanges(pair.bookName, ops, true, { skipUiRefresh: true });
      }
      toast('success', '已设为永久Pro ⭐（不占名额）');
    }

    await uiHooks.loadDataAndRender();
    if (SWITCHER_STATE.autoMode && typeof onAfterPin === 'function') {
      onAfterPin();
    }
  } catch (e) {
    toast('error', '永久Pro状态更新失败: ' + e.message);
  }
}
