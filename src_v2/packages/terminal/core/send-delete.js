/**
 * @file send-delete.js
 * @description 飞讯撤回重编辑与批量勾选删除模式引擎（并重导出发送接口供 UI 统一使用）
 */

import { formatShellCredits } from '../../../shared/contracts/economy-constants.js';
import {
  getHostDoc,
  getJQ,
  notify,
  apiInsertOrAssignVariables,
  hostConfirm,
} from './host-env.js';
import { uiState, uiHooks, withStoreLock } from './state.js';
import {
  getFeixunLogs,
  fxPurgePendingLogs,
  getFxSummaries,
} from './storage-config.js';
import { rollbackAndEraseLedgerEntries } from './economy-wallet.js';
import { getDisplayName } from './time-quote.js';
import { clearRedPacketTimersForGroup } from './redpacket-engine.js';
import { deletePhysicalFeixunMessages } from './physical-sync.js';
import { dispatchFeixunSync } from './worldbook-sync.js';
import {
  summarizeMessagesRelDeltas,
  formatRelDeltaText,
  rollbackFeixunRelationDeltas,
} from './relation-sync.js';
import {
  fxGetQuietPending,
  fxConsumeQuietPending,
  fxPurgeQuietPending,
  handleQuietSendMessage,
  handleTriggerQuietReplies,
  handlePrivateMessage,
  handleGroupSendMessage,
  handleSendMessage,
  handleSendMessageBatch,
} from './send-engine.js';

export {
  fxGetQuietPending,
  fxConsumeQuietPending,
  handleQuietSendMessage,
  handleTriggerQuietReplies,
  handlePrivateMessage,
  handleGroupSendMessage,
  handleSendMessage,
  handleSendMessageBatch,
};

const editingCharKeys = new Set();

export function updateBatchBarUI() {
  const p$ = getJQ();
  if (!p$) return;
  const n = uiState.batchSelected ? uiState.batchSelected.size : 0;
  p$('#fx-batch-count').text('已选 ' + n + ' 条');
  p$('#fx-batch-delete').prop('disabled', n === 0);
}

export function fxEnterBatchMode(charKey, msgId) {
  const p$ = getJQ();
  uiState.batchMode = true;
  uiState.batchCharKey = charKey;
  uiState.batchSelected.clear();
  if (msgId) uiState.batchSelected.add(msgId);
  if (p$) {
    p$('#fx-batch-bar').css('display', 'flex');
    p$('#fx-batch-delete').text('删除').prop('disabled', false);
  }
  uiHooks.renderChatMessages(charKey, false);
  updateBatchBarUI();
}

export function fxExitBatchMode() {
  const p$ = getJQ();
  uiState.batchMode = false;
  uiState.batchCharKey = null;
  uiState.batchSelected.clear();
  if (p$) p$('#fx-batch-bar').hide();
}

export function findAffectedSummaries(charKey, ids) {
  try {
    const nums = (ids || []).map((id) => parseInt(String(id).replace(/\D/g, ''), 10) || 0);
    if (nums.length === 0) return [];
    const minNo = Math.min(...nums);
    if (minNo <= 0) return [];
    const summaries = getFxSummaries()[charKey] || [];
    return summaries.filter((s) => {
      const endNo = parseInt(String(s.endMsgId || '').replace(/\D/g, ''), 10) || 0;
      return endNo >= minNo;
    });
  } catch {
    return [];
  }
}

function summarizeMessagesEconomy(messages, charKey) {
  let netRefund = 0;
  const rpIds = [];
  const eraseRefIds = [];
  const eraseLedgerLines = [];
  const giftRemovals = [];
  const roleKeys = [charKey, getDisplayName(charKey)];

  for (const m of messages || []) {
    if (!m) continue;
    if (m.type === 'redpacket' && m.redpacket) {
      const rp = m.redpacket;
      if (rp.rpId) {
        rpIds.push(rp.rpId);
        eraseRefIds.push(rp.rpId);
      }
      if (Array.isArray(rp.mvuLedgerLines)) eraseLedgerLines.push(...rp.mvuLedgerLines);
      const userClaimAmt = (rp.claims || [])
        .filter((c) => c && c.isUser)
        .reduce((s, c) => s + (Number(c.amount) || 0), 0);
      if (rp.fromUser) {
        netRefund += Math.max(0, (Number(rp.total) || 0) - (Number(rp.refundedAmount) || 0));
      }
      netRefund -= userClaimAmt;
    } else if (m.type === 'transfer' && m.transfer) {
      const tx = m.transfer;
      const amt = Math.max(0, Number(tx.amount) || 0);
      if (tx.txId) eraseRefIds.push(tx.txId);
      if (Array.isArray(tx.mvuLedgerLines)) eraseLedgerLines.push(...tx.mvuLedgerLines);
      if (tx.mvuGiftKey) giftRemovals.push({ roleKeys, giftKey: tx.mvuGiftKey });
      if (tx.fromUser && tx.status !== 'refunded') netRefund += amt;
      else if (!tx.fromUser && tx.status === 'accepted') netRefund -= amt;
    }
  }
  return { netRefund, rpIds, eraseRefIds, eraseLedgerLines, giftRemovals };
}

function formatEconomyConfirmHint(summary) {
  if (!summary || !summary.netRefund) return '';
  return summary.netRefund > 0
    ? `\n同时将恢复 ${formatShellCredits(summary.netRefund)} 贝币并清除对应转账/红包记录。`
    : `\n同时将扣回已领取的 ${formatShellCredits(Math.abs(summary.netRefund))} 贝币并清除对应记录。`;
}

async function applyEconomyRollback(summary) {
  if (!summary) return;
  if (
    !summary.netRefund &&
    summary.eraseRefIds.length === 0 &&
    summary.eraseLedgerLines.length === 0 &&
    summary.giftRemovals.length === 0
  ) {
    return;
  }
  await rollbackAndEraseLedgerEntries({
    delta: summary.netRefund || 0,
    allowClamp: !(summary.netRefund > 0),
    refIds: summary.eraseRefIds,
    ledgerLines: summary.eraseLedgerLines,
    giftRemovals: summary.giftRemovals,
  });
}

export async function fxBatchDelete() {
  const charKey = uiState.batchCharKey;
  const sel = uiState.batchSelected;
  if (!charKey || !sel || sel.size === 0) {
    notify('warning', '请先选择要删除的消息');
    return;
  }
  const ids = Array.from(sel);
  const idSet = new Set(ids);
  const targetMsgs = (getFeixunLogs()[charKey] || []).filter((m) => idSet.has(m.msgId));
  const affectedSums = findAffectedSummaries(charKey, ids);
  const relSummary = summarizeMessagesRelDeltas(targetMsgs);
  const econSummary = summarizeMessagesEconomy(targetMsgs, charKey);
  const relHint = relSummary.hasChange
    ? `\n同时将回退关系变动：${formatRelDeltaText({ fav: -relSummary.fav, trust: -relSummary.trust, intimacy: -relSummary.intimacy })}`
    : '';
  const econHint = formatEconomyConfirmHint(econSummary);
  if (affectedSums.length > 0) {
    const okDel = hostConfirm(
      `选中的 ${sel.size} 条消息关联了 ${affectedSums.length} 条总结归档（含受影响的后继归档）。${relHint}${econHint}\n点击「确定」将同时删除这些消息与总结归档，删除后需要你手动重新总结；点击「取消」则不进行任何删除。`
    );
    if (!okDel) return;
  } else if (!hostConfirm(`确定删除选中的 ${sel.size} 条消息吗？此操作不可恢复。${relHint}${econHint}`)) {
    return;
  }

  if (econSummary.rpIds.length > 0) clearRedPacketTimersForGroup(charKey, econSummary.rpIds);
  fxPurgePendingLogs(charKey, idSet);
  fxPurgeQuietPending(
    charKey,
    new Set(targetMsgs.map((m) => m?.globalMsgId).filter(Boolean))
  );

  const p$ = getJQ();
  const area = getHostDoc()?.getElementById('fx-chat-area');
  const prevScroll = area ? area.scrollTop : 0;
  fxExitBatchMode();
  if (p$) {
    p$('#fx-chat-area').removeClass('fx-batch-mode');
    p$('#fx-chat-area .fx-msg-row, #fx-chat-area .fx-msg-poke-wrapper').each(function () {
      const $row = p$(this);
      const rid = $row.attr('data-row-msgid') || $row.attr('data-msgid');
      if (rid && idSet.has(rid)) $row.remove();
      else {
        $row.removeClass('fx-batch-selected');
        $row.find('.fx-batch-check, .fx-batch-row-mask').remove();
      }
    });
    while (p$('#fx-chat-area').children().last().hasClass('fx-time-divider')) {
      p$('#fx-chat-area').children().last().remove();
    }
  }
  if (area) area.scrollTop = prevScroll;
  uiHooks.updateSendButtonIcon();

  notify(
    affectedSums.length > 0 ? 'warning' : 'success',
    affectedSums.length > 0
      ? `已删除 ${targetMsgs.length} 条消息与 ${affectedSums.length} 条关联总结归档，请手动重新总结。`
      : `已删除 ${targetMsgs.length} 条记录。`
  );

  (async () => {
    try {
      await withStoreLock(async () => {
        const freshLogs = getFeixunLogs();
        freshLogs[charKey] = (freshLogs[charKey] || []).filter((m) => !idSet.has(m.msgId));
        const patch = { feixun_logs: freshLogs };
        if (affectedSums.length > 0) {
          const freshSummaries = getFxSummaries();
          const sumIds = new Set(affectedSums.map((s) => s.summaryId));
          freshSummaries[charKey] = (freshSummaries[charKey] || []).filter(
            (s) => !sumIds.has(s.summaryId)
          );
          patch.fx_summaries = freshSummaries;
        }
        await apiInsertOrAssignVariables(patch, { type: 'chat' });
      });
      if (uiState.currentChatChar === charKey && !uiState.batchMode) {
        const a = getHostDoc()?.getElementById('fx-chat-area');
        const curSt = a ? a.scrollTop : 0;
        uiHooks.renderChatMessages(charKey, false, 1, false);
        if (a) a.scrollTop = curSt;
      }
      await deletePhysicalFeixunMessages(charKey, targetMsgs);
      const rolledDelta = await rollbackFeixunRelationDeltas(charKey, targetMsgs);
      if (rolledDelta) uiHooks.updateChatRelBarUI(charKey, rolledDelta, true);
      await applyEconomyRollback(econSummary);
      await dispatchFeixunSync();
    } catch (err) {
      console.warn('[终端] 批量删除后台落盘或清理异常:', err);
      notify('error', '批量删除后台同步异常：' + (err.message || err));
    }
  })();
}

export async function fxEditMessage(charKey, msgId) {
  if (!charKey || editingCharKeys.has(charKey)) return;
  editingCharKeys.add(charKey);
  try {
    const logs = getFeixunLogs()[charKey] || [];
    const targetIndex = logs.findIndex((m) => m.msgId === msgId);
    if (targetIndex === -1) return;

    let runStart = targetIndex;
    while (runStart > 0) {
      const prev = logs[runStart - 1];
      if (prev && prev.isUser && prev.type !== 'poke') runStart--;
      else break;
    }
    const removedMessages = logs.slice(runStart);
    const survivingMsgIdSet = new Set(logs.slice(0, runStart).map((m) => m?.msgId).filter(Boolean));
    const userMessages = [];
    for (let i = runStart; i < logs.length; i++) {
      const item = logs[i];
      if (item && item.isUser && item.type !== 'poke') {
        userMessages.push(item);
      } else break;
    }
    const affectedSums = findAffectedSummaries(
      charKey,
      removedMessages.map((m) => m.msgId)
    );
    const relSummary = summarizeMessagesRelDeltas(removedMessages);
    const econSummary = summarizeMessagesEconomy(removedMessages, charKey);
    let confirmMsg =
      '确定要撤回此消息及其之后的所有回复吗？\n(这将会同步抹除正文中已经被注入的相关通讯楼层)';
    if (affectedSums.length > 0) confirmMsg += `\n\n此次撤回将同时作废 ${affectedSums.length} 条总结归档。`;
    if (relSummary.hasChange) {
      confirmMsg += `\n\n同时将回退关系变动：${formatRelDeltaText({ fav: -relSummary.fav, trust: -relSummary.trust, intimacy: -relSummary.intimacy })}`;
    }
    confirmMsg += formatEconomyConfirmHint(econSummary);
    if (!hostConfirm(confirmMsg)) return;

    if (econSummary.rpIds.length > 0) clearRedPacketTimersForGroup(charKey, econSummary.rpIds);
    const removedIdSet = new Set(removedMessages.map((m) => m.msgId));
    const removedGlobalIdSet = new Set(removedMessages.map((m) => m?.globalMsgId).filter(Boolean));
    fxPurgePendingLogs(charKey, removedIdSet);
    fxPurgeQuietPending(charKey, removedGlobalIdSet);
    const draftUserMessages = userMessages.filter((m) => m && m.type !== 'transfer' && m.type !== 'redpacket');
    const p$ = getJQ();
    if (p$) {
      p$('#fx-chat-area .fx-msg-row, #fx-chat-area .fx-msg-poke-wrapper').each(function () {
        const $row = p$(this);
        const rid = $row.attr('data-row-msgid') || $row.attr('data-msgid');
        if (rid && removedIdSet.has(rid)) $row.remove();
      });
      while (p$('#fx-chat-area').children().last().hasClass('fx-time-divider')) {
        p$('#fx-chat-area').children().last().remove();
      }
      if (draftUserMessages.length > 0) {
        uiHooks.restoreDraftFromMessages(charKey, draftUserMessages, survivingMsgIdSet);
      }
    }
    uiHooks.updateSendButtonIcon();

    try {
      await withStoreLock(async () => {
        const freshLogs = getFeixunLogs();
        freshLogs[charKey] = (freshLogs[charKey] || []).slice(0, runStart);
        const patch = { feixun_logs: freshLogs };
        if (affectedSums.length > 0) {
          const freshSummaries = getFxSummaries();
          const sumIds = new Set(affectedSums.map((s) => s.summaryId));
          freshSummaries[charKey] = (freshSummaries[charKey] || []).filter(
            (s) => !sumIds.has(s.summaryId)
          );
          patch.fx_summaries = freshSummaries;
        }
        await apiInsertOrAssignVariables(patch, { type: 'chat' });
      });
      if (uiState.currentChatChar === charKey && (getFeixunLogs()[charKey] || []).length === runStart) {
        uiHooks.renderChatMessages(charKey, false);
      }
      await deletePhysicalFeixunMessages(charKey, removedMessages);
      const rolledDelta = await rollbackFeixunRelationDeltas(charKey, removedMessages);
      if (rolledDelta) uiHooks.updateChatRelBarUI(charKey, rolledDelta, true);
      await applyEconomyRollback(econSummary);
      await dispatchFeixunSync();
      notify(
        'success',
        `已撤回 ${removedMessages.length} 条记录${
          affectedSums.length > 0 ? `（${affectedSums.length} 条总结归档已作废）` : ''
        }${draftUserMessages.length > 0 ? '，同时将消息返回输入框' : ''}${
          econSummary.netRefund > 0 ? `，已恢复 ${formatShellCredits(econSummary.netRefund)} 贝币` : ''
        }`
      );
    } catch (e) {
      console.warn('[终端] 撤回后台落盘或清理物理楼层异常:', e);
      notify('error', '撤回落盘失败，请稍后重试');
    }
  } finally {
    editingCharKeys.delete(charKey);
  }
}
