import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';

registerHooks({
  load(url, context, nextLoad) {
    if (url.endsWith('.css')) {
      const cssText = fs.readFileSync(fileURLToPath(url), 'utf8');
      return { format: 'module', shortCircuit: true, source: `export default ${JSON.stringify(cssText)};` };
    }
    return nextLoad(url, context);
  },
});

import { WUWA_EVENTS, dispatchHostEvent } from '../shared/contracts/events.js';
import { ALLOWED_GLOBAL_KEYS } from '../shared/contracts/registry.js';
import { SWITCHER_CONFIG, getFloatColors } from '../packages/worldbook-ctrl/data/config.js';
import { ensureWbStyles, removeWbStyles } from '../packages/worldbook-ctrl/data/styles.js';
import {
  SWITCHER_STATE,
  OTHER_ENTRIES_STATE,
  runtimeState,
  resetRuntimeTransientState,
} from '../packages/worldbook-ctrl/core/state.js';
import { computeSwitcherPanelBounds } from '../packages/worldbook-ctrl/ui/panel-position.js';
import { bootWorldbookCtrl } from '../packages/worldbook-ctrl/index.js';
import {
  createSwitcherPanel,
  closeSwitcherPanel,
  destroySwitcherPanel,
} from '../packages/worldbook-ctrl/ui/switcher-panel.js';
import {
  destroyFloatingWindow,
  refreshFloatingWindowContent,
  wbClampFloat,
} from '../packages/worldbook-ctrl/ui/float-monitor.js';
import { buildLampSvg } from '../packages/worldbook-ctrl/ui/icons.js';

const {
  openPlotTrail,
  destroyPlotTrail,
  isPlotTrailVisible,
} = await import('../packages/plot-logic/ui/plot-trail-shell.js');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const V2_ROOT = path.resolve(__dirname, '..');

function decodeEntities(str) {
  return String(str || '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

function matchesCompound(node, compound) {
  let s = String(compound || '').trim();
  if (!s || node?.nodeType !== 1) return false;
  const tagMatch = s.match(/^[a-zA-Z][\w-]*/);
  if (tagMatch) {
    if (node.tagName !== tagMatch[0].toUpperCase()) return false;
    s = s.slice(tagMatch[0].length);
  }
  while (s.length > 0) {
    if (s[0] === '#') {
      const m = s.match(/^#([\w-]+)/);
      if (!m || node.id !== m[1]) return false;
      s = s.slice(m[0].length);
    } else if (s[0] === '.') {
      const m = s.match(/^\.([\w-]+)/);
      if (!m || !node.classList.contains(m[1])) return false;
      s = s.slice(m[0].length);
    } else if (s[0] === '[') {
      const m = s.match(/^\[([^\]]+)\]/);
      if (!m) return false;
      const eq = m[1].indexOf('=');
      if (eq === -1) {
        if (node.getAttribute(m[1].trim()) === null) return false;
      } else {
        const k = m[1].slice(0, eq).trim();
        const v = m[1].slice(eq + 1).trim().replace(/^(['"])(.*)\1$/, '$2');
        if (node.getAttribute(k) !== v) return false;
      }
      s = s.slice(m[0].length);
    } else {
      return false;
    }
  }
  return true;
}

function matchesSelector(node, selector) {
  for (const rawPart of String(selector).split(',')) {
    const tokens = rawPart.trim().replace(/\s*>\s*/g, ' > ').split(/\s+/).filter(Boolean);
    if (!tokens.length || !matchesCompound(node, tokens[tokens.length - 1])) continue;
    let cur = node.parentNode;
    let idx = tokens.length - 2;
    let ok = true;
    while (idx >= 0 && ok) {
      if (tokens[idx] === '>') {
        idx--;
        ok = Boolean(cur && matchesCompound(cur, tokens[idx]));
      } else {
        while (cur && !matchesCompound(cur, tokens[idx])) cur = cur.parentNode;
        ok = Boolean(cur);
      }
      cur = cur?.parentNode;
      idx--;
    }
    if (ok && idx < 0) return true;
  }
  return false;
}

function parseStyleString(styleObj, cssText) {
  for (const part of String(cssText || '').split(';')) {
    const idx = part.indexOf(':');
    if (idx === -1) continue;
    const rawKey = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!rawKey) continue;
    if (rawKey.startsWith('--')) {
      styleObj[rawKey] = val;
    } else {
      const camel = rawKey.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      styleObj[camel] = val;
    }
  }
}

function createMiniDom({ reducedMotion = false } = {}) {
  const docListeners = new Map();
  const winListeners = new Map();
  let rafSeq = 0;
  const rafQueue = new Map();

  function makeEvent(type, init = {}) {
    let defaultPrevented = false;
    let stopped = false;
    return {
      type,
      detail: init.detail,
      key: init.key,
      repeat: Boolean(init.repeat),
      isComposing: Boolean(init.isComposing),
      cancelable: Boolean(init.cancelable),
      bubbles: init.bubbles !== undefined ? Boolean(init.bubbles) : true,
      button: init.button ?? 0,
      pointerId: init.pointerId ?? 1,
      clientX: init.clientX ?? 0,
      clientY: init.clientY ?? 0,
      target: null,
      currentTarget: null,
      get defaultPrevented() { return defaultPrevented; },
      preventDefault() { defaultPrevented = true; },
      stopPropagation() { stopped = true; },
      get _stopped() { return stopped; },
    };
  }

  function createEl(tagName, isShadow = false) {
    const attrs = new Map();
    const listeners = new Map();
    const style = {};
    Object.defineProperty(style, 'cssText', {
      get() { return ''; },
      set(val) { parseStyleString(style, val); },
      enumerable: false,
    });
    style.setProperty = (k, v) => { style[k] = String(v); };
    style.removeProperty = (k) => { delete style[k]; };

    const classSet = new Set();
    const el = {
      nodeType: isShadow ? 11 : 1,
      tagName: isShadow ? '#SHADOW' : String(tagName || 'DIV').toUpperCase(),
      ownerDocument: null,
      parentNode: null,
      childNodes: [],
      style,
      hidden: false,
      disabled: false,
      open: false,
      value: '',
      scrollLeft: 0,
      scrollTop: 0,
      offsetWidth: 160,
      offsetHeight: 120,
      clientWidth: 1440,
      clientHeight: 900,
      scrollWidth: 1440,
      scrollHeight: 900,
      _text: '',
      shadowRoot: null,
      get children() { return el.childNodes.filter((c) => c.nodeType === 1); },
      get isConnected() {
        let cur = el;
        while (cur) {
          if (cur === doc.documentElement || cur === doc.body || cur === doc.head || cur === doc) return true;
          cur = cur.parentNode || cur.host;
        }
        return false;
      },
      get id() { return attrs.get('id') || ''; },
      set id(v) { attrs.set('id', String(v)); },
      get className() { return [...classSet].join(' '); },
      set className(v) {
        classSet.clear();
        for (const c of String(v || '').split(/\s+/).filter(Boolean)) classSet.add(c);
        attrs.set('class', el.className);
      },
      classList: {
        add(...cs) { cs.forEach((c) => c && classSet.add(c)); attrs.set('class', [...classSet].join(' ')); },
        remove(...cs) { cs.forEach((c) => classSet.delete(c)); attrs.set('class', [...classSet].join(' ')); },
        contains(c) { return classSet.has(c); },
        toggle(c, force) {
          const on = force === undefined ? !classSet.has(c) : Boolean(force);
          if (on) classSet.add(c); else classSet.delete(c);
          attrs.set('class', [...classSet].join(' '));
          return on;
        },
      },
      dataset: new Proxy({}, {
        get(_, prop) {
          const attr = 'data-' + String(prop).replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
          return attrs.has(attr) ? attrs.get(attr) : undefined;
        },
        set(_, prop, val) {
          const attr = 'data-' + String(prop).replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
          attrs.set(attr, String(val));
          return true;
        },
        deleteProperty(_, prop) {
          const attr = 'data-' + String(prop).replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
          attrs.delete(attr);
          return true;
        },
      }),
      getAttribute(k) {
        if (k === 'class') return el.className || null;
        return attrs.has(k) ? attrs.get(k) : null;
      },
      setAttribute(k, v) {
        if (k === 'class') { el.className = v; return; }
        if (k === 'style') { parseStyleString(style, v); attrs.set(k, String(v)); return; }
        if (k === 'value') { el.value = String(v); }
        if (k === 'disabled') { el.disabled = true; }
        attrs.set(k, String(v));
      },
      removeAttribute(k) {
        if (k === 'class') classSet.clear();
        if (k === 'disabled') el.disabled = false;
        attrs.delete(k);
      },
      hasAttribute(k) { return attrs.has(k); },
      appendChild(child) {
        if (!child) return child;
        if (child.parentNode) child.parentNode.removeChild(child);
        child.parentNode = el;
        el.childNodes.push(child);
        return child;
      },
      append(...nodes) {
        for (const n of nodes) {
          if (typeof n === 'string') {
            el.childNodes.push({ nodeType: 3, textContent: n, parentNode: el });
          } else if (n) {
            el.appendChild(n);
          }
        }
      },
      prepend(...nodes) {
        const list = [];
        for (const n of nodes) {
          if (typeof n === 'string') list.push({ nodeType: 3, textContent: n, parentNode: el });
          else if (n) {
            if (n.parentNode) n.parentNode.removeChild(n);
            n.parentNode = el;
            list.push(n);
          }
        }
        el.childNodes.unshift(...list);
      },
      replaceChildren(...nodes) {
        el.childNodes.forEach((c) => { c.parentNode = null; });
        el.childNodes = [];
        el.append(...nodes);
      },
      removeChild(child) {
        const idx = el.childNodes.indexOf(child);
        if (idx >= 0) {
          el.childNodes.splice(idx, 1);
          child.parentNode = null;
        }
        return child;
      },
      remove() {
        if (el.parentNode) el.parentNode.removeChild(el);
      },
      get textContent() {
        if (el.childNodes.length === 0) return el._text;
        return el.childNodes.map((c) => (c.nodeType === 3 ? c.textContent : c.textContent)).join('');
      },
      set textContent(v) {
        el.childNodes = [];
        el._text = String(v ?? '');
      },
      get innerHTML() { return el.textContent; },
      set innerHTML(html) {
        el.childNodes = [];
        el._text = '';
        for (const node of parseHtmlFragment(String(html || ''))) {
          el.appendChild(node);
        }
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          for (const c of n.childNodes || []) {
            if (c.nodeType === 1) {
              if (matchesSelector(c, sel)) out.push(c);
              walk(c);
            }
          }
        };
        walk(el);
        return out;
      },
      querySelector(sel) {
        return el.querySelectorAll(sel)[0] || null;
      },
      matches(sel) { return matchesSelector(el, sel); },
      contains(other) {
        let cur = other;
        while (cur) {
          if (cur === el) return true;
          cur = cur.parentNode;
        }
        return false;
      },
      scrollTo(opts) {
        if (opts && typeof opts === 'object') {
          if (typeof opts.left === 'number') el.scrollLeft = opts.left;
          if (typeof opts.top === 'number') el.scrollTop = opts.top;
        }
      },
      closest(sel) {
        let cur = el;
        while (cur && cur.nodeType === 1) {
          if (matchesSelector(cur, sel)) return cur;
          cur = cur.parentNode;
        }
        return null;
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type).add(fn);
      },
      removeEventListener(type, fn) {
        listeners.get(type)?.delete(fn);
      },
      dispatchEvent(ev) {
        if (!ev.target) ev.target = el;
        let cur = el;
        while (cur) {
          const map = cur === doc ? docListeners : cur._listeners;
          const set = map?.get(ev.type);
          if (set) {
            ev.currentTarget = cur;
            for (const fn of [...set]) fn.call(cur, ev);
          }
          if (ev._stopped || !ev.bubbles) break;
          cur = cur.parentNode || (cur === doc.documentElement ? doc : null);
        }
        return !ev.defaultPrevented;
      },
      _listeners: listeners,
      getBoundingClientRect() {
        const left = parseFloat(style.left) || 0;
        const top = parseFloat(style.top) || 0;
        return { left, top, width: el.offsetWidth, height: el.offsetHeight, right: left + el.offsetWidth, bottom: top + el.offsetHeight };
      },
      getClientRects() {
        return style.display === 'none' || el.hidden ? [] : [{ width: el.offsetWidth, height: el.offsetHeight }];
      },
      focus() { doc.activeElement = el; },
      showModal() { el.open = true; },
      close() { el.open = false; },
      attachShadow() {
        const sr = createEl('#SHADOW', true);
        sr.host = el;
        el.shadowRoot = sr;
        return sr;
      },
    };
    el.ownerDocument = doc;
    return el;
  }

  function parseHtmlFragment(html) {
    const voidTags = new Set(['input', 'br', 'hr', 'img', 'line', 'circle', 'polyline', 'polygon', 'path', 'rect']);
    const rootNodes = [];
    const stack = [];
    const tokenRe = /<(\/?)([a-zA-Z][\w-]*)([^>]*?)(\/?)>|([^<]+)/g;
    let m;
    while ((m = tokenRe.exec(html)) !== null) {
      if (m[5] !== undefined) {
        const text = decodeEntities(m[5]);
        if (text) {
          const txtNode = { nodeType: 3, textContent: text, parentNode: null };
          if (stack.length) stack[stack.length - 1].appendChild(txtNode);
          else rootNodes.push(txtNode);
        }
        continue;
      }
      const isClose = m[1] === '/';
      const tag = m[2].toLowerCase();
      const attrStr = m[3] || '';
      const selfClose = m[4] === '/' || voidTags.has(tag);
      if (isClose) {
        for (let i = stack.length - 1; i >= 0; i--) {
          if (stack[i].tagName.toLowerCase() === tag) {
            stack.length = i;
            break;
          }
        }
        continue;
      }
      const node = createEl(tag);
      const attrRe = /([\w:-]+)(?:\s*=\s*(?:'([^']*)'|"([^"]*)"|([^\s>]+)))?/g;
      let am;
      while ((am = attrRe.exec(attrStr)) !== null) {
        const k = am[1];
        const v = am[2] ?? am[3] ?? am[4] ?? '';
        node.setAttribute(k, decodeEntities(v));
      }
      if (stack.length) stack[stack.length - 1].appendChild(node);
      else rootNodes.push(node);
      if (!selfClose) stack.push(node);
    }
    return rootNodes;
  }

  const doc = {
    nodeType: 9,
    readyState: 'complete',
    hidden: false,
    activeElement: null,
    defaultView: null,
    documentElement: null,
    head: null,
    body: null,
    createElement(tag) { return createEl(tag); },
    createElementNS(_ns, tag) { return createEl(tag); },
    createTextNode(txt) { return { nodeType: 3, textContent: String(txt ?? ''), parentNode: null }; },
    createDocumentFragment() { return createEl('#FRAG', true); },
    getElementById(id) { return doc.documentElement.querySelector(`#${id}`); },
    querySelector(sel) { return doc.documentElement.querySelector(sel); },
    querySelectorAll(sel) { return doc.documentElement.querySelectorAll(sel); },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { docListeners.get(type)?.delete(fn); },
    dispatchEvent(ev) {
      if (!ev.target) ev.target = doc;
      const set = docListeners.get(ev.type);
      if (set) {
        ev.currentTarget = doc;
        for (const fn of [...set]) fn.call(doc, ev);
      }
      return !ev.defaultPrevented;
    },
  };
  doc.documentElement = createEl('html');
  doc.documentElement.ownerDocument = doc;
  doc.head = createEl('head');
  doc.body = createEl('body');
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const storageMap = new Map();
  const win = {
    document: doc,
    innerWidth: 1440,
    innerHeight: 900,
    visualViewport: {
      width: 1440,
      height: 900,
      addEventListener() {},
      removeEventListener() {},
    },
    CustomEvent: class MiniCustomEvent {
      constructor(type, init = {}) {
        return makeEvent(type, init);
      }
    },
    Event: class MiniEvent {
      constructor(type, init = {}) {
        return makeEvent(type, init);
      }
    },
    KeyboardEvent: class MiniKeyboardEvent {
      constructor(type, init = {}) {
        return makeEvent(type, init);
      }
    },
    matchMedia(q) {
      return { matches: reducedMotion && String(q).includes('prefers-reduced-motion') };
    },
    getComputedStyle(el) {
      const zMap = { 'wb-switcher-panel': '10006', 'wb-switcher-backdrop': '10005', 'wb-float-monitor': '10002', 'fx-main-panel': '9990' };
      return {
        display: el?.style?.display || 'block',
        visibility: el?.style?.visibility || 'visible',
        zIndex: el?.style?.zIndex || zMap[el?.id] || '0',
      };
    },
    requestAnimationFrame(cb) {
      const id = ++rafSeq;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) { rafQueue.delete(id); },
    flushRaf() {
      const batch = [...rafQueue.entries()];
      rafQueue.clear();
      for (const [, cb] of batch) cb(Date.now());
    },
    localStorage: {
      getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
      setItem: (k, v) => storageMap.set(k, String(v)),
      removeItem: (k) => storageMap.delete(k),
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { winListeners.get(type)?.delete(fn); },
    dispatchEvent(ev) {
      const set = winListeners.get(ev.type);
      if (set) {
        for (const fn of [...set]) fn.call(win, ev);
      }
      return !ev.defaultPrevented;
    },
    parent: null,
  };
  win.parent = win;
  doc.defaultView = win;

  function wrapJQ(nodes) {
    const arr = Array.isArray(nodes) ? nodes.filter(Boolean) : nodes ? [nodes] : [];
    const api = {
      length: arr.length,
      html(str) {
        if (str === undefined) return arr[0]?.innerHTML || '';
        arr.forEach((n) => { n.innerHTML = String(str); });
        return api;
      },
      append(str) {
        arr.forEach((n) => {
          if (typeof str === 'string') {
            for (const c of parseHtmlFragment(str)) n.appendChild(c);
          } else if (str) {
            n.appendChild(str);
          }
        });
        return api;
      },
      remove() { arr.forEach((n) => n.remove()); return api; },
      text(str) {
        if (str === undefined) return arr[0]?.textContent || '';
        arr.forEach((n) => { n.textContent = String(str); });
        return api;
      },
      val(v) {
        if (v === undefined) return arr[0]?.value ?? '';
        arr.forEach((n) => { n.value = String(v); });
        return api;
      },
      trigger(type) {
        arr.forEach((n) => n.dispatchEvent(makeEvent(type, { bubbles: true })));
        return api;
      },
      focus() { arr[0]?.focus?.(); return api; },
      show() { arr.forEach((n) => { if (n.style.display === 'none') n.style.display = ''; }); return api; },
      hide() { arr.forEach((n) => { n.style.display = 'none'; }); return api; },
      toggle(show) {
        arr.forEach((n) => {
          const vis = show === undefined ? n.style.display === 'none' : Boolean(show);
          n.style.display = vis ? '' : 'none';
        });
        return api;
      },
      is(sel) {
        if (sel === ':visible') return arr.some((n) => n.isConnected && n.style.display !== 'none');
        return arr.some((n) => n.matches?.(sel));
      },
      toggleClass(cls, force) { arr.forEach((n) => n.classList.toggle(cls, force)); return api; },
      addClass(cls) { arr.forEach((n) => n.classList.add(cls)); return api; },
      removeClass(cls) { arr.forEach((n) => n.classList.remove(cls)); return api; },
      attr(k, v) {
        if (v === undefined) return arr[0]?.getAttribute(k) ?? undefined;
        arr.forEach((n) => n.setAttribute(k, v));
        return api;
      },
      prop(k, v) {
        if (v === undefined) return arr[0]?.[k];
        arr.forEach((n) => { n[k] = v; });
        return api;
      },
      data(k) { return arr[0]?.getAttribute(`data-${k}`); },
      css(k, v) {
        if (typeof k === 'object') {
          arr.forEach((n) => Object.assign(n.style, k));
          return api;
        }
        if (v === undefined) return arr[0]?.style?.[k];
        arr.forEach((n) => { n.style[k] = String(v); });
        return api;
      },
      find(sel) { return wrapJQ(arr.flatMap((n) => n.querySelectorAll(sel))); },
      closest(sel) { return wrapJQ(arr.map((n) => n.closest?.(sel)).filter(Boolean)); },
      parent() { return wrapJQ(arr.map((n) => n.parentNode).filter(Boolean)); },
      siblings(sel) {
        const res = [];
        for (const n of arr) {
          for (const sib of n.parentNode?.children || []) {
            if (sib !== n && (!sel || sib.matches(sel))) res.push(sib);
          }
        }
        return wrapJQ(res);
      },
      each(fn) { arr.forEach((n, i) => fn.call(n, i, n)); return api; },
      filter(fn) { return wrapJQ(arr.filter((n, i) => fn.call(n, i, n))); },
      outerWidth() { return arr[0]?.offsetWidth || 160; },
      outerHeight() { return arr[0]?.offsetHeight || 120; },
    };
    arr.forEach((n, i) => { api[i] = n; });
    return api;
  }

  function $(sel) {
    if (typeof sel === 'function') { sel(); return; }
    if (typeof sel === 'string') {
      if (sel === 'body') return wrapJQ([doc.body]);
      return wrapJQ(doc.querySelectorAll(sel));
    }
    return wrapJQ(sel);
  }
  win.$ = $;
  win.jQuery = $;

  return { win, doc, $, makeEvent };
}

const GLOBAL_KEYS = [
  'window', 'document', '$', 'jQuery', 'Event', 'CustomEvent', 'KeyboardEvent',
  'localStorage', 'confirm', 'prompt', 'alert', 'toastr', 'TavernHelper',
  'getCharWorldbookNames', 'getWorldbook', 'updateWorldbookWith', 'getVariables',
  'updateVariablesWith', 'insertOrAssignVariables', 'deleteVariable', 'getChatMessages',
  'getLastMessageId', 'getWorldInfoPrompt', 'getContext', 'replaceScriptButtons',
  'getButtonEvent', 'tavern_events', 'eventOn', 'eventRemoveListener', 'SillyTavern',
];

let savedGlobals = {};

function installTestHost({ reducedMotion = false } = {}) {
  savedGlobals = {};
  for (const k of GLOBAL_KEYS) savedGlobals[k] = globalThis[k];

  const dom = createMiniDom({ reducedMotion });
  const toasts = [];
  const alerts = [];
  let confirmAnswer = true;
  let promptAnswer = '4';
  const gVars = { wuwa_max_pro_count: 3, wuwa_manual_pro_chars: [], wuwa_temp_lite_chars: [] };
  const cVars = {};
  const wbEntries = [
    { uid: 1, name: '♀️今汐[Pro]', enabled: true, content: '今汐是处女，令尹。', strategy: { type: 'selective', keys: ['今汐'] } },
    { uid: 2, name: '♀️今汐[Lite]', enabled: false, content: '今汐是处女，简版。', strategy: { type: 'selective', keys: ['今汐'] } },
    { uid: 3, name: '♀️长离[Pro]', enabled: false, content: '长离是处女，参事。', strategy: { type: 'selective', keys: ['长离'] } },
    { uid: 4, name: '♀️长离[Lite]', enabled: true, content: '长离是处女，简版。', strategy: { type: 'selective', keys: ['长离'] } },
    { uid: 5, name: '♀️椿[Pro]', enabled: true, content: '椿。', strategy: { type: 'selective', keys: ['椿'] } },
    { uid: 6, name: '♀️椿[Lite]', enabled: false, content: '椿简版。', strategy: { type: 'selective', keys: ['椿'] } },
    { uid: 7, name: '♀️守岸人[Pro]', enabled: true, content: '守岸人。', strategy: { type: 'selective', keys: ['守岸人'] } },
    { uid: 8, name: '♀️守岸人[Lite]', enabled: false, content: '守岸人简版。', strategy: { type: 'selective', keys: ['守岸人'] } },
    { uid: 9, name: '♀️珂莱塔[Pro]', enabled: true, content: '珂莱塔。', strategy: { type: 'selective', keys: ['珂莱塔'] } },
    { uid: 10, name: '♀️珂莱塔[Lite]', enabled: false, content: '珂莱塔简版。', strategy: { type: 'selective', keys: ['珂莱塔'] } },
    { uid: 11, name: '♀️弗洛洛[Pro]', enabled: true, content: '弗洛洛。', strategy: { type: 'selective', keys: ['弗洛洛'] } },
    { uid: 12, name: '♀️弗洛洛[Lite]', enabled: false, content: '弗洛洛简版。', strategy: { type: 'selective', keys: ['弗洛洛'] } },
    { uid: 20, name: '✍️v1.0 P1：瑝珑序幕', enabled: true, content: '主线内容', strategy: { type: 'selective', keys: ['v1.0'] } },
    { uid: 21, name: '🎬️v1.0 瑝珑梗概', enabled: true, content: '梗概内容', strategy: { type: 'selective', keys: ['v1.0'] } },
    { uid: 30, name: '🗺️🐉今州城', enabled: true, content: '今州城设定', strategy: { type: 'selective', keys: ['今州'] } },
    { uid: 31, name: '📚🌍声骸机制', enabled: false, content: '声骸机制设定', strategy: { type: 'selective', keys: ['声骸'] } },
  ];

  const wbUpdates = [];
  const tavernBus = new Map();
  const bookName = 'WuWa_Test_Book';

  globalThis.window = dom.win;
  globalThis.document = dom.doc;
  globalThis.$ = dom.$;
  globalThis.jQuery = dom.$;
  globalThis.Event = dom.win.Event;
  globalThis.CustomEvent = dom.win.CustomEvent;
  globalThis.KeyboardEvent = dom.win.KeyboardEvent;
  globalThis.localStorage = dom.win.localStorage;
  globalThis.confirm = () => confirmAnswer;
  globalThis.prompt = () => promptAnswer;
  globalThis.alert = (m) => alerts.push(String(m));
  globalThis.toastr = {
    info: (m) => toasts.push(['info', m]),
    success: (m) => toasts.push(['success', m]),
    warning: (m) => toasts.push(['warning', m]),
    error: (m) => toasts.push(['error', m]),
  };
  globalThis.getCharWorldbookNames = () => ({ primary: bookName, additional: [] });
  globalThis.getWorldbook = async () => wbEntries.map((e) => ({ ...e, strategy: { ...e.strategy } }));
  globalThis.updateWorldbookWith = async (_bn, updater) => {
    const next = updater(wbEntries.map((e) => ({ ...e, strategy: { ...e.strategy } })));
    wbEntries.length = 0;
    wbEntries.push(...next);
    wbUpdates.push(next.length);
  };
  globalThis.getVariables = async (opts) => (opts?.type === 'global' ? { ...gVars } : { ...cVars });
  globalThis.updateVariablesWith = async (fn, opts) => {
    const target = opts?.type === 'global' ? gVars : cVars;
    const res = fn({ ...target });
    Object.keys(target).forEach((k) => delete target[k]);
    Object.assign(target, res);
  };
  globalThis.insertOrAssignVariables = async (patch, opts) => {
    Object.assign(opts?.type === 'global' ? gVars : cVars, patch);
  };
  globalThis.deleteVariable = async (k, opts) => {
    delete (opts?.type === 'global' ? gVars : cVars)[k];
  };
  globalThis.getChatMessages = () => [{ message_id: 2, mes: '今州城主线剧情推进中' }];
  globalThis.getLastMessageId = () => 2;
  globalThis.getWorldInfoPrompt = async () => ({ activated: [{ uid: 30, world: bookName, token_count: 120 }] });
  globalThis.getContext = () => ({ chatId: 'chat-test-1', chat: [{ mes: '今州城' }] });
  globalThis.SillyTavern = { getContext: globalThis.getContext };
  globalThis.replaceScriptButtons = () => {};
  globalThis.getButtonEvent = (name) => `btn:${name}`;
  globalThis.tavern_events = { CHAT_CHANGED: 'CHAT_CHANGED' };
  globalThis.eventOn = (name, fn) => {
    if (!tavernBus.has(name)) tavernBus.set(name, new Set());
    tavernBus.get(name).add(fn);
  };
  globalThis.eventRemoveListener = (name, fn) => tavernBus.get(name)?.delete(fn);
  globalThis.TavernHelper = {
    getCharWorldbookNames: globalThis.getCharWorldbookNames,
    getWorldbook: globalThis.getWorldbook,
    updateWorldbookWith: globalThis.updateWorldbookWith,
    getVariables: globalThis.getVariables,
    updateVariablesWith: globalThis.updateVariablesWith,
    insertOrAssignVariables: globalThis.insertOrAssignVariables,
    deleteVariable: globalThis.deleteVariable,
    getChatMessages: globalThis.getChatMessages,
    getLastMessageId: globalThis.getLastMessageId,
    getWorldInfoPrompt: globalThis.getWorldInfoPrompt,
  };

  // Mark tutorial seen so setTimeout(500) won't pop alert during tests
  dom.win.localStorage.setItem('wuwa_wb_v4_0_tutorial_seen', '1');

  Object.assign(SWITCHER_STATE, {
    autoMode: true,
    floatVisible: true,
    floatPos: { top: '80px', left: '20px' },
    simpTradMode: 'simp',
    floatSizeMode: 'large',
    uiDarkMode: true,
    minimalMode: false,
  });
  runtimeState.currentView = 'chars';
  runtimeState.floatProExpanded = false;
  runtimeState.floatCollapsed = false;

  return {
    dom, toasts, alerts, wbEntries, wbUpdates, gVars,
    setConfirm: (v) => { confirmAnswer = v; },
    setPrompt: (v) => { promptAnswer = v; },
    click(el) {
      assert.ok(el, 'expected clickable element');
      el.dispatchEvent(dom.makeEvent('click', { bubbles: true, cancelable: true }));
    },
  };
}

function restoreTestHost() {
  destroySwitcherPanel({ suppressReturn: true });
  destroyFloatingWindow();
  destroyPlotTrail({ suppressReturn: true });
  removeWbStyles();
  resetRuntimeTransientState();
  for (const k of GLOBAL_KEYS) {
    if (savedGlobals[k] === undefined) delete globalThis[k];
    else globalThis[k] = savedGlobals[k];
  }
}

beforeEach(() => {});
afterEach(() => {
  restoreTestHost();
});

test('Iron rules: all edited files <= 390L, zero inline events, canonical WUWA_EVENTS & iOS Liquid Glass CSS', () => {
  const editedFiles = [
    'shared/contracts/events.js',
    'packages/worldbook-ctrl/index.js',
    'packages/worldbook-ctrl/core/state.js',
    'packages/worldbook-ctrl/core/other-classifier.js',
    'packages/worldbook-ctrl/data/config.js',
    'packages/worldbook-ctrl/data/styles.js',
    'packages/worldbook-ctrl/data/styles-components.js',
    'packages/worldbook-ctrl/ui/icons.js',
    'packages/worldbook-ctrl/ui/panel-markup.js',
    'packages/worldbook-ctrl/ui/float-monitor.js',
    'packages/worldbook-ctrl/ui/switcher-panel.js',
    'packages/worldbook-ctrl/ui/panel-tab-chars.js',
    'packages/worldbook-ctrl/ui/panel-tab-stories.js',
    'packages/worldbook-ctrl/ui/other-entries-tab.js',
    'packages/worldbook-ctrl/ui/other-entries-events.js',
    'packages/plot-logic/ui/plot-trail-shell.js',
    'packages/plot-logic/ui/trail-delegates.js',
  ];

  for (const rel of editedFiles) {
    const src = fs.readFileSync(path.join(V2_ROOT, rel), 'utf8');
    const lines = src.split(/\r?\n/).length;
    assert.ok(lines <= 390, `${rel} has ${lines}L, expected <= 390L`);
    assert.equal(/\bon(?:click|change|input|keydown|mousedown)\s*=/i.test(src), false, `inline event in ${rel}`);
  }

  assert.equal(WUWA_EVENTS.WORLDBOOK_OPEN, 'wuwa:worldbook-open');
  assert.equal(WUWA_EVENTS.TERMINAL_RETURN, 'wuwa:terminal-return');
  assert.equal(WUWA_EVENTS.PLOT_OPEN, 'wuwa:plot-open');
  assert.equal(SWITCHER_CONFIG.buttonName, '📚 世界书控制');

  const darkFloat = getFloatColors(true);
  const lightFloat = getFloatColors(false);
  assert.ok(!darkFloat.border.includes('56,189,248'), 'dark float border must not use legacy cyan outline');
  assert.ok(!lightFloat.border.includes('56,189,248'), 'light float border must not use legacy cyan outline');

  const { dom } = installTestHost();
  ensureWbStyles();
  const css = dom.doc.getElementById('wuwa-wb-styles')?.textContent || '';
  assert.ok(css.includes('[data-theme="dark"]'));
  assert.ok(css.includes('[data-theme="light"]'));
  assert.ok(css.includes('blur(28px) saturate(180%)'));
  assert.ok(css.includes('width:44px;height:26px'));
  assert.ok(css.includes('.wb-sheet-grabber'));
  assert.ok(css.includes('z-index:10002'), 'float monitor must sit below backdrop (10005) and panel (10006)');
  assert.ok(css.includes('z-index:10005'));
  assert.ok(css.includes('z-index:10006'));
  assert.ok(css.includes('.wb-float-hidden-under-sheet'));
  assert.ok(css.includes('transform:rotate(-90deg)'));
  assert.ok(css.includes('transform:rotate(0deg)'));
  // Zero teal collision on autoBlue/green & crisp luminous lamp tokens in Dark + Light themes
  assert.equal(/2dd4bf|5eead4|0f766e/i.test(css), false, 'CSS must not contain legacy teal collision colors');
  assert.equal(css.includes('.wb-float-item::before'), false, 'float monitor must use SVG lamps instead of 4px pseudo-dots');
  assert.ok(css.includes('--wb-lamp-blue-core:#0a84ff'));
  assert.ok(css.includes('--wb-lamp-auto-core:#3b82f6'));
  assert.ok(css.includes('--wb-lamp-temp-core:#6366f1'));
  assert.ok(css.includes('--wb-lamp-green-core:#30d158'));
  assert.ok(css.includes('--wb-lamp-blue-core:#2563eb'));
  assert.ok(css.includes('--wb-lamp-auto-core:#1d4ed8'));
  assert.ok(css.includes('--wb-lamp-temp-core:#4338ca'));
  assert.ok(css.includes('--wb-lamp-green-core:#16a34a'));
  assert.ok(css.includes('#wb-toggle-auto.is-on{background:var(--wb-tint-green-bg)'));
});

test('Worldbook Control 100% Parity: all 37 data-action handlers, 2 search inputs, dark/light sync, pointer drag', async () => {
  const host = installTestHost({ reducedMotion: true });
  const { dom, click, alerts } = host;

  // Boot runtime cleanly so uiHooks & listeners are registered
  await bootWorldbookCtrl();
  const floatEl = dom.doc.getElementById('wb-float-monitor');
  assert.ok(floatEl, 'floating monitor should mount');
  assert.equal(floatEl.getAttribute('data-theme'), 'dark');

  // Verify pointer drag + wbClampFloat on floating monitor header
  const floatHeader = dom.doc.getElementById('wb-float-header');
  assert.ok(floatHeader.querySelector('#wb-float-expand-toggle[data-action="float-expand"]'), 'float-expand button must always exist in header');
  floatHeader.dispatchEvent(dom.makeEvent('pointerdown', { clientX: 20, clientY: 80, pointerId: 7, bubbles: true }));
  dom.doc.dispatchEvent(dom.makeEvent('pointermove', { clientX: 120, clientY: 160, pointerId: 7 }));
  dom.doc.dispatchEvent(dom.makeEvent('pointerup', { clientX: 120, clientY: 160, pointerId: 7 }));
  assert.equal(floatEl.style.left, '120px');
  assert.equal(floatEl.style.top, '160px');
  wbClampFloat();

  // Open switcher panel and wait for initial scan/render
  createSwitcherPanel();
  await new Promise((r) => setTimeout(r, 20));
  const panelEl = dom.doc.getElementById('wb-switcher-panel');
  assert.ok(panelEl, 'switcher panel should mount');
  assert.equal(panelEl.getAttribute('data-theme'), 'dark');
  assert.equal(floatEl.classList.contains('wb-float-hidden-under-sheet'), true, 'float monitor should hide under mobile sheet');
  const simpBtn = dom.doc.getElementById('wb-simp-trad-toggle');
  assert.equal(simpBtn?.textContent, '🌙赛博：简');
  assert.equal(simpBtn?.getAttribute('title'), '切换 赛博朋克(简体) / 電馭叛客(繁體)');

  // Wait for pointer drag cooldown (60ms) before clicking float monitor buttons
  await new Promise((r) => setTimeout(r, 80));

  const exercised = new Set();
  const triggerAction = (root, actionName) => {
    const el = root.querySelector(`[data-action="${actionName}"]`);
    assert.ok(el, `missing [data-action="${actionName}"] in DOM`);
    click(el);
    exercised.add(actionName);
    return el;
  };

  // --- 1) Float monitor: 4 actions (header collapse + Pro-list expand both wired to float-expand) ---
  await new Promise((r) => setTimeout(r, 20));
  const headerExpandBtn = triggerAction(dom.doc.getElementById('wb-float-monitor'), 'float-expand');
  assert.equal(headerExpandBtn.id, 'wb-float-expand-toggle');
  assert.equal(runtimeState.floatCollapsed, true);
  assert.equal(dom.doc.getElementById('wb-float-monitor').classList.contains('is-collapsed'), true);
  assert.equal(headerExpandBtn.getAttribute('aria-expanded'), 'false');
  click(headerExpandBtn); // expand back
  assert.equal(runtimeState.floatCollapsed, false);
  assert.equal(headerExpandBtn.getAttribute('aria-expanded'), 'true');
  const proListExpandBtn = dom.doc.getElementById('wb-float-monitor').querySelector('.wb-float-toggle-expand[data-action="float-expand"]');
  assert.ok(proListExpandBtn, 'Pro list toggle-expand should render when >4 Pro chars');
  click(proListExpandBtn);
  assert.equal(runtimeState.floatProExpanded, true);

  triggerAction(dom.doc.getElementById('wb-float-monitor'), 'float-dark');
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(SWITCHER_STATE.uiDarkMode, false);
  assert.equal(dom.doc.getElementById('wb-float-monitor').getAttribute('data-theme'), 'light');
  assert.equal(dom.doc.getElementById('wb-switcher-panel').getAttribute('data-theme'), 'light');

  triggerAction(dom.doc.getElementById('wb-float-monitor'), 'float-size');
  assert.equal(SWITCHER_STATE.floatSizeMode, 'small');
  assert.equal(dom.doc.getElementById('wb-float-size').textContent, '1×');

  triggerAction(dom.doc.getElementById('wb-float-monitor'), 'float-close');
  assert.equal(SWITCHER_STATE.floatVisible, false);

  // --- 2) Panel header theme toggle + switcher shell actions (12 existing + panel-theme) ---
  click(dom.doc.getElementById('wb-theme-toggle'));
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(SWITCHER_STATE.uiDarkMode, true);
  assert.equal(dom.doc.getElementById('wb-switcher-panel').getAttribute('data-theme'), 'dark');

  triggerAction(panelEl, 'panel-toggle-float');
  assert.equal(SWITCHER_STATE.floatVisible, true);

  triggerAction(panelEl, 'panel-float-size');
  assert.equal(SWITCHER_STATE.floatSizeMode, 'large');

  triggerAction(panelEl, 'panel-toggle-auto');
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(SWITCHER_STATE.autoMode, false);

  triggerAction(panelEl, 'panel-settings');
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(host.gVars.wuwa_max_pro_count, 4);

  triggerAction(panelEl, 'panel-info');
  assert.equal(alerts.length, 1);

  host.setConfirm(false); // cancel confirm so entries stay in simp mode for subsequent checks
  triggerAction(panelEl, 'panel-simp-trad');
  await new Promise((r) => setTimeout(r, 10));

  // Main search input + panel-search-clear
  const searchInp = dom.doc.getElementById('wb-switcher-search');
  searchInp.value = '今汐';
  searchInp.dispatchEvent(dom.makeEvent('input', { bubbles: true }));
  triggerAction(panelEl, 'panel-search-clear');
  assert.equal(searchInp.value, '');

  // --- 3) Chars tab: 8 actions ---
  triggerAction(panelEl, 'tab-chars');
  await new Promise((r) => setTimeout(r, 15));
  triggerAction(panelEl, 'chars-all-pro');
  await new Promise((r) => setTimeout(r, 15));
  triggerAction(panelEl, 'chars-all-lite');
  await new Promise((r) => setTimeout(r, 15));
  triggerAction(panelEl, 'chars-all-virgin');
  await new Promise((r) => setTimeout(r, 15));
  triggerAction(panelEl, 'chars-all-nonvirgin');
  await new Promise((r) => setTimeout(r, 15));
  triggerAction(panelEl, 'char-pin');
  await new Promise((r) => setTimeout(r, 15));
  triggerAction(panelEl, 'char-pro');
  await new Promise((r) => setTimeout(r, 15));
  triggerAction(panelEl, 'char-lite');
  await new Promise((r) => setTimeout(r, 15));
  triggerAction(panelEl, 'char-virgin');
  await new Promise((r) => setTimeout(r, 15));

  // --- 4) Stories & Summaries tabs: 4 actions + 2 tab actions ---
  triggerAction(panelEl, 'tab-stories');
  await new Promise((r) => setTimeout(r, 15));
  const toggleBtn = panelEl.querySelector('[data-action="story-toggle"]');
  assert.equal(toggleBtn.getAttribute('role'), 'switch');
  triggerAction(panelEl, 'story-toggle');
  await new Promise((r) => setTimeout(r, 15));
  triggerAction(panelEl, 'story-strategy');
  await new Promise((r) => setTimeout(r, 15));
  triggerAction(panelEl, 'stories-all-off');
  await new Promise((r) => setTimeout(r, 15));
  triggerAction(panelEl, 'stories-all-on');
  await new Promise((r) => setTimeout(r, 15));

  triggerAction(panelEl, 'tab-summaries');
  await new Promise((r) => setTimeout(r, 15));

  // --- 5) Other entries tab: 9 actions + debounced search ---
  triggerAction(panelEl, 'tab-others');
  await new Promise((r) => setTimeout(r, 25));
  const otherSearch = dom.doc.getElementById('wb-other-search');
  assert.ok(otherSearch, '#wb-other-search must exist');
  otherSearch.value = '今州';
  otherSearch.dispatchEvent(dom.makeEvent('input', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 150));
  triggerAction(panelEl, 'other-search-clear');
  assert.equal(otherSearch.value, '');

  const l1Head = triggerAction(panelEl, 'other-l1-toggle');
  assert.equal(l1Head.getAttribute('aria-expanded'), 'true');
  assert.equal(l1Head.closest('.wb-other-l1').classList.contains('is-open'), true);
  const l2Head = triggerAction(panelEl, 'other-l2-toggle');
  assert.equal(l2Head.getAttribute('aria-expanded'), 'true');
  assert.equal(l2Head.closest('.wb-other-l2').classList.contains('is-open'), true);
  click(l2Head);
  assert.equal(l2Head.getAttribute('aria-expanded'), 'false');
  assert.equal(l2Head.closest('.wb-other-l2').classList.contains('is-open'), false);
  click(l2Head); // reopen for l2 batch checks
  triggerAction(panelEl, 'other-l2-alloff');
  await new Promise((r) => setTimeout(r, 15));
  triggerAction(panelEl, 'other-l2-allon');
  await new Promise((r) => setTimeout(r, 15));
  triggerAction(panelEl, 'other-item-toggle');
  await new Promise((r) => setTimeout(r, 15));
  triggerAction(panelEl, 'other-detect');
  await new Promise((r) => setTimeout(r, 25));
  triggerAction(panelEl, 'other-reload');
  await new Promise((r) => setTimeout(r, 25));
  triggerAction(panelEl, 'other-allon');
  await new Promise((r) => setTimeout(r, 15));

  // --- 6) Close action ---
  triggerAction(panelEl, 'panel-close');
  assert.equal(dom.doc.getElementById('wb-switcher-panel'), null);
  assert.equal(dom.doc.getElementById('wb-switcher-backdrop'), null);
  assert.equal(dom.doc.getElementById('wb-float-monitor').classList.contains('wb-float-hidden-under-sheet'), false);

  assert.equal(exercised.size, 37, `Expected all 37 data-action handlers exercised, got ${exercised.size}`);
  // Clear pending debounced write timer
  if (OTHER_ENTRIES_STATE._writeTimer) {
    clearTimeout(OTHER_ENTRIES_STATE._writeTimer);
    OTHER_ENTRIES_STATE._writeTimer = null;
  }
});

test('WORLDBOOK_OPEN headless toggle-auto flips autoMode without mounting switcher panel', async () => {
  const { dom } = installTestHost({ reducedMotion: true });
  await bootWorldbookCtrl();

  assert.equal(SWITCHER_STATE.autoMode, true);
  assert.equal(dom.doc.getElementById('wb-switcher-panel'), null);

  const res = dispatchHostEvent(
    WUWA_EVENTS.WORLDBOOK_OPEN,
    { source: 'terminal', action: 'toggle-auto' },
    { allTargets: true, cancelable: true }
  );
  assert.equal(res.defaultPrevented, true);
  await new Promise((r) => setTimeout(r, 20));

  assert.equal(SWITCHER_STATE.autoMode, false);
  assert.equal(dom.doc.getElementById('wb-switcher-panel'), null, 'must not flash main panel');
  const dot = dom.doc.querySelector('#wb-float-monitor .wb-float-status-dot');
  assert.equal(dot.classList.contains('is-auto'), false);
});

test('WORLDBOOK_OPEN → light theme + tab + back chevron → ESC / animated exit → TERMINAL_RETURN roundtrip', async () => {
  const { dom } = installTestHost({ reducedMotion: false });
  await bootWorldbookCtrl();

  const returns = [];
  dom.win.addEventListener(WUWA_EVENTS.TERMINAL_RETURN, (ev) => {
    returns.push(ev.detail);
  });

  const openRes = dispatchHostEvent(
    WUWA_EVENTS.WORLDBOOK_OPEN,
    {
      source: 'terminal',
      tab: 'stories',
      theme: 'light',
      returnToTerminal: true,
      returnTab: 'home',
    },
    { allTargets: true, cancelable: true }
  );
  assert.equal(openRes.defaultPrevented, true);
  await new Promise((r) => setTimeout(r, 20));

  const panel = dom.doc.getElementById('wb-switcher-panel');
  assert.ok(panel);
  assert.equal(panel.getAttribute('data-theme'), 'light');
  assert.ok(panel.querySelector('#wb-back-terminal'), 'back chevron must render when launched from Terminal');
  assert.ok(panel.querySelector('#wb-tab-stories').classList.contains('is-active'));

  // Press Escape -> starts 180ms exit animation, then removes panel & emits TERMINAL_RETURN once
  dom.doc.dispatchEvent(dom.makeEvent('keydown', { key: 'Escape', cancelable: true }));
  assert.ok(panel.classList.contains('is-closing'));
  // Duplicate Escape during closing must not double-emit
  dom.doc.dispatchEvent(dom.makeEvent('keydown', { key: 'Escape', cancelable: true }));

  await new Promise((r) => setTimeout(r, 220));
  assert.equal(dom.doc.getElementById('wb-switcher-panel'), null);
  assert.equal(returns.length, 1);
  assert.deepEqual(returns[0], { from: 'worldbook', returnTab: 'home' });

  // Opening without returnToTerminal -> closing must NOT emit TERMINAL_RETURN
  createSwitcherPanel({ tab: 'chars', returnToTerminal: false });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(dom.doc.getElementById('wb-back-terminal'), null);
  closeSwitcherPanel({ immediate: true });
  assert.equal(returns.length, 1);

  // Backdrop click with document theme hint (#fx-main-panel[data-theme="light"]) also emits TERMINAL_RETURN
  const fxStub = dom.doc.createElement('div');
  fxStub.id = 'fx-main-panel';
  fxStub.setAttribute('data-theme', 'light');
  dom.doc.body.appendChild(fxStub);
  SWITCHER_STATE.uiDarkMode = true;
  dispatchHostEvent(
    WUWA_EVENTS.WORLDBOOK_OPEN,
    { source: 'terminal', returnToTerminal: true, returnTab: 'feixun' },
    { allTargets: true, cancelable: true }
  );
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(dom.doc.getElementById('wb-switcher-panel').getAttribute('data-theme'), 'light');
  const backdrop = dom.doc.getElementById('wb-switcher-backdrop');
  assert.ok(backdrop);
  backdrop.dispatchEvent(dom.makeEvent('click', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 220));
  assert.equal(dom.doc.getElementById('wb-switcher-panel'), null);
  assert.equal(returns.length, 2);
  assert.deepEqual(returns[1], { from: 'worldbook', returnTab: 'feixun' });
  fxStub.remove();

  // Teardown while panel is open with handoffReturn must suppress TERMINAL_RETURN
  dispatchHostEvent(
    WUWA_EVENTS.WORLDBOOK_OPEN,
    { source: 'terminal', returnToTerminal: true, returnTab: 'feixun' },
    { allTargets: true, cancelable: true }
  );
  await new Promise((r) => setTimeout(r, 15));
  destroySwitcherPanel({ suppressReturn: true });
  assert.equal(returns.length, 2);
});

test('PLOT_OPEN (openPlotTrail) → enter transition + sub-view ESC unwind → root ESC → TERMINAL_RETURN roundtrip', async () => {
  const { dom } = installTestHost({ reducedMotion: false });
  const returns = [];
  dom.win.addEventListener(WUWA_EVENTS.TERMINAL_RETURN, (ev) => {
    returns.push(ev.detail);
  });

  await openPlotTrail({
    source: 'terminal',
    view: 'region',
    theme: 'light',
    returnToTerminal: true,
    returnTab: 'feixun',
    skipTour: true,
  });

  assert.equal(isPlotTrailVisible(), true);
  const dialog = dom.doc.querySelector('.wuwa-plot-trail-dialog');
  assert.ok(dialog);
  assert.equal(dialog.style.opacity, '0', 'should start enter transition before rAF');
  dom.win.flushRaf();
  dom.win.flushRaf();
  assert.equal(dialog.style.opacity, '1', 'should animate to opacity 1');
  assert.equal(dialog.style.transform, 'none', 'should settle transform to none');

  // First ESC from region view -> unwinds to atlas (stays open, no TERMINAL_RETURN yet)
  dialog.dispatchEvent(dom.makeEvent('keydown', { key: 'Escape', cancelable: true }));
  assert.equal(isPlotTrailVisible(), true);
  assert.equal(returns.length, 0);

  // Second ESC from atlas root -> closes dialog & emits TERMINAL_RETURN
  dialog.dispatchEvent(dom.makeEvent('keydown', { key: 'Escape', cancelable: true }));
  assert.equal(isPlotTrailVisible(), false);
  assert.equal(returns.length, 1);
  assert.deepEqual(returns[0], { from: 'plot', returnTab: 'feixun' });

  // destroyPlotTrail() (teardown) releases suspended Terminal with reason:'teardown'
  await openPlotTrail({
    source: 'terminal',
    view: 'atlas',
    returnToTerminal: true,
    returnTab: 'home',
    skipTour: true,
  });
  destroyPlotTrail();
  assert.equal(isPlotTrailVisible(), false);
  assert.equal(returns.length, 2);
  assert.deepEqual(returns[1], { from: 'plot', returnTab: 'home', reason: 'teardown' });

  // open-statusbar-story closes Plot Trail with reason:'navigate-statusbar' so Terminal silently cleans up without flashing back
  const sbCalls = [];
  dom.win[ALLOWED_GLOBAL_KEYS.WUWA_STATUS_BAR_READY] = {
    switchTab: (...args) => sbCalls.push(args),
    getMountHost: () => ({ scrollIntoView: () => {} }),
  };
  await openPlotTrail({
    source: 'terminal',
    view: 'atlas',
    returnToTerminal: true,
    returnTab: 'feixun',
    skipTour: true,
  });
  const dialog2 = dom.doc.querySelector('.wuwa-plot-trail-dialog');
  const shadow = dialog2.children[0].shadowRoot;
  const sbBtn = dom.doc.createElement('button');
  sbBtn.setAttribute('data-action', 'open-statusbar-story');
  shadow.appendChild(sbBtn);
  sbBtn.dispatchEvent(dom.makeEvent('click', { bubbles: true, cancelable: true }));
  assert.equal(isPlotTrailVisible(), false);
  assert.equal(returns.length, 3, 'open-statusbar-story must emit TERMINAL_RETURN with navigate-statusbar reason');
  assert.deepEqual(returns[2], { from: 'plot', returnTab: 'feixun', reason: 'navigate-statusbar' });
  assert.equal(sbCalls.length, 1);
  assert.equal(sbCalls[0][0], 'page-story');
  delete dom.win[ALLOWED_GLOBAL_KEYS.WUWA_STATUS_BAR_READY];
});

test('panel-simp-trad positive toggle updates 🌙赛博：简 ↔ 🌙電馭：繁 label & worldbook entries cleanly', async () => {
  const host = installTestHost({ reducedMotion: true });
  const { dom, click, wbEntries, gVars } = host;
  wbEntries.push(
    { uid: 40, name: '♀️露西(简)[Lite]', enabled: true, content: '简中露西', strategy: { type: 'selective', keys: ['露西'] } },
    { uid: 41, name: '♀️露西(繁)[Lite]', enabled: false, content: '繁中露西', strategy: { type: 'selective', keys: ['露西'] } },
    { uid: 42, name: '📚遊戲術語糾正', enabled: false, content: '術語糾正', strategy: { type: 'constant', keys: [] } }
  );

  await bootWorldbookCtrl();
  createSwitcherPanel();
  await new Promise((r) => setTimeout(r, 20));

  const btn = dom.doc.getElementById('wb-simp-trad-toggle');
  assert.equal(btn.textContent, '🌙赛博：简');
  assert.equal(btn.getAttribute('title'), '切换 赛博朋克(简体) / 電馭叛客(繁體)');

  host.setConfirm(true);
  click(btn);
  await new Promise((r) => setTimeout(r, 25));
  assert.equal(SWITCHER_STATE.simpTradMode, 'trad');
  assert.equal(btn.textContent, '🌙電馭：繁');
  assert.equal(gVars.wuwa_wb_simp_trad, 'trad');
  assert.equal(wbEntries.find((e) => e.uid === 40).enabled, false);
  assert.equal(wbEntries.find((e) => e.uid === 41).enabled, true);
  assert.equal(wbEntries.find((e) => e.uid === 42).enabled, true);

  click(btn);
  await new Promise((r) => setTimeout(r, 25));
  assert.equal(SWITCHER_STATE.simpTradMode, 'simp');
  assert.equal(btn.textContent, '🌙赛博：简');
  assert.equal(gVars.wuwa_wb_simp_trad, 'simp');
  assert.equal(wbEntries.find((e) => e.uid === 40).enabled, true);
  assert.equal(wbEntries.find((e) => e.uid === 41).enabled, false);
  assert.equal(wbEntries.find((e) => e.uid === 42).enabled, false);
});

test('Luminous Blue/Green SVG lamps render across Chars, Stories, Others & Float Monitor with zero <defs> and zero teal', async () => {
  const host = installTestHost({ reducedMotion: true });
  const { dom, click, wbEntries } = host;

  // Add stories covering manualBlue, autoBlue, tempBlue, green, disabled + constant blue other entry
  wbEntries.push(
    { uid: 22, name: '✍️v1.1 P1：乘霄山常驻', enabled: true, content: '常驻剧情', strategy: { type: 'constant', keys: ['v1.1'] } },
    { uid: 23, name: '✍️v1.2 P1：自动蓝灯剧情', enabled: true, content: '自动剧情', strategy: { type: 'constant', keys: ['v1.2'] } },
    { uid: 24, name: '✍️v1.3 P1：临时蓝灯剧情', enabled: true, content: '临时剧情', strategy: { type: 'constant', keys: ['v1.3'] } },
    { uid: 25, name: '✍️v1.4 P1：关闭剧情', enabled: false, content: '关闭剧情', strategy: { type: 'selective', keys: ['v1.4'] } },
    { uid: 32, name: '🗺️🐉常驻世界观蓝灯', enabled: true, content: '常驻设定', strategy: { type: 'constant', keys: [] } }
  );
  await bootWorldbookCtrl();
  runtimeState.autoBlueUids = [23];
  runtimeState.tempJumpBlue = { uids: [24], expireAtDepth: 99 };
  await refreshFloatingWindowContent();
  createSwitcherPanel();
  await new Promise((r) => setTimeout(r, 25));

  // 1) Characters tab: Pro -> green lamp, Lite -> blue lamp
  const charGreenLamps = dom.doc.querySelectorAll('#wb-switcher-list .wb-char-lamp svg.wb-lamp-green');
  const charBlueLamps = dom.doc.querySelectorAll('#wb-switcher-list .wb-char-lamp svg.wb-lamp-blue');
  assert.ok(charGreenLamps.length >= 1, 'Pro char rows should render luminous green SVG lamps');
  assert.ok(charBlueLamps.length >= 1, 'Lite char rows should render luminous blue SVG lamps');

  // 2) Stories tab: row lamps + strategy pill lamps for all modes + off socket
  click(dom.doc.getElementById('wb-tab-stories'));
  await new Promise((r) => setTimeout(r, 25));
  assert.ok(dom.doc.querySelector('.wb-strategy-btn[data-mode="manualBlue"] svg.wb-lamp-blue'), 'manualBlue pill needs blue SVG lamp');
  assert.ok(dom.doc.querySelector('.wb-strategy-btn[data-mode="autoBlue"] svg.wb-lamp-blue-auto'), 'autoBlue pill needs blue-auto SVG lamp');
  assert.ok(dom.doc.querySelector('.wb-strategy-btn[data-mode="tempBlue"] svg.wb-lamp-blue-temp'), 'tempBlue pill needs blue-temp SVG lamp');
  assert.ok(dom.doc.querySelector('.wb-strategy-btn[data-mode="green"] svg.wb-lamp-green'), 'green pill needs green SVG lamp');
  assert.ok(dom.doc.querySelector('.wb-story-lamp svg.wb-lamp-off'), 'disabled story row needs off socket SVG lamp');

  // Toggle an enabled story off -> leading lamp flips immediately to off
  const enabledStorySwitch = dom.doc.querySelector('.wb-btn-story-toggle.is-on');
  assert.ok(enabledStorySwitch);
  click(enabledStorySwitch);
  await new Promise((r) => setTimeout(r, 20));
  assert.ok(enabledStorySwitch.closest('.wb-item-row').querySelector('.wb-story-lamp svg.wb-lamp-off'));

  // 3) Float Monitor: crisp SVG lamps for Pro, manualBlue, autoBlue, tempBlue (no <defs>)
  const floatEl = dom.doc.getElementById('wb-float-monitor');
  assert.ok(floatEl.querySelector('.wb-float-sec svg.wb-lamp-green'), 'float Pro header needs green SVG lamp');
  assert.ok(floatEl.querySelector('.wb-float-item.is-pro svg.wb-lamp-green'), 'float Pro item needs green SVG lamp');
  assert.ok(floatEl.querySelector('.wb-float-item[data-mode="autoBlue"] svg.wb-lamp-blue-auto'), 'float autoBlue item needs blue-auto SVG lamp');
  assert.ok(floatEl.querySelector('.wb-float-item[data-mode="tempBlue"] svg.wb-lamp-blue-temp'), 'float tempBlue item needs blue-temp SVG lamp');
  assert.equal(floatEl.querySelectorAll('defs').length, 0, 'lamp SVGs must have zero <defs>');

  // 4) Other entries tab: enabled green, constant blue, disabled off, and live toggle flip
  click(dom.doc.getElementById('wb-tab-others'));
  await new Promise((r) => setTimeout(r, 25));
  assert.ok(dom.doc.querySelector('.wb-other-item[data-uid="30"] .wb-other-lamp svg.wb-lamp-green'), 'enabled selective other entry needs green SVG lamp');
  assert.ok(dom.doc.querySelector('.wb-other-item[data-uid="32"] .wb-other-lamp svg.wb-lamp-blue'), 'enabled constant other entry needs blue SVG lamp');
  assert.ok(dom.doc.querySelector('.wb-other-item[data-uid="31"] .wb-other-lamp svg.wb-lamp-off'), 'disabled other entry needs off SVG lamp');
  click(dom.doc.querySelector('.wb-other-item[data-uid="31"]'));
  assert.ok(dom.doc.querySelector('.wb-other-item[data-uid="31"] .wb-other-lamp svg.wb-lamp-green'), 'toggling disabled selective entry on should flip lamp to green');
  assert.equal(dom.doc.querySelectorAll('#wb-switcher-panel defs').length, 0, 'panel lamp SVGs must have zero <defs>');

  if (OTHER_ENTRIES_STATE._writeTimer) {
    clearTimeout(OTHER_ENTRIES_STATE._writeTimer);
    OTHER_ENTRIES_STATE._writeTimer = null;
  }
});

test('Tutorial toast honors both wuwa_wb_v4_tutorial_seen and wuwa_wb_v4_0_tutorial_seen keys', async () => {
  const { dom, alerts } = installTestHost({ reducedMotion: true });
  dom.win.localStorage.removeItem('wuwa_wb_v4_0_tutorial_seen');
  dom.win.localStorage.setItem('wuwa_wb_v4_tutorial_seen', '1');
  createSwitcherPanel();
  await new Promise((r) => setTimeout(r, 550));
  assert.equal(alerts.length, 0, 'wuwa_wb_v4_tutorial_seen=1 must suppress tutorial alert');
  closeSwitcherPanel({ immediate: true });

  // When neither key is set, alert fires once and persists both keys
  dom.win.localStorage.removeItem('wuwa_wb_v4_tutorial_seen');
  dom.win.localStorage.removeItem('wuwa_wb_v4_0_tutorial_seen');
  createSwitcherPanel();
  await new Promise((r) => setTimeout(r, 550));
  assert.equal(alerts.length, 1);
  assert.equal(dom.win.localStorage.getItem('wuwa_wb_v4_0_tutorial_seen'), '1');
  assert.equal(dom.win.localStorage.getItem('wuwa_wb_v4_tutorial_seen'), '1');
  closeSwitcherPanel({ immediate: true });

  // Re-opening must not fire again
  createSwitcherPanel();
  await new Promise((r) => setTimeout(r, 550));
  assert.equal(alerts.length, 1);
});

test('worldbook-ctrl teardown releases suspended Terminal and remounts idempotently', async () => {
  const { dom } = installTestHost({ reducedMotion: true });
  const returns = [];
  dom.win.addEventListener(WUWA_EVENTS.TERMINAL_RETURN, (ev) => {
    returns.push(ev.detail);
  });

  await bootWorldbookCtrl();
  assert.ok(dom.doc.getElementById('wuwa-wb-styles'), 'styles should inject on boot');
  dispatchHostEvent(
    WUWA_EVENTS.WORLDBOOK_OPEN,
    { source: 'terminal', returnToTerminal: true, returnTab: 'feixun' },
    { allTargets: true, cancelable: true }
  );
  await new Promise((r) => setTimeout(r, 15));
  assert.ok(dom.doc.getElementById('wb-switcher-panel'));

  // Explicit teardown while Terminal is suspended must emit TERMINAL_RETURN (reason:'teardown')
  const hub = dom.win[ALLOWED_GLOBAL_KEYS.WUWA_V2_RUNTIME];
  assert.equal(typeof hub?.['worldbook-ctrl']?.teardown, 'function');
  await hub['worldbook-ctrl'].teardown();
  assert.equal(dom.doc.getElementById('wb-switcher-panel'), null);
  assert.equal(dom.doc.getElementById('wuwa-wb-styles'), null);
  assert.equal(returns.length, 1);
  assert.deepEqual(returns[0], { from: 'worldbook', returnTab: 'feixun', reason: 'teardown' });

  // Remount idempotently -> styles re-injected, single WORLDBOOK_OPEN + ESC emits exactly 1 return
  await bootWorldbookCtrl();
  assert.ok(dom.doc.getElementById('wuwa-wb-styles'), 'styles should re-inject on remount');
  assert.ok(dom.doc.getElementById('wb-float-monitor'), 'float monitor should remount cleanly');
  dispatchHostEvent(
    WUWA_EVENTS.WORLDBOOK_OPEN,
    { source: 'terminal', returnToTerminal: true, returnTab: 'home' },
    { allTargets: true, cancelable: true }
  );
  await new Promise((r) => setTimeout(r, 15));
  dom.doc.dispatchEvent(dom.makeEvent('keydown', { key: 'Escape', cancelable: true }));
  assert.equal(returns.length, 2, 'must not duplicate listeners across remount');
  assert.deepEqual(returns[1], { from: 'worldbook', returnTab: 'home' });
});

test('P3 Polish & Micro-Delights: deduplicated lamp classes, float jewel SVG, toggle pulse, desktop / kbd hint', async () => {
  // 1) Deduplicated wb-lamp-* class emission across all variants
  const extractClass = (markup) => markup.match(/class='([^']+)'/)?.[1] || '';
  assert.equal(extractClass(buildLampSvg('blue', 16)), 'wb-lamp wb-lamp-blue');
  assert.equal(extractClass(buildLampSvg('green', 16)), 'wb-lamp wb-lamp-green');
  assert.equal(extractClass(buildLampSvg('blue-auto', 16)), 'wb-lamp wb-lamp-blue wb-lamp-blue-auto');
  assert.equal(extractClass(buildLampSvg('blue-temp', 16)), 'wb-lamp wb-lamp-blue wb-lamp-blue-temp');
  assert.equal(extractClass(buildLampSvg('off', 16)), 'wb-lamp wb-lamp-off');

  const host = installTestHost({ reducedMotion: false });
  const { dom, click } = host;
  await bootWorldbookCtrl();

  // 2) CSS contracts: wbLampPulse + reduced-motion disable + zero '/' keycap pill + 220ms exit + cyber simp/trad preserved
  const css = dom.doc.getElementById('wuwa-wb-styles')?.textContent || '';
  assert.ok(css.includes('@keyframes wbLampPulse{0%{transform:scale(1)}45%{transform:scale(1.22)}100%{transform:scale(1)}}'));
  assert.ok(css.includes('.wb-lamp-pulse{animation:wbLampPulse 200ms cubic-bezier(0.22,1,0.36,1)}'));
  assert.ok(css.includes('.wb-lamp-pulse{') && css.includes('.wb-lamp,.wb-lamp-pulse{'));
  assert.equal(/content\s*:\s*["']\/["']/.test(css), false, 'worldbook styles must have zero "/" keycap pill CSS');
  assert.ok(css.includes('220ms cubic-bezier(0.4,0,0.2,1)'));
  assert.equal(css.includes('.wb-float-status-dot.is-auto{background:'), false, 'flat CSS circle dot must be replaced by jewel SVG');
  const switcherSrc = await import('node:fs').then((fs) => fs.readFileSync(new URL('../packages/worldbook-ctrl/ui/switcher-panel.js', import.meta.url), 'utf8'));
  const markupSrc = await import('node:fs').then((fs) => fs.readFileSync(new URL('../packages/worldbook-ctrl/ui/panel-markup.js', import.meta.url), 'utf8'));
  assert.match(switcherSrc, /const EXIT_ANIM_MS = 220\b/);
  assert.ok(markupSrc.includes('🌙赛博：简') && markupSrc.includes('🌙電馭：繁'), 'cyber simp/trad labels must be preserved');

  // 3) Floating monitor top-left luminous jewel SVG (green when autoMode=true -> blue when autoMode=false)
  const statusDot = dom.doc.querySelector('#wb-float-monitor .wb-float-status-dot');
  assert.ok(statusDot?.classList.contains('is-auto'));
  const initJewel = statusDot?.querySelector('svg.wb-lamp.wb-lamp-green');
  assert.ok(initJewel, 'float header must render luminous green jewel SVG when autoMode is on');
  assert.equal(initJewel.getAttribute('width'), '10');
  assert.equal(initJewel.getAttribute('height'), '10');

  createSwitcherPanel();
  await new Promise((r) => setTimeout(r, 20));
  const panelEl = dom.doc.getElementById('wb-switcher-panel');

  // Toggle Auto off -> float header jewel switches to blue SVG AND pulses
  click(panelEl.querySelector('[data-action="panel-toggle-auto"]'));
  await new Promise((r) => setTimeout(r, 20));
  const offJewel = dom.doc.querySelector('#wb-float-monitor .wb-float-status-dot svg.wb-lamp.wb-lamp-blue');
  assert.ok(offJewel, 'float header must switch to luminous blue jewel SVG when autoMode is off');
  assert.equal(offJewel.classList.contains('wb-lamp-pulse'), true, 'auto toggle should pulse float jewel lamp');

  // 4) Character Pro/Lite toggle pulses updated row lamp & auto-clears after pulse duration
  const charRow = panelEl.querySelector('.wb-item-row');
  const liteBtn = charRow.querySelector('[data-action="char-lite"]');
  click(liteBtn);
  await new Promise((r) => setTimeout(r, 20));
  const pulsedCharLamp = charRow.querySelector('.wb-char-lamp .wb-lamp');
  assert.ok(pulsedCharLamp.classList.contains('wb-lamp-blue'));
  assert.equal(pulsedCharLamp.classList.contains('wb-lamp-pulse'), true, 'char Lite toggle should pulse row lamp');
  await new Promise((r) => setTimeout(r, 240));
  assert.equal(pulsedCharLamp.classList.contains('wb-lamp-pulse'), false, 'pulse class should clear after animation');

  // 5) Story switch & strategy toggle pulse row lamps
  click(panelEl.querySelector('[data-action="tab-stories"]'));
  await new Promise((r) => setTimeout(r, 20));
  const storyRow = panelEl.querySelector('.wb-item-row');
  click(storyRow.querySelector('[data-action="story-toggle"]'));
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(storyRow.querySelector('.wb-story-lamp .wb-lamp').classList.contains('wb-lamp-pulse'), true, 'story switch should pulse lamp');
  click(storyRow.querySelector('[data-action="story-strategy"]'));
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(storyRow.querySelector('.wb-strategy-btn .wb-lamp').classList.contains('wb-lamp-pulse'), true, 'story strategy toggle should pulse lamp');

  // 6) Other entry switch pulses row lamp synchronously
  click(panelEl.querySelector('[data-action="tab-others"]'));
  await new Promise((r) => setTimeout(r, 25));
  const otherRow = panelEl.querySelector('.wb-other-item[data-uid="31"]');
  click(otherRow);
  assert.equal(otherRow.querySelector('.wb-other-lamp .wb-lamp').classList.contains('wb-lamp-pulse'), true, 'other entry switch should pulse lamp');

  if (OTHER_ENTRIES_STATE._writeTimer) {
    clearTimeout(OTHER_ENTRIES_STATE._writeTimer);
    OTHER_ENTRIES_STATE._writeTimer = null;
  }
});

test('R7 Contract C: WUWA_WB_CTRL.getState(), headless toggle-float, and wuwa:worldbook-state broadcast', async () => {
  const host = installTestHost({ reducedMotion: true });
  const { dom, click } = host;
  const states = [];
  dom.win.addEventListener(WUWA_EVENTS.WORLDBOOK_STATE, (ev) => states.push(ev.detail));

  assert.equal(WUWA_EVENTS.WORLDBOOK_STATE, 'wuwa:worldbook-state');
  await bootWorldbookCtrl();
  assert.ok(dom.win.WUWA_WB_CTRL?.getState, 'WUWA_WB_CTRL.getState must be published');
  assert.deepEqual(dom.win.WUWA_WB_CTRL.getState(), { autoMode: true, floatVisible: true });
  assert.ok(states.length >= 1, 'boot must broadcast initial wuwa:worldbook-state');
  assert.deepEqual(states.at(-1), { autoMode: true, floatVisible: true });

  // Headless toggle-float hides floating monitor without mounting switcher panel
  const evFloat = dom.makeEvent(WUWA_EVENTS.WORLDBOOK_OPEN, { cancelable: true, detail: { source: 'terminal', action: 'toggle-float' } });
  dom.win.dispatchEvent(evFloat);
  assert.equal(evFloat.defaultPrevented, true);
  assert.equal(dom.doc.getElementById('wb-switcher-panel'), null);
  assert.deepEqual(dom.win.WUWA_WB_CTRL.getState(), { autoMode: true, floatVisible: false });
  assert.deepEqual(states.at(-1), { autoMode: true, floatVisible: false });

  // Toggle float back on and verify float-close broadcasts floatVisible: false
  dom.win.dispatchEvent(dom.makeEvent(WUWA_EVENTS.WORLDBOOK_OPEN, { cancelable: true, detail: { source: 'terminal', action: 'toggle-float' } }));
  assert.deepEqual(dom.win.WUWA_WB_CTRL.getState(), { autoMode: true, floatVisible: true });
  const closeBtn = dom.doc.getElementById('wb-float-close');
  click(closeBtn);
  assert.deepEqual(dom.win.WUWA_WB_CTRL.getState(), { autoMode: true, floatVisible: false });
  assert.deepEqual(states.at(-1), { autoMode: true, floatVisible: false });

  // Headless toggle-auto also broadcasts wuwa:worldbook-state
  dom.win.dispatchEvent(dom.makeEvent(WUWA_EVENTS.WORLDBOOK_OPEN, { cancelable: true, detail: { source: 'terminal', action: 'toggle-auto' } }));
  await new Promise((r) => setTimeout(r, 25));
  assert.deepEqual(dom.win.WUWA_WB_CTRL.getState(), { autoMode: false, floatVisible: false });
  assert.deepEqual(states.at(-1), { autoMode: false, floatVisible: false });
});

test('R10: 世界书面板窄屏免疫 html 0px 塌陷、居中留白与窄屏水平锁定拖拽边界', () => {
  const stylesSrc = fs.readFileSync(new URL('../packages/worldbook-ctrl/data/styles.js', import.meta.url), 'utf8');
  assert.match(stylesSrc, /#wb-switcher-backdrop\{[\s\S]*width:100vw;width:100dvw;height:100vh;height:100dvh/);
  assert.match(stylesSrc, /#wb-switcher-panel\{[\s\S]*top:50vh;top:50dvh;left:50vw;left:50dvw;transform:translate\(-50%,-50%\)/);
  assert.doesNotMatch(stylesSrc, /bottom:max\(8px/, 'mobile sheet must not anchor to bottom against 0px html containing block');

  const narrow = computeSwitcherPanelBounds({ w: 390, h: 844 }, 366, 620);
  assert.equal(narrow.lockCenterX, true);
  assert.equal(narrow.minLeft, 12);
  assert.equal(narrow.maxLeft, 12);
  assert.equal(narrow.minTop, 12);
  assert.equal(narrow.maxTop, 212);

  const wide = computeSwitcherPanelBounds({ w: 1280, h: 800 }, 430, 600);
  assert.equal(wide.lockCenterX, false);
  assert.equal(wide.minLeft, 12);
  assert.equal(wide.maxLeft, 838);
});
