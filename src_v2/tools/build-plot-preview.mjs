#!/usr/bin/env node
/**
 * src_v2/tools/build-plot-preview.mjs
 *
 * 将真实 `src_v2/packages/plot-logic/index.js` 编译打包进独立可交互预览页：
 * `dist_card/preview/plot-trail-preview.html`
 * 用法：
 *   node src_v2/tools/build-plot-preview.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import {
  buildPreviewHostHtml,
  buildPreviewOuterHtml,
  buildPreviewScenarios,
  buildPreviewSummaryEntries,
} from './plot-preview-mocks.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WORKSPACE_ROOT = path.resolve(__dirname, '..', '..');
const ENTRY_PATH = path.join(WORKSPACE_ROOT, 'src_v2', 'packages', 'plot-logic', 'index.js');
const OUTPUT_PATH = path.join(WORKSPACE_ROOT, 'dist_card', 'preview', 'plot-trail-preview.html');

function safeJsonEmbed(val) {
  return JSON.stringify(val)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function buildIframeBootstrapScript(scenariosJson, wbEntriesJson, bundleCodeJson) {
  return `
window.__WUWA_ASSET_BASE_OVERRIDE__ = '../../';
window.__WUWA_SIMULATE_BROKEN_CDN__ = false;
window.__PREVIEW_SCENARIOS__ = ${scenariosJson};
window.__PREVIEW_RUNTIME_ERRORS__ = [];
window.addEventListener('error', function(e) {
  window.__PREVIEW_RUNTIME_ERRORS__.push((e.error && e.error.stack) || (e.message + ' @' + e.lineno + ':' + e.colno));
});
window.addEventListener('unhandledrejection', function(e) {
  window.__PREVIEW_RUNTIME_ERRORS__.push('PromiseRejection: ' + (e.reason && (e.reason.stack || e.reason.message || String(e.reason))));
});

(function setupMockTavernHost() {
  const clone = (v) => (v == null ? v : JSON.parse(JSON.stringify(v)));
  const listeners = new Map();
  const globalStore = { wuwa_story_ui_dark: true };
  let activeButtonName = '🎬 剧情控制台';
  let currentScenarioKey = 'v13_ps';
  let mockDepth = window.__PREVIEW_SCENARIOS__[currentScenarioKey].depth;
  let mockMvu = { stat_data: clone(window.__PREVIEW_SCENARIOS__[currentScenarioKey].stat) };
  const wbEntries = ${wbEntriesJson};
  let wbTempState = { active: false, uids: [], names: [], versions: [], armedAtDepth: 0, expireAtDepth: 0, sourceLabel: '' };
  let wbRestoreCount = 0;

  function emitEv(name) {
    const args = Array.prototype.slice.call(arguments, 1);
    const list = listeners.get(name) || [];
    list.slice().forEach((fn) => { try { fn.apply(null, args); } catch (err) { window.__PREVIEW_RUNTIME_ERRORS__.push(err.stack || String(err)); } });
  }

  function extractWbVer(name) {
    const m = String(name || '').match(/🎬\\uFE0F?\\s*v?(\\d+\\.\\d+)/i);
    return m ? m[1] : '';
  }

  function renderHostPanels() {
    const depthEl = document.getElementById('host-depth-label');
    if (depthEl) depthEl.textContent = '当前楼层：' + mockDepth;
    const lockEl = document.getElementById('host-lock-status');
    if (lockEl) lockEl.textContent = mockMvu?.stat_data?._trans_prompt ? '存在跳转/推进过渡锁（发送下一轮自动解除）' : '当前无过渡锁';
    const badgeEl = document.getElementById('host-wb-badge');
    if (badgeEl) {
      badgeEl.classList.toggle('is-blue', wbTempState.active);
      badgeEl.textContent = wbTempState.active
        ? '临时载入: ' + wbTempState.uids.length + ' 条（至第 ' + wbTempState.expireAtDepth + ' 楼）· 已恢复 ' + wbRestoreCount + ' 次'
        : '临时载入: 0 条 · 已恢复 ' + wbRestoreCount + ' 次';
    }
    const listEl = document.getElementById('host-wb-list');
    if (listEl) {
      const activeSet = new Set(wbTempState.uids);
      listEl.replaceChildren();
      wbEntries.forEach((entry) => {
        const isOn = activeSet.has(entry.uid);
        const row = document.createElement('div');
        row.className = 'host-wb-item' + (isOn ? ' is-temp-blue' : '');
        const label = document.createElement('span');
        label.textContent = entry.name;
        const lamp = document.createElement('span');
        lamp.className = 'host-wb-lamp';
        lamp.textContent = isOn ? '🔵 临时载入' : '🟢 按需触发';
        row.append(label, lamp);
        listEl.append(row);
      });
    }
  }

  function dispatchWbChanged() {
    window.dispatchEvent(new CustomEvent('wuwa:wb-temp-summaries-changed', { detail: clone(wbTempState) }));
  }

  window.WUWA_WB_CTRL = Object.freeze({
    async activateTempJumpSummaries(versions, opts = {}) {
      const targetVers = Array.isArray(versions) ? versions.map((v) => String(v || '').replace(/^v/i, '').trim()).filter(Boolean) : [];
      const rounds = Math.max(1, Number(opts?.ttlRounds) || 1);
      const verSet = new Set(targetVers);
      const matched = wbEntries.filter((e) => e.enabled && !/[\\(（]繁[\\)）]/.test(e.name) && verSet.has(extractWbVer(e.name)));
      const matchedSet = new Set(matched.map((e) => e.uid));
      wbEntries.forEach((e) => { e.strategy.type = matchedSet.has(e.uid) ? 'constant' : 'selective'; });
      const matchedVerSet = new Set(matched.map((e) => extractWbVer(e.name)).filter(Boolean));
      wbTempState = matched.length > 0
        ? {
            active: true, uids: matched.map((e) => e.uid), names: matched.map((e) => e.name),
            versions: targetVers.filter((v) => matchedVerSet.has(v)), armedAtDepth: mockDepth,
            expireAtDepth: mockDepth + rounds * 2, sourceLabel: String(opts?.sourceLabel || ''),
          }
        : { active: false, uids: [], names: [], versions: [], armedAtDepth: 0, expireAtDepth: 0, sourceLabel: '' };
      renderHostPanels();
      dispatchWbChanged();
      notifyParentState();
      return { ok: true, activatedCount: matched.length, activatedNames: wbTempState.names.slice(), versions: wbTempState.versions.slice(), armedAtDepth: wbTempState.armedAtDepth, expireAtDepth: wbTempState.expireAtDepth, sourceLabel: wbTempState.sourceLabel };
    },
    async clearTempJumpSummaries() {
      const restoredCount = wbTempState.uids.length;
      wbEntries.forEach((e) => { e.strategy.type = 'selective'; });
      wbTempState = { active: false, uids: [], names: [], versions: [], armedAtDepth: 0, expireAtDepth: 0, sourceLabel: '' };
      if (restoredCount > 0) wbRestoreCount += 1;
      renderHostPanels();
      dispatchWbChanged();
      notifyParentState();
      return { ok: true, restoredCount };
    },
    getTempJumpSummaryState() { return clone(wbTempState); },
  });

  function MiniJq(sel) {
    if (typeof sel === 'function') {
      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', sel, { once: true });
      else setTimeout(sel, 0);
      return;
    }
    const nodes = !sel ? [] : (sel === window || sel === document || sel instanceof Element || sel instanceof Document) ? [sel] : Array.from(document.querySelectorAll(sel));
    return {
      nodes,
      on(ev, arg2, arg3) {
        const deleg = typeof arg2 === 'string' && typeof arg3 === 'function' ? arg2 : null;
        const fn = deleg ? arg3 : arg2;
        const evName = String(ev).split('.')[0];
        nodes.forEach((n) => n.addEventListener(evName, (e) => {
          if (!deleg) return fn.call(n, e);
          const hit = e.target?.closest?.(deleg);
          if (hit && n.contains(hit)) fn.call(hit, Object.create(e, { currentTarget: { value: hit }, target: { value: e.target } }));
        }));
        return this;
      },
      off() { return this; },
      attr(k) { return nodes[0]?.getAttribute?.(k); },
    };
  }

  window.$ = window.jQuery = MiniJq;
  window.tavern_events = { CHAT_CHANGED: 'CHAT_CHANGED', CHARACTER_PAGE_LOADED: 'CHARACTER_PAGE_LOADED', WORLDINFO_UPDATED: 'WORLDINFO_UPDATED' };
  window.eventOn = (name, fn) => {
    if (!listeners.has(name)) listeners.set(name, []);
    listeners.get(name).push(fn);
    return { stop: () => window.eventRemoveListener(name, fn) };
  };
  window.eventRemoveListener = (name, fn) => {
    const arr = listeners.get(name);
    if (!arr) return;
    const idx = arr.indexOf(fn);
    if (idx !== -1) arr.splice(idx, 1);
  };
  window.waitGlobalInitialized = async () => true;
  window.getLastMessageId = () => mockDepth;
  window.getVariables = ({ type } = {}) => (type === 'global' ? clone(globalStore) : {});
  window.updateVariablesWith = async (fn, { type } = {}) => {
    if (type === 'global' && typeof fn === 'function') {
      const next = fn(clone(globalStore)) || {};
      Object.assign(globalStore, next);
      notifyParentState();
    }
  };
  window.insertOrAssignVariables = (obj, { type } = {}) => { if (type === 'global') Object.assign(globalStore, obj || {}); };
  window.injectPrompts = () => {};
  window.uninjectPrompts = () => {};
  window.replaceScriptButtons = (arr) => { if (arr?.[0]?.name) activeButtonName = arr[0].name; };
  window.appendInexistentScriptButtons = window.replaceScriptButtons;
  window.getButtonEvent = (name) => 'SCRIPT_BTN_' + name;
  window.setChatMessages = async () => {};
  window.toastr = {
    info: (m) => { const t = document.getElementById('host-toast'); if (t) t.textContent = m; },
    success: (m) => { const t = document.getElementById('host-toast'); if (t) t.textContent = m; },
    warning: (m) => { const t = document.getElementById('host-toast'); if (t) t.textContent = m; },
    error: (m) => { const t = document.getElementById('host-toast'); if (t) t.textContent = m; },
  };
  window.TavernHelper = { setChatMessages: window.setChatMessages };
  window.SillyTavern = {
    getContext: () => ({
      chatId: 'preview-chat-' + currentScenarioKey, characterId: 0,
      chat: Array.from({ length: Math.max(1, mockDepth + 1) }, (_, i) => ({ mes: 'mock #' + i })),
    }),
  };
  window.Mvu = {
    events: { VARIABLE_UPDATE_ENDED: 'MVU_VARIABLE_UPDATE_ENDED' },
    getMvuData: async () => clone(mockMvu),
    replaceMvuData: async (next) => {
      mockMvu = clone(next);
      renderHostPanels();
      emitEv('MVU_VARIABLE_UPDATE_ENDED', clone(mockMvu), null);
      notifyParentState();
    },
  };

  async function advanceMockFloor(delta) {
    mockDepth += delta;
    if (mockMvu?.stat_data) {
      mockMvu.stat_data._trans_prompt = null;
      mockMvu.stat_data._trans_depth = null;
      if (mockMvu.stat_data.指令 && typeof mockMvu.stat_data.指令 === 'object') {
        mockMvu.stat_data.指令.推进剧情 = null;
        mockMvu.stat_data.指令.跳转版本 = null;
        mockMvu.stat_data.指令.跳转版本_选项 = null;
        mockMvu.stat_data.指令.修改后日谈模式为 = null;
      }
    }
    if (wbTempState.active && mockDepth >= wbTempState.expireAtDepth) await window.WUWA_WB_CTRL.clearTempJumpSummaries();
    renderHostPanels();
    emitEv('MVU_VARIABLE_UPDATE_ENDED', clone(mockMvu), null);
    notifyParentState();
  }

  function notifyParentState() {
    try {
      const textarea = document.getElementById('send_textarea');
      window.parent?.postMessage({
        type: 'wuwa-preview-state', scenario: currentScenarioKey, depth: mockDepth,
        brokenCdn: Boolean(window.__WUWA_SIMULATE_BROKEN_CDN__), darkMode: globalStore.wuwa_story_ui_dark !== false,
        errors: window.__PREVIEW_RUNTIME_ERRORS__.slice(), statData: clone(mockMvu.stat_data),
        wbTempState: clone(wbTempState), wbRestoreCount, sendTextareaValue: textarea ? String(textarea.value || '') : '',
      }, '*');
    } catch {}
  }

  window.addEventListener('message', async (ev) => {
    const msg = ev?.data;
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'load-scenario') {
      const sc = window.__PREVIEW_SCENARIOS__[msg.key];
      if (!sc) return;
      currentScenarioKey = msg.key;
      mockDepth = sc.depth;
      mockMvu = { stat_data: clone(sc.stat) };
      wbEntries.forEach((e) => { e.strategy.type = 'selective'; });
      wbTempState = { active: false, uids: [], names: [], versions: [], armedAtDepth: 0, expireAtDepth: 0, sourceLabel: '' };
      renderHostPanels();
      emitEv('MVU_VARIABLE_UPDATE_ENDED', clone(mockMvu), null);
      if (msg.openAfter !== false) window.dispatchEvent(new CustomEvent('wuwa:plot-open', { detail: { view: msg.view || 'current' } }));
      notifyParentState();
    } else if (msg.type === 'open-plot') {
      window.dispatchEvent(new CustomEvent('wuwa:plot-open', { detail: { view: msg.view || 'atlas' } }));
    } else if (msg.type === 'toggle-broken-cdn') {
      window.__WUWA_SIMULATE_BROKEN_CDN__ = Boolean(msg.enabled);
      if (msg.enabled) window.dispatchEvent(new CustomEvent('wuwa:plot-open', { detail: { view: 'current' } }));
      notifyParentState();
    } else if (msg.type === 'toggle-theme') {
      const themeBtn = document.querySelector('.wuwa-plot-trail-dialog > div')?.shadowRoot?.querySelector('[data-action="toggle-theme"]');
      if (themeBtn) themeBtn.click();
      else {
        globalStore.wuwa_story_ui_dark = globalStore.wuwa_story_ui_dark === false;
        window.dispatchEvent(new CustomEvent('wuwa:plot-open', { detail: { view: 'atlas' } }));
      }
      notifyParentState();
    } else if (msg.type === 'advance-depth') {
      await advanceMockFloor(2);
    } else if (msg.type === 'reset-prefs') {
      try { for (const k of Object.keys(window.localStorage)) if (k.startsWith('wuwa.plotTrail.')) window.localStorage.removeItem(k); } catch {}
      document.querySelector('.wuwa-plot-trail-dialog > div')?.shadowRoot?.querySelector('[data-action="close-trail"]')?.click();
      setTimeout(() => window.dispatchEvent(new CustomEvent('wuwa:plot-open', { detail: { view: 'atlas' } })), 30);
    } else if (msg.type === 'sync-snapshot') notifyParentState();
  });

  document.addEventListener('DOMContentLoaded', () => {
    renderHostPanels();
    document.getElementById('host-open-console')?.addEventListener('click', () => emitEv('SCRIPT_BTN_' + activeButtonName));
    document.querySelectorAll('[data-host-plot-view]').forEach((btn) => {
      btn.addEventListener('click', () => window.dispatchEvent(new CustomEvent('wuwa:plot-open', { detail: { view: btn.dataset.hostPlotView || 'current' }, cancelable: true })));
    });
    const sendEl = document.getElementById('send_textarea');
    sendEl?.addEventListener('input', () => notifyParentState());
    document.getElementById('host-clear-input')?.addEventListener('click', () => {
      if (sendEl) sendEl.value = '';
      notifyParentState();
    });
    document.getElementById('host-send-msg')?.addEventListener('click', async () => {
      const hadText = Boolean(sendEl?.value?.trim());
      if (sendEl) sendEl.value = '';
      await advanceMockFloor(2);
      const t = document.getElementById('host-toast');
      if (t) t.textContent = hadText ? '已模拟发送过渡消息，楼层推进 +2' : '已模拟推进下一轮对话（+2楼）';
    });
    setTimeout(() => {
      emitEv('MVU_VARIABLE_UPDATE_ENDED', clone(mockMvu), null);
      window.dispatchEvent(new CustomEvent('wuwa:plot-open', { detail: { view: 'atlas' } }));
      notifyParentState();
    }, 80);
  });
})();

${bundleCodeJson ? `eval(${bundleCodeJson});` : ''}
`;
}

async function main() {
  const result = await esbuild.build({
    entryPoints: [ENTRY_PATH], bundle: true, write: false, format: 'iife',
    target: ['es2020'], charset: 'utf8', legalComments: 'none',
    loader: { '.css': 'text', '.html': 'text', '.txt': 'text' },
  });

  const bundleCode = result.outputFiles[0].text;
  new vm.Script(bundleCode, { filename: 'plot-logic.preview.bundle.js' });

  const frameScript = buildIframeBootstrapScript(
    safeJsonEmbed(buildPreviewScenarios()),
    safeJsonEmbed(buildPreviewSummaryEntries()),
    safeJsonEmbed(bundleCode)
  );
  const html = buildPreviewOuterHtml({
    frameScriptJson: safeJsonEmbed(frameScript),
    hostTemplateJson: safeJsonEmbed(buildPreviewHostHtml('__FRAME_SCRIPT__', '__BASE_HREF__')),
  });
  fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
  fs.writeFileSync(OUTPUT_PATH, html, 'utf8');
  console.log(`[plot-preview] 已构建交互预览页: ${path.relative(WORKSPACE_ROOT, OUTPUT_PATH)} (${(Buffer.byteLength(html, 'utf8') / 1024).toFixed(1)} KB)`);
}

main().catch((err) => {
  console.error('[plot-preview] 构建失败:', err);
  process.exit(1);
});
