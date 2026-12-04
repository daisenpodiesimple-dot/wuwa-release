/**
 * @file redpacket-engine.js
 * @description 飞讯群聊红包分发、队列化可用性前置筛查与失败重试、延迟慢抢时间戳调度及手气王群聊回应联动
 */

import { formatFeixunRedPacketTag } from '../../../shared/contracts/feixun-log-format.js';
import { formatShellCredits } from '../../../shared/contracts/economy-constants.js';
import { FEIXUN_DB } from '../data/feixun-db.js';
import { generateUUID, getNextMsgId, getPlayerName, notify } from './host-env.js';
import { uiHooks, uiState, withStoreLock } from './state.js';
import {
  calcMsgCount,
  getFeixunGroups,
  getFeixunLogs,
  getFxGlobalConfig,
  saveFeixunLogs,
} from './storage-config.js';
import { fxNormalizeEmojiName } from './image-cache.js';
import { getCurrentGameTime, getDisplayName } from './time-quote.js';
import { enqueueTask } from './task-queue.js';
import {
  enqueueGroupAvailabilityScreen,
  getEligibleGroupMembers,
  getUnscreenedGroupMembers,
} from './availability-store.js';
import { applyWalletTransaction, splitRedPacketAmounts } from './economy-wallet.js';
import { appendPaymentSystemNotice } from './transfer-engine.js';

const activeRpTimers = new Map();

export function disposePaymentTimers() {
  activeRpTimers.forEach((t) => clearTimeout(t));
  activeRpTimers.clear();
}

function getEmojiListText() {
  return Object.keys(FEIXUN_DB.emojis).map((k) => `[表情: ${fxNormalizeEmojiName(k)}]`).join('、');
}

function computeBestLuckyClaim(claims) {
  if (!Array.isArray(claims) || claims.length === 0) return null;
  return claims.reduce((best, cur) => (cur.amount > best.amount ? cur : best), claims[0]);
}

function buildPendingScheduleForRedPacket(groupId, rpObj) {
  const eligible = getEligibleGroupMembers(groupId).filter((k) => k !== rpObj.senderKey);
  const shuffled = [...eligible].sort(() => Math.random() - 0.5);
  const slotCount = Array.isArray(rpObj.slots) ? rpObj.slots.length : 0;
  let cursorTs = Date.now() + (rpObj.fromUser ? 900 : 3500);
  const stepMin = rpObj.fromUser ? 1200 : 4000;
  const stepSpan = rpObj.fromUser ? 2200 : 4800;
  return shuffled.slice(0, slotCount).map((memberKey) => {
    cursorTs += stepMin + Math.floor(Math.random() * stepSpan);
    return { key: memberKey, name: getDisplayName(memberKey), at: cursorTs };
  });
}

function triggerRedPacketGroupReaction(groupId, rpObj) {
  const group = getFeixunGroups()?.[groupId];
  if (!group) return;
  const config = getFxGlobalConfig();
  const eligible = getEligibleGroupMembers(groupId);
  if (eligible.length === 0) return;

  const claims = Array.isArray(rpObj.claims) ? rpObj.claims : [];
  const best = computeBestLuckyClaim(claims);
  const maxSpeakers = Math.min(Math.max(1, config.group_responder_max || 2), eligible.length);
  const speakers = [];
  if (best && !best.isUser && eligible.includes(best.key)) speakers.push(best.key);
  const restPool = eligible.filter((k) => !speakers.includes(k)).sort(() => Math.random() - 0.5);
  while (speakers.length < maxSpeakers && restPool.length > 0) speakers.push(restPool.shift());
  if (speakers.length === 0) return;

  const summaryLines = claims
    .map((c) => `${c.name} 抢到 ${formatShellCredits(c.amount)} 贝币${best && c.key === best.key ? '（手气最佳）' : ''}`)
    .join('；');
  const directiveIntent = `群聊刚刚结束了「${rpObj.senderName}」发出的 ${formatShellCredits(rpObj.total)} 贝币红包（祝福语：${rpObj.note}）。领取结果：${summaryLines || '无人领取'}。请结合你是否抢到及手气情况在群里自然聊两句。`;
  const emojiListText = getEmojiListText();
  const hasSpoken = [getPlayerName()];
  const gameTime = getCurrentGameTime();
  speakers.forEach((sp) => {
    hasSpoken.push(sp);
    enqueueTask({
      type: 'group',
      charKey: groupId,
      payload: {
        charKey: groupId,
        currentSpeaker: sp,
        gameTime,
        groupInfo: group,
        emojiListText,
        msgCount: calcMsgCount(config, true),
        hasSpoken,
        directiveIntent,
      },
    });
  });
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
  if (shouldSchedule) scheduleNextRedPacketTick(groupId, rpId);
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

export async function sendPlayerRedPacket(groupId, { total, count, mode = 'lucky', note = '', cover = 'classic' }) {
  const tot = Math.round(Number(total) || 0);
  const cnt = Math.round(Number(count) || 1);
  if (!groupId || !groupId.startsWith('group_') || tot <= 0 || cnt <= 0 || tot < cnt) {
    return { ok: false, reason: '请填写合法的红包金额与个数' };
  }
  const group = getFeixunGroups()?.[groupId];
  if (!group) return { ok: false, reason: '未找到该群聊' };

  const cleanNote = String(note || '恭喜发财，大吉大利').trim();
  const rpId = `rp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const res = await applyWalletTransaction({
    delta: -tot,
    summary: `群聊「${group.name}」发红包`,
    category: 'redpacket_out',
    counterpart: group.name,
    refId: rpId,
    mvuLine: `[群聊红包] 在「${group.name}」发红包 | -${formatShellCredits(tot)}贝币 | 终端已扣款`,
  });
  if (!res.ok) return res;

  const userName = getPlayerName();
  const gameTime = getCurrentGameTime();
  const slots = splitRedPacketAmounts(tot, cnt, mode);
  const needsScreen = getUnscreenedGroupMembers(groupId).length > 0;

  const rpObj = {
    rpId,
    senderKey: '__USER__',
    senderName: userName,
    fromUser: true,
    total: tot,
    count: cnt,
    mode,
    note: cleanNote,
    cover,
    status: 'open',
    slots,
    claims: [],
    pendingSchedule: [],
    screenPending: needsScreen,
    screenFailed: false,
    reacted: false,
  };
  if (!needsScreen) {
    rpObj.pendingSchedule = buildPendingScheduleForRedPacket(groupId, rpObj);
  }

  await withStoreLock(async () => {
    const allLogs = getFeixunLogs();
    if (!Array.isArray(allLogs[groupId])) allLogs[groupId] = [];
    allLogs[groupId].push({
      msgId: getNextMsgId(allLogs[groupId]),
      globalMsgId: generateUUID(),
      timestamp: Date.now(),
      gameTime,
      isUser: true,
      senderName: userName,
      content: formatFeixunRedPacketTag({ total: tot, count: cnt, mode, note: cleanNote, status: 'open' }),
      type: 'redpacket',
      redpacket: rpObj,
      isInjected: false,
      injectedFloorId: null,
    });
    await saveFeixunLogs(allLogs);
  });

  if (uiState.currentChatChar === groupId) uiHooks.renderChatMessages(groupId, true);

  if (needsScreen) {
    enqueueGroupAvailabilityScreen(groupId, {
      priority: true,
      silent: false,
      reason: '发红包前筛查群成员状态',
      onDone: () => activateRedPacketClaimSchedule(groupId, rpId),
      onFail: () => markRedPacketScreenFailed(groupId, rpId),
    }).catch(() => {});
  } else if (rpObj.pendingSchedule.length > 0) {
    scheduleNextRedPacketTick(groupId, rpId);
  } else {
    notify('info', '群内当前没有可接收飞讯的成员领取红包');
  }

  return { ok: true, balance: res.balance, rpId };
}

export async function createIncomingGroupRedPacket(groupId, senderKey, { total, count, mode = 'lucky', note = '' }) {
  const tot = Math.round(Number(total) || 0);
  const cnt = Math.max(1, Math.round(Number(count) || 1));
  if (!groupId || !groupId.startsWith('group_') || tot <= 0) return null;

  const cleanNote = String(note || '恭喜发财，大吉大利').trim();
  const rpId = `rp_in_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const slots = splitRedPacketAmounts(tot, cnt, mode);
  const senderName = getDisplayName(senderKey);
  const needsScreen = getUnscreenedGroupMembers(groupId).length > 0;

  const rpObj = {
    rpId,
    senderKey,
    senderName,
    fromUser: false,
    total: tot,
    count: cnt,
    mode,
    note: cleanNote,
    cover: 'classic',
    status: 'open',
    slots,
    claims: [],
    pendingSchedule: [],
    screenPending: needsScreen,
    screenFailed: false,
    reacted: false,
  };
  if (!needsScreen) {
    rpObj.pendingSchedule = buildPendingScheduleForRedPacket(groupId, rpObj);
  }

  await withStoreLock(async () => {
    const allLogs = getFeixunLogs();
    if (!Array.isArray(allLogs[groupId])) allLogs[groupId] = [];
    allLogs[groupId].push({
      msgId: getNextMsgId(allLogs[groupId]),
      globalMsgId: generateUUID(),
      timestamp: Date.now(),
      gameTime: getCurrentGameTime(),
      isUser: false,
      senderName: senderKey,
      content: formatFeixunRedPacketTag({ total: tot, count: cnt, mode, note: cleanNote, status: 'open' }),
      type: 'redpacket',
      redpacket: rpObj,
      isInjected: false,
      injectedFloorId: null,
    });
    await saveFeixunLogs(allLogs);
  });

  if (uiState.currentChatChar === groupId) uiHooks.renderChatMessages(groupId, true);

  if (needsScreen) {
    enqueueGroupAvailabilityScreen(groupId, {
      priority: true,
      silent: false,
      reason: '群红包成员状态筛查',
      onDone: () => activateRedPacketClaimSchedule(groupId, rpId),
      onFail: () => markRedPacketScreenFailed(groupId, rpId),
    }).catch(() => {});
  } else if (rpObj.pendingSchedule.length > 0) {
    scheduleNextRedPacketTick(groupId, rpId);
  }
  return rpObj;
}

async function markRedPacketReacted(groupId, rpId) {
  await withStoreLock(async () => {
    const allLogs = getFeixunLogs();
    const item = (allLogs[groupId] || []).find((m) => m?.redpacket?.rpId === rpId);
    if (item?.redpacket) {
      item.redpacket.reacted = true;
      await saveFeixunLogs(allLogs);
    }
  });
}

export async function claimIncomingRedPacket(groupId, msgId) {
  await advancePendingRedPackets(groupId);
  let claimedAmount = 0;
  let rpSnap = null;
  let alreadyClaimed = false;
  let isEmpty = false;

  await withStoreLock(async () => {
    const allLogs = getFeixunLogs();
    const arr = allLogs[groupId] || [];
    const item = arr.find((m) => m && m.msgId === msgId && m.type === 'redpacket' && m.redpacket);
    if (!item) { isEmpty = true; return; }
    const rp = item.redpacket;
    if (rp.claims.some((c) => c.isUser)) {
      alreadyClaimed = true;
      rpSnap = { ...rp };
      return;
    }
    if (!Array.isArray(rp.slots) || rp.slots.length === 0) {
      rp.status = 'empty';
      item.content = formatFeixunRedPacketTag(rp);
      await saveFeixunLogs(allLogs);
      isEmpty = true;
      rpSnap = { ...rp };
      return;
    }
    claimedAmount = rp.slots.shift();
    rp.claims.push({
      key: '__USER__',
      name: getPlayerName(),
      isUser: true,
      amount: claimedAmount,
      time: getCurrentGameTime(),
      ts: Date.now(),
    });
    rp.status = rp.slots.length === 0 ? 'empty' : 'claimed';
    item.content = formatFeixunRedPacketTag(rp);
    appendPaymentSystemNotice(arr, `你领取了 ${rp.senderName} 的红包（${formatShellCredits(claimedAmount)} 贝币）`, getCurrentGameTime());
    await saveFeixunLogs(allLogs);
    rpSnap = { ...rp };
  });

  if (alreadyClaimed) return { ok: false, alreadyClaimed: true, redpacket: rpSnap };
  if (isEmpty || !claimedAmount) return { ok: false, empty: true, redpacket: rpSnap };

  const groupName = getFeixunGroups()?.[groupId]?.name || '群聊';
  await applyWalletTransaction({
    delta: claimedAmount,
    summary: `抢到「${groupName}」${rpSnap.senderName}的红包`,
    category: 'redpacket_in',
    counterpart: rpSnap.senderName,
    refId: rpSnap.rpId,
    mvuLine: `[群聊红包] 抢到「${groupName}」红包 | +${formatShellCredits(claimedAmount)}贝币 | 终端已入账`,
  });

  if (uiState.currentChatChar === groupId) uiHooks.renderChatMessages(groupId, true);
  if (rpSnap.slots.length === 0 && !rpSnap.reacted) {
    await markRedPacketReacted(groupId, rpSnap.rpId);
    triggerRedPacketGroupReaction(groupId, rpSnap);
  }
  return { ok: true, amount: claimedAmount, redpacket: rpSnap };
}

export async function advancePendingRedPackets(groupId) {
  if (!groupId || !groupId.startsWith('group_')) return;
  const now = Date.now();
  const toReact = [];
  let changed = false;

  await withStoreLock(async () => {
    const allLogs = getFeixunLogs();
    const arr = allLogs[groupId] || [];
    for (const item of arr) {
      const rp = item?.redpacket;
      if (!rp || rp.screenPending || rp.screenFailed || !Array.isArray(rp.slots) || !Array.isArray(rp.pendingSchedule)) continue;
      if (rp.slots.length === 0) {
        if (rp.status !== 'empty') {
          rp.status = 'empty';
          item.content = formatFeixunRedPacketTag(rp);
          changed = true;
        }
        continue;
      }
      let itemChanged = false;
      while (rp.pendingSchedule.length > 0 && rp.pendingSchedule[0].at <= now && rp.slots.length > 0) {
        const nextClaimer = rp.pendingSchedule.shift();
        if (rp.claims.some((c) => c.key === nextClaimer.key)) continue;
        const amt = rp.slots.shift();
        rp.claims.push({
          key: nextClaimer.key,
          name: nextClaimer.name,
          isUser: false,
          amount: amt,
          time: getCurrentGameTime(),
          ts: now,
        });
        appendPaymentSystemNotice(
          arr,
          rp.fromUser ? `${nextClaimer.name} 领取了你的红包` : `${nextClaimer.name} 领取了 ${rp.senderName} 的红包`,
          getCurrentGameTime()
        );
        itemChanged = true;
      }
      if (itemChanged) {
        if (rp.slots.length === 0) {
          rp.status = 'empty';
          rp.pendingSchedule = [];
        }
        const doneClaiming =
          rp.slots.length === 0 ||
          (rp.pendingSchedule.length === 0 && rp.claims.length > 0 && (rp.fromUser || rp.claims.some((c) => c.isUser)));
        if (doneClaiming && !rp.reacted) {
          rp.reacted = true;
          toReact.push({ ...rp, claims: rp.claims.slice() });
        }
        item.content = formatFeixunRedPacketTag(rp);
        changed = true;
      }
    }
    if (changed) await saveFeixunLogs(allLogs);
  });

  if (changed && uiState.currentChatChar === groupId) uiHooks.renderChatMessages(groupId, true);
  toReact.forEach((rp) => triggerRedPacketGroupReaction(groupId, rp));
}

function scheduleNextRedPacketTick(groupId, rpId) {
  const timerKey = `${groupId}|${rpId}`;
  if (activeRpTimers.has(timerKey)) {
    clearTimeout(activeRpTimers.get(timerKey));
    activeRpTimers.delete(timerKey);
  }
  if (uiState.disposed) return;
  const arr = getFeixunLogs()?.[groupId] || [];
  const item = arr.find((m) => m?.redpacket?.rpId === rpId);
  const rp = item?.redpacket;
  if (!rp || rp.screenPending || rp.screenFailed || !rp.slots?.length || !rp.pendingSchedule?.length) return;
  const delay = Math.max(250, rp.pendingSchedule[0].at - Date.now() + 80);
  const tid = setTimeout(async () => {
    activeRpTimers.delete(timerKey);
    if (uiState.disposed) return;
    await advancePendingRedPackets(groupId);
    scheduleNextRedPacketTick(groupId, rpId);
  }, delay);
  activeRpTimers.set(timerKey, tid);
}
