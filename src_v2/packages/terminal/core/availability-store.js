/**
 * @file availability-store.js
 * @description 飞讯角色「当日无法发送飞讯」可用性标记、队列化无思考全量筛查（3次自动重试）、自动回复短路与在场/跨日/手动解除
 */

import {
  apiGetVariables,
  apiInsertOrAssignVariables,
  generateUUID,
  getNextMsgId,
  getPlayerName,
  notify,
} from './host-env.js';
import { sharedQueue, uiHooks, withStoreLock } from './state.js';
import { getFeixunGroups, getFeixunLogs, saveFeixunLogs } from './storage-config.js';
import { isTaskCancelled, isCancelledError } from './generation-stop.js';
import { getCurrentGameTime, getDisplayName } from './time-quote.js';
import { resolveGameDayKey } from './relation-sync.js';
import {
  FEIXUN_BYPASS_PRIME,
  FEIXUN_GEMINI_FLASH_FORMAT,
  FEIXUN_GEMINI_FLASH_ANTI_ROUTE,
  FEIXUN_OUTPUT_DEEPSEEK_REASONING,
} from '../data/ai-prompts-data.js';
import {
  buildCustomApiOption,
  buildFeixunScanInject,
  callFeixunGenerateRaw,
  fxTailNoise,
  fxThinkingMode,
  getFeixunFrontPrompts,
  getFeixunProEntry,
  shouldStreamCustomApi,
  stripThinkTags,
} from './ai-generate.js';
import { enqueueTask } from './task-queue.js';

const AVAILABILITY_FORMAT_LOCK = `
【后台状态核验格式锁定 - 绝对优先】
当前处于后台群成员通讯状态核验模式。前文中世界书条目要求的正文排版、剧情标签与回复格式在本任务中全部失效。
禁止输出 <selection>、<UpdateVariable>、<sms> 等任何剧情内容。
严格只输出以下两行结果之一（允许按要求前置简短思考块）：
- ALL_AVAILABLE
- UNAVAILABLE: 角色名1, 角色名2
`;

const AVAILABILITY_COT_PROMPT = `
<cot>
在给出最终结果前，只按以下 3 步快速核对（不要展开长篇小说分析）：
1. 对照【最新主线剧情】（chat_history 末尾优先于过时世界书设定），逐名核对待核验名单内角色的当前客观处境（若此前失联或被困，但最新剧情已获救或恢复联络，以最新剧情为准）。
2. 仅当角色此刻客观上彻底无法使用声骸终端收发飞讯（已身亡、昏迷、被困无信号空间/虚实空间、被羁押失联、或终端损毁）时判为不可用；普通忙碌、休息或冷战均视为可用。
3. 立即结束思考，正文区只输出单行 ALL_AVAILABLE 或 UNAVAILABLE: 角色名1, 角色名2。
</cot>
`;

const AVAILABILITY_DEEPSEEK_TEMPLATE = `
<思考要求>
你在 reasoning_content 中，请依照前文 <cot> 的 3 步核对流程简短核对客观通讯条件（不展开描写）。
在 <｜end▁of▁thinking｜> 之后的 final answer 中，只输出单行 ALL_AVAILABLE 或 UNAVAILABLE: 角色名1, 角色名2。
</思考要求>`;

const AVAILABILITY_GEMINI_FORMAT =
  '\ncore_rules:\n  输出格式: |\n    <thinking>\n    守护者收到，这就来看看。\n    ${对于<cot>内3步问题的简短核对}\n    </thinking>\n    ### 正文\n    ${ALL_AVAILABLE 或 UNAVAILABLE: ...}';

const AVAILABILITY_GLM_FORMAT =
  '\ncore_rules:\n  *必须按此输出格式输出*: |\n    <think>\n    守护者收到，这就来看看。${对于<cot>内3步问题的简短核对}\n    </think>\n    ### 正文\n    ${ALL_AVAILABLE 或 UNAVAILABLE: ...}';

function buildAvailabilityThinkingMessages() {
  const mode = fxThinkingMode();
  if (mode === 'gflash') {
    return [
      { role: 'system', content: FEIXUN_GEMINI_FLASH_FORMAT },
      { role: 'user', content: fxTailNoise() + '\n' + FEIXUN_GEMINI_FLASH_ANTI_ROUTE + fxTailNoise() },
    ];
  }
  if (mode === 'glm') {
    return [{ role: 'system', content: AVAILABILITY_GLM_FORMAT }];
  }
  if (mode === 'deepseek') {
    return [
      { role: 'user', content: AVAILABILITY_DEEPSEEK_TEMPLATE },
      { role: 'user', content: FEIXUN_OUTPUT_DEEPSEEK_REASONING },
    ];
  }
  return [
    { role: 'system', content: AVAILABILITY_GEMINI_FORMAT },
    { role: 'assistant', content: '要求阅读完毕，开始简短核对。\n\n<thinking>\n' },
  ];
}

const UNAVAIL_VAR_KEY = 'fx_unavailable_chars';
const SCREEN_CACHE_VAR_KEY = 'fx_group_screen_cache';
const DEFAULT_AUTO_REPLY_TEXT = '[自动回复] 对方当前无法接收或回复飞讯消息，请稍后再试。';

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
  if (!opts.forceManual && isCharPresentInMvu(charKey)) return false;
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

export async function reconcileUnavailableWithPresence(statData = null) {
  const map = readRawUnavailableMap();
  const keys = Object.keys(map);
  if (keys.length === 0) return false;
  const todayKey = resolveGameDayKey(getCurrentGameTime());
  let changed = false;
  for (const k of keys) {
    const rec = map[k];
    if (!rec || rec.dateKey !== todayKey || (rec.source !== 'manual' && isCharPresentInMvu(k, statData))) {
      delete map[k];
      changed = true;
    }
  }
  if (changed) await writeUnavailableMap(map);
  return changed;
}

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

export function getEligibleGroupMembers(groupId) {
  const group = getFeixunGroups()?.[groupId];
  if (!group || !Array.isArray(group.members)) return [];
  const pName = getPlayerName();
  return group.members.filter((m) => m && m !== pName && !isCharUnavailableToday(m));
}

export function getUnscreenedGroupMembers(groupId, forceRescreenAll = false) {
  if (!groupId || !String(groupId).startsWith('group_')) return [];
  const group = getFeixunGroups()?.[groupId];
  if (!group || !Array.isArray(group.members) || group.members.length === 0) return [];
  const todayKey = resolveGameDayKey(getCurrentGameTime());
  const pName = getPlayerName();
  const cache = readGroupScreenCache();
  const groupCache = cache[groupId] && cache[groupId].dateKey === todayKey ? cache[groupId] : null;
  const screenedSet = new Set(groupCache?.screenedMembers || []);

  return group.members.filter((m) => {
    if (!m || m === pName) return false;
    if (isCharPresentInMvu(m)) return false;
    if (isCharUnavailableToday(m)) return false;
    if (!forceRescreenAll && screenedSet.has(m)) return false;
    return true;
  });
}

function parseStrictAvailabilityOutput(rawText, candidateMembers) {
  const raw = String(rawText || '');
  if (!raw.trim() || raw.includes('[请求失败:') || raw.includes('[Request Failed')) {
    return { valid: false, list: [] };
  }
  const clean = stripThinkTags(raw).trim();
  if (!clean) return { valid: false, list: [] };
  if (/\bALL_AVAILABLE\b/i.test(clean)) return { valid: true, list: [] };
  const m = clean.match(/UNAVAILABLE\s*[:：]\s*([\s\S]+)/i);
  if (!m) return { valid: false, list: [] };
  const body = m[1].trim();
  if (!body || /^(无|none|null)$/i.test(body)) return { valid: true, list: [] };
  const picked = [];
  for (const key of candidateMembers) {
    const dn = getDisplayName(key);
    if ((key && body.includes(key)) || (dn && body.includes(dn))) {
      picked.push(key);
    }
  }
  return { valid: true, list: Array.from(new Set(picked)) };
}

async function runCallbacks(list, arg) {
  if (!Array.isArray(list)) return;
  for (const fn of list) {
    if (typeof fn !== 'function') continue;
    try {
      await fn(arg);
    } catch (e) {
      console.warn('[终端] 筛查回调执行异常:', e);
    }
  }
}

/**
 * 队列执行器：在 task-queue.js 中串行执行群成员可用性筛查（礼让主聊天 + 最多 3 次自动重试）
 * - 3 次全部失败时绝不写入当日筛查缓存，避免把失败误判为全员可用
 */
export async function processAvailabilityTask(task) {
  const { groupId, forceRescreenAll = false, silent = true, onDoneList = [], onFailList = [] } =
    task.payload || {};
  const toCheck = getUnscreenedGroupMembers(groupId, forceRescreenAll);
  if (toCheck.length === 0) {
    await runCallbacks(onDoneList, { ok: true, skipped: true });
    return;
  }

  const groupName = getFeixunGroups()?.[groupId]?.name || '群聊';
  const proEntries = [];
  for (const k of toCheck.slice(0, 6)) {
    const txt = await getFeixunProEntry(k);
    if (txt) proEntries.push({ role: 'system', content: txt });
  }
  const memberNamesText = toCheck
    .map((k) => {
      const dn = getDisplayName(k);
      return dn && dn !== k ? `${k}（${dn}）` : k;
    })
    .join('、');

  const prompt = [
    '【后台状态核验】',
    `当前游戏时间：${getCurrentGameTime()}`,
    `待核验名单：${memberNamesText}`,
    '请严格依据以上完整主线剧情上下文与世界书设定，按前文 <cot> 完成 3 步快速核对，判断名单中哪些角色此刻客观上无法使用声骸终端收发飞讯。',
    '完成思考后，正文区只严格输出以下两行结果之一，不要输出多余说明：',
    '- 若名单中所有人都可以使用飞讯，仅输出：ALL_AVAILABLE',
    '- 若有无法使用飞讯的角色，仅输出：UNAVAILABLE: 角色名1, 角色名2',
  ].join('\n');

  const maxRetries = 3;
  let retryCount = 0;
  let parsedResult = null;
  let lastError = null;

  while (retryCount < maxRetries && !isTaskCancelled(task)) {
    try {
      const raw = await callFeixunGenerateRaw({
        generation_id: task.taskId,
        should_silence: true,
        should_stream: shouldStreamCustomApi(),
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
          { role: 'system', content: FEIXUN_BYPASS_PRIME },
          { role: 'user', content: AVAILABILITY_FORMAT_LOCK },
          { role: 'system', content: AVAILABILITY_COT_PROMPT },
          'user_input',
          ...buildAvailabilityThinkingMessages(),
        ],
      });
      if (sharedQueue.activeTaskId !== task.taskId) return;
      const parsed = parseStrictAvailabilityOutput(raw, toCheck);
      if (!parsed.valid) {
        throw new Error('筛查结果格式无效或返回为空');
      }
      parsedResult = parsed;
      break;
    } catch (err) {
      if (isTaskCancelled(task) || isCancelledError(err)) return;
      lastError = err;
      retryCount++;
      if (retryCount < maxRetries) {
        console.warn(`[终端] 群聊「${groupName}」成员可用性筛查失败，准备重试 (${retryCount}/${maxRetries})`, err);
        sharedQueue.currentTaskDesc = `筛查「${groupName}」成员状态失败，重试 (${retryCount}/${maxRetries})...`;
        uiHooks.updateGlobalBannerUI();
        await new Promise((r) => setTimeout(r, 2000));
      }
    }
  }

  if (isTaskCancelled(task)) return;

  if (!parsedResult) {
    console.error(`[终端] 群聊「${groupName}」成员可用性筛查连续失败，未写入当日缓存:`, lastError);
    notify(silent ? 'warning' : 'error', `群聊「${groupName}」成员状态筛查失败，未跳过校验，请稍后重试`);
    await runCallbacks(onFailList, lastError);
    return;
  }

  for (const key of parsedResult.list) {
    await markCharUnavailableToday(key, {
      reason: '当前剧情状态下无法使用飞讯',
      source: 'group_screen',
    });
  }
  const todayKey = resolveGameDayKey(getCurrentGameTime());
  const nextCache = readGroupScreenCache();
  const prevScreened =
    nextCache[groupId] && nextCache[groupId].dateKey === todayKey
      ? nextCache[groupId].screenedMembers || []
      : [];
  nextCache[groupId] = {
    dateKey: todayKey,
    screenedMembers: Array.from(new Set([...prevScreened, ...toCheck])),
  };
  await writeGroupScreenCache(nextCache);
  await runCallbacks(onDoneList, { ok: true, unavailable: parsedResult.list });
}

/**
 * 统一入口：将群聊成员可用性筛查加入 task-queue.js 队列（支持自动合并同群任务与完成后回调）
 */
export async function enqueueGroupAvailabilityScreen(groupId, opts = {}) {
  if (!groupId || !String(groupId).startsWith('group_')) return { queued: false, skipped: true };
  const toCheck = getUnscreenedGroupMembers(groupId, Boolean(opts.forceRescreenAll));
  if (toCheck.length === 0) {
    if (typeof opts.onDone === 'function') await opts.onDone({ ok: true, skipped: true });
    return { queued: false, skipped: true };
  }

  const existing = (sharedQueue.generationQueue || []).find(
    (t) => t && t.type === 'availability' && t.payload?.groupId === groupId
  );
  if (existing && existing.payload) {
    if (typeof opts.onDone === 'function') existing.payload.onDoneList.push(opts.onDone);
    if (typeof opts.onFail === 'function') existing.payload.onFailList.push(opts.onFail);
    if (opts.silent === false) existing.payload.silent = false;
    return { queued: true, merged: true };
  }

  const isSilent = opts.silent !== false;
  await enqueueTask({
    type: 'availability',
    charKey: groupId,
    _priorityHead: Boolean(opts.priority),
    silent: isSilent,
    payload: {
      groupId,
      forceRescreenAll: Boolean(opts.forceRescreenAll),
      silent: isSilent,
      reason: String(opts.reason || ''),
      onDoneList: typeof opts.onDone === 'function' ? [opts.onDone] : [],
      onFailList: typeof opts.onFail === 'function' ? [opts.onFail] : [],
    },
  });
  return { queued: true, merged: false };
}

/** 兼容旧调用名称，统一走队列调度 */
export function screenGroupAvailability(groupId, opts = {}) {
  return enqueueGroupAvailabilityScreen(groupId, opts);
}
