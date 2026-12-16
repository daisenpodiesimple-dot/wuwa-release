/**
 * @file state-settings.js
 * @description 状态栏响应式运行状态、防抖串行全局设置持久化、宿主 toastr 提示与样式变量应用
 */

import { showHostToast } from '../../../shared/bridge/tavern-api.js';
import { STATUS_BAR_GLOBAL_SETTINGS_KEY } from '../../../shared/contracts/mvu-keys.js';
import { byId, getHostDocument, getSbRoot, q, resolveApiFn } from './dom-scope.js';

export const state = {
  lastActiveTabBtn: null,
  currentActiveChar: null,
  charSubTab: 'bond',
  charSubTabUserPicked: false,
  isCharNavExpanded: false,
  isInjectionEnabled: false,
  targetMessageId: -1,
  isFloorDeferred: false,
  isFloatHudOpen: false,
  tabRendered: { 'page-user': false, 'page-story': false, 'page-chars': false, 'page-opt': false, 'page-settings': false },

  // 设置面板持久化字段（共 15 项）
  optTagOpen: '<selection>',
  optTagClose: '</selection>',
  isDarkMode: true,
  showCharPortrait: true,
  actionUiEnabled: true,
  minimalMode: false,
  portraitFitMode: 'height',
  viewportHeight: 380,
  portraitOverlayOpacity: 60,
  portraitUiOffset: 80,
  customPortraitCache: {},
  customPortraitConfig: {},
  customAddedPortraits: {},
  portraitSwitchIndex: {},
  portraitStageChoice: {},
};

const TOAST_LEVELS = new Set(['info', 'success', 'warning', 'error']);
const TOAST_CALL_OPTIONS = { timeOut: 4000, positionClass: 'toast-top-center', preventDuplicates: true };
const SAVE_DEBOUNCE_MS = 250;

/** @type {null | ((forcedData?: Record<string, any> | null) => void)} */
let rerenderHook = null;
/** @type {ReturnType<typeof setTimeout> | null} */
let saveSettingsTimer = null;
let settingsDirty = false;
/** @type {Promise<void>} */
let saveWriteChain = Promise.resolve();
let profileRevision = 0;

export function registerRerenderHook(fn) {
  rerenderHook = typeof fn === 'function' ? fn : null;
}

export function triggerRerender(forcedData = null) {
  if (typeof rerenderHook === 'function') rerenderHook(forcedData);
}

export function bumpProfileRevision() {
  profileRevision += 1;
  return profileRevision;
}

export function getProfileRevision() {
  return profileRevision;
}

export function markAllTabsDirty() {
  state.tabRendered = { 'page-user': false, 'page-story': false, 'page-chars': false, 'page-opt': false, 'page-settings': false };
}

/**
 * 提示通知封装（单次选项传参零全局污染；兼容 toast(msg, type, title) 与 toast.warning(msg)）
 */
export function toast(msg, type = 'info', title = '') {
  let fn = type;
  let text = msg;
  if (TOAST_LEVELS.has(msg) && typeof type === 'string' && !TOAST_LEVELS.has(type)) {
    fn = msg;
    text = type;
  }
  const level = TOAST_LEVELS.has(fn) ? fn : 'info';
  showHostToast(level, String(text ?? ''), title || '', { ...TOAST_CALL_OPTIONS });
}
toast.info = (msg, title = '') => toast(msg, 'info', title);
toast.success = (msg, title = '') => toast(msg, 'success', title);
toast.warning = (msg, title = '') => toast(msg, 'warning', title);
toast.error = (msg, title = '') => toast(msg, 'error', title);

function buildPersistedSettingsPayload() {
  return {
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
    portraitStageChoice: { ...state.portraitStageChoice },
  };
}

export async function loadSettings() {
  try {
    const gv = resolveApiFn('getVariables');
    if (!gv) return;
    const vars = await gv({ type: 'global' });
    const s = vars?.[STATUS_BAR_GLOBAL_SETTINGS_KEY];
    if (!s || typeof s !== 'object') return;
    if (typeof s.optTagOpen === 'string') state.optTagOpen = s.optTagOpen;
    if (typeof s.optTagClose === 'string') state.optTagClose = s.optTagClose;
    if (typeof s.isDarkMode === 'boolean') state.isDarkMode = s.isDarkMode;
    if (typeof s.isInjectionEnabled === 'boolean') state.isInjectionEnabled = s.isInjectionEnabled;
    if (typeof s.showCharPortrait === 'boolean') state.showCharPortrait = s.showCharPortrait;
    if (typeof s.actionUiEnabled === 'boolean') state.actionUiEnabled = s.actionUiEnabled;
    if (typeof s.minimalMode === 'boolean') state.minimalMode = s.minimalMode;
    if (s.portraitFitMode === 'height' || s.portraitFitMode === 'width') state.portraitFitMode = s.portraitFitMode;
    if (typeof s.viewportHeight === 'number' && s.viewportHeight >= 190 && s.viewportHeight <= 760) state.viewportHeight = s.viewportHeight;
    if (typeof s.portraitOverlayOpacity === 'number' && Number.isFinite(s.portraitOverlayOpacity)) {
      state.portraitOverlayOpacity = Math.min(85, Math.max(0, s.portraitOverlayOpacity));
    }
    if (typeof s.portraitUiOffset === 'number' && s.portraitUiOffset >= 0 && s.portraitUiOffset <= 300) {
      state.portraitUiOffset = s.portraitUiOffset;
    }
    if (s.customPortraitConfig && typeof s.customPortraitConfig === 'object') state.customPortraitConfig = { ...s.customPortraitConfig };
    if (s.customAddedPortraits && typeof s.customAddedPortraits === 'object') state.customAddedPortraits = { ...s.customAddedPortraits };
    if (s.portraitStageChoice && typeof s.portraitStageChoice === 'object') state.portraitStageChoice = { ...s.portraitStageChoice };
    if (s.portraitSwitchIndex && typeof s.portraitSwitchIndex === 'object') state.portraitSwitchIndex = { ...s.portraitSwitchIndex };
  } catch (e) {
    console.warn('[StatusBar] loadSettings failed:', e);
  }
}

function enqueueSettingsWrite() {
  settingsDirty = false;
  const payload = buildPersistedSettingsPayload();
  saveWriteChain = saveWriteChain
    .catch(() => {})
    .then(async () => {
      const gv = resolveApiFn('getVariables');
      const rv = resolveApiFn('replaceVariables');
      if (!gv || !rv) return;
      const resolved = await gv({ type: 'global' });
      const next = resolved && typeof resolved === 'object' ? resolved : {};
      next[STATUS_BAR_GLOBAL_SETTINGS_KEY] = payload;
      await rv(next, { type: 'global' });
    })
    .catch((e) => {
      console.warn('[StatusBar] saveSettings failed:', e);
    });
  return saveWriteChain;
}

/**
 * 保存全局设置（250ms 尾缘防抖 + 串行写队列，防止滑块/输入高频轰炸全局存储）
 */
export function saveSettings() {
  settingsDirty = true;
  if (saveSettingsTimer !== null) clearTimeout(saveSettingsTimer);
  saveSettingsTimer = setTimeout(() => {
    saveSettingsTimer = null;
    void enqueueSettingsWrite();
  }, SAVE_DEBOUNCE_MS);
}

/**
 * 立即落盘尚未写入的防抖设置（供 `teardown()` / `pagehide` 调用）
 * @returns {Promise<void>}
 */
export function flushSettings() {
  if (saveSettingsTimer !== null) {
    clearTimeout(saveSettingsTimer);
    saveSettingsTimer = null;
  }
  if (settingsDirty) return enqueueSettingsWrite();
  return saveWriteChain;
}

export function injectChangePrompt(msg, force = false) {
  if (!force && !state.isInjectionEnabled) return;
  const hostDoc = getHostDocument();
  const inp = /** @type {HTMLTextAreaElement | null} */ (hostDoc?.querySelector('#send_textarea') || null);
  if (inp) {
    const promptText = `\n[系统最高优先级指令（状态变量强制变更）：${msg}]`;
    const cur = inp.value.trim();
    inp.value = cur ? `${cur}${promptText}` : promptText.trim();
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    inp.focus();
  }
}

export function applyDayNight() {
  const sbRoot = getSbRoot();
  if (sbRoot) sbRoot.classList.toggle('light-mode', !state.isDarkMode);
  const label = byId('mode-label');
  if (label) label.textContent = state.isDarkMode ? '黑夜' : '白天';
  const btn = byId('mode-toggle-btn');
  if (btn) btn.classList.toggle('active', !state.isDarkMode);
}

export function applyActionUiNav() {
  const nav = q('.tide-nav');
  if (nav) nav.classList.toggle('action-disabled', !state.actionUiEnabled);
}

export function applyMinimal() {
  const sbRoot = getSbRoot();
  if (sbRoot) sbRoot.classList.toggle('mvu-minimal-active', Boolean(state.minimalMode));
}

export function applyViewportHeight() {
  const sbRoot = getSbRoot();
  if (sbRoot) sbRoot.style.setProperty('--viewport-height', `${state.viewportHeight}px`);
}

export function applyOverlayOpacity() {
  const sbRoot = getSbRoot();
  if (sbRoot) sbRoot.style.setProperty('--portrait-overlay-opacity', (state.portraitOverlayOpacity / 100).toFixed(2));
}

export function applyUiOffset() {
  const sbRoot = getSbRoot();
  if (sbRoot) sbRoot.style.setProperty('--portrait-ui-offset', `${state.portraitUiOffset}px`);
}

export function applyPortraitFitMode() {
  const card = q('.tide-card');
  if (card) card.classList.toggle('portrait-fit-width', state.portraitFitMode === 'width');
}
