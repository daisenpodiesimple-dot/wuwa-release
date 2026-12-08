/**
 * @file src_v2/tools/build-radio-preview.mjs
 * @description 生成独立电台专项联调预览页 `dist_card/radio-terminal-preview.html`，
 * 加载真实编译产物 `dist_card/debug/feixun.bundle.js` 并提供完整 SillyTavern + MVU 仿真宿主。
 * （如需完整终端 8 模块离线预览工作台，请使用 `npm run v2:preview` -> `src_v2/tools/build-terminal-preview.mjs`）
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../..');
const DIST_CARD_DIR = path.join(ROOT_DIR, 'dist_card');
const DIST_R2_RADIO_DIR = path.join(ROOT_DIR, 'dist_r2', 'radio');
const DEBUG_BUNDLE_PATH = path.join(DIST_CARD_DIR, 'debug', 'feixun.bundle.js');
const OUTPUT_HTML_PATH = path.join(DIST_CARD_DIR, 'radio-terminal-preview.html');

function buildPreviewHtml({ bundleExists, bundleSizeKb, localAssetsReady }) {
  return String.raw`<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>先约电台 × 终端联调预览（真实产物测试宿主）</title>
  <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.2/css/all.min.css" media="print" onload="this.media='all'" crossorigin="anonymous" referrerpolicy="no-referrer" />
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      font-family: "Segoe UI", "Microsoft YaHei", system-ui, sans-serif;
      background: #0d1117;
      color: #e6edf3;
      display: flex;
      gap: 20px;
      padding: 62px 18px 18px;
      align-items: flex-start;
      justify-content: flex-start;
    }
    .pv-topbar {
      position: fixed;
      top: 0;
      left: 0;
      right: 0;
      height: 46px;
      z-index: 10025;
      background: rgba(22, 27, 34, 0.96);
      border-bottom: 1px solid #30363d;
      padding: 0 18px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .pv-topbar-left {
      display: flex;
      align-items: center;
      gap: 10px;
      font-size: 13px;
      font-weight: 600;
      color: #f0f6fc;
    }
    .pv-vp-badge {
      font-size: 11px;
      font-weight: 600;
      color: #79c0ff;
      background: rgba(56, 139, 253, 0.16);
      border: 1px solid rgba(56, 139, 253, 0.35);
      padding: 2px 8px;
      border-radius: 999px;
      font-variant-numeric: tabular-nums;
    }
    .pv-topbar-right {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .pv-vp-seg {
      display: inline-flex;
      padding: 3px;
      gap: 3px;
      background: #0d1117;
      border: 1px solid #30363d;
      border-radius: 9px;
    }
    .pv-vp-btn {
      border: none;
      background: transparent;
      color: #8b949e;
      font-size: 12px;
      font-family: inherit;
      font-weight: 600;
      padding: 4px 10px;
      border-radius: 6px;
      cursor: pointer;
    }
    .pv-vp-btn:hover { color: #e6edf3; }
    .pv-vp-btn.is-active { background: #1f6feb; color: #fff; }
    .st-mock-dock {
      position: relative;
      z-index: 10005;
      width: 420px;
      max-width: 100%;
      flex-shrink: 0;
      display: flex;
      flex-direction: column;
      gap: 12px;
      background: #161b22;
      border: 1px solid #30363d;
      border-radius: 14px;
      padding: 14px;
      max-height: calc(100vh - 80px);
      overflow-y: auto;
    }
    .st-mock-dock h2 {
      margin: 0;
      font-size: 15px;
      font-weight: 700;
      color: #f0f6fc;
    }
    .dock-sec {
      background: #0d1117;
      border: 1px solid #262c36;
      border-radius: 10px;
      padding: 10px 12px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .dock-sec-title {
      font-size: 12px;
      font-weight: 700;
      color: #8b949e;
      letter-spacing: 0.03em;
    }
    .dock-row {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      align-items: center;
    }
    .dock-btn {
      padding: 6px 11px;
      font-size: 12px;
      font-family: inherit;
      border-radius: 8px;
      border: 1px solid #30363d;
      background: #21262d;
      color: #e6edf3;
      cursor: pointer;
    }
    .dock-btn:hover { background: #30363d; }
    .dock-btn.primary { background: #1f6feb; border-color: #388bfd; color: #fff; }
    .dock-btn.primary:hover { background: #388bfd; }
    .dock-btn.danger { background: #8e2228; border-color: #cf222e; color: #fff; }
    .dock-btn.danger:hover { background: #b62324; }
    .dock-meta { font-size: 12px; color: #8b949e; line-height: 1.5; }
    .dock-meta code { color: #79c0ff; background: rgba(110,118,129,0.2); padding: 1px 4px; border-radius: 4px; }
    .dock-textarea {
      width: 100%;
      min-height: 54px;
      resize: vertical;
      border-radius: 8px;
      border: 1px solid #30363d;
      background: #161b22;
      color: #e6edf3;
      padding: 8px;
      font-size: 13px;
      font-family: inherit;
    }
    .dock-payload-pre {
      margin: 0;
      max-height: 220px;
      overflow: auto;
      padding: 8px;
      border-radius: 8px;
      background: #090c10;
      border: 1px solid #21262d;
      font-size: 11px;
      line-height: 1.45;
      color: #c9d1d9;
      white-space: pre-wrap;
      word-break: break-word;
    }
    .dock-badge-ok { color: #3fb950; font-weight: 600; }
    .dock-badge-err { color: #f85149; font-weight: 600; }
    .st-mock-chat-wrap {
      flex: 1;
      min-width: 280px;
      display: flex;
      flex-direction: column;
      gap: 10px;
      padding-right: 430px;
    }
    .st-floor-card {
      background: #161b22;
      border: 1px solid #30363d;
      border-radius: 12px;
      padding: 10px 14px;
      font-size: 13px;
      line-height: 1.55;
    }
    .st-floor-head {
      font-size: 11px;
      color: #8b949e;
      margin-bottom: 4px;
      display: flex;
      justify-content: space-between;
    }
    #preview-toastr-stack {
      position: fixed;
      top: 12px;
      right: 12px;
      z-index: 99999;
      display: flex;
      flex-direction: column;
      gap: 6px;
      pointer-events: none;
    }
    .preview-toast {
      background: rgba(22, 27, 34, 0.94);
      border: 1px solid #388bfd;
      color: #f0f6fc;
      padding: 8px 12px;
      border-radius: 8px;
      font-size: 12px;
      max-width: 300px;
      box-shadow: 0 6px 20px rgba(0,0,0,0.45);
    }
    /* 让桌面预览下终端面板稳固展示在右侧 */
    #fx-main-panel {
      top: 58px !important;
      left: auto !important;
      right: 22px !important;
      margin: 0 !important;
    }
    body.pv-mobile-viewport #fx-main-panel {
      width: 390px !important;
      max-width: 390px !important;
      height: 844px !important;
      max-height: 844px !important;
      top: 58px !important;
      right: 22px !important;
      left: auto !important;
      border-radius: 22px !important;
      box-shadow: 0 24px 60px rgba(0, 0, 0, 0.65), 0 0 0 2px rgba(255, 255, 255, 0.14) !important;
    }
    body.pv-mobile-viewport .st-mock-chat-wrap {
      padding-right: 420px;
    }
    @media (max-width: 520px) {
      body {
        flex-direction: column;
        padding: 54px 10px 16px;
        gap: 12px;
      }
      .pv-topbar {
        padding: 0 10px;
        gap: 8px;
      }
      .pv-topbar-left {
        min-width: 0;
        flex: 1;
        overflow: hidden;
      }
      .pv-topbar-left > span:first-child {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        font-size: 12px;
      }
      .pv-vp-badge {
        display: none;
      }
      .pv-topbar-right {
        flex-shrink: 0;
        gap: 6px;
      }
      .pv-vp-btn {
        padding: 4px 7px;
        font-size: 11px;
      }
      .pv-topbar-right .dock-btn {
        padding: 5px 9px;
        font-size: 11px;
      }
      .st-mock-dock {
        width: 100%;
        max-height: none;
        z-index: 1;
      }
      .st-mock-chat-wrap,
      body.pv-mobile-viewport .st-mock-chat-wrap {
        width: 100%;
        min-width: 0;
        padding-right: 0;
      }
      #fx-main-panel,
      body.pv-mobile-viewport #fx-main-panel {
        top: 46px !important;
        left: 0 !important;
        right: 0 !important;
        bottom: 0 !important;
        width: 100% !important;
        max-width: 100% !important;
        height: calc(100vh - 46px) !important;
        height: calc(100dvh - 46px) !important;
        max-height: calc(100vh - 46px) !important;
        max-height: calc(100dvh - 46px) !important;
        border-radius: 0 !important;
        border-left: none !important;
        border-right: none !important;
        border-bottom: none !important;
        box-shadow: none !important;
      }
    }
  </style>
</head>
<body>
  <header class="pv-topbar" aria-label="预览视口工具条">
    <div class="pv-topbar-left">
      <span>先约电台 × 终端联调预览</span>
      <span class="pv-vp-badge" id="pv-vp-badge">桌面终端 · 400×90vh</span>
    </div>
    <div class="pv-topbar-right">
      <div class="pv-vp-seg" role="group" aria-label="视口切换">
        <button type="button" class="pv-vp-btn is-active" id="pv-vp-desktop">桌面终端</button>
        <button type="button" class="pv-vp-btn" id="pv-vp-mobile">手机 390×844</button>
      </div>
      <button type="button" class="dock-btn primary" id="pv-open-radio">打开电台</button>
    </div>
  </header>
  <div id="preview-toastr-stack"></div>

  <aside class="st-mock-dock" aria-label="仿真宿主控制台">
    <h2>先约电台 × 终端仿真宿主</h2>
    <div class="dock-meta">
      产物状态：<code>dist_card/debug/feixun.bundle.js</code>（${bundleExists ? `已就绪 · ${bundleSizeKb} KB` : '未找到，请先运行 npm run v2:build'}）
    </div>
    <div class="dock-meta" style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
      <span>媒体音源：<code id="pv-asset-base-readout">检测中...</code></span>
      <button type="button" class="dock-btn" id="pv-toggle-asset-source">切换音源</button>
    </div>

    <div class="dock-sec">
      <div class="dock-sec-title">1. 终端面板与主题透明度</div>
      <div class="dock-row">
        <button type="button" class="dock-btn primary" id="pv-open-discover">打开「发现」</button>
        <button type="button" class="dock-btn" id="pv-open-feixun">打开「飞讯」</button>
        <button type="button" class="dock-btn" id="pv-open-me">打开「我」</button>
        <button type="button" class="dock-btn" id="pv-toggle-theme">切换明暗主题</button>
      </div>
      <div class="dock-row">
        <label style="font-size:12px;">透明度 <span id="pv-opacity-val">100%</span></label>
        <input type="range" id="pv-opacity-range" min="50" max="100" step="1" value="100" style="flex:1;" />
      </div>
    </div>

    <div class="dock-sec">
      <div class="dock-sec-title">2. 模拟 MVU 场景 & 5 层对话（自动配乐验证）</div>
      <div class="dock-row">
        <button type="button" class="dock-btn" data-scene="rain">夜雨 · 黑海岸</button>
        <button type="button" class="dock-btn" data-scene="battle">激战 · 黎那汐塔</button>
        <button type="button" class="dock-btn" data-scene="calm">午后 · 今州城</button>
      </div>
      <div class="dock-row">
        <button type="button" class="dock-btn primary" id="pv-sim-gen-ended">模拟 AI 回复完成 (+1楼)</button>
        <button type="button" class="dock-btn" id="pv-sim-var-ended">仅触发变量刷新</button>
      </div>
      <div class="dock-meta" id="pv-scene-readout"></div>
    </div>

    <div class="dock-sec">
      <div class="dock-sec-title">3. 宿主聊天框（空格/回车键隔离开检）</div>
      <textarea id="send_textarea" class="dock-textarea" placeholder="在这里按空格或回车输入文字，验证不会误触发电台播放/暂停..."></textarea>
      <div class="dock-meta" id="pv-key-status">等待按键测试...</div>
    </div>

    <div class="dock-sec">
      <div class="dock-sec-title">4. 生命周期重载（teardown → boot）</div>
      <div class="dock-row">
        <button type="button" class="dock-btn danger" id="pv-reload-runtime">执行 teardown → boot 重载</button>
      </div>
      <div class="dock-meta" id="pv-lifecycle-status">运行态：初始化中...</div>
    </div>

    <div class="dock-sec">
      <div class="dock-sec-title">5. 最近一次 AI 请求审计（window.__PREVIEW_LAST_AI_PAYLOAD__）</div>
      <div class="dock-meta" id="pv-payload-audit">尚未捕获 generateRaw 调用</div>
      <pre class="dock-payload-pre" id="pv-payload-json">{}</pre>
    </div>
  </aside>

  <main class="st-mock-chat-wrap" id="chat" aria-label="模拟酒馆 5 层对话记录"></main>

  <script>
    (function setupPreviewMicroJQueryAndSillyTavernHost() {
      const LOCAL_ASSETS_READY = ${JSON.stringify(localAssetsReady)};
      const REMOTE_R2_BASE = 'https://wuwaimages.dpdns.org/radio/';
      const canUseLocalRadio = LOCAL_ASSETS_READY && (window.location.protocol === 'file:' || window.location.pathname.includes('/dist_card/'));
      const LOCAL_RADIO_BASE = canUseLocalRadio ? new URL('../dist_r2/radio/', window.location.href).href : '';
      const RADIO_CFG_KEY = 'wuwa_radio_config_v2';

      function getPreviewSourceMode() {
        if (!LOCAL_RADIO_BASE) return 'r2';
        try {
          const sp = new URLSearchParams(window.location.search);
          if (sp.get('radioSource') === 'r2') return 'r2';
          if (sessionStorage.getItem('pv_radio_source_mode') === 'r2') return 'r2';
        } catch {}
        return 'local';
      }

      function applyPreviewRadioBase(mode) {
        let prev = {};
        try { prev = JSON.parse(localStorage.getItem(RADIO_CFG_KEY) || '{}') || {}; } catch { prev = {}; }
        const useLocal = mode === 'local' && Boolean(LOCAL_RADIO_BASE);
        const next = {
          autoBgmEnabled: false,
          autoBgmInterval: 4,
          volume: 0.85,
          ...prev,
          mediaSource: 'r2',
          r2BaseUrl: useLocal ? LOCAL_RADIO_BASE : REMOTE_R2_BASE,
        };
        try {
          localStorage.setItem(RADIO_CFG_KEY, JSON.stringify(next));
          sessionStorage.setItem('pv_radio_source_mode', useLocal ? 'local' : 'r2');
        } catch {}
        window.__PREVIEW_RADIO_ASSET_BASE__ = next.r2BaseUrl;
        const roEl = document.getElementById('pv-asset-base-readout');
        if (roEl) roEl.textContent = useLocal ? '../dist_r2/radio/ (本地)' : 'wuwaimages.dpdns.org/radio/ (线上)';
        return next;
      }

      let previewSourceMode = getPreviewSourceMode();
      applyPreviewRadioBase(previewSourceMode);

      // ---------- A. 轻量离线 jQuery 兼容层（覆盖终端 100% 调用） ----------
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
        if (typeof content === 'string' || typeof content === 'number') {
          return parseHtmlToNodes(String(content));
        }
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

      MiniJq.prototype.each = function (fn) {
        this.elements.forEach((el, idx) => fn.call(el, idx, el));
        return this;
      };
      MiniJq.prototype.toArray = function () { return this.elements.slice(); };
      MiniJq.prototype.first = function () { return wrap(this.elements.slice(0, 1)); };
      MiniJq.prototype.last = function () { return wrap(this.elements.length ? [this.elements[this.elements.length - 1]] : []); };
      MiniJq.prototype.eq = function (idx) {
        const i = idx < 0 ? this.elements.length + idx : idx;
        return wrap(this.elements[i] ? [this.elements[i]] : []);
      };
      MiniJq.prototype.find = function (sel) {
        const out = [];
        this.elements.forEach((el) => {
          if (el.querySelectorAll) {
            try { out.push(...el.querySelectorAll(sel)); } catch { /* ignore */ }
          }
        });
        return wrap(out);
      };
      MiniJq.prototype.filter = function (selOrFn) {
        if (typeof selOrFn === 'function') {
          return wrap(this.elements.filter((el, i) => selOrFn.call(el, i, el)));
        }
        return wrap(this.elements.filter((el) => matchesPseudo(el, selOrFn)));
      };
      MiniJq.prototype.closest = function (sel) {
        const out = [];
        this.elements.forEach((el) => {
          const hit = el.closest ? el.closest(sel) : null;
          if (hit) out.push(hit);
        });
        return wrap(out);
      };
      MiniJq.prototype.parent = function () { return wrap(this.elements.map((el) => el.parentElement)); };
      MiniJq.prototype.children = function (sel) {
        const out = [];
        this.elements.forEach((el) => {
          Array.from(el.children || []).forEach((ch) => {
            if (!sel || matchesPseudo(ch, sel)) out.push(ch);
          });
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
        this.elements.forEach((el) => {
          if (val === null) el.removeAttribute?.(name);
          else el.setAttribute?.(name, String(val));
        });
        return this;
      };
      MiniJq.prototype.removeAttr = function (name) {
        this.elements.forEach((el) => el.removeAttribute?.(name));
        return this;
      };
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
      MiniJq.prototype.empty = function () {
        this.elements.forEach((el) => { if (el) el.innerHTML = ''; });
        return this;
      };
      MiniJq.prototype.remove = function () {
        this.elements.forEach((el) => el.remove?.());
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
        this.elements.forEach((el) => {
          if (!el.parentNode) return;
          toNodes(content).forEach((n) => el.parentNode.insertBefore(n, el));
        });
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
      MiniJq.prototype.appendTo = function (target) {
        const $t = new MiniJq(target);
        $t.append(this);
        return this;
      };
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
      MiniJq.prototype.not = function (sel) {
        return wrap(this.elements.filter((el) => !matchesPseudo(el, sel)));
      };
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
      MiniJq.prototype.off = function (eventsStr) {
        const tokens = eventsStr ? String(eventsStr).split(/\s+/).filter(Boolean) : [null];
        this.elements.forEach((el) => {
          const bucket = getEventBucket(el);
          bucket.events = bucket.events.filter((rec) => {
            const match = tokens.some((tok) => {
              if (tok === null) return true;
              const [type, ns = ''] = tok.split('.');
              if (ns && rec.ns !== ns) return false;
              if (type && rec.type !== type) return false;
              return true;
            });
            if (match) {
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
          if (evName === 'click' && typeof el.click === 'function') {
            el.click();
            return;
          }
          const ev = new Event(evName, { bubbles: true, cancelable: true });
          el.dispatchEvent?.(ev);
        });
        return this;
      };

      window.$ = window.jQuery = MiniJq;

      // ---------- B. toastr 仿真通知 ----------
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

      // ---------- C. 事件总线与仿真酒馆数据 ----------
      const eventBus = new Map();
      window.tavern_events = {
        CHAT_CHANGED: 'chat_id_changed',
        GENERATION_ENDED: 'generation_ended',
        CHAT_COMPLETION_SETTINGS_READY: 'chat_completion_settings_ready',
      };
      window.iframe_events = {
        GENERATION_ENDED: 'iframe_generation_ended',
      };
      window.eventOn = function (name, handler) {
        if (!eventBus.has(name)) eventBus.set(name, new Set());
        eventBus.get(name).add(handler);
        return { stop: () => eventBus.get(name)?.delete(handler) };
      };
      window.eventRemoveListener = function (name, handler) {
        eventBus.get(name)?.delete(handler);
      };
      window.eventEmit = function (name, ...args) {
        const set = eventBus.get(name);
        if (!set) return;
        for (const fn of Array.from(set)) {
          try { fn(...args); } catch (err) { console.error('[Preview eventEmit]', err); }
        }
      };

      const SCENES = {
        rain: {
          label: '夜雨 · 黑海岸',
          time: '2026-06-15 22:30',
          location: '黑海岸 · 泰缇斯枢纽长廊',
          weather: '细雨微光',
          mood: '静谧、微凉、星海余波',
          chapter: 'v1.3 海岸守望',
          chapterDisplay: 'v1.3 P2：泰缇斯长廊的雨声',
        },
        battle: {
          label: '激战 · 黎那汐塔',
          time: '2026-06-16 01:15',
          location: '黎那汐塔 · 哀恸谷高台',
          weather: '雷暴聚拢',
          mood: '紧张、燃战、命运交锋',
          chapter: 'v2.0 狂欢与剑影',
          chapterDisplay: 'v2.0 P4：高台钟鸣之下',
        },
        calm: {
          label: '午后 · 今州城',
          time: '2026-06-16 14:20',
          location: '瑝珑 · 今州城今汐茶馆',
          weather: '晴朗微风',
          mood: '温暖、松弛、茶歇闲谈',
          chapter: 'v1.0 今州日常',
          chapterDisplay: 'v1.0 P1：城南阳光与茶香',
        },
      };

      let curSceneKey = 'rain';
      const chatFloors = [
        { message_id: 0, is_user: true, name: '漂泊者', mes: '[FLOOR_0_SENTINEL] 早期记录：在山脚苏醒时的对话（不应发往电台配乐 AI）。' },
        { message_id: 1, is_user: false, name: '秧秧', mes: '[FLOOR_1_SENTINEL] 早期记录：穿过今州界碑的旁白（不应发往电台配乐 AI）。' },
        { message_id: 2, is_user: true, name: '漂泊者', mes: '[FLOOR_2_SENTINEL] 中段记录：整备共鸣器后再度出发（不应发往电台配乐 AI）。' },
        { message_id: 3, is_user: false, name: '守岸人', mes: '星图仪上的微光一明一灭，守岸人轻声开口：“潮汐回响渐渐平和下来，这段频率或许还缺一段恰当的旋律。”' },
        { message_id: 4, is_user: false, name: '千咲', mes: '黑海岸长廊外落着微光细雨，千咲放低声音望向窗外：“这一程走完之前，挑一首合时宜的歌当背景音吧。”' },
      ];

      function buildMvuSnapshot() {
        const s = SCENES[curSceneKey];
        return {
          stat_data: {
            世界: {
              当前时间: s.time,
              所在地点: s.location,
              天气: s.weather,
              环境状态: s.mood,
            },
            剧情: {
              战斗状态: curSceneKey === 'battle' ? '战斗中' : '非战斗',
              主线进度: {
                当前章节: s.chapter,
                当前事件: s.chapterDisplay,
              },
            },
            角色: {
              守岸人: { 是否在场: true, 心情: '温柔', 好感度: 82, 归属: '同行' },
              千咲: { 是否在场: true, 心情: '平静', 好感度: 76, 归属: '同行' },
              椿: { 是否在场: false, 心情: '愉悦', 好感度: 68, 归属: '相遇' },
            },
          },
        };
      }

      let mvuData = buildMvuSnapshot();
      const globalVars = { fx_theme_mode: 'dark' };
      const chatVars = {};

      window.Mvu = {
        events: { VARIABLE_UPDATE_ENDED: 'mvu_variable_update_ended' },
        getMvuData: () => structuredClone(mvuData),
        replaceMvuData: async (next) => { if (next) mvuData = structuredClone(next); },
      };

      window.waitGlobalInitialized = async () => true;
      window.getVariables = (opts) => (opts?.type === 'global' ? globalVars : opts?.type === 'message' ? mvuData : chatVars);
      const resolveVarTarget = (opts) => (opts?.type === 'global' ? globalVars : opts?.type === 'message' ? mvuData : chatVars);
      window.insertOrAssignVariables = async (patch, opts) => {
        const target = resolveVarTarget(opts);
        Object.assign(target, patch || {});
        return target;
      };
      window.updateVariablesWith = async (updater, opts) => {
        const target = resolveVarTarget(opts);
        const next = updater(target);
        if (next && typeof next === 'object') Object.assign(target, next);
        return target;
      };
      window.replaceVariables = async (next, opts) => {
        const target = resolveVarTarget(opts);
        Object.keys(target).forEach((k) => delete target[k]);
        Object.assign(target, next || {});
      };
      window.deleteVariable = async (key, opts) => {
        const target = resolveVarTarget(opts);
        delete target[key];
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
        }));
        if (range === -1 || range === '-1') return list.slice(-1);
        if (typeof range === 'number') return list[range] ? [list[range]] : [];
        if (typeof range === 'string' && range.includes('-')) {
          const [a, b] = range.split('-').map((n) => parseInt(n, 10));
          return list.filter((x) => x.message_id >= a && x.message_id <= b);
        }
        return list;
      };
      window.setChatMessages = async () => {};
      window.createChatMessages = async () => {};
      window.deleteChatMessages = async () => {};

      const MOCK_WORLDBOOK = [
        { uid: 'wb_secret_1', name: '世界观秘密设定', content: '[WORLDBOOK_SENTINEL_SECRET] 严禁透传至电台自动配乐 Prompt 的世界书机密正文。' },
      ];
      window.getCharWorldbookNames = () => ({ primary: 'WuWa_Mock_World', additional: [] });
      window.getWorldbookNames = () => ['WuWa_Mock_World'];
      window.getWorldbook = async () => structuredClone(MOCK_WORLDBOOK);
      window.updateWorldbookWith = async (_name, fn) => fn(MOCK_WORLDBOOK);

      window.SillyTavern = {
        getContext: () => ({
          chat: chatFloors,
          characters: [{ name: '鸣潮群像测试卡', avatar: '' }],
          characterId: 0,
          groupId: '',
          name1: '漂泊者',
          name2: '守岸人',
          chatId: 'preview-chat-001',
          generateRaw: window.generateRaw,
        }),
      };

      window.generateRaw = async function (config) {
        const clone = JSON.parse(JSON.stringify(config || {}));
        window.__PREVIEW_LAST_AI_PAYLOAD__ = clone;
        const text = JSON.stringify(clone);
        const hasWorldbookLeak = text.includes('WORLDBOOK_SENTINEL_SECRET');
        const hasEarlyFloorLeak =
          text.includes('FLOOR_0_SENTINEL') ||
          text.includes('FLOOR_1_SENTINEL') ||
          text.includes('FLOOR_2_SENTINEL');
        const auditEl = document.getElementById('pv-payload-audit');
        const preEl = document.getElementById('pv-payload-json');
        if (auditEl) {
          auditEl.innerHTML =
            '<span class="' + (hasWorldbookLeak ? 'dock-badge-err' : 'dock-badge-ok') + '">' +
            (hasWorldbookLeak ? '✗ 检测到世界书泄露!' : '✓ 零世界书注入') +
            '</span> · ' +
            '<span class="' + (hasEarlyFloorLeak ? 'dock-badge-err' : 'dock-badge-ok') + '">' +
            (hasEarlyFloorLeak ? '✗ 检测到早于最近2层楼层!' : '✓ 仅发送最近 <= 2 层对话') +
            '</span>';
        }
        if (preEl) {
          preEl.textContent = JSON.stringify(clone, null, 2);
        }

        // 从 Prompt 的【可选曲库】中提取真实曲目 ID 并返回合规 JSON
        const userText = String(clone?.ordered_prompts?.find((m) => m.role === 'user')?.content || text);
        const catIdx = userText.indexOf('【可选曲库');
        const catSlice = catIdx >= 0 ? userText.slice(catIdx) : userText;
        const catalogIds = [];
        for (const m of catSlice.matchAll(/^([A-Za-z0-9_-]{2,24})\s*\|\s*([^\n|]+)/gm)) {
          const id = m[1].trim();
          if (id.toUpperCase() === 'ID') continue;
          catalogIds.push({ id, title: m[2].trim() });
        }
        const pickOffset = chatFloors.length % Math.max(1, catalogIds.length);
        const picked = catalogIds[pickOffset] || catalogIds[0] || { id: '02_005', title: '' };
        return JSON.stringify({
          trackId: picked.id,
          reason: '契合' + SCENES[curSceneKey].label,
        });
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
      };

      function renderChatAndScene() {
        const chatEl = document.getElementById('chat');
        if (chatEl) {
          chatEl.innerHTML = chatFloors
            .map((f) =>
              '<div class="st-floor-card"><div class="st-floor-head"><span>#' + f.message_id + ' · ' + f.name + '</span><span>' + (f.is_user ? 'Player' : 'AI') + '</span></div><div>' + f.mes + '</div></div>'
            )
            .join('');
        }
        const s = SCENES[curSceneKey];
        const ro = document.getElementById('pv-scene-readout');
        if (ro) {
          ro.textContent = '当前时间：' + s.time + ' ｜ 地点：' + s.location + ' ｜ 总楼层：' + chatFloors.length;
        }
      }
      renderChatAndScene();

      // ---------- D. 预览控台交互 ----------
      function setPreviewViewport(mode) {
        const isMobile = mode === 'mobile';
        document.body.classList.toggle('pv-mobile-viewport', isMobile);
        document.getElementById('pv-vp-desktop')?.classList.toggle('is-active', !isMobile);
        document.getElementById('pv-vp-mobile')?.classList.toggle('is-active', isMobile);
        const badge = document.getElementById('pv-vp-badge');
        if (badge) badge.textContent = isMobile ? '手机窄屏 · 390×844' : '桌面终端 · 400×90vh';
        requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
      }
      document.getElementById('pv-vp-desktop')?.addEventListener('click', () => setPreviewViewport('desktop'));
      document.getElementById('pv-vp-mobile')?.addEventListener('click', () => setPreviewViewport('mobile'));
      document.getElementById('pv-open-radio')?.addEventListener('click', () => {
        window.dispatchEvent(new CustomEvent('wuwa:terminal', { detail: { tab: 'discover' } }));
        setTimeout(() => {
          const view = document.getElementById('fx-view-radio');
          if (!view || !view.classList.contains('active')) {
            document.getElementById('fx-discover-open-radio')?.click();
          }
        }, 40);
      });
      document.getElementById('pv-open-discover').addEventListener('click', () => {
        window.dispatchEvent(new CustomEvent('wuwa:terminal', { detail: { tab: 'discover' } }));
      });
      document.getElementById('pv-open-feixun').addEventListener('click', () => {
        window.dispatchEvent(new CustomEvent('wuwa:terminal', { detail: { tab: 'feixun' } }));
      });
      document.getElementById('pv-open-me').addEventListener('click', () => {
        window.dispatchEvent(new CustomEvent('wuwa:terminal', { detail: { tab: 'me' } }));
      });
      document.getElementById('pv-toggle-theme').addEventListener('click', () => {
        const sw = document.getElementById('fx-theme-switch');
        if (sw) sw.click();
      });
      document.getElementById('pv-opacity-range').addEventListener('input', (e) => {
        const pct = Number(e.target.value || 100);
        document.getElementById('pv-opacity-val').textContent = pct + '%';
        const cfgRange = document.getElementById('fx-cfg-opacity');
        if (cfgRange) {
          cfgRange.value = String(pct);
          cfgRange.dispatchEvent(new Event('input', { bubbles: true }));
          cfgRange.dispatchEvent(new Event('change', { bubbles: true }));
        } else {
          const panel = document.getElementById('fx-main-panel');
          if (panel) panel.style.opacity = String(pct / 100);
        }
      });

      document.querySelectorAll('[data-scene]').forEach((btn) => {
        btn.addEventListener('click', () => {
          curSceneKey = btn.getAttribute('data-scene') || 'rain';
          mvuData = buildMvuSnapshot();
          renderChatAndScene();
          window.eventEmit(window.Mvu.events.VARIABLE_UPDATE_ENDED);
        });
      });

      document.getElementById('pv-sim-gen-ended').addEventListener('click', () => {
        const nextId = chatFloors.length;
        const s = SCENES[curSceneKey];
        chatFloors.push({
          message_id: nextId,
          is_user: false,
          name: '守岸人',
          mes: '第 ' + nextId + ' 楼新剧情：在「' + s.location + '」中，' + s.mood + '的气息随潮声漫开。',
        });
        renderChatAndScene();
        window.eventEmit(window.tavern_events.GENERATION_ENDED, nextId);
        window.eventEmit(window.Mvu.events.VARIABLE_UPDATE_ENDED);
      });

      document.getElementById('pv-sim-var-ended').addEventListener('click', () => {
        window.eventEmit(window.Mvu.events.VARIABLE_UPDATE_ENDED);
      });

      document.getElementById('send_textarea').addEventListener('keydown', (e) => {
        const info = document.getElementById('pv-key-status');
        if (info) info.textContent = '宿主输入框捕获按键：key=' + JSON.stringify(e.key) + '（已隔离，不应触发电台播放开关）';
      });

      function updateLifecycleReadout(note) {
        const el = document.getElementById('pv-lifecycle-status');
        const hasPanel = Boolean(document.getElementById('fx-main-panel'));
        const audioCount = document.querySelectorAll('audio').length;
        if (el) el.textContent = note + ' ｜ #fx-main-panel=' + (hasPanel ? '已挂载' : '已卸载') + ' ｜ audio=' + audioCount;
      }

      document.getElementById('pv-toggle-asset-source')?.addEventListener('click', () => {
        if (!LOCAL_RADIO_BASE) return;
        previewSourceMode = previewSourceMode === 'local' ? 'r2' : 'local';
        applyPreviewRadioBase(previewSourceMode);
        document.getElementById('pv-reload-runtime')?.click();
      });

      document.getElementById('pv-reload-runtime').addEventListener('click', async () => {
        const hub = window.__WUWA_V2_RUNTIME__;
        if (hub?.terminal?.teardown) {
          await hub.terminal.teardown('preview_reload');
        }
        updateLifecycleReadout('teardown 完成');
        setTimeout(() => {
          const oldTag = document.getElementById('preview-feixun-script');
          if (oldTag) oldTag.remove();
          const s = document.createElement('script');
          s.id = 'preview-feixun-script';
          s.src = './debug/feixun.bundle.js?t=' + Date.now();
          s.onload = () => {
            setTimeout(() => {
              updateLifecycleReadout('boot 完成');
              window.dispatchEvent(new CustomEvent('wuwa:terminal', { detail: { tab: 'discover' } }));
            }, 80);
          };
          document.body.appendChild(s);
        }, 80);
      });

      window.addEventListener('DOMContentLoaded', () => {
        setTimeout(() => {
          updateLifecycleReadout('首次启动完成');
          window.dispatchEvent(new CustomEvent('wuwa:terminal', { detail: { tab: 'discover' } }));
        }, 180);
      });
    })();
  </script>
  <script id="preview-feixun-script" src="./debug/feixun.bundle.js"></script>
</body>
</html>
`;
}

function main() {
  fs.mkdirSync(DIST_CARD_DIR, { recursive: true });
  const bundleExists = fs.existsSync(DEBUG_BUNDLE_PATH);
  const bundleSizeKb = bundleExists
    ? Math.round((fs.statSync(DEBUG_BUNDLE_PATH).size / 1024) * 10) / 10
    : 0;
  const localAssetsReady = fs.existsSync(DIST_R2_RADIO_DIR);
  const html = buildPreviewHtml({ bundleExists, bundleSizeKb, localAssetsReady });
  fs.writeFileSync(OUTPUT_HTML_PATH, html, 'utf8');
  console.log(`[build-radio-preview] 生成预览页: ${OUTPUT_HTML_PATH}`);
  if (!bundleExists) {
    console.warn(`[build-radio-preview] 提示: 尚未检测到 ${DEBUG_BUNDLE_PATH}，请随后运行 npm run v2:build`);
  }
}

main();
