/**
 * @file panel-tab-chars.js
 * @description 主控制面板「👥 角色」标签页渲染与交互：全员 Pro/Lite、全员处女/非处女、置顶 ⭐ 与手动队列管理
 */

import { escHtml } from '../../../shared/utils/dom.js';
import { SWITCHER_CONFIG } from '../data/config.js';
import {
  getJQ,
  toast,
  setByPath,
  getGlobalVars,
  updateGlobalVars,
} from '../core/host-env.js';
import { SWITCHER_STATE, currentData, uiHooks } from '../core/state.js';
import { scanAndPairEntries } from '../core/entry-scanner.js';
import {
  applyChanges,
  applyVirginUpdate,
  togglePinStatus,
} from '../core/worldbook-ops.js';
import { logicScanContext } from '../core/pro-queue-engine.js';
import { masterLoop } from '../core/master-loop.js';

function escSingleAttr(str) {
  return String(str || '').replace(/'/g, '&#39;');
}

function checkAutoLock() {
  if (SWITCHER_STATE.autoMode) {
    toast('warning', '⚠️ 自动模式下禁止全局批量操作，请使用角色单独按钮');
    return false;
  }
  return true;
}

function getVisibleCharPairs() {
  const mode = SWITCHER_STATE.simpTradMode;
  return (currentData.pairs || []).filter((p) => {
    if (p.simpTrad === 'simp' && mode === 'trad') return false;
    if (p.simpTrad === 'trad' && mode === 'simp') return false;
    return true;
  });
}

export function renderGlobalButtonsChars() {
  const $ = getJQ();
  if (!$) return;

  $('#wb-global-btns').html(`
    <button id='wb-global-pro' style='flex:1;background:${SWITCHER_CONFIG.colors.pro};color:white;border:none;padding:5px;border-radius:4px;cursor:pointer;font-weight:bold;opacity:0.9;font-size:12px;'>🚀 全部 Pro</button>
    <button id='wb-global-lite' style='flex:1;background:${SWITCHER_CONFIG.colors.lite};color:white;border:none;padding:5px;border-radius:4px;cursor:pointer;font-weight:bold;opacity:0.9;font-size:12px;'>🍃 全部 Lite</button>`);

  $('#wb-global-pro').on('click', async () => {
    if (!checkAutoLock()) return;
    const visible = getVisibleCharPairs();
    if (!visible.length) return toast('warning', '当前模式下没有可操作的角色词条');
    const ops = [];
    visible.forEach((i) => {
      if (i.proUid) ops.push({ uid: i.proUid, enable: true });
      if (i.liteUid) ops.push({ uid: i.liteUid, enable: false });
    });
    await applyChanges(visible[0].bookName, ops);
    toast('success', '全部 Pro 模式');
    uiHooks.loadDataAndRender();
  });

  $('#wb-global-lite').on('click', async () => {
    if (!checkAutoLock()) return;
    const visible = getVisibleCharPairs();
    if (!visible.length) return toast('warning', '当前模式下没有可操作的角色词条');
    const ops = [];
    visible.forEach((i) => {
      if (i.liteUid) ops.push({ uid: i.liteUid, enable: true });
      if (i.proUid) ops.push({ uid: i.proUid, enable: false });
    });
    await applyChanges(visible[0].bookName, ops);
    toast('success', '全部 Lite 模式');
    uiHooks.loadDataAndRender();
  });

  $('#wb-virgin-btns').html(`
    <button id='wb-global-virgin' style='flex:1;background:${SWITCHER_CONFIG.colors.virgin};color:white;border:none;padding:3px 6px;border-radius:4px;cursor:pointer;font-weight:bold;opacity:0.9;font-size:11px;'>🌸 全员处女</button>
    <button id='wb-global-nonvirgin' style='flex:1;background:${SWITCHER_CONFIG.colors.nonVirgin};color:white;border:none;padding:3px 6px;border-radius:4px;cursor:pointer;font-weight:bold;opacity:0.9;font-size:11px;'>👠 全员非处女</button>`);

  $('#wb-global-virgin').on('click', async () => {
    if (!currentData.pairs.length) return;
    const modifiable = currentData.pairs.filter((p) => p.virginModifiable);
    if (modifiable.length === 0) return toast('warning', '未找到包含“处女”设定的角色');
    await applyVirginUpdate(currentData.pairs[0].bookName, modifiable, true);
  });

  $('#wb-global-nonvirgin').on('click', async () => {
    if (!currentData.pairs.length) return;
    const modifiable = currentData.pairs.filter((p) => p.virginModifiable);
    if (modifiable.length === 0) return toast('warning', '未找到包含“处女”设定的角色');
    await applyVirginUpdate(currentData.pairs[0].bookName, modifiable, false);
  });
}

export function renderListChars() {
  const $ = getJQ();
  if (!$) return;
  const $list = $('#wb-switcher-list').empty();

  if (!currentData.pairs.length) {
    $list.html(
      `<div style='text-align:center;color:#718096;padding:20px;'>未找到 [Pro]/[Lite] 角色</div>`
    );
    return;
  }

  const visiblePairs = getVisibleCharPairs();

  visiblePairs.forEach((item, idx) => {
    const isPro = item.proEnabled && !item.liteEnabled;
    const isLite = !item.proEnabled && item.liteEnabled;
    const bothOff = !item.proEnabled && !item.liteEnabled && (item.proUid || item.liteUid);
    const rowOpacity = bothOff ? '0.4' : '1';
    const rowBg = bothOff ? 'rgba(255,255,255,0.02)' : 'rgba(255,255,255,0.05)';

    let virginBtnHtml = '';
    if (item.virginModifiable) {
      const vColor = item.isVirgin
        ? SWITCHER_CONFIG.colors.virgin
        : SWITCHER_CONFIG.colors.nonVirgin;
      const vText = item.isVirgin ? '🌸' : '👠';
      virginBtnHtml = `<button class='wb-btn-virgin' data-idx='${idx}' style='background:${vColor};color:white;border:none;padding:5px 6px;border-radius:3px;cursor:pointer;font-size:12px;margin-right:5px;font-weight:bold;' title='${item.isVirgin ? '处女' : '非处女'}'>${vText}</button>`;
    }

    const pinIcon = item.isPinned ? '⭐' : '☆';
    const pinColor = item.isPinned ? '#ecc94b' : '#718096';

    $list.append(`<div class='wb-item-row' data-name='${escSingleAttr(item.displayName)}' style='display:flex;justify-content:space-between;align-items:center;padding:10px;background:${rowBg};border-radius:6px;border-left:3px solid transparent;opacity:${rowOpacity};'>
      <div style='display:flex;align-items:center;flex:1;overflow:hidden;margin-right:10px;'><span class='wb-btn-pin' data-core='${escSingleAttr(item.coreKey)}' style='cursor:pointer;color:${pinColor};margin-right:4px;font-size:14px;user-select:none;flex-shrink:0;' title='⭐永久Pro（不占名额，永不关闭）'>${pinIcon}</span><div style='font-weight:bold;color:#e2e8f0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;'>${escHtml(item.displayName)}</div></div>
      <div style='display:flex;align-items:center;'>
        ${virginBtnHtml}
        <div style='display:flex;gap:2px;background:#2d3748;padding:2px;border-radius:4px;'>
          <button class='wb-btn-pro' data-idx='${idx}' ${!item.proUid ? 'disabled' : ''} style='background:${isPro ? SWITCHER_CONFIG.colors.pro : 'transparent'};color:${isPro ? 'white' : '#a0aec0'};border:none;padding:5px 12px;border-radius:3px;cursor:pointer;font-size:12px;transition:0.2s;'>Pro</button>
          <button class='wb-btn-lite' data-idx='${idx}' ${!item.liteUid ? 'disabled' : ''} style='background:${isLite ? SWITCHER_CONFIG.colors.lite : 'transparent'};color:${isLite ? 'white' : '#a0aec0'};border:none;padding:5px 12px;border-radius:3px;cursor:pointer;font-size:12px;transition:0.2s;'>Lite</button>
        </div>
      </div></div>`);
  });

  $list.find('.wb-btn-pin').on('click', function handlePinClick(e) {
    e.stopPropagation();
    togglePinStatus($(this).data('core'), masterLoop);
  });

  $list.find('.wb-btn-pro').on('click', async function handleProClick() {
    const i = visiblePairs[$(this).data('idx')];
    if (!i || i.isPinned) return;

    if (SWITCHER_STATE.autoMode) {
      if (i.proEnabled && !i.liteEnabled) {
        const globals = await getGlobalVars();
        const manualProChars = Array.isArray(globals.wuwa_manual_pro_chars)
          ? [...globals.wuwa_manual_pro_chars]
          : [];
        const tempLiteChars = Array.isArray(globals.wuwa_temp_lite_chars)
          ? [...globals.wuwa_temp_lite_chars]
          : [];
        const mIdx = manualProChars.indexOf(i.coreKey);
        if (mIdx > -1) manualProChars.splice(mIdx, 1);
        if (!tempLiteChars.includes(i.coreKey)) tempLiteChars.push(i.coreKey);

        await updateGlobalVars((v) => {
          setByPath(v, 'wuwa_manual_pro_chars', manualProChars);
          setByPath(v, 'wuwa_temp_lite_chars', tempLiteChars);
          return v;
        });
        await applyChanges(
          i.bookName,
          [
            { uid: i.liteUid, enable: true },
            i.proUid ? { uid: i.proUid, enable: false } : null,
          ].filter(Boolean)
        );
        $(this)
          .closest('.wb-item-row')
          .find('.wb-btn-pro')
          .css({ background: 'transparent', color: '#a0aec0' });
        $(this)
          .closest('.wb-item-row')
          .find('.wb-btn-lite')
          .css({ background: SWITCHER_CONFIG.colors.lite, color: 'white' });
        masterLoop();
        return;
      }

      const nonPinnedProCount = visiblePairs.filter((p) => p.proEnabled && !p.isPinned).length;
      const globals = await getGlobalVars();
      const maxProCount =
        globals.wuwa_max_pro_count !== undefined ? parseInt(globals.wuwa_max_pro_count, 10) : 3;
      const manualProChars = Array.isArray(globals.wuwa_manual_pro_chars)
        ? [...globals.wuwa_manual_pro_chars]
        : [];
      const tempLiteChars = Array.isArray(globals.wuwa_temp_lite_chars)
        ? [...globals.wuwa_temp_lite_chars]
        : [];

      if (nonPinnedProCount >= maxProCount) {
        toast(
          'warning',
          `⚠️ 已达到Pro上限(${maxProCount}个)，请先将其他角色切换为Lite，或修改设置中的最大上限`
        );
        return;
      }

      if (!manualProChars.includes(i.coreKey)) manualProChars.unshift(i.coreKey);
      const tIdx = tempLiteChars.indexOf(i.coreKey);
      if (tIdx > -1) tempLiteChars.splice(tIdx, 1);

      await updateGlobalVars((v) => {
        setByPath(v, 'wuwa_manual_pro_chars', manualProChars);
        setByPath(v, 'wuwa_temp_lite_chars', tempLiteChars);
        return v;
      });
    }

    await applyChanges(
      i.bookName,
      [
        { uid: i.proUid, enable: true },
        i.liteUid ? { uid: i.liteUid, enable: false } : null,
      ].filter(Boolean)
    );
    $(this)
      .closest('.wb-item-row')
      .find('.wb-btn-pro')
      .css({ background: SWITCHER_CONFIG.colors.pro, color: 'white' });
    $(this)
      .closest('.wb-item-row')
      .find('.wb-btn-lite')
      .css({ background: 'transparent', color: '#a0aec0' });

    if (SWITCHER_STATE.autoMode) {
      const rescan = await scanAndPairEntries();
      if (rescan.success) {
        const nonPinnedPros = rescan.pairs.filter((p) => p.proEnabled && !p.isPinned);
        const gb = await getGlobalVars();
        const maxPC = gb.wuwa_max_pro_count !== undefined ? parseInt(gb.wuwa_max_pro_count, 10) : 3;
        if (nonPinnedPros.length > maxPC) {
          console.log(`[WuWa Logic] ⚠️ 检测到Pro超限(${nonPinnedPros.length}/${maxPC})，触发淘汰...`);
          await logicScanContext({
            pairs: rescan.pairs,
            stories: rescan.stories,
            summaries: rescan.summaries,
          });
        }
      }
      masterLoop();
      uiHooks.loadDataAndRender();
    } else {
      await masterLoop();
    }
  });

  $list.find('.wb-btn-lite').on('click', async function handleLiteClick() {
    const i = visiblePairs[$(this).data('idx')];
    if (!i || i.isPinned) return;

    if (SWITCHER_STATE.autoMode) {
      const globals = await getGlobalVars();
      const manualProChars = Array.isArray(globals.wuwa_manual_pro_chars)
        ? [...globals.wuwa_manual_pro_chars]
        : [];
      const tempLiteChars = Array.isArray(globals.wuwa_temp_lite_chars)
        ? [...globals.wuwa_temp_lite_chars]
        : [];
      const mIdx = manualProChars.indexOf(i.coreKey);
      if (mIdx > -1) manualProChars.splice(mIdx, 1);
      if (!tempLiteChars.includes(i.coreKey)) tempLiteChars.push(i.coreKey);

      await updateGlobalVars((v) => {
        setByPath(v, 'wuwa_manual_pro_chars', manualProChars);
        setByPath(v, 'wuwa_temp_lite_chars', tempLiteChars);
        return v;
      });
    }

    await applyChanges(
      i.bookName,
      [
        { uid: i.liteUid, enable: true },
        i.proUid ? { uid: i.proUid, enable: false } : null,
      ].filter(Boolean)
    );
    $(this)
      .closest('.wb-item-row')
      .find('.wb-btn-pro')
      .css({ background: 'transparent', color: '#a0aec0' });
    $(this)
      .closest('.wb-item-row')
      .find('.wb-btn-lite')
      .css({ background: SWITCHER_CONFIG.colors.lite, color: 'white' });
    masterLoop();
  });

  $list.find('.wb-btn-virgin').on('click', async function handleVirginClick() {
    const i = visiblePairs[$(this).data('idx')];
    if (!i) return;
    await applyVirginUpdate(i.bookName, [i], !i.isVirgin);
  });
}
