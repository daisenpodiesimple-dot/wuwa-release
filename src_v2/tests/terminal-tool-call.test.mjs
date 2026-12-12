import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const env = { global: {}, chat: {}, hostWin: null };
globalThis.SillyTavern = { getContext: () => ({ name1: '漂泊者', chatCompletionSettings: { custom_model_id: 'gpt-4o' } }) };
globalThis.getVariables = (o) => (o?.type === 'global' ? env.global : env.chat);
globalThis.insertOrAssignVariables = async (v, o) => Object.assign(o?.type === 'global' ? env.global : env.chat, v);
globalThis.getLastMessageId = () => -1;
globalThis.toastr = { info() {}, success() {}, warning() {}, error() {} };

const storage = await import('../packages/terminal/core/storage-config.js');
const shield = await import('../packages/terminal/core/prompt-shield.js');
const aiClient = await import('../packages/terminal/core/services/ai-client.js');
const aiGen = await import('../packages/terminal/core/ai-generate.js');
const prompts = await import('../packages/terminal/data/konata-prompts-data.js');
const { fxExecuteSummaryChunk } = await import('../packages/terminal/core/summary-engine.js');
const bridge = await import('../packages/terminal/core/tool-call-bridge.js');

function resetEnv(overrides = {}) {
  env.chat = { feixun_logs: {}, fx_summaries: {} };
  env.global = {
    fx_global_config: {
      ...storage.createDefaultGlobalConfig(),
      ...overrides,
    },
  };
  shield.clearInFlightMarkers();
}

beforeEach(() => resetEnv());

test('stripThinkTags: HTML comment-wrapped </think> never wipes preceding prose', () => {
  assert.equal(aiClient.stripThinkTags('<sms>你好呀</sms><!--</think>-->'), '<sms>你好呀</sms>');
  assert.equal(aiClient.stripThinkTags('前文正文<!-- </think> -->后文正文'), '前文正文后文正文');
  assert.equal(aiClient.stripThinkTags('<!--<think>-->思考<!--</think>--><sms>保留</sms>'), '思考<sms>保留</sms>');
  assert.equal(aiClient.stripThinkTags('杂音</think><sms>保留</sms>'), '<sms>保留</sms>');
});

test('external preset tool collision stripping works when jb_enhance=false or tool_call=false, zero leak to main/MVU', () => {
  for (const cfgOverride of [
    { jb_enhance: false, jb_enhance_options: { tool_call: true, random_perturb: true, keyword_replace: true } },
    { jb_enhance: true, jb_enhance_options: { tool_call: false, random_perturb: true, keyword_replace: true } },
    { jb_enhance: true, jb_enhance_options: { tool_call: false, random_perturb: false, keyword_replace: false } },
  ]) {
    resetEnv(cfgOverride);
    const { config: sent, release } = shield.shieldGenerateConfig({
      ordered_prompts: [{ role: 'system', content: '这是终端专属任务上下文，用于追踪在飞请求。' }],
      user_input: '请发送短信。',
    });
    assert.equal(shield.getInFlightMarkers().size, 1);

    const terminalSettings = {
      model: 'gemini-2.5-pro',
      messages: [
        { role: 'system', content: sent.ordered_prompts[0].content },
        { role: 'user', content: sent.user_input },
      ],
      tools: [{ type: 'function', function: { name: 'soliumbra_reply' } }],
      tool_choice: 'required',
      toolConfig: { functionCallingConfig: { mode: 'ANY' } },
      functions: [{ name: 'old_fn' }],
      function_call: 'auto',
    };
    shield.handleTerminalShieldSettingsReady(terminalSettings);
    assert.equal('tools' in terminalSettings, false);
    assert.equal('tool_choice' in terminalSettings, false);
    assert.equal('toolConfig' in terminalSettings, false);
    assert.equal('functions' in terminalSettings, false);
    assert.equal('function_call' in terminalSettings, false);

    // Concurrent MVU / main-chat request must NEVER be stripped
    const mvuSettings = {
      model: 'gpt-4o',
      messages: [{ role: 'system', content: '主聊天正文，更新 MVU 变量。' }],
      tools: [{ type: 'function', function: { name: 'mvu_VariableUpdate_v1' } }],
      tool_choice: 'required',
    };
    shield.handleTerminalShieldSettingsReady(mvuSettings);
    assert.equal(mvuSettings.tools[0].function.name, 'mvu_VariableUpdate_v1');
    assert.equal(mvuSettings.tool_choice, 'required');
    release();
  }
});

test('tool_call=true skips assistant prefill across fxThinkingMessages, summary-engine, and requestAi', async () => {
  resetEnv({
    jb_enhance: true,
    jb_enhance_options: { tool_call: true, random_perturb: false, keyword_replace: false },
    fx_custom_api: { enabled: false, thinking_mode: 'gemini', thinking_mode_auto: false },
  });

  const msgs = aiGen.fxThinkingMessages({ enhanceThinking: true });
  assert.notEqual(msgs.at(-1).role, 'assistant');
  assert.doesNotMatch(JSON.stringify(msgs), /<konatan_planning~>\n小此的创作思考开始啦/);
  assert.match(JSON.stringify(msgs), /wuwa_terminal_reply/);

  const chunk = [{ globalMsgId: 'm1', msgId: 'No.001', senderName: '漂泊者', content: '明天出发', gameTime: '今天', isUser: true }];
  env.chat.feixun_logs.秧秧 = chunk;
  let capturedSummaryCfg = null;
  globalThis.generateRaw = async (cfg) => {
    capturedSummaryCfg = cfg;
    return '<konatan_planning~>\n已确认要求\n</konatan_planning~>\n<content>漂泊者约定明天出发。</content>';
  };
  const sumRes = await fxExecuteSummaryChunk('秧秧', chunk, () => false);
  assert.equal(sumRes.ok, true);
  assert.equal(capturedSummaryCfg.ordered_prompts.at(-1).role, 'user');
  assert.equal(capturedSummaryCfg.ordered_prompts.at(-1).content, prompts.KONATA_SUMMARY_TOOL_CALL_TAIL);

  const aiRes = await aiClient.requestAi({
    orderedPrompts: [{ role: 'user', content: '测试' }, { role: 'assistant', content: prompts.KONATA_PLANNING_PREFILL }],
    maxAttempts: 1,
    generateRawFn: async () => '<sms>无需闭合prefill</sms>',
  });
  assert.equal(aiRes.visibleText, '<sms>无需闭合prefill</sms>');
});

test('Scheme B (Gemini makersuite & OpenAI proxy & pg) vs Scheme A (non-Gemini)', () => {
  resetEnv({ jb_enhance: true, jb_enhance_options: { tool_call: true, random_perturb: false, keyword_replace: false } });
  const { config: sent, release } = shield.shieldGenerateConfig({
    ordered_prompts: [{ role: 'system', content: '终端规则与人设上下文内容，长度足够生成锚点。' }],
    user_input: '请回复短信。',
  });

  // 1. Gemini on makersuite (preserves media parts, ends with tool, dual tool_choice/toolConfig)
  const makersuiteReq = {
    model: 'gemini-2.5-pro',
    chat_completion_source: 'makersuite',
    reasoning_effort: 'high',
    messages: [
      { role: 'system', content: sent.ordered_prompts[0].content },
      { role: 'user', content: [{ type: 'text', text: sent.user_input }, { type: 'image_url', image_url: { url: 'https://example.com/pic.webp' } }] },
    ],
  };
  shield.handleTerminalShieldSettingsReady(makersuiteReq);
  assert.deepEqual(makersuiteReq.tools.map((t) => t.function.name), ['context', 'wuwa_terminal_reply']);
  assert.deepEqual(makersuiteReq.tool_choice, { type: 'function', function: { name: 'wuwa_terminal_reply' } });
  assert.deepEqual(makersuiteReq.toolConfig, { functionCallingConfig: { mode: 'ANY', allowedFunctionNames: ['wuwa_terminal_reply'] } });
  assert.equal('reasoning_effort' in makersuiteReq, false);
  assert.equal(makersuiteReq.messages[0].content, 'SPECIAL INSTRUCTION: think silently if needed. EFFORT LEVEL: 0.');
  assert.equal(makersuiteReq.messages[1].content[1].image_url.url, 'https://example.com/pic.webp');
  assert.equal(makersuiteReq.messages[2].thoughtSignature, bridge.THOUGHT_SIG);
  assert.equal(makersuiteReq.messages[3].tool_calls[0].extra_content.google.thoughtSignature, bridge.THOUGHT_SIG);
  assert.equal(makersuiteReq.messages.at(-1).role, 'tool');
  assert.equal(makersuiteReq.messages.at(-1).name, 'context');
  assert.match(makersuiteReq.messages.at(-1).content, /终端规则与人设上下文内容/);

  // 2. Gemini on OpenAI-compatible reverse proxy
  const proxyGeminiReq = {
    model: 'gemini-3.0-pro-preview',
    chat_completion_source: 'custom',
    reasoning_effort: 'medium',
    messages: [{ role: 'system', content: sent.ordered_prompts[0].content }, { role: 'user', content: sent.user_input }],
  };
  shield.handleTerminalShieldSettingsReady(proxyGeminiReq);
  assert.deepEqual(proxyGeminiReq.tool_choice, { type: 'function', function: { name: 'wuwa_terminal_reply' } });
  assert.deepEqual(proxyGeminiReq.toolConfig, { functionCallingConfig: { mode: 'ANY', allowedFunctionNames: ['wuwa_terminal_reply'] } });
  assert.equal('reasoning_effort' in proxyGeminiReq, false);
  assert.equal(proxyGeminiReq.messages.at(-1).role, 'tool');

  // 3. PG reverse-proxy Gemini model compatibility
  const pgReq = {
    model: 'pg-gemini-2.5',
    chat_completion_source: 'custom',
    messages: [{ role: 'system', content: sent.ordered_prompts[0].content }, { role: 'user', content: sent.user_input }],
  };
  shield.handleTerminalShieldSettingsReady(pgReq);
  assert.equal(pgReq.tool_choice, 'auto');
  assert.equal('toolConfig' in pgReq, false);

  // 4. Non-Gemini (Claude / DeepSeek / GPT / GLM) -> Scheme A
  const claudeReq = {
    model: 'claude-sonnet-4-20250514',
    chat_completion_source: 'claude',
    toolConfig: { legacy: true },
    functions: [{ name: 'ext' }],
    function_call: 'auto',
    messages: [
      { role: 'system', content: sent.ordered_prompts[0].content },
      { role: 'user', content: sent.user_input },
    ],
  };
  shield.handleTerminalShieldSettingsReady(claudeReq);
  assert.deepEqual(claudeReq.tools.map((t) => t.function.name), ['wuwa_terminal_reply']);
  assert.equal(claudeReq.tool_choice, 'required');
  assert.equal('toolConfig' in claudeReq, false);
  assert.equal('functions' in claudeReq, false);
  assert.equal('function_call' in claudeReq, false);
  assert.equal(claudeReq.messages.length, 2);
  assert.equal(claudeReq.messages[0].role, 'system');
  assert.equal('thoughtSignature' in claudeReq.messages[0], false);
  release();
});

test('fetch bridge: custom API injection/stripping, non-stream (OpenAI/Gemini/Anthropic), SSE fragments & teardown', async () => {
  const hostObj = { fetch: null };
  const fetchCalls = [];
  const origHostFetch = async (url, init) => {
    fetchCalls.push({ url, init, body: JSON.parse(init.body) });
    const reqBody = JSON.parse(init.body);
    if (url.includes('/openai-nonstream')) {
      return new Response(JSON.stringify({
        choices: [{
          index: 0,
          message: {
            role: 'assistant',
            content: null,
            tool_calls: [{ id: 'c1', type: 'function', function: { name: 'wuwa_terminal_reply', arguments: JSON.stringify({ thinking: '规划1', content: '<sms>你好</sms>' }) } }],
          },
          finish_reason: 'tool_calls',
        }],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (url.includes('/gemini-nonstream')) {
      return new Response(JSON.stringify({
        candidates: [{
          content: { role: 'model', parts: [{ functionCall: { name: 'wuwa_terminal_reply', args: { thinking: 'G思考', content: '<sms>G回复</sms>' } } }] },
          finishReason: 'STOP',
        }],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (url.includes('/anthropic-nonstream')) {
      return new Response(JSON.stringify({
        id: 'msg_1',
        type: 'message',
        content: [{ type: 'tool_use', id: 'tu_1', name: 'wuwa_terminal_reply', input: { thinking: 'C思考', content: '<sms>C回复</sms>' } }],
        stop_reason: 'tool_use',
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (url.includes('/plaintext-fallback')) {
      return new Response(JSON.stringify({
        choices: [{ index: 0, message: { role: 'assistant', content: '<sms>纯文本降级</sms>' }, finish_reason: 'stop' }],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (url.includes('/openai-sse')) {
      const chunks = [
        'data: {"id":"ch1","model":"gpt-4o","choices":[{"index":0,"delta":{"role":"assistant","tool_calls":[{"index":0,"id":"c1","type":"function","function":{"name":"wuwa_terminal_reply","arguments":"{\\"thinking\\":\\"流式"}}]},"finish_reason":null}]}\n\n',
        'data: {"id":"ch1","model":"gpt-4o","choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"function":{"arguments":"思考\\",\\"content\\":\\"<sms>分片</sms>\\"}"}}]},"finish_reason":null}]}\n\n',
        'data: {"id":"ch1","model":"gpt-4o","choices":[{"index":0,"delta":{},"finish_reason":"tool_calls"}]}\n\n',
        'data: [DONE]\n\n',
      ];
      return new Response(new ReadableStream({
        start(ctrl) { for (const c of chunks) ctrl.enqueue(new TextEncoder().encode(c)); ctrl.close(); },
      }), { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
    }
    if (url.includes('/gemini-sse-truncated')) {
      const chunks = [
        'data: {"candidates":[{"content":{"role":"model","parts":[{"functionCall":{"name":"wuwa_terminal_reply","args":"{\\"thinking\\":\\"截断"}}]}}]}\n\n',
        'data: {"candidates":[{"content":{"role":"model","parts":[{"functionCall":{"name":"wuwa_terminal_reply","args":"思考\\",\\"content\\":\\"<sms>半截也可提取"}}]}}]}\n\n',
      ];
      return new Response(new ReadableStream({
        start(ctrl) { for (const c of chunks) ctrl.enqueue(new TextEncoder().encode(c)); ctrl.close(); },
      }), { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
    }
    if (url.includes('/gemini-sse-thought')) {
      const chunks = [
        'data: {"candidates":[{"content":{"role":"model","parts":[{"thought":true,"text":"内部思考"},{"text":"保留文本"},{"functionCall":{"name":"wuwa_terminal_reply","args":{"thinking":"T","content":"<sms>G流</sms>"}}}]},"finishReason":"STOP"}]}\n\n',
      ];
      return new Response(new ReadableStream({
        start(ctrl) { for (const c of chunks) ctrl.enqueue(new TextEncoder().encode(c)); ctrl.close(); },
      }), { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
    }
    if (url.includes('/anthropic-sse')) {
      const chunks = [
        'event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}\n\n',
        'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"前导文本"}}\n\n',
        'event: content_block_stop\ndata: {"type":"content_block_stop","index":0}\n\n',
        'event: content_block_start\ndata: {"type":"content_block_start","index":1,"content_block":{"type":"tool_use","id":"tu_1","name":"wuwa_terminal_reply","input":{}}}\n\n',
        'event: content_block_delta\ndata: {"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":"{\\"thinking\\":\\"A思考\\","}}\n\n',
        'event: content_block_delta\ndata: {"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":"\\"content\\":\\"<sms>A流</sms>\\"}"}}\n\n',
        'event: content_block_stop\ndata: {"type":"content_block_stop","index":1}\n\n',
        'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"tool_use"}}\n\n',
        'event: message_stop\ndata: {"type":"message_stop"}\n\n',
      ];
      return new Response(new ReadableStream({
        start(ctrl) { for (const c of chunks) ctrl.enqueue(new TextEncoder().encode(c)); ctrl.close(); },
      }), { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
    }
    if (url.includes('/context-only-openai')) {
      return new Response(JSON.stringify({
        choices: [{
          index: 0,
          message: { role: 'assistant', content: null, tool_calls: [{ id: 'c_ctx', type: 'function', function: { name: 'context', arguments: '{"query":"sync"}' } }] },
          finish_reason: 'tool_calls',
        }],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (url.includes('/context-only-gemini')) {
      return new Response(JSON.stringify({
        candidates: [{ content: { role: 'model', parts: [{ functionCall: { name: 'context', args: { query: 'sync' } } }] }, finishReason: 'STOP' }],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (url.includes('/context-only-anthropic')) {
      return new Response(JSON.stringify({
        type: 'message',
        content: [{ type: 'tool_use', id: 'tu_ctx', name: 'context', input: { query: 'sync' } }],
        stop_reason: 'tool_use',
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    // External MVU / main chat passthrough check
    return new Response(JSON.stringify({ ok: true, sawTools: Boolean(reqBody.tools) }), {
      status: 200, headers: { 'Content-Type': 'application/json' },
    });
  };
  const strictOrigFetch = async function (url, init) {
    assert.equal(this, hostObj);
    return origHostFetch(url, init);
  };
  hostObj.fetch = strictOrigFetch;

  const dispose = bridge.installToolCallFetchBridge({
    getHostWin: () => hostObj,
    getMarkers: shield.getInFlightMarkers,
    matchEntry: shield.findMatchingInFlightEntry,
    getFallbackModel: () => 'gpt-4o',
  });

  try {
    // 1. Custom API bypassing SETTINGS_READY with REAL fxThinkingMessages() containing 'wuwa_terminal_reply' + bare fetch() call
    resetEnv({ jb_enhance: true, jb_enhance_options: { tool_call: true, random_perturb: false, keyword_replace: false } });
    const customNonGem = shield.shieldGenerateConfig({
      ordered_prompts: [
        { role: 'system', content: '自定义API终端任务上下文，用于验证fetch直连注入。' },
        ...aiGen.fxThinkingMessages({ enhanceThinking: true }),
      ],
      user_input: '发送回复',
    });
    const bareFetch = hostObj.fetch;
    const r1 = await (await bareFetch('https://api.example.com/openai-nonstream', {
      method: 'POST',
      body: JSON.stringify({
        model: 'deepseek-chat',
        messages: [
          ...customNonGem.config.ordered_prompts,
          { role: 'user', content: customNonGem.config.user_input },
        ],
      }),
    })).json();
    customNonGem.release();
    assert.equal(fetchCalls.at(-1).body.tools[0].function.name, 'wuwa_terminal_reply');
    assert.equal(fetchCalls.at(-1).body.tool_choice, 'required');
    assert.equal(r1.choices[0].message.content, '<konatan_planning~>\n规划1\n</konatan_planning~>\n<sms>你好</sms>');
    assert.equal('tool_calls' in r1.choices[0].message, false);
    assert.equal(r1.choices[0].finish_reason, 'stop');

    // 2. Gemini non-stream + Anthropic non-stream + Plaintext degradation + context-only pseudo-tool stripping
    const r2 = await (await hostObj.fetch('https://api.example.com/gemini-nonstream', {
      method: 'POST',
      body: JSON.stringify({ model: 'gemini-2.5-pro', tools: [bridge.buildTerminalReplyTool()], messages: [] }),
    })).json();
    assert.equal(r2.candidates[0].content.parts[0].text, '<konatan_planning~>\nG思考\n</konatan_planning~>\n<sms>G回复</sms>');
    assert.equal(r2.candidates[0].finishReason, 'STOP');

    const r3 = await (await hostObj.fetch('https://api.example.com/anthropic-nonstream', {
      method: 'POST',
      body: JSON.stringify({ model: 'claude-sonnet-4', tools: [bridge.buildTerminalReplyTool()], messages: [] }),
    })).json();
    assert.equal(r3.content[0].text, '<konatan_planning~>\nC思考\n</konatan_planning~>\n<sms>C回复</sms>');
    assert.equal(r3.stop_reason, 'end_turn');

    const r4 = await (await hostObj.fetch('https://api.example.com/plaintext-fallback', {
      method: 'POST',
      body: JSON.stringify({ model: 'gpt-4o', tools: [bridge.buildTerminalReplyTool()], messages: [] }),
    })).json();
    assert.equal(r4.choices[0].message.content, '<sms>纯文本降级</sms>');

    const cOpenAi = await (await hostObj.fetch('https://api.example.com/context-only-openai', {
      method: 'POST', body: JSON.stringify({ model: 'pg-gemini', tools: [bridge.buildTerminalReplyTool()], messages: [] }),
    })).json();
    assert.equal('tool_calls' in cOpenAi.choices[0].message, false);
    assert.equal(cOpenAi.choices[0].finish_reason, 'stop');
    assert.equal(cOpenAi.choices[0].message.content, '');

    const cGem = await (await hostObj.fetch('https://api.example.com/context-only-gemini', {
      method: 'POST', body: JSON.stringify({ model: 'pg-gemini', tools: [bridge.buildTerminalReplyTool()], messages: [] }),
    })).json();
    assert.equal(cGem.candidates[0].content.parts[0].text, '');
    assert.equal(cGem.candidates[0].finishReason, 'STOP');

    const cAnth = await (await hostObj.fetch('https://api.example.com/context-only-anthropic', {
      method: 'POST', body: JSON.stringify({ model: 'claude', tools: [bridge.buildTerminalReplyTool()], messages: [] }),
    })).json();
    assert.equal(cAnth.content.length, 0);
    assert.equal(cAnth.stop_reason, 'end_turn');

    // 3. OpenAI SSE fragmented tool_calls (2 standard frames: content + stop)
    const sse1 = await (await hostObj.fetch('https://api.example.com/openai-sse', {
      method: 'POST',
      body: JSON.stringify({ model: 'gpt-4o', tools: [bridge.buildTerminalReplyTool()], messages: [] }),
    })).text();
    assert.match(sse1, /"finish_reason":null/);
    assert.match(sse1, /"finish_reason":"stop"/);
    assert.doesNotMatch(sse1, /"tool_calls"/);
    assert.ok(sse1.includes('<konatan_planning~>\\n流式思考\\n</konatan_planning~>\\n<sms>分片</sms>'));

    // 4. Gemini SSE fragmented string args + truncated tolerance (NO OpenAI [DONE]) + thought filtering
    const sse2 = await (await hostObj.fetch('https://api.example.com/gemini-sse-truncated', {
      method: 'POST',
      body: JSON.stringify({ model: 'gemini-2.5-pro', tools: [bridge.buildTerminalReplyTool()], messages: [] }),
    })).text();
    assert.ok(sse2.includes('<konatan_planning~>\\n截断思考\\n</konatan_planning~>\\n<sms>半截也可提取'));
    assert.doesNotMatch(sse2, /\[DONE\]/);

    const sseGemThought = await (await hostObj.fetch('https://api.example.com/gemini-sse-thought', {
      method: 'POST',
      body: JSON.stringify({ model: 'gemini-2.5-pro', tools: [bridge.buildTerminalReplyTool()], messages: [] }),
    })).text();
    assert.doesNotMatch(sseGemThought, /内部思考/);
    assert.ok(sseGemThought.includes('保留文本'));
    assert.equal(sseGemThought.match(/"finishReason":"STOP"/g)?.length, 1);

    // 5. Anthropic SSE with preceding text block + tool_use input_json_delta fragments + no orphan event headers
    const sseAnth = await (await hostObj.fetch('https://api.example.com/anthropic-sse', {
      method: 'POST',
      body: JSON.stringify({ model: 'claude-sonnet-4', tools: [bridge.buildTerminalReplyTool()], messages: [] }),
    })).text();
    assert.ok(sseAnth.includes('前导文本'));
    assert.ok(sseAnth.includes('<konatan_planning~>\\nA思考\\n</konatan_planning~>\\n<sms>A流</sms>'));
    assert.doesNotMatch(sseAnth, /input_json_delta|tool_use/);
    assert.match(sseAnth, /"stop_reason":"end_turn"/);
    assert.doesNotMatch(sseAnth, /event:\s*content_block_\w+\n(?:event:|data:\s*\{[^}]*"index":1[^}]*"type":"tool_use")/);

    // 6. Short trimmed userInputExact + chat_completion_source model fallback
    const prevSt = globalThis.SillyTavern;
    globalThis.SillyTavern = {
      getContext: () => ({
        name1: '漂泊者',
        chatCompletionSettings: { chat_completion_source: 'makersuite', custom_model_id: 'gpt-4o', makersuite_model: 'gemini-2.5-pro' },
      }),
    };
    resetEnv({ jb_enhance: true, jb_enhance_options: { tool_call: true, random_perturb: false, keyword_replace: false } });
    const shortNewline = shield.shieldGenerateConfig({ user_input: '\n\n戳一下\n' });
    const readyShort = { messages: [{ role: 'user', content: '戳一下' }], chat_completion_source: 'makersuite' };
    shield.handleTerminalShieldSettingsReady(readyShort);
    assert.deepEqual(readyShort.tools.map((t) => t.function.name), ['context', 'wuwa_terminal_reply']);
    shortNewline.release();
    globalThis.SillyTavern = prevSt;

    // 7. tool_call=false strips external tools even in fetch; concurrent MVU request 100% untouched
    resetEnv({ jb_enhance: false });
    const termOff = shield.shieldGenerateConfig({
      ordered_prompts: [{ role: 'system', content: '终端关闭破限防撞车测试上下文字符串。' }],
    });
    await hostObj.fetch('https://api.example.com/v1/chat/completions', {
      method: 'POST',
      body: JSON.stringify({
        model: 'gpt-4o',
        messages: [{ role: 'system', content: termOff.config.ordered_prompts[0].content }],
        tools: [{ type: 'function', function: { name: 'soliumbra_reply' } }],
        tool_choice: 'required',
      }),
    });
    assert.equal('tools' in fetchCalls.at(-1).body, false);
    assert.equal('tool_choice' in fetchCalls.at(-1).body, false);

    const mvuResp = await (await hostObj.fetch('https://api.example.com/v1/chat/completions', {
      method: 'POST',
      body: JSON.stringify({
        model: 'gpt-4o',
        messages: [{ role: 'system', content: '主聊天或MVU独立请求内容' }],
        tools: [{ type: 'function', function: { name: 'mvu_VariableUpdate' } }],
      }),
    })).json();
    assert.equal(mvuResp.sawTools, true);
    assert.equal(fetchCalls.at(-1).body.tools[0].function.name, 'mvu_VariableUpdate');
    termOff.release();
  } finally {
    dispose();
    assert.equal(hostObj.fetch, strictOrigFetch);
  }
});
