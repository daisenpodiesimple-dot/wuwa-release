/**
 * @file state.js
 * @description 世界书控制运行态单例、设置持久化（localStorage + TavernHelper 全局变量）与 UI 回调桥接
 */

import { SWITCHER_CONFIG } from '../data/config.js';
import {
  getHostWin,
  getGlobalVars,
  updateGlobalVars,
  getChatVars,
  saveChatVar,
  clearChatVar,
  setByPath,
} from './host-env.js';

export const TEMP_JUMP_BLUE_VAR_KEY = 'wuwa_temp_jump_blue';

export function createEmptyTempJumpBlue() {
  return {
    uids: [],
    names: [],
    versions: [],
    armedAtDepth: 0,
    expireAtDepth: 0,
    sourceLabel: '',
  };
}

export function normalizeTempJumpBlue(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.uids) || raw.uids.length === 0) {
    return createEmptyTempJumpBlue();
  }
  const uids = [...new Set(raw.uids.filter((u) => u !== undefined && u !== null && u !== ''))];
  if (uids.length === 0) return createEmptyTempJumpBlue();
  const names = Array.isArray(raw.names) ? raw.names.map((n) => String(n || '')).filter(Boolean) : [];
  const versions = Array.isArray(raw.versions)
    ? [...new Set(raw.versions.map((v) => String(v || '').replace(/^v/i, '').trim()).filter(Boolean))]
    : [];
  const armedAtDepth = Number.isFinite(Number(raw.armedAtDepth)) ? Math.max(0, Number(raw.armedAtDepth)) : 0;
  const expireAtDepth = Number.isFinite(Number(raw.expireAtDepth)) ? Math.max(0, Number(raw.expireAtDepth)) : 0;
  return {
    uids,
    names,
    versions,
    armedAtDepth,
    expireAtDepth,
    sourceLabel: typeof raw.sourceLabel === 'string' ? raw.sourceLabel.trim() : '',
  };
}

export const SWITCHER_STATE = {
  autoMode: true,
  floatVisible: true,
  floatPos: { top: '80px', left: '20px' },
  simpTradMode: 'simp',
  floatSizeMode: 'large',
  uiDarkMode: true,
  minimalMode: false, // 只读镜像：StatusBar / Opening 的 global statusBarSettings.minimalMode
};

export const currentData = {
  pairs: [],
  stories: [],
  summaries: [],
};

export function setCurrentData(nextData) {
  currentData.pairs = (nextData && nextData.pairs) || [];
  currentData.stories = (nextData && nextData.stories) || [];
  currentData.summaries = (nextData && nextData.summaries) || [];
}

export const runtimeState = {
  autoBlueUids: [],
  manualBlueUids: [],
  tempJumpBlue: createEmptyTempJumpBlue(),
  autoBlueInitDone: false,
  lastInputMemory: '',
  lastNextEventSnapshot: '',
  inputOverrideActive: false,
  heartbeatTick: 0,
  lastActiveStoryIds: '',
  floatProExpanded: false,
  currentView: 'chars',
  customRoverModeCache: { block: false, at: 0 },
  masterLoopTimer: null,
};

export const OTHER_ENTRIES_STATE = {
  allEntries: [],
  classified: [],
  hiddenUids: new Set(),
  triggeredUids: new Set(),
  triggeredTokenCount: null,
  showOnlyTriggered: false,
  isDetecting: false,
  _searchKw: '',
  _loaded: false,
  _loadedChatId: '',
  _pendingWrites: {},
  _writeTimer: null,
};

export const uiHooks = {
  refreshFloatingWindowContent: async () => {},
  refreshUIIfOpen: () => {},
  loadDataAndRender: async () => {},
  createFloatingWindow: () => {},
};

export function registerUiHooks(hooks) {
  Object.assign(uiHooks, hooks);
}

export function resetRuntimeTransientState() {
  if (runtimeState.masterLoopTimer) {
    clearInterval(runtimeState.masterLoopTimer);
    runtimeState.masterLoopTimer = null;
  }
  if (OTHER_ENTRIES_STATE._writeTimer) {
    clearTimeout(OTHER_ENTRIES_STATE._writeTimer);
    OTHER_ENTRIES_STATE._writeTimer = null;
  }
  runtimeState.autoBlueInitDone = false;
  runtimeState.lastInputMemory = '';
  runtimeState.lastNextEventSnapshot = '';
  runtimeState.inputOverrideActive = false;
  runtimeState.heartbeatTick = 0;
  runtimeState.lastActiveStoryIds = '';
  runtimeState.customRoverModeCache = { block: false, at: 0 };
  runtimeState.tempJumpBlue = createEmptyTempJumpBlue();
}

function getStorage() {
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
    return getHostWin()?.localStorage || null;
  } catch {
    return null;
  }
}

export function saveSettings() {
  try {
    const store = getStorage();
    if (!store) return;
    store.setItem(
      SWITCHER_CONFIG.storageKey,
      JSON.stringify({
        autoMode: SWITCHER_STATE.autoMode,
        floatVisible: SWITCHER_STATE.floatVisible,
        floatPos: SWITCHER_STATE.floatPos,
        simpTradMode: SWITCHER_STATE.simpTradMode,
        floatSizeMode: SWITCHER_STATE.floatSizeMode,
      })
    );
  } catch {
    // ignore
  }
}

export function loadSettings() {
  try {
    const store = getStorage();
    if (!store) return;
    const raw = store.getItem(SWITCHER_CONFIG.storageKey);
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed && typeof parsed === 'object') {
      Object.assign(SWITCHER_STATE, parsed);
    }
  } catch {
    // ignore
  }
}

export async function loadWbUiDarkMode() {
  try {
    const g = await getGlobalVars();
    if (g && g.wuwa_wb_ui_dark !== undefined) {
      SWITCHER_STATE.uiDarkMode = g.wuwa_wb_ui_dark === true;
    }
  } catch {
    // ignore
  }
}

export async function saveWbUiDarkMode() {
  try {
    await updateGlobalVars((v) => {
      setByPath(v, 'wuwa_wb_ui_dark', SWITCHER_STATE.uiDarkMode);
      return v;
    });
  } catch {
    // ignore
  }
}

export async function loadWbUiSizeMode() {
  try {
    const g = await getGlobalVars();
    if (g && g.wuwa_wb_ui_size !== undefined) {
      SWITCHER_STATE.floatSizeMode = g.wuwa_wb_ui_size === 'large' ? 'large' : 'small';
    }
  } catch {
    // ignore
  }
}

export async function saveWbUiSizeMode() {
  try {
    await updateGlobalVars((v) => {
      setByPath(v, 'wuwa_wb_ui_size', SWITCHER_STATE.floatSizeMode);
      return v;
    });
  } catch {
    // ignore
  }
}

export async function loadWbSimpTradMode() {
  try {
    const g = await getGlobalVars();
    if (g && g.wuwa_wb_simp_trad !== undefined) {
      SWITCHER_STATE.simpTradMode = g.wuwa_wb_simp_trad === 'trad' ? 'trad' : 'simp';
    }
  } catch {
    // ignore
  }
}

export async function saveWbSimpTradMode() {
  try {
    await updateGlobalVars((v) => {
      setByPath(v, 'wuwa_wb_simp_trad', SWITCHER_STATE.simpTradMode);
      return v;
    });
  } catch {
    // ignore
  }
}

export async function loadWbMinimalMode() {
  try {
    const g = await getGlobalVars();
    const s = g && g.statusBarSettings;
    if (s && typeof s.minimalMode === 'boolean') {
      SWITCHER_STATE.minimalMode = s.minimalMode;
    }
  } catch {
    // ignore
  }
}

export async function loadAutoBlueUids() {
  try {
    const g = await getGlobalVars();
    if (g && Array.isArray(g.wuwa_auto_blue_uids)) {
      runtimeState.autoBlueUids = [...g.wuwa_auto_blue_uids];
    }
    if (g && Array.isArray(g.wuwa_manual_blue_uids)) {
      runtimeState.manualBlueUids = [...g.wuwa_manual_blue_uids];
    }
  } catch {
    // ignore
  }
}

export async function saveAutoBlueUids() {
  try {
    await updateGlobalVars((v) => {
      setByPath(v, 'wuwa_auto_blue_uids', [...runtimeState.autoBlueUids]);
      setByPath(v, 'wuwa_manual_blue_uids', [...runtimeState.manualBlueUids]);
      return v;
    });
  } catch {
    // ignore
  }
}

export function isProtectedBlueUid(uid) {
  if (runtimeState.manualBlueUids.includes(uid)) return true;
  const tempUids = runtimeState.tempJumpBlue?.uids;
  return Array.isArray(tempUids) && tempUids.includes(uid);
}

export async function loadTempJumpBlue() {
  try {
    const c = await getChatVars();
    runtimeState.tempJumpBlue = normalizeTempJumpBlue(c?.[TEMP_JUMP_BLUE_VAR_KEY]);
  } catch {
    runtimeState.tempJumpBlue = createEmptyTempJumpBlue();
  }
  return runtimeState.tempJumpBlue;
}

export async function saveTempJumpBlue() {
  const normalized = normalizeTempJumpBlue(runtimeState.tempJumpBlue);
  runtimeState.tempJumpBlue = normalized;
  if (normalized.uids.length === 0) {
    await clearChatVar(TEMP_JUMP_BLUE_VAR_KEY);
    return;
  }
  await saveChatVar(TEMP_JUMP_BLUE_VAR_KEY, {
    uids: [...normalized.uids],
    names: [...normalized.names],
    versions: [...normalized.versions],
    armedAtDepth: normalized.armedAtDepth,
    expireAtDepth: normalized.expireAtDepth,
    sourceLabel: normalized.sourceLabel,
  });
}
