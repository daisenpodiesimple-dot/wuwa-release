/**
 * @file switcher-panel.js
 * @description 世界书控制主面板 (#wb-switcher-panel)：标签页路由、简繁/主题切换、自动开关、Pro 上限与终端往返接管
 */

import { canHandlePanelKeyboard } from '../../../shared/utils/panel-keyboard.js';
import { readStorageString, writeStorageString } from '../../../shared/bridge/host.js';
import { WUWA_EVENTS } from '../../../shared/contracts/events.js';
import { asElement, DisposableStore, escHtml } from '../../../shared/utils/dom.js';
import { TUTORIAL_KEY_ALIASES, TUTORIAL_TEXT, DETAIL_TEXT, buildSimpTradConfirmText } from '../data/config.js';
import { ensureWbStyles } from '../data/styles.js';
import { getJQ, toast, confirmDialog, promptDialog, alertDialog, getGlobalVars, assignGlobalVars, dispatchHostEvent, dispatchWorldbookState } from '../core/host-env.js';
import { SWITCHER_STATE, currentData, setCurrentData, clearOtherEntriesData, runtimeState, uiHooks, saveSettings, saveWbUiDarkMode, saveWbUiSizeMode, saveWbSimpTradMode } from '../core/state.js';
import { scanAndPairEntries } from '../core/entry-scanner.js';
import { executeSimpTradSwitch } from '../core/worldbook-ops.js';
import { masterLoop, turnOffAutoModeCleanup } from '../core/master-loop.js';
import { createFloatingWindow, refreshFloatingWindowContent, syncPanelThemeDom, wbClampFloat } from './float-monitor.js';
import { renderGlobalButtonsChars, renderListChars, getCharsTabActions, setWbCachedMaxPro, getWbCachedMaxPro, updateWbFooterSummary, applySwitcherSearchFilter } from './panel-tab-chars.js';
import { renderGlobalButtonsStories, renderListStories, renderGlobalButtonsSummaries, renderListSummaries, getStoriesTabActions } from './panel-tab-stories.js';
import { renderOtherEntriesList, renderOtherEntriesView } from './other-entries-tab.js';
import { bindOtherSearchListener, getOtherTabActions } from './other-entries-events.js';
import { buildSwitcherPanelHtml, isReducedMotion, resolvePanelTheme } from './panel-markup.js';
import { bindSwitcherPanelDrag } from './panel-position.js';

export { updateWbFooterSummary };

let panelStore = null, handoffReturn = null, closeAnimTimer = null, isClosing = false;
const EXIT_ANIM_MS = 220, LAMP_PULSE_MS = 220;
const VALID_TABS = new Set(['chars', 'stories', 'summaries', 'others']);
const ROW_PULSE_ACTIONS = new Set(['char-pro', 'char-lite', 'char-pin', 'story-toggle', 'story-strategy', 'other-item-toggle']);

function pulseLampEls(els) {
  if (isReducedMotion()) return;
  for (const lampEl of els) {
    if (!lampEl?.classList) continue;
    lampEl.classList.remove('wb-lamp-pulse');
    void lampEl.getBoundingClientRect?.();
    lampEl.classList.add('wb-lamp-pulse');
    const clear = () => lampEl.classList.remove('wb-lamp-pulse');
    if (panelStore) panelStore.setTimeout(clear, LAMP_PULSE_MS);
    else setTimeout(clear, LAMP_PULSE_MS);
  }
}

function findActionRow(panelEl, actionEl, attr, val) {
  if (actionEl?.isConnected) return actionEl.closest('.wb-item-row, .wb-other-item');
  if (!panelEl || !attr || !val) return null;
  for (const el of panelEl.querySelectorAll(`[${attr}]`)) {
    if (el.getAttribute(attr) === val) return el.closest('.wb-item-row, .wb-other-item');
  }
  return null;
}

function wrapWithLampPulse(panelEl, actions) {
  const wrapped = {};
  for (const [name, fn] of Object.entries(actions)) {
    if (!ROW_PULSE_ACTIONS.has(name)) { wrapped[name] = fn; continue; }
    wrapped[name] = (e, actionEl) => {
      const attr = actionEl?.hasAttribute?.('data-uid') ? 'data-uid' : actionEl?.hasAttribute?.('data-core') ? 'data-core' : '';
      const val = attr ? actionEl.getAttribute(attr) : '';
      const beforeLamp = findActionRow(panelEl, actionEl, attr, val)?.querySelector('.wb-lamp') || null;
      const finish = () => {
        const afterLamps = [...(findActionRow(panelEl, actionEl, attr, val)?.querySelectorAll('.wb-lamp') || [])];
        if (!afterLamps.length) return;
        if (name === 'story-strategy' || name === 'char-pin' || afterLamps[0] !== beforeLamp) {
          pulseLampEls(name === 'story-strategy' ? afterLamps : [afterLamps[0]]);
        }
      };
      const res = fn(e, actionEl);
      if (res && typeof res.then === 'function') return res.then((v) => { finish(); return v; });
      finish();
      return res;
    };
  }
  return wrapped;
}

function hasSeenTutorial() {
  for (const key of TUTORIAL_KEY_ALIASES) {
    if (readStorageString(key, '')) return true;
    try {
      if (typeof localStorage !== 'undefined' && localStorage?.getItem?.(key)) return true;
    } catch { /* ignore */ }
  }
  return false;
}

function markTutorialSeen() {
  for (const key of TUTORIAL_KEY_ALIASES) writeStorageString(key, '1');
}

function syncAutoBtnDom() {
  const $ = getJQ();
  const $btn = $ ? $('#wb-toggle-auto') : null;
  if (!$btn?.length) return;
  const isOn = Boolean(SWITCHER_STATE.autoMode);
  $btn.toggleClass('is-on', isOn).attr('aria-pressed', isOn ? 'true' : 'false');
}

export async function toggleAutoModeHeadless() {
  SWITCHER_STATE.autoMode = !SWITCHER_STATE.autoMode;
  saveSettings();
  syncAutoBtnDom();
  if (SWITCHER_STATE.autoMode) {
    toast('info', '自动模式已开启');
    refreshFloatingWindowContent(currentData);
    masterLoop();
  } else {
    await turnOffAutoModeCleanup();
    refreshFloatingWindowContent(currentData);
    toast('info', '自动模式已关闭');
  }
  const $ = getJQ();
  const floatLamp = $ ? $('#wb-float-monitor .wb-float-status-dot .wb-lamp')[0] : null;
  if (floatLamp) pulseLampEls([floatLamp]);
  dispatchWorldbookState(SWITCHER_STATE);
  return SWITCHER_STATE.autoMode;
}

export function toggleFloatMonitorHeadless() {
  const $ = getJQ(), next = (SWITCHER_STATE.floatVisible = !SWITCHER_STATE.floatVisible);
  saveSettings();
  if ($) {
    if (next && !$('#wb-float-monitor').length) createFloatingWindow();
    $('#wb-float-monitor').toggle(next);
    if (next) wbClampFloat();
    $('#wb-toggle-float').toggleClass('is-on', next).text(next ? '隐藏悬浮' : '悬浮窗');
  }
  dispatchWorldbookState(SWITCHER_STATE); return next;
}

export async function switchTab(view, { skipScan = false } = {}) {
  const $ = getJQ();
  if (!$) return;
  const nextView = VALID_TABS.has(view) ? view : 'chars';
  runtimeState.currentView = nextView;

  for (const tab of VALID_TABS) $(`#wb-tab-${tab}`).toggleClass('is-active', nextView === tab);

  if (nextView === 'others') {
    $('#wb-virgin-btns').hide();
    $('#wb-switcher-search').parent().hide();
    await renderOtherEntriesView();
    updateWbFooterSummary(null);
    return;
  }

  $('#wb-global-btns').show();
  $('#wb-switcher-search').parent().show();
  $('#wb-switcher-list').css('display', '');

  if (nextView === 'chars') {
    $('#wb-virgin-btns').show();
    renderGlobalButtonsChars();
    if (!skipScan && !currentData.pairs?.length) {
      const freshRes = await scanAndPairEntries();
      if (freshRes?.success) setCurrentData(freshRes);
    }
    renderListChars();
  } else {
    $('#wb-virgin-btns').hide();
    if (nextView === 'stories') { renderGlobalButtonsStories(); await renderListStories(); }
    else { renderGlobalButtonsSummaries(); await renderListSummaries(); }
  }
  applySwitcherSearchFilter();
}

export async function loadDataAndRender() {
  const $ = getJQ();
  if (!$) return;
  try {
    const globals = await getGlobalVars();
    if (globals?.wuwa_max_pro_count !== undefined) setWbCachedMaxPro(globals.wuwa_max_pro_count);
  } catch { /* ignore */ }
  const result = await scanAndPairEntries();
  $('#wb-current-book-display')
    .text(result.bookName ? `当前世界书：${result.bookName}` : '未检测到绑定的世界书')
    .toggleClass('is-warn', !result.bookName);

  if (result.success) {
    setCurrentData(result);
    await switchTab(runtimeState.currentView, { skipScan: true });
  } else {
    $('#wb-switcher-list').html(`<div class='wb-msg-error'>${escHtml(result.message)}</div>`);
    updateWbFooterSummary(null);
  }
}

export function refreshUIIfOpen() {
  const $ = getJQ();
  if (!$ || runtimeState.currentView === 'others') return;
  if ($('#wb-switcher-panel').is(':visible')) loadDataAndRender();
}

function getMainPanelActions() {
  const $ = getJQ();
  return {
    'panel-close': () => closeSwitcherPanel(),
    'panel-theme': async () => {
      SWITCHER_STATE.uiDarkMode = !SWITCHER_STATE.uiDarkMode;
      await saveWbUiDarkMode();
      syncPanelThemeDom();
      if ($ && $('#wb-float-monitor').length) createFloatingWindow();
    },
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
      const $inp = $('#wb-switcher-search').val('').trigger('input');
      try { $inp.focus(); } catch { /* ignore */ }
    },
    'tab-chars': () => switchTab('chars'),
    'tab-stories': () => switchTab('stories'),
    'tab-summaries': () => switchTab('summaries'),
    'tab-others': () => switchTab('others'),
    'panel-toggle-float': () => toggleFloatMonitorHeadless(),
    'panel-float-size': (_e, actionEl) => {
      SWITCHER_STATE.floatSizeMode = SWITCHER_STATE.floatSizeMode === 'large' ? 'small' : 'large';
      saveSettings();
      saveWbUiSizeMode();
      const nextLarge = SWITCHER_STATE.floatSizeMode === 'large';
      createFloatingWindow();
      actionEl.classList.toggle('is-on', nextLarge);
      actionEl.title = nextLarge ? '切换为标准悬浮窗 (1×)' : '切换为大悬浮窗 (1.5×)';
      actionEl.textContent = nextLarge ? '1.5×' : '1×';
      toast('info', nextLarge ? '悬浮窗已切换为大尺寸 (1.5×)' : '悬浮窗已切换为标准尺寸 (1×)');
    },
    'panel-toggle-auto': async () => { await toggleAutoModeHeadless(); },
    'panel-settings': async () => {
      let currentMax = getWbCachedMaxPro();
      try {
        const globals = await getGlobalVars();
        if (globals.wuwa_max_pro_count !== undefined) currentMax = parseInt(globals.wuwa_max_pro_count, 10);
      } catch { /* ignore */ }
      const input = promptDialog('请输入同时存在的最大 Pro 词条数量：\n（永久 Pro 不占名额；该上限仅作用于自动在场扫描，不拦截开场指令）', String(currentMax));
      if (input !== null) {
        const parsed = parseInt(input, 10);
        if (!Number.isNaN(parsed) && parsed >= 0) {
          try {
            await assignGlobalVars({ wuwa_max_pro_count: parsed });
            setWbCachedMaxPro(parsed);
            applySwitcherSearchFilter();
            toast('success', `已保存最大 Pro 数量：${parsed}`);
            if (SWITCHER_STATE.autoMode) masterLoop();
          } catch (e) { toast('error', '保存配置失败: ' + e.message); }
        } else toast('warning', '请输入有效数字');
      }
    },
    'panel-info': () => { markTutorialSeen(); alertDialog(TUTORIAL_TEXT + DETAIL_TEXT); },
  };
}

export function createSwitcherPanel(options = {}) {
  const $ = getJQ();
  if (!$) return;
  ensureWbStyles();
  destroySwitcherPanel({ suppressReturn: true });

  const resolvedDark = resolvePanelTheme(options);
  if (resolvedDark !== null) {
    SWITCHER_STATE.uiDarkMode = resolvedDark;
    if ($('#wb-float-monitor').length) createFloatingWindow();
  }

  if (typeof options?.tab === 'string' && VALID_TABS.has(options.tab)) {
    runtimeState.currentView = options.tab;
  }

  handoffReturn = options?.returnToTerminal
    ? { returnTab: typeof options.returnTab === 'string' && options.returnTab ? options.returnTab : 'home' }
    : null;

  const html = buildSwitcherPanelHtml({
    isDark: Boolean(SWITCHER_STATE.uiDarkMode), isLarge: SWITCHER_STATE.floatSizeMode === 'large',
    autoMode: Boolean(SWITCHER_STATE.autoMode), floatVisible: Boolean(SWITCHER_STATE.floatVisible),
    simpTradMode: SWITCHER_STATE.simpTradMode, currentView: runtimeState.currentView, showBackBtn: Boolean(handoffReturn),
  });

  $('body').append(html);
  $('#wb-float-monitor').addClass('wb-float-hidden-under-sheet');
  const panelEl = $('#wb-switcher-panel')[0];
  const backdropEl = $('#wb-switcher-backdrop')[0];
  panelStore = new DisposableStore();
  if (backdropEl) panelStore.listen(backdropEl, 'click', () => closeSwitcherPanel());
  if (panelEl) bindSwitcherPanelDrag(panelStore, panelEl);

  panelStore.listen(panelEl, 'keydown', (ev) => {
    const el = asElement(ev.target);
    if (!el || (el.id !== 'wb-switcher-search' && el.id !== 'wb-other-search') || ev.key !== 'Escape') return;
    ev.preventDefault();
    ev.stopPropagation();
    if (String(/** @type {HTMLInputElement} */ (el).value || '')) {
      /** @type {HTMLInputElement} */ (el).value = '';
      $(el).trigger('input');
    } else {
      try { el.blur?.(); } catch { /* ignore */ }
    }
  });

  panelStore.listen(panelEl.ownerDocument, 'keydown', (ev) => {
    if (isClosing || ev.defaultPrevented || ev.isComposing || !canHandlePanelKeyboard(panelEl)) return;
    if (ev.key === 'Escape') {
      ev.preventDefault(); ev.stopPropagation();
      if (!ev.repeat) closeSwitcherPanel();
      return;
    }
    const isSlash = ev.key === '/' && !ev.ctrlKey && !ev.metaKey && !ev.altKey;
    const isFind = (ev.ctrlKey || ev.metaKey) && !ev.altKey && String(ev.key || '').toLowerCase() === 'f';
    if (!isSlash && !isFind) return;
    if (isSlash && asElement(ev.target)?.closest?.('input, textarea, select, [contenteditable="true"]')) return;
    const searchEl = panelEl.ownerDocument.getElementById(runtimeState.currentView === 'others' ? 'wb-other-search' : 'wb-switcher-search');
    if (searchEl) {
      ev.preventDefault(); ev.stopPropagation();
      try { searchEl.focus?.(); searchEl.select?.(); } catch { /* ignore */ }
    }
  });

  uiHooks.updateFooterSummary = () => {
    const hasQ = Boolean(String($('#wb-switcher-search').val() || '').trim());
    if (hasQ) applySwitcherSearchFilter();
    else updateWbFooterSummary(null);
  };
  panelStore.add(() => { uiHooks.updateFooterSummary = null; });

  panelStore.delegateActions(panelEl, 'click', wrapWithLampPulse(panelEl, {
    ...getMainPanelActions(),
    ...getCharsTabActions(),
    ...getStoriesTabActions(),
    ...getOtherTabActions({ renderList: renderOtherEntriesList, reloadView: renderOtherEntriesView }),
  }));

  panelStore.listen(panelEl, 'input', (ev) => {
    const el = asElement(ev.target);
    if (el && el.id === 'wb-switcher-search') applySwitcherSearchFilter();
  });
  bindOtherSearchListener(panelStore, panelEl);

  if (!hasSeenTutorial()) {
    panelStore.setTimeout(() => {
      if (hasSeenTutorial()) return;
      markTutorialSeen();
      alertDialog(TUTORIAL_TEXT);
    }, 500);
  }
  loadDataAndRender();
}

export function closeSwitcherPanel({ immediate = false, suppressReturn = false } = {}) {
  if (isClosing) return;
  const $ = getJQ();
  const panelEl = $ ? $('#wb-switcher-panel')[0] : null;
  if (!panelEl || immediate || isReducedMotion()) {
    destroySwitcherPanel({ suppressReturn });
    return;
  }
  isClosing = true;
  panelEl.classList.add('is-closing');
  const backdropEl = $('#wb-switcher-backdrop')[0];
  if (backdropEl) backdropEl.classList.add('is-closing');
  closeAnimTimer = setTimeout(() => { closeAnimTimer = null; destroySwitcherPanel({ suppressReturn }); }, EXIT_ANIM_MS);
}

export function destroySwitcherPanel({ suppressReturn = false, reason = null } = {}) {
  if (closeAnimTimer !== null) { clearTimeout(closeAnimTimer); closeAnimTimer = null; }
  isClosing = false;
  const pendingHandoff = handoffReturn;
  handoffReturn = null;
  if (panelStore) { panelStore.dispose(); panelStore = null; }
  const $ = getJQ();
  if ($) {
    $('#wb-switcher-panel').remove();
    $('#wb-switcher-backdrop').remove();
    $('#wb-float-monitor').removeClass('wb-float-hidden-under-sheet');
  }
  clearOtherEntriesData();
  if (pendingHandoff && !suppressReturn) {
    const payload = { from: 'worldbook', returnTab: pendingHandoff.returnTab };
    if (reason) payload.reason = reason;
    dispatchHostEvent(WUWA_EVENTS.TERMINAL_RETURN, payload, { allTargets: true });
  }
}
