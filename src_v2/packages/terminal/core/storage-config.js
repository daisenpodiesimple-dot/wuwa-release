/**
 * @file storage-config.js
 * @description 飞讯聊天记录、乐观待落盘队列、群聊、未读数、全局配置与记忆摘要存储读写
 */

import { FEIXUN_DB } from '../data/feixun-db.js';
import {
  DEFAULT_TERMINAL_ICON_ID,
  resolveTerminalIconItem,
} from '../data/terminal-icons.js';
import {
  getPlayerName,
  resolveApiFn,
  apiGetVariables,
  apiInsertOrAssignVariables,
  apiUpdateVariablesWith,
} from './host-env.js';
import { sharedQueue, withStoreLock } from './state.js';
import {
  DEFAULT_JB_ENHANCE_OPTIONS,
  normalizeJbEnhanceOptions,
  resolveAutoAdaptModel,
} from './prompt-shield-config.js';
import {
  STORE_LOCK_DOMAINS,
  withDomainLock,
  patchGlobalConfig,
  patchGlobalConfigSlice,
} from './services/store-kit.js';

export function getFeixunLogs() {
  const stored = apiGetVariables({ type: 'chat' })?.feixun_logs || {};
  const pendingMap = sharedQueue.pendingLogs;
  if (!pendingMap) return stored;
  const pendingKeys = Object.keys(pendingMap).filter(
    (k) => Array.isArray(pendingMap[k]) && pendingMap[k].length > 0
  );
  if (pendingKeys.length === 0) return stored;

  const merged = { ...stored };
  for (const k of pendingKeys) {
    const base = Array.isArray(stored[k]) ? stored[k] : [];
    const seen = new Set(base.map((m) => m && m.globalMsgId).filter(Boolean));
    const extras = pendingMap[k].filter(
      (m) => m && (!m.globalMsgId || !seen.has(m.globalMsgId))
    );
    merged[k] = extras.length > 0 ? base.concat(extras) : base;
  }
  return merged;
}

export async function saveFeixunLogs(logsDict) {
  await apiInsertOrAssignVariables({ feixun_logs: logsDict }, { type: 'chat' });
}

/**
 * 原子持久化收缩后的飞讯日志与记忆摘要：优先走 updateVariablesWith / replaceVariables 整表替换，
 * 避免旧版数组合并语义复活已撤回或已删除的消息；无整表接口时安全回退 insertOrAssignVariables。
 */
export async function persistShrunkFeixunState(logsDict, summariesDict = null) {
  const hasAtomicUpdater = Boolean(
    resolveApiFn('updateVariablesWith') || resolveApiFn('replaceVariables')
  );
  if (hasAtomicUpdater) {
    await apiUpdateVariablesWith((v) => {
      const next = v && typeof v === 'object' ? v : {};
      next.feixun_logs = logsDict;
      if (summariesDict) next.fx_summaries = summariesDict;
      return next;
    }, { type: 'chat' });
    return;
  }
  const patch = { feixun_logs: logsDict };
  if (summariesDict) patch.fx_summaries = summariesDict;
  await apiInsertOrAssignVariables(patch, { type: 'chat' });
}

/**
 * 0ms 乐观缓冲写入并串行持久化
 */
export function fxAppendLogsOptimistic(charKey, entries) {
  if (!Array.isArray(entries) || entries.length === 0) return;
  if (!Array.isArray(sharedQueue.pendingLogs[charKey])) {
    sharedQueue.pendingLogs[charKey] = [];
  }
  sharedQueue.pendingLogs[charKey].push(...entries);
  const batchGids = new Set(entries.map((e) => e.globalMsgId).filter(Boolean));

  withStoreLock(async () => {
    const pendingArr = sharedQueue.pendingLogs?.[charKey] || [];
    const toPersist = entries.filter((e) =>
      pendingArr.some((p) => p.globalMsgId === e.globalMsgId)
    );
    if (toPersist.length === 0) return;

    const stored = apiGetVariables({ type: 'chat' })?.feixun_logs || {};
    const nextLogs = { ...stored };
    const curArr = Array.isArray(nextLogs[charKey]) ? nextLogs[charKey].slice() : [];
    const seen = new Set(curArr.map((m) => m && m.globalMsgId).filter(Boolean));
    let changed = false;
    for (const item of toPersist) {
      if (!item.globalMsgId || !seen.has(item.globalMsgId)) {
        curArr.push(item);
        if (item.globalMsgId) seen.add(item.globalMsgId);
        changed = true;
      }
    }
    if (changed) {
      nextLogs[charKey] = curArr;
      await saveFeixunLogs(nextLogs);
    }
    if (Array.isArray(sharedQueue.pendingLogs?.[charKey])) {
      sharedQueue.pendingLogs[charKey] = sharedQueue.pendingLogs[charKey].filter(
        (m) => !batchGids.has(m.globalMsgId)
      );
    }
  }).catch((err) => console.error('[终端] 乐观消息后台落盘失败:', err));
}

export function fxPurgePendingLogs(charKey, removedKeySet) {
  if (!Array.isArray(sharedQueue.pendingLogs?.[charKey]) || !removedKeySet?.size) return;
  sharedQueue.pendingLogs[charKey] = sharedQueue.pendingLogs[charKey].filter(
    (m) => !(m && ((m.globalMsgId && removedKeySet.has(m.globalMsgId)) || (m.msgId && removedKeySet.has(m.msgId))))
  );
}

export function getFeixunGroups() { return apiGetVariables({ type: 'chat' })?.fx_groups || {}; }

export async function saveFeixunGroups(groupsDict) {
  await apiInsertOrAssignVariables({ fx_groups: groupsDict }, { type: 'chat' });
}

export function sanitizeMembers(members) {
  if (!Array.isArray(members)) return members;
  const player = getPlayerName();
  return members.filter((m) => m === player || FEIXUN_DB.characters[m]);
}

export async function sanitizeGroup(groupId) {
  const all = getFeixunGroups();
  const g = all[groupId];
  if (!g || !Array.isArray(g.members)) return g;
  const before = g.members.length;
  g.members = sanitizeMembers(g.members);
  if (g.members.length !== before) {
    all[groupId] = g;
    await saveFeixunGroups(all);
    console.log(`[终端] 群【${g.name || groupId}】已清理无效成员 ${before - g.members.length} 个`);
  }
  return g;
}

export function getUnreadCounts() { return apiGetVariables({ type: 'chat' })?.fx_unread || {}; }

export async function saveUnreadCounts(dict) {
  await apiInsertOrAssignVariables({ fx_unread: dict }, { type: 'chat' });
}

export function fxEncodeKey(key) {
  try { return btoa(unescape(encodeURIComponent(key || ''))); } catch { return ''; }
}

export function fxDecodeKey(encoded) {
  try { return decodeURIComponent(escape(atob(encoded || ''))); } catch { return ''; }
}

export function createDefaultGlobalConfig() {
  return {
    retain_raw_count: 10,
    exclude_summary_count: 0,
    summary_chunk_size: 10,
    anti_mechanical: true,
    hide_injected_text: false,
    inject_mode: 'chat',
    inject_depth: 4,
    private_msg_count_max: 2,
    group_msg_count_max: 2,
    group_responder_max: 2,
    msg_count_min: 1,
    fx_custom_api: {
      enabled: false,
      apiurl: '',
      key_enc: '',
      model: '',
      source: 'openai',
      temperature: 1,
      thinking_mode: 'gemini',
      thinking_mode_auto: true,
      should_stream: false,
    },
    fx_custom_api_presets: {},
    proactive_notify: true,
    auto_fix_time: false,
    use_builtin_preset: true,
    auto_adapt_model: true,
    think_enhance: true,
    jb_enhance: true,
    jb_enhance_options: { ...DEFAULT_JB_ENHANCE_OPTIONS },
    allow_rel_change: true,
    proactive: {},
    moments: {
      auto_refresh: false,
      floor_gap: 8,
      probability: 25,
      auto_notify: true,
      auto_react_player: true,
      gender_filter: 'all',
      sync_to_mainline: true,
      sync_limit: 5,
      max_participants: 8,
      posts_per_refresh: 4,
    },
    mainline_linkage: {
      enabled: true,
      allow_ai_trigger: true,
      inline_card: true,
    },
    panel_opacity: 100,
    ui_font_size: 13,
    panel_height_vh: 90,
    hide_backdrop: false,
    terminal_icon: DEFAULT_TERMINAL_ICON_ID,
    terminal_icon_angle: 0,
    terminal_ball_size: 52,
    terminal_ball_no_bg: false,
  };
}

function clampRound(val, lo, hi, fb) {
  if (typeof val !== 'number' || Number.isNaN(val)) return fb;
  return Math.max(lo, Math.min(hi, Math.round(val)));
}

/**
 * 补全并夹紧 `fx_global_config` 各字段默认值（原地兼容旧配置并保证关键字段存在）
 * @param {Record<string, any>} config
 * @returns {Record<string, any>}
 */
export function normalizeFxGlobalConfig(config) {
  if (!config || typeof config !== 'object') return createDefaultGlobalConfig();
  if (typeof config.hide_injected_text === 'undefined') config.hide_injected_text = false;
  if (typeof config.private_msg_count_max === 'undefined') config.private_msg_count_max = 2;
  if (typeof config.group_msg_count_max === 'undefined') config.group_msg_count_max = 2;
  if (typeof config.msg_count_min === 'undefined') config.msg_count_min = 1;
  if (config.msg_count_min > config.private_msg_count_max) config.msg_count_min = config.private_msg_count_max;
  if (config.msg_count_min > config.group_msg_count_max) config.msg_count_min = config.group_msg_count_max;
  if (typeof config.group_responder_max === 'undefined') config.group_responder_max = 2;
  if (typeof config.inject_mode === 'undefined') config.inject_mode = 'chat';
  if (typeof config.fx_custom_api === 'undefined') {
    config.fx_custom_api = createDefaultGlobalConfig().fx_custom_api;
  }
  if (typeof config.fx_custom_api_presets === 'undefined') config.fx_custom_api_presets = {};
  if (config.fx_custom_api) {
    if (typeof config.fx_custom_api.thinking_mode === 'undefined') config.fx_custom_api.thinking_mode = 'gemini';
    if (typeof config.fx_custom_api.thinking_mode_auto === 'undefined') config.fx_custom_api.thinking_mode_auto = true;
    if (typeof config.fx_custom_api.should_stream === 'undefined') config.fx_custom_api.should_stream = false;
    delete config.fx_custom_api.deepseek_boost;
    delete config.fx_custom_api.gemini_flash_stall;
  }
  for (const [k, def] of [
    ['proactive_notify', true],
    ['think_enhance', true],
    ['jb_enhance', true],
    ['auto_fix_time', false],
    ['allow_rel_change', true],
  ]) {
    if (typeof config[k] !== 'boolean') config[k] = def;
  }
  config.use_builtin_preset = config.use_builtin_preset !== false;
  config.auto_adapt_model = resolveAutoAdaptModel(config);
  if (config.fx_custom_api) config.fx_custom_api.thinking_mode_auto = config.auto_adapt_model;
  config.jb_enhance_options = normalizeJbEnhanceOptions(config.jb_enhance_options);
  if (typeof config.proactive !== 'object' || config.proactive === null) config.proactive = {};
  if (typeof config.moments !== 'object' || config.moments === null) {
    config.moments = createDefaultGlobalConfig().moments;
  }
  if (typeof config.mainline_linkage !== 'object' || config.mainline_linkage === null) {
    config.mainline_linkage = { enabled: true, allow_ai_trigger: true, inline_card: true };
  } else {
    for (const k of ['enabled', 'allow_ai_trigger', 'inline_card']) {
      if (typeof config.mainline_linkage[k] !== 'boolean') config.mainline_linkage[k] = true;
    }
  }
  if (typeof config.inject_depth !== 'number') config.inject_depth = 4;
  for (const [k, lo, hi, fb] of [
    ['panel_opacity', 50, 100, 100],
    ['ui_font_size', 11, 20, 13],
    ['panel_height_vh', 55, 100, 90],
    ['terminal_icon_angle', -180, 180, 0],
    ['terminal_ball_size', 30, 100, 52],
  ]) {
    config[k] = clampRound(config[k], lo, hi, fb);
  }
  config.hide_backdrop = Boolean(config.hide_backdrop);
  config.terminal_icon = resolveTerminalIconItem(config.terminal_icon).id;
  config.terminal_ball_no_bg = Boolean(config.terminal_ball_no_bg);
  return config;
}

export function getFxGlobalConfig() {
  try {
    const config = apiGetVariables({ type: 'global' })?.fx_global_config;
    if (config && typeof config === 'object') return normalizeFxGlobalConfig(config);
  } catch { /* ignore */ }
  return createDefaultGlobalConfig();
}

export async function saveFxGlobalConfig(config) {
  return withDomainLock(STORE_LOCK_DOMAINS.GLOBAL_CONFIG, async () => {
    const normalized = normalizeFxGlobalConfig(
      config && typeof config === 'object' ? { ...config } : createDefaultGlobalConfig()
    );
    await apiInsertOrAssignVariables({ fx_global_config: normalized }, { type: 'global' });
    return normalized;
  });
}

export async function patchFxGlobalConfig(mutator) {
  return patchGlobalConfig(mutator, { normalize: normalizeFxGlobalConfig });
}

export async function patchFxGlobalConfigSlice(sliceKey, updater) {
  return patchGlobalConfigSlice(sliceKey, updater, { normalize: normalizeFxGlobalConfig });
}

export function calcMsgCount(config, isGroup) {
  let max = isGroup ? config.group_msg_count_max : config.private_msg_count_max;
  let min = config.msg_count_min;
  if (typeof max !== 'number' || Number.isNaN(max) || max < 1) max = 2;
  if (typeof min !== 'number' || Number.isNaN(min) || min < 1) min = 1;
  if (min > max) min = max;
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

export function buildMsgCountLine(name) {
  return `1. 以${name}的口吻，根据剧情连贯性回复。`;
}

export function buildMsgCountLimit(count, seq) {
  return `${seq}. 本次任务你一共只能输出 ${count} 条消息：你的整个回复中，<sms></sms> 标签必须恰好出现 ${count} 对（一条消息严格对应一对标签）。`;
}

export function getFxSummaries() { return apiGetVariables({ type: 'chat' })?.fx_summaries || {}; }

export async function saveFxSummaries(summariesDict) {
  await apiInsertOrAssignVariables({ fx_summaries: summariesDict }, { type: 'chat' });
}

export function getFxCheckpoints() {
  const raw = apiGetVariables({ type: 'chat' })?.fx_checkpoints;
  return Array.isArray(raw) ? raw : [];
}

export async function saveFxCheckpoints(list) {
  await apiInsertOrAssignVariables({ fx_checkpoints: Array.isArray(list) ? list : [] }, { type: 'chat' });
}

export function getFxFiredKeys() {
  const raw = apiGetVariables({ type: 'chat' })?.fx_fired_calls;
  return Array.isArray(raw) ? raw : [];
}

export async function saveFxFiredKeys(list) {
  await apiInsertOrAssignVariables({ fx_fired_calls: Array.isArray(list) ? list.slice(-120) : [] }, { type: 'chat' });
}

export function getFxUserProfile() {
  try {
    const raw = apiGetVariables({ type: 'chat' })?.fx_user_profile;
    if (raw && typeof raw === 'object') {
      return {
        avatar: typeof raw.avatar === 'string' ? raw.avatar : '',
        signature: typeof raw.signature === 'string' ? raw.signature.trim() : '',
      };
    }
  } catch {
    // ignore
  }
  return { avatar: '', signature: '' };
}

export async function saveFxUserProfile(patch) {
  const cur = getFxUserProfile();
  const next = {
    avatar: typeof patch?.avatar === 'string' ? patch.avatar : cur.avatar,
    signature: typeof patch?.signature === 'string' ? patch.signature.trim() : cur.signature,
  };
  await apiInsertOrAssignVariables({ fx_user_profile: next }, { type: 'chat' });
  return next;
}

const BUILTIN_CHAR_KEYS = new Set(Object.keys(FEIXUN_DB.characters || {}));

export function loadCustomCharsIntoDB() {
  try {
    const gCustom = apiGetVariables({ type: 'global' })?.fx_custom_chars || {};
    const cCustom = apiGetVariables({ type: 'chat' })?.fx_custom_chars || {};
    const merged = { ...gCustom, ...cCustom };
    for (const k of Object.keys(FEIXUN_DB.characters || {})) {
      if (!BUILTIN_CHAR_KEYS.has(k) && !merged[k]) {
        delete FEIXUN_DB.characters[k];
      }
    }
    Object.entries(merged).forEach(([k, v]) => {
      if (k === '漂泊者' && v?.autoFromMvu === true && !gCustom['漂泊者']) {
        if (!BUILTIN_CHAR_KEYS.has('漂泊者')) delete FEIXUN_DB.characters['漂泊者'];
        return;
      }
      if (v && v.name && !BUILTIN_CHAR_KEYS.has(k)) {
        FEIXUN_DB.characters[k] = v;
      }
    });
  } catch (e) {
    console.warn('[终端] 回灌自定义角色失败', e);
  }
}
