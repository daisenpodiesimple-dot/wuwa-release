import test from 'node:test';
import assert from 'node:assert/strict';
import { latestStoryArt, renderMobileHome, selectUnreadSender, updateHomeArt, updateHomeRecord } from '../packages/terminal/ui/shell/mobile-home.js';
import { saveMomentMediaBlob, clearMomentsCover } from '../packages/terminal/core/moments-media.js';
import { imgUrl } from '../packages/terminal/core/cg-store.js';
import { cgSwitchImg } from '../packages/terminal/core/cg-floor-cards.js';
import { uiHooks, uiState } from '../packages/terminal/core/state.js';
import { ensureTerminalRoutesRegistered } from '../packages/terminal/ui/kit/view-routes.js';
import { bindPinchClose } from '../packages/terminal/ui/kit/gestures.js';
import { navigateTo, getNavStack, goBack, reconcileUiState, resetRouter } from '../packages/terminal/ui/shell/shell-router.js';
import { desktopPanelLimit, fxClampPanelPos, fxGetDefaultPanelPos, resizeChatWindow } from '../packages/terminal/ui/shell/panel-geometry.js';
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

test('桌面飞讯拖动单边时固定对边，并限制聊天窗口的宽度和位置', () => {
  const box = { left: 500, width: 800, right: 1300 };
  assert.deepEqual(resizeChatWindow(box, true, 110, 1600), { left: 610, width: 690 });
  assert.deepEqual(resizeChatWindow(box, false, -90, 1600), { left: 500, width: 710 });
  assert.deepEqual(resizeChatWindow(box, true, 600, 1600), { left: 760, width: 540 });
  assert.deepEqual(resizeChatWindow(box, false, 750, 1600), { left: 500, width: 1100 });
  assert.deepEqual(resizeChatWindow(box, true, -800, 1600), { left: 100, width: 1200 });
  assert.deepEqual(resizeChatWindow({ left: 40, width: 600, right: 640 }, true, -80, 660), { left: 13, width: 627 });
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

test('手机终端：双指捏合松开才退出，轻捏、回拉、取消和弹窗不退出', () => {
  let allowed = true, closes = 0;
  const panel = { style: {}, contains: t => t === panel, closest: () => null };
  const handlers = {};
  const store = {
    listen(el, type, fn) { assert.equal(el, panel); handlers[type] = fn; },
    add(cleanup) { handlers.dispose = cleanup; },
  };
  bindPinchClose(store, panel, () => allowed, () => { closes++; });
  const touch = (type, ...xs) => handlers[type]({
    type, touches: xs.map(clientX => ({ clientX, clientY: 100, target: panel })),
  });
  const start = () => touch('touchstart', 0, 200);
  const release = () => touch('touchend', 0);
  const pinch = () => touch('touchmove', 0, 120);

  start(); pinch();
  assert.equal(closes, 0);
  assert.equal(Number(panel.style.scale), .6);
  release(); release();
  assert.equal(closes, 1);
  assert.equal(panel.style.scale, '');

  start(); touch('touchmove', 0, 170); release();
  start(); pinch(); touch('touchmove', 0, 210); release();
  start(); pinch(); touch('touchcancel'); release();
  start(); pinch(); touch('touchstart', 0, 120, 150); release();
  touch('touchstart', 0, 60); touch('touchmove', 0, 20); release();
  touch('touchstart', 0); touch('touchmove', 60); release();
  start(); pinch(); handlers.dispose(); release();
  allowed = false;
  start(); pinch(); release();
  assert.equal(closes, 1);
  assert.equal(panel.style.scale, '');
});

test('手机飞讯首页：没有未读时不沿用上个发送者', () => {
  assert.deepEqual(selectUnreadSender({ 今汐: 0, 群: -1 }, { 今汐: [{ timestamp: 5 }] }), { total: 0, sender: '', chatKey: '' });
});

test('手机飞讯首页：按最近的未读来信选择头像，群聊用发言人，不用群名或自己的回复', () => {
  const counts = { 今汐: 2, group_1: 1, 秧秧: 0 };
  const logs = {
    今汐: [{ timestamp: 9 }, { timestamp: 15, isUser: true }],
    group_1: [{ timestamp: 12, senderName: '长离' }],
    秧秧: [{ timestamp: 19 }],
  };
  assert.deepEqual(selectUnreadSender(counts, logs), { total: 3, sender: '长离', chatKey: 'group_1' });
  assert.deepEqual(selectUnreadSender({ ...counts, group_1: 0 }, logs), { total: 2, sender: '今汐', chatKey: '今汐' });
});

test('手机飞讯首页：只有残留角标、自己的消息或失败记录时不跳入空对话', () => {
  const counts = { 今汐: 1, 秧秧: 2, group_1: 1 };
  const logs = { 今汐: [{ isUser: true }], 秧秧: [{ type: 'proactive_error' }] };
  assert.equal(selectUnreadSender(counts, logs).chatKey, '');
  logs.group_1 = [{ senderName: '今汐' }];
  assert.equal(selectUnreadSender(counts, logs).chatKey, 'group_1');
});

test('手机飞讯首页：从当前正文逆序挑选普通插图，跳过其他分类、无效条目和用户消息', () => {
  const card = (category, id) => `<pic>今汐/默认/${category}/开心/${id}</pic>`;
  const chat = [{ mes: card('SFW', 1) + card('SFW', 2) + card('NSFW', 1) },
    { mes: card('SFW', 1), is_user: true }, { mes: card('SFW', 1), is_system: true },
    { mes: card('unknown', 1) + card('NSFW', 1) + card('SFW', 9999) }];
  assert.equal(latestStoryArt(chat), imgUrl('今汐', '默认', 'SFW', '开心', 2));
  assert.equal(latestStoryArt(chat.slice(1)), '');
  assert.equal(latestStoryArt([]), '');
});

test('手机飞讯首页：尊重正文实际切换的图片编号，排除最后一张非普通插图', () => {
  const url = imgUrl('今汐', '默认', 'SFW', '开心', 2);
  const images = [url, url.replace('/SFW/', '/NSFW/')].map(cgSrc => ({ dataset: { cgSrc } }));
  const doc = { querySelector: () => ({ querySelectorAll: () => images }) };
  assert.equal(latestStoryArt([{ mes: '<pic>今汐/默认/SFW/开心/1</pic>' }], doc), url);
});

test('首页「我」分别加载当前卡的封面和玩家头像，换卡或缺图时互不影响', async t => {
  const previous = globalThis.window;
  t.after(() => {
    if (previous) globalThis.window = previous;
    else delete globalThis.window;
  });
  const ctx = { characterId: 0, characters: [{ avatar: '鸣潮 #1.png' }, { avatar: 'second.png' }] };
  const profile = { avatar: 'blob:player' };
  const layer = () => {
    const image = { src: '', removeAttribute() { this.src = ''; }, async decode() {} };
    const classes = new Set();
    return { image, classes, isConnected: true, querySelector: () => image,
      classList: { add: key => classes.add(key), remove: key => classes.delete(key) } };
  };
  const me = layer(), orbit = layer();
  me.querySelector = selector => selector === '.fx-orbit' ? orbit : me.image;
  globalThis.window = {
    document: { querySelector: selector => selector.includes('data-home-tab="me"') ? me : null },
    SillyTavern: { getContext: () => ctx },
    getVariables: () => ({ fx_user_profile: profile }),
  };
  const render = async () => { renderMobileHome(); await new Promise(resolve => setImmediate(resolve)); };
  await render();
  assert.equal(me.image.src, '/characters/' + encodeURIComponent('鸣潮 #1.png'));
  assert.equal(orbit.image.src, 'blob:player');
  ctx.characterId = 1;
  profile.avatar = '';
  await render();
  assert.equal(me.image.src, '/characters/second.png');
  assert.ok(me.classes.has('has-image'));
  assert.ok(!orbit.classes.has('has-image'));
  ctx.characterId = null;
  profile.avatar = 'blob:other';
  await render();
  assert.ok(!me.classes.has('has-image'));
  assert.equal(orbit.image.src, 'blob:other');
  assert.ok(orbit.classes.has('has-image'));
});

test('发现背景优先显示播放中的专辑，暂停后显示动态背景，移除后恢复星球', async t => {
  const classes = new Set();
  const image = { removeAttribute() { this.src = ''; }, async decode() {} };
  const tile = {
    isConnected: true, querySelector: () => image,
    classList: {
      add: key => classes.add(key), remove: key => classes.delete(key),
      toggle: (key, on) => on ? classes.add(key) : classes.delete(key),
    },
  };
  const previous = globalThis.window;
  const oldHook = uiHooks.getPlayingCover;
  let album = '';
  globalThis.window = { document: { querySelector: selector => selector.includes('data-home-tab="discover"') ? tile : null } };
  uiHooks.getPlayingCover = () => album;
  t.after(async () => {
    await clearMomentsCover();
    if (previous) globalThis.window = previous;
    else delete globalThis.window;
    if (oldHook) uiHooks.getPlayingCover = oldHook;
    else delete uiHooks.getPlayingCover;
  });
  await updateHomeRecord();
  assert.ok(!classes.has('has-image'));
  const custom = await saveMomentMediaBlob('moments_cover_img', new Blob(['cover']));
  assert.ok(custom);
  const pending = updateHomeRecord();
  album = 'album.webp';
  await updateHomeRecord();
  await pending;
  assert.equal(image.src, album);
  assert.ok(classes.has('is-playing'));
  album = '';
  await updateHomeRecord();
  assert.equal(image.src, custom);
  assert.ok(classes.has('has-image'));
  assert.ok(!classes.has('is-playing'));
  await clearMomentsCover();
  await updateHomeRecord();
  assert.equal(image.src, '');
  assert.ok(!classes.has('has-image'));
});

test('首页打开时切图直接刷新，旧楼层不抢封面，过期的图片请求不能覆盖新图', async t => {
  const one = imgUrl('今汐', '默认', 'SFW', '开心', 1);
  const two = imgUrl('今汐', '默认', 'SFW', '开心', 2);
  const cards = [one, two].map(cgSrc => ({ dataset: { cgSrc }, src: cgSrc }));
  const chat = cards.map(() => ({ mes: '<pic>今汐/默认/SFW/开心/2</pic>' }));
  const classes = new Set();
  const pending = [];
  const image = {
    removeAttribute() { this.src = ''; },
    decode: () => new Promise(resolve => pending.push(resolve)),
  };
  const tile = {
    isConnected: true, querySelector: () => image,
    classList: { add: key => classes.add(key), remove: key => classes.delete(key) },
  };
  const document = {
    querySelector(selector) {
      if (selector.includes('data-home-tab="cg"')) return tile;
      const idx = Number(selector.match(/mesid="(\d+)"/)?.[1]);
      return { querySelectorAll: () => [cards[idx]] };
    },
  };
  const previous = globalThis.window;
  globalThis.window = { document, SillyTavern: { getContext: () => ({ chat }) } };
  const prevHook = uiHooks.updateHomeArt;
  t.after(() => {
    if (previous) globalThis.window = previous;
    else delete globalThis.window;
    if (prevHook) uiHooks.updateHomeArt = prevHook;
    else delete uiHooks.updateHomeArt;
  });
  t.mock.method(uiHooks, 'isPanelVisible', () => true);
  t.mock.method(Math, 'random', () => 0);
  uiHooks.updateHomeArt = updateHomeArt;
  const settle = () => new Promise(resolve => setImmediate(resolve));
  updateHomeArt();
  await settle();
  assert.equal(image.src, two);
  const button = { closest: () => ({ querySelector: () => cards[1] }) };
  const switching = cgSwitchImg(button);
  assert.equal(cards[1].dataset.cgSrc, one);
  // 模拟正文在缓存返回前重绘，已脱离文档的旧节点不应再被写入。
  const old = cards[1];
  cards[1] = { dataset: { cgSrc: one }, src: one };
  old.dataset.cgSrc = two;
  await switching;
  await settle();
  assert.equal(old.src, two);
  assert.equal(image.src, one);
  pending.pop()();
  await settle();
  pending.shift()();
  await settle();
  assert.equal(image.src, one);
  assert.ok(classes.has('has-image'));
  cards[0].dataset.cgSrc = two;
  updateHomeArt();
  await settle();
  assert.equal(image.src, one);
  assert.equal(pending.length, 0);
  chat.length = 0;
  document.querySelectorAll = () => [];
  updateHomeArt();
  assert.ok(!classes.has('has-image'));
  await settle();
  assert.equal(image.src, imgUrl('女漂泊者', '默认', 'SFW', '通用', 1));
  pending.shift()();
  await settle();
  assert.ok(classes.has('has-image'));
  chat.push({ mes: '新的开场，暂时没有插图。' });
  updateHomeArt();
  await settle();
  assert.equal(pending.length, 0);
  chat.push({ mes: '<pic>今汐/默认/SFW/开心/1</pic>' });
  updateHomeArt();
  await settle();
  assert.equal(image.src, one);
  pending.shift()();
  await settle();
  assert.ok(classes.has('has-image'));
});

test('电脑和手机从好友动态、论坛返回发现，从神鱼返回设置', () => {
  ensureTerminalRoutesRegistered();
  const oldMedia = globalThis.matchMedia;
  try {
    for (const phone of [true, false]) {
      globalThis.matchMedia = () => ({ matches: phone });
      for (const [sub, parent] of [['oracle', 'mobile:settings'], ['moments', 'discover:main'], ['forum', 'discover:main']]) {
        // 明确从哪一页进入，避免第二轮沿用上一轮最后的「发现」页。
        navigateTo(parent);
        navigateTo('discover:' + sub);
        assert.deepEqual(getNavStack().map(f => f.routeId), [parent, 'discover:' + sub]);
        assert.equal(goBack(), true);
        assert.equal(getNavStack()[0].routeId, parent);
      }
    }
  } finally {
    if (oldMedia) globalThis.matchMedia = oldMedia;
    else delete globalThis.matchMedia;
    resetRouter();
  }
});

test('从好友动态打开聊天，返回时先恢复原动态位置，再回到发现', t => {
  ensureTerminalRoutesRegistered();
  const previousScroll = uiState.pendingMomentsScrollTop;
  t.after(() => {
    resetRouter();
    uiState.pendingMomentsScrollTop = previousScroll;
  });
  navigateTo('discover:moments');
  Object.assign(uiState, {
    activeRootTab: 'feixun', activeSubView: 'chat', currentChatChar: '今汐',
    chatReturnTarget: { type: 'moments', scrollTop: 320 },
  });
  reconcileUiState();
  assert.deepEqual(getNavStack().map(f => f.routeId), ['discover:main', 'discover:moments', 'feixun:chat']);
  assert.ok(goBack());
  assert.equal(uiState.activeDiscoverSubView, 'moments');
  assert.equal(uiState.pendingMomentsScrollTop, 320);
  assert.ok(goBack());
  assert.equal(uiState.activeRootTab, 'discover');
  assert.equal(uiState.activeDiscoverSubView, null);
});
