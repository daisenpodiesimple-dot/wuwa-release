/**
 * @file float-monitor.js
 * @description 实时监控悬浮窗 (#wb-float-monitor)：深浅色、1x/1.5x 缩放、拖拽保存、视口夹紧与 Pro/剧情/梗概状态展示
 */

import { escHtml } from '../../../shared/utils/dom.js';
import { getFloatColors } from '../data/config.js';
import { getHostWin, getJQ, toast } from '../core/host-env.js';
import {
  SWITCHER_STATE,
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

export async function refreshFloatingWindowContent() {
  const $ = getJQ();
  if (!$) return;

  const res = await scanAndPairEntries();
  if (!res.success) return;

  setCurrentData(res);

  const proList = res.pairs.filter((p) => p.proEnabled);
  const scanText = await getFullContextVar();
  const displayText = await getStoryDisplayText();
  const fmode = SWITCHER_STATE.simpTradMode;

  const activeStories = res.stories.filter(
    (s) =>
      s.enabled &&
      matchSimpTradMode(s.simpTrad, fmode) &&
      getStoryActivationState(s, scanText, displayText).active
  );
  const activeSummaries = res.summaries.filter(
    (s) =>
      s.enabled &&
      matchSimpTradMode(s.simpTrad, fmode) &&
      getStoryActivationState(s, scanText, displayText).active
  );

  const $listEl = $('#wb-float-list');
  if (!$listEl.length) return;
  $listEl.empty();

  const sc = SWITCHER_STATE.floatSizeMode === 'large' ? 1.5 : 1;
  const fs9 = Math.round(9 * sc);
  const fs8 = Math.round(8 * sc);
  const pad13 = `${Math.round(1 * sc)}px ${Math.round(3 * sc)}px`;
  const FC = getFloatColors(SWITCHER_STATE.uiDarkMode);

  if (proList.length > 0) {
    $listEl.append(
      `<div style='font-size:${fs9}px;color:${FC.secTitle};font-weight:bold;border-bottom:1px dashed ${FC.secBorder};padding-bottom:1px;margin-bottom:1px;'>🟢 Pro(${proList.length})</div>`
    );
    const COLLAPSED_MAX = 4;
    const EXPANDED_MAX = 8;
    const maxShow = runtimeState.floatProExpanded ? EXPANDED_MAX : COLLAPSED_MAX;
    const showList = proList.slice(0, maxShow);
    showList.forEach((p) => {
      $listEl.append(
        `<div style='padding:${pad13};background:${FC.itemProBg};border-left:2px solid #48bb78;border-radius:2px;color:${FC.itemProText};overflow:hidden;text-overflow:ellipsis;white-space:nowrap;margin-bottom:1px;font-size:${fs9}px;'>${escHtml(p.displayName)}</div>`
      );
    });

    if (proList.length > maxShow) {
      $listEl.append(
        `<div style='padding:${pad13};color:${FC.more};font-size:${fs8}px;font-style:italic;'>+${proList.length - maxShow}</div>`
      );
    }

    if (proList.length > COLLAPSED_MAX) {
      const toggleText = runtimeState.floatProExpanded ? '收起 ▲' : '展开 ▼';
      $listEl.append(
        `<div class='wb-float-toggle-expand' style='padding:${pad13};color:${FC.toggle};font-size:${fs8}px;text-align:center;cursor:pointer;user-select:none;'>${toggleText}</div>`
      );
    }
  } else {
    $listEl.append(
      `<div style='font-size:${fs9}px;color:${FC.empty};text-align:center;padding:3px;'>无Pro</div>`
    );
  }

  if (activeStories.length > 0) {
    $listEl.append(
      `<div style='font-size:${fs9}px;color:${FC.secTitle};font-weight:bold;border-bottom:1px dashed ${FC.secBorder};padding-bottom:1px;margin-bottom:1px;margin-top:3px;'>✍️ 剧情(${activeStories.length})</div>`
    );
    activeStories.forEach((s) => {
      const stState = getStoryActivationState(s, scanText, displayText);
      const isAutoOrTemp = stState.mode === 'autoBlue' || stState.mode === 'tempBlue';
      const icon =
        stState.mode === 'manualBlue' ? '🔵' : isAutoOrTemp ? '🔷' : '⚡';
      const borderColor =
        stState.mode === 'manualBlue'
          ? '#63b3ed'
          : stState.mode === 'tempBlue'
            ? '#38bdf8'
            : stState.mode === 'autoBlue'
              ? '#4fd1e0'
              : '#ecc94b';
      $listEl.append(
        `<div style='padding:${pad13};background:${FC.itemBg};border-left:2px solid ${borderColor};border-radius:2px;color:${FC.itemText};overflow:hidden;text-overflow:ellipsis;white-space:nowrap;margin-bottom:1px;font-size:${fs9}px;'>${icon}${escHtml(s.name.replace('✍️', '').trim())}</div>`
      );
    });
  }

  if (activeSummaries.length > 0) {
    $listEl.append(
      `<div style='font-size:${fs9}px;color:${FC.secTitle};font-weight:bold;border-bottom:1px dashed ${FC.secBorder};padding-bottom:1px;margin-bottom:1px;margin-top:3px;'>🎬 梗概(${activeSummaries.length})</div>`
    );
    activeSummaries.forEach((s) => {
      const stState = getStoryActivationState(s, scanText, displayText);
      const isAutoOrTemp = stState.mode === 'autoBlue' || stState.mode === 'tempBlue';
      const icon =
        stState.mode === 'manualBlue' ? '🔵' : isAutoOrTemp ? '🔷' : '⚡';
      const sumBorderColor =
        stState.mode === 'manualBlue'
          ? '#63b3ed'
          : stState.mode === 'tempBlue'
            ? '#38bdf8'
            : stState.mode === 'autoBlue'
              ? '#4fd1e0'
              : '#9f7aea';
      $listEl.append(
        `<div style='padding:${pad13};background:${FC.itemBg};border-left:2px solid ${sumBorderColor};border-radius:2px;color:${FC.itemText};overflow:hidden;text-overflow:ellipsis;white-space:nowrap;margin-bottom:1px;font-size:${fs9}px;'>${icon}${escHtml(s.name.replace(/🎬\uFE0F?/g, '').trim())}</div>`
      );
    });
  }

  $listEl
    .off('click.proexpand')
    .on('click.proexpand', '.wb-float-toggle-expand', (e) => {
      e.stopPropagation();
      e.preventDefault();
      runtimeState.floatProExpanded = !runtimeState.floatProExpanded;
      refreshFloatingWindowContent();
    });
}

export function createFloatingWindow() {
  const $ = getJQ();
  if (!$) return;

  $('#wb-float-monitor').remove();
  const isLargeNow = SWITCHER_STATE.floatSizeMode === 'large';
  const sizeIcon = isLargeNow ? '📏' : '📐';
  const sizeTitle = isLargeNow ? '切换为小悬浮窗' : '切换为大悬浮窗 (1.5x)';

  const sc = isLargeNow ? 1.5 : 1;
  const floatW = Math.round(115 * sc);
  const floatFs = Math.round(10 * sc);
  const headPad = `${Math.round(3 * sc)}px ${Math.round(4 * sc)}px`;
  const autoFs = Math.round(11 * sc);
  const closeFs = Math.round(12 * sc);
  const listPad = Math.round(3 * sc);
  const listMaxH = Math.round(180 * sc);
  const FC = getFloatColors(SWITCHER_STATE.uiDarkMode);

  const html = `
    <div id='wb-float-monitor' style='position:fixed;top:${SWITCHER_STATE.floatPos.top};left:${SWITCHER_STATE.floatPos.left};width:${floatW}px;background:${FC.bg};backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);border:1px solid ${FC.border};border-radius:6px;z-index:10001;display:${SWITCHER_STATE.floatVisible ? 'block' : 'none'};color:${FC.text};font-family:sans-serif;font-size:${floatFs}px;box-shadow:0 4px 10px rgba(0,0,0,0.5);overflow:hidden;user-select:none;cursor:move;touch-action:none;'>
      <div id='wb-float-header' style='background:${FC.headBg};background-image:linear-gradient(90deg,rgba(56,189,248,0.15),transparent);padding:${headPad};font-weight:bold;color:${FC.headText};border-bottom:1px solid ${FC.headBorder};display:flex;justify-content:space-between;align-items:center;'>
        <div style='display:flex;align-items:center;gap:3px;pointer-events:none;font-size:${Math.round(9 * sc)}px;'>
          <span>📡 实时监控</span>
        </div>
        <div style='display:flex;gap:6px;align-items:center;'>
          <span id='wb-float-dark-toggle' style='cursor:pointer;opacity:0.85;font-size:${Math.round(10 * sc)}px;transition:0.2s;' title='${SWITCHER_STATE.uiDarkMode ? '切换为浅色模式' : '切换为深色模式'}'>${SWITCHER_STATE.uiDarkMode ? '🌙' : '☀️'}</span>
          <span id='wb-float-size-toggle' style='cursor:pointer;opacity:0.85;font-size:${autoFs}px;transition:0.2s;' title='${sizeTitle}'>${sizeIcon}</span>
          <span id='wb-float-close' style='cursor:pointer;opacity:0.85;font-size:${closeFs}px;transition:0.2s;' title='关闭'>✕</span>
        </div>
      </div>
      <div id='wb-float-list' style='padding:${listPad}px;max-height:${listMaxH}px;overflow-y:auto;display:flex;flex-direction:column;gap:2px;'></div>
    </div>`;

  $('body').append(html);

  const W = getHostWin();
  if (W) {
    $(W).off('resize.wbFloat').on('resize.wbFloat', wbClampFloat);
    try {
      if (W.visualViewport) {
        W.visualViewport.removeEventListener('resize', wbClampFloat);
        W.visualViewport.addEventListener('resize', wbClampFloat);
      }
    } catch {
      // ignore
    }
  }

  wbClampFloat();
  refreshFloatingWindowContent();

  const $floatWin = $('#wb-float-monitor');
  let isDragging = false;

  if (typeof $floatWin.draggable === 'function') {
    $floatWin.draggable({
      cancel:
        '#wb-float-size-toggle, #wb-float-close, #wb-float-dark-toggle, .wb-float-toggle-expand',
      containment: 'window',
      start() {
        isDragging = true;
      },
      stop(_event, ui) {
        SWITCHER_STATE.floatPos = {
          top: `${ui.position.top}px`,
          left: `${ui.position.left}px`,
        };
        saveSettings();
        setTimeout(() => {
          isDragging = false;
        }, 100);
      },
    });
  }

  $('#wb-float-dark-toggle').on('click', async (e) => {
    if (isDragging) return;
    e.stopPropagation();
    e.preventDefault();
    SWITCHER_STATE.uiDarkMode = !SWITCHER_STATE.uiDarkMode;
    await saveWbUiDarkMode();
    createFloatingWindow();
    toast('info', SWITCHER_STATE.uiDarkMode ? '已切换为深色模式' : '已切换为浅色模式');
  });

  $('#wb-float-size-toggle').on('click', (e) => {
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
      $sizeBtn.css('background', isLarge ? '#e53e3e' : '#4a5568');
      $sizeBtn.attr('title', isLarge ? '切换为小悬浮窗' : '切换为大悬浮窗 (1.5x)');
      $sizeBtn.text(isLarge ? '📏' : '📐');
    }
    toast('info', isLarge ? '悬浮窗已切换为大模式 (1.5x)' : '悬浮窗已切换为小模式');
  });

  $('#wb-float-close').on('click', (e) => {
    if (isDragging) return;
    e.stopPropagation();
    e.preventDefault();
    SWITCHER_STATE.floatVisible = false;
    saveSettings();
    $('#wb-float-monitor').hide();
    $('#wb-toggle-float').text('👁️ 悬浮');
  });
}

export function destroyFloatingWindow() {
  const $ = getJQ();
  const W = getHostWin();
  if ($ && W) {
    try {
      $(W).off('resize.wbFloat');
    } catch {
      // ignore
    }
  }
  if (W) {
    try {
      if (W.visualViewport) {
        W.visualViewport.removeEventListener('resize', wbClampFloat);
      }
    } catch {
      // ignore
    }
  }
  if ($) {
    $('#wb-float-monitor').remove();
  }
}
