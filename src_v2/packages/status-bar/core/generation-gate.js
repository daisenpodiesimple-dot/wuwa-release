/**
 * @file generation-gate.js
 * @description 状态栏生成期与 MVU 变量更新期双门控纯状态机（无 DOM 耦合，支持测试覆写超时）
 */

export const GATE_STATES = Object.freeze({ IDLE: 'idle', GENERATING: 'generating', AWAITING_MVU: 'awaiting_mvu', VAR_UPDATING: 'var_updating', STOPPING: 'stopping' });
export const DEFAULT_GATE_TIMINGS = Object.freeze({ genSafetyMs: 90000, mvuFallbackMs: 1200, varSafetyMs: 8000, mvuSettleDebounceMs: 80, stoppedDelayMs: 250 });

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

const normMs = (val, fb) => (typeof val === 'number' && Number.isFinite(val) && val >= 0 ? val : fb);

export function createGenerationGate(options = {}) {
  const genSafetyMs = normMs(options.genSafetyMs, DEFAULT_GATE_TIMINGS.genSafetyMs);
  const mvuFallbackMs = normMs(options.mvuFallbackMs, DEFAULT_GATE_TIMINGS.mvuFallbackMs);
  const varSafetyMs = normMs(options.varSafetyMs, DEFAULT_GATE_TIMINGS.varSafetyMs);
  const mvuSettleDebounceMs = normMs(options.mvuSettleDebounceMs, DEFAULT_GATE_TIMINGS.mvuSettleDebounceMs);
  const stoppedDelayMs = normMs(options.stoppedDelayMs, DEFAULT_GATE_TIMINGS.stoppedDelayMs);
  const { onStateChange = null, onRelease = null, onIdleMvuUpdate = null } = options;

  let phase = GATE_STATES.IDLE, generationType = '', destroyed = false;
  let varUpdateInFlight = false, messageReceivedInGen = false, varCompletedInGen = false;
  let generationWasStopped = false, ignoredGenerationActive = false, pendingSettledData = null;
  const timers = { gen: null, fallback: null, varSafe: null, debounce: null, stopped: null };

  const clearTimer = (key) => { if (timers[key] !== null) { clearTimeout(timers[key]); timers[key] = null; } };
  const clearAllTimers = () => { for (const k of Object.keys(timers)) clearTimer(k); };
  const armTimer = (key, ms, fn) => { clearTimer(key); timers[key] = setTimeout(() => { timers[key] = null; fn(); }, ms); };
  const resetFlags = () => {
    varUpdateInFlight = messageReceivedInGen = varCompletedInGen = false;
    generationWasStopped = ignoredGenerationActive = false;
    pendingSettledData = null;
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
    setPhase(GATE_STATES.IDLE, reason);
    onRelease?.(data || null, { reason });
  }

  function enterGenerating(normType, reason, silent = false) {
    clearAllTimers(); resetFlags();
    generationType = normType;
    if (silent) phase = GATE_STATES.GENERATING;
    else setPhase(GATE_STATES.GENERATING, reason);
    armTimer('gen', genSafetyMs, () => { if (!destroyed && phase === GATE_STATES.GENERATING) releaseNow(null, 'gen_timeout'); });
  }

  function enterVarUpdating(reason) {
    clearTimer('fallback'); clearTimer('debounce');
    varUpdateInFlight = true; varCompletedInGen = false; pendingSettledData = null;
    setPhase(GATE_STATES.VAR_UPDATING, reason);
    armTimer('varSafe', varSafetyMs, () => { if (!destroyed && phase === GATE_STATES.VAR_UPDATING) releaseNow(null, 'var_timeout'); });
  }

  function enterAwaitingMvu(reason) {
    clearTimer('gen'); clearTimer('stopped');
    setPhase(GATE_STATES.AWAITING_MVU, reason);
    armTimer('fallback', mvuFallbackMs, () => { if (!destroyed && phase === GATE_STATES.AWAITING_MVU) releaseNow(null, 'mvu_fallback'); });
  }

  function scheduleMvuRelease(statData, nextPhase = null) {
    clearTimer('gen'); clearTimer('fallback'); clearTimer('varSafe');
    varUpdateInFlight = false; varCompletedInGen = false;
    pendingSettledData = statData;
    if (nextPhase) setPhase(nextPhase, 'mvu_early_ended');
    armTimer('debounce', mvuSettleDebounceMs, () => {
      const settled = pendingSettledData;
      pendingSettledData = null;
      if (!destroyed && (phase === GATE_STATES.AWAITING_MVU || phase === GATE_STATES.VAR_UPDATING)) releaseNow(settled, 'mvu_ended');
    });
  }

  const initGen = options.initialGenerating !== undefined ? Boolean(options.initialGenerating) : isHostStreaming(options.hostWin);
  if (initGen) enterGenerating('', 'initial_streaming', true);

  function onGenerationStarted(type, _opts, dryRun) {
    if (destroyed || dryRun === true) return false;
    const normType = typeof type === 'string' ? type.trim().toLowerCase() : '';
    if (IGNORED_GENERATION_TYPES.has(normType)) {
      if (phase === GATE_STATES.IDLE) ignoredGenerationActive = true;
      return false;
    }
    enterGenerating(normType, 'generation_started');
    return true;
  }

  function onMessageReceived() {
    if (destroyed || phase !== GATE_STATES.GENERATING) return false;
    messageReceivedInGen = true;
    return true;
  }

  function onGenerationEnded() {
    if (destroyed || phase === GATE_STATES.STOPPING) return false;
    if (phase === GATE_STATES.IDLE) {
      if (generationWasStopped) { generationWasStopped = false; return false; }
      if (ignoredGenerationActive) { ignoredGenerationActive = false; return false; }
    }
    if (phase === GATE_STATES.VAR_UPDATING) return true;
    clearTimer('gen');
    if (varUpdateInFlight) { enterVarUpdating('generation_ended_with_var_inflight'); return true; }
    if (varCompletedInGen) { scheduleMvuRelease(pendingSettledData, GATE_STATES.AWAITING_MVU); return true; }
    enterAwaitingMvu('generation_ended');
    return true;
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
    clearAllTimers(); resetFlags();
    generationWasStopped = true;
    setPhase(GATE_STATES.STOPPING, 'generation_stopped');
    armTimer('stopped', stoppedDelayMs, () => { if (!destroyed && phase === GATE_STATES.STOPPING) releaseNow(null, 'stopped'); });
  }

  function onChatChanged() {
    if (destroyed) return;
    clearAllTimers(); resetFlags();
    setPhase(GATE_STATES.IDLE, 'chat_changed');
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    clearAllTimers(); resetFlags();
    phase = GATE_STATES.IDLE; generationType = '';
  }

  return {
    isDeferred: () => !destroyed && phase !== GATE_STATES.IDLE,
    getState: () => (destroyed ? GATE_STATES.IDLE : phase),
    getGenerationType: () => (destroyed ? '' : generationType),
    onGenerationStarted, onMessageReceived, onGenerationEnded, onVariableUpdateStarted,
    onVariableUpdateEnded, onGenerationStopped, onChatChanged, destroy,
  };
}
