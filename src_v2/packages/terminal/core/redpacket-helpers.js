/**
 * @file redpacket-helpers.js
 * @description 群聊红包校验、日志落盘与回滚辅助及过期抢领时间线推进纯函数
 */

import { formatFeixunRedPacketTag } from '../../../shared/contracts/feixun-log-format.js';
import { generateUUID, getNextMsgId } from './host-env.js';
import { uiHooks, uiState, withStoreLock } from './state.js';
import { getFeixunGroups, getFeixunLogs, saveFeixunLogs } from './storage-config.js';
import { applyWalletTransaction } from './economy-wallet.js';
import { appendPaymentSystemNotice } from './transfer-engine.js';
import { isRedPacketReadyForReaction } from './redpacket-reaction.js';

export function validatePlayerRedPacketInput(groupId, { total, count, note = '' }) {
  const tot = Math.round(Number(total) || 0);
  const cnt = Math.round(Number(count) || 1);
  if (!groupId || !groupId.startsWith('group_') || tot <= 0 || cnt <= 0 || tot < cnt) {
    return { ok: false, reason: '请填写合法的红包金额与个数' };
  }
  const group = getFeixunGroups()?.[groupId];
  if (!group) return { ok: false, reason: '未找到该群聊' };
  const maxCnt = Math.max(1, (group.members || []).length);
  if (cnt > maxCnt) return { ok: false, reason: `红包个数不能超过本群人数 (${maxCnt})` };
  return {
    ok: true,
    tot,
    cnt,
    group,
    cleanNote: String(note || '恭喜发财，大吉大利').trim(),
  };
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
  gameTime,
  isUser,
  senderName,
  rpObj,
}) {
  await withStoreLock(async () => {
    const allLogs = getFeixunLogs();
    if (!Array.isArray(allLogs[groupId])) allLogs[groupId] = [];
    allLogs[groupId].push({
      msgId: getNextMsgId(allLogs[groupId]),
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
      }),
      type: 'redpacket',
      redpacket: rpObj,
      isInjected: false,
      injectedFloorId: null,
    });
    await saveFeixunLogs(allLogs);
  });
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
  rp.status = rp.slots.length === 0 ? 'empty' : (rp.claims.length > 0 ? 'claimed' : 'open');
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
