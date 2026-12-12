/**
 * @file redpacket-engine.js
 * @description 飞讯群聊红包分发、队列化可用性前置筛查与失败重试、延迟慢抢时间戳调度及手气王群聊回应联动
 */

import { withChatMutation } from './chat-mutation-guard.js';
import { formatFeixunRedPacketTag } from '../../../shared/contracts/feixun-log-format.js';
import { formatShellCredits } from '../../../shared/contracts/economy-constants.js';
import { getPlayerName, notify } from './host-env.js';
import { isWatchingChat, uiHooks, uiState, withStoreLock } from './state.js';
import { getFeixunGroups, getFeixunLogs, saveFeixunLogs } from './storage-config.js';
import { getCurrentGameTime, getDisplayName } from './time-quote.js';
import { createPrefixedId } from './services/text-id-kit.js';
import { cancelGroupQueueTasks } from './task-queue.js';
import { fxConsumeQuietPending } from './send-engine.js';
import { enqueueGroupAvailabilityScreen, getUnscreenedGroupMembers } from './availability-store.js';
import { applyWalletTransaction, rollbackAndEraseLedgerEntries, splitRedPacketAmounts } from './economy-wallet.js';
import { appendPaymentSystemNotice } from './transfer-engine.js';
import { dispatchFeixunSync } from './worldbook-sync.js';
import { buildPendingScheduleForRedPacket, isRedPacketReadyForReaction, triggerRedPacketGroupReaction } from './redpacket-reaction.js';
import { enqueueRedPacketClaimTask, wakeRedPacketClaimTask } from './redpacket-claim-task.js';
import {
  appendRedPacketLogEntry, appendRedPacketMvuLine, applyDueRedPacketClaims,
  markRedPacketReacted, restoreClaimRollback, restoreRefundRollback,
  rollbackRedPacketMutation, safeApplyWalletTransaction, validatePlayerRedPacketInput,
} from './redpacket-helpers.js';
export { disposePaymentTimers, clearRedPacketTimersForGroup } from './redpacket-claim-task.js';

const inFlightRedPacketOps = new Set();

function scheduleRedPacketScreen(groupId, rpId, reason) {
  enqueueGroupAvailabilityScreen(groupId, {
    priority: true, silent: false, reason,
    onDone: () => activateRedPacketClaimSchedule(groupId, rpId),
    onFail: () => markRedPacketScreenFailed(groupId, rpId),
  }).catch(() => {});
}

export async function activateRedPacketClaimSchedule(groupId, rpId) {
  let shouldSchedule = false;
  let noEligibleNotice = false;
  await withStoreLock(async () => {
    const allLogs = getFeixunLogs();
    const arr = allLogs[groupId] || [];
    const item = arr.find((m) => m?.redpacket?.rpId === rpId);
    if (!item?.redpacket) return;
    const rp = item.redpacket;
    rp.screenPending = false;
    rp.screenFailed = false;
    if (Array.isArray(rp.slots) && rp.slots.length > 0) {
      rp.pendingSchedule = buildPendingScheduleForRedPacket(groupId, rp);
      shouldSchedule = rp.pendingSchedule.length > 0;
      if (!shouldSchedule && rp.fromUser) noEligibleNotice = true;
    }
    await saveFeixunLogs(allLogs);
  });
  if (uiState.currentChatChar === groupId) uiHooks.renderChatMessages(groupId, false);
  if (shouldSchedule) enqueueRedPacketClaimTask(groupId, rpId);
  else if (noEligibleNotice) notify('info', '群内当前没有可接收飞讯的成员领取红包');
}

export async function markRedPacketScreenFailed(groupId, rpId) {
  await withStoreLock(async () => {
    const allLogs = getFeixunLogs();
    const arr = allLogs[groupId] || [];
    const item = arr.find((m) => m?.redpacket?.rpId === rpId);
    if (!item?.redpacket) return;
    item.redpacket.screenPending = false;
    item.redpacket.screenFailed = true;
    item.redpacket.pendingSchedule = [];
    await saveFeixunLogs(allLogs);
  });
  if (uiState.currentChatChar === groupId) uiHooks.renderChatMessages(groupId, false);
}

export async function retryRedPacketScreen(groupId, rpId) {
  let valid = false;
  await withStoreLock(async () => {
    const allLogs = getFeixunLogs();
    const item = (allLogs[groupId] || []).find((m) => m?.redpacket?.rpId === rpId);
    if (!item?.redpacket) return;
    item.redpacket.screenPending = true;
    item.redpacket.screenFailed = false;
    await saveFeixunLogs(allLogs);
    valid = true;
  });
  if (!valid) return false;
  if (uiState.currentChatChar === groupId) uiHooks.renderChatMessages(groupId, false);
  await enqueueGroupAvailabilityScreen(groupId, {
    priority: true,
    silent: false,
    reason: '重试筛查群成员状态',
    onDone: () => activateRedPacketClaimSchedule(groupId, rpId),
    onFail: () => markRedPacketScreenFailed(groupId, rpId),
  });
  return true;
}

export async function sendPlayerRedPacket(groupId, params) {
  const rpMode = 'lucky';
  const check = validatePlayerRedPacketInput(groupId, params || {});
  if (!check.ok) return check;
  const { tot, cnt, group, cleanNote } = check;
  const rpId = createPrefixedId('rp');
  const res = await applyWalletTransaction({
    delta: -tot,
    summary: `群聊「${group.name}」发红包`,
    category: 'redpacket_out',
    counterpart: group.name,
    refId: rpId,
    mvuLine: `[群聊红包] 在「${group.name}」发红包 | -${formatShellCredits(tot)}贝币 | 终端已扣款`,
  });
  if (!res?.ok) return res || { ok: false, reason: '扣款失败' };

  try {
    const userName = getPlayerName();
    const gameTime = getCurrentGameTime();
    const slots = splitRedPacketAmounts(tot, cnt, rpMode);
    const needsScreen = getUnscreenedGroupMembers(groupId).length > 0;
    const rpObj = {
      rpId, senderKey: '__USER__', senderName: userName, fromUser: true,
      total: tot, count: cnt, mode: rpMode, note: cleanNote, status: 'open',
      mvuLedgerLines: res.mvuLine ? [res.mvuLine] : [],
      slots, claims: [], pendingSchedule: [], screenPending: needsScreen, screenFailed: false, reacted: false,
    };
    if (!needsScreen) rpObj.pendingSchedule = buildPendingScheduleForRedPacket(groupId, rpObj);

    await appendRedPacketLogEntry({ groupId, gameTime, isUser: true, senderName: userName, rpObj });
    fxConsumeQuietPending(groupId);
    if (uiState.currentChatChar === groupId) uiHooks.renderChatMessages(groupId, true);

    cancelGroupQueueTasks(groupId);
    if (needsScreen) scheduleRedPacketScreen(groupId, rpId, '发红包前筛查群成员状态');
    else if (rpObj.pendingSchedule.length > 0) enqueueRedPacketClaimTask(groupId, rpId);
    else notify('info', '群内当前没有可接收飞讯的成员领取红包');

    return { ok: true, balance: res.balance, rpId };
  } catch (err) {
    console.error('[终端] 发红包落盘异常，已回滚贝币:', err);
    await rollbackAndEraseLedgerEntries({
      delta: tot, allowClamp: false, refIds: [rpId], ledgerLines: res.mvuLine ? [res.mvuLine] : [],
    }).catch(() => {});
    return { ok: false, reason: '发红包写入失败，已自动退回贝币' };
  }
}

export async function createIncomingGroupRedPacket(
  groupId,
  senderKey,
  { total, count, note = '', sourceTaskId = null }
) {
  const rpMode = 'lucky';
  const tot = Math.round(Number(total) || 0);
  const group = getFeixunGroups()?.[groupId];
  const maxCnt = Math.max(1, (group?.members || []).length || 99);
  const cnt = Math.min(maxCnt, Math.max(1, Math.round(Number(count) || 1)));
  if (!groupId || !groupId.startsWith('group_') || tot <= 0) return null;

  const cleanNote = String(note || '恭喜发财，大吉大利').trim();
  const rpId = createPrefixedId('rp_in');
  const slots = splitRedPacketAmounts(tot, cnt, rpMode);
  const senderName = getDisplayName(senderKey);
  const needsScreen = getUnscreenedGroupMembers(groupId).length > 0;
  const rpObj = {
    rpId, senderKey, senderName, fromUser: false,
    total: tot, count: cnt, mode: rpMode, note: cleanNote, status: 'open',
    slots, claims: [], pendingSchedule: [], screenPending: needsScreen, screenFailed: false, reacted: false,
  };
  if (!needsScreen) rpObj.pendingSchedule = buildPendingScheduleForRedPacket(groupId, rpObj);

  await appendRedPacketLogEntry({ groupId, gameTime: getCurrentGameTime(), isUser: false, senderName: senderKey, rpObj });
  if (uiState.currentChatChar === groupId) uiHooks.renderChatMessages(groupId, true);
  if (!isWatchingChat(groupId)) {
    uiHooks.showRedPacketToast?.({ groupId, rpId, groupName: group?.name || '群聊', senderName, note: cleanNote });
  }

  cancelGroupQueueTasks(groupId, { exceptTaskId: sourceTaskId });
  if (needsScreen) scheduleRedPacketScreen(groupId, rpId, '群红包成员状态筛查');
  else if (rpObj.pendingSchedule.length > 0) enqueueRedPacketClaimTask(groupId, rpId);
  return rpObj;
}

export async function refundRedPacketRemainder(groupId, rpId) {
  return withChatMutation(groupId, () => refundRedPacketRemainderImpl(groupId, rpId), false);
}

async function refundRedPacketRemainderImpl(groupId, rpId) {
  const opKey = `${groupId}::${rpId}`;
  if (!groupId || !rpId || inFlightRedPacketOps.has(opKey)) return false;
  inFlightRedPacketOps.add(opKey);
  try {
    let remAmt = 0, origSnap = null, noticeGlobalId = '';
    const groupName = getFeixunGroups()?.[groupId]?.name || '群聊';
    await withStoreLock(async () => {
      const allLogs = getFeixunLogs();
      const arr = allLogs[groupId] || [];
      const item = arr.find((m) => m?.redpacket?.rpId === rpId);
      const rp = item?.redpacket;
      if (!rp || !rp.fromUser || rp.screenPending || rp.screenFailed || !Array.isArray(rp.slots) || rp.slots.length === 0) return;
      if (Array.isArray(rp.pendingSchedule) && rp.pendingSchedule.length > 0) return;
      remAmt = rp.slots.reduce((s, n) => s + (Number(n) || 0), 0);
      if (remAmt <= 0) return;
      origSnap = { slots: rp.slots.slice(), status: rp.status, refundedAmount: rp.refundedAmount, content: item.content };
      rp.slots = [];
      rp.status = 'empty';
      rp.refundedAmount = (Number(rp.refundedAmount) || 0) + remAmt;
      item.content = formatFeixunRedPacketTag(rp);
      appendPaymentSystemNotice(arr, `未领红包余款 ${formatShellCredits(remAmt)} 贝币已退回钱包`, getCurrentGameTime());
      noticeGlobalId = arr[arr.length - 1]?.globalMsgId || '';
      await saveFeixunLogs(allLogs);
    });
    if (remAmt <= 0 || !origSnap) return false;
    const refundRes = await safeApplyWalletTransaction({
      delta: remAmt, summary: `群聊「${groupName}」红包余款退回`, category: 'redpacket_refund',
      counterpart: groupName, refId: rpId,
      mvuLine: `[红包退款] 「${groupName}」未领余款 | +${formatShellCredits(remAmt)}贝币 | 终端已退回`,
    });
    if (!refundRes?.ok) {
      await rollbackRedPacketMutation(groupId, noticeGlobalId, (m) => m?.redpacket?.rpId === rpId, (item, rp) => {
        restoreRefundRollback(item, rp, origSnap);
      });
      notify('error', refundRes?.reason || '退回红包余款失败');
      return false;
    }
    await appendRedPacketMvuLine(groupId, (m) => m?.redpacket?.rpId === rpId, refundRes.mvuLine);
    if (uiState.currentChatChar === groupId) uiHooks.renderChatMessages(groupId, false);
    dispatchFeixunSync().catch(() => {});
    notify('success', `已退回未领余款 ${formatShellCredits(remAmt)} 贝币`);
    return true;
  } finally {
    inFlightRedPacketOps.delete(opKey);
  }
}

export async function claimIncomingRedPacket(groupId, msgId) {
  return withChatMutation(groupId, () => claimIncomingRedPacketImpl(groupId, msgId));
}

async function claimIncomingRedPacketImpl(groupId, msgId) {
  const preHit = (getFeixunLogs()?.[groupId] || []).find((m) => m && m.msgId === msgId && m.redpacket);
  const opKey = `${groupId}::${preHit?.redpacket?.rpId || msgId}`;
  if (!groupId || !msgId || inFlightRedPacketOps.has(opKey)) {
    return { ok: false, reason: '红包操作处理中，请稍候' };
  }
  inFlightRedPacketOps.add(opKey);
  try {
    await advancePendingRedPackets(groupId);
    let claimedAmount = 0, rpSnap = null, alreadyClaimed = false, isEmpty = false;
    let claimTs = 0, noticeGlobalId = '';

    await withStoreLock(async () => {
      const allLogs = getFeixunLogs();
      const arr = allLogs[groupId] || [];
      const item = arr.find((m) => m && m.msgId === msgId && m.type === 'redpacket' && m.redpacket);
      if (!item) { isEmpty = true; return; }
      const rp = item.redpacket;
      if (rp.claims.some((c) => c.isUser)) { alreadyClaimed = true; rpSnap = { ...rp }; return; }
      if (!Array.isArray(rp.slots) || rp.slots.length === 0) {
        rp.status = 'empty';
        item.content = formatFeixunRedPacketTag(rp);
        await saveFeixunLogs(allLogs);
        isEmpty = true; rpSnap = { ...rp }; return;
      }
      claimedAmount = rp.slots.shift();
      claimTs = Date.now();
      rp.claims.push({
        key: '__USER__', name: getPlayerName(), isUser: true,
        amount: claimedAmount, time: getCurrentGameTime(), ts: claimTs,
      });
      rp.status = rp.slots.length === 0 ? 'empty' : 'claimed';
      item.content = formatFeixunRedPacketTag(rp);
      const claimNotice = rp.fromUser
        ? `你领取了自己发的红包（${formatShellCredits(claimedAmount)} 贝币）`
        : `你领取了 ${rp.senderName} 的红包（${formatShellCredits(claimedAmount)} 贝币）`;
      appendPaymentSystemNotice(arr, claimNotice, getCurrentGameTime(), { subtype: 'rp_claim' });
      noticeGlobalId = arr[arr.length - 1]?.globalMsgId || '';
      await saveFeixunLogs(allLogs);
      rpSnap = { ...rp };
    });

    if (alreadyClaimed) return { ok: false, alreadyClaimed: true, redpacket: rpSnap };
    if (isEmpty || !claimedAmount) return { ok: false, empty: true, redpacket: rpSnap };

    const groupName = getFeixunGroups()?.[groupId]?.name || '群聊';
    const claimRes = await safeApplyWalletTransaction({
      delta: claimedAmount,
      summary: rpSnap.fromUser ? `抢到「${groupName}」自己发的红包` : `抢到「${groupName}」${rpSnap.senderName}的红包`,
      category: 'redpacket_in', counterpart: rpSnap.senderName, refId: rpSnap.rpId,
      mvuLine: `[群聊红包] 抢到「${groupName}」红包 | +${formatShellCredits(claimedAmount)}贝币 | 终端已入账`,
    });
    if (!claimRes?.ok) {
      await rollbackRedPacketMutation(groupId, noticeGlobalId, (m) => m && m.msgId === msgId && m.redpacket, (item, rp) => {
        rpSnap = restoreClaimRollback(item, rp, claimedAmount, claimTs);
      });
      notify('error', claimRes?.reason || '入账失败');
      return { ok: false, reason: claimRes?.reason || '入账失败', redpacket: rpSnap };
    }
    await appendRedPacketMvuLine(groupId, (m) => m && m.msgId === msgId && m.redpacket, claimRes.mvuLine);
    if (uiState.currentChatChar === groupId) uiHooks.renderChatMessages(groupId, true);
    dispatchFeixunSync().catch(() => {});
    wakeRedPacketClaimTask(groupId, rpSnap.rpId);
    if (isRedPacketReadyForReaction(rpSnap)) {
      await markRedPacketReacted(groupId, rpSnap.rpId);
      uiHooks.dismissRedPacketToast?.(rpSnap.rpId);
      triggerRedPacketGroupReaction(groupId, rpSnap);
    }
    return { ok: true, amount: claimedAmount, redpacket: rpSnap };
  } finally {
    inFlightRedPacketOps.delete(opKey);
  }
}

export async function advancePendingRedPackets(groupId) {
  if (!groupId || !groupId.startsWith('group_')) return;
  const now = Date.now();
  const gameTime = getCurrentGameTime();
  const toReact = [];
  const needRescheduleIds = [];
  let changed = false;

  await withStoreLock(async () => {
    const allLogs = getFeixunLogs();
    const arr = allLogs[groupId] || [];
    for (const item of arr) {
      const res = applyDueRedPacketClaims(arr, item, now, gameTime);
      if (res.changed) changed = true;
      if (res.reactionSnap) toReact.push(res.reactionSnap);
      if (res.needsReschedule && item?.redpacket?.rpId) needRescheduleIds.push(item.redpacket.rpId);
    }
    if (changed) await saveFeixunLogs(allLogs);
  });

  if (isWatchingChat(groupId)) uiHooks.dismissRedPacketToast?.();
  if (changed && uiState.currentChatChar === groupId) uiHooks.renderChatMessages(groupId, true);
  if (changed && toReact.length > 0) dispatchFeixunSync().catch(() => {});
  toReact.forEach((rp) => {
    uiHooks.dismissRedPacketToast?.(rp.rpId);
    triggerRedPacketGroupReaction(groupId, rp);
  });
}
