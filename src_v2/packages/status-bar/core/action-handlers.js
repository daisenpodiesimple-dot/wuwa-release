/**
 * @file action-handlers.js
 * @description 状态栏根容器统一事件委托动作映射（click / input / change）与顶栏单/双连击交互
 */

import { getHostWindow } from '../../../shared/bridge/host.js';
import { asElement } from '../../../shared/utils/dom.js';
import { byId, getHostDocument, hostRaf, q, qa } from './dom-scope.js';
import { cleanInputText } from './options-parser.js';
import { dispatchOpenPlotTrail } from './plot-entry.js';
import { saveSettings, state } from './state-settings.js';
import * as mvuMain from './mvu-editors.js';
import * as mvuEconomy from './mvu-editors-economy.js';
import * as mvuPlot from './mvu-editors-plot.js';
import * as mvuChar from './mvu-editors-char.js';
import * as profile from './profile-store.js';
import { toggleHeaderEnv } from '../ui/header-dock.js';
import { onSwitchPortrait, renderCharDetail, retryPortrait, switchCharSubTab, togglePortraitFocus } from '../ui/tab-chars.js';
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

function handleSelectChar(el) {
  const charName = d(el, 'charName') || d(el, 'char');
  if (!charName) return;
  const detail = byId('char-detail');
  if (state.currentActiveChar === charName && detail?.children?.length) return;
  for (const p of qa('#char-nav .char-pill')) p.classList.remove('active');
  el.classList.add('active');
  state.currentActiveChar = charName;
  const sd = mvuMain.getData();
  void renderCharDetail(charName, sd?.角色?.[charName]);
}

function handleExpandCharNav(e, el) {
  e?.stopPropagation?.();
  state.isCharNavExpanded = !state.isCharNavExpanded;
  byId('char-nav-shell')?.classList.toggle('is-expanded', state.isCharNavExpanded);
  const total = qa('#char-nav .char-pill').length;
  el.setAttribute('title', state.isCharNavExpanded ? '收起角色列表' : (total > 0 ? `展开全部角色（共 ${total} 人）` : '展开角色列表'));
  const nav = byId('char-nav');
  if (!nav) return;
  hostRaf(() => {
    const overflow = nav.scrollWidth > nav.clientWidth + 2;
    nav.classList.toggle('is-overflowing', overflow && !state.isCharNavExpanded);
    el.hidden = !(overflow || state.isCharNavExpanded);
  });
}

function handlePickOption(e, el) {
  e?.stopPropagation?.();
  for (const b of qa('.opt-btn')) b.classList.remove('active');
  el.classList.add('active');
  const rawText = d(el, 'optText') || el.textContent || '';
  if (!rawText) return;
  try {
    const hostWin = getHostWindow();
    const doc = getHostDocument();
    const inp = /** @type {HTMLTextAreaElement | null} */ (doc?.querySelector('#send_textarea') || null);
    if (!inp) return;
    const txt = cleanInputText(rawText);
    const cur = inp.value.trim();
    inp.value = cur ? `${cur}\n${txt}` : txt;
    const Ev = hostWin?.Event || Event;
    inp.dispatchEvent(new Ev('input', { bubbles: true }));
    inp.focus();
  } catch { /* ignore */ }
}

/**
 * 构建根容器 `data-action` 委托处理映射
 */
export function createActionDelegates(ctx) {
  const click = {
    'switch-tab': (_e, el) => ctx.switchTab(d(el, 'tab', 'page-user'), el, d(el, 'theme', 'theme-blue')),
    'jump-char': (e, el) => { e?.stopPropagation?.(); ctx.jumpToChar?.(d(el, 'char')); },
    'select-char': (_e, el) => handleSelectChar(el),
    'expand-char-nav': (e, el) => handleExpandCharNav(e, el),
    'pick-option': (e, el) => handlePickOption(e, el),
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
    ['toggle-portrait-focus', togglePortraitFocus], ['switch-portrait', onSwitchPortrait], ['retry-portrait', retryPortrait],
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
    ['reset-tag-inputs', optSettings.resetTagInputs],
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
    'tag-open-input': (e, el) => {
      state.optTagOpen = String(/** @type {HTMLInputElement} */ (el || e.target).value || '<selection>');
      state.tabRendered['page-opt'] = false;
      saveSettings();
    },
    'tag-close-input': (e, el) => {
      state.optTagClose = String(/** @type {HTMLInputElement} */ (el || e.target).value || '</selection>');
      state.tabRendered['page-opt'] = false;
      saveSettings();
    },
  };
  const change = {
    'change-portrait-fit': (e) => optSettings.changePortraitFitMode(e),
    'select-custom-char': (e) => customPanel.onCustomCharSelect(e),
  };
  return { click, input, change };
}
