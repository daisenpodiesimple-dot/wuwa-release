/**
 * @file switcher-panel.js
 * @description 世界书控制主面板 (#wb-switcher-panel)：标签页路由、简繁切换、自动开关、Pro 上限设置与新手教程
 */

import { escHtml } from '../../../shared/utils/dom.js';
import {
  SWITCHER_CONFIG,
  TUTORIAL_KEY,
  TUTORIAL_TEXT,
  DETAIL_TEXT,
  buildSimpTradConfirmText,
} from '../data/config.js';
import {
  getHostWin,
  getJQ,
  toast,
  confirmDialog,
  promptDialog,
  alertDialog,
  getGlobalVars,
  assignGlobalVars,
} from '../core/host-env.js';
import {
  SWITCHER_STATE,
  setCurrentData,
  runtimeState,
  saveSettings,
  saveWbUiSizeMode,
  saveWbSimpTradMode,
} from '../core/state.js';
import { scanAndPairEntries } from '../core/entry-scanner.js';
import { executeSimpTradSwitch } from '../core/worldbook-ops.js';
import { masterLoop, turnOffAutoModeCleanup } from '../core/master-loop.js';
import { createFloatingWindow, wbClampFloat } from './float-monitor.js';
import {
  renderGlobalButtonsChars,
  renderListChars,
} from './panel-tab-chars.js';
import {
  renderGlobalButtonsStories,
  renderListStories,
  renderGlobalButtonsSummaries,
  renderListSummaries,
} from './panel-tab-stories.js';
import { renderOtherEntriesView } from './other-entries-tab.js';

function getStorage() {
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
    return getHostWin()?.localStorage || null;
  } catch {
    return null;
  }
}

export async function switchTab(view) {
  const $ = getJQ();
  if (!$) return;
  runtimeState.currentView = view;

  const active = { background: SWITCHER_CONFIG.colors.tabActive, color: 'white' };
  const inactive = { background: SWITCHER_CONFIG.colors.tabInactive, color: '#a0aec0' };

  $('#wb-tab-chars').css(view === 'chars' ? active : inactive);
  $('#wb-tab-stories').css(view === 'stories' ? active : inactive);
  $('#wb-tab-summaries').css(view === 'summaries' ? active : inactive);
  $('#wb-tab-others').css(view === 'others' ? active : inactive);

  if (view === 'others') {
    $('#wb-virgin-btns').hide();
    $('#wb-switcher-search').parent().hide();
    await renderOtherEntriesView();
    return;
  }

  $('#wb-global-btns').show();
  $('#wb-switcher-search').parent().show();
  $('#wb-switcher-list').css('display', '');

  if (view === 'chars') {
    $('#wb-virgin-btns').show();
    renderGlobalButtonsChars();
    const freshRes = await scanAndPairEntries();
    if (freshRes && freshRes.success) {
      setCurrentData(freshRes);
    }
    renderListChars();
  } else if (view === 'stories') {
    $('#wb-virgin-btns').hide();
    renderGlobalButtonsStories();
    await renderListStories();
  } else {
    $('#wb-virgin-btns').hide();
    renderGlobalButtonsSummaries();
    await renderListSummaries();
  }
}

export async function loadDataAndRender() {
  const $ = getJQ();
  if (!$) return;
  const result = await scanAndPairEntries();
  $('#wb-current-book-display')
    .text(result.bookName ? `当前绑定世界书: ${result.bookName}` : '⚠️ 未检测到绑定的世界书')
    .css('color', result.bookName ? '#63b3ed' : '#fc8181');

  if (result.success) {
    setCurrentData(result);
    await switchTab(runtimeState.currentView);
  } else {
    $('#wb-switcher-list').html(
      `<div style='text-align:center;color:#fc8181;padding:20px;'>${escHtml(result.message)}</div>`
    );
  }
}

export function refreshUIIfOpen() {
  const $ = getJQ();
  if (!$) return;
  if (runtimeState.currentView === 'others') return;
  if ($('#wb-switcher-panel').is(':visible')) {
    loadDataAndRender();
  }
}

export function createSwitcherPanel() {
  const $ = getJQ();
  if (!$) return;
  $('#wb-switcher-panel').remove();

  const autoBtnText = SWITCHER_STATE.autoMode ? '🔄 自动: ON' : '🔄 自动: OFF';
  const autoBtnColor = SWITCHER_STATE.autoMode
    ? SWITCHER_CONFIG.colors.pro
    : SWITCHER_CONFIG.colors.inactive;
  const isLarge = SWITCHER_STATE.floatSizeMode === 'large';

  const html = `
    <div id='wb-switcher-panel' style='position:fixed;top:5%;left:50%;transform:translateX(-50%);width:400px;max-width:90vw;max-height:90vh;background:${SWITCHER_CONFIG.colors.bg};border:1px solid ${SWITCHER_CONFIG.colors.border};border-radius:10px;z-index:9999;display:flex;flex-direction:column;box-shadow:0 10px 25px rgba(0,0,0,0.5);font-family:sans-serif;color:#e2e8f0;'>
      <div style='padding:15px;border-bottom:1px solid ${SWITCHER_CONFIG.colors.border};display:flex;justify-content:space-between;align-items:center;'>
        <h3 style='margin:0;font-size:16px;font-weight:bold;'>WuWa 世界书控制</h3>
        <div style='display:flex;align-items:center;gap:8px;'>
          <button id='wb-simp-trad-toggle' style='background:rgba(159,122,234,0.3);color:#d6bcfa;border:1px solid #9f7aea;padding:4px 10px;border-radius:4px;cursor:pointer;font-size:12px;font-weight:bold;white-space:nowrap;'>${SWITCHER_STATE.simpTradMode === 'simp' ? '🌙赛博：简' : '🌙電馭：繁'}</button>
          <button id='wb-switcher-close' style='background:transparent;border:none;color:#a0aec0;cursor:pointer;font-size:18px;'>✕</button>
        </div>
      </div>
      <div style='display:flex;border-bottom:1px solid ${SWITCHER_CONFIG.colors.border};'>
        <button id='wb-tab-chars' style='flex:1;padding:10px;white-space:nowrap;font-size:clamp(11px,2.8vw,14px);background:${SWITCHER_CONFIG.colors.tabActive};color:white;border:none;cursor:pointer;font-weight:bold;'>👥 角色</button>
        <button id='wb-tab-stories' style='flex:1;padding:10px;white-space:nowrap;font-size:clamp(11px,2.8vw,14px);background:${SWITCHER_CONFIG.colors.tabInactive};color:#a0aec0;border:none;cursor:pointer;font-weight:bold;'>✍️ 剧情</button>
        <button id='wb-tab-summaries' style='flex:1;padding:10px;white-space:nowrap;font-size:clamp(11px,2.8vw,14px);background:${SWITCHER_CONFIG.colors.tabInactive};color:#a0aec0;border:none;cursor:pointer;font-weight:bold;'>🎬 梗概</button>
        <button id='wb-tab-others' style='flex:1;padding:10px;white-space:nowrap;font-size:clamp(11px,2.8vw,14px);background:transparent;color:#a0aec0;border:none;cursor:pointer;font-weight:bold;'>📖 条目</button>
      </div>
      <div style='padding:10px 15px;background:rgba(0,0,0,0.2);display:flex;flex-direction:column;gap:10px;'>
        <div style='display:flex;gap:5px;flex-wrap:nowrap;white-space:nowrap;overflow:hidden;'>
          <button id='wb-toggle-auto' style='flex:1;min-width:0;background:${autoBtnColor};color:white;border:none;padding:clamp(2px,1vw,5px);border-radius:4px;cursor:pointer;font-size:clamp(9px,2.5vw,12px);'>${autoBtnText}</button>
          <button id='wb-toggle-float' style='flex:1;min-width:0;background:#4a5568;color:white;border:none;padding:clamp(2px,1vw,5px);border-radius:4px;cursor:pointer;font-size:clamp(9px,2.5vw,12px);'>${SWITCHER_STATE.floatVisible ? '👁️ 隐藏' : '👁️ 悬浮'}</button>
          <button id='wb-float-size' style='flex:0.5;min-width:0;background:${isLarge ? '#e53e3e' : '#4a5568'};color:white;border:none;padding:clamp(2px,1vw,5px);border-radius:4px;cursor:pointer;font-size:clamp(9px,2.5vw,12px);' title='${isLarge ? '切换为小悬浮窗' : '切换为大悬浮窗 (1.5x)'}'>${isLarge ? '📏' : '📐'}</button>
          <button id='wb-settings-btn' style='flex:0.3;min-width:0;background:#4a5568;color:white;border:none;padding:clamp(2px,1vw,5px);border-radius:4px;cursor:pointer;font-size:clamp(9px,2.5vw,12px);' title='设置 Pro 数量上限'>⚙️</button>
          <button id='wb-info-btn' style='flex:0.3;min-width:0;background:#4a5568;color:white;border:none;padding:clamp(2px,1vw,5px);border-radius:4px;cursor:pointer;font-size:clamp(9px,2.5vw,12px);' title='逻辑说明'>ℹ️</button>
        </div>
        <div id='wb-current-book-display' style='font-size:12px;color:#63b3ed;text-align:center;'>正在检测...</div>
        <div style='position:relative;'>
          <input type='text' id='wb-switcher-search' placeholder='🔍 搜索...' style='width:100%;box-sizing:border-box;padding:8px 28px 8px 8px;border-radius:5px;border:1px solid ${SWITCHER_CONFIG.colors.border};background:#2d3748;color:white;'>
          <span id='wb-switcher-search-clear' style='display:none;position:absolute;right:9px;top:50%;transform:translateY(-50%);cursor:pointer;color:#718096;font-size:13px;line-height:1;user-select:none;'>✕</span>
        </div>
        <div id='wb-global-btns' style='display:flex;gap:10px;'></div>
        <div id='wb-virgin-btns' style='display:flex;gap:10px;'></div>
      </div>
      <div id='wb-switcher-list' style='flex:1;overflow-y:auto;padding:10px;display:flex;flex-direction:column;gap:5px;'><div style='text-align:center;color:#718096;padding:20px;'>加载中...</div></div>
      <div style='padding:8px;text-align:center;font-size:12px;color:#718096;border-top:1px solid ${SWITCHER_CONFIG.colors.border};'>点击按钮切换 • 自动保存</div>
    </div>`;

  $('body').append(html);
  $('#wb-switcher-close').on('click', () => $('#wb-switcher-panel').remove());

  $('#wb-simp-trad-toggle').on('click', async function handleSimpTradToggle() {
    const newMode = SWITCHER_STATE.simpTradMode === 'simp' ? 'trad' : 'simp';
    const newLabel = newMode === 'simp' ? '🌙赛博：简' : '🌙電馭：繁';
    if (!confirmDialog(buildSimpTradConfirmText(newMode))) return;

    SWITCHER_STATE.simpTradMode = newMode;
    saveSettings();
    saveWbSimpTradMode();
    $(this).text(newLabel);
    await executeSimpTradSwitch(newMode);
    setTimeout(() => loadDataAndRender(), 500);
  });

  $('#wb-switcher-search').on('input', function handleMainSearch() {
    const val = String($(this).val() || '').toLowerCase();
    $('#wb-switcher-search-clear').toggle(Boolean(val));
    $('.wb-item-row').each(function filterRow() {
      $(this).toggle(String($(this).data('name') || '').toLowerCase().includes(val));
    });
  });

  $('#wb-switcher-search-clear').on('click', () => {
    const $inp = $('#wb-switcher-search');
    $inp.val('').trigger('input');
    try {
      $inp.focus();
    } catch {
      // ignore
    }
  });

  $('#wb-tab-chars').on('click', () => switchTab('chars'));
  $('#wb-tab-stories').on('click', () => switchTab('stories'));
  $('#wb-tab-summaries').on('click', () => switchTab('summaries'));
  $('#wb-tab-others').on('click', () => switchTab('others'));

  $('#wb-toggle-float').on('click', function handleToggleFloat() {
    SWITCHER_STATE.floatVisible = !SWITCHER_STATE.floatVisible;
    saveSettings();
    $('#wb-float-monitor').toggle(SWITCHER_STATE.floatVisible);
    if (SWITCHER_STATE.floatVisible) wbClampFloat();
    $(this).text(SWITCHER_STATE.floatVisible ? '👁️ 隐藏' : '👁️ 悬浮');
  });

  $('#wb-float-size').on('click', function handleFloatSize() {
    SWITCHER_STATE.floatSizeMode = SWITCHER_STATE.floatSizeMode === 'large' ? 'small' : 'large';
    saveSettings();
    saveWbUiSizeMode();
    const nextLarge = SWITCHER_STATE.floatSizeMode === 'large';
    createFloatingWindow();
    $(this)
      .css('background', nextLarge ? '#e53e3e' : '#4a5568')
      .attr('title', nextLarge ? '切换为小悬浮窗' : '切换为大悬浮窗 (1.5x)')
      .text(nextLarge ? '📏' : '📐');
    toast('info', nextLarge ? '悬浮窗已切换为大模式 (1.5x)' : '悬浮窗已切换为小模式');
  });

  $('#wb-toggle-auto').on('click', async function handleToggleAuto() {
    SWITCHER_STATE.autoMode = !SWITCHER_STATE.autoMode;
    saveSettings();
    $(this)
      .text(SWITCHER_STATE.autoMode ? '🔄 自动: ON' : '🔄 自动: OFF')
      .css(
        'background',
        SWITCHER_STATE.autoMode ? SWITCHER_CONFIG.colors.pro : SWITCHER_CONFIG.colors.inactive
      );

    if (SWITCHER_STATE.autoMode) {
      toast('info', '自动模式已开启');
      masterLoop();
    } else {
      await turnOffAutoModeCleanup();
      toast('info', '自动模式已关闭');
    }
  });

  $('#wb-settings-btn').on('click', async () => {
    let currentMax = 3;
    try {
      const globals = await getGlobalVars();
      if (globals.wuwa_max_pro_count !== undefined) {
        currentMax = parseInt(globals.wuwa_max_pro_count, 10);
      }
    } catch {
      // ignore
    }

    const input = promptDialog(
      '⚙️ 请输入同时存在的最大 Pro 词条数量:\n(注意：⭐永久Pro不占名额；该上限仅对"环境在场"扫描生效，不会拦截开场指令。)',
      String(currentMax)
    );
    if (input !== null) {
      const parsed = parseInt(input, 10);
      if (!Number.isNaN(parsed) && parsed >= 0) {
        try {
          await assignGlobalVars({ wuwa_max_pro_count: parsed });
          toast('success', `已保存最大 Pro 词条数量为: ${parsed}`);
          if (SWITCHER_STATE.autoMode) masterLoop();
        } catch (e) {
          toast('error', '保存配置失败: ' + e.message);
        }
      } else {
        toast('warning', '请输入有效的数字');
      }
    }
  });

  const store = getStorage();
  if (store && !store.getItem(TUTORIAL_KEY)) {
    setTimeout(() => {
      alertDialog(TUTORIAL_TEXT);
      try {
        store.setItem(TUTORIAL_KEY, '1');
      } catch {
        // ignore
      }
    }, 500);
  }

  $('#wb-info-btn').on('click', () => {
    alertDialog(TUTORIAL_TEXT + DETAIL_TEXT);
  });

  loadDataAndRender();
}

export function destroySwitcherPanel() {
  const $ = getJQ();
  if ($) {
    $('#wb-switcher-panel').remove();
  }
}
