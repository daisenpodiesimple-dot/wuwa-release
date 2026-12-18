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
  buildPreviewStoryPartEntries,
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

export function buildIframeBootstrapScript(scenariosJson, wbEntriesJson, bundleCodeJson) {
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

  const EXCLUDED_MAINLINE_VERSIONS = new Set(['1.4', '2.1', '2.3']);
  function toPosInt(val) {
    if (val === undefined || val === null || val === '') return null;
    const n = parseInt(String(val).trim(), 10);
    return Number.isFinite(n) && n >= 1 ? n : null;
  }
  function normVer(val) {
    return String(val ?? '').trim().replace(/^v/i, '');
  }
  function extractWbVer(name) {
    const s = String(name || '');
    const m = s.match(/🎬\\uFE0F?\\s*v?(\\d+\\.\\d+)/i) || s.match(/✍️\\s*v?(\\d+\\.\\d+)/i);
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

  function parseMeta(entry) {
    const name = String(entry?.name || '').trim();
    const ver = extractWbVer(name);
    const hasSideTag = /\\[\\s*(?:支线|伴星)\\s*\\]/.test(name);
    if (name.includes('🎬')) {
      const isSide = hasSideTag || EXCLUDED_MAINLINE_VERSIONS.has(ver) || /3\\.4上|边缘幻梦|邊緣幻夢|叶落无声|老人[“"']?鱼[”"']?海|唯你的长夏/.test(name);
      const kind = isSide ? 'side-summary' : 'main-summary';
      let partStart = null, partEnd = null;
      const rm = name.match(/[（(]\\s*[Pp]\\s*(\\d+)\\s*[-–—~]\\s*[Pp]\\s*(\\d+)\\s*[）)]/);
      if (rm) { partStart = toPosInt(rm[1]); partEnd = toPosInt(rm[2]); }
      else if (kind === 'main-summary') {
        if (ver === '3.3' && (/3\\.3上/.test(name) || name.includes('昨夜群星'))) { partStart = 1; partEnd = 4; }
        else if (ver === '3.3' && (/3\\.3下/.test(name) || name.includes('在熔解的夜空下'))) { partStart = 5; partEnd = 7; }
        else if (ver === '3.4' && (/3\\.4下/.test(name) || name.includes('我们选择天空'))) { partStart = 4; partEnd = 5; }
        else if (ver === '3.7') { partStart = 1; partEnd = 3; }
      }
      return { kind, ver, act: null, partStart, partEnd, weightPart: null };
    }
    const pm = name.match(/✍️\\s*v\\d+\\.\\d+[\\s_]*[Pp](?:art\\s*)?(\\d+)/);
    const act = pm ? toPosInt(pm[1]) : null;
    const isSide = hasSideTag || name.includes('伴星') || EXCLUDED_MAINLINE_VERSIONS.has(ver);
    const weightPart = ver === '3.4' && name.includes('我们选择天空') && Number.isFinite(act) && act < 4 ? act + 3 : act;
    return { kind: isSide ? 'side' : 'main', ver, act, partStart: null, partEnd: null, weightPart };
  }

  function isSegmentCovered(partStart, partEnd, targetPartNum, needPartNums) {
    if (partStart == null || partEnd == null || partEnd < partStart) return false;
    if (partEnd >= targetPartNum) return false;
    for (let p = partStart; p <= partEnd; p++) {
      if (!needPartNums.has(p)) return false;
    }
    return true;
  }

  window.WUWA_WB_CTRL = Object.freeze({
    async activateTempJumpSummaries(payload, opts = {}) {
      const versRaw = Array.isArray(payload) ? payload : (payload?.versions || payload?.skippedFullVersions || []);
      const partsRaw = Array.isArray(payload) ? [] : (payload?.parts || payload?.skippedLeadingParts || []);
      const targetVers = [...new Set(versRaw.map(normVer).filter(Boolean))];
      const rounds = Math.max(1, Number(opts?.ttlRounds) || 1);
      const verSet = new Set(targetVers);
      const partsByVer = new Map();
      partsRaw.forEach((p) => {
        if (!p || typeof p !== 'object') return;
        const v = normVer(p.version);
        const wp = parseInt(p.weightPartNum ?? p.partNum, 10);
        const tp = parseInt(p.targetPartNum, 10);
        if (!v || EXCLUDED_MAINLINE_VERSIONS.has(v) || !Number.isFinite(wp) || wp < 1) return;
        let bucket = partsByVer.get(v);
        if (!bucket) { bucket = { needPartNums: new Set(), targetPartNum: null }; partsByVer.set(v, bucket); }
        bucket.needPartNums.add(wp);
        if (Number.isFinite(tp) && tp >= 1) {
          bucket.targetPartNum = bucket.targetPartNum === null ? tp : Math.min(bucket.targetPartNum, tp);
        }
      });
      const activePool = wbEntries.filter((e) => e && e.enabled && !/[(（]繁[)）]/.test(e.name));
      const matchedByUid = new Map();
      activePool.forEach((e) => {
        const meta = parseMeta(e);
        if (meta.kind === 'main-summary' && meta.ver && !EXCLUDED_MAINLINE_VERSIONS.has(meta.ver) && verSet.has(meta.ver)) {
          matchedByUid.set(e.uid, e);
        }
      });
      for (const [ver, bucket] of partsByVer.entries()) {
        const needPartNums = bucket.needPartNums;
        const effectiveTarget = bucket.targetPartNum ?? Math.max(...needPartNums) + 1;
        const segCandidates = activePool
          .map((e) => ({ e, meta: parseMeta(e) }))
          .filter(({ meta }) => meta.kind === 'main-summary' && meta.ver === ver && isSegmentCovered(meta.partStart, meta.partEnd, effectiveTarget, needPartNums))
          .sort((a, b) => (b.meta.partEnd - b.meta.partStart) - (a.meta.partEnd - a.meta.partStart) || a.meta.partStart - b.meta.partStart);
        for (const { e, meta } of segCandidates) {
          if (!isSegmentCovered(meta.partStart, meta.partEnd, effectiveTarget, needPartNums)) continue;
          if (!matchedByUid.has(e.uid)) matchedByUid.set(e.uid, e);
          for (let p = meta.partStart; p <= meta.partEnd; p++) needPartNums.delete(p);
        }
        if (needPartNums.size > 0) {
          activePool
            .map((e) => ({ e, meta: parseMeta(e) }))
            .filter(({ meta }) => meta.kind === 'main' && meta.ver === ver && Number.isFinite(meta.weightPart) && needPartNums.has(meta.weightPart))
            .sort((a, b) => a.meta.weightPart - b.meta.weightPart)
            .forEach(({ e }) => { if (!matchedByUid.has(e.uid)) matchedByUid.set(e.uid, e); });
        }
      }
      const matched = [...matchedByUid.values()];
      const matchedSet = new Set(matched.map((e) => e.uid));
      wbEntries.forEach((e) => { e.strategy.type = matchedSet.has(e.uid) ? 'constant' : 'selective'; });
      const matchedVerSet = new Set(matched.map((e) => parseMeta(e).ver).filter((v) => v && !EXCLUDED_MAINLINE_VERSIONS.has(v)));
      const unionVers = [...new Set([...targetVers, ...partsByVer.keys()])];
      wbTempState = matched.length > 0
        ? {
            active: true, uids: matched.map((e) => e.uid), names: matched.map((e) => e.name),
            versions: unionVers.filter((v) => matchedVerSet.has(v)), armedAtDepth: mockDepth,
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
    document.getElementById('host-open-console')?.addEventListener('click', () => window.dispatchEvent(new CustomEvent('wuwa:plot-open', { detail: { action: 'toggle' }, cancelable: true })));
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
    safeJsonEmbed([...buildPreviewSummaryEntries(), ...buildPreviewStoryPartEntries()]),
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

const isMain = (() => {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync.native(path.resolve(process.argv[1])).toLowerCase() === fs.realpathSync.native(fileURLToPath(import.meta.url)).toLowerCase();
  } catch {
    return path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase();
  }
})();

if (isMain) {
  main().catch((err) => {
    console.error('[plot-preview] 构建失败:', err);
    process.exit(1);
  });
}
