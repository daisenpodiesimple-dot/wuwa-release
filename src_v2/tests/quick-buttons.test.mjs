import test from 'node:test';
import assert from 'node:assert/strict';
import { DisposableStore } from '../shared/utils/dom.js';
import { QUICK_KEY, isQuickEmoji, quickNames, quickPrefs, readQuickPrefs, removeLegacyQuickButton } from '../shared/contracts/quick-buttons.js';
import { bindQuickButtons } from '../packages/sync-hub/core/quick-buttons.js';
import { WUWA_EVENTS } from '../shared/contracts/events.js';
import { bindBallVisibility } from '../packages/terminal/ui/quick-settings.js';
import { ALLOWED_GLOBAL_KEYS } from '../shared/contracts/registry.js';

function fixture(t) {
  const events = new Map(), fired = [], storage = new Map();
  const state = { buttons: [{ name: '🔄 检查云端更新', visible: true }, { name: '我的按钮', visible: false }], enabled: true };
  const win = new EventTarget();
  win.CustomEvent = CustomEvent;
  for (const type of [WUWA_EVENTS.TERMINAL, WUWA_EVENTS.PLOT_OPEN, WUWA_EVENTS.WORLDBOOK_OPEN]) {
    win.addEventListener(type, e => { e.preventDefault(); fired.push([type, e.detail]); });
  }
  const globals = {
    window: win,
    getScriptButtons: () => structuredClone(state.buttons),
    replaceScriptButtons: buttons => { state.buttons = structuredClone(buttons); },
    getButtonEvent: name => 'own:' + name,
    getAllEnabledScriptButtons: () => ({
      other: [{ button_id: 'other:📱 终端' }],
      own: state.enabled ? state.buttons.filter(b => b.visible).map(b => ({ button_id: 'own:' + b.name })) : [],
    }),
    eventOn: (name, fn) => {
      if (name === state.failOn) throw Error('模拟绑定失败');
      if (!events.has(name)) events.set(name, new Set());
      events.get(name).add(fn);
      return { stop: () => events.get(name).delete(fn) };
    },
  };
  win.localStorage = {
    getItem: k => storage.get(k) ?? null,
    setItem(k, v) { if (state.full) throw Error('模拟空间不足'); storage.set(k, v); },
  };
  for (const [key, value] of Object.entries(globals)) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
    t.after(() => old ? Object.defineProperty(globalThis, key, old) : delete globalThis[key]);
  }
  const store = new DisposableStore();
  const api = bindQuickButtons(store, opts => fired.push(['sync', opts]));
  win[ALLOWED_GLOBAL_KEYS.WUWA_V2_SYNC_HUB] = { quickButtons: api };
  const doc = new EventTarget();
  doc.getElementById = () => ({ classList: { toggle: (_, hide) => { state.ballHidden = hide; } } });
  const ui = new DisposableStore();
  bindBallVisibility(doc, ui);
  t.after(() => { store.dispose(); ui.dispose(); });
  const click = name => { for (const fn of events.get('own:' + name) || []) fn(); };
  return { api, store, click, fired, events, state, storage, win };
}

test('默认按钮保留早期名称，仅显示剧情控制台和世界书控制，损坏的偏好不锁死入口', () => {
  assert.deepEqual(quickNames(quickPrefs()).map(b => b.name), ['🎬 剧情控制台', '📚 世界书控制']);
  assert.equal(quickPrefs({ ball: false, terminal: { on: false } }).ball, true);
  assert.equal(quickPrefs({ plot: { icon: '<img>', on: 1 } }).plot.icon, '🎬');
  for (const emoji of ['💻', '❤️‍🔥', '👩🏽‍🚀', '🏳️‍🌈', '🇨🇳', '1️⃣']) assert.ok(isQuickEmoji(emoji), emoji);
  for (const bad of ['a', '123', '', '🎬🎬', '👩‍', '👩<svg>', '话']) assert.ok(!isQuickEmoji(bad));
});

test('四项路由、无图标、更新按钮改名及热重载清理', async t => {
  const { api, state, click, fired, store, events } = fixture(t);
  assert.ok(await api.start());
  assert.deepEqual(state.buttons.map(b => b.name), ['🎬 剧情控制台', '📚 世界书控制', '我的按钮']);
  const prefs = quickPrefs({ terminal: { on: true }, book: { icon: '' }, sync: { on: true, icon: '🌊' }, ball: false });
  assert.ok(await api.apply(prefs));
  assert.deepEqual(readQuickPrefs(), prefs);
  assert.equal(state.ballHidden, true);
  for (const name of ['📚 世界书控制', '🔄 检查云端更新', '📱 终端', '🎬 剧情控制台', '世界书控制', '🌊 检查云端更新']) click(name);
  assert.deepEqual(fired, [[WUWA_EVENTS.TERMINAL, { tab: 'home' }], [WUWA_EVENTS.PLOT_OPEN, { action: 'toggle' }],
    [WUWA_EVENTS.WORLDBOOK_OPEN, { action: 'toggle' }], ['sync', { manual: true }]]);
  assert.ok(await api.start());
  assert.equal(events.get('own:世界书控制').size, 1);
  store.dispose();
  assert.equal(state.ballHidden, false);
  assert.ok([...events.values()].every(e => e.size === 0));
});

test('宿主禁用整组时保留球，全部关闭时不触碰其他按钮', async t => {
  const { api, state, win } = fixture(t);
  await api.start();
  state.enabled = false;
  const prefs = quickPrefs({ ball: false, terminal: { on: true } });
  assert.ok(await api.apply(prefs));
  assert.equal(state.ballHidden, false);
  assert.equal(readQuickPrefs().ball, true);
  state.enabled = true;
  await api.apply(prefs);
  assert.equal(state.ballHidden, true);
  state.enabled = false;
  win.dispatchEvent(new Event('focus'));
  assert.equal(state.ballHidden, false);
  await api.apply({ plot: { on: false }, book: { on: false } });
  assert.deepEqual(state.buttons, [{ name: '我的按钮', visible: false }]);
  assert.equal(readQuickPrefs().ball, true);
});

test('持久化或注册失败时撤销新监听和按钮，旧入口仍可用', async t => {
  const { api, state, click, fired, storage, events } = fixture(t);
  t.mock.method(console, 'warn', () => {});
  await api.start();
  const before = structuredClone(state.buttons);
  for (const stage of ['storage', 'event']) {
    state.full = stage === 'storage';
    state.failOn = stage === 'event' ? 'own:🌊 世界书控制' : null;
    assert.equal(await api.apply({ book: { icon: '🌊' } }), false);
    assert.equal(api.ready, true);
    assert.deepEqual(state.buttons, before);
    assert.equal(events.get('own:🎬 剧情控制台').size, 1);
    assert.equal(storage.has(QUICK_KEY), false);
    click('📚 世界书控制');
    click('🌊 世界书控制');
  }
  assert.equal(fired.length, 2);
});

test('只清除本脚本原装的重复旧按钮', async t => {
  const { store, state } = fixture(t);
  await removeLegacyQuickButton(store, '🔄 检查云端更新');
  assert.deepEqual(state.buttons, [{ name: '我的按钮', visible: false }]);
});
