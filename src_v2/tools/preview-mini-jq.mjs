/**
 * @file src_v2/tools/preview-mini-jq.mjs
 * @description 离线预览专用轻量 jQuery 兼容层（从 preview-host-runtime.mjs 拆分，保持单文件 <= 360L）
 */

export function buildMiniJqScript() {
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
