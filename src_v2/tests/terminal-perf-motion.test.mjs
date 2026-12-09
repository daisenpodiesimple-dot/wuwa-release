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
const STYLES_DIR = path.join(TERMINAL_DIR, 'ui', 'styles');
const readTerm = (rel) => fs.readFileSync(path.join(TERMINAL_DIR, rel), 'utf8');
const listCssFiles = () => fs.readdirSync(STYLES_DIR).filter((f) => f.endsWith('.css')).sort();

function walkTerminalFiles(dir = TERMINAL_DIR) {
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...walkTerminalFiles(full));
    else if (/\.(js|mjs|html|css)$/i.test(ent.name)) out.push(full);
  }
  return out;
}

const origConsole = { log: console.log, info: console.info, debug: console.debug };
const capturedLogs = [];
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const toCamel = (s) => s.replace(/-([a-z])/g, (_, c) => c.toUpperCase());

const env = { chatVars: {}, globalVars: { fx_global_config: {} }, mvuData: null, lsMap: new Map() };

function createMotionTestDom() {
  const doc = { activeElement: null, defaultView: null, _l: [] };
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
    for (let i = ps.length - 2; i >= 0; i--) {
      while (cur && !matchOne(cur, ps[i])) cur = cur.parentNode;
      if (!cur) return false;
      cur = cur.parentNode;
    }
    return true;
  });

  class El {
    constructor(tag = 'div', attrs = {}, parent = null) {
      Object.assign(this, {
        nodeType: 1, tagName: tag.toUpperCase(), ownerDocument: doc, id: '',
        _cls: new Set(), _attrs: new Map(), dataset: {}, children: [], parentNode: null, _l: [],
        value: '', checked: false, disabled: false, textContent: '', innerHTML: '',
        scrollTop: 0, scrollWidth: 0, clientWidth: 100, offsetWidth: 400, offsetHeight: 68, offsetTop: 68,
        style: {
          display: '', zIndex: '', overflow: '', transition: '', transform: '', opacity: '',
          setProperty(k, v) { this[k] = String(v); },
          getPropertyValue(k) { return this[k] ?? ''; },
          removeProperty(k) { delete this[k]; },
        },
      });
      this.classList = {
        add: (...cs) => cs.forEach((c) => c && this._cls.add(c)),
        remove: (...cs) => cs.forEach((c) => this._cls.delete(c)),
        contains: (c) => this._cls.has(c),
        toggle: (c, f) => (f === undefined
          ? (this._cls.has(c) ? (this._cls.delete(c), false) : (this._cls.add(c), true))
          : (f ? (this._cls.add(c), true) : (this._cls.delete(c), false))),
      };
      for (const [k, v] of Object.entries(attrs)) this.setAttribute(k, v);
      parent?.appendChild(this);
    }
    get className() { return [...this._cls].join(' '); }
    set className(v) { this._cls = new Set(String(v || '').split(/\s+/).filter(Boolean)); }
    get isConnected() { for (let p = this; p; p = p.parentNode) if (p === doc.documentElement) return true; return false; }
    get parentElement() { return this.parentNode; }
    setAttribute(k, v) {
      const sv = String(v);
      this._attrs.set(k, sv);
      if (k === 'id') this.id = sv;
      else if (k === 'class') this.className = sv;
      else if (k === 'value') this.value = sv;
      else if (k.startsWith('data-')) this.dataset[toCamel(k.slice(5))] = sv;
    }
    getAttribute(k) {
      if (k === 'id') return this.id || null;
      if (k === 'class') return this.className || null;
      if (k.startsWith('data-') && this.dataset[toCamel(k.slice(5))] !== undefined) return this.dataset[toCamel(k.slice(5))];
      return this._attrs.get(k) ?? null;
    }
    removeAttribute(k) { this._attrs.delete(k); if (k.startsWith('data-')) delete this.dataset[toCamel(k.slice(5))]; }
    appendChild(c) { c.remove?.(); c.parentNode = this; this.children.push(c); return c; }
    insertBefore(c, ref) {
      c.remove?.();
      c.parentNode = this;
      const idx = ref ? this.children.indexOf(ref) : -1;
      if (idx >= 0) this.children.splice(idx, 0, c);
      else this.children.push(c);
      return c;
    }
    remove() { const a = this.parentNode?.children; if (a) { const i = a.indexOf(this); if (i >= 0) a.splice(i, 1); this.parentNode = null; } }
    contains(o) { for (let c = o; c; c = c.parentNode) if (c === this) return true; return false; }
    matches(sel) { return matchSel(this, sel); }
    closest(sel) { for (let c = this; c?.nodeType === 1; c = c.parentNode) if (c.matches(sel)) return c; return null; }
    querySelectorAll(sel) { const out = []; const w = (n) => { for (const c of n.children) { if (c.matches(sel)) out.push(c); w(c); } }; w(this); return out; }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    getBoundingClientRect() { return { width: 400, height: 68, top: 0, left: 0, right: 400, bottom: 68 }; }
    addEventListener(t, fn, opt) { this._l.push({ t, fn, cap: typeof opt === 'boolean' ? opt : Boolean(opt?.capture) }); }
    removeEventListener(t, fn, opt) { const cap = typeof opt === 'boolean' ? opt : Boolean(opt?.capture); this._l = this._l.filter((x) => !(x.t === t && x.fn === fn && x.cap === cap)); }
  }

  doc.createElement = (t) => new El(t);
  doc.documentElement = new El('html');
  doc.head = new El('head', {}, doc.documentElement);
  doc.body = new El('body', {}, doc.documentElement);
  doc.querySelector = (s) => doc.documentElement.querySelector(s);
  doc.querySelectorAll = (s) => doc.documentElement.querySelectorAll(s);
  doc.getElementById = (id) => doc.documentElement.querySelector(`#${id}`);
  doc.addEventListener = (t, fn, opt) => doc._l.push({ t, fn, cap: typeof opt === 'boolean' ? opt : Boolean(opt?.capture) });
  doc.removeEventListener = (t, fn, opt) => { const cap = typeof opt === 'boolean' ? opt : Boolean(opt?.capture); doc._l = doc._l.filter((x) => !(x.t === t && x.fn === fn && x.cap === cap)); };

  const jq = (arg) => {
    const htmlTag = typeof arg === 'string' && /^<([a-zA-Z][\w-]*)\s*\/?>$/.exec(arg.trim());
    const arr = !arg ? [] : htmlTag ? [new El(htmlTag[1])] : typeof arg === 'string' ? doc.querySelectorAll(arg) : arg.nodeType ? [arg] : Array.isArray(arg) ? arg : arg[0] ? [arg[0]] : [];
    const o = Object.assign([...new Set(arr.filter(Boolean))], {
      first: () => jq(o.slice(0, 1)),
      not: (s) => jq(o.filter((e) => !e.matches(s))),
      find: (s) => jq(o.flatMap((e) => e.querySelectorAll(s))),
      each: (fn) => (o.forEach((e, i) => fn.call(e, i, e)), o),
      remove: () => (o.forEach((e) => e.remove()), o),
      hasClass: (c) => o.some((e) => e.classList.contains(c)),
      addClass: (c) => (o.forEach((e) => String(c).split(/\s+/).forEach((k) => k && e.classList.add(k))), o),
      removeClass: (c) => (o.forEach((e) => String(c).split(/\s+/).forEach((k) => k && e.classList.remove(k))), o),
      toggleClass: (c, f) => (o.forEach((e) => String(c).split(/\s+/).forEach((k) => k && e.classList.toggle(k, f))), o),
      attr: (k, v) => {
        if (k && typeof k === 'object') {
          for (const [ak, av] of Object.entries(k)) o.forEach((e) => e.setAttribute(ak, av));
          return o;
        }
        return v === undefined ? o[0]?.getAttribute(k) : (o.forEach((e) => e.setAttribute(k, v)), o);
      },
      removeAttr: (k) => (o.forEach((e) => e.removeAttribute(k)), o),
      prop: (k, v) => (v === undefined ? o[0]?.[k] : (o.forEach((e) => { e[k] = v; }), o)),
      val: (v) => (v === undefined ? (o[0]?.value ?? '') : (o.forEach((e) => { e.value = String(v); }), o)),
      text: (v) => (v === undefined ? (o[0]?.textContent ?? '') : (o.forEach((e) => { e.textContent = String(v); }), o)),
      html: (v) => (v === undefined ? (o[0]?.innerHTML ?? '') : (o.forEach((e) => { e.innerHTML = String(v); }), o)),
      css: (k, v) => (typeof k === 'string' && v === undefined ? (o[0]?.style?.[k] ?? '') : (o.forEach((e) => { if (e?.style && typeof k === 'string') e.style[k] = String(v); }), o)),
      show: () => (o.forEach((e) => { if (e.style.display === 'none') e.style.display = ''; }), o),
      hide: () => (o.forEach((e) => { e.style.display = 'none'; }), o),
      empty: () => (o.forEach((e) => { [...e.children].forEach((c) => c.remove()); e.innerHTML = ''; }), o),
      append: (ch) => {
        if (typeof ch === 'string') {
          const m = ch.match(/<button[^>]*id="([^"]+)"[^>]*>/);
          if (m && o[0]) new El('button', { id: m[1] }, o[0]);
        } else if (ch?.nodeType) o[0]?.appendChild(ch);
        return o;
      },
      before: (ch) => {
        const node = ch?.nodeType ? ch : ch?.[0]?.nodeType ? ch[0] : null;
        if (node && o[0]?.parentNode) o[0].parentNode.insertBefore(node, o[0]);
        return o;
      },
      outerWidth: () => o[0]?.offsetWidth || 400,
      outerHeight: () => o[0]?.offsetHeight || 600,
      width: () => o[0]?.offsetWidth || 400,
      height: () => o[0]?.offsetHeight || 600,
      offset: () => ({ left: 0, top: 0 }),
      on: () => o,
      off: () => o,
      is: (s) => (s === ':visible' ? Boolean(o[0] && o[0].style.display !== 'none') : s === ':hidden' ? Boolean(!o[0] || o[0].style.display === 'none') : false),
    });
    return o;
  };
  const win = {
    document: doc,
    parent: null,
    innerWidth: 1280,
    innerHeight: 800,
    localStorage: globalThis.localStorage,
    setTimeout,
    clearTimeout,
    requestAnimationFrame: (fn) => setTimeout(fn, 0),
    cancelAnimationFrame: clearTimeout,
    matchMedia: () => ({ matches: false }),
    getComputedStyle: (el) => el.style,
    addEventListener: (t, h, o) => doc.addEventListener(t, h, o),
    removeEventListener: (t, h, o) => doc.removeEventListener(t, h, o),
  };
  win.parent = win;
  doc.defaultView = win;
  return { doc, win, jq, El };
}

let ALLOWED_GLOBAL_KEYS, runAllRuntimeResets, uiState, uiHooks;
let OVERLAY_VIEW_MAP, ensureTerminalRoutesRegistered, resolveTargetViewConfig;
let OVERLAY_LAYER_TOKENS, resolveLayerZIndex, resetOverlayStack;
let navigateTo, goBack, getCurrentRoute, getRouteDef;
let openTerminalPanel, executeCloseTerminal, syncHeaderAndViews, handleHeaderBack, switchSubView;
let createRadioApp;

before(async () => {
  Object.assign(console, {
    log: (...a) => capturedLogs.push(a.join(' ')),
    info: (...a) => capturedLogs.push(a.join(' ')),
    debug: (...a) => capturedLogs.push(a.join(' ')),
  });
  const storage = {
    getItem: (k) => (env.lsMap.has(k) ? env.lsMap.get(k) : null),
    setItem: (k, v) => env.lsMap.set(k, String(v)),
    removeItem: (k) => env.lsMap.delete(k),
    clear: () => env.lsMap.clear(),
  };
  Object.assign(globalThis, {
    localStorage: storage,
    SillyTavern: { getContext: () => ({ name1: '漂泊者' }) },
    toastr: { info() {}, success() {}, warning() {}, error() {} },
    getVariables: (o) => (o?.type === 'chat' ? env.chatVars : o?.type === 'global' ? env.globalVars : clone(env.mvuData)),
    insertOrAssignVariables: async (p, o) => { Object.assign(o?.type === 'global' ? env.globalVars : env.chatVars, clone(p)); },
    getChatMessages: () => [{ message_id: 2, role: 'assistant', message: '今州夜色微凉。' }],
    getLastMessageId: () => 2,
    Mvu: { getMvuData: () => clone(env.mvuData), replaceMvuData: async (n) => { env.mvuData = clone(n); } },
  });

  ({ ALLOWED_GLOBAL_KEYS } = await import('../shared/contracts/registry.js'));
  ({ runAllRuntimeResets } = await import('../packages/terminal/core/services/store-kit.js'));
  ({ uiState, uiHooks } = await import('../packages/terminal/core/state.js'));
  ({ OVERLAY_VIEW_MAP, ensureTerminalRoutesRegistered, resolveTargetViewConfig } = await import('../packages/terminal/ui/kit/view-routes.js'));
  ({ OVERLAY_LAYER_TOKENS, resolveLayerZIndex, resetOverlayStack } = await import('../packages/terminal/ui/kit/overlay-stack.js'));
  ({ navigateTo, goBack, getCurrentRoute, getRouteDef } = await import('../packages/terminal/ui/shell/shell-router.js'));
  ({ openTerminalPanel, executeCloseTerminal, syncHeaderAndViews, handleHeaderBack, switchSubView } = await import('../packages/terminal/ui/shell-layout.js'));
  ({ createRadioApp } = await import('../packages/terminal/ui/radio-controller.js'));
});

beforeEach(() => {
  env.lsMap.clear();
  env.chatVars = {};
  env.globalVars = { fx_global_config: { panel_opacity: 90, hide_backdrop: false } };
  env.mvuData = { stat_data: { 世界: { 当前时间: '新历624年 3月12日 周三 21:00', 所在地点: '今州城' }, 剧情: { 剧情权重: 500 }, 角色: {} } };
});

after(() => {
  try { resetOverlayStack?.('test-end'); } catch {}
  try { runAllRuntimeResets?.('test-end'); } catch {}
  if (ALLOWED_GLOBAL_KEYS) delete globalThis[ALLOWED_GLOBAL_KEYS.WUWA_V2_RUNTIME];
  Object.assign(console, origConsole);
});

test('CSS 静态性能红线：0 backdrop-filter 过渡、0 非合成无限 @keyframes、0 transition:all、0 高危通配、0 错误 will-change', () => {
  const cssFiles = listCssFiles();
  assert.ok(cssFiles.length >= 20, '应扫描 terminal/ui/styles/*.css');

  const allRules = [];
  for (const file of cssFiles) {
    const css = fs.readFileSync(path.join(STYLES_DIR, file), 'utf8');
    allRules.push({ file, css });

    // 1. 0 处 backdrop-filter 出现在 transition 属性中
    for (const m of css.matchAll(/transition\s*:([^;{}]+)/gi)) {
      assert.equal(/backdrop-filter/i.test(m[1]), false, `${file} 禁止对 backdrop-filter 做 transition: ${m[0]}`);
    }

    // 2. 0 处 transition: all
    assert.equal(/transition\s*:\s*all\b/i.test(css), false, `${file} 禁止使用 transition: all`);

    // 3. 0 处高危最右通配选择器 #fx-main-panel * / #fx-view-radio:not(.active) * / #cg-viewer *
    assert.equal(
      /(?:^|[,\s])#fx-main-panel\s+\*(?=[\s,{:])/m.test(css),
      false,
      `${file} 禁止高危最右通配选择器 #fx-main-panel *`
    );
    assert.equal(
      /#fx-view-radio:not\(\.active\)\s+\*(?=[\s,{:])/m.test(css),
      false,
      `${file} 禁止高危最右通配选择器 #fx-view-radio:not(.active) *`
    );
    assert.equal(
      /(?:^|[,\s])#cg-viewer\s+\*(?=[\s,{:])/m.test(css),
      false,
      `${file} 禁止高危最右通配选择器 #cg-viewer *`
    );

    // 4. .dynamic-island 不含 will-change 对 top/width/height/border-radius 的声明
    for (const m of css.matchAll(/\.dynamic-island[^{]*\{([^}]*)\}/gi)) {
      const wc = m[1].match(/will-change\s*:([^;]+)/i);
      if (wc) {
        assert.equal(
          /\b(?:top|width|height|border-radius)\b/i.test(wc[1]),
          false,
          `${file} .dynamic-island 禁止 will-change 触碰布局属性: ${wc[0]}`
        );
      }
    }
  }

  // 5. 0 个无限 @keyframes 动画触碰 height 或 box-shadow
  const combinedCss = allRules.map((x) => x.css).join('\n');
  for (const { file, css } of allRules) {
    for (const m of css.matchAll(/@keyframes\s+([\w-]+)\s*\{((?:[^{}]|\{[^{}]*\})*)\}/g)) {
      const [, name, body] = m;
      if (/\b(?:height|box-shadow)\s*:/i.test(body)) {
        const infRe = new RegExp(`animation[^;]*\\b${name}\\b[^;]*\\binfinite\\b|\\binfinite\\b[^;]*\\b${name}\\b`, 'i');
        assert.equal(infRe.test(combinedCss), false, `${file} 无限 @keyframes ${name} 禁止动画 height 或 box-shadow`);
      }
    }
  }
});

test('移动端 2A 降级、关键滚动容器 overscroll-behavior:contain、dvh 渐进声明与死类名清零', () => {
  const shellCss = readTerm('ui/styles/shell-chat.css');
  const appearCss = readTerm('ui/styles/chat-appearance.css');

  // 1. 触屏移动端 2A 降级规则覆盖半透明面板与壁纸气泡
  const mobileMediaRe = /@media\s*\(\s*hover:\s*none\s*\)\s*and\s*\(\s*pointer:\s*coarse\s*\)\s*\{([\s\S]*)$/;
  const shellMobile = shellCss.match(mobileMediaRe);
  assert.ok(shellMobile, 'shell-chat.css 应存在 @media (hover: none) and (pointer: coarse) 降级块');
  assert.match(shellMobile[1], /#fx-main-panel[\s\S]*backdrop-filter:\s*none/);

  const appearMobile = appearCss.match(mobileMediaRe);
  assert.ok(appearMobile, 'chat-appearance.css 应存在 @media (hover: none) and (pointer: coarse) 降级块');
  assert.match(appearMobile[1], /\.fx-has-wallpaper[\s\S]*\.fx-msg-bubble[\s\S]*backdrop-filter:\s*none/);

  // 2. 关键滚动容器具备 overscroll-behavior: contain
  const requiredOverscroll = [
    ['ui/styles/shell-chat.css', /#fx-chat-area[^}]*overscroll-behavior:\s*contain/],
    ['ui/styles/contact-list.css', /#fx-view-list[^}]*overscroll-behavior:\s*contain/],
    ['ui/styles/cg-gallery.css', /#fx-view-cg[^}]*overscroll-behavior:\s*contain/],
    ['ui/styles/moments.css', /overscroll-behavior:\s*contain/],
    ['ui/styles/forum.css', /overscroll-behavior:\s*contain/],
    ['ui/styles/forum-detail.css', /\.fx-frm-detail-scroll[^}]*overscroll-behavior:\s*contain/],
    ['ui/styles/bounty.css', /overscroll-behavior:\s*contain/],
    ['ui/styles/oracle.css', /overscroll-behavior:\s*contain/],
    ['ui/styles/radio-tokens.css', /\.ios-scroll[^}]*overscroll-behavior:\s*contain/],
    ['ui/styles/settings-tabs-extra.css', /\.fx-set-sub-scroll[^}]*overscroll-behavior:\s*contain/],
  ];
  for (const [rel, re] of requiredOverscroll) {
    assert.match(readTerm(rel), re, `${rel} 关键滚动容器缺少 overscroll-behavior: contain`);
  }

  // 3. 关键 vh 布局均具备 dvh 渐进声明
  for (const file of listCssFiles()) {
    const lines = fs.readFileSync(path.join(STYLES_DIR, file), 'utf8').split(/\r?\n/);
    lines.forEach((line, idx) => {
      if (/\d+(?:\.\d+)?vh\b/i.test(line) && !/--fx-panel-vh/.test(line)) {
        const windowTxt = lines.slice(Math.max(0, idx - 1), Math.min(lines.length, idx + 3)).join(' ');
        assert.match(windowTxt, /\d+(?:\.\d+)?dvh\b/i, `${file}:${idx + 1} 存在未配 dvh 回退的 vh 声明: ${line.trim()}`);
      }
    });
  }

  // 4. 死类名 is-radio-overlay 与 fx-anim-slide-out 在 terminal/ 源码中已清零
  for (const full of walkTerminalFiles()) {
    const txt = fs.readFileSync(full, 'utf8');
    const rel = path.relative(TERMINAL_DIR, full);
    assert.equal(/\bis-radio-overlay\b/.test(txt), false, `${rel} 残留死类名 is-radio-overlay`);
    assert.equal(/\bfx-anim-slide-out\b/.test(txt), false, `${rel} 残留死类名 fx-anim-slide-out`);
  }
});

test('模板、路由与浮层令牌契约：nowPlayingSheet、overlay:set-radio、overlay-stack island、电台透明底色', () => {
  // 1. #nowPlayingSheet 带有 data-no-swipe="1" 且不带 data-swipe-layer="1"
  const radioHtml = readTerm('ui/templates/radio-view.html');
  const npTag = radioHtml.match(/<div[^>]*id="nowPlayingSheet"[^>]*>/);
  assert.ok(npTag, 'radio-view.html 应包含 #nowPlayingSheet');
  assert.match(npTag[0], /data-no-swipe="1"/);
  assert.doesNotMatch(npTag[0], /data-swipe-layer="1"/);

  // 2. overlay:set-radio 标题为 '电台设置'
  assert.equal(OVERLAY_VIEW_MAP['set-radio']?.title, '电台设置');
  ensureTerminalRoutesRegistered();
  assert.equal(getRouteDef('overlay:set-radio')?.title, '电台设置');
  uiState.activeOverlayView = 'set-radio';
  assert.equal(resolveTargetViewConfig().title, '电台设置');
  uiState.activeOverlayView = null;

  // 3. overlay-stack 包含 'island' / 'island-backdrop' 令牌且 resolveLayerZIndex('island') 有效
  assert.ok('island' in OVERLAY_LAYER_TOKENS);
  assert.ok('island-backdrop' in OVERLAY_LAYER_TOKENS);
  assert.equal(Number.isFinite(OVERLAY_LAYER_TOKENS.island.rank), true);
  assert.equal(Number.isFinite(OVERLAY_LAYER_TOKENS['island-backdrop'].rank), true);
  const islandZ = resolveLayerZIndex('island');
  assert.match(islandZ, /\d+/, 'resolveLayerZIndex("island") 应返回含有效数字的 CSS 变量值');
  assert.equal(Number(resolveLayerZIndex('island', 66)), 66);

  // 4. #fx-view-radio 背景透明（避免退出 260ms 闪烁）
  const radioTokCss = readTerm('ui/styles/radio-tokens.css');
  assert.match(radioTokCss, /#fx-main-panel\s+#fx-view-radio\s*\{[^}]*background:\s*transparent\s*;/);
});

test('radio:main 单次顶栏同步契约、返回不重播正向入场动画与 270ms 内关开无残留 .fx-anim-down', async () => {
  const { doc, win, jq, El } = createMotionTestDom();
  Object.assign(globalThis, { window: win, document: doc, $: jq });

  const panel = new El('div', { id: 'fx-main-panel', 'data-theme': 'light' }, doc.body);
  panel.style.display = 'none';
  new El('div', { id: 'fx-backdrop' }, doc.body);
  new El('div', { id: 'fx-panel-reset-pill' }, doc.body);
  new El('div', { id: 'fx-unauth-mask' }, panel);
  const hdr = new El('div', { class: 'fx-header' }, panel);
  const hdrMain = new El('div', { class: 'fx-header-main' }, hdr);
  new El('div', { class: 'fx-header-left' }, hdrMain);
  new El('button', { id: 'fx-back-btn' }, hdrMain);
  const hdrTitle = new El('span', { id: 'fx-header-title' }, hdrMain);
  new El('div', { id: 'fx-header-sign' }, hdrMain);
  new El('div', { class: 'fx-header-right' }, hdrMain);
  new El('div', { id: 'fx-global-status' }, panel);
  new El('div', { id: 'fx-view-list', class: 'fx-view' }, panel);
  new El('div', { id: 'fx-view-chat', class: 'fx-view' }, panel);
  new El('div', { id: 'fx-view-discover', class: 'fx-view' }, panel);
  new El('div', { id: 'fx-view-set-radio', class: 'fx-view' }, panel);
  const radioView = new El('section', { id: 'fx-view-radio', class: 'fx-view' }, panel);
  const appEl = new El('div', { id: 'appleMusicApp' }, radioView);
  new El('div', { class: 'am-views' }, appEl);
  new El('input', { id: 'searchInput' }, appEl);
  new El('div', { id: 'nowPlayingSheet' }, appEl);
  new El('div', { id: 'fx-bottom-tabs' }, panel);
  new El('button', { id: 'fx-float-close-btn' }, hdrMain);

  // 1. 统计 radio:main 导航时顶栏标题同步次数（应仅 1 次，不重排闪烁）
  let titleWriteCount = 0;
  let currentTitleVal = hdrTitle.textContent;
  Object.defineProperty(hdrTitle, 'textContent', {
    get: () => currentTitleVal,
    set: (v) => { currentTitleVal = String(v); titleWriteCount++; },
    configurable: true,
  });

  const fakeCatalog = {
    getCatalogState: () => ({ tracks: [], albums: [], trackById: new Map(), albumById: new Map(), playlists: [] }),
    subscribeRadioCatalog: () => () => {},
  };
  const fakeAudio = {
    audio: { currentTime: 0, duration: 0 }, isPlaying: false, isLoading: false, bufferedRatio: 0,
    init() {}, destroy() {}, on: () => () => {}, getCurrentTrack: () => null, getVolume: () => 0.8, setQueue() {},
  };
  const radioApp = createRadioApp({
    rootEl: radioView,
    hostBridge: { panelEl: panel, getTheme: () => 'light' },
    core: { catalog: fakeCatalog, audioEngine: fakeAudio },
  });

  uiHooks.openRadioView = (params) => radioApp.open(params);
  uiHooks.closeRadioIfOpen = (opts) => radioApp.close(typeof opts === 'string' ? { immediate: opts === 'immediate', viaBack: opts === 'back' } : opts);
  uiHooks.getRadioHeaderTitle = () => radioApp.getHeaderMeta().title;
  uiHooks.getRadioHeaderActions = () => radioApp.getHeaderMeta().actions;
  uiHooks.renderContactList = () => { syncHeaderAndViews(); };
  uiHooks.buildContactList = () => {};
  uiHooks.renderDiscoverTab = () => {};

  openTerminalPanel({ tab: 'feixun', skipUnauth: true });
  assert.equal(panel.style.display, 'flex');
  assert.equal(panel.classList.contains('fx-anim-down'), false);

  // 0. 聊天页点左上角返回联系人列表时，必须保留 fx-anim-slide-back 退场/返回动画（不得被二次同视图渲染抹掉）
  const listView = doc.getElementById('fx-view-list');
  const chatView = doc.getElementById('fx-view-chat');
  uiState.currentChatChar = '长离';
  switchSubView('chat');
  assert.equal(getCurrentRoute()?.routeId, 'feixun:chat');
  assert.equal(chatView.classList.contains('fx-anim-slide-in'), true, '进入聊天页应播放 fx-anim-slide-in');
  syncHeaderAndViews();
  assert.equal(chatView.classList.contains('fx-anim-slide-in'), true, '同视图重复 syncHeaderAndViews 不得抹掉正在播放的入场动画');
  let listBuiltOnBack = 0;
  uiHooks.buildContactList = () => { listBuiltOnBack += 1; };
  handleHeaderBack();
  assert.equal(getCurrentRoute()?.routeId, 'feixun:list');
  assert.equal(listBuiltOnBack, 1, '从聊天页返回应直接刷新联系人列表');
  assert.equal(listView.classList.contains('fx-anim-slide-back'), true, '从聊天页点左上角返回必须保留 fx-anim-slide-back 动画');

  openTerminalPanel({ tab: 'discover', skipUnauth: true });

  titleWriteCount = 0;
  navigateTo('radio:main', { source: 'discover' });
  assert.equal(getCurrentRoute()?.routeId, 'radio:main');
  assert.equal(titleWriteCount, 1, 'radio:main 路由进入应由 renderActiveRoute 单次同步顶栏');
  assert.equal(hdrTitle.textContent, '先约电台');

  // 2. 切至电台设置后再返回，reason==='back' 不得重播正向 launch-from-icon
  navigateTo('overlay:set-radio');
  assert.equal(getCurrentRoute()?.routeId, 'overlay:set-radio');
  assert.equal(hdrTitle.textContent, '电台设置');
  assert.equal(goBack(), true);
  assert.equal(getCurrentRoute()?.routeId, 'radio:main');
  assert.equal(appEl.classList.contains('launch-from-icon'), false, '从电台设置返回不应触发正向 launch-from-icon');
  assert.equal(appEl.classList.contains('return-from-overlay'), true);

  // 3. 关闭终端并在 270ms 内快速重开：无残留 .fx-anim-down 且跨过 270ms 后面板仍可见
  const closeP = executeCloseTerminal();
  assert.equal(panel.classList.contains('fx-anim-down'), true);
  await new Promise((r) => setTimeout(r, 30));
  openTerminalPanel({ tab: 'feixun', skipUnauth: true });
  assert.equal(panel.classList.contains('fx-anim-down'), false);
  assert.equal(panel.style.display, 'flex');

  await closeP;
  await new Promise((r) => setTimeout(r, 290));
  assert.equal(panel.classList.contains('fx-anim-down'), false, '270ms 定时器被取消后不应残留 .fx-anim-down');
  assert.equal(panel.style.display, 'flex', '快速重开后面板不应被延迟隐藏');
  radioApp.destroy();
});

test('实机反馈回归防线：入口图标核心样式、弹窗淡入、灵动岛防误触与暂停平铺、小手机遮罩分离、光带模糊恢复', () => {
  const meTabCss = fs.readFileSync(path.join(STYLES_DIR, 'me-tab.css'), 'utf8');
  for (const sel of ['.fx-me-ico.is-rose', '.fx-ora-me-ico', '.fx-discover-oracle-ico', '.fx-bty-discover-ico', '.fx-discover-radio-pill']) {
    assert.ok(meTabCss.includes(sel), `核心样式 me-tab.css 必须常驻入口图标样式: ${sel}`);
  }
  assert.match(meTabCss, /\.fx-discover-radio-pill\.is-paused\s+\.fx-mini-bars\s+span\s*\{[^}]*animation:\s*none/, '发现页电台暂停波形必须停动画并回落平铺');
  assert.match(meTabCss, /#fx-view-discover\.active\s+\.fx-discover-radio-pill:not\(\.is-paused\)\s+\.fx-mini-bars\s+span\s*\{[^}]*animation:\s*fxMiniEq\s+var\(--eq-dur/, '发现页播放波形必须通过 CSS 变量保留各条独立周期与相位，防止 shorthand 覆写导致三柱等高齐跳');

  const motionCss = fs.readFileSync(path.join(STYLES_DIR, 'motion.css'), 'utf8');
  assert.match(motionCss, /\.fx-modal\s*\{[^}]*transition:\s*opacity/, '弹窗必须保留双向透明度过渡');
  assert.doesNotMatch(motionCss, /\.fx-modal\.is-open[^}]*animation:/, '禁止入场动画覆盖关闭过渡');

  const islandCss = fs.readFileSync(path.join(STYLES_DIR, 'radio-island.css'), 'utf8');
  assert.equal(/\.dynamic-island\.has-lyric\s+\.island-lyric-row/.test(islandCss), false, '禁止未限定 state-expanded 的 .has-lyric .island-lyric-row 覆盖收起态点击');
  assert.match(islandCss, /\.dynamic-island\.state-expanded\.has-lyric\s+\.island-lyric-row/, '仅展开态允许歌词行可点');
  assert.match(islandCss, /\.waveform\.paused\s+\.waveform-bar[\s\S]*?animation:\s*none/, '灵动岛暂停波形必须关闭动画以横向平铺');
  assert.match(islandCss, /\.waveform:not\(\.paused\)\s+\.waveform-bar\s*\{[^}]*animation:\s*islandWaveBar\s+var\(--wave-dur/, '灵动岛播放波形必须通过 CSS 变量保留各条独立周期与相位，防止 shorthand 覆写导致齐跳');

  const packagesDir = path.resolve(TERMINAL_DIR, '..');
  const phoneCss = fs.readFileSync(path.join(packagesDir, 'regex-feixun-phone', 'ui', 'styles', '03-chat-appearance.css'), 'utf8');
  assert.match(phoneCss, /\[data-fx-has-wallpaper\]\s+\.fxp-sender-name/, '小手机壁纸模式需单独为发送人名字加遮罩');
  assert.match(phoneCss, /\[data-fx-has-wallpaper\]\s+\.fxp-sender-time/, '小手机壁纸模式需单独为时间加遮罩');
  assert.equal(/\[data-fx-has-wallpaper\]\s+\.fxp-sender\s*,/.test(phoneCss), false, '禁止给整行 .fxp-sender 加合并底条遮罩');

  const waveJs = fs.readFileSync(path.join(packagesDir, 'plot-logic', 'ui', 'atlas-wave-svg.js'), 'utf8');
  assert.ok(waveJs.includes('wuwa-atlas-mist-blur') && waveJs.includes('wuwa-atlas-band-blur'), '漂泊行迹总览光带必须保留边缘柔光模糊滤镜');

  const shellCss = fs.readFileSync(path.join(STYLES_DIR, 'shell-chat.css'), 'utf8');
  assert.match(shellCss, /--SmartThemeShadowColor:\s*transparent/, '终端根容器需归零酒馆全局阴影变量');
  assert.match(shellCss, /:is\(#fx-main-panel[\s\S]*?:is\(div,\s*span,[\s\S]*?text-shadow:\s*none\s*!important/, '终端后代文本标签必须强制清除酒馆默认文字阴影（零通配符）');

  const cgCss = fs.readFileSync(path.join(STYLES_DIR, 'cg-gallery.css'), 'utf8');
  assert.match(cgCss, /#cg-viewer\s+:is\([^)]+\)\s*\{\s*text-shadow:\s*none\s*!important;/, 'CG 大图查看器后代必须清除文字阴影');
  assert.match(cgCss, /\.cg-card\s+:is\([^)]+\)\s*\{\s*text-shadow:\s*none\s*!important;/, '正文 CG 图卡后代必须清除文字阴影');
  assert.match(cgCss, /\.cg-contrib-name\s*\{[^}]*background-clip:\s*text[^}]*-webkit-text-fill-color:\s*transparent[^}]*text-shadow:\s*none\s*!important/, '图鉴贡献者名字必须保留彩色渐变且禁用文字阴影遮盖');

  for (const full of walkTerminalFiles()) {
    if (!full.endsWith('.js')) continue;
    const js = fs.readFileSync(full, 'utf8');
    assert.equal(
      /\.listen\([^,\n]+,\s*(?:async\s*)?(?:\(|function\b)/.test(js),
      false,
      `${path.relative(TERMINAL_DIR, full)} 存在漏传事件名参数的 .listen(target, fn) 调用`
    );
  }
});
