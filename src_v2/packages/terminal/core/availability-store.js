/**
 * @file availability-store.js
 * @description 飞讯角色「当日无法发送飞讯」可用性标记、群聊后台无思考全量筛查、自动回复短路与在场/跨日/手动解除
 */

import {
  apiGetVariables,
  apiInsertOrAssignVariables,
  generateUUID,
  getNextMsgId,
  getPlayerName,
} from './host-env.js';
import { uiHooks, withStoreLock } from './state.js';
import { getFeixunGroups, getFeixunLogs, saveFeixunLogs } from './storage-config.js';
import { getCurrentGameTime, getDisplayName } from './time-quote.js';
import { resolveGameDayKey } from './relation-sync.js';
import {
  buildCustomApiOption,
  buildFeixunScanInject,
  callFeixunGenerateRaw,
  getFeixunFrontPrompts,
  getFeixunProEntry,
  stripThinkTags,
} from './ai-generate.js';

const UNAVAIL_VAR_KEY = 'fx_unavailable_chars';
const SCREEN_CACHE_VAR_KEY = 'fx_group_screen_cache';
const DEFAULT_AUTO_REPLY_TEXT = '[自动回复] 对方当前无法接收或回复飞讯消息，请稍后再试。';

const screeningInFlight = new Set();

function readRawUnavailableMap() {
  try {
    const raw = apiGetVariables({ type: 'chat' })?.[UNAVAIL_VAR_KEY];
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) return { ...raw };
  } catch { /* ignore */ }
  return {};
}

async function writeUnavailableMap(map) {
  try {
    await apiInsertOrAssignVariables({ [UNAVAIL_VAR_KEY]: map || {} }, { type: 'chat' });
  } catch (e) {
    console.warn('[终端] 保存不可用标记失败:', e);
  }
}

function readGroupScreenCache() {
  try {
    const raw = apiGetVariables({ type: 'chat' })?.[SCREEN_CACHE_VAR_KEY];
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) return { ...raw };
  } catch { /* ignore */ }
  return {};
}

async function writeGroupScreenCache(cache) {
  try {
    await apiInsertOrAssignVariables({ [SCREEN_CACHE_VAR_KEY]: cache || {} }, { type: 'chat' });
  } catch { /* ignore */ }
}

export function isCharPresentInMvu(charKey, statData = null) {
  if (!charKey || String(charKey).startsWith('group_')) return false;
  try {
    const sd = statData || apiGetVariables({ type: 'message', message_id: -1 })?.stat_data;
    const role = sd?.['角色']?.[charKey];
    if (!role || typeof role !== 'object') return false;
    return role['是否在场'] === true || String(role['是否在场']) === 'true';
  } catch {
    return false;
  }
}

/**
 * 读取角色在「当日游戏日期」内的有效不可用记录；非当日或角色当前在场时返回 null
 * @param {string} charKey
 * @param {any} [statData]
 */
export function getCharUnavailableRecord(charKey, statData = null) {
  if (!charKey || String(charKey).startsWith('group_')) return null;
  if (isCharPresentInMvu(charKey, statData)) return null;
  const map = readRawUnavailableMap();
  const rec = map[charKey];
  if (!rec || typeof rec !== 'object') return null;
  const todayKey = resolveGameDayKey(getCurrentGameTime());
  if (!rec.dateKey || rec.dateKey !== todayKey) return null;
  return rec;
}

export function isCharUnavailableToday(charKey, statData = null) {
  return Boolean(getCharUnavailableRecord(charKey, statData));
}

export async function markCharUnavailableToday(charKey, opts = {}) {
  if (!charKey || String(charKey).startsWith('group_')) return false;
  if (isCharPresentInMvu(charKey)) return false;
  const todayKey = resolveGameDayKey(getCurrentGameTime());
  const map = readRawUnavailableMap();
  const prev = map[charKey] && map[charKey].dateKey === todayKey ? map[charKey] : {};
  const autoReply = String(opts.autoReplyText || prev.autoReplyText || '').trim();
  map[charKey] = {
    dateKey: todayKey,
    reason: String(opts.reason || prev.reason || '当前无法使用飞讯').trim(),
    autoReplyText: autoReply,
    source: String(opts.source || prev.source || 'auto'),
    updatedAt: Date.now(),
  };
  await writeUnavailableMap(map);
  return true;
}

export async function clearCharUnavailable(charKey) {
  if (!charKey) return false;
  const map = readRawUnavailableMap();
  if (!Object.prototype.hasOwnProperty.call(map, charKey)) return false;
  delete map[charKey];
  await writeUnavailableMap(map);
  return true;
}

/**
 * 随 MVU 变量更新同步清理：跨日失效或角色当日已变为在场时提前撤销不可用标记
 */
export async function reconcileUnavailableWithPresence(statData = null) {
  const map = readRawUnavailableMap();
  const keys = Object.keys(map);
  if (keys.length === 0) return false;
  const todayKey = resolveGameDayKey(getCurrentGameTime());
  let changed = false;
  for (const k of keys) {
    const rec = map[k];
    if (!rec || rec.dateKey !== todayKey || isCharPresentInMvu(k, statData)) {
      delete map[k];
      changed = true;
    }
  }
  if (changed) await writeUnavailableMap(map);
  return changed;
}

/**
 * 查找角色前文自动回复原文；有则复用，无则返回默认自动回复
 */
export function resolveLocalAutoReplyText(charKey) {
  const rec = getCharUnavailableRecord(charKey);
  if (rec?.autoReplyText && /^\s*\[自动回复\]/.test(rec.autoReplyText)) {
    return rec.autoReplyText.trim();
  }
  const logs = getFeixunLogs()?.[charKey] || [];
  for (let i = logs.length - 1; i >= 0; i--) {
    const m = logs[i];
    if (m && !m.isUser && /^\s*\[自动回复\]/.test(String(m.content || ''))) {
      return String(m.content).trim();
    }
  }
  return DEFAULT_AUTO_REPLY_TEXT;
}

/**
 * 私聊 / 戳一戳短路：0ms 本地生成自动回复气泡，不调用 AI
 */
export async function emitLocalAutoReply(charKey) {
  if (!charKey || String(charKey).startsWith('group_')) return false;
  const replyText = resolveLocalAutoReplyText(charKey);
  const gameTime = getCurrentGameTime();
  const displayName = getDisplayName(charKey);
  await withStoreLock(async () => {
    const allLogs = getFeixunLogs();
    if (!Array.isArray(allLogs[charKey])) allLogs[charKey] = [];
    allLogs[charKey].push({
      msgId: getNextMsgId(allLogs[charKey]),
      globalMsgId: generateUUID(),
      timestamp: Date.now(),
      gameTime,
      isUser: false,
      senderName: displayName,
      content: replyText,
      type: 'text',
      isInjected: false,
      injectedFloorId: null,
    });
    await saveFeixunLogs(allLogs);
  });
  uiHooks.renderChatMessages(charKey, true);
  return true;
}

/**
 * 获取某群当日可用成员列表（排除玩家与已标不可用角色）
 */
export function getEligibleGroupMembers(groupId) {
  const group = getFeixunGroups()?.[groupId];
  if (!group || !Array.isArray(group.members)) return [];
  const pName = getPlayerName();
  return group.members.filter((m) => m && m !== pName && !isCharUnavailableToday(m));
}

function parseUnavailableOutput(rawText, candidateMembers) {
  const clean = stripThinkTags(rawText || '').trim();
  if (!clean || /ALL_AVAILABLE/i.test(clean)) return [];
  const m = clean.match(/UNAVAILABLE\s*[:：]\s*([\s\S]+)/i);
  const body = m ? m[1] : clean;
  const picked = [];
  for (const key of candidateMembers) {
    const dn = getDisplayName(key);
    if ((key && body.includes(key)) || (dn && body.includes(dn))) {
      picked.push(key);
    }
  }
  return Array.from(new Set(picked));
}

/**
 * 群聊无思考 + 全量上下文与世界书资格筛查：
 * - 当日已筛且无新成员时 0ms 直接跳过（除非 forceRescreenAll = true）
 * - 将判定不可用成员打上当日 fx_unavailable_chars 标记
 */
export async function screenGroupAvailability(groupId, opts = {}) {
  if (!groupId || !String(groupId).startsWith('group_')) return [];
  const group = getFeixunGroups()?.[groupId];
  if (!group || !Array.isArray(group.members) || group.members.length === 0) return [];

  const todayKey = resolveGameDayKey(getCurrentGameTime());
  const pName = getPlayerName();
  const nonPlayerMembers = group.members.filter((m) => m && m !== pName);
  if (nonPlayerMembers.length === 0) return [];

  const cache = readGroupScreenCache();
  const groupCache = cache[groupId] && cache[groupId].dateKey === todayKey ? cache[groupId] : null;
  const screenedSet = new Set(groupCache?.screenedMembers || []);

  const toCheck = nonPlayerMembers.filter((m) => {
    if (isCharPresentInMvu(m)) return false;
    if (isCharUnavailableToday(m)) return false;
    if (!opts.forceRescreenAll && screenedSet.has(m)) return false;
    return true;
  });

  if (toCheck.length === 0) {
    return nonPlayerMembers.filter((m) => isCharUnavailableToday(m));
  }

  if (screeningInFlight.has(groupId)) {
    return nonPlayerMembers.filter((m) => isCharUnavailableToday(m));
  }
  screeningInFlight.add(groupId);
  try {
    const proEntries = [];
    for (const k of toCheck.slice(0, 6)) {
      const txt = await getFeixunProEntry(k);
      if (txt) proEntries.push({ role: 'system', content: txt });
    }
    const memberNamesText = toCheck.map((k) => {
      const dn = getDisplayName(k);
      return dn && dn !== k ? `${k}（${dn}）` : k;
    }).join('、');

    const prompt = [
      '【后台极速状态筛查 - 禁止思考与解释】',
      `当前游戏时间：${getCurrentGameTime()}`,
      `待核验名单：${memberNamesText}`,
      '请严格依据以上完整主线剧情上下文与世界书设定，判断名单中哪些角色此刻客观上无法使用声骸终端收发飞讯（例如已身亡、昏迷、被困无信号空间、被羁押、失去终端或彻底失联；若剧情中已被救出或恢复联络则判定为可用）。',
      '要求：不做任何思考、不输出多余文字，只输出一行结果：',
      '- 若名单中所有人都可以使用飞讯，仅输出：ALL_AVAILABLE',
      '- 若有无法使用飞讯的角色，仅输出：UNAVAILABLE: 角色名1, 角色名2',
    ].join('\n');

    const raw = await callFeixunGenerateRaw({
      generation_id: `fx_avail_${Date.now()}`,
      should_silence: true,
      should_stream: false,
      custom_api: buildCustomApiOption(),
      max_chat_history: 999,
      user_input: prompt,
      injects: buildFeixunScanInject(),
      ordered_prompts: [
        ...getFeixunFrontPrompts(),
        'world_info_before',
        'persona_description',
        'char_description',
        'char_personality',
        'scenario',
        'world_info_after',
        ...proEntries,
        'chat_history',
        'user_input',
      ],
    });

    const unavailableList = parseUnavailableOutput(raw, toCheck);
    for (const key of unavailableList) {
      await markCharUnavailableToday(key, {
        reason: '当前剧情状态下无法使用飞讯',
        source: 'group_screen',
      });
    }
    const nextCache = readGroupScreenCache();
    const merged = Array.from(new Set([...screenedSet, ...toCheck]));
    nextCache[groupId] = { dateKey: todayKey, screenedMembers: merged };
    await writeGroupScreenCache(nextCache);
    return nonPlayerMembers.filter((m) => isCharUnavailableToday(m));
  } catch (e) {
    console.warn('[终端] 群聊可用性筛查失败，安全回退为默认可用:', e);
    return nonPlayerMembers.filter((m) => isCharUnavailableToday(m));
  } finally {
    screeningInFlight.delete(groupId);
  }
}
