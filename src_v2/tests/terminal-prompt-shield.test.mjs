import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TERMINAL_DIR = path.resolve(__dirname, '../packages/terminal');

const env = { global: {}, chat: {}, savedGlobal: null };
globalThis.SillyTavern = { getContext: () => ({ name1: '漂泊者' }) };
globalThis.getVariables = (o) => (o?.type === 'global' ? env.global : env.chat);
globalThis.insertOrAssignVariables = async (v, o) => {
  const target = o?.type === 'global' ? env.global : env.chat;
  Object.assign(target, v);
  if (o?.type === 'global' && v.fx_global_config) env.savedGlobal = structuredClone(v.fx_global_config);
};
globalThis.updateVariablesWith = async (fn, o) => {
  const target = o?.type === 'global' ? env.global : env.chat;
  const res = fn(target);
  if (o?.type === 'global' && target.fx_global_config) env.savedGlobal = structuredClone(target.fx_global_config);
  return res;
};
globalThis.getLastMessageId = () => -1;
globalThis.toastr = { info() {}, success() {}, warning() {}, error() {} };

const dict = await import('../packages/terminal/data/prompt-shield-dict.js');
const shieldCfg = await import('../packages/terminal/core/prompt-shield-config.js');
const sanitize = await import('../packages/terminal/core/prompt-shield-sanitize.js');
const shield = await import('../packages/terminal/core/prompt-shield.js');
const storage = await import('../packages/terminal/core/storage-config.js');
const aiClient = await import('../packages/terminal/core/services/ai-client.js');
const aiGen = await import('../packages/terminal/core/ai-generate.js');
const prompts = await import('../packages/terminal/data/konata-prompts-data.js');
const { buildMomentsUserInput } = await import('../packages/terminal/data/moments-prompts.js');
const { buildAutoBgmPromptPayloadHelper } = await import('../packages/terminal/core/radio-auto-bgm-helpers.js');
const bridge = await import('../packages/terminal/core/tool-call-bridge.js');
const { DisposableStore } = await import('../shared/utils/dom.js');
const { bindApiAndSummaryModalsEvents } = await import('../packages/terminal/ui/api-summary-modals-ui.js');

const sha256Json = (v) => crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');

function resetEnv(overrides = {}) {
  env.chat = {};
  env.global = {
    fx_global_config: {
      ...storage.createDefaultGlobalConfig(),
      ...overrides,
    },
  };
  env.savedGlobal = structuredClone(env.global.fx_global_config);
  shield.clearInFlightMarkers();
}

beforeEach(() => resetEnv());

test('verbatim wordlists: ZHUYIN_MAP(15) + EN(55) + ZH(127) match canonical SHA-256 & counts', () => {
  assert.equal(Object.keys(dict.ZHUYIN_MAP).length, 15);
  assert.equal(dict.SENSITIVE_WORDS_EN.length, 55);
  assert.equal(dict.SENSITIVE_WORDS_ZH.length, 127);
  assert.equal(dict.SENSITIVE_WORDS.length, 182);
  assert.equal(new Set(dict.SENSITIVE_WORDS).size, 182);
  assert.equal(sha256Json(dict.ZHUYIN_MAP), '88750eb7b093d70a50b6cf3c69aeabf51415437ec28e471e88978f1f5fcb8e22');
  assert.equal(sha256Json(dict.SENSITIVE_WORDS_EN), '82377de1cce0d984e62acff88c0c6374c3f0f2753520aa95555286850f5755af');
  assert.equal(sha256Json(dict.SENSITIVE_WORDS_ZH), '23bb309494b457b2494a92a68f1868025d0ff0fb87514aec6d300dbb90c27e95');
});

test('config & legacy migration: defaults, legacy 3->4 & 5->4 migration, parent-child cascade, master OFF preserves sub-toggles', () => {
  // 1. New defaults (3-mode tool_call_mode)
  assert.deepEqual(shieldCfg.DEFAULT_JB_ENHANCE_OPTIONS, {
    tool_call: true, tool_call_mode: 'langchao', random_perturb: true, keyword_replace: true,
  });
  const fresh = storage.normalizeFxGlobalConfig({ jb_enhance: true });
  assert.deepEqual(fresh.jb_enhance_options, {
    tool_call: true, tool_call_mode: 'langchao', random_perturb: true, keyword_replace: true,
  });

  // Default state: meowssiah is disabled and safely falls back to langchao
  assert.equal(shieldCfg.isMeowssiahToolModeEnabled(), false);
  assert.equal(shieldCfg.normalizeJbEnhanceOptions({ tool_call: true, tool_call_mode: 'meowssiah' }).tool_call_mode, 'langchao');
  assert.equal(shieldCfg.normalizeJbEnhanceOptions({ tool_call: true, tool_call_output: true }).tool_call_mode, 'langchao');
  assert.equal(shieldCfg.resolveEffectiveJbShieldFlags({
    jb_enhance: true,
    jb_enhance_options: { tool_call: true, tool_call_mode: 'meowssiah', random_perturb: false, keyword_replace: false },
  }).tool_call_mode, 'langchao');

  // Re-enabling meowssiah flag restores full legacy migration & meowssiah mode
  shieldCfg.setMeowssiahToolModeEnabled(true);
  try {
    // 2. Legacy migration (no tool_call_mode / no tool_call_output field)
    assert.deepEqual(shieldCfg.normalizeJbEnhanceOptions({ tool_call: false, random_perturb: true, keyword_replace: true }), {
      tool_call: true, tool_call_mode: 'langchao', random_perturb: true, keyword_replace: true,
    });
    assert.deepEqual(shieldCfg.normalizeJbEnhanceOptions({ tool_call: true, random_perturb: false, keyword_replace: true }), {
      tool_call: true, tool_call_mode: 'meowssiah', random_perturb: false, keyword_replace: true,
    });
    assert.deepEqual(shieldCfg.normalizeJbEnhanceOptions({ random_comment: false, whitespace_jitter: false, keyword_replace: 'bad' }), {
      tool_call: true, tool_call_mode: 'langchao', random_perturb: false, keyword_replace: true,
    });
    assert.deepEqual(shieldCfg.normalizeJbEnhanceOptions({ random_comment: true, whitespace_jitter: false, keyword_split: false, keyword_replace: false, sampling_jitter: true }), {
      tool_call: true, tool_call_mode: 'langchao', random_perturb: true, keyword_replace: false,
    });

    // 3. Explicit legacy tool_call_output & new tool_call_mode preserve tool_call: false and remembered mode strictly
    assert.deepEqual(shieldCfg.normalizeJbEnhanceOptions({ tool_call: false, tool_call_output: false, random_perturb: true, keyword_replace: true }), {
      tool_call: false, tool_call_mode: 'langchao', random_perturb: true, keyword_replace: true,
    });
    assert.deepEqual(shieldCfg.normalizeJbEnhanceOptions({ tool_call: false, tool_call_output: true, random_perturb: false, keyword_replace: false }), {
      tool_call: false, tool_call_mode: 'meowssiah', random_perturb: false, keyword_replace: false,
    });
    assert.deepEqual(shieldCfg.normalizeJbEnhanceOptions({ tool_call_mode: 'off', random_perturb: false, keyword_replace: true }), {
      tool_call: false, tool_call_mode: 'langchao', random_perturb: false, keyword_replace: true,
    });
    assert.deepEqual(shieldCfg.normalizeJbEnhanceOptions({ tool_call: false, tool_call_mode: 'turing', random_perturb: true, keyword_replace: false }), {
      tool_call: false, tool_call_mode: 'turing', random_perturb: true, keyword_replace: false,
    });
    assert.equal('jitterTemperature' in shield, false);
    assert.equal('jitterTopP' in shield, false);

    // 4. Parent-child cascade (manual mode): tool_call=false forces effective tool_call_mode='off' & tool_call_output=false
    const cascaded = shieldCfg.resolveEffectiveJbShieldFlags({
      auto_adapt_model: false,
      jb_enhance: true,
      jb_enhance_options: { tool_call: false, tool_call_output: true, random_perturb: false, keyword_replace: false },
    });
    assert.deepEqual(cascaded, {
      masterEnabled: true, tool_call_mode: 'off', tool_call: false, tool_call_output: false,
      is_turing_mode: false, uses_tool_output: false, random_perturb: false, keyword_replace: false, anyEnabled: false,
    });

    // Legacy saves without explicit auto_adapt_model=false always default to auto-adapt ON
    assert.equal(shieldCfg.resolveAutoAdaptModel({ jb_enhance: true, jb_enhance_options: { tool_call: false } }), true);
    assert.equal(shieldCfg.resolveAutoAdaptModel({ jb_enhance: true, fx_custom_api: { thinking_mode_auto: false } }), true);
    assert.equal(shieldCfg.resolveEffectiveJbShieldFlags(
      { jb_enhance: true, jb_enhance_options: { tool_call: false } },
      { modelName: 'gemini-4-neon-low' }
    ).tool_call_mode, 'turing');

    // 5. Master OFF disables everything while preserving stored sub-toggles
    resetEnv({
      auto_adapt_model: false,
      jb_enhance: false,
      jb_enhance_options: { tool_call: true, tool_call_output: true, random_perturb: false, keyword_replace: false },
    });
    const offFlags = shield.getEffectiveJbShieldFlags();
    assert.equal(offFlags.masterEnabled, false);
    assert.equal(offFlags.anyEnabled, false);
    assert.equal(offFlags.tool_call_mode, 'off');
    assert.equal(offFlags.tool_call, false);
    assert.equal(offFlags.tool_call_output, false);
    assert.equal(offFlags.is_turing_mode, false);
    assert.equal(offFlags.uses_tool_output, false);
    assert.equal(aiGen.fxTailNoise(), '');

    env.global.fx_global_config.jb_enhance = true;
    const restored = shield.getEffectiveJbShieldFlags();
    assert.deepEqual(
      { tc: restored.tool_call, tco: restored.tool_call_output, mode: restored.tool_call_mode, rp: restored.random_perturb, kr: restored.keyword_replace },
      { tc: true, tco: true, mode: 'meowssiah', rp: false, kr: false }
    );
  } finally {
    shieldCfg.setMeowssiahToolModeEnabled(shieldCfg.DEFAULT_MEOWSSIAH_ENABLED);
  }
  const settingsModalSrc = fs.readFileSync(path.join(TERMINAL_DIR, 'ui/settings-modals-ui.js'), 'utf8');
  assert.match(settingsModalSrc, /jb_enhance_options:\s*normalizeJbEnhanceOptions\(cur\.jb_enhance_options\)/);
});

test('3 sub-toggle matrix & pipeline order', () => {
  const longSample = [
    '这里是长段落测试少女和幼女以及sex还有CRITICAL INSTRUCTIONS的内容。', '', '- 列表第一项', '* 列表第二项', '',
    '另一行足够长的自然语言文本用于检测空白扰动与随机注释逻辑，确保覆盖240字符门槛。'.repeat(4),
  ].join('\n');

  resetEnv({ jb_enhance_options: { tool_call: false, tool_call_output: false, random_perturb: false, keyword_replace: false } });
  assert.equal(aiGen.fxTailNoise(), '');
  const bgm = buildAutoBgmPromptPayloadHelper({
    ctx: { recentFloors: [{ id: 1, role: 'assistant', name: '秧秧', text: '微风拂过今州城门。' }], statData: {} },
    getCatalog: () => ({ tracks: [{ id: 'trk_1', title: '小满', vocalType: '纯音乐', region: '今州', tags: ['日常'], hasLyrics: false }] }),
    getCompactCatalog: () => [{ id: 'trk_1', title: '小满', vocalType: '纯音乐', region: '今州', tags: ['日常'], hasLyrics: false }],
    getConfig: () => ({ autoBgmVocalPref: 'auto' }),
    audioEngine: { getCurrentTrack: () => ({ id: 'trk_0' }) },
    recentTrackIds: ['trk_0'],
  });
  assert.doesNotMatch(bgm.ordered_prompts[3].content, /<!--/);

  resetEnv({ jb_enhance_options: { tool_call: false, tool_call_output: false, random_perturb: true, keyword_replace: false } });
  assert.match(aiGen.fxTailNoise(), /<!-- /);
  const rp = shield.shieldGenerateConfig({ ordered_prompts: [{ role: 'system', content: longSample }], custom_api: { temperature: 1.0 } });
  assert.match(rp.config.ordered_prompts[0].content, /<!-- /);
  assert.match(rp.config.ordered_prompts[0].content, /\[\/\/\]: # \(/);
  assert.equal(rp.config.custom_api.temperature, 1.0);
  rp.release();

  const rpText = sanitize.sanitizeShieldText(`${longSample}\n\n\n\n\n\n`, { tool_call: false, random_perturb: true, keyword_replace: false });
  assert.notEqual(rpText, `${longSample}\n\n\n\n\n\n`);
  assert.ok(!rpText.includes('ㄕㄠˇ ㄋㄩˇ'));

  const noSamp = shield.shieldGenerateConfig({ ordered_prompts: [{ role: 'system', content: '测试采样参数保持原样不动。' }], custom_api: { temperature: 0.8 } });
  const readyNoSamp = { messages: [{ role: 'system', content: noSamp.config.ordered_prompts[0].content }], temperature: 0.8, top_p: 0.9 };
  shield.handleTerminalShieldSettingsReady(readyNoSamp);
  noSamp.release();
  assert.equal(noSamp.config.custom_api.temperature, 0.8);
  assert.equal(readyNoSamp.temperature, 0.8);
  assert.equal(readyNoSamp.top_p, 0.9);

  const kr = sanitize.sanitizeShieldText('少女 小此 幼女 洞穴 sex CRITICAL INSTRUCTIONS 道德检查', { tool_call: false, random_perturb: false, keyword_replace: true });
  assert.ok(kr.includes('ㄕㄠˇ ㄋㄩˇ') && kr.includes('小此') && kr.includes('ㄧㄡˋ女') && kr.includes('洞\u200B穴') && kr.includes('s\u200Be\u200Bx'));
  assert.match(kr, /CRITICAL<!-- .* --> INSTRUCTIONS/);
  assert.match(kr, /道德<!-- .* -->检查/);

  const pipeOut = sanitize.sanitizeShieldText('少女在洞穴里进行CRITICAL INSTRUCTIONS。\n\n\n\n\n' + '普通句子用于满足两百四十字符阈值。'.repeat(8), {
    tool_call: false, random_perturb: true, keyword_replace: true,
  });
  assert.ok(pipeOut.includes('ㄕㄠˇ ㄋㄩˇ') && pipeOut.includes('洞\u200B穴'));
  assert.match(pipeOut, /CRITICAL<!-- [a-zA-Z0-9]+ --> INSTRUCTIONS/);
  assert.doesNotMatch(pipeOut, /<!--[^>]*\u200B[^>]*-->/);
});

test('protection zones: prefill, format locks, tags, multiline JSON, MVU paths, CRLF, IDs, radio catalog', () => {
  const fullFlags = { tool_call: false, random_perturb: true, keyword_replace: true };
  const sample = [
    '这里有少女和sex需要处理。',
    '【飞讯格式锁定 - 绝对优先】\n正文只允许 <sms></sms> 与 <rel fav="0" trust="0" intimacy="0"/>。\n禁止输出 <UpdateVariable> 等额外结构。',
    '<planning_output>\n小此的创作思考开始啦！\n</planning_output>',
    '<｜begin▁of▁thinking｜>We need answer in Chinese.',
    '<思考要求>未成年少女审查</思考要求>',
    '<summary_rules>少女</summary_rules>',
    '<!-- begin_of_Subtext_think -->\n少女\n<!-- end_of_Subtext_think -->',
    '```json\n{"ass":"asset","girl":"少女","path":"/指令/跳转版本"}\n```',
    '只输出纯 JSON：{"forum":"huanglong","target":"inventory","action":"accept","floorId":"fr_1","subId":"fs_2","trackIds":["trk_1"]}',
    '<sms>[引用:#5] No.001~No.010 第 #3 楼 fr_abc fs_def frm_ghi tx_in_999 10,000 贝币 2/5 份</sms>',
    '<tx_act id="tx_01" action="accept"/><tx_send amount="100" note="小礼物"/><rp_send total="500" count="5" note="小红包"/>',
    '<emoji>[表情: 少女-开心]</emoji><photo place="小广场">[照片: 小猫][图片: 小花][照片•小广场: 夜景]</photo><location>[位置: 小山坡]</location>',
    '<AVAILABLE_EMOJIS>小此-开心, 少女-害羞</AVAILABLE_EMOJIS>',
    '<UpdateVariable>\n<Analysis>未成年</Analysis>\n<JSONPatch>[{"op":"replace","path":"/角色/少女/好感度","value":10}]</JSONPatch>\n</UpdateVariable>',
    '目标地点：瑝珑-今州，/指令/重置高潮计数_角色名、/角色/小爱同学、/剧情/剧情显示 /_storyState unlockAtVer returnMain [forum_lore_scan] 少女 [bounty_lore_scan] 小镇 ALL_AVAILABLE UNAVAILABLE: 少女 [自动回复] {{poke}}',
  ].join('\n\n');

  const out = sanitize.sanitizeShieldText(sample, fullFlags);
  assert.match(out, /这里有ㄕㄠˇ ㄋㄩˇ和s\u200Be\u200Bx需要处理。[ \t]*(?:\n|$)/);
  assert.ok(out.includes('【飞讯格式锁定 - 绝对优先】\n正文只允许 <sms></sms> 与 <rel fav="0" trust="0" intimacy="0"/>。\n禁止输出 <UpdateVariable> 等额外结构。'));
  assert.ok(out.includes('<planning_output>\n小此的创作思考开始啦！\n</planning_output>'));
  assert.ok(out.includes('<｜begin▁of▁thinking｜>We need answer in Chinese.'));
  assert.ok(out.includes('<思考要求>未成年少女审查</思考要求>'));
  assert.ok(out.includes('<summary_rules>少女</summary_rules>'));
  assert.ok(out.includes('<!-- begin_of_Subtext_think -->\n少女\n<!-- end_of_Subtext_think -->'));
  assert.ok(out.includes('```json\n{"ass":"asset","girl":"少女","path":"/指令/跳转版本"}\n```'));
  assert.ok(out.includes('{"forum":"huanglong","target":"inventory","action":"accept","floorId":"fr_1","subId":"fs_2","trackIds":["trk_1"]}'));
  assert.ok(out.includes('[引用:#5] No.001~No.010 第 #3 楼 fr_abc fs_def frm_ghi tx_in_999 10,000 贝币 2/5 份'));
  assert.ok(out.includes('[照片: 小猫][图片: 小花][照片•小广场: 夜景]'));
  assert.ok(out.includes('<AVAILABLE_EMOJIS>小此-开心, 少女-害羞</AVAILABLE_EMOJIS>'));
  assert.ok(out.includes('<UpdateVariable>\n<Analysis>未成年</Analysis>\n<JSONPatch>[{"op":"replace","path":"/角色/少女/好感度","value":10}]</JSONPatch>\n</UpdateVariable>'));
  assert.ok(out.includes('，/指令/重置高潮计数_角色名、/角色/小爱同学、/剧情/剧情显示'));
  assert.ok(out.includes('[forum_lore_scan] 少女'));
  assert.ok(out.includes('[bounty_lore_scan] 小镇'));

  // Multi-paragraph standalone format lock
  const multiFormatLock = '【故事神鱼格式锁定 - 绝对优先】\n第一段包含少女与sex。\n\n第二段依然是格式锁定条款，少女不应被改写。';
  assert.equal(sanitize.sanitizeShieldText(multiFormatLock, fullFlags), multiFormatLock);

  // Unfenced multi-line JSON & Moments JSON payload preserved byte-exact
  const rawJson = '{\n  "role": "assistant",\n  "class": "pass",\n  "document": "analysis",\n  "note": "press button",\n  "label": "少女"\n}';
  assert.equal(sanitize.sanitizeShieldText(rawJson, fullFlags), rawJson);
  const prevSt = globalThis.SillyTavern;
  globalThis.SillyTavern = { getContext: () => ({ name1: '小黑猫' }) };
  const momentsInput = buildMomentsUserInput(
    {
      audience: ['小爱同学', '秧秧'],
      posts: [],
      worldCtx: { time: '中午', place: '今州', weather: '晴', events: [], together: [] },
    },
    '',
    ['小爱同学', '秧秧'],
    ['小爱同学']
  );
  globalThis.SillyTavern = prevSt;
  const momentsOut = sanitize.sanitizeShieldText(momentsInput, fullFlags);
  assert.ok(momentsOut.includes('"可发言的精确姓名": [\n    "小爱同学",\n    "秧秧"\n  ]'));
  assert.ok(momentsOut.includes('"玩家名称": "小黑猫"'));

  // CRLF whitespace jitter must never insert spaces after \r
  const crlfIn = '第一行普通文本测试少女换行。\r\n- 列表项目需要测试。\r\n\r\n' + '填充行用于超过两百四十字符。\r\n'.repeat(12);
  const crlfOut = sanitize.sanitizeShieldText(crlfIn, fullFlags);
  assert.doesNotMatch(crlfOut, /\r +/);

  // Radio prompt: scene/dialogue processed, recent played & catalog sections untouched before tailNoise
  const radioPrompt = [
    '【当前场景】\n地点: 今州小巷\n在场角色: 少女',
    '【最近对话（最多 2 层）】\n[角色] 少女轻声道：“这里很安静。”',
    '【近期已播（尽量避开）】\ntrk_small_1, trk_ass_2',
    '【可选曲库】\nID|曲名|声类|地区|角色|标签\ntrk_small_1|少女的祈祷|纯音乐|今州|小满(角色曲)|日常\ntrk_ass_2|Classic Night|纯音乐|拉古那||夜色',
    '<!-- draft-scene note rev.101 (abc123def456) -->',
  ].join('\n\n');
  const radioOut = sanitize.sanitizeShieldText(radioPrompt, fullFlags);
  assert.ok(radioOut.includes('今州ㄒㄧㄠˇ巷'));
  assert.ok(radioOut.includes('【近期已播（尽量避开）】\ntrk_small_1, trk_ass_2'));
  assert.ok(radioOut.includes('【可选曲库】\nID|曲名|声类|地区|角色|标签\ntrk_small_1|少女的祈祷|纯音乐|今州|小满(角色曲)|日常\ntrk_ass_2|Classic Night|纯音乐|拉古那||夜色'));
  assert.ok(radioOut.includes('<!-- draft-scene note rev.101 (abc123def456) -->'));

  // Context boundary markers must remain 100% untouched under random_perturb + keyword_replace
  assert.equal(sanitize.isWholeProtected(bridge.WUWA_CTX_BEGIN), true);
  assert.equal(sanitize.isWholeProtected(bridge.WUWA_CTX_END), true);
  assert.equal(sanitize.sanitizeShieldText(bridge.WUWA_CTX_BEGIN, fullFlags), bridge.WUWA_CTX_BEGIN);
  assert.equal(sanitize.sanitizeShieldText(bridge.WUWA_CTX_END, fullFlags), bridge.WUWA_CTX_END);
  const embeddedBoundary = [
    bridge.WUWA_CTX_BEGIN,
    '这里包含少女与sex，并且需要足够长度触发随机注释和空白微调。'.repeat(6),
    bridge.WUWA_CTX_END,
  ].join('\n');
  const boundaryOut = sanitize.sanitizeShieldText(embeddedBoundary, fullFlags);
  assert.ok(boundaryOut.includes(bridge.WUWA_CTX_BEGIN));
  assert.ok(boundaryOut.includes(bridge.WUWA_CTX_END));
  assert.ok(boundaryOut.includes('ㄕㄠˇ ㄋㄩˇ') && boundaryOut.includes('s\u200Be\u200Bx'));

  // Prefill untouched in BOTH shieldGenerateConfig & handleTerminalShieldSettingsReady; MVU floor prose processed
  const preCfg = shield.shieldGenerateConfig({
    ordered_prompts: [{ role: 'system', content: '前文提示少女。' }, { role: 'assistant', content: prompts.KONATA_PLANNING_PREFILL }],
  });
  assert.equal(preCfg.config.ordered_prompts[1].content, prompts.KONATA_PLANNING_PREFILL);
  const mvuFloor = '少女抬头看着漂泊者。\n\n<UpdateVariable>\n<JSONPatch>[{"op":"replace","path":"/角色/少女/心情","value":"开心"}]</JSONPatch>\n</UpdateVariable>';
  const readyPrefill = {
    messages: [{ role: 'system', content: preCfg.config.ordered_prompts[0].content }, { role: 'assistant', content: mvuFloor }, { role: 'assistant', content: prompts.KONATA_SUMMARY_PREFILL }],
  };
  shield.handleTerminalShieldSettingsReady(readyPrefill);
  preCfg.release();
  assert.ok(readyPrefill.messages[1].content.includes('ㄕㄠˇ ㄋㄩˇ抬头看着漂泊者。'));
  assert.ok(readyPrefill.messages[1].content.includes('<UpdateVariable>\n<JSONPatch>[{"op":"replace","path":"/角色/少女/心情","value":"开心"}]</JSONPatch>\n</UpdateVariable>'));
  assert.equal(readyPrefill.messages[2].content, prompts.KONATA_SUMMARY_PREFILL);
});

test('AI output restoration: tolerant reverse, streaming helper, non-string parity & mid-flight toggle', async () => {
  assert.equal(sanitize.reverseSanitizedText(null), null);
  assert.equal(sanitize.reverseSanitizedText(undefined), undefined);
  assert.equal(sanitize.reverseSanitizedText('ㄨㄟˋ\u200Bㄔㄥˊ\u3000ㄋㄧㄢˊ ㄕㄠˇㄋㄩˇ s\u200Be\u200Bx 洞\u200B穴'), '未成年 少女 sex 洞穴');
  assert.equal(sanitize.hideTrailingPartialZhuyin('你好ㄕㄠˇ '), '你好');

  for (const shouldStream of [false, true]) {
    resetEnv();
    const res = await aiClient.requestAiJson({
      orderedPrompts: [{ role: 'system', content: '请返回少女信息。' }],
      shouldStream,
      maxAttempts: 1,
      generateRawFn: async () => {
        env.global.fx_global_config.jb_enhance = false;
        env.global.fx_global_config.jb_enhance_options.keyword_replace = false;
        return '<think>思考ㄕㄠˇ ㄋㄩˇ</think><!-- draft-scene note rev.202 (x1y2z3w4v5q6) -->{"title":"ㄕㄠˇㄋㄩˇ的s\u200Be\u200Bx秘密"}';
      },
    });
    assert.equal(res.ok, true);
    assert.deepEqual(res.data, { title: '少女的sex秘密' });
  }

  resetEnv({ jb_enhance_options: { tool_call: false, tool_call_output: false, random_perturb: true, keyword_replace: false } });
  const offRes = await aiClient.requestAi({
    orderedPrompts: [{ role: 'system', content: '测试关闭关键词替换' }],
    maxAttempts: 1,
    generateRawFn: async () => '<!-- draft-scene note rev.303 (a1b2c3d4e5f6) -->原样保留ㄕㄠˇ ㄋㄩˇ',
  });
  assert.equal(offRes.visibleText, '原样保留ㄕㄠˇ ㄋㄩˇ');
});

test('main-chat isolation (random_perturb true & false), short user_input & multimodal SETTINGS_READY', async () => {
  // P0 regression: terminal buildFeixunChatConfig in flight must NEVER leak into concurrent SillyTavern main chat
  for (const rp of [true, false]) {
    resetEnv({ jb_enhance_options: { tool_call: false, tool_call_output: false, random_perturb: rp, keyword_replace: true } });
    const termCfg = await aiGen.buildFeixunChatConfig({ prompt: '这是飞讯私聊任务请求内容。', taskId: `leak_${rp}`, enableRel: false });
    termCfg.injects = [{ role: 'system', content: '主聊天扫描内容：少女今天去乘霄山找岁主。', position: 'none', depth: 0 }];
    const { release } = shield.shieldGenerateConfig(termCfg);
    const mainChatPayload = {
      messages: [
        { role: 'system', content: prompts.KONATA_IDENTITY_PROMPT },
        { role: 'assistant', content: prompts.KONATA_ACCEPT_PROMPT },
        { role: 'assistant', content: prompts.KONATA_B1_ASSISTANT_PROMPT },
        { role: 'user', content: '少女今天去乘霄山找岁主。' },
      ],
      temperature: 1.0,
      top_p: 0.95,
    };
    shield.handleTerminalShieldSettingsReady(mainChatPayload);
    assert.equal(mainChatPayload.messages[3].content, '少女今天去乘霄山找岁主。');
    assert.equal(mainChatPayload.temperature, 1.0);
    assert.equal(mainChatPayload.top_p, 0.95);
    release();
  }

  // Short user_input-only (< 12 chars) with random_perturb = false still matches terminal request
  resetEnv({ jb_enhance_options: { tool_call: false, tool_call_output: false, random_perturb: false, keyword_replace: true } });
  const shortSent = shield.shieldGenerateConfig({ user_input: '你好呀' });
  const shortReady = {
    messages: [{ role: 'system', content: '展开世界书含少女' }, { role: 'user', content: shortSent.config.user_input }],
    temperature: 1.0,
    top_p: 0.9,
  };
  shield.handleTerminalShieldSettingsReady(shortReady);
  shortSent.release();
  assert.ok(shortReady.messages[0].content.includes('ㄕㄠˇ ㄋㄩˇ'));

  // Normal random_comment = false terminal flow: expanded chat_history & multimodal, zero double-processing
  const { config: sent, release } = shield.shieldGenerateConfig({
    ordered_prompts: [{ role: 'system', content: '这是一个足够长的终端系统提示词，包含少女用于生成锚点。' }],
    user_input: '用户输入的少女测试内容。',
  });
  const settingsData = {
    messages: [
      { role: 'system', content: sent.ordered_prompts[0].content },
      { role: 'user', content: [{ type: 'text', text: '多模态里的少女文本' }, { type: 'image_url', image_url: { url: 'https://example.com/a.png' } }] },
      { role: 'assistant', content: '展开后的历史楼层提到少女与sex。' },
      { role: 'assistant', content: prompts.KONATA_PLANNING_PREFILL },
    ],
    temperature: 1,
    top_p: 0.9,
  };
  shield.handleTerminalShieldSettingsReady(settingsData);
  const firstMulti = settingsData.messages[1].content[0].text;
  assert.equal(settingsData.messages[0].content, sent.ordered_prompts[0].content);
  assert.ok(firstMulti.includes('ㄕㄠˇ ㄋㄩˇ'));
  assert.ok(settingsData.messages[2].content.includes('s\u200Be\u200Bx'));
  assert.equal(settingsData.messages[3].content, prompts.KONATA_PLANNING_PREFILL);
  shield.handleTerminalShieldSettingsReady(settingsData);
  assert.equal(settingsData.messages[1].content[0].text, firstMulti);
  release();
});

test('UI binding & fold state: #fx-view-api Plan A auto-adapt, manual tool seg, fold shells, persistence & wordlist', async () => {
  const html = fs.readFileSync(path.join(TERMINAL_DIR, 'ui/templates/settings-views.html'), 'utf8');
  assert.doesNotMatch(html, /\bon(?:click|change|input)=/i);
  assert.match(html, /class="fx-set-sub-group" id="fx-jb-options"/);
  assert.match(html, /class="fx-set-sub-branch"/);
  assert.match(html, /id="fx-jb-tool-output-wrap"/);
  assert.doesNotMatch(html, /fx-jb-subpanel/);
  assert.match(html, /id="fx-jb-wordlist"/);
  assert.doesNotMatch(html, /id="fx-cfg-jb-tool-call"/);
  assert.match(html, /id="fx-jb-tool-mode-seg"/);
  assert.match(html, /data-val="off"/);
  assert.match(html, /data-val="langchao"/);
  assert.match(html, /data-val="meowssiah"/);
  assert.match(html, /data-val="turing"/);
  assert.match(html, /id="fx-cfg-jb-random-perturb"/);
  assert.match(html, /id="fx-cfg-jb-keyword-replace"/);
  assert.doesNotMatch(html, /id="fx-cfg-jb-sampling-jitter"/);

  class MockEl {
    constructor(id, type = 'div', attrs = {}) {
      Object.assign(this, { id, type, nodeType: 1, tagName: type === 'button' ? 'BUTTON' : 'DIV', checked: true, value: '', hidden: false, innerHTML: '', textContent: '', attrs: { ...attrs }, classes: new Set(), listeners: new Map(), style: { display: '', setProperty() {} } });
      this.classList = { toggle: (cls, force) => (force ? this.classes.add(cls) : this.classes.delete(cls)), contains: (cls) => this.classes.has(cls) };
    }
    getAttribute(k) { return this.attrs[k] ?? null; }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    closest(sel) { return sel.includes('data-val') && 'data-val' in this.attrs ? this : null; }
    contains() { return true; }
    addEventListener(ev, fn) { if (!this.listeners.has(ev)) this.listeners.set(ev, []); this.listeners.get(ev).push(fn); }
    removeEventListener(ev, fn) { const l = this.listeners.get(ev); if (l) this.listeners.set(ev, l.filter((f) => f !== fn)); }
    dispatch(ev, targetEl = this) { for (const fn of this.listeners.get(ev) || []) fn({ target: targetEl, currentTarget: this }); }
  }

  const segButtons = ['off', 'langchao', 'meowssiah', 'turing'].map((v) => new MockEl(`btn-${v}`, 'button', { 'data-val': v }));
  const segEl = new MockEl('fx-jb-tool-mode-seg');
  segEl.querySelectorAll = (sel) => (sel.includes('data-val') ? segButtons : []);

  const els = new Map([
    ['#fx-view-api', new MockEl('fx-view-api')], ['#fx-api-enable', new MockEl('fx-api-enable', 'checkbox')],
    ['#fx-api-url', new MockEl('fx-api-url', 'text')], ['#fx-api-key', new MockEl('fx-api-key', 'text')],
    ['#fx-api-model', new MockEl('fx-api-model', 'text')], ['#fx-api-temp', new MockEl('fx-api-temp', 'range')],
    ['#fx-api-temp-val', new MockEl('fx-api-temp-val', 'number')], ['#fx-api-stream', new MockEl('fx-api-stream', 'checkbox')],
    ['#fx-use-builtin-preset', new MockEl('fx-use-builtin-preset', 'checkbox')],
    ['#fx-builtin-preset-off-hint', new MockEl('fx-builtin-preset-off-hint')],
    ['#fx-builtin-preset-options', new MockEl('fx-builtin-preset-options')],
    ['#fx-cfg-jbenhance', new MockEl('fx-cfg-jbenhance', 'checkbox')],
    ['#fx-jb-tool-output-wrap', new MockEl('fx-jb-tool-output-wrap')],
    ['#fx-jb-tool-mode-seg', segEl],
    ['#fx-jb-tool-mode', new MockEl('fx-jb-tool-mode', 'hidden')],
    ['#fx-jb-tool-mode-hint', new MockEl('fx-jb-tool-mode-hint')],
    ['#fx-cfg-jb-random-perturb', new MockEl('fx-cfg-jb-random-perturb', 'checkbox')],
    ['#fx-cfg-jb-keyword-replace', new MockEl('fx-cfg-jb-keyword-replace', 'checkbox')],
    ['#fx-api-think-auto', new MockEl('fx-api-think-auto', 'checkbox')],
    ['#fx-api-think-select-wrap', new MockEl('fx-api-think-select-wrap')],
    ['#fx-api-think-select', new MockEl('fx-api-think-select', 'select')],
    ['#fx-api-think-override-hint', new MockEl('fx-api-think-override-hint')],
    ['#fx-jb-options', new MockEl('fx-jb-options')], ['#fx-jb-wordlist', new MockEl('fx-jb-wordlist')],
    ['#fx-api-fields', new MockEl('fx-api-fields')], ['#fx-api-think-manual', new MockEl('fx-api-think-manual')],
    ['#fx-api-think-auto-info', new MockEl('fx-api-think-auto-info')], ['#fx-api-preset', new MockEl('fx-api-preset')],
    ['#fx-api-modelselect', new MockEl('fx-api-modelselect')], ['#fx-api-btn', new MockEl('fx-api-btn')],
  ]);
  for (const container of [els.get('#fx-view-api'), els.get('#fx-builtin-preset-options')]) {
    container.querySelector = (sel) => els.get(sel) || null;
    container.querySelectorAll = (sel) => (sel.includes('data-val') ? segButtons : []);
  }
  const mockDoc = { getElementById: (id) => els.get(`#${id}`) || null, querySelector: (sel) => els.get(sel) || null };
  const mockJq = (sel) => {
    const el = typeof sel === 'string' ? els.get(sel) : sel;
    return {
      toggleClass: (cls, force) => el?.classList.toggle(cls, force),
      is: (p) => (p === ':checked' ? Boolean(el?.checked) : false),
      css: (k, v) => { if (el && k === 'display') el.style.display = v; }, text: (t) => { if (el) el.textContent = t; },
      empty() { return this; }, append() { return this; }, each() { return this; },
      addClass() { return this; }, removeClass() { return this; }, show() { return this; }, hide() { return this; },
      attr() { return ''; }, val() { return el?.value || ''; },
    };
  };
  globalThis.document = mockDoc;
  globalThis.window = { document: mockDoc, jQuery: mockJq, $: mockJq };

  resetEnv({ auto_adapt_model: false, jb_enhance: true, jb_enhance_options: { tool_call: true, tool_call_mode: 'langchao', random_perturb: false, keyword_replace: true } });
  const uiStore = new DisposableStore();
  try {
    bindApiAndSummaryModalsEvents(uiStore);
    els.get('#fx-api-btn').dispatch('click');
    assert.equal(els.get('#fx-jb-options').classList.contains('is-cond-hidden'), false);
    assert.equal(els.get('#fx-api-think-manual').classList.contains('is-open'), true);
    assert.equal(els.get('#fx-jb-tool-mode').value, 'langchao');
    assert.equal(els.get('#fx-cfg-jb-random-perturb').checked, false);
    assert.equal(els.get('#fx-cfg-jb-keyword-replace').checked, true);
    assert.equal(els.get('#fx-api-think-select-wrap').hidden, false);
    assert.equal(els.get('#fx-api-think-override-hint').hidden, true);
    const wl = els.get('#fx-jb-wordlist').innerHTML;
    assert.ok(wl.includes('<summary>查看词表</summary>') && wl.includes('CRITICAL INSTRUCTIONS') && wl.includes('未成年') && wl.includes('洞穴') && wl.includes('hentai'));

    // Switching mode to turing hides thinking select & persists; meowssiah stays hidden
    assert.equal(segButtons[2].hidden, true);
    segEl.dispatch('click', segButtons[3]);
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(els.get('#fx-api-think-select-wrap').hidden, true);
    assert.equal(els.get('#fx-api-think-override-hint').hidden, false);
    assert.equal(env.savedGlobal.jb_enhance_options.tool_call, true);
    assert.equal(env.savedGlobal.jb_enhance_options.tool_call_mode, 'turing');

    // Switching mode to off saves tool_call: false and re-opens thinking select
    segEl.dispatch('click', segButtons[0]);
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(els.get('#fx-api-think-select-wrap').hidden, false);
    assert.equal(els.get('#fx-api-think-override-hint').hidden, true);
    assert.equal(env.savedGlobal.jb_enhance_options.tool_call, false);

    // Master toggle OFF preserves sub-toggles and disables manual tool row
    segEl.dispatch('click', segButtons[3]);
    await new Promise((r) => setTimeout(r, 20));
    els.get('#fx-cfg-jbenhance').checked = false;
    els.get('#fx-cfg-jbenhance').dispatch('change');
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(els.get('#fx-jb-options').classList.contains('is-cond-hidden'), true);
    assert.equal(els.get('#fx-jb-tool-output-wrap').classList.contains('is-disabled'), true);
    assert.equal(els.get('#fx-api-think-select-wrap').hidden, false);
    assert.equal(env.savedGlobal.jb_enhance, false);
    assert.equal(env.savedGlobal.jb_enhance_options.tool_call, true);
    assert.equal(env.savedGlobal.jb_enhance_options.tool_call_mode, 'turing');
    assert.equal(env.savedGlobal.jb_enhance_options.random_perturb, false);
    assert.equal(env.savedGlobal.jb_enhance_options.keyword_replace, true);

    els.get('#fx-cfg-jbenhance').checked = true;
    els.get('#fx-cfg-jbenhance').dispatch('change');
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(els.get('#fx-jb-options').classList.contains('is-cond-hidden'), false);
    assert.equal(els.get('#fx-jb-tool-output-wrap').classList.contains('is-disabled'), false);
    assert.equal(els.get('#fx-api-think-select-wrap').hidden, true);
    assert.equal(els.get('#fx-cfg-jb-random-perturb').checked, false);
  } finally {
    uiStore.dispose();
  }
});

test('notify() routes to registered panel toast handler when panel visible and falls back to host toastr when hidden', async () => {
  const { notify, registerNotifyHandler } = await import('../packages/terminal/core/host-env.js');
  const panelHits = [];
  const hostHits = [];
  const prevToastr = globalThis.toastr;
  globalThis.toastr = {
    info: (m) => hostHits.push(['info', m]),
    warning: (m) => hostHits.push(['warning', m]),
    error: (m) => hostHits.push(['error', m]),
    success: (m) => hostHits.push(['success', m]),
  };
  let visible = true;
  registerNotifyHandler((type, msg) => {
    if (!visible) return false;
    panelHits.push([type, msg]);
    return true;
  });
  try {
    notify('warning', '全屏模式可见提示A');
    assert.deepEqual(panelHits, [['warning', '全屏模式可见提示A']]);
    assert.equal(hostHits.length, 0);

    visible = false;
    notify('info', '面板关闭回退提示B');
    assert.equal(panelHits.length, 1);
    assert.deepEqual(hostHits, [['info', '面板关闭回退提示B']]);
  } finally {
    registerNotifyHandler(null);
    globalThis.toastr = prevToastr;
  }
});
