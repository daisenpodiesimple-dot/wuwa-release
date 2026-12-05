/**
 * @file proactive-engine.js
 * @description 飞讯主动消息楼层触发器、手动触发器与任务执行处理器
 */

import { FEIXUN_DB } from '../data/feixun-db.js';
import {
  notify,
  generateUUID,
  getPlayerName,
  getNextMsgId,
  apiGetChatMessages,
  apiGetLastMessageId,
} from './host-env.js';
import {
  sharedQueue,
  uiState,
  uiHooks,
  withStoreLock,
  isWatchingChat,
} from './state.js';
import {
  getFxGlobalConfig,
  getFeixunLogs,
  saveFeixunLogs,
  calcMsgCount,
  buildMsgCountLine,
  buildMsgCountLimit,
} from './storage-config.js';
import { fxNormalizeEmojiName } from './image-cache.js';
import { fxBuildEmojiPromptBlock } from './emoji-system.js';
import {
  getCurrentGameTime,
  getDisplayName,
  fxResolveSignature,
} from './time-quote.js';
import {
  stripThinkTags,
  buildFeixunUserIdentityBlock,
  safeGenerate,
  buildFeixunContext,
  getAntiMechPrompt,
} from './ai-generate.js';
import { isCharPresentInMvu, markCharUnavailableToday } from './availability-store.js';
import {
  getProactiveConfig,
  saveProactiveConfig,
  getFemaleCharMap,
  isFeixunCharValid,
  getCharGender,
  matchesGenderFilter,
  getCharAffinity,
  buildProactiveCandidates,
  pickProactiveChar,
  ensureMvuContactTrue,
  isInProactiveQuietHours,
} from './proactive-candidates.js';
import { enqueueTask } from './task-queue.js';
import { parseAiSmsItems, FX_MEDIA_RULE_TEXT } from './task-runners.js';
import { appendProactiveErrorEntry, serializeProactiveDirective } from './proactive-reroll.js';
import {
  buildFeixunRelationContext,
  shouldEnableRelSyncForChar,
  extractAndStripRelTag,
  applyFeixunRelationDelta,
} from './relation-sync.js';

export {
  getProactiveConfig,
  saveProactiveConfig,
  getFemaleCharMap,
  isFeixunCharValid,
  getCharGender,
  matchesGenderFilter,
  getCharAffinity,
  buildProactiveCandidates,
  pickProactiveChar,
  isInProactiveQuietHours,
};

export async function checkProactiveTrigger() {
  const config = getProactiveConfig();
  if (!config.enabled) return;

  const latestId = apiGetLastMessageId();
  if (latestId < 0) return;

  const latestMsg = apiGetChatMessages(latestId, {
    role: 'all',
    hide_state: 'all',
    include_swipes: false,
  })?.[0];
  if (!latestMsg || latestMsg.role !== 'assistant') return;
  if (latestId - config.last_floor < config.floor_gap) return;
  if (isInProactiveQuietHours(config, getCurrentGameTime())) {
    if (config.last_result !== 'miss_quiet') {
      await saveProactiveConfig({ ...config, last_result: 'miss_quiet', last_result_name: '' });
    }
    return;
  }

  const cfgAfterFloor = { ...config, last_floor: latestId };
  if (Math.random() * 100 >= cfgAfterFloor.probability) {
    await saveProactiveConfig({ ...cfgAfterFloor, last_result: 'miss_prob', last_result_name: '' });
    return;
  }

  const candidates = buildProactiveCandidates(config);
  if (candidates.length === 0) {
    await saveProactiveConfig({ ...config, last_result: 'miss_nocand', last_result_name: '' });
    return;
  }

  const target = pickProactiveChar(candidates, config);
  if (!target) return;

  if (getFxGlobalConfig().proactive_notify) {
    notify('info', `【${getDisplayName(target)}】主动给你发来了一条飞讯`, { timeOut: 8000 });
  }

  const newConfig = {
    ...cfgAfterFloor,
    recent_names: (config.recent_names || []).concat(target).slice(-10),
    last_result: 'hit',
    last_result_name: target,
  };
  await saveProactiveConfig(newConfig);

  const cfgGlobal = getFxGlobalConfig();
  enqueueTask({
    type: 'proactive',
    charKey: target,
    _prevLastFloor: config.last_floor,
    payload: {
      charKey: target,
      userName: getPlayerName(),
      gameTime: getCurrentGameTime(),
      displayName: getDisplayName(target),
      charSignature: fxResolveSignature(target) || '无',
      msgCount: calcMsgCount(cfgGlobal, false),
      emojiListText: Object.keys(FEIXUN_DB.emojis)
        .map((k) => `[表情: ${fxNormalizeEmojiName(k)}]`)
        .join('、'),
    },
  });
}

export async function triggerProactiveOnce() {
  const config = getProactiveConfig();
  if (!config.enabled) {
    notify('warning', '主动消息未启用，请先在设置里开启');
    return;
  }
  const candidates = buildProactiveCandidates(config);
  if (candidates.length === 0) {
    notify(
      'warning',
      uiState.proactiveSkippedByAffinity > 0
        ? `没有符合条件的角色可主动发消息：${uiState.proactiveSkippedByAffinity} 名角色因好感度未达门槛被跳过，其余需已登场、已添加联系方式且已退场，并符合性别筛选（白名单不受联系方式与好感限制）`
        : '没有符合条件的角色可主动发消息（需已登场、已添加联系方式、已退场且符合好感门槛与性别筛选，或白名单内符合性别且不在场）'
    );
    return;
  }
  const target = pickProactiveChar(candidates, config);
  if (!target) {
    notify('warning', '未能选出角色，请重试');
    return;
  }

  const latestId = apiGetLastMessageId();
  await saveProactiveConfig({
    ...config,
    last_floor: latestId >= 0 ? latestId : config.last_floor,
    recent_names: (config.recent_names || []).concat(target).slice(-10),
    last_result: 'hit',
    last_result_name: target,
  });
  notify('info', `【${getDisplayName(target)}】被手动触发，正在主动发消息...`);

  const cfgGlobal = getFxGlobalConfig();
  enqueueTask({
    type: 'proactive',
    charKey: target,
    _prevLastFloor: config.last_floor,
    _manualReport: true,
    payload: {
      charKey: target,
      userName: getPlayerName(),
      gameTime: getCurrentGameTime(),
      displayName: getDisplayName(target),
      charSignature: fxResolveSignature(target) || '无',
      msgCount: calcMsgCount(cfgGlobal, false),
      emojiListText: Object.keys(FEIXUN_DB.emojis)
        .map((k) => `[表情: ${fxNormalizeEmojiName(k)}]`)
        .join('、'),
    },
  });
}

export async function processProactiveTask(task) {
  const { charKey, userName, gameTime, displayName, charSignature, msgCount } = task.payload;
  const directive = task.directive || null;
  sharedQueue.currentTaskDesc = `${displayName} 正在输入...`;
  uiHooks.updateGlobalBannerUI();
  if (uiState.currentChatChar === charKey) uiHooks.renderChatMessages(charKey, true);

  const identityText = buildFeixunUserIdentityBlock(userName);
  const historyText = buildFeixunContext(charKey, getFeixunLogs()[charKey] || []);
  const femaleMap = getFemaleCharMap();
  const isPresent = Boolean(femaleMap[charKey]?.['是否在场'] === true);
  const enableRel = shouldEnableRelSyncForChar(charKey);
  const affinityText = buildFeixunRelationContext(charKey, displayName, userName);
  const relTailHint = enableRel
    ? '若正常发出消息，请在所有 <sms> 之后附加一行 <rel fav="0" trust="0" intimacy="0"/>（无变动填 0，范围 -5~+1）；若输出 <fx_skip> 则不要输出 <rel>。'
    : '';

  const motiveLines = directive
    ? directive.sourceType === 'timer' || directive.sourceType === 'appointment'
      ? [
          '【发消息的事由（约定时间已到）】',
          `此前约定的时间（${directive.dueTimeStr || gameTime}）已到达。`,
          `你此刻联系${userName}的具体事由：${directive.intent || '按先前约定联系对方'}`,
          '请围绕该约定自然发信（若对方未赴约或迟到，可结合性格自然催促或询问），不要生硬复读提示词。',
        ]
      : [
          '【发消息的事由（当前剧情触发）】',
          `根据刚刚推进的正文剧情，你此刻主动给${userName}发飞讯的具体缘由：${directive.intent || '顺承刚刚发生的剧情联系对方'}`,
          '请贴合你的性格与口吻自然发信，不要生硬复读指令文字。',
        ]
    : [
        '【发消息的动机】',
        `${userName}没有先联系你。请从以下情形中自然地选一种，作为你主动发消息的由头（不必声明选了哪种，自然体现即可）：`,
        '- 分享日常：刚看到/经历了某件事，顺手说一句；',
        `- 想约点事：想找${userName}一起做点什么，或问个事；`,
        '- 单纯唠嗑：就是想找人说说话、闲扯几句；',
        `- 念叨一句：突然想起${userName}，发一句没头没尾的话。`,
      ];

  const presenceGuardLine =
    directive && isPresent && !directive.manualTrigger
      ? `- 注意：状态显示你此刻正与${userName}在同一现场。若该事项已在当面交流中解决或无需私下发飞讯，请只输出 <fx_skip></fx_skip>；仅当确有不便当众开口、私下发消息的合理情境时才输出 <sms>。`
      : '';

  const prompt = [
    '现在请按照我的要求立刻开始你的工作',
    '========================',
    '##################################################',
    `# 【独立任务 - ${directive ? '飞讯剧情联动消息' : '飞讯主动消息'}】`,
    '##################################################',
    `当前游戏时间：${gameTime}。${identityText}`,
    `你现在是【${displayName}】，正在使用飞讯APP。`,
    `${userName} 此刻并没有给你发消息，是你主动给${userName}发几条消息。`,
    `${displayName}的个性签名：${charSignature}`,
    getAntiMechPrompt(),
    affinityText,
    '',
    '【当前飞讯上下文】',
    historyText,
    '',
    ...motiveLines,
    '',
    '【回复要求】',
    buildMsgCountLine(`【${displayName}】`),
    '2. 一条消息只放在一对 <sms></sms> 里。',
    '3. 表情包只是偶尔的情绪点缀，并非每次回复都要发：仅在有明确情绪点时，从前文 <AVAILABLE_EMOJIS> 列表中选择，格式为：<emoji>[表情: 名称]</emoji>，表情包必须放在 <sms></sms> 之外独立成行发送。严禁自己发明列表中不存在的表情包，但颜文字和emoji不受限制。',
    '- 是否适合发表情包，按 <RULE_Feixun_Interaction_Logic> 的「表情包使用规范」判断。',
    FX_MEDIA_RULE_TEXT,
    '4. 日常消息单条控制在10字左右，可根据当下语境与上下文消息长度适当加长，最长不超过50字，像真人随手发的消息。',
    '5. 角色不可全知，涉及角色认知部分，要遵守<perspective_limited>内的要求。',
    buildMsgCountLimit(msgCount, 6),
    '',
    '【状态判定 - 必须最先判断】',
    `在生成消息前，先判断【${displayName}】当前是否具备发消息的条件：`,
    '- 若该角色已死亡、身处异世界、被囚禁、失去终端或客观上无法通讯，则只输出 <fx_skip></fx_skip>，不输出任何 <sms> 或其它内容。',
    ...(presenceGuardLine ? [presenceGuardLine] : []),
    '- 只有能正常通讯时，才输出 <sms> 消息。',
    ...(relTailHint ? [relTailHint] : []),
    '',
    '直接输出回复。',
  ].join('\n');

  try {
    if (sharedQueue.activeTaskId !== task.taskId) return;
    const emojiBlock = fxBuildEmojiPromptBlock(charKey);
    let aiResponse = await safeGenerate(prompt, displayName, task.taskId, charKey, 'skip', emojiBlock, enableRel);
    if (sharedQueue.activeTaskId !== task.taskId) return;
    aiResponse = stripThinkTags(aiResponse);
    const relExtracted = extractAndStripRelTag(aiResponse);
    aiResponse = relExtracted.cleaned;

    if (/<fx_skip/i.test(aiResponse) || /fx_skip>/i.test(aiResponse)) {
      task._producedCount = 0;
      if (!isCharPresentInMvu(charKey)) {
        markCharUnavailableToday(charKey, {
          reason: '主动消息触发跳过',
          source: 'proactive_skip',
        }).catch(() => {});
      }
      if (directive) {
        if (directive.manualTrigger) {
          notify('info', `【${displayName}】当前在场或不便通讯，本次未发出消息`);
        }
        if (typeof task.onCheckpointSettled === 'function' && directive.checkpointId) {
          await task.onCheckpointSettled(directive.checkpointId, 'skipped');
        }
        return;
      }
      notify(
        'warning',
        task._manualReport
          ? `${displayName} 沉默着，仿佛信号断在了世界的另一端……`
          : `【${displayName}】沉默着，仿佛信号断在了世界的另一端……（本次主动消息未发出）`,
        task._manualReport ? undefined : { timeOut: 8000 }
      );
      try {
        const rc = getProactiveConfig();
        rc.last_result = 'miss_skip';
        rc.last_result_name = charKey;
        if (typeof task._prevLastFloor === 'number') rc.last_floor = task._prevLastFloor;
        await saveProactiveConfig(rc);
      } catch {
        // ignore
      }
      return;
    }

    const messagesToPop = parseAiSmsItems(aiResponse, []).filter(
      (it) => it && it.content && it.content !== '...'
    );
    if (messagesToPop.length === 0) {
      await appendProactiveErrorEntry(charKey, displayName, '生成结果为空，未能解析出有效消息', directive);
      task._producedCount = 1;
      if (sharedQueue.activeTaskId === task.taskId) {
        notify(
          'error',
          task._manualReport
            ? `【${displayName}】主动消息解析失败：生成结果里没有可提取的消息，可在聊天窗口点击重试`
            : `【${displayName}】消息生成结果为空，可在聊天窗口点击重试`,
          task._manualReport ? undefined : { timeOut: 8000 }
        );
      }
      return;
    }

    const msgTimeNow = getCurrentGameTime();
    const relResult =
      enableRel && relExtracted.rawDelta
        ? await applyFeixunRelationDelta(charKey, relExtracted.rawDelta, msgTimeNow)
        : null;
    const appliedRelDelta = relResult?.delta || null;
    const cappedAxes = relResult?.cappedAxes || [];

    for (let i = 0; i < messagesToPop.length; i++) {
      if (sharedQueue.activeTaskId !== task.taskId) break;
      const item = messagesToPop[i];
      await withStoreLock(async () => {
        const allLogs = getFeixunLogs();
        if (!allLogs[charKey]) allLogs[charKey] = [];
        const entry = {
          msgId: getNextMsgId(allLogs[charKey]),
          globalMsgId: generateUUID(),
          timestamp: Date.now(),
          gameTime: msgTimeNow,
          isUser: false,
          senderName: displayName,
          content: item.content,
          type: item.type || 'text',
          isInjected: false,
          injectedFloorId: null,
          isProactive: true,
          source: directive ? `main_${directive.sourceType}` : 'proactive',
        };
        if (item.photo) entry.photo = item.photo;
        if (item.location) entry.location = item.location;
        if (i === 0 && appliedRelDelta) entry.relDelta = appliedRelDelta;
        if (i === 0 && directive) entry.proactiveDirective = serializeProactiveDirective(directive, charKey);
        allLogs[charKey].push(entry);
        await saveFeixunLogs(allLogs);
      });
      if (i < messagesToPop.length - 1 && isWatchingChat(charKey)) {
        uiHooks.renderChatMessages(charKey, true);
        await new Promise((r) => setTimeout(r, 2000));
      }
    }
    if (appliedRelDelta || cappedAxes.length > 0) {
      uiHooks.updateChatRelBarUI(charKey, appliedRelDelta, false, cappedAxes);
    }
    ensureMvuContactTrue(charKey).catch(() => {});
    task._producedCount = messagesToPop.length || 1;
    if (directive && typeof task.onCheckpointSettled === 'function' && directive.checkpointId) {
      await task.onCheckpointSettled(directive.checkpointId, 'sent');
    }
    if (task._manualReport || directive?.manualTrigger) {
      notify('success', `【${displayName}】飞讯消息已送达`);
    } else if (getFxGlobalConfig().proactive_notify && uiState.currentChatChar !== charKey) {
      notify('info', `【${displayName}】发来了新的飞讯（${messagesToPop.length}条）`, {
        timeOut: 6000,
      });
    }
  } catch (err) {
    console.error('[终端] 主动/联动消息生成失败', err);
    try {
      await appendProactiveErrorEntry(charKey, displayName, err?.message || String(err), directive);
      task._producedCount = 1;
    } catch {
      task._producedCount = 0;
    }
    notify(
      'error',
      `【${displayName}】消息${task._manualReport ? '生成' : '发送'}失败：${err.message || err}`,
      task._manualReport ? undefined : { timeOut: 8000 }
    );
  }
}
