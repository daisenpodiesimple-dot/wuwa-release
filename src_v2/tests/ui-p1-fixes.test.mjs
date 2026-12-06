import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const V2_ROOT = path.resolve(__dirname, '..');
const readV2 = (rel) => fs.readFileSync(path.join(V2_ROOT, rel), 'utf8');
const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));

function createMockElement(id = '', tagName = 'DIV') {
  const listeners = new Map();
  const classes = new Set();
  const attrs = new Map();
  const children = new Map();
  const props = new Map();
  return {
    id, tagName, value: '', min: '0', max: '100', checked: false, disabled: false,
    textContent: '', innerHTML: '', files: [], dataset: {},
    style: {
      props,
      setProperty: (k, v) => props.set(k, String(v)),
      removeProperty: (k) => props.delete(k),
      getPropertyValue: (k) => props.get(k) || '',
    },
    classList: {
      add: (...c) => c.forEach((x) => classes.add(x)),
      remove: (...c) => c.forEach((x) => classes.delete(x)),
      toggle: (c, f) => {
        const next = f === undefined ? !classes.has(c) : Boolean(f);
        if (next) classes.add(c); else classes.delete(c);
        return next;
      },
      contains: (c) => classes.has(c),
    },
    setAttribute: (k, v) => attrs.set(k, String(v)),
    getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
    removeAttribute: (k) => attrs.delete(k),
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener: (type, fn) => listeners.get(type)?.delete(fn),
    dispatchEvent(ev) {
      const event = ev && typeof ev === 'object' ? ev : { type: String(ev) };
      listeners.get(event.type)?.forEach((fn) => fn(event));
      return true;
    },
    querySelector: (sel) => children.get(sel) || null,
    querySelectorAll: () => [],
    registerChild: (sel, child) => (children.set(sel, child), child),
    focus() {},
    click() {},
  };
}

function createJqMock(registry) {
  const wrap = (target) => {
    const items = Array.isArray(target)
      ? target.filter(Boolean)
      : target && typeof target === 'object'
        ? [target]
        : typeof target === 'string'
          ? target.split(',').map((s) => registry.get(s.trim())).filter(Boolean)
          : [];
    const api = {
      length: items.length,
      0: items[0],
      val(v) { return arguments.length ? (items.forEach((e) => { e.value = v; }), api) : (items[0]?.value ?? ''); },
      text(v) { return arguments.length ? (items.forEach((e) => { e.textContent = String(v); }), api) : (items[0]?.textContent ?? ''); },
      html(v) { return arguments.length ? (items.forEach((e) => { e.innerHTML = String(v); }), api) : (items[0]?.innerHTML ?? ''); },
      attr(k, v) { return arguments.length === 1 ? items[0]?.getAttribute?.(k) : (items.forEach((e) => e.setAttribute?.(k, v)), api); },
      prop(k, v) { return arguments.length === 1 ? items[0]?.[k] : (items.forEach((e) => { e[k] = v; }), api); },
      is: (sel) => (sel === ':checked' ? Boolean(items[0]?.checked) : false),
      toggle: (s) => (items.forEach((e) => { e._visible = Boolean(s); }), api),
      show: () => (items.forEach((e) => { e._visible = true; }), api),
      hide: () => (items.forEach((e) => { e._visible = false; }), api),
      addClass: (c) => (String(c).split(/\s+/).filter(Boolean).forEach((k) => items.forEach((e) => e.classList?.add(k))), api),
      removeClass: (c) => (String(c).split(/\s+/).filter(Boolean).forEach((k) => items.forEach((e) => e.classList?.remove(k))), api),
      toggleClass: (c, f) => (items.forEach((e) => e.classList?.toggle(c, f)), api),
      hasClass: (c) => Boolean(items[0]?.classList?.contains(c)),
      css: () => api, on: () => api, off: () => api, each: () => api,
      find: () => wrap([]), map: () => ({ get: () => [] }), filter: () => api,
      empty: () => (items.forEach((e) => { e.innerHTML = ''; }), api),
      append: () => api, closest: () => wrap([]), remove: () => api, data: () => undefined, trigger: () => api,
    };
    return api;
  };
  return wrap;
}

class MockCustomEvent {
  constructor(type, init = {}) { this.type = type; this.detail = init.detail; }
}

function setupGlobalEnv() {
  const map = new Map();
  let failWrite = false;
  const storage = {
    setFailWrite: (v) => { failWrite = Boolean(v); },
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { if (failWrite) throw new Error('QuotaExceededError'); map.set(k, String(v)); },
    removeItem: (k) => map.delete(k),
    clear: () => map.clear(),
  };
  const docElements = new Map();
  const hostListeners = new Map();
  const dispatchedEvents = [];
  const registry = new Map();
  const jq = createJqMock(registry);
  const documentMock = {
    body: createMockElement('body', 'BODY'),
    documentElement: createMockElement('html', 'HTML'),
    querySelector: (sel) => docElements.get(sel) || null,
    getElementById: (id) => docElements.get('#' + id) || null,
    querySelectorAll: () => [],
    createElement: (tag) => createMockElement('', tag.toUpperCase()),
  };
  const hostWin = {
    document: documentMock,
    localStorage: storage,
    CustomEvent: MockCustomEvent,
    $: jq,
    URL: { revoked: [], revokeObjectURL(u) { this.revoked.push(u); } },
    confirm: () => true,
    prompt: () => '',
    alert: () => {},
    addEventListener(t, fn) {
      if (!hostListeners.has(t)) hostListeners.set(t, new Set());
      hostListeners.get(t).add(fn);
    },
    removeEventListener: (t, fn) => hostListeners.get(t)?.delete(fn),
    dispatchEvent(ev) {
      dispatchedEvents.push(ev.type);
      hostListeners.get(ev.type)?.forEach((fn) => fn(ev));
      return true;
    },
  };
  globalThis.window = { parent: hostWin, document: documentMock, localStorage: storage, $: jq, addEventListener() {}, removeEventListener() {} };
  globalThis.document = documentMock;
  globalThis.localStorage = storage;
  globalThis.$ = jq;
  globalThis.CustomEvent = MockCustomEvent;
  globalThis.Event = class { constructor(type, opts = {}) { this.type = type; this.bubbles = Boolean(opts.bubbles); } };
  globalThis.confirm = () => true;
  globalThis.prompt = () => '';
  globalThis.alert = () => {};
  return { storage, docElements, registry, hostWin, dispatchedEvents };
}

test('终端 chat-appearance.css 严格限定作用域、排除媒体与报错气泡并修复混排折行', () => {
  const css = readV2('packages/terminal/ui/styles/chat-appearance.css');
  assert.match(css, /#fx-skin-preview\s+\.fx-msg-bubble\s*\{[^}]*display:\s*inline-block\s*;/);
  assert.doesNotMatch(css, /#fx-main-panel\[data-fx-bold="true"\]\s+\.fx-msg-bubble\b/);
  assert.match(css, /#fx-main-panel\[data-fx-bold="true"\]\s+#fx-view-chat\s+\.fx-msg-bubble/);
  assert.match(css, /#fx-main-panel\[data-fx-bold="true"\]\s+#fx-skin-preview\s+\.fx-msg-bubble/);
  assert.doesNotMatch(css, /flex-direction:\s*column[\s\S]*?justify-content:\s*center/);
  assert.match(css, /display:\s*block;\s*\r?\n\s*align-content:\s*center;/);

  const selectors = [...css.matchAll(/([^\{\}]+)\{/g)].map((m) => m[1].trim());
  const bubbleSkinSelectors = selectors.filter((s) => s.includes('[data-fx-bubble'));
  assert.ok(bubbleSkinSelectors.length >= 10);
  for (const rawSel of bubbleSkinSelectors) {
    for (const part of rawSel.split(',').map((p) => p.trim())) {
      assert.ok(part.includes('#fx-view-chat') || part.includes('#fx-skin-preview'), `未限定作用域: ${part}`);
      if (part.includes('.fx-msg-bubble')) {
        assert.ok(
          part.includes(':not(.fx-msg-bubble-transparent)') &&
            part.includes(':not(.fx-msg-bubble-media)') &&
            part.includes(':not(.fx-msg-bubble-error)'),
          `未排除特殊气泡: ${part}`
        );
      }
    }
  }
  const wpOther = selectors.filter((s) => s.includes('.fx-has-wallpaper') && s.includes('.fx-msg-wrapper.other'));
  assert.equal(wpOther.length, 2);
  for (const sel of wpOther) {
    assert.ok(sel.includes(':not(.fx-msg-bubble-transparent)'));
    assert.ok(sel.includes(':not(.fx-msg-bubble-media)'));
    assert.ok(sel.includes(':not(.fx-msg-bubble-error)'));
  }
});

test('楼层小手机 03-chat-appearance.css 修复时间分隔选择器、壁纸对比度与行内混排', () => {
  const css = readV2('packages/regex-feixun-phone/ui/styles/03-chat-appearance.css');
  assert.doesNotMatch(css, /\.fxp-time-sep\b/);
  assert.match(css, /\.fxp-shell\[data-fx-has-wallpaper\]\s+\.fxp-time-divider\s+\.fxp-time-pill/);
  assert.match(css, /\.fxp-shell\[data-theme="light"\]\[data-fx-has-wallpaper\]\s+\.fxp-time-divider\s+\.fxp-time-pill/);
  assert.match(css, /\.fxp-shell\[data-fx-has-wallpaper\]\s+\.fxp-poke\s+span/);
  assert.match(css, /\.fxp-shell\[data-theme="light"\]\[data-fx-has-wallpaper\]\s+\.fxp-poke\s+span/);
  assert.match(css, /\.fxp-shell\[data-fx-has-wallpaper\]\s+\.fxp-quote[\s\S]*?backdrop-filter:\s*blur\(/);
  assert.match(css, /\.fxp-shell\[data-theme="light"\]\[data-fx-has-wallpaper\]\s+\.fxp-quote/);
  assert.doesNotMatch(css, /display:\s*flex;\s*\r?\n\s*flex-direction:\s*column;/);
  assert.doesNotMatch(css, /justify-content:\s*center;/);
  assert.match(css, /\.fxp-bubble:not\(\.is-emoji-only\):not\(\.is-media-card\)\s*\{[^}]*display:\s*block;\s*\r?\n\s*align-content:\s*center;/);
});

test('chat-appearance.js 保留写入失败提示、清缓存后恢复皮肤并支持重置闭环与句柄清理', async () => {
  const env = setupGlobalEnv();
  const { DisposableStore } = await import('../shared/utils/dom.js');
  const { FX_EVENT_APPEARANCE_CHANGED } = await import('../shared/contracts/feixun-assets.js');
  const { fxBlobUrlMap, fxClearImageCache } = await import('../packages/terminal/core/image-cache.js');
  const { DEFAULT_APPEARANCE_PREFS, resolveWallpaperItem, resolveBubbleItem } = await import('../packages/terminal/data/feixun-skins.js');
  const { bindChatAppearance, refreshChatAppearance, resetChatAppearance } = await import('../packages/terminal/ui/chat-appearance.js');

  const panel = createMockElement('fx-main-panel');
  const bgSelect = panel.registerChild('#fx-wallpaper', createMockElement('fx-wallpaper', 'SELECT'));
  const bubbleSelect = panel.registerChild('#fx-bubbles', createMockElement('fx-bubbles', 'SELECT'));
  const boldToggle = panel.registerChild('#fx-appearance-bold', createMockElement('fx-appearance-bold', 'INPUT'));
  const noteEl = panel.registerChild('#fx-appearance-note', createMockElement('fx-appearance-note', 'OUTPUT'));
  const previewEl = panel.registerChild('#fx-skin-preview', createMockElement('fx-skin-preview'));
  const chatAreaEl = panel.registerChild('#fx-chat-area', createMockElement('fx-chat-area'));
  env.docElements.set('#fx-main-panel', panel);

  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: false });
  const disposables = new DisposableStore();
  try {
    bindChatAppearance(disposables);
    await tick();

    env.storage.setFailWrite(true);
    bgSelect.value = '80820002';
    bubbleSelect.value = '80810002';
    boldToggle.checked = true;
    bgSelect.dispatchEvent({ type: 'change' });
    await tick();
    assert.equal(noteEl.textContent, '当前浏览器未能保存外观设置。');

    env.storage.setFailWrite(false);
    bgSelect.dispatchEvent({ type: 'change' });
    await tick();
    assert.equal(noteEl.textContent, '');

    const wp = resolveWallpaperItem('80820002');
    const bb = resolveBubbleItem('80810002');
    fxBlobUrlMap.set(wp.url, 'blob:stale-wp');
    fxBlobUrlMap.set(bb.base, 'blob:stale-bb');
    await refreshChatAppearance();
    assert.equal(panel.style.getPropertyValue('--fx-game-scene'), 'url("blob:stale-wp")');

    await fxClearImageCache();
    env.dispatchedEvents.length = 0;
    await refreshChatAppearance();
    assert.equal(panel.style.getPropertyValue('--fx-game-scene'), `url("${wp.url}")`);
    assert.equal(panel.style.getPropertyValue('--fx-bubble-base'), `url("${bb.base}")`);
    assert.ok(env.dispatchedEvents.includes(FX_EVENT_APPEARANCE_CHANGED));
    assert.ok(chatAreaEl.classList.contains('fx-has-wallpaper'));
    assert.ok(previewEl.classList.contains('fx-has-wallpaper'));

    env.dispatchedEvents.length = 0;
    await resetChatAppearance();
    assert.equal(bgSelect.value, DEFAULT_APPEARANCE_PREFS.background);
    assert.equal(bubbleSelect.value, DEFAULT_APPEARANCE_PREFS.bubble);
    assert.equal(boldToggle.checked, DEFAULT_APPEARANCE_PREFS.boldText);
    assert.equal(panel.dataset.fxBubble, undefined);
    assert.equal(panel.dataset.fxBold, undefined);
    assert.equal(panel.dataset.fxHasWallpaper, undefined);
    assert.deepEqual(JSON.parse(env.storage.getItem('wuwa.feixun.appearance.v1')), DEFAULT_APPEARANCE_PREFS);
    assert.ok(env.dispatchedEvents.includes(FX_EVENT_APPEARANCE_CHANGED));

    disposables.dispose();
    panel.dataset.fxBubble = 'sentinel';
    await refreshChatAppearance();
    assert.equal(panel.dataset.fxBubble, 'sentinel');
  } finally {
    disposables.dispose();
    globalThis.fetch = origFetch;
  }
});

test('settings-modals-ui.js 清缓存刷新外观与重置飞讯设置重置外观联动生效', async () => {
  const env = setupGlobalEnv();
  const { DisposableStore } = await import('../shared/utils/dom.js');
  const { bindChatAppearance } = await import('../packages/terminal/ui/chat-appearance.js');
  const { bindSettingsModalsEvents, runClearFxImageCache, runResetFeixunSettings } = await import('../packages/terminal/ui/settings-modals-ui.js');
  const { resolveWallpaperItem, DEFAULT_APPEARANCE_PREFS } = await import('../packages/terminal/data/feixun-skins.js');
  const { fxBlobUrlMap } = await import('../packages/terminal/core/image-cache.js');

  const panel = createMockElement('fx-main-panel');
  const bgSelect = panel.registerChild('#fx-wallpaper', createMockElement('fx-wallpaper', 'SELECT'));
  const bubbleSelect = panel.registerChild('#fx-bubbles', createMockElement('fx-bubbles', 'SELECT'));
  const boldToggle = panel.registerChild('#fx-appearance-bold', createMockElement('fx-appearance-bold', 'INPUT'));
  panel.registerChild('#fx-appearance-note', createMockElement('fx-appearance-note', 'OUTPUT'));
  panel.registerChild('#fx-skin-preview', createMockElement('fx-skin-preview'));
  panel.registerChild('#fx-chat-area', createMockElement('fx-chat-area'));
  env.docElements.set('#fx-main-panel', panel);
  env.registry.set('#fx-main-panel', panel);

  let globalVars = {};
  globalThis.getVariables = (opts) => (opts?.type === 'global' ? globalVars : {});
  globalThis.replaceVariables = async (next, opts) => { if (opts?.type === 'global') globalVars = next; };
  globalThis.insertOrAssignVariables = async () => {};

  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: false });
  const disposables = new DisposableStore();
  try {
    bindSettingsModalsEvents();
    bindChatAppearance(disposables);
    await tick();

    bgSelect.value = '80820004';
    bubbleSelect.value = '80810003';
    boldToggle.checked = true;
    bgSelect.dispatchEvent({ type: 'change' });
    await tick();

    const wp = resolveWallpaperItem('80820004');
    fxBlobUrlMap.set(wp.url, 'blob:expired-wallpaper');
    await runClearFxImageCache();
    assert.equal(panel.style.getPropertyValue('--fx-game-scene'), `url("${wp.url}")`);

    await runResetFeixunSettings();
    assert.equal(bgSelect.value, DEFAULT_APPEARANCE_PREFS.background);
    assert.equal(bubbleSelect.value, DEFAULT_APPEARANCE_PREFS.bubble);
    assert.equal(boldToggle.checked, false);
    assert.deepEqual(JSON.parse(env.storage.getItem('wuwa.feixun.appearance.v1')), DEFAULT_APPEARANCE_PREFS);
  } finally {
    disposables.dispose();
    globalThis.fetch = origFetch;
  }
});

test('tab-opt-settings.js L170 优先读取 V2 stat_data.角色 并兼容 V1 女性角色', async () => {
  const env = setupGlobalEnv();
  env.registry.set('#portrait-toggle-btn', createMockElement('portrait-toggle-btn'));
  env.registry.set('#char-detail', createMockElement('char-detail'));
  const { state } = await import('../packages/regex-status-bar/core/state-settings.js');
  const { toggleCharPortrait } = await import('../packages/regex-status-bar/ui/tab-opt-settings.js');

  let curStatData = {
    角色: { 守岸人: { 性别: '女', 身份: '黑海岸守岸人', 是否在场: true, 对主角关系: { 好感度: 60, 信任度: 60, 亲密度: 40 } } },
  };
  globalThis.getAllVariables = () => ({ stat_data: curStatData });

  state.showCharPortrait = true;
  state.currentActiveChar = '守岸人';
  state.tabRendered['page-chars'] = true;
  toggleCharPortrait();
  await tick();
  assert.ok(env.registry.get('#char-detail').innerHTML.includes('黑海岸守岸人'));

  state.showCharPortrait = true;
  state.currentActiveChar = '秧秧';
  curStatData = {
    女性角色: { 秧秧: { 性别: '女', 身份: '夜归巡尉', 是否在场: true, 对主角关系: { 好感度: 50, 信任度: 50, 亲密度: 20 } } },
  };
  toggleCharPortrait();
  await tick();
  assert.ok(env.registry.get('#char-detail').innerHTML.includes('夜归巡尉'));
});

test('profile-store.js 暂存 pendingEditMode 不污染缓存、拆分武器前缀并保存姓名与去重武器名', async () => {
  const env = setupGlobalEnv();
  for (const id of [
    '#pf-mode', '#pf-name', '#pf-gender', '#pf-age', '#pf-identity',
    '#pf-faction', '#pf-look', '#pf-persona', '#pf-extra',
    '#pf-scheme-wrap', '#pf-sp-official', '#pf-sp-custom', '#pf-combat',
    '#pf-power', '#pf-power-custom', '#pf-weapon-type', '#pf-weapon', '#pf-tacet',
    '#pf-attrs', '#profile-edit-overlay',
  ]) env.registry.set(id, createMockElement(id.slice(1)));

  let chatVars = { 主角档案: { 模式: '原著漂泊者', 基础信息: { 姓名: '旧名' }, 战斗信息: { 武器类别: '', 常用武器: '' } } };
  let mvuStore = {
    stat_data: { 玩家: { 是否是漂泊者: true, 性别: '男', 常用武器: '迅刀 · 血誓盟约', 共鸣能力: {} }, 角色: {}, 世界: {}, 剧情: {} },
  };
  globalThis.getVariables = async () => JSON.parse(JSON.stringify(chatVars));
  globalThis.replaceVariables = async (next) => { chatVars = JSON.parse(JSON.stringify(next)); };
  globalThis.getAllVariables = () => mvuStore;
  globalThis.Mvu = {
    async getMvuData() { return JSON.parse(JSON.stringify(mvuStore)); },
    async replaceMvuData(next) { mvuStore = JSON.parse(JSON.stringify(next)); },
  };

  const { openProfileEdit, profileEditClose, profileEditSave, getProfileCached } = await import(
    '../packages/regex-status-bar/core/profile-store.js'
  );

  await openProfileEdit();
  assert.equal(env.registry.get('#pf-mode').textContent, '自定义漂泊者');
  assert.equal(env.registry.get('#pf-weapon-type').value, '迅刀');
  assert.equal(env.registry.get('#pf-weapon').value, '血誓盟约');
  assert.equal(env.registry.get('#pf-name').value, '旧名');
  profileEditClose();
  assert.equal((await getProfileCached()).模式, '原著漂泊者');

  await openProfileEdit();
  env.registry.get('#pf-name').value = '漂子';
  env.registry.get('#pf-weapon-type').value = '迅刀';
  env.registry.get('#pf-weapon').value = '迅刀 · 迅刀 · 千古洑流';
  await profileEditSave();

  assert.equal(mvuStore.stat_data.玩家.常用武器, '迅刀 · 千古洑流');
  assert.equal(chatVars.主角档案.模式, '自定义漂泊者');
  assert.equal(chatVars.主角档案.基础信息.姓名, '漂子');
  assert.equal(chatVars.主角档案.战斗信息.武器类别, '迅刀');
  assert.equal(chatVars.主角档案.战斗信息.常用武器, '千古洑流');

  await openProfileEdit();
  env.registry.get('#pf-name').value = '   ';
  await profileEditSave();
  assert.equal(chatVars.主角档案.基础信息.姓名, '漂子');
});

test('mvu-editors-char.js 与 mvu-editors.js 补齐 charSubTabUserPicked 与全量 injectChangePrompt', async () => {
  const env = setupGlobalEnv();
  const sendTextarea = createMockElement('send_textarea', 'TEXTAREA');
  env.docElements.set('#send_textarea', sendTextarea);
  const { state } = await import('../packages/regex-status-bar/core/state-settings.js');
  const mvuEditors = await import('../packages/regex-status-bar/core/mvu-editors.js');
  const mvuChar = await import('../packages/regex-status-bar/core/mvu-editors-char.js');

  state.isInjectionEnabled = true;
  state.charSubTabUserPicked = false;
  let mvuStore = {
    stat_data: {
      世界: {},
      玩家: { 共鸣能力: { 衍射: '属性[衍射] | 光 | 聚爆 | 熟练' } },
      角色: {
        守岸人: {
          归属: '牵绊',
          私密资料: { 已经历初夜: false, 性爱经验: '无', 持久痕迹: '无', 性爱日志: [{ 时间: 't1', 内容: 'c1', 结果: 'r1' }] },
          性爱状态: { 是否正在性爱: false },
        },
      },
      剧情: {
        主线进度: {}, 事件: {}, 分歧: {},
        约定: { A1: '约定状态[待履行] | 对象:守岸人', A2: '约定状态[待履行] | 对象:秧秧' },
        剧情触发器: [{ 事件类别: '明线', 事件简述: '测试1', 状态: '待触发', 事件计时: '' }],
        伏笔: [{ 伏笔内容: '旧伏笔', 指向的预期结果: '旧结果' }],
      },
    },
  };
  globalThis.Mvu = {
    async getMvuData() { return JSON.parse(JSON.stringify(mvuStore)); },
    async replaceMvuData(next) { mvuStore = JSON.parse(JSON.stringify(next)); },
  };
  const promptAnswers = [];
  globalThis.prompt = () => (promptAnswers.length ? promptAnswers.shift() : 'updated');

  const expectInjected = async (fn, ...args) => {
    sendTextarea.value = '';
    await fn(...args);
    assert.ok(sendTextarea.value.includes('[系统最高优先级指令（状态变量强制变更）：'), `${fn.name} 未触发 injectChangePrompt`);
  };

  promptAnswers.push('t2', 'c2', 'r2');
  await expectInjected(mvuChar.editLog, '守岸人', 0);
  assert.deepEqual(mvuStore.stat_data.角色.守岸人.私密资料.性爱日志[0], { 时间: 't2', 内容: 'c2', 结果: 'r2' });
  await expectInjected(mvuChar.deleteLog, '守岸人', 0);
  await expectInjected(mvuChar.toggleCharPrivateModule, '守岸人');
  assert.equal(state.charSubTabUserPicked, true);
  assert.equal(state.charSubTab, 'companion');

  promptAnswers.push('1', '新能力描述');
  await expectInjected(mvuEditors.manageAbility, '衍射');
  promptAnswers.push('2');
  await expectInjected(mvuEditors.manageAbility, '衍射');
  await expectInjected(mvuEditors.toggleAppointmentStatus, 'A1');
  await expectInjected(mvuEditors.deleteAppointment, 'A1');
  await expectInjected(mvuEditors.deleteAllAppointments);
  promptAnswers.push('明线', '新简述', '进行中', '1天');
  await expectInjected(mvuEditors.editTrigger, 0);
  await expectInjected(mvuEditors.deleteTrigger, 0);
  await expectInjected(mvuEditors.deleteAllTriggers);
  promptAnswers.push('新增伏笔内容', '新增预期');
  await expectInjected(mvuEditors.addForeshadow);
  promptAnswers.push('修改伏笔内容', '修改预期');
  await expectInjected(mvuEditors.editForeshadow, 0);
  await expectInjected(mvuEditors.deleteForeshadow, 0);
  await expectInjected(mvuEditors.deleteAllForeshadows);
});

test('所有已修改文件满足 <=500 行、零内联事件与正则包字符安全规范', () => {
  const ownedFiles = [
    'packages/terminal/ui/styles/chat-appearance.css',
    'packages/terminal/ui/chat-appearance.js',
    'packages/terminal/ui/settings-modals-ui.js',
    'packages/regex-feixun-phone/ui/styles/03-chat-appearance.css',
    'packages/regex-status-bar/ui/tab-opt-settings.js',
    'packages/regex-status-bar/core/profile-store.js',
    'packages/regex-status-bar/core/mvu-editors-char.js',
    'packages/regex-status-bar/core/mvu-editors.js',
  ];
  for (const rel of ownedFiles) {
    const text = readV2(rel);
    assert.ok(text.split(/\r?\n/).length <= 500, `${rel} 超出 500 行限制`);
    assert.doesNotMatch(text, /\bon(?:click|dblclick|change|input|submit|focus|blur|load|error)\s*=/i, `${rel} 含内联事件`);
    if (rel.startsWith('packages/regex-')) {
      assert.doesNotMatch(text, /&(?:#\d+|#x[0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]+);/, `${rel} 含字面量 HTML 实体`);
      assert.doesNotMatch(text, /\$[&`'$]/, `${rel} 含 String.replace 特殊替换符`);
    }
  }
});
