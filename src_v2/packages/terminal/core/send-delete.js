/**
 * @file send-delete.js
 * @description 飞讯撤回重编辑与批量勾选删除模式引擎（并重导出发送接口供 UI 统一使用）
 */

import { formatShellCredits } from '../../../shared/contracts/economy-constants.js';
import { checkChatMutationAllowed, tryBeginChatMutation } from './chat-mutation-guard.js';
import { notify } from './host-env.js';
import { uiState, uiHooks, withStoreLock } from './state.js';
import {
  getFeixunLogs,
  fxPurgePendingLogs,
  getFxSummaries,
  persistShrunkFeixunState,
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

const CLEANUP_STEP_TIMEOUT_MS = 15000;
const editingCharKeys = new Set();
let isBatchDeleting = false;

async function runCleanupStep(label, fn, { fallback = undefined } = {}) {
  const configuredMs = Number(uiHooks?._cleanupStepTimeoutMs);
  const timeoutMs = configuredMs > 0 ? configuredMs : CLEANUP_STEP_TIMEOUT_MS;
  let tid = null;
  let timedOut = false;
  const timeoutSentinel = Symbol('cleanup_timeout');
  const stepPromise = Promise.resolve().then(fn).catch((err) => {
    if (timedOut) {
      console.warn(`[终端] ${label}超时后异步异常:`, err);
      return fallback;
    }
    throw err;
  });
  try {
    const timeoutPromise = new Promise((resolve) => {
      tid = setTimeout(() => {
        timedOut = true;
        resolve(timeoutSentinel);
      }, timeoutMs);
      tid?.unref?.();
    });
    const res = await Promise.race([stepPromise, timeoutPromise]);
    if (res === timeoutSentinel) {
      console.warn(`[终端] ${label}超时（>${timeoutMs}ms），已跳过继续收尾`);
      return fallback;
    }
    return res;
  } finally {
    if (tid) clearTimeout(tid);
  }
}

async function requestConfirm(opts) {
  return typeof uiHooks.confirmDialog === 'function' ? Boolean(await uiHooks.confirmDialog(opts)) : false;
}

export function getMsgBatchKey(msg) {
  if (!msg) return '';
  return String(msg.globalMsgId || msg.msgId || '');
}

export function isMsgBatchSelected(msg, selectedSet) {
  if (!msg || !selectedSet || selectedSet.size === 0) return false;
  if (msg.globalMsgId && selectedSet.has(String(msg.globalMsgId))) return true;
  return Boolean(msg.msgId && selectedSet.has(String(msg.msgId)));
}

export function updateBatchBarUI() {
  const n = uiState.batchSelected ? uiState.batchSelected.size : 0;
  uiHooks.updateBatchBarUI?.(n);
  uiHooks.updateGlobalBannerUI();
}

export function fxEnterBatchMode(charKey, keyOrMsgId) {
  if (!checkChatMutationAllowed(charKey)) return;
  uiState.batchMode = true;
  uiState.batchCharKey = charKey;
  uiState.batchSelected.clear();
  if (keyOrMsgId) {
    const target = String(keyOrMsgId);
    const logs = getFeixunLogs()[charKey] || [];
    const matched = logs.find((m) => m && String(m.globalMsgId || '') === target)
      || logs.find((m) => m && String(m.msgId || '') === target);
    uiState.batchSelected.add(matched ? getMsgBatchKey(matched) : target);
  }
  uiHooks.setBatchBarVisible?.(true);
  uiHooks.renderChatMessages(charKey, false);
  updateBatchBarUI();
}

export function fxExitBatchMode() {
  uiState.batchMode = false;
  uiState.batchCharKey = null;
  uiState.batchSelected.clear();
  uiHooks.setBatchBarVisible?.(false);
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
      if (tx.mvuGiftKey) {
        const giftTargetKey = tx.targetKey && tx.targetKey !== '__USER__' ? tx.targetKey : charKey;
        giftRemovals.push({ roleKeys: [giftTargetKey, tx.targetName || getDisplayName(giftTargetKey)], giftKey: tx.mvuGiftKey });
      }
      if (tx.fromUser && tx.status !== 'refunded') netRefund += amt;
      else if (!tx.fromUser && (!tx.targetKey || tx.targetKey === '__USER__') && tx.status === 'accepted') netRefund -= amt;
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
  if (isBatchDeleting) return;
  const charKey = uiState.batchCharKey;
  const sel = uiState.batchSelected;
  if (!charKey || !sel || sel.size === 0) {
    notify('warning', '请先选择要删除的消息');
    return;
  }
  if (!checkChatMutationAllowed(charKey)) return;
  let releaseMutation;
  isBatchDeleting = true;
  try {
    const ids = Array.from(sel);
    const idSet = new Set(ids);
    const previewMsgs = (getFeixunLogs()[charKey] || []).filter((m) => isMsgBatchSelected(m, idSet));
    const previewCount = previewMsgs.length || sel.size;
    const affectedSums = findAffectedSummaries(charKey, previewMsgs.map((m) => m.msgId).filter(Boolean));
    const relSummary = summarizeMessagesRelDeltas(previewMsgs);
    const econSummary = summarizeMessagesEconomy(previewMsgs, charKey);
    const relHint = relSummary.hasChange
      ? `\n同时将回退关系变动：${formatRelDeltaText({ fav: -relSummary.fav, trust: -relSummary.trust, intimacy: -relSummary.intimacy })}`
      : '';
    const econHint = formatEconomyConfirmHint(econSummary);
    if (affectedSums.length > 0) {
      const okDel = await requestConfirm({
        title: '删除消息',
        message: `选中的 ${previewCount} 条消息关联了 ${affectedSums.length} 条总结归档（含受影响的后继归档）。${relHint}${econHint}\n点击「确定」将同时删除这些消息与总结归档，删除后需要你手动重新总结；点击「取消」则不进行任何删除。`,
        danger: true,
      });
      if (!okDel) return;
    } else if (!(await requestConfirm({
      title: '删除消息',
      message: `确定删除选中的 ${previewCount} 条消息吗？此操作不可恢复。${relHint}${econHint}`,
      danger: true,
    }))) {
      return;
    }

    releaseMutation = tryBeginChatMutation(charKey);
    if (!releaseMutation) return;
    const prevScroll = uiHooks.getChatScrollTop?.() ?? 0;
    fxExitBatchMode();

    let actualRemoved = [];
    let actualAffectedSums = [];
    let actualIdSet = new Set();
    let actualBatchKeySet = new Set();
    await withStoreLock(async () => {
      const freshLogs = getFeixunLogs();
      const curArr = Array.isArray(freshLogs[charKey]) ? freshLogs[charKey] : [];
      actualRemoved = curArr.filter((m) => m && isMsgBatchSelected(m, idSet));
      actualIdSet = new Set(actualRemoved.map((m) => m.msgId).filter(Boolean));
      const actualGlobalIdSet = new Set(actualRemoved.map((m) => m.globalMsgId).filter(Boolean));
      actualBatchKeySet = new Set(actualRemoved.map((m) => getMsgBatchKey(m)).filter(Boolean));
      fxPurgePendingLogs(charKey, actualGlobalIdSet.size > 0 ? actualGlobalIdSet : actualIdSet);
      fxPurgeQuietPending(charKey, actualGlobalIdSet);
      if (actualRemoved.length === 0) return;

      freshLogs[charKey] = curArr.filter((m) => m && !isMsgBatchSelected(m, idSet));
      actualAffectedSums = findAffectedSummaries(
        charKey,
        actualRemoved.map((m) => m.msgId)
      );
      let freshSummariesPatch = null;
      if (actualAffectedSums.length > 0) {
        const freshSummaries = getFxSummaries();
        const sumIds = new Set(actualAffectedSums.map((s) => s.summaryId));
        freshSummaries[charKey] = (freshSummaries[charKey] || []).filter(
          (s) => !sumIds.has(s.summaryId)
        );
        freshSummariesPatch = freshSummaries;
      }
      await persistShrunkFeixunState(freshLogs, freshSummariesPatch);
    });

    const actualEconSummary = summarizeMessagesEconomy(actualRemoved, charKey);

    if (actualEconSummary.rpIds.length > 0) {
      clearRedPacketTimersForGroup(charKey, actualEconSummary.rpIds);
    }

    uiHooks.removeChatRowsFromDom?.(actualBatchKeySet.size > 0 ? actualBatchKeySet : idSet, { exitBatchMode: true });
    uiHooks.setChatScrollTop?.(prevScroll);
    uiHooks.updateSendButtonIcon();

    if (uiState.currentChatChar === charKey && !uiState.batchMode) {
      const curSt = uiHooks.getChatScrollTop?.();
      uiHooks.renderChatMessages(charKey, false, 1, false);
      if (curSt !== undefined) uiHooks.setChatScrollTop?.(curSt);
    }

    if (actualRemoved.length === 0) return;

    await runCleanupStep('删除物理楼层', () => deletePhysicalFeixunMessages(charKey, actualRemoved));
    const rolledDelta = await runCleanupStep('回退关系变动', () => rollbackFeixunRelationDeltas(charKey, actualRemoved), { fallback: null });
    if (rolledDelta) uiHooks.updateChatRelBarUI(charKey, rolledDelta, true);
    await runCleanupStep('回退贝币流水', () => applyEconomyRollback(actualEconSummary));
    await runCleanupStep('同步世界书状态', () => dispatchFeixunSync());

    notify(
      actualAffectedSums.length > 0 ? 'warning' : 'success',
      actualAffectedSums.length > 0
        ? `已删除 ${actualRemoved.length} 条消息与 ${actualAffectedSums.length} 条关联总结归档，请手动重新总结。`
        : `已删除 ${actualRemoved.length} 条记录。`
    );
  } catch (err) {
    console.warn('[终端] 批量删除落盘或清理异常:', err);
    notify('error', '批量删除同步异常：' + (err.message || err));
  } finally {
    releaseMutation?.();
    isBatchDeleting = false;
  }
}

export async function fxEditMessage(charKey, msgId) {
  if (!charKey || editingCharKeys.has(charKey)) return;
  if (!checkChatMutationAllowed(charKey)) return;
  let releaseMutation;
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
    const anchorMsgId = logs[runStart]?.msgId || '';
    const previewRemoved = logs.slice(runStart);
    const affectedSums = findAffectedSummaries(
      charKey,
      previewRemoved.map((m) => m.msgId)
    );
    const relSummary = summarizeMessagesRelDeltas(previewRemoved);
    const econSummary = summarizeMessagesEconomy(previewRemoved, charKey);
    let confirmMsg =
      '确定要撤回此消息及其之后的所有回复吗？\n(这将会同步抹除正文中已经被注入的相关通讯楼层)';
    if (affectedSums.length > 0) confirmMsg += `\n\n此次撤回将同时作废 ${affectedSums.length} 条总结归档。`;
    if (relSummary.hasChange) {
      confirmMsg += `\n\n同时将回退关系变动：${formatRelDeltaText({ fav: -relSummary.fav, trust: -relSummary.trust, intimacy: -relSummary.intimacy })}`;
    }
    confirmMsg += formatEconomyConfirmHint(econSummary);
    if (!(await requestConfirm({ title: '撤回消息', message: confirmMsg, danger: true }))) return;
    releaseMutation = tryBeginChatMutation(charKey);
    if (!releaseMutation) return;

    try {
      let actualRemoved = [];
      let survivingList = [];
      let actualAffectedSums = [];

      await withStoreLock(async () => {
        const freshLogs = getFeixunLogs();
        const curArr = Array.isArray(freshLogs[charKey]) ? freshLogs[charKey] : [];
        let effectiveStart = anchorMsgId ? curArr.findIndex((m) => m && m.msgId === anchorMsgId) : -1;
        if (effectiveStart === -1 && msgId) {
          const msgIdx = curArr.findIndex((m) => m && m.msgId === msgId);
          if (msgIdx !== -1) {
            effectiveStart = msgIdx;
            while (
              effectiveStart > 0 &&
              curArr[effectiveStart - 1]?.isUser &&
              curArr[effectiveStart - 1]?.type !== 'poke'
            ) {
              effectiveStart--;
            }
          }
        }
        if (effectiveStart === -1) {
          actualRemoved = [];
          survivingList = curArr;
          return;
        }
        actualRemoved = curArr.slice(effectiveStart);
        survivingList = curArr.slice(0, effectiveStart);
        const removedIdSetInLock = new Set(actualRemoved.map((m) => m.msgId).filter(Boolean));
        const removedGlobalIdSetInLock = new Set(
          actualRemoved.map((m) => m?.globalMsgId).filter(Boolean)
        );
        fxPurgePendingLogs(charKey, removedIdSetInLock);
        fxPurgeQuietPending(charKey, removedGlobalIdSetInLock);
        if (actualRemoved.length === 0) return;

        freshLogs[charKey] = survivingList;
        actualAffectedSums = findAffectedSummaries(
          charKey,
          actualRemoved.map((m) => m.msgId)
        );
        let freshSummariesPatch = null;
        if (actualAffectedSums.length > 0) {
          const freshSummaries = getFxSummaries();
          const sumIds = new Set(actualAffectedSums.map((s) => s.summaryId));
          freshSummaries[charKey] = (freshSummaries[charKey] || []).filter(
            (s) => !sumIds.has(s.summaryId)
          );
          freshSummariesPatch = freshSummaries;
        }
        await persistShrunkFeixunState(freshLogs, freshSummariesPatch);
      });

      if (actualRemoved.length === 0) return;

      const actualEconSummary = summarizeMessagesEconomy(actualRemoved, charKey);
      if (actualEconSummary.rpIds.length > 0) {
        clearRedPacketTimersForGroup(charKey, actualEconSummary.rpIds);
      }
      const removedIdSet = new Set(actualRemoved.map((m) => m.msgId).filter(Boolean));
      const survivingMsgIdSet = new Set(survivingList.map((m) => m?.msgId).filter(Boolean));

      const leadingUserMessages = [];
      for (const item of actualRemoved) {
        if (item && item.isUser && item.type !== 'poke') leadingUserMessages.push(item);
        else break;
      }
      const draftUserMessages = leadingUserMessages.filter(
        (m) => m && m.type !== 'transfer' && m.type !== 'redpacket'
      );

      uiHooks.removeChatRowsFromDom?.(removedIdSet, { exitBatchMode: false });
      if (draftUserMessages.length > 0) {
        uiHooks.restoreDraftFromMessages(charKey, draftUserMessages, survivingMsgIdSet);
      }
      uiHooks.updateSendButtonIcon();

      if (uiState.currentChatChar === charKey && (getFeixunLogs()[charKey] || []).length === survivingList.length) {
        uiHooks.renderChatMessages(charKey, false);
      }
      await runCleanupStep('删除物理楼层', () => deletePhysicalFeixunMessages(charKey, actualRemoved));
      const rolledDelta = await runCleanupStep('回退关系变动', () => rollbackFeixunRelationDeltas(charKey, actualRemoved), { fallback: null });
      if (rolledDelta) uiHooks.updateChatRelBarUI(charKey, rolledDelta, true);
      await runCleanupStep('回退贝币流水', () => applyEconomyRollback(actualEconSummary));
      await runCleanupStep('同步世界书状态', () => dispatchFeixunSync());
      notify(
        'success',
        `已撤回 ${actualRemoved.length} 条记录${
          actualAffectedSums.length > 0 ? `（${actualAffectedSums.length} 条总结归档已作废）` : ''
        }${draftUserMessages.length > 0 ? '，同时将消息返回输入框' : ''}${
          actualEconSummary.netRefund > 0 ? `，已恢复 ${formatShellCredits(actualEconSummary.netRefund)} 贝币` : ''
        }`
      );
    } catch (e) {
      console.warn('[终端] 撤回后台落盘或清理物理楼层异常:', e);
      notify('error', '撤回落盘失败，请稍后重试');
    }
  } finally {
    releaseMutation?.();
    editingCharKeys.delete(charKey);
  }
}
