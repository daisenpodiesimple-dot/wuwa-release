import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import { setConditionalVisible } from '../packages/terminal/ui/kit/conditional-fold.js';
import { bindSettingsModalsEvents } from '../packages/terminal/ui/settings-modals-ui.js';
import { DisposableStore } from '../shared/utils/dom.js';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function makeFold({ panel = null } = {}) {
  const animations = [];
  let resolve = null;
  const el = {
    hidden: false,
    style: { display: 'flex' },
    closest: (sel) => (sel === '#fx-main-panel' ? panel : null),
    ownerDocument: {
      defaultView: {
        matchMedia: () => ({ matches: false }),
        getComputedStyle: () => ({
          paddingTop: '11px', paddingBottom: '11px', borderTopWidth: '1px', borderBottomWidth: '0px',
          marginTop: '8px', marginBottom: '0px', opacity: '1',
        }),
      },
    },
    getBoundingClientRect: () => ({ height: el.hidden || el.style.display === 'none' ? 0 : 120 }),
    animate: (frames, options) => {
      const animation = { frames, options, cancelled: false, cancel() { this.cancelled = true; } };
      animation.finished = new Promise((done) => { resolve = done; });
      animations.push(animation);
      return animation;
    },
    finishAnimation() { resolve?.(); return Promise.resolve(); },
    animations,
  };
  return el;
}

test('条件设置项首次直接落位，只在显隐变化时播放高度动画', async () => {
  const el = makeFold();
  setConditionalVisible(el, false, { display: 'flex' });
  assert.equal(el.style.display, 'none');
  assert.equal(el.animations.length, 0, '首次隐藏不应播放折叠动画');

  setConditionalVisible(el, true, { display: 'flex' });
  assert.equal(el.style.display, 'flex');
  assert.equal(el.animations.length, 1);
  assert.deepEqual(el.animations[0].frames.map((frame) => frame.height), ['0px', '120px']);
  const outerHeight = (frame) => parseFloat(frame.height)
    + (frame.boxSizing === 'border-box' ? 0 : parseFloat(frame.paddingTop || 0) + parseFloat(frame.borderTopWidth || 0))
    + parseFloat(frame.marginTop || 0) + parseFloat(frame.marginBottom || 0);
  assert.deepEqual(el.animations[0].frames.map(outerHeight), [0, 128], '首尾帧不得因 padding/border/margin 发生跳变');
  assert.ok(el.animations[0].frames.every((frame) => frame.boxSizing === 'border-box'));
  assert.equal(el.animations[0].options.fill, 'forwards', '展开动画应启用 fill: forwards');
  await el.finishAnimation();
  assert.equal(el.animations[0].cancelled, true, '展开后应清理临时内联高度');

  setConditionalVisible(el, false, { display: 'flex' });
  assert.equal(el.animations.length, 2);
  assert.deepEqual(el.animations[1].frames.map((frame) => frame.height), ['120px', '0px']);
  assert.equal(el.animations[1].options.fill, 'forwards', '收起动画必须启用 fill: forwards 防止结束前 1 帧闪回全高');
  await el.finishAnimation();
  assert.equal(el.style.display, 'none', '收起结束后才隐藏布局');
  assert.equal(el.animations[1].cancelled, true, '收起隐藏后应 cancel 清理 fill 状态');

  setConditionalVisible(el, true, { display: 'flex' });
  assert.equal(el.animations.length, 3);
  await el.finishAnimation();
  setConditionalVisible(el, true, { display: 'flex' });
  assert.equal(el.animations.length, 3, '重复同步当前状态不得重播动画');
});

test('hidden 属性控件的收放与减少动态效果降级', async () => {
  const el = makeFold();
  el.hidden = true;
  setConditionalVisible(el, true, { hidden: true, display: 'block' });
  assert.equal(el.hidden, false);
  assert.equal(el.style.display, 'block');
  assert.equal(el.animations.length, 0, '首次同步不播放动画');

  el.ownerDocument.defaultView.matchMedia = () => ({ matches: true });
  setConditionalVisible(el, false, { hidden: true, display: 'block' });
  assert.equal(el.hidden, true);
  assert.equal(el.animations.length, 0, '减少动态效果时直接切换');
});

test('面板 morph 期间跳过 WAAPI 直接落位，结束后恢复平滑动画', async () => {
  const classes = new Set();
  const panelByClass = { dataset: {}, classList: { contains: (c) => classes.has(c) } };
  const elA = makeFold({ panel: panelByClass });

  setConditionalVisible(elA, false, { display: 'flex' });
  assert.equal(elA.style.display, 'none');
  setConditionalVisible(elA, true, { display: 'flex' });
  assert.equal(elA.animations.length, 1, '非 morph 状态应正常播放 WAAPI 展开动画');
  assert.equal(elA.animations[0].cancelled, false);

  classes.add('fx-panel-morphing');
  setConditionalVisible(elA, false, { display: 'flex' });
  assert.equal(elA.animations[0].cancelled, true, '进入 morph 后应取消在途 WAAPI 动画');
  assert.equal(elA.animations.length, 1, 'fx-panel-morphing 期间隐藏不得新建 WAAPI 动画');
  assert.equal(elA.style.display, 'none', 'fx-panel-morphing 期间隐藏应直接落位');

  setConditionalVisible(elA, true, { display: 'flex' });
  assert.equal(elA.animations.length, 1, 'fx-panel-morphing 期间展开不得新建 WAAPI 动画');
  assert.equal(elA.style.display, 'flex', 'fx-panel-morphing 期间展开应直接落位');

  classes.delete('fx-panel-morphing');
  setConditionalVisible(elA, false, { display: 'flex' });
  assert.equal(elA.animations.length, 2, '退出 morph 后应恢复 WAAPI 收起动画');
  await elA.finishAnimation();

  const panelByData = { dataset: { fxMorphing: '1' }, classList: { contains: () => false } };
  const elB = makeFold({ panel: panelByData });
  elB.hidden = true;
  setConditionalVisible(elB, false, { hidden: true, display: 'block' });
  setConditionalVisible(elB, true, { hidden: true, display: 'block' });
  assert.equal(elB.hidden, false);
  assert.equal(elB.style.display, 'block');
  assert.equal(elB.animations.length, 0, 'data-fx-morphing="1" 期间展开应跳过 WAAPI');

  setConditionalVisible(elB, false, { hidden: true, display: 'block' });
  assert.equal(elB.hidden, true);
  assert.equal(elB.animations.length, 0, 'data-fx-morphing="1" 期间隐藏应跳过 WAAPI');

  panelByData.dataset.fxMorphing = '0';
  setConditionalVisible(elB, true, { hidden: true, display: 'block' });
  assert.equal(elB.animations.length, 1, 'data-fx-morphing 清除后应恢复 WAAPI');
});

test('immediate: true 立即收起并允许切换目标行后重新平滑展开', async () => {
  const el = makeFold();
  el.hidden = true;
  setConditionalVisible(el, false, { hidden: true, display: 'block' });
  setConditionalVisible(el, true, { hidden: true, display: 'block' });
  assert.equal(el.animations.length, 1);

  setConditionalVisible(el, false, { hidden: true, display: 'block', immediate: true });
  assert.equal(el.animations[0].cancelled, true, 'immediate 收起应取消在途动画');
  assert.equal(el.animations.length, 1, 'immediate 收起不得新建 WAAPI 动画');
  assert.equal(el.hidden, true, 'immediate 收起应立即隐藏');

  setConditionalVisible(el, true, { hidden: true, display: 'block' });
  assert.equal(el.animations.length, 2, '切换新行后应重新播放平滑展开动画');
  assert.deepEqual(el.animations[1].frames.map((f) => f.height), ['0px', '120px']);
  assert.equal(el.animations[1].options.fill, 'forwards');
  await el.finishAnimation();
});

test('quick-settings 换行重展、settings-modals-ui 零回流高度预览/重置导航栈与移动端设置样式守卫', () => {
  const quickSrc = fs.readFileSync(path.join(ROOT_DIR, 'packages/terminal/ui/quick-settings.js'), 'utf8');
  assert.match(quickSrc, /setConditionalVisible\(picker,\s*false,\s*\{\s*hidden:\s*true,\s*display:\s*'block',\s*immediate:\s*true\s*\}\)/, '重绑时应使用 immediate: true 直接关闭旧 picker');
  const selectMatch = quickSrc.match(/function select\(item\)\s*\{[\s\S]*?\n  \}/);
  assert.ok(selectMatch, '应存在 select(item) 函数');
  const snapCloseIdx = selectMatch[0].indexOf("setConditionalVisible(picker, false, { hidden: true, display: 'block', immediate: true })");
  const afterIdx = selectMatch[0].indexOf('.after(picker)');
  const expandIdx = selectMatch[0].indexOf('setConditionalVisible(picker, Boolean(item)');
  assert.ok(snapCloseIdx >= 0 && afterIdx >= 0 && expandIdx >= 0, 'select(item) 应包含切行 immediate 收起、.after(picker) 与重新展开');
  assert.ok(snapCloseIdx < afterIdx && afterIdx < expandIdx, '切行顺序应为 immediate 收起 -> .after(picker) -> 平滑展开');

  const modalSrc = fs.readFileSync(path.join(ROOT_DIR, 'packages/terminal/ui/settings-modals-ui.js'), 'utf8');
  assert.match(modalSrc, /import\s*\{\s*setMobileWindowMode\s*\}\s*from\s*'\.\/shell\/mobile-window-mode\.js'/);
  assert.match(modalSrc, /import\s*\{\s*computeFloatPanelSize,\s*computeMobileFloatSize,\s*fxBallViewport\s*\}\s*from\s*'\.\/shell\/panel-geometry\.js'/);
  assert.match(modalSrc, /import\s*\{\s*rebaseNavStackForLayout\s*\}\s*from\s*'\.\/shell\/shell-router\.js'/);
  assert.match(modalSrc, /panel_height_vh:\s*R\('#fx-cfg-heightvh',\s*'#val-heightvh',\s*55,\s*100,\s*90,\s*previewHeightVh\)/);
  assert.match(modalSrc, /fx-height-dragging/);
  assert.match(modalSrc, /fx-panel-snapping/);
  assert.match(modalSrc, /pointerup/);
  assert.match(modalSrc, /pointercancel/);
  assert.match(modalSrc, /scheduleHeightCleanup/);
  assert.doesNotMatch(modalSrc, /store\.listen\(heightSliderEl,\s*ev,\s*\(\)\s*=>\s*\{\s*if\s*\(heightDragging\)\s*endHeightPreview\(true\)/, 'pointerup 不得在 change 前同步清空高度');
  assert.match(modalSrc, /store\.listen\(doc,\s*ev,\s*scheduleHeightCleanup\)/, '应注册 doc pointerup/pointercancel 兜底清理');
  assert.match(modalSrc, /store\.listen\(doc,\s*'blur',\s*scheduleHeightCleanup,\s*true\)/, '应注册 doc blur 捕获兜底清理');
  assert.match(modalSrc, /appearPreviewRaf/);
  assert.match(modalSrc, /requestAnimationFrame/);
  assert.match(modalSrc, /cancelAnimationFrame/);
  const applyMatch = modalSrc.match(/const applyHeightPreview = \(rawVal\) => \{[\s\S]*?\n  \};/);
  assert.ok(applyMatch, '应存在 applyHeightPreview');
  assert.doesNotMatch(applyMatch[0], /--fx-panel-/, '高度拖动预览不得写入继承 CSS 变量 --fx-panel-*');
  assert.doesNotMatch(applyMatch[0], /fxApplyPanelPosition\(/, '高度拖动预览不得调用 fxApplyPanelPosition 触发同步回流');
  assert.match(applyMatch[0], /panel\.style\.height\s*=\s*`\$\{h\}px`/);
  assert.match(applyMatch[0], /panel\.style\.top\s*=\s*`\$\{top\}px`/);

  const generalSaveMatch = modalSrc.match(/const generalBinder = createSettingsBinder\(\{[\s\S]*?fields:/);
  assert.ok(generalSaveMatch, '应存在 generalBinder.save');
  assert.doesNotMatch(generalSaveMatch[0], /fxApplyAppearanceConfig\(/, 'generalBinder.save 不得与 saveSettings 重复调用 fxApplyAppearanceConfig');
  assert.doesNotMatch(generalSaveMatch[0], /fxApplyPanelPosition\(/, 'generalBinder.save 不得重复调用 fxApplyPanelPosition');
  const saveCallIdx = generalSaveMatch[0].indexOf('await saveSettings(');
  const clearDragIdx = generalSaveMatch[0].indexOf('clearHeightDragDom()');
  assert.ok(saveCallIdx > 0 && clearDragIdx > saveCallIdx, 'generalBinder.save 必须先 await saveSettings 再清理 .fx-height-dragging 与内联 height');

  const resetMatch = modalSrc.match(/resetGeneralFn = async \(\) => \{[\s\S]*?\n  \};/);
  assert.ok(resetMatch, '应存在 resetGeneralFn');
  const rebaseIdx = resetMatch[0].indexOf("rebaseNavStackForLayout({ mode: phone ? 'ios' : 'classic', pcWide: !phone, settingsRoute: true })");
  const syncIdx = resetMatch[0].indexOf('syncHeaderAndViews({ skipEnterAnim: true, preserveFullscreen: true })');
  assert.ok(rebaseIdx >= 0 && syncIdx >= 0 && rebaseIdx < syncIdx, 'resetGeneralFn 必须在 syncHeaderAndViews 前调用 rebaseNavStackForLayout');
  assert.match(resetMatch[0], /setMobileWindowMode\(panel,\s*'screen',\s*true\)/);
  assert.match(resetMatch[0], /setPcCompanionMode\(panel,\s*'off',\s*true\)/);
  assert.match(resetMatch[0], /fxApplyPanelPosition\(\{\s*reload:\s*true\s*\}\)/);
  assert.doesNotMatch(resetMatch[0], /if\s*\(\s*resetQuick\s*!==\s*false\s*\)/, 'quick.resetAll 返回 false 时不得吞掉通用设置恢复成功提示');
  assert.match(resetMatch[0], /showToast\('已恢复默认设置',\s*\{\s*type:\s*'success'\s*\}\)/);

  const modalsCss = fs.readFileSync(path.join(ROOT_DIR, 'packages/terminal/ui/styles/modals-settings.css'), 'utf8');
  assert.match(modalsCss, /#fx-main-panel:not\(\.fx-desktop\)\s+\.fx-mobile-mode-setting\s*\{\s*border-top:\s*none;\s*\}/, '移动端设置卡首行应去除多余顶边框');
  assert.match(modalsCss, /#fx-main-panel\s+#fx-mobile-mode-seg\s*\{\s*grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\);\s*\}/, '移动端窗口模式胶囊应固定三列防止 2+1 孤立换行');
  assert.match(modalsCss, /#fx-main-panel\s+#fx-mobile-mode-seg\s+button\s*\{[^}]*var\(--fx-font-scale-tight,\s*1\)/);
  assert.match(modalsCss, /@container\s+settings-view\s*\(min-width:\s*470px\)\s*\{[^}]*#fx-pc-companion-seg\s*\{\s*grid-template-columns:\s*repeat\(4,\s*minmax\(0,\s*1fr\)\);/, 'PC 窗口模式 4 列容器查询阈值应提升至 470px');
  assert.match(modalsCss, /#fx-pc-companion-seg\s+button\s*\{[^}]*var\(--fx-font-scale-tight,\s*1\)/);
});

test('高度滑块 pointerup 延后清理不回弹、change 单次应用后再清内联高度，且 doc pointerup/blur 兜底生效', async (t) => {
  const [prevWin, prevDoc, prevGetVars, prevInsertVars] = [globalThis.window, globalThis.document, globalThis.getVariables, globalThis.insertOrAssignVariables];
  const makeTarget = (extra = {}) => {
    const ls = new Map(), attrs = new Map(), cls = new Set(extra.classes || []), cssVars = new Map();
    const cssVarLog = [];
    const style = {
      height: '', top: '', left: '', display: 'flex',
      setProperty(k, v) { cssVars.set(k, String(v)); cssVarLog.push({ k, v: String(v), heightAtWrite: style.height }); },
      getPropertyValue(k) { return cssVars.get(k) || ''; },
      removeProperty(k) { cssVars.delete(k); },
    };
    return {
      nodeType: 1, tagName: 'DIV', dataset: {}, style, _cssVarLog: cssVarLog,
      classList: {
        add: (...c) => c.forEach((x) => cls.add(x)),
        remove: (...c) => c.forEach((x) => cls.delete(x)),
        contains: (c) => cls.has(c),
        toggle: (c, f) => { const on = f === undefined ? !cls.has(c) : Boolean(f); if (on) cls.add(c); else cls.delete(c); return on; },
      },
      getAttribute: (k) => attrs.get(k) ?? null,
      setAttribute: (k, v) => attrs.set(k, String(v)),
      addEventListener(type, fn, cap = false) { const k = `${type}:${Boolean(cap)}`; if (!ls.has(k)) ls.set(k, new Set()); ls.get(k).add(fn); },
      removeEventListener(type, fn, cap = false) { ls.get(`${type}:${Boolean(cap)}`)?.delete(fn); },
      fire(type, ev = {}, cap = false) { for (const fn of [...(ls.get(`${type}:${Boolean(cap)}`) || [])]) fn({ type, target: this, ...ev }); },
      ...extra,
    };
  };

  const panel = makeTarget({ id: 'fx-main-panel', classes: ['fx-desktop'] });
  panel.dataset.pcCompanion = 'float';
  const slider = makeTarget({ id: 'fx-cfg-heightvh', tagName: 'INPUT', type: 'range', min: '55', max: '100', step: '1', value: '90' });
  const numEl = makeTarget({ id: 'val-heightvh', tagName: 'INPUT', type: 'number', value: '90' });
  const generalRoot = makeTarget({
    id: 'fx-view-set-general',
    querySelector: (sel) => (sel === '#fx-cfg-heightvh' ? slider : sel === '#val-heightvh' ? numEl : null),
    querySelectorAll: (sel) => (sel.includes('range') ? [slider] : []),
  });
  const byId = { 'fx-main-panel': panel, 'fx-cfg-heightvh': slider, 'val-heightvh': numEl, 'fx-view-set-general': generalRoot };
  const doc = makeTarget({
    getElementById: (id) => byId[id] || null,
    querySelector: (sel) => (sel === '#fx-view-set-general' ? generalRoot : sel === '#fx-main-panel' ? panel : null),
    querySelectorAll: () => [],
  });
  const mkJq = (els) => ({
    length: els.length, 0: els[0],
    val(v) { if (v === undefined) return els[0]?.value ?? ''; els.forEach((e) => { e.value = String(v); }); return this; },
    attr(k, v) { if (v === undefined) return els[0]?.getAttribute?.(k) ?? null; els.forEach((e) => e.setAttribute?.(k, v)); return this; },
    prop() { return this; }, on() { return this; }, off() { return this; }, each() { return this; }, filter() { return mkJq([]); }, find() { return mkJq([]); },
    text() { return this; }, html() { return this; }, empty() { return this; }, append() { return this; }, hide() { return this; }, show() { return this; },
    toggleClass(c, f) { els.forEach((e) => e.classList?.toggle?.(c, f)); return this; },
    addClass(c) { els.forEach((e) => e.classList?.add?.(c)); return this; },
    removeClass(c) { els.forEach((e) => e.classList?.remove?.(c)); return this; },
    hasClass(c) { return Boolean(els[0]?.classList?.contains?.(c)); },
    css(o) { if (typeof o === 'object' && els[0]) Object.assign(els[0].style, o); return this; },
    is: (s) => (s === ':visible' ? els.length > 0 : false),
    outerWidth: () => 390,
    outerHeight: () => parseFloat(els[0]?.style?.height) || 810,
  });
  const win = makeTarget({
    innerWidth: 1440, innerHeight: 900, document: doc,
    $: (sel) => (typeof sel === 'string'
      ? mkJq(sel === '#fx-main-panel' ? [panel] : sel === '#fx-cfg-heightvh' ? [slider] : [])
      : mkJq(sel ? [sel] : [])),
  });
  const globalVars = { fx_global_config: { panel_height_vh: 90, panel_opacity: 100, ui_font_size: 13 } };
  globalThis.window = win; globalThis.document = doc;
  globalThis.getVariables = (o) => (o?.type === 'global' ? globalVars : {});
  globalThis.insertOrAssignVariables = async (patch, o) => { if (o?.type === 'global') Object.assign(globalVars, patch); };

  const store = new DisposableStore();
  t.after(() => {
    store.dispose();
    if (prevWin !== undefined) globalThis.window = prevWin; else delete globalThis.window;
    if (prevDoc !== undefined) globalThis.document = prevDoc; else delete globalThis.document;
    if (prevGetVars !== undefined) globalThis.getVariables = prevGetVars; else delete globalThis.getVariables;
    if (prevInsertVars !== undefined) globalThis.insertOrAssignVariables = prevInsertVars; else delete globalThis.insertOrAssignVariables;
  });

  bindSettingsModalsEvents(store);
  panel._cssVarLog.length = 0;

  // 1) pointerup 先于 change：pointerup 不得同步回弹清空高度；change 取消延后清理、单次写入新 CSS 变量后再清空内联 height
  slider.value = '70';
  slider.fire('input');
  assert.equal(panel.classList.contains('fx-height-dragging'), true);
  assert.equal(panel.style.height, '630px');
  assert.equal(panel._cssVarLog.filter((x) => x.k === '--fx-panel-dvh').length, 0, '拖动预览期间不得写 --fx-panel-dvh');

  slider.fire('pointerup');
  assert.equal(panel.style.height, '630px', 'pointerup 不得同步清除 inline height 导致回弹');
  assert.equal(panel.classList.contains('fx-height-dragging'), true, 'pointerup 不得同步移除 .fx-height-dragging');

  slider.fire('change');
  await new Promise((r) => setTimeout(r, 15));
  const dvhWrites = panel._cssVarLog.filter((x) => x.k === '--fx-panel-dvh');
  assert.equal(dvhWrites.length, 1, 'change 提交只应执行一次 fxApplyAppearanceConfig');
  assert.equal(dvhWrites[0].v, '70dvh');
  assert.equal(dvhWrites[0].heightAtWrite, '630px', '必须先写入新 --fx-panel-dvh，再清除内联 height');
  assert.equal(panel.style.height, '', '提交后必须清空内联 height');
  assert.equal(panel.classList.contains('fx-height-dragging'), false, '提交后必须移除 .fx-height-dragging');

  // 2) 拖出滑块外释放（doc pointerup 无 change）与 blur 捕获兜底清理
  slider.value = '65';
  slider.fire('input');
  assert.equal(panel.classList.contains('fx-height-dragging'), true);
  doc.fire('pointerup');
  assert.equal(panel.classList.contains('fx-height-dragging'), true, 'doc pointerup 应延后清理');
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(panel.classList.contains('fx-height-dragging'), false, '无 change 时 doc pointerup 应清理拖拽态');
  assert.equal(panel.style.height, '');

  slider.value = '60';
  slider.fire('input');
  assert.equal(panel.classList.contains('fx-height-dragging'), true);
  doc.fire('blur', {}, true);
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(panel.classList.contains('fx-height-dragging'), false, '无 change 时 doc blur 应清理拖拽态');
  assert.equal(panel.style.height, '');
});
