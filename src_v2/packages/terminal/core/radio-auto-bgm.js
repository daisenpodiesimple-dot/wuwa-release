/**
 * @file radio-auto-bgm.js
 * @description 先约电台 AI 场景自动配乐引擎（统一 ai-client 管线、task-runner 自注册与 fx_radio_auto_state 持久化）
 */

import { parseAutoBgmSelection } from '../data/radio-auto-bgm-prompt.js';
import { generateUUID, notify } from './host-env.js';
import { buildCustomApiOption } from './ai-generate.js';
import { requestAiJson } from './services/ai-client.js';
import { isCancelledError, isTaskCancelled } from './generation-stop.js';
import { isTaskInFlight, registerTaskHandler } from './services/task-runner.js';
import { registerRuntimeResettable } from './services/store-kit.js';
import { sharedQueue, uiHooks } from './state.js';
import { enqueueTask } from './task-queue.js';
import { getCatalogState, getCompactCatalogIndex } from './radio-catalog.js';
import { getRadioConfig } from './radio-config.js';
import {
  MAX_RECENT_TRACK_MEMORY, buildAutoBgmPromptPayloadHelper, buildSuccessSelectionResult,
  isPlaceholderMessage, normalizeRadioAutoState, quickTextFingerprint,
  readPersistedRadioAutoState, resolveLatestFloorInfo, writePersistedRadioAutoState,
} from './radio-auto-bgm-helpers.js';

const DEFAULT_COOLDOWN_MS = 60000;
const DEFAULT_COOLDOWN_FLOORS = 1;

const pendingExecutions = new Map();
const activeInstances = new Set();
let defaultInstance = null;
let resetRegistered = false;

function ensureAutoBgmResetRegistered() {
  if (resetRegistered) return;
  resetRegistered = true;
  registerRuntimeResettable('terminal:radio-auto-bgm', (reason) => {
    for (const entry of Array.from(pendingExecutions.values())) entry.done?.({ ok: false, skipped: true, reason: 'cancelled' });
    pendingExecutions.clear();
    if (reason === 'chat_changed') {
      for (const inst of Array.from(activeInstances)) {
        try { inst.resetChatSession?.({ reload: true }); } catch { /* ignore */ }
      }
      return;
    }
    for (const inst of Array.from(activeInstances)) {
      try { inst.destroy(); } catch { /* ignore */ }
    }
    activeInstances.clear();
    defaultInstance = null;
  });
}

/** 向 task-runner 自注册先约电台自动配乐处理器（覆盖兼容桥接） */
export function registerRadioBgmTaskHandler() {
  return registerTaskHandler('radio_bgm', {
    isChatTask: false,
    allowConcurrent: false,
    yieldToMainChat: true,
    dedupeKey: () => 'radio_bgm',
    getLabel: (task) => (task?.payload?.manual ? '先约电台正在挑选配乐...' : '先约电台正在自动配乐...'),
    run: async (task) => {
      const reqId = task?.payload?.requestId;
      const entry = reqId ? pendingExecutions.get(reqId) : null;
      if (entry) {
        pendingExecutions.delete(reqId);
        entry.done(await entry.run(task));
        return;
      }
      if (defaultInstance && !defaultInstance.isDisposed()) {
        await defaultInstance.executeSelection(task?.payload?.ctx || {}, { manual: Boolean(task?.payload?.manual), task });
      }
    },
    onCancel: ({ tasks = [] }) => {
      for (const task of tasks) {
        const reqId = task?.payload?.requestId;
        const entry = reqId ? pendingExecutions.get(reqId) : null;
        if (entry) {
          pendingExecutions.delete(reqId);
          entry.done({ ok: false, skipped: true, reason: 'cancelled' });
        }
      }
    },
  });
}

registerRadioBgmTaskHandler();

export function createRadioAutoBgm(opts = {}) {
  ensureAutoBgmResetRegistered();
  registerRadioBgmTaskHandler();

  const audioEngine = opts.audioEngine || null;
  const getConfig = typeof opts.getConfig === 'function' ? opts.getConfig : getRadioConfig;
  const getCatalog = typeof opts.getCatalog === 'function' ? opts.getCatalog : getCatalogState;
  const getCompactCatalog = typeof opts.getCompactCatalog === 'function' ? opts.getCompactCatalog : getCompactCatalogIndex;
  const cooldownMs = Number.isFinite(opts.cooldownMs) ? opts.cooldownMs : DEFAULT_COOLDOWN_MS;
  const cooldownFloors = Number.isFinite(opts.cooldownFloors) ? opts.cooldownFloors : DEFAULT_COOLDOWN_FLOORS;

  let disposed = false;
  let sessionEpoch = 0;
  let isPicking = false;
  let lastReason = '';
  let lastError = '';
  let manualActionTs = 0;
  let hydrated = false;
  const state = normalizeRadioAutoState(null);

  function hydrateState(force = false) {
    if (hydrated && !force) return;
    const saved = readPersistedRadioAutoState();
    if (saved) Object.assign(state, saved);
    hydrated = true;
  }

  function persistState() {
    return writePersistedRadioAutoState({ ...state });
  }

  function rememberPickedTrack(trackId) {
    if (!trackId) return;
    state.recentTrackIds = [trackId, ...state.recentTrackIds.filter((id) => id !== trackId)].slice(0, MAX_RECENT_TRACK_MEMORY);
    state.lastPickedTrackId = trackId;
  }

  function buildAutoBgmPromptPayload(ctx = {}) {
    return buildAutoBgmPromptPayloadHelper({ ctx, getCatalog, getCompactCatalog, getConfig, audioEngine, recentTrackIds: state.recentTrackIds });
  }

  async function executeSelection(ctx = {}, { manual = false, task = null } = {}) {
    if (disposed) return { ok: false, skipped: true, reason: 'disposed' };
    const tracks = Array.isArray(getCatalog()?.tracks) ? getCatalog().tracks : [];
    if (!tracks.length) return { ok: false, skipped: true, reason: 'empty_catalog' };

    lastError = '';
    const myEpoch = sessionEpoch;
    const isStopped = () => Boolean(disposed || myEpoch !== sessionEpoch || (task && isTaskCancelled(task)));
    const payload = buildAutoBgmPromptPayload(ctx);
    const maxAttempts = Math.max(1, Number(opts.maxRetries ?? opts.maxAttempts) || 2);
    const retryDelayMs = Number.isFinite(opts.retryDelayMs) ? Math.max(0, opts.retryDelayMs) : 2000;
    const failSelection = (errMsg, rawReply = '') => {
      lastError = errMsg || 'unmatched_track';
      if (manual) notify('error', '先约电台选曲失败，请检查接口设置后重试');
      return { ok: false, notified: Boolean(manual), error: lastError, reason: lastError === 'unmatched_track' ? 'unmatched_track' : undefined, rawReply, payload };
    };

    let aiRes;
    let validatedSelection = null;
    try {
      validatedSelection = null;
      aiRes = await requestAiJson({
        task,
        generationId: task?.taskId || `radio_bgm_${generateUUID()}`,
        checkTaskActive: Boolean(task),
        orderedPrompts: payload.ordered_prompts,
        maxChatHistory: 0,
        injects: [],
        _wuwa_preset_meta: payload._wuwa_preset_meta,
        shouldStream: false,
        shouldSilence: true,
        customApi: buildCustomApiOption(),
        generateRawFn: typeof opts.generateRawFn === 'function' ? opts.generateRawFn : undefined,
        maxAttempts,
        retryDelayMs,
        throwOnError: false,
        shouldAbort: isStopped,
        isFatalError: (err) => Boolean(err?.fatal) || String(err?.message || err || '').includes('generateRaw is not available'),
        validateJson: (obj) => {
          const p = parseAutoBgmSelection(obj, tracks);
          const list = Array.isArray(p.tracks) && p.tracks.length ? p.tracks : (p.track ? [p.track] : []);
          if (!list.length) return { ok: false, error: 'unmatched_track' };
          validatedSelection = { ...p, tracks: list };
          return true;
        },
        onRetry: ({ attempt, maxAttempts: total, error }) => {
          console.warn(`[先约电台] 选曲失败，准备重试 (${attempt}/${total})`, error);
          sharedQueue.currentTaskDesc = `先约电台选曲重试 (${attempt}/${total})...`;
          uiHooks.updateGlobalBannerUI?.();
          if (manual) notify('warning', `先约电台选曲遇到异常，正在重试 (${attempt}/${total})`);
        },
      });
    } catch (err) {
      if (isStopped() || isCancelledError(err)) return { ok: false, skipped: true, reason: 'cancelled' };
      return failSelection(err?.message || String(err));
    }

    if (aiRes?.cancelled || isStopped()) return { ok: false, skipped: true, reason: 'cancelled' };
    const parsed = aiRes?.ok
      ? (validatedSelection || parseAutoBgmSelection(aiRes?.data ?? aiRes?.rawText, tracks))
      : null;
    const pickedTracks = Array.isArray(parsed?.tracks) ? parsed.tracks : [];
    if (!aiRes?.ok || !pickedTracks.length) return failSelection(aiRes?.error?.message, aiRes?.rawText || '');

    const firstTrack = pickedTracks[0];
    const curTrack = audioEngine?.getCurrentTrack?.();
    const fadeInMs = Number.isFinite(opts.fadeInMs) ? opts.fadeInMs : 1200;
    for (let i = pickedTracks.length - 1; i >= 0; i--) rememberPickedTrack(pickedTracks[i].id);
    lastReason = parsed?.reason || '';
    await persistState();

    if (audioEngine) {
      audioEngine.repeat = 'all';
      audioEngine.shuffle = false;
      audioEngine.emit?.('modechange', { shuffle: false, repeat: 'all' });
      if (curTrack && curTrack.id === firstTrack.id && !manual && audioEngine.isPlaying && typeof audioEngine.syncQueue === 'function') {
        audioEngine.syncQueue(pickedTracks, 0);
      } else {
        audioEngine.loadTrack?.(firstTrack, { autoplay: true, fadeInMs, queue: pickedTracks, origin: 'auto' });
      }
    }
    opts.onTrackSelected?.(firstTrack, { tracks: pickedTracks, reason: lastReason, manual, payload });
    return buildSuccessSelectionResult(pickedTracks, lastReason, payload);
  }

  async function runSelection(ctx = {}, { manual = false } = {}) {
    if (disposed || isPicking) return { ok: false, skipped: true, reason: disposed ? 'disposed' : 'busy' };
    const tracks = Array.isArray(getCatalog()?.tracks) ? getCatalog().tracks : [];
    if (!tracks.length) return { ok: false, skipped: true, reason: 'empty_catalog' };
    const useQueue = typeof opts.enqueueTaskFn === 'function' || typeof opts.generateRawFn !== 'function';
    const queueFn = typeof opts.enqueueTaskFn === 'function' ? opts.enqueueTaskFn : enqueueTask;
    if (useQueue && !opts.enqueueTaskFn && isTaskInFlight('radio_bgm')) return { ok: false, skipped: true, reason: 'busy' };

    isPicking = true;
    if (!useQueue) {
      try { return await executeSelection(ctx, { manual }); }
      finally { isPicking = false; }
    }

    return new Promise((resolve) => {
      let settled = false;
      const requestId = `rbgm_${generateUUID()}`;
      const done = (val) => {
        if (settled) return;
        settled = true;
        pendingExecutions.delete(requestId);
        isPicking = false;
        resolve(val);
      };
      pendingExecutions.set(requestId, { owner: instanceRef, run: (runningTask) => executeSelection(ctx, { manual, task: runningTask }), done });
      const task = {
        type: 'radio_bgm',
        silent: !manual,
        _priorityHead: Boolean(manual),
        payload: { manual: Boolean(manual), floorId: ctx?.floorId ?? null, requestId },
        onTaskRelease: () => done({ ok: false, skipped: true, reason: 'cancelled' }),
      };
      Promise.resolve(queueFn(task))
        .then((taskId) => { if (!taskId && !task.taskId && !settled) done({ ok: false, skipped: true, reason: 'queue_full' }); })
        .catch((err) => done({ ok: false, error: err?.message || String(err) }));
    });
  }

  function isCooldownActive() {
    if (state.manualCooldownTurnsLeft > 0) return true;
    return manualActionTs > 0 && Date.now() - manualActionTs < cooldownMs;
  }

  async function onFloorFinished(ctx = {}) {
    if (disposed) return { triggered: false, reason: 'disposed' };
    hydrateState();
    const cfg = getConfig();
    if (!cfg?.autoBgmEnabled) return { triggered: false, reason: 'disabled' };

    const info = resolveLatestFloorInfo(ctx);
    if (!info || info.role !== 'assistant' || info.isFeixunRecord || isPlaceholderMessage(info.message)) {
      return { triggered: false, reason: 'non_story_floor' };
    }
    const { floorId, message } = info;
    if (floorId < state.lastSeenFloorId) {
      state.turnsSinceLastPick = 0;
      state.lastHandledSig = '';
    }
    state.lastSeenFloorId = floorId;
    const sig = `${floorId}::${quickTextFingerprint(message)}`;
    if (sig === state.lastHandledSig) return { triggered: false, reason: 'duplicate_floor' };
    state.lastHandledSig = sig;
    if (state.manualCooldownTurnsLeft > 0) state.manualCooldownTurnsLeft -= 1;
    state.turnsSinceLastPick += 1;

    const interval = Math.max(1, Number(cfg.autoBgmInterval) || 4);
    if (state.turnsSinceLastPick < interval) {
      await persistState();
      return { triggered: false, reason: 'interval_wait', turnsSinceLastPick: state.turnsSinceLastPick, interval };
    }
    if (isCooldownActive()) {
      await persistState();
      return { triggered: false, reason: 'manual_cooldown', turnsSinceLastPick: state.turnsSinceLastPick };
    }
    state.turnsSinceLastPick = 0;
    await persistState();
    const res = await runSelection({ ...ctx, floorId }, { manual: false });
    return { triggered: Boolean(res.ok), ...res };
  }

  function markUserManualAction({ reason = 'manual' } = {}) {
    hydrateState();
    manualActionTs = Date.now();
    state.manualCooldownTurnsLeft = reason === 'pause' ? Math.max(1, cooldownFloors) : cooldownFloors;
    const curId = audioEngine?.getCurrentTrack?.()?.id;
    if (curId && reason !== 'pause') rememberPickedTrack(curId);
    persistState().catch(() => {});
  }

  function resetChatSession({ reload = false } = {}) {
    sessionEpoch += 1;
    isPicking = false;
    manualActionTs = 0;
    lastError = '';
    lastReason = '';
    Object.assign(state, normalizeRadioAutoState(null));
    if (reload) {
      hydrateState(true);
    } else {
      hydrated = true;
      persistState().catch(() => {});
    }
  }

  function destroy() {
    disposed = true;
    sessionEpoch += 1;
    isPicking = false;
    activeInstances.delete(instanceRef);
    if (defaultInstance === instanceRef) defaultInstance = null;
    for (const [reqId, entry] of Array.from(pendingExecutions.entries())) {
      if (entry.owner === instanceRef) {
        pendingExecutions.delete(reqId);
        entry.done({ ok: false, skipped: true, reason: 'cancelled' });
      }
    }
  }

  const instanceRef = {
    onFloorFinished,
    triggerManualPick: (ctx = {}) => runSelection(ctx, { manual: true }),
    markUserManualAction,
    buildAutoBgmPromptPayload,
    resetChatSession,
    executeSelection,
    isDisposed: () => disposed,
    getStatus: () => ({
      enabled: Boolean(getConfig()?.autoBgmEnabled),
      interval: Math.max(1, Number(getConfig()?.autoBgmInterval) || 4),
      turnsSinceLastPick: state.turnsSinceLastPick,
      lastPickedTrackId: state.lastPickedTrackId,
      lastReason,
      lastError,
      recentTrackIds: state.recentTrackIds.slice(),
      isPicking,
      cooldownActive: isCooldownActive(),
    }),
    destroy,
  };

  hydrateState();
  activeInstances.add(instanceRef);
  defaultInstance = instanceRef;
  return instanceRef;
}
