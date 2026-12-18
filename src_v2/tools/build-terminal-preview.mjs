#!/usr/bin/env node
/**
 * @file src_v2/tools/build-terminal-preview.mjs
 * @description 编译最新 terminal 与 worldbook-ctrl 真实产物，生成离线全功能预览页
 *              `dist_card/terminal-preview.html` 与 `dist_card/radio-terminal-preview.html`。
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
import { PREVIEW_HOST_CSS, buildPreviewBodyHtml } from './preview-host-ui.mjs';
import { EMBEDDED_CG_MAP } from '../packages/terminal/data/cg-embedded-map.js';
import { buildMiniJqScript, buildOfflineMediaAndFetchScript } from './preview-host-runtime.mjs';
import { buildMockTavernHostScript } from './preview-tavern-bridge.mjs';
import {
  createRichPreviewWorldbookEntries,
  createExtraScrollableFloors,
  buildPlotAndRoutingScript,
} from './preview-worldbook-plot.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../..');
const TERMINAL_ENTRY_PATH = path.join(ROOT_DIR, 'src_v2', 'packages', 'terminal', 'index.js');
const WORLDBOOK_ENTRY_PATH = path.join(ROOT_DIR, 'src_v2', 'packages', 'worldbook-ctrl', 'index.js');
const DIST_CARD_DIR = path.join(ROOT_DIR, 'dist_card');
const DIST_R2_RADIO_DIR = path.join(ROOT_DIR, 'dist_r2', 'radio');
const OUTPUT_HTML_PATH = path.join(DIST_CARD_DIR, 'terminal-preview.html');
const RADIO_OUTPUT_HTML_PATH = path.join(DIST_CARD_DIR, 'radio-terminal-preview.html');

const noMinify = process.argv.includes('--no-minify');

async function compilePackageBundle(entryPath, filename) {
  const result = await esbuild.build({
    entryPoints: [entryPath],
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
  new vm.Script(code, { filename });
  return code;
}

function buildWorkbenchHtml({ terminalCode, terminalSizeKb, wbCode, wbSizeKb, localAssetsReady, title, defaultView }) {
  const mockData = createPreviewMockDataBundle();
  mockData.MOCK_WORLDBOOK = createRichPreviewWorldbookEntries();
  mockData.INITIAL_FLOORS = [...mockData.INITIAL_FLOORS, ...createExtraScrollableFloors()];
  const safeTerminalJson = JSON.stringify(terminalCode).replace(/</g, '\\u003c');
  const safeWbJson = JSON.stringify(wbCode).replace(/</g, '\\u003c');
  const safeMockDataJson = JSON.stringify(mockData).replace(/</g, '\\u003c');
  const safeCgMapJson = JSON.stringify(EMBEDDED_CG_MAP).replace(/</g, '\\u003c');
  const safeScenesJson = JSON.stringify(PREVIEW_SCENES).replace(/</g, '\\u003c');
  const mockAiSource = buildMockAiResponse.toString().replace(/<\/(script)/gi, '<\\/$1');

  return String.raw`<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${title}</title>
  <style>${PREVIEW_HOST_CSS}</style>
</head>
<body>
${buildPreviewBodyHtml({ bundleSizeKb: terminalSizeKb, wbSizeKb })}
  <script>
    (function setupTerminalPreviewWorkbench() {
      const nativeSetInterval = window.setInterval.bind(window);
      const nativeSetTimeout = window.setTimeout.bind(window);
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
      const LOCAL_RADIO_BASE = LOCAL_ASSETS_READY ? '../dist_r2/radio/' : '';
      const RADIO_CFG_KEY = 'wuwa_radio_config_v2';
      let previewSourceMode = (LOCAL_ASSETS_READY && window.location.protocol !== 'file:') ? 'local' : 'offline';

      function applyPreviewRadioBase(mode) {
        previewSourceMode = mode;
        let prev = {};
        try { prev = JSON.parse(localStorage.getItem(RADIO_CFG_KEY) || '{}') || {}; } catch {}
        const r2BaseUrl = mode === 'local' && LOCAL_RADIO_BASE ? LOCAL_RADIO_BASE : 'file:///offline-preview/';
        const next = { autoBgmEnabled: false, autoBgmInterval: 4, volume: 0.85, ...prev, mediaSource: 'r2', r2BaseUrl };
        try { localStorage.setItem(RADIO_CFG_KEY, JSON.stringify(next)); } catch {}
      }

      ${buildMiniJqScript()}
      ${buildOfflineMediaAndFetchScript(safeCgMapJson)}
      ${buildMockTavernHostScript({ safeScenesJson, safeMockDataJson, mockAiSource })}

      function renderChatAndScene() {
        const chatEl = document.getElementById('chat');
        if (chatEl) {
          chatEl.innerHTML = chatFloors.map((f) =>
            '<article class="mes" mesid="' + f.message_id + '" is_user="' + (f.is_user ? 'true' : 'false') + '">' +
              '<div class="mes-avatar" aria-hidden="true">' + String(f.name || '？').slice(0, 1) + '</div>' +
              '<div class="mes-body"><div class="mes-head"><b>' + f.name + '</b><span>#' + f.message_id + '</span></div>' +
              '<div class="mes_text">' + String(f.mes || '').replace(/</g, '&lt;') + '</div></div></article>'
          ).join('');
        }
        const s = SCENES[curSceneKey];
        const ro = document.getElementById('pv-scene-readout');
        if (ro) ro.textContent = s.label + ' · ' + s.time;
        renderMvuInspector();
      }
      renderChatAndScene();

      function refreshHealthDiagnostics() {
        const errCnt = runtimeErrors.length;
        const kp = document.getElementById('pv-kpi-panels');
        const kw = document.getElementById('pv-kpi-wb');
        const ke = document.getElementById('pv-kpi-errors');
        const keb = document.getElementById('pv-kpi-err-box');
        const badge = document.getElementById('pv-error-badge');
        const domH = document.getElementById('pv-dom-health');
        const errPre = document.getElementById('pv-error-log');
        if (kp) kp.textContent = String(document.querySelectorAll('#fx-main-panel').length);
        if (kw) kw.textContent = String(document.querySelectorAll('#wb-switcher-panel').length);
        if (ke) ke.textContent = String(errCnt);
        if (keb) keb.classList.toggle('is-err', errCnt > 0);
        if (domH) domH.textContent = '悬浮球：' + document.querySelectorAll('#fx-floating-ball').length + ' ｜ 样式表：' + document.querySelectorAll('#fx-style').length;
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

      ${buildPlotAndRoutingScript(defaultView)}

      window.__PREVIEW_TERMINAL_SOURCE__ = ${safeTerminalJson};
      window.__PREVIEW_WORLDBOOK_SOURCE__ = ${safeWbJson};

      function injectBundleScript(id, source, sourceUrl) {
        document.getElementById(id)?.remove();
        const s = document.createElement('script');
        s.id = id;
        s.textContent = source + '\n//# sourceURL=' + sourceUrl;
        document.body.appendChild(s);
      }

      function mountAllBundles() {
        injectBundleScript('preview-worldbook-script', window.__PREVIEW_WORLDBOOK_SOURCE__, 'worldbook-ctrl.preview.bundle.js');
        injectBundleScript('preview-terminal-script', window.__PREVIEW_TERMINAL_SOURCE__, 'terminal.preview.bundle.js');
      }

      document.getElementById('pv-dev-toggle')?.addEventListener('click', () => {
        const dock = document.getElementById('pv-inspector-dock');
        applyDockOpen(Boolean(dock?.hidden));
      });
      document.getElementById('pv-dev-close')?.addEventListener('click', () => applyDockOpen(false));
      document.getElementById('pv-refresh-mvu')?.addEventListener('click', renderMvuInspector);
      document.getElementById('pv-toggle-theme')?.addEventListener('click', () => document.getElementById('fx-theme-switch')?.click());
      document.querySelectorAll('[data-pv-jump]').forEach((btn) => {
        btn.addEventListener('click', () => { void jumpToPreviewView(btn.getAttribute('data-pv-jump')); });
      });
      document.querySelectorAll('[data-pv-mode]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const mode = btn.getAttribute('data-pv-mode');
          const sel = window.innerWidth <= 680 ? 'input[name="fx-phone-home"][value="' + mode + '"]' : 'input[name="fx-desktop-home"][value="' + mode + '"]';
          const input = document.querySelector(sel);
          if (input) { input.checked = true; input.dispatchEvent(new Event('change', { bubbles: true })); }
        });
      });
      document.querySelectorAll('[data-pv-companion]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const val = btn.getAttribute('data-pv-companion');
          document.querySelector('#fx-pc-companion-seg button[data-val="' + val + '"]')?.click();
        });
      });
      document.getElementById('pv-sim-gen-ended')?.addEventListener('click', () => {
        const ta = document.getElementById('send_textarea');
        const txt = String(ta?.value || '').trim() || '今州夜色正好，终端同步一切稳定。';
        if (ta) ta.value = '';
        chatFloors.push({ message_id: chatFloors.length, is_user: true, name: '漂泊者', mes: txt });
        renderChatAndScene();
        window.eventEmit(window.tavern_events.GENERATION_ENDED, chatFloors.length - 1);
      });
      document.getElementById('pv-reload-runtime')?.addEventListener('click', async () => {
        await window.__WUWA_V2_RUNTIME__?.terminal?.teardown?.('preview_reload');
        await window.__WUWA_V2_RUNTIME__?.['worldbook-ctrl']?.teardown?.('preview_reload');
        nativeSetTimeout(() => {
          mountAllBundles();
          void waitAndAutoOpen('热重载就绪');
        }, 60);
      });

      async function waitAndAutoOpen(statusText) {
        await waitForCond(() => Boolean(document.getElementById('fx-main-panel') && window.__WUWA_V2_RUNTIME__?.terminal && window.WUWA_WB_CTRL), 3000);
        await waitMs(80);
        await jumpToPreviewView(qView || 'home');
        await waitMs(80);
        const st = document.getElementById('pv-lifecycle-status');
        if (st) st.textContent = statusText;
        refreshHealthDiagnostics();
      }

      window.addEventListener('DOMContentLoaded', () => {
        mountAllBundles();
        void waitAndAutoOpen('就绪');
        nativeSetInterval(refreshHealthDiagnostics, 1000);
      });
    })();
  </script>
</body>
</html>
`;
}

function validateHtmlInlineScripts(html, label) {
  const scriptRe = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let match;
  let count = 0;
  while ((match = scriptRe.exec(html)) !== null) {
    if (/\bsrc\s*=/i.test(match[1] || '')) continue;
    count++;
    new vm.Script(match[2], { filename: `${label}.inline.js` });
  }
  if (count === 0) throw new Error(`${label}: 未找到内联 <script> 块`);
  return count;
}

async function main() {
  fs.mkdirSync(DIST_CARD_DIR, { recursive: true });
  const [terminalCode, wbCode] = await Promise.all([
    compilePackageBundle(TERMINAL_ENTRY_PATH, 'terminal.preview.bundle.js'),
    compilePackageBundle(WORLDBOOK_ENTRY_PATH, 'worldbook-ctrl.preview.bundle.js'),
  ]);
  const terminalSizeKb = (Buffer.byteLength(terminalCode, 'utf8') / 1024).toFixed(1);
  const wbSizeKb = (Buffer.byteLength(wbCode, 'utf8') / 1024).toFixed(1);
  const localAssetsReady = fs.existsSync(DIST_R2_RADIO_DIR);

  const terminalHtml = buildWorkbenchHtml({
    terminalCode, terminalSizeKb, wbCode, wbSizeKb, localAssetsReady,
    title: '终端与世界书离线预览 · WuWa V2',
    defaultView: 'home',
  });
  const radioHtml = buildWorkbenchHtml({
    terminalCode, terminalSizeKb, wbCode, wbSizeKb, localAssetsReady,
    title: '先约电台离线预览 · WuWa V2',
    defaultView: 'radio-lyrics',
  });

  const tScripts = validateHtmlInlineScripts(terminalHtml, 'terminal-preview');
  const rScripts = validateHtmlInlineScripts(radioHtml, 'radio-terminal-preview');
  fs.writeFileSync(OUTPUT_HTML_PATH, terminalHtml, 'utf8');
  fs.writeFileSync(RADIO_OUTPUT_HTML_PATH, radioHtml, 'utf8');
  const tKb = (Buffer.byteLength(terminalHtml, 'utf8') / 1024).toFixed(1);
  const rKb = (Buffer.byteLength(radioHtml, 'utf8') / 1024).toFixed(1);
  console.log(`🎉 [build-terminal-preview] 已生成: terminal-preview.html (${tKb} KB, scripts ${tScripts}) & radio-terminal-preview.html (${rKb} KB, scripts ${rScripts}) | terminal ${terminalSizeKb} KB + worldbook-ctrl ${wbSizeKb} KB`);
}

main().catch((err) => {
  console.error('❌ [build-terminal-preview] 生成失败:', err);
  process.exit(1);
});
