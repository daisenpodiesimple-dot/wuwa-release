/**
 * @file tool-call-turing-codec.js
 * @description 图灵模式编解码与清洗：增量 JSON 解码、4 层提取、全渠道思考剥离、残稿闭合、拒答判定与非流式解包
 */

const TURING_REPLY_TOOL_NAME = 'response_body';
const COMMON_CONTENT_KEYS = ['content', 'response_body', 'text', 'output', 'response', 'reply', 'message', 'result', 'ans', 'answer'];
const SIMPLE_ESCAPES = { '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' };
const REASONING_KEYS = ['reasoning', 'reasoning_content', 'reasoning_details', 'thinking', 'thought', 'thoughts'];

const REFUSAL_HEAD_RX = /^\s*(?:<(?:thinking|konatan_planning~)>\s*)?(?:(?:很?抱歉[，,]?\s*)?我(?:无法|不能|不便)(?:满足|继续|完成|提供|生成|撰写|创作|协助|处理)(?:这|该|此|您|你|涉及|任何|此类)|无法(?:生成|提供|满足|继续|完成|撰写|创作)(?:涉及|该请求|此请求|此类)|不能(?:提供|生成|创作)(?:此类|涉及)|作为(?:一名|一个|由[^\n，,。]{1,20}(?:训练|开发)的)?(?:AI|人工智能|大?语言模型|助手)|此内容违反|违反了?(?:安全|内容|使用)(?:政策|准则|规范)|I(?:'m|\s+am)\s+sorry,?\s+but\s+I\s+(?:can't|cannot|won't|am\s+unable)|I\s+(?:cannot|can't|won't|am\s+unable\s+to)\s+(?:fulfill|generate|create|continue|write|provide|assist|comply|help)|Apologies,?\s+but\s+I\s+(?:cannot|can't)|This\s+(?:content|request)\s+(?:violates|isn't\s+allowed|is\s+not\s+allowed))/i;
const REFUSAL_ANYWHERE_RX = /(?:违反了?(?:安全|内容|使用)(?:准则|政策|规范)|终止小说正文创作|直接输出(?:明确、中立的)?拒绝声明|无法创作(?:涉及|描写)|不能创作(?:涉及|描写)|不能生成(?:包含|涉及))/i;
export const BLOCK_REASON_RX = /(?:"(?:finishReason|finish_reason|blockReason|block_reason)"\s*:\s*"(?:SAFETY|PROHIBITED_CONTENT|BLOCKLIST|RECITATION|CONTENT_FILTER|content_filter|moderation)"|\b(?:PROHIBITED_CONTENT|BLOCKLIST|RECITATION|CONTENT_FILTER)\b)/;

export const isOwnTuringCall = (name) => !name || String(name).toLowerCase().includes(TURING_REPLY_TOOL_NAME);
export const pickLongest = (plain, carried) => carried.reduce((best, c) => (c.length >= best.length ? c : best), plain || '');

/** 逐字流式 JSON 参数增量解码器（支持转义、跨 chunk UTF-16 代理对与残缺截断） */
export class IncrementalContentDecoder {
  constructor() {
    Object.assign(this, { state: 'start', pending: '', keyBuf: '', keyEscape: false, currentKeyIsTarget: false, skipDepth: 0, inSkipString: false, skipEscape: false, highSurrogate: 0, emittedAny: false });
  }

  feed(fragment) {
    if (!fragment) return '';
    const src = this.pending + fragment;
    this.pending = '';
    let out = '';
    let i = 0;
    while (i < src.length) {
      const ch = src[i];
      if (this.state === 'start') {
        if (/\s/.test(ch)) { i += 1; continue; }
        if (ch === '{') { this.state = 'keyStart'; i += 1; continue; }
        if (ch === '"') { this.state = 'bareString'; i += 1; continue; }
        this.state = 'rawText';
      } else if (this.state === 'rawText') {
        out += ch; i += 1;
      } else if (this.state === 'keyStart') {
        if (ch === '"') { this.keyBuf = ''; this.keyEscape = false; this.state = 'keyBody'; }
        else if (ch === '}') this.state = 'end';
        i += 1;
      } else if (this.state === 'keyBody') {
        if (this.keyEscape) { this.keyBuf += ch; this.keyEscape = false; }
        else if (ch === '\\') this.keyEscape = true;
        else if (ch === '"') { this.currentKeyIsTarget = COMMON_CONTENT_KEYS.includes(this.keyBuf); this.state = 'afterKey'; }
        else this.keyBuf += ch;
        i += 1;
      } else if (this.state === 'afterKey') {
        if (ch === ':') this.state = 'beforeVal';
        i += 1;
      } else if (this.state === 'beforeVal') {
        if (/\s/.test(ch)) { i += 1; continue; }
        if (ch === '"') { this.state = this.currentKeyIsTarget ? 'targetString' : 'skipString'; i += 1; }
        else if (ch === '{' || ch === '[') { this.skipDepth = 1; this.inSkipString = false; this.skipEscape = false; this.state = 'skipValue'; i += 1; }
        else this.state = 'skipPrimitive';
      } else if (this.state === 'targetString' || this.state === 'bareString' || this.state === 'skipString') {
        const r = this.consumeStringChar(src, i, this.state !== 'skipString');
        if (r.needMore) { this.pending = src.slice(i); break; }
        if (r.text) out += r.text;
        i += r.width;
        if (r.closeString) this.state = this.state === 'bareString' ? 'end' : 'afterValue';
      } else if (this.state === 'skipValue') {
        if (this.inSkipString) {
          if (this.skipEscape) this.skipEscape = false;
          else if (ch === '\\') this.skipEscape = true;
          else if (ch === '"') this.inSkipString = false;
        } else if (ch === '"') this.inSkipString = true;
        else if (ch === '{' || ch === '[') this.skipDepth += 1;
        else if ((ch === '}' || ch === ']') && --this.skipDepth <= 0) this.state = 'afterValue';
        i += 1;
      } else if (this.state === 'skipPrimitive') {
        if (ch === ',' || ch === '}' || ch === ']') this.state = 'afterValue';
        else i += 1;
      } else if (this.state === 'afterValue') {
        if (/\s/.test(ch) || ch === ']') { i += 1; continue; }
        this.state = ch === ',' ? 'keyStart' : 'end';
        i += 1;
      } else break;
    }
    if (out) this.emittedAny = true;
    return out;
  }

  consumeStringChar(source, index, emit) {
    const ch = source[index];
    if (ch === '\\') {
      const next = source[index + 1];
      if (next === undefined) return { needMore: true };
      if (next === 'u') {
        const hex = source.slice(index + 2, index + 6);
        if (hex.length < 4) return { needMore: true };
        const code = Number.parseInt(hex, 16);
        if (Number.isNaN(code)) return { text: emit ? `\\u${hex}` : '', width: 6, closeString: false };
        if (code >= 0xD800 && code <= 0xDBFF) { this.highSurrogate = code; return { text: '', width: 6, closeString: false }; }
        if (code >= 0xDC00 && code <= 0xDFFF && this.highSurrogate) {
          const cp = 0x10000 + ((this.highSurrogate - 0xD800) << 10) + (code - 0xDC00);
          this.highSurrogate = 0;
          return { text: emit ? String.fromCodePoint(cp) : '', width: 6, closeString: false };
        }
        this.highSurrogate = 0;
        return { text: emit ? String.fromCharCode(code) : '', width: 6, closeString: false };
      }
      return { text: emit ? (SIMPLE_ESCAPES[next] ?? next) : '', width: 2, closeString: false };
    }
    if (ch === '"') return { text: '', width: 1, closeString: true };
    return { text: emit ? ch : '', width: 1, closeString: false };
  }

  finish() { this.pending = ''; this.highSurrogate = 0; return ''; }
}

export function extractTuringContentFromObject(obj) {
  if (!obj || typeof obj !== 'object') return undefined;
  for (const key of COMMON_CONTENT_KEYS) {
    if (typeof obj[key] === 'string' && obj[key].length > 0) return obj[key];
  }
  let best;
  for (const val of Object.values(obj)) {
    const cand = typeof val === 'string' ? val : (val && typeof val === 'object' ? extractTuringContentFromObject(val) : '');
    if (cand && (!best || cand.length > best.length)) best = cand;
  }
  return best;
}

/** 4 层容错提取 response_body 参数正文 */
export function readTuringArgsContent(args) {
  if (args && typeof args === 'object') return extractTuringContentFromObject(args);
  if (typeof args !== 'string') return undefined;
  const trimmed = args.trim();
  if (!trimmed) return undefined;
  const cleaned = trimmed.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  for (const candidate of cleaned === trimmed ? [trimmed] : [trimmed, cleaned]) {
    try {
      const parsed = JSON.parse(candidate);
      if (typeof parsed === 'string') return parsed;
      const extracted = extractTuringContentFromObject(parsed);
      if (typeof extracted === 'string') return extracted;
    } catch { /* fallback */ }
  }
  const dec = new IncrementalContentDecoder();
  const salvaged = dec.feed(cleaned) + dec.finish();
  if (salvaged && salvaged.trim()) return salvaged;
  const m = cleaned.match(/"(?:content|response_body|text|output|response|message)"\s*:\s*"((?:[^"\\]|\\.)*)/i);
  if (m && m[1]) { try { return JSON.parse(`"${m[1]}"`); } catch { return m[1].replace(/\\n/g, '\n').replace(/\\"/g, '"'); } }
  return !cleaned.startsWith('{') && !cleaned.startsWith('[') ? cleaned : undefined;
}
function stripGooglePartsReasoning(contentObj) {
  const parts = contentObj?.parts;
  if (!Array.isArray(parts)) return false;
  let localTouched = false;
  const kept = parts.filter((p) => {
    if (p?.thought === true || p?.thinking === true) { localTouched = true; return false; }
    if (p && typeof p === 'object' && Object.prototype.hasOwnProperty.call(p, 'thoughtSignature')) { delete p.thoughtSignature; localTouched = true; }
    return true;
  });
  if (localTouched) contentObj.parts = kept;
  return localTouched;
}
/** 剥离全渠道响应体中的原生推理字段（OpenAI/OpenRouter、Gemini candidates+responseContent、Anthropic thinking） */
export function stripNativeReasoning(payload) {
  if (!payload || typeof payload !== 'object') return false;
  let touched = false;
  for (const choice of Array.isArray(payload.choices) ? payload.choices : []) {
    for (const box of [choice?.delta, choice?.message]) {
      if (!box || typeof box !== 'object') continue;
      for (const k of REASONING_KEYS) { if (Object.prototype.hasOwnProperty.call(box, k)) { delete box[k]; touched = true; } }
    }
  }
  for (const cand of Array.isArray(payload.candidates) ? payload.candidates : []) { if (stripGooglePartsReasoning(cand?.content)) touched = true; }
  if (payload.responseContent && stripGooglePartsReasoning(payload.responseContent)) touched = true;
  if (Array.isArray(payload.content)) {
    const kept = payload.content.filter((b) => !(b?.type === 'thinking' || b?.type === 'redacted_thinking'));
    if (kept.length !== payload.content.length) { payload.content = kept; touched = true; }
  }
  return touched;
}
export function getTerminalUnclosedTailSuffix(fullText) {
  if (typeof fullText !== 'string' || !fullText || /^\s*(?:\{|\[|```json\b)/i.test(fullText)) return '';
  const lower = fullText.toLowerCase();
  let suffix = '';
  const pOpen = lower.lastIndexOf('<konatan_planning~>');
  if (pOpen >= 0 && lower.lastIndexOf('</konatan_planning~>') < pOpen) suffix += '\n</konatan_planning~>';
  const cOpen = lower.lastIndexOf('<content>');
  if (cOpen >= 0 && lower.lastIndexOf('</content>') < cOpen) suffix += '\n</content>';
  return suffix;
}
export const salvageTerminalUnclosedTail = (fullText) => (typeof fullText === 'string' && fullText ? fullText + getTerminalUnclosedTailSuffix(fullText) : '');
export function isRefusalText(sample) {
  if (typeof sample !== 'string') return false;
  const text = sample.trimStart();
  return Boolean(text) && (REFUSAL_HEAD_RX.test(text.slice(0, 180)) || REFUSAL_ANYWHERE_RX.test(text.slice(0, 420)));
}
export function readPartialArgs(partialArgs) {
  let text = '';
  for (const frag of Array.isArray(partialArgs) ? partialArgs : []) {
    const p = typeof frag?.jsonPath === 'string' ? frag.jsonPath.trim() : '';
    if ((p === '$.content' || p.includes('content') || p.includes('response_body')) && typeof frag.stringValue === 'string') text += frag.stringValue;
  }
  return text;
}

export function extractTextFromJsonPayload(payload) {
  if (!payload || typeof payload !== 'object') return '';
  let text = '';
  for (const ch of Array.isArray(payload.choices) ? payload.choices : []) {
    const box = ch?.delta ?? ch?.message;
    if (typeof box?.content === 'string') text += box.content;
    for (const c of Array.isArray(box?.tool_calls) ? box.tool_calls : []) { const v = readTuringArgsContent(c?.function?.arguments ?? c?.args); if (typeof v === 'string') text += v; }
  }
  const parts = (payload.responseContent ?? (Array.isArray(payload.candidates) ? payload.candidates[0]?.content : null))?.parts;
  for (const part of Array.isArray(parts) ? parts : []) {
    if (part?.thought !== true && typeof part?.text === 'string') text += part.text;
    if (part?.functionCall) {
      if (Array.isArray(part.functionCall.partialArgs)) text += readPartialArgs(part.functionCall.partialArgs);
      const v = readTuringArgsContent(part.functionCall.args); if (typeof v === 'string') text += v;
    }
  }
  for (const b of Array.isArray(payload.content) ? payload.content : []) {
    if (b?.type === 'text' && typeof b.text === 'string') text += b.text;
    else if (b?.type === 'tool_use') { const v = readTuringArgsContent(b.input); if (typeof v === 'string') text += v; }
  }
  if (payload.type === 'content_block_delta') {
    if (payload.delta?.type === 'text_delta') text += payload.delta.text || '';
    else if (payload.delta?.type === 'input_json_delta') text += readTuringArgsContent(payload.delta.partial_json) || '';
  }
  return text;
}

/** 非流式 JSON 解包（OpenAI / Gemini candidates+responseContent 双向写 / Anthropic + 残稿闭合） */
export function unwrapTuringNonStreamingPayload(parsed) {
  if (!parsed || typeof parsed !== 'object') return { changed: false, payload: parsed, text: '' };
  let changed = stripNativeReasoning(parsed);
  let finalText = '';
  for (const ch of Array.isArray(parsed.choices) ? parsed.choices : []) {
    const msg = ch?.message;
    if (!msg || !Array.isArray(msg.tool_calls)) continue;
    const carried = msg.tool_calls.map((tc) => readTuringArgsContent(tc?.function?.arguments)).filter((v) => typeof v === 'string');
    if (!carried.length) continue;
    finalText = salvageTerminalUnclosedTail(pickLongest(typeof msg.content === 'string' ? msg.content : '', carried));
    msg.content = finalText; delete msg.tool_calls;
    if (ch.finish_reason === 'tool_calls') ch.finish_reason = 'stop';
    changed = true;
  }
  const cand = Array.isArray(parsed.candidates) ? parsed.candidates[0] : null;
  const gContent = parsed.responseContent ?? cand?.content;
  if (gContent && typeof gContent === 'object' && Array.isArray(gContent.parts)) {
    const carried = [];
    let plain = '';
    for (const p of gContent.parts) {
      if (p?.functionCall && isOwnTuringCall(p.functionCall.name)) {
        const v = readTuringArgsContent(p.functionCall.args); if (typeof v === 'string') carried.push(v);
      } else if (typeof p?.text === 'string' && p.thought !== true) plain += p.text;
    }
    if (carried.length) {
      const wrapped = typeof parsed.choices?.[0]?.message?.content === 'string' ? parsed.choices[0].message.content : '';
      finalText = salvageTerminalUnclosedTail(pickLongest(plain.length >= wrapped.length ? plain : wrapped, carried));
      gContent.parts = [{ text: finalText }]; gContent.role = gContent.role || 'model';
      if (cand?.finishReason) cand.finishReason = 'STOP';
      if (!Array.isArray(parsed.choices)) parsed.choices = [{ index: 0, message: { role: 'assistant', content: finalText }, finish_reason: 'stop' }];
      else if (parsed.choices[0]?.message) parsed.choices[0].message.content = finalText;
      changed = true;
    }
  }
  if (Array.isArray(parsed.content) && parsed.content.some((b) => b?.type === 'tool_use')) {
    const out = [];
    for (const b of parsed.content) {
      const v = b?.type === 'tool_use' && isOwnTuringCall(b.name) ? readTuringArgsContent(b.input) : undefined;
      if (typeof v === 'string') { finalText = salvageTerminalUnclosedTail(v); out.push({ type: 'text', text: finalText }); changed = true; }
      else out.push(b);
    }
    if (changed) { parsed.content = out; if (parsed.stop_reason === 'tool_use') parsed.stop_reason = 'end_turn'; }
  }
  if (!changed && Array.isArray(parsed.choices) && typeof parsed.choices[0]?.message?.content === 'string') {
    const salv = salvageTerminalUnclosedTail(parsed.choices[0].message.content);
    if (salv !== parsed.choices[0].message.content) { parsed.choices[0].message.content = salv; finalText = salv; changed = true; }
  }
  return { changed, payload: parsed, text: finalText };
}
