/**
 * @file poke-runner.js
 * @description 飞讯双击头像「戳一戳」发起与 AI 反戳任务处理器
 */

import { generateUUID, getPlayerName, getNextMsgId, notify } from './host-env.js';
import { sharedQueue, uiState, uiHooks, withStoreLock } from './state.js';
import { getFeixunLogs, saveFeixunLogs } from './storage-config.js';
import { getCurrentGameTime, fxResolveAiExtractedTime, getDisplayName } from './time-quote.js';
import { requestAi, stripThinkTags } from './services/ai-client.js';
import { registerTaskHandler } from './services/task-runner.js';
import {
  buildFeixunChatConfig, buildFeixunUserIdentityBlock, buildFeixunContext, getAntiMechPrompt,
} from './ai-generate.js';
import { enqueueTask } from './task-queue.js';
import { fxConsumeQuietPending } from './send-engine.js';
import { isCharUnavailableToday, markCharUnavailableToday, emitLocalAutoReply } from './availability-store.js';

async function appendPokeLogEntry(charKey, entry) {
  await withStoreLock(async () => {
    const allLogs = getFeixunLogs();
    if (!allLogs[charKey]) allLogs[charKey] = [];
    allLogs[charKey].push({
      msgId: getNextMsgId(allLogs[charKey]),
      globalMsgId: generateUUID(),
      timestamp: Date.now(),
      isInjected: false,
      injectedFloorId: null,
      ...entry,
    });
    await saveFeixunLogs(allLogs);
  });
}

export async function processPokeTask(task) {
  const { charKey, targetName, userName, gameTime } = task.payload;
  sharedQueue.currentTaskDesc = `${getDisplayName(targetName)} 正在输入...`;
  uiHooks.updateGlobalBannerUI();
  uiHooks.syncTypingBubbleUI(charKey, true);

  const identityText = buildFeixunUserIdentityBlock(userName);
  const historyText = buildFeixunContext(charKey, getFeixunLogs()[charKey] || []);

  const prompt = `
现在请按照我的要求立刻开始你的工作 \n========================\n##################################################
# 【最高优紧急任务 - 飞讯戳一戳响应】
##################################################
当前游戏时间：${gameTime}。${identityText}
【当前飞讯上下文】
${historyText}

你现在是${targetName}。${userName} 刚才在飞讯APP里“戳了戳”你的头像。
请结合上下文和你的当前状态给出反应。
${getAntiMechPrompt()}
【规则】
1. 只需回复1句话。
2. 如果你想回敬戳回去，请在回复中包含 {{poke}} 标签。
3. 必须用 <sms></sms> 包裹。
4. 【时间流逝】回复完毕后，请在末尾输出 <elapsed>N</elapsed>（N 为 1~3 的整数，代表流逝分钟数，例如 <elapsed>1</elapsed>，不必自己算日期时间）；发 [自动回复] 时省略。
5. 角色不可全知，涉及角色认知部分，要遵守<perspective_limited>内的要求。
6. 如果你当前状态无法回复（比如死亡、昏迷、身处异世界或失去终端），仅输出一条 <sms>[自动回复] {自动回复内容}</sms>：前文已有你的自动回复时必须原句照抄，没有才自己编写。

直接输出你的回复。`;

  try {
    const res = await requestAi({
      taskId: task.taskId,
      buildConfig: () => buildFeixunChatConfig({ prompt, taskId: task.taskId, charKey: targetName, cotMode: 'auto' }),
      maxRetries: 3,
      retryDelayMs: 2000,
      onRetry: ({ attempt, maxRetries, error }) => {
        console.warn(`[终端] 戳一戳生成失败，准备重试 (${attempt}/${maxRetries})`, error);
        notify('warning', `生成遇到异常，正在重试 (${attempt}/${maxRetries})`);
      },
      onExhausted: () => {
        notify('error', '生成多次失败，已中止本次回复，请检查接口设置');
      },
    });
    if (res.cancelled || sharedQueue.activeTaskId !== task.taskId) return;

    let aiResponse = stripThinkTags(res.rawText);
    const msgGameTime = await fxResolveAiExtractedTime(aiResponse, charKey);

    if (aiResponse.includes('{{poke}}')) {
      aiResponse = aiResponse.replace(/\{\{poke\}\}/gi, '');
      await appendPokeLogEntry(charKey, {
        gameTime: msgGameTime,
        isUser: false,
        senderName: targetName,
        content: `${getDisplayName(targetName)} 戳了戳 你`,
        type: 'poke',
      });
      if (uiState.currentChatChar === charKey) {
        uiHooks.renderChatMessages(charKey, true);
        uiHooks.triggerPokeShake();
      }
    }

    const match = /<sms>(?:(?!<sms>)[\s\S])*<\/sms>/i.exec(aiResponse);
    const finalText = match
      ? match[0].replace(/<\/?sms>/gi, '').trim()
      : aiResponse
          .replace(/<elapsed>(?:(?!<elapsed>)[\s\S])*<\/elapsed>/gi, '')
          .replace(/<time>(?:(?!<time>)[\s\S])*<\/time>/gi, '')
          .replace(/<[^>]+>/g, '')
          .trim();

    if (finalText && finalText !== '...') {
      if (/^\s*\[自动回复\]/.test(finalText)) {
        markCharUnavailableToday(targetName, {
          autoReplyText: finalText,
          reason: '戳一戳触发自动回复',
          source: 'poke_autoreply',
        }).catch(() => {});
      }
      await appendPokeLogEntry(charKey, {
        gameTime: msgGameTime,
        isUser: false,
        senderName: targetName,
        content: finalText,
        type: 'text',
      });
    }
  } catch (err) {
    console.error('[终端] 戳一戳回复失败', err);
  }
}

export async function handlePokeAction(charKey, targetName) {
  const userName = getPlayerName();
  const gameTime = getCurrentGameTime();
  await appendPokeLogEntry(charKey, {
    gameTime,
    isUser: true,
    senderName: userName,
    content: `${userName} 戳了戳 ${getDisplayName(targetName)}`,
    type: 'poke',
  });
  fxConsumeQuietPending(charKey);

  if (uiState.currentChatChar === charKey) {
    uiHooks.triggerPokeShake();
    uiHooks.renderChatMessages(charKey, true);
  }

  if (isCharUnavailableToday(targetName)) {
    if (String(charKey).startsWith('group_')) notify('info', `${getDisplayName(targetName)} 当前无法接收飞讯`);
    else await emitLocalAutoReply(targetName);
    return;
  }

  enqueueTask({
    type: 'poke',
    charKey,
    payload: { charKey, targetName, userName, gameTime },
  });
}

export function registerPokeTaskHandler() {
  registerTaskHandler('poke', {
    isChatTask: true,
    groupInterruptible: true,
    getLabel: (task) => `${getDisplayName(task.payload?.targetName)} 正在输入...`,
    run: (task) => processPokeTask(task),
  });
}

registerPokeTaskHandler();
