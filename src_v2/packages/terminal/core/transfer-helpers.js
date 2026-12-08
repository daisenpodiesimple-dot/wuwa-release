/**
 * @file transfer-helpers.js
 * @description 飞讯收付款系统提示、表情清单与 AI 转账动作标签解析执行辅助
 */

import { formatFeixunTransferTag } from '../../../shared/contracts/feixun-log-format.js';
import { formatShellCredits } from '../../../shared/contracts/economy-constants.js';
import { FEIXUN_DB } from '../data/feixun-db.js';
import { generateUUID, getNextMsgId } from './host-env.js';
import { withStoreLock } from './state.js';
import { getFeixunLogs, saveFeixunLogs } from './storage-config.js';
import { fxNormalizeEmojiName } from './image-cache.js';
import { getCurrentGameTime, getDisplayName } from './time-quote.js';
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

function parseAiTransferDirectives(aiText, curLogs) {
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
  const pendingOut = (curLogs || []).filter(
    (x) => x?.type === 'transfer' && x.transfer?.fromUser && x.transfer.status === 'pending'
  );
  if (acts.length === 0 && pendingOut.length > 0) {
    const looksLikeRefuse =
      /(?:退回|退还|还给你|不能收|我不能要|不收你的|不用转|别给我转|不需要这钱|还是你自己留着)/.test(cleaned) &&
      !/(?:收下|谢谢|那我收|笑纳|就不客气)/.test(cleaned);
    if (looksLikeRefuse) {
      acts.push({ txId: pendingOut[pendingOut.length - 1].transfer.txId, action: 'refund' });
    }
  }
  return { cleaned, acts };
}

export async function applyAiTransferActions(charKey, aiText) {
  const curLogs = getFeixunLogs()?.[charKey] || [];
  const { cleaned, acts } = parseAiTransferDirectives(aiText, curLogs);
  if (acts.length === 0) return cleaned;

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
