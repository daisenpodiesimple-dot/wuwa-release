/**
 * @file state-settings.js
 * @description 状态栏响应式运行状态、全局设置持久化、宿主 toastr 提示与样式变量应用
 */

import { STATUS_BAR_GLOBAL_SETTINGS_KEY } from '../../../shared/contracts/mvu-keys.js';

export const state = {
  lastActiveTabBtn: null,
  currentActiveChar: null,
  charSubTab: 'bond',
  isCharNavExpanded: false,
  isInjectionEnabled: false,
  tabRendered: {
    'page-user': false,
    'page-story': false,
    'page-chars': false,
    'page-opt': false,
    'page-settings': false,
  },
  renderDebounceTimer: null,
  portraitShowTimer: null,

  // 设置面板持久化字段（共 14 项）
  optTagOpen: '<selection>',
  optTagClose: '</selection>',
  isDarkMode: true,
  showCharPortrait: true,
  actionUiEnabled: true,
  minimalMode: false,
  portraitFitMode: 'height',
  viewportHeight: 380,
  portraitOverlayOpacity: 50,
  portraitUiOffset: 80,
  customPortraitCache: {},
  customPortraitConfig: {},
  customAddedPortraits: {},
  portraitSwitchIndex: {},
};

/** @type {null | ((forcedData?: Record<string, any> | null) => void)} */
let rerenderHook = null;

export function registerRerenderHook(fn) {
  rerenderHook = fn;
}

export function triggerRerender(forcedData = null) {
  if (typeof rerenderHook === 'function') {
    rerenderHook(forcedData);
  }
}

export function markAllTabsDirty() {
  state.tabRendered = {
    'page-user': false,
    'page-story': false,
    'page-chars': false,
    'page-opt': false,
    'page-settings': false,
  };
}

function getHostToastr() {
  try {
    const host =
      (typeof window.parent !== 'undefined' && window.parent) ||
      (typeof top !== 'undefined' && top) ||
      window;
    return host?.toastr || undefined;
  } catch {
    return undefined;
  }
}

export function initHostToastrDefaults() {
  try {
    const t = getHostToastr();
    if (t && t.options) {
      t.options = { positionClass: 'toast-top-center', timeOut: '4000' };
    }
  } catch (e) {
    console.warn('[StatusBar] toastr 初始化失败', e);
  }
}

export const toast = {
  info(msg) {
    getHostToastr()?.info?.(msg);
  },
  success(msg) {
    getHostToastr()?.success?.(msg);
  },
  warning(msg) {
    getHostToastr()?.warning?.(msg);
  },
  error(msg) {
    getHostToastr()?.error?.(msg);
  },
};

export async function loadSettings() {
  try {
    if (typeof getVariables !== 'function') return;
    const vars = getVariables({ type: 'global' });
    const s = vars?.[STATUS_BAR_GLOBAL_SETTINGS_KEY];
    if (!s || typeof s !== 'object') return;
    if (typeof s.optTagOpen === 'string') state.optTagOpen = s.optTagOpen;
    if (typeof s.optTagClose === 'string') state.optTagClose = s.optTagClose;
    if (typeof s.isDarkMode === 'boolean') state.isDarkMode = s.isDarkMode;
    if (typeof s.isInjectionEnabled === 'boolean') state.isInjectionEnabled = s.isInjectionEnabled;
    if (typeof s.showCharPortrait === 'boolean') state.showCharPortrait = s.showCharPortrait;
    if (typeof s.actionUiEnabled === 'boolean') state.actionUiEnabled = s.actionUiEnabled;
    if (typeof s.minimalMode === 'boolean') state.minimalMode = s.minimalMode;
    if (s.portraitFitMode === 'height' || s.portraitFitMode === 'width') {
      state.portraitFitMode = s.portraitFitMode;
    }
    if (typeof s.viewportHeight === 'number' && s.viewportHeight >= 190 && s.viewportHeight <= 760) {
      state.viewportHeight = s.viewportHeight;
    }
    if (
      typeof s.portraitOverlayOpacity === 'number' &&
      s.portraitOverlayOpacity >= 0 &&
      s.portraitOverlayOpacity <= 100
    ) {
      state.portraitOverlayOpacity = s.portraitOverlayOpacity;
    }
    if (
      typeof s.portraitUiOffset === 'number' &&
      s.portraitUiOffset >= 0 &&
      s.portraitUiOffset <= 300
    ) {
      state.portraitUiOffset = s.portraitUiOffset;
    }
    if (s.customPortraitConfig && typeof s.customPortraitConfig === 'object') {
      state.customPortraitConfig = { ...s.customPortraitConfig };
    }
    if (s.customAddedPortraits && typeof s.customAddedPortraits === 'object') {
      state.customAddedPortraits = { ...s.customAddedPortraits };
    }
    if (s.portraitSwitchIndex && typeof s.portraitSwitchIndex === 'object') {
      state.portraitSwitchIndex = { ...s.portraitSwitchIndex };
    }
  } catch (e) {
    console.warn('[StatusBar] loadSettings failed:', e);
  }
}

export function saveSettings() {
  try {
    // 使用 replaceVariables 完全替换，避免 insertOrAssignVariables 的深度合并导致删除不生效
    if (typeof getVariables !== 'function' || typeof replaceVariables !== 'function') return;
    const vars = getVariables({ type: 'global' });
    vars[STATUS_BAR_GLOBAL_SETTINGS_KEY] = {
      optTagOpen: state.optTagOpen,
      optTagClose: state.optTagClose,
      isDarkMode: state.isDarkMode,
      isInjectionEnabled: state.isInjectionEnabled,
      showCharPortrait: state.showCharPortrait,
      actionUiEnabled: state.actionUiEnabled,
      minimalMode: state.minimalMode,
      portraitFitMode: state.portraitFitMode,
      viewportHeight: state.viewportHeight,
      portraitOverlayOpacity: state.portraitOverlayOpacity,
      portraitUiOffset: state.portraitUiOffset,
      customPortraitConfig: { ...state.customPortraitConfig },
      customAddedPortraits: { ...state.customAddedPortraits },
      portraitSwitchIndex: { ...state.portraitSwitchIndex },
    };
    replaceVariables(vars, { type: 'global' });
  } catch (e) {
    console.warn('[StatusBar] saveSettings failed:', e);
  }
}

export function getInjSuffix() {
  return state.isInjectionEnabled
    ? '\n\n(提示词注入开关【已开】：修改将直接通知AI。如需静默修改请在设置界面关闭开关)'
    : '\n\n(当前为静默调整，不会通知AI。⚠️ 注意：如果是重置角色条目、重大改动，请务必先在设置界面打开开关，否则AI可能会无视修改！)';
}

export function injectChangePrompt(msg, force = false) {
  if (!force && !state.isInjectionEnabled) return;
  const inp = /** @type {HTMLTextAreaElement | null} */ (
    window.parent?.document?.querySelector('#send_textarea') ||
      document.querySelector('#send_textarea')
  );
  if (inp) {
    const promptText = `\n[系统最高优先级指令（状态变量强制变更）：${msg}]`;
    const cur = inp.value.trim();
    inp.value = cur ? `${cur}${promptText}` : promptText.trim();
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    inp.focus();
  }
}

export function applyDayNight() {
  const root = document.body;
  if (state.isDarkMode) root.classList.remove('light-mode');
  else root.classList.add('light-mode');
  $('#mode-label').text(state.isDarkMode ? '黑夜' : '白天');
  const btn = $('#mode-toggle-btn');
  if (state.isDarkMode) btn.removeClass('active');
  else btn.addClass('active');
}

export function applyActionUiNav() {
  $('.tide-nav').toggleClass('action-disabled', !state.actionUiEnabled);
}

export function applyMinimal() {
  if (state.minimalMode) document.body.classList.add('mvu-minimal');
  else document.body.classList.remove('mvu-minimal');
}

export function applyViewportHeight() {
  document.documentElement.style.setProperty('--viewport-height', state.viewportHeight + 'px');
}

export function applyOverlayOpacity() {
  document.documentElement.style.setProperty(
    '--portrait-overlay-opacity',
    (state.portraitOverlayOpacity / 100).toFixed(2)
  );
}

export function applyUiOffset() {
  document.documentElement.style.setProperty('--portrait-ui-offset', state.portraitUiOffset + 'px');
}

export function applyPortraitFitMode() {
  const card = $('.tide-card');
  if (state.portraitFitMode === 'width') card.addClass('portrait-fit-width');
  else card.removeClass('portrait-fit-width');
}
