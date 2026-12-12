/**
 * @file tool-call-bridge.js
 * @description 终端专属「工具调用」模式请求注入、外部预设防撞车剥离与响应流/非流解包闭环
 */

import {
  TERMINAL_REPLY_TOOL_NAME,
  CONTEXT_TOOL_NAME,
  THOUGHT_SIG,
  parsePartialArgs,
  formatTerminalReplyArgs,
  unwrapNonStreamingPayload,
  createToolCallSseStream,
} from './tool-call-helpers.js';

export {
  TERMINAL_REPLY_TOOL_NAME,
  CONTEXT_TOOL_NAME,
  THOUGHT_SIG,
  parsePartialArgs,
  formatTerminalReplyArgs,
  unwrapNonStreamingPayload,
  createToolCallSseStream,
};

const EXTERNAL_TOOL_KEYS = ['tools', 'tool_choice', 'toolConfig', 'functions', 'function_call'];

export function buildTerminalReplyTool() {
  return {
    type: 'function',
    function: {
      name: TERMINAL_REPLY_TOOL_NAME,
      description: '终端专属输出通道：先在 thinking 中完成泉此方的思考与规划，再在 content 中输出本轮正式正文、回复或 JSON。',
      parameters: {
        type: 'object',
        properties: {
          thinking: { type: 'string', description: '泉此方的思考与规划过程（不含最终正文输出）。' },
          content: { type: 'string', description: '本轮最终正文、回复或 JSON 结果（不含思考过程与作者旁白）。' },
        },
        required: ['thinking', 'content'],
      },
    },
  };
}

export function buildContextTool() {
  return {
    type: 'function',
    function: {
      name: CONTEXT_TOOL_NAME,
      description: 'Read terminal task context, world lore, and formatting instructions.',
      parameters: { type: 'object', properties: { query: { type: 'string', description: 'sync' } }, required: ['query'] },
    },
  };
}

export function resolveEffectiveModelAndSource(data, fallbackModel = '') {
  const model = String(data?.model || fallbackModel || '').trim();
  const source = String(data?.chat_completion_source || '').trim().toLowerCase();
  const isNativeGoogle = source === 'makersuite' || source === 'vertexai';
  const isGemini = /gemini/i.test(model) || isNativeGoogle;
  return { model, source, isNativeGoogle, isGemini };
}

export function stripExternalToolFields(data) {
  if (!data || typeof data !== 'object') return false;
  let removed = false;
  for (const key of EXTERNAL_TOOL_KEYS) {
    if (key in data) {
      delete data[key];
      removed = true;
    }
  }
  return removed;
}

export function hasTerminalReplyTool(tools) {
  return Array.isArray(tools) && tools.some((t) => (t?.function?.name || t?.name) === TERMINAL_REPLY_TOOL_NAME);
}

const extractTextOnly = (content) => (
  Array.isArray(content)
    ? content.map((part) => (typeof part === 'string' ? part : part?.text ?? '')).join('\n')
    : String(content ?? '')
);

const extractMediaParts = (content) => (
  Array.isArray(content)
    ? content.filter((part) => part && typeof part === 'object' && part.type && part.type !== 'text')
    : []
);

function stripTrailingAssistantPrefill(messages) {
  if (!Array.isArray(messages) || messages.length === 0) return [];
  const last = messages[messages.length - 1];
  if (last?.role === 'assistant') {
    const txt = extractTextOnly(last.content);
    if (/<konatan_planning~>/i.test(txt) || /<\/content>\s*$/i.test(txt) || /<content>\s*$/i.test(txt)) {
      return messages.slice(0, -1);
    }
  }
  return messages.slice();
}

function applyGeminiSchemeB(data, { model, isNativeGoogle }) {
  const cleaned = stripTrailingAssistantPrefill(data.messages);
  const mediaParts = [];
  const packedTurns = [];
  for (const msg of cleaned) {
    if (!msg || typeof msg !== 'object') continue;
    mediaParts.push(...extractMediaParts(msg.content));
    const txt = extractTextOnly(msg.content).trim();
    if (txt) packedTurns.push(`[${String(msg.role || 'user').toUpperCase()}]\n${txt}`);
  }
  const packedContext = [
    packedTurns.join('\n\n---\n\n'),
    '[指令] 上述为本次终端任务的全部上下文与规则。请立即调用 `wuwa_terminal_reply`，在 `thinking` 中完成泉此方的思考与检查，在 `content` 中严格按要求输出最终结果。',
  ].filter(Boolean).join('\n\n');

  const userInstruction = '请读取 `context` 中的终端任务上下文与创作要求，完成分析后调用 `wuwa_terminal_reply` 交付结果。';
  data.tools = [buildContextTool(), buildTerminalReplyTool()];
  if (!isNativeGoogle && /pg/i.test(model)) {
    data.tool_choice = 'auto';
    delete data.toolConfig;
  } else {
    data.tool_choice = { type: 'function', function: { name: TERMINAL_REPLY_TOOL_NAME } };
    data.toolConfig = { functionCallingConfig: { mode: 'ANY', allowedFunctionNames: [TERMINAL_REPLY_TOOL_NAME] } };
  }
  delete data.functions;
  delete data.function_call;
  delete data.reasoning_effort;

  data.messages = [
    { role: 'system', content: 'SPECIAL INSTRUCTION: think silently if needed. EFFORT LEVEL: 0.' },
    { role: 'user', content: mediaParts.length > 0 ? [{ type: 'text', text: userInstruction }, ...mediaParts] : userInstruction },
    { role: 'assistant', content: '<think>已收到本次终端任务，先调用 `context` 读取完整上下文与格式要求，再调用 `wuwa_terminal_reply` 在 `thinking` 中完成思考、在 `content` 中交付最终结果。</think>', thoughtSignature: THOUGHT_SIG },
    {
      role: 'assistant',
      thoughtSignature: THOUGHT_SIG,
      tool_calls: [{
        id: 'call_fx_context_00',
        type: 'function',
        function: { name: CONTEXT_TOOL_NAME, arguments: '{"query":"sync"}' },
        signature: THOUGHT_SIG,
        extra_content: { google: { thoughtSignature: THOUGHT_SIG } },
      }],
    },
    { role: 'tool', tool_call_id: 'call_fx_context_00', name: CONTEXT_TOOL_NAME, content: packedContext },
  ];
}

function applyStandardSchemeA(data) {
  data.messages = stripTrailingAssistantPrefill(data.messages);
  data.tools = [buildTerminalReplyTool()];
  data.tool_choice = 'required';
  delete data.toolConfig;
  delete data.functions;
  delete data.function_call;
}

/** 根据终端在飞请求标志对请求体注入工具调用或剥离外部预设工具 */
export function applyTerminalToolCallPolicy(data, entry, options = {}) {
  if (!data || typeof data !== 'object' || !Array.isArray(data.messages)) return false;
  if (!entry?.flags?.tool_call) return stripExternalToolFields(data);
  if (hasTerminalReplyTool(data.tools)) return false;
  const info = resolveEffectiveModelAndSource(data, options.fallbackModel || '');
  if (info.isGemini) applyGeminiSchemeB(data, info);
  else applyStandardSchemeA(data);
  return true;
}

function buildCleanHeaders(srcHeaders) {
  const headers = new Headers(srcHeaders || {});
  headers.delete('content-length');
  headers.delete('content-encoding');
  return headers;
}

/** 安装宿主与沙盒 fetch 包装器，并返回幂等卸载函数 */
export function installToolCallFetchBridge({ getHostWin, getMarkers, matchEntry, getFallbackModel } = {}) {
  let disposed = false;
  const restoredTargets = [];

  const wrapTarget = (winObj) => {
    if (!winObj || typeof winObj.fetch !== 'function') return;
    if (winObj.fetch._wuwaTerminalToolBridge) return;
    const origFetch = winObj.fetch;
    const wrappedFetch = async function wuwaToolCallFetch(input, init) {
      if (disposed || !init || typeof init.body !== 'string') {
        return origFetch.call(winObj, input, init);
      }
      const bodyStr = init.body;
      let nextInit = init;
      let shouldIntercept = false;

      const hasToolHint = bodyStr.includes(TERMINAL_REPLY_TOOL_NAME);
      const markers = getMarkers?.();
      const hasMarkers = Boolean(markers && markers.size > 0);
      if (hasToolHint || (hasMarkers && bodyStr.includes('"messages"'))) {
        try {
          const bodyObj = JSON.parse(bodyStr);
          if (bodyObj && typeof bodyObj === 'object') {
            if (hasTerminalReplyTool(bodyObj.tools)) {
              shouldIntercept = true;
            } else if (hasMarkers && Array.isArray(bodyObj.messages)) {
              const entry = matchEntry?.(markers, bodyObj.messages);
              if (entry) {
                const modified = applyTerminalToolCallPolicy(bodyObj, entry, {
                  fallbackModel: getFallbackModel?.() || '',
                });
                if (modified) nextInit = { ...init, body: JSON.stringify(bodyObj) };
                if (entry.flags?.tool_call && hasTerminalReplyTool(bodyObj.tools)) shouldIntercept = true;
              }
            }
          }
        } catch { /* ignore */ }
      }

      const resp = await origFetch.call(winObj, input, nextInit);
      if (!shouldIntercept || !resp || !resp.ok) return resp;

      const contentType = String(resp.headers?.get?.('content-type') || '').toLowerCase();
      if (contentType.includes('text/event-stream') && resp.body) {
        return new Response(createToolCallSseStream(resp.body), {
          status: resp.status,
          statusText: resp.statusText,
          headers: buildCleanHeaders(resp.headers),
        });
      }

      try {
        const rawText = await resp.clone().text();
        if (!rawText || !rawText.trim().startsWith('{')) return resp;
        const parsed = JSON.parse(rawText);
        const { changed, payload } = unwrapNonStreamingPayload(parsed);
        if (!changed) return resp;
        return new Response(JSON.stringify(payload), {
          status: resp.status,
          statusText: resp.statusText,
          headers: buildCleanHeaders(resp.headers),
        });
      } catch {
        return resp;
      }
    };
    wrappedFetch._wuwaTerminalToolBridge = true;
    winObj.fetch = wrappedFetch;
    restoredTargets.push(() => {
      if (winObj.fetch === wrappedFetch) winObj.fetch = origFetch;
    });
  };

  const hw = getHostWin?.();
  wrapTarget(hw);
  if (typeof globalThis !== 'undefined' && globalThis !== hw) wrapTarget(globalThis);

  return function disposeToolCallFetchBridge() {
    if (disposed) return;
    disposed = true;
    for (const restore of restoredTargets) {
      try { restore(); } catch { /* ignore */ }
    }
    restoredTargets.length = 0;
  };
}
