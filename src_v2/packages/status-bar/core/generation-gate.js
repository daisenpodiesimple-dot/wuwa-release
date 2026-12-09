/**
 * @file generation-gate.js
 * @description 状态栏生成期与 MVU 变量更新期双门控纯状态机（含活体续期、并发静默隔离与 STOPPED 抑制窗）
 */

export const GATE_STATES = Object.freeze({ IDLE: 'idle', GENERATING: 'generating', AWAITING_MVU: 'awaiting_mvu', VAR_UPDATING: 'var_updating', STOPPING: 'stopping' });
export const DEFAULT_GATE_TIMINGS = Object.freeze({
  genSafetyMs: 90000, genRenewMs: 30000, tokenFreshMs: 30000, maxGenSafetyMs: 600000,
  ignoredGenTtlMs: 90000, endRecheckMs: 150,
  mvuFallbackMs: 1200, varSafetyMs: 8000, mvuSettleDebounceMs: 80, stoppedDelayMs: 250, stoppedSuppressMs: 1500,
});

const IGNORED_GENERATION_TYPES = new Set(['quiet', 'impersonate']);
const IN_PLACE_GENERATION_TYPES = new Set(['swipe', 'continue', 'regenerate']);

export function isInPlaceGenerationType(type) {
  return typeof type === 'string' && IN_PLACE_GENERATION_TYPES.has(type.trim().toLowerCase());
}

export function resolveStContext(hostWin) {
  try {
    const st = hostWin?.SillyTavern || globalThis.SillyTavern;
    return st && typeof st.getContext === 'function' ? st.getContext() : null;
  } catch { return null; }
}

export function isHostStreaming(hostWin) {
  const ctx = resolveStContext(hostWin);
  if (!ctx || ctx.isGenerating === false) return false;
  const sp = ctx.streamingProcessor;
  if (!sp || typeof sp !== 'object') return false;
  if (sp.isFinished === true || sp.isStopped === true || sp.active === false) return false;
  return sp.abortController?.signal?.aborted !== true;
}

export function isHostGenerationActive(hostWin, opts = {}) {
  const { lastStreamTokenAt = 0, tokenFreshMs = DEFAULT_GATE_TIMINGS.tokenFreshMs, now = Date.now } = opts || {};
  if (isHostStreaming(hostWin)) return true;
  const nowFn = typeof now === 'function' ? now : Date.now;
  if (lastStreamTokenAt > 0 && nowFn() - lastStreamTokenAt < tokenFreshMs) return true;
  if (resolveStContext(hostWin)?.is_send_press === true) return true;
  try {
    const el = hostWin?.document?.getElementById?.('mes_stop');
    if (el?.isConnected && el.hidden !== true && !el.classList?.contains?.('displayNone')) {
      if (typeof hostWin?.getComputedStyle === 'function') {
        const cs = hostWin.getComputedStyle(el);
        const opaque = cs && (cs.opacity === '' || cs.opacity == null || Number(cs.opacity) !== 0);
        if (opaque && cs.display !== 'none' && cs.visibility !== 'hidden' && cs.visibility !== 'collapse') return true;
      } else if (el.style?.display && el.style.display !== 'none') return true;
    }
  } catch { /* ignore */ }
  return false;
}

const normMs = (val, fb) => (typeof val === 'number' && Number.isFinite(val) && val >= 0 ? val : fb);

export function createGenerationGate(options = {}) {
  const hostWin = options.hostWin;
  const now = typeof options.now === 'function' ? options.now : () => Date.now();
  const ms = (k) => normMs(options[k], DEFAULT_GATE_TIMINGS[k]);
  const genSafetyMs = ms('genSafetyMs'), genRenewMs = ms('genRenewMs'), tokenFreshMs = ms('tokenFreshMs'), maxGenSafetyMs = ms('maxGenSafetyMs');
  const ignoredGenTtlMs = ms('ignoredGenTtlMs'), endRecheckMs = ms('endRecheckMs');
  const mvuFallbackMs = ms('mvuFallbackMs'), varSafetyMs = ms('varSafetyMs'), mvuSettleDebounceMs = ms('mvuSettleDebounceMs');
  const stoppedDelayMs = ms('stoppedDelayMs'), stoppedSuppressMs = ms('stoppedSuppressMs');
  const { onStateChange = null, onRelease = null, onIdleMvuUpdate = null } = options;

  let phase = GATE_STATES.IDLE, generationType = '', destroyed = false;
  let varUpdateInFlight = false, messageReceivedInGen = false, varCompletedInGen = false;
  let suppressEndedUntil = 0, stoppedSeq = 0, stoppedEndedConsumed = false, eventSeq = 0;
  let genStartedAt = 0, lastStreamTokenAt = 0, streamTokenSeq = 0, pendingSettledData = null;
  const ignoredStarts = [];
  const timers = { gen: null, endRecheck: null, fallback: null, varSafe: null, debounce: null, stopped: null };

  const clearTimer = (key) => { if (timers[key] !== null) { clearTimeout(timers[key]); timers[key] = null; } };
  const clearAllTimers = () => { for (const k of Object.keys(timers)) clearTimer(k); };
  const armTimer = (key, delay, fn) => { clearTimer(key); timers[key] = setTimeout(() => { timers[key] = null; fn(); }, delay); };
  const resetFlags = () => {
    varUpdateInFlight = messageReceivedInGen = varCompletedInGen = false;
    genStartedAt = lastStreamTokenAt = 0;
    pendingSettledData = null;
  };
  const clearStoppedGuard = () => { suppressEndedUntil = 0; stoppedSeq = 0; stoppedEndedConsumed = false; };
  const pruneIgnored = (ts = now()) => { while (ignoredStarts.length > 0 && ts - ignoredStarts[0].at >= ignoredGenTtlMs) ignoredStarts.shift(); };
  const consumeIgnoredAfter = (minSeq) => {
    const idx = ignoredStarts.findIndex((item) => item.seq > minSeq);
    if (idx === -1) return false;
    ignoredStarts.splice(idx, 1);
    return true;
  };
  const handleSuppressedEnded = (ts) => {
    pruneIgnored(ts);
    if (consumeIgnoredAfter(stoppedSeq)) return;
    if (!stoppedEndedConsumed) { stoppedEndedConsumed = true; return; }
    if (ignoredStarts.length > 0) ignoredStarts.shift();
  };

  function setPhase(nextPhase, reason = '') {
    if (phase === nextPhase) return;
    const prevPhase = phase;
    phase = nextPhase;
    if (nextPhase === GATE_STATES.IDLE) generationType = '';
    onStateChange?.(nextPhase, prevPhase, reason);
  }

  function releaseNow(data, reason) {
    if (destroyed) return;
    clearAllTimers(); resetFlags();
    if (reason !== 'stopped') clearStoppedGuard();
    setPhase(GATE_STATES.IDLE, reason);
    onRelease?.(data || null, { reason });
  }

  function onGenSafetyTick() {
    if (destroyed || phase !== GATE_STATES.GENERATING) return;
    const remaining = maxGenSafetyMs - (now() - genStartedAt);
    if (remaining > 0 && isHostGenerationActive(hostWin, { lastStreamTokenAt, tokenFreshMs, now })) {
      armTimer('gen', Math.min(genRenewMs, remaining), onGenSafetyTick);
      return;
    }
    releaseNow(null, 'gen_timeout');
  }

  function enterGenerating(normType, reason, silent = false) {
    clearAllTimers(); resetFlags();
    generationType = normType;
    genStartedAt = now();
    if (silent) phase = GATE_STATES.GENERATING;
    else setPhase(GATE_STATES.GENERATING, reason);
    armTimer('gen', Math.min(genSafetyMs, maxGenSafetyMs), onGenSafetyTick);
  }

  function enterVarUpdating(reason) {
    clearTimer('endRecheck'); clearTimer('fallback'); clearTimer('debounce');
    varUpdateInFlight = true; varCompletedInGen = false; pendingSettledData = null;
    setPhase(GATE_STATES.VAR_UPDATING, reason);
    armTimer('varSafe', varSafetyMs, () => { if (!destroyed && phase === GATE_STATES.VAR_UPDATING) releaseNow(null, 'var_timeout'); });
  }

  function enterAwaitingMvu(reason) {
    clearTimer('gen'); clearTimer('endRecheck'); clearTimer('stopped');
    setPhase(GATE_STATES.AWAITING_MVU, reason);
    armTimer('fallback', mvuFallbackMs, () => { if (!destroyed && phase === GATE_STATES.AWAITING_MVU) releaseNow(null, 'mvu_fallback'); });
  }

  function scheduleMvuRelease(statData, nextPhase = null) {
    clearTimer('gen'); clearTimer('endRecheck'); clearTimer('fallback'); clearTimer('varSafe');
    varUpdateInFlight = false; varCompletedInGen = false;
    pendingSettledData = statData;
    if (nextPhase) setPhase(nextPhase, 'mvu_early_ended');
    armTimer('debounce', mvuSettleDebounceMs, () => {
      const settled = pendingSettledData;
      pendingSettledData = null;
      if (!destroyed && (phase === GATE_STATES.AWAITING_MVU || phase === GATE_STATES.VAR_UPDATING)) releaseNow(settled, 'mvu_ended');
    });
  }

  function finalizeGenerationEnded() {
    clearTimer('gen'); clearTimer('endRecheck');
    if (varUpdateInFlight) { enterVarUpdating('generation_ended_with_var_inflight'); return true; }
    if (varCompletedInGen) { scheduleMvuRelease(pendingSettledData, GATE_STATES.AWAITING_MVU); return true; }
    enterAwaitingMvu('generation_ended');
    return true;
  }

  function scheduleEndRecheck() {
    const tokenSeqAtEnd = streamTokenSeq;
    armTimer('endRecheck', endRecheckMs, () => {
      if (destroyed || phase !== GATE_STATES.GENERATING || streamTokenSeq !== tokenSeqAtEnd) return;
      if (isHostGenerationActive(hostWin, { lastStreamTokenAt: 0, tokenFreshMs: 0, now })) return;
      finalizeGenerationEnded();
    });
  }

  const initGen = options.initialGenerating !== undefined ? Boolean(options.initialGenerating) : isHostStreaming(hostWin);
  if (initGen) enterGenerating('', 'initial_streaming', true);

  function onGenerationStarted(type, _opts, dryRun) {
    if (destroyed || dryRun === true) return false;
    const normType = typeof type === 'string' ? type.trim().toLowerCase() : '';
    const ts = now();
    pruneIgnored(ts);
    if (IGNORED_GENERATION_TYPES.has(normType)) {
      ignoredStarts.push({ at: ts, seq: ++eventSeq });
      return false;
    }
    clearStoppedGuard();
    enterGenerating(normType, 'generation_started');
    return true;
  }

  function onStreamToken() {
    if (destroyed || (phase !== GATE_STATES.GENERATING && phase !== GATE_STATES.IDLE)) return false;
    const ts = now();
    if (phase === GATE_STATES.IDLE) {
      pruneIgnored(ts);
      if (ts < suppressEndedUntil || ignoredStarts.length > 0) return false;
      lastStreamTokenAt = ts; genStartedAt = ts; streamTokenSeq += 1;
      setPhase(GATE_STATES.GENERATING, 'stream_token');
      if (timers.gen === null) armTimer('gen', Math.min(genSafetyMs, maxGenSafetyMs), onGenSafetyTick);
      return true;
    }
    lastStreamTokenAt = ts; streamTokenSeq += 1;
    return true;
  }

  function onMessageReceived() {
    if (destroyed || phase !== GATE_STATES.GENERATING) return false;
    messageReceivedInGen = true;
    return true;
  }

  function onGenerationEnded() {
    if (destroyed) return false;
    const ts = now();
    if (phase === GATE_STATES.STOPPING) { handleSuppressedEnded(ts); return false; }
    pruneIgnored(ts);
    if (phase === GATE_STATES.IDLE) {
      if (ts < suppressEndedUntil) { handleSuppressedEnded(ts); return false; }
      if (ignoredStarts.length > 0) { ignoredStarts.shift(); return false; }
    }
    if (phase === GATE_STATES.GENERATING) {
      const streaming = isHostStreaming(hostWin);
      if (ignoredStarts.length > 0 && (streaming || !messageReceivedInGen)) {
        ignoredStarts.shift();
        if (streaming) scheduleEndRecheck();
        return false;
      }
      if (streaming && !messageReceivedInGen) { scheduleEndRecheck(); return false; }
    }
    if (phase === GATE_STATES.AWAITING_MVU || phase === GATE_STATES.VAR_UPDATING) {
      if (ignoredStarts.length > 0) { ignoredStarts.shift(); return false; }
      if (phase === GATE_STATES.VAR_UPDATING) return true;
    }
    return finalizeGenerationEnded();
  }

  function onVariableUpdateStarted() {
    if (destroyed || phase === GATE_STATES.STOPPING) return false;
    if (phase === GATE_STATES.GENERATING) {
      varUpdateInFlight = true; varCompletedInGen = false; pendingSettledData = null;
      return true;
    }
    if (phase === GATE_STATES.AWAITING_MVU || phase === GATE_STATES.VAR_UPDATING) {
      enterVarUpdating('variable_update_started');
      return true;
    }
    return false;
  }

  function onVariableUpdateEnded(vars) {
    if (destroyed || phase === GATE_STATES.STOPPING) return false;
    const statData = vars?.stat_data || null;
    if (phase === GATE_STATES.GENERATING) {
      if (varUpdateInFlight || messageReceivedInGen) {
        varUpdateInFlight = false; varCompletedInGen = true; pendingSettledData = statData;
      }
      return false;
    }
    if (phase === GATE_STATES.AWAITING_MVU || phase === GATE_STATES.VAR_UPDATING) {
      scheduleMvuRelease(statData);
      return true;
    }
    onIdleMvuUpdate?.(statData);
    return false;
  }

  function onGenerationStopped() {
    if (destroyed) return;
    const ts = now();
    pruneIgnored(ts);
    if (phase === GATE_STATES.IDLE && ignoredStarts.length > 0) {
      ignoredStarts.shift();
      suppressEndedUntil = ts + stoppedSuppressMs;
      stoppedSeq = ++eventSeq; stoppedEndedConsumed = false;
      return;
    }
    clearAllTimers(); resetFlags();
    suppressEndedUntil = ts + stoppedSuppressMs;
    stoppedSeq = ++eventSeq; stoppedEndedConsumed = false;
    setPhase(GATE_STATES.STOPPING, 'generation_stopped');
    armTimer('stopped', stoppedDelayMs, () => { if (!destroyed && phase === GATE_STATES.STOPPING) releaseNow(null, 'stopped'); });
  }

  function onChatChanged() {
    if (destroyed) return;
    clearAllTimers(); resetFlags();
    ignoredStarts.length = 0; clearStoppedGuard();
    setPhase(GATE_STATES.IDLE, 'chat_changed');
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    clearAllTimers(); resetFlags();
    ignoredStarts.length = 0; clearStoppedGuard();
    phase = GATE_STATES.IDLE; generationType = '';
  }

  return {
    isDeferred: () => !destroyed && phase !== GATE_STATES.IDLE,
    getState: () => (destroyed ? GATE_STATES.IDLE : phase),
    getGenerationType: () => (destroyed ? '' : generationType),
    onGenerationStarted, onStreamToken, onMessageReceived, onGenerationEnded, onVariableUpdateStarted,
    onVariableUpdateEnded, onGenerationStopped, onChatChanged, destroy,
  };
}
