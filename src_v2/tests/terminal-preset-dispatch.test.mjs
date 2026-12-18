import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const env = {
  chat: {},
  global: {},
  ctx: null,
  th: null,
  rawCalls: [],
  presetCalls: [],
};

globalThis.getVariables = (o) => (o?.type === 'global' ? env.global : env.chat);
globalThis.insertOrAssignVariables = async (v, o) => Object.assign(o?.type === 'global' ? env.global : env.chat, v);
globalThis.getLastMessageId = () => -1;
globalThis.getChatMessages = () => [];
globalThis.toastr = { info() {}, success() {}, warning() {}, error() {} };
globalThis.SillyTavern = { getContext: () => env.ctx };

const storage = await import('../packages/terminal/core/storage-config.js');
const dispatch = await import('../packages/terminal/core/preset-dispatch.js');
const wbEjs = await import('../packages/terminal/core/services/worldbook-ejs.js');
const aiClient = await import('../packages/terminal/core/services/ai-client.js');
const aiGen = await import('../packages/terminal/core/ai-generate.js');
const shield = await import('../packages/terminal/core/prompt-shield.js');
const summary = await import('../packages/terminal/core/summary-engine.js');
const bountyHelpers = await import('../packages/terminal/core/bounty-helpers.js');
const radioHelpers = await import('../packages/terminal/core/radio-auto-bgm-helpers.js');
const moments = await import('../packages/terminal/core/moments-engine.js');
const prompts = await import('../packages/terminal/data/konata-prompts-data.js');

function resetEnv() {
  env.chat = { feixun_logs: {}, fx_summaries: {} };
  env.global = {
    fx_global_config: {
      ...storage.createDefaultGlobalConfig(),
      jb_enhance: true,
      use_builtin_preset: true,
    },
  };
  env.rawCalls = [];
  env.presetCalls = [];
  env.ctx = {
    name1: '漂泊者',
    chatCompletionSettings: {
      stream_openai: true,
      prompts: [
        { identifier: 'main', enabled: true, injection_position: 0 },
        { identifier: 'charDescription', enabled: true, injection_position: 0 },
      ],
      prompt_order: [
        {
          character_id: 100001,
          order: [
            { identifier: 'main', enabled: true },
            { identifier: 'charDescription', enabled: true },
            { identifier: 'chatHistory', enabled: true },
          ],
        },
      ],
    },
    extensionPrompts: {},
    getCharacterCardFields: () => ({ description: '' }),
  };
  globalThis.TavernHelper = {
    generate: async (args) => {
      env.presetCalls.push(args);
      return '<sms>主预设回复</sms>';
    },
    uninjectPrompts: (ids) => {
      for (const id of ids || []) delete env.ctx.extensionPrompts[id];
    },
  };
  globalThis.generateRaw = async (cfg) => {
    env.rawCalls.push(cfg);
    return '思考完毕。</konatan_planning~><sms>内置预设回复</sms>';
  };
  shield.clearInFlightMarkers();
  wbEjs.invalidateWorldbookCache();
}

beforeEach(resetEnv);

test('1. storage-config & isBuiltinPresetEnabled：默认 true，仅显式 === false 才关闭', () => {
  const def = storage.createDefaultGlobalConfig();
  assert.equal(def.use_builtin_preset, true);
  assert.equal(storage.normalizeFxGlobalConfig({}).use_builtin_preset, true);
  assert.equal(storage.normalizeFxGlobalConfig({ use_builtin_preset: null }).use_builtin_preset, true);
  assert.equal(storage.normalizeFxGlobalConfig({ use_builtin_preset: 0 }).use_builtin_preset, true);
  assert.equal(storage.normalizeFxGlobalConfig({ use_builtin_preset: false }).use_builtin_preset, false);

  assert.equal(dispatch.isBuiltinPresetEnabled(undefined), true);
  assert.equal(dispatch.isBuiltinPresetEnabled(null), true);
  assert.equal(dispatch.isBuiltinPresetEnabled({}), true);
  assert.equal(dispatch.isBuiltinPresetEnabled({ use_builtin_preset: false }), false);
});

test('2. worldbook-ejs: loadProEntriesBatch onlyDisabled 过滤启用条目并防止双份重复', async () => {
  globalThis.TavernHelper.getCharLorebooks = async () => ({ primary: 'MainWB', additional: [] });
  globalThis.TavernHelper.getLorebookEntries = async () => [
    { uid: 1, comment: '♀️🏫达妮娅 [Pro]', content: '达妮娅设定:<%= mvu.stage %>', enabled: false },
    { uid: 2, comment: '♀️🏫琳奈 [Pro]', content: '琳奈设定（已在场启用）', enabled: true },
    { uid: 3, comment: '♀️秧秧 [Pro]', content: '秧秧设定', disable: false },
    { uid: 4, comment: '♀️炽霞 [Pro]', content: '炽霞设定', keys: ['琳奈'], enabled: false },
  ];
  globalThis.EjsTemplate = {
    prepareContext: async () => ({}),
    evalTemplate: async (tpl, ctx) => tpl.replace('<%= mvu.stage %>', String(ctx.mvu?.stage || '')),
  };
  globalThis.Mvu = { getMvuData: async () => ({ stat_data: { stage: 'V3' } }) };

  // onlyDisabled: true 只读未启用，且琳奈不会误匹配到炽霞的 keys
  const disabledOnly = await wbEjs.loadProEntriesBatch(['达妮娅', '琳奈', '秧秧'], { onlyDisabled: true });
  assert.deepEqual(disabledOnly.contents, ['达妮娅设定:V3']);

  // onlyDisabled: false 向后兼容读取全部
  const all = await wbEjs.loadProEntriesBatch(['达妮娅', '琳奈', '秧秧'], { onlyDisabled: false });
  assert.equal(all.contents.length, 3);

  // use_builtin_preset: false 时不显式传 onlyDisabled 也自动过滤已启用
  env.global.fx_global_config.use_builtin_preset = false;
  const autoFiltered = await wbEjs.loadProEntriesBatch(['达妮娅', '琳奈']);
  assert.deepEqual(autoFiltered.contents, ['达妮娅设定:V3']);
});

test('3. canUseCharDescriptionOverride: 准确识别标准预设、无上下文与 4 类极端魔改预设', () => {
  assert.equal(dispatch.canUseCharDescriptionOverride({}), true);
  assert.equal(dispatch.canUseCharDescriptionOverride({ SillyTavern: { getContext: () => env.ctx } }), true);

  // charDescription 禁用
  assert.equal(dispatch.canUseCharDescriptionOverride({
    SillyTavern: {
      getContext: () => ({
        chatCompletionSettings: {
          prompt_order: [{ character_id: 100001, order: [
            { identifier: 'charDescription', enabled: false },
            { identifier: 'chatHistory', enabled: true },
          ] }],
        },
      }),
    },
  }), false);

  // charDescription 排在 chatHistory 之后
  assert.equal(dispatch.canUseCharDescriptionOverride({
    SillyTavern: {
      getContext: () => ({
        chatCompletionSettings: {
          prompt_order: [{ character_id: 100001, order: [
            { identifier: 'chatHistory', enabled: true },
            { identifier: 'charDescription', enabled: true },
          ] }],
        },
      }),
    },
  }), false);

  // charDescription 被删掉
  assert.equal(dispatch.canUseCharDescriptionOverride({
    SillyTavern: {
      getContext: () => ({
        chatCompletionSettings: {
          prompt_order: [{ character_id: 100001, order: [{ identifier: 'chatHistory', enabled: true }] }],
        },
      }),
    },
  }), false);

  // charDescription 改成 in_chat 绝对定位
  assert.equal(dispatch.canUseCharDescriptionOverride({
    SillyTavern: {
      getContext: () => ({
        chatCompletionSettings: {
          prompts: [{ identifier: 'charDescription', enabled: true, injection_position: 1 }],
          prompt_order: [{ character_id: 100001, order: [
            { identifier: 'charDescription', enabled: true },
            { identifier: 'chatHistory', enabled: true },
          ] }],
        },
      }),
    },
  }), false);
});

test('4. buildUserPresetGenerateArgs: 动静分离走 overrides.char_description、无裸宏、保留自定义温度', () => {
  const proText = '【达妮娅设定】冷静敏锐的星炬学院学生。';
  const rawCfg = {
    generation_id: 'g_chat_1',
    max_chat_history: 20,
    should_stream: true,
    user_input: '在吗，达妮娅？',
    custom_api: { apiurl: 'https://example.test/v1', model: 'm', source: 'openai', temperature: 1 },
    injects: [{ role: 'system', content: 'scan_should_not_leak', position: 'none', depth: 0, should_scan: true }],
    _wuwa_preset_meta: { taskKind: 'feixun_chat', staticBlocks: [proText] },
    ordered_prompts: [
      ...aiGen.getFeixunFrontPrompts(),
      'world_info_before',
      'char_description',
      'world_info_after',
      { role: 'system', content: proText, _wuwaContext: true },
      'chat_history',
      { role: 'system', content: '飞讯格式规则：只用 <sms> 输出' },
      'user_input',
      ...aiGen.fxThinkingMessages(),
    ],
  };

  // 原描述为空时直接填入，并透传带确定 ID 的扫描 inject（由 cleanupInject 统一清理）
  const r1 = dispatch.buildUserPresetGenerateArgs(rawCfg, { hostWin: { SillyTavern: { getContext: () => env.ctx } }, generationId: 'g_chat_1' });
  assert.equal(r1.usedCharDescOverride, true);
  assert.equal(r1.isZeroContext, false);
  assert.equal(r1.generateArgs.preset_name, 'in_use');
  assert.equal(r1.generateArgs.max_chat_history, 20);
  assert.equal(r1.generateArgs.injects.length, 1);
  assert.equal(r1.generateArgs.injects[0].id, 'wuwa_scan_g_chat_1_0');
  assert.equal(r1.generateArgs.injects[0].position, 'none');
  assert.equal(r1.generateArgs.overrides.char_description, `<terminal_character_profiles>\n${proText}\n</terminal_character_profiles>`);
  assert.doesNotMatch(r1.generateArgs.user_input, /达妮娅设定/);
  assert.doesNotMatch(r1.generateArgs.user_input, /泉此方|konatan_planning/);
  assert.doesNotMatch(r1.generateArgs.user_input, /\{\{[^}]+\}\}/);
  assert.match(r1.generateArgs.user_input, /飞讯格式规则/);
  assert.match(r1.generateArgs.user_input, /在吗，达妮娅？/);
  assert.equal('temperature' in r1.generateArgs.custom_api, false);

  // 原描述非空时拼接在后面
  env.ctx.getCharacterCardFields = () => ({ description: '原角色卡描述' });
  const r2 = dispatch.buildUserPresetGenerateArgs(
    { ...rawCfg, custom_api: { apiurl: 'https://example.test/v1', temperature: 0.7 } },
    { hostWin: { SillyTavern: { getContext: () => env.ctx } }, generationId: 'g_chat_2' }
  );
  assert.match(r2.generateArgs.overrides.char_description, /^原角色卡描述\n\n<terminal_character_profiles>/);
  assert.equal(r2.generateArgs.custom_api.temperature, 0.7);
});

test('5. 极端魔改预设回退 depth:9999 + GENERATE_AFTER_DATA 提前清理 + 报错 finally 零残留', async () => {
  const listeners = new Map();
  const extremeCtx = {
    chatCompletionSettings: {
      stream_openai: false,
      prompt_order: [{ character_id: 100001, order: [
        { identifier: 'chatHistory', enabled: true },
        { identifier: 'charDescription', enabled: true },
      ] }],
    },
    extensionPrompts: {},
    eventTypes: { GENERATE_AFTER_DATA: 'generate_after_data' },
    eventSource: {
      once(ev, fn) { listeners.set(ev, fn); },
      removeListener(ev, fn) { if (listeners.get(ev) === fn) listeners.delete(ev); },
    },
  };
  let uninjectedIds = [];
  const hostWin = {
    SillyTavern: { getContext: () => extremeCtx },
    TavernHelper: { uninjectPrompts: (ids) => { uninjectedIds.push(...ids); for (const id of ids) delete extremeCtx.extensionPrompts[id]; } },
  };

  // (a) GENERATE_AFTER_DATA 触发提前清理（同时清理透传扫描 inject 与 depth:9999 静态兜底 inject）
  const res1 = dispatch.buildUserPresetGenerateArgs({
    max_chat_history: 12,
    user_input: '测试',
    injects: [{ role: 'system', content: '[forum_lore_scan] 今州', position: 'none', depth: 0, should_scan: true }],
    _wuwa_preset_meta: { taskKind: 'forum', staticBlocks: ['静态论坛设定'] },
    ordered_prompts: ['world_info_before', 'chat_history', 'user_input'],
  }, { hostWin, generationId: 'ext_1' });
  assert.equal(res1.usedCharDescOverride, false);
  assert.equal(res1.generateArgs.overrides, undefined);
  assert.equal(res1.generateArgs.injects.length, 2);
  assert.equal(res1.generateArgs.injects[0].id, 'wuwa_scan_ext_1_0');
  assert.equal(res1.generateArgs.injects[0].position, 'none');
  assert.deepEqual(res1.generateArgs.injects[1], {
    id: 'wuwa_pro_ext_1',
    position: 'in_chat',
    depth: 9999,
    role: 'system',
    content: '<terminal_character_profiles>\n静态论坛设定\n</terminal_character_profiles>',
  });
  extremeCtx.extensionPrompts['wuwa_scan_ext_1_0'] = { value: '[forum_lore_scan] 今州' };
  extremeCtx.extensionPrompts['wuwa_pro_ext_1'] = { value: '静态论坛设定' };
  listeners.get('generate_after_data')();
  assert.equal('wuwa_scan_ext_1_0' in extremeCtx.extensionPrompts, false);
  assert.equal('wuwa_pro_ext_1' in extremeCtx.extensionPrompts, false);
  assert.deepEqual(uninjectedIds, ['wuwa_scan_ext_1_0', 'wuwa_pro_ext_1']);

  // (b) 经 ai-client 抛错时 finally 兜底强清全部 inject 且不泄漏监听
  env.global.fx_global_config.use_builtin_preset = false;
  env.ctx = extremeCtx;
  uninjectedIds = [];
  globalThis.TavernHelper.uninjectPrompts = (ids) => {
    uninjectedIds.push(...ids);
    for (const id of ids) delete extremeCtx.extensionPrompts[id];
  };
  await assert.rejects(
    aiClient.invokeGenerateRaw({
      generation_id: 'ext_err',
      max_chat_history: 10,
      user_input: '测试报错清理',
      injects: [{ role: 'system', content: 'scan_floor', position: 'none', depth: 0, should_scan: true }],
      _wuwa_preset_meta: { taskKind: 'feixun_chat', staticBlocks: ['达妮娅Pro'] },
      ordered_prompts: ['world_info_before', 'chat_history', 'user_input'],
    }, {
      generateFn: async (args) => {
        for (const inj of args.injects) extremeCtx.extensionPrompts[inj.id] = { value: 'injected' };
        throw new Error('HTTP 502');
      },
    }),
    /HTTP 502/
  );
  assert.equal('wuwa_scan_ext_err_0' in extremeCtx.extensionPrompts, false);
  assert.equal('wuwa_pro_ext_err' in extremeCtx.extensionPrompts, false);
  assert.equal(listeners.size, 0);
  assert.deepEqual(uninjectedIds, ['wuwa_scan_ext_err_0', 'wuwa_pro_ext_err']);
});

test('6. 三条零世界书/零主聊天管线（summary / radio_bgm / oracle_plot）强制全套清空 overrides', () => {
  // (a) summary
  const sumRes = dispatch.buildUserPresetGenerateArgs({
    _wuwa_preset_meta: { taskKind: 'summary', staticBlocks: [], preserveUpdateVariable: false, preferContentTag: true },
    ordered_prompts: [
      ...aiGen.getFeixunFrontPrompts(),
      { role: 'user', content: '[系统任务：总结聊天记录]\n14:00 漂泊者: 明天去今州', _wuwaContext: true },
      { role: 'system', content: '<summary_rules>只输出一个 <content>摘要</content></summary_rules>' },
      ...aiGen.buildKonataB1Messages(),
      { role: 'assistant', content: prompts.KONATA_SUMMARY_PREFILL },
    ],
  }, { generationId: 'sum_1' });
  assert.equal(sumRes.isZeroContext, true);
  assert.deepEqual(sumRes.generateArgs.overrides, {
    chat_history: { prompts: [], with_depth_entries: false, author_note: '' },
    world_info_before: '', world_info_after: '', char_description: '',
    char_personality: '', scenario: '', persona_description: '', dialogue_examples: '',
  });
  assert.match(sumRes.generateArgs.user_input, /<terminal_request>[\s\S]*明天去今州[\s\S]*<\/terminal_request>/);
  assert.doesNotMatch(sumRes.generateArgs.user_input, /泉此方|konatan_planning/);

  // (b) radio_bgm（即使未透传 _wuwa_preset_meta 也能识别零世界书）
  const bgmPayload = radioHelpers.buildAutoBgmPromptPayloadHelper({
    ctx: { recentFloors: [{ id: 1, role: 'assistant', name: '今汐', text: '今州城下雪了。' }], statData: {} },
    getCatalog: () => ({ tracks: [{ id: 't1', title: '雪落今州', tags: ['静谧'] }], trackById: new Map() }),
    getCompactCatalog: () => [{ id: 't1', title: '雪落今州', tags: ['静谧'] }],
    getConfig: () => ({ autoBgmVocalPref: 'auto' }),
    audioEngine: null,
  });
  const bgmRes = dispatch.buildUserPresetGenerateArgs({
    ordered_prompts: bgmPayload.ordered_prompts,
    max_chat_history: 0,
  }, { generationId: 'bgm_1' });
  assert.equal(bgmRes.isZeroContext, true);
  assert.equal(bgmRes.generateArgs.overrides.world_info_before, '');
  assert.deepEqual(bgmRes.generateArgs.overrides.chat_history.prompts, []);
  assert.match(bgmRes.generateArgs.user_input, /雪落今州/);

  // (c) oracle_plot（透传神鱼对话历史到 overrides.chat_history.prompts 并保留 UpdateVariable）
  const hist = [{ role: 'user', content: '上一轮提问' }, { role: 'assistant', content: '上一轮神鱼回答' }];
  const oraRes = dispatch.buildUserPresetGenerateArgs({
    _wuwa_preset_meta: { taskKind: 'oracle_plot', staticBlocks: [], preserveUpdateVariable: true, historyPrompts: hist },
    ordered_prompts: [
      ...aiGen.getFeixunFrontPrompts(),
      ...hist,
      { role: 'user', content: '【投喂的世界书剧情大纲】第一章' },
      { role: 'user', content: '【本次任务】核对大纲并附 <UpdateVariable>' },
      ...aiGen.fxThinkingMessages(),
    ],
  }, { generationId: 'ora_1' });
  assert.equal(oraRes.isZeroContext, true);
  assert.deepEqual(oraRes.generateArgs.overrides.chat_history.prompts, hist);
  assert.match(oraRes.generateArgs.user_input, /正常保留/);
  assert.match(oraRes.generateArgs.user_input, /<terminal_request>[\s\S]*核对大纲[\s\S]*<\/terminal_request>/);
});

test('7. sanitizeExternalPresetOutput: 成对与半截思考块、11 类面板块、UpdateVariable 与 content 抽取', () => {
  // 半截 Claude prefill + 面板 + UpdateVariable
  const raw1 = [
    '这里是 Claude prefill 后继续写的思考过程...\n</thought>',
    '<analysis>额外分析</analysis>',
    '<sms>今晚八点老地方见。</sms>',
    '<choices>1. 去赴约\n2. 拒绝</choices>',
    '<status>HP: 100</status>',
    '<turing_weather>晴</turing_weather>',
    '<UpdateVariable>_.set("世界.时间", "20:00")</UpdateVariable>',
    '<StatusPlaceHolderImpl/>',
  ].join('\n');
  assert.equal(dispatch.sanitizeExternalPresetOutput(raw1), '<sms>今晚八点老地方见。</sms>');

  // 神鱼保留 UpdateVariable，但仍剥离思考和面板
  const rawOracle = '半截推理</reasoning>\n剧情正常。\n<UpdateVariable>_.set("a", 1)</UpdateVariable>\n<selection>选项</selection>';
  assert.equal(
    dispatch.sanitizeExternalPresetOutput(rawOracle, { preserveUpdateVariable: true }),
    '剧情正常。\n<UpdateVariable>_.set("a", 1)</UpdateVariable>'
  );

  // 总结模式优先抽首个 <content> 内部正文，且先剥 <think>/<thinking> 防误抽思考内示例
  const rawSummary = '<think>示例：<content>假摘要</content></think>\n<thought>整理中</thought>好的，以下是摘要：<content>漂泊者与秧秧约定明日集合。</content>\n<summary>额外总结面板</summary><math>1+1</math>';
  assert.equal(
    dispatch.sanitizeExternalPresetOutput(rawSummary, { preferContentTag: true }),
    '漂泊者与秧秧约定明日集合。'
  );

  // 神鱼 <UpdateVariable> 内含 <Analysis>...</Analysis> 或漏开标签 </Analysis> 时不误伤正文与更新块
  const rawOracleAnalysis = '当前剧情推进正常。\n<UpdateVariable>\n<Analysis>核对地点变化</Analysis>\n<JSONPatch>[{"op":"replace","path":"/世界/地点","value":"今州"}]</JSONPatch>\n</UpdateVariable>';
  assert.equal(
    dispatch.sanitizeExternalPresetOutput(rawOracleAnalysis, { preserveUpdateVariable: true }),
    rawOracleAnalysis
  );
  const rawOracleHalfClose = '当前剧情推进正常。\n<UpdateVariable>\n字段思考</Analysis>\n<JSONPatch>[]</JSONPatch>\n</UpdateVariable>';
  assert.equal(
    dispatch.sanitizeExternalPresetOutput(rawOracleHalfClose, { preserveUpdateVariable: true }),
    rawOracleHalfClose
  );

  // 半截思考标签仅在首个正文/结构标签前触发，绝不清空已开始的 <sms> 正文
  const rawLateStrayClose = '<sms>已开始的正文</sms>\n漏写开标签</analysis>';
  assert.equal(dispatch.sanitizeExternalPresetOutput(rawLateStrayClose), '<sms>已开始的正文</sms>\n漏写开标签');
  const rawHalfThinking = '半截原生思考</thinking>\n<sms>真正回复</sms>';
  assert.equal(dispatch.sanitizeExternalPresetOutput(rawHalfThinking), '<sms>真正回复</sms>');
});

test('8. 关闭内置预设分流：彻底跳过 shieldGenerateConfig（不登记指纹、不误删外部主预设 tools）', async () => {
  env.global.fx_global_config.use_builtin_preset = false;
  env.global.fx_global_config.jb_enhance = true;

  let markersDuringFlight = -1;
  let externalToolsAfterHook = null;
  const res = await aiClient.requestAi({
    maxAttempts: 1,
    userInput: '你好呀',
    maxChatHistory: 10,
    orderedPrompts: [
      ...aiGen.getFeixunFrontPrompts(),
      'world_info_before',
      'chat_history',
      'user_input',
      ...aiGen.fxThinkingMessages(),
    ],
    generateFn: async (args) => {
      markersDuringFlight = shield.getInFlightMarkers().size;
      // 模拟酒馆发送前触发 CHAT_COMPLETION_SETTINGS_READY，且外部主预设已挂上 response_body 工具
      const outgoing = {
        messages: [{ role: 'user', content: args.user_input }],
        tools: [{ type: 'function', function: { name: 'response_body' } }],
        tool_choice: 'auto',
      };
      shield.handleTerminalShieldSettingsReady(outgoing);
      externalToolsAfterHook = outgoing.tools;
      return '半截思考</thought>\n<sms>没被删工具！</sms><choices>1.A</choices>';
    },
  });

  assert.equal(res.ok, true);
  assert.equal(markersDuringFlight, 0);
  assert.equal(externalToolsAfterHook.length, 1);
  assert.equal(externalToolsAfterHook[0].function.name, 'response_body');
  assert.equal(env.rawCalls.length, 0);
  assert.equal(res.visibleText, '<sms>没被删工具！</sms>');
});

test('9. 主连接流式跟随（P0 修复）与内置图灵模式适配', async () => {
  // (a) 关闭内置预设 + 酒馆主连接：跟随 stream_openai
  env.global.fx_global_config.use_builtin_preset = false;
  env.ctx.chatCompletionSettings.stream_openai = true;
  let seenStream = null;
  await aiClient.requestAi({
    maxAttempts: 1,
    shouldStream: false, // 模拟历史硬编码 false（如 radio-auto-bgm）
    userInput: 'hi',
    generateFn: async (args) => { seenStream = args.should_stream; return 'ok'; },
  });
  assert.equal(seenStream, true);

  env.ctx.chatCompletionSettings.stream_openai = false;
  await aiClient.requestAi({
    maxAttempts: 1,
    userInput: 'hi',
    generateFn: async (args) => { seenStream = args.should_stream; return 'ok'; },
  });
  assert.equal(seenStream, false);

  // (b) 内置预设 + 图灵模式 + 酒馆主连接：跟随 stream_openai，跳过 PLANNING_PREFILL，不报错规划未闭合
  env.global.fx_global_config.use_builtin_preset = true;
  env.global.fx_global_config.auto_adapt_model = false;
  env.global.fx_global_config.jb_enhance = true;
  env.global.fx_global_config.jb_enhance_options = {
    tool_call: true,
    tool_call_mode: 'turing',
    tool_call_output: false,
    random_perturb: false,
    keyword_replace: false,
  };
  env.ctx.chatCompletionSettings.stream_openai = true;

  const turingMsgs = aiGen.fxThinkingMessages();
  const expectedTuringT5 = dispatch.getTuringPromptText('t5');
  assert.equal(turingMsgs.at(-1).role, 'user');
  assert.equal(turingMsgs.at(-1).content, expectedTuringT5);
  assert.notEqual(turingMsgs.at(-1).content, prompts.KONATA_NATIVE_T5_PROMPT);
  assert.equal(turingMsgs.some((m) => m.content === prompts.KONATA_NATIVE_T5_PROMPT), false);
  assert.equal(turingMsgs.some((m) => m.content === prompts.KONATA_TURING_TOOL_CALL_FORMAT), true);
  assert.equal(turingMsgs.some((m) => m.content === prompts.KONATA_PLANNING_PREFILL), false);
  if (prompts.KONATA_TURING_T5_PROMPT) {
    assert.equal(turingMsgs.at(-1).content, prompts.KONATA_TURING_T5_PROMPT);
  }

  // 关闭内置预设时，图灵模式尾部（含 KONATA_TURING_T5_PROMPT）会被干净剥离，不污染主预设 user_input
  const strippedTuring = dispatch.buildUserPresetGenerateArgs({
    max_chat_history: 10,
    user_input: '测试图灵模板剥离',
    ordered_prompts: ['world_info_before', 'chat_history', 'user_input', ...turingMsgs],
  }, { generationId: 'turing_strip_1' });
  assert.doesNotMatch(strippedTuring.generateArgs.user_input, /response_body|konatan_planning~|小此的创作思考开始啦/);

  // 总结在图灵模式下也使用 KONATA_TURING_SUMMARY_TOOL_CALL_TAIL（跳过 KONATA_SUMMARY_PREFILL）
  const tChunk = [{ globalMsgId: 'tm1', msgId: 'No.001', senderName: '漂泊者', content: '明天出发', gameTime: '今天', isUser: true }];
  env.chat.feixun_logs.炽霞 = tChunk;
  globalThis.generateRaw = async (cfg) => {
    env.rawCalls.push(cfg);
    return '<content>漂泊者约定明天出发。</content>';
  };
  const tSum = await summary.fxExecuteSummaryChunk('炽霞', tChunk, () => false);
  assert.equal(tSum.ok, true);
  assert.equal(env.rawCalls.at(-1).ordered_prompts.at(-1).role, 'user');
  assert.equal(env.rawCalls.at(-1).ordered_prompts.at(-1).content, prompts.KONATA_TURING_SUMMARY_TOOL_CALL_TAIL);

  let rawStream = null;
  let hadMeta = null;
  const turingRes = await aiClient.requestAi({
    maxAttempts: 1,
    orderedPrompts: ['world_info_before', 'chat_history', 'user_input', ...turingMsgs],
    _wuwa_preset_meta: { taskKind: 'feixun_chat', staticBlocks: [] },
    generateRawFn: async (cfg) => {
      rawStream = cfg.should_stream;
      hadMeta = '_wuwa_preset_meta' in cfg;
      return '<sms>图灵模式直出正文</sms>';
    },
  });
  assert.equal(turingRes.ok, true);
  assert.equal(rawStream, true);
  assert.equal(hadMeta, false);
  assert.equal(turingRes.visibleText, '<sms>图灵模式直出正文</sms>');

  // (c) 开启自定义 API 时以自定义 API 的 should_stream 为准，不跟随 stream_openai
  env.global.fx_global_config.fx_custom_api = {
    enabled: true,
    apiurl: 'https://custom.test/v1',
    model: 'test',
    source: 'openai',
    temperature: 1,
    should_stream: false,
  };
  env.ctx.chatCompletionSettings.stream_openai = true;
  let customStream = null;
  await aiClient.requestAi({
    maxAttempts: 1,
    orderedPrompts: turingMsgs,
    generateRawFn: async (cfg) => { customStream = cfg.should_stream; return 'ok'; },
  });
  assert.equal(customStream, false);
});

test('10. 归档总结与悬赏/动态/聊天管线端到端对接验证', async () => {
  // 归档总结在关闭内置预设下走 generate 并正确提取 <content>
  env.global.fx_global_config.use_builtin_preset = false;
  const chunk = [{ globalMsgId: 'm1', msgId: 'No.001', senderName: '漂泊者', content: '明天去今州集合', gameTime: '今天', isUser: true }];
  env.chat.feixun_logs.秧秧 = chunk;
  globalThis.TavernHelper.generate = async (args) => {
    env.presetCalls.push(args);
    return '<thought>梳理要点</thought>摘要如下：<content>漂泊者约定明天去今州集合。</content><choices>1. 好的</choices>';
  };
  const sumResult = await summary.fxExecuteSummaryChunk('秧秧', chunk, () => false);
  assert.equal(sumResult.ok, true);
  assert.equal(env.chat.fx_summaries.秧秧[0].content, '漂泊者约定明天去今州集合。');
  assert.equal(env.presetCalls.at(-1).overrides.world_info_before, '');
  assert.deepEqual(env.presetCalls.at(-1).overrides.chat_history.prompts, []);

  // 悬赏 buildBountyGenerateConfig 附带 _wuwa_preset_meta.staticBlocks
  const bountyCfg = bountyHelpers.buildBountyGenerateConfig({
    taskId: 'b1',
    prompt: '生成委托',
    injects: [],
    batchProBlock: '委托参考角色Pro',
  });
  assert.deepEqual(bountyCfg._wuwa_preset_meta, { taskKind: 'bounty', staticBlocks: ['委托参考角色Pro'] });

  // 动态 loadBatchProEntries 在关闭内置预设时跳过已启用条目
  globalThis.TavernHelper.getCharLorebooks = async () => ({ primary: 'WB', additional: [] });
  globalThis.TavernHelper.getLorebookEntries = async () => [
    { comment: '达妮娅 [Pro]', content: '达妮娅Pro', enabled: false },
    { comment: '琳奈 [Pro]', content: '琳奈Pro', enabled: true },
  ];
  wbEjs.invalidateWorldbookCache();
  const proText = await moments.loadBatchProEntries(['达妮娅', '琳奈']);
  assert.equal(proText, '达妮娅Pro');

  // 关闭内置预设时 fxTailNoise 返回空，电台 BGM 不再附带 shield 注释
  env.global.fx_global_config.jb_enhance = true;
  env.global.fx_global_config.jb_enhance_options = { tool_call: true, tool_call_mode: 'langchao', random_perturb: true, keyword_replace: true };
  assert.equal(aiGen.fxTailNoise(), '');

  // 关闭内置预设且宿主无 TavernHelper.generate 时，summary-engine 视为 fatal 立即中止
  globalThis.TavernHelper = {};
  const fatalRes = await summary.fxExecuteSummaryChunk('秧秧', chunk, () => false);
  assert.deepEqual(fatalRes, { ok: false, fatal: true });
});
