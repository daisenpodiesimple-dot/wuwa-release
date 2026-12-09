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

test('静态约束：generation-gate.js <=350L、floor-injector.js <=350L、零内联事件且补齐生命周期事件', () => {
  const gateSrc = readV2('packages/status-bar/core/generation-gate.js');
  const floorSrc = readV2('packages/status-bar/core/floor-injector.js');
  const mvuSrc = readV2('packages/status-bar/core/mvu-service.js');
  const stateSrc = readV2('packages/status-bar/core/state-settings.js');

  assert.ok(gateSrc.split(/\r?\n/).length <= 350, `generation-gate.js 超出 350 行: ${gateSrc.split(/\r?\n/).length}`);
  assert.ok(floorSrc.split(/\r?\n/).length <= 350, `floor-injector.js 超出 350 行: ${floorSrc.split(/\r?\n/).length}`);
  assert.ok(mvuSrc.split(/\r?\n/).length <= 350, `mvu-service.js 超出 350 行: ${mvuSrc.split(/\r?\n/).length}`);
  assert.ok(stateSrc.split(/\r?\n/).length <= 350, `state-settings.js 超出 350 行: ${stateSrc.split(/\r?\n/).length}`);

  for (const [name, src] of [['generation-gate.js', gateSrc], ['floor-injector.js', floorSrc], ['mvu-service.js', mvuSrc], ['state-settings.js', stateSrc]]) {
    assert.doesNotMatch(src, /\bon(?:click|dblclick|change|input|submit|focus|blur|load|error)\s*=/i, `${name} 含内联事件`);
  }
  for (const key of ['GENERATION_STARTED', 'GENERATION_ENDED', 'GENERATION_STOPPED', 'STREAM_TOKEN_RECEIVED', 'MESSAGE_SWIPE_DELETED']) {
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
    assert.equal(gateA.onGenerationEnded(), false); // 紧随 impersonate 的 GENERATION_ENDED 不误锁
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
  const ctxB = { isGenerating: true, streamingProcessor: { active: true, isFinished: false } };
  const gateB = createGenerationGate({
    hostWin: mkWin(ctxB),
    genSafetyMs: 50,
    genRenewMs: 40,
    maxGenSafetyMs: 600,
    onRelease: (data, meta) => releasesB.push({ data, meta }),
  });
  try {
    assert.equal(gateB.getState(), GATE_STATES.GENERATING);
    assert.equal(gateB.isDeferred(), true);
    await tick(75); // 超过 genSafetyMs(50ms)，因宿主仍在流式输出自动续期不提前放行
    assert.equal(gateB.getState(), GATE_STATES.GENERATING);
    assert.equal(releasesB.length, 0);
    ctxB.isGenerating = false;
    ctxB.streamingProcessor.isFinished = true;
    await tick(70); // 宿主已停流，下一续期周期触发 gen_timeout 兜底释放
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

test('generation-gate 活体探测与续期：streamingProcessor / STREAM_TOKEN_RECEIVED / is_send_press / #mes_stop / maxGenSafetyMs 硬上限', async () => {
  const { createGenerationGate, GATE_STATES, isHostGenerationActive } = await import('../packages/status-bar/core/generation-gate.js');

  // 1. isHostGenerationActive 全条件直测
  let fakeNow = 10000;
  const clock = () => fakeNow;
  assert.equal(isHostGenerationActive(null, { lastStreamTokenAt: 0, tokenFreshMs: 500, now: clock }), false);
  assert.equal(isHostGenerationActive({ SillyTavern: { getContext: () => ({ isGenerating: true, streamingProcessor: { active: true } }) } }, { now: clock }), true);
  assert.equal(isHostGenerationActive(null, { lastStreamTokenAt: 9600, tokenFreshMs: 500, now: clock }), true);
  assert.equal(isHostGenerationActive(null, { lastStreamTokenAt: 9500, tokenFreshMs: 500, now: clock }), false);
  assert.equal(isHostGenerationActive({ SillyTavern: { getContext: () => ({ is_send_press: true }) } }, { now: clock }), true);
  assert.equal(isHostGenerationActive({ SillyTavern: { getContext: () => ({ is_send_press: false }) } }, { now: clock }), false);

  // #mes_stop：getComputedStyle 可用 vs 不可用（无样式空 mock 不误判）
  const env = createMiniEnv();
  const stopBtn = createDomNode('DIV', { id: 'mes_stop', ownerDocument: env.doc });
  assert.equal(isHostGenerationActive(env.hostWin, { now: clock }), false); // 未挂载
  env.doc.body.appendChild(stopBtn);
  assert.equal(isHostGenerationActive(env.hostWin, { now: clock }), false); // 无 getComputedStyle 且 style.display 为空，不误判
  stopBtn.style.display = 'none';
  assert.equal(isHostGenerationActive(env.hostWin, { now: clock }), false);
  stopBtn.style.display = 'flex';
  assert.equal(isHostGenerationActive(env.hostWin, { now: clock }), true);
  stopBtn.classList.add('displayNone');
  assert.equal(isHostGenerationActive(env.hostWin, { now: clock }), false);
  stopBtn.classList.remove('displayNone');

  let computed = { display: 'flex', visibility: 'visible' };
  env.hostWin.getComputedStyle = () => computed;
  stopBtn.style.display = '';
  assert.equal(isHostGenerationActive(env.hostWin, { now: clock }), true);
  computed = { display: 'none', visibility: 'visible' };
  assert.equal(isHostGenerationActive(env.hostWin, { now: clock }), false);
  computed = { display: 'flex', visibility: 'hidden' };
  assert.equal(isHostGenerationActive(env.hostWin, { now: clock }), false);
  computed = { display: 'flex', visibility: 'collapse' };
  assert.equal(isHostGenerationActive(env.hostWin, { now: clock }), false);
  computed = { display: 'flex', visibility: 'visible', opacity: '0' };
  assert.equal(isHostGenerationActive(env.hostWin, { now: clock }), false);
  computed = { display: 'flex', visibility: 'visible', opacity: '0.0' };
  assert.equal(isHostGenerationActive(env.hostWin, { now: clock }), false);
  computed = { display: 'flex', visibility: 'visible', opacity: '0.6' };
  assert.equal(isHostGenerationActive(env.hostWin, { now: clock }), true);
  stopBtn.hidden = true;
  assert.equal(isHostGenerationActive(env.hostWin, { now: clock }), false);
  stopBtn.hidden = false;
  computed = { display: 'flex', visibility: 'visible' };
  stopBtn.remove();
  assert.equal(isHostGenerationActive(env.hostWin, { now: clock }), false);

  // 2. STREAM_TOKEN_RECEIVED 活体续期 + IDLE 安全补锁（不覆写 generationType、不误丢已有定时器）
  fakeNow = 20000;
  const releasesTok = [];
  const gateTok = createGenerationGate({
    initialGenerating: false,
    now: clock,
    genSafetyMs: 45,
    genRenewMs: 35,
    tokenFreshMs: 500,
    maxGenSafetyMs: 5000,
    onRelease: (data, meta) => releasesTok.push({ data, meta }),
  });
  try {
    // IDLE 收到孤立 token -> 安全补锁进入 GENERATING
    assert.equal(gateTok.onStreamToken(), true);
    assert.equal(gateTok.getState(), GATE_STATES.GENERATING);
    assert.equal(gateTok.getGenerationType(), '');
    fakeNow += 100;
    await tick(65); // 超过 genSafetyMs(45ms)，因 token 仍新鲜 (100 < 500) 自动续期
    assert.equal(gateTok.getState(), GATE_STATES.GENERATING);
    assert.equal(releasesTok.length, 0);

    // 持续收到新 token 保持活体，不释放
    fakeNow += 300;
    assert.equal(gateTok.onStreamToken(), true);
    fakeNow += 300; // 距上一 token 仅 300ms < 500ms
    await tick(55);
    assert.equal(gateTok.getState(), GATE_STATES.GENERATING);
    assert.equal(releasesTok.length, 0);

    // token 停止且超 tokenFreshMs(500ms) -> 下一轮续期判定非活跃，释放 gen_timeout
    fakeNow += 600;
    await tick(60);
    assert.equal(gateTok.getState(), GATE_STATES.IDLE);
    assert.equal(releasesTok[0]?.meta?.reason, 'gen_timeout');
  } finally {
    gateTok.destroy();
  }

  // 3. is_send_press 与 #mes_stop 活体续期，以及 maxGenSafetyMs 硬上限强制兜底
  fakeNow = 30000;
  const ctx = { is_send_press: true };
  const stopEl = createDomNode('DIV', { id: 'mes_stop', ownerDocument: env.doc });
  stopEl.style.display = 'none';
  env.doc.body.appendChild(stopEl);
  env.hostWin.SillyTavern = { getContext: () => ctx };
  delete env.hostWin.getComputedStyle;

  const releasesCap = [];
  const gateCap = createGenerationGate({
    hostWin: env.hostWin,
    initialGenerating: false,
    now: clock,
    genSafetyMs: 40,
    genRenewMs: 35,
    tokenFreshMs: 500,
    maxGenSafetyMs: 1000,
    onRelease: (data, meta) => releasesCap.push({ data, meta }),
  });
  try {
    gateCap.onGenerationStarted('swipe', {}, false);
    assert.equal(gateCap.getGenerationType(), 'swipe');
    // is_send_press 保持续期，且 token 刷新不覆写 generationType
    assert.equal(gateCap.onStreamToken(), true);
    assert.equal(gateCap.getGenerationType(), 'swipe');
    fakeNow += 600; // token 已过 500ms，但 is_send_press 仍为 true
    await tick(60);
    assert.equal(gateCap.getState(), GATE_STATES.GENERATING);
    assert.equal(releasesCap.length, 0);

    // 切换为仅 #mes_stop 激活继续续期
    ctx.is_send_press = false;
    stopEl.style.display = 'block';
    fakeNow += 200; // 总耗时 800 < 1000
    await tick(55);
    assert.equal(gateCap.getState(), GATE_STATES.GENERATING);
    assert.equal(releasesCap.length, 0);

    // 达到 maxGenSafetyMs(1000ms) 硬上限 -> 即使 #mes_stop 与 is_send_press 仍为激活态，强制 gen_timeout 兜底
    ctx.is_send_press = true;
    fakeNow += 300; // 总耗时 1100 >= 1000
    await tick(60);
    assert.equal(gateCap.getState(), GATE_STATES.IDLE);
    assert.equal(releasesCap[0]?.meta?.reason, 'gen_timeout');
  } finally {
    gateCap.destroy();
  }
});

test('generation-gate 并发 quiet/impersonate 与 dryRun 隔离、流式活跃期抵御误发 GENERATION_ENDED、主线先 MESSAGE_RECEIVED 正常放行', async () => {
  const { createGenerationGate, GATE_STATES } = await import('../packages/status-bar/core/generation-gate.js');

  const ctx = { isGenerating: false, streamingProcessor: null };
  const hostWin = { SillyTavern: { getContext: () => ctx } };
  const releases = [];
  const gate = createGenerationGate({
    hostWin,
    initialGenerating: false,
    genSafetyMs: 800,
    mvuFallbackMs: 50,
    mvuSettleDebounceMs: 20,
    onRelease: (data, meta) => releases.push({ data, meta }),
  });

  try {
    // 1. 主线 GENERATING 期间并发 2 次 quiet + 1 次 impersonate + 2 次 dryRun（dryRun 严禁递增计数）
    assert.equal(gate.onGenerationStarted('normal', {}, false), true);
    assert.equal(gate.onGenerationStarted('quiet', {}, false), false);
    assert.equal(gate.onGenerationStarted('impersonate', {}, false), false);
    assert.equal(gate.onGenerationStarted('quiet', {}, false), false);
    assert.equal(gate.onGenerationStarted('normal', {}, true), false);
    assert.equal(gate.onGenerationStarted('quiet', {}, true), false);

    // 3 次静默请求结束均被扣减吸收，主线稳守 GENERATING
    assert.equal(gate.onGenerationEnded(), false);
    assert.equal(gate.getState(), GATE_STATES.GENERATING);
    assert.equal(gate.onGenerationEnded(), false);
    assert.equal(gate.getState(), GATE_STATES.GENERATING);
    assert.equal(gate.onGenerationEnded(), false);
    assert.equal(gate.getState(), GATE_STATES.GENERATING);

    // 2. 此时 ignoredGenerationCount === 0，但宿主主线流式器仍活跃且未收到 MESSAGE_RECEIVED -> 误发 GENERATION_ENDED 仍被拦截
    ctx.isGenerating = true;
    ctx.streamingProcessor = { active: true, isFinished: false };
    assert.equal(gate.onGenerationEnded(), false);
    assert.equal(gate.getState(), GATE_STATES.GENERATING);

    // 收到主线 MESSAGE_RECEIVED 且流式停止 -> 正常进入 AWAITING_MVU 并兜底放行（证明 dryRun 未污染计数）
    assert.equal(gate.onMessageReceived(), true);
    ctx.isGenerating = false;
    ctx.streamingProcessor = { isFinished: true };
    assert.equal(gate.onGenerationEnded(), true);
    assert.equal(gate.getState(), GATE_STATES.AWAITING_MVU);
    await tick(75);
    assert.equal(gate.getState(), GATE_STATES.IDLE);
    assert.equal(releases.at(-1)?.meta?.reason, 'mvu_fallback');

    // 3. 并发 quiet 下主线先 MESSAGE_RECEIVED 正常放行，且随后迟到的 quiet GENERATION_ENDED 在 IDLE 被吸收不误冻结
    releases.length = 0;
    assert.equal(gate.onGenerationStarted('normal', {}, false), true);
    assert.equal(gate.onGenerationStarted('quiet', {}, false), false);
    assert.equal(gate.onMessageReceived(), true);
    assert.equal(gate.onGenerationEnded(), true);
    assert.equal(gate.getState(), GATE_STATES.AWAITING_MVU);
    gate.onVariableUpdateEnded({ stat_data: { ok: 1 } });
    await tick(45);
    assert.equal(gate.getState(), GATE_STATES.IDLE);
    assert.equal(releases.length, 1);
    assert.equal(releases[0]?.meta?.reason, 'mvu_ended');

    // 此时处于 IDLE，刚才并发的 quiet 终于结束 -> 消费残余计数返回 false，不误入 AWAITING_MVU
    assert.equal(gate.onGenerationEnded(), false);
    assert.equal(gate.getState(), GATE_STATES.IDLE);

    // 4. IDLE 先发起 quiet，主线随即启动，quiet 在主线吐字前结束仍不打断主线
    assert.equal(gate.onGenerationStarted('quiet', {}, false), false);
    assert.equal(gate.onGenerationStarted('normal', {}, false), true);
    assert.equal(gate.onGenerationEnded(), false);
    assert.equal(gate.getState(), GATE_STATES.GENERATING);
    assert.equal(gate.onMessageReceived(), true);
    assert.equal(gate.onGenerationEnded(), true);
    assert.equal(gate.getState(), GATE_STATES.AWAITING_MVU);
    gate.onChatChanged();
    assert.equal(gate.getState(), GATE_STATES.IDLE);
  } finally {
    gate.destroy();
  }
});

test('generation-gate STOPPED 抑制窗：落位后屏蔽迟到 GENERATION_ENDED 与尾包 token，新生成立即抢占，窗外恢复补锁', async () => {
  const { createGenerationGate, GATE_STATES } = await import('../packages/status-bar/core/generation-gate.js');

  let fakeNow = 50000;
  const transitions = [];
  const releases = [];
  const gate = createGenerationGate({
    initialGenerating: false,
    now: () => fakeNow,
    genSafetyMs: 800,
    mvuFallbackMs: 60,
    stoppedDelayMs: 35,
    stoppedSuppressMs: 1500,
    onStateChange: (next, prev, reason) => transitions.push({ next, prev, reason }),
    onRelease: (data, meta) => releases.push({ data, meta }),
  });

  try {
    assert.equal(gate.onGenerationStarted('normal', {}, false), true);
    gate.onGenerationStopped();
    assert.equal(gate.getState(), GATE_STATES.STOPPING);
    assert.equal(gate.onStreamToken(), false);
    assert.equal(gate.onGenerationEnded(), false);

    // 缓冲期满落位到 IDLE，suppressEndedUntil 保留至 51500
    fakeNow += 250;
    await tick(60);
    assert.equal(gate.getState(), GATE_STATES.IDLE);
    assert.equal(releases.at(-1)?.meta?.reason, 'stopped');

    // 抑制窗内收到迟到 GENERATION_ENDED 与尾包 STREAM_TOKEN_RECEIVED：零状态变更、零二次冻结
    const beforeTransitions = transitions.length;
    fakeNow += 300; // 50550 < 51500
    assert.equal(gate.onGenerationEnded(), false);
    assert.equal(gate.onStreamToken(), false);
    assert.equal(gate.getState(), GATE_STATES.IDLE);
    assert.equal(gate.isDeferred(), false);
    assert.equal(transitions.length, beforeTransitions);

    // 仍在抑制窗内，用户立即发起新一轮有效生成 -> 立即清零抑制窗并正常加锁
    assert.equal(gate.onGenerationStarted('normal', {}, false), true);
    assert.equal(gate.getState(), GATE_STATES.GENERATING);
    assert.equal(gate.onStreamToken(), true);
    assert.equal(gate.onMessageReceived(), true);
    assert.equal(gate.onGenerationEnded(), true);
    assert.equal(gate.getState(), GATE_STATES.AWAITING_MVU);

    // 再次 STOPPED 并越过抑制窗后，孤立 token 恢复安全补锁能力
    gate.onGenerationStopped();
    await tick(60);
    assert.equal(gate.getState(), GATE_STATES.IDLE);
    fakeNow += 1600; // 超过 stoppedSuppressMs(1500ms)
    assert.equal(gate.onStreamToken(), true);
    assert.equal(gate.getState(), GATE_STATES.GENERATING);
  } finally {
    gate.destroy();
  }
});

test('floor-injector 集成回归：STREAM_TOKEN_RECEIVED 零 scheduleSync 活体续期不提前迁楼、并发 quiet 隔离与 STOPPED 保留半截楼无二次闪跳', async () => {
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
      globalThis.Mvu = { events: { VARIABLE_UPDATE_STARTED: 'mvu_var_start', VARIABLE_UPDATE_ENDED: 'mvu_var_end' } };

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
        gateOptions: {
          genSafetyMs: 60,
          genRenewMs: 45,
          tokenFreshMs: 120,
          maxGenSafetyMs: 2000,
          mvuFallbackMs: 65,
          mvuSettleDebounceMs: 20,
          stoppedDelayMs: 35,
          stoppedSuppressMs: 1500,
        },
        onSync: (forcedData) => syncs.push({ forcedData, targetId: state.targetMessageId }),
      });

      try {
        injector.syncNow(null, true);
        injector.bindWatchers();
        const hostEl = injector.getMountHost();
        assert.equal(hostEl.parentNode, mes4.querySelector('.mes_block'));
        syncs.length = 0;

        // 1. 长流式输出超过 genSafetyMs(60ms) 2.5 倍 + 中途并发 quiet 请求：依靠 STREAM_TOKEN_RECEIVED 续期死锁旧 4 楼，零 onSync 抖动
        chatEl.appendChild(env.makeMes(5, true));
        env.emitTavern('generation_started', 'normal', {}, false);
        const mes6 = env.makeMes(6, false);
        chatEl.appendChild(mes6);
        env.emitTavern('generation_started', 'quiet', {}, false);

        for (let i = 0; i < 4; i += 1) {
          env.emitTavern('stream_token_received', `chunk-${i}`);
          await tick(40);
        }
        env.emitTavern('generation_ended'); // 并发 quiet 结束，不应提前迁楼
        await tick(45);
        assert.equal(state.isFloorDeferred, true);
        assert.equal(hostEl.parentNode, mes4.querySelector('.mes_block'));
        assert.equal(state.targetMessageId, 4);
        assert.equal(syncs.length, 0);

        // 主线真正收尾 -> 一次性迁入 6 楼
        const floor6Data = { 玩家: { 贝币: 88888 } };
        env.emitTavern('message_received', 6);
        env.emitTavern('mvu_var_end', { stat_data: floor6Data });
        env.emitTavern('generation_ended');
        await tick(50);
        assert.equal(state.isFloorDeferred, false);
        assert.equal(state.targetMessageId, 6);
        assert.equal(hostEl.parentNode, mes6.querySelector('.mes_block'));
        assert.equal(syncs.length, 1);
        assert.deepEqual(syncs[0].forcedData, floor6Data);

        // 2. 手动停止（保留半截有用 8 楼）-> 缓冲后落位 8 楼，随后抑制窗内迟到 GENERATION_ENDED 与尾包 token 不造成二次冻结或回退
        syncs.length = 0;
        chatEl.appendChild(env.makeMes(7, true));
        env.emitTavern('generation_started', 'normal', {}, false);
        const mes8Partial = env.makeMes(8, false);
        chatEl.appendChild(mes8Partial);
        env.emitTavern('stream_token_received', '半截正文...');
        env.emitTavern('generation_stopped');
        assert.equal(hostEl.parentNode, mes6.querySelector('.mes_block')); // 缓冲期内不抢跑

        await tick(65); // 缓冲期满，落位到保留下来的半截 8 楼
        assert.equal(state.isFloorDeferred, false);
        assert.equal(state.targetMessageId, 8);
        assert.equal(hostEl.parentNode, mes8Partial.querySelector('.mes_block'));
        assert.equal(syncs.length, 1);

        // 抑制窗内迟到事件与尾包 token：保持非冻结且不额外重绘
        env.emitTavern('generation_ended');
        env.emitTavern('stream_token_received', 'late-tail');
        await tick(45);
        assert.equal(state.isFloorDeferred, false);
        assert.equal(state.targetMessageId, 8);
        assert.equal(hostEl.parentNode, mes8Partial.querySelector('.mes_block'));
        assert.equal(syncs.length, 1);

        // 抑制窗内立即开启新一轮有效生成 10 楼 -> 立即重新加锁锚定 8 楼
        chatEl.appendChild(env.makeMes(9, true));
        env.emitTavern('generation_started', 'normal', {}, false);
        const mes10 = env.makeMes(10, false);
        chatEl.appendChild(mes10);
        injector.syncNow(null, true);
        assert.equal(state.isFloorDeferred, true);
        assert.equal(state.targetMessageId, 8);
        assert.equal(hostEl.parentNode, mes8Partial.querySelector('.mes_block'));
      } finally {
        disposables.dispose();
        setShadowRoot(null);
      }
    }
  );
});

test('generation-gate 深挖回归：P0-1 空闲静默流式不误锁、P1-2 TTL/STOPPED 无计数泄漏、P1-3 异常停流复检不卡 90s、P2-4 尾段钳制与 STOPPING 抢占', async () => {
  const { createGenerationGate, GATE_STATES } = await import('../packages/status-bar/core/generation-gate.js');

  // 1. [P0-1] IDLE 态 impersonate / quiet 流式吐字不误锁，AWAITING_MVU / VAR_UPDATING 尾包 token 零副作用
  let fakeNow = 100000;
  const releases1 = [];
  const gate1 = createGenerationGate({
    initialGenerating: false,
    now: () => fakeNow,
    genSafetyMs: 800,
    ignoredGenTtlMs: 200,
    mvuFallbackMs: 60,
    varSafetyMs: 300,
    mvuSettleDebounceMs: 20,
    stoppedDelayMs: 40,
    stoppedSuppressMs: 1500,
    onRelease: (data, meta) => releases1.push({ data, meta }),
  });
  try {
    assert.equal(gate1.onGenerationStarted('impersonate', {}, false), false);
    assert.equal(gate1.onStreamToken(), false);
    assert.equal(gate1.getState(), GATE_STATES.IDLE);
    assert.equal(gate1.isDeferred(), false);
    assert.equal(gate1.onGenerationEnded(), false);
    assert.equal(gate1.getState(), GATE_STATES.IDLE);

    assert.equal(gate1.onGenerationStarted('quiet', {}, false), false);
    assert.equal(gate1.onStreamToken(), false);
    assert.equal(gate1.getState(), GATE_STATES.IDLE);
    assert.equal(gate1.onGenerationEnded(), false);

    // AWAITING_MVU 与 VAR_UPDATING 期间迟到尾包 token 返回 false 且无副作用
    assert.equal(gate1.onGenerationStarted('normal', {}, false), true);
    assert.equal(gate1.onGenerationEnded(), true);
    assert.equal(gate1.getState(), GATE_STATES.AWAITING_MVU);
    assert.equal(gate1.onStreamToken(), false);
    assert.equal(gate1.onVariableUpdateStarted(), true);
    assert.equal(gate1.getState(), GATE_STATES.VAR_UPDATING);
    assert.equal(gate1.onStreamToken(), false);
    gate1.onVariableUpdateEnded({ stat_data: { ok: true } });
    await tick(45);
    assert.equal(gate1.getState(), GATE_STATES.IDLE);
    assert.equal(releases1.at(-1)?.meta?.reason, 'mvu_ended');

    // 2. [P1-2A] 异常静默请求缺失 GENERATION_ENDED -> 超过 ignoredGenTtlMs 后自动过期，不污染后续 continue/报错主线与 IDLE 补锁
    assert.equal(gate1.onGenerationStarted('quiet', {}, false), false);
    assert.equal(gate1.onStreamToken(), false); // TTL 内仍受保护
    fakeNow += 250; // 超过 ignoredGenTtlMs(200)
    assert.equal(gate1.onGenerationStarted('continue', {}, false), true);
    assert.equal(gate1.onGenerationEnded(), true); // 未发 MESSAGE_RECEIVED 也不被已过期的孤儿静默误吞
    assert.equal(gate1.getState(), GATE_STATES.AWAITING_MVU);
    gate1.onChatChanged();
    assert.equal(gate1.getState(), GATE_STATES.IDLE);

    // 过期后 IDLE 补锁能力也完全恢复
    assert.equal(gate1.onGenerationStarted('impersonate', {}, false), false);
    fakeNow += 250;
    assert.equal(gate1.onStreamToken(), true);
    assert.equal(gate1.getState(), GATE_STATES.GENERATING);
    gate1.onChatChanged();

    // 3. [P1-2B] IDLE 态停止在途 impersonate/quiet：扣减 1 条并设抑制窗，不误进 250ms STOPPING 也不触发 onRelease
    const relBeforeIdleStop = releases1.length;
    assert.equal(gate1.onGenerationStarted('impersonate', {}, false), false);
    gate1.onGenerationStopped();
    assert.equal(gate1.getState(), GATE_STATES.IDLE);
    assert.equal(gate1.isDeferred(), false);
    assert.equal(gate1.onGenerationEnded(), false);
    assert.equal(gate1.onStreamToken(), false);
    await tick(65);
    assert.equal(releases1.length, relBeforeIdleStop);
    fakeNow += 1600;
    assert.equal(gate1.onGenerationStarted('normal', {}, false), true);
    assert.equal(gate1.onGenerationEnded(), true); // 无残余计数泄漏
    assert.equal(gate1.getState(), GATE_STATES.AWAITING_MVU);
    gate1.onChatChanged();

    // 4. [P1-2C] STOPPING / suppressEndedUntil 窗内：先消费停后新起静默，再消费停前主线迟到结束与并发静默，零泄漏
    assert.equal(gate1.onGenerationStarted('normal', {}, false), true);
    assert.equal(gate1.onGenerationStarted('quiet', {}, false), false); // 停前并发 quiet
    gate1.onGenerationStopped();
    assert.equal(gate1.getState(), GATE_STATES.STOPPING);
    assert.equal(gate1.onGenerationStarted('quiet', {}, false), false); // 停后新起 quiet
    assert.equal(gate1.onGenerationEnded(), false); // 优先扣减停后新起 quiet
    assert.equal(gate1.onGenerationEnded(), false); // 首条停前结束视为已停主线迟到结束
    assert.equal(gate1.onGenerationEnded(), false); // 后续结束扣减停前并发 quiet
    await tick(65);
    assert.equal(gate1.getState(), GATE_STATES.IDLE);
    fakeNow += 1600;
    assert.equal(gate1.onGenerationStarted('normal', {}, false), true);
    assert.equal(gate1.onGenerationEnded(), true); // 零泄漏，正常进入 AWAITING_MVU
    assert.equal(gate1.getState(), GATE_STATES.AWAITING_MVU);
    gate1.onChatChanged();

    // 5. [P2-4] 250ms STOPPING 期内被新 GENERATION_STARTED 抢占：取消旧 stopped 定时器、清零抑制窗、新轮 GENERATION_ENDED 不被误杀
    const relBeforePreempt = releases1.length;
    assert.equal(gate1.onGenerationStarted('normal', {}, false), true);
    gate1.onGenerationStopped();
    assert.equal(gate1.getState(), GATE_STATES.STOPPING);
    assert.equal(gate1.onGenerationStarted('normal', {}, false), true);
    assert.equal(gate1.getState(), GATE_STATES.GENERATING);
    await tick(65); // 超过旧 stoppedDelayMs(40ms)，旧 stopped 定时器已取消，不得误释放
    assert.equal(gate1.getState(), GATE_STATES.GENERATING);
    assert.equal(releases1.length, relBeforePreempt);
    assert.equal(gate1.onGenerationEnded(), true); // 新轮结束不被旧 suppressEndedUntil 误杀
    assert.equal(gate1.getState(), GATE_STATES.AWAITING_MVU);
    await tick(85);
    assert.equal(gate1.getState(), GATE_STATES.IDLE);
    assert.equal(releases1.at(-1)?.meta?.reason, 'mvu_fallback');

    // STOPPING 期内 CHAT_CHANGED 同样取消 stopped 定时器并清零抑制窗
    const relBeforeChat = releases1.length;
    assert.equal(gate1.onGenerationStarted('normal', {}, false), true);
    gate1.onGenerationStopped();
    gate1.onChatChanged();
    assert.equal(gate1.getState(), GATE_STATES.IDLE);
    await tick(65);
    assert.equal(releases1.length, relBeforeChat);
    assert.equal(gate1.onStreamToken(), true); // suppressEndedUntil 已清零，新聊天可立即补锁
    assert.equal(gate1.getState(), GATE_STATES.GENERATING);
  } finally {
    gate1.destroy();
  }

  // 6. [P1-3] 主线流式异常失败（GENERATION_ENDED 早于 streamingProcessor 清空）：endRecheck 自动收口不卡 90s；真活跃时绝不误放
  const ctxErr = { isGenerating: true, is_send_press: true, streamingProcessor: { active: true, isFinished: false } };
  const releasesErr = [];
  const gateErr = createGenerationGate({
    hostWin: { SillyTavern: { getContext: () => ctxErr } },
    initialGenerating: false,
    genSafetyMs: 2000,
    endRecheckMs: 40,
    mvuFallbackMs: 40,
    onRelease: (data, meta) => releasesErr.push({ data, meta }),
  });
  try {
    assert.equal(gateErr.onGenerationStarted('normal', {}, false), true);
    assert.equal(gateErr.onStreamToken(), true);
    // 场景 A：真流式活跃期间误发 GENERATION_ENDED -> 复检见宿主仍活跃，保持 GENERATING 绝不误放
    assert.equal(gateErr.onGenerationEnded(), false);
    await tick(65);
    assert.equal(gateErr.getState(), GATE_STATES.GENERATING);
    assert.equal(releasesErr.length, 0);

    // 场景 B：流式异常失败，GENERATION_ENDED 同步触发后下一刻宿主停流（无 MESSAGE_RECEIVED）-> 40ms 复检收口并经兜底释放，绝不卡 2000ms
    assert.equal(gateErr.onGenerationEnded(), false);
    ctxErr.isGenerating = false;
    ctxErr.is_send_press = false;
    ctxErr.streamingProcessor = null;
    await tick(65);
    assert.equal(gateErr.getState(), GATE_STATES.AWAITING_MVU);
    await tick(65);
    assert.equal(gateErr.getState(), GATE_STATES.IDLE);
    assert.equal(releasesErr[0]?.meta?.reason, 'mvu_fallback');
  } finally {
    gateErr.destroy();
  }

  // 7. [P2-4] maxGenSafetyMs 尾段续期精准钳制（Math.min(genRenewMs, remaining) 不超硬上限）
  const releasesTail = [];
  const gateTail = createGenerationGate({
    hostWin: { SillyTavern: { getContext: () => ({ is_send_press: true }) } },
    initialGenerating: false,
    genSafetyMs: 40,
    genRenewMs: 400,
    maxGenSafetyMs: 95,
    onRelease: (data, meta) => releasesTail.push({ data, meta }),
  });
  try {
    const t0 = Date.now();
    gateTail.onGenerationStarted('normal', {}, false);
    await tick(60); // 过 40ms 后尾段仅剩 ~55ms，已钳制而非盲续 400ms
    assert.equal(gateTail.getState(), GATE_STATES.GENERATING);
    await tick(90); // 总计 ~150ms << 440ms，已触发硬上限释放
    assert.equal(gateTail.getState(), GATE_STATES.IDLE);
    assert.equal(releasesTail[0]?.meta?.reason, 'gen_timeout');
    assert.ok(Date.now() - t0 < 350, '尾段续期未按 remaining 钳制，超出硬上限过多');
  } finally {
    gateTail.destroy();
  }
});
