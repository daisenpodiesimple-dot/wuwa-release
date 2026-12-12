/**
 * @file ai-generate.js
 * @description 飞讯四模式思维链识别、世界书 [Pro] 词条检索、扫描补偿注入与通用提示词装配
 */

import {
  buildFeixunFormatLock, FEIXUN_COT_BODY, FEIXUN_COT_REL_STEP,
  FEIXUN_COT_TAIL_SKIP, FEIXUN_COT_TAIL_AUTO, FEIXUN_THINK_ENHANCE_PROMPT,
  FEIXUN_OUTPUT_DEEPSEEK_TEMPLATE, FEIXUN_OUTPUT_DEEPSEEK_REASONING, FEIXUN_RULE_PROMPT,
} from '../data/ai-prompts-data.js';
import {
  KONATA_IDENTITY_PROMPT, KONATA_ACCEPT_PROMPT, KONATA_B1_USER_PROMPT, KONATA_B1_ASSISTANT_PROMPT,
  KONATA_T5_PROMPT, KONATA_GFLASH_T5_PROMPT, KONATA_NATIVE_T5_PROMPT, KONATA_PLANNING_FORMAT, KONATA_PLANNING_PREFILL,
  KONATA_GLM_FORMAT, KONATA_TOOL_CALL_FORMAT, KONATA_TOOL_CALL_T5_PROMPT,
} from '../data/konata-prompts-data.js';

import { buildShieldCommentBlock, isJbSubFeatureEnabled } from './prompt-shield.js';
import { getHostWin, notify, apiGetChatMessages, apiGetLastMessageId } from './host-env.js';
import { fxDecodeKey, getFxGlobalConfig, getFxSummaries } from './storage-config.js';
import { loadProEntriesBatch } from './services/worldbook-ejs.js';
import { invokeGenerateRaw, requestAi, stripThinkTags } from './services/ai-client.js';
import {
  getDisplayName, fxFormatQuoteForPrompt, fxWashEmojiTags, buildFeixunUserIdentityBlock,
} from './time-quote.js';
import { formatRedPacketContextLine, isRedPacketClaimNotice } from './redpacket-reaction.js';
import { resolveChatShareMeta, formatShareContextLine } from './chat-share-format.js';

export { buildFeixunUserIdentityBlock, stripThinkTags };

export function fxCurrentTavernModel() {
  try {
    const st = globalThis.SillyTavern || getHostWin()?.SillyTavern;
    const ctx = st && typeof st.getContext === 'function' ? st.getContext() : null;
    if (!ctx) return '';
    const oai = ctx.chatCompletionSettings || {};
    if (typeof ctx.getChatCompletionModel === 'function') {
      try {
        let m = ctx.getChatCompletionModel(oai);
        if (!m && oai.chat_completion_source) {
          try { m = ctx.getChatCompletionModel(oai.chat_completion_source); } catch { /* ignore */ }
        }
        if (m) return m;
      } catch { /* ignore */ }
    }
    const srcMap = {
      openai: oai.openai_model, openrouter: oai.openrouter_model,
      makersuite: oai.makersuite_model, google: oai.makersuite_model,
      mistralai: oai.mistralai_model, deepseek: oai.deepseek_model, custom: oai.custom_model_id,
    };
    let m2 = srcMap[oai.chat_completion_source] || oai.custom_model_id || '';
    if (!m2 && ctx.mainApi === 'textgenerationwebui') {
      const tg = ctx.textCompletionSettings || {};
      m2 = tg.model_name || tg.custom_model_id || '';
    }
    return m2 || '';
  } catch { return ''; }
}

export function fxAutoDetectModelSource() {
  const c = getFxGlobalConfig().fx_custom_api;
  if (c && c.enabled && c.apiurl) return { model: c.model || '', via: '自定义API' };
  return { model: fxCurrentTavernModel(), via: '酒馆当前API' };
}

export function fxDetectThinkingMode(modelName) {
  const m = String(modelName || '').toLowerCase();
  if (m.includes('gemini')) {
    if (/(?:2\.5|3\.0|3\.1)(?!\d)/.test(m)) return 'gemini';
    if (/(?:^|[^0-9.])3(?:[^0-9.]|$)/.test(m)) return 'gemini';
    return 'gflash';
  }
  if (m.includes('glm')) return 'glm';
  if (m.includes('deepseek')) return 'deepseek';
  return 'gemini';
}

export function fxThinkingMode() {
  try {
    const c = getFxGlobalConfig().fx_custom_api;
    if (c && c.thinking_mode_auto) return fxDetectThinkingMode(fxAutoDetectModelSource().model);
    const m = (c && c.thinking_mode) || 'gemini';
    return m === 'glm' || m === 'deepseek' || m === 'gflash' ? m : 'gemini';
  } catch {
    return 'gemini';
  }
}

export function buildFeixunCotPrompt(mode, enableRel = false) {
  const body = enableRel
    ? FEIXUN_COT_BODY.replace('【问题10】综合调节:', `${FEIXUN_COT_REL_STEP}\n【问题10】综合调节:`)
    : FEIXUN_COT_BODY;
  return mode === 'skip' ? body + FEIXUN_COT_TAIL_SKIP : body + FEIXUN_COT_TAIL_AUTO;
}

export function fxTailNoise() {
  return isJbSubFeatureEnabled('random_perturb') ? buildShieldCommentBlock(3, 6, false) : '';
}

export function fxThinkingMessages({ deepseekTemplate = FEIXUN_OUTPUT_DEEPSEEK_TEMPLATE, enhanceThinking = false } = {}) {
  const mode = fxThinkingMode();
  const b1 = buildKonataB1Messages();
  const toolCallOn = isJbSubFeatureEnabled('tool_call');
  let enhanced = enhanceThinking;
  try { enhanced = enhanced && getFxGlobalConfig().think_enhance !== false; } catch { /* use default */ }
  const withLength = (text) => {
    if (!enhanced) return text;
    if (toolCallOn) {
      return `${text}\n${FEIXUN_THINK_ENHANCE_PROMPT.replace('in <think> and </think>', 'in the `thinking` tool parameter')}`;
    }
    const [open, close] = mode === 'glm' ? ['<think>', '</think>']
      : mode === 'deepseek' ? ['<｜begin▁of▁thinking｜>', '<｜end▁of▁thinking｜>']
        : ['<konatan_planning~>', '</konatan_planning~>'];
    return `${text}\n${FEIXUN_THINK_ENHANCE_PROMPT.replace('<think>', open).replace('</think>', close)}`;
  };
  if (toolCallOn) {
    return [
      ...b1,
      { role: 'system', content: withLength(KONATA_TOOL_CALL_FORMAT) },
      { role: 'user', content: KONATA_TOOL_CALL_T5_PROMPT },
    ];
  }
  if (mode === 'glm') {
    return [
      ...b1,
      { role: 'system', content: withLength(KONATA_GLM_FORMAT) },
      { role: 'user', content: KONATA_NATIVE_T5_PROMPT },
    ];
  }
  if (mode === 'deepseek') {
    return [
      ...b1,
      { role: 'user', content: withLength(deepseekTemplate) },
      { role: 'user', content: FEIXUN_OUTPUT_DEEPSEEK_REASONING },
      { role: 'user', content: KONATA_NATIVE_T5_PROMPT },
    ];
  }
  const messages = [
    ...b1,
    { role: 'system', content: withLength(KONATA_PLANNING_FORMAT) },
    { role: 'user', content: mode === 'gflash' ? KONATA_GFLASH_T5_PROMPT : KONATA_T5_PROMPT },
  ];
  if (mode === 'gemini') {
    messages.push({ role: 'assistant', content: KONATA_PLANNING_PREFILL });
  }
  return messages;
}

export function getFeixunFrontPrompts() {
  return [
    { role: 'system', content: KONATA_IDENTITY_PROMPT },
    { role: 'assistant', content: KONATA_ACCEPT_PROMPT },
  ];
}

export function buildKonataB1Messages() {
  return [
    { role: 'user', content: KONATA_B1_USER_PROMPT },
    { role: 'assistant', content: KONATA_B1_ASSISTANT_PROMPT },
  ];
}

export function buildFeixunScanInject() {
  const injects = [];
  try {
    const lastId = apiGetLastMessageId();
    if (lastId < 0) return injects;
    const allOpts = { role: 'all', hide_state: 'all', include_swipes: false };
    const lastMsg = apiGetChatMessages(lastId, allOpts)?.[0];
    if (!lastMsg || (lastMsg.role !== 'system' && !lastMsg.data?.is_feixun_record)) return injects;
    for (let id = lastId - 1; id >= 0; id--) {
      const m = apiGetChatMessages(id, allOpts)?.[0];
      if (!m || m.role === 'assistant') continue;
      if (m.role !== 'user' || m.data?.is_feixun_record) continue;
      injects.push({
        role: 'system',
        content: `[${m.name || 'user'}] ${m.message || ''}`,
        position: 'none',
        depth: 0,
        should_scan: true,
      });
      break;
    }
  } catch { /* ignore */ }
  return injects;
}

export async function getFeixunProEntry(charKey) {
  try {
    if (!charKey || String(charKey).startsWith('group_')) return '';
    const batch = await loadProEntriesBatch([charKey], {
      limit: 1,
      displayNameResolver: getDisplayName,
    });
    return batch.contents?.[0] || '';
  } catch (e) {
    console.warn('[终端] PRO词条读取失败，跳过', e);
    return '';
  }
}

export async function callFeixunGenerateRaw(generateConfig) {
  return await invokeGenerateRaw(generateConfig);
}

export function buildCustomApiOption() {
  const c = getFxGlobalConfig().fx_custom_api;
  if (c && c.enabled && c.apiurl) {
    return {
      apiurl: c.apiurl,
      key: fxDecodeKey(c.key_enc) || undefined,
      model: c.model || undefined,
      source: c.source || 'openai',
      temperature: c.temperature ?? 1,
    };
  }
  return undefined;
}

export function shouldStreamCustomApi() {
  const c = getFxGlobalConfig().fx_custom_api;
  return Boolean(c && c.enabled && c.apiurl && c.should_stream === true);
}

export async function buildFeixunChatConfig({
  prompt,
  taskId,
  charKey,
  cotMode = 'auto',
  emojiBlockText = '',
  enableRel = false,
  maxChatHistory = 20,
} = {}) {
  const proEntryText = await getFeixunProEntry(charKey);
  return {
    generation_id: taskId,
    should_silence: true,
    should_stream: shouldStreamCustomApi(),
    custom_api: buildCustomApiOption(),
    user_input: prompt,
    max_chat_history: maxChatHistory,
    injects: buildFeixunScanInject(),
    ordered_prompts: [
      ...getFeixunFrontPrompts(),
      'world_info_before',
      'persona_description',
      'char_description',
      'char_personality',
      'scenario',
      'world_info_after',
      'dialogue_examples',
      ...(proEntryText ? [{ role: 'system', content: proEntryText }] : []),
      'chat_history',
      { role: 'user', content: buildFeixunFormatLock(enableRel) },
      { role: 'system', content: FEIXUN_RULE_PROMPT },
      ...(emojiBlockText ? [{ role: 'system', content: emojiBlockText }] : []),
      { role: 'system', content: buildFeixunCotPrompt(cotMode, enableRel) },
      'user_input',
      ...fxThinkingMessages({ enhanceThinking: true }),
    ],
  };
}

export async function safeGenerate(
  prompt,
  displayName,
  taskId,
  charKey,
  cotMode = 'auto',
  emojiBlockText = '',
  enableRel = false
) {
  const res = await requestAi({
    taskId,
    buildConfig: () => buildFeixunChatConfig({ prompt, taskId, charKey, cotMode, emojiBlockText, enableRel }),
    maxRetries: 3,
    retryDelayMs: 2000,
    onRetry: ({ attempt, maxRetries, error }) => {
      console.warn(`[终端] 生成失败，准备重试 (${attempt}/${maxRetries})`, error);
      notify('warning', `生成遇到异常，正在重试 (${attempt}/${maxRetries})`);
    },
    onExhausted: () => {
      notify('error', '生成多次失败，已中止本次回复，请检查接口设置');
    },
  });
  return res.cancelled ? '' : res.rawText;
}

export function resolveFeixunContextLogs(logs, batchIds) {
  const retainCount = getFxGlobalConfig().retain_raw_count;
  const batchSet = new Set(batchIds || []);
  const visibleLogs = (logs || []).filter((m) => m && m.type !== 'proactive_error' && !isRedPacketClaimNotice(m));
  return batchSet.size > 0
    ? visibleLogs
        .filter((m) => !batchSet.has(m.globalMsgId))
        .slice(-retainCount)
        .concat(visibleLogs.filter((m) => batchSet.has(m.globalMsgId)))
    : visibleLogs.slice(-retainCount);
}

export function buildFeixunContext(charKey, logs, batchIds) {
  const summaries = getFxSummaries()[charKey] || [];
  let contextStr = '';

  if (summaries.length > 0) {
    contextStr += '【前期记忆摘要】\n';
    summaries.forEach((sum) => {
      contextStr += `- [${sum.startTime} 至 ${sum.endTime}] (消息 ${sum.startMsgId}~${sum.endMsgId}) ${sum.content}\n`;
    });
    contextStr += '\n';
  }

  const recentLogs = resolveFeixunContextLogs(logs, batchIds);

  if (recentLogs.length > 0) {
    contextStr += '【近期通讯记录】\n';
    recentLogs.forEach((m) => {
      if (m.type === 'poke') {
        contextStr += `[${m.gameTime}] 系统: ${fxWashEmojiTags(m.content)}\n`;
      } else {
        const shareMeta = resolveChatShareMeta(m);
        const body =
          m.type === 'redpacket' && m.redpacket
            ? formatRedPacketContextLine(m, charKey)
            : shareMeta
              ? formatShareContextLine(m, charKey)
              : fxWashEmojiTags(m.content);
        contextStr += `[${m.gameTime}] ${m.msgId} ${getDisplayName(m.senderName)}${fxFormatQuoteForPrompt(m.replyTo)}: ${body}\n`;
      }
    });
  } else {
    contextStr += '【近期通讯记录】\n无\n';
  }

  if (!String(charKey || '').startsWith('group_')) {
    const pendingTx = (logs || []).filter(
      (m) => m?.type === 'transfer' && m.transfer?.fromUser && m.transfer.status === 'pending'
    );
    if (pendingTx.length > 0) {
      contextStr += '\n【待处理转账】\n';
      pendingTx.forEach((m) => {
        const t = m.transfer;
        const amtStr = Number(t.amount || 0).toLocaleString('en-US');
        contextStr += `- 订单 ${t.txId}：对方转给你 ${amtStr} 贝币${t.note ? `（备注：${t.note}）` : ''}，尚未收款或退还。\n`;
      });
    }
  }
  return contextStr;
}

export function getAntiMechPrompt() {
  return getFxGlobalConfig().anti_mechanical
    ? '【注意事项】你生成的飞讯消息不允许任何数据化、机械化特征。角色是活生生的人，不论任何身份，他们都应该倾向于感性表达，哪怕再理性也会把生硬的数据和专有名词转化为通俗易懂的感受或者富有内涵的哲思。\n'
    : '';
}
