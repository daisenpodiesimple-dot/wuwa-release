/**
 * @file switcher-panel.js
 * @description 世界书控制主面板 (#wb-switcher-panel)：标签页路由、简繁切换、自动开关、Pro 上限设置与委托绑定
 */

import { canHandlePanelKeyboard } from '../../../shared/utils/panel-keyboard.js';
import { readStorageString, writeStorageString } from '../../../shared/bridge/host.js';
import { asElement, DisposableStore, escHtml } from '../../../shared/utils/dom.js';
import {
  SWITCHER_CONFIG,
  TUTORIAL_KEY,
  TUTORIAL_TEXT,
  DETAIL_TEXT,
  buildSimpTradConfirmText,
} from '../data/config.js';
import { ensureWbStyles } from '../data/styles.js';
import {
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
  currentData,
  setCurrentData,
  clearOtherEntriesData,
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
  getCharsTabActions,
} from './panel-tab-chars.js';
import {
  renderGlobalButtonsStories,
  renderListStories,
  renderGlobalButtonsSummaries,
  renderListSummaries,
  getStoriesTabActions,
} from './panel-tab-stories.js';
import { renderOtherEntriesList, renderOtherEntriesView } from './other-entries-tab.js';
import { bindOtherSearchListener, getOtherTabActions } from './other-entries-events.js';

let panelStore = null;

export async function switchTab(view, { skipScan = false } = {}) {
  const $ = getJQ();
  if (!$) return;
  runtimeState.currentView = view;

  $('#wb-tab-chars').toggleClass('is-active', view === 'chars');
  $('#wb-tab-stories').toggleClass('is-active', view === 'stories');
  $('#wb-tab-summaries').toggleClass('is-active', view === 'summaries');
  $('#wb-tab-others').toggleClass('is-active', view === 'others');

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
    if (!skipScan && (!currentData.pairs || currentData.pairs.length === 0)) {
      const freshRes = await scanAndPairEntries();
      if (freshRes && freshRes.success) {
        setCurrentData(freshRes);
      }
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
    await switchTab(runtimeState.currentView, { skipScan: true });
  } else {
    $('#wb-switcher-list').html(
      `<div class='wb-msg-error'>${escHtml(result.message)}</div>`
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

function getMainPanelActions() {
  const $ = getJQ();
  return {
    'panel-close': () => destroySwitcherPanel(),
    'panel-simp-trad': async (_e, actionEl) => {
      const newMode = SWITCHER_STATE.simpTradMode === 'simp' ? 'trad' : 'simp';
      const newLabel = newMode === 'simp' ? '🌙赛博：简' : '🌙電馭：繁';
      if (!confirmDialog(buildSimpTradConfirmText(newMode))) return;

      SWITCHER_STATE.simpTradMode = newMode;
      saveSettings();
      saveWbSimpTradMode();
      actionEl.textContent = newLabel;
      await executeSimpTradSwitch(newMode);
    },
    'panel-search-clear': () => {
      if (!$) return;
      const $inp = $('#wb-switcher-search');
      $inp.val('').trigger('input');
      try {
        $inp.focus();
      } catch {
        // ignore
      }
    },
    'tab-chars': () => switchTab('chars'),
    'tab-stories': () => switchTab('stories'),
    'tab-summaries': () => switchTab('summaries'),
    'tab-others': () => switchTab('others'),
    'panel-toggle-float': (_e, actionEl) => {
      if (!$) return;
      SWITCHER_STATE.floatVisible = !SWITCHER_STATE.floatVisible;
      saveSettings();
      $('#wb-float-monitor').toggle(SWITCHER_STATE.floatVisible);
      if (SWITCHER_STATE.floatVisible) wbClampFloat();
      actionEl.textContent = SWITCHER_STATE.floatVisible ? '👁️ 隐藏' : '👁️ 悬浮';
    },
    'panel-float-size': (_e, actionEl) => {
      SWITCHER_STATE.floatSizeMode = SWITCHER_STATE.floatSizeMode === 'large' ? 'small' : 'large';
      saveSettings();
      saveWbUiSizeMode();
      const nextLarge = SWITCHER_STATE.floatSizeMode === 'large';
      createFloatingWindow();
      actionEl.style.background = nextLarge ? '#e53e3e' : '#4a5568';
      actionEl.title = nextLarge ? '切换为小悬浮窗' : '切换为大悬浮窗 (1.5x)';
      actionEl.textContent = nextLarge ? '📏' : '📐';
      toast('info', nextLarge ? '悬浮窗已切换为大模式 (1.5x)' : '悬浮窗已切换为小模式');
    },
    'panel-toggle-auto': async (_e, actionEl) => {
      SWITCHER_STATE.autoMode = !SWITCHER_STATE.autoMode;
      saveSettings();
      actionEl.textContent = SWITCHER_STATE.autoMode ? '🔄 自动: ON' : '🔄 自动: OFF';
      actionEl.style.background = SWITCHER_STATE.autoMode
        ? SWITCHER_CONFIG.colors.pro
        : SWITCHER_CONFIG.colors.inactive;

      if (SWITCHER_STATE.autoMode) {
        toast('info', '自动模式已开启');
        masterLoop();
      } else {
        await turnOffAutoModeCleanup();
        toast('info', '自动模式已关闭');
      }
    },
    'panel-settings': async () => {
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
    },
    'panel-info': () => alertDialog(TUTORIAL_TEXT + DETAIL_TEXT),
  };
}

export function createSwitcherPanel() {
  const $ = getJQ();
  if (!$) return;
  ensureWbStyles();
  destroySwitcherPanel();

  const autoBtnText = SWITCHER_STATE.autoMode ? '🔄 自动: ON' : '🔄 自动: OFF';
  const autoBtnColor = SWITCHER_STATE.autoMode
    ? SWITCHER_CONFIG.colors.pro
    : SWITCHER_CONFIG.colors.inactive;
  const isLarge = SWITCHER_STATE.floatSizeMode === 'large';

  const html =
    `<div id='wb-switcher-panel'>` +
      `<div class='wb-panel-head'>` +
        `<h3>WuWa 世界书控制</h3>` +
        `<div class='wb-panel-head-r'>` +
          `<button id='wb-simp-trad-toggle' data-action='panel-simp-trad'>${SWITCHER_STATE.simpTradMode === 'simp' ? '🌙赛博：简' : '🌙電馭：繁'}</button>` +
          `<button id='wb-switcher-close' data-action='panel-close'>✕</button>` +
        `</div>` +
      `</div>` +
      `<div class='wb-panel-tabs'>` +
        `<button id='wb-tab-chars' class='wb-tab-btn is-active' data-action='tab-chars'>👥 角色</button>` +
        `<button id='wb-tab-stories' class='wb-tab-btn' data-action='tab-stories'>✍️ 剧情</button>` +
        `<button id='wb-tab-summaries' class='wb-tab-btn' data-action='tab-summaries'>🎬 梗概</button>` +
        `<button id='wb-tab-others' class='wb-tab-btn' data-action='tab-others'>📖 条目</button>` +
      `</div>` +
      `<div class='wb-panel-controls'>` +
        `<div class='wb-toolbar-row'>` +
          `<button id='wb-toggle-auto' class='wb-tb-btn' data-action='panel-toggle-auto' style='flex:1;background:${autoBtnColor};'>${autoBtnText}</button>` +
          `<button id='wb-toggle-float' class='wb-tb-btn' data-action='panel-toggle-float' style='flex:1;'>${SWITCHER_STATE.floatVisible ? '👁️ 隐藏' : '👁️ 悬浮'}</button>` +
          `<button id='wb-float-size' class='wb-tb-btn' data-action='panel-float-size' style='flex:0.5;background:${isLarge ? '#e53e3e' : '#4a5568'};' title='${isLarge ? '切换为小悬浮窗' : '切换为大悬浮窗 (1.5x)'}'>${isLarge ? '📏' : '📐'}</button>` +
          `<button id='wb-settings-btn' class='wb-tb-btn' data-action='panel-settings' style='flex:0.3;' title='设置 Pro 数量上限'>⚙️</button>` +
          `<button id='wb-info-btn' class='wb-tb-btn' data-action='panel-info' style='flex:0.3;' title='逻辑说明'>ℹ️</button>` +
        `</div>` +
        `<div id='wb-current-book-display'>正在检测...</div>` +
        `<div class='wb-search-wrap'>` +
          `<input type='text' id='wb-switcher-search' placeholder='🔍 搜索...'>` +
          `<span id='wb-switcher-search-clear' data-action='panel-search-clear'>✕</span>` +
        `</div>` +
        `<div id='wb-global-btns'></div>` +
        `<div id='wb-virgin-btns'></div>` +
      `</div>` +
      `<div id='wb-switcher-list'><div class='wb-msg-muted'>加载中...</div></div>` +
      `<div class='wb-panel-foot'>点击按钮切换 • 自动保存</div>` +
    `</div>`;

  $('body').append(html);
  const panelEl = $('#wb-switcher-panel')[0];
  panelStore = new DisposableStore();
  panelStore.listen(panelEl.ownerDocument, 'keydown', (ev) => {
    if (ev.key !== 'Escape' || ev.defaultPrevented || ev.isComposing || !canHandlePanelKeyboard(panelEl)) return;
    ev.preventDefault(); ev.stopPropagation();
    if (!ev.repeat) destroySwitcherPanel();
  });

  panelStore.delegateActions(panelEl, 'click', {
    ...getMainPanelActions(),
    ...getCharsTabActions(),
    ...getStoriesTabActions(),
    ...getOtherTabActions({
      renderList: renderOtherEntriesList,
      reloadView: renderOtherEntriesView,
    }),
  });

  panelStore.listen(panelEl, 'input', (ev) => {
    const el = asElement(ev.target);
    if (!el || el.id !== 'wb-switcher-search') return;
    const val = String(/** @type {HTMLInputElement} */ (el).value || '').toLowerCase();
    $('#wb-switcher-search-clear').toggle(Boolean(val));
    $('.wb-item-row').each(function filterRow() {
      $(this).toggle(String($(this).data('name') || '').toLowerCase().includes(val));
    });
  });

  bindOtherSearchListener(panelStore, panelEl);

  if (!readStorageString(TUTORIAL_KEY, '')) {
    panelStore.setTimeout(() => {
      alertDialog(TUTORIAL_TEXT);
      writeStorageString(TUTORIAL_KEY, '1');
    }, 500);
  }

  loadDataAndRender();
}

export function destroySwitcherPanel() {
  if (panelStore) {
    panelStore.dispose();
    panelStore = null;
  }
  const $ = getJQ();
  if ($) {
    $('#wb-switcher-panel').remove();
  }
  clearOtherEntriesData();
}
