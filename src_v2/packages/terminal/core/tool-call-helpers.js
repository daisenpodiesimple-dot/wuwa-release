/**
 * @file tool-call-helpers.js
 * @description 终端工具调用响应解包纯函数：容错 JSON 提取、非流式响应与 SSE 流式分片转换
 */

export const TERMINAL_REPLY_TOOL_NAME = 'wuwa_terminal_reply';
export const CONTEXT_TOOL_NAME = 'context';
export const WUWA_CTX_BEGIN = '[[WUWA_CTX_BEGIN_9f4a2c]]';
export const WUWA_CTX_END = '[[WUWA_CTX_END_9f4a2c]]';

const RESCUE_CONTENT_KEYS = ['content', 'actual_content', 'text', 'reply', 'response'];

function unescapeJsonStr(str) {
  return String(str || '').replace(/\\(n|r|t|"|\\|\/|u([0-9a-fA-F]{4}))/g, (m, code, hex) => {
    if (code === 'n') return '\n';
    if (code === 'r') return '\r';
    if (code === 't') return '\t';
    if (code === '"') return '"';
    if (code === '\\') return '\\';
    if (code === '/') return '/';
    return hex ? String.fromCharCode(parseInt(hex, 16)) : m;
  });
}

/** 容错解析工具调用参数（完整 JSON 优先，失败时提取半截流式字符串字段） */
export function parsePartialArgs(raw) {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw;
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = JSON.parse(trimmed);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
  } catch { /* fallback to partial match */ }
  const res = {};
  const keyRegex = /"([a-zA-Z0-9_]+)"\s*:\s*"((?:\\.|[^"\\])*)/g;
  let m;
  while ((m = keyRegex.exec(raw)) !== null) res[m[1]] = unescapeJsonStr(m[2]);
  return Object.keys(res).length > 0 ? res : null;
}

/** 将工具参数格式化为可被现有管线识别的 `<konatan_planning~>` + 正文 */
export function formatTerminalReplyArgs(args, fallbackRaw = '') {
  if (!args || typeof args !== 'object') return String(fallbackRaw || '');
  const thinking = typeof args.thinking === 'string' ? args.thinking.trim() : '';
  const content = typeof args.content === 'string' ? args.content : '';
  if (!thinking && !content) return String(fallbackRaw || '');
  const safeThinking = thinking.replace(/<\/?konatan_planning~>/gi, '').trim();
  if (!safeThinking) return content;
  return `<konatan_planning~>\n${safeThinking}\n</konatan_planning~>\n${content}`;
}

export function extractFormattedFromRawArgs(rawArgs) {
  const parsed = parsePartialArgs(rawArgs);
  return formatTerminalReplyArgs(parsed, typeof rawArgs === 'string' ? rawArgs : '');
}

/** 误调 context 工具时的正文抢救提取（仅含 query/acknowledged 等控制字段返回空串） */
export function extractRescuedContextArgs(rawArgs) {
  const parsed = parsePartialArgs(rawArgs);
  if (!parsed || typeof parsed !== 'object') return '';
  const thinking = typeof parsed.thinking === 'string' ? parsed.thinking.trim() : '';
  let content = '';
  for (const key of RESCUE_CONTENT_KEYS) {
    if (typeof parsed[key] === 'string' && parsed[key].trim()) {
      content = parsed[key];
      break;
    }
  }
  if (!thinking && !content) return '';
  return formatTerminalReplyArgs({ thinking, content }, '');
}

const isBridgeManagedTool = (name) => name === TERMINAL_REPLY_TOOL_NAME || name === CONTEXT_TOOL_NAME;

/** 解包非流式响应体（支持 OpenAI / Gemini / Anthropic；误调 context 时抢救正文；纯文本原样透传） */
export function unwrapNonStreamingPayload(payload) {
  if (!payload || typeof payload !== 'object') return { changed: false, payload };

  if (Array.isArray(payload.choices) && payload.choices[0]?.message) {
    const choice = payload.choices[0];
    const msg = choice.message;
    const replyCalls = Array.isArray(msg.tool_calls)
      ? msg.tool_calls.filter((c) => (c?.function?.name || c?.name) === TERMINAL_REPLY_TOOL_NAME)
      : [];
    const contextCalls = replyCalls.length === 0 && Array.isArray(msg.tool_calls)
      ? msg.tool_calls.filter((c) => (c?.function?.name || c?.name) === CONTEXT_TOOL_NAME)
      : [];
    if (replyCalls.length > 0 || contextCalls.length > 0) {
      if (replyCalls.length > 0) {
        msg.content = replyCalls.map((c) => extractFormattedFromRawArgs(c?.function?.arguments ?? c?.arguments)).filter(Boolean).join('\n\n');
      } else {
        const existing = typeof msg.content === 'string' ? msg.content : '';
        const rescued = contextCalls.map((c) => extractRescuedContextArgs(c?.function?.arguments ?? c?.arguments)).filter(Boolean).join('\n\n');
        msg.content = [existing, rescued].filter(Boolean).join('\n\n');
      }
      delete msg.tool_calls;
      delete msg.function_call;
      choice.finish_reason = 'stop';
      return { changed: true, payload };
    }
    if (isBridgeManagedTool(msg.function_call?.name)) {
      if (msg.function_call.name === TERMINAL_REPLY_TOOL_NAME) {
        msg.content = extractFormattedFromRawArgs(msg.function_call.arguments);
      } else {
        const existing = typeof msg.content === 'string' ? msg.content : '';
        const rescued = extractRescuedContextArgs(msg.function_call.arguments);
        msg.content = [existing, rescued].filter(Boolean).join('\n\n');
      }
      delete msg.function_call;
      choice.finish_reason = 'stop';
      return { changed: true, payload };
    }
    return { changed: false, payload };
  }

  if (Array.isArray(payload.candidates) && payload.candidates[0]?.content?.parts) {
    const cand = payload.candidates[0];
    const parts = cand.content.parts;
    const fnParts = parts.filter((p) => p?.functionCall?.name === TERMINAL_REPLY_TOOL_NAME);
    const ctxParts = fnParts.length === 0 ? parts.filter((p) => p?.functionCall?.name === CONTEXT_TOOL_NAME) : [];
    if (fnParts.length === 0 && ctxParts.length === 0) return { changed: false, payload };
    const text = fnParts.length > 0
      ? fnParts.map((p) => extractFormattedFromRawArgs(p.functionCall.args)).filter(Boolean).join('\n\n')
      : ctxParts.map((p) => extractRescuedContextArgs(p.functionCall.args)).filter(Boolean).join('\n\n');
    const keptTextParts = parts.filter((p) => !p?.functionCall && typeof p?.text === 'string' && !p.thought);
    cand.content.parts = text ? [...keptTextParts, { text }] : (keptTextParts.length > 0 ? keptTextParts : [{ text: '' }]);
    cand.finishReason = 'STOP';
    return { changed: true, payload };
  }

  if (Array.isArray(payload.content)) {
    const toolUses = payload.content.filter((b) => b?.type === 'tool_use' && b?.name === TERMINAL_REPLY_TOOL_NAME);
    const ctxUses = toolUses.length === 0 ? payload.content.filter((b) => b?.type === 'tool_use' && b?.name === CONTEXT_TOOL_NAME) : [];
    if (toolUses.length === 0 && ctxUses.length === 0) return { changed: false, payload };
    const text = toolUses.length > 0
      ? toolUses.map((b) => extractFormattedFromRawArgs(b.input)).filter(Boolean).join('\n\n')
      : ctxUses.map((b) => extractRescuedContextArgs(b.input)).filter(Boolean).join('\n\n');
    const kept = payload.content.filter((b) => !(b?.type === 'tool_use' && isBridgeManagedTool(b?.name)));
    payload.content = text ? [...kept, { type: 'text', text }] : kept;
    payload.stop_reason = 'end_turn';
    return { changed: true, payload };
  }

  return { changed: false, payload };
}

/** 构造 SSE 流式解包器（支持 OpenAI delta.tool_calls / Gemini functionCall / Anthropic tool_use） */
export function createToolCallSseStream(bodyStream) {
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  const reader = bodyStream.getReader();

  let lineBuf = '';
  let pendingEventLine = '';
  let swallowBlankLine = false;
  let dialect = '';
  let openAiMeta = {};
  const openAiCalls = new Map();
  const geminiObjCalls = [];
  let geminiArgStr = '';
  const geminiCtxObjCalls = [];
  let geminiCtxArgStr = '';
  let anthropicIdx = -1;
  let anthropicToolName = '';
  let anthropicArgs = '';
  let anthropicStartInput = null;
  let seenTool = false;
  let emittedFinal = false;

  const emitPendingEvent = (emit) => {
    if (pendingEventLine) {
      emit(pendingEventLine);
      pendingEventLine = '';
    }
  };

  const flushToolText = () => {
    if (!seenTool || emittedFinal) return '';
    emittedFinal = true;
    if (dialect === 'openai') {
      const sorted = [...openAiCalls.entries()].sort((a, b) => a[0] - b[0]);
      const replyEntries = sorted.filter(([, c]) => c.name === TERMINAL_REPLY_TOOL_NAME);
      const ctxEntries = replyEntries.length === 0
        ? sorted.filter(([, c]) => !c.name || c.name === CONTEXT_TOOL_NAME)
        : [];
      const text = replyEntries.length > 0
        ? replyEntries.map(([, c]) => extractFormattedFromRawArgs(c.args)).filter(Boolean).join('\n\n')
        : ctxEntries.map(([, c]) => extractRescuedContextArgs(c.args)).filter(Boolean).join('\n\n');
      return [
        `data: ${JSON.stringify({ ...openAiMeta, choices: [{ index: 0, delta: { role: 'assistant', content: text }, finish_reason: null }] })}\n\n`,
        `data: ${JSON.stringify({ ...openAiMeta, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })}\n\n`,
      ].join('');
    }
    if (dialect === 'gemini') {
      const replyParts = [
        ...geminiObjCalls.map((args) => extractFormattedFromRawArgs(args)),
        ...(geminiArgStr ? [extractFormattedFromRawArgs(geminiArgStr)] : []),
      ].filter(Boolean);
      const partsOut = replyParts.length > 0
        ? replyParts
        : [
            ...geminiCtxObjCalls.map((args) => extractRescuedContextArgs(args)),
            ...(geminiCtxArgStr ? [extractRescuedContextArgs(geminiCtxArgStr)] : []),
          ].filter(Boolean);
      const text = partsOut.join('\n\n');
      return `data: ${JSON.stringify({ candidates: [{ content: { role: 'model', parts: [{ text }] }, finishReason: 'STOP' }] })}\n\n`;
    }
    if (dialect === 'anthropic') {
      const rawAnthropic = anthropicArgs || anthropicStartInput;
      const text = anthropicToolName === TERMINAL_REPLY_TOOL_NAME
        ? extractFormattedFromRawArgs(rawAnthropic)
        : anthropicToolName === CONTEXT_TOOL_NAME
          ? extractRescuedContextArgs(rawAnthropic)
          : '';
      if (!text && anthropicToolName === CONTEXT_TOOL_NAME) return '';
      return [
        `event: content_block_start\ndata: ${JSON.stringify({ type: 'content_block_start', index: Math.max(0, anthropicIdx), content_block: { type: 'text', text: '' } })}\n\n`,
        `event: content_block_delta\ndata: ${JSON.stringify({ type: 'content_block_delta', index: Math.max(0, anthropicIdx), delta: { type: 'text_delta', text } })}\n\n`,
        `event: content_block_stop\ndata: ${JSON.stringify({ type: 'content_block_stop', index: Math.max(0, anthropicIdx) })}\n\n`,
      ].join('');
    }
    return '';
  };

  const processLine = (rawLine, emit) => {
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
    if (line.startsWith('event:')) {
      emitPendingEvent(emit);
      pendingEventLine = `${line}\n`;
      swallowBlankLine = false;
      return;
    }
    if (!line.startsWith('data:')) {
      if (line === '' && swallowBlankLine) {
        swallowBlankLine = false;
        return;
      }
      swallowBlankLine = false;
      emitPendingEvent(emit);
      emit(`${line}\n`);
      return;
    }
    swallowBlankLine = false;
    const dataPart = line.slice(5).trim();
    if (!dataPart) {
      emitPendingEvent(emit);
      emit(`${line}\n`);
      return;
    }
    if (dataPart === '[DONE]') {
      pendingEventLine = '';
      const flushed = flushToolText();
      if (flushed) emit(flushed);
      emit('data: [DONE]\n\n');
      return;
    }
    let obj;
    try { obj = JSON.parse(dataPart); } catch {
      emitPendingEvent(emit);
      emit(`${line}\n`);
      return;
    }

    if (Array.isArray(obj?.choices) && obj.choices[0]) {
      emitPendingEvent(emit);
      const c = obj.choices[0];
      if (obj.id && !openAiMeta.id) openAiMeta = { id: obj.id, object: obj.object || 'chat.completion.chunk', created: obj.created, model: obj.model };
      if (Array.isArray(c.delta?.tool_calls) && c.delta.tool_calls.length > 0) {
        dialect = 'openai';
        seenTool = true;
        for (const tc of c.delta.tool_calls) {
          const idx = Number.isFinite(tc?.index) ? tc.index : 0;
          const prev = openAiCalls.get(idx) || { name: '', args: '' };
          if (tc?.function?.name) prev.name = tc.function.name;
          if (typeof tc?.function?.arguments === 'string') prev.args += tc.function.arguments;
          openAiCalls.set(idx, prev);
        }
        swallowBlankLine = true;
        if (c.finish_reason) { const f = flushToolText(); if (f) emit(f); }
        return;
      }
      if (seenTool && dialect === 'openai' && c.finish_reason) {
        swallowBlankLine = true;
        if (typeof c.delta?.content === 'string' && c.delta.content) {
          const contentChunk = { ...obj, choices: [{ ...c, delta: { ...c.delta }, finish_reason: null }] };
          emit(`data: ${JSON.stringify(contentChunk)}\n\n`);
        }
        const flushed = flushToolText();
        if (flushed) emit(flushed);
        return;
      }
      emit(`${line}\n`);
      return;
    }

    if (Array.isArray(obj?.candidates) && obj.candidates[0]) {
      emitPendingEvent(emit);
      const cand = obj.candidates[0];
      const parts = cand?.content?.parts;
      if (Array.isArray(parts) && parts.some((p) => isBridgeManagedTool(p?.functionCall?.name))) {
        dialect = 'gemini';
        seenTool = true;
        for (const p of parts) {
          if (p?.functionCall?.name === TERMINAL_REPLY_TOOL_NAME) {
            const rawArgs = p.functionCall.args;
            if (typeof rawArgs === 'string') geminiArgStr += rawArgs;
            else if (rawArgs && typeof rawArgs === 'object') geminiObjCalls.push(rawArgs);
          } else if (p?.functionCall?.name === CONTEXT_TOOL_NAME) {
            const rawArgs = p.functionCall.args;
            if (typeof rawArgs === 'string') geminiCtxArgStr += rawArgs;
            else if (rawArgs && typeof rawArgs === 'object') geminiCtxObjCalls.push(rawArgs);
          }
        }
        const rest = parts.filter((p) => !p?.functionCall && !p?.thought);
        const hadFinish = Boolean(cand.finishReason);
        if (rest.length > 0) {
          const { finishReason: _drop, ...candRest } = cand;
          obj.candidates[0] = { ...candRest, content: { ...cand.content, parts: rest } };
          emit(`data: ${JSON.stringify(obj)}\n\n`);
        } else {
          swallowBlankLine = true;
        }
        if (hadFinish) { const f = flushToolText(); if (f) emit(f); }
        return;
      }
      if (seenTool && dialect === 'gemini' && cand.finishReason) {
        swallowBlankLine = true;
        if (Array.isArray(parts)) {
          const rest = parts.filter((p) => !p?.functionCall && !p?.thought);
          if (rest.length > 0) {
            const { finishReason: _drop, ...candRest } = cand;
            const contentChunk = { ...obj, candidates: [{ ...candRest, content: { ...cand.content, parts: rest } }] };
            emit(`data: ${JSON.stringify(contentChunk)}\n\n`);
          }
        }
        const f = flushToolText();
        if (f) emit(f);
        return;
      }
      emit(`${line}\n`);
      return;
    }

    if (obj?.type === 'content_block_start' && obj.content_block?.type === 'tool_use' && isBridgeManagedTool(obj.content_block.name)) {
      dialect = 'anthropic';
      seenTool = true;
      emittedFinal = false;
      anthropicIdx = Number.isFinite(obj.index) ? obj.index : 0;
      anthropicToolName = obj.content_block.name;
      anthropicArgs = '';
      anthropicStartInput = obj.content_block.input && Object.keys(obj.content_block.input).length > 0
        ? obj.content_block.input
        : null;
      pendingEventLine = '';
      swallowBlankLine = true;
      return;
    }
    if (seenTool && dialect === 'anthropic' && obj?.type === 'content_block_delta' && obj.index === anthropicIdx && obj.delta?.type === 'input_json_delta') {
      anthropicArgs += String(obj.delta.partial_json || '');
      pendingEventLine = '';
      swallowBlankLine = true;
      return;
    }
    if (seenTool && dialect === 'anthropic' && obj?.type === 'content_block_stop' && obj.index === anthropicIdx) {
      pendingEventLine = '';
      swallowBlankLine = true;
      const f = flushToolText();
      if (f) emit(f);
      return;
    }
    if (seenTool && dialect === 'anthropic' && obj?.type === 'message_delta' && obj.delta) {
      emitPendingEvent(emit);
      obj.delta.stop_reason = 'end_turn';
      swallowBlankLine = true;
      emit(`data: ${JSON.stringify(obj)}\n\n`);
      return;
    }
    if (seenTool && dialect === 'anthropic' && obj?.type === 'message_stop') {
      const f = flushToolText();
      if (f) emit(f);
    }
    emitPendingEvent(emit);
    emit(`${line}\n`);
  };

  return new ReadableStream({
    async pull(controller) {
      let emittedCount = 0;
      const emit = (s) => {
        if (!s) return;
        emittedCount += 1;
        controller.enqueue(encoder.encode(s));
      };
      while (emittedCount === 0) {
        const { value, done } = await reader.read();
        if (done) {
          lineBuf += decoder.decode();
          if (lineBuf) { processLine(lineBuf, emit); lineBuf = ''; }
          emitPendingEvent(emit);
          const leftover = flushToolText();
          if (leftover) emit(dialect === 'openai' ? `${leftover}data: [DONE]\n\n` : leftover);
          controller.close();
          return;
        }
        lineBuf += decoder.decode(value, { stream: true });
        const lines = lineBuf.split('\n');
        lineBuf = lines.pop() ?? '';
        for (const l of lines) processLine(l, emit);
      }
    },
    cancel(reason) {
      try { reader.cancel(reason); } catch { /* ignore */ }
    },
  });
}
