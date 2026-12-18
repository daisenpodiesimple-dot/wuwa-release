import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TERMINAL_CORE_DIR = path.resolve(__dirname, '../packages/terminal/core');

const env = { global: {}, chat: {} };
globalThis.SillyTavern = { getContext: () => ({ name1: '漂泊者', chatCompletionSettings: { custom_model_id: 'gpt-4o' } }) };
globalThis.getVariables = (o) => (o?.type === 'global' ? env.global : env.chat);
globalThis.insertOrAssignVariables = async (v, o) => Object.assign(o?.type === 'global' ? env.global : env.chat, v);
globalThis.getLastMessageId = () => -1;
globalThis.toastr = { info() {}, success() {}, warning() {}, error() {} };

const storage = await import('../packages/terminal/core/storage-config.js');
const shieldCfg = await import('../packages/terminal/core/prompt-shield-config.js');
const shield = await import('../packages/terminal/core/prompt-shield.js');
const aiClient = await import('../packages/terminal/core/services/ai-client.js');
const aiGen = await import('../packages/terminal/core/ai-generate.js');
const prompts = await import('../packages/terminal/data/konata-prompts-data.js');
const { fxExecuteSummaryChunk } = await import('../packages/terminal/core/summary-engine.js');
const { buildAutoBgmPromptPayloadHelper } = await import('../packages/terminal/core/radio-auto-bgm-helpers.js');
const { RADIO_AUTO_BGM_SYSTEM_PROMPT } = await import('../packages/terminal/data/radio-auto-bgm-prompt.js');
const bridge = await import('../packages/terminal/core/tool-call-bridge.js');

function resetEnv(overrides = {}) {
  env.chat = { feixun_logs: {}, fx_summaries: {} };
  const base = storage.createDefaultGlobalConfig();
  const manualDefaults = 'auto_adapt_model' in overrides ? {} : {
    auto_adapt_model: false,
    fx_custom_api: { ...base.fx_custom_api, thinking_mode_auto: false, thinking_mode: 'gemini' },
  };
  env.global = {
    fx_global_config: {
      ...base,
      ...manualDefaults,
      ...overrides,
    },
  };
  shield.clearInFlightMarkers();
}

beforeEach(() => {
  shieldCfg.setMeowssiahToolModeEnabled(true);
  resetEnv();
});
after(() => {
  shieldCfg.setMeowssiahToolModeEnabled(shieldCfg.DEFAULT_MEOWSSIAH_ENABLED);
});

test('stripThinkTags: HTML comment-wrapped </think> never wipes preceding prose', () => {
  assert.equal(aiClient.stripThinkTags('<sms>你好呀</sms><!--</think>-->'), '<sms>你好呀</sms>');
  assert.equal(aiClient.stripThinkTags('前文正文<!-- </think> -->后文正文'), '前文正文后文正文');
  assert.equal(aiClient.stripThinkTags('<!--<think>-->思考<!--</think>--><sms>保留</sms>'), '思考<sms>保留</sms>');
  assert.equal(aiClient.stripThinkTags('杂音</think><sms>保留</sms>'), '<sms>保留</sms>');
});

test('external preset tool collision stripping works when jb_enhance=false or tool_call=false, zero leak to main/MVU', () => {
  for (const cfgOverride of [
    { jb_enhance: false, jb_enhance_options: { tool_call: true, tool_call_output: true, random_perturb: true, keyword_replace: true } },
    { jb_enhance: true, jb_enhance_options: { tool_call: false, tool_call_output: false, random_perturb: true, keyword_replace: true } },
    { jb_enhance: true, jb_enhance_options: { tool_call: false, tool_call_output: false, random_perturb: false, keyword_replace: false } },
  ]) {
    resetEnv(cfgOverride);
    const { config: sent, release } = shield.shieldGenerateConfig({
      ordered_prompts: [
        { role: 'system', content: '这是终端专属任务上下文，用于追踪在飞请求。' },
        shield.markContextPrompt({ role: 'system', content: '附带角色档案资料。' }),
      ],
      user_input: '请发送短信。',
    });
    assert.equal(shield.getInFlightMarkers().size, 1);
    // _wuwaContext metadata must never leak even when tool_call=false
    assert.equal('_wuwaContext' in sent.ordered_prompts[1], false);

    const terminalSettings = {
      model: 'gemini-2.5-pro',
      messages: [
        { role: 'system', content: sent.ordered_prompts[0].content },
        { role: 'system', content: sent.ordered_prompts[1].content },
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

test('context-only mode (tool_call=true, tool_call_output=false): multi-segment carry, media preservation, prefill & summary order', async () => {
  resetEnv({
    jb_enhance: true,
    jb_enhance_options: { tool_call: true, tool_call_output: false, random_perturb: false, keyword_replace: false },
    fx_custom_api: { enabled: false, thinking_mode: 'gemini', thinking_mode_auto: false },
  });

  // 1. Multi-segment Langchao-style context carrying + media preservation
  const { config: sent, release } = shield.shieldGenerateConfig({
    ordered_prompts: [
      { role: 'system', content: prompts.KONATA_IDENTITY_PROMPT },
      { role: 'assistant', content: prompts.KONATA_ACCEPT_PROMPT },
      'world_info_before',
      'persona_description',
      shield.markContextPrompt({ role: 'system', content: '【秧秧角色档案】性格温柔可靠。' }),
      'chat_history',
      { role: 'system', content: '【飞讯格式锁定 - 绝对优先】正文仅允许 <sms> 标签，禁止输出多余解释。' },
      'user_input',
      { role: 'user', content: prompts.KONATA_B1_USER_PROMPT },
      { role: 'assistant', content: prompts.KONATA_B1_ASSISTANT_PROMPT },
      { role: 'assistant', content: prompts.KONATA_PLANNING_PREFILL },
    ],
    user_input: '请以秧秧口吻回复晚安。',
  });

  // _wuwaContext stripped, and two discontinuous context segments wrapped with WUWA_CTX_BEGIN..END
  assert.equal(sent.ordered_prompts.some((p) => p && typeof p === 'object' && '_wuwaContext' in p), false);
  const beginCount = sent.ordered_prompts.filter((p) => p?.content === bridge.WUWA_CTX_BEGIN).length;
  const endCount = sent.ordered_prompts.filter((p) => p?.content === bridge.WUWA_CTX_END).length;
  assert.equal(beginCount, 2);
  assert.equal(endCount, 2);

  // Simulate SillyTavern expanding built-in slots into messages (including an image part inside user_input!)
  const expanded = [];
  for (const item of sent.ordered_prompts) {
    if (item === 'world_info_before') {
      expanded.push({ role: 'system', content: '世界书：今州城位于瑝珑西南。' });
    } else if (item === 'persona_description') {
      expanded.push({ role: 'system', content: '玩家人设：漂泊者。' });
    } else if (item === 'chat_history') {
      expanded.push({ role: 'assistant', content: '历史楼层：微风吹过今州城门。' });
    } else if (item === 'user_input') {
      expanded.push({
        role: 'user',
        content: [
          { type: 'text', text: sent.user_input },
          { type: 'image_url', image_url: { url: 'https://example.com/scene.webp' } },
        ],
      });
    } else {
      expanded.push(item);
    }
  }

  const req = {
    model: 'gemini-2.5-pro',
    chat_completion_source: 'makersuite',
    toolConfig: { legacy: true },
    functions: [{ name: 'legacy_fn' }],
    function_call: 'auto',
    messages: expanded,
  };
  shield.handleTerminalShieldSettingsReady(req);
  release();

  // Single context tool with optional acknowledged field (no required), tool_choice='auto', no toolConfig/functions
  assert.deepEqual(req.tools.map((t) => t.function.name), ['context']);
  assert.equal(req.tools[0].function.parameters.properties.acknowledged.type, 'boolean');
  assert.equal('required' in req.tools[0].function.parameters, false);
  assert.equal(req.tool_choice, 'auto');
  assert.equal('toolConfig' in req, false);
  assert.equal('functions' in req, false);
  assert.equal('function_call' in req, false);

  // Context tool description contains all moved segments (worldbook, persona, Pro, history, user_input)
  const ctxDesc = req.tools[0].function.description;
  assert.match(ctxDesc, /今州城位于瑝珑西南/);
  assert.match(ctxDesc, /玩家人设：漂泊者/);
  assert.match(ctxDesc, /秧秧角色档案/);
  assert.match(ctxDesc, /微风吹过今州城门/);
  assert.match(ctxDesc, /请以秧秧口吻回复晚安/);
  assert.doesNotMatch(ctxDesc, /WUWA_CTX_BEGIN|WUWA_CTX_END/);
  assert.doesNotMatch(ctxDesc, /飞讯格式锁定/);

  // Outer messages preserve header Konata, middle format lock, media part as user, B1 declaration, and prefill
  const outerStr = JSON.stringify(req.messages);
  assert.doesNotMatch(outerStr, /EFFORT LEVEL: 0\./);
  assert.doesNotMatch(outerStr, /WUWA_CTX_BEGIN|WUWA_CTX_END/);
  assert.equal(req.messages.some((m) => m.role === 'tool'), false);
  assert.equal(req.messages[0].content, prompts.KONATA_IDENTITY_PROMPT);
  assert.equal(req.messages[1].content, prompts.KONATA_ACCEPT_PROMPT);
  assert.ok(req.messages.some((m) => m.role === 'system' && String(m.content).includes('飞讯格式锁定')));
  assert.ok(req.messages.some((m) => m.role === 'user' && Array.isArray(m.content) && m.content.some((p) => p.image_url?.url === 'https://example.com/scene.webp')));
  assert.ok(req.messages.some((m) => m.role === 'user' && String(m.content).includes(prompts.KONATA_B1_USER_PROMPT) && String(m.content).includes('无需调用 `context` 工具')));
  assert.ok(req.messages.some((m) => m.role === 'assistant' && m.content === prompts.KONATA_B1_ASSISTANT_PROMPT));
  assert.equal(req.messages.at(-1).role, 'assistant');
  assert.equal(req.messages.at(-1).content, prompts.KONATA_PLANNING_PREFILL);

  // 2. fxThinkingMessages keeps prefill when only tool_call=true (tool_call_output=false)
  const thinkMsgs = aiGen.fxThinkingMessages({ enhanceThinking: true });
  assert.equal(thinkMsgs.at(-1).role, 'assistant');
  assert.equal(thinkMsgs.at(-1).content, prompts.KONATA_PLANNING_PREFILL);

  // 3. summary-engine unified order: front -> wrapped chat log -> FEIXUN_SUMMARY_THINK_RULES -> B1 -> KONATA_SUMMARY_PREFILL
  const chunk = [{ globalMsgId: 'm1', msgId: 'No.001', senderName: '漂泊者', content: '明天出发去乘霄山', gameTime: '今天', isUser: true }];
  env.chat.feixun_logs.秧秧 = chunk;
  let capturedSummaryCfg = null;
  globalThis.generateRaw = async (cfg) => {
    capturedSummaryCfg = cfg;
    return '已确认要求\n</konatan_planning~>\n<content>漂泊者约定明天出发去乘霄山。</content>';
  };
  const sumRes = await fxExecuteSummaryChunk('秧秧', chunk, () => false);
  assert.equal(sumRes.ok, true);
  const ord = capturedSummaryCfg.ordered_prompts;
  const idxBegin = ord.findIndex((m) => m?.content === bridge.WUWA_CTX_BEGIN);
  const idxChat = ord.findIndex((m) => m?.role === 'user' && String(m.content).includes('明天出发去乘霄山'));
  const idxEnd = ord.findIndex((m) => m?.content === bridge.WUWA_CTX_END);
  const idxB1User = ord.findIndex((m) => m?.content === prompts.KONATA_B1_USER_PROMPT);
  const idxPrefill = ord.findIndex((m) => m?.content === prompts.KONATA_SUMMARY_PREFILL);
  assert.ok(idxBegin >= 0 && idxBegin < idxChat && idxChat < idxEnd);
  assert.ok(idxEnd < idxB1User && idxB1User < idxPrefill);
  assert.equal(ord.at(-1).role, 'assistant');
  assert.equal(ord.at(-1).content, prompts.KONATA_SUMMARY_PREFILL);
});

test('tool_call_output=true: dual tools, propertyOrdering, skips prefill & full 6-branch channel policy matrix', async () => {
  resetEnv({
    jb_enhance: true,
    jb_enhance_options: { tool_call: true, tool_call_output: true, random_perturb: false, keyword_replace: false },
    fx_custom_api: { enabled: false, thinking_mode: 'gemini', thinking_mode_auto: false },
  });

  // 1. Pipelines skip prefill when tool_call_output=true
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

  // 2. Dual tools [wuwa_terminal_reply, context] + propertyOrdering + 6-branch channel policy matrix
  const prevSt = globalThis.SillyTavern;
  globalThis.SillyTavern = { getContext: () => ({ name1: '漂泊者', chatCompletionSettings: {} }) };
  const { config: sent, release } = shield.shieldGenerateConfig({
    ordered_prompts: [
      { role: 'system', content: '外层业务规则与格式说明，长度足够生成锚点。' },
      shield.markContextPrompt({ role: 'system', content: '内部世界书与设定资料。' }),
      'user_input',
      { role: 'assistant', content: prompts.KONATA_PLANNING_PREFILL },
    ],
    user_input: '请生成短信回复。',
  });
  const makeBaseReq = (extra = {}) => ({
    ...extra,
    messages: sent.ordered_prompts.map((p) => (p === 'user_input' ? { role: 'user', content: sent.user_input } : { ...p })),
  });

  try {
    // Branch 1: PG reverse proxy -> auto, no toolConfig, pure Meowssiah pipeline (EFFORT LEVEL 0, deletes reasoning_effort)
    const pgReq = makeBaseReq({ model: 'pg-gemini-2.5', chat_completion_source: 'custom', reasoning_effort: 'high' });
    shield.handleTerminalShieldSettingsReady(pgReq);
    assert.deepEqual(pgReq.tools.map((t) => t.function.name), ['wuwa_terminal_reply', 'context']);
    assert.deepEqual(pgReq.tools[0].function.parameters.propertyOrdering, ['thinking', 'content']);
    assert.equal(pgReq.tools[1].function.parameters.properties.query.type, 'string');
    assert.equal('reasoning_effort' in pgReq, false);
    assert.equal(pgReq.tool_choice, 'auto');
    assert.equal('toolConfig' in pgReq, false);
    assert.equal(pgReq.messages[0].content, bridge.MEOWSSIAH_EFFORT_SYSTEM);
    assert.equal(pgReq.messages.some((m) => m.role === 'assistant' && m.thoughtSignature === bridge.MEOWSSIAH_THOUGHT_SIG), true);
    assert.equal(pgReq.messages.some((m) => m.role === 'tool' && m.name === 'context' && m.content.includes('内部世界书与设定资料')), true);
    assert.equal(pgReq.messages.at(-1).role, 'tool');
    assert.match(pgReq.messages.at(-1).content, /wuwa_terminal_reply/);

    // Branch 2a & 2b: makersuite & vertexai -> function object + toolConfig.ANY
    for (const src of ['makersuite', 'vertexai']) {
      const nativeReq = makeBaseReq({ model: 'gemini-2.5-pro', chat_completion_source: src });
      shield.handleTerminalShieldSettingsReady(nativeReq);
      assert.deepEqual(nativeReq.tools.map((t) => t.function.name), ['wuwa_terminal_reply', 'context']);
      assert.deepEqual(nativeReq.tool_choice, { type: 'function', function: { name: 'wuwa_terminal_reply' } });
      assert.deepEqual(nativeReq.toolConfig, {
        functionCallingConfig: { mode: 'ANY', allowedFunctionNames: ['wuwa_terminal_reply'] },
      });
    }

    // Branch 3: claude -> auto, no toolConfig
    const claudeReq = makeBaseReq({ model: 'claude-sonnet-4-20250514', chat_completion_source: 'claude', toolConfig: { old: 1 } });
    shield.handleTerminalShieldSettingsReady(claudeReq);
    assert.equal(claudeReq.tool_choice, 'auto');
    assert.equal('toolConfig' in claudeReq, false);

    // Branch 4: known reverse-proxy Gemini -> required + toolConfig.ANY
    const proxyGemReq = makeBaseReq({ model: 'gemini-3.0-pro-preview', chat_completion_source: 'custom' });
    shield.handleTerminalShieldSettingsReady(proxyGemReq);
    assert.equal(proxyGemReq.tool_choice, 'required');
    assert.deepEqual(proxyGemReq.toolConfig, {
      functionCallingConfig: { mode: 'ANY', allowedFunctionNames: ['wuwa_terminal_reply'] },
    });

    // Branch 5: known reverse-proxy non-Gemini -> function object, no toolConfig
    for (const [source, model] of [['custom', 'deepseek-chat'], ['openai', 'gpt-4o']]) {
      const nonGemReq = makeBaseReq({ model, chat_completion_source: source, functions: [{ name: 'old' }], function_call: 'auto' });
      shield.handleTerminalShieldSettingsReady(nonGemReq);
      assert.deepEqual(nonGemReq.tool_choice, { type: 'function', function: { name: 'wuwa_terminal_reply' } });
      assert.equal('toolConfig' in nonGemReq, false);
      assert.equal('functions' in nonGemReq, false);
      assert.equal('function_call' in nonGemReq, false);
    }

    // Branch 6: unknown channel (source='') -> auto, no toolConfig
    const unknownReq = makeBaseReq({ model: 'some-unknown-model' });
    shield.handleTerminalShieldSettingsReady(unknownReq);
    assert.equal(unknownReq.tool_choice, 'auto');
    assert.equal('toolConfig' in unknownReq, false);
  } finally {
    release();
    globalThis.SillyTavern = prevSt;
  }
});

test('shield + context.description end-to-end: SETTINGS_READY & direct fetch custom API both shield moved context & unmask response', async () => {
  const longProse = '长段自然语言剧情背景描述，确保覆盖随机扰动字符门槛以便插入注释。'.repeat(6);

  // Path 1: SillyTavern SETTINGS_READY with expanded worldbook & history
  resetEnv({
    jb_enhance: true,
    jb_enhance_options: { tool_call: true, tool_call_output: false, random_perturb: true, keyword_replace: true },
  });
  const sent1 = shield.shieldGenerateConfig({
    ordered_prompts: [
      { role: 'system', content: '外层系统规则说明，长度足够用于识别终端请求。' },
      'world_info_before',
      'chat_history',
      'user_input',
    ],
    user_input: '请回复少女的消息。',
  });
  const readyData = {
    model: 'gemini-2.5-pro',
    chat_completion_source: 'makersuite',
    messages: sent1.config.ordered_prompts.map((p) => {
      if (p === 'world_info_before') return { role: 'system', content: `展开世界书：少女在洞穴里谈论sex。\n${longProse}` };
      if (p === 'chat_history') return { role: 'assistant', content: `展开历史记录：幼女和少女在聊天。\n${longProse}` };
      if (p === 'user_input') return { role: 'user', content: sent1.config.user_input };
      return { ...p };
    }),
  };
  shield.handleTerminalShieldSettingsReady(readyData);
  sent1.release();
  const desc1 = readyData.tools[0].function.description;
  assert.ok(desc1.includes('ㄕㄠˇ ㄋㄩˇ'));
  assert.ok(desc1.includes('洞\u200B穴'));
  assert.ok(desc1.includes('s\u200Be\u200Bx'));
  assert.match(desc1, /<!-- /);
  assert.doesNotMatch(desc1, /WUWA_CTX_BEGIN|WUWA_CTX_END/);
  assert.doesNotMatch(JSON.stringify(readyData.messages), /WUWA_CTX_BEGIN|WUWA_CTX_END/);

  // Path 2: Custom API bypassing SETTINGS_READY -> hits fetch bridge directly
  resetEnv({
    jb_enhance: true,
    jb_enhance_options: { tool_call: true, tool_call_output: true, random_perturb: true, keyword_replace: true },
    fx_custom_api: { enabled: true, apiurl: 'https://proxy.example.com/v1', model: 'deepseek-chat' },
  });
  const hostObj = { fetch: null };
  let capturedReqBody = null;
  hostObj.fetch = async (_url, init) => {
    capturedReqBody = JSON.parse(init.body);
    return new Response(JSON.stringify({
      choices: [{
        index: 0,
        message: {
          role: 'assistant',
          content: null,
          tool_calls: [{
            id: 'c_shield',
            type: 'function',
            function: {
              name: 'wuwa_terminal_reply',
              arguments: JSON.stringify({
                thinking: '思考ㄕㄠˇ ㄋㄩˇ的回信',
                content: '<!-- draft-scene note rev.888 (a1b2c3d4e5f6) --><sms>ㄕㄠˇ ㄋㄩˇ在洞\u200B穴里回复s\u200Be\u200Bx</sms>',
              }),
            },
          }],
        },
        finish_reason: 'tool_calls',
      }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };

  const dispose = bridge.installToolCallFetchBridge({
    getHostWin: () => hostObj,
    getMarkers: shield.getInFlightMarkers,
    matchEntry: shield.findMatchingInFlightEntry,
    shieldMessages: shield.applyShieldToOutgoingMessages,
    getFallbackChannelInfo: shield.resolveFallbackChannelInfo,
  });
  try {
    const sent2 = shield.shieldGenerateConfig({
      ordered_prompts: [
        { role: 'system', content: '外层自定义 API 系统提示词，长度足够匹配。' },
        'world_info_before',
        'chat_history',
        'user_input',
      ],
      user_input: '发一条关于少女的短信。',
    });
    const directMessages = sent2.config.ordered_prompts.map((p) => {
      if (p === 'world_info_before') return { role: 'system', content: `自定义API展开世界书：少女和sex在洞穴中。\n${longProse}` };
      if (p === 'chat_history') return { role: 'assistant', content: `自定义API历史：幼女走过街道。\n${longProse}` };
      if (p === 'user_input') return { role: 'user', content: sent2.config.user_input };
      return { ...p };
    });

    const respJson = await (await hostObj.fetch('https://proxy.example.com/v1/chat/completions', {
      method: 'POST',
      body: JSON.stringify({ model: 'deepseek-chat', messages: directMessages }),
    })).json();
    sent2.release();

    const ctxTool = capturedReqBody.tools.find((t) => t.function.name === 'context');
    const toolInitMsg = capturedReqBody.messages.find((m) => m.role === 'tool' && m.tool_call_id === 'call_wuwa_ctx_00');
    assert.ok(ctxTool);
    assert.ok(toolInitMsg);
    assert.equal(capturedReqBody.messages[0].content, bridge.MEOWSSIAH_EFFORT_SYSTEM);
    assert.equal('reasoning_effort' in capturedReqBody, false);
    assert.ok(toolInitMsg.content.includes('ㄕㄠˇ ㄋㄩˇ'));
    assert.ok(toolInitMsg.content.includes('洞\\u200b穴') || toolInitMsg.content.includes('洞\u200B穴'));
    assert.ok(toolInitMsg.content.includes('s\\u200be\\u200bx') || toolInitMsg.content.includes('s\u200Be\u200Bx'));
    assert.match(toolInitMsg.content, /<!-- /);
    assert.doesNotMatch(toolInitMsg.content, /WUWA_CTX_BEGIN|WUWA_CTX_END/);
    assert.doesNotMatch(JSON.stringify(capturedReqBody.messages), /WUWA_CTX_BEGIN|WUWA_CTX_END/);

    // Unwrapped response restored via unmaskShieldedOutput
    const unwrapped = respJson.choices[0].message.content;
    const restored = shield.unmaskShieldedOutput(unwrapped, sent2.flags);
    assert.equal(restored, '<konatan_planning~>\n思考少女的回信\n</konatan_planning~>\n<sms>少女在洞穴里回复sex</sms>');
  } finally {
    dispose();
  }
});

test('unwrap helpers: thinking tag deduplication & context miscall rescue', () => {
  // Prevent nested <konatan_planning~> when model includes tags inside thinking arg
  assert.equal(
    bridge.formatTerminalReplyArgs({
      thinking: '<KONATAN_PLANNING~>\n内层规划内容\n</konatan_planning~>',
      content: '<sms>正文</sms>',
    }),
    '<konatan_planning~>\n内层规划内容\n</konatan_planning~>\n<sms>正文</sms>'
  );
  assert.equal(
    bridge.formatTerminalReplyArgs({
      thinking: '<konatan_planning~></konatan_planning~>',
      content: '<sms>仅正文</sms>',
    }),
    '<sms>仅正文</sms>'
  );

  // Control-only context miscall returns empty string
  assert.equal(bridge.extractRescuedContextArgs({ acknowledged: true }), '');
  assert.equal(bridge.extractRescuedContextArgs('{"query":"sync","acknowledged":true}'), '');

  // Payload-bearing context miscall rescues thinking + content or alternative content keys
  assert.equal(
    bridge.extractRescuedContextArgs({ thinking: '<konatan_planning~>误调思考</konatan_planning~>', content: '<sms>误调正文</sms>' }),
    '<konatan_planning~>\n误调思考\n</konatan_planning~>\n<sms>误调正文</sms>'
  );
  assert.equal(bridge.extractRescuedContextArgs({ actual_content: '<sms>抢救1</sms>' }), '<sms>抢救1</sms>');
  assert.equal(bridge.extractRescuedContextArgs('{"reply":"<sms>抢救2</sms>"}'), '<sms>抢救2</sms>');
  assert.equal(bridge.extractRescuedContextArgs({ response: '<sms>抢救3</sms>' }), '<sms>抢救3</sms>');
});

test('fetch bridge: 400/422 downgrade retry, non-stream & SSE unwrap + context rescue (OpenAI/Gemini/Anthropic), teardown', async () => {
  const hostObj = { fetch: null };
  const fetchCalls = [];
  const retryAttempts = new Map();

  const origHostFetch = async (url, init) => {
    const reqBody = JSON.parse(init.body);
    fetchCalls.push({ url, init, body: reqBody });

    // 400 / 422 downgrade retry endpoints
    if (url.includes('/downgrade-400') || url.includes('/downgrade-422')) {
      const count = (retryAttempts.get(url) || 0) + 1;
      retryAttempts.set(url, count);
      if (count === 1) {
        const status = url.includes('422') ? 422 : 400;
        return new Response(JSON.stringify({ error: 'unsupported tool_choice' }), { status, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response(JSON.stringify({
        choices: [{
          index: 0,
          message: {
            role: 'assistant',
            content: null,
            tool_calls: [{ id: 'c_retry', type: 'function', function: { name: 'wuwa_terminal_reply', arguments: JSON.stringify({ thinking: '降级思考', content: '<sms>降级成功</sms>' }) } }],
          },
          finish_reason: 'tool_calls',
        }],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (url.includes('/auto-400-no-retry')) {
      return new Response(JSON.stringify({ error: 'bad request' }), { status: 400, headers: { 'Content-Type': 'application/json' } });
    }
    if (url.includes('/openai-nonstream')) {
      return new Response(JSON.stringify({
        choices: [{
          index: 0,
          message: {
            role: 'assistant',
            content: null,
            tool_calls: [{ id: 'c1', type: 'function', function: { name: 'wuwa_terminal_reply', arguments: JSON.stringify({ thinking: '<konatan_planning~>规划1</konatan_planning~>', content: '<sms>你好</sms>' }) } }],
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
    // Context miscall: control-only vs content-rescue (non-stream)
    if (url.includes('/context-only-openai')) {
      return new Response(JSON.stringify({
        choices: [{
          index: 0,
          message: { role: 'assistant', content: null, tool_calls: [{ id: 'c_ctx', type: 'function', function: { name: 'context', arguments: '{"acknowledged":true}' } }] },
          finish_reason: 'tool_calls',
        }],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (url.includes('/context-rescue-openai')) {
      return new Response(JSON.stringify({
        choices: [{
          index: 0,
          message: { role: 'assistant', content: null, tool_calls: [{ id: 'c_ctx_r', type: 'function', function: { name: 'context', arguments: JSON.stringify({ thinking: '误调思考', content: '<sms>OAI抢救</sms>' }) } }] },
          finish_reason: 'tool_calls',
        }],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (url.includes('/context-only-gemini')) {
      return new Response(JSON.stringify({
        candidates: [{ content: { role: 'model', parts: [{ functionCall: { name: 'context', args: { query: 'sync' } } }] }, finishReason: 'STOP' }],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (url.includes('/context-rescue-gemini')) {
      return new Response(JSON.stringify({
        candidates: [{ content: { role: 'model', parts: [{ functionCall: { name: 'context', args: { actual_content: '<sms>GEM抢救</sms>' } } }] }, finishReason: 'STOP' }],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (url.includes('/context-only-anthropic')) {
      return new Response(JSON.stringify({
        type: 'message',
        content: [{ type: 'tool_use', id: 'tu_ctx', name: 'context', input: { acknowledged: true } }],
        stop_reason: 'tool_use',
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (url.includes('/context-rescue-anthropic')) {
      return new Response(JSON.stringify({
        type: 'message',
        content: [{ type: 'tool_use', id: 'tu_ctx_r', name: 'context', input: { text: '<sms>ANTH抢救</sms>' } }],
        stop_reason: 'tool_use',
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    // SSE endpoints
    const makeSse = (chunks) => new Response(new ReadableStream({
      start(ctrl) { for (const c of chunks) ctrl.enqueue(new TextEncoder().encode(c)); ctrl.close(); },
    }), { status: 200, headers: { 'Content-Type': 'text/event-stream' } });

    if (url.includes('/openai-sse-rescue')) {
      return makeSse([
        'data: {"id":"ch_r","model":"gpt-4o","choices":[{"index":0,"delta":{"role":"assistant","tool_calls":[{"index":0,"id":"cr","type":"function","function":{"name":"context","arguments":"{\\"content\\":\\"<sms>SSE"}}]},"finish_reason":null}]}\n\n',
        'data: {"id":"ch_r","model":"gpt-4o","choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"function":{"arguments":"OAI抢救</sms>\\"}"}}]},"finish_reason":null}]}\n\n',
        'data: {"id":"ch_r","model":"gpt-4o","choices":[{"index":0,"delta":{},"finish_reason":"tool_calls"}]}\n\n',
        'data: [DONE]\n\n',
      ]);
    }
    if (url.includes('/openai-sse')) {
      return makeSse([
        'data: {"id":"ch1","model":"gpt-4o","choices":[{"index":0,"delta":{"role":"assistant","tool_calls":[{"index":0,"id":"c1","type":"function","function":{"name":"wuwa_terminal_reply","arguments":"{\\"thinking\\":\\"流式"}}]},"finish_reason":null}]}\n\n',
        'data: {"id":"ch1","model":"gpt-4o","choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"function":{"arguments":"思考\\",\\"content\\":\\"<sms>分片</sms>\\"}"}}]},"finish_reason":null}]}\n\n',
        'data: {"id":"ch1","model":"gpt-4o","choices":[{"index":0,"delta":{},"finish_reason":"tool_calls"}]}\n\n',
        'data: [DONE]\n\n',
      ]);
    }
    if (url.includes('/gemini-sse-truncated')) {
      return makeSse([
        'data: {"candidates":[{"content":{"role":"model","parts":[{"functionCall":{"name":"wuwa_terminal_reply","args":"{\\"thinking\\":\\"截断"}}]}}]}\n\n',
        'data: {"candidates":[{"content":{"role":"model","parts":[{"functionCall":{"name":"wuwa_terminal_reply","args":"思考\\",\\"content\\":\\"<sms>半截也可提取"}}]}}]}\n\n',
      ]);
    }
    if (url.includes('/gemini-sse-thought')) {
      return makeSse([
        'data: {"candidates":[{"content":{"role":"model","parts":[{"thought":true,"text":"内部思考"},{"text":"保留文本"},{"functionCall":{"name":"wuwa_terminal_reply","args":{"thinking":"T","content":"<sms>G流</sms>"}}}]},"finishReason":"STOP"}]}\n\n',
      ]);
    }
    if (url.includes('/gemini-sse-rescue')) {
      return makeSse([
        'data: {"candidates":[{"content":{"role":"model","parts":[{"functionCall":{"name":"context","args":{"reply":"<sms>SSEGEM抢救</sms>"}}}]},"finishReason":"STOP"}]}\n\n',
      ]);
    }
    if (url.includes('/anthropic-sse-rescue')) {
      return makeSse([
        'event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"tool_use","id":"tu_r","name":"context","input":{}}}\n\n',
        'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":"{\\"response\\":\\"<sms>SSEANTH抢救</sms>\\"}"}}\n\n',
        'event: content_block_stop\ndata: {"type":"content_block_stop","index":0}\n\n',
        'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"tool_use"}}\n\n',
        'event: message_stop\ndata: {"type":"message_stop"}\n\n',
      ]);
    }
    if (url.includes('/anthropic-sse')) {
      return makeSse([
        'event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}\n\n',
        'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"前导文本"}}\n\n',
        'event: content_block_stop\ndata: {"type":"content_block_stop","index":0}\n\n',
        'event: content_block_start\ndata: {"type":"content_block_start","index":1,"content_block":{"type":"tool_use","id":"tu_1","name":"wuwa_terminal_reply","input":{}}}\n\n',
        'event: content_block_delta\ndata: {"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":"{\\"thinking\\":\\"A思考\\","}}\n\n',
        'event: content_block_delta\ndata: {"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":"\\"content\\":\\"<sms>A流</sms>\\"}"}}\n\n',
        'event: content_block_stop\ndata: {"type":"content_block_stop","index":1}\n\n',
        'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"tool_use"}}\n\n',
        'event: message_stop\ndata: {"type":"message_stop"}\n\n',
      ]);
    }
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
    shieldMessages: shield.applyShieldToOutgoingMessages,
    getFallbackChannelInfo: shield.resolveFallbackChannelInfo,
  });

  try {
    // 1. Custom API direct fetch injection (tool_call_output=true, non-Gemini -> function object) + bare fetch call
    resetEnv({
      jb_enhance: true,
      jb_enhance_options: { tool_call: true, tool_call_output: true, random_perturb: false, keyword_replace: false },
      fx_custom_api: { enabled: true, apiurl: 'https://api.example.com/v1', model: 'deepseek-chat' },
    });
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
    assert.deepEqual(fetchCalls.at(-1).body.tools.map((t) => t.function.name), ['wuwa_terminal_reply', 'context']);
    assert.deepEqual(fetchCalls.at(-1).body.tool_choice, { type: 'function', function: { name: 'wuwa_terminal_reply' } });
    assert.equal(r1.choices[0].message.content, '<konatan_planning~>\n规划1\n</konatan_planning~>\n<sms>你好</sms>');
    assert.equal('tool_calls' in r1.choices[0].message, false);
    assert.equal(r1.choices[0].finish_reason, 'stop');

    // 2. 400 & 422 automatic downgrade retry (removes toolConfig, sets tool_choice='auto', then unwraps 200)
    for (const ep of ['https://api.example.com/downgrade-400', 'https://api.example.com/downgrade-422']) {
      const beforeLen = fetchCalls.length;
      const dRes = await (await hostObj.fetch(ep, {
        method: 'POST',
        body: JSON.stringify({
          model: 'gemini-3.0-pro',
          tools: [bridge.buildTerminalReplyTool(), bridge.buildContextTool('资料')],
          tool_choice: 'required',
          toolConfig: { functionCallingConfig: { mode: 'ANY', allowedFunctionNames: ['wuwa_terminal_reply'] } },
          messages: [],
        }),
      })).json();
      assert.equal(fetchCalls.length - beforeLen, 2);
      assert.equal(fetchCalls.at(-1).body.tool_choice, 'auto');
      assert.equal('toolConfig' in fetchCalls.at(-1).body, false);
      assert.equal(dRes.choices[0].message.content, '<konatan_planning~>\n降级思考\n</konatan_planning~>\n<sms>降级成功</sms>');
    }
    // Already tool_choice='auto' with no toolConfig must NOT retry on 400
    const beforeAutoLen = fetchCalls.length;
    const auto400 = await hostObj.fetch('https://api.example.com/auto-400-no-retry', {
      method: 'POST',
      body: JSON.stringify({ model: 'gpt-4o', tools: [bridge.buildContextTool('资料')], tool_choice: 'auto', messages: [] }),
    });
    assert.equal(auto400.status, 400);
    assert.equal(fetchCalls.length - beforeAutoLen, 1);

    // 3. Non-stream unwrapping (Gemini / Anthropic / plaintext fallback) + context miscall (control-only & rescue)
    const r2 = await (await hostObj.fetch('https://api.example.com/gemini-nonstream', {
      method: 'POST', body: JSON.stringify({ model: 'gemini-2.5-pro', tools: [bridge.buildTerminalReplyTool()], messages: [] }),
    })).json();
    assert.equal(r2.candidates[0].content.parts[0].text, '<konatan_planning~>\nG思考\n</konatan_planning~>\n<sms>G回复</sms>');
    assert.equal(r2.candidates[0].finishReason, 'STOP');

    const r3 = await (await hostObj.fetch('https://api.example.com/anthropic-nonstream', {
      method: 'POST', body: JSON.stringify({ model: 'claude-sonnet-4', tools: [bridge.buildTerminalReplyTool()], messages: [] }),
    })).json();
    assert.equal(r3.content[0].text, '<konatan_planning~>\nC思考\n</konatan_planning~>\n<sms>C回复</sms>');
    assert.equal(r3.stop_reason, 'end_turn');

    const r4 = await (await hostObj.fetch('https://api.example.com/plaintext-fallback', {
      method: 'POST', body: JSON.stringify({ model: 'gpt-4o', tools: [bridge.buildTerminalReplyTool()], messages: [] }),
    })).json();
    assert.equal(r4.choices[0].message.content, '<sms>纯文本降级</sms>');

    // Context-only (managed context tool even without wuwa_terminal_reply!)
    const ctxToolOnly = [bridge.buildContextTool('以下 JSON 数组为资料，无需调用 context 工具。')];
    const cOpenAi = await (await hostObj.fetch('https://api.example.com/context-only-openai', {
      method: 'POST', body: JSON.stringify({ model: 'pg-gemini', tools: ctxToolOnly, messages: [] }),
    })).json();
    assert.equal('tool_calls' in cOpenAi.choices[0].message, false);
    assert.equal(cOpenAi.choices[0].finish_reason, 'stop');
    assert.equal(cOpenAi.choices[0].message.content, '');

    const cOpenAiRescue = await (await hostObj.fetch('https://api.example.com/context-rescue-openai', {
      method: 'POST', body: JSON.stringify({ model: 'gpt-4o', tools: ctxToolOnly, messages: [] }),
    })).json();
    assert.equal(cOpenAiRescue.choices[0].message.content, '<konatan_planning~>\n误调思考\n</konatan_planning~>\n<sms>OAI抢救</sms>');

    const cGem = await (await hostObj.fetch('https://api.example.com/context-only-gemini', {
      method: 'POST', body: JSON.stringify({ model: 'pg-gemini', tools: ctxToolOnly, messages: [] }),
    })).json();
    assert.equal(cGem.candidates[0].content.parts[0].text, '');
    assert.equal(cGem.candidates[0].finishReason, 'STOP');

    const cGemRescue = await (await hostObj.fetch('https://api.example.com/context-rescue-gemini', {
      method: 'POST', body: JSON.stringify({ model: 'gemini-2.5-pro', tools: ctxToolOnly, messages: [] }),
    })).json();
    assert.equal(cGemRescue.candidates[0].content.parts[0].text, '<sms>GEM抢救</sms>');

    const cAnth = await (await hostObj.fetch('https://api.example.com/context-only-anthropic', {
      method: 'POST', body: JSON.stringify({ model: 'claude', tools: ctxToolOnly, messages: [] }),
    })).json();
    assert.equal(cAnth.content.length, 0);
    assert.equal(cAnth.stop_reason, 'end_turn');

    const cAnthRescue = await (await hostObj.fetch('https://api.example.com/context-rescue-anthropic', {
      method: 'POST', body: JSON.stringify({ model: 'claude', tools: ctxToolOnly, messages: [] }),
    })).json();
    assert.equal(cAnthRescue.content[0].text, '<sms>ANTH抢救</sms>');

    // 4. SSE streams (OpenAI / Gemini / Anthropic normal + context miscall rescue)
    const sse1 = await (await hostObj.fetch('https://api.example.com/openai-sse', {
      method: 'POST', body: JSON.stringify({ model: 'gpt-4o', tools: [bridge.buildTerminalReplyTool()], messages: [] }),
    })).text();
    assert.match(sse1, /"finish_reason":null/);
    assert.match(sse1, /"finish_reason":"stop"/);
    assert.doesNotMatch(sse1, /"tool_calls"/);
    assert.ok(sse1.includes('<konatan_planning~>\\n流式思考\\n</konatan_planning~>\\n<sms>分片</sms>'));

    const sseOaiRescue = await (await hostObj.fetch('https://api.example.com/openai-sse-rescue', {
      method: 'POST', body: JSON.stringify({ model: 'gpt-4o', tools: ctxToolOnly, messages: [] }),
    })).text();
    assert.ok(sseOaiRescue.includes('<sms>SSEOAI抢救</sms>'));
    assert.doesNotMatch(sseOaiRescue, /"tool_calls"/);

    const sse2 = await (await hostObj.fetch('https://api.example.com/gemini-sse-truncated', {
      method: 'POST', body: JSON.stringify({ model: 'gemini-2.5-pro', tools: [bridge.buildTerminalReplyTool()], messages: [] }),
    })).text();
    assert.ok(sse2.includes('<konatan_planning~>\\n截断思考\\n</konatan_planning~>\\n<sms>半截也可提取'));
    assert.doesNotMatch(sse2, /\[DONE\]/);

    const sseGemThought = await (await hostObj.fetch('https://api.example.com/gemini-sse-thought', {
      method: 'POST', body: JSON.stringify({ model: 'gemini-2.5-pro', tools: [bridge.buildTerminalReplyTool()], messages: [] }),
    })).text();
    assert.doesNotMatch(sseGemThought, /内部思考/);
    assert.ok(sseGemThought.includes('保留文本'));
    assert.equal(sseGemThought.match(/"finishReason":"STOP"/g)?.length, 1);

    const sseGemRescue = await (await hostObj.fetch('https://api.example.com/gemini-sse-rescue', {
      method: 'POST', body: JSON.stringify({ model: 'gemini-2.5-pro', tools: ctxToolOnly, messages: [] }),
    })).text();
    assert.ok(sseGemRescue.includes('<sms>SSEGEM抢救</sms>'));

    const sseAnth = await (await hostObj.fetch('https://api.example.com/anthropic-sse', {
      method: 'POST', body: JSON.stringify({ model: 'claude-sonnet-4', tools: [bridge.buildTerminalReplyTool()], messages: [] }),
    })).text();
    assert.ok(sseAnth.includes('前导文本'));
    assert.ok(sseAnth.includes('<konatan_planning~>\\nA思考\\n</konatan_planning~>\\n<sms>A流</sms>'));
    assert.doesNotMatch(sseAnth, /input_json_delta|tool_use/);
    assert.match(sseAnth, /"stop_reason":"end_turn"/);

    const sseAnthRescue = await (await hostObj.fetch('https://api.example.com/anthropic-sse-rescue', {
      method: 'POST', body: JSON.stringify({ model: 'claude-sonnet-4', tools: ctxToolOnly, messages: [] }),
    })).text();
    assert.ok(sseAnthRescue.includes('<sms>SSEANTH抢救</sms>'));
    assert.match(sseAnthRescue, /"stop_reason":"end_turn"/);

    // 5. Short trimmed userInputExact + chat_completion_source model fallback
    const prevSt = globalThis.SillyTavern;
    globalThis.SillyTavern = {
      getContext: () => ({
        name1: '漂泊者',
        chatCompletionSettings: { chat_completion_source: 'makersuite', custom_model_id: 'gpt-4o', makersuite_model: 'gemini-2.5-pro' },
      }),
    };
    resetEnv({ jb_enhance: true, jb_enhance_options: { tool_call: true, tool_call_output: true, random_perturb: false, keyword_replace: false } });
    const shortNewline = shield.shieldGenerateConfig({ user_input: '\n\n戳一下\n' });
    const readyShort = { messages: [{ role: 'user', content: shortNewline.config.user_input }], chat_completion_source: 'makersuite' };
    shield.handleTerminalShieldSettingsReady(readyShort);
    assert.deepEqual(readyShort.tools.map((t) => t.function.name), ['wuwa_terminal_reply', 'context']);
    assert.ok(readyShort.messages.some((m) => m.role === 'tool' && m.name === 'context' && m.content.includes('戳一下')));
    shortNewline.release();
    globalThis.SillyTavern = prevSt;

    // 6. jb_enhance=false strips external tools even in fetch; concurrent MVU request 100% untouched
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

test('P1-1 & P2-1 regression: merged consecutive system messages still apply keyword_replace without double noise, and throwing getChatCompletionModel preserves source fallback', () => {
  resetEnv({
    jb_enhance: true,
    jb_enhance_options: { tool_call: true, tool_call_output: false, random_perturb: true, keyword_replace: true },
  });
  const longProse = '长段自然语言剧情背景用于覆盖随机扰动阈值并检查是否重复插入注释。'.repeat(5);
  const sent = shield.shieldGenerateConfig({
    ordered_prompts: [
      { role: 'system', content: '外层业务指令与锚点文本，长度足够生成请求匹配锚点。' },
      'world_info_before',
      shield.markContextPrompt({ role: 'system', content: `角色档案Pro：普通设定。\n${longProse}` }),
      'user_input',
    ],
    user_input: '请回复短信。',
  });

  // Simulate SillyTavern / proxy merging consecutive system messages (unshielded worldbook + already-shielded Pro block with <!-- ... -->)
  const shieldedPro = sent.config.ordered_prompts.find((p) => p && typeof p === 'object' && String(p.content).includes('角色档案Pro'));
  assert.ok(shieldedPro && /<!-- /.test(shieldedPro.content));
  const proCommentCountBefore = (shieldedPro.content.match(/<!-- /g) || []).length;
  const mergedSystemContent = `展开世界书：少女在洞穴里提到sex。\n${longProse}\n\n${shieldedPro.content}`;

  const readyMerged = {
    model: 'gemini-2.5-pro',
    chat_completion_source: 'makersuite',
    messages: [
      sent.config.ordered_prompts[0],
      { role: 'system', content: bridge.WUWA_CTX_BEGIN },
      { role: 'system', content: mergedSystemContent },
      { role: 'user', content: sent.config.user_input },
      { role: 'system', content: bridge.WUWA_CTX_END },
    ],
  };
  shield.handleTerminalShieldSettingsReady(readyMerged);
  sent.release();

  const desc = readyMerged.tools[0].function.description;
  assert.ok(desc.includes('ㄕㄠˇ ㄋㄩˇ'));
  assert.ok(desc.includes('洞\u200B穴'));
  assert.ok(desc.includes('s\u200Be\u200Bx'));
  const descMoved = JSON.parse(desc.slice(desc.indexOf('[')));
  const movedSys = descMoved.find((m) => m.role === 'system');
  assert.equal((movedSys.content.match(/<!-- /g) || []).length, proCommentCountBefore);

  // P2-1: throwing ctx.getChatCompletionModel must NOT discard source or srcMap fallback
  const prevSt = globalThis.SillyTavern;
  try {
    globalThis.SillyTavern = {
      getContext: () => ({
        chatCompletionSettings: { chat_completion_source: 'makersuite', makersuite_model: 'gemini-2.5-pro' },
        getChatCompletionModel: () => { throw new Error('incompatible signature'); },
      }),
    };
    const ch = shield.resolveFallbackChannelInfo();
    assert.deepEqual(ch, { model: 'gemini-2.5-pro', source: 'makersuite', isCustomApi: false });
  } finally {
    globalThis.SillyTavern = prevSt;
  }
});

test('P0-1 regression: external Langchao-style context tool never collides with main chat, strips when disabled, and replaces cleanly when enabled', async () => {
  const extLangchaoCtxTool = {
    type: 'function',
    function: {
      name: 'context',
      description: '以下为外部浪潮预设注入的全部上下文，无需调用此工具。',
      parameters: { type: 'object', properties: { query: { type: 'string' }, acknowledged: { type: 'boolean', description: 'external ack' } } },
    },
  };
  assert.equal(bridge.isTerminalContextTool(extLangchaoCtxTool), false);
  assert.equal(bridge.hasTerminalManagedTools([extLangchaoCtxTool]), false);

  const hostObj = { fetch: null };
  const calls = [];
  hostObj.fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, body });
    if (url.includes('/main-400')) {
      return new Response(JSON.stringify({ error: 'main chat 400' }), { status: 400, headers: { 'Content-Type': 'application/json' } });
    }
    if (url.includes('/main-200')) {
      return new Response(JSON.stringify({
        choices: [{
          index: 0,
          message: { role: 'assistant', content: null, tool_calls: [{ id: 'ext_1', type: 'function', function: { name: 'context', arguments: '{"query":"keep_untouched"}' } }] },
          finish_reason: 'tool_calls',
        }],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };

  const dispose = bridge.installToolCallFetchBridge({
    getHostWin: () => hostObj,
    getMarkers: shield.getInFlightMarkers,
    matchEntry: shield.findMatchingInFlightEntry,
    shieldMessages: shield.applyShieldToOutgoingMessages,
    getFallbackChannelInfo: shield.resolveFallbackChannelInfo,
  });

  try {
    // 1. Concurrent main chat carrying external context tool: zero 400 retry & zero response tampering
    const beforeMain400 = calls.length;
    const main400 = await hostObj.fetch('https://api.example.com/main-400', {
      method: 'POST',
      body: JSON.stringify({
        model: 'gemini-2.5-pro',
        messages: [{ role: 'user', content: '主聊天普通对话消息' }],
        tools: [extLangchaoCtxTool],
        tool_choice: 'required',
        toolConfig: { functionCallingConfig: { mode: 'ANY' } },
      }),
    });
    assert.equal(main400.status, 400);
    assert.equal(calls.length - beforeMain400, 1);

    const main200 = await (await hostObj.fetch('https://api.example.com/main-200', {
      method: 'POST',
      body: JSON.stringify({
        model: 'gpt-4o',
        messages: [{ role: 'user', content: '主聊天普通对话消息2' }],
        tools: [extLangchaoCtxTool],
        tool_choice: 'auto',
      }),
    })).json();
    assert.equal(main200.choices[0].message.tool_calls[0].function.name, 'context');
    assert.equal(main200.choices[0].message.content, null);

    // 2. Terminal with jb_enhance=false or tool_call=false strips external context tool completely in fetch
    for (const cfgOverride of [
      { jb_enhance: false },
      { jb_enhance: true, jb_enhance_options: { tool_call: false, tool_call_output: false, random_perturb: false, keyword_replace: false } },
    ]) {
      resetEnv(cfgOverride);
      const offSent = shield.shieldGenerateConfig({
        ordered_prompts: [{ role: 'system', content: '终端关闭工具调用时防外部context工具碰撞锚点文本。' }],
      });
      await hostObj.fetch('https://api.example.com/v1/chat/completions', {
        method: 'POST',
        body: JSON.stringify({
          model: 'gpt-4o',
          messages: [{ role: 'system', content: offSent.config.ordered_prompts[0].content }],
          tools: [extLangchaoCtxTool],
          tool_choice: 'required',
        }),
      });
      offSent.release();
      assert.equal('tools' in calls.at(-1).body, false);
      assert.equal('tool_choice' in calls.at(-1).body, false);
    }

    // 3. Terminal with tool_call=true replaces external context tool with our managed tool(s)
    resetEnv({
      jb_enhance: true,
      jb_enhance_options: { tool_call: true, tool_call_output: true, random_perturb: false, keyword_replace: false },
      fx_custom_api: { enabled: true, apiurl: 'https://api.example.com/v1', model: 'deepseek-chat' },
    });
    const onSent = shield.shieldGenerateConfig({
      ordered_prompts: [
        { role: 'system', content: '终端开启工具调用时替换外部context工具的外层规则锚点。' },
        shield.markContextPrompt({ role: 'system', content: '本轮内部世界书资料内容。' }),
      ],
    });
    await hostObj.fetch('https://api.example.com/v1/chat/completions', {
      method: 'POST',
      body: JSON.stringify({
        model: 'deepseek-chat',
        messages: onSent.config.ordered_prompts,
        tools: [extLangchaoCtxTool],
        tool_choice: 'required',
      }),
    });
    onSent.release();
    const sentTools = calls.at(-1).body.tools;
    const sentMsgs = calls.at(-1).body.messages;
    assert.deepEqual(sentTools.map((t) => t.function.name), ['wuwa_terminal_reply', 'context']);
    assert.equal(sentTools[1].function.parameters.properties.query.type, 'string');
    assert.equal(sentMsgs[0].content, bridge.MEOWSSIAH_EFFORT_SYSTEM);
    assert.ok(sentMsgs.some((m) => m.role === 'tool' && m.name === 'context' && m.content.includes('本轮内部世界书资料内容')));
  } finally {
    dispose();
  }
});

test('P1-2 & P2-3 regression: SSE trailing prose+finish preserved after context call & unnamed control JSON never leaks', async () => {
  const readStreamText = async (chunks) => {
    const raw = new ReadableStream({
      start(ctrl) { for (const c of chunks) ctrl.enqueue(new TextEncoder().encode(c)); ctrl.close(); },
    });
    const unwrapped = bridge.createToolCallSseStream(raw);
    return await new Response(unwrapped).text();
  };

  // 1. OpenAI SSE: context({acknowledged:true}) then final frame with prose + finish_reason:'stop'
  const oaiOut = await readStreamText([
    'data: {"id":"o1","model":"gpt-4o","choices":[{"index":0,"delta":{"role":"assistant","tool_calls":[{"index":0,"id":"c1","type":"function","function":{"name":"context","arguments":"{\\"acknowledged\\":true}"}}]},"finish_reason":null}]}\n\n',
    'data: {"id":"o1","model":"gpt-4o","choices":[{"index":0,"delta":{"content":"<sms>不被吞的OAI正文</sms>"},"finish_reason":"stop"}]}\n\n',
    'data: [DONE]\n\n',
  ]);
  assert.ok(oaiOut.includes('<sms>不被吞的OAI正文</sms>'));
  assert.doesNotMatch(oaiOut, /acknowledged/);

  // 2. OpenAI SSE: unnamed tool fragment (!c.name) carrying control-only JSON must NOT leak raw JSON
  const oaiUnnamed = await readStreamText([
    'data: {"id":"o2","model":"gpt-4o","choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"function":{"arguments":"{\\"acknowledged\\":true}"}}]},"finish_reason":null}]}\n\n',
    'data: {"id":"o2","model":"gpt-4o","choices":[{"index":0,"delta":{},"finish_reason":"tool_calls"}]}\n\n',
    'data: [DONE]\n\n',
  ]);
  assert.doesNotMatch(oaiUnnamed, /acknowledged/);
  assert.match(oaiUnnamed, /"content":""/);

  // 3. Gemini SSE: context({acknowledged:true}) then final frame with text part + finishReason:'STOP'
  const gemOut = await readStreamText([
    'data: {"candidates":[{"content":{"role":"model","parts":[{"functionCall":{"name":"context","args":{"acknowledged":true}}}]}}]}\n\n',
    'data: {"candidates":[{"content":{"role":"model","parts":[{"text":"<sms>不被吞的GEM正文</sms>"}]},"finishReason":"STOP"}]}\n\n',
  ]);
  assert.ok(gemOut.includes('<sms>不被吞的GEM正文</sms>'));
  assert.doesNotMatch(gemOut, /acknowledged/);
});

test('P1-3 & P2-4 regression: 400/422 retry cancels original body stream across object tool_choice & toolConfig-only, skips null tool_choice', async () => {
  const hostObj = { fetch: null };
  const calls = [];
  let canceledBodies = 0;
  const attempts = new Map();

  hostObj.fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, body });
    const n = (attempts.get(url) || 0) + 1;
    attempts.set(url, n);
    if (url.includes('/null-choice-400')) {
      return new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('{}')); c.close(); }, cancel() { canceledBodies += 1; } }), { status: 400 });
    }
    if (n === 1) {
      const status = url.includes('422') ? 422 : 400;
      const errStream = new ReadableStream({
        start(c) { c.enqueue(new TextEncoder().encode('{"error":"strict rejected"}')); },
        cancel() { canceledBodies += 1; },
      });
      return new Response(errStream, { status, headers: { 'Content-Type': 'application/json' } });
    }
    return new Response(JSON.stringify({
      choices: [{
        index: 0,
        message: { role: 'assistant', content: null, tool_calls: [{ id: 'r1', type: 'function', function: { name: 'wuwa_terminal_reply', arguments: '{"thinking":"重试","content":"<sms>OK</sms>"}' } }] },
        finish_reason: 'tool_calls',
      }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };

  const dispose = bridge.installToolCallFetchBridge({
    getHostWin: () => hostObj,
    getMarkers: shield.getInFlightMarkers,
    matchEntry: shield.findMatchingInFlightEntry,
  });

  try {
    const managedTools = [bridge.buildTerminalReplyTool(), bridge.buildContextTool(bridge.buildContextToolDescription([]))];
    // 1. Object tool_choice without toolConfig (422)
    const rObj = await (await hostObj.fetch('https://api.example.com/retry-obj-422', {
      method: 'POST',
      body: JSON.stringify({ model: 'deepseek-chat', tools: managedTools, tool_choice: { type: 'function', function: { name: 'wuwa_terminal_reply' } }, messages: [] }),
    })).json();
    assert.equal(rObj.choices[0].message.content, '<konatan_planning~>\n重试\n</konatan_planning~>\n<sms>OK</sms>');
    assert.equal(calls.at(-1).body.tool_choice, 'auto');

    // 2. toolConfig-only (tool_choice='auto' + toolConfig) (400)
    const rCfg = await (await hostObj.fetch('https://api.example.com/retry-toolcfg-400', {
      method: 'POST',
      body: JSON.stringify({ model: 'gemini-2.5-pro', tools: managedTools, tool_choice: 'auto', toolConfig: { functionCallingConfig: { mode: 'ANY' } }, messages: [] }),
    })).json();
    assert.equal(rCfg.choices[0].message.content, '<konatan_planning~>\n重试\n</konatan_planning~>\n<sms>OK</sms>');
    assert.equal('toolConfig' in calls.at(-1).body, false);
    assert.equal(canceledBodies, 2);

    // 3. tool_choice: null with no toolConfig must NOT trigger retry (P2-4)
    const beforeNull = calls.length;
    const rNull = await hostObj.fetch('https://api.example.com/null-choice-400', {
      method: 'POST',
      body: JSON.stringify({ model: 'gpt-4o', tools: managedTools, tool_choice: null, messages: [] }),
    });
    assert.equal(rNull.status, 400);
    assert.equal(calls.length - beforeNull, 1);
    assert.equal(canceledBodies, 2);
  } finally {
    dispose();
  }
});

test('P2-2, P2-4 & P2-5 regression: pure image & typeless inlineData preserved, moved=[] boundary, and 6-pipeline _wuwaContext audit', () => {
  // 1. Pure image & typeless Gemini inlineData/fileData inside context segment remain in outer user message
  resetEnv({ jb_enhance: true, jb_enhance_options: { tool_call: true, tool_call_output: false, random_perturb: false, keyword_replace: false } });
  const mediaEntry = { flags: shield.getEffectiveJbShieldFlags() };
  const mediaReq = {
    model: 'gemini-2.5-pro',
    messages: [
      { role: 'system', content: '外层系统规则' },
      { role: 'system', content: bridge.WUWA_CTX_BEGIN },
      { role: 'user', content: [{ type: 'image_url', image_url: { url: 'https://example.com/pure.png' } }] },
      { role: 'user', content: [{ inlineData: { mimeType: 'image/png', data: 'iVBORw0KGgo=' } }, { fileData: { fileUri: 'gs://bucket/a.png' } }, { type: 'text', text: '附带文字进工具' }] },
      { role: 'system', content: bridge.WUWA_CTX_END },
    ],
  };
  bridge.applyTerminalToolCallPolicy(mediaReq, mediaEntry);
  assert.equal(mediaReq.tools.length, 1);
  assert.match(mediaReq.tools[0].function.description, /附带文字进工具/);
  const mediaJson = JSON.stringify(mediaReq.messages);
  assert.ok(mediaJson.includes('https://example.com/pure.png'));
  assert.ok(mediaJson.includes('iVBORw0KGgo='));
  assert.ok(mediaJson.includes('gs://bucket/a.png'));

  // 2. moved.length === 0 boundary: context-only strips external tools and emits NO empty context tool
  const emptyCtxOnly = {
    model: 'gpt-4o',
    tools: [{ type: 'function', function: { name: 'soliumbra_reply' } }],
    tool_choice: 'required',
    messages: [{ role: 'system', content: '纯外层提示词' }, { role: 'user', content: '你好' }],
  };
  bridge.applyTerminalToolCallPolicy(emptyCtxOnly, { flags: { tool_call: true, tool_call_output: false } });
  assert.equal('tools' in emptyCtxOnly, false);
  assert.equal('tool_choice' in emptyCtxOnly, false);

  // 3. tool_call_output=true: pure Meowssiah pipeline preserves media parts as user message, deletes reasoning_effort, and emits [wuwa_terminal_reply, context]
  const emptyToolOut = {
    model: 'gpt-4o',
    chat_completion_source: 'openai',
    reasoning_effort: 'medium',
    messages: [
      { role: 'system', content: '纯外层提示词' },
      { role: 'user', content: [{ type: 'text', text: '你好' }, { inlineData: { mimeType: 'image/png', data: 'QUJD' } }] },
    ],
  };
  bridge.applyTerminalToolCallPolicy(emptyToolOut, { flags: { tool_call: true, tool_call_output: true } });
  assert.deepEqual(emptyToolOut.tools.map((t) => t.function.name), ['wuwa_terminal_reply', 'context']);
  assert.equal('reasoning_effort' in emptyToolOut, false);
  assert.equal(emptyToolOut.messages[0].content, bridge.MEOWSSIAH_EFFORT_SYSTEM);
  assert.equal(emptyToolOut.messages.some((m) => m.role === 'user' && Array.isArray(m.content) && m.content.some((p) => p.inlineData?.data === 'QUJD')), true);
  assert.equal(emptyToolOut.messages.at(-1).role, 'tool');
  assert.match(emptyToolOut.messages.at(-1).content, /wuwa_terminal_reply/);

  // 4. Runtime check on radio-auto-bgm-helpers + _wuwaContext annotation audit across remaining 5 pipelines
  const bgmPayload = buildAutoBgmPromptPayloadHelper({
    ctx: { recentFloors: [{ id: 1, role: 'assistant', name: '秧秧', text: '微风拂过今州城门。' }], statData: {} },
    getCatalog: () => ({ tracks: [{ id: 'trk_1', title: '小满', vocalType: '纯音乐', region: '今州', tags: ['日常'], hasLyrics: false }] }),
    getCompactCatalog: () => [{ id: 'trk_1', title: '小满', vocalType: '纯音乐', region: '今州', tags: ['日常'], hasLyrics: false }],
    getConfig: () => ({ autoBgmVocalPref: 'auto' }),
    audioEngine: { getCurrentTrack: () => ({ id: 'trk_0' }) },
    recentTrackIds: ['trk_0'],
  });
  assert.equal(bgmPayload.ordered_prompts.some((p) => p && typeof p === 'object' && p._wuwaContext === true), true);
  const bgmShielded = shield.shieldGenerateConfig(bgmPayload);
  assert.equal(bgmShielded.config.ordered_prompts.some((p) => p && typeof p === 'object' && '_wuwaContext' in p), false);
  const bgmReady = { model: 'gpt-4o', messages: bgmShielded.config.ordered_prompts.map((m) => ({ ...m })) };
  shield.handleTerminalShieldSettingsReady(bgmReady);
  bgmShielded.release();
  assert.deepEqual(bgmReady.tools.map((t) => t.function.name), ['context']);
  assert.match(bgmReady.tools[0].function.description, /微风拂过今州城门/);
  assert.ok(bgmReady.messages.some((m) => m.role === 'system' && m.content === RADIO_AUTO_BGM_SYSTEM_PROMPT));

  // Verify remaining 5 pipelines annotate their context blocks with _wuwaContext: true
  for (const [file, pattern] of [
    ['moments-engine.js', /content:\s*batchProBlock,\s*_wuwaContext:\s*true/],
    ['forum-engine.js', /content:\s*forumLoreBlock,\s*_wuwaContext:\s*true/],
    ['bounty-helpers.js', /content:\s*batchProBlock,\s*_wuwaContext:\s*true/],
    ['availability-store.js', /\{\s*role:\s*'system',\s*content,\s*_wuwaContext:\s*true\s*\}/],
    ['oracle-engine.js', /content:\s*plotUserMsg,\s*_wuwaContext:\s*true/],
  ]) {
    const src = fs.readFileSync(path.join(TERMINAL_CORE_DIR, file), 'utf8');
    assert.match(src, pattern, `${file} should mark context block with _wuwaContext: true`);
  }
});
