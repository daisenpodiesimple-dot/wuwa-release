/**
 * @file proactive-reroll.js
 * @description 角色主动飞讯失败占位记录与一键重 roll（重新发起主动通讯）引擎
 */

import { escHtml } from '../../../shared/utils/dom.js';
import { FEIXUN_DB } from '../data/feixun-db.js';
import {
  notify,
  generateUUID,
  getPlayerName,
  getNextMsgId,
} from './host-env.js';
import { sharedQueue, uiState, uiHooks, withStoreLock } from './state.js';
import {
  getFxGlobalConfig,
  getFeixunLogs,
  saveFeixunLogs,
  fxPurgePendingLogs,
  getFxSummaries,
  persistShrunkFeixunState,
  calcMsgCount,
} from './storage-config.js';
import { fxNormalizeEmojiName } from './image-cache.js';
import {
  getCurrentGameTime,
  getDisplayName,
  fxResolveSignature,
} from './time-quote.js';
import { deletePhysicalFeixunMessages } from './physical-sync.js';
import { dispatchFeixunSync } from './worldbook-sync.js';
import { rollbackFeixunRelationDeltas } from './relation-sync.js';
import { findAffectedSummaries } from './send-delete.js';
import { enqueueTask } from './task-queue.js';

const API_ERROR_TEXT_RE = /^(\[API\s*错误\]|\[请求失败[:：]|\[Request\s*Failed)/i;
const rerollingCharKeys = new Set();

export function isProactiveErrorMsg(msg) {
  if (!msg || msg.isUser) return false;
  if (msg.type === 'proactive_error') return true;
  return API_ERROR_TEXT_RE.test(String(msg.content || '').trim());
}

export function isProactiveRerollableMsg(msg) {
  if (!msg || msg.isUser || msg.type === 'poke') return false;
  return Boolean(msg.isProactive) || isProactiveErrorMsg(msg);
}

export function buildProactiveRerollBarHtml(batchMode, isGroup, index, totalLen, charKey, msg, isErrorMsg) {
  if (batchMode || isGroup || index !== totalLen - 1 || !isProactiveRerollableMsg(msg)) return '';
  return `<div class="fx-proactive-reroll-bar"><button type="button" class="fx-proactive-reroll-btn${isErrorMsg ? ' is-error' : ''}" data-action="reroll-proactive" data-char="${escHtml(charKey)}" data-msgid="${escHtml(msg.msgId)}" title="重新发起本次主动通讯"><i class="fa-solid fa-rotate-right"></i><span>${isErrorMsg ? '重新接收' : '重 roll'}</span></button></div>`;
}

export function serializeProactiveDirective(directive, fallbackCharKey) {
  if (!directive || typeof directive !== 'object') return null;
  return {
    sourceType: directive.sourceType || 'call',
    charKey: directive.charKey || fallbackCharKey || '',
    intent: directive.intent || '',
    dueTimeStr: directive.dueTimeStr || '',
    checkpointId: directive.checkpointId || null,
  };
}

export async function appendProactiveErrorEntry(charKey, displayName, reasonText, directive = null) {
  const brief = String(reasonText || '未知异常').replace(/\s+/g, ' ').trim().slice(0, 180);
  const content = `[通讯传输失败]\n${brief}`;
  const savedDirective = serializeProactiveDirective(directive, charKey);

  await withStoreLock(async () => {
    const allLogs = getFeixunLogs();
    if (!allLogs[charKey]) allLogs[charKey] = [];
    const entry = {
      msgId: getNextMsgId(allLogs[charKey]),
      globalMsgId: generateUUID(),
      timestamp: Date.now(),
      gameTime: getCurrentGameTime(),
      isUser: false,
      senderName: displayName || getDisplayName(charKey),
      content,
      type: 'proactive_error',
      isInjected: true,
      injectedFloorId: null,
      isProactive: true,
      source: savedDirective ? `main_${savedDirective.sourceType}` : 'proactive',
    };
    if (savedDirective) entry.proactiveDirective = savedDirective;
    allLogs[charKey].push(entry);
    await saveFeixunLogs(allLogs);
  });
}

export async function fxRerollProactiveMessage(charKey, msgId) {
  if (!charKey || charKey.startsWith('group_') || rerollingCharKeys.has(charKey)) return;
  if (sharedQueue.generationQueue.some((t) => t && t.charKey === charKey)) {
    notify('info', '正在等待对方回复，请稍候');
    return;
  }

  rerollingCharKeys.add(charKey);
  try {
    const logs = getFeixunLogs()[charKey] || [];
    const targetIndex = msgId ? logs.findIndex((m) => m.msgId === msgId) : logs.length - 1;
    if (targetIndex === -1) return;

    let runStart = targetIndex;
    while (runStart > 0 && isProactiveRerollableMsg(logs[runStart - 1])) {
      runStart--;
    }
    const removedMessages = logs.slice(runStart);
    if (removedMessages.length === 0) return;

    const allErrors = removedMessages.every((m) => isProactiveErrorMsg(m));
    const nonErrorRemoved = removedMessages.filter((m) => m.type !== 'proactive_error');
    const affectedSums = allErrors
      ? []
      : findAffectedSummaries(charKey, nonErrorRemoved.map((m) => m.msgId));
    if (affectedSums.length > 0) {
      const msg = `重 roll 本轮主动消息将同时作废 ${affectedSums.length} 条关联的记忆归档，确定继续吗？`;
      const ok = typeof uiHooks.confirmDialog === 'function'
        ? Boolean(await uiHooks.confirmDialog({ title: '重新生成主动消息', message: msg, danger: true }))
        : false;
      if (!ok) return;
    }

    let savedDirective = null;
    for (const m of removedMessages) {
      if (m && m.proactiveDirective) {
        savedDirective = { ...m.proactiveDirective };
        break;
      }
    }

    const removedIdSet = new Set(removedMessages.map((m) => m.msgId));
    let actualRemoved = [];
    await withStoreLock(async () => {
      const freshLogs = getFeixunLogs();
      const curArr = Array.isArray(freshLogs[charKey]) ? freshLogs[charKey] : [];
      actualRemoved = curArr.filter((m) => m && removedIdSet.has(m.msgId));
      const actualIdSet = new Set(actualRemoved.map((m) => m.msgId).filter(Boolean));
      fxPurgePendingLogs(charKey, actualIdSet.size > 0 ? actualIdSet : removedIdSet);
      if (actualRemoved.length === 0) return;

      freshLogs[charKey] = curArr.filter((m) => m && !removedIdSet.has(m.msgId));
      const actualAffectedSums = allErrors
        ? []
        : findAffectedSummaries(
            charKey,
            actualRemoved.filter((m) => m.type !== 'proactive_error').map((m) => m.msgId)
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

    if (uiState.currentChatChar === charKey) {
      uiHooks.removeChatRowsFromDom?.(new Set(actualRemoved.map((m) => m.msgId)), { exitBatchMode: false });
    }

    const actualNonErrorRemoved = actualRemoved.filter((m) => m.type !== 'proactive_error');
    if (actualNonErrorRemoved.length > 0) {
      try {
        await deletePhysicalFeixunMessages(charKey, actualNonErrorRemoved);
        const rolledDelta = await rollbackFeixunRelationDeltas(charKey, actualNonErrorRemoved);
        if (rolledDelta) uiHooks.updateChatRelBarUI(charKey, rolledDelta, true);
        await dispatchFeixunSync();
      } catch (err) {
        console.warn('[终端] 主动消息重 roll 清理异常:', err);
      }
    }

    const cfgGlobal = getFxGlobalConfig();
    const displayName = getDisplayName(charKey);
    await enqueueTask({
      type: 'proactive',
      charKey,
      _priorityHead: true,
      directive: savedDirective ? { ...savedDirective, manualTrigger: true } : null,
      payload: {
        charKey,
        userName: getPlayerName(),
        gameTime: getCurrentGameTime(),
        displayName,
        charSignature: fxResolveSignature(charKey) || '无',
        msgCount: calcMsgCount(cfgGlobal, false),
        emojiListText: Object.keys(FEIXUN_DB.emojis)
          .map((k) => `[表情: ${fxNormalizeEmojiName(k)}]`)
          .join('、'),
      },
    });

    if (uiState.currentChatChar === charKey) {
      uiHooks.renderChatMessages(charKey, true);
    }
  } finally {
    rerollingCharKeys.delete(charKey);
  }
}
