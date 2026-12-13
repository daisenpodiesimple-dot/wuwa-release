#!/usr/bin/env node
/**
 * @file src_v2/tools/build-terminal-preview.mjs
 * @description 编译最新 src_v2/packages/terminal/index.js 并生成独立离线全功能终端预览工作台 `dist_card/terminal-preview.html`。
 *
 * 用法：
 *   node src_v2/tools/build-terminal-preview.mjs
 *   node src_v2/tools/build-terminal-preview.mjs --no-minify
 */

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import {
  PREVIEW_SCENES,
  createPreviewMockDataBundle,
  buildMockAiResponse,
} from './preview-mock-data.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../..');
const TERMINAL_ENTRY_PATH = path.join(ROOT_DIR, 'src_v2', 'packages', 'terminal', 'index.js');
const DIST_CARD_DIR = path.join(ROOT_DIR, 'dist_card');
const DIST_R2_RADIO_DIR = path.join(ROOT_DIR, 'dist_r2', 'radio');
const OUTPUT_HTML_PATH = path.join(DIST_CARD_DIR, 'terminal-preview.html');

const noMinify = process.argv.includes('--no-minify');

async function compileTerminalBundle() {
  const result = await esbuild.build({
    entryPoints: [TERMINAL_ENTRY_PATH],
    bundle: true,
    write: false,
    format: 'iife',
    target: ['es2020'],
    charset: 'utf8',
    legalComments: 'none',
    minifyWhitespace: !noMinify,
    minifySyntax: !noMinify,
    minifyIdentifiers: false,
    loader: { '.css': 'text', '.html': 'text', '.txt': 'text' },
  });
  const code = result.outputFiles[0].text;
  new vm.Script(code, { filename: 'terminal.preview.bundle.js' });
  return code;
}

const PREVIEW_HOST_CSS = String.raw`
    * { box-sizing: border-box; }
    body {
      margin: 0; min-height: 100vh;
      font-family: "Segoe UI", "Microsoft YaHei", system-ui, sans-serif;
      background: #0d1117; color: #e6edf3;
      display: flex; gap: 20px; padding: 96px 18px 18px;
      align-items: flex-start; justify-content: flex-start;
    }
    .pv-topbar {
      position: fixed; top: 0; left: 0; right: 0; height: 46px; z-index: 10025;
      background: rgba(22, 27, 34, 0.96); border-bottom: 1px solid #30363d;
      padding: 0 16px; display: flex; align-items: center; justify-content: space-between; gap: 10px;
      overflow-x: auto; scrollbar-width: none;
    }
    .pv-topbar::-webkit-scrollbar { display: none; }
    .pv-topbar-left { display: flex; align-items: center; gap: 10px; font-size: 13px; font-weight: 600; color: #f0f6fc; min-width: 0; flex-shrink: 0; }
    .pv-badge {
      font-size: 11px; font-weight: 600; padding: 2px 8px; border-radius: 999px;
      font-variant-numeric: tabular-nums; white-space: nowrap;
      color: #79c0ff; background: rgba(56, 139, 253, 0.16); border: 1px solid rgba(56, 139, 253, 0.35);
    }
    .pv-badge.is-ok { color: #3fb950; background: rgba(46, 160, 67, 0.16); border-color: rgba(63, 185, 80, 0.4); cursor: pointer; }
    .pv-badge.is-err { color: #ff7b72; background: rgba(248, 81, 73, 0.22); border-color: rgba(248, 81, 73, 0.65); cursor: pointer; }
    .pv-topbar-right { display: flex; align-items: center; gap: 6px; flex-shrink: 0; }
    .pv-seg { display: inline-flex; padding: 3px; gap: 3px; background: #0d1117; border: 1px solid #30363d; border-radius: 9px; }
    .pv-seg-btn, .dock-btn {
      border: 1px solid transparent; background: transparent; color: #8b949e;
      font-size: 12px; font-family: inherit; font-weight: 600; padding: 4px 10px; border-radius: 6px; cursor: pointer;
    }
    .pv-seg-btn:hover { color: #e6edf3; }
    .pv-seg-btn.is-active { background: #1f6feb; color: #fff; }
    .dock-btn { border-color: #30363d; background: #21262d; color: #e6edf3; padding: 5px 10px; font-weight: 500; border-radius: 8px; }
    .dock-btn:hover { background: #30363d; }
    .dock-btn.primary { background: #1f6feb; border-color: #388bfd; color: #fff; }
    .dock-btn.primary:hover { background: #388bfd; }
    .dock-btn.danger { background: #8e2228; border-color: #cf222e; color: #fff; }
    .dock-btn.danger:hover { background: #b62324; }
    .pv-viewbar {
      position: fixed; top: 46px; left: 0; right: 0; height: 40px; z-index: 10024;
      background: rgba(13, 17, 23, 0.96); border-bottom: 1px solid #262c36;
      padding: 0 16px; display: flex; align-items: center; gap: 6px; overflow-x: auto; scrollbar-width: none;
    }
    .pv-viewbar::-webkit-scrollbar { display: none; }
    .pv-view-lbl { font-size: 11px; color: #8b949e; flex-shrink: 0; margin-right: 4px; }
    .pv-nav-btn {
      flex-shrink: 0; border: 1px solid #30363d; background: #161b22; color: #c9d1d9;
      font-size: 12px; font-family: inherit; padding: 4px 10px; border-radius: 999px; cursor: pointer; white-space: nowrap;
    }
    .pv-nav-btn:hover { border-color: #58a6ff; color: #fff; }
    .pv-nav-btn.is-active { background: #1f6feb; border-color: #388bfd; color: #fff; }
    .st-mock-dock {
      position: relative; z-index: 10005; width: 420px; max-width: 100%; flex-shrink: 0;
      display: flex; flex-direction: column; gap: 10px; background: #161b22; border: 1px solid #30363d;
      border-radius: 14px; padding: 12px; max-height: calc(100vh - 114px); overflow-y: auto;
    }
    .st-mock-dock h2 { margin: 0; font-size: 14px; font-weight: 700; color: #f0f6fc; }
    .dock-sec { background: #0d1117; border: 1px solid #262c36; border-radius: 10px; padding: 10px 12px; display: flex; flex-direction: column; gap: 8px; }
    .dock-sec-title { font-size: 12px; font-weight: 700; color: #8b949e; display: flex; justify-content: space-between; align-items: center; }
    .dock-row { display: flex; flex-wrap: wrap; gap: 7px; align-items: center; }
    .dock-meta { font-size: 12px; color: #8b949e; line-height: 1.5; }
    .dock-meta code { color: #79c0ff; background: rgba(110,118,129,0.2); padding: 1px 4px; border-radius: 4px; }
    .dock-kpi-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
    .dock-kpi { background: #161b22; border: 1px solid #262c36; border-radius: 8px; padding: 6px 8px; font-size: 11px; color: #8b949e; }
    .dock-kpi b { display: block; font-size: 14px; color: #f0f6fc; margin-top: 2px; font-variant-numeric: tabular-nums; }
    .dock-kpi.is-err b { color: #ff7b72; }
    .dock-textarea {
      width: 100%; min-height: 52px; resize: vertical; border-radius: 8px; border: 1px solid #30363d;
      background: #161b22; color: #e6edf3; padding: 8px; font-size: 13px; font-family: inherit;
    }
    .dock-pre {
      margin: 0; max-height: 200px; overflow: auto; padding: 8px; border-radius: 8px;
      background: #090c10; border: 1px solid #21262d; font-size: 11px; line-height: 1.45;
      color: #c9d1d9; white-space: pre-wrap; word-break: break-word;
    }
    .dock-badge-ok { color: #3fb950; font-weight: 600; }
    .dock-badge-err { color: #f85149; font-weight: 600; }
    .st-mock-chat-wrap { flex: 1; min-width: 260px; display: flex; flex-direction: column; gap: 10px; padding-right: 430px; }
    .st-floor-card { background: #161b22; border: 1px solid #30363d; border-radius: 12px; padding: 10px 14px; font-size: 13px; line-height: 1.55; }
    .st-floor-head { font-size: 11px; color: #8b949e; margin-bottom: 4px; display: flex; justify-content: space-between; }
    #preview-toastr-stack { position: fixed; top: 92px; right: 16px; z-index: 99999; display: flex; flex-direction: column; gap: 6px; pointer-events: none; }
    .preview-toast { background: rgba(22, 27, 34, 0.94); border: 1px solid #388bfd; color: #f0f6fc; padding: 8px 12px; border-radius: 8px; font-size: 12px; max-width: 300px; box-shadow: 0 6px 20px rgba(0,0,0,0.45); }
    #fx-main-panel.fx-desktop { z-index: 10025; }
    body.pv-mobile-viewport #fx-main-panel {
      width: 390px !important; max-width: 390px !important;
      height: min(844px, calc(100vh - 112px)) !important; max-height: min(844px, calc(100vh - 112px)) !important;
      top: 96px !important; right: 22px !important; left: auto !important; border-radius: 22px !important;
      box-shadow: 0 24px 60px rgba(0, 0, 0, 0.65), 0 0 0 2px rgba(255, 255, 255, 0.14) !important;
    }
    @media (max-width: 960px) {
      body { flex-direction: column; padding: 94px 12px 16px; }
      .st-mock-dock { width: 100%; max-height: none; z-index: 1; }
      .st-mock-chat-wrap, body.pv-mobile-viewport .st-mock-chat-wrap { width: 100%; min-width: 0; padding-right: 0; }
      #fx-main-panel:not(.fx-desktop), body.pv-mobile-viewport #fx-main-panel {
        top: 86px !important; left: 0 !important; right: 0 !important; bottom: 0 !important;
        width: 100% !important; max-width: 100% !important;
        height: calc(100vh - 86px) !important; max-height: calc(100vh - 86px) !important;
        border-radius: 0 !important; box-shadow: none !important;
      }
      .pv-vp-only-wide { display: none; }
    }
`;

function buildMiniJqScript() {
  return String.raw`
      const UNITLESS_CSS = new Set(['opacity', 'zIndex', 'z-index', 'fontWeight', 'font-weight', 'lineHeight', 'line-height', 'flex', 'flexGrow', 'flexShrink', 'order']);
      const DATA_STORE = new WeakMap();
      function parseHtmlToNodes(html) {
        const tpl = document.createElement('template');
        tpl.innerHTML = String(html).trim();
        return Array.from(tpl.content.childNodes);
      }
      function normalizeInput(arg) {
        if (!arg) return [];
        if (typeof arg === 'string') {
          const s = arg.trim();
          if (s.startsWith('<')) return parseHtmlToNodes(s);
          try { return Array.from(document.querySelectorAll(s)); } catch { return []; }
        }
        if (arg._isMiniJq) return arg.elements.slice();
        if (arg === window || arg === document || arg.nodeType) return [arg];
        if (typeof arg.length === 'number') return Array.from(arg).filter(Boolean);
        return [];
      }
      function toNodes(content) {
        if (content == null) return [];
        if (typeof content === 'string' || typeof content === 'number') return parseHtmlToNodes(String(content));
        if (content._isMiniJq) return content.elements.slice();
        if (content.nodeType) return [content];
        if (Array.isArray(content)) return content.flatMap((item) => toNodes(item));
        return [];
      }
      function matchesPseudo(el, sel) {
        if (!el || el.nodeType !== 1) return false;
        const s = String(sel || '').trim();
        if (s === ':visible') {
          if (!el.isConnected) return false;
          const st = getComputedStyle(el);
          return st.display !== 'none' && st.visibility !== 'hidden' && el.getClientRects().length > 0;
        }
        if (s === ':hidden') return !matchesPseudo(el, ':visible');
        if (s === ':checked') return Boolean(el.checked);
        try { return el.matches(s); } catch { return false; }
      }
      function getEventBucket(el) {
        let store = DATA_STORE.get(el);
        if (!store) { store = { data: {}, events: [] }; DATA_STORE.set(el, store); }
        return store;
      }
      function MiniJq(arg) {
        if (!(this instanceof MiniJq)) return new MiniJq(arg);
        if (typeof arg === 'function') {
          if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', arg, { once: true });
          else queueMicrotask(arg);
          this.elements = [document];
        } else {
          this.elements = normalizeInput(arg);
        }
        this.length = this.elements.length;
        for (let i = 0; i < this.elements.length; i++) this[i] = this.elements[i];
        this._isMiniJq = true;
      }
      function wrap(els) { return new MiniJq(Array.from(new Set(els.filter(Boolean)))); }
      MiniJq.prototype.each = function (fn) { this.elements.forEach((el, idx) => fn.call(el, idx, el)); return this; };
      MiniJq.prototype.map = function (fn) { return wrap(this.elements.map((el, idx) => fn.call(el, idx, el))); };
      MiniJq.prototype.get = function (i) { return i === undefined ? this.elements.slice() : this.elements[i < 0 ? this.elements.length + i : i]; };
      MiniJq.prototype.toArray = function () { return this.elements.slice(); };
      MiniJq.prototype.first = function () { return wrap(this.elements.slice(0, 1)); };
      MiniJq.prototype.last = function () { return wrap(this.elements.length ? [this.elements[this.elements.length - 1]] : []); };
      MiniJq.prototype.eq = function (idx) { const i = idx < 0 ? this.elements.length + idx : idx; return wrap(this.elements[i] ? [this.elements[i]] : []); };
      MiniJq.prototype.find = function (sel) {
        const out = [];
        this.elements.forEach((el) => { if (el.querySelectorAll) { try { out.push(...el.querySelectorAll(sel)); } catch {} } });
        return wrap(out);
      };
      MiniJq.prototype.filter = function (selOrFn) {
        if (typeof selOrFn === 'function') return wrap(this.elements.filter((el, i) => selOrFn.call(el, i, el)));
        return wrap(this.elements.filter((el) => matchesPseudo(el, selOrFn)));
      };
      MiniJq.prototype.closest = function (sel) {
        const out = [];
        this.elements.forEach((el) => { const hit = el.closest ? el.closest(sel) : null; if (hit) out.push(hit); });
        return wrap(out);
      };
      MiniJq.prototype.parent = function () { return wrap(this.elements.map((el) => el.parentElement)); };
      MiniJq.prototype.siblings = function (sel) {
        const out = [];
        this.elements.forEach((el) => {
          Array.from(el.parentElement?.children || []).forEach((ch) => {
            if (ch !== el && (!sel || matchesPseudo(ch, sel))) out.push(ch);
          });
        });
        return wrap(out);
      };
      MiniJq.prototype.children = function (sel) {
        const out = [];
        this.elements.forEach((el) => {
          Array.from(el.children || []).forEach((ch) => { if (!sel || matchesPseudo(ch, sel)) out.push(ch); });
        });
        return wrap(out);
      };
      MiniJq.prototype.next = function () { return wrap(this.elements.map((el) => el.nextElementSibling)); };
      MiniJq.prototype.prev = function () { return wrap(this.elements.map((el) => el.previousElementSibling)); };
      MiniJq.prototype.is = function (sel) { return this.elements.some((el) => matchesPseudo(el, sel)); };
      MiniJq.prototype.hasClass = function (cls) { return this.elements.some((el) => el.classList?.contains(cls)); };
      MiniJq.prototype.addClass = function (cls) {
        const list = String(cls || '').split(/\s+/).filter(Boolean);
        this.elements.forEach((el) => el.classList?.add(...list));
        return this;
      };
      MiniJq.prototype.removeClass = function (cls) {
        const list = String(cls || '').split(/\s+/).filter(Boolean);
        this.elements.forEach((el) => el.classList?.remove(...list));
        return this;
      };
      MiniJq.prototype.toggleClass = function (cls, state) {
        const list = String(cls || '').split(/\s+/).filter(Boolean);
        this.elements.forEach((el) => list.forEach((c) => {
          if (state === undefined) el.classList?.toggle(c);
          else el.classList?.toggle(c, Boolean(state));
        }));
        return this;
      };
      MiniJq.prototype.attr = function (name, val) {
        if (typeof name === 'object' && name) {
          this.elements.forEach((el) => Object.entries(name).forEach(([k, v]) => el.setAttribute?.(k, String(v))));
          return this;
        }
        if (val === undefined) return this.elements[0]?.getAttribute?.(name) ?? undefined;
        this.elements.forEach((el) => { if (val === null) el.removeAttribute?.(name); else el.setAttribute?.(name, String(val)); });
        return this;
      };
      MiniJq.prototype.removeAttr = function (name) { this.elements.forEach((el) => el.removeAttribute?.(name)); return this; };
      MiniJq.prototype.prop = function (name, val) {
        if (val === undefined) return this.elements[0]?.[name];
        this.elements.forEach((el) => { if (el) el[name] = val; });
        return this;
      };
      MiniJq.prototype.val = function (val) {
        if (val === undefined) return this.elements[0]?.value ?? '';
        this.elements.forEach((el) => { if (el && 'value' in el) el.value = String(val); });
        return this;
      };
      MiniJq.prototype.text = function (val) {
        if (val === undefined) return this.elements.map((el) => el.textContent || '').join('');
        this.elements.forEach((el) => { if (el) el.textContent = String(val); });
        return this;
      };
      MiniJq.prototype.html = function (val) {
        if (val === undefined) return this.elements[0]?.innerHTML ?? '';
        this.elements.forEach((el) => { if (el) el.innerHTML = String(val); });
        return this;
      };
      MiniJq.prototype.empty = function () { this.elements.forEach((el) => { if (el) el.innerHTML = ''; }); return this; };
      MiniJq.prototype.remove = function () { this.elements.forEach((el) => el.remove?.()); return this; };
      MiniJq.prototype.replaceWith = function (content) {
        this.elements.forEach((el, idx) => {
          if (!el.parentNode) return;
          const nodes = idx === 0 ? toNodes(content) : toNodes(content).map((n) => n.cloneNode(true));
          el.replaceWith(...nodes);
        });
        return this;
      };
      MiniJq.prototype.append = function (content) {
        this.elements.forEach((el, idx) => {
          const nodes = idx === 0 ? toNodes(content) : toNodes(content).map((n) => n.cloneNode(true));
          nodes.forEach((n) => el.appendChild?.(n));
        });
        return this;
      };
      MiniJq.prototype.prepend = function (content) {
        this.elements.forEach((el, idx) => {
          const nodes = idx === 0 ? toNodes(content) : toNodes(content).map((n) => n.cloneNode(true));
          for (let i = nodes.length - 1; i >= 0; i--) el.insertBefore?.(nodes[i], el.firstChild);
        });
        return this;
      };
      MiniJq.prototype.before = function (content) {
        this.elements.forEach((el) => { if (el.parentNode) toNodes(content).forEach((n) => el.parentNode.insertBefore(n, el)); });
        return this;
      };
      MiniJq.prototype.after = function (content) {
        this.elements.forEach((el) => {
          if (!el.parentNode) return;
          const ref = el.nextSibling;
          toNodes(content).forEach((n) => el.parentNode.insertBefore(n, ref));
        });
        return this;
      };
      MiniJq.prototype.appendTo = function (target) { new MiniJq(target).append(this); return this; };
      MiniJq.prototype.css = function (k, v) {
        if (typeof k === 'string' && v === undefined) {
          const el = this.elements[0];
          return el ? (getComputedStyle(el).getPropertyValue(k) || el.style[k] || '') : '';
        }
        const entries = typeof k === 'object' ? Object.entries(k) : [[k, v]];
        this.elements.forEach((el) => {
          if (!el || !el.style) return;
          entries.forEach(([prop, rawVal]) => {
            if (rawVal === undefined) return;
            const cssVal = typeof rawVal === 'number' && !UNITLESS_CSS.has(prop) ? rawVal + 'px' : String(rawVal);
            if (prop.startsWith('--')) el.style.setProperty(prop, cssVal);
            else el.style[prop] = cssVal;
          });
        });
        return this;
      };
      MiniJq.prototype.show = function () {
        this.elements.forEach((el) => {
          if (!el || !el.style) return;
          const bucket = getEventBucket(el);
          if (el.style.display === 'none') el.style.display = bucket.prevDisplay || '';
          if (el.isConnected && getComputedStyle(el).display === 'none') el.style.display = bucket.prevDisplay || 'block';
        });
        return this;
      };
      MiniJq.prototype.hide = function () {
        this.elements.forEach((el) => {
          if (!el || !el.style) return;
          const bucket = getEventBucket(el);
          if (el.style.display && el.style.display !== 'none') bucket.prevDisplay = el.style.display;
          else if (el.isConnected) {
            const cur = getComputedStyle(el).display;
            if (cur && cur !== 'none') bucket.prevDisplay = cur;
          }
          el.style.display = 'none';
        });
        return this;
      };
      MiniJq.prototype.toggle = function (state) {
        this.elements.forEach((el) => {
          const $one = wrap([el]);
          const showIt = state === undefined ? $one.is(':hidden') : Boolean(state);
          if (showIt) $one.show(); else $one.hide();
        });
        return this;
      };
      MiniJq.prototype.fadeIn = function () { return this.show(); };
      MiniJq.prototype.fadeOut = function (_ms, cb) { this.hide(); if (typeof cb === 'function') cb(); return this; };
      MiniJq.prototype.animate = function (_props, _ms, cb) { if (typeof cb === 'function') cb(); return this; };
      MiniJq.prototype.stop = function () { return this; };
      MiniJq.prototype.focus = function () { this.elements[0]?.focus?.(); return this; };
      MiniJq.prototype.blur = function () { this.elements[0]?.blur?.(); return this; };
      MiniJq.prototype.scrollTop = function (v) {
        if (v === undefined) return this.elements[0]?.scrollTop || 0;
        this.elements.forEach((el) => { if (el) el.scrollTop = Number(v) || 0; });
        return this;
      };
      MiniJq.prototype.scrollLeft = function (v) {
        if (v === undefined) return this.elements[0]?.scrollLeft || 0;
        this.elements.forEach((el) => { if (el) el.scrollLeft = Number(v) || 0; });
        return this;
      };
      MiniJq.prototype.not = function (sel) { return wrap(this.elements.filter((el) => !matchesPseudo(el, sel))); };
      MiniJq.prototype.outerWidth = function () { return this.elements[0]?.offsetWidth || 0; };
      MiniJq.prototype.outerHeight = function () { return this.elements[0]?.offsetHeight || 0; };
      MiniJq.prototype.data = function (key, val) {
        if (val === undefined) {
          const el = this.elements[0];
          if (!el) return undefined;
          const bucket = getEventBucket(el);
          if (key in bucket.data) return bucket.data[key];
          return el.dataset?.[key];
        }
        this.elements.forEach((el) => { getEventBucket(el).data[key] = val; });
        return this;
      };
      MiniJq.prototype.removeData = function (key) {
        this.elements.forEach((el) => { delete getEventBucket(el).data[key]; });
        return this;
      };
      MiniJq.prototype.draggable = function (arg) {
        if (arg === 'destroy') return this;
        this.elements.forEach((el) => { getEventBucket(el).data['ui-draggable'] = true; });
        return this;
      };
      MiniJq.prototype.on = function (eventsStr, selOrFn, fnMaybe) {
        const hasDelegate = typeof selOrFn === 'string';
        const selector = hasDelegate ? selOrFn : null;
        const handler = hasDelegate ? fnMaybe : selOrFn;
        if (typeof handler !== 'function') return this;
        const evTokens = String(eventsStr || '').split(/\s+/).filter(Boolean);
        this.elements.forEach((el) => {
          const bucket = getEventBucket(el);
          evTokens.forEach((tok) => {
            const [type, ns = ''] = tok.split('.');
            const listener = (nativeEv) => {
              if (selector) {
                const match = nativeEv.target?.closest?.(selector);
                if (!match || !el.contains(match)) return;
                handler.call(match, nativeEv);
              } else {
                handler.call(el, nativeEv);
              }
            };
            el.addEventListener?.(type, listener);
            bucket.events.push({ type, ns, listener, orig: handler, selector });
          });
        });
        return this;
      };
      MiniJq.prototype.off = function (eventsStr, selOrFn) {
        const tokens = eventsStr ? String(eventsStr).split(/\s+/).filter(Boolean) : [null];
        const selFilter = typeof selOrFn === 'string' ? selOrFn : null;
        const fnFilter = typeof selOrFn === 'function' ? selOrFn : null;
        this.elements.forEach((el) => {
          const bucket = getEventBucket(el);
          bucket.events = bucket.events.filter((rec) => {
            const matchTok = tokens.some((tok) => {
              if (tok === null) return true;
              const [type, ns = ''] = tok.split('.');
              if (ns && rec.ns !== ns) return false;
              if (type && rec.type !== type) return false;
              return true;
            });
            const matchExtra = (!selFilter || rec.selector === selFilter) && (!fnFilter || rec.orig === fnFilter);
            if (matchTok && matchExtra) {
              el.removeEventListener?.(rec.type, rec.listener);
              return false;
            }
            return true;
          });
        });
        return this;
      };
      MiniJq.prototype.trigger = function (evName) {
        this.elements.forEach((el) => {
          if (evName === 'click' && typeof el.click === 'function') { el.click(); return; }
          el.dispatchEvent?.(new Event(evName, { bubbles: true, cancelable: true }));
        });
        return this;
      };
      window.$ = window.jQuery = MiniJq;
  `;
}

function buildOfflineMediaAndFetchScript() {
  return String.raw`
      // ---------- Offline Playable Audio WAV Synthesizer & Smart Fallback ----------
      const toneUriCache = new Map();
      function createSynthesizedWavDataUri(seedText) {
        let h = 2166136261;
        const s = String(seedText || 'wuwa');
        for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
        const notes = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25];
        const baseFreq = notes[(h >>> 0) % notes.length];
        if (toneUriCache.has(baseFreq)) return toneUriCache.get(baseFreq);
        const sampleRate = 8000;
        const seconds = 6;
        const numSamples = sampleRate * seconds;
        const buffer = new ArrayBuffer(44 + numSamples * 2);
        const view = new DataView(buffer);
        const writeStr = (off, str) => { for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i)); };
        writeStr(0, 'RIFF'); view.setUint32(4, 36 + numSamples * 2, true);
        writeStr(8, 'WAVE'); writeStr(12, 'fmt ');
        view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
        view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * 2, true);
        view.setUint16(32, 2, true); view.setUint16(34, 16, true);
        writeStr(36, 'data'); view.setUint32(40, numSamples * 2, true);
        for (let i = 0; i < numSamples; i++) {
          const t = i / sampleRate;
          const env = Math.min(1, t / 0.15) * Math.min(1, (seconds - t) / 0.25);
          const wave = 0.55 * Math.sin(2 * Math.PI * baseFreq * t) + 0.3 * Math.sin(2 * Math.PI * baseFreq * 1.5 * t);
          view.setInt16(44 + i * 2, Math.round(wave * env * 2200), true);
        }
        const bytes = new Uint8Array(buffer);
        let bin = '';
        for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
        const uri = 'data:audio/wav;base64,' + btoa(bin);
        toneUriCache.set(baseFreq, uri);
        return uri;
      }

      const NativeAudio = window.Audio;
      function wrapAudioElement(el) {
        if (!el || el.__pvWrapped) return el;
        el.__pvWrapped = true;
        const desc = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'src');
        el.addEventListener('error', (ev) => {
          const curSrc = el.getAttribute('src') || '';
          if (curSrc && !curSrc.startsWith('data:audio/')) {
            ev.stopImmediatePropagation();
            const fallbackUri = createSynthesizedWavDataUri(curSrc);
            if (desc?.set) desc.set.call(el, fallbackUri);
            else el.setAttribute('src', fallbackUri);
            el.load();
            if (!el.paused) el.play().catch(() => {});
          }
        }, true);
        if (desc?.set && desc?.get) {
          Object.defineProperty(el, 'src', {
            configurable: true,
            get() { return desc.get.call(this); },
            set(val) {
              const s = String(val || '');
              const target = (previewSourceMode === 'offline' && s && !s.startsWith('data:'))
                ? createSynthesizedWavDataUri(s)
                : s;
              desc.set.call(this, target);
            },
          });
        }
        return el;
      }
      window.Audio = function (src) {
        const el = wrapAudioElement(new NativeAudio());
        if (src) el.src = src;
        return el;
      };
      const origCreateElement = document.createElement.bind(document);
      document.createElement = function (tag, opts) {
        const el = origCreateElement(tag, opts);
        if (String(tag || '').toLowerCase() === 'audio') wrapAudioElement(el);
        return el;
      };

      // ---------- Offline Fetch Fallback for Remote Manifests & CG Images ----------
      const nativeFetch = typeof window.fetch === 'function' ? window.fetch.bind(window) : null;
      function makeMockCgSvgResponse(url) {
        const decoded = decodeURIComponent(String(url || '').split('?')[0]);
        const parts = decoded.split('/').slice(-4);
        const label = parts.join(' · ') || 'CG 预览图';
        const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360">' +
          '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#1a243b"/><stop offset="55%" stop-color="#2b4270"/><stop offset="100%" stop-color="#182032"/></linearGradient></defs>' +
          '<rect width="640" height="360" fill="url(#g)"/><circle cx="510" cy="90" r="85" fill="rgba(125,211,252,0.16)"/>' +
          '<circle cx="150" cy="270" r="110" fill="rgba(99,102,241,0.15)"/>' +
          '<text x="320" y="172" text-anchor="middle" fill="#e2e8f0" font-family="sans-serif" font-size="20" font-weight="600">' + label.replace(/[<>&"]/g, '') + '</text>' +
          '<text x="320" y="206" text-anchor="middle" fill="#94a3b8" font-family="sans-serif" font-size="13">离线图鉴示例图</text></svg>';
        const blob = new Blob([svg], { type: 'image/svg+xml' });
        return new Response(blob, {
          status: 200,
          headers: { 'content-type': 'image/svg+xml', 'content-length': String(blob.size) },
        });
      }
      function makeJsonResp(obj) {
        return new Response(JSON.stringify(obj), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      window.fetch = async function (input, init) {
        const url = typeof input === 'string' ? input : String(input?.url || '');
        const isKnownMockEndpoint =
          url.includes('cg_map.json') || url.includes('emoji_map.json') ||
          url.includes('r2_manifest.json') || url.includes('wuwaimages.dpdns.org/');
        if (previewSourceMode !== 'offline' && nativeFetch && !url.startsWith('file:///offline-preview/')) {
          try {
            const res = await nativeFetch(input, init);
            if (res.ok || !isKnownMockEndpoint) return res;
          } catch (err) {
            if (init?.signal?.aborted) throw err;
            if (!isKnownMockEndpoint) throw err;
          }
        }
        if (url.includes('cg_map.json')) {
          const curMap = mvuData?.stat_data?.插图系统 || { version: 'preview', 编号上限: 2, 角色: {}, 场景: { SFW: [], NSFW: [] } };
          return makeJsonResp(curMap);
        }
        if (url.includes('emoji_map.json')) {
          return makeJsonResp({ version: 'embedded_v1', baseUrl: 'https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/', groups: [] });
        }
        if (url.includes('r2_manifest.json')) {
          return makeJsonResp({ schemaVersion: 2, version: '2.0-curated', catalogHash: '' });
        }
        if (url.includes('wuwaimages.dpdns.org/')) {
          return makeMockCgSvgResponse(url);
        }
        if (nativeFetch) return nativeFetch(input, init);
        return new Response('', { status: 404 });
      };
  `;
}

function buildWorkbenchHtml({ bundleCode, bundleSizeKb, localAssetsReady }) {
  const mockData = createPreviewMockDataBundle();
  const safeBundleJson = JSON.stringify(bundleCode).replace(/</g, '\\u003c');
  const safeMockDataJson = JSON.stringify(mockData).replace(/</g, '\\u003c');
  const safeScenesJson = JSON.stringify(PREVIEW_SCENES).replace(/</g, '\\u003c');
  const mockAiSource = buildMockAiResponse.toString().replace(/<\/(script)/gi, '<\\/$1');

  return String.raw`<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>终端离线预览工作台 · WuWa V2</title>
  <style>${PREVIEW_HOST_CSS}</style>
</head>
<body>
  <header class="pv-topbar" aria-label="开发者预览工具栏">
    <div class="pv-topbar-left">
      <span>终端离线预览</span>
      <span class="pv-badge" id="pv-vp-badge">桌面浮窗</span>
      <button type="button" class="pv-badge is-ok" id="pv-error-badge" title="点击查看运行时诊断与 MVU 状态">0 错误</button>
    </div>
    <div class="pv-topbar-right">
      <button type="button" class="dock-btn" id="pv-toggle-theme">切换深色</button>
      <div class="pv-seg pv-vp-only-wide" role="group" aria-label="视口切换">
        <button type="button" class="pv-seg-btn is-active" id="pv-vp-desktop">桌面</button>
        <button type="button" class="pv-seg-btn" id="pv-vp-mobile">手机</button>
      </div>
      <button type="button" class="dock-btn" id="pv-inspect-overlays">浮层/设置巡检</button>
      <button type="button" class="dock-btn" id="pv-reload-runtime">热重载</button>
      <button type="button" class="dock-btn danger" id="pv-reload-3x">3次热重载自检</button>
    </div>
  </header>

  <nav class="pv-viewbar" aria-label="快速跳转终端页面">
    <span class="pv-view-lbl">页面跳转</span>
    <button type="button" class="pv-nav-btn is-active" data-pv-jump="home">首页</button>
    <button type="button" class="pv-nav-btn" data-pv-jump="feixun">飞讯</button>
    <button type="button" class="pv-nav-btn" data-pv-jump="cg">CG图鉴</button>
    <button type="button" class="pv-nav-btn" data-pv-jump="discover">发现</button>
    <button type="button" class="pv-nav-btn" data-pv-jump="moments">好友动态</button>
    <button type="button" class="pv-nav-btn" data-pv-jump="forum">索拉论坛</button>
    <button type="button" class="pv-nav-btn" data-pv-jump="bounty">地区委托</button>
    <button type="button" class="pv-nav-btn" data-pv-jump="oracle">故事神鱼</button>
    <button type="button" class="pv-nav-btn" data-pv-jump="radio">先约电台</button>
    <button type="button" class="pv-nav-btn" data-pv-jump="me">我</button>
    <button type="button" class="pv-nav-btn" data-pv-jump="settings">设置</button>
  </nav>

  <div id="preview-toastr-stack"></div>

  <aside class="st-mock-dock" id="pv-inspector-dock" aria-label="仿真宿主控制台">
    <h2>开发者仿真与诊断面板</h2>
    <div class="dock-meta">
      内嵌源码：<code>terminal/index.js</code>（自包含 ${bundleSizeKb} KB）
    </div>

    <div class="dock-sec">
      <div class="dock-sec-title"><span>运行健康诊断</span><span id="pv-lifecycle-status">初始化中...</span></div>
      <div class="dock-kpi-grid">
        <div class="dock-kpi"><span>主面板</span><b id="pv-kpi-panels">0</b></div>
        <div class="dock-kpi"><span>弹窗层</span><b id="pv-kpi-modals">0</b></div>
        <div class="dock-kpi" id="pv-kpi-err-box"><span>错误数</span><b id="pv-kpi-errors">0</b></div>
      </div>
      <div class="dock-meta" id="pv-dom-health">悬浮球：0 ｜ 样式表：0 ｜ Audio：0</div>
      <div class="dock-meta" id="pv-perf-metrics">DOM 节点：0（全页 0）｜ 最近切页耗时：-</div>
      <pre class="dock-pre" id="pv-selftest-log" style="display:none;"></pre>
      <pre class="dock-pre" id="pv-error-log" style="display:none;"></pre>
    </div>

    <div class="dock-sec">
      <div class="dock-sec-title"><span>场景、后日谈与音源控制</span></div>
      <div class="dock-row">
        <button type="button" class="dock-btn" data-scene="jinzhou">今州夜茶</button>
        <button type="button" class="dock-btn" data-scene="rain">黑海岸夜雨</button>
        <button type="button" class="dock-btn" data-scene="battle">黎那汐塔激战</button>
      </div>
      <div class="dock-row">
        <button type="button" class="dock-btn primary" id="pv-sim-gen-ended">模拟 AI 回复 (+1楼)</button>
        <button type="button" class="dock-btn" id="pv-toggle-postlude">后日谈：已开启</button>
        <button type="button" class="dock-btn" id="pv-toggle-asset-source">音源检测中</button>
      </div>
      <div class="dock-meta" id="pv-scene-readout"></div>
    </div>

    <div class="dock-sec">
      <div class="dock-sec-title"><span>宿主聊天框（#send_textarea）</span></div>
      <textarea id="send_textarea" class="dock-textarea" placeholder="在此输入文本，或测试快捷键隔离 / 委托填入话术..."></textarea>
      <div class="dock-meta" id="pv-key-status">等待按键测试...</div>
    </div>

    <div class="dock-sec">
      <div class="dock-sec-title"><span>MVU stat_data 实时检查</span><button type="button" class="dock-btn" id="pv-refresh-mvu">刷新</button></div>
      <pre class="dock-pre" id="pv-mvu-json">{}</pre>
    </div>

    <div class="dock-sec">
      <div class="dock-sec-title"><span>最近 AI 请求（generateRaw）</span></div>
      <div class="dock-meta" id="pv-payload-audit">尚未触发 AI 请求</div>
      <pre class="dock-pre" id="pv-payload-json">{}</pre>
    </div>
  </aside>

  <main class="st-mock-chat-wrap" id="chat" aria-label="模拟酒馆对话楼层"></main>

  <script>
    (function setupTerminalPreviewWorkbench() {
      const nativeSetInterval = window.setInterval.bind(window);
      const nativeClearInterval = window.clearInterval.bind(window);
      const nativeSetTimeout = window.setTimeout.bind(window);
      const nativeClearTimeout = window.clearTimeout.bind(window);
      const trackedIntervals = new Set();
      const trackedTimeouts = new Set();
      window.setInterval = function (fn, ms, ...args) {
        const id = nativeSetInterval(fn, ms, ...args);
        trackedIntervals.add(id);
        return id;
      };
      window.clearInterval = function (id) {
        trackedIntervals.delete(id);
        return nativeClearInterval(id);
      };
      window.setTimeout = function (fn, ms, ...args) {
        let id;
        const wrapped = typeof fn === 'function'
          ? (...cbArgs) => { trackedTimeouts.delete(id); return fn(...cbArgs); }
          : fn;
        id = nativeSetTimeout(wrapped, ms, ...args);
        trackedTimeouts.add(id);
        return id;
      };
      window.clearTimeout = function (id) {
        trackedTimeouts.delete(id);
        return nativeClearTimeout(id);
      };

      // Non-blocking FontAwesome stylesheet load (zero inline onload handler)
      try {
        const fa = document.createElement('link');
        fa.rel = 'stylesheet';
        fa.href = 'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.2/css/all.min.css';
        fa.crossOrigin = 'anonymous';
        fa.referrerPolicy = 'no-referrer';
        document.head.appendChild(fa);
      } catch {}

      const runtimeErrors = [];
      function recordRuntimeError(source, detail) {
        const msg = '[' + new Date().toLocaleTimeString() + ' ' + source + '] ' + String(detail || '未知错误');
        runtimeErrors.unshift(msg);
        if (runtimeErrors.length > 30) runtimeErrors.length = 30;
        refreshHealthDiagnostics();
      }
      window.addEventListener('error', (ev) => {
        recordRuntimeError('window.error', ev?.error?.stack || ev?.message || '脚本异常');
      });
      window.addEventListener('unhandledrejection', (ev) => {
        recordRuntimeError('unhandledrejection', ev?.reason?.stack || ev?.reason?.message || String(ev?.reason || 'Promise拒绝'));
      });
      const origConsoleError = console.error.bind(console);
      console.error = function (...args) {
        origConsoleError(...args);
        const joined = args.map((a) => (a && a.stack ? a.stack : typeof a === 'object' ? JSON.stringify(a) : String(a))).join(' ');
        if (!joined.includes('[Preview')) recordRuntimeError('console.error', joined);
      };

      const LOCAL_ASSETS_READY = ${JSON.stringify(localAssetsReady)};
      const REMOTE_R2_BASE = 'https://wuwaimages.dpdns.org/radio/';
      const canUseLocalRadio = LOCAL_ASSETS_READY && (window.location.protocol === 'file:' || window.location.pathname.includes('/dist_card/'));
      const LOCAL_RADIO_BASE = canUseLocalRadio ? new URL('../dist_r2/radio/', window.location.href).href : '';
      const RADIO_CFG_KEY = 'wuwa_radio_config_v2';
      let previewSourceMode = canUseLocalRadio ? 'local' : 'offline';

      function applyPreviewRadioBase(mode) {
        previewSourceMode = mode;
        let prev = {};
        try { prev = JSON.parse(localStorage.getItem(RADIO_CFG_KEY) || '{}') || {}; } catch { prev = {}; }
        const r2BaseUrl = mode === 'local' && LOCAL_RADIO_BASE
          ? LOCAL_RADIO_BASE
          : mode === 'r2'
            ? REMOTE_R2_BASE
            : 'file:///offline-preview/';
        const next = { autoBgmEnabled: false, autoBgmInterval: 4, volume: 0.85, ...prev, mediaSource: 'r2', r2BaseUrl };
        try { localStorage.setItem(RADIO_CFG_KEY, JSON.stringify(next)); } catch {}
        const btn = document.getElementById('pv-toggle-asset-source');
        if (btn) {
          btn.textContent = mode === 'offline' ? '音源：离线合成' : mode === 'local' ? '音源：本地资源' : '音源：线上 R2';
        }
        return next;
      }

      ${buildMiniJqScript()}
      ${buildOfflineMediaAndFetchScript()}

      // ---------- toastr ----------
      function pushToast(type, msg, title) {
        const stack = document.getElementById('preview-toastr-stack');
        if (!stack) return;
        const node = document.createElement('div');
        node.className = 'preview-toast';
        node.textContent = (title ? '[' + title + '] ' : '') + String(msg || '') + ' (' + type + ')';
        stack.appendChild(node);
        setTimeout(() => node.remove(), 3400);
      }
      window.toastr = {
        info: (m, t) => pushToast('info', m, t),
        success: (m, t) => pushToast('success', m, t),
        warning: (m, t) => pushToast('warning', m, t),
        error: (m, t) => pushToast('error', m, t),
      };

      // ---------- Event Bus & Mock State ----------
      const eventBus = new Map();
      window.tavern_events = {
        CHAT_CHANGED: 'chat_id_changed',
        GENERATION_ENDED: 'generation_ended',
        CHAT_COMPLETION_SETTINGS_READY: 'chat_completion_settings_ready',
        MESSAGE_SWIPED: 'message_swiped',
        MESSAGE_EDITED: 'message_edited',
        MESSAGE_DELETED: 'message_deleted',
        MESSAGE_SWIPE_DELETED: 'message_swipe_deleted',
      };
      window.iframe_events = { GENERATION_ENDED: 'iframe_generation_ended' };
      window.eventOn = function (name, handler) {
        if (!eventBus.has(name)) eventBus.set(name, new Set());
        eventBus.get(name).add(handler);
        return { stop: () => eventBus.get(name)?.delete(handler) };
      };
      window.eventRemoveListener = function (name, handler) { eventBus.get(name)?.delete(handler); };
      window.eventEmit = function (name, ...args) {
        const set = eventBus.get(name);
        if (!set) return;
        for (const fn of Array.from(set)) {
          try { fn(...args); } catch (err) { console.error('[Preview eventEmit]', err); }
        }
      };

      const SCENES = ${safeScenesJson};
      const MOCK_BUNDLE = ${safeMockDataJson};
      let curSceneKey = 'jinzhou';
      let isPostludeMode = true;
      const chatFloors = structuredClone(MOCK_BUNDLE.INITIAL_FLOORS);
      const MOCK_WORLDBOOK = structuredClone(MOCK_BUNDLE.MOCK_WORLDBOOK);
      const chatVars = structuredClone(MOCK_BUNDLE.INITIAL_CHAT_VARS);
      const globalVars = { fx_theme_mode: 'light' };
      try { localStorage.setItem('cg_gallery_theme', 'light'); } catch {}

      function buildMvuSnapshot() {
        const s = SCENES[curSceneKey] || SCENES.jinzhou;
        return {
          stat_data: {
            世界: { 当前时间: s.time, 所在地点: s.location, 天气: s.weather, 环境状态: s.mood, NPC漂泊者: { 是否存在: false, 性别: '女' } },
            剧情: { 战斗状态: curSceneKey === 'battle' ? '战斗中' : '非战斗', 剧情权重: 3200, 剧情显示: s.chapterDisplay, 是否为后日谈: isPostludeMode, 主线进度: { 当前章节: s.chapter, 当前事件: s.chapterTitle } },
            玩家: { 是否是漂泊者: true, 性别: '女', 贝币: 285000, _贝币账本: ['[6月15日 20:50] 转账给守岸人(带一份今州桂花糕) | -2,000贝币 | 终端已扣款'], 身份与额外设定: '失忆苏醒的漂泊者，近期常驻今州与黑海岸往返联络。', 物品栏: { 糖醋里脊: { 数量: 2, 描述: '攀花饭馆招牌菜', 类型: '食物' } }, 资产: { 今州旧居钥匙: '城南小院一处' }, 信物: { 星海共鸣石: '守岸人赠予的微光信物' } },
            角色: structuredClone(MOCK_BUNDLE.ROLES_TEMPLATE),
            女性角色: structuredClone(MOCK_BUNDLE.FEMALE_ROLES_TEMPLATE),
            _storyState: { majorVerIdx: 0, partIdx: 0, isPostScript: isPostludeMode },
            指令: { 推进剧情: false, 跳转版本: null, 跳转版本_选项: null, 修改后日谈模式为: null, 重置高潮计数_角色名: null },
          },
        };
      }

      let mvuData = buildMvuSnapshot();
      applyPreviewRadioBase(previewSourceMode);

      function renderMvuInspector() {
        const pre = document.getElementById('pv-mvu-json');
        if (!pre) return;
        const sd = mvuData?.stat_data || {};
        const compact = {
          世界: sd.世界,
          剧情: sd.剧情,
          玩家: { 贝币: sd.玩家?.贝币, _贝币账本: sd.玩家?._贝币账本, 物品栏: sd.玩家?.物品栏 },
          角色好感摘要: Object.fromEntries(Object.entries(sd.女性角色 || {}).map(([k, v]) => [k, v.好感度])),
        };
        pre.textContent = JSON.stringify(compact, null, 2);
      }

      function resolveTargetBucket(opts) {
        if (opts?.type === 'global') return globalVars;
        if (opts?.type === 'message') return mvuData;
        return chatVars;
      }

      window.Mvu = {
        events: { VARIABLE_UPDATE_ENDED: 'mvu_variable_update_ended' },
        getMvuData: () => structuredClone(mvuData),
        replaceMvuData: async (next) => {
          if (next) mvuData = structuredClone(next);
          renderMvuInspector();
        },
      };
      window.waitGlobalInitialized = async () => true;
      window.getVariables = (opts) => resolveTargetBucket(opts);
      window.insertOrAssignVariables = async (patch, opts) => {
        const target = resolveTargetBucket(opts);
        Object.assign(target, patch || {});
        if (opts?.type === 'message') renderMvuInspector();
        return target;
      };
      window.updateVariablesWith = async (updater, opts) => {
        const target = resolveTargetBucket(opts);
        const next = updater(target);
        if (next && typeof next === 'object' && next !== target) Object.assign(target, next);
        if (opts?.type === 'message') renderMvuInspector();
        return target;
      };
      window.replaceVariables = async (next, opts) => {
        const target = resolveTargetBucket(opts);
        Object.keys(target).forEach((k) => delete target[k]);
        Object.assign(target, next || {});
        if (opts?.type === 'message') renderMvuInspector();
      };
      window.deleteVariable = async (key, opts) => {
        const target = resolveTargetBucket(opts);
        delete target[key];
        if (opts?.type === 'message') renderMvuInspector();
      };

      window.getLastMessageId = () => chatFloors.length - 1;
      window.getChatMessages = (range) => {
        const list = chatFloors.map((m) => ({
          message_id: m.message_id,
          role: m.is_user ? 'user' : 'assistant',
          is_user: m.is_user,
          name: m.name,
          message: m.mes,
          mes: m.mes,
          data: m.data || {},
        }));
        if (range === -1 || range === '-1') return list.slice(-1);
        if (typeof range === 'number') return list[range] ? [list[range]] : [];
        if (typeof range === 'string' && range.includes('-')) {
          const [a, b] = range.split('-').map((n) => parseInt(n, 10));
          return list.filter((x) => x.message_id >= a && x.message_id <= b);
        }
        return list;
      };
      window.setChatMessages = async (items) => {
        if (!Array.isArray(items)) return;
        items.forEach((it) => {
          const hit = chatFloors.find((f) => f.message_id === it.message_id);
          if (hit) {
            if (typeof it.message === 'string') hit.mes = it.message;
            if (it.data) hit.data = { ...(hit.data || {}), ...it.data };
          }
        });
        renderChatAndScene();
      };
      window.createChatMessages = async (items, opts) => {
        if (!Array.isArray(items)) return;
        const created = items.map((it) => ({
          message_id: 0,
          is_user: it.role === 'user',
          name: it.name || (it.role === 'user' ? '漂泊者' : '系统'),
          mes: String(it.message || ''),
          data: it.data || {},
        }));
        const insertBefore = opts?.insert_before;
        if (typeof insertBefore === 'number' && insertBefore >= 0 && insertBefore < chatFloors.length) {
          chatFloors.splice(insertBefore, 0, ...created);
        } else {
          chatFloors.push(...created);
        }
        chatFloors.forEach((f, idx) => { f.message_id = idx; });
        renderChatAndScene();
      };
      window.deleteChatMessages = async () => {};

      window.getCharWorldbookNames = () => ({ primary: 'WuWa_Mock_World', additional: [] });
      window.getWorldbookNames = () => ['WuWa_Mock_World'];
      window.getWorldbook = async () => structuredClone(MOCK_WORLDBOOK);
      window.updateWorldbookWith = async (_name, fn) => {
        const next = fn(MOCK_WORLDBOOK);
        if (Array.isArray(next)) { MOCK_WORLDBOOK.length = 0; MOCK_WORLDBOOK.push(...next); }
      };
      window.injectPrompts = () => {};
      window.uninjectPrompts = () => {};
      window.EjsTemplate = {
        prepareContext: async () => ({}),
        evalTemplate: async (tpl) => String(tpl || '').replace(/<%[\s\S]*?%>/g, '').trim(),
      };

      const buildMockAiResponse = ${mockAiSource};
      window.generateRaw = async function (config) {
        const clone = JSON.parse(JSON.stringify(config || {}));
        window.__PREVIEW_LAST_AI_PAYLOAD__ = clone;
        const text = JSON.stringify(clone);
        const hasWbLeak = text.includes('WORLDBOOK_SENTINEL_SECRET');
        const hasEarlyLeak = text.includes('FLOOR_0_SENTINEL') || text.includes('FLOOR_1_SENTINEL') || text.includes('FLOOR_2_SENTINEL');
        const auditEl = document.getElementById('pv-payload-audit');
        const preEl = document.getElementById('pv-payload-json');
        if (auditEl) {
          auditEl.innerHTML =
            '<span class="' + (hasWbLeak ? 'dock-badge-err' : 'dock-badge-ok') + '">' +
            (hasWbLeak ? '✗ 检测到世界书机密泄露' : '✓ 机密隔离正常') +
            '</span> · <span class="' + (hasEarlyLeak ? 'dock-badge-err' : 'dock-badge-ok') + '">' +
            (hasEarlyLeak ? '✗ 包含早期楼层' : '✓ 上下文范围受控') + '</span>';
        }
        if (preEl) preEl.textContent = JSON.stringify(clone, null, 2);
        return buildMockAiResponse(clone, {
          sceneLabel: SCENES[curSceneKey]?.label || '日常',
          chatFloorsCount: chatFloors.length,
        });
      };

      window.SillyTavern = {
        getContext: () => ({
          chat: chatFloors,
          characters: [{ name: '鸣潮群像测试卡', avatar: '' }],
          characterId: 0,
          groupId: '',
          name1: '漂泊者',
          name2: '守岸人',
          chatId: 'preview-chat-001',
          mainApi: 'openai',
          chatCompletionSettings: { chat_completion_source: 'makersuite', makersuite_model: 'gemini-2.5-pro' },
          generateRaw: window.generateRaw,
        }),
      };
      window.TavernHelper = {
        getVariables: window.getVariables,
        insertOrAssignVariables: window.insertOrAssignVariables,
        updateVariablesWith: window.updateVariablesWith,
        replaceVariables: window.replaceVariables,
        deleteVariable: window.deleteVariable,
        getChatMessages: window.getChatMessages,
        setChatMessages: window.setChatMessages,
        createChatMessages: window.createChatMessages,
        deleteChatMessages: window.deleteChatMessages,
        getLastMessageId: window.getLastMessageId,
        generateRaw: window.generateRaw,
        getCharWorldbookNames: window.getCharWorldbookNames,
        getWorldbookNames: window.getWorldbookNames,
        getWorldbook: window.getWorldbook,
        updateWorldbookWith: window.updateWorldbookWith,
        getCharLorebooks: async () => ({ primary: 'WuWa_Mock_World', additional: [] }),
        getLorebookEntries: async () => structuredClone(MOCK_WORLDBOOK),
        injectPrompts: window.injectPrompts,
        uninjectPrompts: window.uninjectPrompts,
      };

      function renderChatAndScene() {
        const chatEl = document.getElementById('chat');
        if (chatEl) {
          chatEl.innerHTML = chatFloors
            .map((f) => '<div class="st-floor-card"><div class="st-floor-head"><span>#' + f.message_id + ' · ' + f.name + '</span><span>' + (f.is_user ? 'Player' : 'AI') + '</span></div><div>' + f.mes + '</div></div>')
            .join('');
        }
        const s = SCENES[curSceneKey];
        const ro = document.getElementById('pv-scene-readout');
        if (ro) ro.textContent = '时间：' + s.time + ' ｜ 地点：' + s.location + ' ｜ 楼层：' + chatFloors.length;
        renderMvuInspector();
      }
      renderChatAndScene();

      // ---------- Health Diagnostics & View Navigation ----------
      let lastRouteSwitchLabel = '-';
      function getActiveRouteSignature() {
        const activeIds = [];
        document.querySelectorAll('#fx-main-panel .fx-view.active, #fx-main-panel .fx-radio-overlay.active').forEach((el) => {
          if (el.id) activeIds.push(el.id);
        });
        return activeIds.join(',');
      }
      function measureRouteSwitch(startTs, prevSig) {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            const nextSig = getActiveRouteSignature();
            if (!prevSig || nextSig !== prevSig) {
              lastRouteSwitchLabel = Math.max(0, performance.now() - startTs).toFixed(1) + ' ms';
              refreshHealthDiagnostics();
            }
          });
        });
      }
      document.addEventListener('click', (ev) => {
        const panel = document.getElementById('fx-main-panel');
        if (!panel || !panel.contains(ev.target)) return;
        const trigger = ev.target?.closest?.('.fx-bottom-tab, #fx-back-btn, [id^="fx-discover-open-"], [id^="fx-me-open-"], [data-open-fx-settings], [data-open-fx-api], .fx-contact-item, #fx-show-add-char');
        if (!trigger) return;
        measureRouteSwitch(performance.now(), getActiveRouteSignature());
      }, true);

      function refreshHealthDiagnostics() {
        const panels = document.querySelectorAll('#fx-main-panel').length;
        const openModals = document.querySelectorAll('.fx-modal.is-open, .fx-sheet-mask.is-open, .fx-dialog-mask.is-open, .fx-lightbox-mask.is-open, .fx-mom-modal-mask.is-open, .fx-mom-sheet-mask.is-open, #cg-viewer.open').length;
        const totalModals = document.querySelectorAll('.fx-modal').length;
        const balls = document.querySelectorAll('#fx-floating-ball').length;
        const styles = document.querySelectorAll('#fx-style').length;
        const audios = document.querySelectorAll('audio').length;
        const errCnt = runtimeErrors.length;
        const panelEl = document.getElementById('fx-main-panel');
        const panelDomCount = panelEl ? panelEl.querySelectorAll('*').length + 1 : 0;
        const docDomCount = document.querySelectorAll('*').length;

        const kp = document.getElementById('pv-kpi-panels');
        const km = document.getElementById('pv-kpi-modals');
        const ke = document.getElementById('pv-kpi-errors');
        const keb = document.getElementById('pv-kpi-err-box');
        const domH = document.getElementById('pv-dom-health');
        const perfEl = document.getElementById('pv-perf-metrics');
        const badge = document.getElementById('pv-error-badge');
        const errPre = document.getElementById('pv-error-log');

        if (kp) kp.textContent = String(panels);
        if (km) km.textContent = openModals + '/' + totalModals;
        if (ke) ke.textContent = String(errCnt);
        if (keb) keb.classList.toggle('is-err', errCnt > 0);
        if (domH) domH.textContent = '悬浮球：' + balls + ' ｜ 样式表：' + styles + ' ｜ Audio：' + audios;
        if (perfEl) perfEl.textContent = 'DOM 节点：' + panelDomCount + '（全页 ' + docDomCount + '）｜ 最近切页耗时：' + lastRouteSwitchLabel;
        if (badge) {
          badge.textContent = errCnt > 0 ? errCnt + ' 错误' : '0 错误';
          badge.classList.toggle('is-err', errCnt > 0);
          badge.classList.toggle('is-ok', errCnt === 0);
        }
        if (errPre) {
          errPre.style.display = errCnt > 0 ? 'block' : 'none';
          if (errCnt > 0) errPre.textContent = runtimeErrors.join('\n');
        }
      }

      function markNavActive(key) {
        document.querySelectorAll('[data-pv-jump]').forEach((btn) => {
          btn.classList.toggle('is-active', btn.getAttribute('data-pv-jump') === key);
        });
      }

      let jumpSeq = 0;
      function closeRadioBeforeJump(fallbackTab, seq, done) {
        const panel = document.getElementById('fx-main-panel');
        if (panel?.classList.contains('island-expanded')) {
          document.getElementById('islandBackdrop')?.click();
        }
        const radioView = document.getElementById('fx-view-radio');
        const radioSet = document.getElementById('fx-view-set-radio');
        const isRadioOpen = () => Boolean(
          radioView?.classList.contains('active') ||
          radioView?.classList.contains('is-exiting') ||
          radioSet?.classList.contains('active')
        );
        if (!isRadioOpen()) {
          done();
          return;
        }
        if (radioSet?.classList.contains('active')) {
          document.getElementById('fx-back-btn')?.click();
        }
        if (!radioView?.classList.contains('is-exiting')) {
          document.querySelector('#fx-bottom-tabs .fx-bottom-tab[data-root-tab="' + fallbackTab + '"]')?.click();
        }
        if (radioView?.classList.contains('active') && !radioView?.classList.contains('is-exiting')) {
          document.getElementById('fx-back-btn')?.click();
        }
        let checks = 0;
        const pollClosed = () => {
          if (seq !== jumpSeq) return;
          checks++;
          if (!isRadioOpen() || checks >= 20) {
            done();
            return;
          }
          if (checks % 4 === 0 && (radioSet?.classList.contains('active') || (radioView?.classList.contains('active') && !radioView?.classList.contains('is-exiting')))) {
            document.getElementById('fx-back-btn')?.click();
          }
          setTimeout(pollClosed, 25);
        };
        pollClosed();
      }

      function jumpToTerminalView(target) {
        markNavActive(target);
        const seq = ++jumpSeq;
        const panel = document.getElementById('fx-main-panel');
        if (target === 'home') {
          window.dispatchEvent(new CustomEvent('wuwa:terminal', { detail: { tab: 'home' } }));
          return;
        }
        if (!panel || getComputedStyle(panel).display === 'none') {
          window.dispatchEvent(new CustomEvent('wuwa:terminal', { detail: { tab: 'feixun' } }));
        }
        setTimeout(() => {
          if (seq !== jumpSeq) return;
          const clickTab = (tab) => document.querySelector('#fx-bottom-tabs .fx-bottom-tab[data-root-tab="' + tab + '"]')?.click();
          const runTargetJump = () => {
            if (seq !== jumpSeq) return;
            const routeT0 = performance.now();
            const prevSig = getActiveRouteSignature();
            if (target === 'feixun') {
              clickTab('feixun');
              setTimeout(() => {
                if (seq !== jumpSeq) return;
                const chatView = document.getElementById('fx-view-chat');
                const addView = document.getElementById('fx-view-add-char');
                if (chatView?.classList.contains('active') || addView?.classList.contains('active')) {
                  document.getElementById('fx-back-btn')?.click();
                }
                measureRouteSwitch(routeT0, prevSig);
              }, 30);
            } else if (target === 'cg') {
              clickTab('cg');
              measureRouteSwitch(routeT0, prevSig);
            } else if (target === 'discover') {
              clickTab('discover');
              measureRouteSwitch(routeT0, prevSig);
            } else if (target === 'moments' || target === 'forum' || target === 'bounty' || target === 'oracle' || target === 'radio') {
              clickTab('discover');
              setTimeout(() => {
                if (seq !== jumpSeq) return;
                document.getElementById('fx-discover-open-' + target)?.click();
                measureRouteSwitch(routeT0, prevSig);
              }, 40);
            } else if (target === 'me') {
              clickTab('me');
              measureRouteSwitch(routeT0, prevSig);
            } else if (target === 'settings') {
              clickTab('me');
              setTimeout(() => {
                if (seq !== jumpSeq) return;
                document.getElementById('fx-me-open-general')?.click();
                measureRouteSwitch(routeT0, prevSig);
              }, 40);
            }
            setTimeout(refreshHealthDiagnostics, 100);
          };

          if (target === 'radio') {
            runTargetJump();
            return;
          }
          const fallbackTab = target === 'cg' ? 'cg'
            : (target === 'me' || target === 'settings') ? 'me'
            : target === 'feixun' ? 'feixun'
            : 'discover';
          closeRadioBeforeJump(fallbackTab, seq, runTargetJump);
        }, 40);
      }

      document.querySelectorAll('[data-pv-jump]').forEach((btn) => {
        btn.addEventListener('click', () => jumpToTerminalView(btn.getAttribute('data-pv-jump')));
      });

      document.getElementById('pv-error-badge')?.addEventListener('click', () => {
        document.getElementById('pv-inspector-dock')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
      document.getElementById('pv-refresh-mvu')?.addEventListener('click', renderMvuInspector);
      document.getElementById('pv-toggle-theme')?.addEventListener('click', () => {
        const sw = document.getElementById('fx-theme-switch');
        if (sw) sw.click();
        setTimeout(() => {
          const isDark = document.getElementById('fx-main-panel')?.getAttribute('data-theme') === 'dark';
          const btn = document.getElementById('pv-toggle-theme');
          if (btn) btn.textContent = isDark ? '切换浅色' : '切换深色';
        }, 40);
      });

      function setPreviewViewport(mode) {
        const isMobile = mode === 'mobile';
        document.body.classList.toggle('pv-mobile-viewport', isMobile);
        document.getElementById('pv-vp-desktop')?.classList.toggle('is-active', !isMobile);
        document.getElementById('pv-vp-mobile')?.classList.toggle('is-active', isMobile);
        const badge = document.getElementById('pv-vp-badge');
        if (badge) badge.textContent = isMobile ? '手机 390×844' : '桌面浮窗';
        requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
      }
      document.getElementById('pv-vp-desktop')?.addEventListener('click', () => setPreviewViewport('desktop'));
      document.getElementById('pv-vp-mobile')?.addEventListener('click', () => setPreviewViewport('mobile'));

      document.querySelectorAll('[data-scene]').forEach((btn) => {
        btn.addEventListener('click', () => {
          curSceneKey = btn.getAttribute('data-scene') || 'jinzhou';
          const s = SCENES[curSceneKey];
          mvuData.stat_data.世界.当前时间 = s.time;
          mvuData.stat_data.世界.所在地点 = s.location;
          mvuData.stat_data.世界.天气 = s.weather;
          mvuData.stat_data.世界.环境状态 = s.mood;
          mvuData.stat_data.剧情.战斗状态 = curSceneKey === 'battle' ? '战斗中' : '非战斗';
          mvuData.stat_data.剧情.主线进度 = { 当前章节: s.chapter, 当前事件: s.chapterTitle };
          mvuData.stat_data.剧情.剧情显示 = s.chapterDisplay;
          renderChatAndScene();
          window.eventEmit(window.Mvu.events.VARIABLE_UPDATE_ENDED);
        });
      });

      document.getElementById('pv-toggle-postlude')?.addEventListener('click', () => {
        isPostludeMode = !isPostludeMode;
        mvuData.stat_data.剧情.是否为后日谈 = isPostludeMode;
        mvuData.stat_data._storyState.isPostScript = isPostludeMode;
        const btn = document.getElementById('pv-toggle-postlude');
        if (btn) btn.textContent = isPostludeMode ? '后日谈：已开启' : '后日谈：已关闭';
        renderMvuInspector();
        window.eventEmit(window.Mvu.events.VARIABLE_UPDATE_ENDED);
      });

      document.getElementById('pv-sim-gen-ended')?.addEventListener('click', () => {
        const nextId = chatFloors.length;
        const s = SCENES[curSceneKey];
        chatFloors.push({
          message_id: nextId, is_user: false, name: '守岸人',
          mes: '第 ' + nextId + ' 楼剧情：在「' + s.location + '」中，' + s.mood + '的气息随潮声漫开。',
        });
        renderChatAndScene();
        window.eventEmit(window.tavern_events.GENERATION_ENDED, nextId);
        window.eventEmit(window.Mvu.events.VARIABLE_UPDATE_ENDED);
      });

      document.getElementById('send_textarea')?.addEventListener('keydown', (e) => {
        const info = document.getElementById('pv-key-status');
        if (info) info.textContent = '捕获按键：' + JSON.stringify(e.key) + '（已隔离，不触发电台快捷键）';
      });

      window.addEventListener('wuwa:mvu-updated', renderMvuInspector);
      window.__PREVIEW_TERMINAL_SOURCE__ = ${safeBundleJson};

      function mountTerminalBundle() {
        const old = document.getElementById('preview-terminal-script');
        if (old) old.remove();
        const s = document.createElement('script');
        s.id = 'preview-terminal-script';
        s.textContent = window.__PREVIEW_TERMINAL_SOURCE__ + '\n//# sourceURL=terminal.preview.bundle.js';
        document.body.appendChild(s);
      }

      function waitAndOpenDefaultTerminal(labelPrefix) {
        let tries = 0;
        const poll = () => {
          tries++;
          const ready = Boolean(document.getElementById('fx-main-panel') && window.__WUWA_V2_RUNTIME__?.terminal);
          if (ready || tries > 30) {
            jumpToTerminalView('home');
            setTimeout(() => {
              const st = document.getElementById('pv-lifecycle-status');
              if (st) st.textContent = labelPrefix;
              refreshHealthDiagnostics();
            }, 80);
            return;
          }
          setTimeout(poll, 25);
        };
        poll();
      }

      let selfTestBusy = false;
      const waitMs = (ms) => new Promise((r) => nativeSetTimeout(r, ms));
      async function waitForCond(pred, timeoutMs = 1800, stepMs = 20) {
        const deadline = Date.now() + timeoutMs;
        while (Date.now() < deadline) {
          if (pred()) return true;
          await waitMs(stepMs);
        }
        return Boolean(pred());
      }
      function renderSelfTestReport(summaryText, lines, isOk) {
        const stEl = document.getElementById('pv-lifecycle-status');
        const logEl = document.getElementById('pv-selftest-log');
        if (stEl) stEl.textContent = summaryText;
        if (logEl) {
          logEl.style.display = 'block';
          logEl.textContent = lines.join('\n');
          logEl.style.borderColor = isOk ? '#2ea043' : '#f85149';
        }
        refreshHealthDiagnostics();
      }

      async function runThreeReloadSelfTest() {
        if (selfTestBusy) return;
        selfTestBusy = true;
        const btn = document.getElementById('pv-reload-3x');
        if (btn) btn.disabled = true;
        const lines = [];
        const resetCounts = [];
        let allPassed = true;
        try {
          for (let step = 1; step <= 3; step++) {
            const errBefore = runtimeErrors.length;
            const hubBefore = window.__WUWA_V2_RUNTIME__;
            const resetsBefore = hubBefore?.terminalStoreKit?.resettables?.size ?? 0;
            if (hubBefore?.terminal?.teardown) await hubBefore.terminal.teardown('preview_reload_3x_' + step);
            const residNodes = document.querySelectorAll('#fx-main-panel, #fx-backdrop, #fx-panel-reset-pill, .fx-modal, #fx-style, #fx-floating-ball, #fx-view-radio, #dynamicIsland, #islandBackdrop').length;
            const residIntervals = trackedIntervals.size;
            const residTimeouts = trackedTimeouts.size;
            await waitMs(35);
            mountTerminalBundle();
            const mounted = await waitForCond(() => Boolean(document.getElementById('fx-main-panel') && window.__WUWA_V2_RUNTIME__?.terminal), 2500);
            await waitMs(80);
            window.dispatchEvent(new CustomEvent('wuwa:terminal', { detail: { tab: 'feixun' } }));
            await waitMs(50);
            const panels = document.querySelectorAll('#fx-main-panel').length;
            const styles = document.querySelectorAll('#fx-style').length;
            const balls = document.querySelectorAll('#fx-floating-ball').length;
            const resetsAfter = window.__WUWA_V2_RUNTIME__?.terminalStoreKit?.resettables?.size ?? 0;
            const errDelta = runtimeErrors.length - errBefore;
            resetCounts.push(resetsAfter);
            const ok = mounted && residNodes === 0 && residIntervals === 0 && panels === 1 && styles === 1 && balls === 1 && errDelta === 0;
            if (!ok) allPassed = false;
            lines.push((ok ? '[通过] ' : '[异常] ') + '第 ' + step + ' 次：卸载残留节点 ' + residNodes + ' · 残留定时器 ' + residIntervals + ' / ' + residTimeouts + ' · 面板/样式/球 ' + panels + '/' + styles + '/' + balls + ' · 重置项 ' + resetsBefore + '→' + resetsAfter + ' · 新增错误 ' + errDelta);
          }
          const noResetLeak = resetCounts.length === 3 && resetCounts[2] <= resetCounts[1];
          if (!noResetLeak) allPassed = false;
          lines.push((noResetLeak ? '[通过] ' : '[异常] ') + '连续 3 次重置项计数趋势：' + resetCounts.join(' → '));
          const summary = allPassed ? '3次热重载自检通过（0 残留）' : '3次热重载自检发现异常';
          renderSelfTestReport(summary, lines, allPassed);
          pushToast(allPassed ? 'success' : 'error', summary);
        } finally {
          selfTestBusy = false;
          if (btn) btn.disabled = false;
        }
      }

      async function runOverlayAndSettingsInspection() {
        if (selfTestBusy) return;
        selfTestBusy = true;
        const btn = document.getElementById('pv-inspect-overlays');
        if (btn) btn.disabled = true;
        const lines = [];
        let allOk = true;
        const readZ = (el) => {
          if (!el) return NaN;
          const v = parseInt(getComputedStyle(el).zIndex, 10);
          return Number.isFinite(v) ? v : NaN;
        };
        const ensureOpenPanel = async () => {
          const p = document.getElementById('fx-main-panel');
          if (!p || getComputedStyle(p).display === 'none') {
            window.dispatchEvent(new CustomEvent('wuwa:terminal', { detail: { tab: 'me' } }));
            await waitForCond(() => Boolean(p && getComputedStyle(p).display !== 'none'), 1000);
          }
        };
        const goRootTab = async (tab) => {
          document.querySelector('#fx-bottom-tabs .fx-bottom-tab[data-root-tab="' + tab + '"]')?.click();
          await waitMs(45);
        };
        const checkSetting = async (label, triggerId, viewId, ensureFeatures) => {
          if (ensureFeatures && !document.getElementById('fx-view-set-features')?.classList.contains('active')) {
            await goRootTab('me');
            document.getElementById('fx-me-open-features')?.click();
            await waitForCond(() => document.getElementById('fx-view-set-features')?.classList.contains('active'), 500);
          }
          document.getElementById(triggerId)?.click();
          const active = await waitForCond(() => document.getElementById(viewId)?.classList.contains('active'), 600);
          const viewEl = document.getElementById(viewId);
          const title = document.getElementById('fx-header-title')?.textContent?.trim() || '';
          const backBtn = document.getElementById('fx-back-btn');
          const backOk = Boolean(backBtn && getComputedStyle(backBtn).display !== 'none');
          const hasBody = Boolean(viewEl && viewEl.children.length > 0 && viewEl.textContent?.trim().length > 0);
          const dupHdr = viewEl ? viewEl.querySelectorAll('.fx-radio-set-hdr, .fx-radio-set-statusbar, .fx-radio-header, .fx-radio-statusbar').length : 0;
          const ok = Boolean(active && title && backOk && hasBody && dupHdr === 0);
          if (!ok) allOk = false;
          lines.push((ok ? '[通过] ' : '[异常] ') + '设置页「' + label + '」(' + viewId + ') · 顶栏=' + (title || '空') + ' · 非空=' + hasBody + ' · 无双顶栏=' + (dupHdr === 0));
          backBtn?.click();
          await waitMs(45);
        };

        try {
          const hubBefore = window.__WUWA_V2_RUNTIME__;
          if (hubBefore?.terminal?.teardown) {
            await hubBefore.terminal.teardown('preview_inspect_cold');
            await waitMs(35);
            mountTerminalBundle();
            await waitForCond(() => Boolean(document.getElementById('fx-main-panel') && window.__WUWA_V2_RUNTIME__?.terminal), 2500);
            await waitMs(80);
          }
          window.dispatchEvent(new CustomEvent('wuwa:terminal', { detail: { tab: 'feixun' } }));
          await waitForCond(() => {
            const p = document.getElementById('fx-main-panel');
            return Boolean(p && getComputedStyle(p).display !== 'none');
          }, 1200);
          await waitForCond(() => Boolean(document.querySelector('#fx-contact-container .fx-contact-item')), 1200);

          // 冷启动未进任何设置页前：校验公共弹窗(.fx-modal)、表情面板、CG角色栏与直调入口样式/挂载完整
          document.getElementById('fx-header-time')?.click();
          const coldModalOk = await waitForCond(() => Boolean(document.querySelector('#fx-edit-global-time-modal.is-open')), 600);
          const coldModalEl = document.getElementById('fx-edit-global-time-modal');
          const coldModalPos = coldModalEl ? getComputedStyle(coldModalEl).position : '';
          const coldModalNonEmpty = Boolean(coldModalEl?.querySelector('.fx-modal-content')?.children?.length);
          coldModalEl?.querySelector('[data-dialog-close]')?.click();
          await waitMs(45);
          const coldModalPass = coldModalOk && coldModalPos === 'absolute' && coldModalNonEmpty;
          if (!coldModalPass) allOk = false;
          lines.push((coldModalPass ? '[通过] ' : '[异常] ') + '冷启动未进设置弹窗(.fx-modal)：打开=' + coldModalOk + ' · position=' + (coldModalPos || '无') + ' · 非空节点=' + coldModalNonEmpty);

          document.querySelector('#fx-contact-container .fx-contact-item')?.click();
          await waitForCond(() => document.getElementById('fx-view-chat')?.classList.contains('active'), 600);
          document.getElementById('fx-emoji-toggle')?.click();
          const emojiReady = await waitForCond(() => Boolean(document.getElementById('fx-emoji-search-wrap') && document.getElementById('fx-emoji-up-drawer')), 600);
          const emojiSearchEl = document.getElementById('fx-emoji-search-wrap');
          const emojiDrawerEl = document.getElementById('fx-emoji-up-drawer');
          const emojiSearchDisplay = emojiSearchEl ? getComputedStyle(emojiSearchEl).display : '';
          const emojiDrawerPos = emojiDrawerEl ? getComputedStyle(emojiDrawerEl).position : '';
          const emojiDrawerVis = emojiDrawerEl ? getComputedStyle(emojiDrawerEl).visibility : '';
          document.getElementById('fx-emoji-toggle')?.click();
          await waitMs(35);
          document.getElementById('fx-back-btn')?.click();
          await waitMs(45);
          const coldEmojiPass = emojiReady && emojiSearchDisplay === 'grid' && emojiDrawerPos === 'absolute' && emojiDrawerVis === 'hidden';
          if (!coldEmojiPass) allOk = false;
          lines.push((coldEmojiPass ? '[通过] ' : '[异常] ') + '冷启动表情面板样式：挂载=' + emojiReady + ' · 搜索栏display=' + (emojiSearchDisplay || '无') + ' · 抽屉position=' + (emojiDrawerPos || '无') + '/' + (emojiDrawerVis || '无'));

          await goRootTab('cg');
          const cgTabsReady = await waitForCond(() => Boolean(document.querySelector('#fx-view-cg.active #cg-char-tabs-shell')), 600);
          const cgTabsShell = document.getElementById('cg-char-tabs-shell');
          const cgExpandBtn = document.getElementById('cg-char-tabs-expand');
          const cgTabsDisplay = cgTabsShell ? getComputedStyle(cgTabsShell).display : '';
          const cgTabsPadLeft = cgTabsShell ? parseFloat(getComputedStyle(cgTabsShell).paddingLeft) : 0;
          const cgExpandWidth = cgExpandBtn ? parseFloat(getComputedStyle(cgExpandBtn).width) : 0;
          const coldCgPass = cgTabsReady && cgTabsDisplay === 'flex' && cgTabsPadLeft > 0 && cgExpandWidth > 0 && cgExpandWidth <= 36;
          if (!coldCgPass) allOk = false;
          lines.push((coldCgPass ? '[通过] ' : '[异常] ') + '冷启动CG角色栏：display=' + (cgTabsDisplay || '无') + ' · paddingLeft=' + cgTabsPadLeft + ' · 展开钮宽=' + cgExpandWidth);

          await goRootTab('me');
          document.getElementById('fx-me-sig-btn')?.click();
          const coldSigOpen = await waitForCond(() => document.getElementById('fx-sig-modal')?.classList.contains('is-open'), 500);
          const coldSigEl = document.getElementById('fx-sig-modal');
          const coldSigPos = coldSigEl ? getComputedStyle(coldSigEl).position : '';
          const coldSigNonEmpty = Boolean(coldSigEl?.querySelector('.fx-modal-content')?.children?.length);
          document.getElementById('fx-sig-cancel')?.click();
          await waitMs(40);
          const coldSigPass = coldSigOpen && coldSigPos === 'absolute' && coldSigNonEmpty;
          if (!coldSigPass) allOk = false;
          lines.push((coldSigPass ? '[通过] ' : '[异常] ') + '冷启动直调签名弹窗(#fx-sig-modal)：打开=' + coldSigOpen + ' · position=' + (coldSigPos || '无') + ' · 非空节点=' + coldSigNonEmpty);

          await goRootTab('me');
          document.getElementById('fx-api-btn')?.click();
          const coldApiOpen = await waitForCond(() => document.getElementById('fx-view-api')?.classList.contains('active'), 600);
          const coldApiEl = document.getElementById('fx-view-api');
          const coldApiNonEmpty = Boolean(coldApiEl && coldApiEl.children.length > 0 && coldApiEl.querySelector('#fx-api-url'));
          document.getElementById('fx-back-btn')?.click();
          await waitMs(45);
          const coldApiPass = coldApiOpen && coldApiNonEmpty;
          if (!coldApiPass) allOk = false;
          lines.push((coldApiPass ? '[通过] ' : '[异常] ') + '冷启动直调独立API页(#fx-view-api)：激活=' + coldApiOpen + ' · 非空挂载=' + coldApiNonEmpty);

          await ensureOpenPanel();
          await goRootTab('me');
          await checkSetting('通用设置', 'fx-me-open-general', 'fx-view-set-general', false);
          await goRootTab('me');
          await checkSetting('独立 API 设置', 'fx-api-btn', 'fx-view-api', false);
          await goRootTab('me');
          await checkSetting('关于角色卡', 'fx-me-open-about', 'fx-view-about', false);
          await goRootTab('me');
          await checkSetting('功能设置', 'fx-me-open-features', 'fx-view-set-features', false);
          await checkSetting('飞讯设置', 'fx-me-open-feixun', 'fx-view-set-feixun', true);
          await checkSetting('动态设置', 'fx-me-open-moments', 'fx-view-set-moments', true);
          await checkSetting('论坛设置', 'fx-me-open-forum', 'fx-view-set-forum', true);
          await checkSetting('委托设置', 'fx-me-open-bounty', 'fx-view-set-bounty', true);
          await checkSetting('神鱼设置', 'fx-me-open-oracle', 'fx-view-set-oracle', true);
          await checkSetting('先约电台设置', 'fx-me-open-radio', 'fx-view-set-radio', true);
          document.getElementById('fx-back-btn')?.click();
          await waitMs(45);

          const headerZ = readZ(document.querySelector('#fx-main-panel .fx-header'));

          await goRootTab('me');
          document.getElementById('fx-me-sig-btn')?.click();
          const sigOpen = await waitForCond(() => document.getElementById('fx-sig-modal')?.classList.contains('is-open'), 500);
          const sigModalZ = readZ(document.getElementById('fx-sig-modal'));
          document.getElementById('fx-sig-cancel')?.click();
          await waitMs(40);
          const sigOk = sigOpen && Number.isFinite(sigModalZ);
          if (!sigOk) allOk = false;
          lines.push((sigOk ? '[通过] ' : '[异常] ') + '弹窗(#fx-sig-modal)：已打开=' + sigOpen + ' · zIndex=' + sigModalZ);

          await goRootTab('me');
          document.getElementById('fx-me-open-features')?.click();
          await waitForCond(() => document.getElementById('fx-view-set-features')?.classList.contains('active'), 500);
          document.getElementById('fx-me-open-radio')?.click();
          await waitForCond(() => document.getElementById('fx-view-set-radio')?.classList.contains('active'), 500);
          document.getElementById('fx-reset-radio-defaults')?.click();
          const confirmOpen = await waitForCond(() => Boolean(document.querySelector('.fx-modal.is-open[role="alertdialog"]')), 500);
          const confirmEl = document.querySelector('.fx-modal.is-open[role="alertdialog"]');
          const confirmZ = readZ(confirmEl);
          const confirmPos = confirmEl ? getComputedStyle(confirmEl).position : '';
          const confirmNonEmpty = Boolean(confirmEl?.querySelector('.fx-modal-content')?.children?.length);
          confirmEl?.querySelector('[data-action="cancel"]')?.click();
          await waitMs(40);
          document.getElementById('fx-back-btn')?.click();
          await waitMs(45);
          const confirmOk = confirmOpen && Number.isFinite(confirmZ) && confirmPos === 'absolute' && confirmNonEmpty;
          if (!confirmOk) allOk = false;
          lines.push((confirmOk ? '[通过] ' : '[异常] ') + '确认框(confirmDialog)：已打开=' + confirmOpen + ' · position=' + (confirmPos || '无') + ' · zIndex=' + confirmZ);

          await goRootTab('discover');
          document.getElementById('fx-discover-open-radio')?.click();
          await waitForCond(() => document.getElementById('fx-view-radio')?.classList.contains('active'), 600);
          document.querySelector('#fx-view-radio .am-tab-btn[data-tab="library"]')?.click();
          await waitMs(40);
          document.querySelector('#fx-view-radio [data-cat="all-songs"]')?.click();
          await waitForCond(() => Boolean(document.querySelector('#detailTrackList [data-track-id]')), 600);
          document.querySelector('#detailTrackList [data-track-id]')?.click();
          await waitMs(120);
          document.getElementById('fx-back-btn')?.click();
          await waitMs(45);
          document.getElementById('fx-back-btn')?.click();
          const islandEl = document.getElementById('dynamicIsland');
          const islandBackdropEl = document.getElementById('islandBackdrop');
          await waitForCond(() => Boolean(islandEl?.classList.contains('state-compact')), 500);
          if (islandEl?.classList.contains('state-compact')) {
            islandEl.click();
            await waitForCond(() => islandEl.classList.contains('state-expanded'), 500);
          }
          const islandZ = readZ(islandEl);
          const islandBdZ = readZ(islandBackdropEl);
          const islandExpanded = Boolean(islandEl?.classList.contains('state-expanded'));
          if (islandExpanded) islandBackdropEl?.click();
          await waitMs(60);
          const islandOk = Number.isFinite(islandZ) && Number.isFinite(islandBdZ) && islandBdZ < islandZ;
          if (!islandOk) allOk = false;
          lines.push((islandOk ? '[通过] ' : '[异常] ') + '灵动岛：背景 zIndex=' + islandBdZ + ' · 胶囊 zIndex=' + islandZ + ' · 展开态验证=' + islandExpanded);

          await goRootTab('cg');
          await waitForCond(() => Boolean(document.querySelector('#cg-grid .cg-item.unlocked')), 600);
          document.querySelector('#cg-grid .cg-item.unlocked')?.click();
          const viewerOpen = await waitForCond(() => document.getElementById('cg-viewer')?.classList.contains('open'), 600);
          const panelZ = readZ(document.getElementById('fx-main-panel'));
          const viewerZ = readZ(document.getElementById('cg-viewer'));
          document.getElementById('cg-v-close')?.click();
          await waitMs(40);
          const viewerOk = viewerOpen && Number.isFinite(viewerZ) && Number.isFinite(panelZ) && panelZ < viewerZ;
          if (!viewerOk) allOk = false;
          lines.push((viewerOk ? '[通过] ' : '[异常] ') + '图鉴灯箱(#cg-viewer)：已打开=' + viewerOpen + ' · 面板 zIndex=' + panelZ + ' · 灯箱 zIndex=' + viewerZ);

          const zLadderOk = (!Number.isFinite(headerZ) || headerZ < islandBdZ) && islandBdZ < islandZ && islandZ < sigModalZ && islandZ < confirmZ && panelZ < viewerZ;
          if (!zLadderOk) allOk = false;
          lines.push((zLadderOk ? '[通过] ' : '[异常] ') + 'Z-Index 层级阶梯：顶栏(' + headerZ + ') < 岛遮罩(' + islandBdZ + ') < 灵动岛(' + islandZ + ') < 弹窗(' + sigModalZ + ')/确认框(' + confirmZ + ') | 面板(' + panelZ + ') < 灯箱(' + viewerZ + ')');

          jumpToTerminalView('feixun');
          const summary = allOk ? '浮层与设置巡检全部通过' : '浮层与设置巡检存在异常';
          renderSelfTestReport(summary, lines, allOk);
          pushToast(allOk ? 'success' : 'error', summary);
        } finally {
          selfTestBusy = false;
          if (btn) btn.disabled = false;
        }
      }

      document.getElementById('pv-inspect-overlays')?.addEventListener('click', () => { void runOverlayAndSettingsInspection(); });
      document.getElementById('pv-reload-3x')?.addEventListener('click', () => { void runThreeReloadSelfTest(); });

      document.getElementById('pv-toggle-asset-source')?.addEventListener('click', () => {
        const order = LOCAL_RADIO_BASE ? ['local', 'offline', 'r2'] : ['offline', 'r2'];
        const nextMode = order[(order.indexOf(previewSourceMode) + 1) % order.length];
        applyPreviewRadioBase(nextMode);
        document.getElementById('pv-reload-runtime')?.click();
      });

      document.getElementById('pv-reload-runtime')?.addEventListener('click', async () => {
        const hub = window.__WUWA_V2_RUNTIME__;
        const stEl = document.getElementById('pv-lifecycle-status');
        if (hub?.terminal?.teardown) await hub.terminal.teardown('preview_reload');
        const afterTearPanels = document.querySelectorAll('#fx-main-panel').length;
        const afterTearStyles = document.querySelectorAll('#fx-style').length;
        if (stEl) stEl.textContent = 'teardown(面板=' + afterTearPanels + ', 样式=' + afterTearStyles + ') → 重载中';
        refreshHealthDiagnostics();
        nativeSetTimeout(() => {
          mountTerminalBundle();
          waitAndOpenDefaultTerminal('热重载通过 (teardown=' + afterTearPanels + ' → remount=1)');
        }, 60);
      });

      window.addEventListener('DOMContentLoaded', () => {
        mountTerminalBundle();
        waitAndOpenDefaultTerminal('首次启动就绪');
        nativeSetInterval(refreshHealthDiagnostics, 800);
      });
    })();
  </script>
</body>
</html>
`;
}

function validateHtmlInlineScripts(html) {
  const scriptRe = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let match;
  let count = 0;
  while ((match = scriptRe.exec(html)) !== null) {
    const attrs = match[1] || '';
    if (/\bsrc\s*=/i.test(attrs)) continue;
    count++;
    new vm.Script(match[2], { filename: 'terminal-preview.inline.js' });
  }
  if (count === 0) {
    throw new Error('生成 HTML 中未找到任何内联 <script> 块');
  }
  return count;
}

async function main() {
  fs.mkdirSync(DIST_CARD_DIR, { recursive: true });
  const bundleCode = await compileTerminalBundle();
  const bundleSizeKb = (Buffer.byteLength(bundleCode, 'utf8') / 1024).toFixed(1);
  const localAssetsReady = fs.existsSync(DIST_R2_RADIO_DIR);
  const html = buildWorkbenchHtml({ bundleCode, bundleSizeKb, localAssetsReady });
  const inlineScriptCount = validateHtmlInlineScripts(html);
  fs.writeFileSync(OUTPUT_HTML_PATH, html, 'utf8');
  const outKb = (Buffer.byteLength(html, 'utf8') / 1024).toFixed(1);
  console.log(`🎉 [build-terminal-preview] 已生成全功能终端离线预览页: ${OUTPUT_HTML_PATH} (${outKb} KB, bundle ${bundleSizeKb} KB, inline scripts ${inlineScriptCount} OK)`);
}

main().catch((err) => {
  console.error('❌ [build-terminal-preview] 生成失败:', err);
  process.exit(1);
});
