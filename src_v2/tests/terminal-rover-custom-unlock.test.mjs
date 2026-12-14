import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';

registerHooks({
  load: (u, c, n) => (!u.endsWith('.html') && !u.endsWith('.css')
    ? n(u, c)
    : { format: 'module', shortCircuit: true, source: `export default ${JSON.stringify(fs.readFileSync(fileURLToPath(u), 'utf8'))};` }),
});

const VOID_TAGS = new Set(['input', 'img', 'br', 'hr', 'path', 'rect', 'circle', 'line', 'polyline', 'polygon']);
const toCamel = (s) => s.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const origConsole = { log: console.log, info: console.info, debug: console.debug };
const env = { chatVars: {}, globalVars: {}, mvuData: null, lsMap: new Map(), playerName: '测试玩家', ballNotifies: [] };

let FEIXUN_DB, panelHtml, modalsHtml, storeKit, uiState, uiHooks, resetOverlayStack;
let resolver, contactUnlock, relationSync, availabilityStore, proactiveCand, mainlineParser, mainlineHelpers, storageCfg, timeQuote;
let contactListUi, charTagsModal;

const matchOne = (el, seg) => {
  const mt = seg.match(/^[a-zA-Z][\w-]*/);
  if (mt) { if (el.tagName !== mt[0].toUpperCase()) return false; seg = seg.slice(mt[0].length); }
  return (seg.match(/#[\w-]+|\.[\w-]+|\[[^\]]+\]/g) || []).every((t) => {
    if (t[0] === '#') return el.id === t.slice(1);
    if (t[0] === '.') return el.classList.contains(t.slice(1));
    const [, k, v] = t.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/) || [];
    return v !== undefined ? el.getAttribute(k) === v : el.getAttribute(k) !== null;
  }) && Boolean(mt || seg);
};
const matchSel = (el, sel) => String(sel || '').split(',').some((ch) => {
  const ps = ch.trim().split(/\s+/).filter(Boolean);
  if (!ps.length || !matchOne(el, ps.at(-1))) return false;
  let cur = el.parentNode;
  for (let i = ps.length - 2; i >= 0; i--) { while (cur && !matchOne(cur, ps[i])) cur = cur.parentNode; if (!cur) return false; cur = cur.parentNode; }
  return true;
});

function parseHtml(html, root, doc) {
  const stack = [root];
  for (const m of String(html || '').matchAll(/<!--[\s\S]*?-->|<\/([a-zA-Z0-9-]+)>|<([a-zA-Z0-9-]+)((?:\s+[^<>]*)?)(\/?)>|([^<]+)/g)) {
    if (m[1]) { if (stack.length > 1) stack.pop(); }
    else if (m[2]) {
      const el = doc.createElement(m[2]);
      for (const a of (m[3] || '').matchAll(/([a-zA-Z0-9:-]+)(?:="([^"]*)")?/g)) el.setAttribute(a[1], a[2] ?? '');
      stack.at(-1).appendChild(el);
      if (!m[4] && !VOID_TAGS.has(m[2].toLowerCase())) stack.push(el);
    } else if (m[5]) stack.at(-1)._text += m[5];
  }
}

function createDom() {
  const doc = { activeElement: null, defaultView: null, _l: [] };
  class El {
    constructor(tag = 'div', attrs = {}, parent = null) {
      Object.assign(this, {
        nodeType: 1, tagName: tag.toUpperCase(), ownerDocument: doc, id: '', _cls: new Set(), _attrs: new Map(),
        dataset: {}, children: [], parentNode: null, _text: '', _l: [], value: '',
        scrollTop: 0, scrollWidth: 100, clientWidth: 100, offsetWidth: 320,
        style: { display: '', setProperty(k, v) { this[k] = String(v); }, getPropertyValue(k) { return this[k] ?? ''; } },
      });
      this.classList = {
        add: (...cs) => cs.forEach((c) => c && this._cls.add(c)), remove: (...cs) => cs.forEach((c) => this._cls.delete(c)),
        contains: (c) => this._cls.has(c),
        toggle: (c, f) => (f === undefined ? (this._cls.has(c) ? (this._cls.delete(c), false) : (this._cls.add(c), true)) : (f ? (this._cls.add(c), true) : (this._cls.delete(c), false))),
      };
      for (const [k, v] of Object.entries(attrs)) this.setAttribute(k, v);
      parent?.appendChild(this);
    }
    getBoundingClientRect() {
      return { x: 0, y: 0, left: 0, top: 0, right: this.offsetWidth, bottom: 40, width: this.offsetWidth, height: 40 };
    }
    get className() { return [...this._cls].join(' '); } set className(v) { this._cls = new Set(String(v || '').split(/\s+/).filter(Boolean)); }
    get textContent() { return (this._text || '') + this.children.map((c) => c.textContent).join(''); } set textContent(v) { this.children = []; this._rawHtml = null; this._text = String(v ?? ''); }
    get innerHTML() { return this._rawHtml ?? (this._text || ''); } set innerHTML(h) { this.children = []; this._text = ''; this._rawHtml = String(h ?? ''); parseHtml(h, this, doc); }
    get isConnected() { for (let p = this; p; p = p.parentNode) if (p === doc.documentElement) return true; return false; }
    setAttribute(k, v) { const sv = String(v); this._attrs.set(k, sv); if (k === 'id') this.id = sv; else if (k === 'class') this.className = sv; else if (k === 'value') this.value = sv; else if (k.startsWith('data-')) this.dataset[toCamel(k.slice(5))] = sv; }
    getAttribute(k) { return k === 'id' ? (this.id || null) : k === 'class' ? (this.className || null) : (k.startsWith('data-') && this.dataset[toCamel(k.slice(5))] !== undefined) ? this.dataset[toCamel(k.slice(5))] : (this._attrs.get(k) ?? null); }
    removeAttribute(k) { this._attrs.delete(k); }
    appendChild(c) { if (!c) return c; c.remove?.(); c.parentNode = this; this.children.push(c); return c; }
    before(c) { c.remove(); c.parentNode = this.parentNode; const nodes = this.parentNode.children; nodes.splice(nodes.indexOf(this), 0, c); }
    remove() { const a = this.parentNode?.children; if (a) { const i = a.indexOf(this); if (i >= 0) a.splice(i, 1); this.parentNode = null; } }
    contains(o) { for (let c = o; c; c = c.parentNode) if (c === this) return true; return false; }
    focus() { doc.activeElement = this; } click() { this.dispatchEvent({ type: 'click' }); }
    matches(sel) { return matchSel(this, sel); } closest(sel) { for (let c = this; c?.nodeType === 1; c = c.parentNode) if (c.matches(sel)) return c; return null; }
    querySelectorAll(sel) { const out = []; const w = (n) => { for (const c of n.children) { if (c.matches(sel)) out.push(c); w(c); } }; w(this); return out; }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    addEventListener(t, fn, opt) { this._l.push({ t, fn, cap: typeof opt === 'boolean' ? opt : Boolean(opt?.capture) }); }
    removeEventListener(t, fn, opt) { const cap = typeof opt === 'boolean' ? opt : Boolean(opt?.capture); this._l = this._l.filter((x) => !(x.t === t && x.fn === fn && x.cap === cap)); }
    dispatchEvent(ev) {
      const e = ev && typeof ev === 'object' ? ev : { type: String(ev) };
      e.target ??= this; e.bubbles ??= true; e.preventDefault ??= () => { e.defaultPrevented = true; }; e.stopPropagation ??= () => { e._stop = true; };
      for (let c = this; c && !e._stop; c = c.parentNode) for (const h of [...c._l]) if (h.t === e.type && !h.cap) { e.currentTarget = c; h.fn.call(c, e); }
      return !e.defaultPrevented;
    }
  }
  doc.createElement = (t) => new El(t); doc.documentElement = new El('html'); doc.body = new El('body', {}, doc.documentElement);
  doc.querySelector = (s) => doc.documentElement.querySelector(s); doc.querySelectorAll = (s) => doc.documentElement.querySelectorAll(s); doc.getElementById = (id) => doc.documentElement.querySelector(`#${id}`);
  doc.addEventListener = (t, fn, opt) => doc._l.push({ t, fn, cap: typeof opt === 'boolean' ? opt : Boolean(opt?.capture) });
  doc.removeEventListener = (t, fn, opt) => { const cap = typeof opt === 'boolean' ? opt : Boolean(opt?.capture); doc._l = doc._l.filter((x) => !(x.t === t && x.fn === fn && x.cap === cap)); };

  const jq = (arg) => {
    const arr = !arg ? [] : typeof arg === 'string' ? (arg.trim().startsWith('<') ? (() => { const d = new El('div'); d.innerHTML = arg; return d.children; })() : doc.querySelectorAll(arg)) : arg.nodeType ? [arg] : Array.isArray(arg) ? arg : arg[0] ? [arg[0]] : [];
    const o = Object.assign([...new Set(Array.from(arr).filter(Boolean))], {
      find: (s) => jq(o.flatMap((e) => e.querySelectorAll(s))), closest: (s) => jq(o.map((e) => e.closest(s))),
      each: (fn) => (o.forEach((e, i) => fn.call(e, i, e)), o), empty: () => (o.forEach((e) => { e.children = []; e._text = ''; e._rawHtml = null; }), o),
      append: (...cs) => (o[0] && cs.forEach((c) => (typeof c === 'string' ? (() => { const d = new El('div'); d.innerHTML = c; d.children.forEach((x) => o[0].appendChild(x)); })() : jq(c).forEach((x) => o[0].appendChild(x)))), o),
      remove: () => (o.forEach((e) => e.remove()), o), hasClass: (c) => o.some((e) => e.classList.contains(c)),
      addClass: (c) => (o.forEach((e) => String(c).split(/\s+/).forEach((k) => k && e.classList.add(k))), o),
      removeClass: (c) => (o.forEach((e) => String(c).split(/\s+/).forEach((k) => k && e.classList.remove(k))), o),
      toggleClass: (c, f) => (o.forEach((e) => String(c).split(/\s+/).forEach((k) => k && e.classList.toggle(k, f))), o),
      attr: (k, v) => (v === undefined ? o[0]?.getAttribute(k) : (o.forEach((e) => e.setAttribute(k, v)), o)),
      removeAttr: (k) => (o.forEach((e) => e.removeAttribute(k)), o),
      prop: (k, v) => (v === undefined ? o[0]?.[k] : (o.forEach((e) => { e[k] = v; }), o)),
      val: (v) => (v === undefined ? (o[0]?.value ?? '') : (o.forEach((e) => { e.value = String(v); }), o)),
      text: (v) => (v === undefined ? (o[0]?.textContent ?? '') : (o.forEach((e) => { e.textContent = String(v); }), o)),
      html: (v) => (v === undefined ? (o[0]?.innerHTML ?? '') : (o.forEach((e) => { e.innerHTML = String(v); }), o)),
      css: (k, v) => (typeof k === 'object' ? (o.forEach((e) => Object.assign(e.style, k)), o) : typeof v === 'string' ? (o.forEach((e) => { e.style[k] = v; }), o) : (o[0]?.style?.[k] ?? '')),
      stop: () => o,
      outerWidth: () => o[0]?.getBoundingClientRect().width,
      outerHeight: () => o[0]?.getBoundingClientRect().height,
      toggle: (visible) => visible ? o.show() : o.hide(),
      show: () => (o.forEach((e) => { e.style.display = ''; }), o), hide: () => (o.forEach((e) => { e.style.display = 'none'; }), o),
      not: (s) => jq(o.filter((e) => !e.matches(s))), is: (s) => (s === ':visible' ? Boolean(o[0] && o[0].style.display !== 'none') : false),
      on: () => o, off: () => o, trigger: (t) => (o.forEach((e) => e.dispatchEvent({ type: t })), o),
    });
    return o;
  };
  const win = { document: doc, parent: null, localStorage: globalThis.localStorage, setTimeout, clearTimeout, addEventListener: (t, h, o) => doc.addEventListener(t, h, o), removeEventListener: (t, h, o) => doc.removeEventListener(t, h, o) };
  win.parent = win; doc.defaultView = win;
  return { doc, win, jq };
}

before(async () => {
  Object.assign(console, { log: () => {}, info: () => {}, debug: () => {} });
  const storage = { getItem: (k) => (env.lsMap.has(k) ? env.lsMap.get(k) : null), setItem: (k, v) => env.lsMap.set(k, String(v)), removeItem: (k) => env.lsMap.delete(k), clear: () => env.lsMap.clear() };
  Object.assign(globalThis, {
    localStorage: storage, SillyTavern: { getContext: () => ({ name1: env.playerName }) }, toastr: { info() {}, success() {}, warning() {}, error() {} },
    getVariables: (o) => (o?.type === 'chat' ? env.chatVars : o?.type === 'global' ? env.globalVars : clone(env.mvuData)),
    insertOrAssignVariables: async (p, o) => { Object.assign(o?.type === 'global' ? env.globalVars : env.chatVars, clone(p)); },
    updateVariablesWith: async (fn, o) => {
      const key = o?.type === 'global' ? 'globalVars' : 'chatVars';
      env[key] = fn(env[key]); return env[key];
    },
    Mvu: { getMvuData: () => clone(env.mvuData), replaceMvuData: async (n) => { env.mvuData = clone(n); } },
  });
  ({ FEIXUN_DB } = await import('../packages/terminal/data/feixun-db.js'));
  ({ default: panelHtml } = await import('../packages/terminal/ui/templates/panel.html'));
  ({ default: modalsHtml } = await import('../packages/terminal/ui/templates/modals.html'));
  storeKit = await import('../packages/terminal/core/services/store-kit.js');
  ({ uiState, uiHooks } = await import('../packages/terminal/core/state.js'));
  ({ resetOverlayStack } = await import('../packages/terminal/ui/kit/overlay-stack.js'));
  resolver = await import('../packages/terminal/core/mvu-role-resolver.js');
  contactUnlock = await import('../packages/terminal/core/contact-unlock.js');
  relationSync = await import('../packages/terminal/core/relation-sync.js');
  availabilityStore = await import('../packages/terminal/core/availability-store.js');
  proactiveCand = await import('../packages/terminal/core/proactive-candidates.js');
  mainlineParser = await import('../packages/terminal/core/mainline-parser.js');
  mainlineHelpers = await import('../packages/terminal/core/mainline-sync-helpers.js');
  storageCfg = await import('../packages/terminal/core/storage-config.js');
  timeQuote = await import('../packages/terminal/core/time-quote.js');
  contactListUi = await import('../packages/terminal/ui/contact-list-ui.js');
  charTagsModal = await import('../packages/terminal/ui/char-tags-modal.js');
});

beforeEach(() => {
  env.playerName = '测试玩家';
  env.ballNotifies = [];
  env.chatVars = { feixun_logs: {}, fx_groups: {}, fx_unread: {}, fx_forced_unlocks: [], fx_pinned_chars: [], fx_custom_chars: {} };
  env.globalVars = { fx_global_config: {}, fx_custom_chars: {} };
  env.mvuData = {
    stat_data: {
      世界: { 当前时间: '新历624年 3月12日 周三 12:00', 所在地点: '今州城', NPC漂泊者: { 是否存在: true, 性别: '女' } },
      玩家: { 是否是漂泊者: false, 性别: '男' },
      剧情: { 剧情权重: 3800 },
      角色: {
        漂泊者: { 性别: '女', 是否在场: true, 联系方式: true, 对主角关系: { 好感度: 71, 信任度: 94, 亲密度: 41, _对主角的态度: '信任有加', 关系定位: '同行者' } },
      },
    },
  };
  storageCfg.loadCustomCharsIntoDB();
  Object.assign(uiHooks, {
    showBallNotify: (p) => env.ballNotifies.push(p),
    buildContactList: () => contactListUi.buildContactList(),
    renderContactList: () => contactListUi.buildContactList(),
    openChat: async (k) => { uiState.currentChatChar = k; },
  });
});

after(() => {
  try { resetOverlayStack?.('test-end'); } catch {}
  try { storeKit?.runAllRuntimeResets?.('test-end'); } catch {}
  Object.assign(console, origConsole);
});

test('NPC漂泊者与双漂泊者映射：杜绝自动新建自定义角色漂泊者，清理残留并打通好感/在场/主动消息', async () => {
  const singleStat = {
    世界: { NPC漂泊者: { 是否存在: false, 性别: '女' } },
    玩家: { 是否是漂泊者: true, 性别: '男' },
    角色: { 漂泊者: { 性别: '男', 是否在场: true, 联系方式: true } },
  };
  assert.equal(resolver.resolveBuiltinRoverKeyFromMvu('漂泊者', singleStat.角色.漂泊者, singleStat), null);
  assert.equal(resolver.resolveMvuRoleKey(singleStat.角色, '漂泊者（男）', singleStat), null);

  env.chatVars.fx_custom_chars['漂泊者'] = { name: '漂泊者', gender: '女', autoFromMvu: true, plotWeight: 1 };
  FEIXUN_DB.characters['漂泊者'] = env.chatVars.fx_custom_chars['漂泊者'];
  env.chatVars.fx_notified_contacts = [];

  const notified = await contactUnlock.syncMvuOnSceneNpcContacts();
  assert.equal(env.chatVars.fx_custom_chars['漂泊者'], undefined);
  assert.equal(FEIXUN_DB.characters['漂泊者'], undefined);
  assert.deepEqual(notified, ['漂泊者（女）']);
  assert.equal(env.ballNotifies[0]?.body, '已添加「漂泊者」到飞讯');

  const sd = env.mvuData.stat_data;
  assert.equal(contactUnlock.isCharContactUnlocked('漂泊者（女）', { data: FEIXUN_DB.characters['漂泊者（女）'], mvuRoles: sd.角色, isRoverPlayer: false, statData: sd }), true);
  assert.equal(contactUnlock.isCharContactUnlocked('漂泊者（男）', { data: FEIXUN_DB.characters['漂泊者（男）'], mvuRoles: sd.角色, isRoverPlayer: false, statData: sd }), false);

  assert.equal(availabilityStore.isCharPresentInMvu('漂泊者（女）'), true);
  assert.equal(relationSync.getCharRelationSnapshot('漂泊者（女）')?.fav, 71);
  const relRes = await relationSync.applyFeixunRelationDelta('漂泊者（女）', { fav: 1, trust: 0, intimacy: 1 }, '新历624年 3月12日 周三 12:05');
  assert.equal(env.mvuData.stat_data.角色.漂泊者.对主角关系.好感度, 72);
  await relationSync.rollbackFeixunRelationDeltas('漂泊者（女）', [{ relDelta: relRes.delta }]);
  assert.equal(env.mvuData.stat_data.角色.漂泊者.对主角关系.好感度, 71);

  env.mvuData.stat_data.角色.漂泊者.是否在场 = false;
  const cands = proactiveCand.buildProactiveCandidates({ mode: 'default', whitelist: [], blacklist: [], gender_filter: 'all', affinity_threshold: 50 });
  assert.ok(cands.includes('漂泊者（女）'));

  env.playerName = '测试主角';
  env.mvuData.stat_data.玩家 = { 是否是漂泊者: true, 性别: '男' };
  env.mvuData.stat_data.世界.NPC漂泊者 = { 是否存在: true, 性别: '女' };
  assert.equal(resolver.resolveBuiltinRoverKeyFromMvu('漂泊者', env.mvuData.stat_data.角色.漂泊者, env.mvuData.stat_data), '漂泊者（女）');
  const parsed = mainlineParser.parseMainlineProtocols('<fx_msg from="漂泊者" to="测试主角">路上小心</fx_msg>', {
    floorId: 3, statData: env.mvuData.stat_data, playerName: '测试主角',
  });
  assert.equal(parsed.messages.length, 1);
  assert.equal(parsed.messages[0].direction, 'incoming');
  assert.equal(parsed.messages[0].threadKey, '漂泊者（女）');
});

test('手动更换群头像不影响成员、群名和其他群，也不被迟到的自动拼图覆盖', async () => {
  const { setGroupAvatar } = await import('../packages/terminal/core/group-assets-bridge.js');
  const { getDefaultAvatarBase64 } = await import('../packages/terminal/data/feixun-db.js');
  const first = { name: '今州小队', avatar: getDefaultAvatarBase64(), members: ['今汐', '长离'] };
  const second = { name: '夜市', avatar: 'unchanged', members: ['秧秧'] };
  env.chatVars.fx_groups = { group_one: first, group_two: second };
  assert.equal(await setGroupAvatar('group_one', 'auto', true), true);
  assert.equal(await setGroupAvatar('group_one', 'uploaded'), true);
  assert.equal(await setGroupAvatar('group_one', 'late', true), false);
  assert.equal(await setGroupAvatar('group_missing', 'uploaded'), false);
  assert.equal(await setGroupAvatar('group_one', ''), false);
  assert.deepEqual(storageCfg.getFeixunGroups(), { group_one: { ...first, avatar: 'uploaded' }, group_two: second });
  assert.equal(timeQuote.fxResolveAvatar('group_one'), 'uploaded');
});

test('置顶的私聊和群聊始终排在普通未读之前，取消置顶后恢复原排序', () => {
  const { doc, win, jq } = createDom();
  Object.assign(globalThis, { window: win, document: doc, $: jq });
  doc.body.innerHTML = panelHtml;
  const group = 'group_night';
  Object.assign(env.chatVars, {
    fx_groups: { [group]: { name: '夜市', members: ['今汐', '长离'] } },
    fx_forced_unlocks: ['今汐', '长离'],
    fx_pinned_chars: [group, '今汐'],
    fx_unread: { 长离: 3 },
    feixun_logs: { 今汐: [{ timestamp: 2 }], [group]: [{ timestamp: 1 }], 长离: [{ timestamp: 3 }] },
  });
  const firstThree = () => {
    contactListUi.buildContactList();
    return doc.querySelectorAll('#fx-contact-container .fx-contact-item').slice(0, 3).map(r => r.dataset.char);
  };
  assert.deepEqual(firstThree(), ['今汐', group, '长离']);
  env.chatVars.fx_unread[group] = 1;
  assert.deepEqual(firstThree(), [group, '今汐', '长离']);
  env.chatVars.fx_pinned_chars = ['今汐'];
  assert.deepEqual(firstThree(), ['今汐', '长离', group]);
});

test('电脑联系人栏拖动有上限，拖窄收起，双击恢复宽度，搜索时自动展开', async () => {
  const { bindContactDivider } = await import('../packages/terminal/ui/shell/desktop-chat.js');
  const { doc } = createDom();
  doc.body.innerHTML = panelHtml;
  const panel = doc.getElementById('fx-main-panel');
  panel.classList.add('fx-split');
  const pages = panel.querySelector('.fx-thread-pages');
  const grip = pages.querySelector('.fx-divider');
  const list = pages.querySelector('#fx-view-list');
  pages.clientWidth = 900;
  let captured;
  grip.setPointerCapture = id => { captured = id; };
  grip.hasPointerCapture = id => id === captured;
  bindContactDivider({ listen: (el, type, fn) => el.addEventListener(type, fn) }, panel);
  const drag = dx => {
    const pointer = { button: 0, pointerId: 1, isPrimary: true };
    grip.dispatchEvent({ type: 'pointerdown', ...pointer, clientX: 520 });
    grip.dispatchEvent({ type: 'pointermove', ...pointer, clientX: 520 + dx });
    captured = null;
  };
  drag(600);
  assert.equal(pages.style.getPropertyValue('--fx-left'), '432px');
  drag(-60);
  assert.equal(pages.style.getPropertyValue('--fx-left'), '260px');
  list.offsetWidth = 260;
  drag(-160);
  assert.ok(pages.classList.contains('fx-compact'));
  grip.dispatchEvent({ type: 'dblclick' });
  assert.ok(!pages.classList.contains('fx-compact'));
  assert.equal(pages.style.getPropertyValue('--fx-left'), '260px');
  grip.dispatchEvent({ type: 'keydown', key: 'Enter' });
  assert.ok(pages.classList.contains('fx-compact'));
  pages.querySelector('#fx-search-input').dispatchEvent({ type: 'focus' });
  assert.ok(!pages.classList.contains('fx-compact'));
});

test('电脑飞讯在左栏搜索和切换联系人，切到手机时还原导航按钮与筛选条件', async t => {
  const { syncDesktopChat } = await import('../packages/terminal/ui/shell/desktop-chat.js');
  const { doc } = createDom();
  doc.body.innerHTML = panelHtml;
  const panel = doc.getElementById('fx-main-panel');
  const find = selector => panel.querySelector(selector);
  const menu = find('#fx-plus-popover');
  const back = find('#fx-back-btn');
  const close = find('#fx-float-close-btn');
  const oldKey = uiState.currentChatChar;
  t.after(() => { uiState.currentChatChar = oldKey; });
  const build = t.mock.method(uiHooks, 'buildContactList', () => {});
  assert.equal(syncDesktopChat(panel, true), true);
  assert.ok(panel.classList.contains('fx-split'));
  assert.ok(menu.closest('#fx-list-search-bar'));
  assert.ok(find('#fx-plus-photo-btn').closest('.fx-input-area'));
  assert.ok(back.closest('.fx-statusbar') && close.closest('.fx-statusbar'));
  assert.equal(build.mock.callCount(), 0);
  find('#fx-view-list').classList.remove('active');
  find('#fx-view-chat').classList.add('active');
  uiState.currentChatChar = '今汐';
  assert.equal(syncDesktopChat(panel, true), false);
  syncDesktopChat(panel, true);
  assert.equal(build.mock.callCount(), 1);
  uiState.currentChatChar = '长离';
  syncDesktopChat(panel, true);
  assert.equal(build.mock.callCount(), 2);
  assert.equal(find('#fx-plus-pay-lbl').textContent, '转账');
  uiState.currentChatChar = 'group_test';
  syncDesktopChat(panel, true);
  assert.equal(find('#fx-plus-pay-lbl').textContent, '红包');
  find('#fx-search-input').value = '长离';
  assert.equal(syncDesktopChat(panel, false), true);
  assert.ok(!panel.classList.contains('fx-split'));
  assert.ok(find('#fx-list-search-bar').classList.contains('is-open'));
  assert.ok(back.closest('.fx-header-left') && close.closest('.fx-header-right'));
  assert.ok(menu.closest('.fx-header-main'));
  assert.ok(find('#fx-plus-photo-btn').closest('#fx-plus-drawer'));
  assert.equal(panel.querySelectorAll('#fx-header-plus-btn').length, 1);
});

test('自定义角色：二选一解锁（开局直接解锁 / 正文交换后解锁）、资料编辑与未解锁强制提前解锁', async () => {
  const { doc, win, jq } = createDom();
  Object.assign(globalThis, { window: win, document: doc, $: jq });
  doc.body.innerHTML = panelHtml + modalsHtml;
  contactListUi.bindContactAndAddCharEvents();

  doc.getElementById('fx-show-add-char').click();
  doc.getElementById('fx-addchar-name').value = '测试联系人';
  doc.getElementById('fx-addchar-sig').value = '初始签名';
  doc.querySelector('#fx-addchar-unlock-seg button[data-unlock-mode="story"]').click();
  doc.getElementById('fx-addchar-confirm').click();
  await new Promise((r) => setTimeout(r, 15));

  assert.equal(env.globalVars.fx_custom_chars['测试联系人'].unlockMode, 'story');
  assert.equal(env.chatVars.fx_pinned_chars.includes('测试联系人'), false);

  contactListUi.buildContactList();
  const lockedRow = doc.querySelector('.fx-contact-item[data-char="测试联系人"]');
  assert.ok(lockedRow.classList.contains('fx-locked'));
  assert.ok(lockedRow.querySelector('.fx-ci-more-btn'));

  charTagsModal.openCharTagsModal('测试联系人');
  const modalEl = doc.getElementById('fx-char-tags-modal');
  assert.ok(modalEl?.querySelector('[data-op="force-unlock"]'));

  const nickInp = modalEl.querySelector('#fx-ctag-nick-input');
  nickInp.value = '测试昵称';
  nickInp.dispatchEvent({ type: 'input' });
  modalEl.querySelector('#fx-ctag-sig-input').value = '更新后的签名';
  modalEl.querySelector('.fx-ctag-save').click();
  await new Promise((r) => setTimeout(r, 15));

  assert.equal(timeQuote.getDisplayName('测试联系人'), '测试昵称');
  assert.equal(env.globalVars.fx_custom_chars['测试联系人'].signature, '更新后的签名');
  assert.equal(mainlineParser.resolveFeixunCharKey('测试昵称', env.mvuData.stat_data), '测试联系人');

  env.chatVars.fx_notified_contacts = ['漂泊者（女）'];
  env.mvuData.stat_data.角色['测试联系人'] = { 性别: '女', 是否在场: true, 联系方式: true };
  const newly = await contactUnlock.syncMvuOnSceneNpcContacts();
  assert.deepEqual(newly, ['测试联系人']);
  assert.equal(env.ballNotifies.at(-1)?.body, '已添加「测试昵称」到飞讯');
  contactListUi.buildContactList();
  assert.equal(doc.querySelector('.fx-contact-item[data-char="测试联系人"]').classList.contains('fx-locked'), false);

  delete env.mvuData.stat_data.角色['测试联系人'];
  contactListUi.buildContactList();
  assert.equal(doc.querySelector('.fx-contact-item[data-char="测试联系人"]').classList.contains('fx-locked'), true);

  charTagsModal.openCharTagsModal('测试联系人');
  doc.querySelector('#fx-char-tags-modal [data-op="force-unlock"]').click();
  await new Promise((r) => setTimeout(r, 15));
  assert.ok(env.chatVars.fx_forced_unlocks.includes('测试联系人'));
  assert.equal(doc.querySelector('.fx-contact-item[data-char="测试联系人"]').classList.contains('fx-locked'), false);

  doc.querySelector('#fx-ctag-unlock-seg button[data-unlock-mode="always"]').click();
  doc.querySelector('#fx-char-tags-modal .fx-ctag-save').click();
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(env.globalVars.fx_custom_chars['测试联系人'].unlockMode, 'always');
  assert.equal(env.chatVars.fx_forced_unlocks.includes('测试联系人'), false);

  delete FEIXUN_DB.characters['测试联系人'];
  await mainlineHelpers.ensureMainlineCharsUnlocked([]);
});
