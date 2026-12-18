/**
 * @file summary-engine.js
 * @description 飞讯记忆归档自愈清道夫、队列内联归档与后台 4s 限流归档处理器
 */

import { FEIXUN_SUMMARY_THINK_RULES } from '../data/ai-prompts-data.js';
import * as KP from '../data/konata-prompts-data.js';
import { getEffectiveJbShieldFlags } from './prompt-shield.js';
import { getTuringPromptText, isTuringToolMode } from './preset-dispatch.js';
import { notify, generateUUID, getPlayerName } from './host-env.js';
import { sharedQueue, withStoreLock, uiHooks } from './state.js';
import {
  getFxGlobalConfig, getFeixunLogs, saveFeixunLogs, getFxSummaries, saveFxSummaries,
} from './storage-config.js';
import { getDisplayName, fxFormatQuoteForPrompt, fxWashEmojiTags } from './time-quote.js';
import { requestAi, stripThinkTags } from './services/ai-client.js';
import { getFeixunFrontPrompts, buildKonataB1Messages, fxThinkingMode } from './ai-generate.js';

export async function checkAndEnqueueSummaries() {
  let healed = 0;
  await withStoreLock(async () => {
    const allLogs = getFeixunLogs();
    const allSummaries = getFxSummaries();
    Object.keys(allLogs).forEach((charKey) => {
      const coveredSet = new Set();
      (allSummaries[charKey] || []).forEach((s) => (s.coveredMsgIds || []).forEach((id) => coveredSet.add(id)));
      (allLogs[charKey] || []).forEach((m) => {
        if (m.isSummarized && !coveredSet.has(m.globalMsgId)) {
          m.isSummarized = false;
          healed++;
        }
      });
    });
    if (healed > 0) await saveFeixunLogs(allLogs);
  });

  if (healed > 0) {
    console.log(`[终端] 归档自愈：释放 ${healed} 条孤儿总结锁`);
    notify('info', `归档自检：修复了 ${healed} 条偏移的总结标记，相关消息将自动重新归档。`);
  }

  const cfg = getFxGlobalConfig();
  const allLogs = getFeixunLogs();
  const allSummaries = getFxSummaries();
  let hasNewTasks = false;

  const queuedIds = new Set();
  sharedQueue.summaryQueue.forEach((task) => task.chunk.forEach((m) => queuedIds.add(m.globalMsgId)));

  Object.keys(allLogs).forEach((charKey) => {
    const logs = (allLogs[charKey] || []).filter((m) => m && m.type !== 'proactive_error');
    if (!logs || logs.length === 0) return;

    const coveredSet = new Set();
    (allSummaries[charKey] || []).forEach((s) => (s.coveredMsgIds || []).forEach((id) => coveredSet.add(id)));

    const summarizableLimit = Math.max(0, logs.length - cfg.exclude_summary_count);
    const unsummarized = logs
      .slice(0, summarizableLimit)
      .filter((m) => !m.isSummarized && !coveredSet.has(m.globalMsgId) && !queuedIds.has(m.globalMsgId));
    const chunkSize = cfg.summary_chunk_size;
    if (chunkSize > 0 && unsummarized.length >= chunkSize) {
      const chunkCount = Math.floor(unsummarized.length / chunkSize);
      for (let i = 0; i < chunkCount; i++) {
        sharedQueue.summaryQueue.push({ charKey, chunk: unsummarized.slice(i * chunkSize, (i + 1) * chunkSize) });
        hasNewTasks = true;
      }
    }
  });

  if (hasNewTasks && !sharedQueue.isSummaryRunning) {
    startSummaryProcessor();
  }
}

function cleanAndValidateSummaryText(rawText) {
  let text = stripThinkTags(rawText).trim();
  const wrapped = text.match(/^<content\s*>([\s\S]*?)<\/content\s*>$/i);
  if (wrapped) {
    text = wrapped[1].trim();
  } else if (/^<content\s*>/i.test(text)) {
    return { ok: false, error: '摘要 content 标签未闭合' };
  } else if (/<\/content\s*>$/i.test(text)) {
    text = text.replace(/<\/content\s*>$/i, '').trim();
  } else if (text.includes('<') || text.includes('>')) {
    return { ok: false, error: '摘要格式无效' };
  }
  text = text.replace(/无欲无求[，,、]?约定第一[。.!！]?/g, '').trim();
  text = text.replace(/Responding budget exceeded\./gi, '').trim();
  text = text.replace(/^(摘要[：:]|总结[：:]|概括[：:])/i, '').trim();
  text = text.replace(/^["「『]|["」』]$/g, '').trim();
  text = text.replace(/^\d+\.\s*/g, '').trim();
  if (!text || text.includes(String.fromCharCode(92, 34)) || text.includes('*') || text.includes('<') || text.includes('>') || text.length > 200) {
    return { ok: false, error: '摘要内容格式无效或超出长度限制' };
  }
  return { ok: true, parsed: text };
}

export async function fxExecuteSummaryChunk(charKey, chunk, isCancelled) {
  let chunkText = '';
  chunk.forEach((m) => {
    if (m.type === 'poke') {
      chunkText += `[${m.gameTime}] 系统: ${fxWashEmojiTags(m.content)}\n`;
    } else {
      chunkText += `[${m.gameTime}] ${m.msgId} ${getDisplayName(m.senderName)}${fxFormatQuoteForPrompt(m.replyTo)}: ${fxWashEmojiTags(m.content)}\n`;
    }
  });

  const userName = getPlayerName();
  const shieldFlags = getEffectiveJbShieldFlags();
  const summaryTail = shieldFlags.tool_call_output
    ? { role: 'user', content: KP.KONATA_SUMMARY_TOOL_CALL_TAIL }
    : isTuringToolMode(shieldFlags)
      ? { role: 'user', content: getTuringPromptText('summary') }
      : fxThinkingMode() === 'gflash'
        ? { role: 'user', content: KP.KONATA_SUMMARY_GFLASH_TAIL }
        : { role: 'assistant', content: KP.KONATA_SUMMARY_PREFILL };
  const messages = [
    ...getFeixunFrontPrompts(),
    {
      role: 'user',
      content: `现在请按照我的要求立刻开始你的工作 \n========================\n[系统任务：总结聊天记录，不要角色扮演]\n\n以下是群聊/私聊的新增聊天内容：\n${chunkText}\n\n请用1~2句简短的话（总共不超过50字）概括这段聊天的主要事件与内容，概括时尽可能引用原文的表达与词汇，不要过于笼统。在摘要中用“${userName}”指代用户。只输出一个 <content>摘要正文</content>，摘要正文为纯文本，不含角色扮演、对话或其他XML标签。`,
      _wuwaContext: true,
    },
    { role: 'system', content: FEIXUN_SUMMARY_THINK_RULES },
    ...buildKonataB1Messages(),
    summaryTail,
  ];

  const cancelledFn = typeof isCancelled === 'function' ? isCancelled : () => false;
  let res;
  try {
    res = await requestAi({
      generationId: `fx_sum_${generateUUID()}`,
      orderedPrompts: messages,
      _wuwa_preset_meta: { taskKind: 'summary', staticBlocks: [], preserveUpdateVariable: false, preferContentTag: true },
      maxRetries: 3,
      retryDelayMs: 4000,
      checkTaskActive: false,
      shouldAbort: cancelledFn,
      isFatalError: (err) => Boolean(err?.fatal) || String(err?.message || '').includes('not available'),
      validate: (_visibleText, rawText) => cleanAndValidateSummaryText(rawText),
      onRetry: ({ attempt, maxRetries, error }) => {
        console.error(`[终端] 归档任务异常 (重试 ${attempt}/${maxRetries}):`, error);
      },
    });
  } catch (err) {
    if (err?.fatal || String(err?.message || '').includes('not available')) {
      notify('error', err?.fatal && err?.message ? err.message : '未检测到 generateRaw API，记忆归档失败，已中止。');
      return { ok: false, fatal: true };
    }
    if (!cancelledFn()) {
      notify('warning', `归档 ${getDisplayName(charKey)} 失败，已跳过`);
    }
    return { ok: false };
  }

  if (res.cancelled || cancelledFn()) return { ok: false, cancelled: true };

  const finalSummary = res.parsedJson || res.visibleText;
  if (!finalSummary) {
    notify('warning', `归档 ${getDisplayName(charKey)} 失败，已跳过`);
    return { ok: false };
  }

  try {
    const chunkGlobalIds = chunk.map((m) => m.globalMsgId);
    await withStoreLock(async () => {
      const allSummaries = getFxSummaries();
      if (!allSummaries[charKey]) allSummaries[charKey] = [];
      allSummaries[charKey].push({
        summaryId: generateUUID(),
        startTime: chunk[0].gameTime || '未知',
        endTime: chunk[chunk.length - 1].gameTime || '未知',
        startMsgId: chunk[0].msgId,
        endMsgId: chunk[chunk.length - 1].msgId,
        content: finalSummary,
        coveredMsgIds: chunkGlobalIds,
      });
      await saveFxSummaries(allSummaries);

      const allLogs = getFeixunLogs();
      (allLogs[charKey] || []).forEach((m) => {
        if (chunkGlobalIds.includes(m.globalMsgId)) m.isSummarized = true;
      });
      await saveFeixunLogs(allLogs);
    });
    notify('success', `记忆归档完成（${getDisplayName(charKey)}）`);
    return { ok: true, doneIds: chunkGlobalIds };
  } catch (saveErr) {
    console.error('[终端] 归档保存失败:', saveErr);
    return { ok: false };
  }
}

export async function fxRunInlineSummariesIfNeeded(charKey, batchIds) {
  if (!charKey || !sharedQueue.isQueueRunning) return;
  const cfg = getFxGlobalConfig();
  const excludeCount = cfg.exclude_summary_count;
  const chunkSize = cfg.summary_chunk_size;
  if (!chunkSize || chunkSize <= 0) return;
  const batchSet = new Set(batchIds || []);

  let ranAny = false;
  while (sharedQueue.isQueueRunning) {
    const logs = (getFeixunLogs()[charKey] || []).filter((m) => m && m.type !== 'proactive_error');
    if (logs.length === 0) break;
    const effectiveLogs = batchSet.size > 0 ? logs.filter((m) => !batchSet.has(m.globalMsgId)) : logs;
    const coveredSet = new Set();
    (getFxSummaries()[charKey] || []).forEach((s) => (s.coveredMsgIds || []).forEach((id) => coveredSet.add(id)));
    const summarizableLimit = Math.max(0, effectiveLogs.length - excludeCount);
    const unsummarized = effectiveLogs
      .slice(0, summarizableLimit)
      .filter((m) => !m.isSummarized && !coveredSet.has(m.globalMsgId));
    if (unsummarized.length < chunkSize) break;

    const chunk = unsummarized.slice(0, chunkSize);
    sharedQueue.currentTaskDesc = `记忆归档中 (${getDisplayName(charKey)})...`;
    uiHooks.updateGlobalBannerUI();
    if (ranAny) await new Promise((r) => setTimeout(r, 2000));
    const res = await fxExecuteSummaryChunk(charKey, chunk, () => !sharedQueue.isQueueRunning);
    ranAny = true;
    if (!res.ok) break;
    if (Array.isArray(res.doneIds) && res.doneIds.length > 0) {
      const doneSet = new Set(res.doneIds);
      sharedQueue.summaryQueue = (sharedQueue.summaryQueue || []).filter(
        (t) => !(t.charKey === charKey && t.chunk.some((m) => doneSet.has(m.globalMsgId)))
      );
    }
  }
}

export async function startSummaryProcessor() {
  if (sharedQueue.isSummaryRunning) return;
  sharedQueue.isSummaryRunning = true;

  let lastTaskStart = 0;
  const cooldownMs = 4000;

  while (sharedQueue.summaryQueue.length > 0 && sharedQueue.isSummaryRunning) {
    if (sharedQueue.isQueueRunning) break;

    const elapsed = Date.now() - lastTaskStart;
    if (lastTaskStart > 0 && elapsed < cooldownMs) {
      notify('warning', '连续总结间隔中，自动等待后继续…');
      let waitMs = cooldownMs - elapsed;
      while (waitMs > 0 && sharedQueue.isSummaryRunning && !sharedQueue.isQueueRunning) {
        await new Promise((r) => setTimeout(r, Math.min(waitMs, 500)));
        waitMs -= 500;
      }
    }
    if (sharedQueue.isQueueRunning || !sharedQueue.isSummaryRunning) break;

    lastTaskStart = Date.now();
    uiHooks.updateGlobalBannerUI();
    const task = sharedQueue.summaryQueue[0];
    const res = await fxExecuteSummaryChunk(
      task.charKey,
      task.chunk,
      () => !sharedQueue.isSummaryRunning || sharedQueue.isQueueRunning
    );
    if (res.fatal) {
      sharedQueue.isSummaryRunning = false;
      break;
    }
    if (res.cancelled) break;
    if (sharedQueue.summaryQueue[0] === task) sharedQueue.summaryQueue.shift();
  }

  sharedQueue.isSummaryRunning = false;
  uiHooks.updateGlobalBannerUI();
}
