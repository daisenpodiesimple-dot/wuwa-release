/**
 * @file redpacket-claim-task.js
 * @description 群聊红包主队列领取任务调度（可唤醒等待、统一停止/清理、AI 支付标签提取）
 */

import { MAX_REDPACKET_AMOUNT } from '../../../shared/contracts/economy-constants.js';
import { sharedQueue, uiHooks, uiState } from './state.js';
import { getFeixunGroups, getFeixunLogs } from './storage-config.js';
import { enqueueTask } from './task-queue.js';
import { advancePendingRedPackets } from './redpacket-engine.js';

const activeClaimWakeups = new Map();

export function wakeRedPacketClaimTask(groupId, rpId) {
  const wake = activeClaimWakeups.get(`${groupId}|${rpId}`);
  if (typeof wake === 'function') wake();
}

export function wakeAllRedPacketClaimTasks() {
  Array.from(activeClaimWakeups.values()).forEach((wake) => {
    try { wake(); } catch { /* ignore */ }
  });
  activeClaimWakeups.clear();
}

export function disposePaymentTimers() {
  wakeAllRedPacketClaimTasks();
  uiHooks.dismissRedPacketToast?.();
}

export function clearRedPacketTimersForGroup(groupId, rpIds = null) {
  const prefix = `${groupId}|`;
  const targetSet = rpIds ? new Set(rpIds) : null;
  for (const [k, wake] of activeClaimWakeups.entries()) {
    if (!k.startsWith(prefix)) continue;
    if (!targetSet || targetSet.has(k.slice(prefix.length))) {
      try { wake(); } catch { /* ignore */ }
      activeClaimWakeups.delete(k);
    }
  }
  (sharedQueue.generationQueue || []).forEach((t) => {
    if (
      t &&
      t.type === 'redpacket_claim' &&
      t.charKey === groupId &&
      (!targetSet || targetSet.has(t.payload?.rpId))
    ) {
      t._cancelled = true;
    }
  });
}

export function enqueueRedPacketClaimTask(groupId, rpId) {
  const alreadyQueued = (sharedQueue.generationQueue || []).some(
    (t) => t && !t._cancelled && t.type === 'redpacket_claim' && t.charKey === groupId && t.payload?.rpId === rpId
  );
  if (alreadyQueued) return;
  enqueueTask({
    type: 'redpacket_claim',
    charKey: groupId,
    _priorityHead: true,
    _bypassLimit: true,
    silent: true,
    payload: { groupId, rpId },
  });
}

function sleepForClaimTick(key, ms) {
  return new Promise((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      clearTimeout(tid);
      if (activeClaimWakeups.get(key) === done) activeClaimWakeups.delete(key);
      resolve();
    };
    const tid = setTimeout(done, ms);
    activeClaimWakeups.set(key, done);
  });
}

export async function processRedPacketClaimTask(task) {
  const { groupId, rpId } = task.payload || {};
  if (!groupId || !rpId) return;
  const key = `${groupId}|${rpId}`;
  const groupName = getFeixunGroups()?.[groupId]?.name || '群聊';

  while (sharedQueue.isQueueRunning && !task._cancelled && sharedQueue.activeTaskId === task.taskId && !uiState.disposed) {
    const arr = getFeixunLogs()?.[groupId] || [];
    const rp = arr.find((m) => m?.redpacket?.rpId === rpId)?.redpacket;
    if (!rp || rp.screenPending || rp.screenFailed || !rp.slots?.length || !rp.pendingSchedule?.length) break;

    sharedQueue.currentTaskDesc = `群聊「${groupName}」红包领取中 (${rp.claims.length}/${rp.count})...`;
    uiHooks.updateGlobalBannerUI();

    const waitMs = Math.max(0, rp.pendingSchedule[0].at - Date.now() + 60);
    if (waitMs > 0) await sleepForClaimTick(key, waitMs);
    if (!sharedQueue.isQueueRunning || task._cancelled || sharedQueue.activeTaskId !== task.taskId || uiState.disposed) {
      return;
    }
    await advancePendingRedPackets(groupId);
  }
  task._producedCount = 0;
  uiHooks.dismissRedPacketToast?.(rpId);
}

export function extractAiTransferTags(aiResponse) {
  const txSendRe = /<tx_send\b([^>]*?)(?:\/>|>\s*<\/tx_send>)/gi;
  const items = [];
  let m;
  while ((m = txSendRe.exec(aiResponse)) !== null) {
    const attrs = m[1] || '';
    const aM = attrs.match(/amount\s*=\s*["']?(\d+)["']?/i);
    const nM = attrs.match(/note\s*=\s*["']([^"']*)["']/i);
    const toM = attrs.match(/(?:to|target|recipient)\s*=\s*["']([^"']+)["']/i);
    const amt = aM ? parseInt(aM[1], 10) : 0;
    if (amt > 0) items.push({ amt, note: nM ? nM[1] : '', to: toM ? toM[1].trim() : '' });
  }
  return { items, cleaned: aiResponse.replace(txSendRe, '').trim() };
}

export function extractAiRedPacketTags(aiResponse, maxMemberCount) {
  const rpSendRe = /<rp_send\b([^>]*?)(?:\/>|>\s*<\/rp_send>)/gi;
  const maxRpCnt = Math.max(1, Number(maxMemberCount) || 1);
  const items = [];
  let m;
  while ((m = rpSendRe.exec(aiResponse)) !== null) {
    const attrs = m[1] || '';
    const tM = attrs.match(/total\s*=\s*["']?(\d+)["']?/i);
    const cM = attrs.match(/count\s*=\s*["']?(\d+)["']?/i);
    const nM = attrs.match(/note\s*=\s*["']([^"']*)["']/i);
    const rawTot = tM ? parseInt(tM[1], 10) : 0;
    const tot = Math.min(MAX_REDPACKET_AMOUNT, rawTot);
    const cnt = tot > 0
      ? Math.min(tot, maxRpCnt, Math.max(1, cM ? parseInt(cM[1], 10) : Math.min(3, maxRpCnt)))
      : 1;
    if (tot > 0) items.push({ total: tot, count: cnt, note: nM ? nM[1] : '' });
  }
  return { items, cleaned: aiResponse.replace(rpSendRe, '').trim() };
}
