/**
 * @file ios-home.js
 * @description 手机默认的 iOS 主屏。复用终端导航、壁纸、未读提醒和退出球。
 */
import { loadReliableBgUrl } from '../../../../shared/utils/cdn-image.js';
import { safeLocalStorage, getHostWin } from '../../core/host-env.js';
import { uiHooks } from '../../core/state.js';
import { showToast } from '../kit/toast.js';
import { paintAppWallpaper } from './app-wallpaper.js';
import { IOS_APPS, iosLayout, placeIosApp, bindIosGestures } from './ios-layout.js';
import { readWorld, paintPlayer, autoLight, hostAction } from './ios-widgets.js';

const STORAGE = 'wuwa.fx.iosHome.v1';
let home;

function readLayout() {
  try { return iosLayout(JSON.parse(safeLocalStorage()?.getItem(STORAGE) || 'null')); }
  catch { return iosLayout(); }
}

function iconImage(img, id, theme, gender) {
  const file = id === 'me' ? '09_me_' + gender : IOS_APPS[id][0];
  const path = 'TerminalIcons/ios/' + theme + '/' + file + '.svg';
  if (img.dataset.path === path) return;
  if (!img.dataset.path) {
    img.hidden = true;
    img.addEventListener('error', () => { img.hidden = true; });
    img.addEventListener('load', () => { img.hidden = false; });
  }
  img.dataset.path = path;
  img.alt = '';
  img.draggable = false;
  if (img.ownerDocument.location?.protocol === 'file:') img.src = '../' + path;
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
  const name = IOS_APPS[id][1];
  const btn = doc.createElement('button');
  btn.type = 'button';
  btn.setAttribute('aria-label', name);
  if (['feixun', 'settings', 'cg', 'me'].includes(id)) btn.dataset.appTab = id;
  else if (['api', 'book', 'plot'].includes(id)) btn.dataset.ios = id;
  else btn.dataset.homeApp = id;
  const art = doc.createElement('span');
  art.className = 'ios-art';
  art.dataset.letter = name.slice(0, 1);
  const badge = doc.createElement('i');
  badge.hidden = true;
  art.append(doc.createElement('img'), badge);
  const label = doc.createElement('span');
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

export function bindIosHome(store, panel, switchTab, openApp, editWorld, close) {
  if (!panel.ownerDocument) return;
  const doc = panel.ownerDocument;
  const win = getHostWin();
  const trigger = panel.querySelector('.fx-ios-control');
  const find = s => root.querySelector(s);
  const control = name => find('[data-ios="' + name + '"]');
  const dark = () => panel.dataset.theme === 'dark';
  const current = () => panel.dataset.phoneHome === 'ios' && !panel.classList.contains('fx-desktop');
  const active = () => current() && root?.closest('.fx-view.active') && !panel.classList.contains('fx-anim-down');
  let layout = readLayout(), root, observer, timer, cancel, library = false, gender = 'neutral';
  let lastLayout;
  function badges() {
    if (!root || !current()) return;
    const source = panel.querySelector('.fx-app-home');
    const selectors = {
      feixun: '[data-app-tab="feixun"] .fx-app-badge', moments: '#fx-app-moments-badge',
      forum: '#fx-app-forum-badge', bounty: '#fx-app-bounty-badge', oracle: '#fx-app-oracle-dot',
    };
    const lit = autoLight();
    for (const dot of root.querySelectorAll('.ios-art i')) {
      const id = dot.closest('[data-id]').dataset.id;
      const raw = selectors[id] && source.querySelector(selectors[id]);
      const visible = raw && !raw.hidden && raw.style.display !== 'none' && (id === 'oracle' || +raw.textContent > 0 || raw.textContent === '99+');
      dot.hidden = id === 'book' ? !lit : !visible;
      dot.textContent = visible && (id === 'feixun' || id === 'bounty') ? raw.textContent : '';
      const btn = dot.closest('button');
      const hint = id === 'book' ? '自动控灯已开' : dot.textContent ? dot.textContent + '条提醒' : '有新消息';
      btn.setAttribute('aria-label', IOS_APPS[id][1] + (dot.hidden ? '' : '，' + hint));
    }
    if (lit != null) control('auto').setAttribute('aria-pressed', String(lit));
    else control('auto').removeAttribute('aria-pressed');
  }

  function icons() {
    const theme = dark() ? 'dark' : 'light';
    for (const img of root.querySelectorAll('.ios-art img')) {
      iconImage(img, img.closest('[data-id]').dataset.id, theme, gender);
    }
    const preview = panel.querySelector('.fx-paper-icons');
    if (preview && current()) {
      const stamp = [theme, gender, ...layout.grid, '/', ...layout.dock].join(',');
      if (preview.dataset.ios !== stamp || preview.dataset.style !== 'ios') {
        preview.dataset.style = 'ios';
        preview.dataset.ios = stamp;
        preview.replaceChildren(...[layout.grid, layout.dock].map(ids => {
          const row = doc.createElement('div');
          for (const id of ids) {
            const img = doc.createElement('img');
            iconImage(img, id, theme, gender);
            row.append(img);
          }
          return row;
        }));
      }
    }
  }

  function paint() {
    if (!root) return;
    const shown = [...layout.grid, ...layout.dock];
    const more = Object.keys(IOS_APPS).filter(k => !shown.includes(k));
    if (lastLayout !== layout) {
      for (const [zone, ids] of Object.entries({ grid: layout.grid, dock: layout.dock, more, shown })) {
        const list = find('[data-zone="' + zone + '"]');
        list.replaceChildren(...ids.map(id => makeTile(doc, id, zone)));
        if (zone === 'more') list.parentElement.hidden = !ids.length;
      }
      lastLayout = layout;
    }
    root.classList.toggle('ios-reverse', layout.reverse);
    root.classList.toggle('ios-no-label', !layout.labels);
    root.classList.toggle('ios-dim', layout.dim);
    panel.classList.toggle('fx-ios-has-api', shown.includes('api'));
    control('library').textContent = '应用库' + (more.length ? ' · ' + more.length : '');
    for (const [action, value] of Object.entries({ labels: layout.labels, dim: layout.dim, theme: dark() })) {
      control(action).setAttribute('aria-pressed', String(value));
    }
    icons();
    badges();
  }
  function save(next) {
    layout = next;
    try { safeLocalStorage().setItem(STORAGE, JSON.stringify(layout)); }
    catch { showToast('当前浏览器无法保存桌面排列', { type: 'info' }); }
    paint();
  }
  function edit(on) {
    root.classList.toggle('ios-edit', on);
    control('done').hidden = !on;
    control('main').hidden = control('library').hidden = on;
  }
  function page(second) {
    edit(false);
    library = second;
    find('.fx-ios-main').hidden = second;
    find('.ios-library').hidden = !second;
    find('.fx-ios-content').scrollTop = 0;
    control('main').setAttribute('aria-pressed', String(!second));
    control('library').setAttribute('aria-pressed', String(second));
  }
  function quick(on) {
    find('.ios-shade').hidden = !on;
    trigger.setAttribute('aria-expanded', String(on));
    if (on) { badges(); control('close').focus({ preventScroll: true }); }
  }
  function player() {
    clearTimeout(timer);
    if (!active()) return false;
    if (paintPlayer(root) && panel.style.display !== 'none') timer = setTimeout(player, 1000);
    return true;
  }
  function render() {
    if (!current()) return false;
    if (!root) {
      root = panel.querySelector('.fx-ios');
      if (!root) return false;
      page(false);
      cancel = bindIosGestures(store, root, {
        edit, page, inLibrary: () => library, swap: () => save({ ...layout, reverse: !layout.reverse }),
        move: (id, zone, pos) => save(placeIosApp(layout, id, zone, pos)),
      });
      observer = new win.MutationObserver(badges);
      observer.observe(panel.querySelector('.fx-app-home'), {
        childList: true, attributes: true, subtree: true, attributeFilter: ['style', 'hidden'],
      });
      store.listen(root, 'click', click);
      store.listen(find('.ios-album img'), 'error', e => { e.target.hidden = true; });
    }
    gender = readWorld(root);
    paintAppWallpaper(find('.fx-app-wall'));
    paint();
    player();
    return true;
  }
  function click(e) {
    const item = e.target.closest('[data-ios]');
    const id = item?.closest('[data-id]')?.dataset.id;
    const action = item?.dataset.ios;
    if (e.target.matches('.ios-shade')) return quick(false);
    if (root.classList.contains('ios-edit') && !['remove', 'done'].includes(action)) {
      e.stopPropagation();
      if (!e.target.closest('[data-id],[data-widget]')) edit(false);
      return;
    }
    if (!action) return;
    e.stopPropagation();
    if (!['labels', 'dim', 'theme'].includes(action)) quick(false);
    if (action === 'main' || action === 'library') page(action === 'library');
    if (action === 'edit') { page(false); edit(true); }
    if (action === 'done') edit(false);
    if (action === 'world') editWorld();
    if (action === 'api') panel.querySelector('#fx-api-btn')?.click();
    if (action === 'settings') { switchTab('settings'); panel.querySelector('#fx-me-open-general')?.click(); }
    if (action === 'add' || action === 'remove') {
      save(placeIosApp(layout, id, action === 'add' ? 'grid' : 'more'));
      if (action === 'add') showToast(IOS_APPS[id][1] + '已放回主屏', { type: 'info' });
    }
    if (action === 'reset') { save(iosLayout()); page(false); }
    if (action === 'labels' || action === 'dim') save({ ...layout, [action]: !layout[action] });
    if (action === 'theme') panel.querySelector('#fx-theme-switch')?.click();
    if (['book', 'plot', 'update', 'auto'].includes(action)) void hostAction(action, close).then(badges);
    if (['prev', 'toggle', 'next'].includes(action)) {
      const audio = uiHooks.homePlayer?.();
      if (!audio?.track) return openApp('radio');
      audio[action]();
      player();
    }
  }
  const api = home = { render, player };
  const watch = new win.MutationObserver(changes => {
    if (!root) return;
    if (!active() || panel.style.display === 'none') {
      cancel?.(); clearTimeout(timer); edit(false); quick(false);
    }
    if (current() && changes.some(c => c.attributeName === 'data-theme' || c.attributeName === 'data-phone-home')) paint();
  });
  watch.observe(panel, { attributes: true, attributeFilter: ['data-theme', 'class', 'data-phone-home'] });
  store.listen(panel, 'toggle', e => {
    if (current() && root && e.target.id === 'fx-app-paper' && e.target.open) icons();
  }, true);
  store.listen(trigger, 'click', () => { if (active()) quick(find('.ios-shade').hidden); });
  store.listen(panel.querySelector('#fx-ios-profile'), 'click', () => switchTab('me'));
  store.listen(panel, 'keydown', e => {
    if (e.key === 'Escape' && active()) {
      if (find('.ios-shade').hidden && !root.classList.contains('ios-edit') && !library) return;
      e.stopPropagation();
      if (!find('.ios-shade').hidden) { quick(false); trigger.focus(); }
      else page(false);
    }
  }, true);
  store.add(() => {
    clearTimeout(timer);
    watch.disconnect();
    observer?.disconnect();
    if (home === api) home = null;
  });
}
