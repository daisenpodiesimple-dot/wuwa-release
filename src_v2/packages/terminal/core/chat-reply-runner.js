/**
 * @file chat-reply-runner.js
 * @description 飞讯私聊与群聊接续任务处理器（基于 ai-client 与 task-runner 注册表）
 */

import { formatFeixunPhotoTag, formatFeixunLocationTag, parseFeixunPhotoTag, parseFeixunLocationTag } from '../../../shared/contracts/feixun-log-format.js';
import { notify, generateUUID, getPlayerName, getNextMsgId } from './host-env.js';
import { sharedQueue, uiHooks, withStoreLock, isWatchingChat } from './state.js';
import { getFxGlobalConfig, getFeixunLogs, saveFeixunLogs, calcMsgCount, buildMsgCountLine, buildMsgCountLimit } from './storage-config.js';
import { fxBuildEmojiPromptBlock } from './emoji-system.js';
import { getCurrentGameTime, fxResolveAiExtractedTime, getDisplayName, fxParseAiQuotePrefix } from './time-quote.js';
import { extractMentions } from './group-assets-bridge.js';
import { requestAi, stripThinkTags } from './services/ai-client.js';
import { registerTaskHandler } from './services/task-runner.js';
import { buildFeixunChatConfig, buildFeixunUserIdentityBlock, buildFeixunContext, resolveFeixunContextLogs, getAntiMechPrompt } from './ai-generate.js';
import { buildFeixunRelationContext, shouldEnableRelSyncForChar, extractAndStripRelTag, applyFeixunRelationDelta } from './relation-sync.js';
import { enqueueTask } from './task-queue.js';
import { ensureMvuContactTrue } from './proactive-candidates.js';
import { isCharUnavailableToday, markCharUnavailableToday, screenGroupAvailability } from './availability-store.js';
import { applyAiTransferActions, createIncomingTransfer, createIncomingGroupRedPacket } from './payment-engine.js';
import { createIncomingGroupTransfer } from './transfer-engine.js';
import { createIncomingPrivateRedPacket } from './redpacket-engine.js';
import { applyAiRedPacketOpenActions } from './redpacket-helpers.js';
import { extractAiTransferTags, extractAiRedPacketTags } from './redpacket-claim-task.js';
import { isPlayerIdentity } from './mainline-parser.js';
import { readMvuSnapshot } from './services/mvu-bridge.js';
import { formatShellCredits } from '../../../shared/contracts/economy-constants.js';

export const FX_MEDIA_RULE_TEXT =
  '- 【照片（低频可选）】：仅当语境自然需要展示眼前风景、食物、物件、自拍，或对方要求看照片时，可在 <sms></sms> 之外独立成行发送 1 张照片，格式为 <photo>12~40字具体画面描述</photo>（也可带地点：<photo place="拍摄地点">画面描述</photo>）。日常纯文字闲聊禁止为了用功能而硬塞照片，单轮最多发 1 张。\n' +
  '- 【位置（极低频可选）】：仅当对方询问“你在哪”、约定具体碰面地点，或确有必要主动报位置时，可在 <sms></sms> 之外独立成行发送 <location>具体地点名称</location>（如 <location>今州城·攀花饭馆</location>）。普通闲聊禁止乱发位置，单轮最多发 1 条。';

function normalizeParsedSmsItem(rawText, aiVisibleLogs) {
  const parsed = fxParseAiQuotePrefix(rawText, aiVisibleLogs);
  const photo = parseFeixunPhotoTag(parsed.content);
  if (photo) return { content: formatFeixunPhotoTag(photo.desc, photo.place), type: 'photo', photo: { desc: photo.desc, place: photo.place, imageId: '' }, replyTo: parsed.replyTo };
  const loc = parseFeixunLocationTag(parsed.content);
  if (loc) return { content: formatFeixunLocationTag(loc.place), type: 'location', location: { place: loc.place }, replyTo: parsed.replyTo };
  return { content: parsed.content, type: 'text', replyTo: parsed.replyTo };
}

export function parseAiSmsItems(aiResponse, aiVisibleLogs = []) {
  const messagesToPop = [];
  const tagRegex = /<sms>((?:(?!<sms>)[\s\S])*)<\/sms>|<emoji>((?:(?!<emoji>)[\s\S])*)<\/emoji>|<photo(?:\s+place=["']([^"']*)["'])?>((?:(?!<photo)[\s\S])*)<\/photo>|<location>((?:(?!<location>)[\s\S])*)<\/location>/gi;
  let match;
  while ((match = tagRegex.exec(aiResponse)) !== null) {
    if (match[1] !== undefined) {
      const txt = match[1].trim();
      if (txt) messagesToPop.push(normalizeParsedSmsItem(txt, aiVisibleLogs));
    } else if (match[2] !== undefined) {
      const em = match[2].trim();
      if (em) messagesToPop.push({ content: `<emoji>${em}</emoji>`, type: 'text', replyTo: null });
    } else if (match[4] !== undefined) {
      const desc = match[4].replace(/\s+/g, ' ').trim();
      const place = String(match[3] || '').trim();
      if (desc) messagesToPop.push({ content: formatFeixunPhotoTag(desc, place), type: 'photo', photo: { desc, place, imageId: '' }, replyTo: null });
    } else if (match[5] !== undefined) {
      const place = match[5].replace(/\s+/g, ' ').trim();
      if (place) messagesToPop.push({ content: formatFeixunLocationTag(place), type: 'location', location: { place }, replyTo: null });
    }
  }
  if (messagesToPop.length === 0) {
    const fallbackTxt = aiResponse.replace(/<elapsed>(?:(?!<elapsed>)[\s\S])*<\/elapsed>/gi, '').replace(/<time>(?:(?!<time>)[\s\S])*<\/time>/gi, '').replace(/<[^>]+>/g, '').trim() || '...';
    messagesToPop.push(normalizeParsedSmsItem(fallbackTxt, aiVisibleLogs));
  }
  return messagesToPop;
}

function resolveVisibleLogs(charKey, batchIds, promptLogs) {
  const curAll = getFeixunLogs()[charKey] || [];
  if (Array.isArray(promptLogs) && promptLogs.length > 0) {
    const liveByGid = new Map(curAll.filter((m) => m?.globalMsgId).map((m) => [m.globalMsgId, m]));
    return promptLogs.map((m) => (m?.globalMsgId ? liveByGid.get(m.globalMsgId) : m)).filter(Boolean);
  }
  return resolveFeixunContextLogs(curAll, batchIds);
}

const hasRemainingProse = (text) => Boolean(
  String(text || '').replace(/<elapsed>(?:(?!<elapsed>)[\s\S])*<\/elapsed>/gi, '').replace(/<time>(?:(?!<time>)[\s\S])*<\/time>/gi, '').replace(/<[^>]+>/g, '').trim()
);

async function appendAiChatEntries({ task, charKey, senderName, msgGameTime, items, appliedRelDelta = null }) {
  for (let i = 0; i < items.length; i++) {
    if (sharedQueue.activeTaskId !== task.taskId) break;
    const item = items[i];
    await withStoreLock(async () => {
      const allLogs = getFeixunLogs();
      if (!allLogs[charKey]) allLogs[charKey] = [];
      const entry = {
        msgId: getNextMsgId(allLogs[charKey]), globalMsgId: generateUUID(), timestamp: Date.now(), gameTime: msgGameTime,
        isUser: false, senderName, content: item.content, type: item.type || 'text', isInjected: false, injectedFloorId: null,
      };
      if (item.photo) entry.photo = item.photo;
      if (item.location) entry.location = item.location;
      if (item.replyTo) entry.replyTo = item.replyTo;
      if (i === 0 && appliedRelDelta) entry.relDelta = appliedRelDelta;
      allLogs[charKey].push(entry);
      await saveFeixunLogs(allLogs);
    });
    if (i < items.length - 1 && isWatchingChat(charKey)) {
      uiHooks.renderChatMessages(charKey, true);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
}

async function runChatAiRequest({ prompt, taskId, charKey, cotMode, emojiBlockText, enableRel }) {
  return await requestAi({
    taskId,
    buildConfig: () => buildFeixunChatConfig({ prompt, taskId, charKey, cotMode, emojiBlockText, enableRel }),
    maxRetries: 3,
    retryDelayMs: 2000,
    onRetry: ({ attempt, maxRetries, error }) => {
      console.warn(`[终端] 生成失败，准备重试 (${attempt}/${maxRetries})`, error);
      notify('warning', `生成遇到异常，正在重试 (${attempt}/${maxRetries})`);
    },
    onExhausted: () => notify('error', '生成多次失败，已中止本次回复，请检查接口设置'),
  });
}

async function renderBeforeExtraItems(task, charKey, messagesToPop) {
  if (messagesToPop.length > 0 && isWatchingChat(charKey)) {
    uiHooks.renderChatMessages(charKey, true);
    await new Promise((r) => setTimeout(r, 1200));
  }
  return sharedQueue.activeTaskId === task.taskId && !task._cancelled;
}

function resolveGroupTransferTarget(rawTo, groupMembers, currentSpeaker, userName) {
  const token = String(rawTo || '').trim();
  if (!token) return '';
  if (isPlayerIdentity(token, readMvuSnapshot().statData, userName)) return '__USER__';
  const matched = (groupMembers || []).find(
    (m) => m && m !== currentSpeaker && m !== userName && (m === token || getDisplayName(m) === token)
  );
  return matched || '';
}

export async function processPrivateTask(task) {
  const { charKey, userName, gameTime, displayName, charSignature, msgCount, batchIds, paymentHint } = task.payload;
  const paymentBlock = paymentHint ? `\n【转账与红包动态】\n${paymentHint}\n` : '';
  sharedQueue.currentTaskDesc = `${displayName} 正在输入...`;
  uiHooks.updateGlobalBannerUI();
  uiHooks.syncTypingBubbleUI(charKey, true);

  const identityText = buildFeixunUserIdentityBlock(userName);
  const preLogs = getFeixunLogs()[charKey] || [];
  const promptVisibleLogs = resolveFeixunContextLogs(preLogs, batchIds);
  const historyText = buildFeixunContext(charKey, preLogs, batchIds);
  const enableRel = shouldEnableRelSyncForChar(charKey);
  const affinityText = buildFeixunRelationContext(charKey, displayName, userName);
  const relTailHint = enableRel
    ? '\n在 <elapsed> 标签之后，必须附加一行 <rel fav="0" trust="0" intimacy="0"/>（无变动填 0，范围 -5~+1；若为 [自动回复] 则不要输出 <rel>）。'
    : '';

  const prompt = `
现在请按照我的要求立刻开始你的工作 \n========================\n##################################################
# 【独立任务 - 飞讯短信回复】
##################################################
当前游戏时间：${gameTime}。${identityText}
你现在是${displayName}，正在使用飞讯APP回复${userName}。这是一次独立的短信回复任务，禁止描写动作或旁白。
${displayName}的个性签名：${charSignature}
${getAntiMechPrompt()}
${affinityText}${paymentBlock}
【当前飞讯上下文】
${historyText}

【回复要求】
${buildMsgCountLine(displayName)}
2. 一条消息只放在一对 <sms></sms> 里。
3. 表情包只是偶尔的情绪点缀，并非每次回复都要发：仅在有明确情绪点时，从前文 <AVAILABLE_EMOJIS> 列表中选择，格式为：<emoji>[表情: 名称]</emoji>，表情包必须放在 <sms></sms> 之外独立成行发送。严禁自己发明列表中不存在的表情包，但颜文字和emoji不受限制。
- 是否适合发表情包，按 <RULE_Feixun_Interaction_Logic> 的「表情包使用规范」判断。
${FX_MEDIA_RULE_TEXT}
4. 情境规则：
- 如果${userName}明明就在${displayName}的面前却依然选择飞讯交流，你可以适当吐槽该行为。但如果前文进行过吐槽，则禁止第二次吐槽，保持上下文仅吐槽一次。
- 角色不可全知，涉及角色认知部分，要遵守<perspective_limited>内的要求。
- 话题要不要继续，按关系和聊到的程度自己判断：关系尚有距离时用克制的分寸接，关系熟络时放开放松。
- 对话进入暧昧或露骨内容时坦率接住，不回避、不转移话题、不假装害羞推拒。
5. 字数限制：日常消息单条控制在10字左右，可根据当下语境及上下文中对方和其他人的消息长度适当加长，最长不超过50字。
${buildMsgCountLimit(msgCount, 6)}
7. 如果你当前状态无法回复消息（比如死亡、身处异世界或者单纯很忙），仅输出一条 <sms>[自动回复] {自动回复内容}</sms>：前文已有该角色的自动回复时必须原句照抄，没有才自己编写。
8. 【引用回复（可选）】：仅当需要精准回应较早某条可见消息时，可在 <sms> 开头加 [引用:编号]（例如 <sms>[引用:No.005] 原来是这样</sms>），只能引用【近期通讯记录】中看得到的编号；普通顺承回复无需引用。
9. 【主动转账（可选，极低频）】：仅当语境极自然地需要由${displayName}转钱给对方（如还钱、报销、垫付或约定打款）时，才可在正文末尾附加一行 <tx_send amount="整数金额" note="简短说明"/>，平常禁止滥发。
10. 【私聊红包（可选，极低频）】：仅当节日祝福、表达惊喜/心意、发零花钱或逗趣互动时，可在正文末尾附加一行 <rp_send total="1~50000整数" note="祝福语"/>；对方在拆开前看不到金额，平常禁止滥发。若有【待拆私聊红包】，只能输出 <rp_open id="红包编号"/> 拆开或先放着不管，没有退还选项。

【时间流逝】
回复完毕后，请在末尾输出 <elapsed>N</elapsed>（N 为 1~3 的整数，代表流逝分钟数，例如 <elapsed>2</elapsed>，不必自己算日期时间）；发 [自动回复] 或 <fx_skip> 时省略。${relTailHint}

直接输出你的回复。`;

  try {
    const res = await runChatAiRequest({ prompt, taskId: task.taskId, charKey, cotMode: 'auto', emojiBlockText: fxBuildEmojiPromptBlock(charKey), enableRel });
    if (res.cancelled || sharedQueue.activeTaskId !== task.taskId) return;

    let aiResponse = await applyAiTransferActions(charKey, stripThinkTags(res.rawText));
    const rpOpenRes = await applyAiRedPacketOpenActions(charKey, aiResponse);
    const openedRedPackets = rpOpenRes.opened;
    aiResponse = rpOpenRes.cleaned;
    const txParsed = extractAiTransferTags(aiResponse);
    const pendingTransfers = txParsed.items;
    const rpParsed = extractAiRedPacketTags(txParsed.cleaned, 1);
    const pendingRedPackets = rpParsed.items;
    const relExtracted = extractAndStripRelTag(rpParsed.cleaned);
    aiResponse = relExtracted.cleaned;

    const msgGameTime = await fxResolveAiExtractedTime(aiResponse, charKey);
    const aiVisibleLogs = resolveVisibleLogs(charKey, batchIds, promptVisibleLogs);
    const actionOnly = (pendingTransfers.length > 0 || pendingRedPackets.length > 0 || openedRedPackets.length > 0) && !hasRemainingProse(aiResponse);
    const messagesToPop = actionOnly ? [] : parseAiSmsItems(aiResponse, aiVisibleLogs);
    const isAutoReply = messagesToPop.length === 1 && /^\s*\[自动回复\]/.test(String(messagesToPop[0]?.content || ''));
    const relResult = enableRel && !isAutoReply && relExtracted.rawDelta
      ? await applyFeixunRelationDelta(charKey, relExtracted.rawDelta, msgGameTime) : null;

    await appendAiChatEntries({ task, charKey, senderName: displayName, msgGameTime, items: messagesToPop, appliedRelDelta: relResult?.delta || null });
    if ((pendingTransfers.length > 0 || pendingRedPackets.length > 0) && sharedQueue.activeTaskId === task.taskId && !task._cancelled && (await renderBeforeExtraItems(task, charKey, messagesToPop))) {
      for (const tx of pendingTransfers) await createIncomingTransfer(charKey, tx.amt, tx.note).catch(() => null);
      for (const rpSpec of pendingRedPackets) await createIncomingPrivateRedPacket(charKey, { total: rpSpec.total, note: rpSpec.note }).catch(() => null);
    }
    if (relResult?.delta || (relResult?.cappedAxes || []).length > 0) uiHooks.updateChatRelBarUI(charKey, relResult.delta, false, relResult.cappedAxes);
    if (!isAutoReply) ensureMvuContactTrue(charKey).catch(() => {});
    else markCharUnavailableToday(charKey, { autoReplyText: String(messagesToPop[0]?.content || '').trim(), reason: '私聊触发自动回复', source: 'private_autoreply' }).catch(() => {});

    task._producedCount = messagesToPop.length || 1;
    if (typeof task.onCheckpointSettled === 'function' && task.directive?.checkpointId) await task.onCheckpointSettled(task.directive.checkpointId, 'sent');
  } catch (err) {
    console.error('[终端] AI生成回复失败', err);
  }
}

export async function processGroupTask(task) {
  const { charKey, currentSpeaker, gameTime, groupInfo, emojiListText, msgCount, hasSpoken, batchIds, directiveIntent, paymentHint } = task.payload;
  const displaySpeaker = getDisplayName(currentSpeaker);
  const displayMembers = (groupInfo.members || []).map((m) => getDisplayName(m)).join('、');

  sharedQueue.currentTaskDesc = `群聊: ${displaySpeaker} 正在输入...`;
  uiHooks.updateGlobalBannerUI();
  uiHooks.syncTypingBubbleUI(charKey, true);

  const preLogs = getFeixunLogs()[charKey] || [];
  const promptVisibleLogs = resolveFeixunContextLogs(preLogs, batchIds);
  const historyText = buildFeixunContext(charKey, preLogs, batchIds, { speakerKey: currentSpeaker });
  const userName = getPlayerName();
  const identityText = buildFeixunUserIdentityBlock(userName);
  const directiveBlock = directiveIntent ? `\n【本次群聊发言事由】\n${directiveIntent}\n请围绕上述事由在群内自然发起或接续话题，如有需要可 @ 其他群成员或 @${userName}。\n` : '';
  const paymentBlock = paymentHint ? `\n【群内转账动态】\n${paymentHint}\n` : '';

  const prompt = `
现在请按照我的要求立刻开始你的工作 \n========================\n##################################################
# 【独立任务 - 飞讯群聊接续回复】
##################################################
当前游戏时间：${gameTime}。${identityText}
【群聊名称】：${groupInfo.name}
【群成员】：${displayMembers}

你现在的身份是【${displaySpeaker}】，你正在这个飞讯群聊里看大家聊天。这是一次独立的群聊回复任务，禁止描写动作或旁白。
${getAntiMechPrompt()}

【当前群聊上下文】
${historyText}
${directiveBlock}${paymentBlock}
【回复要求】
${buildMsgCountLine('【' + displaySpeaker + '】')}
2. 一条消息只放在一对 <sms></sms> 里。
3. 【关于艾特】：如果你必须要指定某个人回答你的问题或者询问其他人的意见，你可以用 "@名字 " 的格式。
4. 表情包只是偶尔的情绪点缀，并非每次回复都要发：仅在有明确情绪点时，从前文 <AVAILABLE_EMOJIS> 列表中选择，格式为：<emoji>[表情: 名称]</emoji>，表情包必须放在 <sms></sms> 之外独立成行发送。严禁自己发明列表中不存在的表情包，但颜文字和emoji不受限制。
- 是否适合发表情包，按 <RULE_Feixun_Interaction_Logic> 的「表情包使用规范」判断。
${FX_MEDIA_RULE_TEXT}
5. 严禁替其他群成员说话！你只能说你自己（${displaySpeaker}）的话！
6. 字数限制：日常消息单条控制在10字左右，可根据当下语境及上下文中对方和其他人的消息长度适当加长，最长不超过50字。
7. 角色不可全知，涉及角色认知部分，要遵守<perspective_limited>内的要求。
${buildMsgCountLimit(msgCount, 8)}
9. 【状态判定】：如果你当前状态无法回复（比如死亡、身处异世界，或者单纯很忙），只输出 <fx_skip></fx_skip>，不输出任何 <sms> 或其它内容。
10. 【引用回复（可选）】：群聊多线讨论或回溯较早消息时，可在 <sms> 开头加 [引用:编号]（例如 <sms>[引用:No.008] @秧秧 同意你的看法</sms>），引用他人消息时请顺带 @ 该消息的发送人；只能引用【当前群聊上下文】中看得到的编号，普通顺承回复无需引用。
11. 【群聊拼手气红包（可选，极低频）】：仅当群里气氛正好适合发红包庆祝、道歉或发福利时，才可在正文末尾附加一行 <rp_send total="1~50000整数" count="份数(不超过本群总人数)" note="祝福语"/>，平常禁止每轮乱发。若上下文中最近有群红包，请结合领取金额、手气以及是否有群友因无法使用飞讯而留出未领空额自然互动。
12. 【群内定向转账（可选，极低频）】：仅当语境极自然地需要向群内某一位具体成员转钱时，可在正文末尾附加一行 <tx_send to="收款人名字" amount="整数金额" note="简短说明"/>，平常禁止滥发。仅当【待你处理的群内转账】中列出转给你的订单时，才可用 <tx_act id="订单号" action="accept"/> 收下或 action="refund" 退还。

【时间流逝】
回复完毕后，请在末尾输出 <elapsed>N</elapsed>（N 为 1~3 的整数，代表流逝分钟数，例如 <elapsed>2</elapsed>，不必自己算日期时间）；发 <fx_skip> 时省略。

直接输出【${displaySpeaker}】的回复。`;

  try {
    const res = await runChatAiRequest({ prompt, taskId: task.taskId, charKey: currentSpeaker, cotMode: 'skip', emojiBlockText: fxBuildEmojiPromptBlock(charKey, groupInfo?.members), enableRel: false });
    if (res.cancelled || sharedQueue.activeTaskId !== task.taskId) return;

    const rawCleaned = stripThinkTags(res.rawText);
    if (/<fx_skip/i.test(rawCleaned) || /fx_skip>/i.test(rawCleaned)) {
      task._producedCount = 0;
      markCharUnavailableToday(currentSpeaker, { reason: '群聊无法回复', source: 'group_skip' }).catch(() => {});
      if (typeof task.onCheckpointSettled === 'function' && task.directive?.checkpointId) await task.onCheckpointSettled(task.directive.checkpointId, 'skipped');
      else if (!task.directive) notify('warning', `${currentSpeaker} 沉默着，仿佛信号断在了世界的另一端……`);
      return;
    }

    let aiResponse = await applyAiTransferActions(charKey, rawCleaned, { actorKey: currentSpeaker });
    const txParsed = extractAiTransferTags(aiResponse);
    const pendingTransfers = txParsed.items;
    const rpParsed = extractAiRedPacketTags(txParsed.cleaned, (groupInfo?.members || []).length);
    const pendingRedPackets = rpParsed.items;
    aiResponse = rpParsed.cleaned;

    const msgGameTime = await fxResolveAiExtractedTime(aiResponse, charKey);
    const aiVisibleLogs = resolveVisibleLogs(charKey, batchIds, promptVisibleLogs);
    const messagesToPop = (pendingRedPackets.length > 0 || pendingTransfers.length > 0) && !hasRemainingProse(aiResponse)
      ? []
      : parseAiSmsItems(aiResponse, aiVisibleLogs);

    await appendAiChatEntries({ task, charKey, senderName: currentSpeaker, msgGameTime, items: messagesToPop });

    let sentRpCount = 0;
    const transferWakeHints = new Map();
    if ((pendingTransfers.length > 0 || pendingRedPackets.length > 0) && sharedQueue.activeTaskId === task.taskId && !task._cancelled && (await renderBeforeExtraItems(task, charKey, messagesToPop))) {
      for (const tx of pendingTransfers) {
        const targetKey = resolveGroupTransferTarget(tx.to, groupInfo?.members, currentSpeaker, userName);
        if (!targetKey) continue;
        const createdTx = await createIncomingGroupTransfer(charKey, currentSpeaker, targetKey, tx.amt, tx.note).catch(() => null);
        if (createdTx && targetKey !== '__USER__') {
          transferWakeHints.set(
            targetKey,
            `${displaySpeaker}刚才在群里定向向你转账了 ${formatShellCredits(tx.amt)} 贝币${tx.note ? `（备注：${tx.note}）` : ''}（订单 ${createdTx.transfer.txId}，待处理）。`
          );
        }
      }
      for (const rpSpec of pendingRedPackets) {
        if (await createIncomingGroupRedPacket(charKey, currentSpeaker, { ...rpSpec, mode: 'lucky', sourceTaskId: task.taskId }).catch(() => null)) sentRpCount++;
      }
    }

    if (sentRpCount === 0 && sharedQueue.activeTaskId === task.taskId && !task._cancelled) {
      const aiMentions = extractMentions(aiResponse, groupInfo.members);
      messagesToPop.forEach((item) => {
        const qSender = item?.replyTo?.senderName;
        if (qSender && qSender !== currentSpeaker && groupInfo.members.includes(qSender) && !aiMentions.includes(qSender)) aiMentions.push(qSender);
      });
      for (const tKey of transferWakeHints.keys()) {
        if (!aiMentions.includes(tKey)) aiMentions.push(tKey);
      }
      const config = getFxGlobalConfig();
      aiMentions.forEach((m) => {
        if (!hasSpoken.includes(m) && !isCharUnavailableToday(m)) {
          hasSpoken.push(m);
          const txHint = transferWakeHints.get(m);
          enqueueTask({
            type: 'group', charKey,
            payload: {
              charKey, currentSpeaker: m, gameTime: getCurrentGameTime(), groupInfo, emojiListText,
              msgCount: calcMsgCount(config, true), hasSpoken,
              ...(txHint ? { paymentHint: txHint } : {}),
            },
          });
        }
      });
    }
    task._producedCount = messagesToPop.length || 1;
    if (typeof task.onCheckpointSettled === 'function' && task.directive?.checkpointId) await task.onCheckpointSettled(task.directive.checkpointId, 'sent');
    const hasMoreGroup = (sharedQueue.generationQueue || []).some((t) => t && t.type === 'group' && t.charKey === charKey && t.taskId !== task.taskId);
    if (sentRpCount === 0 && !task._cancelled && sharedQueue.activeTaskId === task.taskId && !hasMoreGroup) screenGroupAvailability(charKey).catch(() => {});
  } catch (err) {
    console.error(`[终端] 群聊 ${currentSpeaker} 生成失败`, err);
  }
}

export function registerChatReplyTaskHandlers() {
  registerTaskHandler('private', {
    isChatTask: true, groupInterruptible: false, priorityHead: true,
    getLabel: (task) => `${task.payload?.displayName || getDisplayName(task.charKey)} 正在输入...`,
    run: (task) => processPrivateTask(task),
  });
  registerTaskHandler('group', {
    isChatTask: true, groupInterruptible: true,
    getLabel: (task) => `群聊: ${getDisplayName(task.payload?.currentSpeaker)} 正在输入...`,
    run: (task) => processGroupTask(task),
  });
}

registerChatReplyTaskHandlers();
