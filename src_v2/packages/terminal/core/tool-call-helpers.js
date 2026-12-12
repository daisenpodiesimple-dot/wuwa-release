/**
 * @file tool-call-helpers.js
 * @description 终端工具调用响应解包纯函数：容错 JSON 提取、非流式响应与 SSE 流式分片转换
 */

export const TERMINAL_REPLY_TOOL_NAME = 'wuwa_terminal_reply';
export const CONTEXT_TOOL_NAME = 'context';
export const THOUGHT_SIG = 'skip_thought_signature_validator';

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
  if (!thinking) return content;
  const safeThinking = thinking.replace(/<\/konatan_planning~>/gi, '');
  return `<konatan_planning~>\n${safeThinking}\n</konatan_planning~>\n${content}`;
}

export function extractFormattedFromRawArgs(rawArgs) {
  const parsed = parsePartialArgs(rawArgs);
  return formatTerminalReplyArgs(parsed, typeof rawArgs === 'string' ? rawArgs : '');
}

const isBridgeManagedTool = (name) => name === TERMINAL_REPLY_TOOL_NAME || name === CONTEXT_TOOL_NAME;

/** 解包非流式响应体（支持 OpenAI / Gemini / Anthropic；仅含 context 伪工具时剥离；纯文本原样透传） */
export function unwrapNonStreamingPayload(payload) {
  if (!payload || typeof payload !== 'object') return { changed: false, payload };

  if (Array.isArray(payload.choices) && payload.choices[0]?.message) {
    const choice = payload.choices[0];
    const msg = choice.message;
    const replyCalls = Array.isArray(msg.tool_calls)
      ? msg.tool_calls.filter((c) => (c?.function?.name || c?.name) === TERMINAL_REPLY_TOOL_NAME)
      : [];
    const hasContextOnly = replyCalls.length === 0 && Array.isArray(msg.tool_calls)
      && msg.tool_calls.some((c) => (c?.function?.name || c?.name) === CONTEXT_TOOL_NAME);
    if (replyCalls.length > 0 || hasContextOnly) {
      msg.content = replyCalls.length > 0
        ? replyCalls.map((c) => extractFormattedFromRawArgs(c?.function?.arguments ?? c?.arguments)).filter(Boolean).join('\n\n')
        : (typeof msg.content === 'string' ? msg.content : '');
      delete msg.tool_calls;
      delete msg.function_call;
      choice.finish_reason = 'stop';
      return { changed: true, payload };
    }
    if (isBridgeManagedTool(msg.function_call?.name)) {
      msg.content = msg.function_call.name === TERMINAL_REPLY_TOOL_NAME
        ? extractFormattedFromRawArgs(msg.function_call.arguments)
        : (typeof msg.content === 'string' ? msg.content : '');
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
    const hasContextOnly = fnParts.length === 0 && parts.some((p) => p?.functionCall?.name === CONTEXT_TOOL_NAME);
    if (fnParts.length === 0 && !hasContextOnly) return { changed: false, payload };
    const text = fnParts.map((p) => extractFormattedFromRawArgs(p.functionCall.args)).filter(Boolean).join('\n\n');
    const keptTextParts = parts.filter((p) => !p?.functionCall && typeof p?.text === 'string' && !p.thought);
    cand.content.parts = text ? [...keptTextParts, { text }] : (keptTextParts.length > 0 ? keptTextParts : [{ text: '' }]);
    cand.finishReason = 'STOP';
    return { changed: true, payload };
  }

  if (Array.isArray(payload.content)) {
    const toolUses = payload.content.filter((b) => b?.type === 'tool_use' && b?.name === TERMINAL_REPLY_TOOL_NAME);
    const hasContextOnly = toolUses.length === 0 && payload.content.some((b) => b?.type === 'tool_use' && b?.name === CONTEXT_TOOL_NAME);
    if (toolUses.length === 0 && !hasContextOnly) return { changed: false, payload };
    const text = toolUses.map((b) => extractFormattedFromRawArgs(b.input)).filter(Boolean).join('\n\n');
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
  let anthropicIdx = -1;
  let anthropicToolName = '';
  let anthropicArgs = '';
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
      const text = [...openAiCalls.entries()].sort((a, b) => a[0] - b[0])
        .filter(([, c]) => !c.name || c.name === TERMINAL_REPLY_TOOL_NAME)
        .map(([, c]) => extractFormattedFromRawArgs(c.args)).filter(Boolean).join('\n\n');
      return [
        `data: ${JSON.stringify({ ...openAiMeta, choices: [{ index: 0, delta: { role: 'assistant', content: text }, finish_reason: null }] })}\n\n`,
        `data: ${JSON.stringify({ ...openAiMeta, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })}\n\n`,
      ].join('');
    }
    if (dialect === 'gemini') {
      const partsOut = [
        ...geminiObjCalls.map((args) => extractFormattedFromRawArgs(args)),
        ...(geminiArgStr ? [extractFormattedFromRawArgs(geminiArgStr)] : []),
      ].filter(Boolean);
      const text = partsOut.join('\n\n');
      return `data: ${JSON.stringify({ candidates: [{ content: { role: 'model', parts: [{ text }] }, finishReason: 'STOP' }] })}\n\n`;
    }
    if (dialect === 'anthropic') {
      const text = anthropicToolName === TERMINAL_REPLY_TOOL_NAME ? extractFormattedFromRawArgs(anthropicArgs) : '';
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
      anthropicIdx = Number.isFinite(obj.index) ? obj.index : 0;
      anthropicToolName = obj.content_block.name;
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
