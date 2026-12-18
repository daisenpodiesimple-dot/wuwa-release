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

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../..');
const TERMINAL_DIR = path.join(REPO_ROOT, 'src_v2/packages/terminal');
const readTerm = (rel) => fs.readFileSync(path.join(TERMINAL_DIR, rel), 'utf8');
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const toCamel = (s) => s.replace(/-([a-z])/g, (_, c) => c.toUpperCase());

const origConsole = { log: console.log, info: console.info, debug: console.debug };
const capturedLogs = [];

function createMockStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), clear: () => m.clear() };
}

function createMockIndexedDB() {
  const dbs = new Map(), stats = { openCount: 0, closeCount: 0 };
  const makeReq = (exec) => {
    const ls = new Map();
    const req = {
      result: undefined, error: null,
      addEventListener: (t, fn) => { if (!ls.has(t)) ls.set(t, []); ls.get(t).push(fn); },
      _emit: (t, ev) => { for (const fn of ls.get(t) || []) fn(ev); if (typeof req[`on${t}`] === 'function') req[`on${t}`](ev); },
    };
    queueMicrotask(() => exec(req));
    return req;
  };
  return {
    stats, dbs,
    open(dbName, version = 1) {
      stats.openCount++;
      return makeReq((openReq) => {
        let storeMap = dbs.get(dbName);
        const needUpgrade = !storeMap;
        if (!storeMap) { storeMap = new Map(); dbs.set(dbName, storeMap); }
        const dbObj = {
          name: dbName, version,
          objectStoreNames: { contains: (s) => storeMap.has(s) },
          createObjectStore: (s) => { if (!storeMap.has(s)) storeMap.set(s, new Map()); },
          close: () => { stats.closeCount++; },
          addEventListener() {},
          transaction(storeNames) {
            const sName = Array.isArray(storeNames) ? storeNames[0] : storeNames;
            if (!storeMap.has(sName)) storeMap.set(sName, new Map());
            const kv = storeMap.get(sName);
            const txL = new Map();
            let scheduled = false;
            const tx = {
              addEventListener(t, fn) { if (!txL.has(t)) txL.set(t, []); txL.get(t).push(fn); },
              _done() { if (!scheduled) { scheduled = true; queueMicrotask(() => { for (const fn of txL.get('complete') || []) fn({}); }); } },
              objectStore: () => ({
                get: (k) => makeReq((r) => { r.result = kv.get(k); r._emit('success', { target: r }); tx._done(); }),
                put: (v, k) => makeReq((r) => { kv.set(k, v); r.result = k; r._emit('success', { target: r }); tx._done(); }),
                delete: (k) => makeReq((r) => { kv.delete(k); r._emit('success', { target: r }); tx._done(); }),
                clear: () => makeReq((r) => { kv.clear(); r._emit('success', { target: r }); tx._done(); }),
                getAllKeys: () => makeReq((r) => { r.result = Array.from(kv.keys()); r._emit('success', { target: r }); tx._done(); }),
                getAll: () => makeReq((r) => { r.result = Array.from(kv.values()); r._emit('success', { target: r }); tx._done(); }),
              }),
            };
            return tx;
          },
        };
        openReq.result = dbObj;
        if (needUpgrade) openReq._emit('upgradeneeded', { target: openReq });
        openReq._emit('success', { target: openReq });
      });
    },
  };
}

function createRuntimeDom({ htmlCollectionArea = false } = {}) {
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

  function parseHtmlNodesFromStr(html) {
    const out = [];
    const s = String(html || '').trim();
    if (!s) return out;
    if (s.includes('data-row-msgid="')) {
      if (s.includes('fx-load-more')) out.push(new El('div', { id: 'fx-load-more', class: 'fx-load-more' }));
      if (s.includes('fx-time-divider')) out.push(new El('div', { class: 'fx-time-divider' }));
      for (const m of s.matchAll(/data-row-msgid="([^"]+)"/g)) {
        const cls = s.includes('fx-msg-poke-wrapper') ? 'fx-msg-poke-wrapper' : 'fx-msg-row';
        out.push(new El('div', { class: cls, 'data-row-msgid': m[1] }));
      }
      return out;
    }
    if (s.includes('class="cg-chip')) {
      for (const m of s.matchAll(/<button\b([^>]*)>/g)) {
        const attrs = {};
        const clsM = m[1].match(/class="([^"]*)"/);
        const charM = m[1].match(/data-char="([^"]*)"/);
        if (clsM) attrs.class = clsM[1];
        if (charM) attrs['data-char'] = charM[1];
        out.push(new El('button', attrs));
      }
      return out;
    }
    if (s.startsWith('<')) {
      const idM = s.match(/id="([^"]+)"/);
      const clsM = s.match(/class="([^"]+)"/);
      const attrs = {};
      if (idM) attrs.id = idM[1];
      if (clsM) attrs.class = clsM[1];
      out.push(new El('div', attrs));
    }
    return out;
  }

  class El {
    constructor(tag = 'div', attrs = {}, parent = null) {
      Object.assign(this, {
        nodeType: 1, tagName: tag.toUpperCase(), ownerDocument: doc, id: '',
        _cls: new Set(), _attrs: new Map(), dataset: {}, _children: [], parentNode: null, _l: [],
        value: '', checked: false, disabled: false, textContent: '', _innerHTML: '',
        scrollTop: 0, scrollHeight: 500, clientHeight: 300, scrollWidth: 0, clientWidth: 100,
        offsetWidth: 400, offsetHeight: 68,
        style: {
          display: '', zIndex: '', overflow: '',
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
    get children() {
      if (!this._useHtmlCollection) return this._children;
      const arr = this._children;
      // 真实非 Array 的类 HTMLCollection Proxy：无 .find / .indexOf / .splice / .forEach
      const target = {
        get length() { return arr.length; },
        item(i) { return arr[i] ?? null; },
        [Symbol.iterator]() { return arr[Symbol.iterator](); },
      };
      return new Proxy(target, {
        get(t, prop) {
          if (typeof prop === 'string' && /^\d+$/.test(prop)) return arr[Number(prop)];
          if (prop === 'length') return arr.length;
          if (prop === 'item' || prop === Symbol.iterator) return t[prop].bind(t);
          if (prop === 'find' || prop === 'indexOf' || prop === 'splice' || prop === 'forEach' || prop === 'map' || prop === 'filter') {
            return undefined;
          }
          return Reflect.get(t, prop);
        },
        has(t, prop) {
          if (typeof prop === 'string' && /^\d+$/.test(prop)) return Number(prop) < arr.length;
          return Reflect.has(t, prop);
        },
      });
    }
    set children(v) { this._children = Array.isArray(v) ? v : Array.from(v || []); }
    get innerHTML() { return this._innerHTML; }
    set innerHTML(v) {
      this._innerHTML = String(v || '');
      if (!this._innerHTML) { this._children = []; return; }
      this._children = [];
      for (const node of parseHtmlNodesFromStr(this._innerHTML)) {
        node.parentNode = this;
        this._children.push(node);
      }
    }
    get className() { return [...this._cls].join(' '); }
    set className(v) { this._cls = new Set(String(v || '').split(/\s+/).filter(Boolean)); }
    get isConnected() { for (let p = this; p; p = p.parentNode) if (p === doc.documentElement) return true; return false; }
    get previousElementSibling() {
      const ch = this.parentNode?._children;
      if (!ch) return null;
      const idx = ch.indexOf(this);
      return idx > 0 ? ch[idx - 1] : null;
    }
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
    removeAttribute(k) { this._attrs.delete(k); }
    appendChild(c) { c.remove?.(); c.parentNode = this; this._children.push(c); return c; }
    insertBefore(c, ref) {
      c.remove?.();
      c.parentNode = this;
      const idx = ref ? this._children.indexOf(ref) : -1;
      if (idx >= 0) this._children.splice(idx, 0, c);
      else this._children.push(c);
      return c;
    }
    removeChild(c) {
      const idx = this._children.indexOf(c);
      if (idx >= 0) { this._children.splice(idx, 1); c.parentNode = null; }
      return c;
    }
    remove() { const a = this.parentNode?._children; if (a) { const i = a.indexOf(this); if (i >= 0) a.splice(i, 1); this.parentNode = null; } }
    contains(o) { for (let c = o; c; c = c.parentNode) if (c === this) return true; return false; }
    matches(sel) { return matchSel(this, sel); }
    closest(sel) { for (let c = this; c?.nodeType === 1; c = c.parentNode) if (c.matches(sel)) return c; return null; }
    querySelectorAll(sel) { const out = []; const w = (n) => { for (const c of n._children) { if (c.matches(sel)) out.push(c); w(c); } }; w(this); return out; }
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
    const arr = !arg ? [] : typeof arg === 'string' ? doc.querySelectorAll(arg) : arg.nodeType ? [arg] : Array.isArray(arg) ? arg : arg[0] ? [arg[0]] : [];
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
      attr: (k, v) => (v === undefined ? o[0]?.getAttribute(k) : (o.forEach((e) => e.setAttribute(k, v)), o)),
      removeAttr: (k) => (o.forEach((e) => e.removeAttribute(k)), o),
      prop: (k, v) => (v === undefined ? o[0]?.[k] : (o.forEach((e) => { e[k] = v; }), o)),
      val: (v) => (v === undefined ? (o[0]?.value ?? '') : (o.forEach((e) => { e.value = String(v); }), o)),
      text: (v) => (v === undefined ? (o[0]?.textContent ?? '') : (o.forEach((e) => { e.textContent = String(v); }), o)),
      html: (v) => (v === undefined ? (o[0]?.innerHTML ?? '') : (o.forEach((e) => { e.innerHTML = String(v); }), o)),
      css: (k, v) => (typeof k === 'string' && v === undefined ? (o[0]?.style?.[k] ?? '') : (o.forEach((e) => { if (e?.style && typeof k === 'string') e.style[k] = String(v); }), o)),
      show: () => (o.forEach((e) => { if (e.style.display === 'none') e.style.display = ''; }), o),
      hide: () => (o.forEach((e) => { e.style.display = 'none'; }), o),
      toggle: (f) => (f === undefined
        ? (o.forEach((e) => { e.style.display = e.style.display === 'none' ? '' : 'none'; }), o)
        : (f ? o.show() : o.hide())),
      empty: () => (o.forEach((e) => { [...e._children].forEach((c) => c.remove()); e._innerHTML = ''; }), o),
      append: (ch) => {
        if (typeof ch === 'string') {
          for (const n of parseHtmlNodesFromStr(ch)) o[0]?.appendChild(n);
        } else if (ch?.nodeType) o[0]?.appendChild(ch);
        return o;
      },
      before: (ch) => { if (ch?.nodeType && o[0]?.parentNode) o[0].parentNode.insertBefore(ch, o[0]); return o; },
      on: () => o,
      off: () => o,
      is: (s) => (s === ':visible' ? Boolean(o[0] && o[0].style.display !== 'none') : false),
    });
    return o;
  };
  const win = {
    document: doc,
    parent: null,
    localStorage: globalThis.localStorage,
    indexedDB: globalThis.indexedDB,
    URL: globalThis.URL,
    setTimeout,
    clearTimeout,
    requestAnimationFrame: (fn) => setTimeout(fn, 0),
    cancelAnimationFrame: clearTimeout,
    addEventListener: (t, h, o) => doc.addEventListener(t, h, o),
    removeEventListener: (t, h, o) => doc.removeEventListener(t, h, o),
  };
  win.parent = win;
  doc.defaultView = win;
  if (htmlCollectionArea) {
    const panel = new El('div', { id: 'fx-main-panel' }, doc.body);
    const area = new El('div', { id: 'fx-chat-area' }, panel);
    area._useHtmlCollection = true;
  }
  return { doc, win, jq, El };
}

const env = {
  chatVars: {},
  globalVars: {},
  mvuData: null,
  worldbooks: { MainWB: [] },
  wbUpdateCalls: 0,
  getVarCalls: 0,
  lsMap: new Map(),
  blobCounter: 0,
  revokedUrls: [],
  idb: null,
};

const savedUrlFns = {
  createObjectURL: globalThis.URL.createObjectURL,
  revokeObjectURL: globalThis.URL.revokeObjectURL,
};

let DisposableStore, ALLOWED_GLOBAL_KEYS, runAllRuntimeResets, closeAllIdbStores;
let initCgHostObservers;
let templatesMod, stylesBundleMod, createLazyMountController;
let checkAndCleanDirtyWorldbook, resetWorldbookSyncCache;
let imageCacheMod, FEIXUN_DB;
let cgState, renderCgTab;
let renderChatMessages, appendChatMessage, patchChatMessage, prependChatHistory, uiState;
let radioCatalogMod;

before(async () => {
  Object.assign(console, {
    log: (...a) => capturedLogs.push(a.join(' ')),
    info: (...a) => capturedLogs.push(a.join(' ')),
    debug: (...a) => capturedLogs.push(a.join(' ')),
  });

  env.idb = createMockIndexedDB();
  const storage = createMockStorage();
  Object.assign(globalThis, {
    localStorage: storage,
    indexedDB: env.idb,
    SillyTavern: { getContext: () => ({ name1: '漂泊者' }) },
    toastr: { info() {}, success() {}, warning() {}, error() {} },
    getVariables: (opts) => {
      env.getVarCalls++;
      if (opts?.type === 'chat') return env.chatVars;
      if (opts?.type === 'global') return env.globalVars;
      return clone(env.mvuData);
    },
    insertOrAssignVariables: async (patch, opts) => {
      Object.assign(opts?.type === 'global' ? env.globalVars : env.chatVars, clone(patch));
    },
    getCharWorldbookNames: () => ({ primary: 'MainWB', additional: [] }),
    getWorldbookNames: () => ['MainWB'],
    getWorldbook: async (name) => clone(env.worldbooks[name] || []),
    updateWorldbookWith: async (wbName, updater) => {
      env.wbUpdateCalls++;
      env.worldbooks[wbName] = updater(clone(env.worldbooks[wbName] || [])) || (env.worldbooks[wbName] || []);
    },
    getChatMessages: () => [{ message_id: 1, role: 'assistant', message: '今州城风起。' }],
    getLastMessageId: () => 1,
    Mvu: { getMvuData: () => clone(env.mvuData), replaceMvuData: async (n) => { env.mvuData = clone(n); } },
  });
  globalThis.URL.createObjectURL = () => `blob:wuwa-test/${++env.blobCounter}`;
  globalThis.URL.revokeObjectURL = (u) => env.revokedUrls.push(u);

  ({ DisposableStore } = await import('../shared/utils/dom.js'));
  ({ ALLOWED_GLOBAL_KEYS } = await import('../shared/contracts/registry.js'));
  ({ runAllRuntimeResets } = await import('../packages/terminal/core/services/store-kit.js'));
  ({ closeAllIdbStores } = await import('../packages/terminal/core/services/idb-kit.js'));
  ({ initCgHostObservers } = await import('../packages/terminal/core/cg-floor-cards.js'));
  templatesMod = await import('../packages/terminal/ui/templates/index.js');
  stylesBundleMod = await import('../packages/terminal/ui/styles-bundle.js');
  ({ createLazyMountController } = await import('../packages/terminal/ui/shell/lazy-mount.js'));
  ({ checkAndCleanDirtyWorldbook, resetWorldbookSyncCache } = await import('../packages/terminal/core/worldbook-sync.js'));
  imageCacheMod = await import('../packages/terminal/core/image-cache.js');
  ({ FEIXUN_DB } = await import('../packages/terminal/data/feixun-db.js'));
  ({ cgState } = await import('../packages/terminal/core/cg-store.js'));
  ({ renderCgTab } = await import('../packages/terminal/ui/cg-tab-ui.js'));
  ({ renderChatMessages, appendChatMessage, patchChatMessage, prependChatHistory } = await import('../packages/terminal/ui/chat-view-ui.js'));
  ({ uiState } = await import('../packages/terminal/core/state.js'));
  radioCatalogMod = await import('../packages/terminal/core/radio-catalog.js');
});

beforeEach(() => {
  env.wbUpdateCalls = 0;
  env.getVarCalls = 0;
  env.blobCounter = 0;
  env.revokedUrls = [];
  env.worldbooks = { MainWB: [] };
  env.chatVars = {
    feixun_logs: {},
    fx_summaries: {},
    fx_unread: {},
    fx_wb_uid: 'chat-cur-1',
    fx_moments: { posts: [] },
    fx_forum: { posts: [] },
    fx_bounties: { items: [] },
  };
  env.globalVars = {
    fx_global_config: {
      inject_mode: 'both',
      inject_depth: 4,
      retain_raw_count: 10,
      moments: { sync_to_mainline: true },
      forum: { sync_to_mainline: true },
      bounty: { sync_to_mainline: true },
    },
  };
  env.mvuData = {
    stat_data: {
      世界: { 当前时间: '新历624年 3月12日 周三 21:00', 所在地点: '今州城' },
      玩家: { 贝币: 1000 },
      剧情: { 剧情权重: 500, 是否为后日谈: true },
      角色: { 秧秧: { 对主角关系: { 好感度: 80, 信任度: 60, 亲密度: 40 } } },
    },
  };
});

after(() => {
  try { imageCacheMod?.disposeImageCache?.(); } catch {}
  try { closeAllIdbStores?.(); } catch {}
  try { runAllRuntimeResets?.('test-end'); } catch {}
  if (ALLOWED_GLOBAL_KEYS) delete globalThis[ALLOWED_GLOBAL_KEYS.WUWA_V2_RUNTIME];
  Object.assign(globalThis.URL, savedUrlFns);
  Object.assign(console, origConsole);
});

test('宿主零拖慢与生命周期红线：cg-floor-cards 精准观测 #chat、index.js 无 1s 心跳且 teardown 全量释放', () => {
  const cgSrc = readTerm('core/cg-floor-cards.js');
  assert.equal(/\bsetInterval\b/.test(cgSrc), false, 'cg-floor-cards.js 禁止使用 setInterval');
  assert.equal(/\bcharacterData\b/.test(cgSrc), false, 'cg-floor-cards.js 禁止监听 characterData');

  const indexSrc = readTerm('index.js');
  assert.equal(/setInterval\s*\([^)]*1000/.test(indexSrc), false, 'index.js 禁止 1000ms setInterval 心跳');
  const teardownBlock = indexSrc.match(/teardown\s*\(\)\s*\{([\s\S]*?)\n\s*\}/)?.[1] || '';
  assert.match(teardownBlock, /\bdisposeImageCache\s*\(/);
  assert.match(teardownBlock, /\bdisposeEmojiLoader\s*\(/);
  assert.match(teardownBlock, /\bcloseAllIdbStores\s*\(/);
  assert.match(teardownBlock, /\bpurgeTerminalHostDom\s*\(/);
  assert.match(readTerm('ui/styles-bundle.js'), /purgeTerminalHostDom[\s\S]*resetSubAppStyles\s*\(/);

  // 动态校验：#chat 存在时，MutationObserver 仅挂在 #chat 上而非 doc.body，且不含 characterData
  const { doc, win, El } = createRuntimeDom();
  const chatEl = new El('div', { id: 'chat' }, doc.body);
  const observations = [];
  const origMO = globalThis.MutationObserver;
  const origSetInterval = globalThis.setInterval;
  let intervalCalls = 0;
  win.MutationObserver = class MockMO {
    observe(target, opts) { observations.push({ target, opts }); }
    disconnect() {}
    takeRecords() { return []; }
  };
  globalThis.MutationObserver = win.MutationObserver;
  globalThis.setInterval = () => { intervalCalls++; return 1; };
  Object.assign(globalThis, { window: win, document: doc });

  const store = new DisposableStore();
  try {
    initCgHostObservers(store);
    assert.equal(intervalCalls, 0, 'initCgHostObservers 不得启动 setInterval');
    assert.equal(observations.length, 1);
    assert.equal(observations[0].target, chatEl, 'MutationObserver 根必须为 #chat 而非 doc.body');
    assert.equal(Boolean(observations[0].opts?.characterData), false, '不得监听 characterData');
  } finally {
    store.dispose();
    globalThis.MutationObserver = origMO;
    globalThis.setInterval = origSetInterval;
  }
});

test('首屏模板懒挂载与样式拆分：panelHtml 零重型子视图、styles-bundle 按需注入与 resetSubAppStyles 清理', () => {
  const { panelHtml } = templatesMod;
  for (const heavyId of ['fx-view-set-general', 'fx-view-moments', 'fx-view-forum', 'fx-view-bounty', 'fx-view-oracle', 'fx-view-radio', 'fx-group-modal']) {
    assert.equal(panelHtml.includes(heavyId), false, `首屏 panelHtml 不应内嵌重型模板 #${heavyId}`);
  }

  const sbSrc = readTerm('ui/styles-bundle.js');
  const coreBlock = sbSrc.match(/CORE_CSS_CHUNKS\s*=\s*\[([\s\S]*?)\];/)?.[1] || '';
  for (const subCss of ['momentsCss', 'forumCss', 'forumDetailCss', 'bountyCss', 'oracleCss', 'cgGalleryCss', 'radioTokensCss', 'radioLibraryCss']) {
    assert.equal(coreBlock.includes(subCss), false, `CORE_CSS_CHUNKS 不应包含子应用样式 ${subCss}`);
  }

  const { doc, win, jq, El } = createRuntimeDom();
  Object.assign(globalThis, { window: win, document: doc, $: jq });
  const panel = new El('div', { id: 'fx-main-panel' }, doc.body);
  new El('div', { id: 'fx-view-discover', class: 'fx-view' }, panel);
  new El('div', { id: 'fx-bottom-tabs' }, panel);

  stylesBundleMod.injectTerminalStyles(doc);
  assert.ok(doc.getElementById('fx-style'), '应注入核心 #fx-style');
  assert.equal(doc.querySelectorAll('style[id^="fx-style-sub-"]').length, 0, '首屏不得注入任何子应用样式');

  const store = new DisposableStore();
  const lazy = createLazyMountController({ disposables: store, radioWiring: { ensureUiMounted() {} }, syncHeaderAndViews() {} });
  lazy.ensureRouteMounted('discover:main');
  assert.equal(doc.querySelectorAll('style[id^="fx-style-sub-"]').length, 0, '发现主页仅挂占位，不得提前注入子应用样式');

  assert.equal(stylesBundleMod.ensureSubAppStyle('moments', doc), true);
  assert.equal(stylesBundleMod.ensureSubAppStyle('moments', doc), true);
  assert.equal(doc.querySelectorAll('#fx-style-sub-moments').length, 1, 'ensureSubAppStyle 必须幂等');

  stylesBundleMod.resetSubAppStyles(doc);
  assert.equal(doc.querySelectorAll('style[id^="fx-style-sub-"]').length, 0, 'resetSubAppStyles 应移除全部子应用样式');
  store.dispose();
});

test('worldbook-sync: CHAT_CHANGED 脏校验与四域同步合并为 1 次原子 updateWorldbookWith', async () => {
  resetWorldbookSyncCache();
  env.chatVars.feixun_logs = {
    秧秧: [{ msgId: 'm1', isUser: true, senderName: '漂泊者', content: '今州城门见', gameTime: '新历624年 3月12日 周三 21:00' }],
  };
  env.worldbooks.MainWB = [
    { name: '[chat_history]_old-chat-999', content: 'stale chat', uid: 1 },
    { name: '[moments_history]_old-chat-999', content: 'stale moments', uid: 2 },
    { name: '[forum_history]_old-chat-999', content: 'stale forum', uid: 3 },
    { name: '[bounty_active]_old-chat-999', content: 'stale bounty', uid: 4 },
    { name: '守岸人设定', content: 'keep me', uid: 5 },
  ];

  await checkAndCleanDirtyWorldbook(true);

  assert.equal(env.wbUpdateCalls, 1, 'CHAT_CHANGED 必须仅触发 1 次原子 updateWorldbookWith');
  const names = env.worldbooks.MainWB.map((e) => e.name);
  assert.equal(names.some((n) => n.includes('old-chat-999')), false, '旧聊天脏条目应在同一原子事务中清除');
  assert.ok(names.includes('守岸人设定'), '无关世界书条目必须保留');
  assert.ok(names.includes('[chat_history]_chat-cur-1'), '当前聊天飞讯条目应原子写入');
});

test('image-cache: 65 张头像全命中突破 30 上限、原生 Blob 与存量 DataURL 双向兼容、fxMatchEmojiKey Map 直命', async () => {
  await imageCacheMod.fxClearImageCache();
  const { win, doc } = createRuntimeDom();
  Object.assign(globalThis, { window: win, document: doc });

  // 1. 写入 65 张头像（超出原 30 内存上限）
  for (let i = 0; i < 65; i++) {
    const url = `https://cdn.example.test/avatars/char_${i}.webp`;
    const blob = new Blob([`img-${i}`], { type: 'image/webp' });
    await imageCacheMod.fxPutCachedDataUrl(url, blob);
  }
  assert.equal(imageCacheMod.fxImgMemCache.size, 65, '65 张头像应全部保留在内存缓存中');
  for (let i = 0; i < 65; i++) {
    const hit = await imageCacheMod.fxGetCachedImage(`https://cdn.example.test/avatars/char_${i}.webp`);
    assert.ok(typeof hit === 'string' && hit.startsWith('blob:'), `第 ${i} 张头像应命中 blob URL`);
  }

  // 2. 验证 IDB 中新写原生 Blob 与存量 string DataURL 双向兼容
  const dbMap = env.idb.dbs.get(imageCacheMod.FX_IMG_DB_NAME)?.get(imageCacheMod.FX_IMG_STORE);
  assert.ok(dbMap, '应创建图片缓存 IDB store');
  const storedNew = dbMap.get('https://cdn.example.test/avatars/char_0.webp');
  assert.equal(storedNew instanceof Blob, true, '新写入 IDB 应存储原生 Blob');

  const legacyUrl = 'https://cdn.example.test/avatars/legacy_str.png';
  const tinyPngDataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  dbMap.set(legacyUrl, tinyPngDataUrl);
  const legacyHit = await imageCacheMod.fxGetCachedImage(legacyUrl);
  assert.ok(typeof legacyHit === 'string' && (legacyHit.startsWith('blob:') || legacyHit.startsWith('data:')), '应兼容读取存量 string DataURL');

  // 3. fxMatchEmojiKey Map 直命与归一化查找
  const firstKey = Object.keys(FEIXUN_DB.emojis)[0];
  assert.equal(imageCacheMod.fxMatchEmojiKey(firstKey), firstKey);
  const testAliasKey = '小测试, 哇';
  FEIXUN_DB.emojis[testAliasKey] = 'https://cdn.example.test/emoji/test.webp';
  try {
    imageCacheMod.fxInvalidateEmojiKeyIndex();
    assert.equal(imageCacheMod.fxMatchEmojiKey('ㄒㄧㄠˇ测试，哇'), testAliasKey);
    assert.equal(imageCacheMod.fxMatchEmojiKey('不存在的表情_xyz_999'), null);
  } finally {
    delete FEIXUN_DB.emojis[testAliasKey];
    imageCacheMod.fxInvalidateEmojiKeyIndex();
  }
});

test('cg-tab-ui: 24 角色多角色渲染单次 renderCgTab() 仅读取 apiGetVariables <= 2 次', () => {
  const { doc, win, jq, El } = createRuntimeDom();
  Object.assign(globalThis, { window: win, document: doc, $: jq });

  const panel = new El('div', { id: 'fx-main-panel' }, doc.body);
  const cgView = new El('div', { id: 'fx-view-cg', class: 'fx-view active' }, panel);
  new El('input', { id: 'cg-cheat-switch', type: 'checkbox' }, cgView);
  const seg = new El('div', { id: 'cg-mode-seg' }, cgView);
  new El('button', { 'data-mode': 'progress', class: 'active' }, seg);
  new El('button', { 'data-mode': 'unlock' }, seg);
  new El('div', { id: 'cg-mode-panel' }, cgView);
  const tabsShell = new El('div', { id: 'cg-char-tabs-shell' }, cgView);
  new El('div', { id: 'cg-char-tabs' }, tabsShell);
  new El('button', { id: 'cg-char-tabs-expand' }, tabsShell);
  new El('div', { id: 'cg-contrib' }, cgView);
  new El('div', { id: 'cg-form-tabs' }, cgView);
  new El('div', { id: 'cg-grid' }, cgView);

  const origCharMap = cgState.cgMap;
  const origChars = cgState.characters;
  const origCurChar = cgState.curChar;
  const origCurForm = cgState.curForm;

  const mockChars = Array.from({ length: 24 }, (_, i) => `角色_${i + 1}`);
  const roleMap = {};
  for (const name of mockChars) roleMap[name] = { 形态: ['默认'], 贡献人: ['测试'], 触发词: [name] };

  try {
    cgState.cgMap = {
      编号上限: 2,
      场景: { SFW: ['日常', '战斗'], NSFW: ['夜晚'] },
      角色: roleMap,
    };
    cgState.characters = mockChars;
    cgState.curChar = mockChars[0];
    cgState.curForm = '默认';
    env.chatVars.cg_unlocks = { '角色_1/默认/SFW': { 日常: true } };
    env.getVarCalls = 0;

    renderCgTab();

    assert.ok(env.getVarCalls >= 1 && env.getVarCalls <= 2, `24 角色 renderCgTab 仅允许读取 <= 2 次变量，实际 ${env.getVarCalls} 次`);
    assert.equal(doc.getElementById('cg-char-tabs').querySelectorAll('.cg-chip').length, 24);
  } finally {
    cgState.cgMap = origCharMap;
    cgState.characters = origChars;
    cgState.curChar = origCurChar;
    cgState.curForm = origCurForm;
  }
});

test('chat-view-render / chat-view-ui: 非 Array 类 HTMLCollection Proxy 下增量追加、修补与前插不抛 TypeError', () => {
  const { doc, win, jq } = createRuntimeDom({ htmlCollectionArea: true });
  Object.assign(globalThis, { window: win, document: doc, $: jq });

  const areaEl = doc.getElementById('fx-chat-area');
  assert.equal(typeof areaEl.children.find, 'undefined', '模拟真实 HTMLCollection 不得有 .find');
  assert.equal(typeof areaEl.children.indexOf, 'undefined', '模拟真实 HTMLCollection 不得有 .indexOf');

  const charKey = '秧秧';
  uiState.currentChatChar = charKey;
  uiState.pageSize = 2;
  uiState.loadedCount = { [charKey]: 2 };
  env.chatVars.feixun_logs[charKey] = [
    { msgId: 'msg-1', isUser: true, senderName: '漂泊者', content: '早安', gameTime: '新历624年 3月12日 周三 09:00' },
    { msgId: 'msg-2', isUser: false, senderName: '秧秧', content: '早安，风声很轻。', gameTime: '新历624年 3月12日 周三 09:01' },
    { msgId: 'msg-3', isUser: true, senderName: '漂泊者', content: '出发吧', gameTime: '新历624年 3月12日 周三 09:05' },
  ];

  renderChatMessages(charKey, false, 1, false);
  const initialCount = areaEl.children.length;
  assert.ok(initialCount >= 2);

  // 1. 增量追加新消息
  const newMsg = { msgId: 'msg-4', isUser: false, senderName: '秧秧', content: '嗯，我准备好了。', gameTime: '新历624年 3月12日 周三 09:06' };
  env.chatVars.feixun_logs[charKey].push(newMsg);
  assert.doesNotThrow(() => appendChatMessage(charKey, newMsg, { animate: false, autoScroll: false }));
  assert.ok(areaEl.children.length > initialCount, '追加消息后子节点数应增加');

  // 2. 原地修补单条消息
  env.chatVars.feixun_logs[charKey][2].content = '出发吧（已修改）';
  assert.doesNotThrow(() => patchChatMessage(charKey, 'msg-3'));

  // 3. 上拉前插历史消息
  uiState.loadedCount[charKey] = 4;
  assert.doesNotThrow(() => prependChatHistory(charKey));
});

test('radio-catalog: 惰性初始化与 getTagFacets() 缓存命中', async () => {
  // 1. 模块源码不得在顶层同步执行 applyCatalogData / initRadioCatalog
  const catSrc = readTerm('core/radio-catalog.js');
  assert.equal(/^(?:applyCatalogData|initRadioCatalog|ensureBuiltinReady)\s*\(/m.test(catSrc), false, 'radio-catalog.js 禁止模块顶层同步初始化曲库');

  // 2. 新鲜加载时 getCatalogCounts 零拷贝可用，getTagFacets 缓存引用复用
  const freshCatalog = await import(`../packages/terminal/core/radio-catalog.js?lazy_check=${Date.now()}`);
  const counts = freshCatalog.getCatalogCounts();
  assert.ok(counts.trackCount > 0 && counts.albumCount > 0);
  assert.equal(counts.source, 'builtin');
  const f1 = radioCatalogMod.getTagFacets();
  const f2 = radioCatalogMod.getTagFacets();
  assert.equal(f1, f2, 'getTagFacets() 多次调用应直接命中缓存引用');
});

test('1A 瘦身红线：data/radio-curated-catalog.js 剥离后体积 <= 256 KB', () => {
  const catalogPath = path.join(TERMINAL_DIR, 'data/radio-curated-catalog.js');
  const catalogBytes = fs.statSync(catalogPath).size;
  assert.ok(
    catalogBytes <= 256 * 1024,
    `data/radio-curated-catalog.js 1A 剥离后体积应 <= 256 KB，当前 ${(catalogBytes / 1024).toFixed(1)} KB`
  );
});

test('build.mjs / R2 产物校验：5 个核心脚本包均含各自 verifyToken', () => {
  const manifestPath = path.join(REPO_ROOT, 'dist_r2/v2-beta/scripts/manifest.json');
  if (!fs.existsSync(manifestPath)) {
    throw new Error('缺少 dist_r2/v2-beta/scripts/manifest.json，请先运行 npm run v2:build（或直接运行 npm run v2:check）');
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

  const pkgDirs = fs.readdirSync(path.join(REPO_ROOT, 'src_v2/packages'), { withFileTypes: true }).filter((d) => d.isDirectory());
  const expectedTokens = new Map();
  for (const d of pkgDirs) {
    const metaPath = path.join(REPO_ROOT, 'src_v2/packages', d.name, 'package.meta.json');
    if (!fs.existsSync(metaPath)) continue;
    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    if (meta.kind === 'script' && meta.enabled !== false && meta.verifyToken) {
      expectedTokens.set(meta.name, meta.verifyToken);
    }
  }

  for (const coreName of ['var_schema', 'plot_logic', 'worldbook_ctrl', 'feixun', 'sync_hub']) {
    const entry = manifest.scripts?.[coreName];
    assert.ok(entry?.file, `manifest.json 缺少核心脚本 ${coreName}`);
    const bundlePath = path.join(REPO_ROOT, 'dist_r2/v2-beta/scripts', entry.file);
    assert.ok(fs.existsSync(bundlePath), `缺少构建产物 ${entry.file}`);
    const code = fs.readFileSync(bundlePath, 'utf8');
    const tok = expectedTokens.get(coreName);
    assert.ok(tok && code.includes(tok), `${entry.file} 缺少 verifyToken "${tok}"`);
  }
});

test('R2 终端包体预算：feixun 产物存在且 Raw <= 3,584 KB (3.5 MB)', () => {
  const manifestPath = path.join(REPO_ROOT, 'dist_r2/v2-beta/scripts/manifest.json');
  if (!fs.existsSync(manifestPath)) {
    throw new Error('缺少 dist_r2/v2-beta/scripts/manifest.json，请先运行 npm run v2:build（或直接运行 npm run v2:check）');
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const feixunFile = manifest.scripts?.feixun?.file;
  assert.ok(feixunFile, 'manifest.json 缺少 feixun 入口');
  const feixunBytes = fs.statSync(path.join(REPO_ROOT, 'dist_r2/v2-beta/scripts', feixunFile)).size;
  assert.ok(feixunBytes > 0, `${feixunFile} 产物不得为空`);
  assert.ok(
    feixunBytes <= 3584 * 1024,
    `${feixunFile} Raw 体积应 <= 3,584 KB (3.5 MB)，当前 ${(feixunBytes / 1024).toFixed(1)} KB`
  );
});
