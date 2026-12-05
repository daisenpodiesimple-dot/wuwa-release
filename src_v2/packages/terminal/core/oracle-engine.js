/**
 * @file oracle-engine.js
 * @description 故事神鱼三模式生成调度、队列执行器与每10楼自动巡检
 */

import { readLatestMvuData } from '../../../shared/contracts/mvu-keys.js';
import {
  getOraclePersona,
  buildOraclePersonaBlock,
  ORACLE_CHAT_FORMAT_LOCK,
  ORACLE_CHAT_SYSTEM_PROMPT,
  ORACLE_CHAT_COT,
  ORACLE_DIAGNOSE_FORMAT_LOCK,
  ORACLE_DIAGNOSE_SYSTEM_PROMPT,
  ORACLE_DIAGNOSE_COT,
  ORACLE_PLOT_FORMAT_LOCK,
  ORACLE_PLOT_SYSTEM_PROMPT,
  ORACLE_PLOT_COT,
} from '../data/oracle-prompts-data.js';
import { apiGetChatMessages, apiGetLastMessageId, notify } from './host-env.js';
import { sharedQueue, uiHooks, uiState } from './state.js';
import { isTaskCancelled, isCancelledError } from './generation-stop.js';
import {
  callFeixunGenerateRaw,
  buildCustomApiOption,
  shouldStreamCustomApi,
  getFeixunFrontPrompts,
  fxThinkingMessages,
  stripThinkTags,
} from './ai-generate.js';
import {
  buildStoryOutlinePack,
  buildSystemInternalStateBlock,
  renderCurrentStatusVariableBlock,
  readFallbackMvuRulesIfDisabled,
  readPersonaProEntryIfDisabled,
  getLatestRealUserFloorRef,
} from './oracle-worldbook.js';
import { extractAndInspectPatch } from './oracle-mvu-patch.js';
import {
  getOracleConfig,
  getOracleLogs,
  appendOracleLogs,
  getOracleManualChapters,
  getOracleChatMeta,
  saveOracleChatMeta,
  syncOracleGuardInjection,
} from './oracle-store.js';

export {
  ORACLE_GUARD_ID,
  DEFAULT_ORACLE_CONFIG,
  getOracleConfig,
  saveOracleConfig,
  getOracleLogs,
  clearOracleLogs,
  appendOracleLogs,
  deleteOracleLogById,
  setOracleLogApplied,
  appendUserOracleMessage,
  getOracleManualChapters,
  saveOracleManualChapters,
  getOracleChatMeta,
  saveOracleChatMeta,
  isOracleQueuedOrRunning,
  getOracleGuard,
  setOracleGuard,
  clearOracleGuard,
  syncOracleGuardInjection,
} from './oracle-store.js';

function collectRecentStoryFloors(maxCount = 5) {
  const count = Math.max(0, Math.min(15, Number(maxCount) || 0));
  if (count === 0) return [];
  const lastId = apiGetLastMessageId();
  if (lastId < 0) return [];
  const opts = { role: 'all', hide_state: 'all', include_swipes: false };
  const list = [];
  for (let id = lastId; id >= 0 && list.length < count; id--) {
    try {
      const m = apiGetChatMessages(id, opts)?.[0];
      if (!m || m.data?.is_feixun_record) continue;
      if (m.role !== 'user' && m.role !== 'assistant') continue;
      list.push({ id, role: m.role, name: m.name || (m.role === 'user' ? '玩家' : '角色'), text: String(m.message || '') });
    } catch { /* ignore */ }
  }
  return list.reverse();
}

function extractLatestUpdateBlock() {
  const lastId = apiGetLastMessageId();
  if (lastId < 0) return '';
  const opts = { role: 'all', hide_state: 'all', include_swipes: false };
  for (let id = lastId; id >= 0; id--) {
    const m = apiGetChatMessages(id, opts)?.[0];
    if (!m || m.role !== 'assistant' || m.data?.is_feixun_record) continue;
    const match = String(m.message || '').match(/<UpdateVariable\b[^>]*>[\s\S]*?<\/UpdateVariable>/i);
    return match ? match[0] : '';
  }
  return '';
}

function buildRecentOracleHistory(maxCount = 8, skipLatestUser = false) {
  const limit = Math.max(0, Math.min(30, Number(maxCount) || 0));
  if (limit === 0) return [];
  const logs = getOracleLogs().filter((x) => x && (x.role === 'user' || x.role === 'oracle'));
  const sliced = skipLatestUser && logs.length && logs[logs.length - 1].role === 'user' ? logs.slice(0, -1) : logs;
  return sliced
    .slice(-limit)
    .map((item) => ({
      role: item.role === 'user' ? 'user' : 'assistant',
      content: String(item.role === 'user' ? item.text || '' : item.reply || '').slice(0, 1200),
    }))
    .filter((m) => m.content.trim());
}

function parseOracleSuggestions(text) {
  const match = String(text || '').match(/<OracleSuggestions\b[^>]*>([\s\S]*?)<\/OracleSuggestions>/i);
  if (!match) return [];
  const inner = match[1].trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  try {
    const arr = JSON.parse(inner);
    if (!Array.isArray(arr)) return [];
    return arr
      .filter((x) => x && typeof x.text === 'string' && x.text.trim())
      .slice(0, 4)
      .map((x) => ({
        title: String(x.title || '参考话术').trim().slice(0, 24),
        text: String(x.text).trim(),
      }));
  } catch {
    return [];
  }
}

function cleanReplyDisplayText(cleaned) {
  return String(cleaned || '')
    .replace(/<UpdateVariable\b[^>]*>[\s\S]*?<\/UpdateVariable>/gi, '')
    .replace(/<OracleSuggestions\b[^>]*>[\s\S]*?<\/OracleSuggestions>/gi, '')
    .trim();
}

export async function processOracleTask(task) {
  if (isTaskCancelled(task)) return;

  const payload = task?.payload || {};
  const mode = payload.mode || 'chat';
  const userText = String(payload.prompt || '').trim();
  const isAuto = Boolean(payload.auto);
  const userPreAppended = Boolean(payload.userPreAppended);
  const cfg = getOracleConfig();
  const statData = readLatestMvuData(-1)?.stat_data || null;
  const internalBlock = buildSystemInternalStateBlock(statData);
  const manualKeys = getOracleManualChapters();
  const persona = getOraclePersona(cfg.personaId);
  const personaBlock = buildOraclePersonaBlock(cfg.personaId, cfg.customPersonaText);
  const personaMsgs = personaBlock ? [{ role: 'system', content: personaBlock }] : [];
  const historyMsgs = buildRecentOracleHistory(cfg.oracleHistoryCount ?? 6, userPreAppended);

  let generateConfig;
  let fedSummary = '';

  if (mode === 'check_plot') {
    const outline = await buildStoryOutlinePack(statData, {
      windowSize: cfg.versionWindow,
      manualKeys: manualKeys.length ? manualKeys : null,
    });
    if (isTaskCancelled(task)) return;
    fedSummary = outline.fedSummary;
    const statusBlock = await renderCurrentStatusVariableBlock(statData);
    if (isTaskCancelled(task)) return;
    const floors = collectRecentStoryFloors(cfg.recentFloors);
    const floorText = floors
      .map((f, idx) => {
        const isLast = idx === floors.length - 1;
        const body = isLast
          ? f.text
          : f.text.replace(/<UpdateVariable\b[^>]*>[\s\S]*?<\/UpdateVariable>/gi, '').replace(/<StatusPlaceHolderImpl\s*\/?>/gi, '').trim();
        return `--- 第 #${f.id} 楼（${f.name}）---\n${body}`;
      })
      .join('\n\n');

    const plotUserMsg =
      `【投喂的世界书剧情大纲（${outline.fedSummary}）】\n${outline.promptText}\n\n` +
      `${internalBlock}\n\n${statusBlock}\n\n` +
      `【最近 ${floors.length} 楼对话记录】\n${floorText || '（暂无对话记录）'}\n\n` +
      '【本次任务】请对照上方大纲、内部状态与变量，回答系统提示中的 3 个问题；需要切章或改变量时附 <UpdateVariable>，需要纠偏或转场话术时附 <OracleSuggestions>。';

    generateConfig = {
      generation_id: task.taskId,
      should_silence: true,
      should_stream: shouldStreamCustomApi(),
      custom_api: buildCustomApiOption(),
      ordered_prompts: [
        ...getFeixunFrontPrompts(),
        { role: 'user', content: ORACLE_PLOT_FORMAT_LOCK },
        { role: 'system', content: ORACLE_PLOT_SYSTEM_PROMPT },
        ...personaMsgs,
        { role: 'system', content: ORACLE_PLOT_COT },
        ...historyMsgs,
        { role: 'user', content: plotUserMsg },
        ...fxThinkingMessages(),
      ],
    };
  } else {
    const manualOutline = manualKeys.length ? await buildStoryOutlinePack(statData, { manualKeys }) : null;
    if (isTaskCancelled(task)) return;
    fedSummary = manualOutline ? manualOutline.fedSummary : '全量世界书';
    const latestUserRef = getLatestRealUserFloorRef();
    const personaProText = persona.proCharName
      ? await readPersonaProEntryIfDisabled(persona.proCharName, statData)
      : '';
    if (isTaskCancelled(task)) return;

    const refParts = [];
    if (persona.triggerKeywords) refParts.push(`[当前神鱼人格：${persona.triggerKeywords}]`);
    if (latestUserRef) refParts.push(`【正文最新用户楼层（仅作参考与触发世界书）】\n${latestUserRef}`);
    refParts.push(internalBlock);
    if (manualOutline) refParts.push(`【用户自选参考的剧情大纲】\n${manualOutline.promptText}`);
    const refPrefix = refParts.join('\n\n');

    if (mode === 'diagnose') {
      const latestUpdate = extractLatestUpdateBlock();
      const fallbackRules = await readFallbackMvuRulesIfDisabled(statData);
      if (isTaskCancelled(task)) return;
      const reqText =
        userText ||
        '请逐项核对当前变量状态、最新更新区块与最近剧情，找出确凿的错漏并给出最小化的纠正补丁；若无问题请直接说明并输出 []。';
      const userInput =
        `${refPrefix}\n\n` +
        `=== 最新一楼的更新区块（供对照，以当前状态为准）===\n${latestUpdate || '（最新一条 AI 回复中未找到 <UpdateVariable> 区块）'}\n\n` +
        `【本次核查要求】\n${reqText}`;

      generateConfig = {
        generation_id: task.taskId,
        should_silence: true,
        should_stream: shouldStreamCustomApi(),
        custom_api: buildCustomApiOption(),
        max_chat_history: cfg.recentFloors,
        user_input: userInput,
        ordered_prompts: [
          ...getFeixunFrontPrompts(),
          'world_info_before',
          'persona_description',
          'char_description',
          'char_personality',
          'scenario',
          'world_info_after',
          'dialogue_examples',
          ...(personaProText ? [{ role: 'system', content: personaProText }] : []),
          'chat_history',
          ...(fallbackRules ? [{ role: 'system', content: fallbackRules }] : []),
          { role: 'user', content: ORACLE_DIAGNOSE_FORMAT_LOCK },
          { role: 'system', content: ORACLE_DIAGNOSE_SYSTEM_PROMPT },
          ...personaMsgs,
          { role: 'system', content: ORACLE_DIAGNOSE_COT },
          ...historyMsgs,
          'user_input',
          ...fxThinkingMessages(),
        ],
      };
    } else {
      const userInput = `${refPrefix}\n\n【用户提问】\n${userText || '请帮我分析一下当前剧情和状态。'}`;
      generateConfig = {
        generation_id: task.taskId,
        should_silence: true,
        should_stream: shouldStreamCustomApi(),
        custom_api: buildCustomApiOption(),
        max_chat_history: cfg.recentFloors,
        user_input: userInput,
        ordered_prompts: [
          ...getFeixunFrontPrompts(),
          'world_info_before',
          'persona_description',
          'char_description',
          'char_personality',
          'scenario',
          'world_info_after',
          'dialogue_examples',
          ...(personaProText ? [{ role: 'system', content: personaProText }] : []),
          'chat_history',
          { role: 'user', content: ORACLE_CHAT_FORMAT_LOCK },
          { role: 'system', content: ORACLE_CHAT_SYSTEM_PROMPT },
          ...personaMsgs,
          { role: 'system', content: ORACLE_CHAT_COT },
          ...historyMsgs,
          'user_input',
          ...fxThinkingMessages(),
        ],
      };
    }
  }

  if (isTaskCancelled(task)) return;
  let raw = '';
  try {
    raw = await callFeixunGenerateRaw(generateConfig);
  } catch (err) {
    if (isTaskCancelled(task) || isCancelledError(err)) {
      uiHooks.renderOracleView?.();
      return;
    }
    if (!isAuto) notify('warning', err?.message || '故事神鱼生成失败', undefined, '故事神鱼');
    uiHooks.renderOracleView?.();
    return;
  }
  if (isTaskCancelled(task)) return;

  const cleaned = stripThinkTags(typeof raw === 'string' ? raw : '').trim();
  const patchInfo = extractAndInspectPatch(cleaned, statData);
  const suggestions = parseOracleSuggestions(cleaned);
  const displayReply = cleanReplyDisplayText(cleaned) || '（神鱼未返回文字内容）';

  const turnId = `ora_${Date.now().toString(36)}`;
  const oracleEntry = {
    id: turnId,
    role: 'oracle',
    mode,
    auto: isAuto,
    personaId: cfg.personaId || 'leviathan',
    ts: Date.now(),
    floorId: apiGetLastMessageId(),
    fedSummary,
    reply: displayReply,
    patch: {
      found: patchInfo.found,
      doubleBlock: patchInfo.doubleBlock,
      ops: patchInfo.ops,
      dropped: patchInfo.dropped,
      applied: false,
    },
    suggestions,
  };

  const batch = [];
  if (!isAuto && !userPreAppended) {
    const labelMap = { check_plot: '检查剧情', diagnose: '检查变量' };
    batch.push({
      id: `${turnId}_u`,
      role: 'user',
      mode,
      ts: Date.now(),
      text: userText || labelMap[mode] || '向神鱼提问',
    });
  }
  batch.push(oracleEntry);
  await appendOracleLogs(batch);

  const inOracleView =
    uiHooks.isPanelVisible?.() &&
    uiState.activeRootTab === 'discover' &&
    uiState.activeDiscoverSubView === 'oracle';
  if (isAuto) {
    const curCfg = getOracleConfig();
    await saveOracleChatMeta({
      lastAutoFloor: apiGetLastMessageId(),
      hasUnread: !inOracleView,
      ...(curCfg.autoCheckPromptDismissed ? {} : { autoCheckDoneOnce: true }),
    });
    uiHooks.refreshOracleDiscoverDot?.();
  } else if (mode === 'check_plot') {
    await saveOracleChatMeta({ lastAutoFloor: apiGetLastMessageId() });
  }
  if (inOracleView) uiHooks.renderOracleView?.();
}

export async function maybeEnqueueAutoOracleCheck(enqueueTaskFn) {
  syncOracleGuardInjection();
  if (sharedQueue.isMainGenerating) return;
  const cfg = getOracleConfig();
  if (!cfg.autoCheckEnabled) return;
  const lastId = apiGetLastMessageId();
  if (lastId <= 2) return;
  const latestMsg = apiGetChatMessages(lastId, {
    role: 'all',
    hide_state: 'all',
    include_swipes: false,
  })?.[0];
  if (!latestMsg || latestMsg.role !== 'assistant') return;

  const interval = Math.max(3, Math.min(30, Number(cfg.autoCheckInterval) || 10));
  const meta = getOracleChatMeta();
  const lastFloor = Number(meta.lastAutoFloor) || 0;
  if (lastId < lastFloor) {
    await saveOracleChatMeta({ lastAutoFloor: lastId });
    return;
  }
  if (lastId - lastFloor < interval) return;
  if (sharedQueue.generationQueue.some((t) => t && t.type === 'oracle' && !t._cancelled)) return;

  await enqueueTaskFn({
    type: 'oracle',
    charKey: 'oracle',
    silent: true,
    payload: { mode: 'check_plot', auto: true, prompt: '' },
  });
}
