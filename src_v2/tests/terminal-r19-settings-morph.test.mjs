import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as esbuild from 'esbuild';
import { uiState } from '../packages/terminal/core/state.js';
import { setConditionalVisible, bindSmoothDetails } from '../packages/terminal/ui/kit/conditional-fold.js';
import {
  DESKTOP_POSITION_KEY,
  FLOAT_POSITION_KEY,
  isPanelPositionDisplaced,
  syncWindowSettingsVisibility,
} from '../packages/terminal/ui/shell/window-pos-visibility.js';
import { fxGetDefaultPanelPos } from '../packages/terminal/ui/shell/panel-geometry.js';
import { MOBILE_FLOAT_POS_KEY } from '../packages/terminal/ui/shell/mobile-window-mode.js';
import { morphPanelGeometry, cancelPanelMorph } from '../packages/terminal/ui/shell/pc-window-morph.js';
import { syncPcBackdropScrim, setPcCompanionMode } from '../packages/terminal/ui/shell/pc-companion.js';
import { createAssetMinifyPlugin, minifyHtmlAsset } from '../tools/build-minify-plugin.mjs';
import { DisposableStore } from '../shared/utils/dom.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readTerminal = (rel) => fs.readFileSync(path.join(ROOT, 'packages/terminal', rel), 'utf8');

function createStorageMock() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
    clear: () => { map.clear(); },
  };
}

function createClassList(initial = []) {
  const set = new Set(initial);
  return {
    add: (...cls) => cls.forEach((c) => set.add(c)),
    remove: (...cls) => cls.forEach((c) => set.delete(c)),
    contains: (c) => set.has(c),
    toggle: (c, force) => {
      if (force === undefined) {
        if (set.has(c)) { set.delete(c); return false; }
        set.add(c); return true;
      }
      if (force) set.add(c); else set.delete(c);
      return Boolean(force);
    },
  };
}

function createStyleMock(initial = {}) {
  const props = new Map(Object.entries(initial));
  const style = {
    display: initial.display ?? '',
    width: initial.width ?? '',
    height: initial.height ?? '',
    left: initial.left ?? '',
    top: initial.top ?? '',
    setProperty: (k, v) => { props.set(k, String(v)); },
    getPropertyValue: (k) => props.get(k) || '',
    removeProperty: (k) => { props.delete(k); },
  };
  return style;
}

function createAnimNode({ display = 'block', height = 100, panel = null, reducedMotion = false } = {}) {
  const animations = [];
  const listeners = new Map();
  const node = {
    nodeType: 1,
    hidden: false,
    open: false,
    classList: createClassList(),
    style: createStyleMock({ display }),
    dataset: {},
    closest: (sel) => (sel === '#fx-main-panel' ? panel : null),
    ownerDocument: {
      defaultView: {
        matchMedia: () => ({ matches: reducedMotion }),
        getComputedStyle: () => ({
          paddingTop: '8px', paddingBottom: '8px', borderTopWidth: '0px', borderBottomWidth: '0px',
          marginTop: '0px', marginBottom: '0px', opacity: '1',
        }),
      },
    },
    getBoundingClientRect: () => ({ height: node.hidden || node.style.display === 'none' ? 0 : height }),
    animate(frames, options) {
      let resolveFn;
      let rejectFn;
      const anim = {
        frames,
        options,
        cancelled: false,
        cancel() { this.cancelled = true; },
        resolve() { resolveFn?.(); },
        reject(err) { rejectFn?.(err); },
      };
      anim.finished = new Promise((res, rej) => { resolveFn = res; rejectFn = rej; });
      animations.push(anim);
      return anim;
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      const e = typeof ev === 'string' ? { type: ev, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } } : ev;
      for (const fn of [...(listeners.get(e.type) || [])]) fn(e);
      return !e.defaultPrevented;
    },
    setHeight(h) { height = h; },
    setReducedMotion(flag) { reducedMotion = flag; },
    animations,
  };
  return node;
}

function installHostEnv(t, { vpW = 1440, vpH = 900 } = {}) {
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  const prevLS = globalThis.localStorage;
  const prevPosKey = uiState.panelPosKey;
  const prevCustomPos = uiState.panelCustomPos;
  const storage = createStorageMock();
  const doc = {
    getElementById: () => null,
    head: { appendChild: () => {} },
    body: { appendChild: () => {} },
  };
  const win = {
    innerWidth: vpW,
    innerHeight: vpH,
    visualViewport: { width: vpW, height: vpH },
    matchMedia: () => ({ matches: false }),
    localStorage: storage,
    document: doc,
    parent: null,
  };
  win.parent = win;
  doc.defaultView = win;
  globalThis.window = win;
  globalThis.document = doc;
  globalThis.localStorage = storage;
  uiState.panelPosKey = null;
  uiState.panelCustomPos = null;
  t.after(() => {
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
    globalThis.localStorage = prevLS;
    uiState.panelPosKey = prevPosKey;
    uiState.panelCustomPos = prevCustomPos;
  });
  return { win, doc, storage };
}

const VOID_HTML_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr',
]);

function createMiniHtmlDocument() {
  const detach = (node) => {
    if (!node?.parentNode) return;
    const arr = node.parentNode.childNodes;
    const idx = arr.indexOf(node);
    if (idx !== -1) arr.splice(idx, 1);
    node.parentNode = null;
  };
  const parseAttrs = (rawAttrs) => {
    const idMatch = /\bid=(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(rawAttrs);
    const clsMatch = /\bclass=(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(rawAttrs);
    return {
      id: idMatch ? (idMatch[1] ?? idMatch[2] ?? idMatch[3] ?? '') : '',
      classes: clsMatch ? (clsMatch[1] ?? clsMatch[2] ?? clsMatch[3] ?? '').trim().split(/\s+/).filter(Boolean) : [],
    };
  };
  const makeText = (text) => ({ nodeType: 3, text, parentNode: null });
  const serializeNode = (node) => {
    if (node.nodeType === 3) return node.text;
    const attrs = node._rawAttrs ? ` ${node._rawAttrs}` : '';
    if (node._selfClosing) return `<${node.tagName}${attrs}/>`;
    if (VOID_HTML_TAGS.has(node.tagName)) return `<${node.tagName}${attrs}>`;
    return `<${node.tagName}${attrs}>${node.childNodes.map(serializeNode).join('')}</${node.tagName}>`;
  };
  const parseHtml = (html, root) => {
    const stack = [root];
    const str = String(html || '');
    for (let i = 0; i < str.length; ) {
      if (str.startsWith('<!--', i)) {
        const end = str.indexOf('-->', i + 4);
        i = end === -1 ? str.length : end + 3;
      } else if (str[i] === '<' && /^<\/?[a-zA-Z]/.test(str.slice(i, i + 3))) {
        let quote = '';
        let j = i + 1;
        for (; j < str.length; j++) {
          const ch = str[j];
          if (quote) { if (ch === quote) quote = ''; }
          else if (ch === '"' || ch === "'") quote = ch;
          else if (ch === '>') break;
        }
        const rawTag = str.slice(i + 1, j);
        i = j + 1;
        if (rawTag.startsWith('/')) {
          const closeName = rawTag.slice(1).trim().toLowerCase();
          for (let k = stack.length - 1; k >= 1; k--) {
            if (stack[k].tagName === closeName) { stack.length = k; break; }
          }
          continue;
        }
        const selfClosing = rawTag.endsWith('/');
        const cleanBody = (selfClosing ? rawTag.slice(0, -1) : rawTag).trim();
        const spIdx = cleanBody.search(/\s/);
        const tagName = (spIdx === -1 ? cleanBody : cleanBody.slice(0, spIdx)).toLowerCase();
        const rawAttrs = spIdx === -1 ? '' : cleanBody.slice(spIdx + 1).trim();
        const el = makeElement(tagName, rawAttrs, selfClosing);
        stack[stack.length - 1].appendChild(el);
        if (!selfClosing && !VOID_HTML_TAGS.has(tagName)) stack.push(el);
      } else {
        let next = str.length;
        for (let j = i + 1; j < str.length; j++) {
          if (str[j] === '<' && (str.startsWith('<!--', j) || /^<\/?[a-zA-Z]/.test(str.slice(j, j + 3)))) {
            next = j;
            break;
          }
        }
        stack[stack.length - 1].appendChild(makeText(str.slice(i, next)));
        i = next;
      }
    }
  };
  const matchesSimple = (el, sel) => {
    if (sel.startsWith('#')) return el.id === sel.slice(1);
    if (sel.startsWith('.')) return el._classes.includes(sel.slice(1));
    return el.tagName === sel.toLowerCase();
  };
  const makeElement = (tagName, rawAttrs = '', selfClosing = false) => {
    const { id, classes } = parseAttrs(rawAttrs);
    const el = {
      nodeType: 1,
      tagName: tagName.toLowerCase(),
      id,
      _rawAttrs: rawAttrs,
      _classes: classes,
      _selfClosing: selfClosing,
      parentNode: null,
      childNodes: [],
      get children() { return this.childNodes.filter((n) => n.nodeType === 1); },
      get firstChild() { return this.childNodes[0] || null; },
      get firstElementChild() { return this.children[0] || null; },
      appendChild(node) {
        detach(node);
        node.parentNode = this;
        this.childNodes.push(node);
        return node;
      },
      insertBefore(node, refNode) {
        if (!refNode) return this.appendChild(node);
        detach(node);
        const idx = this.childNodes.indexOf(refNode);
        node.parentNode = this;
        if (idx === -1) this.childNodes.push(node);
        else this.childNodes.splice(idx, 0, node);
        return node;
      },
      querySelector(sel) {
        const needle = String(sel || '').trim();
        const walk = (parent) => {
          for (const ch of parent.childNodes) {
            if (ch.nodeType !== 1) continue;
            if (matchesSimple(ch, needle)) return ch;
            const found = walk(ch);
            if (found) return found;
          }
          return null;
        };
        return walk(this);
      },
      get innerHTML() { return this.childNodes.map(serializeNode).join(''); },
      set innerHTML(val) {
        this.childNodes.length = 0;
        parseHtml(val, this);
      },
      get outerHTML() { return serializeNode(this); },
    };
    return el;
  };
  return { createElement: (tag) => makeElement(tag) };
}

function assertAll18GeneralSettings(assembled, label = 'assembled') {
  // 6 分组标题顺序严格校验
  const headers = [...assembled.matchAll(/<div class="fx-set-group-hdr"><span>([^<]+)<\/span><\/div>/g)].map((m) => m[1]);
  assert.deepEqual(headers, ['窗口', '桌面', '外观与字体', '悬浮球', '快捷入口', '存储空间'], `${label}: 6 group headers order`);

  // 按分组切片校验 18 项设置归属零遗漏
  const secParts = assembled.split('<div class="fx-set-sec').slice(1);
  assert.equal(secParts.length, 6, `${label}: general settings must have exactly 6 .fx-set-sec groups`);
  const [secWin, secHome, secLook, secBall, secQuick, secStorage] = secParts;

  // Group 1: 窗口（#1 桌面窗口模式、#2 手机窗口模式、#3 纵向高度占比、#4 窗口位置）
  for (const re of [
    /id="fx-pc-companion-seg"/, /data-action="pc-companion-mode" data-val="off"/, /data-action="pc-companion-mode" data-val="float"/,
    /data-action="pc-companion-mode" data-val="left"/, /data-action="pc-companion-mode" data-val="right"/,
    /id="fx-mobile-mode-seg"/, /data-action="mobile-window-mode" data-val="screen"/,
    /data-action="mobile-window-mode" data-val="float-mask"/, /data-action="mobile-window-mode" data-val="float-free"/,
    /class="fx-set-sub-group fx-win-sub-group"/, /id="fx-cfg-heightvh"[^>]*min="55"[^>]*max="100"/, /id="val-heightvh"/,
    /class="fx-set-row fx-reset-pos-row"/, /id="fx-reset-panel-pos"/,
  ]) assert.match(secWin, re, `${label}: Group 1 窗口 missing ${re}`);

  // Group 2: 桌面（#6 桌面样式、#7 桌面图标排列、#8 桌面壁纸）且顺序严格为 样式 -> 手机桌面选项子组(排列 -> 壁纸)
  for (const re of [
    /class="fx-set-row fx-home-setting"/, /name="fx-phone-home"/, /name="fx-desktop-home"/,
    /class="fx-set-sub-group fx-home-sub-group"/,
    /class="fx-set-row fx-home-reset-row"/, /id="fx-home-reset-layout"[^>]*data-action="ios-reset-layout"/,
    /id="fx-app-paper"/, /id="fx-paper-state"/, /id="fx-paper-light"/, /id="fx-paper-blur"/,
    /id="fx-paper-upload"/, /id="fx-paper-apply"/, /id="fx-paper-dark-dim"/, /fx-paper-mask/, /id="fx-paper-mask-opacity"/, /id="fx-paper-reset"/,
  ]) assert.match(secHome, re, `${label}: Group 2 桌面 missing ${re}`);
  const idxHomeStyle = secHome.indexOf('fx-home-setting');
  const idxHomeSub = secHome.indexOf('fx-home-sub-group');
  const idxHomeReset = secHome.indexOf('fx-home-reset-row');
  const idxAppPaper = secHome.indexOf('id="fx-app-paper"');
  assert.ok(
    idxHomeStyle > 0 && idxHomeSub > idxHomeStyle && idxHomeReset > idxHomeSub && idxAppPaper > idxHomeReset,
    `${label}: Group 2 桌面 slot order must be home-setting < home-sub-group < home-reset-row < app-paper`,
  );

  // Group 3: 外观与字体（#5 外观模式、#9 界面不透明度、#10 界面字体、#11 界面字体大小）
  for (const re of [
    /id="fx-theme-mode-row"/, /id="fx-theme-seg"/, /data-action="fx-theme-mode" data-val="light"/, /data-action="fx-theme-mode" data-val="dark"/,
    /id="fx-cfg-opacity"[^>]*min="50"[^>]*max="100"/, /id="val-opacity"/,
    /id="fx-cfg-font"/, /<option value="system">/, /<option value="fangxinshu">/, /<option value="ios">IOS原生<\/option>/,
    /<option value="source-han-sans">/, /<option value="source-han-serif">/,
    /id="fx-font-download"/, /id="fx-font-progress"/, /id="fx-font-status"/, /id="fx-font-retry"/,
    /id="fx-cfg-fontsize"[^>]*min="11"[^>]*max="20"/, /id="val-fontsize"/,
  ]) assert.match(secLook, re, `${label}: Group 3 外观与字体 missing ${re}`);

  // Group 4: 悬浮球（#12 显示悬浮球、#13 悬浮球子设置区）且开关在子组之前
  for (const re of [
    /id="fx-ball-switch"/, /id="fx-show-ball"/, /id="fx-ball-entry-note"/,
    /id="fx-ball-options" class="fx-set-sub-group fx-ball-sub-group"/,
    /id="fx-icon-preview-img"/, /id="fx-icon-preview-name"/, /id="fx-icon-preview-angle"/,
    /id="fx-icon-grid"/, /id="fx-cfg-ballnobg"/,
    /id="fx-cfg-ballsize"/, /id="val-ballsize"/, /id="fx-reset-ball-size"/,
    /id="fx-cfg-iconangle"/, /id="val-iconangle"/, /id="fx-reset-icon-angle"/,
  ]) assert.match(secBall, re, `${label}: Group 4 悬浮球 missing ${re}`);
  assert.ok(
    secBall.indexOf('id="fx-ball-switch"') < secBall.indexOf('id="fx-ball-options"'),
    `${label}: #fx-ball-switch must precede #fx-ball-options`,
  );

  // Group 5: 快捷入口（#14 快速回复栏）
  for (const re of [
    /fx-quick-card-wrap/, /id="fx-quick-settings"/, /id="fx-quick-count"/,
    /id="fx-quick-items"/, /id="fx-quick-picker"/, /id="fx-quick-preview"/, /data-action="quick-reset"/,
  ]) assert.match(secQuick, re, `${label}: Group 5 快捷入口 missing ${re}`);
  assert.ok(
    secQuick.indexOf('fx-quick-card-wrap') < secQuick.indexOf('id="fx-quick-settings"'),
    `${label}: #fx-quick-settings must mount inside .fx-quick-card-wrap`,
  );

  // Group 6: 存储空间（#15 飞讯图片缓存、#16 图鉴图片缓存、#17 字体缓存）
  for (const re of [
    /id="fx-me-clear-fx-cache"/, /id="fx-set-clear-cg-cache"/, /id="fx-font-clear"/, /id="fx-font-cache-status"/,
  ]) assert.match(secStorage, re, `${label}: Group 6 存储空间 missing ${re}`);

  // 独立危险复位卡位于第 6 组之后（#18 恢复默认设置）
  const storageIdx = assembled.indexOf('id="fx-font-clear"');
  const resetCardIdx = assembled.indexOf('class="fx-set-card fx-set-reset-card"');
  const resetBtnIdx = assembled.indexOf('id="fx-reset-general-defaults"');
  assert.ok(storageIdx > 0 && resetCardIdx > storageIdx && resetBtnIdx > resetCardIdx, `${label}: independent reset card must follow storage section`);
}

test('1. R19 通用设置 IA：18 项设置 100% 完整性防丢回归、6 分组与独立复位卡顺序、R19 Round-2 样式契约', () => {
  const generalTpl = readTerminal('ui/templates/settings-general.html');
  const homeTpl = readTerminal('ui/shell/home-settings.html');
  const paperTpl = readTerminal('ui/shell/app-wallpaper.html');
  const quickTpl = readTerminal('ui/templates/quick-settings.html');
  const tplIdx = readTerminal('ui/templates/index.js');

  // 确认模板装配槽位与语义兜底 mountSlotNodes 齐全
  for (const slot of ['<!--HOME_SETTINGS-->', '<!--HOME_RESET-->', '<!--APP_WALLPAPER-->', '<!--BALL_SWITCH-->', '<!--QUICK_SETTINGS-->']) {
    assert.ok(generalTpl.includes(slot), `settings-general.html must declare slot ${slot}`);
    assert.ok(tplIdx.includes(slot), `templates/index.js must wire slot ${slot}`);
  }
  assert.match(tplIdx, /function mountSlotNodes\(/, 'templates/index.js must define mountSlotNodes fallback for minified builds');

  // 按运行期装配方式拼接完整通用设置 HTML
  const homeResetStart = homeTpl.indexOf('<div class="fx-set-row fx-home-reset-row">');
  const homeStyleBlock = homeResetStart > 0 ? homeTpl.slice(0, homeResetStart).trim() : '';
  const homeResetBlock = homeResetStart > 0 ? homeTpl.slice(homeResetStart).trim() : '';
  const quickPanelStart = quickTpl.indexOf('<details class="fx-set-sec" id="fx-quick-settings">');
  const ballSwitchBlock = quickPanelStart > 0 ? quickTpl.slice(0, quickPanelStart).trim() : '';
  const quickPanelBlock = quickPanelStart > 0 ? quickTpl.slice(quickPanelStart).trim() : '';
  assert.ok(homeStyleBlock && homeResetBlock && ballSwitchBlock && quickPanelBlock, 'fragment slices must exist');

  const assembled = generalTpl
    .replace('<!--HOME_SETTINGS-->', homeStyleBlock)
    .replace('<!--HOME_RESET-->', homeResetBlock)
    .replace('<!--APP_WALLPAPER-->', paperTpl)
    .replace('<!--BALL_SWITCH-->', ballSwitchBlock)
    .replace('<!--QUICK_SETTINGS-->', quickPanelBlock);

  assertAll18GeneralSettings(assembled, 'raw-template');

  // R19 Round-2 样式契约
  // 1) 移动端遮罩 ::before 模糊
  assert.match(readTerminal('ui/styles/mobile-home.css'), /#fx-backdrop\.fx-mobile-scrim::before\s*\{[^}]*backdrop-filter:\s*blur\(4px\)/);

  // 2) R20 叶子画布锁（[data-fx-morph-lock="1"]）、.fx-split 顶栏流体防裁切、回主屏容器查询暂停与 180ms 对称 fxScrimOut
  const desktopChatCss = readTerminal('ui/styles/desktop-chat.css');
  assert.match(
    desktopChatCss,
    /#fx-main-panel:is\(\[data-fx-morphing="1"\],\s*\.fx-panel-morphing\)\s+\[data-fx-morph-lock="1"\]\s*\{[^}]*width:\s*var\(--fx-morph-body-w\)\s*!important;[^}]*min-width:\s*var\(--fx-morph-body-w\)\s*!important;[^}]*max-width:\s*var\(--fx-morph-body-w\)\s*!important;/,
    'desktop-chat.css must lock leaf [data-fx-morph-lock="1"] via --fx-morph-body-w',
  );
  assert.match(
    desktopChatCss,
    /#fx-main-panel\.fx-desktop\.fx-split:is\(\[data-fx-morphing="1"\],\s*\.fx-panel-morphing\)\s+\.fx-pc-window-bar\s*\{[^}]*position:\s*absolute;[^}]*grid-area:\s*auto;[^}]*top:\s*0;[^}]*left:\s*0;[^}]*right:\s*0;[^}]*width:\s*auto;/,
    'desktop-chat.css must keep .fx-split .fx-pc-window-bar fluid and unclipped during morph',
  );
  assert.match(
    desktopChatCss,
    /#fx-main-panel\.fx-panel-morphing\[data-morph-contract-home="1"\]\s*:is\(\.fx-ios[\s\S]*?container-type:\s*normal\s*!important/,
    'desktop-chat.css must pause container queries on [data-morph-contract-home="1"] including .fx-ios',
  );
  assert.match(
    desktopChatCss,
    /#fx-backdrop\.fx-pc-scrim:is\(\.fx-pc-scrim-out,\s*\.fx-pc-scrim-mode-out\)\s*\{\s*pointer-events:\s*none;\s*\}/,
    'desktop-chat.css must make fx-pc-scrim-mode-out non-blocking',
  );
  assert.match(
    desktopChatCss,
    /#fx-backdrop\.fx-pc-scrim\.fx-pc-scrim-mode-out::before[^\{]*\{\s*animation:\s*fxScrimOut 180ms/,
    'desktop-chat.css must animate fx-pc-scrim-mode-out with 180ms fxScrimOut',
  );
  for (const retiredCss of ['ui/styles/modals-settings.css', 'ui/styles/me-tab.css', 'ui/styles/payment-detail.css', 'ui/styles/radio-library.css']) {
    assert.doesNotMatch(
      readTerminal(retiredCss),
      /\[data-morph-wide="1"\]/,
      `${retiredCss} must not retain retired [data-morph-wide="1"] hacks superseded by leaf canvas lock`,
    );
  }

  // 2b) R20 桌面毛玻璃防回归：morph 禁用列表不含 .ios-glass/.ios-pages/.ios-done-pill、.fx-ios-track 无常驻 will-change、回主屏禁 contentFade
  const morphBlurDisableMatch = desktopChatCss.match(
    /#fx-main-panel:is\(\.fx-panel-morphing,\s*\.fx-height-dragging\)\s+:is\(([^)]+)\)\s*\{\s*backdrop-filter:\s*none\s*!important;/,
  );
  assert.ok(morphBlurDisableMatch, 'desktop-chat.css must keep scoped morph backdrop-filter disable list');
  assert.match(morphBlurDisableMatch[1], /\.fx-bty-card/);
  assert.match(morphBlurDisableMatch[1], /\.fx-frm-card/);
  for (const keepGlass of ['.ios-glass', '.ios-pages', '.ios-done-pill']) {
    assert.equal(
      morphBlurDisableMatch[1].includes(keepGlass),
      false,
      `desktop-chat.css morph blur disable list must not include ${keepGlass}`,
    );
  }
  const iosHomeCss = readTerminal('ui/styles/ios-home.css');
  const trackBaseMatch = iosHomeCss.match(/\.fx-ios-track\s*\{([^}]*)\}/);
  assert.ok(trackBaseMatch, 'ios-home.css must define .fx-ios-track');
  assert.doesNotMatch(trackBaseMatch[1], /will-change\s*:\s*transform/, 'ios-home.css .fx-ios-track must not permanently set will-change: transform');
  assert.match(iosHomeCss, /\.fx-ios\.is-swiping\s+\.fx-ios-track\s*\{[^}]*will-change:\s*transform;/, 'ios-home.css should enable will-change: transform only while swiping');
  const pcShellWiringJs = readTerminal('ui/shell/pc-shell-wiring.js');
  assert.match(pcShellWiringJs, /contentFade:\s*Boolean\(opts\.viewChanged\s*&&\s*!opts\.home\)/, 'pc-shell-wiring.js must disable contentFade when returning to home');

  // 3) R21 半透明实色中性冷灰树线（零叠色重影）、--s-tree-pulse 与透明二级底 / 渐进 --s-inset-bg
  const glassCss = readTerminal('ui/styles/translucent-glass.css');
  assert.match(glassCss, /--fx-scrim-bg:\s*rgba\(/);
  assert.match(
    glassCss,
    /#fx-main-panel\.fx-is-translucent:not\(\[data-theme="dark"\]\)\s*\.fx-set-scope\s*\{[^}]*--s-sub-rail:\s*#c4cfde;[^}]*--s-sub-rail-active:\s*#8ea5c4;[^}]*--s-tree-pulse:\s*rgba\(22,\s*119,\s*255,\s*0\.60\);[^}]*--s-sub-bg:\s*transparent;[^}]*--s-inset-bg:\s*rgba\(15,\s*23,\s*42,\s*0\.068\);/,
    'translucent-glass.css light scope must define solid neutral cool-gray tree tokens (zero alpha overlap), --s-tree-pulse, transparent --s-sub-bg and --s-inset-bg',
  );
  assert.match(
    glassCss,
    /#fx-main-panel\.fx-is-translucent\[data-theme="dark"\]\s*\.fx-set-scope[\s\S]*?--s-sub-rail:\s*#485366;[^}]*--s-sub-rail-active:\s*#6c7d96;[^}]*--s-tree-pulse:\s*rgba\(92,\s*168,\s*255,\s*0\.66\);[^}]*--s-sub-bg:\s*transparent;[^}]*--s-inset-bg:\s*rgba\(0,\s*0,\s*0,\s*0\.26\);/,
    'translucent-glass.css dark scope must define solid translucent neutral cool-gray tree tokens and --s-tree-pulse',
  );

  // 4) R21 1:1 论坛同款 1.5px + 7px 圆角双 border-left 同光栅化器树线、零 [style*=]、--fx-hook-h 校准、400px 窄屏缩进与 4 分支悬浮球结构
  const setGenCss = readTerminal('ui/styles/settings-general.css');
  assert.doesNotMatch(setGenCss, /\[style\*=/i, 'settings-general.css must contain ZERO [style*=] attribute selectors');
  assert.match(
    setGenCss,
    /\.fx-set-scope\s*\{[^}]*--s-sub-rail:\s*#d3dbe6;[^}]*--s-sub-rail-active:\s*#9fb4d1;[^}]*--s-tree-pulse:\s*rgba\(47,\s*125,\s*224,\s*0\.56\);[^}]*--s-sub-bg:\s*transparent;/,
    'settings-general.css light scope must use forum neutral cool-gray #d3dbe6 and transparent --s-sub-bg',
  );
  assert.match(
    setGenCss,
    /\.fx-set-scope\[data-theme="dark"\][\s\S]*?--s-sub-rail:\s*#3c4454;[^}]*--s-sub-rail-active:\s*#56637a;[^}]*--s-tree-pulse:\s*rgba\(110,\s*174,\s*255,\s*0\.62\);[^}]*--s-sub-bg:\s*transparent;/,
    'settings-general.css dark scope must use forum neutral cool-gray #3c4454 and transparent --s-sub-bg',
  );
  assert.match(
    setGenCss,
    /\.fx-set-sub-group\s*\{[^}]*margin:\s*2px 0 8px 8px;[^}]*padding:\s*0 0 2px 20px;[^}]*--fx-rail-indent:\s*20px;[^}]*--fx-rail-w:\s*12px;/,
    'settings-general.css must give .fx-set-sub-group clean 2px top margin, 20px indent and 12px hook width',
  );
  assert.match(
    setGenCss,
    /\.fx-set-sub-group:not\(:has\(>\s*:not\(\[hidden\]\):not\(\.is-cond-hidden\)\)\)/,
    'settings-general.css must hide orphan empty .fx-set-sub-group using pure class/attr selectors',
  );
  assert.match(
    setGenCss,
    /\.fx-set-sub-group\s*>\s*:where\([^)]*\.fx-ball-icon-item[^)]*\)::before\s*\{[^}]*height:\s*var\(--fx-hook-h\);[^}]*border-left:\s*1\.5px solid var\(--s-sub-rail\);[^}]*border-bottom:\s*1\.5px solid var\(--s-sub-rail\);[^}]*border-bottom-left-radius:\s*7px;/,
    'settings-general.css must draw forum-style 1.5px + 7px rounded L-hook using --fx-hook-h',
  );
  assert.match(
    setGenCss,
    /:not\(\[hidden\]\):not\(\.is-cond-hidden\)\s*~\s*:where\([^)]+\)::before\s*\{[^}]*top:\s*-1px;[^}]*height:\s*calc\(var\(--fx-hook-h\)\s*\+\s*1px\);/,
    'settings-general.css must bridge 1px border-top seam on non-first visible rows with top: -1px and +1px height',
  );
  assert.match(
    setGenCss,
    /:has\(~\s*:where\([^)]*\.fx-ball-icon-item[^)]*\):not\(\[hidden\]\):not\(\.is-cond-hidden\)\)::after\s*\{[^}]*top:\s*calc\(var\(--fx-hook-h\)\s*-\s*8px\);[^}]*bottom:\s*0;[^}]*width:\s*0;[^}]*border-left:\s*1\.5px solid var\(--s-sub-rail\);[^}]*background:\s*transparent;/,
    'settings-general.css must draw ::after trunk with width: 0 + border-left: 1.5px (same rasterizer as ::before) anchored at calc(--fx-hook-h - 8px)',
  );
  assert.match(
    setGenCss,
    /\.fx-paper-mask::before,\s*#fx-view-set-general\s+#fx-quick-settings\s+#fx-quick-picker::before\s*\{[^}]*height:\s*var\(--fx-hook-h\);[^}]*border-left:\s*1\.5px solid var\(--s-sub-rail\);[^}]*border-bottom:\s*1\.5px solid var\(--s-sub-rail\);[^}]*border-bottom-left-radius:\s*7px;/,
    'settings-general.css must style .fx-paper-mask::before and #fx-quick-picker::before with forum 1.5px + 7px rounded hook',
  );
  assert.match(
    setGenCss,
    /\.fx-set-sub-group\s*>\s*\.fx-set-srow\s*\{\s*--fx-hook-h:\s*calc\(19px \+ 4px \* var\(--fx-font-scale,\s*1\)\);\s*\}/,
    'settings-general.css must calibrate .fx-set-srow --fx-hook-h across 13/16/20px',
  );
  assert.match(
    setGenCss,
    /\.fx-set-sub-group\s*>\s*#fx-app-paper\s*\{\s*--fx-hook-h:\s*max\(23px,\s*calc\(10px \+ 9px \* var\(--fx-font-scale,\s*1\)\)\);\s*\}/,
    'settings-general.css must calibrate #fx-app-paper --fx-hook-h across 13/16/20px',
  );
  assert.match(
    setGenCss,
    /\.fx-set-sub-group\s*>\s*\.fx-ball-icon-item\s*\{\s*--fx-hook-h:\s*max\(36px,\s*calc\(13px \+ 16px \* var\(--fx-font-scale,\s*1\)\)\);\s*\}/,
    'settings-general.css must calibrate .fx-ball-icon-item --fx-hook-h across 13/16/20px',
  );
  assert.match(
    setGenCss,
    /#fx-view-set-general\s+#fx-app-paper\s+\.fx-paper-mask\s*\{[^}]*--fx-hook-h:\s*calc\(5\.5px \+ 9px \* var\(--fx-font-scale,\s*1\)\);/,
    'settings-general.css must calibrate .fx-paper-mask --fx-hook-h to calc(5.5px + 9px * scale)',
  );
  assert.match(
    setGenCss,
    /#fx-view-set-general\s+#fx-quick-settings\s+#fx-quick-picker\s*\{[^}]*--fx-hook-h:\s*27px;/,
    'settings-general.css must calibrate #fx-quick-picker --fx-hook-h to 27px',
  );
  assert.match(
    setGenCss,
    /@container settings-view \(max-width:\s*400px\)\s*\{[\s\S]*?\.fx-set-sub-group\s*\{[^}]*margin-left:\s*4px;[^}]*padding-left:\s*17px;[^}]*--fx-rail-indent:\s*17px;[^}]*--fx-rail-w:\s*10px;/,
    'settings-general.css must compact tree indent to 4px/17px/10px at <=400px',
  );
  assert.match(
    setGenCss,
    /\.fx-set-row:is\(:hover,\s*:focus-within\)\s*\+\s*\.fx-set-sub-group[\s\S]*?\.fx-pc-companion-setting:is\(:hover,\s*:focus-within\)\s*~\s*\.fx-win-sub-group[\s\S]*?\.fx-home-setting:is\(:hover,\s*:focus-within\)\s*\+\s*\.fx-home-sub-group[\s\S]*?#fx-ball-switch:is\(:hover,\s*:focus-within\)\s*\+\s*#fx-ball-options\s*>\s*:where\([^)]+\)::before\s*\{\s*border-color:\s*var\(--s-sub-rail-active\);/,
    'settings-general.css must highlight child tree hooks synchronously on parent/group hover or focus-within',
  );
  assert.doesNotMatch(
    setGenCss,
    /#fx-app-paper\[open\]::before/,
    'settings-general.css must not isolate #fx-app-paper[open]::before (prevents two-tone trunk split)',
  );
  const forumDetailCss = readTerminal('ui/styles/forum-detail.css');
  assert.match(
    forumDetailCss,
    /\.fx-frm-sub-item\.is-has-children::after\s*\{[^}]*width:\s*0;\s*border-left:\s*1\.5px solid var\(--frm-thread-line\);\s*background:\s*transparent;/,
    'forum-detail.css .fx-frm-sub-item.is-has-children::after must use same-rasterizer border-left: 1.5px',
  );
  assert.match(
    forumDetailCss,
    /\.fx-frm-sub-child-wrap:not\(:last-child\)::after\s*\{[^}]*width:\s*0;\s*border-left:\s*1\.5px solid var\(--frm-thread-line\);\s*background:\s*transparent;/,
    'forum-detail.css .fx-frm-sub-child-wrap:not(:last-child)::after must use same-rasterizer border-left: 1.5px',
  );

  // 4b) R20 Round-2 T4 滑块 #fx-cfg-heightvh data-raf-fill="1" rAF 同帧合批
  const settingsFormJs = readTerminal('ui/kit/settings-form.js');
  assert.match(
    settingsFormJs,
    /getPropertyValue\?\.\('--fill'\)\s*!==\s*next/,
    'settings-form.js paintRangeSlider must deduplicate identical --fill writes',
  );
  assert.match(
    settingsFormJs,
    /el\.getAttribute\?\.\('data-raf-fill'\)\s*===\s*'1'[\s\S]*?syncRangeUi\(spec,\s*el,\s*val,\s*\{\s*skipPaint:\s*deferPaint\s*\}\)/,
    'settings-form.js must skip synchronous --fill paint on non-commit input when data-raf-fill="1"',
  );
  const settingsModalsJs = readTerminal('ui/settings-modals-ui.js');
  assert.match(
    settingsModalsJs,
    /heightSliderEl\.setAttribute\?\.\('data-raf-fill',\s*'1'\)/,
    'settings-modals-ui.js must mark #fx-cfg-heightvh with data-raf-fill="1"',
  );
  assert.match(
    settingsModalsJs,
    /heightSliderEl\?\.removeAttribute\?\.\('data-raf-fill'\)/,
    'settings-modals-ui.js must clean up data-raf-fill on dispose',
  );
  const applyPreviewBody = settingsModalsJs.match(/const applyHeightPreview = [\s\S]*?\n  \};/)?.[0] || '';
  assert.ok(applyPreviewBody, 'settings-modals-ui.js must define applyHeightPreview');
  const vpIdx = applyPreviewBody.indexOf('fxBallViewport()');
  const phoneIdx = applyPreviewBody.indexOf('isPhoneViewport()');
  const paintIdx = applyPreviewBody.indexOf('fxPaintSlider(heightSliderEl)');
  const heightIdx = applyPreviewBody.indexOf('panel.style.height');
  const topIdx = applyPreviewBody.indexOf('panel.style.top');
  assert.ok(
    vpIdx > 0 && phoneIdx > vpIdx && paintIdx > phoneIdx && heightIdx > paintIdx && topIdx > heightIdx,
    'settings-modals-ui.js applyHeightPreview must read viewport before calling fxPaintSlider and writing panel height/top',
  );
  assert.match(
    setGenCss,
    /#fx-main-panel\.fx-desktop\s+#fx-view-set-general\s+\.fx-home-options\s*\{[^}]*border:\s*1px solid var\(--s-line\);[^}]*border-radius:\s*9px;[^}]*padding:\s*3px;/,
    'PC .fx-home-options outer shell must align with #fx-pc-companion-seg (border 1px + padding 3px + 26px inner = 34px)',
  );
  assert.match(
    setGenCss,
    /#fx-main-panel\.fx-desktop\s+#fx-view-set-general\s+\.fx-home-options span\s*\{[^}]*min-height:\s*26px;[^}]*border-radius:\s*6px;[^}]*font-weight:\s*500;/,
    'PC .fx-home-options span must use 26px inner height and 6px radius',
  );
  assert.match(
    setGenCss,
    /#fx-main-panel\.fx-desktop\s+#fx-view-set-general\s+#fx-pc-companion-seg button\s*\{[^}]*min-height:\s*26px;[^}]*border-radius:\s*6px;[^}]*font-weight:\s*500;/,
    'PC #fx-pc-companion-seg button must align at 26px inner height and 6px radius',
  );
  assert.match(
    setGenCss,
    /#fx-main-panel:not\(\.fx-desktop\)\s+#fx-view-set-general\s+\.fx-home-options span\s*\{[^}]*min-height:\s*42px;/,
    'mobile .fx-home-options span must preserve >= 42px touch target',
  );
  assert.match(
    setGenCss,
    /#fx-view-set-general\s+\.fx-paper-row\s+#fx-paper-reset\s*\{\s*margin-left:\s*auto;\s*\}/,
    '#fx-paper-reset must right-align on narrow wrap via margin-left: auto',
  );
  assert.match(setGenCss, /@keyframes fxSubRailPulse\b[\s\S]*?border-color:\s*var\(--s-tree-pulse\)/, 'settings-general.css must pulse border-color with --s-tree-pulse');
  assert.match(setGenCss, /@keyframes fxSubRailTickPulse\b[\s\S]*?border-left-color:\s*var\(--s-tree-pulse\)/, 'settings-general.css must pulse border-left-color with --s-tree-pulse');
  assert.match(
    setGenCss,
    /#fx-view-set-general\s+\.fx-win-sub-group\.is-rail-pulse\s*>\s*:is\(\.fx-set-row,\s*\.fx-set-srow\)::before\s*\{\s*animation:\s*fxSubRailPulse 600ms ease-out;\s*\}/,
    'settings-general.css must animate .fx-win-sub-group.is-rail-pulse hook ::before with fxSubRailPulse',
  );
  assert.match(
    setGenCss,
    /#fx-view-set-general\s+\.fx-win-sub-group\.is-rail-pulse\s*>\s*:is\(\.fx-set-row,\s*\.fx-set-srow\)::after\s*\{\s*animation:\s*fxSubRailTickPulse 600ms ease-out;\s*\}/,
    'settings-general.css must animate .fx-win-sub-group.is-rail-pulse trunk ::after with fxSubRailTickPulse',
  );
  assert.match(
    setGenCss,
    /@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.fx-win-sub-group\.is-rail-pulse[\s\S]*?animation:\s*none\s*!important/,
    'reduced-motion must disable .is-rail-pulse animation',
  );

  // 5) 壁纸预览细框线与 8px 按钮圆角统一
  const appHomeCss = readTerminal('ui/styles/app-home.css');
  assert.match(appHomeCss, /\.fx-paper-preview::after\s*\{[^}]*box-shadow:\s*inset 0 0 0 1px var\(--s-line-soft\)/);
  assert.match(appHomeCss, /#fx-paper-upload,\s*#fx-paper-apply,\s*#fx-paper-reset\s*\{\s*border-radius:\s*8px;\s*\}/);
});

test('2. isPanelPositionDisplaced 与 syncWindowSettingsVisibility 全矩阵行为测试', async (t) => {
  const { win, storage } = installHostEnv(t, { vpW: 1440, vpH: 900 });

  const makePanel = ({ desktop = true, companion = 'off', mobileMode = 'screen', wide = true } = {}) => {
    const panel = {
      nodeType: 1,
      classList: createClassList([desktop ? 'fx-desktop' : 'fx-phone', ...(wide && desktop ? ['fx-pc-wide'] : [])]),
      dataset: { homeMode: 'ios', ...(desktop && companion !== 'off' ? { pcCompanion: companion } : {}), ...(!desktop ? { mobileMode } : {}) },
      style: createStyleMock({ display: 'flex' }),
    };
    const subGroup = createAnimNode({ display: 'block', height: 110, panel });
    const heightRow = createAnimNode({ display: 'block', height: 56, panel });
    const resetRow = createAnimNode({ display: 'flex', height: 48, panel });
    const map = { '.fx-win-sub-group': subGroup, '.fx-heightvh-row': heightRow, '.fx-reset-pos-row': resetRow };
    panel.querySelector = (sel) => map[sel] || null;
    return { panel, subGroup, heightRow, resetRow };
  };

  // 2.1 PC 居中未拖 -> 隐藏整组；拖动 >2px -> 仅展开父容器+显示复位行；拖回 <=2px -> 整组平滑收起并在 onAfterHide 隐藏子行
  const pcCenter = makePanel({ desktop: true, companion: 'off' });
  const defCenter = fxGetDefaultPanelPos(pcCenter.panel);
  assert.equal(isPanelPositionDisplaced(pcCenter.panel, 2, true), false);
  let res = syncWindowSettingsVisibility(pcCenter.panel, { desktop: true, immediate: true });
  assert.deepEqual(res, { showHeight: false, showReset: false, showGroup: false });
  assert.equal(pcCenter.subGroup.style.display, 'none');

  // 拖动超过 2px 容差：触发 .is-rail-pulse 引导线轻脉冲
  uiState.panelPosKey = DESKTOP_POSITION_KEY;
  uiState.panelCustomPos = { left: defCenter.left + 3, top: defCenter.top };
  assert.equal(isPanelPositionDisplaced(pcCenter.panel, 2, true), true);
  res = syncWindowSettingsVisibility(pcCenter.panel, { desktop: true });
  assert.deepEqual(res, { showHeight: false, showReset: true, showGroup: true });
  assert.equal(pcCenter.heightRow.style.display, 'none');
  assert.equal(pcCenter.resetRow.style.display, 'flex');
  assert.equal(pcCenter.subGroup.classList.contains('is-rail-pulse'), true, '复位行首次显现时应触发 .is-rail-pulse 引导线轻脉冲');
  assert.equal(pcCenter.resetRow.animations.length, 0, '全隐→显一时子项应 immediate 落位，不与父容器双动画重叠');
  assert.equal(pcCenter.subGroup.animations.length, 1, '父容器应播放展开动画');
  pcCenter.subGroup.animations[0].resolve();
  await Promise.resolve();

  // 拖回 <= 2px 容差边界：清理 .is-rail-pulse
  uiState.panelCustomPos = { left: defCenter.left + 2, top: defCenter.top - 2 };
  assert.equal(isPanelPositionDisplaced(pcCenter.panel, 2, true), false, 'dx=2, dy=2 仍在容差内');
  res = syncWindowSettingsVisibility(pcCenter.panel, { desktop: true });
  assert.deepEqual(res, { showHeight: false, showReset: false, showGroup: false });
  assert.equal(pcCenter.subGroup.classList.contains('is-rail-pulse'), false, '复位行隐藏时应立即清理 .is-rail-pulse');
  assert.equal(pcCenter.subGroup.animations.length, 2, '全隐时平滑收起父容器');
  pcCenter.subGroup.animations[1].resolve();
  await Promise.resolve();
  assert.equal(pcCenter.subGroup.style.display, 'none');
  assert.equal(pcCenter.resetRow.style.display, 'none', 'onAfterHide 应静默收起子行');

  // prefers-reduced-motion 下不挂 .is-rail-pulse
  pcCenter.subGroup.setReducedMotion(true);
  uiState.panelCustomPos = { left: defCenter.left + 12, top: defCenter.top };
  syncWindowSettingsVisibility(pcCenter.panel, { desktop: true });
  assert.equal(pcCenter.subGroup.classList.contains('is-rail-pulse'), false, 'reduced-motion 必须跳过 .is-rail-pulse');
  pcCenter.subGroup.setReducedMotion(false);
  uiState.panelCustomPos = null;
  syncWindowSettingsVisibility(pcCenter.panel, { desktop: true, immediate: true });

  // 2.2 PC 自由悬浮默认靠右（高度行显、位置行隐） -> 双击居中（两者都显） -> 拖回默认靠右 <=2px（位置行隐）
  const pcFloat = makePanel({ desktop: true, companion: 'float', wide: false });
  uiState.panelPosKey = null;
  uiState.panelCustomPos = null;
  const defFloat = fxGetDefaultPanelPos(pcFloat.panel);
  assert.equal(isPanelPositionDisplaced(pcFloat.panel, 2, true), false);
  res = syncWindowSettingsVisibility(pcFloat.panel, { desktop: true, immediate: true });
  assert.deepEqual(res, { showHeight: true, showReset: false, showGroup: true });

  // 双击居中：水平坐标移到屏幕中央，远大于默认靠右位置
  uiState.panelPosKey = FLOAT_POSITION_KEY;
  uiState.panelCustomPos = { left: Math.round((1440 - 389) / 2), top: defFloat.top };
  assert.equal(isPanelPositionDisplaced(pcFloat.panel, 2, true), true);
  res = syncWindowSettingsVisibility(pcFloat.panel, { desktop: true });
  assert.deepEqual(res, { showHeight: true, showReset: true, showGroup: true });

  uiState.panelCustomPos = { left: defFloat.left - 2, top: defFloat.top + 1 };
  assert.equal(isPanelPositionDisplaced(pcFloat.panel, 2, true), false);

  // 2.3 切模式防旧分桶污染：uiState 仍持 DESKTOP_POSITION_KEY 偏离坐标，切到 float（FLOAT_POSITION_KEY 存储为空）绝不误判
  storage.clear();
  uiState.panelPosKey = DESKTOP_POSITION_KEY;
  uiState.panelCustomPos = { left: 20, top: 20 };
  assert.equal(isPanelPositionDisplaced(pcFloat.panel, 2, true), false, '不得把居中分桶的 uiState.panelCustomPos 误读到 float 模式');

  // 2.4 左右伴随恒隐藏；侧栏调宽（--fx-chat-width / dataset.chatLeft）判定偏离
  for (const side of ['left', 'right']) {
    const docked = makePanel({ desktop: true, companion: side, wide: false });
    storage.setItem(DESKTOP_POSITION_KEY, JSON.stringify({ left: 10, top: 10 }));
    assert.equal(isPanelPositionDisplaced(docked.panel, 2, true), false);
    assert.deepEqual(syncWindowSettingsVisibility(docked.panel, { desktop: true, immediate: true }), {
      showHeight: false, showReset: false, showGroup: false,
    });
  }
  const resized = makePanel({ desktop: true, companion: 'off' });
  uiState.panelPosKey = null; uiState.panelCustomPos = null; storage.clear();
  resized.panel.style.setProperty('--fx-chat-width', '920px');
  assert.equal(isPanelPositionDisplaced(resized.panel, 2, true), true, '自定义 --fx-chat-width 应显示重置位置');
  resized.panel.style.removeProperty('--fx-chat-width');
  resized.panel.dataset.chatLeft = '120';
  assert.equal(isPanelPositionDisplaced(resized.panel, 2, true), true, '自定义 dataset.chatLeft 应显示重置位置');

  // 2.5 手机视口：铺满屏幕恒隐藏；遮罩悬浮 & 无遮罩悬浮未拖显高度不显位置，拖动 >2px 两者皆显
  win.innerWidth = 390; win.innerHeight = 844;
  win.visualViewport = { width: 390, height: 844 };
  storage.setItem(MOBILE_FLOAT_POS_KEY, JSON.stringify({ left: 12, top: 20 }));
  const mobScreen = makePanel({ desktop: false, mobileMode: 'screen', wide: false });
  assert.equal(isPanelPositionDisplaced(mobScreen.panel, 2, false), false);
  assert.deepEqual(syncWindowSettingsVisibility(mobScreen.panel, { desktop: false, immediate: true }), {
    showHeight: false, showReset: false, showGroup: false,
  });

  for (const mode of ['float-mask', 'float-free']) {
    storage.clear();
    uiState.panelPosKey = DESKTOP_POSITION_KEY;
    uiState.panelCustomPos = { left: 10, top: 10 };
    const mobFloat = makePanel({ desktop: false, mobileMode: mode, wide: false });
    assert.equal(isPanelPositionDisplaced(mobFloat.panel, 2, false), false, `${mode} 未拖且不受桌面分桶污染`);
    assert.deepEqual(syncWindowSettingsVisibility(mobFloat.panel, { desktop: false, immediate: true }), {
      showHeight: true, showReset: false, showGroup: true,
    });
    const defMob = fxGetDefaultPanelPos(mobFloat.panel);
    storage.setItem(MOBILE_FLOAT_POS_KEY, JSON.stringify({ left: defMob.left, top: defMob.top + 18 }));
    assert.equal(isPanelPositionDisplaced(mobFloat.panel, 2, false), true, `${mode} 纵向拖动 >2px 应显示重置位置`);
    assert.deepEqual(syncWindowSettingsVisibility(mobFloat.panel, { desktop: false }), {
      showHeight: true, showReset: true, showGroup: true,
    });
  }
});

test('3. bindSmoothDetails 与 setConditionalVisible({ onAfterHide }) 行为测试', async () => {
  // 3.1 setConditionalVisible({ onAfterHide })：首次/immediate/动画完成/中途反向取消不误触发/morph 瞬切
  const morphClasses = new Set();
  const panel = { dataset: {}, classList: { contains: (c) => morphClasses.has(c) } };
  const el = createAnimNode({ display: 'flex', height: 96, panel });
  let afterHideCount = 0;

  setConditionalVisible(el, false, { display: 'flex', onAfterHide: () => { afterHideCount += 1; } });
  assert.equal(afterHideCount, 1, '首次隐藏应立即触发 onAfterHide');
  assert.equal(el.classList.contains('is-cond-hidden'), true, '首次隐藏应同步挂载 .is-cond-hidden');

  setConditionalVisible(el, true, { display: 'flex' });
  assert.equal(el.classList.contains('is-cond-hidden'), false, '展开测高前应立即移除 .is-cond-hidden');
  el.animations[0].resolve();
  await Promise.resolve();
  assert.equal(el.classList.contains('is-cond-hidden'), false);

  // 开始动画收起，未完成前不触发，且中途反向展开取消后绝不误触发
  setConditionalVisible(el, false, { display: 'flex', onAfterHide: () => { afterHideCount += 1; } });
  assert.equal(afterHideCount, 1, '收起动画进行中不得提前触发 onAfterHide');
  assert.equal(el.classList.contains('is-cond-hidden'), false, '收起动画进行中尚未完全隐藏');
  const interruptedHideAnim = el.animations[1];
  setConditionalVisible(el, true, { display: 'flex' });
  assert.equal(interruptedHideAnim.cancelled, true);
  interruptedHideAnim.reject(new Error('cancelled'));
  await Promise.resolve();
  assert.equal(afterHideCount, 1, '收起被反向展开取消后绝不得误触发 onAfterHide');
  assert.equal(el.classList.contains('is-cond-hidden'), false, '反向展开取消后不得残留 .is-cond-hidden');
  el.animations[2].resolve();
  await Promise.resolve();

  // 正常收起完成后触发 1 次并同步 .is-cond-hidden
  setConditionalVisible(el, false, { display: 'flex', onAfterHide: () => { afterHideCount += 1; } });
  el.animations[3].resolve();
  await Promise.resolve();
  assert.equal(afterHideCount, 2, '正常收起动画完成后应触发一次 onAfterHide');
  assert.equal(el.classList.contains('is-cond-hidden'), true, '正常收起完成后应挂载 .is-cond-hidden');

  // morph 期间瞬切隐藏立即触发 1 次并同步 .is-cond-hidden
  setConditionalVisible(el, true, { display: 'flex', immediate: true });
  assert.equal(el.classList.contains('is-cond-hidden'), false);
  morphClasses.add('fx-panel-morphing');
  setConditionalVisible(el, false, { display: 'flex', onAfterHide: () => { afterHideCount += 1; } });
  assert.equal(afterHideCount, 3, 'morph 瞬切隐藏应立即触发 onAfterHide');
  assert.equal(el.classList.contains('is-cond-hidden'), true, 'morph 瞬切隐藏应立即挂载 .is-cond-hidden');
  morphClasses.clear();

  // 3.2 bindSmoothDetails：展开 / 收起 / 快速连点打断反向 / morph 瞬切
  const store = new DisposableStore();
  const detailsEl = createAnimNode({ display: 'block', height: 40, panel });
  const summaryEl = createAnimNode({ display: 'flex', height: 40, panel });
  const bodyEl = createAnimNode({ display: 'block', height: 180, panel });
  detailsEl.querySelector = (sel) => (sel.includes('summary') ? summaryEl : null);
  let beforeOpenCalls = 0;

  bindSmoothDetails(detailsEl, bodyEl, store, { onBeforeOpen: () => { beforeOpenCalls += 1; } });
  const clickSummary = () => {
    const ev = { type: 'click', defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
    summaryEl.dispatchEvent(ev);
    return ev;
  };

  // 正常展开
  let ev = clickSummary();
  assert.equal(ev.defaultPrevented, true);
  assert.equal(detailsEl.open, true);
  assert.equal(beforeOpenCalls, 1);
  assert.equal(detailsEl.classList.contains('is-expanded'), true);
  assert.equal(bodyEl.animations.length, 1);
  assert.equal(bodyEl.animations[0].options.duration, 230);
  bodyEl.animations[0].resolve();
  await Promise.resolve();
  assert.equal(detailsEl.open, true);
  assert.equal(detailsEl.classList.contains('is-expanded'), true);

  // 正常收起
  ev = clickSummary();
  assert.equal(detailsEl.classList.contains('is-expanded'), false);
  assert.equal(detailsEl.classList.contains('is-collapsing'), true);
  assert.equal(bodyEl.animations.length, 2);
  assert.equal(bodyEl.animations[1].options.duration, 190);
  bodyEl.animations[1].resolve();
  await Promise.resolve();
  assert.equal(detailsEl.open, false);
  assert.equal(detailsEl.classList.contains('is-collapsing'), false);

  // 快速连点打断反向：展开中途点收起 -> 收起中途再点展开
  clickSummary(); // anim #2 opening
  const openingAnim = bodyEl.animations[2];
  bodyEl.setHeight(92);
  clickSummary(); // interrupt opening -> closing (anim #3)
  assert.equal(openingAnim.cancelled, true, '快速连点应取消进行中的展开动画');
  assert.equal(detailsEl.classList.contains('is-collapsing'), true);
  const closingAnim = bodyEl.animations[3];
  assert.equal(closingAnim.frames[0].height, '92px', '反向收起应从当前渲染高度无缝衔接');
  bodyEl.setHeight(48);
  clickSummary(); // interrupt closing -> re-opening (anim #4)
  assert.equal(closingAnim.cancelled, true, '收起中途连点应取消收起动画并无缝转展开');
  closingAnim.resolve(); // 即使旧 promise 落地也不得关闭 details
  await Promise.resolve();
  assert.equal(detailsEl.open, true);
  assert.equal(detailsEl.classList.contains('is-expanded'), true);
  assert.equal(bodyEl.animations[4].frames[0].height, '48px');
  bodyEl.animations[4].resolve();
  await Promise.resolve();
  assert.equal(detailsEl.open, true);

  // morph 瞬切：面板进入 morph 时跳过 WAAPI 动画
  morphClasses.add('fx-panel-morphing');
  const animCountBeforeMorph = bodyEl.animations.length;
  detailsEl.open = false;
  detailsEl.dispatchEvent('toggle');
  ev = clickSummary();
  assert.equal(ev.defaultPrevented, false, 'morph 瞬切无进行中动画时走原生瞬切');
  assert.equal(bodyEl.animations.length, animCountBeforeMorph, 'morph 期间绝不启动 WAAPI 动画');
  assert.equal(beforeOpenCalls, 4);

  store.dispose();
});

test('4. pc-window-morph.js R20 叶子画布锁（绝不写 #fx-main-panel、.fx-split 仅锁 #fx-view-chat 不锁 .fx-thread-pages）与 180ms 遮罩淡出测试', async (t) => {
  const { win, doc } = installHostEnv(t, { vpW: 1440, vpH: 900 });
  let rect = { left: 430, top: 70, width: 580, height: 760 };
  let activeViewRect = { width: 840, height: 740 };
  let chatViewRect = { width: 680, height: 740 };
  let splitThreadRect = { width: 890, height: 740 };
  let chatActive = true;
  let homeActive = false;
  const panel = createAnimNode({ display: 'flex' });
  const backdrop = createAnimNode({ display: 'block' });
  const activeView = createAnimNode({ display: 'flex' });
  const chatView = createAnimNode({ display: 'flex' });
  const threadPages = createAnimNode({ display: 'grid' });
  activeView.getBoundingClientRect = () => ({ ...activeViewRect });
  chatView.getBoundingClientRect = () => ({ ...chatViewRect });
  threadPages.getBoundingClientRect = () => ({ ...splitThreadRect });
  panel.ownerDocument = doc;
  panel.classList.add('fx-desktop');
  panel.getBoundingClientRect = () => ({ ...rect });
  panel.querySelector = (sel) => {
    if (sel === '.fx-thread-pages') return threadPages;
    if (sel === '#fx-view-home.active') return homeActive ? activeView : null;
    if (sel === '#fx-view-chat.active') return chatActive ? chatView : null;
    if (sel === '#fx-view-chat') return chatView;
    if (sel.includes('.fx-view.active')) return activeView;
    return null;
  };
  Object.defineProperty(panel, 'offsetWidth', { configurable: true, get: () => rect.width });
  doc.getElementById = (id) => (id === 'fx-main-panel' ? panel : id === 'fx-backdrop' ? backdrop : null);

  // 4.1 展开至宽态 -> 仅在叶子节点 activeView 写 data-fx-morph-lock="1" 与 --fx-morph-body-w，绝不写 #fx-main-panel
  let started = morphPanelGeometry(panel, () => {
    panel.classList.add('fx-pc-wide');
    rect = { left: 245, top: 63, width: 950, height: 774 };
  }, { vp: { w: 1440, h: 900 } });
  assert.equal(started, true);
  assert.equal(panel.dataset.morphWide, '1', 'targetW >= 740 且含 fx-pc-wide 期间必须挂载 dataset.morphWide="1"');
  assert.equal(panel.dataset.morphExpand, '1', '宽态展开必须挂载 dataset.morphExpand="1"');
  assert.equal(panel.dataset.fxMorphLock, undefined, '绝不可在 #fx-main-panel 上挂 data-fx-morph-lock');
  assert.equal(panel.style.getPropertyValue('--fx-morph-body-w'), '', '绝不可往 #fx-main-panel 写 --fx-morph-body-w');
  assert.equal(activeView.dataset.fxMorphLock, '1', '必须在叶子节点 bodyTarget 挂载 data-fx-morph-lock="1"');
  assert.equal(activeView.style.getPropertyValue('--fx-morph-body-w'), '840px', '应精确测量活跃视图宽度写入叶子节点 --fx-morph-body-w');
  assert.equal(panel.dataset.morphContractHome, undefined, '展开态不得挂载 dataset.morphContractHome');
  panel.dispatchEvent({ type: 'transitionend', target: panel, propertyName: 'width' });
  assert.equal(panel.dataset.morphWide, undefined, '正常结束时必须清理 dataset.morphWide');
  assert.equal(panel.dataset.morphExpand, undefined, '正常结束时必须清理 dataset.morphExpand');
  assert.equal(activeView.dataset.fxMorphLock, undefined, '正常结束时必须清理叶子节点 data-fx-morph-lock');
  assert.equal(activeView.style.getPropertyValue('--fx-morph-body-w'), '', '正常结束时必须清理叶子节点 --fx-morph-body-w');

  // 4.1b .fx-split 分栏展开仅锁 #fx-view-chat 绝不锁 .fx-thread-pages；无活跃聊天时不挂锁
  rect = { left: 1020, top: 45, width: 390, height: 810 };
  panel.classList.remove('fx-pc-wide');
  chatActive = true;
  started = morphPanelGeometry(panel, () => {
    panel.classList.add('fx-pc-wide', 'fx-split');
    rect = { left: 240, top: 63, width: 960, height: 774 };
  });
  assert.equal(started, true);
  assert.equal(panel.dataset.morphExpand, '1');
  assert.equal(chatView.dataset.fxMorphLock, '1', '.fx-split 有活跃聊天时应锁 #fx-view-chat');
  assert.equal(chatView.style.getPropertyValue('--fx-morph-body-w'), '680px');
  assert.equal(threadPages.dataset.fxMorphLock, undefined, '.fx-split 绝不可锁 .fx-thread-pages');
  assert.equal(threadPages.style.getPropertyValue('--fx-morph-body-w'), '', '.fx-split 绝不可往 .fx-thread-pages 写 --fx-morph-body-w');
  assert.equal(panel.style.getPropertyValue('--fx-morph-body-w'), '', '.fx-split 绝不可往 #fx-main-panel 写 --fx-morph-body-w');
  cancelPanelMorph(panel, { settle: false });
  assert.equal(panel.dataset.morphExpand, undefined);
  assert.equal(chatView.dataset.fxMorphLock, undefined);
  assert.equal(chatView.style.getPropertyValue('--fx-morph-body-w'), '');

  // .fx-split 空态（无活跃聊天且无 .fx-in-chat）不挂任何画布锁
  chatActive = false;
  panel.classList.remove('fx-pc-wide', 'fx-split', 'fx-in-chat');
  rect = { left: 1020, top: 45, width: 390, height: 810 };
  started = morphPanelGeometry(panel, () => {
    panel.classList.add('fx-pc-wide', 'fx-split');
    rect = { left: 240, top: 63, width: 960, height: 774 };
  });
  assert.equal(started, true);
  assert.equal(panel.dataset.morphExpand, undefined, '.fx-split 空态无聊天视图时不挂 morphExpand');
  assert.equal(chatView.dataset.fxMorphLock, undefined);
  assert.equal(threadPages.dataset.fxMorphLock, undefined);
  cancelPanelMorph(panel, { settle: false });
  chatActive = true;

  // 4.1c 叶子节点测宽为 0 时按 rail(60) + settings-nav(212) 兜底扣减并写入叶子节点
  const prevActiveRect = activeViewRect;
  activeViewRect = { width: 0, height: 0 };
  panel.classList.remove('fx-pc-wide', 'fx-split');
  rect = { left: 430, top: 70, width: 410, height: 760 };
  started = morphPanelGeometry(panel, () => {
    panel.classList.add('fx-pc-wide', 'fx-pc-classic', 'fx-pc-settings-split');
    rect = { left: 200, top: 63, width: 1000, height: 774 };
  });
  assert.equal(started, true);
  assert.equal(activeView.dataset.fxMorphLock, '1');
  assert.equal(activeView.style.getPropertyValue('--fx-morph-body-w'), '728px', '兜底宽度应扣减 rail 60px 与 settings-nav 212px 写入叶子节点');
  assert.equal(panel.style.getPropertyValue('--fx-morph-body-w'), '', '兜底分支同样绝不往 #fx-main-panel 写 --fx-morph-body-w');
  cancelPanelMorph(panel, { settle: false });
  assert.equal(activeView.dataset.fxMorphLock, undefined);
  assert.equal(activeView.style.getPropertyValue('--fx-morph-body-w'), '');
  panel.classList.remove('fx-pc-classic', 'fx-pc-settings-split');
  activeViewRect = prevActiveRect;

  // 4.2 宽态回桌面居中主屏收拢 -> 挂载 morphContractHome="1"（暂停容器查询）并在结束/取消后清理；不误伤 Classic->Wide 或 pcCompanion
  rect = { left: 245, top: 63, width: 950, height: 774 };
  panel.classList.add('fx-pc-wide');
  started = morphPanelGeometry(panel, () => {
    panel.classList.remove('fx-pc-wide');
    rect = { left: 525, top: 63, width: 390, height: 774 };
  }, { contracting: true });
  assert.equal(started, true);
  assert.equal(panel.dataset.morphContractHome, '1', '桌面宽态回居中主屏必须挂载 dataset.morphContractHome="1"');
  assert.equal(panel.dataset.morphExpand, undefined);
  assert.equal(panel.style.getPropertyValue('--fx-morph-body-w'), '');
  cancelPanelMorph(panel);
  assert.equal(panel.dataset.morphContractHome, undefined, 'cancelPanelMorph 必须清理 dataset.morphContractHome');

  // 收拢至自由悬浮（带 pcCompanion）不挂 morphContractHome
  rect = { left: 245, top: 63, width: 950, height: 774 };
  panel.classList.add('fx-pc-wide');
  started = morphPanelGeometry(panel, () => {
    panel.classList.remove('fx-pc-wide');
    panel.dataset.pcCompanion = 'float';
    rect = { left: 1020, top: 45, width: 390, height: 810 };
  }, { contracting: true });
  assert.equal(started, true);
  assert.equal(panel.dataset.morphContractHome, undefined, '带 pcCompanion 切往紧凑态不得挂载 morphContractHome');
  cancelPanelMorph(panel, { settle: false });
  delete panel.dataset.pcCompanion;

  // 4.2b R20 Round-3 Home Center <-> Float：仅双端 >355px 且 >640px 时挂 morphContractHome，矮/窄均不挂
  homeActive = true;
  panel.classList.remove('fx-pc-wide');
  rect = { left: 520, top: 70, width: 400, height: 760 };
  started = morphPanelGeometry(panel, () => {
    panel.dataset.pcCompanion = 'float';
    rect = { left: 1020, top: 45, width: 380, height: 780 };
  });
  assert.equal(started, true);
  assert.equal(panel.dataset.morphContractHome, '1', 'Home Center -> Float 双端 >355×640 应挂 morphContractHome');
  cancelPanelMorph(panel, { settle: false });

  rect = { left: 1020, top: 45, width: 380, height: 780 };
  started = morphPanelGeometry(panel, () => {
    delete panel.dataset.pcCompanion;
    rect = { left: 520, top: 70, width: 400, height: 760 };
  });
  assert.equal(started, true);
  assert.equal(panel.dataset.morphContractHome, '1', 'Home Float -> Center 双端 >355×640 应挂 morphContractHome');
  cancelPanelMorph(panel, { settle: false });

  for (const [label, from, to, toFloat] of [
    ['目标窄 <=355', { left: 520, top: 70, width: 400, height: 760 }, { left: 1020, top: 45, width: 355, height: 760 }, true],
    ['起点窄 <=355', { left: 1020, top: 45, width: 355, height: 760 }, { left: 520, top: 70, width: 400, height: 760 }, false],
    ['目标矮 <=640', { left: 520, top: 70, width: 400, height: 760 }, { left: 1020, top: 45, width: 390, height: 640 }, true],
    ['起点矮 <=640', { left: 1020, top: 45, width: 390, height: 640 }, { left: 520, top: 70, width: 400, height: 760 }, false],
  ]) {
    if (toFloat) delete panel.dataset.pcCompanion;
    else panel.dataset.pcCompanion = 'float';
    rect = { ...from };
    started = morphPanelGeometry(panel, () => {
      if (toFloat) panel.dataset.pcCompanion = 'float';
      else delete panel.dataset.pcCompanion;
      rect = { ...to };
    });
    assert.equal(started, true);
    assert.equal(panel.dataset.morphContractHome, undefined, `Home Center <-> Float ${label} 不得挂 morphContractHome`);
    cancelPanelMorph(panel, { settle: false });
  }
  delete panel.dataset.pcCompanion;
  homeActive = false;

  // 4.3 mutateStateAndPosition 抛异常 -> catch 分支清理全部 morph 锁与 --fx-morph-body-w
  panel.dataset.morphWide = '1';
  panel.dataset.morphExpand = '1';
  panel.dataset.morphContractHome = '1';
  panel.style.setProperty('--fx-morph-body-w', '840px');
  assert.throws(() => {
    morphPanelGeometry(panel, () => { throw new Error('MUTATE_BOOM'); });
  }, /MUTATE_BOOM/);
  assert.equal(panel.dataset.morphWide, undefined, '异常分支必须清理 dataset.morphWide');
  assert.equal(panel.dataset.morphExpand, undefined, '异常分支必须清理 dataset.morphExpand');
  assert.equal(panel.dataset.morphContractHome, undefined, '异常分支必须清理 dataset.morphContractHome');
  assert.equal(panel.style.getPropertyValue('--fx-morph-body-w'), '', '异常分支必须清理 --fx-morph-body-w');
  assert.equal(panel.dataset.fxMorphing, undefined, '异常分支必须清理 dataset.fxMorphing');

  // 4.4 即使含 fx-pc-wide 但 targetW < 740 不挂 morphWide/morphExpand；delta < 4 瞬切清理残留
  rect = { left: 500, top: 63, width: 500, height: 760 };
  started = morphPanelGeometry(panel, () => {
    panel.classList.add('fx-pc-wide');
    rect = { left: 360, top: 63, width: 720, height: 760 };
  });
  assert.equal(started, true);
  assert.equal(panel.dataset.morphWide, undefined, 'targetW < 740 不得挂载 dataset.morphWide');
  assert.equal(panel.dataset.morphExpand, undefined, 'targetW < 740 不得挂载 dataset.morphExpand');
  cancelPanelMorph(panel, { settle: false });

  panel.dataset.morphWide = '1';
  panel.dataset.morphExpand = '1';
  panel.style.setProperty('--fx-morph-body-w', '800px');
  rect = { left: 245, top: 63, width: 950, height: 774 };
  started = morphPanelGeometry(panel, () => {
    panel.classList.add('fx-pc-wide');
    rect = { left: 245, top: 63, width: 950, height: 774 };
  });
  assert.equal(started, false);
  assert.equal(panel.dataset.morphWide, undefined, 'delta < 4 瞬切退出必须清理残留 dataset.morphWide');
  assert.equal(panel.dataset.morphExpand, undefined, 'delta < 4 瞬切退出必须清理残留 dataset.morphExpand');
  assert.equal(panel.style.getPropertyValue('--fx-morph-body-w'), '', 'delta < 4 瞬切退出必须清理残留 --fx-morph-body-w');

  // 4.5 居中切往悬浮/侧边伴随触发 180ms 对称淡出（fx-pc-scrim-mode-out），185ms 后自动卸载；中途回居中或 reduced-motion 立即收敛
  setPcCompanionMode(panel, 'off', false);
  syncPcBackdropScrim(panel, { desktop: true, visible: true });
  assert.equal(backdrop.classList.contains('fx-pc-scrim'), true);
  setPcCompanionMode(panel, 'float', false);
  syncPcBackdropScrim(panel, { desktop: true, visible: true });
  assert.equal(backdrop.classList.contains('fx-pc-scrim-out'), true, '居中→悬浮应挂 fx-pc-scrim-out');
  assert.equal(backdrop.classList.contains('fx-pc-scrim-mode-out'), true, '居中→悬浮应挂 fx-pc-scrim-mode-out（180ms）');
  // 中途切回居中立即取消淡出并保持遮罩
  setPcCompanionMode(panel, 'off', false);
  syncPcBackdropScrim(panel, { desktop: true, visible: true });
  assert.equal(backdrop.classList.contains('fx-pc-scrim-mode-out'), false);
  assert.equal(backdrop.classList.contains('fx-pc-scrim'), true);
  // 再次切往悬浮并等待 185ms 自动卸载
  setPcCompanionMode(panel, 'left', false);
  syncPcBackdropScrim(panel, { desktop: true, visible: true });
  assert.equal(backdrop.classList.contains('fx-pc-scrim-mode-out'), true);
  await new Promise((r) => setTimeout(r, 210));
  assert.equal(backdrop.classList.contains('fx-pc-scrim'), false, '185ms 淡出结束后应彻底移除 fx-pc-scrim');
  assert.equal(backdrop.classList.contains('fx-pc-scrim-mode-out'), false);
  assert.equal(win.innerWidth, 1440);
});

test('5. 生产压缩防剥离回归：minifyHtmlAsset 剥离全部 HTML 注释后 mountSlotNodes 仍完整挂载 5 槽位与全部 18 项通用设置', async () => {
  // 5.1 显式验证 minifyHtmlAsset 在生产构建中确实剥离了全部 5 处注释槽位
  const rawGeneral = readTerminal('ui/templates/settings-general.html');
  const minifiedGeneral = minifyHtmlAsset(rawGeneral);
  for (const slot of ['<!--HOME_SETTINGS-->', '<!--HOME_RESET-->', '<!--APP_WALLPAPER-->', '<!--BALL_SWITCH-->', '<!--QUICK_SETTINGS-->']) {
    assert.equal(minifiedGeneral.includes(slot), false, `minifyHtmlAsset strips ${slot} in production builds`);
  }

  // 5.2 用真实生产 createAssetMinifyPlugin()（含 minifyHtmlAsset + LZ 打包）编译 ui/templates/index.js 并运行 getSettingsViewHtml
  const entry = path.join(ROOT, 'packages/terminal/ui/templates/index.js');
  const buildRes = await esbuild.build({
    entryPoints: [entry],
    bundle: true,
    write: false,
    format: 'esm',
    target: ['es2020'],
    charset: 'utf8',
    plugins: [createAssetMinifyPlugin()],
    loader: { '.html': 'text' },
  });
  const code = buildRes.outputFiles[0].text;
  const modUrl = `data:text/javascript;base64,${Buffer.from(code, 'utf8').toString('base64')}`;
  const templatesMod = await import(modUrl);

  const miniDoc = createMiniHtmlDocument();
  const generalHtml = templatesMod.getSettingsViewHtml('set-general', miniDoc);
  assert.ok(generalHtml.length > 0, 'minified getSettingsViewHtml("set-general") must return full HTML');

  // 5.3 验证 5 处槽位 + 6 分组 + 全量 18 项设置 100% 完整挂载且归属顺序正确（绝不出现空「桌面」卡片）
  assertAll18GeneralSettings(generalHtml, 'minified-prod-bundle');

  // 5.4 验证 DOM 结构中 .fx-home-sub-group 非空且已移除冗余 .fx-sub-hd，子节点顺序严格为 .fx-home-reset-row -> #fx-app-paper
  const inspectRoot = miniDoc.createElement('div');
  inspectRoot.innerHTML = generalHtml;
  assert.equal(inspectRoot.querySelector('.fx-sub-hd'), null, 'minified general settings must not render retired .fx-sub-hd headers');
  const homeSub = inspectRoot.querySelector('.fx-home-sub-group');
  assert.ok(homeSub, '.fx-home-sub-group must exist in minified output');
  const homeSubIdsAndCls = homeSub.children.map((n) => n.id || n._classes.join('.'));
  assert.deepEqual(
    homeSubIdsAndCls,
    ['fx-set-row.fx-home-reset-row', 'fx-app-paper'],
    'minified .fx-home-sub-group must mount home-reset-row -> app-paper without empty shell',
  );
  const desktopCard = homeSub.parentNode;
  const desktopCardChildren = desktopCard.children.map((n) => n.id || n._classes.join('.'));
  assert.deepEqual(
    desktopCardChildren,
    ['fx-set-row.fx-home-setting', 'fx-set-sub-group.fx-home-sub-group'],
    'minified Group 2 桌面 card must mount .fx-home-setting immediately before .fx-home-sub-group',
  );
  const ballOpts = inspectRoot.querySelector('#fx-ball-options');
  assert.ok(ballOpts && ballOpts.parentNode.children[0].id === 'fx-ball-switch', 'minified #fx-ball-switch must precede #fx-ball-options');
  assert.deepEqual(
    ballOpts.children.map((n) => n._classes.join('.')),
    ['fx-ball-icon-item', 'fx-set-row', 'fx-set-srow', 'fx-set-srow'],
    'minified #fx-ball-options must have 4 equal-weight branch items starting with .fx-ball-icon-item',
  );
  const quickWrap = inspectRoot.querySelector('.fx-quick-card-wrap');
  assert.ok(quickWrap && quickWrap.querySelector('#fx-quick-settings'), 'minified #fx-quick-settings must mount inside .fx-quick-card-wrap');
});
