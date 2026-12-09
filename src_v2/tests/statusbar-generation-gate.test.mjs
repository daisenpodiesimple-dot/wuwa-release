import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const V2_ROOT = path.resolve(__dirname, '..');
const readV2 = (rel) => fs.readFileSync(path.join(V2_ROOT, rel), 'utf8');
const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));

function withRestoredGlobals(keys, fn) {
  const saved = new Map();
  for (const k of keys) saved.set(k, Object.getOwnPropertyDescriptor(globalThis, k));
  const restore = () => {
    for (const [k, desc] of saved.entries()) {
      if (desc) Object.defineProperty(globalThis, k, desc);
      else delete globalThis[k];
    }
  };
  return Promise.resolve().then(fn).finally(restore);
}

class MockCustomEvent {
  constructor(type, init = {}) {
    this.type = type;
    this.detail = init.detail;
    this.cancelable = Boolean(init.cancelable);
    this.defaultPrevented = false;
  }
  preventDefault() { if (this.cancelable) this.defaultPrevented = true; }
}

function matchesCompound(node, compound) {
  let s = String(compound || '').trim();
  if (!s) return false;
  const tagMatch = s.match(/^[a-zA-Z][\w-]*/);
  if (tagMatch) {
    if (node.tagName !== tagMatch[0].toUpperCase()) return false;
    s = s.slice(tagMatch[0].length);
  }
  while (s.length > 0) {
    if (s.startsWith('#')) {
      const m = s.match(/^#([\w-]+)/);
      if (!m || node.id !== m[1]) return false;
      s = s.slice(m[0].length);
    } else if (s.startsWith('.')) {
      const m = s.match(/^\.([\w-]+)/);
      if (!m || !node.classList.contains(m[1])) return false;
      s = s.slice(m[0].length);
    } else if (s.startsWith(':not(')) {
      const end = s.indexOf(')');
      if (end === -1) return false;
      if (matchesCompound(node, s.slice(5, end))) return false;
      s = s.slice(end + 1);
    } else if (s.startsWith('[')) {
      const m = s.match(/^\[([^\]]+)\]/);
      if (!m) return false;
      const expr = m[1], eq = expr.indexOf('=');
      if (eq === -1) {
        if (node.getAttribute(expr.trim()) === null) return false;
      } else {
        const k = expr.slice(0, eq).trim();
        const v = expr.slice(eq + 1).trim().replace(/^(['"])(.*)\1$/, '$2');
        if (node.getAttribute(k) !== v) return false;
      }
      s = s.slice(m[0].length);
    } else return false;
  }
  return true;
}

function matchesSelector(node, selector) {
  for (const rawPart of String(selector).split(',')) {
    const parts = rawPart.trim().split(/\s+/).filter(Boolean);
    if (!parts.length || !matchesCompound(node, parts[parts.length - 1])) continue;
    let cur = node.parentNode, idx = parts.length - 2;
    while (idx >= 0 && cur) {
      if (matchesCompound(cur, parts[idx])) idx--;
      cur = cur.parentNode;
    }
    if (idx < 0) return true;
  }
  return false;
}

function createDomNode(tagName, { id = '', className = '', attrs = {}, ownerDocument = null } = {}) {
  const classes = new Set(String(className || '').split(/\s+/).filter(Boolean));
  const attrMap = new Map(Object.entries(attrs).map(([k, v]) => [k, String(v)]));
  const dataset = {};
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('data-')) dataset[k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase())] = String(v);
  }
  const listeners = new Map();
  const node = {
    tagName: String(tagName || 'DIV').toUpperCase(),
    id,
    ownerDocument,
    parentNode: null,
    children: [],
    dataset,
    style: { cssText: '', display: '' },
    textContent: '',
    _innerHTML: '',
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v ?? ''); this.children = []; },
    get className() { return [...classes].join(' '); },
    set className(v) { classes.clear(); for (const c of String(v || '').split(/\s+/).filter(Boolean)) classes.add(c); },
    classList: {
      add: (...cs) => cs.forEach((c) => classes.add(c)),
      remove: (...cs) => cs.forEach((c) => classes.delete(c)),
      contains: (c) => classes.has(c),
      toggle: (c, force) => { const on = force !== undefined ? Boolean(force) : !classes.has(c); if (on) classes.add(c); else classes.delete(c); return on; },
    },
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === ownerDocument?.body || cur === ownerDocument?.documentElement) return true;
        cur = cur.parentNode;
      }
      return false;
    },
    get firstChild() { return this.children[0] || null; },
    get nextSibling() {
      if (!this.parentNode) return null;
      const idx = this.parentNode.children.indexOf(this);
      return idx >= 0 ? this.parentNode.children[idx + 1] || null : null;
    },
    get nextElementSibling() { return this.nextSibling; },
    setAttribute(k, v) {
      const sv = String(v);
      attrMap.set(k, sv);
      if (k === 'id') this.id = sv;
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        this.dataset[camel] = sv;
      }
    },
    getAttribute(k) {
      if (k === 'id') return this.id || null;
      return attrMap.has(k) ? attrMap.get(k) : null;
    },
    appendChild(child) {
      if (!child) return child;
      if (child.parentNode) child.remove();
      child.parentNode = this;
      this.children.push(child);
      return child;
    },
    append(...nodes) { for (const n of nodes) this.appendChild(n); },
    insertBefore(newNode, refNode) {
      if (!newNode) return newNode;
      if (newNode.parentNode) newNode.remove();
      newNode.parentNode = this;
      const idx = refNode ? this.children.indexOf(refNode) : -1;
      if (idx >= 0) this.children.splice(idx, 0, newNode);
      else this.children.push(newNode);
      return newNode;
    },
    insertAdjacentElement(pos, el) {
      if (pos === 'afterend' && this.parentNode) {
        this.parentNode.insertBefore(el, this.nextSibling);
        return el;
      }
      return this.appendChild(el);
    },
    remove() {
      if (!this.parentNode) return;
      const idx = this.parentNode.children.indexOf(this);
      if (idx >= 0) this.parentNode.children.splice(idx, 1);
      this.parentNode = null;
    },
    attachShadow() {
      const sr = createDomNode('#shadow-root', { ownerDocument });
      sr.host = this;
      this.shadowRoot = sr;
      return sr;
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
    querySelectorAll(sel) {
      const out = [];
      const walk = (n) => {
        for (const ch of n.children || []) {
          if (matchesSelector(ch, sel)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    },
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
  };
  return node;
}

function createMiniEnv() {
  const winListeners = new Map();
  const eventBus = new Map();
  let moCallback = null;

  class MockMutationObserver {
    constructor(cb) { this._cb = cb; moCallback = cb; }
    observe() {}
    disconnect() { if (moCallback === this._cb) moCallback = null; }
  }

  const hostWin = {
    innerHeight: 900,
    MutationObserver: MockMutationObserver,
    CustomEvent: MockCustomEvent,
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { winListeners.get(type)?.delete(fn); },
    dispatchEvent(ev) {
      for (const fn of [...(winListeners.get(ev.type) || [])]) fn(ev);
      return !ev.defaultPrevented;
    },
  };
  hostWin.parent = hostWin;
  hostWin.top = hostWin;
  hostWin.self = hostWin;
  hostWin.window = hostWin;

  const doc = {
    readyState: 'complete',
    defaultView: hostWin,
    documentElement: null,
    body: null,
    createElement(tag) { return createDomNode(tag, { ownerDocument: doc }); },
    getElementById(id) { return doc.documentElement.querySelector(`#${id}`); },
    querySelectorAll(sel) { return doc.documentElement.querySelectorAll(sel); },
    querySelector(sel) { return doc.documentElement.querySelector(sel); },
  };
  doc.documentElement = createDomNode('HTML', { ownerDocument: doc });
  doc.body = createDomNode('BODY', { ownerDocument: doc });
  doc.documentElement.appendChild(doc.body);
  hostWin.document = doc;

  const emitTavern = (evName, ...args) => {
    for (const fn of [...(eventBus.get(evName) || [])]) fn(...args);
  };
  const eventOn = (evName, fn) => {
    if (!eventBus.has(evName)) eventBus.set(evName, new Set());
    eventBus.get(evName).add(fn);
    return { stop: () => eventBus.get(evName)?.delete(fn) };
  };
  const eventRemoveListener = (evName, fn) => { eventBus.get(evName)?.delete(fn); };

  const makeMes = (mesid, isUser, isSystem = false) => {
    const attrs = { mesid: String(mesid), is_user: isUser ? 'true' : 'false' };
    if (isSystem) attrs.is_system = 'true';
    const mes = createDomNode('DIV', { className: 'mes', attrs, ownerDocument: doc });
    const block = createDomNode('DIV', { className: 'mes_block', ownerDocument: doc });
    const text = createDomNode('DIV', { className: 'mes_text', ownerDocument: doc });
    const buttons = createDomNode('DIV', { className: 'mes_buttons', ownerDocument: doc });
    block.append(text, buttons);
    mes.appendChild(block);
    return mes;
  };

  return {
    hostWin,
    doc,
    eventBus,
    emitTavern,
    eventOn,
    eventRemoveListener,
    makeMes,
    triggerMo: () => moCallback?.([]),
  };
}

test('静态约束：generation-gate.js <=200L、floor-injector.js <=350L、零内联事件且补齐生命周期事件', () => {
  const gateSrc = readV2('packages/status-bar/core/generation-gate.js');
  const floorSrc = readV2('packages/status-bar/core/floor-injector.js');
  const mvuSrc = readV2('packages/status-bar/core/mvu-service.js');
  const stateSrc = readV2('packages/status-bar/core/state-settings.js');

  assert.ok(gateSrc.split(/\r?\n/).length <= 200, `generation-gate.js 超出 200 行: ${gateSrc.split(/\r?\n/).length}`);
  assert.ok(floorSrc.split(/\r?\n/).length <= 350, `floor-injector.js 超出 350 行: ${floorSrc.split(/\r?\n/).length}`);
  assert.ok(mvuSrc.split(/\r?\n/).length <= 350, `mvu-service.js 超出 350 行: ${mvuSrc.split(/\r?\n/).length}`);
  assert.ok(stateSrc.split(/\r?\n/).length <= 350, `state-settings.js 超出 350 行: ${stateSrc.split(/\r?\n/).length}`);

  for (const [name, src] of [['generation-gate.js', gateSrc], ['floor-injector.js', floorSrc], ['mvu-service.js', mvuSrc], ['state-settings.js', stateSrc]]) {
    assert.doesNotMatch(src, /\bon(?:click|dblclick|change|input|submit|focus|blur|load|error)\s*=/i, `${name} 含内联事件`);
  }
  for (const key of ['GENERATION_STARTED', 'GENERATION_ENDED', 'GENERATION_STOPPED', 'MESSAGE_SWIPE_DELETED']) {
    assert.ok(floorSrc.includes(key), `floor-injector.js 缺少 ${key}`);
  }
});

test('generation-gate 状态机：全流程流转、VARIABLE_UPDATE_STARTED 延展与 VARIABLE_UPDATE_ENDED 提前放行', async () => {
  const { createGenerationGate, GATE_STATES } = await import('../packages/status-bar/core/generation-gate.js');
  const releases = [];
  const idleUpdates = [];
  const gate = createGenerationGate({
    initialGenerating: false,
    genSafetyMs: 400,
    mvuFallbackMs: 70,
    varSafetyMs: 260,
    mvuSettleDebounceMs: 25,
    stoppedDelayMs: 30,
    onRelease: (data, meta) => releases.push({ data, meta }),
    onIdleMvuUpdate: (data) => idleUpdates.push(data),
  });

  try {
    assert.equal(gate.getState(), GATE_STATES.IDLE);
    assert.equal(gate.isDeferred(), false);

    // 1. GENERATION_STARTED -> generating；生成中收到 VARIABLE_UPDATE_ENDED 忽略
    assert.equal(gate.onGenerationStarted('normal', {}, false), true);
    assert.equal(gate.getState(), GATE_STATES.GENERATING);
    assert.equal(gate.isDeferred(), true);
    assert.equal(gate.onVariableUpdateEnded({ stat_data: { step: 'mid-gen' } }), false);
    assert.equal(releases.length, 0);
    assert.equal(idleUpdates.length, 0);

    // 2. GENERATION_ENDED -> awaiting_mvu -> VARIABLE_UPDATE_STARTED -> var_updating（取消 70ms 短兜底）
    gate.onGenerationEnded();
    assert.equal(gate.getState(), GATE_STATES.AWAITING_MVU);
    assert.equal(gate.onVariableUpdateStarted(), true);
    assert.equal(gate.getState(), GATE_STATES.VAR_UPDATING);
    await tick(100); // 超过 mvuFallbackMs(70ms)，仍被 var_updating 冻结
    assert.equal(gate.getState(), GATE_STATES.VAR_UPDATING);
    assert.equal(releases.length, 0);

    // 3. VARIABLE_UPDATE_ENDED -> 25ms 短防抖后解冻并透传 stat_data
    const finalStat = { 世界: { 地点: '今州城' } };
    gate.onVariableUpdateEnded({ stat_data: finalStat });
    assert.equal(gate.isDeferred(), true);
    await tick(55);
    assert.equal(gate.getState(), GATE_STATES.IDLE);
    assert.equal(gate.isDeferred(), false);
    assert.equal(releases.length, 1);
    assert.deepEqual(releases[0], { data: finalStat, meta: { reason: 'mvu_ended' } });

    // 4. idle 状态收到 VARIABLE_UPDATE_STARTED 不冻结，VARIABLE_UPDATE_ENDED 直接走常规刷新
    assert.equal(gate.onVariableUpdateStarted(), false);
    assert.equal(gate.getState(), GATE_STATES.IDLE);
    const manualStat = { 世界: { 地点: '乘霄山' } };
    gate.onVariableUpdateEnded({ stat_data: manualStat });
    assert.equal(idleUpdates.length, 1);
    assert.deepEqual(idleUpdates[0], manualStat);

    // 5. VARIABLE_UPDATE_STARTED 早于 GENERATION_ENDED（仍在 generating 时触发）-> 结束后直入 var_updating 不被 70ms 短兜底误放
    releases.length = 0;
    gate.onGenerationStarted('normal', {}, false);
    assert.equal(gate.onVariableUpdateStarted(), true);
    assert.equal(gate.getState(), GATE_STATES.GENERATING);
    gate.onGenerationEnded();
    assert.equal(gate.getState(), GATE_STATES.VAR_UPDATING);
    await tick(100);
    assert.equal(gate.getState(), GATE_STATES.VAR_UPDATING);
    assert.equal(releases.length, 0);
    const lateStat = { 世界: { 地点: '黑海岸' } };
    gate.onVariableUpdateEnded({ stat_data: lateStat });
    await tick(55);
    assert.equal(gate.getState(), GATE_STATES.IDLE);
    assert.deepEqual(releases[0], { data: lateStat, meta: { reason: 'mvu_ended' } });

    // 6. MESSAGE_RECEIVED -> VARIABLE_UPDATE_ENDED 早于 GENERATION_ENDED -> 跳过 70ms 兜底直走 25ms 短防抖并透传 stat_data
    releases.length = 0;
    const earlyGate = createGenerationGate({
      initialGenerating: false,
      genSafetyMs: 400,
      mvuFallbackMs: 260,
      varSafetyMs: 260,
      mvuSettleDebounceMs: 25,
      onRelease: (data, meta) => releases.push({ data, meta }),
    });
    try {
      earlyGate.onGenerationStarted('normal', {}, false);
      assert.equal(earlyGate.onMessageReceived(), true);
      const earlyStat = { 世界: { 地点: '黎那汐塔' } };
      assert.equal(earlyGate.onVariableUpdateEnded({ stat_data: earlyStat }), false);
      assert.equal(earlyGate.getState(), GATE_STATES.GENERATING);
      assert.equal(releases.length, 0);
      earlyGate.onGenerationEnded();
      await tick(55); // 远小于 mvuFallbackMs(260ms)，已提前放行
      assert.equal(earlyGate.getState(), GATE_STATES.IDLE);
      assert.equal(releases.length, 1);
      assert.deepEqual(releases[0], { data: earlyStat, meta: { reason: 'mvu_ended' } });

      // 若中途又触发 VARIABLE_UPDATE_STARTED，清空旧 varCompletedInGen/pendingSettledData，避免误放行
      releases.length = 0;
      earlyGate.onGenerationStarted('normal', {}, false);
      earlyGate.onMessageReceived();
      earlyGate.onVariableUpdateEnded({ stat_data: { stale: true } });
      earlyGate.onVariableUpdateStarted();
      earlyGate.onGenerationEnded();
      assert.equal(earlyGate.getState(), GATE_STATES.VAR_UPDATING);
      await tick(55);
      assert.equal(releases.length, 0);
      // 连续两次 VARIABLE_UPDATE_ENDED，第二次无载荷不复用陈旧数据
      earlyGate.onVariableUpdateEnded({ stat_data: { oldPayload: true } });
      earlyGate.onVariableUpdateEnded({});
      await tick(55);
      assert.equal(releases.length, 1);
      assert.equal(releases[0].data, null);
    } finally {
      earlyGate.destroy();
    }
  } finally {
    gate.destroy();
  }
});

test('generation-gate 状态机：1200ms 兜底、安全阀、GENERATION_STOPPED 缓冲、quiet/impersonate/dryRun 过滤、CHAT_CHANGED 与 isHostStreaming 防误锁', async () => {
  const { createGenerationGate, GATE_STATES, isHostStreaming } = await import('../packages/status-bar/core/generation-gate.js');

  // A. 无变量更新时经过 mvuFallbackMs 兜底放行 + quiet/impersonate/dryRun 过滤
  const releasesA = [];
  const gateA = createGenerationGate({
    initialGenerating: false,
    genSafetyMs: 80,
    mvuFallbackMs: 50,
    varSafetyMs: 80,
    mvuSettleDebounceMs: 20,
    stoppedDelayMs: 40,
    onRelease: (data, meta) => releasesA.push({ data, meta }),
  });
  try {
    assert.equal(gateA.onGenerationStarted('quiet', {}, false), false);
    assert.equal(gateA.isDeferred(), false);
    assert.equal(gateA.onGenerationEnded(), false); // 紧随 quiet 的 GENERATION_ENDED 不误锁
    assert.equal(gateA.onGenerationStarted('impersonate', {}, false), false);
    assert.equal(gateA.onGenerationStarted('normal', {}, true), false);
    assert.equal(gateA.isDeferred(), false);

    // 兜底放行
    gateA.onGenerationStarted('normal', {}, false);
    gateA.onGenerationEnded();
    assert.equal(gateA.getState(), GATE_STATES.AWAITING_MVU);
    await tick(80);
    assert.equal(gateA.getState(), GATE_STATES.IDLE);
    assert.equal(releasesA[releasesA.length - 1]?.meta?.reason, 'mvu_fallback');

    // GENERATION_STOPPED 进入 STOPPING 缓冲（保持 isDeferred 防止缓冲期抢跑），抑制迟到 GENERATION_ENDED / VARIABLE_UPDATE_STARTED，到期后落位
    gateA.onGenerationStarted('normal', {}, false);
    gateA.onGenerationStopped();
    assert.equal(gateA.getState(), GATE_STATES.STOPPING);
    assert.equal(gateA.isDeferred(), true);
    assert.equal(gateA.onGenerationEnded(), false);
    assert.equal(gateA.onVariableUpdateStarted(), false);
    await tick(65);
    assert.equal(gateA.getState(), GATE_STATES.IDLE);
    assert.equal(gateA.isDeferred(), false);
    assert.equal(releasesA[releasesA.length - 1]?.meta?.reason, 'stopped');

    // STOPPING 期间允许新 GENERATION_STARTED 立即抢占
    gateA.onGenerationStarted('normal', {}, false);
    gateA.onGenerationStopped();
    assert.equal(gateA.getState(), GATE_STATES.STOPPING);
    assert.equal(gateA.onGenerationStarted('normal', {}, false), true);
    assert.equal(gateA.getState(), GATE_STATES.GENERATING);
    gateA.onChatChanged();
    assert.equal(gateA.getState(), GATE_STATES.IDLE);

    // generating 安全阀超时自动复位
    gateA.onGenerationStarted('normal', {}, false);
    await tick(110);
    assert.equal(gateA.getState(), GATE_STATES.IDLE);
    assert.equal(releasesA[releasesA.length - 1]?.meta?.reason, 'gen_timeout');

    // var_updating 安全阀超时自动复位
    gateA.onGenerationStarted('normal', {}, false);
    gateA.onGenerationEnded();
    gateA.onVariableUpdateStarted();
    await tick(110);
    assert.equal(gateA.getState(), GATE_STATES.IDLE);
    assert.equal(releasesA[releasesA.length - 1]?.meta?.reason, 'var_timeout');

    // CHAT_CHANGED 立即复位并清理所有定时器
    const beforeCount = releasesA.length;
    gateA.onGenerationStarted('normal', {}, false);
    gateA.onGenerationEnded();
    gateA.onVariableUpdateEnded({ stat_data: { x: 1 } });
    gateA.onChatChanged();
    assert.equal(gateA.getState(), GATE_STATES.IDLE);
    await tick(80);
    assert.equal(releasesA.length, beforeCount);
  } finally {
    gateA.destroy();
  }

  // B. isHostStreaming 严格过滤已结束/已停止/已中止/active:false/isGenerating:false 的 streamingProcessor，避免误锁 90s
  const mkWin = (ctx) => ({ SillyTavern: { getContext: () => ctx } });
  assert.equal(isHostStreaming(mkWin({ streamingProcessor: { isFinished: true } })), false);
  assert.equal(isHostStreaming(mkWin({ streamingProcessor: { isStopped: true } })), false);
  assert.equal(isHostStreaming(mkWin({ streamingProcessor: { active: false } })), false);
  assert.equal(isHostStreaming(mkWin({ streamingProcessor: { abortController: { signal: { aborted: true } } } })), false);
  assert.equal(isHostStreaming(mkWin({ isGenerating: false, streamingProcessor: { active: true } })), false);
  assert.equal(isHostStreaming(mkWin({ isGenerating: true, streamingProcessor: { isFinished: false, isStopped: false, abortController: { signal: { aborted: false } } } })), true);

  const staleGate = createGenerationGate({ hostWin: mkWin({ streamingProcessor: { isFinished: true } }), genSafetyMs: 60 });
  assert.equal(staleGate.getState(), GATE_STATES.IDLE);
  assert.equal(staleGate.isDeferred(), false);
  staleGate.destroy();

  const releasesB = [];
  const gateB = createGenerationGate({
    hostWin: mkWin({ isGenerating: true, streamingProcessor: { active: true } }),
    genSafetyMs: 60,
    onRelease: (data, meta) => releasesB.push({ data, meta }),
  });
  try {
    assert.equal(gateB.getState(), GATE_STATES.GENERATING);
    assert.equal(gateB.isDeferred(), true);
    await tick(90);
    assert.equal(gateB.getState(), GATE_STATES.IDLE);
    assert.equal(releasesB[0]?.meta?.reason, 'gen_timeout');
  } finally {
    gateB.destroy();
  }
});

test('floor-injector 双门控：新增楼层保留旧锚点、外部 forcedData 仍可刷新、VARIABLE_UPDATE_ENDED 提前放行与 1200ms 兜底', async () => {
  await withRestoredGlobals(
    ['window', 'document', 'MutationObserver', 'CustomEvent', 'eventOn', 'eventRemoveListener', 'Mvu', 'getChatMessages', 'SillyTavern'],
    async () => {
      const env = createMiniEnv();
      globalThis.window = env.hostWin;
      globalThis.document = env.doc;
      globalThis.MutationObserver = env.hostWin.MutationObserver;
      globalThis.CustomEvent = MockCustomEvent;
      globalThis.eventOn = env.eventOn;
      globalThis.eventRemoveListener = env.eventRemoveListener;
      globalThis.getChatMessages = () => [{ message_id: 0, message: '【鸣潮封面】' }];
      globalThis.Mvu = {
        events: {
          VARIABLE_UPDATE_STARTED: 'mvu_var_start',
          VARIABLE_UPDATE_ENDED: 'mvu_var_end',
        },
      };

      const chatEl = createDomNode('DIV', { id: 'chat', ownerDocument: env.doc });
      const mes0 = env.makeMes(0, false);
      const mes1 = env.makeMes(1, true);
      const mes2 = env.makeMes(2, false);
      const mes3 = env.makeMes(3, true);
      const mes4 = env.makeMes(4, false);
      chatEl.append(mes0, mes1, mes2, mes3, mes4);
      env.doc.body.appendChild(chatEl);

      const { DisposableStore } = await import('../shared/utils/dom.js');
      const { setShadowRoot } = await import('../packages/status-bar/core/dom-scope.js');
      const { state } = await import('../packages/status-bar/core/state-settings.js');
      const { createFloorInjector } = await import('../packages/status-bar/core/floor-injector.js');

      const disposables = new DisposableStore();
      const syncs = [];
      const injector = createFloorInjector({
        cssText: '',
        templateHtml: '',
        disposables,
        gateOptions: { genSafetyMs: 800, mvuFallbackMs: 80, varSafetyMs: 400, mvuSettleDebounceMs: 25, stoppedDelayMs: 30 },
        onSync: (forcedData, meta) => syncs.push({ forcedData, meta, targetId: state.targetMessageId }),
      });

      try {
        injector.syncNow(null, true);
        injector.bindWatchers();
        const hostEl = injector.getMountHost();
        assert.equal(state.targetMessageId, 4);
        assert.equal(state.isFloorDeferred, false);
        assert.equal(hostEl.parentNode, mes4.querySelector('.mes_block'));
        syncs.length = 0;

        // 1. 用户发 5 楼 + AI 开始生成 6 楼：保持挂载在 4 楼，不重绘
        const mes5 = env.makeMes(5, true);
        chatEl.appendChild(mes5);
        env.emitTavern('generation_started', 'normal', {}, false);
        assert.equal(state.isFloorDeferred, true);
        const mes6 = env.makeMes(6, false);
        chatEl.appendChild(mes6);
        env.triggerMo();
        env.emitTavern('message_rendered', 6);
        await tick(120);
        assert.equal(hostEl.parentNode, mes4.querySelector('.mes_block'));
        assert.equal(state.targetMessageId, 4);
        assert.equal(syncs.length, 0);

        // 2. 冻结期间外部 wuwa:mvu-updated(forcedData) 仍可刷新旧楼显示，但不迁楼
        const extData = { 玩家: { 贝币: 55555 } };
        env.hostWin.dispatchEvent(new MockCustomEvent('wuwa:mvu-updated', { detail: { stat_data: extData, source: 'terminal' } }));
        await tick(50);
        assert.equal(hostEl.parentNode, mes4.querySelector('.mes_block'));
        assert.equal(state.targetMessageId, 4);
        assert.equal(syncs.length, 1);
        assert.deepEqual(syncs[0].forcedData, extData);

        // 3. GENERATION_ENDED 不抢跑迁楼；VARIABLE_UPDATE_STARTED 延展超过 mvuFallbackMs(80ms)
        syncs.length = 0;
        env.emitTavern('generation_ended');
        env.emitTavern('mvu_var_start');
        await tick(110);
        assert.equal(hostEl.parentNode, mes4.querySelector('.mes_block'));
        assert.equal(state.isFloorDeferred, true);
        assert.equal(syncs.length, 0);

        // 4. VARIABLE_UPDATE_ENDED -> 防抖后一次性迁入 6 楼并刷新数据
        const floor6Data = { 玩家: { 贝币: 66666 } };
        env.emitTavern('mvu_var_end', { stat_data: floor6Data });
        await tick(55);
        assert.equal(state.isFloorDeferred, false);
        assert.equal(state.targetMessageId, 6);
        assert.equal(hostEl.parentNode, mes6.querySelector('.mes_block'));
        assert.equal(syncs.length, 1);
        assert.deepEqual(syncs[0].forcedData, floor6Data);

        // 5. 无 MVU 变量更新时经过 mvuFallbackMs(80ms) 兜底迁入 8 楼
        syncs.length = 0;
        chatEl.appendChild(env.makeMes(7, true));
        env.emitTavern('generation_started', 'normal', {}, false);
        const mes8 = env.makeMes(8, false);
        chatEl.appendChild(mes8);
        injector.syncNow(null, true);
        assert.equal(hostEl.parentNode, mes6.querySelector('.mes_block'));
        env.emitTavern('generation_ended');
        await tick(110);
        assert.equal(state.isFloorDeferred, false);
        assert.equal(state.targetMessageId, 8);
        assert.equal(hostEl.parentNode, mes8.querySelector('.mes_block'));
        assert.equal(syncs.length, 1);
      } finally {
        disposables.dispose();
        setShadowRoot(null);
      }
    }
  );
});

test('floor-injector 1A 原地 Swipe/Continue 回退上一有效楼与无上楼暂隐、0 楼开局暂隐、旧锚点被删降级、STOPPED/CHAT_CHANGED/preview', async () => {
  await withRestoredGlobals(
    ['window', 'document', 'MutationObserver', 'CustomEvent', 'eventOn', 'eventRemoveListener', 'Mvu', 'getChatMessages', 'SillyTavern'],
    async () => {
      const env = createMiniEnv();
      globalThis.window = env.hostWin;
      globalThis.document = env.doc;
      globalThis.MutationObserver = env.hostWin.MutationObserver;
      globalThis.CustomEvent = MockCustomEvent;
      globalThis.eventOn = env.eventOn;
      globalThis.eventRemoveListener = env.eventRemoveListener;
      globalThis.getChatMessages = () => [{ message_id: 0, message: '【鸣潮封面】' }];
      // 模拟宿主 Mvu 无 VARIABLE_UPDATE_STARTED，仅提供 VARIABLE_UPDATE_ENDED
      globalThis.Mvu = { events: { VARIABLE_UPDATE_ENDED: 'mvu_var_end' } };

      const chatEl = createDomNode('DIV', { id: 'chat', ownerDocument: env.doc });
      const mes0 = env.makeMes(0, false);
      const mes1 = env.makeMes(1, true);
      const mes2 = env.makeMes(2, false);
      const mes3 = env.makeMes(3, true);
      const mes4 = env.makeMes(4, false);
      chatEl.append(mes0, mes1, mes2, mes3, mes4);
      env.doc.body.appendChild(chatEl);

      const { DisposableStore } = await import('../shared/utils/dom.js');
      const { setShadowRoot } = await import('../packages/status-bar/core/dom-scope.js');
      const { state } = await import('../packages/status-bar/core/state-settings.js');
      const { createFloorInjector } = await import('../packages/status-bar/core/floor-injector.js');

      const disposables = new DisposableStore();
      const syncs = [];
      const injector = createFloorInjector({
        cssText: '',
        templateHtml: '',
        disposables,
        gateOptions: { genSafetyMs: 800, mvuFallbackMs: 65, varSafetyMs: 300, mvuSettleDebounceMs: 20, stoppedDelayMs: 30 },
        onSync: (fd) => syncs.push({ fd, targetId: state.targetMessageId }),
      });

      try {
        injector.syncNow(null, true);
        injector.bindWatchers();
        const hostEl = injector.getMountHost();
        assert.equal(hostEl.parentNode, mes4.querySelector('.mes_block'));

        // 1. 1A 策略：原地 Swipe 4 楼 -> 立即回退挂载到 2 楼，结束后迁回 4 楼
        env.emitTavern('generation_started', 'swipe', {}, false);
        assert.equal(state.isFloorDeferred, true);
        assert.equal(hostEl.style.display, 'block');
        assert.equal(hostEl.parentNode, mes2.querySelector('.mes_block'));
        assert.equal(state.targetMessageId, 2);

        syncs.length = 0;
        injector.syncNow(null, true); // 流式期间锚点未变，不重复重绘
        assert.equal(syncs.length, 0);

        env.emitTavern('generation_ended');
        env.emitTavern('mvu_var_end', { stat_data: { swipeDone: true } });
        await tick(45);
        assert.equal(state.isFloorDeferred, false);
        assert.equal(hostEl.parentNode, mes4.querySelector('.mes_block'));
        assert.equal(state.targetMessageId, 4);

        // 2. 旧锚点被删：原在 4 楼，流式生成 6 楼期间删掉 4 楼 -> 回退到 2 楼
        env.emitTavern('generation_started', 'normal', {}, false);
        const mes6 = env.makeMes(6, false);
        chatEl.appendChild(mes6);
        mes4.remove();
        injector.syncNow(null, true);
        assert.equal(hostEl.parentNode, mes2.querySelector('.mes_block'));
        assert.equal(state.targetMessageId, 2);

        // GENERATION_STOPPED 缓冲期内 MO/MESSAGE_RENDERED 仍保持冻结不抢跑挂到残缺新楼，缓冲期满后按实际 DOM 落位
        const mes6Stub = env.makeMes(6, false);
        mes6.remove();
        chatEl.appendChild(mes6Stub);
        env.emitTavern('generation_stopped');
        assert.equal(state.isFloorDeferred, true);
        env.triggerMo();
        env.emitTavern('message_rendered', 6);
        injector.syncNow(null, true);
        assert.equal(hostEl.parentNode, mes2.querySelector('.mes_block'));
        assert.equal(state.targetMessageId, 2);
        mes6Stub.remove(); // 模拟 ST 在缓冲期内清理掉残缺新楼
        await tick(60);
        assert.equal(state.isFloorDeferred, false);
        assert.equal(hostEl.parentNode, mes2.querySelector('.mes_block'));
        assert.equal(state.targetMessageId, 2);

        // 3. 1A 策略（无上一有效非用户楼）：当前在 2 楼，前面仅有 0 楼封面 -> Continue 期间暂隐且 targetMessageId 不指向 2
        mes3.remove();
        env.emitTavern('generation_started', 'continue', {}, false);
        assert.equal(state.isFloorDeferred, true);
        assert.equal(hostEl.style.display, 'none');
        assert.equal(state.targetMessageId, -1);
        env.emitTavern('generation_ended');
        await tick(90);
        assert.equal(state.isFloorDeferred, false);
        assert.equal(hostEl.style.display, 'block');
        assert.equal(hostEl.parentNode, mes2.querySelector('.mes_block'));
        assert.equal(state.targetMessageId, 2);

        // 4. 开局 0 楼封面隐藏态 -> 生成 1 楼期间继续保持隐藏，结束后才显示
        mes1.remove();
        mes2.remove();
        injector.syncNow(null, true);
        assert.equal(hostEl.style.display, 'none');
        env.emitTavern('generation_started', 'normal', {}, false);
        const firstAi = env.makeMes(1, false);
        chatEl.appendChild(firstAi);
        injector.syncNow(null, true);
        assert.equal(hostEl.style.display, 'none');
        assert.notEqual(state.targetMessageId, 1);

        // CHAT_CHANGED 立即复位门控并同步新聊天
        env.emitTavern('chat_id_changed');
        assert.equal(state.isFloorDeferred, false);
        await tick(125);
        assert.equal(hostEl.style.display, 'block');
        assert.equal(hostEl.parentNode, firstAi.querySelector('.mes_block'));
        assert.equal(state.targetMessageId, 1);

        // 5. preview 模式不受冻结阻塞
        const previewEl = createDomNode('DIV', { id: 'wuwa-preview-mount', attrs: { 'data-floor-id': '9' }, ownerDocument: env.doc });
        env.doc.body.appendChild(previewEl);
        env.emitTavern('generation_started', 'normal', {}, false);
        injector.syncNow(null, true);
        assert.equal(state.isFloorDeferred, false);
        assert.equal(hostEl.parentNode, previewEl);
        assert.equal(state.targetMessageId, 9);
      } finally {
        disposables.dispose();
        assert.equal(state.isFloorDeferred, false);
        setShadowRoot(null);
      }
    }
  );
});

test('floor-injector 流式生成中首次挂载（streamingProcessor 活跃）自动锚定上一有效楼，且 destroy 清理全部状态与定时器', async () => {
  await withRestoredGlobals(
    ['window', 'document', 'MutationObserver', 'CustomEvent', 'eventOn', 'eventRemoveListener', 'Mvu', 'getChatMessages', 'SillyTavern'],
    async () => {
      const env = createMiniEnv();
      globalThis.window = env.hostWin;
      globalThis.document = env.doc;
      globalThis.MutationObserver = env.hostWin.MutationObserver;
      globalThis.CustomEvent = MockCustomEvent;
      globalThis.eventOn = env.eventOn;
      globalThis.eventRemoveListener = env.eventRemoveListener;
      globalThis.getChatMessages = () => [{ message_id: 0, message: '【鸣潮封面】' }];
      env.hostWin.SillyTavern = { getContext: () => ({ streamingProcessor: { active: true } }) };

      const chatEl = createDomNode('DIV', { id: 'chat', ownerDocument: env.doc });
      const mes0 = env.makeMes(0, false);
      const mes1 = env.makeMes(1, true);
      const mes2 = env.makeMes(2, false);
      const mes3 = env.makeMes(3, true);
      const mes4 = env.makeMes(4, false);
      chatEl.append(mes0, mes1, mes2, mes3, mes4);
      env.doc.body.appendChild(chatEl);

      const { DisposableStore } = await import('../shared/utils/dom.js');
      const { setShadowRoot } = await import('../packages/status-bar/core/dom-scope.js');
      const { state } = await import('../packages/status-bar/core/state-settings.js');
      const { createFloorInjector } = await import('../packages/status-bar/core/floor-injector.js');

      const disposables = new DisposableStore();
      const injector = createFloorInjector({
        cssText: '',
        templateHtml: '',
        disposables,
        gateOptions: { genSafetyMs: 400, mvuFallbackMs: 50 },
        onSync: () => {},
      });

      try {
        injector.syncNow(null, true);
        const hostEl = injector.getMountHost();
        assert.equal(state.isFloorDeferred, true);
        assert.equal(hostEl.parentNode, mes2.querySelector('.mes_block'));
        assert.equal(state.targetMessageId, 2);

        // 删除 mes2 后，仅剩 0 楼封面与流式 4 楼 -> 自动暂隐
        mes2.remove();
        injector.syncNow(null, true);
        assert.equal(hostEl.style.display, 'none');
        assert.equal(state.targetMessageId, -1);
      } finally {
        disposables.dispose();
        assert.equal(state.isFloorDeferred, false);
        assert.equal(state.targetMessageId, -1);
        setShadowRoot(null);
      }
    }
  );
});

test('floor-injector P0 边界回归：normal/undefined 新楼未插入不误回退、regenerate 先删末楼锚定 2 楼、MESSAGE_RECEIVED 先行结束不白等、1A 与 render-signatures 联动无漏刷', async () => {
  await withRestoredGlobals(
    ['window', 'document', 'MutationObserver', 'CustomEvent', 'eventOn', 'eventRemoveListener', 'Mvu', 'getChatMessages', 'getVariables', 'getAllVariables', 'SillyTavern'],
    async () => {
      const env = createMiniEnv();
      globalThis.window = env.hostWin;
      globalThis.document = env.doc;
      globalThis.MutationObserver = env.hostWin.MutationObserver;
      globalThis.CustomEvent = MockCustomEvent;
      globalThis.eventOn = env.eventOn;
      globalThis.eventRemoveListener = env.eventRemoveListener;
      globalThis.Mvu = { events: { VARIABLE_UPDATE_STARTED: 'mvu_var_start', VARIABLE_UPDATE_ENDED: 'mvu_var_end' } };

      let floor4Text = '旧正文4<selection>\n选项4旧A\n</selection>';
      const floorTexts = {
        0: '【鸣潮封面】',
        2: '旧正文2<selection>\n选项2A\n</selection>',
      };
      globalThis.getChatMessages = (id) => {
        if (id === 4 || id === -1) return [{ message_id: 4, message: floor4Text }];
        return [{ message_id: id, message: floorTexts[id] || '' }];
      };

      const statByFloor = {
        2: { 世界: { 所在地点: '荒石高地' }, 玩家: { 贝币: 2000 }, 角色: {}, 剧情: {} },
        4: { 世界: { 所在地点: '今州城' }, 玩家: { 贝币: 4000 }, 角色: {}, 剧情: {} },
      };
      globalThis.Mvu.getMvuData = ({ message_id }) => ({
        stat_data: JSON.parse(JSON.stringify(message_id === 2 ? statByFloor[2] : statByFloor[4])),
      });
      globalThis.getVariables = globalThis.Mvu.getMvuData;
      globalThis.getAllVariables = () => ({ stat_data: JSON.parse(JSON.stringify(statByFloor[4])) });

      const chatEl = createDomNode('DIV', { id: 'chat', ownerDocument: env.doc });
      const mes0 = env.makeMes(0, false);
      const mes1 = env.makeMes(1, true);
      const mes2 = env.makeMes(2, false);
      const mes3 = env.makeMes(3, true);
      const mes4 = env.makeMes(4, false);
      chatEl.append(mes0, mes1, mes2, mes3, mes4);
      env.doc.body.appendChild(chatEl);

      const { DisposableStore } = await import('../shared/utils/dom.js');
      const { setShadowRoot } = await import('../packages/status-bar/core/dom-scope.js');
      const { state } = await import('../packages/status-bar/core/state-settings.js');
      const { getData } = await import('../packages/status-bar/core/mvu-service.js');
      const { createFloorInjector } = await import('../packages/status-bar/core/floor-injector.js');
      const { shouldSkipHeaderRender, shouldSkipTabRender, markTabRenderedSig, resetRenderSignatures } = await import('../packages/status-bar/core/render-signatures.js');

      const disposables = new DisposableStore();
      const headerRenders = [];
      const optRenders = [];
      const injector = createFloorInjector({
        cssText: '',
        templateHtml: '',
        disposables,
        gateOptions: { genSafetyMs: 800, mvuFallbackMs: 240, varSafetyMs: 400, mvuSettleDebounceMs: 25, stoppedDelayMs: 30 },
        onSync: (forcedData) => {
          const sd = forcedData || getData();
          if (!shouldSkipHeaderRender(sd)) headerRenders.push({ id: state.targetMessageId, loc: sd?.世界?.所在地点 });
          if (!shouldSkipTabRender('page-opt', sd)) {
            state.tabRendered['page-opt'] = true;
            markTabRenderedSig('page-opt', sd);
            optRenders.push({ id: state.targetMessageId, text: globalThis.getChatMessages(state.targetMessageId)[0]?.message });
          }
        },
      });

      try {
        resetRenderSignatures();
        state.tabRendered['page-opt'] = false;
        injector.syncNow(null, true);
        injector.bindWatchers();
        const hostEl = injector.getMountHost();
        assert.equal(hostEl.parentNode, mes4.querySelector('.mes_block'));
        assert.equal(headerRenders.at(-1)?.loc, '今州城');

        // 1. normal / undefined 新楼 DOM 尚未插入（即使末尾无 user 楼）不误判为 1A 回退
        for (const genType of ['normal', undefined, '', 'group_chat']) {
          env.emitTavern('generation_started', genType, {}, false);
          injector.syncNow(null, true);
          assert.equal(hostEl.parentNode, mes4.querySelector('.mes_block'), `type=${String(genType)} 不应误回退`);
          assert.equal(state.targetMessageId, 4);
          assert.equal(hostEl.style.display, 'block');
          env.emitTavern('chat_id_changed'); // 快速复位进下一轮
          injector.syncNow(null, false);
        }

        // 2A. regenerate 先删 4 楼（MESSAGE_DELETED 尚未跑 syncNow）-> 锚定 2 楼，不隐藏
        mes4.remove();
        env.emitTavern('generation_started', 'regenerate', {}, false);
        assert.equal(hostEl.style.display, 'block');
        assert.equal(hostEl.parentNode, mes2.querySelector('.mes_block'));
        assert.equal(state.targetMessageId, 2);
        const mes4Regen = env.makeMes(4, false);
        chatEl.appendChild(mes4Regen);
        injector.syncNow(null, true);
        assert.equal(hostEl.parentNode, mes2.querySelector('.mes_block'));
        env.emitTavern('message_received', 4);
        env.emitTavern('mvu_var_end', { stat_data: statByFloor[4] });
        env.emitTavern('generation_ended');
        await tick(55); // 短防抖放行，远早于 240ms 兜底
        assert.equal(state.isFloorDeferred, false);
        assert.equal(hostEl.parentNode, mes4Regen.querySelector('.mes_block'));
        assert.equal(state.targetMessageId, 4);

        // 2B. regenerate 先删 4 楼且 MESSAGE_DELETED 已提前跑过 syncNow -> 仍保持锚定 2 楼，不隐藏
        mes4Regen.remove();
        injector.syncNow(null, true); // 模拟 MESSAGE_DELETED 先落位 2 楼
        assert.equal(hostEl.parentNode, mes2.querySelector('.mes_block'));
        env.emitTavern('generation_started', 'regenerate', {}, false);
        assert.equal(hostEl.style.display, 'block');
        assert.equal(hostEl.parentNode, mes2.querySelector('.mes_block'));
        assert.equal(state.targetMessageId, 2);
        const mes4Regen2 = env.makeMes(4, false);
        chatEl.appendChild(mes4Regen2);
        env.emitTavern('message_received', 4);
        env.emitTavern('mvu_var_end', { stat_data: statByFloor[4] });
        env.emitTavern('generation_ended');
        await tick(55);
        assert.equal(hostEl.parentNode, mes4Regen2.querySelector('.mes_block'));

        // 2C. 连续 AI 楼（无 mes3 user 楼）下 regenerate 先删 4 楼 -> 仍锚定 2 楼
        mes3.remove();
        mes4Regen2.remove();
        env.emitTavern('generation_started', 'regenerate', {}, false);
        assert.equal(hostEl.style.display, 'block');
        assert.equal(hostEl.parentNode, mes2.querySelector('.mes_block'));
        assert.equal(state.targetMessageId, 2);
        const mes4Regen3 = env.makeMes(4, false);
        chatEl.appendChild(mes4Regen3);
        env.emitTavern('message_received', 4);
        env.emitTavern('mvu_var_end', { stat_data: statByFloor[4] });
        env.emitTavern('generation_ended');
        await tick(55);
        assert.equal(hostEl.parentNode, mes4Regen3.querySelector('.mes_block'));

        // 3. 1A 原地 Swipe 回退 2 楼再迁回 4 楼，与 render-signatures 联动（顶栏 + page-opt 均无漏刷）
        headerRenders.length = 0;
        optRenders.length = 0;
        env.emitTavern('generation_started', 'swipe', {}, false);
        assert.equal(hostEl.parentNode, mes2.querySelector('.mes_block'));
        assert.equal(headerRenders.at(-1)?.loc, '荒石高地');
        assert.ok(optRenders.at(-1)?.text.includes('选项2A'));

        floor4Text = '新正文4<selection>\n选项4新B\n</selection>';
        statByFloor[4] = { 世界: { 所在地点: '瑝珑新地标' }, 玩家: { 贝币: 4500 }, 角色: {}, 剧情: {} };
        env.emitTavern('message_received', 4);
        env.emitTavern('mvu_var_end', { stat_data: statByFloor[4] });
        env.emitTavern('generation_ended');
        await tick(55);
        assert.equal(hostEl.parentNode, mes4Regen3.querySelector('.mes_block'));
        assert.equal(state.targetMessageId, 4);
        assert.equal(headerRenders.at(-1)?.loc, '瑝珑新地标');
        assert.ok(optRenders.at(-1)?.text.includes('选项4新B'));
      } finally {
        resetRenderSignatures();
        state.tabRendered['page-opt'] = false;
        disposables.dispose();
        setShadowRoot(null);
      }
    }
  );
});

test('mvu-service 冻结期优先读取锚定旧楼 state.targetMessageId，取不到回退 -1，非冻结期 100% 保持优先 -1', async () => {
  await withRestoredGlobals(['window', 'Mvu', 'getVariables', 'getAllVariables'], async () => {
    const env = createMiniEnv();
    globalThis.window = env.hostWin;

    let floor4 = { stat_data: { 玩家: { 贝币: 4000 }, 世界: {}, 角色: {}, 剧情: {} } };
    let floor6 = { stat_data: { 玩家: { 贝币: 6000 }, 世界: {}, 角色: {}, 剧情: {} } };
    const replaceCalls = [];
    let floor4Missing = false;

    globalThis.Mvu = {
      getMvuData: ({ message_id }) => {
        if (message_id === 4) return floor4Missing ? null : JSON.parse(JSON.stringify(floor4));
        if (message_id === -1) return JSON.parse(JSON.stringify(floor6));
        return null;
      },
      replaceMvuData: async (next, opts) => {
        replaceCalls.push(opts);
        if (opts?.message_id === 4) floor4 = JSON.parse(JSON.stringify(next));
        if (opts?.message_id === -1) floor6 = JSON.parse(JSON.stringify(next));
      },
    };
    globalThis.getVariables = ({ message_id }) => {
      if (message_id === 4) return floor4Missing ? {} : JSON.parse(JSON.stringify(floor4));
      return JSON.parse(JSON.stringify(floor6));
    };
    globalThis.getAllVariables = () => JSON.parse(JSON.stringify(floor6));

    const { state } = await import('../packages/status-bar/core/state-settings.js');
    const { getData, getEditData, saveMvuAndRender } = await import('../packages/status-bar/core/mvu-service.js');

    try {
      state.targetMessageId = 4;

      // 1. 非冻结期：优先读 -1 (6000)
      state.isFloorDeferred = false;
      assert.equal(getData().玩家.贝币, 6000);
      assert.equal((await getEditData()).玩家.贝币, 6000);
      await saveMvuAndRender((md) => { md.stat_data.玩家.贝币 = 6100; });
      assert.deepEqual(replaceCalls.at(-1), { type: 'message', message_id: -1 });
      assert.equal(floor6.stat_data.玩家.贝币, 6100);
      assert.equal(floor4.stat_data.玩家.贝币, 4000);

      // 2. 冻结期 + targetMessageId=4：优先读写 4 楼 (4000)
      state.isFloorDeferred = true;
      assert.equal(getData().玩家.贝币, 4000);
      assert.equal((await getEditData()).玩家.贝币, 4000);
      await saveMvuAndRender((md) => { md.stat_data.玩家.贝币 = 4200; });
      assert.deepEqual(replaceCalls.at(-1), { type: 'message', message_id: 4 });
      assert.equal(floor4.stat_data.玩家.贝币, 4200);
      assert.equal(floor6.stat_data.玩家.贝币, 6100);

      // 3. 冻结期但锚定旧楼无变量时，平滑回退 -1 (6100)
      floor4Missing = true;
      assert.equal(getData().玩家.贝币, 6100);
      assert.equal((await getEditData()).玩家.贝币, 6100);

      // 4. 冻结期但 targetMessageId === -1（如暂隐态），直接读 -1
      floor4Missing = false;
      state.targetMessageId = -1;
      assert.equal(getData().玩家.贝币, 6100);
    } finally {
      state.isFloorDeferred = false;
      state.targetMessageId = -1;
    }
  });
});
