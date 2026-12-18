/**
 * @file state.js
 * @description 世界书控制运行态单例、设置持久化（localStorage + TavernHelper 全局变量）、UID 索引与 UI 回调桥接
 */

import { readStorageJson, writeStorageJson } from '../../../shared/bridge/host.js';
import { isValidUid } from '../../../shared/utils/common.js';
import { DisposableStore } from '../../../shared/utils/dom.js';
import { SWITCHER_CONFIG } from '../data/config.js';
import {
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
  const uids = [...new Set(raw.uids.filter((u) => isValidUid(u)))];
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
  disposed: false,
  autoBlueUids: [],
  manualBlueUids: [],
  tempJumpBlue: createEmptyTempJumpBlue(),
  autoBlueInitDone: false,
  lastInputMemory: '',
  lastNextEventSnapshot: '',
  lastFloorZeroSig: '',
  inputOverrideActive: false,
  heartbeatTick: 0,
  lastModeSyncAt: 0,
  lastActiveStoryIds: '',
  floatProExpanded: false,
  floatCollapsed: false,
  currentView: 'chars',
  customRoverModeCache: { block: false, at: 0 },
  masterLoopTimer: null,
  disposables: new DisposableStore(),
};

export const OTHER_ENTRIES_STATE = {
  allEntries: [],
  classified: [],
  entryByUid: new Map(),
  classifiedByUid: new Map(),
  uidToClassifiedItem: new Map(),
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

export function rebuildOtherEntriesIndexes() {
  const st = OTHER_ENTRIES_STATE;
  st.entryByUid = new Map();
  st.classifiedByUid = new Map();
  st.uidToClassifiedItem = new Map();
  for (const e of st.allEntries) {
    if (e && isValidUid(e.uid)) st.entryByUid.set(e.uid, e);
  }
  for (const ci of st.classified) {
    if (ci?.entry && isValidUid(ci.entry.uid)) {
      st.classifiedByUid.set(ci.entry.uid, ci);
    }
    if (Array.isArray(ci?.allUids)) {
      for (const u of ci.allUids) {
        if (isValidUid(u)) st.uidToClassifiedItem.set(u, ci);
      }
    }
  }
}

export function clearOtherEntriesData() {
  const st = OTHER_ENTRIES_STATE;
  st.allEntries = [];
  st.classified = [];
  st.entryByUid.clear();
  st.classifiedByUid.clear();
  st.uidToClassifiedItem.clear();
  st.hiddenUids.clear();
  st.triggeredUids.clear();
  st.triggeredTokenCount = null;
  st.showOnlyTriggered = false;
  st._loaded = false;
  st._loadedChatId = '';
}

export const uiHooks = {
  refreshFloatingWindowContent: async () => {},
  refreshUIIfOpen: () => {},
  loadDataAndRender: async () => {},
  createFloatingWindow: () => {},
};

export function registerUiHooks(hooks) {
  Object.assign(uiHooks, hooks);
}

let pendingUiRefreshTimer = null;
let pendingUiRefreshLoad = false;

export function scheduleManagedTimeout(fn, ms = 0) {
  return runtimeState.disposables.setTimeout(fn, ms);
}

export function scheduleUiRefresh(delayMs = 300, { loadPanel = false } = {}) {
  if (runtimeState.disposed) return;
  if (loadPanel) pendingUiRefreshLoad = true;
  if (pendingUiRefreshTimer !== null) {
    clearTimeout(pendingUiRefreshTimer);
    pendingUiRefreshTimer = null;
  }
  pendingUiRefreshTimer = scheduleManagedTimeout(() => {
    pendingUiRefreshTimer = null;
    if (runtimeState.disposed) {
      pendingUiRefreshLoad = false;
      return;
    }
    const doLoad = pendingUiRefreshLoad;
    pendingUiRefreshLoad = false;
    if (doLoad) {
      uiHooks.loadDataAndRender();
      uiHooks.refreshFloatingWindowContent();
    } else {
      uiHooks.refreshFloatingWindowContent();
      uiHooks.refreshUIIfOpen();
    }
  }, delayMs);
}

export function clearChatTransientCaches() {
  runtimeState.autoBlueInitDone = false;
  runtimeState.lastInputMemory = '';
  runtimeState.lastNextEventSnapshot = '';
  runtimeState.lastFloorZeroSig = '';
  runtimeState.inputOverrideActive = false;
  runtimeState.heartbeatTick = 0;
  runtimeState.lastModeSyncAt = 0;
  runtimeState.lastActiveStoryIds = '';
  runtimeState.customRoverModeCache = { block: false, at: 0 };
  setCurrentData({ pairs: [], stories: [], summaries: [] });
  clearOtherEntriesData();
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
  if (pendingUiRefreshTimer !== null) {
    clearTimeout(pendingUiRefreshTimer);
    pendingUiRefreshTimer = null;
  }
  pendingUiRefreshLoad = false;
  if (runtimeState.disposables) {
    runtimeState.disposables.dispose();
  }
  runtimeState.disposables = new DisposableStore();
  clearChatTransientCaches();
  runtimeState.tempJumpBlue = createEmptyTempJumpBlue();
}

export function saveSettings() {
  writeStorageJson(SWITCHER_CONFIG.storageKey, {
    autoMode: SWITCHER_STATE.autoMode,
    floatVisible: SWITCHER_STATE.floatVisible,
    floatPos: SWITCHER_STATE.floatPos,
    simpTradMode: SWITCHER_STATE.simpTradMode,
    floatSizeMode: SWITCHER_STATE.floatSizeMode,
  });
}

export function loadSettings() {
  const parsed = readStorageJson(SWITCHER_CONFIG.storageKey, null);
  if (parsed && typeof parsed === 'object') {
    Object.assign(SWITCHER_STATE, parsed);
  }
}

export async function loadAllGlobalSettings(cachedGlobals = null) {
  try {
    const g = cachedGlobals || (await getGlobalVars());
    if (!g || typeof g !== 'object') return {};
    if (g.wuwa_wb_ui_dark !== undefined) {
      SWITCHER_STATE.uiDarkMode = g.wuwa_wb_ui_dark === true;
    }
    if (g.wuwa_wb_ui_size !== undefined) {
      SWITCHER_STATE.floatSizeMode = g.wuwa_wb_ui_size === 'large' ? 'large' : 'small';
    }
    if (g.wuwa_wb_simp_trad !== undefined) {
      SWITCHER_STATE.simpTradMode = g.wuwa_wb_simp_trad === 'trad' ? 'trad' : 'simp';
    }
    if (g.statusBarSettings && typeof g.statusBarSettings.minimalMode === 'boolean') {
      SWITCHER_STATE.minimalMode = g.statusBarSettings.minimalMode;
    }
    if (Array.isArray(g.wuwa_auto_blue_uids)) {
      runtimeState.autoBlueUids = [...g.wuwa_auto_blue_uids];
    }
    if (Array.isArray(g.wuwa_manual_blue_uids)) {
      runtimeState.manualBlueUids = [...g.wuwa_manual_blue_uids];
    }
    return g;
  } catch {
    return {};
  }
}

async function saveGlobalField(key, val) {
  try {
    await updateGlobalVars((v) => {
      setByPath(v, key, val);
      return v;
    });
  } catch {
    // ignore
  }
}

export async function saveWbUiDarkMode() {
  await saveGlobalField('wuwa_wb_ui_dark', SWITCHER_STATE.uiDarkMode);
}

export async function saveWbUiSizeMode() {
  await saveGlobalField('wuwa_wb_ui_size', SWITCHER_STATE.floatSizeMode);
}

export async function saveWbSimpTradMode() {
  await saveGlobalField('wuwa_wb_simp_trad', SWITCHER_STATE.simpTradMode);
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
