/**
 * @file float-monitor.js
 * @description 实时监控悬浮窗 (#wb-float-monitor)：Liquid Glass 深浅双主题、1x/1.5x 缩放、原生 Pointer 拖拽、视口夹紧与批量渲染
 */

import { asElement, DisposableStore, escHtml } from '../../../shared/utils/dom.js';
import { getFloatColors } from '../data/config.js';
import { ensureWbStyles } from '../data/styles.js';
import { getHostDoc, getHostWin, getJQ, getMessageVars, toast, dispatchWorldbookState } from '../core/host-env.js';
import {
  SWITCHER_STATE,
  currentData,
  setCurrentData,
  runtimeState,
  saveSettings,
  saveWbUiDarkMode,
  saveWbUiSizeMode,
} from '../core/state.js';
import {
  matchSimpTradMode,
  getFullContextVar,
  getStoryDisplayText,
  getStoryActivationState,
  scanAndPairEntries,
} from '../core/entry-scanner.js';
import {
  ICON_CHEVRON_DOWN,
  ICON_CLOSE,
  ICON_LAMP_BLUE_SM,
  ICON_LAMP_GREEN_SM,
  ICON_MOON,
  ICON_SUN,
  buildLampSvg,
  getStrategyLampSvg,
} from './icons.js';

let floatStore = null;
let isDragging = false;

export function wbFloatViewport() {
  const W = getHostWin();
  try {
    const vv = W && W.visualViewport;
    if (vv && vv.width) {
      return { w: Math.round(vv.width), h: Math.round(vv.height) };
    }
  } catch {
    // ignore
  }
  return {
    w: (W && W.innerWidth) || 1280,
    h: (W && W.innerHeight) || 720,
  };
}

export function wbClampFloat() {
  const $ = getJQ();
  if (!$) return;
  const $el = $('#wb-float-monitor');
  if (!$el.length || !$el.is(':visible')) return;

  const vp = wbFloatViewport();
  const W = $el.outerWidth();
  const H = $el.outerHeight();
  const maxX = Math.max(0, vp.w - W);
  const maxY = Math.max(0, vp.h - H);
  const rect = $el[0].getBoundingClientRect();
  const nl = Math.max(0, Math.min(rect.left, maxX));
  const nt = Math.max(0, Math.min(rect.top, maxY));

  if (Math.round(nl) === Math.round(rect.left) && Math.round(nt) === Math.round(rect.top)) {
    return;
  }
  SWITCHER_STATE.floatPos = { top: `${nt}px`, left: `${nl}px` };
  $el.css({ top: `${nt}px`, left: `${nl}px` });
  saveSettings();
}

export function syncPanelThemeDom() {
  const $ = getJQ();
  if (!$) return;
  const theme = SWITCHER_STATE.uiDarkMode ? 'dark' : 'light';
  $('#wb-switcher-panel').attr('data-theme', theme);
  $('#wb-switcher-backdrop').attr('data-theme', theme);
  const $btn = $('#wb-theme-toggle');
  if ($btn.length) {
    $btn.html(SWITCHER_STATE.uiDarkMode ? ICON_SUN : ICON_MOON);
    $btn.attr('title', SWITCHER_STATE.uiDarkMode ? '切换浅色模式' : '切换深色模式');
    $btn.attr('aria-label', SWITCHER_STATE.uiDarkMode ? '切换浅色模式' : '切换深色模式');
  }
}

export async function refreshFloatingWindowContent(
  cachedData = null,
  cachedScanText = undefined,
  cachedDisplayText = undefined
) {
  const $ = getJQ();
  if (!$) return;
  const autoOn = Boolean(SWITCHER_STATE.autoMode);
  $('#wb-float-monitor .wb-float-status-dot')
    .toggleClass('is-auto', autoOn)
    .html(buildLampSvg(autoOn ? 'green' : 'blue', 10));
  const $listEl = $('#wb-float-list');
  if (!$listEl.length) return;

  let data = cachedData;
  if (!data || !Array.isArray(data.pairs) || data.pairs.length === 0) {
    const res = await scanAndPairEntries();
    if (!res.success) return;
    setCurrentData(res);
    data = currentData;
  }

  let scanText = cachedScanText;
  let displayText = cachedDisplayText;
  if (scanText === undefined || displayText === undefined) {
    const msgVars = await getMessageVars(-1);
    if (scanText === undefined) scanText = await getFullContextVar(msgVars);
    if (displayText === undefined) displayText = await getStoryDisplayText(msgVars);
  }

  const proList = (data.pairs || []).filter((p) => p.proEnabled);
  const fmode = SWITCHER_STATE.simpTradMode;

  const activeStories = (data.stories || [])
    .filter((s) => s.enabled && matchSimpTradMode(s.simpTrad, fmode))
    .map((s) => ({ item: s, st: getStoryActivationState(s, scanText, displayText) }))
    .filter((x) => x.st.active);
  const activeSummaries = (data.summaries || [])
    .filter((s) => s.enabled && matchSimpTradMode(s.simpTrad, fmode))
    .map((s) => ({ item: s, st: getStoryActivationState(s, scanText, displayText) }))
    .filter((x) => x.st.active);

  const parts = [];
  if (proList.length > 0) {
    parts.push(`<div class='wb-float-sec'>${ICON_LAMP_GREEN_SM}<span>Pro (${proList.length})</span></div>`);
    const COLLAPSED_MAX = 4;
    const EXPANDED_MAX = 8;
    const maxShow = runtimeState.floatProExpanded ? EXPANDED_MAX : COLLAPSED_MAX;
    for (const p of proList.slice(0, maxShow)) {
      parts.push(`<div class='wb-float-item is-pro'>${ICON_LAMP_GREEN_SM}<span class='wb-float-item-txt'>${escHtml(p.displayName)}</span></div>`);
    }
    if (proList.length > maxShow) {
      parts.push(`<div class='wb-float-more'>另有 ${proList.length - maxShow} 项</div>`);
    }
    if (proList.length > COLLAPSED_MAX) {
      const toggleText = runtimeState.floatProExpanded ? '收起' : '展开全部';
      parts.push(
        `<div class='wb-float-toggle-expand' data-action='float-expand'>${toggleText}</div>`
      );
    }
  } else {
    parts.push(`<div class='wb-float-empty'>暂无 Pro 角色</div>`);
  }

  if (activeStories.length > 0) {
    const storySecLamp = activeStories.some((x) => x.st.mode !== 'green') ? ICON_LAMP_BLUE_SM : ICON_LAMP_GREEN_SM;
    parts.push(`<div class='wb-float-sec'>${storySecLamp}<span>剧情 (${activeStories.length})</span></div>`);
    for (const { item: s, st } of activeStories) {
      const mode = st.mode || 'green';
      parts.push(
        `<div class='wb-float-item' data-mode='${mode}'>${getStrategyLampSvg(mode, 14)}<span class='wb-float-item-txt'>${escHtml(s.name.replace('✍️', '').trim())}</span></div>`
      );
    }
  }

  if (activeSummaries.length > 0) {
    const sumSecLamp = activeSummaries.some((x) => x.st.mode !== 'green') ? ICON_LAMP_BLUE_SM : ICON_LAMP_GREEN_SM;
    parts.push(`<div class='wb-float-sec'>${sumSecLamp}<span>梗概 (${activeSummaries.length})</span></div>`);
    for (const { item: s, st } of activeSummaries) {
      const mode = st.mode || 'green';
      parts.push(
        `<div class='wb-float-item' data-mode='${mode}'>${getStrategyLampSvg(mode, 14)}<span class='wb-float-item-txt'>${escHtml(s.name.replace(/🎬\uFE0F?/g, '').trim())}</span></div>`
      );
    }
  }

  $listEl.html(parts.join(''));
}

function bindPointerDrag(store, rootEl) {
  const W = getHostWin();
  const doc = getHostDoc();
  if (!rootEl || !W || !doc) return;

  let activePtrId = null;
  let startX = 0;
  let startY = 0;
  let origLeft = 0;
  let origTop = 0;
  let moved = false;

  const stopDrag = () => {
    if (activePtrId === null) return;
    activePtrId = null;
    if (moved) {
      const rect = rootEl.getBoundingClientRect();
      SWITCHER_STATE.floatPos = { top: `${rect.top}px`, left: `${rect.left}px` };
      saveSettings();
      store.setTimeout(() => {
        isDragging = false;
      }, 60);
    } else {
      isDragging = false;
    }
  };

  store.listen(rootEl, 'pointerdown', (ev) => {
    const el = asElement(ev.target);
    if (el && el.closest('[data-action]')) return;
    if (ev.button !== undefined && ev.button !== 0) return;
    const rect = rootEl.getBoundingClientRect();
    activePtrId = ev.pointerId ?? 'mouse';
    startX = ev.clientX;
    startY = ev.clientY;
    origLeft = rect.left;
    origTop = rect.top;
    moved = false;
  });

  store.listen(doc, 'pointermove', (ev) => {
    if (activePtrId === null) return;
    if (ev.pointerId !== undefined && activePtrId !== 'mouse' && ev.pointerId !== activePtrId) return;
    const dx = ev.clientX - startX;
    const dy = ev.clientY - startY;
    if (!moved && Math.abs(dx) < 3 && Math.abs(dy) < 3) return;
    moved = true;
    isDragging = true;

    const vp = wbFloatViewport();
    const maxX = Math.max(0, vp.w - rootEl.offsetWidth);
    const maxY = Math.max(0, vp.h - rootEl.offsetHeight);
    const nl = Math.max(0, Math.min(origLeft + dx, maxX));
    const nt = Math.max(0, Math.min(origTop + dy, maxY));
    rootEl.style.left = `${nl}px`;
    rootEl.style.top = `${nt}px`;
  });

  store.listen(doc, 'pointerup', stopDrag);
  store.listen(doc, 'pointercancel', stopDrag);
}

export function createFloatingWindow() {
  const $ = getJQ();
  if (!$) return;
  ensureWbStyles();
  destroyFloatingWindow();

  const isLargeNow = SWITCHER_STATE.floatSizeMode === 'large';
  const sizeLabel = isLargeNow ? '1.5×' : '1×';
  const sizeTitle = isLargeNow ? '切换为标准悬浮窗 (1×)' : '切换为大悬浮窗 (1.5×)';
  const sc = isLargeNow ? 1.5 : 1;
  const theme = SWITCHER_STATE.uiDarkMode ? 'dark' : 'light';
  const FC = getFloatColors(SWITCHER_STATE.uiDarkMode);

  const cssVars = [
    `--wb-sc:${sc}`,
    `--wb-f-bg:${FC.bg}`,
    `--wb-f-border:${FC.border}`,
    `--wb-f-text:${FC.text}`,
    `--wb-f-head-bg:${FC.headBg}`,
    `--wb-f-head-text:${FC.headText}`,
    `--wb-f-head-border:${FC.headBorder}`,
    `--wb-f-sec-title:${FC.secTitle}`,
    `--wb-f-sec-border:${FC.secBorder}`,
    `--wb-f-pro-bg:${FC.itemProBg}`,
    `--wb-f-pro-text:${FC.itemProText}`,
    `--wb-f-item-bg:${FC.itemBg}`,
    `--wb-f-item-text:${FC.itemText}`,
    `--wb-f-more:${FC.more}`,
    `--wb-f-toggle:${FC.toggle}`,
    `--wb-f-empty:${FC.empty}`,
    `top:${SWITCHER_STATE.floatPos.top}`,
    `left:${SWITCHER_STATE.floatPos.left}`,
    `display:${SWITCHER_STATE.floatVisible ? 'block' : 'none'}`,
  ].join(';');

  const clsList = [];
  if (runtimeState.floatCollapsed) clsList.push('is-collapsed');
  if ($('#wb-switcher-panel').length > 0) clsList.push('wb-float-hidden-under-sheet');
  const clsAttr = clsList.length ? ` class='${clsList.join(' ')}'` : '';
  const expandTitle = runtimeState.floatCollapsed ? '展开悬浮窗' : '收起悬浮窗';

  const html =
    `<div id='wb-float-monitor'${clsAttr} data-theme='${theme}' style='${cssVars}'>` +
      `<div id='wb-float-header'>` +
        `<div class='wb-float-title'><span class='wb-float-status-dot${SWITCHER_STATE.autoMode ? ' is-auto' : ''}'>${buildLampSvg(SWITCHER_STATE.autoMode ? 'green' : 'blue', 10)}</span><span>世界书</span></div>` +
        `<div class='wb-float-actions'>` +
          `<span id='wb-float-expand-toggle' class='wb-float-act wb-float-act-expand' data-action='float-expand' aria-expanded='${runtimeState.floatCollapsed ? 'false' : 'true'}' title='${expandTitle}'>${ICON_CHEVRON_DOWN}</span>` +
          `<span id='wb-float-dark-toggle' class='wb-float-act wb-float-act-dark' data-action='float-dark' title='${SWITCHER_STATE.uiDarkMode ? '切换浅色模式' : '切换深色模式'}'>${SWITCHER_STATE.uiDarkMode ? ICON_SUN : ICON_MOON}</span>` +
          `<span id='wb-float-size-toggle' class='wb-float-act wb-float-act-size' data-action='float-size' title='${sizeTitle}'>${sizeLabel}</span>` +
          `<span id='wb-float-close' class='wb-float-act wb-float-act-close' data-action='float-close' title='隐藏悬浮窗'>${ICON_CLOSE}</span>` +
        `</div>` +
      `</div>` +
      `<div id='wb-float-list'></div>` +
    `</div>`;

  $('body').append(html);
  const rootEl = $('#wb-float-monitor')[0];
  floatStore = new DisposableStore();

  const W = getHostWin();
  if (W) {
    floatStore.listen(W, 'resize', wbClampFloat);
    if (W.visualViewport) {
      floatStore.listen(W.visualViewport, 'resize', wbClampFloat);
    }
  }

  bindPointerDrag(floatStore, rootEl);
  floatStore.delegateActions(rootEl, 'click', {
    'float-expand': (e, actionEl) => {
      if (isDragging) return;
      e.stopPropagation();
      e.preventDefault();
      if (actionEl && actionEl.id === 'wb-float-expand-toggle') {
        runtimeState.floatCollapsed = !runtimeState.floatCollapsed;
        rootEl.classList.toggle('is-collapsed', runtimeState.floatCollapsed);
        actionEl.setAttribute('aria-expanded', runtimeState.floatCollapsed ? 'false' : 'true');
        actionEl.title = runtimeState.floatCollapsed ? '展开悬浮窗' : '收起悬浮窗';
        wbClampFloat();
        return;
      }
      runtimeState.floatProExpanded = !runtimeState.floatProExpanded;
      refreshFloatingWindowContent(currentData);
    },
    'float-dark': async (e) => {
      if (isDragging) return;
      e.stopPropagation();
      e.preventDefault();
      SWITCHER_STATE.uiDarkMode = !SWITCHER_STATE.uiDarkMode;
      await saveWbUiDarkMode();
      createFloatingWindow();
      syncPanelThemeDom();
      toast('info', SWITCHER_STATE.uiDarkMode ? '已切换为深色模式' : '已切换为浅色模式');
    },
    'float-size': (e) => {
      if (isDragging) return;
      e.stopPropagation();
      e.preventDefault();
      SWITCHER_STATE.floatSizeMode = SWITCHER_STATE.floatSizeMode === 'large' ? 'small' : 'large';
      saveSettings();
      saveWbUiSizeMode();
      const isLarge = SWITCHER_STATE.floatSizeMode === 'large';
      createFloatingWindow();
      const $sizeBtn = $('#wb-float-size');
      if ($sizeBtn.length) {
        $sizeBtn.toggleClass('is-on', isLarge);
        $sizeBtn.attr('title', isLarge ? '切换为标准悬浮窗 (1×)' : '切换为大悬浮窗 (1.5×)');
        $sizeBtn.text(isLarge ? '1.5×' : '1×');
      }
      toast('info', isLarge ? '悬浮窗已切换为大尺寸 (1.5×)' : '悬浮窗已切换为标准尺寸 (1×)');
    },
    'float-close': (e) => {
      if (isDragging) return;
      e.stopPropagation();
      e.preventDefault();
      SWITCHER_STATE.floatVisible = false;
      saveSettings();
      $('#wb-float-monitor').hide();
      const $toggleFloat = $('#wb-toggle-float');
      if ($toggleFloat.length) {
        $toggleFloat.toggleClass('is-on', false).text('悬浮窗');
      }
      dispatchWorldbookState(SWITCHER_STATE);
    },
  });

  wbClampFloat();
  refreshFloatingWindowContent(currentData);
}

export function destroyFloatingWindow() {
  if (floatStore) {
    floatStore.dispose();
    floatStore = null;
  }
  isDragging = false;
  const $ = getJQ();
  if ($) {
    $('#wb-float-monitor').remove();
  }
}
