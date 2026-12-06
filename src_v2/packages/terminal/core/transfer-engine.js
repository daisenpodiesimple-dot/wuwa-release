/**
 * @file transfer-engine.js
 * @description 飞讯私聊双向转账（玩家转出、正文/AI 转入待玩家自收、角色 AI 收款/自动退款）
 */

import { formatFeixunTransferTag } from '../../../shared/contracts/feixun-log-format.js';
import { formatShellCredits } from '../../../shared/contracts/economy-constants.js';
import { FEIXUN_DB } from '../data/feixun-db.js';
import { generateUUID, getNextMsgId, getPlayerName, notify } from './host-env.js';
import { uiHooks, uiState, withStoreLock } from './state.js';
import {
  calcMsgCount,
  getFeixunLogs,
  getFxGlobalConfig,
  getUnreadCounts,
  saveFeixunLogs,
  saveUnreadCounts,
} from './storage-config.js';
import { fxNormalizeEmojiName } from './image-cache.js';
import { fxResolveSignature, getCurrentGameTime, getDisplayName } from './time-quote.js';
import { enqueueTask } from './task-queue.js';
import { emitLocalAutoReply, isCharUnavailableToday } from './availability-store.js';
import {
  applyWalletTransaction,
  rollbackAndEraseLedgerEntries,
  syncTransferGiftRecord,
} from './economy-wallet.js';
import { deletePhysicalFeixunMessages } from './physical-sync.js';
import { dispatchFeixunSync } from './worldbook-sync.js';

const settlingTransferKeys = new Set();

function getEmojiListText() {
  return Object.keys(FEIXUN_DB.emojis).map((k) => `[表情: ${fxNormalizeEmojiName(k)}]`).join('、');
}

export function appendPaymentSystemNotice(logsArr, text, gameTime, extra = null) {
  logsArr.push({
    msgId: getNextMsgId(logsArr),
    globalMsgId: generateUUID(),
    timestamp: Date.now(),
    gameTime: gameTime || getCurrentGameTime(),
    isUser: false,
    senderName: '系统',
    content: text,
    type: 'poke',
    isInjected: false,
    injectedFloorId: null,
    ...(extra && typeof extra === 'object' ? extra : {}),
  });
}

export async function sendPlayerTransfer(charKey, amount, note = '') {
  const amt = Math.round(Number(amount) || 0);
  if (!charKey || charKey.startsWith('group_') || amt <= 0) {
    return { ok: false, reason: '转账参数无效' };
  }
  const displayName = getDisplayName(charKey);
  const cleanNote = String(note || '').trim();
  const txId = `tx_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

  const res = await applyWalletTransaction({
    delta: -amt,
    summary: `转账给${displayName}${cleanNote ? `(${cleanNote})` : ''}`,
    category: 'transfer_out',
    counterpart: displayName,
    refId: txId,
    mvuLine: `[飞讯转账] 转给${displayName}${cleanNote ? `(${cleanNote})` : ''} | -${formatShellCredits(amt)}贝币 | 终端已扣款`,
  });
  if (!res.ok) return res;

  const userName = getPlayerName();
  const gameTime = getCurrentGameTime();
  const dayMatch = String(gameTime || '').match(/(\d+月\d+日)/);
  const shortDay = dayMatch ? dayMatch[1] : '近期';
  const giftKey = `飞讯转账(${formatShellCredits(amt)}贝币·${shortDay})`;
  const giftVal = `通过飞讯转赠 ${formatShellCredits(amt)} 贝币${cleanNote ? `（备注：${cleanNote}）` : ''}`;
  let syncedGiftKey = '';
  try {
    syncedGiftKey = await syncTransferGiftRecord({
      roleKeys: [charKey, displayName],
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
      content: formatFeixunTransferTag({ amount: amt, note: cleanNote, status: 'pending' }),
      type: 'transfer',
      transfer: {
        txId,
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
      if (!Array.isArray(allLogs[charKey])) allLogs[charKey] = [];
      entry.msgId = getNextMsgId(allLogs[charKey]);
      allLogs[charKey].push(entry);
      await saveFeixunLogs(allLogs);
    });
    uiHooks.renderChatMessages(charKey, true);

    if (isCharUnavailableToday(charKey)) {
      await emitLocalAutoReply(charKey);
      return { ok: true, balance: res.balance, txId };
    }

    const config = getFxGlobalConfig();
    enqueueTask({
      type: 'private',
      charKey,
      payload: {
        charKey,
        userName,
        gameTime,
        displayName,
        charSignature: fxResolveSignature(charKey) || '无',
        msgCount: calcMsgCount(config, false),
        emojiListText: getEmojiListText(),
        batchIds: [entry.globalMsgId],
        paymentHint: `${userName}刚才通过飞讯向你转账了 ${formatShellCredits(amt)} 贝币${cleanNote ? `（备注：${cleanNote}）` : ''}。请按你的人设与关系自然回应；并在回复末尾附加 <tx_act id="${txId}" action="accept"/>（收下）或 <tx_act id="${txId}" action="refund"/>（退还）。`,
      },
    });
    return { ok: true, balance: res.balance, txId };
  } catch (err) {
    console.error('[终端] 转账落盘异常，已回滚贝币:', err);
    await rollbackAndEraseLedgerEntries({
      delta: amt,
      allowClamp: false,
      refIds: [txId],
      ledgerLines: res.mvuLine ? [res.mvuLine] : [],
      giftRemovals: typeof syncedGiftKey === 'string' && syncedGiftKey ? [{ roleKeys: [charKey, displayName], giftKey: syncedGiftKey }] : [],
    }).catch(() => {});
    return { ok: false, reason: '转账写入失败，已自动退回贝币' };
  }
}

export async function createIncomingTransfer(charKey, amount, note = '', meta = {}) {
  const amt = Math.round(Number(amount) || 0);
  if (!charKey || charKey.startsWith('group_') || amt <= 0) return null;
  const txId = meta.txId || `tx_in_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const cleanNote = String(note || '').trim();
  const displayName = getDisplayName(charKey);
  const gameTime = meta.gameTime || getCurrentGameTime();
  let created = null;

  await withStoreLock(async () => {
    const allLogs = getFeixunLogs();
    if (!Array.isArray(allLogs[charKey])) allLogs[charKey] = [];
    if (meta.mainlineHash && allLogs[charKey].some((m) => m?.mainlineHash === meta.mainlineHash)) return;
    const entry = {
      msgId: getNextMsgId(allLogs[charKey]),
      globalMsgId: generateUUID(),
      timestamp: Date.now(),
      gameTime,
      isUser: false,
      senderName: displayName,
      content: formatFeixunTransferTag({ amount: amt, note: cleanNote, status: 'pending' }),
      type: 'transfer',
      transfer: { txId, amount: amt, note: cleanNote, status: 'pending', fromUser: false },
      isInjected: Boolean(meta.source === 'main'),
      injectedFloorId: meta.floorId ?? null,
      source: meta.source || 'feixun',
      sourceFloor: meta.floorId ?? null,
      mainlineHash: meta.mainlineHash || '',
    };
    allLogs[charKey].push(entry);
    await saveFeixunLogs(allLogs);
    created = entry;
  });

  if (created) {
    if (uiState.currentChatChar === charKey) {
      uiHooks.renderChatMessages(charKey, true);
    } else {
      const unreads = getUnreadCounts();
      unreads[charKey] = (unreads[charKey] || 0) + 1;
      await saveUnreadCounts(unreads);
      uiHooks.buildContactList();
      uiHooks.updateFloatingBallBadge();
      uiHooks.showBallNotify?.({
        kind: 'message',
        title: getDisplayName(charKey),
        body: `向你转账 ${formatShellCredits(amt)} 贝币`,
        targetType: 'chat',
        targetKey: charKey,
      });
    }
  }
  return created;
}

export async function settleIncomingTransfer(charKey, msgId, action = 'accept') {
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
      if (!found || found.transfer.fromUser || found.transfer.status !== 'pending') return;
      targetTransfer = { ...found.transfer };
    });
    if (!targetTransfer) {
      return { ok: false, reason: '该转账已处理' };
    }

    const displayName = getDisplayName(charKey);
    const nextStatus = action === 'refund' ? 'refunded' : 'accepted';
    let walletRes = null;
    if (nextStatus === 'accepted') {
      walletRes = await applyWalletTransaction({
        delta: targetTransfer.amount,
        summary: `收取${displayName}的转账${targetTransfer.note ? `(${targetTransfer.note})` : ''}`,
        category: 'transfer_in',
        counterpart: displayName,
        refId: targetTransfer.txId,
        mvuLine: `[飞讯收款] 收取${displayName}转账 | +${formatShellCredits(targetTransfer.amount)}贝币 | 终端已入账`,
      });
      if (!walletRes?.ok) return walletRes || { ok: false, reason: '入账失败' };
    }

    let committed = false;
    try {
      await withStoreLock(async () => {
        const allLogs = getFeixunLogs();
        const arr = allLogs[charKey] || [];
        const item = arr.find((m) => m && m.msgId === msgId && m.transfer);
        if (!item || item.transfer.fromUser || item.transfer.status !== 'pending') return;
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
        });
        appendPaymentSystemNotice(
          arr,
          nextStatus === 'accepted'
            ? `你已收取 ${displayName} 的转账（${formatShellCredits(item.transfer.amount)} 贝币）`
            : `你已退还 ${displayName} 的转账（${formatShellCredits(item.transfer.amount)} 贝币）`,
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
  let found = null;
  await withStoreLock(async () => {
    const allLogs = getFeixunLogs();
    const arr = allLogs[charKey] || [];
    const hit = arr.find((m) => m && m.msgId === msgId && m.type === 'transfer' && m.transfer);
    if (!hit || !hit.transfer.fromUser || hit.transfer.status !== 'pending') return;
    found = { ...hit, transfer: { ...hit.transfer } };
    allLogs[charKey] = arr.filter((m) => m && m.msgId !== msgId);
    await saveFeixunLogs(allLogs);
  });
  if (!found) {
    return { ok: false, reason: '该转账已处理' };
  }
  const tx = found.transfer;
  const displayName = getDisplayName(charKey);

  try {
    await deletePhysicalFeixunMessages(charKey, [found]);
  } catch { /* ignore */ }

  await rollbackAndEraseLedgerEntries({
    delta: tx.amount,
    allowClamp: false,
    refIds: tx.txId ? [tx.txId] : [],
    ledgerLines: Array.isArray(tx.mvuLedgerLines) ? tx.mvuLedgerLines : [],
    giftRemovals: tx.mvuGiftKey ? [{ roleKeys: [charKey, displayName], giftKey: tx.mvuGiftKey }] : [],
  });

  try {
    await dispatchFeixunSync();
  } catch { /* ignore */ }

  if (uiState.currentChatChar === charKey) uiHooks.renderChatMessages(charKey, false);
  notify('success', `已撤回转账并恢复 ${formatShellCredits(tx.amount)} 贝币`);
  return { ok: true };
}

export async function applyAiTransferActions(charKey, aiText) {
  const re = /<tx_act\b([^>]*?)(?:\/>|>\s*<\/tx_act>)/gi;
  const cleaned = String(aiText || '').replace(re, '').trim();
  if (/\[自动回复\]/.test(cleaned)) return cleaned;
  const acts = [];
  let m;
  while ((m = re.exec(String(aiText || ''))) !== null) {
    const attrs = m[1] || '';
    const idM = attrs.match(/id\s*=\s*["']([^"']+)["']/i);
    const actM = attrs.match(/action\s*=\s*["'](accept|refund|reject|return|decline)["']/i);
    if (actM) {
      const rawAct = actM[1].toLowerCase();
      acts.push({ txId: idM ? idM[1].trim() : '', action: rawAct === 'accept' ? 'accept' : 'refund' });
    }
  }
  const curLogs = getFeixunLogs()?.[charKey] || [];
  const pendingOut = curLogs.filter((x) => x?.type === 'transfer' && x.transfer?.fromUser && x.transfer.status === 'pending');
  if (acts.length === 0 && pendingOut.length > 0) {
    const looksLikeRefuse =
      /(?:退回|退还|还给你|不能收|我不能要|不收你的|不用转|别给我转|不需要这钱|还是你自己留着)/.test(cleaned) &&
      !/(?:收下|谢谢|那我收|笑纳|就不客气)/.test(cleaned);
    if (looksLikeRefuse) {
      acts.push({ txId: pendingOut[pendingOut.length - 1].transfer.txId, action: 'refund' });
    }
  }

  const displayName = getDisplayName(charKey);
  for (const act of acts) {
    let targetMsg = null;
    await withStoreLock(async () => {
      const allLogs = getFeixunLogs();
      const arr = allLogs[charKey] || [];
      const item = arr.find(
        (x) =>
          x?.type === 'transfer' &&
          x.transfer?.fromUser &&
          x.transfer.status === 'pending' &&
          (!act.txId || x.transfer.txId === act.txId)
      );
      if (!item) return;
      const nextSt = act.action === 'refund' ? 'refunded' : 'accepted';
      item.transfer.status = nextSt;
      item.transfer.settledAt = Date.now();
      item.content = formatFeixunTransferTag({
        amount: item.transfer.amount,
        note: item.transfer.note,
        status: nextSt,
      });
      appendPaymentSystemNotice(
        arr,
        nextSt === 'refunded'
          ? `${displayName} 退还了你的转账（${formatShellCredits(item.transfer.amount)} 贝币）`
          : `${displayName} 已收款（${formatShellCredits(item.transfer.amount)} 贝币）`,
        getCurrentGameTime()
      );
      await saveFeixunLogs(allLogs);
      targetMsg = { ...item.transfer, msgId: item.msgId, status: nextSt };
    });

    if (targetMsg && targetMsg.status === 'refunded') {
      if (targetMsg.mvuGiftKey) {
        await syncTransferGiftRecord({
          roleKeys: [charKey, displayName],
          op: 'remove',
          giftKey: targetMsg.mvuGiftKey,
        });
      }
      const refundRes = await applyWalletTransaction({
        delta: targetMsg.amount,
        summary: `${displayName}退还转账`,
        category: 'transfer_refund',
        counterpart: displayName,
        refId: targetMsg.txId,
        mvuLine: `[飞讯退款] ${displayName}退还转账 | +${formatShellCredits(targetMsg.amount)}贝币 | 终端已退回`,
      });
      if (refundRes?.mvuLine) {
        await withStoreLock(async () => {
          const allLogs = getFeixunLogs();
          const hit = (allLogs[charKey] || []).find((x) => x && x.msgId === targetMsg.msgId && x.transfer);
          if (hit) {
            if (!Array.isArray(hit.transfer.mvuLedgerLines)) hit.transfer.mvuLedgerLines = [];
            hit.transfer.mvuLedgerLines.push(refundRes.mvuLine);
            await saveFeixunLogs(allLogs);
          }
        });
      }
    }
  }
  return cleaned;
}
