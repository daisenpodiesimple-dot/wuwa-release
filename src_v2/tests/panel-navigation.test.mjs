import test from 'node:test';
import assert from 'node:assert/strict';
import { canHandlePanelKeyboard } from '../shared/utils/panel-keyboard.js';
import { bindTrailSwipeBack } from '../packages/plot-logic/ui/trail-swipe-back.js';

test('ESC 只归属最上层可见面板，原生弹窗打开时交由弹窗处理', () => {
  let modal = null;
  const panels = [10, 20, 30].map((zIndex) => ({ style: { zIndex }, isConnected: true }));
  const doc = { querySelector: () => modal, querySelectorAll: () => panels };
  panels.forEach((panel) => { panel.ownerDocument = doc; });
  assert.equal(canHandlePanelKeyboard(panels[0]), false);
  assert.equal(canHandlePanelKeyboard(panels[2]), true);
  panels[2].style.display = 'none';
  assert.equal(canHandlePanelKeyboard(panels[1]), true);
  modal = {};
  assert.equal(canHandlePanelKeyboard(panels[1]), false);
});

test('剧情触屏右滑只消费一次，纵向滚动、编辑控件和横向滚动不触发返回', () => {
  const listeners = new Map();
  const root = { ownerDocument: { defaultView: { getComputedStyle: (el) => ({ overflowX: el.overflowX }) } } };
  const store = { listen: (_el, type, handler) => listeners.set(type, handler), add() {} };
  let backs = 0;
  let allowed = true;
  bindTrailSwipeBack(root, store, { canStart: () => allowed, onBack: () => { backs++; } });
  const target = { matches: () => false };
  function swipe(dx, dy, el = target) {
    const touch = (x, y) => ({ identifier: 1, clientX: x, clientY: y });
    listeners.get('touchstart')({ target: el, touches: [touch(0, 0)],
      composedPath: () => [el, root, { matches: (selector) => selector.includes('dialog') }] });
    listeners.get('touchmove')({ touches: [touch(dx, dy)], cancelable: true, preventDefault() {} });
    listeners.get('touchend')({ changedTouches: [touch(dx, dy)], preventDefault() {} });
  }
  swipe(100, 2);
  assert.equal(backs, 1);
  swipe(2, 100);
  swipe(-100, 2);
  swipe(100, 2, { matches: () => true });
  swipe(100, 2, { matches: () => false, scrollWidth: 200, clientWidth: 100, overflowX: 'auto' });
  assert.equal(backs, 1);
  // A vertical route rail still supports right swipe; its content height does not disqualify it.
  swipe(100, 2, { matches: () => false, scrollWidth: 100, clientWidth: 100, overflowX: 'hidden' });
  assert.equal(backs, 2);
  allowed = false;
  swipe(100, 2);
  assert.equal(backs, 2);
});

test('剧情触屏右滑返回仅手机视口且无文字选区时触发，PC 触屏笔记本拦截', () => {
  const listeners = new Map();
  let phoneViewport = false;
  let selectionText = '';
  const root = {
    ownerDocument: {
      defaultView: {
        matchMedia: () => ({ matches: phoneViewport }),
        getSelection: () => ({ toString: () => selectionText }),
        getComputedStyle: () => ({ overflowX: 'hidden' }),
      },
    },
  };
  const store = { listen: (_el, type, handler) => listeners.set(type, handler), add() {} };
  let backs = 0;
  bindTrailSwipeBack(root, store, { canStart: () => true, onBack: () => { backs++; } });
  const target = { matches: () => false };
  function swipe(dx, dy) {
    const touch = (x, y) => ({ identifier: 1, clientX: x, clientY: y });
    listeners.get('touchstart')({ target, touches: [touch(0, 0)], composedPath: () => [target, root] });
    listeners.get('touchmove')({ touches: [touch(dx, dy)], cancelable: true, preventDefault() {} });
    listeners.get('touchend')({ changedTouches: [touch(dx, dy)], preventDefault() {} });
  }
  // PC 桌面/触屏笔记本视口：绝不触发
  swipe(110, 2);
  assert.equal(backs, 0);
  // 切到手机视口但存在文字选区：不触发
  phoneViewport = true;
  selectionText = '已选文字';
  swipe(110, 2);
  assert.equal(backs, 0);
  // 手机视口且无文字选区：正常触发
  selectionText = '';
  swipe(110, 2);
  assert.equal(backs, 1);
});
