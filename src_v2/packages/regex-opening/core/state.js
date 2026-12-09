/**
 * @file state.js
 * @description [开场白]鸣潮开场 响应式状态存储、模式派生选择器与内部事件总线
 */

import { DEFAULT_SHELL_CREDITS, clampShellCredits } from '../../../shared/contracts/economy-constants.js';
import { WW_AUTO_COMPANION_LS_KEY } from '../data/constants.js';

export function readStoredAutoCompanion() {
  try {
    const raw = localStorage.getItem(WW_AUTO_COMPANION_LS_KEY);
    if (raw === 'false') return false;
    if (raw === 'true') return true;
  } catch {
    // ignore
  }
  return true;
}

export const state = {
  page: 0,
  maxPage: 0,
  /** @type {'原著漂泊者' | '自定义漂泊者' | '共鸣者' | '完全自定义' | null} */
  mode: null,
  myGender: '男',
  npcGender: '女',
  combatScheme: '官方',
  /** 开局初始贝币（默认 50,000） */
  initCredits: DEFAULT_SHELL_CREDITS,
  initCreditsCustom: false,
  /** 开局自动附带当前版本前已完成支线记忆（默认开启） */
  autoUnlockCompanion: readStoredAutoCompanion(),
  autoCompanionUserTouched: false,
  /** @type {Array<{ 属性: string, 能力: string }>} */
  attrs: [],
  /** 漂泊者模式下用户对 NPC 开关的手动选择记忆 */
  npcUserPref: false,

  /** 环境与世界书回显缓存 */
  cachedStoryMap: null,
  targetBookName: null,
  initEntryUid: null,
  openingEntryUid: null,
  cachedOpeningContent: '',
  chatProfileLoaded: false,
  lastRestoredProfile: null,

  /** 生命周期与跨子模块协调位（替代旧版 window.wwAgreementOpen 等全局变量） */
  agreementOpen: false,
  begunApplied: false,
  begunByStatus: false,
  loaderHidden: false,

  /** 主题切换联动音乐回调（由 music-player 注册） */
  /** @type {((themeKey: string) => void) | null} */
  onThemeMusicSwitch: null,
};

export function isRoverMode() {
  return state.mode === '原著漂泊者' || state.mode === '自定义漂泊者';
}

export function customCharMode() {
  return state.mode === '共鸣者' || state.mode === '完全自定义';
}

export function formSkipped() {
  return state.mode === '原著漂泊者';
}

export function combatVisible() {
  if (state.mode === '共鸣者') return true;
  if (state.mode === '自定义漂泊者') return state.combatScheme === '自填';
  return false;
}

export function modeLabel() {
  switch (state.mode) {
    case '原著漂泊者':
      return '原著漂泊者';
    case '自定义漂泊者':
      return '自定义漂泊者（战力：' + (state.combatScheme === '官方' ? '官方' : '自填') + '）';
    case '共鸣者':
      return '自定义角色 · 共鸣者';
    case '完全自定义':
      return '自定义角色 · 完全自定义';
    default:
      return '未选择';
  }
}

/**
 * 读取指定选择器表单控件去首尾空白的字符串值
 * @param {string} sel
 * @returns {string}
 */
export function v(sel) {
  const $ = window.jQuery;
  if ($) return ($(sel).val() || '').toString().trim();
  const el = /** @type {HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | null} */ (
    document.querySelector(sel)
  );
  return (el?.value || '').toString().trim();
}

/**
 * 派发开场白内部自定义事件（基于原生 CustomEvent，避免依赖 jQuery 事件池）
 * @param {'ww:loader-hidden' | 'ww:story-begun' | 'ww:story-resume' | 'ww:agreement-closed'} eventName
 */
export function resolveInitCredits() {
  if (state.initCreditsCustom) {
    const raw = v('#ww-init-credits-custom');
    return raw ? clampShellCredits(raw, DEFAULT_SHELL_CREDITS) : DEFAULT_SHELL_CREDITS;
  }
  return clampShellCredits(state.initCredits, DEFAULT_SHELL_CREDITS);
}

export function syncAutoCompanionPreference(enabled, { persist = true } = {}) {
  const next = Boolean(enabled);
  state.autoUnlockCompanion = next;
  if (persist) {
    try {
      localStorage.setItem(WW_AUTO_COMPANION_LS_KEY, next ? 'true' : 'false');
    } catch {
      // ignore
    }
  }
  if (typeof document !== 'undefined') {
    ['ww-auto-unlock-companion', 'ww-preset-auto-companion'].forEach((id) => {
      const el = /** @type {HTMLInputElement | null} */ (document.getElementById(id));
      if (el) el.checked = next;
    });
  }
  return next;
}

export function isAutoCompanionEnabled() {
  if (typeof document !== 'undefined') {
    const el = /** @type {HTMLInputElement | null} */ (
      document.getElementById('ww-auto-unlock-companion')
    );
    if (el) return Boolean(el.checked);
  }
  return Boolean(state.autoUnlockCompanion);
}

export function emitOpeningEvent(eventName) {
  try {
    document.dispatchEvent(new CustomEvent(eventName));
  } catch {
    // ignore
  }
}
