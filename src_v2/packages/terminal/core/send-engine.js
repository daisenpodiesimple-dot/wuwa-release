/**
 * @file send-engine.js
 * @description 飞讯消息发送拦截层（普通发送、换行批量发送、临时静音发送与群聊骰子触发）
 */

import { FEIXUN_DB } from '../data/feixun-db.js';
import {
  generateUUID,
  getPlayerName,
  getNextMsgId,
  notify,
} from './host-env.js';
import { sharedQueue, uiHooks } from './state.js';
import {
  getFeixunLogs,
  fxAppendLogsOptimistic,
  sanitizeGroup,
  getFxGlobalConfig,
  calcMsgCount,
} from './storage-config.js';
import { fxNormalizeEmojiName } from './image-cache.js';
import {
  getCurrentGameTime,
  getDisplayName,
  fxResolveSignature,
} from './time-quote.js';
import { extractMentions } from './group-assets-bridge.js';
import { enqueueTask } from './task-queue.js';
import { ensureMvuContactTrue } from './proactive-candidates.js';
import { isCharUnavailableToday, emitLocalAutoReply } from './availability-store.js';

function getEmojiListText() {
  return Object.keys(FEIXUN_DB.emojis)
    .map((k) => `[表情: ${fxNormalizeEmojiName(k)}]`)
    .join('、');
}

export function fxGetQuietPending(charKey) {
  if (!charKey) return [];
  const list = sharedQueue.quietPending?.[charKey];
  if (!Array.isArray(list) || list.length === 0) return [];
  const existingIds = new Set(
    (getFeixunLogs()[charKey] || []).map((m) => m.globalMsgId).filter(Boolean)
  );
  const alive = list.filter((item) => item && item.globalMsgId && existingIds.has(item.globalMsgId));
  sharedQueue.quietPending[charKey] = alive;
  return alive;
}

export function fxConsumeQuietPending(charKey) {
  const alive = fxGetQuietPending(charKey);
  if (charKey && sharedQueue.quietPending) sharedQueue.quietPending[charKey] = [];
  return alive;
}

export function fxPurgeQuietPending(charKey, removedGlobalIds) {
  if (!charKey || !removedGlobalIds || removedGlobalIds.size === 0) return;
  const list = sharedQueue.quietPending?.[charKey];
  if (!Array.isArray(list) || list.length === 0) return;
  sharedQueue.quietPending[charKey] = list.filter(
    (item) => item && item.globalMsgId && !removedGlobalIds.has(item.globalMsgId)
  );
}

function buildUserLogEntry(part, curLogs, userName, gameTime) {
  if (part && typeof part === 'object') {
    const content = String(part.content || '').trim();
    if (!content) return null;
    const entry = {
      msgId: getNextMsgId(curLogs),
      globalMsgId: generateUUID(),
      timestamp: Date.now(),
      gameTime,
      isUser: true,
      senderName: userName,
      content,
      type: part.type || 'text',
      isInjected: false,
      injectedFloorId: null,
    };
    if (part.photo) entry.photo = { ...part.photo };
    if (part.location) entry.location = { ...part.location };
    if (part.replyTo && part.replyTo.msgId) entry.replyTo = { ...part.replyTo };
    return entry;
  }
  const content = String(part || '').trim();
  if (!content) return null;
  return {
    msgId: getNextMsgId(curLogs),
    globalMsgId: generateUUID(),
    timestamp: Date.now(),
    gameTime,
    isUser: true,
    senderName: userName,
    content,
    type: 'text',
    isInjected: false,
    injectedFloorId: null,
  };
}

export function handleQuietSendMessage(chatKey, parts, replyTo = null) {
  if (!chatKey || !Array.isArray(parts) || parts.length === 0) return;
  const userName = getPlayerName();
  const gameTime = getCurrentGameTime();
  const curLogs = (getFeixunLogs()[chatKey] || []).slice();
  const entries = [];
  const quietRecords = [];
  for (let pi = 0; pi < parts.length; pi++) {
    const entry = buildUserLogEntry(parts[pi], curLogs, userName, gameTime);
    if (!entry) continue;
    if (entries.length === 0 && !entry.replyTo && replyTo) entry.replyTo = replyTo;
    curLogs.push(entry);
    entries.push(entry);
    quietRecords.push({ globalMsgId: entry.globalMsgId, content: entry.content });
  }
  if (entries.length === 0) return;
  if (!Array.isArray(sharedQueue.quietPending[chatKey])) sharedQueue.quietPending[chatKey] = [];
  sharedQueue.quietPending[chatKey].push(...quietRecords);
  fxAppendLogsOptimistic(chatKey, entries);
  uiHooks.renderChatMessages(chatKey, true, entries.length);
  if (!chatKey.startsWith('group_')) ensureMvuContactTrue(chatKey).catch(() => {});
}

function buildGroupReplyQueue(combinedText, group, config, isDice = false) {
  const userName = getPlayerName();
  const allMembers = (group?.members || []).filter((m) => m !== userName && !isCharUnavailableToday(m));
  const actualMax = Math.min(config.group_responder_max, allMembers.length);
  if (actualMax <= 0) return [];
  const randomCount = Math.floor(Math.random() * actualMax) + 1;
  if (isDice) {
    return [...allMembers].sort(() => Math.random() - 0.5).slice(0, randomCount);
  }
  let replyQueue = extractMentions(combinedText, allMembers);
  const neededExtra = randomCount - replyQueue.length;
  if (neededExtra > 0) {
    const remaining = allMembers.filter((m) => !replyQueue.includes(m));
    replyQueue = replyQueue.concat(
      [...remaining].sort(() => Math.random() - 0.5).slice(0, neededExtra)
    );
  }
  return replyQueue;
}

function dispatchGroupTasks(groupId, group, replyQueue, gameTime, config, batchIds) {
  if (!Array.isArray(replyQueue) || replyQueue.length === 0) {
    if ((group?.members || []).some((m) => m && m !== getPlayerName())) {
      notify('info', '群内成员当前均无法接收飞讯');
    }
    return;
  }
  const hasSpoken = [getPlayerName()];
  const emojiListText = getEmojiListText();
  replyQueue.forEach((speaker) => {
    hasSpoken.push(speaker);
    enqueueTask({
      type: 'group',
      charKey: groupId,
      payload: {
        charKey: groupId,
        currentSpeaker: speaker,
        gameTime,
        groupInfo: group,
        emojiListText,
        msgCount: calcMsgCount(config, true),
        hasSpoken,
        batchIds,
      },
    });
  });
}

export async function handleTriggerQuietReplies(chatKey) {
  const quietItems = fxConsumeQuietPending(chatKey);
  if (quietItems.length === 0) return;
  const batchIds = quietItems.map((item) => item.globalMsgId);
  const combinedText = quietItems.map((item) => item.content).join('\n');
  const gameTime = getCurrentGameTime();
  const config = getFxGlobalConfig();

  if (chatKey.startsWith('group_')) {
    const group = await sanitizeGroup(chatKey);
    const replyQueue = buildGroupReplyQueue(combinedText, group, config, false);
    dispatchGroupTasks(chatKey, group, replyQueue, gameTime, config, batchIds);
  } else {
    if (isCharUnavailableToday(chatKey)) {
      await emitLocalAutoReply(chatKey);
      return;
    }
    enqueueTask({
      type: 'private',
      charKey: chatKey,
      payload: {
        charKey: chatKey,
        userName: getPlayerName(),
        gameTime,
        displayName: getDisplayName(chatKey),
        charSignature: fxResolveSignature(chatKey) || '无',
        msgCount: calcMsgCount(config, false),
        emojiListText: getEmojiListText(),
        batchIds,
      },
    });
  }
}

export async function handlePrivateMessage(charKey, text, replyTo = null) {
  const userName = getPlayerName();
  const gameTime = getCurrentGameTime();
  const quietBatchIds = fxConsumeQuietPending(charKey).map((item) => item.globalMsgId);
  const curLogs = getFeixunLogs()[charKey] || [];
  const entry = {
    msgId: getNextMsgId(curLogs),
    globalMsgId: generateUUID(),
    timestamp: Date.now(),
    gameTime,
    isUser: true,
    senderName: userName,
    content: text.trim(),
    type: 'text',
    isInjected: false,
    injectedFloorId: null,
  };
  if (replyTo) entry.replyTo = replyTo;
  fxAppendLogsOptimistic(charKey, [entry]);
  uiHooks.renderChatMessages(charKey, true);
  if (isCharUnavailableToday(charKey)) {
    await emitLocalAutoReply(charKey);
    return;
  }
  ensureMvuContactTrue(charKey).catch(() => {});

  const config = getFxGlobalConfig();
  enqueueTask({
    type: 'private',
    charKey,
    payload: {
      charKey,
      userName,
      gameTime,
      displayName: getDisplayName(charKey),
      charSignature: fxResolveSignature(charKey) || '无',
      msgCount: calcMsgCount(config, false),
      emojiListText: getEmojiListText(),
      batchIds: [...quietBatchIds, entry.globalMsgId],
    },
  });
}

export async function handleGroupSendMessage(groupId, text, isDice = false, replyTo = null) {
  const group = await sanitizeGroup(groupId);
  const userName = getPlayerName();
  const gameTime = getCurrentGameTime();
  const config = getFxGlobalConfig();
  const quietItems = !isDice ? fxConsumeQuietPending(groupId) : [];
  const quietBatchIds = quietItems.map((item) => item.globalMsgId);
  const quietText = quietItems.map((item) => item.content).join('\n');

  const curLogs = getFeixunLogs()[groupId] || [];
  const entry = !isDice
    ? {
        msgId: getNextMsgId(curLogs),
        globalMsgId: generateUUID(),
        timestamp: Date.now(),
        gameTime,
        isUser: true,
        senderName: userName,
        content: text.trim(),
        type: 'text',
        isInjected: false,
        injectedFloorId: null,
      }
    : {
        msgId: getNextMsgId(curLogs),
        globalMsgId: generateUUID(),
        timestamp: Date.now(),
        gameTime,
        isUser: false,
        senderName: '系统',
        content: `${userName} 戳了戳群成员`,
        type: 'poke',
        isInjected: false,
        injectedFloorId: null,
      };
  if (!isDice && replyTo) entry.replyTo = replyTo;
  fxAppendLogsOptimistic(groupId, [entry]);
  uiHooks.renderChatMessages(groupId, true);

  const mentionSource = quietText ? `${quietText}\n${text}` : text;
  const replyQueue = buildGroupReplyQueue(mentionSource, group, config, isDice);
  const mergedBatchIds = entry.globalMsgId ? [...quietBatchIds, entry.globalMsgId] : quietBatchIds;
  dispatchGroupTasks(groupId, group, replyQueue, gameTime, config, mergedBatchIds);
}

export async function handleSendMessage(chatKey, text, replyTo = null) {
  if (!text.trim()) return;
  if (chatKey.startsWith('group_')) await handleGroupSendMessage(chatKey, text, false, replyTo);
  else await handlePrivateMessage(chatKey, text, replyTo);
}

export async function handleSendMessageBatch(chatKey, parts, replyTo = null) {
  const quietItems = fxConsumeQuietPending(chatKey);
  const quietBatchIds = quietItems.map((item) => item.globalMsgId);
  const quietText = quietItems.map((item) => item.content).join('\n');
  const userName = getPlayerName();
  const gameTime = getCurrentGameTime();
  const config = getFxGlobalConfig();

  const curLogs = (getFeixunLogs()[chatKey] || []).slice();
  const entries = [];
  const batchIds = [...quietBatchIds];
  const partTexts = [];
  for (let pi = 0; pi < parts.length; pi++) {
    const entry = buildUserLogEntry(parts[pi], curLogs, userName, gameTime);
    if (!entry) continue;
    if (entries.length === 0 && !entry.replyTo && replyTo) entry.replyTo = replyTo;
    curLogs.push(entry);
    entries.push(entry);
    batchIds.push(entry.globalMsgId);
    partTexts.push(entry.content);
  }
  if (entries.length === 0) return;
  fxAppendLogsOptimistic(chatKey, entries);
  uiHooks.renderChatMessages(chatKey, true, entries.length);
  if (!chatKey.startsWith('group_')) {
    if (isCharUnavailableToday(chatKey)) {
      await emitLocalAutoReply(chatKey);
      return;
    }
    ensureMvuContactTrue(chatKey).catch(() => {});
  }

  if (chatKey.startsWith('group_')) {
    const group = await sanitizeGroup(chatKey);
    const joinedParts = partTexts.join('\n');
    const combinedText = quietText ? `${quietText}\n${joinedParts}` : joinedParts;
    const replyQueue = buildGroupReplyQueue(combinedText, group, config, false);
    dispatchGroupTasks(chatKey, group, replyQueue, gameTime, config, batchIds);
  } else {
    if (isCharUnavailableToday(chatKey)) {
      await emitLocalAutoReply(chatKey);
      return;
    }
    enqueueTask({
      type: 'private',
      charKey: chatKey,
      payload: {
        charKey: chatKey,
        userName,
        gameTime,
        displayName: getDisplayName(chatKey),
        charSignature: fxResolveSignature(chatKey) || '无',
        msgCount: calcMsgCount(config, false),
        emojiListText: getEmojiListText(),
        batchIds,
      },
    });
  }
}
