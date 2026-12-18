import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const env = { chat: {}, global: {}, calls: [] };
globalThis.SillyTavern = { getContext: () => ({ name1: '漂泊者' }) };
globalThis.getVariables = (o) => o?.type === 'global' ? env.global : env.chat;
globalThis.insertOrAssignVariables = async (v, o) => Object.assign(o?.type === 'global' ? env.global : env.chat, v);
globalThis.getLastMessageId = () => -1;
globalThis.toastr = { info() {}, success() {}, warning() {}, error() {} };

const gen = await import('../packages/terminal/core/ai-generate.js');
const client = await import('../packages/terminal/core/services/ai-client.js');
const prompts = await import('../packages/terminal/data/konata-prompts-data.js');
const { FEIXUN_COT_BODY, FEIXUN_COT_TAIL_AUTO, FEIXUN_COT_TAIL_SKIP, FEIXUN_THINK_ENHANCE_PROMPT } =
  await import('../packages/terminal/data/ai-prompts-data.js');
const { buildBountyThinkingMessages } = await import('../packages/terminal/core/bounty-planner.js');
const { BOUNTY_DEEPSEEK_TEMPLATE } = await import('../packages/terminal/data/bounty-prompts.js');
const { fxExecuteSummaryChunk } = await import('../packages/terminal/core/summary-engine.js');

beforeEach(() => {
  env.chat = { feixun_logs: {}, fx_summaries: {} };
  env.global = { fx_global_config: { auto_adapt_model: false, jb_enhance: false, think_enhance: true,
    fx_custom_api: { enabled: false, thinking_mode: 'gemini', thinking_mode_auto: false } } };
  env.calls = [];
});
const setMode = (mode) => { env.global.fx_global_config.fx_custom_api.thinking_mode = mode; };
const b1Count = (messages) => messages.filter((m) => m?.content === prompts.KONATA_B1_USER_PROMPT).length;

test('四种模式的实际聊天请求只包含一组新身份与 B1，业务槽及尾部 role 正确', async () => {
  for (const mode of ['gemini', 'gflash', 'glm', 'deepseek']) {
    setMode(mode);
    const cfg = await gen.buildFeixunChatConfig({ prompt: '你好', taskId: `test_${mode}`, enableRel: true });
    const ms = cfg.ordered_prompts;
    assert.deepEqual(ms.slice(0, 2), gen.getFeixunFrontPrompts());
    assert.deepEqual(ms.slice(0, 2).map((m) => m.role), ['system', 'assistant']);
    assert.equal(b1Count(ms), 1);
    assert.ok(ms.indexOf('chat_history') < ms.indexOf('user_input'));
    assert.ok(ms.indexOf('user_input') < ms.findIndex((m) => m?.content === prompts.KONATA_B1_USER_PROMPT));
    assert.match(JSON.stringify(ms), /tx_act/);
    assert.doesNotMatch(JSON.stringify(ms), /我即浪潮|wave_identity|native_thinking_guidance/);
    assert.equal(ms.at(-1).role, mode === 'gemini' ? 'assistant' : 'user');
    const tail = gen.fxThinkingMessages();
    assert.deepEqual(tail.slice(0, 2).map((m) => m.role), ['user', 'assistant']);
    if (mode === 'gemini') assert.equal(ms.at(-1).content, prompts.KONATA_PLANNING_PREFILL);
    if (mode === 'gflash') assert.equal(ms.at(-1).content, prompts.KONATA_GFLASH_T5_PROMPT);
    if (mode === 'glm' || mode === 'deepseek') {
      assert.doesNotMatch(JSON.stringify(tail), /konatan_planning/);
      assert.equal(ms.at(-1).content, prompts.KONATA_NATIVE_T5_PROMPT);
    }
    if (mode === 'deepseek') {
      assert.match(JSON.stringify(tail), /begin▁of▁thinking/);
      assert.equal(b1Count(buildBountyThinkingMessages()), 1);
      assert.equal(buildBountyThinkingMessages()[2].content, BOUNTY_DEEPSEEK_TEMPLATE);
    }
  }
});

test('加强思考在四模式尾部只替换边界标签，业务问题与其他任务不变', async () => {
  assert.match(FEIXUN_THINK_ENHANCE_PROMPT, /at least 800 tokens/);
  for (const mode of ['gemini', 'gflash', 'glm', 'deepseek']) {
    setMode(mode);
    env.global.fx_global_config.think_enhance = false;
    const normal = gen.fxThinkingMessages({ enhanceThinking: true });
    env.global.fx_global_config.think_enhance = true;
    const enhanced = gen.fxThinkingMessages({ enhanceThinking: true });
    const tagged = enhanced.filter((m) => m.content.includes('[Absolute zero'));
    assert.equal(tagged.length, 1);
    assert.equal(enhanced.findIndex((m) => m === tagged[0]), 2);
    const [open, close] = mode === 'glm' ? ['<think>', '</think>']
      : mode === 'deepseek' ? ['<｜begin▁of▁thinking｜>', '<｜end▁of▁thinking｜>']
        : ['<konatan_planning~>', '</konatan_planning~>'];
    const expected = FEIXUN_THINK_ENHANCE_PROMPT.replace('<think>', open).replace('</think>', close);
    assert.deepEqual(enhanced.map((m) => ({ ...m, content: m.content.replace('\n' + expected, '') })), normal);
    assert.doesNotMatch(JSON.stringify(gen.fxThinkingMessages()), /Absolute zero/);
    assert.match(JSON.stringify(enhanced), /全程用泉此方本人活泼的口吻思考/);
    const cfg = await gen.buildFeixunChatConfig({ prompt: '你好', taskId: mode });
    assert.equal(cfg.ordered_prompts.filter((m) => m?.content?.includes('[Absolute zero')).length, 1);
    for (const branch of ['auto', 'skip']) {
      assert.equal(gen.buildFeixunCotPrompt(branch), FEIXUN_COT_BODY + (branch === 'auto' ? FEIXUN_COT_TAIL_AUTO : FEIXUN_COT_TAIL_SKIP));
      const body = gen.buildFeixunCotPrompt(branch, true);
      assert.match(body, /关系变动判定/);
      assert.match(body, /仅当有待处理转账/);
      assert.doesNotMatch(body, /Absolute zero/);
    }
  }
});

test('规划里的假消息、转账、JSON和MVU不能进入最终正文，兼容旧 think/CoT', async () => {
  const fake = '<sms>假消息</sms><tx_act id="fake" action="accept"/>{"fake":1}<UpdateVariable>假变量</UpdateVariable>';
  for (const raw of [
    `<konatan_planning~>${fake}</konatan_planning~><sms>真实回复</sms>`,
    `${fake}</konatan_planning~><sms>真实回复</sms>`,
  ]) {
    const result = await client.requestAi({ orderedPrompts: gen.fxThinkingMessages(), maxAttempts: 1, generateRawFn: async () => raw });
    assert.equal(result.visibleText, '<sms>真实回复</sms>');
  }
  assert.equal(client.stripThinkTags(`<konatan_planning~>${fake}`), '');
  assert.equal(client.stripThinkTags('<think>旧思考</think><CoT>旧规划</CoT><sms>正常</sms>'), '<sms>正常</sms>');
});

test('预填充续写截断时拒绝假动作和JSON，随后可以通过原有重试恢复', async () => {
  let calls = 0;
  const result = await client.requestAiJson({
    orderedPrompts: gen.fxThinkingMessages(), maxAttempts: 2, retryDelayMs: 0,
    generateRawFn: async () => ++calls === 1
      ? '<sms>假消息</sms><tx_act id="fake" action="accept"/>{"fake":true}'
      : '核对结束。</konatan_planning~>{"real":true}',
  });
  assert.equal(calls, 2);
  assert.deepEqual(result.data, { real: true });
  await assert.rejects(client.requestAi({ orderedPrompts: gen.fxThinkingMessages(), maxAttempts: 1,
    generateRawFn: async () => '<sms>假消息</sms>' }), /规划输出未闭合/);
});

test('流式开关不改变返回文本的规划剥离，原生模式直接正文可用', async () => {
  for (const mode of ['gemini', 'gflash', 'glm', 'deepseek']) {
    setMode(mode);
    for (const stream of [false, true]) {
      const raw = mode === 'gemini' ? '准备好了。</konatan_planning~><sms>收到</sms>'
        : mode === 'gflash' ? '<konatan_planning~>准备好了。</konatan_planning~><sms>收到</sms>' : '<sms>收到</sms>';
      const res = await client.requestAi({ orderedPrompts: gen.fxThinkingMessages(), shouldStream: stream,
        maxAttempts: 1, generateRawFn: async (cfg) => { assert.equal(cfg.should_stream, stream); return raw; } });
      assert.equal(res.visibleText, '<sms>收到</sms>');
    }
  }
});

test('总结四模式正确使用独立尾部并存储纯摘要，预填充续写支持只返回结束标签', async () => {
  for (const mode of ['gemini', 'gflash', 'glm', 'deepseek']) {
    setMode(mode);
    const chunk = [{ globalMsgId: `msg_${mode}`, msgId: 'No.001', senderName: '漂泊者', content: '明天一起出发', gameTime: '今天', isUser: true }];
    env.chat.feixun_logs[mode] = chunk;
    globalThis.generateRaw = async (cfg) => {
      env.calls.push(cfg);
      return mode === 'gflash' ? '<content>漂泊者约定明天出发。</content>' : '漂泊者约定明天出发。</content>';
    };
    const result = await fxExecuteSummaryChunk(mode, chunk, () => false);
    assert.equal(result.ok, true);
    const ms = env.calls.at(-1).ordered_prompts;
    assert.equal(b1Count(ms), 1);
    assert.equal(ms.at(-1).role, mode === 'gflash' ? 'user' : 'assistant');
    assert.equal(ms.at(-1).content, mode === 'gflash' ? prompts.KONATA_SUMMARY_GFLASH_TAIL : prompts.KONATA_SUMMARY_PREFILL);
    assert.ok(ms.findIndex((m) => m?.content?.includes('[系统任务：总结聊天记录')) < ms.findIndex((m) => m?.content === prompts.KONATA_B1_USER_PROMPT));
    assert.equal(ms.some((m) => m?.content === prompts.KONATA_T5_PROMPT), false);
    assert.equal(env.chat.fx_summaries[mode][0].content, '漂泊者约定明天出发。');
    assert.equal(chunk[0].isSummarized, true);
  }
});


test('非预填充模式的块外启动句会重试，不删除消息内合法台词', async () => {
  setMode('gflash');
  let calls = 0;
  const res = await client.requestAi({ orderedPrompts: gen.fxThinkingMessages(), maxAttempts: 2, retryDelayMs: 0,
    generateRawFn: async () => ++calls === 1 ? '小此的创作思考开始啦！\n<sms>收到</sms>' : '<sms>收到</sms>' });
  assert.equal(calls, 2);
  assert.equal(res.visibleText, '<sms>收到</sms>');
  assert.equal(client.stripThinkTags('<sms>小此的创作思考开始啦！</sms>'), '<sms>小此的创作思考开始啦！</sms>');
});

test('图灵模式专用提示词明确禁止原生思考并强制引流进 response_body 的规划块，且全部纳入样板清单', () => {
  assert.match(prompts.KONATA_TURING_TOOL_CALL_FORMAT, /严禁进行原生思考/);
  assert.match(prompts.KONATA_TURING_TOOL_CALL_FORMAT, /<konatan_planning~>/);
  assert.match(prompts.KONATA_TURING_T5_PROMPT, /不要进行原生思考/);
  assert.match(prompts.KONATA_TURING_T5_PROMPT, /response_body/);
  assert.match(prompts.KONATA_TURING_SUMMARY_TOOL_CALL_TAIL, /不要进行原生思考/);
  for (const s of [prompts.KONATA_TURING_TOOL_CALL_FORMAT, prompts.KONATA_TURING_T5_PROMPT, prompts.KONATA_TURING_SUMMARY_TOOL_CALL_TAIL]) {
    assert.ok(prompts.KONATA_BOILERPLATE_STRINGS.includes(s));
  }
});
