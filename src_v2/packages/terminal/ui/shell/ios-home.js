/**
 * @file ios-home.js
 * @description 手机与桌面通用的 iOS 18 Liquid Glass 主屏（2×2 小组件、零文字底栏、极简圆点页签、FLIP 实时重排与跨包交接）。
 */
import { loadReliableBgUrl } from '../../../../shared/utils/cdn-image.js';
import { canHandlePanelKeyboard } from '../../../../shared/utils/panel-keyboard.js';
import { safeLocalStorage, getHostWin } from '../../core/host-env.js';
import { uiHooks } from '../../core/state.js';
import { hasAnyOpenOverlay } from '../kit/overlay.js';
import { showToast } from '../kit/toast.js';
import { paintAppWallpaper, paintWallpaperDim } from './app-wallpaper.js';
import { IOS_APPS, WIDGETS, IOS_LAYOUT_SCHEMA, normalizeDimOpacity, iosLayout, placeIosApp, bindIosGestures } from './ios-layout.js';
import { createHomePages } from './ios-pages.js';
import { captureTileOrigin } from './ios-motion.js';
import { readWorld, paintPlayer, hostAction } from './ios-widgets.js';
import { bindIosControlCenter, toggleIosControlCenter } from './ios-control-center.js';
import { bindMorphGuard } from './pc-window-morph.js';

const STORAGE = 'wuwa.fx.iosHome.v1';
const BADGE_SELECTORS = {
  feixun: '[data-app-tab="feixun"] .fx-app-badge',
  moments: '#fx-app-moments-badge',
  forum: '#fx-app-forum-badge',
  bounty: '#fx-app-bounty-badge',
  oracle: '#fx-app-oracle-dot',
};
let home;

export function isIosHomeMode(panel) {
  if (!panel || panel.classList?.contains('fx-classic')) return false;
  if (panel.dataset?.homeMode === 'ios') return true;
  if (panel.dataset?.homeMode === 'classic') return false;
  const desktop = Boolean(panel.classList?.contains('fx-desktop'));
  return (desktop ? panel.dataset?.desktopHome : panel.dataset?.phoneHome) === 'ios';
}

function readLayout() {
  try {
    const storage = safeLocalStorage();
    const raw = JSON.parse(storage?.getItem(STORAGE) || 'null');
    const normalized = iosLayout(raw);
    if (raw && typeof raw === 'object' && raw.v !== IOS_LAYOUT_SCHEMA) {
      try { storage?.setItem(STORAGE, JSON.stringify(normalized)); } catch { /* ignore */ }
    }
    return normalized;
  } catch {
    return iosLayout();
  }
}

export function resolveDevIosIconUrl(relKey, fullPath = `TerminalIcons/${relKey}`) {
  const devIcons = typeof __WUWA_DEV_IOS_ICONS__ !== 'undefined' ? __WUWA_DEV_IOS_ICONS__ : null;
  if (!devIcons || typeof devIcons !== 'object') return '';
  return devIcons[relKey] || devIcons[fullPath] || '';
}

function iconImage(img, id, theme, gender) {
  const file = id === 'me' ? `09_me_${gender}` : IOS_APPS[id][0];
  const relKey = `ios/${theme}/${file}.svg`;
  const path = `TerminalIcons/${relKey}`;
  if (img.dataset.path === path) return;
  if (!img.dataset.path) {
    img.hidden = true;
    img.addEventListener('error', () => { img.hidden = true; });
    img.addEventListener('load', () => { img.hidden = false; });
  }
  img.dataset.path = path;
  img.alt = '';
  img.draggable = false;
  const devUrl = resolveDevIosIconUrl(relKey, path);
  if (devUrl) img.src = devUrl;
  else if (img.ownerDocument.location?.protocol === 'file:') img.src = '../' + path;
  else loadReliableBgUrl(path).then(url => {
    if (img.dataset.path !== path) return;
    if (url) img.src = url;
    else img.hidden = true;
  }).catch(() => { if (img.dataset.path === path) img.hidden = true; });
}

function makeTile(doc, id, zone) {
  const tile = doc.createElement('div');
  tile.className = 'ios-tile';
  tile.dataset.id = id;
  const widget = Object.hasOwn(WIDGETS, id);
  const name = widget ? WIDGETS[id] : IOS_APPS[id][1];
  const btn = doc.createElement('button');
  btn.type = 'button';
  btn.setAttribute('aria-label', name);
  if (widget) btn.dataset.ios = 'add';
  else if (['feixun', 'settings', 'cg', 'me'].includes(id)) btn.dataset.appTab = id;
  else if (['api', 'book', 'plot'].includes(id)) btn.dataset.ios = id;
  else btn.dataset.homeApp = id;
  const art = doc.createElement('span');
  art.className = 'ios-art';
  art.dataset.letter = name.slice(0, 1);
  const badge = doc.createElement('i');
  badge.hidden = true;
  if (widget) {
    art.classList.add('ios-widget-symbol');
    art.textContent = id === 'world' ? '◷' : '♫';
  } else art.append(doc.createElement('img'), badge);
  const label = doc.createElement('span');
  label.className = 'ios-label';
  label.textContent = name;
  btn.append(art, label);
  tile.append(btn);
  if (zone !== 'shown') {
    const change = doc.createElement('button');
    change.type = 'button';
    change.className = 'ios-change';
    change.dataset.ios = zone === 'more' ? 'add' : 'remove';
    change.textContent = zone === 'more' ? '+' : '−';
    change.setAttribute('aria-label', (zone === 'more' ? '放回主屏' : '移入应用库') + name);
    tile.append(change);
  }
  return tile;
}

export function renderIosHome() { return home?.render() || false; }
export function refreshIosPlayer() { return home?.player() || false; }
export function toggleIosQuickControl(forceOpen) { return home?.toggleQuick?.(forceOpen) ?? toggleIosControlCenter(forceOpen); }
export function resetIosHomeLayout() {
  if (home?.resetLayout) return home.resetLayout();
  const { dim, dimOpacity } = readLayout();
  const next = { ...iosLayout(), dim, dimOpacity };
  try { safeLocalStorage()?.setItem(STORAGE, JSON.stringify(next)); } catch { /* ignore */ }
  return true;
}
export function getIosHomeDim() { return home?.getDim ? home.getDim() : readLayout().dim; }
export function getIosDimOpacity() { return home?.getOpacity ? home.getOpacity() : readLayout().dimOpacity; }
export function setIosHomeDim(on, opacity = getIosDimOpacity()) {
  const dimOpacity = normalizeDimOpacity(opacity);
  if (home?.setDim) return home.setDim(Boolean(on), dimOpacity);
  const next = { ...readLayout(), dim: Boolean(on), dimOpacity };
  try { safeLocalStorage()?.setItem(STORAGE, JSON.stringify(next)); } catch { /* ignore */ }
  return next.dim;
}

export function bindIosHome(store, panel, switchTab, openApp, editWorld, close, onAfterRender) {
  if (!panel?.ownerDocument) return;
  const doc = panel.ownerDocument;
  const win = getHostWin();
  const find = s => root?.querySelector(s) || null;
  const control = name => find(`[data-ios="${name}"]`);
  const dark = () => panel.dataset.theme === 'dark';
  const current = () => isIosHomeMode(panel);
  const active = () =>
    current() && Boolean(root?.closest('.fx-view.active')) &&
    !panel.classList.contains('fx-anim-down') && !panel.classList.contains('fx-suspended');

  let layout = readLayout(), root = null, observer = null, timer = null, cancel = null;
  let pages, gender = 'neutral', wasSuspended = false, rendered = false, pendingRender = false;

  function badges() {
    if (!root || !current()) return;
    const source = panel.querySelector('.fx-ios-badge-bridge, .fx-app-home');
    for (const dot of root.querySelectorAll('.ios-art i')) {
      const id = dot.closest('[data-id]')?.dataset.id;
      if (!id || !IOS_APPS[id]) continue;
      const raw = source && BADGE_SELECTORS[id] && source.querySelector(BADGE_SELECTORS[id]);
      const visible = Boolean(raw && !raw.hidden && raw.style.display !== 'none' &&
        (id === 'oracle' || Number(raw.textContent) > 0 || raw.textContent === '99+'));
      dot.hidden = !visible;
      dot.textContent = visible && (id === 'feixun' || id === 'bounty') ? raw.textContent : '';
      const hint = dot.textContent ? `${dot.textContent}条提醒` : '有新消息';
      dot.closest('button')?.setAttribute('aria-label', IOS_APPS[id][1] + (dot.hidden ? '' : '，' + hint));
    }
  }

  function icons() {
    if (!root) return;
    const theme = dark() ? 'dark' : 'light';
    for (const img of root.querySelectorAll('.ios-art img')) {
      const id = img.closest('[data-id]')?.dataset.id;
      if (id && IOS_APPS[id]) iconImage(img, id, theme, gender);
    }
    const preview = panel.querySelector('.fx-paper-icons');
    if (preview && current()) {
      const stamp = [theme, gender, ...layout.grid, '/', ...layout.dock].join(',');
      if (preview.dataset.ios !== stamp || preview.dataset.style !== 'ios') {
        preview.dataset.style = 'ios';
        preview.dataset.ios = stamp;
        preview.replaceChildren(...[layout.grid, layout.dock].map(ids => {
          const row = doc.createElement('div');
          for (const id of ids) { const img = doc.createElement('img'); iconImage(img, id, theme, gender); row.append(img); }
          return row;
        }));
      }
    }
  }

  function paint() {
    if (!root) return;
    const shown = [...layout.grid, ...layout.dock];
    pages?.paint(layout);
    root.classList.add('ios-no-label');
    paintWallpaperDim(root, layout.dim, layout.dimOpacity);
    panel.classList.toggle('fx-ios-has-api', shown.includes('api'));
    icons();
    badges();
  }

  function persistLayout(next, dimOnly = false) {
    layout = { ...next, v: IOS_LAYOUT_SCHEMA, labels: false };
    try { safeLocalStorage()?.setItem(STORAGE, JSON.stringify(layout)); }
    catch { showToast('当前浏览器无法保存桌面排列', { type: 'info' }); }
    if (dimOnly) paintWallpaperDim(root, layout.dim, layout.dimOpacity);
    else paint();
  }

  function edit(on) {
    if (!root) return;
    root.classList.toggle('ios-edit', on);
    find('.ios-pages')?.classList.toggle('is-edit-mode', on);
    if (control('done')) control('done').hidden = !on;
  }

  function page(n) {
    if (!pages) return;
    edit(false);
    pages.go(n === false ? 0 : n);
  }

  function player() {
    clearTimeout(timer);
    if (cc?.isOpen?.()) cc.syncRadio();
    if (!active()) return false;
    if (paintPlayer(root) && panel.style.display !== 'none') timer = setTimeout(player, 1000);
    return true;
  }

  function render() {
    if (!current()) return false;
    if (!root) {
      root = panel.querySelector('.fx-ios');
      if (!root) return false;
      if (find('.fx-ios-pager')) pages = createHomePages(root, store, makeTile, persistLayout);
      if (pages) cancel = bindIosGestures(store, root, {
        edit, page, inLibrary: pages.library, state: pages.state,
        begin: pages.begin, canTurn: pages.canTurn,
        preview: pages.preview, finish: pages.finish, turn: pages.go,
      });
      const badgeHost = panel.querySelector('.fx-ios-badge-bridge, .fx-app-home');
      if (badgeHost && win?.MutationObserver) {
        observer = new win.MutationObserver(badges);
        observer.observe(badgeHost, { childList: true, attributes: true, subtree: true, attributeFilter: ['style', 'hidden'] });
      }
      store.listen(root, 'click', click);
      const albumImg = find('.ios-album img');
      if (albumImg) store.listen(albumImg, 'error', e => { e.target.hidden = true; });
    }
    if (rendered && morphGuard.isMorphing()) {
      pendingRender = true;
      morphGuard.defer();
      return false;
    }
    pendingRender = false;
    gender = readWorld(root);
    paintAppWallpaper(find('.fx-app-wall'));
    paint();
    rendered = true;
    player();
    return true;
  }

  function click(e) {
    const item = e.target.closest('[data-ios]');
    const id = item?.closest('[data-id]')?.dataset.id || item?.closest('[data-widget]')?.dataset.widget;
    const action = item?.dataset.ios;
    if (root.classList.contains('ios-edit') && !['remove', 'done'].includes(action)) {
      e.stopPropagation();
      if (!e.target.closest('[data-id],[data-widget]')) edit(false);
      return;
    }
    if (!action) {
      const tileBtn = e.target.closest('button[data-app-tab], button[data-home-app]');
      if (tileBtn) captureTileOrigin(panel, tileBtn);
      return;
    }
    e.stopPropagation();
    if (action === 'main' || action === 'library') page(Number(item.dataset.page));
    if (action === 'edit') { page(false); edit(true); }
    if (action === 'done') edit(false);
    if (action === 'world') editWorld();
    if (action === 'api') { captureTileOrigin(panel, item); panel.querySelector('#fx-api-btn')?.click(); }
    if (action === 'add' || action === 'remove') {
      persistLayout(placeIosApp(layout, id, action === 'add' ? 'grid' : 'more'));
      if (action === 'add') showToast(`${(WIDGETS[id] || IOS_APPS[id][1])}已放回主屏`, { type: 'info' });
    }
    if (['book', 'plot'].includes(action)) {
      void hostAction(action, { panel, anchorEl: item, returnTab: 'home', close }).then(badges);
    }
    if (['prev', 'toggle', 'next'].includes(action)) {
      const audio = uiHooks.homePlayer?.();
      if (!audio?.track) { captureTileOrigin(panel, item); return openApp('radio'); }
      audio[action]();
      player();
    }
  }

  const cc = bindIosControlCenter(store, panel, {
    isIosActive: current,
    onEditHome: () => { page(false); edit(true); },
    onOpenRadio: () => openApp('radio'),
    onGoHome: () => switchTab('home', { isBack: true }),
    onSyncBadges: badges,
  });
  const toggleQuick = (forceOpen) => cc?.toggle(forceOpen) ?? false;
  const resetLayout = () => { persistLayout({ ...iosLayout(), dim: layout.dim, dimOpacity: layout.dimOpacity }); page(false); return true; };
  const getDim = () => Boolean(layout.dim);
  const getOpacity = () => layout.dimOpacity;
  const setDim = (dim, dimOpacity) => { persistLayout({ ...layout, dim, dimOpacity }, true); return dim; };
  const api = home = { render, player, toggleQuick, resetLayout, getDim, getOpacity, setDim };
  const morphGuard = bindMorphGuard(store, panel, () => {
    if (!root || !current()) { pendingRender = false; return; }
    if (pendingRender) {
      pendingRender = false;
      if (!active()) return;
      gender = readWorld(root);
      paintAppWallpaper(find('.fx-app-wall'));
      paint();
      player();
      onAfterRender?.();
      return;
    }
    paint();
  });
  const watch = win?.MutationObserver ? new win.MutationObserver(changes => {
    if (!root) return;
    const suspended = panel.classList.contains('fx-suspended');
    if (!active() || panel.style.display === 'none') { cancel?.(); clearTimeout(timer); edit(false); }
    else if (wasSuspended && !suspended) { badges(); player(); }
    wasSuspended = suspended;
    if (current() && changes.some(c => ['data-theme', 'data-phone-home', 'data-desktop-home', 'data-home-mode', 'data-pc-companion'].includes(c.attributeName))) {
      if (morphGuard.isMorphing()) morphGuard.defer();
      else paint();
    }
  }) : null;
  watch?.observe(panel, { attributes: true, attributeFilter: ['data-theme', 'class', 'data-phone-home', 'data-desktop-home', 'data-home-mode', 'data-pc-companion'] });
  store.listen(panel, 'toggle', e => { if (current() && root && e.target.id === 'fx-app-paper' && e.target.open) icons(); }, true);
  const handleIosEscape = e => {
    if (e.defaultPrevented || e.isComposing || e.key !== 'Escape') return;
    if (e.target?.closest?.('.popup, #dialogue_popup, .drawer-content.openDrawer')) return;
    if (!active() || panel.classList.contains('fx-suspended') || !canHandlePanelKeyboard(panel) || hasAnyOpenOverlay()) return;
    if (cc?.isOpen?.() || (!root.classList.contains('ios-edit') && !pages?.library())) return;
    e.preventDefault?.(); e.stopPropagation?.(); e.stopImmediatePropagation?.();
    page(false);
  };
  store.listen(doc, 'keydown', handleIosEscape, false);
  store.add(() => { rendered = false; pendingRender = false; clearTimeout(timer); watch?.disconnect(); observer?.disconnect(); if (home === api) home = null; });
}
