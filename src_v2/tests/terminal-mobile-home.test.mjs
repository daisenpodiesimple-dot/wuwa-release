import test from 'node:test';
import assert from 'node:assert/strict';
import { desktopPanelLimit, fxClampPanelPos, fxGetDefaultPanelPos } from '../packages/terminal/ui/shell/panel-geometry.js';
import { bindPhoneExit, fitPhonePanel, releasePhoneScreen } from '../packages/terminal/ui/shell/phone-screen.js';
import { bindTerminalKeyScope, ownsTerminalKey } from '../packages/terminal/ui/kit/overlay-stack.js';

function phoneFixture(t) {
  t.after(releasePhoneScreen);
  const classes = () => {
    const set = new Set();
    return { add: k => set.add(k), remove: k => set.delete(k), contains: k => set.has(k) };
  };
  const button = { inert: false, matches: () => true };
  const locked = { inert: true, matches: () => true };
  const vv = { width: 390, height: 844 };
  const doc = {
    fullscreenEnabled: true, fullscreenElement: null, documentElement: { classList: classes() },
    defaultView: { navigator: { userActivation: { isActive: true } }, visualViewport: vv },
    async exitFullscreen() { this.fullscreenElement = null; },
  };
  const layer = { ownerDocument: doc, classList: classes(), style: { setProperty(key, value) { this[key] = value; } } };
  doc.body = { children: [button, locked, layer] };
  const style = { setProperty(key, value) { this[key] = value; } };
  return { doc, button, locked, layer, vv, panel: { ownerDocument: doc, parentElement: layer, style } };
}

test('手机拒绝原生全屏时仍铺满可见区域，输入法弹出时不重复请求，关闭只解除自己的锁定', async t => {
  const { doc, layer, vv, panel, button, locked } = phoneFixture(t);
  let calls = 0;
  layer.requestFullscreen = async () => { calls++; throw new Error('denied'); };
  fitPhonePanel(panel, true);
  await Promise.resolve();
  assert.equal(panel.style['--fx-screen-w'], '390px');
  assert.equal(panel.style['--fx-screen-h'], '844px');
  assert.equal(button.inert, true);
  assert.equal(doc.documentElement.classList.contains('fx-screen-open'), true);
  Object.assign(vv, { height: 448, offsetTop: 81, width: 370, offsetLeft: 5 });
  fitPhonePanel(panel);
  assert.equal(panel.style.top, '81px');
  assert.equal(layer.style['--fx-exit-top'], '81px');
  assert.equal(layer.style['--fx-screen-right'], '375px');
  assert.equal(panel.style['--fx-screen-h'], '448px');
  assert.equal(calls, 1);
  releasePhoneScreen();
  releasePhoneScreen();
  assert.equal(button.inert, false);
  assert.equal(locked.inert, true);
  assert.equal(layer.classList.contains('fx-screen'), false);
  assert.equal(doc.documentElement.classList.contains('fx-screen-open'), false);
});

test('手机快速收起后才获准全屏会自动退出，不干扰之前已全屏的酒馆', async t => {
  const { doc, layer, panel } = phoneFixture(t);
  let grant, count = 0;
  layer.requestFullscreen = () => new Promise(resolve => {
    count++;
    grant = () => { doc.fullscreenElement = layer; resolve(); };
  });
  fitPhonePanel(panel);
  assert.equal(count, 0, '只调整窗口大小时不请求浏览器全屏');
  releasePhoneScreen();
  fitPhonePanel(panel, true);
  releasePhoneScreen();
  grant();
  await Promise.resolve();
  assert.equal(doc.fullscreenElement, null);
  doc.fullscreenElement = doc.documentElement;
  fitPhonePanel(panel, true);
  releasePhoneScreen();
  assert.equal(count, 1);
  assert.equal(doc.fullscreenElement, doc.documentElement);
});

test('手机退出球：拖动不退出，遵守安全区，键盘收放后仍可轻点退出', t => {
  const { doc, panel, vv } = phoneFixture(t);
  const handlers = {};
  let exits = 0;
  const ball = {
    offsetWidth: 44, offsetHeight: 44, style: { left: '342px', top: '22px' },
    getBoundingClientRect() { return { left: parseFloat(this.style.left), top: parseFloat(this.style.top) }; },
  };
  doc.getElementById = id => id === 'fx-phone-exit' ? ball : null;
  doc.defaultView.getComputedStyle = () => ({ paddingLeft: '6px', paddingTop: '14px', paddingRight: '8px', paddingBottom: '16px' });
  const fit = height => {
    panel.clientWidth = vv.width;
    panel.clientHeight = vv.height = height;
    fitPhonePanel(panel);
  };
  fit(844);
  bindPhoneExit({
    listen(el, type, fn) { assert.equal(el, ball); handlers[type] = fn; },
    add(fn) { t.after(fn); },
  }, panel, ball, () => { exits++; });
  const fire = (type, clientX, clientY) => handlers[type]({
    type, clientX, clientY, isPrimary: true, pointerId: 1, pointerType: 'touch', detail: 1,
    preventDefault() {}, stopPropagation() {},
  });
  fire('pointerdown', 364, 44);
  fire('pointermove', 0, 844);
  fire('pointerup', 0, 844);
  fire('click');
  assert.equal(exits, 0);
  assert.deepEqual(ball.getBoundingClientRect(), { left: 6, top: 784 });
  fit(421);
  assert.equal(ball.style.top, '361px');
  fit(844);
  assert.equal(ball.style.top, '784px');
  fire('pointerdown', 28, 806);
  fire('pointermove', 234, 155);
  fire('pointercancel');
  assert.deepEqual(ball.getBoundingClientRect(), { left: 6, top: 784 });
  fire('pointerdown', 28, 806);
  fire('pointermove', 29, 804);
  fire('pointerup', 29, 804);
  fire('click');
  assert.equal(exits, 1);
});

test('桌面浮窗在正文右侧留出间隙，超宽或超窄屏限制阅读宽度', () => {
  assert.equal(desktopPanelLimit(1440, 1080), 340);
  assert.equal(desktopPanelLimit(1366, 1024.5), 321);
  assert.equal(desktopPanelLimit(2560, 1750), 420);
  assert.equal(desktopPanelLimit(960, 900), 304);
  assert.equal(desktopPanelLimit(1280), 420);
  const panel = { is: () => true, outerWidth: () => 310, outerHeight: () => 520 };
  assert.deepEqual(fxGetDefaultPanelPos(panel), { left: 478, top: 40 });
  assert.deepEqual(fxClampPanelPos(1500, 1200, panel), { left: 490, top: 80 });
  assert.deepEqual(fxClampPanelPos(-200, -140, panel), { left: 0, top: 0 });
});

test('桌面键盘快捷键只在操作终端时生效，正文输入和点击空白处交还给酒馆', t => {
  const previous = globalThis.document;
  const doc = { body: {} };
  globalThis.document = doc;
  t.after(() => { if (previous) globalThis.document = previous; else delete globalThis.document; });
  let pointer, dispose;
  bindTerminalKeyScope({
    listen(node, event, fn) { assert.equal(node, doc); assert.equal(event, 'pointerdown'); pointer = fn; },
    add(fn) { dispose = fn; },
  }, doc);
  const inside = { closest: () => ({}) };
  const outside = { closest: () => null };
  pointer({ target: inside });
  assert.equal(ownsTerminalKey({ target: inside }), true);
  assert.equal(ownsTerminalKey({ target: doc.body }), true);
  assert.equal(ownsTerminalKey({ target: outside }), false);
  pointer({ target: outside });
  assert.equal(ownsTerminalKey({ target: doc.body }), false);
  pointer({ target: inside });
  dispose();
  assert.equal(ownsTerminalKey({ target: doc.body }), false);
});
