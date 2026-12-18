/**
 * @file prompt-shield-sanitize.js
 * @description 终端加强破限纯文本管线：保护区掩码、注音转换、零宽分隔、关键词拆分、空白扰动、随机注释与容错还原
 */

import {
  SANITIZER_ZERO_WIDTH_CHAR,
  SHIELD_SAFE_LETTERS,
  SHIELD_SAFE_DIGITS,
  SHIELD_WORDS,
  WAVE_SPLIT_RULES,
  ZHUYIN_MAP,
  SENSITIVE_WORDS,
} from '../data/prompt-shield-dict.js';
import { WUWA_CTX_BEGIN, WUWA_CTX_END } from './tool-call-helpers.js';

const CTX_BOUNDARY_RX = /\[\[WUWA_CTX_(?:BEGIN|END)_9f4a2c\]\]/g;

const escapeRegex = (v) => String(v).replace(/[.*+?^${}()|[\]\\]/g, (c) => `\\${c}`);

const ZHUYIN_KEYS = Object.keys(ZHUYIN_MAP).sort((a, b) => b.length - a.length);
const ZHUYIN_PATTERN = new RegExp(ZHUYIN_KEYS.map(escapeRegex).join('|'), 'g');

const REVERSE_ZHUYIN_MAP = Object.create(null);
for (const [cn, zy] of Object.entries(ZHUYIN_MAP)) REVERSE_ZHUYIN_MAP[zy] = cn;
const REVERSE_ZHUYIN_KEYS = Object.keys(REVERSE_ZHUYIN_MAP).sort((a, b) => b.length - a.length);
const ZHUYIN_SEPARATOR_SOURCE = '[ \\u00A0\\u3000\\u200B]*';
const tolerantZhuyinSource = (key) =>
  key.split(' ').map((syl) => Array.from(syl).map(escapeRegex).join('\\u200B*')).join(ZHUYIN_SEPARATOR_SOURCE);
const TOLERANT_REVERSE_VALUES = REVERSE_ZHUYIN_KEYS.map((k) => REVERSE_ZHUYIN_MAP[k]);
const TOLERANT_REVERSE_PATTERN = new RegExp(REVERSE_ZHUYIN_KEYS.map((k) => `(${tolerantZhuyinSource(k)})`).join('|'), 'g');

const SANITIZER_REVERSE_HINT = /[ㄅ-ㄯㆠ-ㆿ\u200B]/;
const BOPOMOFO_LETTER = /[ㄅ-ㄯㆠ-ㆿ]/;
const isTrailingZhuyinChar = (code) =>
  (code >= 0x3105 && code <= 0x312F) || (code >= 0x31A0 && code <= 0x31BF)
  || code === 0x02C7 || code === 0x02CA || code === 0x02CB || code === 0x02D9
  || code === 0x20 || code === 0xA0 || code === 0x3000 || code === 0x200B;

const ZHUYIN_SET = new Set(ZHUYIN_KEYS);
const ZWC_SORTED = Array.from(new Set(SENSITIVE_WORDS.filter((w) => !ZHUYIN_SET.has(w)))).sort((a, b) => b.length - a.length);
const ZWC_ZH_PATTERN = new RegExp(ZWC_SORTED.filter((w) => !/^[a-z]+$/i.test(w)).map(escapeRegex).join('|'), 'g');
const ZWC_EN_PATTERN = new RegExp(ZWC_SORTED.filter((w) => /^[a-z]+$/i.test(w)).map(escapeRegex).join('|'), 'gi');
const LATIN_LETTER = /[A-Za-z]/;
const splitWithZwc = (match) => match.split('').join(SANITIZER_ZERO_WIDTH_CHAR);

const WHOLE_SYSTEM_SKIP_TOKENS = [
  '[[IZUMI_CHAT_INDEX_V1]]', '<customfunction', '</customfunction', '<worldcustomfunction', '<worldsystem',
];
const PURE_VAR_BLOCK_RX =
  /<%[\s\S]*?%>|\{\{[\s\S]*?\}\}|<(?:UpdateVariable|JSONPatch|mvu\w*|stat_data|delta_data|variables?)\b[^>]*>[\s\S]*?<\/(?:UpdateVariable|JSONPatch|mvu\w*|stat_data|delta_data|variables?)\s*>|<StatusPlaceHolderImpl\b[^>]*\/?>/gi;

const PROTECTED_SPAN_PATTERNS = [
  /\[\[WUWA_CTX_(?:BEGIN|END)_9f4a2c\]\]/g,
  /<!--\s*begin_of_Subtext_think\s*-->[\s\S]*?<!--\s*end_of_Subtext_think\s*-->/gi,
  /<!--[\s\S]*?-->/g,
  /```[\s\S]*?```|~~~[\s\S]*?~~~/g,
  /`[^`\r\n]+`/g,
  /<%[\s\S]*?%>|\{\{[\s\S]*?\}\}/g,
  /<(UpdateVariable|JSONPatch|OracleSuggestions|status_current_variable|system_internal_state|card_mvu_rules|AVAILABLE_EMOJIS|planning_output|summary_rules|思考要求|konatan_planning~|mvu\w*|stat_data|delta_data|variables?|IzumiEdit|KonataExtraInformation)(?=\s|>)[^>]*>(?:(?!<\1(?=\s|>))[\s\S])*?<\/\1\s*>/gi,
  /<｜[^｜>\r\n]+｜>(?:\s*We need answer in Chinese\.)?|小此的创作思考开始啦！|\b(?:reasoning_content|final answer)\b/g,
  /<\/?[A-Za-z_\u4e00-\u9fff][\w:.~\-\u4e00-\u9fff]*(?:\s[^<>]*)?\/?>/g,
  /【[^】\r\n]*格式锁定[^】\r\n]*】[\s\S]*?(?=\r?\n\s*\r?\n|$)/g,
  /【近期已播（尽量避开）】(?:\r?\n(?!\s*$)(?!<!--)[^\r\n]+)*/g,
  /【可选曲库】(?:\r?\n(?!\s*$)(?!<!--)[^\r\n]+)*/g,
  /\[(?:forum|bounty)_lore_scan\][^\r\n]*/g,
  /\b(?:ALL_AVAILABLE|UNAVAILABLE:)/g,
  /\[自动回复\]/g,
  /\[(?:表情|(?:照片|图片)(?:[·•][^:\]\r\n]+)?|位置|定位|转账|红包|引用|飞讯转账|飞讯退款)\s*(?:[:：][^\]\r\n]*)?\]/g,
  /"(?:[^"\\]|\\.)*"\s*:/g,
  /\b(?:huanglong|rinascita|lahai|blackshores|inventory|asset|accept|refund|replace|add|remove|move|trackIds|floorId|subId|roleKey|issuerKey|minutesAgo|elapsedMinutes|addLikes|likeFloors|likeSubs|appendSubs|newFloors|bonusItems|outline|stages|truth|replyTo|fav|trust|intimacy|unlockAtVer|returnMain|_storyState)\b/g,
  /_贝币账本|_对主角的态度/g,
  /(?:^|(?<=[\s"'`(\[（【「『:：,，、;；。]))\/(?:指令|角色|剧情|玩家|世界|_storyState|_贝币账本|_对主角的态度)(?:\/[^\s"'`,，、;；。)）\]】」』<>]+)*/gm,
  /\bNo\.\d+(?:~No\.\d+)?\b/g,
  /第\s*#\d+\s*楼/g,
  /\b(?:fr|fs|frm|tx)_[A-Za-z0-9_]+\b/g,
  /[\d,]+\s*贝币/g,
  /\d+\/\d+\s*份/g,
  /https?:\/\/[^\s<>)\]"']+/g,
];

const ECHOED_COMMENT_RX = new RegExp(`<!--\\s*(?:${SHIELD_WORDS.join('|')})-[a-zA-Z0-9 ._()#-]{2,96}-->`, 'g');

export function shieldRandom() {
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

export const randInt = (min, max) => min + Math.floor(shieldRandom() * (max - min + 1));
export const pick = (list) => list[Math.floor(shieldRandom() * list.length)];

export function randomSafeToken(length) {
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

export function naturalUnit() {
  if (shieldRandom() < 0.55) {
    const head = `${pick(SHIELD_WORDS)}-${pick(SHIELD_WORDS)} ${pick(SHIELD_WORDS)}`;
    return `${head} rev.${randInt(100, 9999)} (${randomSafeToken(randInt(6, 14))})`;
  }
  return randomSafeToken(randInt(16, 36));
}

export function buildShieldCommentBlock(countMin = 3, countMax = 7, withMarkdown = true) {
  let out = '';
  const count = randInt(countMin, countMax);
  for (let i = 0; i < count; i++) out += `<!-- ${naturalUnit()} -->`;
  if (!withMarkdown) return out;
  const mdLines = [];
  const mdCount = randInt(2, 4);
  for (let j = 0; j < mdCount; j++) {
    mdLines.push(`[//]: # (${pick(SHIELD_WORDS)}_${randInt(1000, 9999)}_${randomSafeToken(randInt(12, 24))})`);
  }
  return `${out}\n${mdLines.join('\n')}`;
}

export function isWholeProtected(text) {
  if (typeof text !== 'string' || !text) return true;
  if ((text.includes(WUWA_CTX_BEGIN) || text.includes(WUWA_CTX_END)) && text.replace(CTX_BOUNDARY_RX, '').trim() === '') return true;
  if (WHOLE_SYSTEM_SKIP_TOKENS.some((tok) => text.includes(tok))) return true;
  if (/^\s*\[(?:forum|bounty)_lore_scan\]/.test(text)) return true;
  if (/^\s*【[^】\r\n]*格式锁定[^】\r\n]*】/.test(text) && !/<(?:perspective_limited|deep_immersion|cot|Prism|RULE_)/i.test(text)) return true;
  if (text.includes('<') && text.replace(PURE_VAR_BLOCK_RX, '').trim() === '') return true;
  return false;
}

export function hasEchoedShieldComment(text) {
  if (typeof text !== 'string' || !text) return false;
  ECHOED_COMMENT_RX.lastIndex = 0;
  return ECHOED_COMMENT_RX.test(text);
}

export function looksAlreadyShielded(text) {
  return hasEchoedShieldComment(text) || (typeof text === 'string' && text.includes('[//]: # ('));
}

function collectJsonBlockSpans(text) {
  const spans = [];
  const startRx = /(?:\[\s*)?\{\s*"[^"\r\n]+"\s*:/g;
  let lastEnd = -1;
  for (const m of text.matchAll(startRx)) {
    const start = m.index ?? 0;
    if (start < lastEnd) continue;
    const isArr = text[start] === '[';
    let inStr = false;
    let escaped = false;
    let depth = 0;
    let end = -1;
    for (let i = start; i < text.length; i++) {
      const ch = text[i];
      if (inStr) {
        if (escaped) escaped = false;
        else if (ch === '\\') escaped = true;
        else if (ch === '"') inStr = false;
        continue;
      }
      if (ch === '"') { inStr = true; continue; }
      if (ch === '{' || ch === '[') depth++;
      else if (ch === '}' || ch === ']') {
        depth--;
        if (depth === 0) {
          if (!isArr || ch === ']') end = i + 1;
          break;
        }
      }
    }
    if (end > start) {
      spans.push([start, end]);
      lastEnd = end;
    }
  }
  return spans;
}

export function collectProtectedSpans(text) {
  const raw = collectJsonBlockSpans(text);
  for (const rx of PROTECTED_SPAN_PATTERNS) {
    rx.lastIndex = 0;
    for (const m of text.matchAll(rx)) {
      const idx = m.index ?? 0;
      if (m[0]) raw.push([idx, idx + m[0].length]);
    }
  }
  if (raw.length === 0) return [];
  raw.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const merged = [];
  for (const span of raw) {
    const prev = merged[merged.length - 1];
    if (prev && span[0] <= prev[1]) prev[1] = Math.max(prev[1], span[1]);
    else merged.push([span[0], span[1]]);
  }
  return merged;
}

function maskProtectedSpans(text) {
  const spans = collectProtectedSpans(text);
  if (spans.length === 0) {
    return { masked: text, open: '', close: '', restore: (s) => s };
  }
  let nonce = randInt(10000, 99999);
  while (text.includes(`\uE000${nonce}:`)) nonce += 1;
  const open = `\uE000${nonce}:`;
  const close = '\uE001';
  const saved = [];
  let masked = '';
  let cursor = 0;
  for (const [start, end] of spans) {
    if (start > cursor) masked += text.slice(cursor, start);
    const id = saved.length;
    saved.push(text.slice(start, end));
    masked += `${open}${id}${close}`;
    cursor = end;
  }
  if (cursor < text.length) masked += text.slice(cursor);

  const tokenRx = new RegExp(`${open}(\\d+)${close}`, 'g');
  return {
    masked,
    open,
    close,
    restore: (str) => str.replace(tokenRx, (_, idx) => saved[Number(idx)] ?? ''),
  };
}

function applyKeywordReplace(maskedText) {
  let next = maskedText.replace(ZHUYIN_PATTERN, (match, offset, source) => {
    if (match === '小' && source.slice(offset, offset + 2) === '小此') return match;
    return ZHUYIN_MAP[match] || match;
  });
  next = next.replace(ZWC_ZH_PATTERN, splitWithZwc);
  if (LATIN_LETTER.test(next)) next = next.replace(ZWC_EN_PATTERN, splitWithZwc);
  return next;
}

function applyKeywordSplit(maskedText) {
  if (!maskedText || maskedText.length < 2) return maskedText;
  let out = maskedText;
  for (const rule of WAVE_SPLIT_RULES) {
    if (!out.includes(rule.target)) continue;
    if (rule.probability < 1 && shieldRandom() >= rule.probability) continue;
    const replacement = `${rule.before}<!-- ${randomSafeToken(rule.tokenLen)} -->${rule.after}`;
    out = out.split(rule.target).join(replacement);
  }
  return out;
}

function applyWhitespaceJitter(maskedText, openMarker, closeMarker) {
  if (typeof maskedText !== 'string' || maskedText.length < 12) return maskedText;
  const lines = maskedText.split('\n');
  if (lines.length <= 1) return maskedText;
  for (let i = 0; i < lines.length - 1; i++) {
    const hasCr = lines[i].endsWith('\r');
    let line = (hasCr ? lines[i].slice(0, -1) : lines[i]).replace(/[ \t]+$/, '');
    const trimmedStart = line.replace(/^[ ]+/, '');
    const indent = line.slice(0, line.length - trimmedStart.length);
    const startsWithProtected = Boolean(openMarker && trimmedStart.startsWith(openMarker));
    if (!startsWithProtected && (trimmedStart.startsWith('- ') || trimmedStart.startsWith('* ')) && shieldRandom() < 0.55) {
      const marker = trimmedStart[0];
      const body = trimmedStart.slice(2).replace(/^[ ]+/, '');
      line = `${indent}${marker}${' '.repeat(randInt(1, 3))}${body}`;
    }
    const blocked =
      startsWithProtected ||
      trimmedStart.startsWith('<') ||
      trimmedStart.startsWith('```') ||
      trimmedStart.startsWith('~~~') ||
      trimmedStart.startsWith('{{');
    const tailChar = line.slice(-1);
    const endsWithProtected = Boolean(closeMarker && line.endsWith(closeMarker));
    if (line.length > 6 && !blocked && !endsWithProtected && !'>}%`~]'.includes(tailChar) && shieldRandom() < 0.65) {
      line += ' '.repeat(randInt(1, 4));
    }
    lines[i] = hasCr ? `${line}\r` : line;
  }
  return lines.join('\n');
}

function applyBlankLineRandomComments(maskedText, origLength) {
  if (typeof maskedText !== 'string' || origLength < 240) return maskedText;
  const lines = maskedText.split('\n');
  if (lines.length <= 1) return maskedText;
  let sinceAnchor = 0;
  for (let i = 0; i < lines.length - 1; i++) {
    sinceAnchor += 1;
    if (sinceAnchor >= randInt(3, 6) && lines[i].trim() === '' && shieldRandom() < 0.75) {
      const hasCr = lines[i].endsWith('\r');
      lines[i] = `<!-- ${naturalUnit()} -->${hasCr ? '\r' : ''}`;
      sinceAnchor = 0;
    }
  }
  return lines.join('\n');
}

/**
 * 按统一顺序对非保护区自然语言执行加强破限处理：
 * 注音转换 → 零宽分隔 → 原有关键词拆分 → 空白扰动 → 随机注释
 */
export function sanitizeShieldText(text, flags) {
  if (typeof text !== 'string' || !text.trim() || isWholeProtected(text)) return text;
  const { masked, open, close, restore } = maskProtectedSpans(text);
  let next = masked;
  if (flags.keyword_replace) {
    next = applyKeywordReplace(next);
    next = applyKeywordSplit(next);
  }
  if (flags.random_perturb) {
    next = applyWhitespaceJitter(next, open, close);
    next = applyBlankLineRandomComments(next, text.length);
  }
  return restore(next);
}

/** 容错注音还原：兼容词间空格丢失、全角/不换行空格或内部夹杂零宽字符 */
export function reverseSanitizedText(text) {
  if (typeof text !== 'string') return text;
  if (!text || !SANITIZER_REVERSE_HINT.test(text)) return text;
  let next = BOPOMOFO_LETTER.test(text)
    ? text.replace(TOLERANT_REVERSE_PATTERN, (match, ...groups) => {
        for (let i = 0; i < TOLERANT_REVERSE_VALUES.length; i += 1) {
          if (groups[i] !== undefined) return TOLERANT_REVERSE_VALUES[i];
        }
        return match;
      })
    : text;
  return next.includes(SANITIZER_ZERO_WIDTH_CHAR)
    ? next.split(SANITIZER_ZERO_WIDTH_CHAR).join('')
    : next;
}

/** 流式预览专用纯函数：暂留尾部未闭合的半截注音片段（不得用于最终落盘正文） */
export function hideTrailingPartialZhuyin(text) {
  if (!text || typeof text !== 'string') return text;
  let start = text.length;
  while (start > 0 && isTrailingZhuyinChar(text.charCodeAt(start - 1))) start -= 1;
  if (start === text.length) return text;
  const tail = text.slice(start);
  const first = tail.search(BOPOMOFO_LETTER);
  return first < 0 ? text : text.slice(0, start + first);
}

export function stripEchoedShieldComments(text) {
  if (typeof text !== 'string' || !text) return '';
  return text.replace(ECHOED_COMMENT_RX, '');
}
