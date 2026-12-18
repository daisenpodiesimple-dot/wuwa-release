/**
 * @file ai-client.js
 * @description 终端统一 AI 请求管线（防路由护盾、取消/AbortSignal 感知、4 类软失败重试与 JSON 抽取）
 */

import { getHostWin, generateUUID, resolveApiFn } from '../host-env.js';
import { sharedQueue } from '../state.js';
import { fxDecodeKey, getFxGlobalConfig } from '../storage-config.js';
import { getEffectiveJbShieldFlags, shieldGenerateConfig, unmaskShieldedOutput } from '../prompt-shield.js';
import {
  buildUserPresetGenerateArgs, isBuiltinPresetEnabled,
  resolveMainConnectionStream, sanitizeExternalPresetOutput, usesToolOutputMode,
} from '../preset-dispatch.js';
import {
  abortGenerationByIds, createCancelledError, isCancelledError,
  isGenerationCancelled, isTaskCancelled,
} from '../generation-stop.js';

export const AI_SOFT_FAIL_PATTERNS = Object.freeze([
  '[请求失败:', '[请求失败：', '[Request Failed',
  '[API 错误]', '[API错误]', 'API错误',
  'OpenAI endpoint failed', '生成失败',
]);

const STRIP_BOILERPLATE_RX =
  /###\s*正文|我即浪潮，(?:这就来看看|开始本轮构思|开始简短核对)。|浪潮推理中：|守护者(?:收到，这就来看看。|推理中：)|好的，我将进行符合需求的创作：|Responding budget exceeded\./gi;

export function stripThinkTags(text) {
  return String(text || '')
    .replace(/<!--\s*<\/?[a-zA-Z]*think[a-zA-Z]*>\s*-->/gi, '')
    .replace(/<konatan_planning~>[\s\S]*?<\/konatan_planning~>/gi, '')
    .replace(/^[\s\S]*?<\/konatan_planning~>/i, '')
    .replace(/<konatan_planning~>[\s\S]*$/gi, '')
    .replace(/<[a-zA-Z]*think[a-zA-Z]*>[\s\S]*?<\/[a-zA-Z]*think[a-zA-Z]*>/gi, '')
    .replace(/[\s\S]*<\/[a-zA-Z]*think[a-zA-Z]*>/gi, '')
    .replace(/<\/?[a-zA-Z]*think[a-zA-Z]*>/gi, '')
    .replace(/<!--\s*begin_of_Subtext_think\s*-->[\s\S]*?<!--\s*end_of_Subtext_think\s*-->/gi, '')
    .replace(/<!--\s*(?:begin|end)_of_Subtext_think\s*-->/gi, '')
    .replace(/<CoT>[\s\S]*?<\/CoT>/gi, '')
    .replace(/<\/?CoT>/gi, '')
    .replace(STRIP_BOILERPLATE_RX, '')
    .trim();
}

function matchesSoftFailPattern(text, patterns) {
  if (!text) return false;
  const lower = text.toLowerCase();
  return patterns.some((pat) => {
    const p = String(pat || '');
    if (!p) return false;
    return /^[A-Za-z0-9\s[\]:_-]+$/.test(p) ? lower.includes(p.toLowerCase()) : text.includes(p);
  });
}

/** 统一软失败判定：覆盖空文本、4 类接口/反代错误特征串与自定义附加特征 */
export function isAiSoftFailure(rawText, visibleTextOrOpts, maybeOpts = {}) {
  if (typeof rawText !== 'string' || !rawText.trim()) return true;
  const opts = typeof visibleTextOrOpts === 'object' && visibleTextOrOpts !== null ? visibleTextOrOpts : maybeOpts || {};
  const visible = typeof visibleTextOrOpts === 'string' ? visibleTextOrOpts : stripThinkTags(rawText);
  if (!opts.allowEmptyVisible && !visible.trim()) return true;
  const extra = Array.isArray(opts.extraPatterns) ? opts.extraPatterns : [];
  const patterns = extra.length > 0 ? [...AI_SOFT_FAIL_PATTERNS, ...extra] : AI_SOFT_FAIL_PATTERNS;
  return matchesSoftFailPattern(rawText, patterns) || matchesSoftFailPattern(visible, patterns);
}

function tryParseJsonCandidate(str, repairTrailingComma = true) {
  if (!str) return null;
  try { return JSON.parse(str); } catch {
    if (!repairTrailingComma) return null;
    try { return JSON.parse(str.replace(/,\s*([}\]])/g, '$1')); } catch { return null; }
  }
}

function extractBalancedJsonBlocks(text, openChar, closeChar) {
  const blocks = [];
  let inStr = false;
  let escaped = false;
  let depth = 0;
  let start = -1;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inStr) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') { inStr = true; continue; }
    if (ch === openChar) {
      if (depth === 0) start = i;
      depth++;
    } else if (ch === closeChar) {
      depth--;
      if (depth === 0 && start >= 0) {
        blocks.push(text.slice(start, i + 1));
        start = -1;
      } else if (depth < 0) depth = 0;
    }
  }
  return blocks;
}

function extractJsonByKind(rawText, openChar, closeChar, isMatch, options = {}) {
  const { repairTrailingComma = true, preferLast = true, stripThink = true, throwOnError = false } = options || {};
  const base = stripThink ? stripThinkTags(rawText) : String(rawText || '').trim();
  const fenced = [...base.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)].map((m) => m[1].trim());
  const candidates = [...(preferLast ? fenced.reverse() : fenced), base];

  for (const chunk of candidates) {
    const direct = tryParseJsonCandidate(chunk, repairTrailingComma);
    if (isMatch(direct)) return direct;
    const blocks = extractBalancedJsonBlocks(chunk, openChar, closeChar);
    for (const block of preferLast ? blocks.reverse() : blocks) {
      const parsed = tryParseJsonCandidate(block, repairTrailingComma);
      if (isMatch(parsed)) return parsed;
    }
    const first = chunk.indexOf(openChar);
    const last = chunk.lastIndexOf(closeChar);
    if (first >= 0 && last > first) {
      const sliceParsed = tryParseJsonCandidate(chunk.slice(first, last + 1), repairTrailingComma);
      if (isMatch(sliceParsed)) return sliceParsed;
    }
  }
  if (throwOnError) throw new Error('模型未返回有效 JSON 数据');
  return null;
}

export function extractJsonObject(text, options = {}) {
  return extractJsonByKind(text, '{', '}', (v) => Boolean(v && typeof v === 'object' && !Array.isArray(v)), options);
}

export function extractJsonArray(text, options = {}) {
  return extractJsonByKind(text, '[', ']', (v) => Array.isArray(v), options);
}

function readCustomApiDefaults(globalCfg, shieldFlags) {
  const cfg = globalCfg || getFxGlobalConfig();
  const c = cfg?.fx_custom_api;
  const hasCustom = Boolean(c && c.enabled && c.apiurl);
  const customApi = hasCustom ? {
    apiurl: c.apiurl, key: fxDecodeKey(c.key_enc) || undefined,
    model: c.model || undefined, source: c.source || 'openai', temperature: c.temperature ?? 1,
  } : undefined;
  if (hasCustom) return { customApi, shouldStream: c.should_stream === true };
  const ms = resolveMainConnectionStream(cfg, shieldFlags, getHostWin());
  return { customApi: undefined, shouldStream: ms.follow ? ms.shouldStream : false };
}

function resolveGeneratePresetFn(customFn) {
  if (typeof customFn === 'function') return customFn;
  const th = getHostWin()?.TavernHelper || globalThis.TavernHelper;
  if (th && typeof th.generate === 'function') return th.generate.bind(th);
  const resolved = resolveApiFn('generate');
  if (resolved) return resolved;
  const err = new Error('当前酒馆助手不支持 generate（主预设生成），请更新酒馆助手或重新开启内置预设');
  err.fatal = true;
  throw err;
}

function resolveGenerateRawFn(customFn) {
  if (typeof customFn === 'function') return customFn;
  if (typeof generateRaw === 'function') return generateRaw;
  const resolved = resolveApiFn('generateRaw');
  if (resolved) return resolved;
  const st = globalThis.SillyTavern || getHostWin()?.SillyTavern;
  const ctx = st && typeof st.getContext === 'function' ? st.getContext() : null;
  if (ctx && typeof ctx.generateRaw === 'function') return ctx.generateRaw.bind(ctx);
  throw new Error('generateRaw is not available');
}

/** 底层单次 AI 请求入口（负责 generation_id 追踪、浪潮防路由加/去壳与 AbortSignal 感知） */
export async function invokeGenerateRaw(generateConfig, options = {}) {
  const cfg = generateConfig && typeof generateConfig === 'object' ? { ...generateConfig } : {};
  if (!cfg.generation_id) cfg.generation_id = generateUUID();
  const genId = String(cfg.generation_id);
  const signal = options?.signal || null;

  if (signal?.aborted || isGenerationCancelled(genId)) throw createCancelledError();
  if (!(sharedQueue.inFlightGenIds instanceof Set)) sharedQueue.inFlightGenIds = new Set();
  sharedQueue.inFlightGenIds.add(genId);

  const globalCfg = getFxGlobalConfig();
  const useBuiltin = isBuiltinPresetEnabled(globalCfg);
  const shieldOpts = typeof options?.shield === 'boolean' ? { enabled: options.shield } : undefined;
  if (!cfg.custom_api) {
    const ms = resolveMainConnectionStream(globalCfg, getEffectiveJbShieldFlags(shieldOpts), getHostWin());
    if (ms.follow && ms.hasSetting) cfg.should_stream = ms.shouldStream;
  }

  let abortListener = null;
  let cleanup = () => {};
  try {
    const runCall = (p) => (!signal ? p : new Promise((resolve, reject) => {
      const onAbort = () => { abortGenerationByIds([genId], { allowStopAllFallback: false }); reject(createCancelledError()); };
      if (signal.aborted) return onAbort();
      abortListener = onAbort;
      signal.addEventListener('abort', onAbort, { once: true });
      p.then(resolve, reject);
    }));

    if (!useBuiltin) {
      const { generateArgs, cleanupInject, meta } = buildUserPresetGenerateArgs(cfg, { hostWin: getHostWin(), generationId: genId });
      cleanup = cleanupInject;
      const genFn = resolveGeneratePresetFn(options?.generateFn);
      const result = await runCall(Promise.resolve(genFn(generateArgs, signal)));
      if (signal?.aborted || isGenerationCancelled(genId)) throw createCancelledError();
      return typeof result === 'string' ? sanitizeExternalPresetOutput(result, meta) : result;
    }

    delete cfg._wuwa_preset_meta;
    const { config: shieldedCfg, flags: shieldFlags, release } = shieldGenerateConfig(cfg, shieldOpts);
    cleanup = release;
    const genFn = resolveGenerateRawFn(options?.generateRawFn);
    const result = await runCall(Promise.resolve(genFn(shieldedCfg, signal)));
    if (signal?.aborted || isGenerationCancelled(genId)) throw createCancelledError();
    return typeof result === 'string' ? unmaskShieldedOutput(result, shieldFlags) : result;
  } finally {
    if (signal && abortListener) { try { signal.removeEventListener('abort', abortListener); } catch { /* ignore */ } }
    try { cleanup(); } catch { /* ignore */ }
    sharedQueue.inFlightGenIds.delete(genId);
  }
}

function sleepAbortable(ms, isAbortedFn, signal) {
  if (!ms || ms <= 0 || isAbortedFn() || signal?.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    let done = false;
    let pollTid = null;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(tid);
      if (pollTid) clearInterval(pollTid);
      if (signal) try { signal.removeEventListener('abort', finish); } catch { /* ignore */ }
      resolve();
    };
    const tid = setTimeout(finish, ms);
    if (signal) signal.addEventListener('abort', finish, { once: true });
    if (ms >= 200) pollTid = setInterval(() => { if (isAbortedFn()) finish(); }, 100);
  });
}

function resolveMaxAttempts(options) {
  if (Number.isFinite(options.maxAttempts)) return Math.max(1, Math.trunc(options.maxAttempts));
  if (Number.isFinite(options.maxRetries)) return Math.max(1, Math.trunc(options.maxRetries));
  if (Number.isFinite(options.retries)) return 1 + Math.max(0, Math.trunc(options.retries));
  return 3;
}

async function assembleRequestConfig(options, genId, attempt) {
  const shieldOpts = typeof options?.shield === 'boolean' ? { enabled: options.shield } : undefined;
  const { customApi, shouldStream } = readCustomApiDefaults(getFxGlobalConfig(), getEffectiveJbShieldFlags(shieldOpts));
  if (typeof options.buildConfig === 'function') {
    const built = (await options.buildConfig(attempt, genId)) || {};
    return {
      generation_id: genId,
      should_silence: options.shouldSilence ?? options.should_silence ?? true,
      should_stream: built.should_stream ?? options.shouldStream ?? options.should_stream ?? shouldStream,
      custom_api: built.custom_api !== undefined ? built.custom_api : customApi,
      ...built,
    };
  }
  if (options.generateConfig && typeof options.generateConfig === 'object') {
    return { generation_id: genId, should_silence: true, ...options.generateConfig };
  }
  const hasExplicitApi = 'customApi' in options || 'custom_api' in options;
  const cfg = {
    generation_id: genId,
    should_silence: options.shouldSilence ?? options.should_silence ?? true,
    should_stream: options.shouldStream ?? options.should_stream ?? shouldStream,
    custom_api: hasExplicitApi ? (options.customApi ?? options.custom_api ?? undefined) : customApi,
  };
  if (options.orderedPrompts || options.ordered_prompts) cfg.ordered_prompts = options.orderedPrompts || options.ordered_prompts;
  const userInput = options.userInput ?? options.user_input ?? options.prompt;
  if (userInput !== undefined) cfg.user_input = userInput;
  const maxHistory = options.maxChatHistory ?? options.max_chat_history;
  if (Number.isFinite(maxHistory)) cfg.max_chat_history = maxHistory;
  if (Array.isArray(options.injects)) cfg.injects = options.injects;
  const presetMeta = options._wuwa_preset_meta ?? options.presetMeta;
  if (presetMeta && typeof presetMeta === 'object') cfg._wuwa_preset_meta = presetMeta;
  return cfg;
}

function buildSoftFailError(rawText, visibleText) {
  const snippet = String(visibleText || rawText || '').replace(/\s+/g, ' ').trim().slice(0, 180);
  const err = new Error(snippet || '模型返回内容为空');
  err.code = 'FX_AI_SOFT_FAILURE';
  err.isSoftFailure = true;
  err.rawText = typeof rawText === 'string' ? rawText : '';
  return err;
}

function resolveRetryDelay(options) {
  if (Number.isFinite(options.retryDelayMs)) return Math.max(0, options.retryDelayMs);
  return Number.isFinite(options.backoffMs) ? Math.max(0, options.backoffMs) : 2000;
}

/** 统一 AI 生成执行器：配置拼装、护盾、软失败重试、退避与取消处理 */
export async function requestAi(options = {}) {
  const taskRef = options.task || options.taskId || null;
  const genId = String(options.generationId || options.generation_id || options.taskId || options.task?.taskId || generateUUID());
  const signal = options.signal || null;
  const checkTaskActive = options.checkTaskActive !== undefined ? Boolean(options.checkTaskActive) : Boolean(taskRef);
  const shouldAbortFn = typeof options.shouldAbort === 'function' ? options.shouldAbort : null;

  const isAborted = () => Boolean(
    signal?.aborted || (shouldAbortFn && shouldAbortFn()) || isGenerationCancelled(genId) || (checkTaskActive && isTaskCancelled(taskRef))
  );
  const failRes = (cancelled, attempts, error = null) => {
    if (cancelled && options.throwOnCancel) throw createCancelledError();
    return { ok: false, cancelled, ...(error ? { error } : {}), rawText: '', visibleText: '', parsedJson: null, data: null, genId, attempts };
  };

  const maxAttempts = resolveMaxAttempts(options);
  const retryDelayMs = resolveRetryDelay(options);
  const backoffFactor = Number.isFinite(options.backoffFactor) && options.backoffFactor >= 1 ? options.backoffFactor : 1;

  let lastError = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (isAborted()) return failRes(true, attempt - 1);
    try {
      const cfg = await assembleRequestConfig(options, genId, attempt);
      if (isAborted()) return failRes(true, attempt - 1);
      const rawResp = await invokeGenerateRaw(cfg, { signal, shield: options.shield, generateRawFn: options.generateRawFn, generateFn: options.generateFn });
      if (isAborted()) return failRes(true, attempt);

      const rawText = typeof rawResp === 'string' ? rawResp : '';
      const useBuiltin = isBuiltinPresetEnabled();
      if (useBuiltin) {
        const tail = cfg.ordered_prompts?.at(-1);
        const shieldOpts = typeof options?.shield === 'boolean' ? { enabled: options.shield } : undefined;
        const tailStr = String(tail?.content || '');
        const hasPlanningPrefill = !usesToolOutputMode(getEffectiveJbShieldFlags(shieldOpts))
          && tail?.role === 'assistant' && /<konatan_planning~>[\s\S]*$/i.test(tailStr) && !/<\/konatan_planning~>/i.test(tailStr);
        if (hasPlanningPrefill && !/<\/konatan_planning~>/i.test(rawText)) throw new Error('规划输出未闭合');
      }
      const visibleText = stripThinkTags(rawText).trim();
      if (useBuiltin && /^小此的创作思考开始啦！/.test(visibleText)) throw new Error('规划起始句出现在正文中');
      if (!options.allowSoftFailure && isAiSoftFailure(rawText, visibleText, options)) throw buildSoftFailError(rawText, visibleText);

      let parsedData = null;
      if (typeof options.validate === 'function') {
        const v = await options.validate(visibleText, rawText, attempt);
        if (v === false) throw new Error('模型返回格式校验未通过');
        if (v && typeof v === 'object' && v.ok === false) throw new Error(v.error || '模型返回格式校验未通过');
        if (v && typeof v === 'object' && 'parsed' in v) parsedData = v.parsed;
      }
      return { ok: true, cancelled: false, rawText, visibleText, parsedJson: parsedData, data: parsedData, genId, attempts: attempt };
    } catch (err) {
      if (isAborted() || isCancelledError(err)) return failRes(true, attempt);
      lastError = err instanceof Error ? err : new Error(String(err || '未知请求异常'));
      if (lastError.fatal || (typeof options.isFatalError === 'function' && options.isFatalError(lastError))) throw lastError;
      if (attempt < maxAttempts) {
        const delayMs = Math.round(retryDelayMs * Math.pow(backoffFactor, attempt - 1));
        if (typeof options.onRetry === 'function') await options.onRetry({ attempt, maxRetries: maxAttempts, maxAttempts, error: lastError, delayMs });
        if (delayMs > 0) await sleepAbortable(delayMs, isAborted, signal);
        if (isAborted()) return failRes(true, attempt);
      } else if (typeof options.onExhausted === 'function') {
        await options.onExhausted({ attempts: attempt, error: lastError });
      }
    }
  }
  if (options.throwOnError === false) return failRes(false, maxAttempts, lastError);
  throw lastError || new Error('AI 请求失败');
}

/** 统一 JSON 模式 AI 请求：自动提取 JSON 对象/数组并校验失败重试 */
export async function requestAiJson(options = {}) {
  const mode = options.jsonMode === 'array' ? 'array' : options.jsonMode === 'any' ? 'any' : 'object';
  const extractOpts = { repairTrailingComma: options.repairTrailingComma !== false, preferLast: options.preferLast !== false, stripThink: true };
  return await requestAi({
    ...options,
    validate: async (visibleText, rawText, attempt) => {
      const src = visibleText || rawText;
      const parsed = mode === 'array'
        ? extractJsonArray(src, extractOpts)
        : mode === 'any'
          ? extractJsonObject(src, extractOpts) || extractJsonArray(src, extractOpts)
          : extractJsonObject(src, extractOpts);
      if (!parsed) return { ok: false, error: '模型未返回有效 JSON 数据' };

      for (const fn of [options.validateJson, options.validate]) {
        if (typeof fn !== 'function') continue;
        const res = await fn(parsed, visibleText, rawText, attempt);
        if (res === false) return { ok: false, error: 'JSON 内容校验未通过' };
        if (typeof res === 'string' && res) return { ok: false, error: res };
        if (res && typeof res === 'object' && res.ok === false) return res;
      }
      return { ok: true, parsed };
    },
  });
}
