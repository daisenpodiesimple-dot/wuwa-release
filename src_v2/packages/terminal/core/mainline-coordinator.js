/**
 * @file mainline-coordinator.js
 * @description 正文 ↔ 飞讯联动总协调器（生命周期监听、同楼先建群后入库、独立 剧情.约定 触发与持久化去重）
 */

import { publishFeixunMainlineBridge } from '../../../shared/contracts/feixun-mainline.js';
import { FEIXUN_DB } from '../data/feixun-db.js';
import { getHostWin, notify, getPlayerName, apiGetVariables, apiGetChatMessages, apiGetLastMessageId } from './host-env.js';
import { sharedQueue, uiState, uiHooks } from './state.js';
import { getFxGlobalConfig, getFxFiredKeys, saveFxFiredKeys, calcMsgCount } from './storage-config.js';
import { fxNormalizeEmojiName } from './image-cache.js';
import { getCurrentGameTime, fxParseGameTime, getDisplayName, fxResolveSignature } from './time-quote.js';
import { enqueueTask } from './task-queue.js';
import { checkProactiveTrigger, getProactiveConfig, saveProactiveConfig } from './proactive-engine.js';
import { checkAutoMomentsTrigger } from './moments-engine.js';
import { checkAutoForumTrigger } from './forum-engine.js';
import { checkAutoBountyTrigger } from './bounty-engine.js';
import { enqueueForumSeeds } from './forum-mutations.js';
import { parsePlotAppointments } from './mainline-time.js';
import {
  computeMainlineHash, extractFloorStatData, parseMainlineGroups,
  parseMainlineProtocols, resolveFeixunCharKey, resolveFeixunGroupKey,
} from './mainline-parser.js';
import {
  ensureMainlineCharsUnlocked, applyMainlineGroups, reconcileMainlineWindow,
  importMainlineMessages, backfillMainlineMessages, readMainlineContextForPrompt, syncMainlineWorldbookToggle,
} from './mainline-sync-store.js';
import { createIncomingTransfer } from './payment-engine.js';
import { syncMvuOnSceneNpcContacts } from './contact-unlock.js';
import { maybeEnqueueAutoOracleCheck } from './oracle-engine.js';
import { captureMainlineChatScope, assertMainlineChatScope, isMainlineChatScopeCurrent, invalidateMainlineChatScope } from './mainline-chat-scope.js';

export { syncMainlineWorldbookToggle };

const activeAppointmentKeys = new Set();
let [settleTimer, mainSafetyTimer, mvuSettleTimer] = [null, null, null];
let [generationWasStopped, pendingPostGenSettle, isSettling, pendingFullReconcile] = [false, false, false, false];
let [lastSettledSignature, lastSettledFloorId] = ['', -1];
let settleRetryCount = 0;

function refreshContactListIfVisible() {
  if (uiState.disposed || uiState.currentChatChar) return;
  if (uiHooks.isPanelVisible?.()) uiHooks.buildContactList();
  else uiHooks.markTabsDirty?.('feixun');
}

function hasFiredPersistedKey(key) {
  if (!key) return false;
  if (Array.isArray(sharedQueue.firedMainlineHashes) && sharedQueue.firedMainlineHashes.includes(key)) {
    return true;
  }
  return getFxFiredKeys().includes(key);
}

async function rememberFiredPersistedKey(key) {
  if (!key) return;
  if (!Array.isArray(sharedQueue.firedMainlineHashes)) sharedQueue.firedMainlineHashes = [];
  if (!sharedQueue.firedMainlineHashes.includes(key)) {
    sharedQueue.firedMainlineHashes.push(key);
    if (sharedQueue.firedMainlineHashes.length > 100) {
      sharedQueue.firedMainlineHashes = sharedQueue.firedMainlineHashes.slice(-100);
    }
  }
  const stored = getFxFiredKeys();
  if (!stored.includes(key)) {
    stored.push(key);
    await saveFxFiredKeys(stored);
  }
}

async function markProactiveFloorCooldown(floorId) {
  if (typeof floorId !== 'number' || floorId < 0) return;
  const cfg = getProactiveConfig();
  if (floorId > (cfg.last_floor || 0)) await saveProactiveConfig({ ...cfg, last_floor: floorId });
}

export async function dispatchDirectedFeixunTask(directive) {
  const {
    sourceType = 'call', charKey = null, rawGroup = '', intent = '',
    dueTimeStr = '', appointmentKey = null, manualTrigger = false,
  } = directive || {};
  const cfgGlobal = getFxGlobalConfig();
  const emojiListText = Object.keys(FEIXUN_DB.emojis).map((k) => `[表情: ${fxNormalizeEmojiName(k)}]`).join('、');

  const releaseFn = () => {
    if (appointmentKey) activeAppointmentKeys.delete(appointmentKey);
    uiHooks.renderCheckpointsMonitor();
  };

  if (rawGroup) {
    const gResolved = resolveFeixunGroupKey(rawGroup);
    if (!gResolved) { releaseFn(); return false; }
    const { groupId, group } = gResolved;
    const playerName = getPlayerName();
    const candidates = (group.members || []).filter((m) => m && m !== playerName && FEIXUN_DB.characters[m]);
    if (candidates.length === 0) { releaseFn(); return false; }
    const speaker = charKey && candidates.includes(charKey)
      ? charKey : candidates[Math.floor(Math.random() * candidates.length)];

    if (appointmentKey) activeAppointmentKeys.add(appointmentKey);
    await enqueueTask({
      type: 'group', charKey: groupId, _priorityHead: true,
      directive: { sourceType, intent, dueTimeStr, checkpointId: appointmentKey, manualTrigger },
      onTaskRelease: releaseFn,
      payload: {
        charKey: groupId, currentSpeaker: speaker, gameTime: getCurrentGameTime(),
        groupInfo: group, emojiListText, msgCount: calcMsgCount(cfgGlobal, true),
        hasSpoken: [playerName, speaker], directiveIntent: intent,
      },
    });
    return true;
  }

  if (!charKey || !FEIXUN_DB.characters[charKey]) {
    releaseFn();
    return false;
  }
  await ensureMainlineCharsUnlocked([charKey]);
  if (appointmentKey) activeAppointmentKeys.add(appointmentKey);

  await enqueueTask({
    type: 'proactive', charKey, _priorityHead: true,
    directive: { sourceType, charKey, intent, dueTimeStr, checkpointId: appointmentKey, manualTrigger },
    onTaskRelease: releaseFn,
    payload: {
      charKey, userName: getPlayerName(), gameTime: getCurrentGameTime(),
      displayName: getDisplayName(charKey), charSignature: fxResolveSignature(charKey) || '无',
      msgCount: calcMsgCount(cfgGlobal, false), emojiListText,
    },
  });
  return true;
}

/**
 * 监听 MVU `stat_data.剧情.约定`：独立于剧情触发器，无视性爱挂起，到点即触发角色来信
 */
export async function checkAndFireDueCheckpoints() {
  const cfg = getFxGlobalConfig();
  if (cfg.mainline_linkage?.enabled === false || cfg.mainline_linkage?.allow_ai_trigger === false) return false;
  const statData = apiGetVariables({ type: 'message', message_id: -1 })?.stat_data || null;
  if (!statData) return false;
  const curTime = statData?.['世界']?.['当前时间'] || getCurrentGameTime();
  const nowParsed = fxParseGameTime(curTime);
  if (!nowParsed) return false;

  const pending = parsePlotAppointments(statData, curTime).filter((a) => a.status === '待履行');
  for (const appt of pending) {
    if (typeof appt.dueMinutes !== 'number' || nowParsed.totalMinutes < appt.dueMinutes) continue;
    const dedupKey = `appt::${appt.key}::${appt.dueMinutes}`;
    if (activeAppointmentKeys.has(appt.key) || hasFiredPersistedKey(dedupKey)) continue;

    const charKey = resolveFeixunCharKey(appt.targetRaw, statData);
    const gResolved = !charKey ? resolveFeixunGroupKey(appt.targetRaw) : null;
    if (!charKey && !gResolved) continue;

    await rememberFiredPersistedKey(dedupKey);
    const ok = await dispatchDirectedFeixunTask({
      sourceType: 'appointment',
      charKey,
      rawGroup: gResolved ? gResolved.group.name : '',
      intent: `关于约定「${appt.key}」：${appt.detail}`,
      dueTimeStr: appt.dueTimeStr,
      appointmentKey: appt.key,
      manualTrigger: false,
    });
    if (ok) return true;
  }
  return false;
}

export async function triggerCheckpointNow(apptKey) {
  const statData = apiGetVariables({ type: 'message', message_id: -1 })?.stat_data || null;
  if (!statData) return;
  const appt = parsePlotAppointments(statData).find((x) => x.key === apptKey);
  if (!appt) return;
  if (activeAppointmentKeys.has(apptKey)) { notify('info', '该约定已在生成队列中'); return; }
  const charKey = resolveFeixunCharKey(appt.targetRaw, statData);
  const gResolved = !charKey ? resolveFeixunGroupKey(appt.targetRaw) : null;
  if (!charKey && !gResolved) { notify('warning', `未找到可发信对象：${appt.targetRaw}`); return; }
  const ok = await dispatchDirectedFeixunTask({
    sourceType: 'appointment',
    charKey,
    rawGroup: gResolved ? gResolved.group.name : '',
    intent: `关于约定「${appt.key}」：${appt.detail}`,
    dueTimeStr: appt.dueTimeStr,
    appointmentKey: appt.key,
    manualTrigger: true,
  });
  if (ok) notify('info', `已触发约定「${appt.key}」来信生成`);
}

export async function deleteCheckpointById(apptKey) {
  activeAppointmentKeys.delete(apptKey);
  uiHooks.renderCheckpointsMonitor();
}

async function executePostTurnSettle() {
  const scope = captureMainlineChatScope();
  if (uiState.disposed || sharedQueue.isMainGenerating || generationWasStopped || isSettling) return false;
  const latestId = apiGetLastMessageId();
  if (latestId < 0) return false;

  const latestMsg = apiGetChatMessages(latestId, { role: 'all', hide_state: 'all', include_swipes: false })?.[0];
  if (!latestMsg || latestMsg.role !== 'assistant') return false;

  const rawText = String(latestMsg.message || '');
  const curTime = getCurrentGameTime();
  const identityData = extractFloorStatData(latestMsg);
  const identitySig = JSON.stringify([
    identityData?.['玩家'], identityData?.['世界']?.['NPC漂泊者'],
    Object.entries(identityData?.['角色'] || {}).map(([k, v]) => [k, v?.['性别']]),
  ]);
  const sig = `${latestId}::${computeMainlineHash(rawText)}::${curTime}::${computeMainlineHash(identitySig)}`;
  if (sig === lastSettledSignature && !sharedQueue.pendingMainlineBackfill) return false;

  isSettling = true;
  const isPostGenTurn = pendingPostGenSettle;
  pendingPostGenSettle = false;
  let syncedContacts = false;
  try {
    const cfg = getFxGlobalConfig();
    if (cfg.mainline_linkage?.enabled === false) {
      if (isPostGenTurn) await maybeEnqueueAutoOracleCheck(enqueueTask);
      await checkProactiveTrigger();
      await checkAutoMomentsTrigger(latestId);
      await checkAutoForumTrigger(latestId);
      await checkAutoBountyTrigger(latestId);
      return false;
    }

    if (sig === lastSettledSignature) {
      await backfillMainlineMessages();
      return false;
    }
    const needsFullReconcile = pendingFullReconcile || (lastSettledFloorId >= 0 && latestId <= lastSettledFloorId);
    pendingFullReconcile = false;
    lastSettledFloorId = Math.max(lastSettledFloorId, latestId);
    if (needsFullReconcile) await reconcileMainlineWindow(14, { excludeEnsureFloorId: latestId });

    const statData = extractFloorStatData(latestMsg);
    await syncMvuOnSceneNpcContacts(statData);
    assertMainlineChatScope(scope);
    syncedContacts = true;
    refreshContactListIfVisible();
    const floorTime = statData?.['世界']?.['当前时间'] || statData?.['当前时间'] || curTime;

    // 先建群，再解析 <fx_msg> 以确保同楼新建群能立刻被 <fx_msg to="群名"> 识别
    const rawGroups = parseMainlineGroups(rawText, { floorId: latestId, statData });
    if (rawGroups.length > 0) await applyMainlineGroups(rawGroups, floorTime);

    const parsed = parseMainlineProtocols(rawText, { floorId: latestId, statData, anchorTimeStr: floorTime });
    const { incomingCount } = await importMainlineMessages(parsed.messages);
    assertMainlineChatScope(scope);
    if (sharedQueue.pendingMainlineBackfill) await backfillMainlineMessages();
    if (parsed.transfers?.length > 0) {
      await ensureMainlineCharsUnlocked(parsed.transfers.map((t) => t.charKey));
      for (const tx of parsed.transfers) {
        await createIncomingTransfer(tx.charKey, tx.amount, tx.note, {
          source: 'main', floorId: tx.floorId, gameTime: tx.gameTime, mainlineHash: tx.hash,
        });
      }
    }
    if (parsed.bountyDones?.length > 0 && typeof uiHooks.handleMainlineBountyDones === 'function') {
      await uiHooks.handleMainlineBountyDones(parsed.bountyDones, latestId);
    }
    if (parsed.forumSeeds?.length > 0) await enqueueForumSeeds(parsed.forumSeeds);

    let triggeredAiTask = false;
    if (cfg.mainline_linkage?.allow_ai_trigger !== false) {
      for (const callItem of parsed.calls.slice(0, 2)) {
        const callKey = `call::${callItem.hash}`;
        if (hasFiredPersistedKey(callKey)) continue;
        await rememberFiredPersistedKey(callKey);
        if (await dispatchDirectedFeixunTask({
          sourceType: 'call', charKey: callItem.charKey, rawGroup: callItem.rawGroup, intent: callItem.intent,
        })) { triggeredAiTask = true; break; }
      }
      if (!triggeredAiTask) triggeredAiTask = await checkAndFireDueCheckpoints();
    }

    if (isPostGenTurn) await maybeEnqueueAutoOracleCheck(enqueueTask);
    if (!needsFullReconcile) {
      if (uiHooks.isPanelVisible?.()) uiHooks.renderCheckpointsMonitor();
      else uiHooks.markTabsDirty?.('checkpoints');
    }
    if (incomingCount > 0 || triggeredAiTask) await markProactiveFloorCooldown(latestId);
    else {
      await checkProactiveTrigger();
      await checkAutoMomentsTrigger(latestId);
      await checkAutoForumTrigger(latestId);
      await checkAutoBountyTrigger(latestId);
    }
    lastSettledSignature = sig;
    settleRetryCount = 0;
    return syncedContacts;
  } catch (err) {
    if (err?.code === 'FX_CHAT_CHANGED' || !isMainlineChatScopeCurrent(scope)) return false;
    console.warn('[终端] 正文联动回合结算异常', err);
    if (!uiState.disposed && settleRetryCount++ < 2) {
      if (settleTimer) clearTimeout(settleTimer);
      settleTimer = setTimeout(() => { settleTimer = null; executePostTurnSettle(); }, 1500);
    }
    return syncedContacts;
  } finally {
    if (isMainlineChatScopeCurrent(scope)) isSettling = false;
  }
}

export function publishMainlineBridge() {
  publishFeixunMainlineBridge({
    isEnabled: () => getFxGlobalConfig().mainline_linkage?.enabled !== false,
    readContext: () => readMainlineContextForPrompt(),
    openThread: (targetKey) => { if (targetKey) uiHooks.openTerminalToChat(targetKey); },
  });
}

export function initMainlineCoordinator(disposables, registerHostEvent, myProactiveVer) {
  const hw = getHostWin();
  const clearTimers = () => {
    for (const [k, t] of [['settleTimer', settleTimer], ['mainSafetyTimer', mainSafetyTimer], ['mvuSettleTimer', mvuSettleTimer]]) {
      if (t) clearTimeout(t);
      if (k === 'settleTimer') settleTimer = null;
      else if (k === 'mainSafetyTimer') mainSafetyTimer = null;
      else mvuSettleTimer = null;
    }
  };
  disposables.add(clearTimers);

  const te = typeof tavern_events !== 'undefined' ? tavern_events : {};
  registerHostEvent(te.GENERATION_STARTED || 'generation_started', () => {
    if (uiState.disposed) return;
    generationWasStopped = false; sharedQueue.isMainGenerating = true;
    if (settleTimer) { clearTimeout(settleTimer); settleTimer = null; }
    if (mainSafetyTimer) clearTimeout(mainSafetyTimer);
    mainSafetyTimer = setTimeout(() => { sharedQueue.isMainGenerating = false; }, 90000);
  }, disposables);

  registerHostEvent(te.GENERATION_STOPPED || 'generation_stopped', () => {
    generationWasStopped = true; pendingPostGenSettle = false; sharedQueue.isMainGenerating = false; clearTimers();
  }, disposables);

  registerHostEvent(te.GENERATION_ENDED || 'generation_ended', () => {
    sharedQueue.isMainGenerating = false;
    if (mainSafetyTimer) { clearTimeout(mainSafetyTimer); mainSafetyTimer = null; }
    if (uiState.disposed || sharedQueue.proactiveVer !== myProactiveVer || generationWasStopped) return;
    pendingPostGenSettle = true;
    if (settleTimer) clearTimeout(settleTimer);
    settleTimer = setTimeout(() => { settleTimer = null; executePostTurnSettle(); }, 1200);
  }, disposables);

  const bindMvuSettle = () => {
    const mvu = hw?.Mvu || globalThis.Mvu;
    if (!mvu?.events?.VARIABLE_UPDATE_ENDED) return false;
    registerHostEvent(mvu.events.VARIABLE_UPDATE_ENDED, () => {
      if (uiState.disposed || sharedQueue.proactiveVer !== myProactiveVer) return;
      if (!sharedQueue.isMainGenerating && settleTimer) { clearTimeout(settleTimer); settleTimer = null; }
      if (mvuSettleTimer) clearTimeout(mvuSettleTimer);
      mvuSettleTimer = setTimeout(async () => {
        mvuSettleTimer = null;
        if (uiState.disposed) return;
        const settled = !sharedQueue.isMainGenerating ? await executePostTurnSettle() : false;
        if (!settled && !uiState.disposed) {
          await syncMvuOnSceneNpcContacts().catch(() => {});
          refreshContactListIfVisible();
        }
      }, 80);
    }, disposables);
    return true;
  };
  if (!bindMvuSettle()) {
    const retryTimer = setTimeout(() => { if (!uiState.disposed) bindMvuSettle(); }, 2500);
    disposables.add(() => clearTimeout(retryTimer));
  }

  let reconcileDebounce = null;
  const scheduleReconcile = () => {
    if (uiState.disposed) return;
    pendingFullReconcile = true;
    if (reconcileDebounce) clearTimeout(reconcileDebounce);
    reconcileDebounce = setTimeout(() => {
      reconcileDebounce = null; pendingFullReconcile = false;
      if (!uiState.disposed) reconcileMainlineWindow();
    }, 260);
  };
  disposables.add(() => { if (reconcileDebounce) clearTimeout(reconcileDebounce); });

  [te.MESSAGE_SWIPED || 'message_swiped', te.MESSAGE_EDITED || 'message_edited', te.MESSAGE_DELETED || 'message_deleted', te.MESSAGE_SWIPE_DELETED || 'message_swipe_deleted']
    .forEach((evName) => registerHostEvent(evName, scheduleReconcile, disposables));

  registerHostEvent(te.CHAT_CHANGED || 'chat_id_changed', () => {
    invalidateMainlineChatScope();
    clearTimers();
    lastSettledSignature = ''; lastSettledFloorId = -1; pendingFullReconcile = false;
    generationWasStopped = false; pendingPostGenSettle = false; isSettling = false;
    sharedQueue.pendingMainlineBackfill = false;
    settleRetryCount = 0;
    setTimeout(() => { if (!uiState.disposed) syncMvuOnSceneNpcContacts(null, { silent: true }).catch(() => {}); }, 120);
    activeAppointmentKeys.clear(); sharedQueue.firedMainlineHashes = [];
    scheduleReconcile();
  }, disposables);
}
