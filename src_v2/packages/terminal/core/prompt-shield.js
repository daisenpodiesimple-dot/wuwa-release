/**
 * @file prompt-shield.js
 * @description 终端加强破限调度层（总开关+子开关隔离控制、在飞请求追踪、主聊天隔离、外部预设防撞车与输出自动还原）
 */

import { SHIELD_WORDS } from '../data/prompt-shield-dict.js';
import {
  KONATA_ACCEPT_PROMPT,
  KONATA_B1_USER_PROMPT,
  KONATA_BOILERPLATE_STRINGS as KONATA_BOILERPLATE_LIST,
} from '../data/konata-prompts-data.js';
import { sharedQueue } from './state.js';
import { getHostWin } from './host-env.js';
import { getFxGlobalConfig } from './storage-config.js';
import { registerRuntimeResettable } from './services/store-kit.js';
import { resolveEffectiveJbShieldFlags } from './prompt-shield-config.js';
import { applyTerminalToolCallPolicy, WUWA_CTX_BEGIN, WUWA_CTX_END } from './tool-call-bridge.js';
import {
  markContextPrompt, isContextPromptItem, stripContextMeta, isTextPartObj,
  extractMessageTextParts, hasNonEmptyMessageContent, isCtxBoundaryText,
  isCtxBoundaryContent, stripCtxMarkersText, prependMarkerToContent,
  findLastPromptObjIdx, findLastUserMessageText, wrapContextPromptRuns,
} from './tool-call-context.js';
import {
  randInt, pick, randomSafeToken, buildShieldCommentBlock, isWholeProtected,
  looksAlreadyShielded, hasEchoedShieldComment, sanitizeShieldText,
  reverseSanitizedText, hideTrailingPartialZhuyin, stripEchoedShieldComments,
} from './prompt-shield-sanitize.js';

export { buildShieldCommentBlock, hideTrailingPartialZhuyin, reverseSanitizedText, markContextPrompt };

const KONATA_BOILERPLATE_STRINGS = new Set(KONATA_BOILERPLATE_LIST.map((s) => s.trim()));
const KONATA_BOILERPLATE_LINES = new Set(
  KONATA_BOILERPLATE_LIST.flatMap((s) => s.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length >= 8))
);
const KONATA_MAIN_SHARED_MARKERS = [KONATA_ACCEPT_PROMPT, KONATA_B1_USER_PROMPT];

/** 获取存于 sharedQueue 的在飞终端请求标记池（跨热重载存活，随 CHAT_CHANGED / teardown 自动重置） */
export function getInFlightMarkers() {
  if (!(sharedQueue.inFlightMarkers instanceof Map)) sharedQueue.inFlightMarkers = new Map();
  return sharedQueue.inFlightMarkers;
}

export function clearInFlightMarkers() { getInFlightMarkers().clear(); }

function ensureShieldResetRegistered() {
  if (sharedQueue._shieldResetRegistered) return;
  sharedQueue._shieldResetRegistered = true;
  registerRuntimeResettable('terminal:prompt-shield', () => { clearInFlightMarkers(); });
}

export function isJbEnhanceEnabled() {
  try { return getFxGlobalConfig()?.jb_enhance !== false; } catch { return true; }
}

export function getEffectiveJbShieldFlags(options = {}) {
  let cfg = null;
  try { cfg = getFxGlobalConfig(); } catch { cfg = null; }
  const modelName = typeof options?.modelName === 'string' ? options.modelName : resolveFallbackChannelInfo().model;
  return resolveEffectiveJbShieldFlags(cfg, { ...options, modelName });
}

export function isJbSubFeatureEnabled(key, options = {}) {
  return Boolean(getEffectiveJbShieldFlags(options)[key]);
}

export function shieldTextContent(text, { prefix = '', suffix = '', flags = null } = {}) {
  const effective = flags && typeof flags === 'object' ? flags : getEffectiveJbShieldFlags();
  if (typeof text !== 'string' || !text.trim() || isWholeProtected(text)) return text;
  let next = sanitizeShieldText(text, effective);
  if (effective.random_perturb) {
    if (prefix) next = `${prefix}\n${next}`;
    if (suffix) next = `${next}\n${suffix}`;
  }
  return next;
}

export function resolveFallbackChannelInfo() {
  try {
    const customApi = getFxGlobalConfig()?.fx_custom_api;
    if (customApi && customApi.enabled && customApi.apiurl) {
      return { model: String(customApi.model || '').trim(), source: 'custom', isCustomApi: true };
    }
    const st = globalThis.SillyTavern || getHostWin()?.SillyTavern;
    const ctx = st && typeof st.getContext === 'function' ? st.getContext() : null;
    if (!ctx) return { model: '', source: '', isCustomApi: false };
    const oai = ctx.chatCompletionSettings || {};
    const source = String(oai.chat_completion_source || '').trim().toLowerCase();
    let model = '';
    if (typeof ctx.getChatCompletionModel === 'function') {
      let m = '';
      try { m = ctx.getChatCompletionModel(oai) || ''; } catch { /* ignore */ }
      if (!m && source) {
        try { m = ctx.getChatCompletionModel(oai.chat_completion_source) || ''; } catch { /* ignore */ }
      }
      if (m) model = String(m).trim();
    }
    if (!model) {
      const srcMap = {
        openai: oai.openai_model, openrouter: oai.openrouter_model,
        makersuite: oai.makersuite_model, google: oai.makersuite_model,
        vertexai: oai.vertexai_model || oai.makersuite_model,
        claude: oai.claude_model,
        mistralai: oai.mistralai_model, deepseek: oai.deepseek_model, custom: oai.custom_model_id,
      };
      model = String(srcMap[source] || oai.custom_model_id || '').trim();
    }
    return { model, source, isCustomApi: false };
  } catch {
    return { model: '', source: '', isCustomApi: false };
  }
}

export function resolveFallbackModelHint() { return resolveFallbackChannelInfo().model; }
export function resolveFallbackSourceHint() { return resolveFallbackChannelInfo().source; }

function pruneExpiredMarkers() {
  const markers = getInFlightMarkers();
  const now = Date.now();
  for (const [key, entry] of markers.entries()) {
    const until = typeof entry === 'number' ? entry : entry?.expiresAt;
    if (!Number.isFinite(until) || until <= now) markers.delete(key);
  }
}

function isBoilerplateLine(rawLine, nextLine) {
  return KONATA_BOILERPLATE_LINES.has(String(rawLine || '').trim())
    || KONATA_BOILERPLATE_LINES.has(String(nextLine || '').replace(/<!--[^>]*-->/g, '').trim());
}

function collectAnchorsFromText(rawText, nextText, anchors) {
  const rawTrimmed = String(rawText || '').trim();
  if (!rawTrimmed || isCtxBoundaryText(rawTrimmed) || KONATA_BOILERPLATE_STRINGS.has(rawTrimmed)) return;
  const rawLines = rawTrimmed.split(/\r?\n/);
  const nextLines = String(nextText || '').trim().split(/\r?\n/);
  const candidates = [];
  for (let i = 0; i < nextLines.length; i++) {
    const line = nextLines[i].trim();
    if (line.length < 24 || line.startsWith('<!--') || isCtxBoundaryText(line)) continue;
    if (line.includes(WUWA_CTX_BEGIN) || line.includes(WUWA_CTX_END) || isBoilerplateLine(rawLines[i], line)) continue;
    candidates.push(line);
  }
  if (candidates.length > 0) {
    anchors.add(candidates[0].slice(0, 120));
    if (candidates.length > 1) anchors.add(candidates[candidates.length - 1].slice(0, 120));
    return;
  }
  const nextTrimmed = stripCtxMarkersText(nextText);
  if (nextTrimmed.length >= 12 && !KONATA_BOILERPLATE_LINES.has(rawTrimmed)) anchors.add(nextTrimmed.slice(0, 120));
}

function processStringPart(text, { flags, prefix = '', suffix = '', processedTexts, anchors, skipAlreadyShielded = false }) {
  if (typeof text !== 'string' || !text.trim() || processedTexts?.has(text)) return text;
  if (isWholeProtected(text)) {
    processedTexts?.add(text);
    if (anchors) collectAnchorsFromText(text, text, anchors);
    return text;
  }
  let effectiveFlags = flags;
  let [nextPrefix, nextSuffix] = [prefix, suffix];
  if (skipAlreadyShielded && looksAlreadyShielded(text)) {
    if (!flags.keyword_replace) {
      processedTexts?.add(text);
      return text;
    }
    effectiveFlags = { ...flags, random_perturb: false };
    nextPrefix = '';
    nextSuffix = '';
  }
  const next = shieldTextContent(text, { prefix: nextPrefix, suffix: nextSuffix, flags: effectiveFlags });
  processedTexts?.add(next);
  if (anchors) collectAnchorsFromText(text, next, anchors);
  return next;
}

function processMessageContent(content, opts) {
  if (typeof content === 'string') return processStringPart(content, opts);
  if (!Array.isArray(content)) return content;
  const textIdx = [];
  content.forEach((p, idx) => { if (typeof p === 'string' || isTextPartObj(p)) textIdx.push(idx); });
  const [firstIdx, lastIdx] = [textIdx[0] ?? -1, textIdx[textIdx.length - 1] ?? -1];
  return content.map((part, idx) => {
    const partOpts = { ...opts, prefix: idx === firstIdx ? opts.prefix : '', suffix: idx === lastIdx ? opts.suffix : '' };
    if (typeof part === 'string') return processStringPart(part, partOpts);
    return isTextPartObj(part) ? { ...part, text: processStringPart(part.text, partOpts) } : part;
  });
}

function collectReadOnlyAnchors(cfg, anchors) {
  if (typeof cfg.user_input === 'string' && cfg.user_input.trim()) {
    collectAnchorsFromText(cfg.user_input, cfg.user_input, anchors);
  }
  if (!Array.isArray(cfg.ordered_prompts)) return;
  const lastObjIdx = findLastPromptObjIdx(cfg.ordered_prompts);
  cfg.ordered_prompts.forEach((item, idx) => {
    if (!item || typeof item !== 'object' || item.content === undefined || isCtxBoundaryContent(item.content)) return;
    if (idx === lastObjIdx && item.role === 'assistant') return;
    for (const part of extractMessageTextParts(item.content)) collectAnchorsFromText(part, part, anchors);
  });
}

function assignUserInputExactFallback(entry, cfg) {
  if (typeof cfg.user_input === 'string' && cfg.user_input.trim()) {
    entry.userInputExact = stripCtxMarkersText(cfg.user_input);
  } else if (Array.isArray(cfg.ordered_prompts)) {
    const lastOrdUser = stripCtxMarkersText(findLastUserMessageText(cfg.ordered_prompts));
    if (lastOrdUser && !KONATA_BOILERPLATE_STRINGS.has(lastOrdUser)) entry.userInputExact = lastOrdUser;
  }
}

/**
 * 在调用 generateRaw 前对发送副本执行加强破限处理并登记在飞请求指纹（始终追踪，即使总开关关闭）
 */
export function shieldGenerateConfig(rawCfg, options = {}) {
  pruneExpiredMarkers();
  const cfg = rawCfg && typeof rawCfg === 'object' ? { ...rawCfg } : {};
  const flags = getEffectiveJbShieldFlags(options);
  let contextMask = [];
  if (Array.isArray(cfg.ordered_prompts)) {
    contextMask = cfg.ordered_prompts.map(isContextPromptItem);
    cfg.ordered_prompts = cfg.ordered_prompts.map(stripContextMeta);
  }

  const markers = getInFlightMarkers();
  ensureShieldResetRegistered();
  const reqMarker = flags.random_perturb
    ? `<!-- ${pick(SHIELD_WORDS)}-turn rev.${randInt(1000, 9999)} (${randomSafeToken(10)}) -->`
    : '';
  const markerKey = reqMarker || `fx-shield-${Date.now()}-${randomSafeToken(10)}`;
  const processedTexts = new Set();
  const anchors = new Set();
  const hasKonataFront = Array.isArray(cfg.ordered_prompts) && cfg.ordered_prompts.some(
    (m) => m && typeof m === 'object' && typeof m.content === 'string' && KONATA_BOILERPLATE_STRINGS.has(m.content.trim())
  );
  const entry = {
    expiresAt: Date.now() + 90000, flags, reqMarker: '', processedTexts, anchors, hasKonataFront, userInputExact: '',
  };
  entry.shieldOutgoing = (msgs) => applyShieldToOutgoingMessages(msgs, entry);
  markers.set(markerKey, entry);

  const release = () => { getInFlightMarkers().delete(markerKey); };
  if (!flags.anyEnabled) {
    collectReadOnlyAnchors(cfg, anchors);
    if (anchors.size === 0) assignUserInputExactFallback(entry, cfg);
    return { config: cfg, flags, release };
  }

  if (typeof cfg.user_input === 'string' && cfg.user_input.trim()) {
    cfg.user_input = processStringPart(cfg.user_input, {
      flags,
      prefix: flags.random_perturb ? buildShieldCommentBlock(3, 6, false) : '',
      suffix: flags.random_perturb ? buildShieldCommentBlock(4, 8, true) : '',
      processedTexts,
      anchors,
    });
  }

  if (Array.isArray(cfg.injects)) {
    cfg.injects = cfg.injects.map((inj) => (!inj || typeof inj !== 'object' || inj.content === undefined
      ? inj : { ...inj, content: processMessageContent(inj.content, { flags, processedTexts }) }));
  }

  let reqMarkerInjected = false;
  if (Array.isArray(cfg.ordered_prompts)) {
    let firstSystemDone = false;
    let firstAssistantDone = false;
    const lastObjIdx = findLastPromptObjIdx(cfg.ordered_prompts);
    cfg.ordered_prompts = cfg.ordered_prompts.map((item, idx) => {
      if (!item || typeof item !== 'object' || item.content === undefined || isCtxBoundaryContent(item.content)) return item;
      if (idx === lastObjIdx && item.role === 'assistant') return item;
      const isCtx = Boolean(contextMask[idx]);
      let [prefix, suffix] = ['', ''];
      if (flags.random_perturb) {
        if (item.role === 'system' && !firstSystemDone && !isCtx) {
          firstSystemDone = true;
          reqMarkerInjected = true;
          prefix = `${reqMarker}\n${buildShieldCommentBlock(8, 16, true)}`;
        } else if (item.role === 'assistant' && !firstAssistantDone && !isCtx) {
          firstAssistantDone = true;
          prefix = buildShieldCommentBlock(3, 6, true);
        }
        if (idx === lastObjIdx) suffix = buildShieldCommentBlock(4, 8, true);
      }
      return { ...item, content: processMessageContent(item.content, { flags, prefix, suffix, processedTexts, anchors }) };
    });
  }

  if (flags.random_perturb && !reqMarkerInjected) {
    const pickTargetIdx = (preferOuter) => (Array.isArray(cfg.ordered_prompts)
      ? cfg.ordered_prompts.findIndex((m, idx) => (
        (!preferOuter || !contextMask[idx]) && m && typeof m === 'object'
        && hasNonEmptyMessageContent(m.content) && !isCtxBoundaryContent(m.content)
        && !(idx === cfg.ordered_prompts.length - 1 && m.role === 'assistant')
      ))
      : -1);
    const outerIdx = pickTargetIdx(true);
    const targetIdx = outerIdx >= 0 ? outerIdx : (typeof cfg.user_input === 'string' && cfg.user_input.trim() ? -1 : pickTargetIdx(false));
    if (targetIdx >= 0) {
      cfg.ordered_prompts[targetIdx] = { ...cfg.ordered_prompts[targetIdx], content: prependMarkerToContent(cfg.ordered_prompts[targetIdx].content, reqMarker) };
      for (const p of extractMessageTextParts(cfg.ordered_prompts[targetIdx].content)) processedTexts.add(p);
      reqMarkerInjected = true;
    } else if (typeof cfg.user_input === 'string' && cfg.user_input.trim()) {
      cfg.user_input = `${reqMarker}\n${cfg.user_input}`;
      processedTexts.add(cfg.user_input);
      reqMarkerInjected = true;
    }
  }
  entry.reqMarker = reqMarkerInjected ? reqMarker : '';
  if (!entry.reqMarker && anchors.size === 0) assignUserInputExactFallback(entry, cfg);

  if (flags.tool_call) {
    if (Array.isArray(cfg.ordered_prompts)) {
      cfg.ordered_prompts = wrapContextPromptRuns(cfg.ordered_prompts, contextMask);
    } else if (typeof cfg.user_input === 'string' && cfg.user_input.trim()) {
      cfg.user_input = `${WUWA_CTX_BEGIN}\n${cfg.user_input}\n${WUWA_CTX_END}`;
      processedTexts.add(cfg.user_input);
    }
  }

  return { config: cfg, flags, release };
}

export function findMatchingInFlightEntry(markers, messages) {
  const allParts = [];
  for (const msg of messages) allParts.push(...extractMessageTextParts(msg?.content));
  const allText = allParts.join('\n');

  for (const entry of markers.values()) {
    if (entry && typeof entry === 'object' && entry.reqMarker && allText.includes(entry.reqMarker)) return entry;
  }

  const lastUserText = findLastUserMessageText(messages);
  const lastUserClean = stripCtxMarkersText(lastUserText);
  const msgHasKonataPreset = allParts.some((t) => KONATA_MAIN_SHARED_MARKERS.some((k) => t.includes(k)));
  for (const entry of markers.values()) {
    if (!entry || typeof entry !== 'object' || entry.reqMarker) continue;
    for (const anchor of entry.anchors || []) {
      if (anchor && allText.includes(anchor)) return entry;
    }
    if (
      entry.userInputExact
      && (lastUserText === entry.userInputExact || lastUserClean === entry.userInputExact)
      && (!msgHasKonataPreset || entry.hasKonataFront)
    ) {
      return entry;
    }
  }
  return null;
}

/** 对即将发送的 messages（含展开的世界书/聊天记录）补齐关键词替换与随机扰动，跳过边界标记与末尾 prefill */
export function applyShieldToOutgoingMessages(messages, entry) {
  if (!Array.isArray(messages) || !entry?.flags) return false;
  const { flags, processedTexts } = entry;
  if (!flags.random_perturb && !flags.keyword_replace) return false;
  let lastNonEmptyIdx = -1;
  messages.forEach((m, idx) => {
    if (m && typeof m === 'object' && hasNonEmptyMessageContent(m.content)) lastNonEmptyIdx = idx;
  });
  let changed = false;
  for (let i = 0; i < messages.length; i++) {
    const msg = messages[i];
    if (!msg || typeof msg !== 'object') continue;
    if (msg.role === 'tool' || msg.role === 'function') continue;
    if (msg.role === 'assistant' && (i === messages.length - 1 || i === lastNonEmptyIdx)) continue;
    if (typeof msg.content !== 'string' && !Array.isArray(msg.content)) continue;
    const next = processMessageContent(msg.content, { flags, processedTexts, skipAlreadyShielded: true });
    if (next !== msg.content) {
      msg.content = next;
      changed = true;
    }
  }
  return changed;
}

/**
 * 监听酒馆 CHAT_COMPLETION_SETTINGS_READY：仅当命中终端自身的在飞请求时，
 * 对展开的历史/世界书消息补齐加强破限处理并执行工具调用注入/外部工具剥离，绝不触碰主聊天请求。
 */
export function handleTerminalShieldSettingsReady(data) {
  pruneExpiredMarkers();
  const markers = getInFlightMarkers();
  if (markers.size === 0 || !data || typeof data !== 'object' || !Array.isArray(data.messages)) return;
  const entry = findMatchingInFlightEntry(markers, data.messages);
  if (!entry) return;
  applyShieldToOutgoingMessages(data.messages, entry);
  const ch = resolveFallbackChannelInfo();
  applyTerminalToolCallPolicy(data, entry, { fallbackModel: ch.model, fallbackSource: ch.source, isCustomApi: ch.isCustomApi });
}

/** 根据发送时捕获的开关快照自动还原注音、零宽字符与回声注释 */
export function unmaskShieldedOutput(rawText, flags = null) {
  if (typeof rawText !== 'string' || !rawText) return '';
  const effective = flags && typeof flags === 'object' ? flags : getEffectiveJbShieldFlags();
  let out = rawText;
  if (effective.keyword_replace) out = reverseSanitizedText(out);
  if (effective.random_perturb || hasEchoedShieldComment(out)) out = stripEchoedShieldComments(out);
  return out;
}
