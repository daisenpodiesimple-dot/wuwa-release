import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DisposableStore } from '../shared/utils/dom.js';
import { bindFontSettings } from '../packages/terminal/ui/font-settings-ui.js';

function fixture({ saved = 'system', lazy = false, saveFails = false } = {}) {
  const styles = new Map(), calls = [], writes = [];
  const panel = { style: { setProperty: (k,v) => styles.set(k,v), removeProperty: k => styles.delete(k) } };
  const elements = new Map([['#fx-main-panel', panel]]);
  for (const key of ['font', 'progress', 'status', 'retry', 'clear']) {
    const id = key === 'font' ? '#fx-cfg-font' : `#fx-font-${key}`;
    const el = new EventTarget(); el.value = ''; el.hidden = true; elements.set(id, el);
  }
  const select = elements.get('#fx-cfg-font');
  const loader = { load(item, options) { return new Promise((resolve,reject) => calls.push({ item, options, resolve, reject })); },
    clear: async () => true, dispose() { this.disposed = true; } };
  const store = new DisposableStore();
  const control = bindFontSettings(store, { doc: { querySelector: k => lazy && k !== '#fx-main-panel' ? null : elements.get(k) }, loader,
    read: () => saved, write: id => { writes.push(id); return !saveFails; } });
  return { styles, calls, writes, elements, loader, store, control,
    select(id) { select.value=id; select.dispatchEvent(new Event('change')); } };
}
const tick = () => new Promise(setImmediate);

test('选择保存失败的提示在下载进度、应用成功和加载失败后均保留', async () => {
  const f=fixture({ saveFails:true }); f.select('ios');
  const status=f.elements.get('#fx-font-status');
  assert.match(status.textContent,/未能保存/);
  f.calls[0].options.onProgress(1,2); assert.match(status.textContent,/未能保存/);
  f.calls[0].resolve(); await tick(); assert.match(status.textContent,/未能保存/);
  f.select('fangxinshu'); f.calls[1].reject(Error('offline')); await tick();
  assert.match(status.textContent,/未能保存/); assert.match(status.textContent,/加载失败/);
  f.store.dispose();
});

test('系统默认无需下载，启动即恢复已选字体，包括设置尚未挂载时', async () => {
  const system = fixture(); assert.equal(system.calls.length,0); system.store.dispose();
  const lazy = fixture({ saved:'fangxinshu', lazy:true }); assert.equal(lazy.calls.length,1);
  lazy.calls[0].resolve(); await tick();
  assert.match(lazy.styles.get('--fx-ui-font'), /WuWaFangXinShu/);
  assert.equal(lazy.writes.length,0); lazy.store.dispose();
});

test('连续选择只应用最新字体，过时进度和迟到结果不会覆盖界面', async () => {
  const f = fixture(); f.select('fangxinshu'); const first=f.calls[0];
  f.select('ios'); const second=f.calls[1]; assert.equal(first.options.signal.aborted,true);
  second.options.onProgress(500000,1000000);
  const text = f.elements.get('#fx-font-status').textContent;
  first.options.onProgress(1,2); assert.equal(f.elements.get('#fx-font-status').textContent,text);
  second.resolve(); await tick(); first.resolve(); await tick();
  assert.match(f.styles.get('--fx-ui-font'), /WuWaIOS/);
  assert.deepEqual(f.writes,['fangxinshu','ios']);
  f.store.dispose(); assert.equal(f.loader.disposed,true); assert.equal(f.styles.size,0);
});

test('失败保留已应用字体并显示重试，恢复默认取消正在下载的字体', async () => {
  const f=fixture(); f.select('fangxinshu'); f.calls[0].resolve(); await tick();
  const previous=f.styles.get('--fx-ui-font'); f.select('ios'); f.calls[1].reject(Error('offline')); await tick();
  assert.equal(f.styles.get('--fx-ui-font'),previous); assert.equal(f.elements.get('#fx-font-retry').hidden,false);
  f.elements.get('#fx-font-retry').dispatchEvent(new Event('click')); assert.equal(f.calls.length,3);
  await f.control.reset(); assert.equal(f.calls[2].options.signal.aborted,true);
  f.calls[2].resolve(); await tick(); assert.doesNotMatch(f.styles.get('--fx-ui-font'),/WuWa/);
  f.store.dispose();
});

test('卸载取消网络，迟到回调不写入旧 DOM', async () => {
  const f=fixture({ saved:'ios' }); const call=f.calls[0]; f.store.dispose();
  const text=f.elements.get('#fx-font-status').textContent;
  call.options.onProgress(1,2); call.resolve(); await tick();
  assert.equal(call.options.signal.aborted,true); assert.equal(f.styles.size,0);
  assert.equal(f.elements.get('#fx-font-status').textContent,text);
});

test('桌面主屏、控制中心、状态栏与浮层均继承 --fx-ui-font 且不写死系统字体覆盖', () => {
  const readCss = (rel) => fs.readFileSync(new URL(`../packages/terminal/ui/styles/${rel}`, import.meta.url), 'utf8');
  const iosHomeCss = readCss('ios-home.css');
  const ccCss = readCss('ios-control-center.css');
  const shellChatCss = readCss('shell-chat.css');
  const cgCss = readCss('cg-gallery.css');

  assert.match(iosHomeCss, /#fx-main-panel:not\(\.fx-classic\)\[data-home-mode="ios"\] \.fx-ios\s*\{[\s\S]*?font-family:\s*var\(--fx-ui-font,/);
  assert.doesNotMatch(iosHomeCss, /\bfont:\s*\d+[^;]*(?:-apple-system|system-ui|Segoe UI)/);
  assert.match(ccCss, /#fx-main-panel \.ios-shade\s*\{[\s\S]*?font-family:\s*var\(--fx-ui-font,/);
  assert.doesNotMatch(ccCss, /\bfont:\s*\d+[^;]*(?:-apple-system|system-ui|Segoe UI)/);
  assert.match(shellChatCss, /\.fx-status-icons > svg\s*\{[^}]*height: calc\(10\.5px \* var\(--fx-font-scale-tight/);
  assert.match(shellChatCss, /\.fx-status-battery > svg\s*\{[^}]*height: calc\(11px \* var\(--fx-font-scale-tight/);
  assert.match(shellChatCss, /\.fx-ball-notify\s*\{[^}]*font-family:\s*var\(--fx-ui-font,/);
  assert.match(cgCss, /#cg-viewer\s*\{[^}]*font-family:\s*var\(--fx-ui-font,/);
});
