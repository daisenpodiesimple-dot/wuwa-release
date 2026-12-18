/**
 * @file redpacket-helpers.js
 * @description 红包校验、日志落盘与回滚辅助、私聊盲拆 AI 指令执行及群聊过期抢领时间线推进
 */

import { formatFeixunRedPacketTag } from '../../../shared/contracts/feixun-log-format.js';
import { formatShellCredits, MAX_REDPACKET_AMOUNT } from '../../../shared/contracts/economy-constants.js';
import { generateUUID, getNextMsgId, getPlayerName } from './host-env.js';
import { uiHooks, uiState, withStoreLock } from './state.js';
import { calcMsgCount, getFeixunGroups, getFeixunLogs, getFxGlobalConfig, getUnreadCounts, saveFeixunLogs, saveUnreadCounts } from './storage-config.js';
import { createPrefixedId } from './services/text-id-kit.js';
import { fxResolveSignature, getCurrentGameTime, getDisplayName } from './time-quote.js';
import { enqueueTask } from './task-queue.js';
import { applyWalletTransaction } from './economy-wallet.js';
import { appendPaymentSystemNotice, getEmojiListText } from './transfer-helpers.js';
import { isRedPacketReadyForReaction } from './redpacket-reaction.js';

export function validatePlayerRedPacketInput(chatKey, { total, count, note = '' }) {
  const isGroup = Boolean(chatKey && String(chatKey).startsWith('group_'));
  const tot = Math.round(Number(total) || 0);
  const cnt = isGroup ? Math.round(Number(count) || 1) : 1;
  if (!chatKey || tot <= 0 || cnt <= 0) {
    return { ok: false, reason: '请填写合法的红包金额与个数' };
  }
  if (tot > MAX_REDPACKET_AMOUNT) {
    return { ok: false, reason: `单次红包金额最高为 ${formatShellCredits(MAX_REDPACKET_AMOUNT)} 贝币` };
  }
  const cleanNote = String(note || '恭喜发财，大吉大利').trim();
  if (!isGroup) {
    return { ok: true, isGroup: false, tot, cnt: 1, group: null, cleanNote };
  }
  if (tot < cnt) {
    return { ok: false, reason: '请填写合法的红包金额与个数' };
  }
  const group = getFeixunGroups()?.[chatKey];
  if (!group) return { ok: false, reason: '未找到该群聊' };
  const maxCnt = Math.max(1, (group.members || []).length);
  if (cnt > maxCnt) return { ok: false, reason: `红包个数不能超过本群人数 (${maxCnt})` };
  return { ok: true, isGroup: true, tot, cnt, group, cleanNote };
}

export function buildPrivateRedPacketObject({
  rpId, senderKey, senderName, recipientKey, fromUser, total, note, mvuLedgerLines = null,
}) {
  const rp = {
    rpId, scope: 'private', senderKey, senderName, recipientKey, fromUser,
    total, count: 1, mode: 'normal', note, status: 'open',
    blindRevealed: false, claimReactionTriggered: false,
    slots: [total], claims: [], pendingSchedule: [], screenPending: false, screenFailed: false, reacted: false,
  };
  if (Array.isArray(mvuLedgerLines)) rp.mvuLedgerLines = mvuLedgerLines;
  return rp;
}

export async function createIncomingPrivateRedPacket(charKey, { total, note = '' } = {}) {
  const tot = Math.min(MAX_REDPACKET_AMOUNT, Math.round(Number(total) || 0));
  if (!charKey || String(charKey).startsWith('group_') || tot <= 0) return null;
  const cleanNote = String(note || '恭喜发财，大吉大利').trim();
  const rpId = createPrefixedId('rp_in');
  const displayName = getDisplayName(charKey);
  const rpObj = buildPrivateRedPacketObject({
    rpId, senderKey: charKey, senderName: displayName, recipientKey: '__USER__',
    fromUser: false, total: tot, note: cleanNote,
  });
  await appendRedPacketLogEntry({ chatKey: charKey, gameTime: getCurrentGameTime(), isUser: false, senderName: displayName, rpObj });
  if (uiState.currentChatChar === charKey) {
    uiHooks.renderChatMessages(charKey, true);
  } else {
    const unreads = getUnreadCounts();
    unreads[charKey] = (unreads[charKey] || 0) + 1;
    await saveUnreadCounts(unreads);
    uiHooks.buildContactList();
    uiHooks.updateFloatingBallBadge();
    uiHooks.showBallNotify?.({
      kind: 'message', title: displayName, body: `[红包] ${displayName} 发来一个红包`,
      targetType: 'chat', targetKey: charKey,
    });
  }
  return rpObj;
}

export async function markPrivateClaimReactionTriggered(charKey, msgId) {
  let updatedSnap = null;
  await withStoreLock(async () => {
    const allLogs = getFeixunLogs();
    const hit = (allLogs[charKey] || []).find((m) => m && m.msgId === msgId && m.redpacket);
    if (hit?.redpacket && !hit.redpacket.claimReactionTriggered) {
      hit.redpacket.claimReactionTriggered = true;
      await saveFeixunLogs(allLogs);
      updatedSnap = { ...hit.redpacket };
    }
  });
  return updatedSnap;
}

export function enqueuePrivateRedPacketTask(
  charKey,
  { gameTime = '', batchIds = [], paymentHint = '', priorityHead = false, bypassLimit = false } = {}
) {
  const config = getFxGlobalConfig();
  enqueueTask({
    type: 'private',
    charKey,
    ...(priorityHead ? { _priorityHead: true } : {}),
    ...(bypassLimit ? { _bypassLimit: true } : {}),
    payload: {
      charKey,
      userName: getPlayerName(),
      gameTime: gameTime || getCurrentGameTime(),
      displayName: getDisplayName(charKey),
      charSignature: fxResolveSignature(charKey) || '无',
      msgCount: calcMsgCount(config, false),
      emojiListText: getEmojiListText(),
      batchIds,
      paymentHint,
    },
  });
}

export function parseAiRedPacketOpenDirectives(aiText) {
  const openRe = /<rp_open\b([^>]*?)(?:\/>|>\s*<\/rp_open>)/gi;
  const strayRefundRe = /<rp_(?:refund|reject|return)\b[^>]*?(?:\/>|>\s*<\/rp_(?:refund|reject|return)>)/gi;
  const raw = String(aiText || '');
  const cleaned = raw.replace(openRe, '').replace(strayRefundRe, '').trim();
  if (/\[自动回复\]/.test(cleaned)) return { cleaned, rpIds: [] };
  const rpIds = [];
  let m;
  while ((m = openRe.exec(raw)) !== null) {
    const attrs = m[1] || '';
    const idM = attrs.match(/id\s*=\s*["']([^"']+)["']/i);
    rpIds.push(idM ? idM[1].trim() : '');
  }
  return { cleaned, rpIds };
}

export async function applyAiRedPacketOpenActions(charKey, aiText) {
  const { cleaned, rpIds } = parseAiRedPacketOpenDirectives(aiText);
  if (rpIds.length === 0 || !charKey || String(charKey).startsWith('group_')) {
    return { cleaned, opened: [] };
  }

  const displayName = getDisplayName(charKey);
  const gameTime = getCurrentGameTime();
  const opened = [];
  const reactionItems = [];

  await withStoreLock(async () => {
    const allLogs = getFeixunLogs();
    const arr = allLogs[charKey] || [];
    for (const targetRpId of rpIds) {
      const item = arr.find(
        (x) =>
          x?.type === 'redpacket' &&
          x.redpacket?.scope === 'private' &&
          x.redpacket.fromUser &&
          x.redpacket.status === 'open' &&
          (!targetRpId || x.redpacket.rpId === targetRpId)
      );
      if (!item) continue;
      const rp = item.redpacket;
      const amt = Array.isArray(rp.slots) && rp.slots.length > 0
        ? rp.slots.shift()
        : Math.max(1, Math.round(Number(rp.total) || 1));
      rp.slots = [];
      rp.status = 'claimed';
      rp.blindRevealed = true;
      if (!Array.isArray(rp.claims)) rp.claims = [];
      rp.claims.push({ key: charKey, name: displayName, isUser: false, amount: amt, time: gameTime, ts: Date.now() });
      item.content = formatFeixunRedPacketTag(rp);
      appendPaymentSystemNotice(arr, `${displayName} 领取了你的红包`, gameTime, { subtype: 'rp_claim' });
      const info = { rpId: rp.rpId, note: rp.note || '恭喜发财，大吉大利', amount: amt };
      opened.push(info);
      if (!rp.claimReactionTriggered) {
        rp.claimReactionTriggered = true;
        reactionItems.push(info);
      }
    }
    if (opened.length > 0) await saveFeixunLogs(allLogs);
  });

  if (opened.length > 0 && uiState.currentChatChar === charKey) {
    uiHooks.renderChatMessages(charKey, true);
  }
  if (reactionItems.length > 0) {
    const userName = getPlayerName();
    const paymentHint =
      reactionItems.length === 1
        ? `你刚刚拆开了${userName}发来的私聊红包（祝福语：「${reactionItems[0].note}」），拆开后看到里面实际有 ${formatShellCredits(reactionItems[0].amount)} 贝币！请结合这个真实金额（是大额惊喜、寻常心意还是整蛊小额）自然作出反应。`
        : `你刚刚拆开了${userName}发来的 ${reactionItems.length} 个私聊红包：${reactionItems.map((r) => `「${r.note}」(${formatShellCredits(r.amount)} 贝币)`).join('、')}。请结合看到的真实金额自然作出反应。`;
    enqueuePrivateRedPacketTask(charKey, {
      gameTime: getCurrentGameTime(),
      batchIds: [],
      paymentHint,
      priorityHead: true,
      bypassLimit: true,
    });
  }
  return { cleaned, opened };
}

export async function safeApplyWalletTransaction(params) {
  let res;
  try {
    res = await applyWalletTransaction(params);
  } catch (err) {
    res = { ok: false, reason: err?.message || '入账失败' };
  }
  return res || { ok: false, reason: '入账失败' };
}

export async function appendRedPacketMvuLine(groupId, matcherFn, mvuLine) {
  if (!mvuLine) return;
  await withStoreLock(async () => {
    const allLogs = getFeixunLogs();
    const item = (allLogs[groupId] || []).find(matcherFn);
    if (item?.redpacket) {
      if (!Array.isArray(item.redpacket.mvuLedgerLines)) item.redpacket.mvuLedgerLines = [];
      item.redpacket.mvuLedgerLines.push(mvuLine);
      await saveFeixunLogs(allLogs);
    }
  });
}

export async function rollbackRedPacketMutation(groupId, noticeGlobalId, matcherFn, restoreFn) {
  await withStoreLock(async () => {
    const allLogs = getFeixunLogs();
    const arr = allLogs[groupId] || [];
    const item = arr.find(matcherFn);
    if (item?.redpacket) restoreFn(item, item.redpacket);
    if (noticeGlobalId) {
      allLogs[groupId] = arr.filter((m) => m && m.globalMsgId !== noticeGlobalId);
    }
    await saveFeixunLogs(allLogs);
  });
  if (uiState.currentChatChar === groupId) uiHooks.renderChatMessages(groupId, false);
}

export async function markRedPacketReacted(groupId, rpId) {
  await withStoreLock(async () => {
    const allLogs = getFeixunLogs();
    const item = (allLogs[groupId] || []).find((m) => m?.redpacket?.rpId === rpId);
    if (!item?.redpacket || item.redpacket.reacted) return;
    item.redpacket.reacted = true;
    await saveFeixunLogs(allLogs);
  });
}

export async function appendRedPacketLogEntry({
  groupId,
  chatKey,
  gameTime,
  isUser,
  senderName,
  rpObj,
}) {
  const targetKey = chatKey || groupId;
  let created = null;
  await withStoreLock(async () => {
    const allLogs = getFeixunLogs();
    if (!Array.isArray(allLogs[targetKey])) allLogs[targetKey] = [];
    created = {
      msgId: getNextMsgId(allLogs[targetKey]),
      globalMsgId: generateUUID(),
      timestamp: Date.now(),
      gameTime,
      isUser,
      senderName,
      content: formatFeixunRedPacketTag({
        total: rpObj.total,
        count: rpObj.count,
        mode: rpObj.mode,
        note: rpObj.note,
        status: rpObj.status,
        scope: rpObj.scope || 'group',
      }),
      type: 'redpacket',
      redpacket: rpObj,
      isInjected: false,
      injectedFloorId: null,
    };
    allLogs[targetKey].push(created);
    await saveFeixunLogs(allLogs);
  });
  return created;
}

export function restoreRefundRollback(item, rp, origSnap) {
  rp.slots = origSnap.slots;
  rp.status = origSnap.status;
  if (origSnap.refundedAmount === undefined) delete rp.refundedAmount;
  else rp.refundedAmount = origSnap.refundedAmount;
  item.content = origSnap.content;
}

export function restoreClaimRollback(item, rp, claimedAmount, claimTs) {
  if (!Array.isArray(rp.slots)) rp.slots = [];
  rp.slots.unshift(claimedAmount);
  rp.claims = (rp.claims || []).filter((c) => !(c && c.isUser && c.ts === claimTs));
  if (rp.scope === 'private') {
    rp.blindRevealed = false;
    rp.status = 'open';
  } else {
    rp.status = rp.slots.length === 0 ? 'empty' : (rp.claims.length > 0 ? 'claimed' : 'open');
  }
  item.content = formatFeixunRedPacketTag(rp);
  return { ...rp };
}

export function applyDueRedPacketClaims(arr, item, now, gameTime) {
  const rp = item?.redpacket;
  if (!rp || rp.screenPending || rp.screenFailed || !Array.isArray(rp.slots) || !Array.isArray(rp.pendingSchedule)) {
    return { changed: false, reactionSnap: null, needsReschedule: false };
  }
  if (rp.slots.length === 0) {
    if (rp.status !== 'empty') {
      rp.status = 'empty';
      item.content = formatFeixunRedPacketTag(rp);
      return { changed: true, reactionSnap: null, needsReschedule: false };
    }
    return { changed: false, reactionSnap: null, needsReschedule: false };
  }

  let itemChanged = false;
  let reactionSnap = null;
  while (rp.pendingSchedule.length > 0 && rp.pendingSchedule[0].at <= now && rp.slots.length > 0) {
    const nextClaimer = rp.pendingSchedule.shift();
    if (rp.claims.some((c) => c.key === nextClaimer.key)) continue;
    const amt = rp.slots.shift();
    rp.claims.push({
      key: nextClaimer.key,
      name: nextClaimer.name,
      isUser: false,
      amount: amt,
      time: gameTime,
      ts: now,
    });
    const aiNotice = rp.fromUser
      ? `${nextClaimer.name} 领取了你的红包`
      : `${nextClaimer.name} 领取了 ${rp.senderName} 的红包`;
    appendPaymentSystemNotice(arr, aiNotice, gameTime, { subtype: 'rp_claim' });
    itemChanged = true;
  }

  if (itemChanged) {
    if (rp.slots.length === 0) {
      rp.status = 'empty';
      rp.pendingSchedule = [];
    }
    if (isRedPacketReadyForReaction(rp)) {
      rp.reacted = true;
      reactionSnap = { ...rp, claims: rp.claims.slice() };
    }
    item.content = formatFeixunRedPacketTag(rp);
  }
  const needsReschedule = rp.slots.length > 0 && rp.pendingSchedule.length > 0;
  return { changed: itemChanged, reactionSnap, needsReschedule };
}
