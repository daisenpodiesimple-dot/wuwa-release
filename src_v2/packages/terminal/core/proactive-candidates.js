/**
 * @file proactive-candidates.js
 * @description 飞讯主动消息配置读写、好感度读取、候选池筛选与线性加权抽样
 */

import { FEIXUN_DB } from '../data/feixun-db.js';
import {
  getHostWin,
  apiGetVariables,
  apiInsertOrAssignVariables,
} from './host-env.js';
import { uiState } from './state.js';
import {
  getFxGlobalConfig,
  saveFxGlobalConfig,
  getFeixunLogs,
} from './storage-config.js';
import { isCharUnavailableToday } from './availability-store.js';
import { fxParseGameTime } from './time-quote.js';

export function getProactiveConfig() {
  let g = null;
  try {
    g = apiGetVariables({ type: 'global' })?.fx_global_config?.proactive;
  } catch {
    // ignore
  }
  if (!g) g = {};
  if (typeof g.enabled === 'undefined') g.enabled = true;
  if (typeof g.mode === 'undefined') g.mode = 'default';
  if (!['all', 'female', 'male'].includes(g.gender_filter)) g.gender_filter = 'all';
  if (!Array.isArray(g.whitelist)) g.whitelist = [];
  if (!Array.isArray(g.blacklist)) g.blacklist = [];
  if (typeof g.floor_gap !== 'number') g.floor_gap = 6;
  if (typeof g.probability !== 'number') g.probability = 30;
  if (typeof g.affinity_weight !== 'boolean') g.affinity_weight = true;
  if (typeof g.affinity_threshold !== 'number') g.affinity_threshold = 50;
  if (typeof g.suppress_streak !== 'boolean') g.suppress_streak = true;
  if (typeof g.quiet_hours_enabled !== 'boolean') g.quiet_hours_enabled = true;
  if (typeof g.quiet_start !== 'number' || Number.isNaN(g.quiet_start)) g.quiet_start = 0;
  if (typeof g.quiet_end !== 'number' || Number.isNaN(g.quiet_end)) g.quiet_end = 8;
  g.quiet_start = Math.max(0, Math.min(23, Math.floor(g.quiet_start)));
  g.quiet_end = Math.max(0, Math.min(24, Math.floor(g.quiet_end)));

  let st = null;
  try {
    st = apiGetVariables({ type: 'chat' })?.fx_proactive_state;
  } catch {
    // ignore
  }
  if (!st) st = {};
  if (typeof st.last_floor !== 'number') st.last_floor = 0;
  if (!Array.isArray(st.recent_names)) st.recent_names = [];
  if (typeof st.last_result === 'undefined') st.last_result = '';
  if (typeof st.last_result_name === 'undefined') st.last_result_name = '';
  return { ...g, ...st };
}

export async function saveProactiveConfig(s) {
  try {
    const gCfg = {
      enabled: s.enabled,
      mode: s.mode,
      gender_filter: ['all', 'female', 'male'].includes(s.gender_filter) ? s.gender_filter : 'all',
      whitelist: s.whitelist,
      blacklist: s.blacklist,
      affinity_threshold: s.affinity_threshold,
      floor_gap: s.floor_gap,
      probability: s.probability,
      affinity_weight: s.affinity_weight,
      suppress_streak: s.suppress_streak,
      quiet_hours_enabled: s.quiet_hours_enabled !== false,
      quiet_start: Math.max(0, Math.min(23, Math.floor(Number(s.quiet_start) || 0))),
      quiet_end: Math.max(0, Math.min(24, Math.floor(Number.isFinite(Number(s.quiet_end)) ? Number(s.quiet_end) : 8))),
    };
    const globalCfg = getFxGlobalConfig();
    globalCfg.proactive = gCfg;
    await saveFxGlobalConfig(globalCfg);

    const st = {
      last_floor: s.last_floor,
      recent_names: s.recent_names,
      last_result: s.last_result,
      last_result_name: s.last_result_name,
    };
    await apiInsertOrAssignVariables({ fx_proactive_state: st }, { type: 'chat' });
  } catch {
    // ignore
  }
}

export function isInProactiveQuietHours(config, gameTimeStr) {
  if (!config || config.quiet_hours_enabled === false) return false;
  const parsed = fxParseGameTime(gameTimeStr);
  if (!parsed || !parsed.hasClock) return false;
  const h = parsed.hour;
  const start = Math.max(0, Math.min(23, Math.floor(Number(config.quiet_start) || 0)));
  const rawEnd = Number.isFinite(Number(config.quiet_end)) ? Math.floor(Number(config.quiet_end)) : 8;
  const end = Math.max(0, Math.min(24, rawEnd));
  if (start === 0 && end === 24) return true;
  const endMod = end % 24;
  if (start === endMod) return false;
  return start < endMod ? h >= start && h < endMod : h >= start || h < endMod;
}

export function getFemaleCharMap() {
  try {
    const mvuData = apiGetVariables({ type: 'message', message_id: -1 });
    if (mvuData?.stat_data?.['角色']) return mvuData.stat_data['角色'];
  } catch {
    // ignore
  }
  return {};
}

export function isFeixunCharValid(name) {
  return Boolean(FEIXUN_DB.characters && FEIXUN_DB.characters[name]);
}

export function getCharGender(name, rolesOverride = null) {
  const dbGender = FEIXUN_DB.characters?.[name]?.gender;
  if (dbGender === '女' || dbGender === '男') return dbGender;
  const roles = rolesOverride || getFemaleCharMap();
  const mvuGender = roles?.[name]?.['性别'];
  if (mvuGender === '女' || mvuGender === '男') return mvuGender;
  return '未知';
}

export function matchesGenderFilter(name, genderFilter, rolesOverride = null) {
  if (!genderFilter || genderFilter === 'all') return true;
  const g = getCharGender(name, rolesOverride);
  if (genderFilter === 'female') return g === '女';
  if (genderFilter === 'male') return g === '男';
  return true;
}

export function getCharAffinity(name) {
  const roles = getFemaleCharMap();
  const cd = roles[name];
  if (!cd) return { value: 20, isReal: false };
  const raw = cd.对主角关系?.好感度;
  if (raw === undefined || raw === null || raw === '') return { value: 20, isReal: false };
  const n = Number(raw);
  if (Number.isNaN(n)) return { value: 20, isReal: false };
  return { value: Math.max(0, Math.min(100, n)), isReal: true };
}

export function buildProactiveCandidates(config) {
  uiState.proactiveSkippedByAffinity = 0;
  const mvuStat = apiGetVariables({ type: 'message', message_id: -1 })?.stat_data || {};
  const roles = mvuStat['角色'] || {};
  const whitelist = config.whitelist || [];
  const blacklist = config.blacklist || [];
  const genderFilter = config.gender_filter || 'all';
  const th = typeof config.affinity_threshold === 'number' ? config.affinity_threshold : 50;

  if (config.mode === 'custom') {
    return whitelist.filter((name) => {
      if (blacklist.includes(name) || !isFeixunCharValid(name)) return false;
      if (isCharUnavailableToday(name, mvuStat)) return false;
      if (!matchesGenderFilter(name, genderFilter, roles)) return false;
      const cd = roles[name];
      return !(cd && cd.是否在场 === true);
    });
  }

  let knownNames = Object.keys(roles);
  knownNames = Array.from(new Set(knownNames.concat(whitelist)));

  const filtered = knownNames.filter((name) => {
    if (!isFeixunCharValid(name) || blacklist.includes(name)) return false;
    if (isCharUnavailableToday(name, mvuStat)) return false;
    if (!matchesGenderFilter(name, genderFilter, roles)) return false;
    const cd = roles[name];
    if (cd && cd.是否在场 === true) return false;
    if (!whitelist.includes(name) && cd?.联系方式 !== true) return false;
    return true;
  });

  return filtered.filter((name) => {
    if (whitelist.includes(name)) return true;
    const aff = getCharAffinity(name);
    const ok = th <= 0 || (aff.isReal && aff.value >= th);
    if (!ok) uiState.proactiveSkippedByAffinity++;
    return ok;
  });
}

function readLatestMvuForContact() {
  try {
    const hw = getHostWin();
    const mvu = hw?.Mvu || globalThis.Mvu || null;
    if (mvu && typeof mvu.getMvuData === 'function') {
      const data = mvu.getMvuData({ type: 'message', message_id: -1 });
      if (data?.stat_data) return { mvu, data };
    }
  } catch {
    // fallback below
  }
  try {
    const raw = apiGetVariables({ type: 'message', message_id: -1 });
    if (raw?.stat_data) return { mvu: null, data: raw };
  } catch {
    // ignore
  }
  return { mvu: null, data: null };
}

async function persistMvuContactUpdate(mvu, mvuData) {
  try {
    if (mvu && typeof mvu.replaceMvuData === 'function') {
      await mvu.replaceMvuData(mvuData, { type: 'message', message_id: -1 });
      return true;
    }
  } catch {
    // fallback below
  }
  try {
    await apiInsertOrAssignVariables({ stat_data: mvuData.stat_data }, { type: 'message', message_id: -1 });
    return true;
  } catch {
    return false;
  }
}

export async function ensureMvuContactTrue(charKeys) {
  const list = (Array.isArray(charKeys) ? charKeys : [charKeys]).filter(
    (k) => k && !String(k).startsWith('group_')
  );
  if (list.length === 0) return false;
  const { mvu, data } = readLatestMvuForContact();
  const roles = data?.stat_data?.['角色'];
  if (!roles || typeof roles !== 'object') return false;
  let changed = false;
  for (const key of list) {
    if (roles[key] && typeof roles[key] === 'object' && roles[key]['联系方式'] !== true) {
      roles[key]['联系方式'] = true;
      changed = true;
    }
  }
  if (!changed) return false;
  return persistMvuContactUpdate(mvu, data);
}

export async function syncChattedContactsForRover() {
  const { mvu, data } = readLatestMvuForContact();
  const sd = data?.stat_data;
  if (!sd || sd['玩家']?.['是否是漂泊者'] === false) return false;
  const roles = sd['角色'];
  if (!roles || typeof roles !== 'object') return false;
  const logs = getFeixunLogs() || {};
  let changed = false;
  for (const key of Object.keys(roles)) {
    const role = roles[key];
    if (!role || typeof role !== 'object' || role['联系方式'] === true) continue;
    const arr = logs[key];
    if (Array.isArray(arr) && arr.length > 0) {
      role['联系方式'] = true;
      changed = true;
    }
  }
  if (!changed) return false;
  return persistMvuContactUpdate(mvu, data);
}

export function pickProactiveChar(candidates, config) {
  if (candidates.length === 0) return null;
  if (candidates.length === 1) return candidates[0];

  let effective = candidates;
  if (config.suppress_streak && config.recent_names && config.recent_names.length >= 2) {
    const a = config.recent_names[config.recent_names.length - 1];
    const b = config.recent_names[config.recent_names.length - 2];
    if (a === b && candidates.length > 1) {
      const filtered = candidates.filter((c) => c !== a);
      if (filtered.length > 0) effective = filtered;
    }
  }

  if (!config.affinity_weight) {
    return effective[Math.floor(Math.random() * effective.length)];
  }

  const weights = effective.map((name) => Math.max(getCharAffinity(name).value, 1));
  const total = weights.reduce((s, w) => s + w, 0);
  let r = Math.random() * total;
  for (let i = 0; i < effective.length; i++) {
    r -= weights[i];
    if (r <= 0) return effective[i];
  }
  return effective[effective.length - 1];
}
