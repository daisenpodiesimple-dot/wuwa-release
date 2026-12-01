/**
 * @file worldbook-ops.js
 * @description 世界书条目开关/策略写入、轮末合并提交、简繁切换、MVU 简约同步、处女改写与置顶管理
 */

import {
  toast,
  setByPath,
  getGlobalVars,
  updateGlobalVars,
  getPrimaryWorldbookName,
  getWorldbookSafe,
  updateWorldbookQueued,
} from './host-env.js';
import { SWITCHER_STATE, currentData, uiHooks } from './state.js';
import {
  getEntryType,
  getSimpTradType,
  getMvuModeType,
  scanAndPairEntries,
} from './entry-scanner.js';

export async function applyChanges(bookName, targetOps, silent = false) {
  if (!targetOps || targetOps.length === 0) return;
  const uidMap = {};
  targetOps.forEach((op) => {
    uidMap[op.uid] = op.enable;
  });
  try {
    await updateWorldbookQueued(
      bookName,
      (entries) =>
        entries.map((e) =>
          Object.prototype.hasOwnProperty.call(uidMap, e.uid)
            ? { ...e, enabled: uidMap[e.uid] }
            : e
        ),
      { render: 'immediate' }
    );
    setTimeout(() => {
      uiHooks.refreshFloatingWindowContent();
      uiHooks.refreshUIIfOpen();
    }, 300);
    if (!silent) toast('info', `已更新 ${targetOps.length} 项条目状态`);
  } catch (e) {
    toast('error', '更新失败: ' + e.message);
  }
}

export async function applyStrategyChanges(bookName, strategyOps, silent = false) {
  if (!strategyOps || strategyOps.length === 0) return;
  const strategyMap = {};
  strategyOps.forEach((op) => {
    strategyMap[op.uid] = op.strategy;
  });
  try {
    await updateWorldbookQueued(
      bookName,
      (entries) =>
        entries.map((e) =>
          Object.prototype.hasOwnProperty.call(strategyMap, e.uid)
            ? { ...e, strategy: strategyMap[e.uid] }
            : e
        ),
      { render: 'immediate' }
    );
    if (!silent) {
      setTimeout(() => {
        uiHooks.refreshFloatingWindowContent();
        uiHooks.refreshUIIfOpen();
      }, 300);
      toast('info', `已更新 ${strategyOps.length} 项触发策略`);
    }
  } catch (e) {
    toast('error', '策略更新失败: ' + e.message);
  }
}

export async function flushRoundWorldbookPatch(roundWb) {
  if (!roundWb || (roundWb.enables.size === 0 && roundWb.strategies.size === 0)) return;
  const bookName =
    currentData.pairs && currentData.pairs.length > 0
      ? currentData.pairs[0].bookName
      : getPrimaryWorldbookName();
  if (!bookName) return;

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
    setTimeout(() => {
      uiHooks.refreshFloatingWindowContent();
      uiHooks.refreshUIIfOpen();
    }, 300);
  } catch (e) {
    console.error('[WuWa Logic] 心跳轮内世界书合并写入失败:', e);
  }
}

export async function executeSimpTradSwitch(targetMode, silent = false) {
  try {
    const targetBook = getPrimaryWorldbookName();
    if (!targetBook) {
      if (silent) return console.warn('[WuWa 简繁] 无绑定世界书，跳过切换');
      return toast('error', '未检测到绑定世界书');
    }

    const entries = await getWorldbookSafe(targetBook);
    if (!entries || entries.length === 0) {
      if (silent) return console.warn('[WuWa 简繁] 世界书为空，跳过切换');
      return toast('error', '世界书为空');
    }

    const ops = [];
    const enableMarker = targetMode === 'simp' ? '(简)' : '(繁)';

    entries.forEach((entry) => {
      const name = entry.name || '';
      const eSimpTrad = getSimpTradType(name);
      if (eSimpTrad !== 'none' && eSimpTrad !== targetMode) {
        ops.push({ uid: entry.uid, enable: false });
        return;
      }
      if (eSimpTrad === targetMode || (eSimpTrad === 'none' && name.includes(enableMarker))) {
        const type = getEntryType(name);
        if (type === 'pro') ops.push({ uid: entry.uid, enable: false });
        else if (type === 'lite') ops.push({ uid: entry.uid, enable: true });
        else ops.push({ uid: entry.uid, enable: true });
      }
    });

    const termEntry = entries.find(
      (e) =>
        e.name &&
        (e.name.includes('游戏术语表') ||
          e.name.includes('術語表') ||
          e.name.includes('術語糾正'))
    );
    if (targetMode === 'trad') {
      if (termEntry) {
        ops.push({ uid: termEntry.uid, enable: true });
        console.log('[WuWa 简繁] 🎮 已启用游戏术语表（繁体Cyberpunk术语）');
      } else {
        console.warn('[WuWa 简繁] ⚠️ 未找到"游戏术语表"条目');
      }
    } else if (termEntry) {
      ops.push({ uid: termEntry.uid, enable: false });
    }

    if (ops.length > 0) {
      await applyChanges(targetBook, ops, true);
      if (!silent) toast('success', `🌙 已切换至：${targetMode === 'simp' ? '简体词条' : '繁體詞條'}`);
    } else if (!silent) {
      toast('info', '未找到需要切换的简繁词条');
    }

    setTimeout(() => {
      uiHooks.loadDataAndRender();
      uiHooks.refreshFloatingWindowContent();
    }, 400);
  } catch (e) {
    toast('error', '简繁切换失败: ' + e.message);
  }
}

export async function cleanupSimpTradEntries(cachedEntries) {
  try {
    let actualMode = null;
    const myBook = getPrimaryWorldbookName();
    if (myBook) {
      const entries = cachedEntries || (await getWorldbookSafe(myBook));
      const termEntry = entries && entries.find((e) => e.name && e.name.includes('術語糾正'));
      if (termEntry) actualMode = termEntry.enabled ? 'trad' : 'simp';
    }

    const expectMode = SWITCHER_STATE.simpTradMode;
    if (actualMode && actualMode !== expectMode) {
      console.log(
        `[WuWa 简繁] 🔄 检测到模式不一致(世界书=${actualMode === 'simp' ? '简体' : '繁体'}, 期望=${expectMode === 'simp' ? '简体' : '繁体'})，执行全量修正`
      );
      await executeSimpTradSwitch(expectMode, true);
    }

    const scanRes = await scanAndPairEntries();
    return scanRes.success ? scanRes : null;
  } catch (e) {
    console.warn('[WuWa 简繁] 心跳清理失败:', e);
    return null;
  }
}

export async function executeMvuModeSwitch(targetMode, silent = true) {
  try {
    const targetBook = getPrimaryWorldbookName();
    if (!targetBook) {
      if (!silent) toast('error', '未检测到绑定世界书');
      return;
    }

    const entries = await getWorldbookSafe(targetBook);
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
      await applyChanges(targetBook, ops, true);
      console.log(`[WuWa MVU] 切换至 ${wantDefault ? '默认' : '精简'}模式，变更 ${ops.length} 条`);
    }

    setTimeout(() => {
      uiHooks.loadDataAndRender();
      uiHooks.refreshFloatingWindowContent();
    }, 400);
  } catch (e) {
    console.warn('[WuWa MVU] 切换失败:', e);
  }
}

export async function cleanupMvuModeEntries(cachedEntries) {
  try {
    let entries = cachedEntries;
    if (!entries) {
      const myBook = getPrimaryWorldbookName();
      if (!myBook) return;
      entries = await getWorldbookSafe(myBook);
    }
    if (!entries || entries.length === 0) return;

    let expectMinimal = SWITCHER_STATE.minimalMode;
    try {
      const g = await getGlobalVars();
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
    entries.forEach((entry) => {
      const m = getMvuModeType(entry.name || '');
      if (m === 'none') return;
      const shouldEnable = (m === 'default' && wantDefault) || (m === 'minimal' && !wantDefault);
      if (entry.enabled !== shouldEnable) needSwitch = true;
    });

    if (needSwitch) {
      console.log(
        `[WuWa MVU] 🔄 心跳检测到模式不一致，执行全量切换至 ${wantDefault ? '默认' : '精简'}模式`
      );
      await executeMvuModeSwitch(expectMode, true);
    }
  } catch (e) {
    console.warn('[WuWa MVU] 心跳同步失败:', e);
  }
}

export async function applyVirginUpdate(bookName, targetPairs, setVirgin) {
  if (!targetPairs || targetPairs.length === 0) return;
  const targetUids = new Set();
  targetPairs.forEach((p) => {
    if (p.proUid) targetUids.add(p.proUid);
    if (p.liteUid) targetUids.add(p.liteUid);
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

      const res = await scanAndPairEntries();
      if (res.success) {
        const pair = res.pairs.find((p) => p.coreKey === coreKey);
        if (pair && pair.proUid) {
          await applyChanges(
            pair.bookName,
            [
              { uid: pair.proUid, enable: true },
              pair.liteUid ? { uid: pair.liteUid, enable: false } : null,
            ].filter(Boolean),
            true
          );
        }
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
