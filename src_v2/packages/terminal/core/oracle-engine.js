/**
 * @file oracle-engine.js
 * @description 故事神鱼三模式生成调度（统一 ai-client 软失败重试）、task-runner 自注册与自动巡检
 */

import { readLatestMvuData } from '../../../shared/contracts/mvu-keys.js';
import {
  getOraclePersona, buildOraclePersonaBlock,
  ORACLE_CHAT_FORMAT_LOCK, ORACLE_CHAT_SYSTEM_PROMPT, ORACLE_CHAT_COT,
  ORACLE_DIAGNOSE_FORMAT_LOCK, ORACLE_DIAGNOSE_SYSTEM_PROMPT, ORACLE_DIAGNOSE_COT,
  ORACLE_PLOT_FORMAT_LOCK, ORACLE_PLOT_SYSTEM_PROMPT, ORACLE_PLOT_COT,
} from '../data/oracle-prompts-data.js';
import { apiGetChatMessages, apiGetLastMessageId, notify } from './host-env.js';
import { sharedQueue, uiHooks, uiState } from './state.js';
import { isTaskCancelled, isCancelledError } from './generation-stop.js';
import { extractJsonArray, requestAi } from './services/ai-client.js';
import { isTaskInFlight, registerTaskHandler, registerTaskRuntimeReset } from './services/task-runner.js';
import { getFeixunFrontPrompts, fxThinkingMessages } from './ai-generate.js';
import {
  buildStoryOutlinePack, buildSystemInternalStateBlock, renderCurrentStatusVariableBlock,
  readOracleMvuRules, formatOracleUpdateReference, readPersonaProEntryIfDisabled, getLatestRealUserFloorRef,
} from './oracle-worldbook.js';
import { extractAndInspectPatch } from './oracle-mvu-patch.js';
import {
  getOracleConfig, getOracleLogs, appendOracleLogs, getOracleManualChapters,
  getOracleChatMeta, saveOracleChatMeta, syncOracleGuardInjection,
} from './oracle-store.js';

export {
  ORACLE_GUARD_ID, DEFAULT_ORACLE_CONFIG, getOracleConfig, saveOracleConfig,
  getOracleLogs, clearOracleLogs, appendOracleLogs, deleteOracleLogById,
  setOracleLogApplied, appendUserOracleMessage, getOracleManualChapters,
  saveOracleManualChapters, getOracleChatMeta, saveOracleChatMeta,
  getOracleGuard, setOracleGuard, clearOracleGuard, syncOracleGuardInjection,
} from './oracle-store.js';

export function isOracleQueuedOrRunning() {
  return isTaskInFlight('oracle');
}

const WORLD_PROMPT_SLOTS = [
  'world_info_before', 'persona_description', 'char_description', 'char_personality',
  'scenario', 'world_info_after', 'dialogue_examples',
];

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
      if (!m || m.data?.is_feixun_record || (m.role !== 'user' && m.role !== 'assistant')) continue;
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
      _wuwaContext: true,
    }))
    .filter((m) => m.content.trim());
}

function parseOracleSuggestions(text) {
  const match = String(text || '').match(/<OracleSuggestions\b[^>]*>([\s\S]*?)<\/OracleSuggestions>/i);
  if (!match) return [];
  const arr = extractJsonArray(match[1], { stripThink: false });
  if (!Array.isArray(arr)) return [];
  return arr
    .filter((x) => x && typeof x.text === 'string' && x.text.trim())
    .slice(0, 4)
    .map((x) => ({
      title: String(x.title || '参考话术').trim().slice(0, 24),
      text: String(x.text).trim(),
    }));
}

function cleanReplyDisplayText(cleaned) {
  return String(cleaned || '')
    .replace(/<UpdateVariable\b[^>]*>[\s\S]*?<\/UpdateVariable>/gi, '')
    .replace(/<OracleSuggestions\b[^>]*>[\s\S]*?<\/OracleSuggestions>/gi, '')
    .trim();
}

async function buildOracleRequestSpec(task, { mode, userText, cfg, statData, internalBlock, manualKeys, persona, personaMsgs, historyMsgs }) {
  const mvuRules = await readOracleMvuRules(statData);
  if (isTaskCancelled(task)) return null;
  const statusBlock = await renderCurrentStatusVariableBlock(statData);
  if (isTaskCancelled(task)) return null;
  const stateMsg = { role: 'system', content: `${statusBlock}\n\n${internalBlock}` };
  const rulesMsgs = mvuRules ? [{ role: 'system', content: mvuRules }] : [];

  if (mode === 'check_plot') {
    const outline = await buildStoryOutlinePack(statData, {
      windowSize: cfg.versionWindow,
      manualKeys: manualKeys.length ? manualKeys : null,
    });
    if (isTaskCancelled(task)) return null;
    const floors = collectRecentStoryFloors(cfg.recentFloors);
    const floorText = floors
      .map((f, idx) => {
        const body = idx === floors.length - 1
          ? formatOracleUpdateReference(f.text)
          : f.text.replace(/<UpdateVariable\b[^>]*>[\s\S]*?<\/UpdateVariable>/gi, '').replace(/<StatusPlaceHolderImpl\s*\/?>/gi, '').trim();
        return `--- 第 #${f.id} 楼（${f.name}）---\n${body}`;
      })
      .join('\n\n');
    const plotUserMsg =
      `【投喂的世界书剧情大纲（${outline.fedSummary}）】\n${outline.promptText}\n\n` +
      `【最近 ${floors.length} 楼对话记录】\n${floorText || '（暂无对话记录）'}`;
    const plotTask = '【本次任务】请对照上方大纲、内部状态与变量，回答系统提示中的 3 个问题；需要切章或改变量时附 <UpdateVariable>，需要纠偏或转场话术时附 <OracleSuggestions>。';
    return {
      fedSummary: outline.fedSummary,
      presetMeta: {
        taskKind: 'oracle_plot',
        staticBlocks: [],
        preserveUpdateVariable: true,
        historyPrompts: historyMsgs.map(({ role, content }) => ({ role, content })),
      },
      orderedPrompts: [
        ...getFeixunFrontPrompts(),
        ...historyMsgs,
        { role: 'user', content: plotUserMsg, _wuwaContext: true },
        ...rulesMsgs,
        stateMsg,
        { role: 'user', content: ORACLE_PLOT_FORMAT_LOCK },
        { role: 'system', content: ORACLE_PLOT_SYSTEM_PROMPT },
        ...personaMsgs,
        { role: 'system', content: ORACLE_PLOT_COT },
        { role: 'user', content: plotTask, _wuwaContext: true },
        ...fxThinkingMessages(),
      ],
    };
  }

  const manualOutline = manualKeys.length ? await buildStoryOutlinePack(statData, { manualKeys }) : null;
  if (isTaskCancelled(task)) return null;
  const fedSummary = manualOutline ? manualOutline.fedSummary : '全量世界书';
  const latestUserRef = getLatestRealUserFloorRef();
  const personaProText = persona.proCharName ? await readPersonaProEntryIfDisabled(persona.proCharName, statData) : '';
  if (isTaskCancelled(task)) return null;

  const refParts = [];
  if (persona.triggerKeywords) refParts.push(`[当前神鱼人格：${persona.triggerKeywords}]`);
  if (latestUserRef) refParts.push(`【正文最新用户楼层（仅作参考与触发世界书）】\n${latestUserRef}`);
  if (manualOutline) refParts.push(`【用户自选参考的剧情大纲】\n${manualOutline.promptText}`);
  const refPrefix = refParts.join('\n\n');

  const isDiagnose = mode === 'diagnose';
  const latestUpdate = isDiagnose ? extractLatestUpdateBlock() : '';
  const updateMsgs = isDiagnose ? [{ role: 'user', content:
    `=== 最新一楼的更新区块（供对照，以当前状态为准）===\n${formatOracleUpdateReference(latestUpdate) || '（最新一条 AI 回复中未找到 <UpdateVariable> 区块）'}`,
  }] : [];

  const userInput = isDiagnose
    ? `【本次核查要求】\n${userText || '请按前文 <cot> 完成本轮变量核查，并按变量诊断格式交付结果。'}`
    : `【用户提问】\n${userText || '请帮我分析一下当前剧情和状态。'}`;

  return {
    fedSummary,
    maxChatHistory: cfg.recentFloors,
    userInput,
    presetMeta: {
      taskKind: isDiagnose ? 'oracle_diagnose' : 'oracle_chat',
      staticBlocks: personaProText ? [personaProText] : [],
      preserveUpdateVariable: true,
    },
    injects: refPrefix ? [{ role: 'system', content: refPrefix, position: 'none', depth: 0, should_scan: true }] : [],
    orderedPrompts: [
      ...getFeixunFrontPrompts(),
      ...WORLD_PROMPT_SLOTS,
      ...(personaProText ? [{ role: 'system', content: personaProText, _wuwaContext: true }] : []),
      'chat_history',
      ...historyMsgs,
      ...(refPrefix ? [{ role: 'user', content: refPrefix, _wuwaContext: true }] : []),
      ...rulesMsgs,
      stateMsg,
      ...updateMsgs,
      { role: 'user', content: isDiagnose ? ORACLE_DIAGNOSE_FORMAT_LOCK : ORACLE_CHAT_FORMAT_LOCK },
      { role: 'system', content: isDiagnose ? ORACLE_DIAGNOSE_SYSTEM_PROMPT : ORACLE_CHAT_SYSTEM_PROMPT },
      ...personaMsgs,
      { role: 'system', content: isDiagnose ? ORACLE_DIAGNOSE_COT : ORACLE_CHAT_COT },
      'user_input',
      ...fxThinkingMessages(),
    ],
  };
}

export async function processOracleTask(task) {
  registerTaskRuntimeReset();
  if (isTaskCancelled(task)) return;

  const payload = task?.payload || {};
  const mode = payload.mode || 'chat';
  const userText = String(payload.prompt || '').trim();
  const isAuto = Boolean(payload.auto);
  const userPreAppended = Boolean(payload.userPreAppended);
  const cfg = getOracleConfig();
  const statData = readLatestMvuData(-1)?.stat_data || null;
  const persona = getOraclePersona(cfg.personaId);
  const personaBlock = buildOraclePersonaBlock(cfg.personaId, cfg.customPersonaText);

  const reqSpec = await buildOracleRequestSpec(task, {
    mode, userText, cfg, statData,
    internalBlock: buildSystemInternalStateBlock(statData),
    manualKeys: getOracleManualChapters(),
    persona,
    personaMsgs: personaBlock ? [{ role: 'system', content: personaBlock }] : [],
    historyMsgs: buildRecentOracleHistory(cfg.oracleHistoryCount ?? 6, userPreAppended),
  });
  if (!reqSpec || isTaskCancelled(task)) return;

  let res;
  try {
    res = await requestAi({
      task,
      taskId: task?.taskId,
      maxAttempts: 3,
      retryDelayMs: 2000,
      orderedPrompts: reqSpec.orderedPrompts,
      ...(reqSpec.userInput !== undefined ? { userInput: reqSpec.userInput } : {}),
      ...(reqSpec.maxChatHistory !== undefined ? { maxChatHistory: reqSpec.maxChatHistory } : {}),
      ...(reqSpec.injects ? { injects: reqSpec.injects } : {}),
      ...(reqSpec.presetMeta ? { _wuwa_preset_meta: reqSpec.presetMeta } : {}),
      onRetry: ({ attempt, maxRetries }) => {
        sharedQueue.currentTaskDesc = `故事神鱼生成异常，重试 (${attempt}/${maxRetries})...`;
        uiHooks.updateGlobalBannerUI?.();
      },
    });
  } catch (err) {
    if (isTaskCancelled(task) || isCancelledError(err)) {
      uiHooks.renderOracleView?.();
      return;
    }
    if (!isAuto) notify('warning', err?.message || '故事神鱼生成失败', undefined, '故事神鱼');
    uiHooks.renderOracleView?.();
    return;
  }
  if (!res?.ok || res.cancelled || isTaskCancelled(task)) {
    uiHooks.renderOracleView?.();
    return;
  }

  const cleaned = res.visibleText || '';
  const patchInfo = extractAndInspectPatch(cleaned, statData);
  const suggestions = parseOracleSuggestions(cleaned);
  const displayReply = cleanReplyDisplayText(cleaned) || '（神鱼未返回文字内容）';

  const turnId = `ora_${Date.now().toString(36)}`;
  const oracleEntry = {
    id: turnId, role: 'oracle', mode, auto: isAuto,
    personaId: cfg.personaId || 'leviathan', ts: Date.now(),
    floorId: apiGetLastMessageId(), fedSummary: reqSpec.fedSummary, reply: displayReply,
    patch: { found: patchInfo.found, doubleBlock: patchInfo.doubleBlock, ops: patchInfo.ops, dropped: patchInfo.dropped, applied: false },
    suggestions,
  };

  const batch = [];
  if (!isAuto && !userPreAppended) {
    const labelMap = { check_plot: '检查剧情', diagnose: '检查变量' };
    batch.push({ id: `${turnId}_u`, role: 'user', mode, ts: Date.now(), text: userText || labelMap[mode] || '向神鱼提问' });
  }
  batch.push(oracleEntry);
  await appendOracleLogs(batch);

  const inOracleView = uiHooks.isPanelVisible?.() && uiState.activeRootTab === 'discover' && uiState.activeDiscoverSubView === 'oracle';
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
  registerTaskRuntimeReset();
  syncOracleGuardInjection();
  if (sharedQueue.isMainGenerating) return;
  const cfg = getOracleConfig();
  if (!cfg.autoCheckEnabled) return;
  const lastId = apiGetLastMessageId();
  if (lastId <= 2) return;
  const latestMsg = apiGetChatMessages(lastId, { role: 'all', hide_state: 'all', include_swipes: false })?.[0];
  if (!latestMsg || latestMsg.role !== 'assistant') return;

  const interval = Math.max(3, Math.min(30, Number(cfg.autoCheckInterval) || 10));
  const meta = getOracleChatMeta();
  const lastFloor = Number(meta.lastAutoFloor) || 0;
  if (lastId < lastFloor) {
    await saveOracleChatMeta({ lastAutoFloor: lastId });
    return;
  }
  if (lastId - lastFloor < interval || isTaskInFlight('oracle')) return;

  await enqueueTaskFn({
    type: 'oracle', charKey: 'oracle', silent: true,
    payload: { mode: 'check_plot', auto: true, prompt: '' },
  });
}

export function registerOracleTaskHandler() {
  registerTaskHandler('oracle', {
    isChatTask: false,
    allowConcurrent: false,
    dedupeKey: () => 'oracle',
    getLabel: (task) => {
      const m = task.payload?.mode;
      return m === 'diagnose' ? '故事神鱼正在核查变量...' : m === 'check_plot' ? '故事神鱼正在检查剧情...' : '故事神鱼正在思考...';
    },
    run: (task) => processOracleTask(task),
    onComplete: (_task, { uiHooks: hooks }) => hooks?.renderOracleView?.(),
    onQueueIdle: ({ uiState: st, uiHooks: hooks }) => {
      if (st?.activeRootTab === 'discover' && st?.activeDiscoverSubView === 'oracle') hooks?.renderOracleView?.();
    },
    onCancel: ({ uiState: st, uiHooks: hooks }) => {
      if (st?.activeRootTab === 'discover' && st?.activeDiscoverSubView === 'oracle') hooks?.renderOracleView?.();
    },
  });
}

registerOracleTaskHandler();
