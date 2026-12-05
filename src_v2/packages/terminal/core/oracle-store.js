/**
 * @file oracle-store.js
 * @description 故事神鱼配置、对话记录、自选章节、巡检元数据与柔和拉回注入持久化存取
 */

import { readLatestMvuData } from '../../../shared/contracts/mvu-keys.js';
import {
  resolveApiFn,
  apiGetVariables,
  apiInsertOrAssignVariables,
  apiGetLastMessageId,
} from './host-env.js';
import { sharedQueue } from './state.js';

const ORACLE_CONFIG_KEY = 'fx_oracle_config';
const ORACLE_LOGS_KEY = 'fx_oracle_logs';
const ORACLE_MANUAL_KEYS = 'fx_oracle_manual_chapters';
const ORACLE_META_KEY = 'fx_oracle_chat_meta';
export const ORACLE_GUARD_ID = 'WuWa_Oracle_Guard';
const ORACLE_GUARD_KEY = 'fx_oracle_guard';

export const DEFAULT_ORACLE_CONFIG = {
  autoCheckEnabled: true,
  autoCheckInterval: 10,
  recentFloors: 5,
  oracleHistoryCount: 6,
  versionWindow: 1,
  personaId: 'leviathan',
  customPersonaText: '',
  autoCheckPromptDismissed: false,
};

export function getOracleConfig() {
  try {
    const raw = apiGetVariables({ type: 'global' })?.[ORACLE_CONFIG_KEY];
    return { ...DEFAULT_ORACLE_CONFIG, ...(raw && typeof raw === 'object' ? raw : {}) };
  } catch {
    return { ...DEFAULT_ORACLE_CONFIG };
  }
}

export async function saveOracleConfig(patch) {
  const next = { ...getOracleConfig(), ...(patch || {}) };
  await apiInsertOrAssignVariables({ [ORACLE_CONFIG_KEY]: next }, { type: 'global' });
  return next;
}

export function getOracleLogs() {
  try {
    const raw = apiGetVariables({ type: 'chat' })?.[ORACLE_LOGS_KEY];
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

export async function clearOracleLogs() {
  await apiInsertOrAssignVariables({ [ORACLE_LOGS_KEY]: [] }, { type: 'chat' });
}

export async function appendOracleLogs(items) {
  const cur = getOracleLogs();
  const merged = [...cur, ...items].slice(-40);
  await apiInsertOrAssignVariables({ [ORACLE_LOGS_KEY]: merged }, { type: 'chat' });
  return merged;
}

export async function deleteOracleLogById(entryId) {
  const next = getOracleLogs().filter((item) => item && item.id !== entryId);
  await apiInsertOrAssignVariables({ [ORACLE_LOGS_KEY]: next }, { type: 'chat' });
  return next;
}

export async function setOracleLogApplied(entryId, applied) {
  const logs = getOracleLogs();
  let matched = false;
  const next = logs.map((item) => {
    if (entryId && item && item.id === entryId && item.patch) {
      matched = true;
      return { ...item, patch: { ...item.patch, applied: Boolean(applied) } };
    }
    return item;
  });
  if (!matched && !applied) {
    for (let i = next.length - 1; i >= 0; i--) {
      if (next[i]?.patch?.applied) {
        next[i] = { ...next[i], patch: { ...next[i].patch, applied: false } };
        break;
      }
    }
  }
  await apiInsertOrAssignVariables({ [ORACLE_LOGS_KEY]: next }, { type: 'chat' });
  return next;
}

export async function appendUserOracleMessage(mode, text) {
  const labelMap = { check_plot: '检查剧情', diagnose: '检查变量' };
  const entry = {
    id: `ora_u_${Date.now().toString(36)}`,
    role: 'user',
    mode,
    ts: Date.now(),
    text: String(text || '').trim() || labelMap[mode] || '向神鱼提问',
  };
  await appendOracleLogs([entry]);
  return entry;
}

export function getOracleManualChapters() {
  try {
    const raw = apiGetVariables({ type: 'chat' })?.[ORACLE_MANUAL_KEYS];
    return Array.isArray(raw) ? raw.filter((x) => typeof x === 'string' && x.trim()) : [];
  } catch {
    return [];
  }
}

export async function saveOracleManualChapters(keys) {
  const clean = Array.isArray(keys) ? Array.from(new Set(keys.filter(Boolean))) : [];
  await apiInsertOrAssignVariables({ [ORACLE_MANUAL_KEYS]: clean }, { type: 'chat' });
  return clean;
}

export function getOracleChatMeta() {
  try {
    const raw = apiGetVariables({ type: 'chat' })?.[ORACLE_META_KEY];
    return raw && typeof raw === 'object' ? raw : { lastAutoFloor: 0, hasUnread: false };
  } catch {
    return { lastAutoFloor: 0, hasUnread: false };
  }
}

export async function saveOracleChatMeta(patch) {
  const next = { ...getOracleChatMeta(), ...(patch || {}) };
  await apiInsertOrAssignVariables({ [ORACLE_META_KEY]: next }, { type: 'chat' });
  return next;
}

export function isOracleQueuedOrRunning() {
  return sharedQueue.generationQueue.some((t) => t && t.type === 'oracle' && !t._cancelled);
}

function safeInject(entries) {
  const fn = resolveApiFn('injectPrompts');
  if (fn) try { fn(entries); } catch { /* ignore */ }
}

function safeUninject(ids) {
  const fn = resolveApiFn('uninjectPrompts');
  if (fn) try { fn(ids); } catch { /* ignore */ }
}

export function getOracleGuard() {
  try {
    const g = apiGetVariables({ type: 'chat' })?.[ORACLE_GUARD_KEY];
    return g && typeof g === 'object' && g.active ? g : null;
  } catch {
    return null;
  }
}

export async function setOracleGuard({ hint = '', chapterDisplay = '' } = {}) {
  const guard = {
    active: true,
    anchorMsgId: apiGetLastMessageId(),
    chapterDisplay,
    ttl: 3,
    hint: String(hint || '').trim(),
    updatedAt: Date.now(),
  };
  await apiInsertOrAssignVariables({ [ORACLE_GUARD_KEY]: guard }, { type: 'chat' });
  syncOracleGuardInjection();
  return guard;
}

export async function clearOracleGuard() {
  await apiInsertOrAssignVariables({ [ORACLE_GUARD_KEY]: null }, { type: 'chat' });
  safeUninject([ORACLE_GUARD_ID]);
}

export function syncOracleGuardInjection() {
  const guard = getOracleGuard();
  if (!guard) {
    safeUninject([ORACLE_GUARD_ID]);
    return;
  }
  const lastId = apiGetLastMessageId();
  const stat = readLatestMvuData(-1)?.stat_data || null;
  const curDisplay = String(stat?.剧情?.剧情显示 || stat?.剧情显示 || '').trim();
  const expired = Number.isFinite(guard.anchorMsgId) && lastId >= 0 && lastId - guard.anchorMsgId >= (guard.ttl || 3);
  const rewound = Number.isFinite(guard.anchorMsgId) && lastId >= 0 && lastId < guard.anchorMsgId;
  const chapterChanged = Boolean(guard.chapterDisplay && curDisplay && curDisplay !== guard.chapterDisplay);

  if (expired || rewound || chapterChanged) {
    apiInsertOrAssignVariables({ [ORACLE_GUARD_KEY]: null }, { type: 'chat' }).catch(() => {});
    safeUninject([ORACLE_GUARD_ID]);
    return;
  }

  const hintLine = guard.hint ? `\n参考方向：${guard.hint}` : '';
  safeInject([{
    id: ORACLE_GUARD_ID,
    content:
      `[故事神鱼 · 柔和过渡提示 (${curDisplay || guard.chapterDisplay || '当前章节'})]\n` +
      '请在不生硬打断当前角色互动的前提下，于未来 1~2 回合内自然地把场景和话题衔接回当前章节目标。' +
      hintLine,
    position: 'in_chat',
    depth: 1,
    role: 'system',
    should_scan: false,
  }]);
}
