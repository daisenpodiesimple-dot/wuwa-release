/**
 * @file panel-tab-chars.js
 * @description 主控制面板「角色」标签页批量渲染与委托交互：全员 Pro/Lite、处女/非处女、永久置顶与手动队列管理
 */

import { isValidUid } from '../../../shared/utils/common.js';
import { escHtml } from '../../../shared/utils/dom.js';
import {
  getJQ,
  toast,
  setByPath,
  getGlobalVars,
  updateGlobalVars,
} from '../core/host-env.js';
import { SWITCHER_STATE, currentData, uiHooks } from '../core/state.js';
import { matchSimpTradMode } from '../core/entry-scanner.js';
import {
  applyChanges,
  applyVirginUpdate,
  togglePinStatus,
} from '../core/worldbook-ops.js';
import { masterLoop } from '../core/master-loop.js';
import {
  ICON_LAMP_BLUE_SM,
  ICON_LAMP_GREEN_SM,
  ICON_LAMP_OFF_SM,
  ICON_STAR_OUTLINE,
  ICON_STAR_SOLID,
} from './icons.js';

let pairByCoreMap = new Map();
let cachedMaxPro = 3;

export function setWbCachedMaxPro(val) {
  const n = parseInt(val, 10);
  if (!Number.isNaN(n) && n >= 0) cachedMaxPro = n;
  return cachedMaxPro;
}

export function getWbCachedMaxPro() { return cachedMaxPro; }

export function highlightMatchHtml(text, query) {
  const raw = String(text ?? '');
  const q = String(query ?? '').trim();
  if (!q) return escHtml(raw);
  const low = raw.toLowerCase();
  const qLow = q.toLowerCase();
  let out = '';
  let pos = 0;
  let idx = low.indexOf(qLow, pos);
  while (idx !== -1) {
    if (idx > pos) out += escHtml(raw.slice(pos, idx));
    out += `<mark class='wb-hl'>${escHtml(raw.slice(idx, idx + q.length))}</mark>`;
    pos = idx + q.length;
    idx = low.indexOf(qLow, pos);
  }
  return out + escHtml(raw.slice(pos));
}

export function computeWbFooterSummary(maxPro = cachedMaxPro) {
  const visiblePairs = getVisibleCharPairs();
  const stories = currentData.stories || [];
  const summaries = currentData.summaries || [];
  if (!visiblePairs.length && !stories.length && !summaries.length) return '';
  const proCount = visiblePairs.filter((p) => p.proEnabled && !p.liteEnabled).length;
  const mode = SWITCHER_STATE.simpTradMode;
  let blueCount = 0;
  let greenCount = 0;
  for (const item of [...stories, ...summaries]) {
    if (!item?.enabled || !matchSimpTradMode(item.simpTrad, mode)) continue;
    if (item.strategy?.type === 'constant') blueCount += 1;
    else greenCount += 1;
  }
  return `角色 Pro ${proCount}/${maxPro} · 蓝灯 ${blueCount} · 绿灯 ${greenCount}`;
}

export function updateWbFooterSummary(matchCount = null) {
  const $ = getJQ();
  if (!$) return '';
  const summary = computeWbFooterSummary(cachedMaxPro);
  const text = matchCount !== null
    ? (summary ? `找到 ${matchCount} 项 · ${summary}` : `找到 ${matchCount} 项`)
    : (summary || '点击切换，变更自动保存');
  $('#wb-switcher-panel .wb-panel-foot').text(text);
  return text;
}

export function applySwitcherSearchFilter() {
  const $ = getJQ();
  if (!$) return;
  const rawVal = String($('#wb-switcher-search').val() || '');
  const trimmed = rawVal.trim();
  const qLow = trimmed.toLowerCase();
  $('#wb-switcher-search-clear').css('display', rawVal ? 'inline-flex' : 'none');
  let matched = 0;
  $('.wb-item-row').each(function filterRow() {
    const ok = !qLow || String($(this).data('name') || '').toLowerCase().includes(qLow);
    $(this).toggle(ok);
    if (ok) matched += 1;
    const titleEl = this.querySelector?.('.wb-item-name, .wb-story-title');
    if (titleEl) {
      const rawName = titleEl.getAttribute?.('data-raw-name') ?? titleEl.textContent ?? '';
      titleEl.innerHTML = highlightMatchHtml(rawName, trimmed);
    }
  });
  updateWbFooterSummary(qLow ? matched : null);
}

function checkAutoLock() {
  if (SWITCHER_STATE.autoMode) {
    toast('warning', '自动模式下禁止全局批量切换，请单独调整角色');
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

function updateRowSegVisual(actionEl, isPro) {
  const $ = getJQ();
  if (!$) return;
  const $row = $(actionEl).closest('.wb-item-row');
  $row.find('.wb-btn-pro').toggleClass('is-on', isPro);
  $row.find('.wb-btn-lite').toggleClass('is-on', !isPro);
  $row.find('.wb-char-lamp').html(isPro ? ICON_LAMP_GREEN_SM : ICON_LAMP_BLUE_SM);
}

async function updateAutoQueueVars(coreKey, toPro) {
  const globals = await getGlobalVars();
  const manualProChars = Array.isArray(globals.wuwa_manual_pro_chars)
    ? [...globals.wuwa_manual_pro_chars]
    : [];
  const tempLiteChars = Array.isArray(globals.wuwa_temp_lite_chars)
    ? [...globals.wuwa_temp_lite_chars]
    : [];

  if (toPro) {
    const maxProCount =
      globals.wuwa_max_pro_count !== undefined ? parseInt(globals.wuwa_max_pro_count, 10) : 3;
    const nonPinnedProCount = getVisibleCharPairs().filter((p) => p.proEnabled && !p.isPinned).length;
    if (nonPinnedProCount >= maxProCount) {
      toast(
        'warning',
        `已达 Pro 上限（${maxProCount} 个），请先将其他角色切回 Lite 或调高上限`
      );
      return null;
    }
    if (!manualProChars.includes(coreKey)) manualProChars.unshift(coreKey);
    const tIdx = tempLiteChars.indexOf(coreKey);
    if (tIdx > -1) tempLiteChars.splice(tIdx, 1);
  } else {
    const mIdx = manualProChars.indexOf(coreKey);
    if (mIdx > -1) manualProChars.splice(mIdx, 1);
    if (!tempLiteChars.includes(coreKey)) tempLiteChars.push(coreKey);
  }

  await updateGlobalVars((v) => {
    setByPath(v, 'wuwa_manual_pro_chars', manualProChars);
    setByPath(v, 'wuwa_temp_lite_chars', tempLiteChars);
    return v;
  });
  return { manualProChars, tempLiteChars };
}

async function handleSwitchCharMode(item, toPro, actionEl) {
  if (!item || item.isPinned) return;
  let nextQueue = null;
  if (SWITCHER_STATE.autoMode) {
    nextQueue = await updateAutoQueueVars(item.coreKey, toPro);
    if (!nextQueue) return;
  }

  const ops = [];
  if (toPro) {
    if (isValidUid(item.proUid)) ops.push({ uid: item.proUid, enable: true });
    if (isValidUid(item.liteUid)) ops.push({ uid: item.liteUid, enable: false });
  } else {
    if (isValidUid(item.liteUid)) ops.push({ uid: item.liteUid, enable: true });
    if (isValidUid(item.proUid)) ops.push({ uid: item.proUid, enable: false });
  }

  await applyChanges(item.bookName, ops, false, { skipUiRefresh: true });
  item.proEnabled = toPro;
  item.liteEnabled = !toPro;
  if (nextQueue) {
    const syncPairQueueFields = (pair) => {
      const mIdx = nextQueue.manualProChars.indexOf(pair.coreKey);
      pair.isManualPro = mIdx !== -1;
      pair.manualProIndex = mIdx;
      pair.isTempLite = nextQueue.tempLiteChars.includes(pair.coreKey);
    };
    syncPairQueueFields(item);
    for (const pair of currentData.pairs || []) {
      if (pair !== item) syncPairQueueFields(pair);
    }
  }
  updateRowSegVisual(actionEl, toPro);
  uiHooks.refreshFloatingWindowContent(currentData);
  uiHooks.updateFooterSummary?.();
  await masterLoop();
}

export function renderGlobalButtonsChars() {
  const $ = getJQ();
  if (!$) return;

  $('#wb-global-btns').html(
    `<button id='wb-global-pro' class='wb-gbtn wb-gbtn-pro' data-action='chars-all-pro'>全部 Pro</button>` +
      `<button id='wb-global-lite' class='wb-gbtn wb-gbtn-lite' data-action='chars-all-lite'>全部 Lite</button>`
  );

  $('#wb-virgin-btns').html(
    `<button id='wb-global-virgin' class='wb-vbtn wb-vbtn-virgin' data-action='chars-all-virgin'>全员处女</button>` +
      `<button id='wb-global-nonvirgin' class='wb-vbtn wb-vbtn-nonvirgin' data-action='chars-all-nonvirgin'>全员非处女</button>`
  );
}

export function renderListChars() {
  const $ = getJQ();
  if (!$) return;
  const $list = $('#wb-switcher-list');

  if (!currentData.pairs.length) {
    pairByCoreMap = new Map();
    $list.html(`<div class='wb-msg-muted'>未找到 [Pro]/[Lite] 角色词条</div>`);
    return;
  }

  const visiblePairs = getVisibleCharPairs();
  pairByCoreMap = new Map(visiblePairs.map((p) => [p.coreKey, p]));
  const q = String($('#wb-switcher-search').val() || '').trim();

  const parts = [];
  for (const item of visiblePairs) {
    const isPro = item.proEnabled && !item.liteEnabled;
    const isLite = !item.proEnabled && item.liteEnabled;
    const bothOff =
      !item.proEnabled && !item.liteEnabled && (isValidUid(item.proUid) || isValidUid(item.liteUid));
    const coreAttr = escHtml(item.coreKey);

    let virginBtnHtml = '';
    if (item.virginModifiable) {
      virginBtnHtml =
        `<button class='wb-btn-virgin${item.isVirgin ? ' is-virgin' : ''}' data-action='char-virgin' data-core='${coreAttr}' title='${item.isVirgin ? '当前：处女' : '当前：非处女'}'>` +
        `${item.isVirgin ? '处女' : '非处女'}</button>`;
    }

    const charLamp = isPro ? ICON_LAMP_GREEN_SM : isLite ? ICON_LAMP_BLUE_SM : ICON_LAMP_OFF_SM;

    parts.push(
      `<div class='wb-item-row${bothOff ? ' is-dim' : ''}' data-name='${escHtml(item.displayName)}'>` +
        `<div class='wb-item-left'>` +
          `<button type='button' class='wb-btn-pin${item.isPinned ? ' is-pinned' : ''}' data-action='char-pin' data-core='${coreAttr}' title='永久 Pro（不占名额，不自动关闭）' aria-label='永久 Pro'>${item.isPinned ? ICON_STAR_SOLID : ICON_STAR_OUTLINE}</button>` +
          `<span class='wb-char-lamp'>${charLamp}</span>` +
          `<div class='wb-item-name' data-raw-name='${escHtml(item.displayName)}'>${highlightMatchHtml(item.displayName, q)}</div>` +
        `</div>` +
        `<div class='wb-item-actions'>` +
          virginBtnHtml +
          `<div class='wb-seg-box'>` +
            `<button type='button' class='wb-seg-btn wb-btn-pro${isPro ? ' is-on' : ''}' data-action='char-pro' data-core='${coreAttr}' ${!isValidUid(item.proUid) ? 'disabled' : ''}>Pro</button>` +
            `<button type='button' class='wb-seg-btn wb-btn-lite${isLite ? ' is-on' : ''}' data-action='char-lite' data-core='${coreAttr}' ${!isValidUid(item.liteUid) ? 'disabled' : ''}>Lite</button>` +
          `</div>` +
        `</div>` +
      `</div>`
    );
  }

  $list.html(parts.join(''));
}

export function getCharsTabActions() {
  return {
    'chars-all-pro': async () => {
      if (!checkAutoLock()) return;
      const visible = getVisibleCharPairs();
      if (!visible.length) return toast('warning', '当前模式下没有可操作的角色词条');
      const ops = [];
      visible.forEach((i) => {
        if (isValidUid(i.proUid)) ops.push({ uid: i.proUid, enable: true });
        if (isValidUid(i.liteUid)) ops.push({ uid: i.liteUid, enable: false });
      });
      await applyChanges(visible[0].bookName, ops, false, { skipUiRefresh: true });
      toast('success', '已切换全部角色为 Pro');
      uiHooks.loadDataAndRender();
      uiHooks.refreshFloatingWindowContent();
    },
    'chars-all-lite': async () => {
      if (!checkAutoLock()) return;
      const visible = getVisibleCharPairs();
      if (!visible.length) return toast('warning', '当前模式下没有可操作的角色词条');
      const ops = [];
      visible.forEach((i) => {
        if (isValidUid(i.liteUid)) ops.push({ uid: i.liteUid, enable: true });
        if (isValidUid(i.proUid)) ops.push({ uid: i.proUid, enable: false });
      });
      await applyChanges(visible[0].bookName, ops, false, { skipUiRefresh: true });
      toast('success', '已切换全部角色为 Lite');
      uiHooks.loadDataAndRender();
      uiHooks.refreshFloatingWindowContent();
    },
    'chars-all-virgin': async () => {
      if (!currentData.pairs.length) return;
      const modifiable = currentData.pairs.filter((p) => p.virginModifiable);
      if (modifiable.length === 0) return toast('warning', '未找到包含处女设定的角色');
      await applyVirginUpdate(currentData.pairs[0].bookName, modifiable, true);
    },
    'chars-all-nonvirgin': async () => {
      if (!currentData.pairs.length) return;
      const modifiable = currentData.pairs.filter((p) => p.virginModifiable);
      if (modifiable.length === 0) return toast('warning', '未找到包含处女设定的角色');
      await applyVirginUpdate(currentData.pairs[0].bookName, modifiable, false);
    },
    'char-pin': (e, actionEl) => {
      e.stopPropagation();
      const coreKey = actionEl.getAttribute('data-core') || '';
      if (coreKey) togglePinStatus(coreKey, masterLoop);
    },
    'char-pro': async (_e, actionEl) => {
      const item = pairByCoreMap.get(actionEl.getAttribute('data-core') || '');
      if (!item || item.isPinned) return;
      const toPro = !(SWITCHER_STATE.autoMode && item.proEnabled && !item.liteEnabled);
      await handleSwitchCharMode(item, toPro, actionEl);
    },
    'char-lite': async (_e, actionEl) => {
      const item = pairByCoreMap.get(actionEl.getAttribute('data-core') || '');
      if (!item || item.isPinned) return;
      await handleSwitchCharMode(item, false, actionEl);
    },
    'char-virgin': async (_e, actionEl) => {
      const item = pairByCoreMap.get(actionEl.getAttribute('data-core') || '');
      if (!item) return;
      await applyVirginUpdate(item.bookName, [item], !item.isVirgin);
    },
  };
}
