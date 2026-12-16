/**
 * @file ios-layout.js
 * @description iOS 主屏独立排列与手势。未放到主屏或底栏的应用始终能在应用库找回。
 */
export const IOS_APPS = {
  feixun: ['01_feixun', '飞讯'], moments: ['02_moments', '好友动态'], forum: ['03_forum', '索拉论坛'],
  radio: ['04_radio', '先约电台'], cg: ['05_cg', 'CG图鉴'], bounty: ['06_bounty', '地区委托'],
  oracle: ['07_oracle', '故事神鱼'], wallet: ['08_wallet', '贝币钱包'], me: ['09_me_neutral', '我'],
  settings: ['10_settings', '设置'], api: ['11_api', '独立 API'], plot: ['12_plot_trail', '漂泊行迹'],
  book: ['13_worldbook', '世界书'],
};

export function iosLayout(raw) {
  const valid = Array.isArray(raw?.grid) && Array.isArray(raw?.dock);
  const seen = new Set();
  const unique = ids => ids.filter(id => {
    if (typeof id !== 'string' || !Object.hasOwn(IOS_APPS, id) || seen.has(id)) return false;
    seen.add(id);
    return true;
  });
  const dock = unique(valid ? raw.dock : ['feixun', 'moments', 'forum', 'plot']);
  const grid = unique(valid ? raw.grid : ['book', 'cg', 'bounty', 'oracle', 'wallet', 'settings']);
  return { grid: [...dock.splice(4), ...grid], dock, reverse: raw?.reverse === true,
    labels: raw?.labels !== false, dim: raw?.dim !== false };
}

export function placeIosApp(layout, id, zone, index) {
  if (!Object.hasOwn(IOS_APPS, id) || !['grid', 'dock', 'more'].includes(zone)) return layout;
  const next = { ...layout, grid: layout.grid.filter(k => k !== id), dock: layout.dock.filter(k => k !== id) };
  if (zone !== 'more') {
    const list = next[zone];
    list.splice(Math.min(index ?? list.length, zone === 'dock' ? 3 : list.length), 0, id);
    if (next.dock.length > 4) next.grid.unshift(next.dock.pop());
  }
  return next;
}

// 捕获原按钮，抬手时才提交排列。拖动期间不重绘组件或移动原按钮。
export function bindIosGestures(store, root, actions) {
  const win = root.ownerDocument.defaultView;
  let drag, block = false;
  function clear() {
    if (!drag) return;
    const { timer, item, pointer, target } = drag;
    clearTimeout(timer);
    if (item) {
      item.classList.remove('ios-lift');
      item.style.removeProperty('translate');
      if (item.hasPointerCapture?.(pointer)) item.releasePointerCapture(pointer);
    }
    target?.classList.remove('ios-drop');
    drag = null;
  }
  function aim(e) {
    const { item, x, y, widget } = drag;
    item.style.translate = (e.clientX - x) + 'px ' + (e.clientY - y - 12) + 'px';
    const hit = root.ownerDocument.elementFromPoint(e.clientX, e.clientY);
    const target = hit?.closest(widget ? '[data-widget]' : '[data-id], [data-zone]');
    if (target === drag.target) return;
    drag.target?.classList.remove('ios-drop');
    drag.target = target && root.contains(target) ? target : null;
    drag.target?.classList.add('ios-drop');
  }
  store.listen(root, 'pointerdown', e => {
    if (!e.isPrimary || e.button !== 0 || drag) return clear();
    block = false;
    if (e.target.closest('.ios-shade,.ios-pages,.ios-change')) return;
    const item = e.target.closest('[data-id],[data-widget]');
    drag = { x: e.clientX, y: e.clientY, pointer: e.pointerId, item, widget: !!item?.dataset.widget };
    if (!item || item.closest('.ios-library') || actions.inLibrary()) return;
    drag.timer = setTimeout(() => {
      if (!drag || !item.isConnected) return clear();
      drag.held = block = true;
      actions.edit(true);
      if (item.hasPointerCapture && !item.hasPointerCapture(e.pointerId)) item.setPointerCapture(e.pointerId);
      item.classList.add('ios-lift');
    }, root.classList.contains('ios-edit') ? 80 : 320);
  });
  store.listen(root, 'pointermove', e => {
    if (drag?.pointer !== e.pointerId) return;
    if (drag.held) return aim(e);
    if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 10) clearTimeout(drag.timer);
  });
  store.listen(root, 'touchmove', e => { if (drag?.held && e.cancelable) e.preventDefault(); }, { passive: false });
  store.listen(root, 'pointerup', e => {
    if (drag?.pointer !== e.pointerId) return;
    const { x, y, held, item, widget, target } = drag;
    clear();
    if (!held) {
      const dx = e.clientX - x;
      if (Math.abs(dx) > 46 && Math.abs(dx) > Math.abs(e.clientY - y) * 1.6) {
        block = true;
        actions.page(dx < 0);
      }
      return;
    }
    if (!target || Math.hypot(e.clientX - x, e.clientY - y) < 10) return;
    if (widget) {
      if (target !== item) actions.swap();
      return;
    }
    const container = target.closest('[data-zone]');
    if (!container) return;
    const pos = [...container.children].indexOf(target);
    actions.move(item.dataset.id, container.dataset.zone, pos < 0 ? undefined : pos);
  });
  store.listen(root, 'click', e => {
    if (block && e.detail) { e.stopPropagation(); e.preventDefault(); }
    block = false;
  }, true);
  store.listen(root, 'contextmenu', e => e.preventDefault());
  store.listen(root, 'pointercancel', clear);
  store.listen(root, 'lostpointercapture', e => { if (e.target === drag?.item) clear(); });
  store.listen(win, 'blur', clear);
  store.listen(win, 'resize', clear);
  store.add(clear);
  return clear;
}
