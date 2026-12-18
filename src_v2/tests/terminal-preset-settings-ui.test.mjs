import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { DisposableStore } from '../shared/utils/dom.js';
import {
  DEFAULT_MEOWSSIAH_ENABLED,
  isMeowssiahToolModeEnabled,
  setMeowssiahToolModeEnabled,
} from '../packages/terminal/core/prompt-shield-config.js';
import {
  bindApiPresetSettings,
  DISABLE_BUILTIN_PRESET_CONFIRM,
  EXTERNAL_TURING_CONFLICT_SUFFIX,
  TOOL_CALL_MODE_HINTS,
  detectExternalTuringRunning,
  formatToolCallModeHint,
  readPresetSettingsSnapshot,
} from '../packages/terminal/ui/api-preset-settings-ui.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function makeClassList(initial = []) {
  const set = new Set(initial);
  return {
    add: (...cls) => cls.forEach((c) => c && set.add(c)),
    remove: (...cls) => cls.forEach((c) => set.delete(c)),
    contains: (c) => set.has(c),
    toggle: (c, force) => {
      if (force === undefined) { if (set.has(c)) { set.delete(c); return false; } set.add(c); return true; }
      if (force) set.add(c); else set.delete(c);
      return Boolean(force);
    },
    toArray: () => [...set],
  };
}

function makeEl(tag, { id = '', className = '', attrs = {}, parent = null, ownerDocument = null, checked = false, value = '' } = {}) {
  const listeners = new Map();
  const attrMap = new Map(Object.entries(attrs));
  const children = [];
  const el = {
    nodeType: 1,
    tagName: tag.toUpperCase(),
    id,
    classList: makeClassList(className.split(/\s+/).filter(Boolean)),
    dataset: {},
    style: {
      display: '',
      getPropertyValue: () => '',
      setProperty: () => {},
    },
    hidden: Boolean(attrs.hidden !== undefined),
    checked,
    value,
    textContent: '',
    innerHTML: '',
    parentNode: parent,
    ownerDocument,
    children,
    getAttribute(k) { return k === 'id' ? this.id : attrMap.has(k) ? attrMap.get(k) : null; },
    setAttribute(k, v) { if (k === 'id') this.id = String(v); else attrMap.set(k, String(v)); },
    hasAttribute(k) { return k === 'id' ? Boolean(this.id) : attrMap.has(k); },
    appendChild(child) { child.parentNode = this; child.ownerDocument = this.ownerDocument; children.push(child); return child; },
    contains(node) { for (let cur = node; cur; cur = cur.parentNode) if (cur === this) return true; return false; },
    matches(sel) {
      return sel.split(',').map((s) => s.trim()).some((part) => {
        if (part.startsWith('#')) {
          const [idP, ...cls] = part.slice(1).split('.');
          return this.id === idP && cls.every((c) => this.classList.contains(c));
        }
        if (part.startsWith('.')) return part.slice(1).split('.').every((c) => this.classList.contains(c));
        const tagAttr = part.match(/^([a-z]+)?\[([^=\]]+)(?:="([^"]*)")?\](?:\.([a-zA-Z0-9_-]+))?$/i);
        if (tagAttr) {
          if (tagAttr[1] && this.tagName !== tagAttr[1].toUpperCase()) return false;
          const attrOk = tagAttr[3] !== undefined ? this.getAttribute(tagAttr[2]) === tagAttr[3] : this.hasAttribute(tagAttr[2]);
          return attrOk && (!tagAttr[4] || this.classList.contains(tagAttr[4]));
        }
        return this.tagName === part.toUpperCase();
      });
    },
    closest(sel) { for (let cur = this; cur; cur = cur.parentNode) if (typeof cur.matches === 'function' && cur.matches(sel)) return cur; return null; },
    querySelectorAll(sel) {
      const out = [];
      const walk = (node) => {
        for (const ch of node.children || []) {
          if (ch.matches(sel)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    },
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
    addEventListener(type, fn, capture = false) {
      const k = `${type}:${Boolean(capture)}`;
      if (!listeners.has(k)) listeners.set(k, new Set());
      listeners.get(k).add(fn);
    },
    removeEventListener(type, fn, capture = false) { listeners.get(`${type}:${Boolean(capture)}`)?.delete(fn); },
    fire(type, extra = {}) {
      const ev = { type, target: extra.target || this, ...extra };
      for (const fn of [...(listeners.get(`${type}:false`) || [])]) fn(ev);
      return ev;
    },
  };
  return el;
}

function buildApiPresetDom() {
  const doc = makeEl('document', { id: 'doc' });
  const view = makeEl('div', { id: 'fx-view-api', className: 'fx-view fx-set-scope fx-set-view', ownerDocument: doc });
  doc.appendChild(view);

  const builtinChk = makeEl('input', { id: 'fx-use-builtin-preset', attrs: { type: 'checkbox' }, checked: true, ownerDocument: doc });
  const offHint = makeEl('div', { id: 'fx-builtin-preset-off-hint', className: 'fx-set-cap', attrs: { hidden: '' }, ownerDocument: doc });
  const optionsRoot = makeEl('div', { id: 'fx-builtin-preset-options', className: 'fx-set-sub-group', ownerDocument: doc });
  view.appendChild(builtinChk);
  view.appendChild(offHint);
  view.appendChild(optionsRoot);

  const jbChk = makeEl('input', { id: 'fx-cfg-jbenhance', attrs: { type: 'checkbox' }, checked: true, ownerDocument: doc });
  const jbOpts = makeEl('div', { id: 'fx-jb-options', className: 'fx-set-sub-group', ownerDocument: doc });
  const toolWrap = makeEl('div', { id: 'fx-jb-tool-output-wrap', className: 'fx-set-srow fx-jb-tool-mode-row', ownerDocument: doc });
  const seg = makeEl('div', { id: 'fx-jb-tool-mode-seg', className: 'fx-seg fx-jb-tool-mode-seg', ownerDocument: doc });
  const hiddenMode = makeEl('input', { id: 'fx-jb-tool-mode', attrs: { type: 'hidden' }, value: 'langchao', ownerDocument: doc });
  const btnOff = makeEl('button', { attrs: { 'data-val': 'off', 'aria-pressed': 'false' }, ownerDocument: doc });
  const btnLangchao = makeEl('button', { className: 'on', attrs: { 'data-val': 'langchao', 'aria-pressed': 'true' }, ownerDocument: doc });
  const btnMeow = makeEl('button', { attrs: { 'data-val': 'meowssiah', 'aria-pressed': 'false' }, ownerDocument: doc });
  const btnTuring = makeEl('button', { attrs: { 'data-val': 'turing', 'aria-pressed': 'false' }, ownerDocument: doc });
  const hint = makeEl('small', { id: 'fx-jb-tool-mode-hint', className: 'fx-jb-tool-mode-hint', ownerDocument: doc });
  seg.appendChild(hiddenMode);
  seg.appendChild(btnOff);
  seg.appendChild(btnLangchao);
  seg.appendChild(btnMeow);
  seg.appendChild(btnTuring);
  toolWrap.appendChild(seg);
  toolWrap.appendChild(hint);

  const randomChk = makeEl('input', { id: 'fx-cfg-jb-random-perturb', attrs: { type: 'checkbox' }, checked: true, ownerDocument: doc });
  const kwChk = makeEl('input', { id: 'fx-cfg-jb-keyword-replace', attrs: { type: 'checkbox' }, checked: true, ownerDocument: doc });
  const wordlist = makeEl('details', { id: 'fx-jb-wordlist', ownerDocument: doc });
  jbOpts.appendChild(randomChk);
  jbOpts.appendChild(kwChk);
  jbOpts.appendChild(wordlist);

  const thinkAuto = makeEl('input', { id: 'fx-api-think-auto', attrs: { type: 'checkbox' }, checked: true, ownerDocument: doc });
  const thinkInfo = makeEl('div', { id: 'fx-api-think-auto-info', className: 'fx-set-cap', ownerDocument: doc });
  const thinkManual = makeEl('div', { id: 'fx-api-think-manual', className: 'fx-fold-shell', ownerDocument: doc });
  const thinkSelectWrap = makeEl('div', { id: 'fx-api-think-select-wrap', className: 'fx-think-select-wrap', ownerDocument: doc });
  const thinkSelect = makeEl('select', { id: 'fx-api-think-select', value: 'gemini', ownerDocument: doc });
  const thinkOverrideHint = makeEl('small', { id: 'fx-api-think-override-hint', className: 'fx-jb-tool-mode-hint', ownerDocument: doc });
  thinkSelectWrap.appendChild(thinkSelect);
  thinkManual.appendChild(toolWrap);
  thinkManual.appendChild(thinkSelectWrap);
  thinkManual.appendChild(thinkOverrideHint);

  optionsRoot.appendChild(thinkAuto);
  optionsRoot.appendChild(thinkInfo);
  optionsRoot.appendChild(thinkManual);
  optionsRoot.appendChild(jbChk);
  optionsRoot.appendChild(jbOpts);

  doc.getElementById = (id) => (view.id === id ? view : view.querySelector(`#${id}`));
  return {
    doc, view, builtinChk, offHint, optionsRoot,
    jbChk, jbOpts, toolWrap, seg, hiddenMode,
    btnOff, btnLangchao, btnMeow, btnTuring, hint,
    randomChk, kwChk, wordlist, thinkAuto, thinkInfo, thinkManual, thinkSelectWrap, thinkSelect, thinkOverrideHint,
  };
}

test('1. 模板双卡片结构、三档分段器、树线连续性、文件行数与零内联事件契约', () => {
  const checkFile = (rel, maxLines) => {
    const text = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    const lines = text.split(/\r?\n/).length;
    assert.ok(lines <= maxLines, `${rel} is ${lines}L, must be <= ${maxLines}L`);
    assert.doesNotMatch(text, /\bon(click|change|input|keydown|mousedown|pointerdown)=/i, `${rel} must have zero inline events`);
    return text;
  };

  const viewsHtml = checkFile('packages/terminal/ui/templates/settings-views.html', 400);
  checkFile('packages/terminal/ui/api-preset-settings-ui.js', 280);
  checkFile('packages/terminal/ui/api-summary-modals-ui.js', 300);
  const settingsModalsJs = checkFile('packages/terminal/ui/settings-modals-ui.js', 400);
  checkFile('packages/terminal/ui/styles/modals-settings.css', 400);
  const generalCss = fs.readFileSync(path.join(ROOT, 'packages/terminal/ui/styles/settings-general.css'), 'utf8');
  const oracleHtml = fs.readFileSync(path.join(ROOT, 'packages/terminal/ui/templates/oracle.html'), 'utf8');
  const oracleTabJs = fs.readFileSync(path.join(ROOT, 'packages/terminal/ui/oracle-tab-ui.js'), 'utf8');
  const openingHtml = fs.readFileSync(path.join(ROOT, 'packages/regex-opening/ui/template.html'), 'utf8');

  const apiStart = viewsHtml.indexOf('<div class="fx-view fx-set-scope fx-set-view" id="fx-view-api"');
  const aboutStart = viewsHtml.indexOf('<div class="fx-view fx-set-scope fx-set-view" id="fx-view-about"');
  const creditsStart = viewsHtml.indexOf('<div class="fx-view fx-set-scope fx-set-view" id="fx-view-credits"');
  assert.ok(apiStart > 0 && aboutStart > apiStart && creditsStart > aboutStart);
  const apiSlice = viewsHtml.slice(apiStart, aboutStart);
  const aboutSlice = viewsHtml.slice(aboutStart, creditsStart);
  const creditsSlice = viewsHtml.slice(creditsStart);

  // 双卡片分区：接口连接 + 生成预设（方案 A：自动适配当前模型 + 加强破限含防路由说明）
  assert.equal((apiSlice.match(/<div class="fx-set-sec">/g) || []).length, 2);
  assert.match(apiSlice, /<div class="fx-set-group-hdr"><span>接口连接<\/span><\/div>/);
  assert.match(apiSlice, /<div class="fx-set-group-hdr"><span>生成预设<\/span><\/div>/);
  assert.match(apiSlice, /<b>使用内置预设<\/b><small>默认使用内置 Izumi 预设生成终端内容；关闭后改用当前酒馆主预设<\/small>/);
  assert.match(apiSlice, /<input type="checkbox" id="fx-use-builtin-preset" checked>/);
  assert.match(apiSlice, /<div class="fx-set-cap" id="fx-builtin-preset-off-hint" hidden>当前已改用酒馆主预设，内置适配与破限设置暂不生效<\/div>/);
  assert.match(apiSlice, /<b>自动适配当前模型<\/b>/);
  assert.match(apiSlice, /<b>加强破限<\/b><small>防路由并降低严格审查渠道下的空回与拦截概率/);
  assert.match(apiSlice, /<input type="hidden" id="fx-jb-tool-mode" value="langchao">/);
  assert.match(apiSlice, /data-val="off"[^>]*>关闭<\/button>/);
  assert.match(apiSlice, /data-val="langchao"[^>]*>浪潮<\/button>/);
  assert.match(apiSlice, /data-val="meowssiah"[^>]*hidden[^>]*>小猫之神<\/button>/);
  assert.match(apiSlice, /data-val="turing"[^>]*>图灵<\/button>/);
  assert.doesNotMatch(apiSlice, /id="fx-cfg-jb-tool-call"/);
  assert.match(generalCss, /\.fx-set-sub-group\s*>\s*\.fx-set-sub-branch\s*\{\s*display:\s*flow-root;/);

  // 关于角色卡 + 致谢与参考二级页：@Pigeon 排第一，作者纯文本不可点，预设名称简洁，故事神谕致谢移出但签名保留
  assert.match(aboutSlice, /制作 @夜の東側/);
  assert.match(aboutSlice, /href="https:\/\/discord\.com\/channels\/1380075940285124724\/1580948210233376880"/);
  assert.match(aboutSlice, /id="fx-about-credits"[^>]*>.*致谢与参考/);
  const pigeonIdx = creditsSlice.indexOf('@Pigeon(家妻顾清寒)');
  const izumiIdx = creditsSlice.indexOf('@泉此方');
  const langchaoIdx = creditsSlice.indexOf('@⁺✞ʚ界徐盛重度依赖ɞ✟₊');
  const turingIdx = creditsSlice.indexOf('@学徒黛岚');
  const princeIdx = creditsSlice.indexOf('@Prince');
  assert.ok(pigeonIdx > 0 && pigeonIdx < izumiIdx && izumiIdx < langchaoIdx && langchaoIdx < turingIdx && turingIdx < princeIdx);
  assert.doesNotMatch(creditsSlice, /工具调用/);
  assert.doesNotMatch(creditsSlice, /<a[^>]*>[^<]*@/);
  assert.match(creditsSlice, /https:\/\/discord\.com\/channels\/1380075940285124724\/1573737525082722406/);
  assert.match(creditsSlice, /https:\/\/discord\.com\/channels\/1134557553011998840\/1481100119632777237/);
  assert.match(creditsSlice, /https:\/\/discord\.com\/channels\/1134557553011998840\/1566739117713268746/);
  assert.match(creditsSlice, /https:\/\/discord\.com\/channels\/1134557553011998840\/1548651518754820216/);
  assert.match(creditsSlice, /https:\/\/github\.com\/namelessone88\/story-oracle/);
  assert.match(creditsSlice, /https:\/\/discord\.com\/channels\/1134557553011998840\/1512227308612620389/);
  assert.doesNotMatch(oracleHtml, /关于此功能/);
  assert.match(oracleTabJs, /感谢 @Prince 授权「故事神谕」插件/);
  assert.match(openingHtml, /href="https:\/\/discord\.com\/channels\/1380075940285124724\/1580948210233376880"[^>]*>作品发布 · 类脑 Discord ↗<\/a>/);

  // resetFeixunFn 必须保留 use_builtin_preset 与 auto_adapt_model
  assert.match(settingsModalsJs, /resetFeixunFn\s*=\s*async[\s\S]*?use_builtin_preset:\s*cur\.use_builtin_preset\s*!==\s*false[\s\S]*?auto_adapt_model:\s*cur\.auto_adapt_model\s*!==\s*false/);
});

test('2. 关闭内置预设弹出确认：取消不落盘、确认才收起并完整保留破限与思维链记忆', async () => {
  const dom = buildApiPresetDom();
  const store = new DisposableStore();
  let config = {
    use_builtin_preset: true,
    jb_enhance: true,
    jb_enhance_options: { tool_call: true, tool_call_mode: 'turing', random_perturb: false, keyword_replace: true },
    fx_custom_api: { thinking_mode_auto: false, thinking_mode: 'deepseek' },
  };
  const savedLogs = [];
  let pendingConfirmResolve = null;
  const confirmCalls = [];

  const ctrl = bindApiPresetSettings({
    doc: dom.doc,
    hostWin: {},
    store,
    getConfig: () => config,
    saveConfig: async (next) => { config = next; savedLogs.push(next); },
    confirm: (opts) => {
      confirmCalls.push(opts);
      return new Promise((resolve) => { pendingConfirmResolve = resolve; });
    },
    detectModelSource: () => ({ via: '自定义API', model: 'gemini-2.5-pro' }),
    detectThinkingMode: () => 'gemini',
  });
  ctrl.sync();

  assert.equal(dom.builtinChk.checked, true);
  assert.equal(dom.optionsRoot.style.display, '');
  assert.equal(dom.offHint.hidden, true);
  assert.equal(dom.hiddenMode.value, 'turing');

  // Step A: 开 → 关，点击取消：弹窗期间立刻恢复视觉 checked=true，取消后不落盘、子树仍展开
  dom.builtinChk.checked = false;
  dom.builtinChk.fire('change');
  assert.equal(dom.builtinChk.checked, true, 'must restore checked=true immediately while confirm is open');
  assert.equal(confirmCalls.length, 1);
  assert.deepEqual(confirmCalls[0], DISABLE_BUILTIN_PRESET_CONFIRM);
  assert.equal(savedLogs.length, 0);

  pendingConfirmResolve(false);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(dom.builtinChk.checked, true);
  assert.equal(config.use_builtin_preset, true);
  assert.equal(savedLogs.length, 0);
  assert.equal(dom.optionsRoot.style.display, '');
  assert.equal(dom.offHint.hidden, true);

  // Step B: 开 → 关，点击确认：落盘 false、收起子树、显示提示，且旧配置记忆原封不动
  dom.builtinChk.checked = false;
  dom.builtinChk.fire('change');
  pendingConfirmResolve(true);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(dom.builtinChk.checked, false);
  assert.equal(config.use_builtin_preset, false);
  assert.equal(savedLogs.length, 1);
  assert.equal(dom.optionsRoot.style.display, 'none');
  assert.equal(dom.offHint.hidden, false);
  assert.deepEqual(config.jb_enhance_options, { tool_call: true, tool_call_mode: 'turing', random_perturb: false, keyword_replace: true });
  assert.equal(config.jb_enhance, true);
  assert.deepEqual(config.fx_custom_api, { thinking_mode_auto: false, thinking_mode: 'deepseek' });

  // Step C: 关 → 开：不弹确认框，直接落盘 true、展开子树、隐藏 off-hint 并恢复原记忆
  dom.builtinChk.checked = true;
  dom.builtinChk.fire('change');
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(confirmCalls.length, 2, 're-enabling must not open confirm dialog');
  assert.equal(config.use_builtin_preset, true);
  assert.equal(dom.optionsRoot.style.display, '');
  assert.equal(dom.offHint.hidden, true);
  assert.equal(dom.hiddenMode.value, 'turing');

  store.dispose();
});

test('3. 自动适配当前模型与手动合并分段器联动、图灵隐藏思维链、加强破限联动及外部图灵冲突提示', async () => {
  const dom = buildApiPresetDom();
  const store = new DisposableStore();
  const hostWin = { __TuringAntiTruncationDeliveryInstance__: { interceptor: { enabled: true } } };
  let activeModel = '[VT] gemini-4-neon-low';
  let config = {
    use_builtin_preset: true,
    auto_adapt_model: true,
    jb_enhance: true,
    jb_enhance_options: { tool_call: true, tool_call_mode: 'langchao', random_perturb: true, keyword_replace: true },
    fx_custom_api: { thinking_mode_auto: true, thinking_mode: 'gemini' },
  };

  const ctrl = bindApiPresetSettings({
    doc: dom.doc,
    hostWin,
    store,
    getConfig: () => config,
    saveConfig: async (next) => { config = next; },
    confirm: async () => true,
    detectModelSource: () => ({ via: '酒馆主连接', model: activeModel }),
  });
  ctrl.sync();

  // 自动适配开启时：Gemini 4 显示图灵模式并附外部图灵提示；手动区折叠
  assert.equal(detectExternalTuringRunning(hostWin), true);
  assert.equal(isMeowssiahToolModeEnabled(), false);
  assert.equal(dom.btnMeow.hidden, true, 'meowssiah button must stay hidden while feature flag is off');
  assert.equal(dom.thinkManual.classList.contains('is-open'), false);
  assert.match(dom.thinkInfo.textContent, /\[VT\] gemini-4-neon-low → 图灵模式/);
  assert.match(dom.thinkInfo.textContent, /检测到外部图灵脚本运行中/);

  // 切换模型到 deepseek-reasoner：自动适配实时更新为浪潮 DeepSeek
  activeModel = 'deepseek-reasoner';
  ctrl.updateThinkUI();
  assert.match(dom.thinkInfo.textContent, /deepseek-reasoner → 浪潮 · DeepSeek/);

  // 切换模型到 gemini-3-flash：2.5/3.0/3.1 系均支持预填充
  activeModel = 'gemini-3-flash';
  ctrl.updateThinkUI();
  assert.match(dom.thinkInfo.textContent, /gemini-3-flash → 浪潮 · Gemini 2\.5\/3\.0\/3\.1 预填充/);

  // 关掉加强破限：Gemini 4 自动适配实时降级为直出非预填充
  activeModel = '[VT] gemini-4-neon-low';
  dom.jbChk.checked = false;
  dom.jbChk.fire('change');
  await new Promise((r) => setTimeout(r, 0));
  assert.match(dom.thinkInfo.textContent, /\[VT\] gemini-4-neon-low → 直出 · Gemini 3\.x\/4\.x 非预填充/);
  dom.jbChk.checked = true;
  dom.jbChk.fire('change');
  await new Promise((r) => setTimeout(r, 0));

  // 关闭自动适配：展开手动区，含 [关闭 | 浪潮 | 图灵] 分段器与思维链下拉
  dom.thinkAuto.checked = false;
  dom.thinkAuto.fire('change');
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(config.auto_adapt_model, false);
  assert.equal(dom.thinkManual.classList.contains('is-open'), true);
  assert.equal(dom.btnLangchao.classList.contains('on'), true);
  assert.equal(dom.thinkSelectWrap.hidden, false);
  assert.equal(dom.thinkOverrideHint.hidden, true);
  assert.equal(dom.hint.textContent, TOOL_CALL_MODE_HINTS.langchao);

  // 未开启小猫之神时，旧存档里的 meowssiah / tool_call_output=true 自动安全回落至 langchao
  assert.equal(readPresetSettingsSnapshot({ jb_enhance_options: { tool_call: true, tool_call_mode: 'meowssiah' } }).jb_tool_call_mode, 'langchao');
  assert.equal(readPresetSettingsSnapshot({ jb_enhance_options: { tool_call: true, tool_call_output: true } }).jb_tool_call_mode, 'langchao');

  // 开启小猫之神开关后可一键恢复按钮并隐藏思维链下拉
  setMeowssiahToolModeEnabled(true);
  try {
    ctrl.sync();
    assert.equal(dom.btnMeow.hidden, false);
    dom.seg.fire('click', { target: dom.btnMeow });
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(config.jb_enhance_options.tool_call_mode, 'meowssiah');
    assert.equal(dom.thinkSelectWrap.hidden, true);
    assert.equal(dom.thinkOverrideHint.hidden, false);
    assert.equal(dom.hint.textContent, TOOL_CALL_MODE_HINTS.meowssiah);
    assert.equal(readPresetSettingsSnapshot({ jb_enhance_options: { tool_call: true, tool_call_output: true } }).jb_tool_call_mode, 'meowssiah');
  } finally {
    setMeowssiahToolModeEnabled(DEFAULT_MEOWSSIAH_ENABLED);
    ctrl.sync();
  }
  assert.equal(dom.btnMeow.hidden, true);
  assert.equal(dom.btnLangchao.classList.contains('on'), true);

  // 手动切换到图灵：隐藏思维链下拉并显示覆盖提示 + 外部图灵冲突提示
  dom.seg.fire('click', { target: dom.btnTuring });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(config.jb_enhance_options.tool_call, true);
  assert.equal(config.jb_enhance_options.tool_call_mode, 'turing');
  assert.equal(dom.btnTuring.classList.contains('on'), true);
  assert.equal(dom.thinkSelectWrap.hidden, true);
  assert.equal(dom.thinkOverrideHint.hidden, false);
  assert.equal(dom.hint.textContent, `${TOOL_CALL_MODE_HINTS.turing}${EXTERNAL_TURING_CONFLICT_SUFFIX}`);

  // 外部图灵关闭后不再追加冲突提示
  hostWin.__TuringAntiTruncationDeliveryInstance__.interceptor.enabled = false;
  assert.equal(formatToolCallModeHint('turing', { externalTuringRunning: false }), TOOL_CALL_MODE_HINTS.turing);
  ctrl.updateThinkUI();
  assert.equal(dom.hint.textContent, TOOL_CALL_MODE_HINTS.turing);

  // 手动切换到关闭：持久化 tool_call=false，思维链下拉立刻重新显示
  dom.seg.fire('click', { target: dom.btnOff });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(config.jb_enhance_options.tool_call, false);
  assert.equal(dom.btnOff.classList.contains('on'), true);
  assert.equal(dom.thinkSelectWrap.hidden, false);
  assert.equal(dom.thinkOverrideHint.hidden, true);
  assert.equal(dom.hint.textContent, TOOL_CALL_MODE_HINTS.off);

  // 切回自动适配：折叠手动区并持久化 auto_adapt_model=true
  dom.thinkAuto.checked = true;
  dom.thinkAuto.fire('change');
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(config.auto_adapt_model, true);
  assert.equal(dom.thinkManual.classList.contains('is-open'), false);

  store.dispose();
});
