import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';

registerHooks({
  load: (u, c, n) => (!u.endsWith('.html') && !u.endsWith('.css')
    ? n(u, c)
    : { format: 'module', shortCircuit: true, source: `export default ${JSON.stringify(fs.readFileSync(fileURLToPath(u), 'utf8'))};` }),
});

const TERMINAL_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../packages/terminal');
const readTerm = (rel) => fs.readFileSync(path.join(TERMINAL_DIR, rel), 'utf8');
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const toCamel = (s) => s.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
const origConsole = { log: console.log, info: console.info, debug: console.debug };
const capturedLogs = [];
const env = { chatVars: {}, mvuData: null, lsMap: new Map() };

let ALLOWED_GLOBAL_KEYS, DisposableStore, runAllRuntimeResets, radioCfgApi, createRadioAutoBgm, radioSetUi, getCurrentRoute, resetOverlayStack;

const matchOne = (el, seg) => {
  const mTag = seg.match(/^[a-zA-Z][\w-]*/);
  if (mTag) { if (el.tagName !== mTag[0].toUpperCase()) return false; seg = seg.slice(mTag[0].length); }
  return (seg.match(/#[\w-]+|\.[\w-]+|\[[^\]]+\]/g) || []).every((t) => {
    if (t[0] === '#') return el.id === t.slice(1);
    if (t[0] === '.') return el.classList.contains(t.slice(1));
    const [, k, v] = t.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/) || [];
    return v !== undefined ? el.getAttribute(k) === v : el.getAttribute(k) !== null;
  }) && Boolean(mTag || seg);
};
const matchSel = (el, sel) => String(sel || '').split(',').some((ch) => {
  const ps = ch.trim().split(/\s+/).filter(Boolean);
  if (!ps.length || !matchOne(el, ps.at(-1))) return false;
  let cur = el.parentNode;
  for (let i = ps.length - 2; i >= 0; i--) { while (cur && !matchOne(cur, ps[i])) cur = cur.parentNode; if (!cur) return false; cur = cur.parentNode; }
  return true;
});

function createRadioTestDom() {
  const doc = { activeElement: null, defaultView: null, _l: [] };
  class El {
    constructor(tag = 'div', attrs = {}, parent = null) {
      Object.assign(this, { nodeType: 1, tagName: tag.toUpperCase(), ownerDocument: doc, id: '', _cls: new Set(), _attrs: new Map(), dataset: {}, children: [], parentNode: null, _l: [], value: '', checked: false, disabled: false, textContent: '', innerHTML: '', scrollTop: 0, scrollWidth: 0, clientWidth: 0, style: { display: '', zIndex: '', overflow: '', setProperty(k, v) { this[k] = String(v); }, getPropertyValue(k) { return this[k] ?? ''; } } });
      this.classList = { add: (...cs) => cs.forEach((c) => c && this._cls.add(c)), remove: (...cs) => cs.forEach((c) => this._cls.delete(c)), contains: (c) => this._cls.has(c), toggle: (c, f) => (f === undefined ? (this._cls.has(c) ? (this._cls.delete(c), false) : (this._cls.add(c), true)) : (f ? (this._cls.add(c), true) : (this._cls.delete(c), false))) };
      for (const [k, v] of Object.entries(attrs)) this.setAttribute(k, v);
      parent?.appendChild(this);
    }
    get className() { return [...this._cls].join(' '); } set className(v) { this._cls = new Set(String(v || '').split(/\s+/).filter(Boolean)); }
    get isConnected() { for (let p = this; p; p = p.parentNode) if (p === doc.documentElement) return true; return false; }
    setAttribute(k, v) { const sv = String(v); this._attrs.set(k, sv); if (k === 'id') this.id = sv; else if (k === 'class') this.className = sv; else if (k === 'value') this.value = sv; else if (k.startsWith('data-')) this.dataset[toCamel(k.slice(5))] = sv; }
    getAttribute(k) { return k === 'id' ? (this.id || null) : k === 'class' ? (this.className || null) : (k.startsWith('data-') && this.dataset[toCamel(k.slice(5))] !== undefined) ? this.dataset[toCamel(k.slice(5))] : (this._attrs.get(k) ?? null); }
    removeAttribute(k) { this._attrs.delete(k); } appendChild(c) { c.remove?.(); c.parentNode = this; this.children.push(c); return c; }
    insertAdjacentElement(pos, c) { if (pos === 'afterend' && this.parentNode) { c.remove?.(); c.parentNode = this.parentNode; const i = this.parentNode.children.indexOf(this); this.parentNode.children.splice(i >= 0 ? i + 1 : this.parentNode.children.length, 0, c); } return c; }
    remove() { const a = this.parentNode?.children; if (a) { const i = a.indexOf(this); if (i >= 0) a.splice(i, 1); this.parentNode = null; } }
    contains(o) { for (let c = o; c; c = c.parentNode) if (c === this) return true; return false; }
    matches(sel) { return matchSel(this, sel); } closest(sel) { for (let c = this; c?.nodeType === 1; c = c.parentNode) if (c.matches(sel)) return c; return null; }
    querySelectorAll(sel) { const out = []; const w = (n) => { for (const c of n.children) { if (c.matches(sel)) out.push(c); w(c); } }; w(this); return out; }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    addEventListener(t, fn, opt) { this._l.push({ t, fn, cap: typeof opt === 'boolean' ? opt : Boolean(opt?.capture) }); }
    removeEventListener(t, fn, opt) { const cap = typeof opt === 'boolean' ? opt : Boolean(opt?.capture); this._l = this._l.filter((x) => !(x.t === t && x.fn === fn && x.cap === cap)); }
    dispatchEvent(ev) {
      const e = { target: this, bubbles: true, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this._stop = true; }, ...(typeof ev === 'object' ? ev : { type: String(ev) }) };
      for (let c = this; c && !e._stop; c = c.parentNode) for (const h of [...c._l]) if (h.t === e.type && !h.cap) { e.currentTarget = c; h.fn.call(c, e); }
      return !e.defaultPrevented;
    }
  }
  doc.createElement = (t) => new El(t); doc.documentElement = new El('html'); doc.body = new El('body', {}, doc.documentElement);
  doc.querySelector = (s) => doc.documentElement.querySelector(s); doc.querySelectorAll = (s) => doc.documentElement.querySelectorAll(s); doc.getElementById = (id) => doc.documentElement.querySelector(`#${id}`);
  doc.addEventListener = (t, fn, opt) => doc._l.push({ t, fn, cap: typeof opt === 'boolean' ? opt : Boolean(opt?.capture) });
  doc.removeEventListener = (t, fn, opt) => { const cap = typeof opt === 'boolean' ? opt : Boolean(opt?.capture); doc._l = doc._l.filter((x) => !(x.t === t && x.fn === fn && x.cap === cap)); };

  const jq = (arg) => {
    const arr = !arg ? [] : typeof arg === 'string' ? doc.querySelectorAll(arg) : arg.nodeType ? [arg] : Array.isArray(arg) ? arg : arg[0] ? [arg[0]] : [];
    const o = Object.assign([...new Set(arr.filter(Boolean))], {
      first: () => jq(o.slice(0, 1)), not: (s) => jq(o.filter((e) => !e.matches(s))), find: (s) => jq(o.flatMap((e) => e.querySelectorAll(s))),
      each: (fn) => (o.forEach((e, i) => fn.call(e, i, e)), o), remove: () => (o.forEach((e) => e.remove()), o),
      hasClass: (c) => o.some((e) => e.classList.contains(c)),
      addClass: (c) => (o.forEach((e) => String(c).split(/\s+/).forEach((k) => k && e.classList.add(k))), o),
      removeClass: (c) => (o.forEach((e) => String(c).split(/\s+/).forEach((k) => k && e.classList.remove(k))), o),
      toggleClass: (c, f) => (o.forEach((e) => String(c).split(/\s+/).forEach((k) => k && e.classList.toggle(k, f))), o),
      attr: (k, v) => (v === undefined ? o[0]?.getAttribute(k) : (o.forEach((e) => e.setAttribute(k, v)), o)),
      removeAttr: (k) => (o.forEach((e) => e.removeAttribute(k)), o),
      prop: (k, v) => (v === undefined ? o[0]?.[k] : (o.forEach((e) => { e[k] = v; }), o)),
      val: (v) => (v === undefined ? (o[0]?.value ?? '') : (o.forEach((e) => { e.value = String(v); }), o)),
      text: (v) => (v === undefined ? (o[0]?.textContent ?? '') : (o.forEach((e) => { e.textContent = String(v); }), o)),
      html: (v) => (v === undefined ? (o[0]?.innerHTML ?? '') : (o.forEach((e) => { e.innerHTML = String(v); }), o)),
      css: (k, v) => (typeof k === 'string' && v === undefined ? (o[0]?.style?.[k] ?? '') : (o.forEach((e) => { if (e?.style && typeof k === 'string') e.style[k] = String(v); }), o)),
      show: () => (o.forEach((e) => { e.style.display = ''; }), o), hide: () => (o.forEach((e) => { e.style.display = 'none'; }), o),
      after: (html) => { const m = String(html).match(/id="([^"]+)"/); if (m) o[0]?.insertAdjacentElement('afterend', new El('button', { id: m[1] })); return o; },
      append: () => o, on: () => o, off: () => o, is: (s) => (s === ':visible' ? Boolean(o[0] && o[0].style.display !== 'none') : false),
    });
    return o;
  };
  const win = { document: doc, parent: null, localStorage: globalThis.localStorage, setTimeout, clearTimeout, addEventListener: (t, h, o) => doc.addEventListener(t, h, o), removeEventListener: (t, h, o) => doc.removeEventListener(t, h, o) };
  win.parent = win; doc.defaultView = win;
  return { doc, win, jq, El };
}

before(async () => {
  Object.assign(console, { log: (...a) => capturedLogs.push(a.join(' ')), info: (...a) => capturedLogs.push(a.join(' ')), debug: (...a) => capturedLogs.push(a.join(' ')) });
  const storage = { getItem: (k) => (env.lsMap.has(k) ? env.lsMap.get(k) : null), setItem: (k, v) => env.lsMap.set(k, String(v)), removeItem: (k) => env.lsMap.delete(k), clear: () => env.lsMap.clear() };
  Object.assign(globalThis, {
    localStorage: storage, SillyTavern: { getContext: () => ({ name1: '漂泊者' }) }, toastr: { info() {}, success() {}, warning() {}, error() {} },
    getVariables: (o) => (o?.type === 'chat' ? env.chatVars : o?.type === 'global' ? { fx_global_config: {} } : clone(env.mvuData)),
    insertOrAssignVariables: async (p, o) => { if (o?.type === 'chat') Object.assign(env.chatVars, clone(p)); },
    Mvu: { getMvuData: () => clone(env.mvuData), replaceMvuData: async (n) => { env.mvuData = clone(n); } },
    getLastMessageId: () => 2, getChatMessages: () => [{ message_id: 2, role: 'assistant', message: '夜风拂过茶馆。' }],
  });
  ({ ALLOWED_GLOBAL_KEYS } = await import('../shared/contracts/registry.js'));
  ({ DisposableStore } = await import('../shared/utils/dom.js'));
  ({ runAllRuntimeResets } = await import('../packages/terminal/core/services/store-kit.js'));
  radioCfgApi = await import('../packages/terminal/core/radio-config.js');
  ({ createRadioAutoBgm } = await import('../packages/terminal/core/radio-auto-bgm.js'));
  radioSetUi = await import('../packages/terminal/ui/radio-settings-ui.js');
  ({ getCurrentRoute } = await import('../packages/terminal/ui/shell/shell-router.js'));
  ({ resetOverlayStack } = await import('../packages/terminal/ui/kit/overlay-stack.js'));
});

beforeEach(() => {
  env.lsMap.clear(); env.chatVars = {};
  env.mvuData = { stat_data: { 世界: { 当前时间: '新历624年 3月12日 周三 21:00', 所在地点: '今州城茶馆' }, 剧情: { 剧情权重: 500 }, 角色: { 守岸人: { 是否在场: true, 心情: '温柔' } } } };
  radioCfgApi.resetRadioConfigCacheForTest();
});

after(() => {
  try { resetOverlayStack?.('test-end'); } catch {}
  try { runAllRuntimeResets?.('test-end'); } catch {}
  if (ALLOWED_GLOBAL_KEYS) delete globalThis[ALLOWED_GLOBAL_KEYS.WUWA_V2_RUNTIME];
  Object.assign(console, origConsole);
});

test('先约电台模板、tab-swipe 与 CSS tokens 完成外壳融合且零冲突', () => {
  const [radioHtml, setHtml, swipeJs, tokCss, islCss, baseTokCss, setJs] = [
    readTerm('ui/templates/radio-view.html'), readTerm('ui/templates/settings-views.html'),
    readTerm('ui/tab-swipe.js'), readTerm('ui/styles/radio-tokens.css'),
    readTerm('ui/styles/radio-island.css'), readTerm('ui/styles/tokens.css'), readTerm('ui/radio-settings-ui.js'),
  ];
  for (const [name, html] of [['radio-view.html', radioHtml], ['settings-views.html', setHtml]]) {
    assert.doesNotMatch(html, /\b(?:fx-radio-header|fx-radio-statusbar|fx-radio-set-hdr|fx-radio-set-statusbar|iosToast)\b/, `${name} 残留旧顶栏/Toast`);
  }
  assert.match(setHtml, /id="fx-view-set-radio"/); assert.match(setHtml, /id="fx-radio-cfg-vocal"/);
  assert.deepEqual([...swipeJs.matchAll(/export\s+(?:async\s+)?function\s+(\w+)/g)].map((m) => m[1]), ['bindRootTabSwipe', 'bindSwipeBackViews']);
  assert.doesNotMatch(swipeJs, /albumDetailView|nowPlayingSheet|fx-view-set-radio|is-radio-overlay|fxRadioBackBtn|fx-radio-set-back-btn|handleRadioBack|closeRadio/);
  assert.match(swipeJs, /from '\.\/kit\/gestures\.js'/);
  assert.doesNotMatch(tokCss, /--z-|:where\(|\.am-dark|\b(?:fx-radio-header|fx-radio-statusbar|fx-radio-set-hdr|fx-radio-set-statusbar|iosToast)\b/);
  assert.match(islCss, /var\(--fx-z-island-backdrop,\s*64\)/); assert.match(islCss, /var\(--fx-z-island,\s*66\)/);
  assert.doesNotMatch(islCss, /z-index:\s*(?:64|66|90|95|120)\s*;/);
  assert.match(baseTokCss, /--fx-z-island-backdrop:\s*64;/); assert.match(baseTokCss, /--fx-z-island:\s*66;/);
  assert.doesNotMatch(setJs, /addEventListener\([^)]*keydown[^)]*true|listen\([^)]*keydown[^)]*true|\bEscape\b/);
  assert.match(setJs, /from '\.\/shell\/shell-router\.js'/);
  assert.match(setJs, /id="fx-me-open-radio"[\s\S]*?<path d="M9 18V5l11-2v13"\/>[\s\S]*?<span class="fx-me-label">电台设置<\/span>/);
  assert.doesNotMatch(setJs, /fa-headphones/);
  const tplIdxJs = readTerm('ui/templates/index.js');
  assert.match(tplIdxJs, /id="fx-me-open-radio"[\s\S]*?<path d="M9 18V5l11-2v13"\/>[\s\S]*?<span class="fx-me-label">电台设置<\/span>/);
  assert.doesNotMatch(tplIdxJs, /fa-headphones/);
});

test('radio-config: 配置归一、1..20 区间夹紧与 autoBgmVocalPref 往返保真', () => {
  const { getRadioConfig, updateRadioConfig, subscribeRadioConfig, resetRadioConfigCacheForTest } = radioCfgApi;
  globalThis.window = { localStorage: globalThis.localStorage };
  env.lsMap.set('wuwa_radio_config_v2', JSON.stringify({ autoBgmEnabled: true, autoBgmInterval: -9, autoBgmVocalPref: ' VOCAL ', volume: 2.4, mediaSource: 'R2' }));
  resetRadioConfigCacheForTest();
  const c1 = getRadioConfig();
  assert.equal(c1.autoBgmEnabled, true); assert.equal(c1.autoBgmInterval, 1); assert.equal(c1.autoBgmVocalPref, 'vocal'); assert.equal(c1.volume, 1);
  const events = [], unsub = subscribeRadioConfig((n) => events.push(n.autoBgmVocalPref));
  const c2 = updateRadioConfig({ autoBgmInterval: 99, autoBgmVocalPref: 'instrumental', volume: -0.5 });
  assert.equal(c2.autoBgmInterval, 20); assert.equal(c2.autoBgmVocalPref, 'instrumental'); assert.equal(c2.volume, 0);
  assert.deepEqual(events, ['instrumental']); unsub();
  resetRadioConfigCacheForTest();
  assert.equal(getRadioConfig().autoBgmVocalPref, 'instrumental'); assert.equal(getRadioConfig().autoBgmInterval, 20);
  const c3 = updateRadioConfig({ autoBgmInterval: 'nan', autoBgmVocalPref: 'invalid_val' });
  assert.equal(c3.autoBgmInterval, 4); assert.equal(c3.autoBgmVocalPref, 'auto');
});

test('radio-auto-bgm: fx_radio_auto_state 持久化、去重与零 PVP 文案', async () => {
  for (const rel of ['core/radio-auto-bgm.js', 'core/radio-auto-bgm-helpers.js', 'data/radio-auto-bgm-prompt.js']) {
    const src = readTerm(rel);
    assert.equal(src.includes('PVP') || /\bPVP\b/i.test(src), false, `${rel} 含违禁 PVP`);
  }
  const tracks = [
    { id: 'trk_1', title: '潮声轻语', vocalType: '纯音乐', region: '今州', tags: ['日常'], hasLyrics: false },
    { id: 'trk_2', title: '星海守望', vocalType: '人声', region: '黑海岸', characters: ['守岸人'], isCharacterTheme: true, hasLyrics: true },
  ];
  const loaded = [];
  const fakeAudio = { repeat: 'all', shuffle: false, isPlaying: false, emit() {}, getCurrentTrack: () => null, loadTrack: (tr, o) => loaded.push({ id: tr.id, o }) };
  let capturedPrompt = '';
  const mkBgm = () => createRadioAutoBgm({
    audioEngine: fakeAudio, cooldownMs: 0, cooldownFloors: 1, retryDelayMs: 0,
    getConfig: () => ({ autoBgmEnabled: true, autoBgmInterval: 2, autoBgmVocalPref: 'instrumental' }),
    getCatalog: () => ({ tracks, trackById: new Map(tracks.map((t) => [t.id, t])) }),
    getCompactCatalog: () => tracks,
    generateRawFn: async (cfg) => { capturedPrompt = JSON.stringify(cfg); return '选曲完成。</konatan_planning~>' + JSON.stringify({ trackIds: ['trk_1', 'trk_2'], reason: '茶馆夜话纯音' }); },
  });
  const bgm1 = mkBgm();
  const r1 = await bgm1.onFloorFinished({ floorId: 1, role: 'assistant', message: '夜风微凉，茶烟袅袅。' });
  assert.equal(r1.triggered, false); assert.equal(r1.reason, 'interval_wait');
  assert.equal(env.chatVars.fx_radio_auto_state.turnsSinceLastPick, 1); bgm1.destroy();
  const bgm2 = mkBgm();
  assert.equal((await bgm2.onFloorFinished({ floorId: 1, role: 'assistant', message: '夜风微凉，茶烟袅袅。' })).reason, 'duplicate_floor');
  const r2 = await bgm2.onFloorFinished({ floorId: 2, role: 'assistant', message: '茶盏轻碰，话音柔和。' });
  assert.equal(r2.triggered, true); assert.equal(loaded[0]?.id, 'trk_1'); assert.match(capturedPrompt, /偏好: 优先纯音乐/);
  assert.equal(env.chatVars.fx_radio_auto_state.turnsSinceLastPick, 0); assert.equal(env.chatVars.fx_radio_auto_state.lastPickedTrackId, 'trk_1');
  bgm2.destroy();
});

test('radio-settings-ui: 通过 shell-router 导航关闭与控件绑定且无捕获期 Escape', () => {
  const { doc, win, jq, El } = createRadioTestDom();
  Object.assign(globalThis, { window: win, document: doc, $: jq });
  const panel = new El('div', { id: 'fx-main-panel', 'data-theme': 'light' }, doc.body);
  new El('span', { id: 'fx-header-title' }, panel); new El('button', { id: 'fx-back-btn' }, panel);
  new El('div', { id: 'fx-bottom-tabs' }, panel); new El('div', { id: 'fx-view-discover', class: 'fx-view' }, panel);
  new El('div', { id: 'fx-view-me', class: 'fx-view' }, panel);
  const feat = new El('div', { id: 'fx-view-set-features', class: 'fx-view' }, panel);
  new El('button', { id: 'fx-me-open-bounty' }, new El('div', { class: 'fx-me-group' }, feat));
  const setView = new El('div', { id: 'fx-view-set-radio', class: 'fx-view' }, panel);
  new El('div', { class: 'fx-set-sub-scroll' }, setView);
  const mk = (tag, attrs, p = setView) => new El(tag, attrs, p);
  mk('input', { id: 'fx-radio-cfg-auto', type: 'checkbox' }); mk('input', { id: 'fx-radio-cfg-interval', type: 'range', min: '1', max: '20' });
  mk('input', { id: 'val-radiointerval', type: 'number', min: '1', max: '20' });
  const segV = mk('div', { id: 'fx-radio-seg-vocal' });
  mk('input', { id: 'fx-radio-cfg-vocal', type: 'hidden', value: 'auto' }, segV); mk('button', { 'data-val': 'vocal' }, segV);
  mk('input', { id: 'fx-radio-cfg-island', type: 'checkbox' }); mk('input', { id: 'fx-radio-cfg-volume', type: 'range', min: '0', max: '100' });
  mk('input', { id: 'val-radiovolume', type: 'number', min: '0', max: '100' });
  const segS = mk('div', { id: 'fx-radio-seg-source' }); mk('input', { id: 'fx-radio-cfg-source', type: 'hidden', value: 'r2' }, segS);
  mk('div', { id: 'fx-radio-r2url-field' }); mk('input', { id: 'fx-radio-cfg-r2url', type: 'text' });
  mk('div', { id: 'fx-radio-customurl-field' }); mk('input', { id: 'fx-radio-cfg-customurl', type: 'text' });
  mk('div', { id: 'fx-radio-catalog-status' });
  ['fx-radio-btn-refresh', 'fx-radio-btn-clear-cache', 'fx-radio-btn-test-pick', 'fx-reset-radio-defaults'].forEach((id) => mk('button', { id }));

  const store = new DisposableStore();
  let manualPickCalls = 0;
  radioSetUi.bindRadioSettingsEvents({
    disposables: store,
    getAutoBgm: () => ({ triggerManualPick: async () => { manualPickCalls += 1; return { ok: true, track: { title: '今州长夜' }, tracks: [{ title: '今州长夜' }] }; } }),
  });
  assert.ok(doc.getElementById('fx-me-open-radio'));
  assert.equal(doc._l.some((x) => x.t === 'keydown' && x.cap), false);

  const pickBtn = doc.getElementById('fx-radio-btn-test-pick');
  assert.equal(pickBtn._l.some((x) => x.t === 'click'), true, '按当前剧情试选配乐按钮必须绑定 click 事件');
  pickBtn.dispatchEvent({ type: 'click', currentTarget: pickBtn });
  assert.equal(manualPickCalls, 1, '点击按当前剧情试选配乐按钮应触发 triggerManualPick');

  const resetBtn = doc.getElementById('fx-reset-radio-defaults');
  assert.equal(resetBtn._l.some((x) => x.t === 'click'), true, '电台恢复默认设置按钮必须绑定 click 事件');

  const numInt = doc.getElementById('val-radiointerval');
  numInt.value = '99'; numInt.dispatchEvent({ type: 'change' });
  assert.equal(radioCfgApi.getRadioConfig().autoBgmInterval, 20);
  segV.querySelector('button[data-val="vocal"]').dispatchEvent({ type: 'click' });
  assert.equal(radioCfgApi.getRadioConfig().autoBgmVocalPref, 'vocal');

  radioSetUi.openRadioSettingsView({ from: 'radio' });
  assert.equal(getCurrentRoute()?.routeId, 'overlay:set-radio');
  assert.equal(doc.getElementById('fx-header-title').textContent, '电台设置');
  assert.equal(radioSetUi.isRadioSettingsOverlayOpen(), true);
  assert.equal(radioSetUi.closeRadioSettingsOverlay(), true);
  assert.notEqual(getCurrentRoute()?.routeId, 'overlay:set-radio');
  assert.equal(radioSetUi.isRadioSettingsOverlayOpen(), false);
  radioSetUi.openRadioSettingsView({ from: 'settings' });
  assert.equal(radioSetUi.closeRadioSettingsOverlay({ immediate: true }), true);
  assert.equal(setView.classList.contains('active'), false);
  store.dispose();
});
