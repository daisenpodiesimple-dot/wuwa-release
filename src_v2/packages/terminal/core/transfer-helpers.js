/**
 * @file transfer-helpers.js
 * @description 飞讯收付款系统提示、表情清单与 AI 转账动作标签解析执行辅助
 */

import { formatFeixunTransferTag } from '../../../shared/contracts/feixun-log-format.js';
import { formatShellCredits } from '../../../shared/contracts/economy-constants.js';
import { FEIXUN_DB } from '../data/feixun-db.js';
import { generateUUID, getNextMsgId, notify } from './host-env.js';
import { withStoreLock } from './state.js';
import { calcMsgCount, getFeixunLogs, getFxGlobalConfig, saveFeixunLogs } from './storage-config.js';
import { fxNormalizeEmojiName } from './image-cache.js';
import { getCurrentGameTime, getDisplayName } from './time-quote.js';
import { shuffleArray } from './services/text-id-kit.js';
import { enqueueTask } from './task-queue.js';
import { isCharUnavailableToday } from './availability-store.js';
import { applyWalletTransaction, syncTransferGiftRecord } from './economy-wallet.js';

export function getEmojiListText() {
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

function parseAiTransferDirectives(aiText) {
  const re = /<tx_act\b([^>]*?)(?:\/>|>\s*<\/tx_act>)/gi;
  const cleaned = String(aiText || '').replace(re, '').trim();
  if (/\[自动回复\]/.test(cleaned)) return { cleaned, acts: [] };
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
  return { cleaned, acts };
}

export async function applyAiTransferActions(chatKey, aiText, { actorKey = '' } = {}) {
  const { cleaned, acts } = parseAiTransferDirectives(aiText);
  if (acts.length === 0) return cleaned;

  const isGroup = String(chatKey || '').startsWith('group_');
  const effectiveActorKey = isGroup ? String(actorKey || '').trim() : chatKey;
  if (isGroup && !effectiveActorKey) return cleaned;
  const actorDisplayName = getDisplayName(effectiveActorKey);

  for (const act of acts) {
    let targetMsg = null;
    await withStoreLock(async () => {
      const allLogs = getFeixunLogs();
      const arr = allLogs[chatKey] || [];
      const item = arr.find((x) => {
        if (x?.type !== 'transfer' || !x.transfer || x.transfer.status !== 'pending') return false;
        if (act.txId && x.transfer.txId !== act.txId) return false;
        if (isGroup) return x.transfer.targetKey === effectiveActorKey;
        return Boolean(x.transfer.fromUser) && (!x.transfer.targetKey || x.transfer.targetKey === chatKey);
      });
      if (!item) return;
      const nextSt = act.action === 'refund' ? 'refunded' : 'accepted';
      item.transfer.status = nextSt;
      item.transfer.settledAt = Date.now();
      item.content = formatFeixunTransferTag({
        amount: item.transfer.amount,
        note: item.transfer.note,
        status: nextSt,
        targetName: isGroup ? (item.transfer.targetName || actorDisplayName) : '',
      });
      const senderLabel = item.transfer.senderName || getDisplayName(item.transfer.senderKey || item.senderName);
      const noticeText = item.transfer.fromUser
        ? (nextSt === 'refunded'
          ? `${actorDisplayName} 退还了你的转账（${formatShellCredits(item.transfer.amount)} 贝币）`
          : `${actorDisplayName} 已收款（${formatShellCredits(item.transfer.amount)} 贝币）`)
        : (nextSt === 'refunded'
          ? `${actorDisplayName} 退还了 ${senderLabel} 的转账（${formatShellCredits(item.transfer.amount)} 贝币）`
          : `${actorDisplayName} 收取了 ${senderLabel} 的转账（${formatShellCredits(item.transfer.amount)} 贝币）`);
      appendPaymentSystemNotice(arr, noticeText, getCurrentGameTime());
      await saveFeixunLogs(allLogs);
      targetMsg = { ...item.transfer, msgId: item.msgId, status: nextSt };
    });

    if (targetMsg && targetMsg.status === 'refunded' && targetMsg.fromUser) {
      if (targetMsg.mvuGiftKey) {
        const giftTargetKey =
          targetMsg.targetKey && targetMsg.targetKey !== '__USER__' ? targetMsg.targetKey : effectiveActorKey;
        await syncTransferGiftRecord({
          roleKeys: [giftTargetKey, targetMsg.targetName || getDisplayName(giftTargetKey)],
          op: 'remove',
          giftKey: targetMsg.mvuGiftKey,
        });
      }
      const refundRes = await applyWalletTransaction({
        delta: targetMsg.amount,
        summary: `${actorDisplayName}退还转账`,
        category: 'transfer_refund',
        counterpart: actorDisplayName,
        chatKey,
        refId: targetMsg.txId,
        mvuLine: `[飞讯退款] ${actorDisplayName}退还转账 | +${formatShellCredits(targetMsg.amount)}贝币 | 终端已退回`,
      });
      if (refundRes?.mvuLine) {
        await withStoreLock(async () => {
          const allLogs = getFeixunLogs();
          const hit = (allLogs[chatKey] || []).find((x) => x && x.msgId === targetMsg.msgId && x.transfer);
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

export function dispatchGroupTransferReplyTasks({
  chatKey,
  group,
  userName,
  targetKey,
  targetName,
  amt,
  cleanNote,
  txId,
  gameTime,
  batchIds,
}) {
  const config = getFxGlobalConfig();
  const emojiListText = getEmojiListText();
  const otherAvail = (group.members || []).filter(
    (m) => m && m !== userName && m !== targetKey && !isCharUnavailableToday(m)
  );
  const maxResp = Math.max(1, Number(config.group_responder_max) || 2);
  const hasSpoken = [userName];
  if (!isCharUnavailableToday(targetKey)) {
    const bystanders =
      maxResp > 1 && otherAvail.length > 0
        ? shuffleArray(otherAvail).slice(0, Math.floor(Math.random() * 2))
        : [];
    const queue = [targetKey, ...bystanders];
    queue.forEach((sp) => hasSpoken.push(sp));
    const hint = `${userName}刚才在群里定向向你转账了 ${formatShellCredits(amt)} 贝币${cleanNote ? `（备注：${cleanNote}）` : ''}（订单 ${txId}，待处理）。`;
    queue.forEach((sp, idx) => {
      enqueueTask({
        type: 'group',
        charKey: chatKey,
        payload: {
          charKey: chatKey,
          currentSpeaker: sp,
          gameTime,
          groupInfo: group,
          emojiListText,
          msgCount: calcMsgCount(config, true),
          hasSpoken,
          batchIds,
          ...(idx === 0 ? { paymentHint: hint } : {}),
        },
      });
    });
  } else {
    notify('info', `${targetName} 当前暂不可联络，转账将保留为待收款`);
    if (otherAvail.length > 0) {
      const watcher = shuffleArray(otherAvail)[0];
      hasSpoken.push(watcher);
      enqueueTask({
        type: 'group',
        charKey: chatKey,
        payload: {
          charKey: chatKey,
          currentSpeaker: watcher,
          gameTime,
          groupInfo: group,
          emojiListText,
          msgCount: calcMsgCount(config, true),
          hasSpoken,
          batchIds,
        },
      });
    }
  }
}
