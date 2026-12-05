/**
 * @file index.js
 * @description [状态栏]MVU浪潮状态栏 V2 模块化装配入口（统一事件委托、Tab 状态机、MVU 监听与生命周期清理）
 */

import { getHostWindow } from '../../shared/bridge/host.js';
import { DisposableStore } from '../../shared/utils/dom.js';
import * as settings from './core/state-settings.js';
import { openPortraitDB, loadAllCustomPortraits } from './core/portrait-db.js';
import { bindPortraitResize } from './core/portrait-pool-edges.js';
import * as mvuMain from './core/mvu-editors.js';
import * as mvuEconomy from './core/mvu-editors-economy.js';
import * as mvuPlot from './core/mvu-editors-plot.js';
import * as mvuChar from './core/mvu-editors-char.js';
import * as profile from './core/profile-store.js';
import { renderHeader, renderUserTab, renderStoryTab } from './ui/tab-user-story.js';
import {
  renderCharsTab,
  switchCharSubTab,
  syncPortraitActive,
  togglePortraitFocus,
  onSwitchPortrait,
} from './ui/tab-chars.js';
import * as optSettings from './ui/tab-opt-settings.js';
import * as customPanel from './ui/custom-portrait-panel.js';

const { state } = settings;
const disposables = new DisposableStore();

import {bindDock,renderDock} from './ui/field-dock.js';
import {renderTerminalHeader} from './ui/terminal-header.js';

function syncGearActive(isSettingsActive) {
  $('#gear-settings-btn').toggleClass('active', Boolean(isSettingsActive));
}

function activateRememberedNavBtn() {
  const btnEl = /** @type {HTMLElement | null} */ (
    (state.lastActiveTabBtn && state.lastActiveTabBtn[0]) || document.querySelector('.nav-btn')
  );
  if (btnEl) {
    switchTab(btnEl.dataset.tab || 'page-user', btnEl, btnEl.dataset.theme || 'theme-blue');
  }
}

function doRenderTab(tabId, sd) {
  try {
    if (tabId === 'page-user') renderUserTab(sd);
    else if (tabId === 'page-story') renderStoryTab(sd);
    else if (tabId === 'page-chars') renderCharsTab(sd);
    else if (tabId === 'page-opt') optSettings.renderOptTab();
    else if (tabId === 'page-settings') {
      renderHeader(sd);
      optSettings.renderSettingsTab();
    }
    state.tabRendered[tabId] = true;
  } catch (err) {
    $(`#${tabId}`).html(
      '<div style="padding:20px;color:red;font-size:12px">UI Error: ' + err.message + '</div>'
    );
  }
}

export function render(forcedData) {
  try {
    const sd = forcedData || mvuMain.getData();
    renderDock(sd);

    settings.markAllTabsDirty();
    const activeTabId = $('.tab-page.active').attr('id');
    if (activeTabId) doRenderTab(activeTabId, sd);
  } catch (e) {
    console.error('Main Render Error:', e);
  }
}

const ALL_THEMES = 'theme-blue theme-purple theme-pink theme-slate theme-green theme-yellow';

export function switchTab(id, btn, theme) {
  const card = $('.tide-card');
  const isSameBtn = $(btn).hasClass('active');
  const isExpanded = card.hasClass('expanded');

  state.lastActiveTabBtn = $(btn);
  $('.tab-page').removeClass('active');
  $(`#${id}`).addClass('active');
  $('.nav-btn').removeClass('active');
  const resolvedTheme = id === 'page-chars' && state.charSubTab === 'companion' ? 'theme-slate' : theme;
  $('body').removeClass(ALL_THEMES).addClass(resolvedTheme);
  syncGearActive(false);

  if (isSameBtn && isExpanded) {
    card.removeClass('expanded');
    $(btn).removeClass('active');
  } else {
    $(btn).addClass('active');
    card.addClass('expanded');
  }

  if (!state.tabRendered[id]) {
    $(`#${id}`).html(
      '<div style="text-align:center;padding:40px 0;color:var(--accent-color);font-weight:bold;animation: pulse 1s infinite;">数据装载中...</div>'
    );
    setTimeout(() => { doRenderTab(id, mvuMain.getData()); }, 30);
  }
  syncPortraitActive();
}

export function openSettings(e) {
  if (e) e.stopPropagation();
  const card = $('.tide-card');
  const gear = $('#gear-settings-btn');
  const isSameBtn = gear.hasClass('active');
  const isExpanded = card.hasClass('expanded');

  $('.tab-page').removeClass('active');
  $('.nav-btn').removeClass('active');
  $('#page-settings').addClass('active');
  $('body').removeClass(ALL_THEMES).addClass('theme-yellow');
  state.lastActiveTabBtn = null;
  syncPortraitActive();

  if (isSameBtn && isExpanded) {
    card.removeClass('expanded');
    gear.removeClass('active');
  } else {
    gear.addClass('active');
    card.addClass('expanded');
    if (!state.tabRendered['page-settings']) doRenderTab('page-settings', mvuMain.getData());
  }
}

function bindGlobalDelegation() {
  disposables.delegateActions(document.body, 'click', {
    'edit-story-records': () => switchTab('page-story',document.querySelector('[data-tab=page-story]'),'theme-purple'),
    'open-settings': (e) => openSettings(e),
    'switch-tab': (_e, el) => switchTab(el.dataset.tab || 'page-user', el, el.dataset.theme || 'theme-blue'),

    // 状态页动作
    'manage-item': (_e, el) => mvuMain.manageItem(el.dataset.item || ''),
    'add-item': () => mvuMain.addItem(),
    'manage-ability': (_e, el) => mvuMain.manageAbility(el.dataset.ability || ''),
    'add-ability': () => mvuMain.addAbility(),
    'edit-affection': (_e, el) => mvuChar.editAffection(el.dataset.char || ''),
    'edit-user-gender': () => mvuMain.editUserGender(),
    'edit-user-rover': () => mvuMain.editUserRover(),
    'edit-user-field': (_e, el) => mvuMain.editUserField(el.dataset.field || ''),
    'edit-user-credits': () => mvuEconomy.editUserCredits(),
    'add-player-record': (_e, el) => mvuEconomy.addPlayerRecord(el.dataset.field || ''),
    'manage-player-record': (_e, el) => mvuEconomy.managePlayerRecord(el.dataset.field || '', el.dataset.key || ''),
    'toggle-user-sex': () => mvuMain.toggleUserSexStatus(),
    'edit-npc-rover': () => mvuMain.editNPCRover(),
    'open-profile-edit': () => profile.openProfileEdit(),

    // 剧情页动作
    'edit-goal': () => mvuMain.editGoal(),
    'edit-story-var': (_e, el) => mvuMain.editStoryVar(el.dataset.key || '', el.dataset.label || ''),
    'add-plot-event': () => mvuPlot.addPlotEvent(),
    'toggle-plot-event': (_e, el) => mvuPlot.togglePlotEventStatus(el.dataset.key || ''),
    'edit-plot-event': (_e, el) => mvuPlot.editPlotEvent(el.dataset.key || ''),
    'delete-plot-event': (_e, el) => mvuPlot.deletePlotEvent(el.dataset.key || ''),
    'delete-all-plot-events': () => mvuPlot.deleteAllPlotEvents(),
    'add-plot-divergence': () => mvuPlot.addPlotDivergence(),
    'edit-plot-divergence': (_e, el) => mvuPlot.editPlotDivergence(el.dataset.key || ''),
    'delete-plot-divergence': (_e, el) => mvuPlot.deletePlotDivergence(el.dataset.key || ''),
    'delete-all-plot-divergences': () => mvuPlot.deleteAllPlotDivergences(),
    'add-appointment': () => mvuMain.addAppointment(),
    'edit-appointment': (_e, el) => mvuMain.editAppointment(el.dataset.key || ''),
    'toggle-appointment': (_e, el) => mvuMain.toggleAppointmentStatus(el.dataset.key || ''),
    'delete-appointment': (_e, el) => mvuMain.deleteAppointment(el.dataset.key || ''),
    'delete-all-appointments': () => mvuMain.deleteAllAppointments(),
    'add-trigger': () => mvuMain.addTrigger(),
    'edit-trigger': (_e, el) => mvuMain.editTrigger(Number(el.dataset.idx)),
    'delete-trigger': (_e, el) => mvuMain.deleteTrigger(Number(el.dataset.idx)),
    'delete-all-triggers': () => mvuMain.deleteAllTriggers(),
    'add-foreshadow': () => mvuMain.addForeshadow(),
    'edit-foreshadow': (_e, el) => mvuMain.editForeshadow(Number(el.dataset.idx)),
    'delete-foreshadow': (_e, el) => mvuMain.deleteForeshadow(Number(el.dataset.idx)),
    'delete-all-foreshadows': () => mvuMain.deleteAllForeshadows(),

    // 角色页（牵绊 / 同伴）动作
    'switch-char-subtab': (_e, el) => switchCharSubTab(el.dataset.subtab || 'bond'),
    'toggle-portrait-focus': (e) => togglePortraitFocus(e),
    'switch-portrait': (e) => onSwitchPortrait(e),
    'toggle-char-private': (_e, el) => mvuChar.toggleCharPrivateModule(el.dataset.char || ''),
    'toggle-char-contact': (_e, el) => mvuChar.toggleCharContact(el.dataset.char || ''),
    'edit-rel-axis': (_e, el) => mvuChar.editRelationAxis(el.dataset.char || '', el.dataset.axis || '好感度'),
    'edit-char-field': (_e, el) => mvuChar.editCharField(el.dataset.char || '', el.dataset.field || ''),
    'edit-char-rel': (_e, el) => mvuChar.editCharRelField(el.dataset.char || '', el.dataset.field || ''),
    'edit-char-wear': (_e, el) => mvuChar.editCharWearField(el.dataset.char || '', el.dataset.slot || ''),
    'reset-character': (_e, el) => mvuChar.resetCharacter(el.dataset.char || ''),
    'delete-character': (_e, el) => mvuChar.deleteCharacter(el.dataset.char || ''),
    'edit-char-presence': (_e, el) => mvuChar.editCharPresence(el.dataset.char || ''),
    'toggle-char-sex': (_e, el) => mvuChar.toggleCharSexStatus(el.dataset.char || ''),
    'edit-first-night': (_e, el) => mvuChar.editFirstNightStatus(el.dataset.char || ''),
    'reset-clothing': (_e, el) => mvuChar.resetClothing(el.dataset.char || ''),
    'edit-char-item': (_e, el) => mvuChar.editCharItem(el.dataset.char || ''),
    'add-char-gift': (_e, el) => mvuChar.addCharGift(el.dataset.char || ''),
    'manage-char-gift': (_e, el) => mvuChar.manageCharGift(el.dataset.char || '', el.dataset.key || ''),
    'edit-char-secret': (_e, el) => mvuChar.editCharSecret(el.dataset.char || '', el.dataset.field || ''),
    'edit-log': (_e, el) => mvuChar.editLog(el.dataset.char || '', Number(el.dataset.idx)),
    'delete-log': (_e, el) => mvuChar.deleteLog(el.dataset.char || '', Number(el.dataset.idx)),

    // 设置页动作
    'toggle-day-night': (e) => optSettings.toggleDayNight(e),
    'toggle-minimal-help': (e) => optSettings.toggleMinimalHelp(e),
    'toggle-minimal-mode': (e) => optSettings.toggleMinimalMode(e),
    'toggle-inj-help': (e) => optSettings.toggleInjHelp(e),
    'toggle-injection': (e) => optSettings.toggleInjection(e),
    'reset-viewport-height': (e) => optSettings.resetViewportHeight(e),
    'edit-location': () => mvuMain.editLocation(),
    'edit-weather': () => mvuMain.editWeather(),
    'edit-time': () => mvuMain.editTime(),
    'toggle-action-ui': (e) =>
      optSettings.toggleActionUi(e, () => switchTab('page-user', $('.nav-btn').first()[0], 'theme-blue')),
    'reset-tag-inputs': () => optSettings.resetTagInputs(),
    'toggle-char-portrait': (e) => optSettings.toggleCharPortrait(e),
    'reset-overlay-opacity': (e) => optSettings.resetOverlayOpacity(e),
    'reset-ui-offset': (e) => optSettings.resetUiOffset(e),
    'cache-all-portraits': (e) => optSettings.cacheAllPortraitsBtn(e),
    'reset-all-settings': (e) => customPanel.resetAllSettingsBtn(e),
    'add-custom-portrait': (e) => customPanel.addCustomPortraitBtn(e),
    'upload-custom-portrait': (e, el) => customPanel.uploadCustomPortrait(e, el.dataset.char || ''),
    'reset-custom-portrait': (e, el) => customPanel.resetCustomPortrait(e, el.dataset.char || ''),
    'replace-custom-added': (e, el) => customPanel.replaceCustomAdded(e, el.dataset.trigger || ''),
    'delete-custom-added': (e, el) => customPanel.deleteCustomAdded(e, el.dataset.trigger || ''),

    // 个人档案弹窗动作
    'profile-edit-close': () => profile.profileEditClose(),
    'pf-set-scheme': (_e, el) => profile.pfSetScheme(el.dataset.scheme || '官方'),
    'pf-add-attr': () => profile.pfAddAttr(),
    'pf-attr-del': (_e, el) => profile.pfAttrDel(el),
    'profile-edit-save': () => profile.profileEditSave(),
  });

  disposables.delegateActions(document.body, 'input', {
    'slider-viewport-height': (e) => optSettings.onViewportHeightChange(e),
    'slider-overlay-opacity': (e) => optSettings.onOverlayOpacityChange(e),
    'slider-ui-offset': (e) => optSettings.onUiOffsetChange(e),
    'filter-custom-char': (e) => customPanel.filterCustomCharSelect(e),
  });

  disposables.delegateActions(document.body, 'change', {
    'change-portrait-fit': (e) => optSettings.changePortraitFitMode(e),
    'select-custom-char': (e) => customPanel.onCustomCharSelect(e),
  });
}

async function init() {
  bindDock((id,actor)=>{
    if(id==='page-chars' && actor) state.currentActiveChar=actor;
    $('.tab-page').removeClass('active');$('#'+id).addClass('active');
    doRenderTab(id,mvuMain.getData());
  },disposables,mvuMain.getData);
  renderDock(mvuMain.getData());
  settings.initHostToastrDefaults();
  settings.registerRerenderHook(render);
  bindGlobalDelegation();
  profile.bindProfileModalEvents();
  bindPortraitResize(disposables);

  if (window.waitGlobalInitialized) await waitGlobalInitialized('Mvu');
  try { await openPortraitDB(); } catch { /* ignore */ }
  try { await loadAllCustomPortraits(); } catch { /* ignore */ }

  $('body').addClass('theme-blue');
  if(document.querySelector('.tide-card').hidden) $('.tab-page').removeClass('active');
  if (!document.querySelector('.tide-card').hidden) render();

  await settings.loadSettings();
  settings.applyDayNight();
  settings.applyPortraitFitMode();
  settings.applyViewportHeight();
  settings.applyOverlayOpacity();
  settings.applyUiOffset();
  settings.applyActionUiNav();
  settings.applyMinimal();

  render();

  if (window.eventOn && window.Mvu) {
    eventOn(Mvu.events.VARIABLE_UPDATE_ENDED, (vars) => {
      if (state.renderDebounceTimer) clearTimeout(state.renderDebounceTimer);
      state.renderDebounceTimer = setTimeout(() => {
        render(vars && vars.stat_data ? vars.stat_data : null);
      }, 100);
    });
  }

  const hostWin = getHostWindow();
  if (hostWin && typeof hostWin.addEventListener === 'function') {
    disposables.listen(hostWin, 'wuwa:v1-migrated', (ev) => {
      if (state.renderDebounceTimer) clearTimeout(state.renderDebounceTimer);
      state.renderDebounceTimer = setTimeout(() => {
        render(ev?.detail?.stat_data || null);
      }, 60);
    });
  }

  state.lastActiveTabBtn = $('.nav-btn').first();

  $('.tide-header')
    .off('click')
    .on('click', function (e) {
      if ($(e.target).closest('.header-expand-btn, .gear-btn, .glass-toggle, .help-btn, .tag-input, .mini-reset-btn, .help-popover').length) return;
      const card = $('.tide-card');
      if (card.hasClass('expanded')) {
        card.removeClass('expanded');
        $('.nav-btn').removeClass('active');
        syncGearActive(false);
        syncPortraitActive();
      } else {
        activateRememberedNavBtn();
      }
    });
  $('.nav-btn').removeClass('active');

  let fxHeadClickTimer = null;
  const fxHeadClickDelay = 250;
  function fxHeadSingle() {
    const $card = $('.tide-card');
    if ($card.hasClass('expanded')) {
      $card.removeClass('expanded');
      $('.nav-btn').removeClass('active');
      syncGearActive(false);
      syncPortraitActive();
    } else {
      activateRememberedNavBtn();
    }
  }

  $('#head-env-toggle')
    .off('click')
    .on('click', function (e) {
      e.stopPropagation();
      const $row1 = $('#head-row1');
      const nextOpen = !$row1.hasClass('is-expanded');
      $row1.toggleClass('is-expanded', nextOpen);
      $(this).attr('title', nextOpen ? '收起环境信息' : '展开完整地点与环境信息');
    });

  $('#head-loc, #head-time, #head-credits')
    .off('click dblclick')
    .on('click dblclick', '.head-editable', function (e) {
      e.stopPropagation();
      const field = this.dataset.headField || ($(this).closest('#head-loc').length > 0 ? 'loc' : 'time');
      if (e.type === 'dblclick') {
        if (fxHeadClickTimer) { clearTimeout(fxHeadClickTimer); fxHeadClickTimer = null; }
        if (field === 'weather') mvuMain.editWeather();
        else if (field === 'env') mvuMain.editEnvState();
        else if (field === 'loc') mvuMain.editLocation();
        else if (field === 'credits') mvuEconomy.editUserCredits();
        else mvuMain.editTime();
        return;
      }
      if (fxHeadClickTimer) { clearTimeout(fxHeadClickTimer); fxHeadClickTimer = null; return; }
      fxHeadClickTimer = setTimeout(() => { fxHeadClickTimer = null; fxHeadSingle(); }, fxHeadClickDelay);
    });

  disposables.listen(window, 'pagehide', () => {
    if (state.renderDebounceTimer) clearTimeout(state.renderDebounceTimer);
    if (state.portraitShowTimer) clearTimeout(state.portraitShowTimer);
    if (fxHeadClickTimer) clearTimeout(fxHeadClickTimer);
    disposables.dispose();
  });
}

export function teardown() {
  if (state.renderDebounceTimer) clearTimeout(state.renderDebounceTimer);
  if (state.portraitShowTimer) clearTimeout(state.portraitShowTimer);
  disposables.dispose();
}

$(() => setTimeout(init, 100));
