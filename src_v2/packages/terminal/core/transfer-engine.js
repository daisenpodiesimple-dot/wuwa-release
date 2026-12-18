/**
 * @file transfer-engine.js
 * @description 飞讯私聊与群聊定向双向转账（玩家转出、正文/AI 转入待收、角色 AI 收款/自动退款）
 */

import { withChatMutation } from './chat-mutation-guard.js';
import { formatFeixunTransferTag } from '../../../shared/contracts/feixun-log-format.js';
import { formatShellCredits } from '../../../shared/contracts/economy-constants.js';
import { generateUUID, getNextMsgId, getPlayerName, notify } from './host-env.js';
import { uiHooks, uiState, withStoreLock } from './state.js';
import {
  calcMsgCount,
  fxPurgePendingLogs,
  getFeixunGroups,
  getFeixunLogs,
  getFxGlobalConfig,
  getUnreadCounts,
  persistShrunkFeixunState,
  saveFeixunLogs,
  saveUnreadCounts,
} from './storage-config.js';
import { fxResolveSignature, getCurrentGameTime, getDisplayName } from './time-quote.js';
import { enqueueTask } from './task-queue.js';
import { fxConsumeQuietPending } from './send-engine.js';
import { emitLocalAutoReply, isCharUnavailableToday } from './availability-store.js';
import {
  applyWalletTransaction, rollbackAndEraseLedgerEntries, syncTransferGiftRecord,
} from './economy-wallet.js';
import { deletePhysicalFeixunMessages } from './physical-sync.js';
import { dispatchFeixunSync } from './worldbook-sync.js';
import {
  appendPaymentSystemNotice, applyAiTransferActions, dispatchGroupTransferReplyTasks, getEmojiListText,
} from './transfer-helpers.js';

export { appendPaymentSystemNotice, applyAiTransferActions };

const settlingTransferKeys = new Set();

export async function sendPlayerTransfer(chatKey, amount, note = '', options = {}) {
  const amt = Math.round(Number(amount) || 0);
  if (!chatKey || amt <= 0) return { ok: false, reason: '转账参数无效' };

  const isGroup = String(chatKey).startsWith('group_');
  const userName = getPlayerName();
  let group = null;
  let targetKey = chatKey;
  if (isGroup) {
    group = getFeixunGroups()?.[chatKey];
    if (!group) return { ok: false, reason: '未找到该群聊' };
    targetKey = String(options?.targetKey || '').trim();
    const validMembers = (group.members || []).filter((m) => m && m !== userName && m !== '__USER__');
    if (!targetKey || !validMembers.includes(targetKey)) {
      return { ok: false, reason: '请选择群内收款成员' };
    }
  }
  const targetName = getDisplayName(targetKey);
  const cleanNote = String(note || '').trim();
  const txId = `tx_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

  const res = await applyWalletTransaction({
    delta: -amt,
    summary: isGroup
      ? `群聊「${group.name}」转账给${targetName}${cleanNote ? `(${cleanNote})` : ''}`
      : `转账给${targetName}${cleanNote ? `(${cleanNote})` : ''}`,
    category: 'transfer_out',
    counterpart: targetName,
    chatKey,
    refId: txId,
    mvuLine: isGroup
      ? `[群聊转账] 在「${group.name}」转给${targetName}${cleanNote ? `(${cleanNote})` : ''} | -${formatShellCredits(amt)}贝币 | 终端已扣款`
      : `[飞讯转账] 转给${targetName}${cleanNote ? `(${cleanNote})` : ''} | -${formatShellCredits(amt)}贝币 | 终端已扣款`,
  });
  if (!res.ok) return res;

  const gameTime = getCurrentGameTime();
  const dayMatch = String(gameTime || '').match(/(\d+月\d+日)/);
  const shortDay = dayMatch ? dayMatch[1] : '近期';
  const giftKey = `飞讯转账(${formatShellCredits(amt)}贝币·${shortDay})`;
  const giftVal = `通过飞讯转赠 ${formatShellCredits(amt)} 贝币${cleanNote ? `（备注：${cleanNote}）` : ''}`;
  let syncedGiftKey = '';
  try {
    syncedGiftKey = await syncTransferGiftRecord({
      roleKeys: [targetKey, targetName],
      op: 'add',
      giftKey,
      giftValue: giftVal,
    });

    const entry = {
      msgId: '',
      globalMsgId: generateUUID(),
      timestamp: Date.now(),
      gameTime,
      isUser: true,
      senderName: userName,
      content: formatFeixunTransferTag({
        amount: amt,
        note: cleanNote,
        status: 'pending',
        targetName: isGroup ? targetName : '',
      }),
      type: 'transfer',
      transfer: {
        txId,
        isGroup,
        senderKey: '__USER__',
        senderName: userName,
        targetKey,
        targetName,
        amount: amt,
        note: cleanNote,
        status: 'pending',
        fromUser: true,
        mvuLedgerLines: res.mvuLine ? [res.mvuLine] : [],
        mvuGiftKey: typeof syncedGiftKey === 'string' ? syncedGiftKey : '',
      },
      isInjected: false,
      injectedFloorId: null,
    };

    await withStoreLock(async () => {
      const allLogs = getFeixunLogs();
      if (!Array.isArray(allLogs[chatKey])) allLogs[chatKey] = [];
      entry.msgId = getNextMsgId(allLogs[chatKey]);
      allLogs[chatKey].push(entry);
      await saveFeixunLogs(allLogs);
    });
    const quietBatchIds = fxConsumeQuietPending(chatKey).map((item) => item.globalMsgId);
    const batchIds = [...quietBatchIds, entry.globalMsgId];
    if (uiState.currentChatChar === chatKey) uiHooks.renderChatMessages(chatKey, true);

    if (!isGroup) {
      if (isCharUnavailableToday(chatKey)) {
        await emitLocalAutoReply(chatKey);
        return { ok: true, balance: res.balance, txId };
      }
      const config = getFxGlobalConfig();
      enqueueTask({
        type: 'private',
        charKey: chatKey,
        payload: {
          charKey: chatKey,
          userName,
          gameTime,
          displayName: targetName,
          charSignature: fxResolveSignature(chatKey) || '无',
          msgCount: calcMsgCount(config, false),
          emojiListText: getEmojiListText(),
          batchIds,
          paymentHint: `${userName}刚才通过飞讯向你转账了 ${formatShellCredits(amt)} 贝币${cleanNote ? `（备注：${cleanNote}）` : ''}（订单 ${txId}，待处理）。`,
        },
      });
      return { ok: true, balance: res.balance, txId };
    }

    dispatchGroupTransferReplyTasks({
      chatKey, group, userName, targetKey, targetName, amt, cleanNote, txId, gameTime, batchIds,
    });
    return { ok: true, balance: res.balance, txId };
  } catch (err) {
    console.error('[终端] 转账落盘异常，已回滚贝币:', err);
    await rollbackAndEraseLedgerEntries({
      delta: amt,
      allowClamp: false,
      refIds: [txId],
      ledgerLines: res.mvuLine ? [res.mvuLine] : [],
      giftRemovals: typeof syncedGiftKey === 'string' && syncedGiftKey ? [{ roleKeys: [targetKey, targetName], giftKey: syncedGiftKey }] : [],
    }).catch(() => {});
    return { ok: false, reason: '转账写入失败，已自动退回贝币' };
  }
}

export async function createIncomingTransfer(chatKey, amount, note = '', meta = {}) {
  const amt = Math.round(Number(amount) || 0);
  if (!chatKey || amt <= 0) return null;
  const isGroup = String(chatKey).startsWith('group_');
  const senderKey = isGroup ? String(meta.senderKey || '').trim() : chatKey;
  if (isGroup && !senderKey) return null;

  const userName = getPlayerName();
  const rawTarget = isGroup ? String(meta.targetKey || '__USER__').trim() : '__USER__';
  const targetIsUser = !rawTarget || rawTarget === '__USER__' || rawTarget === userName;
  const targetKey = targetIsUser ? '__USER__' : rawTarget;
  const senderName = getDisplayName(senderKey);
  const targetName = targetIsUser ? userName : getDisplayName(targetKey);
  const txId = meta.txId || `tx_in_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const cleanNote = String(note || '').trim();
  const gameTime = meta.gameTime || getCurrentGameTime();
  let created = null;

  await withStoreLock(async () => {
    const allLogs = getFeixunLogs();
    if (!Array.isArray(allLogs[chatKey])) allLogs[chatKey] = [];
    if (meta.mainlineHash && allLogs[chatKey].some((m) => m?.mainlineHash === meta.mainlineHash)) return;
    const entry = {
      msgId: getNextMsgId(allLogs[chatKey]),
      globalMsgId: generateUUID(),
      timestamp: Date.now(),
      gameTime,
      isUser: false,
      senderName: isGroup ? senderKey : senderName,
      content: formatFeixunTransferTag({
        amount: amt,
        note: cleanNote,
        status: 'pending',
        targetName: isGroup ? targetName : '',
      }),
      type: 'transfer',
      transfer: {
        txId,
        isGroup,
        senderKey,
        senderName,
        targetKey,
        targetName,
        amount: amt,
        note: cleanNote,
        status: 'pending',
        fromUser: false,
      },
      isInjected: Boolean(meta.source === 'main'),
      injectedFloorId: meta.floorId ?? null,
      source: meta.source || 'feixun',
      sourceFloor: meta.floorId ?? null,
      mainlineHash: meta.mainlineHash || '',
    };
    allLogs[chatKey].push(entry);
    await saveFeixunLogs(allLogs);
    created = entry;
  });

  if (created) {
    if (uiState.currentChatChar === chatKey) {
      uiHooks.renderChatMessages(chatKey, true);
    } else if (!isGroup || targetIsUser) {
      const unreads = getUnreadCounts();
      unreads[chatKey] = (unreads[chatKey] || 0) + 1;
      await saveUnreadCounts(unreads);
      uiHooks.buildContactList();
      uiHooks.updateFloatingBallBadge();
      const groupName = isGroup ? (getFeixunGroups()?.[chatKey]?.name || '群聊') : '';
      uiHooks.showBallNotify?.({
        kind: 'message',
        title: isGroup ? groupName : senderName,
        body: isGroup
          ? `${senderName} 向你转账 ${formatShellCredits(amt)} 贝币`
          : `向你转账 ${formatShellCredits(amt)} 贝币`,
        targetType: 'chat',
        targetKey: chatKey,
      });
    }
  }
  return created;
}

export async function createIncomingGroupTransfer(groupId, senderKey, targetKey, amount, note = '', meta = {}) {
  if (!groupId || !String(groupId).startsWith('group_') || !senderKey) return null;
  return createIncomingTransfer(groupId, amount, note, { ...meta, senderKey, targetKey });
}

export async function settleIncomingTransfer(charKey, msgId, action = 'accept') {
  return withChatMutation(charKey, () => settleIncomingTransferImpl(charKey, msgId, action));
}

async function settleIncomingTransferImpl(charKey, msgId, action = 'accept') {
  if (!charKey || !msgId) return { ok: false, reason: '转账参数无效' };
  const lockKey = `${charKey}::${msgId}`;
  if (settlingTransferKeys.has(lockKey)) {
    return { ok: false, reason: '转账处理中，请勿重复操作' };
  }
  settlingTransferKeys.add(lockKey);
  try {
    let targetTransfer = null;
    await withStoreLock(async () => {
      const logs = getFeixunLogs()?.[charKey] || [];
      const found = logs.find((m) => m && m.msgId === msgId && m.type === 'transfer' && m.transfer);
      const isTargetUser = !found?.transfer?.targetKey || found.transfer.targetKey === '__USER__';
      if (!found || found.transfer.fromUser || !isTargetUser || found.transfer.status !== 'pending') return;
      targetTransfer = { ...found.transfer };
    });
    if (!targetTransfer) {
      return { ok: false, reason: '该转账已处理' };
    }

    const senderLabel = targetTransfer.senderName || getDisplayName(targetTransfer.senderKey || charKey);
    const nextStatus = action === 'refund' ? 'refunded' : 'accepted';
    let walletRes = null;
    if (nextStatus === 'accepted') {
      walletRes = await applyWalletTransaction({
        delta: targetTransfer.amount,
        summary: `${targetTransfer.isGroup ? '群聊' : ''}收取${senderLabel}的转账${targetTransfer.note ? `(${targetTransfer.note})` : ''}`,
        category: 'transfer_in',
        counterpart: senderLabel,
        chatKey: charKey,
        refId: targetTransfer.txId,
        mvuLine: `[飞讯收款] 收取${senderLabel}转账 | +${formatShellCredits(targetTransfer.amount)}贝币 | 终端已入账`,
      });
      if (!walletRes?.ok) return walletRes || { ok: false, reason: '入账失败' };
    }

    let committed = false;
    try {
      await withStoreLock(async () => {
        const allLogs = getFeixunLogs();
        const arr = allLogs[charKey] || [];
        const item = arr.find((m) => m && m.msgId === msgId && m.transfer);
        const isTargetUser = !item?.transfer?.targetKey || item.transfer.targetKey === '__USER__';
        if (!item || item.transfer.fromUser || !isTargetUser || item.transfer.status !== 'pending') return;
        item.transfer.status = nextStatus;
        item.transfer.settledAt = Date.now();
        if (walletRes?.mvuLine) {
          if (!Array.isArray(item.transfer.mvuLedgerLines)) item.transfer.mvuLedgerLines = [];
          item.transfer.mvuLedgerLines.push(walletRes.mvuLine);
        }
        item.content = formatFeixunTransferTag({
          amount: item.transfer.amount,
          note: item.transfer.note,
          status: nextStatus,
          targetName: item.transfer.isGroup ? (item.transfer.targetName || getPlayerName()) : '',
        });
        appendPaymentSystemNotice(
          arr,
          nextStatus === 'accepted'
            ? `你已收取 ${senderLabel} 的转账（${formatShellCredits(item.transfer.amount)} 贝币）`
            : `你已退还 ${senderLabel} 的转账（${formatShellCredits(item.transfer.amount)} 贝币）`,
          getCurrentGameTime()
        );
        await saveFeixunLogs(allLogs);
        committed = true;
      });
    } finally {
      if (!committed && nextStatus === 'accepted' && walletRes?.ok) {
        await rollbackAndEraseLedgerEntries({
          delta: -targetTransfer.amount,
          allowClamp: true,
          refIds: targetTransfer.txId ? [targetTransfer.txId] : [],
          ledgerLines: walletRes.mvuLine ? [walletRes.mvuLine] : [],
        }).catch(() => {});
      }
    }
    if (!committed) return { ok: false, reason: '该转账已处理' };

    if (uiState.currentChatChar === charKey) uiHooks.renderChatMessages(charKey, true);
    notify('success', nextStatus === 'accepted' ? `已收款 ${formatShellCredits(targetTransfer.amount)} 贝币` : '已退还转账');
    return { ok: true, status: nextStatus };
  } finally {
    settlingTransferKeys.delete(lockKey);
  }
}

export async function cancelOutgoingTransfer(charKey, msgId) {
  return withChatMutation(charKey, () => cancelOutgoingTransferImpl(charKey, msgId));
}

async function cancelOutgoingTransferImpl(charKey, msgId) {
  let found = null;
  await withStoreLock(async () => {
    const allLogs = getFeixunLogs();
    const arr = allLogs[charKey] || [];
    const hit = arr.find((m) => m && m.msgId === msgId && m.type === 'transfer' && m.transfer);
    if (!hit || !hit.transfer.fromUser || hit.transfer.status !== 'pending') return;
    found = { ...hit, transfer: { ...hit.transfer } };
    fxPurgePendingLogs(charKey, new Set([msgId]));
    allLogs[charKey] = arr.filter((m) => m && m.msgId !== msgId);
    await persistShrunkFeixunState(allLogs);
  });
  if (!found) {
    return { ok: false, reason: '该转账已处理' };
  }
  const tx = found.transfer;
  const giftTargetKey = tx.targetKey && tx.targetKey !== '__USER__' ? tx.targetKey : charKey;
  const giftTargetName = tx.targetName || getDisplayName(giftTargetKey);

  try {
    await deletePhysicalFeixunMessages(charKey, [found]);
  } catch { /* ignore */ }

  await rollbackAndEraseLedgerEntries({
    delta: tx.amount,
    allowClamp: false,
    refIds: tx.txId ? [tx.txId] : [],
    ledgerLines: Array.isArray(tx.mvuLedgerLines) ? tx.mvuLedgerLines : [],
    giftRemovals: tx.mvuGiftKey ? [{ roleKeys: [giftTargetKey, giftTargetName], giftKey: tx.mvuGiftKey }] : [],
  });

  try {
    await dispatchFeixunSync();
  } catch { /* ignore */ }

  if (uiState.currentChatChar === charKey) uiHooks.renderChatMessages(charKey, false);
  notify('success', `已撤回转账并恢复 ${formatShellCredits(tx.amount)} 贝币`);
  return { ok: true };
}
