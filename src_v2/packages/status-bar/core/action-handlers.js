/**
 * @file action-handlers.js
 * @description 状态栏根容器统一事件委托动作映射（click / input / change）与顶栏单/双连击交互
 */

import { asElement } from '../../../shared/utils/dom.js';
import { q } from './dom-scope.js';
import { dispatchOpenPlotTrail } from './plot-entry.js';
import * as mvuMain from './mvu-editors.js';
import * as mvuEconomy from './mvu-editors-economy.js';
import * as mvuPlot from './mvu-editors-plot.js';
import * as mvuChar from './mvu-editors-char.js';
import * as profile from './profile-store.js';
import { toggleHeaderEnv } from '../ui/header-dock.js';
import { switchCharSubTab, togglePortraitFocus, onSwitchPortrait } from '../ui/tab-chars.js';
import * as optSettings from '../ui/tab-opt-settings.js';
import * as customPanel from '../ui/custom-portrait-panel.js';

const d = (el, key, def = '') => el?.dataset?.[key] || def;
const HEADER_IGNORE_SEL =
  '.ww-quick-btn, .header-expand-btn, .header-env-pill, #head-env-toggle, .ww-party-chip, .party-chip, .gear-btn, .glass-toggle, .help-btn, .tag-input, .mini-reset-btn, .help-popover, [data-action]';

let headClickTimer = null;
let lastTapField = '';
let lastHeadEditField = '';
let lastHeadEditAt = 0;
let pendingHeadField = '';

/** 清理顶栏连击定时器与防重入锁 */
export function clearHeaderInteractionState() {
  if (headClickTimer) {
    clearTimeout(headClickTimer);
    headClickTimer = null;
  }
  lastTapField = lastHeadEditField = pendingHeadField = '';
  lastHeadEditAt = 0;
}

function triggerHeadFieldEdit(field) {
  const now = Date.now();
  if (pendingHeadField === field || (lastHeadEditField === field && now - lastHeadEditAt < 120)) return;
  lastHeadEditField = field;
  lastHeadEditAt = now;
  pendingHeadField = field;
  const editorCall = field === 'weather' ? mvuMain.editWeather()
    : field === 'env' ? mvuMain.editEnvState()
      : field === 'loc' ? mvuMain.editLocation()
        : field === 'credits' ? mvuEconomy.editUserCredits()
          : mvuMain.editTime();
  Promise.resolve(editorCall).finally(() => {
    if (pendingHeadField === field) pendingHeadField = '';
    lastHeadEditField = field;
    lastHeadEditAt = Date.now();
  });
}

/**
 * 绑定顶栏单击展开与移动端/桌面端双连击编辑（含 120ms 防重入锁）
 */
export function bindHeaderInteractions(store, { isDisposed, onToggleExpand }) {
  const headerEl = q('.tide-header');
  if (!headerEl) return;
  const clearTap = () => {
    if (headClickTimer) { clearTimeout(headClickTimer); headClickTimer = null; }
    lastTapField = '';
  };

  store.listen(headerEl, 'click', (e) => {
    const target = asElement(e.target) || asElement(e.target?.parentElement || e.target?.parentNode);
    if (!target || target.closest(HEADER_IGNORE_SEL)) return;
    const editable = target.closest('.head-editable[data-head-field]');
    if (editable) {
      e.stopPropagation();
      const field = editable.getAttribute('data-head-field') || '';
      // 移动端 250ms 内双连击同字段直接触发编辑（不依赖原生 dblclick）
      if (headClickTimer && lastTapField === field) { clearTap(); triggerHeadFieldEdit(field); return; }
      clearTap();
      lastTapField = field;
      headClickTimer = setTimeout(() => { clearTap(); if (!isDisposed()) onToggleExpand(); }, 250);
      return;
    }
    clearTap();
    onToggleExpand();
  });

  store.listen(headerEl, 'dblclick', (e) => {
    const editable = asElement(e.target)?.closest('.head-editable[data-head-field]');
    if (!editable) return;
    e.stopPropagation();
    clearTap();
    triggerHeadFieldEdit(editable.getAttribute('data-head-field') || '');
  });
}

/**
 * 构建根容器 `data-action` 委托处理映射
 */
export function createActionDelegates(ctx) {
  const click = {
    'switch-tab': (_e, el) => ctx.switchTab(d(el, 'tab', 'page-user'), el, d(el, 'theme', 'theme-blue')),
    'jump-char': (e, el) => { e?.stopPropagation?.(); ctx.jumpToChar?.(d(el, 'char')); },
    'open-plot-trail': (e, el) => {
      e?.stopPropagation?.();
      return (ctx.openPlotTrail || dispatchOpenPlotTrail)(d(el, 'view', 'current'), e);
    },
    'toggle-header-env': (e, el) => toggleHeaderEnv(e, el),
    'switch-char-subtab': (_e, el) => { switchCharSubTab(d(el, 'subtab', 'bond')); ctx.syncHostVisualFlags(); },
    'edit-rel-axis': (_e, el) => mvuChar.editRelationAxis(d(el, 'char'), d(el, 'axis', '好感度')),
    'edit-log': (_e, el) => mvuChar.editLog(d(el, 'char'), Number(el.dataset.idx)),
    'delete-log': (_e, el) => mvuChar.deleteLog(d(el, 'char'), Number(el.dataset.idx)),
    'toggle-day-night': (e) => { optSettings.toggleDayNight(e); ctx.syncHostVisualFlags(); ctx.updateFloatingHud?.(); },
    'toggle-action-ui': (e) => {
      optSettings.toggleActionUi(e, () => ctx.switchTab('page-user', q('.nav-btn'), 'theme-blue'));
      ctx.updateFloatingHud?.();
    },
    'pf-set-scheme': (_e, el) => profile.pfSetScheme(d(el, 'scheme', '官方')),
    'pf-attr-del': (_e, el) => profile.pfAttrDel(el),
  };

  for (const [act, fn] of [
    ['edit-trigger', mvuMain.editTrigger], ['delete-trigger', mvuMain.deleteTrigger],
    ['edit-foreshadow', mvuMain.editForeshadow], ['delete-foreshadow', mvuMain.deleteForeshadow],
  ]) click[act] = (_e, el) => fn(Number(el.dataset.idx));

  for (const [act, fn] of [
    ['upload-custom-portrait', customPanel.uploadCustomPortrait], ['reset-custom-portrait', customPanel.resetCustomPortrait],
  ]) click[act] = (e, el) => fn(e, d(el, 'char'));

  for (const [act, fn] of [
    ['replace-custom-added', customPanel.replaceCustomAdded], ['delete-custom-added', customPanel.deleteCustomAdded],
  ]) click[act] = (e, el) => fn(e, d(el, 'trigger'));

  for (const [act, fn] of [
    ['open-settings', ctx.openSettings], ['open-feixun', ctx.openFeixun], ['toggle-float-hud', ctx.toggleFloatHud],
    ['toggle-portrait-focus', togglePortraitFocus], ['switch-portrait', onSwitchPortrait],
    ['toggle-minimal-help', optSettings.toggleMinimalHelp], ['toggle-minimal-mode', optSettings.toggleMinimalMode],
    ['toggle-inj-help', optSettings.toggleInjHelp], ['toggle-injection', optSettings.toggleInjection],
    ['reset-viewport-height', optSettings.resetViewportHeight], ['toggle-char-portrait', optSettings.toggleCharPortrait],
    ['reset-overlay-opacity', optSettings.resetOverlayOpacity], ['reset-ui-offset', optSettings.resetUiOffset],
    ['cache-all-portraits', optSettings.cacheAllPortraitsBtn], ['reset-all-settings', customPanel.resetAllSettingsBtn],
    ['add-custom-portrait', customPanel.addCustomPortraitBtn],
  ]) click[act] = (e) => fn(e);

  for (const [act, fn] of [
    ['add-item', mvuMain.addItem], ['add-ability', mvuMain.addAbility], ['edit-user-gender', mvuMain.editUserGender],
    ['edit-user-rover', mvuMain.editUserRover], ['edit-user-credits', mvuEconomy.editUserCredits],
    ['toggle-user-sex', mvuMain.toggleUserSexStatus], ['edit-npc-rover', mvuMain.editNPCRover],
    ['open-profile-edit', profile.openProfileEdit], ['edit-goal', mvuMain.editGoal],
    ['add-plot-event', mvuPlot.addPlotEvent], ['delete-all-plot-events', mvuPlot.deleteAllPlotEvents],
    ['add-plot-divergence', mvuPlot.addPlotDivergence], ['delete-all-plot-divergences', mvuPlot.deleteAllPlotDivergences],
    ['add-appointment', mvuMain.addAppointment], ['delete-all-appointments', mvuMain.deleteAllAppointments],
    ['add-trigger', mvuMain.addTrigger], ['delete-all-triggers', mvuMain.deleteAllTriggers],
    ['add-foreshadow', mvuMain.addForeshadow], ['delete-all-foreshadows', mvuMain.deleteAllForeshadows],
    ['edit-location', mvuMain.editLocation], ['edit-weather', mvuMain.editWeather],
    ['edit-env-state', mvuMain.editEnvState], ['edit-time', mvuMain.editTime],
    ['reset-tag-inputs', optSettings.resetTagInputs], ['profile-edit-close', profile.profileEditClose],
    ['pf-add-attr', profile.pfAddAttr], ['profile-edit-save', profile.profileEditSave],
  ]) click[act] = () => fn();

  for (const [act, fn, k1, k2] of [
    ['manage-item', mvuMain.manageItem, 'item'], ['manage-ability', mvuMain.manageAbility, 'ability'],
    ['edit-affection', mvuChar.editAffection, 'char'], ['edit-user-field', mvuMain.editUserField, 'field'],
    ['add-player-record', mvuEconomy.addPlayerRecord, 'field'], ['manage-player-record', mvuEconomy.managePlayerRecord, 'field', 'key'],
    ['edit-story-var', mvuMain.editStoryVar, 'key', 'label'], ['toggle-plot-event', mvuPlot.togglePlotEventStatus, 'key'],
    ['edit-plot-event', mvuPlot.editPlotEvent, 'key'], ['delete-plot-event', mvuPlot.deletePlotEvent, 'key'],
    ['edit-plot-divergence', mvuPlot.editPlotDivergence, 'key'], ['delete-plot-divergence', mvuPlot.deletePlotDivergence, 'key'],
    ['edit-appointment', mvuMain.editAppointment, 'key'], ['toggle-appointment', mvuMain.toggleAppointmentStatus, 'key'],
    ['delete-appointment', mvuMain.deleteAppointment, 'key'], ['toggle-char-private', mvuChar.toggleCharPrivateModule, 'char'],
    ['toggle-char-contact', mvuChar.toggleCharContact, 'char'], ['edit-char-field', mvuChar.editCharField, 'char', 'field'],
    ['edit-char-rel', mvuChar.editCharRelField, 'char', 'field'], ['edit-char-wear', mvuChar.editCharWearField, 'char', 'slot'],
    ['reset-character', mvuChar.resetCharacter, 'char'], ['delete-character', mvuChar.deleteCharacter, 'char'],
    ['edit-char-presence', mvuChar.editCharPresence, 'char'], ['toggle-char-sex', mvuChar.toggleCharSexStatus, 'char'],
    ['edit-first-night', mvuChar.editFirstNightStatus, 'char'], ['reset-clothing', mvuChar.resetClothing, 'char'],
    ['edit-char-item', mvuChar.editCharItem, 'char'], ['add-char-gift', mvuChar.addCharGift, 'char'],
    ['manage-char-gift', mvuChar.manageCharGift, 'char', 'key'], ['edit-char-secret', mvuChar.editCharSecret, 'char', 'field'],
  ]) click[act] = k2 ? (_e, el) => fn(d(el, k1), d(el, k2)) : (_e, el) => fn(d(el, k1));

  const input = {
    'slider-viewport-height': (e) => optSettings.onViewportHeightChange(e),
    'slider-overlay-opacity': (e) => optSettings.onOverlayOpacityChange(e),
    'slider-ui-offset': (e) => optSettings.onUiOffsetChange(e),
    'filter-custom-char': (e) => customPanel.filterCustomCharSelect(e),
  };
  const change = {
    'change-portrait-fit': (e) => optSettings.changePortraitFitMode(e),
    'select-custom-char': (e) => customPanel.onCustomCharSelect(e),
  };
  return { click, input, change };
}
