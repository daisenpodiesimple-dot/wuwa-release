/**
 * @file tool-call-turing-stream.js
 * @description 图灵模式流式解包、前段拒答探测、fetch 层思考压制与验证降级/单次抢救引擎
 */

import {
  IncrementalContentDecoder, extractTuringContentFromObject, readTuringArgsContent,
  stripNativeReasoning, getTerminalUnclosedTailSuffix, salvageTerminalUnclosedTail,
  BLOCK_REASON_RX, isOwnTuringCall, pickLongest, isRefusalText,
  readPartialArgs, extractTextFromJsonPayload, unwrapTuringNonStreamingPayload,
} from './tool-call-turing-codec.js';
import {
  EXTERNAL_TURING_FETCH_MARKER,
  applyTuringToolPolicy, applyTuringThinkingControl, softenTuringText,
  resolveTuringChannelKey, isTuringForcedCallingUnsupported, setTuringForcedCallingUnsupported,
} from './tool-call-turing.js';

export {
  IncrementalContentDecoder, readTuringArgsContent, stripNativeReasoning,
  salvageTerminalUnclosedTail, BLOCK_REASON_RX, isRefusalText, unwrapTuringNonStreamingPayload,
};

const FORCED_MIME_CONFLICT_RX = /forced function calling|function calling[^\n]{0,60}response mime type|response mime type[^\n]{0,80}unsupported/i;

/** 探测 SSE 流前段（最多 16 chunk / 64KB / 12 有效字），命中拒答或安全拦截立即取消流 */
export async function probeStreamForRefusal(response) {
  if (!response?.body) return { response, refused: false, reason: '' };
  const [reader, dec, chunks] = [response.body.getReader(), new TextDecoder(), []];
  let [raw, ended, reason] = ['', false, ''];
  for (let n = 0; n < 16 && !ended && raw.length < 65536; n += 1) {
    const { value, done } = await reader.read();
    ended = done;
    if (value) { chunks.push(value); raw += dec.decode(value, { stream: !done }); }
    let visible = '';
    for (const m of raw.matchAll(/^data:\s*([^\r\n]+)/gim)) {
      const d = m[1].trim();
      if (d && d !== '[DONE]') { try { visible += extractTextFromJsonPayload(JSON.parse(d)); } catch { /* ignore */ } }
    }
    if (isRefusalText(visible)) { reason = '首段拒答'; break; }
    if (BLOCK_REASON_RX.test(raw)) { reason = '安全拦截标记'; break; }
    const effectiveLen = visible.replace(/<\/?(?:konatan_planning~|thinking|think|content)>/gi, '').replace(/\s/g, '').length;
    if (ended || /data:\s*\[DONE\]/i.test(raw) || effectiveLen >= 12) break;
  }
  if (reason) {
    try { await reader.cancel('refusal-rescue'); } catch { /* ignore */ }
    return { response, refused: true, reason };
  }
  const stream = new ReadableStream({
    start(ctrl) { for (const c of chunks) ctrl.enqueue(c); if (ended) ctrl.close(); },
    async pull(ctrl) {
      if (ended) return;
      try { const { value, done } = await reader.read(); if (done) { ended = true; ctrl.close(); } else if (value) ctrl.enqueue(value); }
      catch (err) { ctrl.error(err); }
    },
    async cancel(r) { try { await reader.cancel(r); } catch { /* ignore */ } },
  });
  return { response: new Response(stream, { status: response.status, statusText: response.statusText, headers: response.headers }), refused: false, reason: '' };
}

/** 图灵增量 SSE 流式解包器（OpenAI / Gemini 双向写 choices+candidates / Anthropic 思考块过滤） */
export function createTuringSseStream(rawStream) {
  const [dec, enc, states] = [new TextDecoder(), new TextEncoder(), new Map()];
  let [buf, doneSent, isAnthropic] = ['', false, false];
  const meta = { id: 'chatcmpl-turing', model: 'unknown', created: Math.floor(Date.now() / 1000) };

  const getState = (idx) => {
    if (!states.has(idx)) states.set(idx, { dec: new IncrementalContentDecoder(), toolText: '', plain: '', sent: '', transcript: '', sawTool: false, salvaged: false, anthBlockIndex: -1, anthThinkingBlocks: new Set() });
    return states.get(idx);
  };
  const absorb = (st, txt) => {
    if (!txt) return '';
    st.toolText += txt; st.transcript += txt;
    if (st.plain) return '';
    st.sent += txt; return txt;
  };
  const finalizeSt = (st) => {
    st.toolText += st.dec.finish();
    const best = pickLongest(st.plain, st.toolText ? [st.toolText] : []);
    st.plain = '';
    const tail = best.startsWith(st.sent) ? best.slice(st.sent.length) : (st.sent.endsWith(best) ? '' : best);
    if (tail) { st.sent += tail; st.transcript += tail; }
    return tail;
  };
  const emitAnthExtra = (st, ctrl) => {
    if (st.salvaged || st.anthBlockIndex < 0) return;
    st.salvaged = true;
    const extra = finalizeSt(st) + getTerminalUnclosedTailSuffix(st.transcript);
    if (extra) ctrl.enqueue(enc.encode(`event: content_block_delta\ndata: ${JSON.stringify({ type: 'content_block_delta', index: st.anthBlockIndex, delta: { type: 'text_delta', text: extra } })}\n\n`));
  };

  const rewriteJson = (payload, ctrl) => {
    const trimmed = payload.trim();
    if (trimmed === '[DONE]') return '[DONE]';
    let chunk;
    try { chunk = JSON.parse(trimmed); } catch { return payload; }
    if (!chunk || typeof chunk !== 'object') return payload;
    const stripped = stripNativeReasoning(chunk);
    if (typeof chunk.id === 'string') meta.id = chunk.id;
    if (typeof chunk.model === 'string') meta.model = chunk.model;
    if (typeof chunk.created === 'number') meta.created = chunk.created;

    if (chunk.type === 'content_block_start' || chunk.type === 'content_block_delta' || chunk.type === 'content_block_stop' || chunk.type === 'message_delta' || chunk.type === 'message_stop') {
      isAnthropic = true;
      const st = getState(0);
      const bIdx = typeof chunk.index === 'number' ? chunk.index : -1;
      if (chunk.type === 'content_block_start') {
        if (chunk.content_block?.type === 'thinking' || chunk.content_block?.type === 'redacted_thinking') {
          if (bIdx >= 0) st.anthThinkingBlocks.add(bIdx);
          return undefined;
        }
        if (chunk.content_block?.type === 'tool_use' && isOwnTuringCall(chunk.content_block.name)) {
          st.sawTool = true; st.anthBlockIndex = bIdx >= 0 ? bIdx : 0;
          chunk.content_block = { type: 'text', text: '' }; return JSON.stringify(chunk);
        }
        if (chunk.content_block?.type === 'text') st.anthBlockIndex = bIdx >= 0 ? bIdx : 0;
      }
      if (chunk.type === 'content_block_delta') {
        if (chunk.delta?.type === 'thinking_delta' || chunk.delta?.type === 'signature_delta' || st.anthThinkingBlocks.has(bIdx)) return undefined;
        if (chunk.delta?.type === 'input_json_delta' && st.sawTool) {
          const piece = absorb(st, st.dec.feed(chunk.delta.partial_json || ''));
          if (!piece) return undefined;
          chunk.delta = { type: 'text_delta', text: piece }; return JSON.stringify(chunk);
        }
        if (chunk.delta?.type === 'text_delta' && typeof chunk.delta.text === 'string') {
          if (bIdx >= 0) st.anthBlockIndex = bIdx;
          st.transcript += chunk.delta.text;
        }
      }
      if (chunk.type === 'content_block_stop') {
        if (st.anthThinkingBlocks.has(bIdx)) { st.anthThinkingBlocks.delete(bIdx); return undefined; }
        if (st.anthBlockIndex >= 0 && bIdx === st.anthBlockIndex) emitAnthExtra(st, ctrl);
      }
      if (chunk.type === 'message_stop') emitAnthExtra(st, ctrl);
      if (chunk.type === 'message_delta' && st.sawTool && chunk.delta?.stop_reason === 'tool_use') {
        chunk.delta.stop_reason = 'end_turn'; return JSON.stringify(chunk);
      }
      return stripped ? JSON.stringify(chunk) : payload;
    }

    if (Array.isArray(chunk.choices)) {
      let [touched, emitAny] = [stripped, false];
      for (const ch of chunk.choices) {
        const st = getState(typeof ch.index === 'number' ? ch.index : 0);
        const box = ch.delta ?? (ch.message ?? (ch.delta = {}));
        let piece = '';
        if (Array.isArray(box.tool_calls)) {
          for (const tc of box.tool_calls) {
            st.sawTool = true;
            const args = tc?.function?.arguments;
            if (args != null) piece += absorb(st, st.dec.feed(typeof args === 'string' ? args : JSON.stringify(args)));
          }
          delete box.tool_calls; touched = true;
        }
        if (typeof box.content === 'string' && box.content) {
          if (st.sawTool) { st.plain += box.content; delete box.content; touched = true; }
          else { st.plain += box.content; st.sent += box.content; st.transcript += box.content; emitAny = true; }
        }
        if (piece) { box.content = piece; emitAny = true; }
        if (ch.finish_reason != null) {
          const tail = finalizeSt(st);
          if (tail) box.content = (box.content || '') + tail;
          if (st.sawTool && ch.finish_reason === 'tool_calls') ch.finish_reason = 'stop';
          if (box.content === undefined) box.content = '';
          touched = true; emitAny = true;
        }
        if (Object.keys(box).length > 0) emitAny = true;
      }
      return !touched ? payload : (emitAny ? JSON.stringify(chunk) : undefined);
    }

    if (Array.isArray(chunk.candidates)) {
      let [touched, emitAny] = [stripped, false];
      for (const cand of chunk.candidates) {
        const idx = typeof cand.index === 'number' ? cand.index : 0;
        const st = getState(idx);
        const content = cand.content && typeof cand.content === 'object' ? cand.content : (cand.content = { role: 'model', parts: [] });
        const kept = [];
        let piece = '';
        for (const p of Array.isArray(content.parts) ? content.parts : []) {
          if (p?.functionCall && isOwnTuringCall(p.functionCall.name)) {
            st.sawTool = true; touched = true;
            let txt = readPartialArgs(p.functionCall.partialArgs);
            const args = p.functionCall.args;
            if (typeof args === 'string') txt += st.dec.feed(args);
            else if (args && typeof args === 'object') {
              const full = extractTuringContentFromObject(args) || '';
              txt += full.startsWith(st.toolText) ? full.slice(st.toolText.length) : (st.toolText.startsWith(full) ? '' : full);
            }
            piece += absorb(st, txt); continue;
          }
          if (typeof p?.text === 'string' && p.text && p.thought !== true) {
            if (st.sawTool) { st.plain += p.text; touched = true; continue; }
            st.plain += p.text; st.sent += p.text; st.transcript += p.text; emitAny = true;
          }
          kept.push(p);
        }
        let emitted = piece;
        if (cand.finishReason != null) { emitted += finalizeSt(st); touched = true; emitAny = true; }
        if (!touched) continue;
        const normFinish = cand.finishReason ? (st.sawTool ? 'stop' : String(cand.finishReason).toLowerCase()) : null;
        content.parts = emitted ? [{ text: emitted }, ...kept] : kept; content.role = content.role || 'model';
        const choiceText = emitted || kept.filter((p) => typeof p?.text === 'string' && p.thought !== true).map((p) => p.text).join('');
        if (choiceText || normFinish) {
          if (normFinish) cand.finishReason = normFinish.toUpperCase();
          chunk.choices = [{ index: idx, delta: { content: choiceText }, finish_reason: normFinish }];
          emitAny = true;
        }
      }
      return !touched ? payload : (emitAny ? JSON.stringify(chunk) : undefined);
    }
    return stripped ? JSON.stringify(chunk) : payload;
  };

  const emitFlush = (ctrl) => {
    if (doneSent) return;
    doneSent = true;
    for (const [idx, st] of states.entries()) {
      if (isAnthropic) { emitAnthExtra(st, ctrl); continue; }
      const extra = finalizeSt(st) + (st.salvaged ? '' : getTerminalUnclosedTailSuffix(st.transcript));
      st.salvaged = true;
      if (!extra) continue;
      ctrl.enqueue(enc.encode(`data: ${JSON.stringify({ id: meta.id, object: 'chat.completion.chunk', created: meta.created, model: meta.model, choices: [{ index: idx, delta: { content: extra }, finish_reason: 'stop' }], candidates: [{ index: idx, content: { role: 'model', parts: [{ text: extra }] }, finishReason: 'STOP' }] })}\n\n`));
    }
    if (!isAnthropic) ctrl.enqueue(enc.encode('data: [DONE]\n\n'));
  };
  const processEvent = (rawEv, ctrl) => {
    const out = [];
    let [sawData, emitted] = [false, false];
    for (const line of rawEv.split(/\r?\n/)) {
      if (!line.startsWith('data:')) { out.push(line); continue; }
      sawData = true;
      const res = rewriteJson(line.slice(5).replace(/^ /, ''), ctrl);
      if (res === '[DONE]') { emitFlush(ctrl); return; }
      if (res !== undefined) { out.push(`data: ${res}`); emitted = true; }
    }
    if (!sawData || emitted) ctrl.enqueue(enc.encode(`${out.join('\n')}\n\n`));
  };
  return rawStream.pipeThrough(new TransformStream({
    transform(chunk, ctrl) {
      if (doneSent) return;
      buf += dec.decode(chunk, { stream: true });
      let m;
      while ((m = /\r\n\r\n|\n\n|\r\r/.exec(buf)) !== null) {
        const ev = buf.slice(0, m.index); buf = buf.slice(m.index + m[0].length);
        if (ev.trim()) processEvent(ev, ctrl);
        if (doneSent) return;
      }
    },
    flush(ctrl) { if (buf.trim() && !doneSent) processEvent(buf.trim(), ctrl); emitFlush(ctrl); },
  }));
}

function buildCleanHeaders(srcHeaders) {
  const h = new Headers(srcHeaders || {});
  h.delete('content-length'); h.delete('content-encoding');
  return h;
}

/** 执行图灵模式 fetch：fetch 层压思考 + 穿透外部图灵防撞 + 验证后降级 + 单次拒答/异常抢救 + 解包 */
export async function executeTuringFetch({ origFetch, thisArg, input, init, bodyObj, matchedEntry = null, channelOpts = {} }) {
  const rawFetch = origFetch?.[EXTERNAL_TURING_FETCH_MARKER]?.original || origFetch;
  const sendBody = (nextObj) => {
    applyTuringThinkingControl(nextObj);
    return rawFetch.call(thisArg, input, { ...init, body: JSON.stringify(nextObj) });
  };
  let currentBody = { ...bodyObj };
  const channelKey = resolveTuringChannelKey(currentBody, channelOpts);
  let localNoForce = false;
  let resp = await sendBody(currentBody);

  const isSseResponse = (r) => {
    if (!r?.body) return false;
    const ct = String(r.headers?.get?.('content-type') || '').toLowerCase();
    return ct.includes('text/event-stream') || (currentBody.stream === true && !ct.includes('application/json'));
  };

  if (resp && currentBody.tool_choice === 'required' && !isTuringForcedCallingUnsupported(channelKey)) {
    const ct = String(resp.headers?.get?.('content-type') || '').toLowerCase();
    if (!resp.ok || (ct.includes('json') && !ct.includes('event-stream'))) {
      let head = '';
      try { head = (await resp.clone().text()).slice(0, 2000); } catch { /* ignore */ }
      const explicitConflict = FORCED_MIME_CONFLICT_RX.test(head);
      const suspectConflict = resp.status === 400 || resp.status === 422 || (resp.status === 200 && /"error"\s*:/.test(head));
      if (explicitConflict || suspectConflict) {
        try { await resp.body?.cancel?.(); } catch { /* ignore */ }
        localNoForce = true;
        if (explicitConflict) setTuringForcedCallingUnsupported(true, channelKey);
        currentBody = { ...currentBody, tool_choice: 'auto' }; delete currentBody.toolConfig;
        resp = await sendBody(currentBody);
        if (!explicitConflict && resp?.ok) {
          let retryFailed = false;
          if (!isSseResponse(resp)) {
            try { retryFailed = /"error"\s*:/.test((await resp.clone().text()).slice(0, 2000)); } catch { /* ignore */ }
          }
          if (!retryFailed) setTuringForcedCallingUnsupported(true, channelKey);
        }
      }
    }
  }

  let rescued = Boolean(matchedEntry && matchedEntry.turingRescued);
  const triggerRescue = async () => {
    rescued = true;
    if (matchedEntry) matchedEntry.turingRescued = true;
    const rescueBody = { ...currentBody };
    if (Array.isArray(matchedEntry?.turingOriginalMessages)) {
      if (matchedEntry.turingOriginalPostProcessing !== undefined) rescueBody.custom_prompt_post_processing = matchedEntry.turingOriginalPostProcessing;
      applyTuringToolPolicy(rescueBody, matchedEntry, { ...channelOpts, escalate: true, rebuildFromSnapshot: true, noForce: localNoForce || currentBody.tool_choice === 'auto' || isTuringForcedCallingUnsupported(channelKey) });
    } else if (Array.isArray(rescueBody.tools) && rescueBody.tools[0]?.function?.description) {
      rescueBody.tools = rescueBody.tools.map((t, idx) => (idx === 0 ? { ...t, function: { ...t.function, description: softenTuringText(t.function.description) } } : t));
    }
    currentBody = rescueBody;
    return sendBody(currentBody);
  };

  if ((!resp || !resp.ok) && !rescued) {
    try { await resp?.body?.cancel?.(); } catch { /* ignore */ }
    resp = await triggerRescue();
  }
  if (resp && resp.ok && !rescued) {
    if (isSseResponse(resp)) {
      const probed = await probeStreamForRefusal(resp);
      resp = probed.refused ? await triggerRescue() : probed.response;
    } else {
      try {
        const rawText = await resp.clone().text();
        if (rawText && rawText.trim().startsWith('{') && (isRefusalText(extractTextFromJsonPayload(JSON.parse(rawText))) || BLOCK_REASON_RX.test(rawText))) {
          try { await resp.body?.cancel?.(); } catch { /* ignore */ }
          resp = await triggerRescue();
        }
      } catch { /* ignore */ }
    }
  }

  if (!resp || !resp.ok) return resp;
  if (isSseResponse(resp)) return new Response(createTuringSseStream(resp.body), { status: resp.status, statusText: resp.statusText, headers: buildCleanHeaders(resp.headers) });
  try {
    const rawText = await resp.clone().text();
    if (!rawText || !rawText.trim().startsWith('{')) return resp;
    const { changed, payload } = unwrapTuringNonStreamingPayload(JSON.parse(rawText));
    return changed ? new Response(JSON.stringify(payload), { status: resp.status, statusText: resp.statusText, headers: buildCleanHeaders(resp.headers) }) : resp;
  } catch { return resp; }
}
