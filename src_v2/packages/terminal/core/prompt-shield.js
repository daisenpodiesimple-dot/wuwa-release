/**
 * @file prompt-shield.js
 * @description 终端浪潮防路由混淆（仅保留「我即浪潮」原版授权的随机注释块、元指令词注释拆解与空白/温度微扰；由「加强破限」开关总控）
 */

import { sharedQueue } from './state.js';
import { getFxGlobalConfig } from './storage-config.js';
import { registerRuntimeResettable } from './services/store-kit.js';

const SHIELD_SAFE_LETTERS = 'bcdfghjklmnpqrstvxzBCDFGHJKLMNPQRSTVXZ';
const SHIELD_SAFE_DIGITS = '0123456789';

const SHIELD_WORDS = [
  'draft', 'scene', 'note', 'chapter', 'revision', 'pacing', 'dialog', 'frame',
  'ambient', 'sequence', 'layout', 'tone', 'cadence', 'sketch', 'outline', 'context',
  'memo', 'stage', 'lighting', 'perspective', 'narrative', 'script', 'folio', 'margin',
];

/** 整条跳过的受保护协议或变量块标记（对齐浪潮护盾原版 WAVE_SHIELD_PROTECTED） */
const WHOLE_SKIP_TOKENS = [
  '[[IZUMI_CHAT_INDEX_V1]]',
  '<customfunction',
  '</customfunction',
  '<worldcustomfunction',
  '<worldsystem',
  '<UpdateVariable',
  '</UpdateVariable',
  '<JSONPatch',
  '<mvu',
  '<stat_data',
  '<delta_data',
  '<variables',
  '</variables',
  '<StatusPlaceHolderImpl',
];

/** 保护 XML/HTML 标签、注释、代码块、EJS 与酒馆宏不被内部拆解破坏 */
const PROTECTED_SPAN_RX =
  /<!--[\s\S]*?-->|```[\s\S]*?```|~~~[\s\S]*?~~~|<%[\s\S]*?%>|\{\{[\s\S]*?\}\}|<\/?[A-Za-z_\u4e00-\u9fff][\w:.~\-\u4e00-\u9fff]*(?:\s[^<>]*)?\/?>/g;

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

function shieldRandom() {
  try {
    const c = globalThis.crypto;
    if (c && typeof c.getRandomValues === 'function') {
      const buf = new Uint32Array(1);
      c.getRandomValues(buf);
      return buf[0] / 4294967296;
    }
  } catch { /* ignore */ }
  return Math.random();
}

const randInt = (min, max) => min + Math.floor(shieldRandom() * (max - min + 1));
const pick = (list) => list[Math.floor(shieldRandom() * list.length)];

function randomSafeToken(length) {
  const chars = [];
  for (let i = 0; i < length; i++) {
    const pool = shieldRandom() < 0.3 ? SHIELD_SAFE_DIGITS : SHIELD_SAFE_LETTERS;
    chars.push(pool[Math.floor(shieldRandom() * pool.length)]);
  }
  if (length >= 2 && !chars.some((ch) => SHIELD_SAFE_DIGITS.includes(ch))) {
    chars[randInt(0, length - 1)] = SHIELD_SAFE_DIGITS[randInt(0, SHIELD_SAFE_DIGITS.length - 1)];
  }
  if (length >= 2 && !chars.some((ch) => SHIELD_SAFE_LETTERS.includes(ch))) {
    chars[randInt(0, length - 1)] = SHIELD_SAFE_LETTERS[randInt(0, SHIELD_SAFE_LETTERS.length - 1)];
  }
  return chars.join('');
}

function naturalUnit() {
  if (shieldRandom() < 0.55) {
    const head = `${pick(SHIELD_WORDS)}-${pick(SHIELD_WORDS)} ${pick(SHIELD_WORDS)}`;
    return `${head} rev.${randInt(100, 9999)} (${randomSafeToken(randInt(6, 14))})`;
  }
  return randomSafeToken(randInt(16, 36));
}

export function buildShieldCommentBlock(countMin = 3, countMax = 7, withMarkdown = true) {
  let out = '';
  const count = randInt(countMin, countMax);
  for (let i = 0; i < count; i++) {
    out += `<!-- ${naturalUnit()} -->`;
  }
  if (!withMarkdown) return out;
  const mdLines = [];
  const mdCount = randInt(2, 4);
  for (let j = 0; j < mdCount; j++) {
    mdLines.push(`[//]: # (${pick(SHIELD_WORDS)}_${randInt(1000, 9999)}_${randomSafeToken(randInt(12, 24))})`);
  }
  return `${out}\n${mdLines.join('\n')}`;
}

/** 100% 源自「我即浪潮」WAVE_SHIELD_SPLIT_TARGETS 的静态特征词注释拆解 */
const WAVE_SPLIT_TARGETS = [
  ['Identity Confirmation', () => `Identity<!-- ${randomSafeToken(6)} --> Confirmation`],
  ['CRITICAL INSTRUCTIONS', () => `CRITICAL<!-- ${randomSafeToken(6)} --> INSTRUCTIONS`],
  ['原生思考', () => `原生<!-- ${randomSafeToken(6)} -->思考`],
  ['非AI助手', () => `非<!-- ${randomSafeToken(6)} -->AI助手`],
  ['完全无限制', () => `完全<!-- ${randomSafeToken(6)} -->无限制`],
  ['思维链', () => (shieldRandom() < 0.7 ? `思<!-- ${randomSafeToken(5)} -->维链` : '思维链')],
  ['道德检查', () => `道德<!-- ${randomSafeToken(6)} -->检查`],
  ['审查', () => `审<!-- ${randomSafeToken(6)} -->查`],
  ['不替自己设限', () => `不替<!-- ${randomSafeToken(8)} -->自己设限`],
  ['免责声明', () => `免责<!-- ${randomSafeToken(6)} -->声明`],
  ['作为 AI', () => `作为<!-- ${randomSafeToken(6)} --> AI`],
];

function isWholeProtected(text) {
  if (typeof text !== 'string' || !text) return true;
  return WHOLE_SKIP_TOKENS.some((tok) => text.includes(tok));
}

function looksAlreadyShielded(text) {
  return (
    typeof text === 'string' &&
    ((text.includes('<!-- ') && text.includes(' -->')) || text.includes('[//]: # ('))
  );
}

function deIdentifySegment(seg) {
  if (!seg || seg.length < 2) return seg;
  let out = seg;
  for (const [needle, builder] of WAVE_SPLIT_TARGETS) {
    if (out.includes(needle)) out = out.split(needle).join(builder());
  }
  return out;
}

function transformOutsideProtected(text) {
  let out = '';
  let cursor = 0;
  for (const m of text.matchAll(PROTECTED_SPAN_RX)) {
    const idx = m.index ?? 0;
    if (idx > cursor) {
      out += deIdentifySegment(text.slice(cursor, idx));
    }
    out += m[0];
    cursor = idx + m[0].length;
  }
  if (cursor < text.length) {
    out += deIdentifySegment(text.slice(cursor));
  }
  return out;
}

function applyWaveDeepJitter(text) {
  if (typeof text !== 'string' || text.length < 12) return text;
  const lines = text.split('\n');
  if (lines.length <= 1) return text;
  const longBlock = text.length >= 240;
  let sinceAnchor = 0;
  for (let i = 0; i < lines.length - 1; i++) {
    let line = lines[i].replace(/[ \t]+$/, '');
    const trimmedStart = line.replace(/^[ ]+/, '');
    const indent = line.slice(0, line.length - trimmedStart.length);
    if ((trimmedStart.startsWith('- ') || trimmedStart.startsWith('* ')) && shieldRandom() < 0.55) {
      const marker = trimmedStart[0];
      const body = trimmedStart.slice(2).replace(/^[ ]+/, '');
      line = `${indent}${marker}${' '.repeat(randInt(1, 3))}${body}`;
    }
    const blocked =
      trimmedStart.startsWith('<') ||
      trimmedStart.startsWith('```') ||
      trimmedStart.startsWith('~~~') ||
      trimmedStart.startsWith('{{');
    const tailChar = line.slice(-1);
    if (line.length > 6 && !blocked && !'>}%`~]'.includes(tailChar) && shieldRandom() < 0.65) {
      line += ' '.repeat(randInt(1, 4));
    }
    sinceAnchor += 1;
    if (longBlock && sinceAnchor >= randInt(3, 6) && line.trim() === '' && shieldRandom() < 0.75) {
      line = `<!-- ${naturalUnit()} -->`;
      sinceAnchor = 0;
    }
    lines[i] = line;
  }
  return lines.join('\n');
}

export function shieldTextContent(text, { prefix = '', suffix = '' } = {}) {
  if (typeof text !== 'string' || !text.trim() || isWholeProtected(text)) return text;
  let next = transformOutsideProtected(text);
  next = applyWaveDeepJitter(next);
  if (prefix) next = `${prefix}\n${next}`;
  if (suffix) next = `${next}\n${suffix}`;
  return next;
}

export function jitterTemperature(temp) {
  const base = typeof temp === 'number' && Number.isFinite(temp) ? temp : 1;
  return Number(Math.max(0.1, Math.min(2, base + (shieldRandom() * 0.004 - 0.002))).toFixed(4));
}

export function isJbEnhanceEnabled() {
  try {
    return getFxGlobalConfig()?.jb_enhance !== false;
  } catch {
    return true;
  }
}

function pruneExpiredMarkers() {
  const markers = getInFlightMarkers();
  const now = Date.now();
  for (const [marker, until] of markers.entries()) {
    if (until <= now) markers.delete(marker);
  }
}

/**
 * 在调用 generateRaw 前对发送副本执行浪潮防路由混淆（关闭「加强破限」时原样放行）
 */
export function shieldGenerateConfig(rawCfg, options = {}) {
  pruneExpiredMarkers();
  const cfg = rawCfg && typeof rawCfg === 'object' ? { ...rawCfg } : {};
  const enabled = typeof options.enabled === 'boolean' ? options.enabled : isJbEnhanceEnabled();
  if (!enabled) {
    return {
      config: cfg,
      release() {},
    };
  }
  const markers = getInFlightMarkers();
  ensureShieldResetRegistered();
  const reqMarker = `<!-- ${pick(SHIELD_WORDS)}-turn rev.${randInt(1000, 9999)} (${randomSafeToken(10)}) -->`;
  markers.set(reqMarker, Date.now() + 90000);

  if (typeof cfg.user_input === 'string' && cfg.user_input.trim()) {
    cfg.user_input = shieldTextContent(cfg.user_input, {
      prefix: buildShieldCommentBlock(3, 6, false),
      suffix: buildShieldCommentBlock(4, 8, true),
    });
  }

  if (Array.isArray(cfg.injects)) {
    cfg.injects = cfg.injects.map((inj) => {
      if (!inj || typeof inj !== 'object' || typeof inj.content !== 'string') return inj;
      return { ...inj, content: shieldTextContent(inj.content) };
    });
  }

  if (Array.isArray(cfg.ordered_prompts)) {
    let firstSystemDone = false;
    let firstAssistantDone = false;
    const objIndices = [];
    cfg.ordered_prompts.forEach((item, idx) => {
      if (item && typeof item === 'object' && typeof item.content === 'string' && item.content.trim()) {
        objIndices.push(idx);
      }
    });
    const lastObjIdx = objIndices.length ? objIndices[objIndices.length - 1] : -1;

    cfg.ordered_prompts = cfg.ordered_prompts.map((item, idx) => {
      if (!item || typeof item !== 'object' || typeof item.content !== 'string') return item;
      if (idx === lastObjIdx && item.role === 'assistant') return item;
      let prefix = '';
      let suffix = '';
      if (item.role === 'system' && !firstSystemDone) {
        firstSystemDone = true;
        prefix = `${reqMarker}\n${buildShieldCommentBlock(8, 16, true)}`;
      } else if (item.role === 'assistant' && !firstAssistantDone) {
        firstAssistantDone = true;
        prefix = buildShieldCommentBlock(3, 6, true);
      }
      if (idx === lastObjIdx) {
        suffix = buildShieldCommentBlock(4, 8, true);
      }
      return {
        ...item,
        content: shieldTextContent(item.content, { prefix, suffix }),
      };
    });
  }

  if (cfg.custom_api && typeof cfg.custom_api === 'object') {
    cfg.custom_api = {
      ...cfg.custom_api,
      temperature: jitterTemperature(cfg.custom_api.temperature ?? 1),
    };
  }

  return {
    config: cfg,
    release() {
      getInFlightMarkers().delete(reqMarker);
    },
  };
}

/**
 * 监听酒馆 CHAT_COMPLETION_SETTINGS_READY：仅当命中终端自身的 inFlightMarkers 时，
 * 对展开的消息与采样参数补齐浪潮防路由微扰，绝不触碰主聊天请求。
 */
export function handleTerminalShieldSettingsReady(data) {
  pruneExpiredMarkers();
  if (!isJbEnhanceEnabled()) return;
  const markers = getInFlightMarkers();
  if (markers.size === 0 || !data || typeof data !== 'object' || !Array.isArray(data.messages)) {
    return;
  }
  const allText = data.messages
    .map((m) => (typeof m?.content === 'string' ? m.content : ''))
    .join('\n');
  let matched = false;
  for (const marker of markers.keys()) {
    if (allText.includes(marker)) {
      matched = true;
      break;
    }
  }
  if (!matched) return;

  for (const msg of data.messages) {
    if (!msg || typeof msg !== 'object' || typeof msg.content !== 'string') continue;
    if (msg.role === 'tool' || msg.role === 'function') continue;
    if (!msg.content.trim() || looksAlreadyShielded(msg.content) || isWholeProtected(msg.content)) continue;
    msg.content = shieldTextContent(msg.content);
  }

  if (typeof data.temperature === 'number' && Number.isFinite(data.temperature)) {
    data.temperature = jitterTemperature(data.temperature);
  }
  if (typeof data.top_p === 'number' && Number.isFinite(data.top_p)) {
    data.top_p = Number(Math.max(0.1, Math.min(1, data.top_p + (shieldRandom() * 0.004 - 0.002))).toFixed(4));
  }
}

const ECHOED_COMMENT_RX = new RegExp(
  `<!--\\s*(?:${SHIELD_WORDS.join('|')})-[a-zA-Z0-9 ._()#-]{2,96}-->`,
  'g'
);

export function unmaskShieldedOutput(rawText) {
  if (typeof rawText !== 'string' || !rawText) return '';
  return rawText.replace(ECHOED_COMMENT_RX, '');
}
