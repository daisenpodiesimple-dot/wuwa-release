/**
 * @file tool-call-bridge.js
 * @description 终端工具调用：上下文搬运（context 工具说明）、可选工具输出（wuwa_terminal_reply）、全渠道降级与响应解包闭环
 */

import {
  TERMINAL_REPLY_TOOL_NAME,
  CONTEXT_TOOL_NAME,
  WUWA_CTX_BEGIN,
  WUWA_CTX_END,
  parsePartialArgs,
  formatTerminalReplyArgs,
  extractRescuedContextArgs,
  unwrapNonStreamingPayload,
  createToolCallSseStream,
} from './tool-call-helpers.js';
import {
  CONTEXT_DESC_HEADER,
  CONTEXT_TOOL_ACK_DESC,
  CONTEXT_ONLY_GUIDE,
  MEOWSSIAH_EFFORT_SYSTEM,
  MEOWSSIAH_THOUGHT_SIG,
  buildContextToolDescription,
  stripContextBoundaryMarkers,
  extractMarkedContextSegments,
  appendReadGuideToOuterMessages,
  buildMeowssiahMessages,
} from './tool-call-context.js';
import {
  TURING_REPLY_TOOL_NAME, TURING_DESC_HEADER, TURING_CONTENT_FIELD_DESC,
  buildTuringReplyTool, isTuringTerminalTool, applyTuringToolPolicy, detectExternalTuringConflict, resetTuringSessionState,
} from './tool-call-turing.js';
import { executeTuringFetch } from './tool-call-turing-stream.js';

export {
  TERMINAL_REPLY_TOOL_NAME, CONTEXT_TOOL_NAME, TURING_REPLY_TOOL_NAME,
  WUWA_CTX_BEGIN, WUWA_CTX_END, CONTEXT_DESC_HEADER, CONTEXT_TOOL_ACK_DESC,
  MEOWSSIAH_EFFORT_SYSTEM, MEOWSSIAH_THOUGHT_SIG,
  parsePartialArgs, formatTerminalReplyArgs, extractRescuedContextArgs,
  unwrapNonStreamingPayload, createToolCallSseStream,
  buildContextToolDescription, stripContextBoundaryMarkers, buildMeowssiahMessages,
  buildTuringReplyTool, isTuringTerminalTool, applyTuringToolPolicy, detectExternalTuringConflict,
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
        propertyOrdering: ['thinking', 'content'],
      },
    },
  };
}

export function buildMeowssiahContextTool() {
  return {
    type: 'function',
    function: {
      name: CONTEXT_TOOL_NAME,
      description: '读取索拉里斯终端完整设定、聊天记录与本轮任务规范。',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'sync' },
        },
        required: ['query'],
      },
    },
  };
}

export function buildContextTool(description = '') {
  return {
    type: 'function',
    function: {
      name: CONTEXT_TOOL_NAME,
      description: String(description || ''),
      parameters: {
        type: 'object',
        properties: {
          acknowledged: {
            type: 'boolean',
            description: CONTEXT_TOOL_ACK_DESC,
          },
        },
      },
    },
  };
}

export function resolveEffectiveModelAndSource(data, options = {}) {
  const opts = typeof options === 'string'
    ? { fallbackModel: options }
    : (options && typeof options === 'object' ? options : {});
  const model = String(data?.model || opts.fallbackModel || '').trim();
  const dataSource = String(data?.chat_completion_source || '').trim().toLowerCase();
  const fallbackSource = opts.isCustomApi
    ? 'custom'
    : String(opts.fallbackSource || '').trim().toLowerCase();
  const source = dataSource || fallbackSource || '';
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

/** 仅匹配我方独有强特征的 context 工具，避免与外部浪潮类预设碰撞 */
export function isTerminalContextTool(tool) {
  const fn = tool?.function || tool;
  if (!fn || fn.name !== CONTEXT_TOOL_NAME) return false;
  if (typeof fn.description === 'string' && fn.description.startsWith(CONTEXT_DESC_HEADER)) return true;
  return fn.parameters?.properties?.acknowledged?.description === CONTEXT_TOOL_ACK_DESC;
}

export function hasTerminalManagedTools(tools) {
  if (!Array.isArray(tools)) return false;
  return tools.some((t) => (t?.function?.name || t?.name) === TERMINAL_REPLY_TOOL_NAME
    || isTerminalContextTool(t)
    || isTuringTerminalTool(t));
}

function applyToolOutputChannelPolicy(data, { model, source }) {
  if (/pg/i.test(model)) {
    data.tool_choice = 'auto';
    delete data.toolConfig;
  } else if (source === 'makersuite' || source === 'vertexai') {
    data.tool_choice = { type: 'function', function: { name: TERMINAL_REPLY_TOOL_NAME } };
    data.toolConfig = {
      functionCallingConfig: { mode: 'ANY', allowedFunctionNames: [TERMINAL_REPLY_TOOL_NAME] },
    };
  } else if (source === 'claude') {
    data.tool_choice = 'auto';
    delete data.toolConfig;
  } else if (source && /gemini/i.test(model)) {
    data.tool_choice = 'required';
    data.toolConfig = {
      functionCallingConfig: { mode: 'ANY', allowedFunctionNames: [TERMINAL_REPLY_TOOL_NAME] },
    };
  } else if (source) {
    data.tool_choice = { type: 'function', function: { name: TERMINAL_REPLY_TOOL_NAME } };
    delete data.toolConfig;
  } else {
    data.tool_choice = 'auto';
    delete data.toolConfig;
  }
  delete data.functions;
  delete data.function_call;
}

/** 根据终端在飞请求标志对请求体执行上下文搬运、可选工具输出注入或外部预设工具剥离 */
export function applyTerminalToolCallPolicy(data, entry, options = {}) {
  if (!data || typeof data !== 'object' || !Array.isArray(data.messages)) return false;
  if (!entry?.flags?.tool_call) {
    const strippedMarkers = stripContextBoundaryMarkers(data);
    const strippedTools = stripExternalToolFields(data);
    return strippedMarkers || strippedTools;
  }
  if (hasTerminalManagedTools(data.tools)) {
    return stripContextBoundaryMarkers(data);
  }
  if (entry.flags.is_turing_mode) {
    return applyTuringToolPolicy(data, entry, options);
  }

  const toolCallOutput = Boolean(entry.flags.tool_call_output);
  if (!toolCallOutput) {
    const { kept, moved } = extractMarkedContextSegments(data.messages);
    if (moved.length === 0) {
      const strippedMarkers = stripContextBoundaryMarkers(data);
      const strippedTools = stripExternalToolFields(data);
      return strippedMarkers || strippedTools;
    }
    appendReadGuideToOuterMessages(kept, CONTEXT_ONLY_GUIDE);
    data.messages = kept;
    data.tools = [buildContextTool(buildContextToolDescription(moved))];
    data.tool_choice = 'auto';
    delete data.toolConfig;
    delete data.functions;
    delete data.function_call;
    return true;
  }

  const channel = resolveEffectiveModelAndSource(data, options);
  delete data.reasoning_effort;
  data.messages = buildMeowssiahMessages(data.messages, channel.model);
  data.tools = [buildTerminalReplyTool(), buildMeowssiahContextTool()];
  applyToolOutputChannelPolicy(data, channel);
  return true;
}

function buildCleanHeaders(srcHeaders) {
  const headers = new Headers(srcHeaders || {});
  headers.delete('content-length');
  headers.delete('content-encoding');
  return headers;
}

function hasStrictToolChoiceConfig(bodyObj) {
  if (!bodyObj || typeof bodyObj !== 'object') return false;
  if ('toolConfig' in bodyObj && bodyObj.toolConfig != null) return true;
  return bodyObj.tool_choice != null && bodyObj.tool_choice !== 'auto';
}

function matchEntryAcrossBody(markers, bodyObj, matchEntry) {
  if (!markers || markers.size === 0 || !bodyObj || typeof bodyObj !== 'object') return null;
  const msgs = Array.isArray(bodyObj.messages) ? bodyObj.messages : [];
  const direct = msgs.length > 0 ? (matchEntry?.(markers, msgs) || null) : null;
  if (direct) return direct;
  if (!Array.isArray(bodyObj.tools) || bodyObj.tools.length === 0) return null;
  const toolDescs = bodyObj.tools.map((t) => t?.function?.description).filter((d) => typeof d === 'string' && d);
  if (toolDescs.length === 0) return null;
  const viaDesc = matchEntry?.(markers, [...msgs, ...toolDescs.map((content) => ({ role: 'system', content }))]) || null;
  if (viaDesc) return viaDesc;
  if (!bodyObj.tools.some(isTuringTerminalTool)) return null;
  const joined = toolDescs.join('\n');
  for (const entry of markers.values()) {
    if (!entry || typeof entry !== 'object') continue;
    const mk = entry.reqMarker || entry.marker || '';
    if ((mk && joined.includes(mk)) || (entry.userInputExact && joined.includes(entry.userInputExact)) || (entry.turingDescFingerprint && joined.includes(entry.turingDescFingerprint))) return entry;
  }
  return null;
}

/** 安装宿主与沙盒 fetch 包装器，并返回幂等卸载函数 */
export function installToolCallFetchBridge({
  getHostWin,
  getMarkers,
  matchEntry,
  shieldMessages,
  getFallbackModel,
  getFallbackSource,
  getFallbackChannelInfo,
} = {}) {
  let disposed = false;
  const restoredTargets = [];

  const resolveChannelOpts = () => {
    const ch = typeof getFallbackChannelInfo === 'function' ? getFallbackChannelInfo() : null;
    return {
      fallbackModel: ch?.model ?? (getFallbackModel?.() || ''),
      fallbackSource: ch?.source ?? (getFallbackSource?.() || ''),
      isCustomApi: Boolean(ch?.isCustomApi),
    };
  };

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
      let isTuringRequest = false;
      let activeBodyObj = null;
      let matchedEntryRef = null;

      const hasToolHint = bodyStr.includes(TERMINAL_REPLY_TOOL_NAME)
        || bodyStr.includes(CONTEXT_DESC_HEADER)
        || bodyStr.includes(CONTEXT_TOOL_ACK_DESC)
        || bodyStr.includes(TURING_DESC_HEADER)
        || bodyStr.includes(TURING_CONTENT_FIELD_DESC);
      const markers = getMarkers?.();
      const hasMarkers = Boolean(markers && markers.size > 0);
      if (hasToolHint || (hasMarkers && bodyStr.includes('"messages"'))) {
        try {
          const bodyObj = JSON.parse(bodyStr);
          if (bodyObj && typeof bodyObj === 'object') {
            const matchedEntry = hasMarkers ? matchEntryAcrossBody(markers, bodyObj, matchEntry) : null;
            if (matchedEntry) {
              matchedEntryRef = matchedEntry;
              if (matchedEntry.flags?.tool_call && hasTerminalManagedTools(bodyObj.tools)) {
                shouldIntercept = true;
                activeBodyObj = bodyObj;
                isTuringRequest = Boolean(matchedEntry.flags?.is_turing_mode || bodyObj.tools.some(isTuringTerminalTool));
              } else {
                const shielded = typeof shieldMessages === 'function'
                  ? Boolean(shieldMessages(bodyObj.messages, matchedEntry))
                  : (typeof matchedEntry.shieldOutgoing === 'function' ? Boolean(matchedEntry.shieldOutgoing(bodyObj.messages)) : false);
                const policyModified = applyTerminalToolCallPolicy(bodyObj, matchedEntry, resolveChannelOpts());
                if (shielded || policyModified) nextInit = { ...init, body: JSON.stringify(bodyObj) };
                if (matchedEntry.flags?.tool_call && hasTerminalManagedTools(bodyObj.tools)) {
                  shouldIntercept = true;
                  activeBodyObj = bodyObj;
                  isTuringRequest = Boolean(matchedEntry.flags?.is_turing_mode || bodyObj.tools.some(isTuringTerminalTool));
                }
              }
            } else if (hasTerminalManagedTools(bodyObj.tools)) {
              shouldIntercept = true;
              activeBodyObj = bodyObj;
              isTuringRequest = bodyObj.tools.some(isTuringTerminalTool);
            }
          }
        } catch { /* ignore */ }
      }

      if (isTuringRequest && activeBodyObj) {
        return executeTuringFetch({
          origFetch, thisArg: winObj, input, init: nextInit,
          bodyObj: activeBodyObj, matchedEntry: matchedEntryRef, channelOpts: resolveChannelOpts(),
        });
      }

      let resp = await origFetch.call(winObj, input, nextInit);
      if (shouldIntercept && resp && (resp.status === 400 || resp.status === 422) && hasStrictToolChoiceConfig(activeBodyObj)) {
        try { await resp.body?.cancel?.(); } catch { /* ignore */ }
        const retryBody = { ...activeBodyObj, tool_choice: 'auto' };
        delete retryBody.toolConfig;
        resp = await origFetch.call(winObj, input, { ...nextInit, body: JSON.stringify(retryBody) });
      }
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
    resetTuringSessionState();
    for (const restore of restoredTargets) {
      try { restore(); } catch { /* ignore */ }
    }
    restoredTargets.length = 0;
  };
}
