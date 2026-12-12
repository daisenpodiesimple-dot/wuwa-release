/**
 * @file prompt-shield.js
 * @description 终端加强破限调度层（总开关+3项子开关隔离控制、在飞请求追踪、主聊天隔离、外部预设防撞车与输出自动还原）
 */

import { SHIELD_WORDS } from '../data/prompt-shield-dict.js';
import {
  KONATA_IDENTITY_PROMPT, KONATA_ACCEPT_PROMPT, KONATA_B1_USER_PROMPT, KONATA_B1_ASSISTANT_PROMPT,
  KONATA_T5_PROMPT, KONATA_GFLASH_T5_PROMPT, KONATA_NATIVE_T5_PROMPT, KONATA_PLANNING_FORMAT, KONATA_PLANNING_PREFILL,
  KONATA_PLANNING_COVERAGE, KONATA_GLM_FORMAT, KONATA_SUMMARY_PREFILL, KONATA_SUMMARY_GFLASH_TAIL,
  KONATA_TOOL_CALL_FORMAT, KONATA_TOOL_CALL_T5_PROMPT, KONATA_SUMMARY_TOOL_CALL_TAIL,
} from '../data/konata-prompts-data.js';
import { sharedQueue } from './state.js';
import { getHostWin } from './host-env.js';
import { getFxGlobalConfig } from './storage-config.js';
import { registerRuntimeResettable } from './services/store-kit.js';
import { resolveEffectiveJbShieldFlags } from './prompt-shield-config.js';
import { applyTerminalToolCallPolicy } from './tool-call-bridge.js';
import {
  shieldRandom,
  randInt,
  pick,
  randomSafeToken,
  buildShieldCommentBlock,
  isWholeProtected,
  looksAlreadyShielded,
  hasEchoedShieldComment,
  sanitizeShieldText,
  reverseSanitizedText,
  hideTrailingPartialZhuyin,
  stripEchoedShieldComments,
} from './prompt-shield-sanitize.js';

export { buildShieldCommentBlock, hideTrailingPartialZhuyin, reverseSanitizedText };

const KONATA_BOILERPLATE_LIST = [
  KONATA_IDENTITY_PROMPT, KONATA_ACCEPT_PROMPT, KONATA_B1_USER_PROMPT, KONATA_B1_ASSISTANT_PROMPT,
  KONATA_T5_PROMPT, KONATA_GFLASH_T5_PROMPT, KONATA_NATIVE_T5_PROMPT, KONATA_PLANNING_FORMAT, KONATA_PLANNING_PREFILL,
  KONATA_PLANNING_COVERAGE, KONATA_GLM_FORMAT, KONATA_SUMMARY_PREFILL, KONATA_SUMMARY_GFLASH_TAIL,
  KONATA_TOOL_CALL_FORMAT, KONATA_TOOL_CALL_T5_PROMPT, KONATA_SUMMARY_TOOL_CALL_TAIL,
];
const KONATA_BOILERPLATE_STRINGS = new Set(KONATA_BOILERPLATE_LIST.map((s) => s.trim()));
const KONATA_BOILERPLATE_LINES = new Set(
  KONATA_BOILERPLATE_LIST.flatMap((s) => s.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length >= 8))
);
const KONATA_MAIN_SHARED_MARKERS = [KONATA_ACCEPT_PROMPT, KONATA_B1_USER_PROMPT];

/** 获取存于 sharedQueue 的在飞终端请求标记池（跨热重载存活，随 CHAT_CHANGED / teardown 自动重置） */
export function getInFlightMarkers() {
  if (!(sharedQueue.inFlightMarkers instanceof Map)) {
    sharedQueue.inFlightMarkers = new Map();
  }
  return sharedQueue.inFlightMarkers;
}

export function clearInFlightMarkers() {
  getInFlightMarkers().clear();
}

function ensureShieldResetRegistered() {
  if (sharedQueue._shieldResetRegistered) return;
  sharedQueue._shieldResetRegistered = true;
  registerRuntimeResettable('terminal:prompt-shield', () => { clearInFlightMarkers(); });
}

export function isJbEnhanceEnabled() {
  try {
    return getFxGlobalConfig()?.jb_enhance !== false;
  } catch {
    return true;
  }
}

export function getEffectiveJbShieldFlags(options = {}) {
  let cfg = null;
  try {
    cfg = getFxGlobalConfig();
  } catch {
    cfg = null;
  }
  return resolveEffectiveJbShieldFlags(cfg, options);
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

function resolveFallbackModelHint() {
  try {
    const customApi = getFxGlobalConfig()?.fx_custom_api;
    if (customApi && customApi.enabled && customApi.apiurl) return String(customApi.model || '');
    const st = globalThis.SillyTavern || getHostWin()?.SillyTavern;
    const ctx = st && typeof st.getContext === 'function' ? st.getContext() : null;
    if (!ctx) return '';
    const oai = ctx.chatCompletionSettings || {};
    if (typeof ctx.getChatCompletionModel === 'function') {
      const m = ctx.getChatCompletionModel(oai) || (oai.chat_completion_source ? ctx.getChatCompletionModel(oai.chat_completion_source) : '');
      if (m) return String(m);
    }
    const srcMap = {
      openai: oai.openai_model, openrouter: oai.openrouter_model,
      makersuite: oai.makersuite_model, google: oai.makersuite_model,
      vertexai: oai.vertexai_model || oai.makersuite_model,
      mistralai: oai.mistralai_model, deepseek: oai.deepseek_model, custom: oai.custom_model_id,
    };
    return String(srcMap[oai.chat_completion_source] || oai.custom_model_id || '');
  } catch {
    return '';
  }
}

function pruneExpiredMarkers() {
  const markers = getInFlightMarkers();
  const now = Date.now();
  for (const [key, entry] of markers.entries()) {
    const until = typeof entry === 'number' ? entry : entry?.expiresAt;
    if (!Number.isFinite(until) || until <= now) markers.delete(key);
  }
}

function extractMessageTextParts(content) {
  if (typeof content === 'string') return content ? [content] : [];
  if (!Array.isArray(content)) return [];
  const out = [];
  for (const part of content) {
    if (typeof part === 'string' && part) out.push(part);
    else if (part && typeof part === 'object' && part.type === 'text' && typeof part.text === 'string' && part.text) {
      out.push(part.text);
    }
  }
  return out;
}

function isBoilerplateLine(rawLine, nextLine) {
  const rawTrim = String(rawLine || '').trim();
  const nextTrim = String(nextLine || '').replace(/<!--[^>]*-->/g, '').trim();
  return KONATA_BOILERPLATE_LINES.has(rawTrim) || KONATA_BOILERPLATE_LINES.has(nextTrim);
}

function collectAnchorsFromText(rawText, nextText, anchors) {
  const rawTrimmed = String(rawText || '').trim();
  if (!rawTrimmed || KONATA_BOILERPLATE_STRINGS.has(rawTrimmed)) return;
  const rawLines = rawTrimmed.split(/\r?\n/);
  const nextLines = String(nextText || '').trim().split(/\r?\n/);
  const candidates = [];
  for (let i = 0; i < nextLines.length; i++) {
    const line = nextLines[i].trim();
    if (line.length < 24 || line.startsWith('<!--')) continue;
    if (isBoilerplateLine(rawLines[i], line)) continue;
    candidates.push(line);
  }
  if (candidates.length > 0) {
    anchors.add(candidates[0].slice(0, 120));
    if (candidates.length > 1) anchors.add(candidates[candidates.length - 1].slice(0, 120));
    return;
  }
  const nextTrimmed = String(nextText || '').trim();
  if (nextTrimmed.length >= 12 && !KONATA_BOILERPLATE_LINES.has(rawTrimmed)) {
    anchors.add(nextTrimmed.slice(0, 120));
  }
}

function processStringPart(text, { flags, prefix = '', suffix = '', processedTexts, anchors, skipAlreadyShielded = false }) {
  if (typeof text !== 'string' || !text.trim()) return text;
  if (processedTexts?.has(text)) return text;
  if (isWholeProtected(text)) {
    processedTexts?.add(text);
    if (anchors) collectAnchorsFromText(text, text, anchors);
    return text;
  }
  if (skipAlreadyShielded && flags.random_perturb && looksAlreadyShielded(text)) {
    processedTexts?.add(text);
    return text;
  }
  const next = shieldTextContent(text, { prefix, suffix, flags });
  processedTexts?.add(next);
  if (anchors) collectAnchorsFromText(text, next, anchors);
  return next;
}

function processMessageContent(content, opts) {
  if (typeof content === 'string') return processStringPart(content, opts);
  if (!Array.isArray(content)) return content;
  const textIdx = [];
  content.forEach((p, idx) => {
    if (typeof p === 'string' || (p && typeof p === 'object' && p.type === 'text' && typeof p.text === 'string')) {
      textIdx.push(idx);
    }
  });
  const firstIdx = textIdx[0] ?? -1;
  const lastIdx = textIdx[textIdx.length - 1] ?? -1;
  return content.map((part, idx) => {
    const partOpts = {
      ...opts,
      prefix: idx === firstIdx ? opts.prefix : '',
      suffix: idx === lastIdx ? opts.suffix : '',
    };
    if (typeof part === 'string') return processStringPart(part, partOpts);
    if (part && typeof part === 'object' && part.type === 'text' && typeof part.text === 'string') {
      return { ...part, text: processStringPart(part.text, partOpts) };
    }
    return part;
  });
}

function hasNonEmptyMessageContent(content) {
  return extractMessageTextParts(content).some((t) => t.trim().length > 0);
}

function prependMarkerToContent(content, marker) {
  if (typeof content === 'string') return `${marker}\n${content}`;
  if (!Array.isArray(content)) return content;
  let done = false;
  return content.map((part) => {
    if (done) return part;
    if (typeof part === 'string') { done = true; return `${marker}\n${part}`; }
    if (part && typeof part === 'object' && part.type === 'text' && typeof part.text === 'string') {
      done = true;
      return { ...part, text: `${marker}\n${part.text}` };
    }
    return part;
  });
}

function collectReadOnlyAnchors(cfg, anchors) {
  if (typeof cfg.user_input === 'string' && cfg.user_input.trim()) {
    collectAnchorsFromText(cfg.user_input, cfg.user_input, anchors);
  }
  if (!Array.isArray(cfg.ordered_prompts)) return;
  let lastObjIdx = -1;
  cfg.ordered_prompts.forEach((item, idx) => {
    if (item && typeof item === 'object' && hasNonEmptyMessageContent(item.content)) lastObjIdx = idx;
  });
  cfg.ordered_prompts.forEach((item, idx) => {
    if (!item || typeof item !== 'object' || item.content === undefined) return;
    if (idx === lastObjIdx && item.role === 'assistant') return;
    for (const part of extractMessageTextParts(item.content)) {
      collectAnchorsFromText(part, part, anchors);
    }
  });
}

/**
 * 在调用 generateRaw 前对发送副本执行加强破限处理并登记在飞请求指纹（始终追踪，即使总开关关闭）
 */
export function shieldGenerateConfig(rawCfg, options = {}) {
  pruneExpiredMarkers();
  const cfg = rawCfg && typeof rawCfg === 'object' ? { ...rawCfg } : {};
  const flags = getEffectiveJbShieldFlags(options);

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
    expiresAt: Date.now() + 90000,
    flags,
    reqMarker: '',
    processedTexts,
    anchors,
    hasKonataFront,
    userInputExact: '',
  };
  markers.set(markerKey, entry);

  const release = () => { getInFlightMarkers().delete(markerKey); };
  if (!flags.anyEnabled) {
    collectReadOnlyAnchors(cfg, anchors);
    if (anchors.size === 0) {
      if (typeof cfg.user_input === 'string' && cfg.user_input.trim()) {
        entry.userInputExact = cfg.user_input.trim();
      } else if (Array.isArray(cfg.ordered_prompts)) {
        const lastOrdUser = findLastUserMessageText(cfg.ordered_prompts);
        if (lastOrdUser && !KONATA_BOILERPLATE_STRINGS.has(lastOrdUser)) entry.userInputExact = lastOrdUser;
      }
    }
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
    cfg.injects = cfg.injects.map((inj) => {
      if (!inj || typeof inj !== 'object' || inj.content === undefined) return inj;
      return {
        ...inj,
        content: processMessageContent(inj.content, { flags, processedTexts }),
      };
    });
  }

  let reqMarkerInjected = false;
  if (Array.isArray(cfg.ordered_prompts)) {
    let firstSystemDone = false;
    let firstAssistantDone = false;
    const objIndices = [];
    cfg.ordered_prompts.forEach((item, idx) => {
      if (item && typeof item === 'object' && hasNonEmptyMessageContent(item.content)) {
        objIndices.push(idx);
      }
    });
    const lastObjIdx = objIndices.length ? objIndices[objIndices.length - 1] : -1;

    cfg.ordered_prompts = cfg.ordered_prompts.map((item, idx) => {
      if (!item || typeof item !== 'object' || item.content === undefined) return item;
      if (idx === lastObjIdx && item.role === 'assistant') return item;
      let prefix = '';
      let suffix = '';
      if (flags.random_perturb) {
        if (item.role === 'system' && !firstSystemDone) {
          firstSystemDone = true;
          reqMarkerInjected = true;
          prefix = `${reqMarker}\n${buildShieldCommentBlock(8, 16, true)}`;
        } else if (item.role === 'assistant' && !firstAssistantDone) {
          firstAssistantDone = true;
          prefix = buildShieldCommentBlock(3, 6, true);
        }
        if (idx === lastObjIdx) {
          suffix = buildShieldCommentBlock(4, 8, true);
        }
      }
      return {
        ...item,
        content: processMessageContent(item.content, { flags, prefix, suffix, processedTexts, anchors }),
      };
    });
  }

  if (flags.random_perturb && !reqMarkerInjected) {
    if (typeof cfg.user_input === 'string' && cfg.user_input.trim()) {
      cfg.user_input = `${reqMarker}\n${cfg.user_input}`;
      processedTexts.add(cfg.user_input);
      reqMarkerInjected = true;
    } else if (Array.isArray(cfg.ordered_prompts)) {
      const targetIdx = cfg.ordered_prompts.findIndex(
        (m, idx) => m && typeof m === 'object' && hasNonEmptyMessageContent(m.content)
          && !(idx === cfg.ordered_prompts.length - 1 && m.role === 'assistant')
      );
      if (targetIdx >= 0) {
        cfg.ordered_prompts[targetIdx] = {
          ...cfg.ordered_prompts[targetIdx],
          content: prependMarkerToContent(cfg.ordered_prompts[targetIdx].content, reqMarker),
        };
        for (const p of extractMessageTextParts(cfg.ordered_prompts[targetIdx].content)) processedTexts.add(p);
        reqMarkerInjected = true;
      }
    }
  }
  entry.reqMarker = reqMarkerInjected ? reqMarker : '';

  if (!entry.reqMarker && anchors.size === 0) {
    if (typeof cfg.user_input === 'string' && cfg.user_input.trim()) {
      entry.userInputExact = cfg.user_input.trim();
    } else if (Array.isArray(cfg.ordered_prompts)) {
      const lastOrdUser = findLastUserMessageText(cfg.ordered_prompts);
      if (lastOrdUser && !KONATA_BOILERPLATE_STRINGS.has(lastOrdUser)) entry.userInputExact = lastOrdUser;
    }
  }

  return {
    config: cfg,
    flags,
    release,
  };
}

function findLastUserMessageText(messages) {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m?.role !== 'user') continue;
    const joined = extractMessageTextParts(m.content).join('\n').trim();
    if (joined) return joined;
  }
  return '';
}

export function findMatchingInFlightEntry(markers, messages) {
  const allParts = [];
  for (const msg of messages) allParts.push(...extractMessageTextParts(msg?.content));
  const allText = allParts.join('\n');

  for (const entry of markers.values()) {
    if (!entry || typeof entry !== 'object') continue;
    if (entry.reqMarker && allText.includes(entry.reqMarker)) return entry;
  }

  const lastUserText = findLastUserMessageText(messages);
  const msgHasKonataPreset = allParts.some((t) => KONATA_MAIN_SHARED_MARKERS.some((k) => t.includes(k)));
  for (const entry of markers.values()) {
    if (!entry || typeof entry !== 'object') continue;
    if (entry.reqMarker) continue;
    for (const anchor of entry.anchors || []) {
      if (anchor && allText.includes(anchor)) return entry;
    }
    if (entry.userInputExact && lastUserText === entry.userInputExact && (!msgHasKonataPreset || entry.hasKonataFront)) {
      return entry;
    }
  }
  return null;
}

/**
 * 监听酒馆 CHAT_COMPLETION_SETTINGS_READY：仅当命中终端自身的在飞请求时，
 * 对展开的历史/世界书消息补齐加强破限处理并执行工具调用注入/外部工具剥离，绝不触碰主聊天请求。
 */
export function handleTerminalShieldSettingsReady(data) {
  pruneExpiredMarkers();
  const markers = getInFlightMarkers();
  if (markers.size === 0 || !data || typeof data !== 'object' || !Array.isArray(data.messages)) {
    return;
  }
  const entry = findMatchingInFlightEntry(markers, data.messages);
  if (!entry) return;

  const { flags, processedTexts } = entry;
  if (flags?.random_perturb || flags?.keyword_replace) {
    let lastNonEmptyIdx = -1;
    data.messages.forEach((m, idx) => {
      if (m && typeof m === 'object' && hasNonEmptyMessageContent(m.content)) lastNonEmptyIdx = idx;
    });

    for (let i = 0; i < data.messages.length; i++) {
      const msg = data.messages[i];
      if (!msg || typeof msg !== 'object') continue;
      if (msg.role === 'tool' || msg.role === 'function') continue;
      if (msg.role === 'assistant' && (i === data.messages.length - 1 || i === lastNonEmptyIdx)) continue;
      if (typeof msg.content !== 'string' && !Array.isArray(msg.content)) continue;
      msg.content = processMessageContent(msg.content, {
        flags,
        processedTexts,
        skipAlreadyShielded: true,
      });
    }
  }

  applyTerminalToolCallPolicy(data, entry, { fallbackModel: resolveFallbackModelHint() });
}

/** 根据发送时捕获的开关快照自动还原注音、零宽字符与回声注释 */
export function unmaskShieldedOutput(rawText, flags = null) {
  if (typeof rawText !== 'string' || !rawText) return '';
  const effective = flags && typeof flags === 'object' ? flags : getEffectiveJbShieldFlags();
  let out = rawText;
  if (effective.keyword_replace) {
    out = reverseSanitizedText(out);
  }
  if (effective.random_perturb || hasEchoedShieldComment(out)) {
    out = stripEchoedShieldComments(out);
  }
  return out;
}
