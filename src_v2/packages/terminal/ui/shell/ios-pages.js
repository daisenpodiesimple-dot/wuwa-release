/** 桌面和应用库共用一条横向轨道。底栏固定，只在进入应用库时退场。 */
import { IOS_APPS, WIDGETS } from './ios-layout.js';
import { packHome, spanOf } from './ios-grid.js';
import { freezeOriginSnapshot, computeSwapAction, resolveHysteresisCell, diffMovedIds, canSpawnNextPage, compactCommittedLayout } from './ios-home-swap.js';
import { bindMorphGuard } from './pc-window-morph.js';

const SWAP_THROTTLE_MS = 80, DOCK_EDGE_HYST_PX = 8;

export function createHomePages(root, store, makeTile, save) {
  const doc = root.ownerDocument, win = doc.defaultView, find = sel => root.querySelector(sel);
  const track = find('.fx-ios-track'), pager = find('.fx-ios-pager'), dock = find('.ios-dock'), dots = find('.ios-pages');
  const main = find('.fx-ios-main'), lib = find('.ios-library'), stash = find('.fx-ios-widgets');
  const widgets = new Map([...stash.children].map(el => [el.dataset.widget, el]));
  const templates = [...lib.querySelectorAll('.ios-lib-card')].map(card => card.cloneNode(true));
  const title = lib.querySelector('.ios-lib-title'), dot = find('.ios-page-dot'), done = find('.ios-done-pill');
  const editPage = doc.createElement('span');
  editPage.className = 'ios-edit-page';
  editPage.hidden = true;
  editPage.setAttribute('aria-live', 'polite');
  const dropHint = doc.createElement('div');
  dropHint.className = 'ios-drop-target ios-snap-slot';
  dropHint.setAttribute('aria-hidden', 'true');
  stash.hidden = true;
  for (const [id, el] of widgets) {
    const remove = doc.createElement('button');
    remove.type = 'button'; remove.className = 'ios-change'; remove.dataset.ios = 'remove'; remove.textContent = '−';
    remove.setAttribute('aria-label', '移入应用库' + WIDGETS[id]);
    el.append(remove);
  }

  let index = 0, homes = 1, rows = 2, layout, draft, lastSize;
  let origin = null, previewState = null, lastTarget = null, lastSwapAt = 0, tempPageSpawned = false, dragId = null;
  let tiles = new Map(), groups = [];
  const library = () => index >= homes;
  const state = () => ({ index, homes, count: track.children.length });
  const dockKids = () => [...dock.children].filter(el => el !== dropHint);
  const gridAreaOf = (id, cell) => {
    const span = 'span ' + spanOf(id);
    return [1 + Math.floor(cell / 4) % rows, 1 + cell % 4, span, span].join(' / ');
  };

  function syncEditPage() {
    const show = homes >= 2 && !library();
    editPage.hidden = !show;
    if (show) editPage.textContent = `${Math.min(index + 1, homes)} / ${homes}`;
  }

  function updateDots() {
    const buttons = [...track.children].map((el, i) => {
      el.dataset.page = String(i);
      const button = dot.cloneNode(false);
      button.dataset.ios = i < homes ? 'main' : 'library';
      button.dataset.page = String(i);
      button.setAttribute('aria-label', i < homes ? '主屏第' + (i + 1) + '页' : '应用库第' + (i - homes + 1) + '页');
      return button;
    });
    dots.replaceChildren(...buttons, editPage, done);
    syncEditPage();
  }

  function ensureMainPages(count) {
    while (track.querySelectorAll('.fx-ios-main').length < count) {
      const page = main.cloneNode(false);
      const inner = main.firstElementChild.cloneNode(false);
      inner.append(main.querySelector('.ios-grid').cloneNode(false));
      page.append(inner);
      track.insertBefore(page, lib);
    }
    if (homes < count) { homes = count; updateDots(); }
  }

  function trimEmptyTempPage() {
    if (!tempPageSpawned || !origin || homes <= origin.pageCount) return;
    const size = rows * 4, lastPage = homes - 1;
    if (Object.values(previewState?.cells || {}).some(c => Math.floor(c / size) === lastPage)) return;
    for (const extra of [...track.querySelectorAll('.fx-ios-main')].slice(origin.pageCount)) extra.remove();
    homes = origin.pageCount; tempPageSpawned = false;
    updateDots();
  }

  function go(n) {
    if (origin) {
      if (n === homes && !tempPageSpawned && homes <= origin.pageCount) { ensureMainPages(homes + 1); tempPageSpawned = true; }
      n = Math.max(0, Math.min(n, homes - 1));
      if (tempPageSpawned && n < homes - 1) trimEmptyTempPage();
    }
    index = Math.max(0, Math.min(n, track.children.length - 1));
    root.classList.remove('is-swiping');
    track.style.removeProperty('transform');
    root.classList.toggle('is-library', library());
    root.style.setProperty('--ios-p', library() ? '1' : '0');
    root.style.setProperty('--ios-page', String(index));
    dock.inert = library();
    [...track.children].forEach((el, i) => {
      el.inert = i !== index;
      el.setAttribute('aria-hidden', String(el.inert));
      dots.children[i]?.setAttribute('aria-pressed', String(i === index));
    });
    syncEditPage();
  }

  function placeDockTiles(order) {
    const refHint = dropHint.parentElement === dock ? dropHint : null;
    for (let i = 0; i < order.length; i++) {
      const tile = tiles.get(order[i]);
      if (!tile) continue;
      if (tile.style.gridArea) tile.style.removeProperty('grid-area');
      if (tile.dataset) { tile.dataset.zone = 'dock'; delete tile.dataset.cell; delete tile.dataset.page; }
      const cur = dockKids()[i];
      if (cur !== tile) dock.insertBefore(tile, cur || refHint);
    }
  }

  function placeGridItem(el, id, cell, grids) {
    const page = Math.floor(cell / (rows * 4)), grid = grids[page], area = gridAreaOf(id, cell);
    if (el.style.gridArea !== area) el.style.gridArea = area;
    if (el.dataset) {
      el.dataset.zone = 'grid';
      if (el.dataset.cell !== String(cell)) el.dataset.cell = String(cell);
      if (el.dataset.page !== String(page)) el.dataset.page = String(page);
    }
    if (grid && el.parentElement !== grid) grid.append(el);
  }

  function renderGrid(data, preview = false) {
    const packed = packHome(data, rows);
    const count = preview ? Math.max(homes, packed.count) : packed.count;
    ensureMainPages(count);
    const grids = [...track.querySelectorAll('.fx-ios-main .ios-grid')];
    for (const [id, el] of widgets) if (!data.widgets.includes(id) && el.parentElement !== stash) stash.append(el);
    placeDockTiles(data.dock);
    for (const [id, cell] of Object.entries(packed.cells)) {
      const el = widgets.get(id) || tiles.get(id);
      if (el) placeGridItem(el, id, cell, grids);
    }
    for (const grid of grids.slice(count)) grid.closest('.fx-ios-main').remove();
    if (homes !== count) { homes = count; updateDots(); }
  }

  function renderLibrary() {
    for (const extra of [...track.querySelectorAll('.ios-library')].slice(1)) extra.remove();
    let inner = lib.firstElementChild;
    inner.replaceChildren(title);
    const limit = pager.clientHeight - 44;
    for (const [template, items] of groups) {
      let card, grid;
      function startCard() {
        card = template.cloneNode(true);
        grid = card.querySelector('.ios-grid');
        card.querySelector('.ios-lib-count').textContent = String(items.length);
        inner.append(card);
      }
      if (!items.length) continue;
      startCard();
      for (let i = 0; i < items.length; i += 4) {
        const row = items.slice(i, i + 4);
        grid.append(...row);
        if (card.offsetTop + card.offsetHeight <= limit || inner.querySelectorAll('.ios-tile').length === row.length) continue;
        for (const tile of row) tile.remove();
        if (!grid.childElementCount) card.remove();
        const page = lib.cloneNode(false);
        inner = inner.cloneNode(false);
        page.append(inner);
        track.append(page);
        inner.append(title.cloneNode(true));
        startCard();
        grid.append(...row);
      }
    }
  }

  function reflow(force = false) {
    if (!layout || !pager.clientHeight || !pager.clientWidth) { lastSize = null; return; }
    const grid = main.querySelector('.ios-grid'), style = win.getComputedStyle(grid);
    const gap = parseFloat(style.rowGap) || 0, icon = parseFloat(style.gridTemplateColumns) || 60;
    const sample = root.querySelector('.fx-ios-main .ios-tile, .ios-library .ios-tile');
    const label = sample?.querySelector('.ios-label')?.offsetHeight || 16, height = Math.ceil(icon + label + 6);
    const top = parseFloat(win.getComputedStyle(main.firstElementChild).paddingTop);
    const available = dots.offsetTop - top - 12 + (dots.classList.contains('is-edit-mode') ? 4 : 0);
    const key = [pager.clientHeight, pager.clientWidth, height, gap, top, available].join('/');
    if (!force && lastSize === key) return;
    lastSize = key;
    const libOffset = index - homes;
    rows = Math.max(2, Math.floor((available + gap) / (height + gap)));
    const rowHeight = Math.min(height, Math.floor((available - gap) / 2));
    root.style.setProperty('--ios-art-limit', Math.max(30, rowHeight - label - 6) + 'px');
    root.style.setProperty('--ios-row', Math.max(54, rowHeight) + 'px');
    renderGrid(draft || layout);
    renderLibrary();
    updateDots();
    go(libOffset >= 0 ? Math.min(homes + libOffset, track.children.length - 1) : Math.min(index, homes - 1));
  }

  function syncDropHint() {
    if (!origin || !previewState || !dragId) { dropHint.remove(); return; }
    if (dragId in previewState.cells) {
      const cell = previewState.cells[dragId];
      const grid = track.querySelectorAll('.fx-ios-main .ios-grid')[Math.floor(cell / (rows * 4))];
      if (!grid) { dropHint.remove(); return; }
      dropHint.className = spanOf(dragId) === 2 ? 'ios-drop-target ios-snap-slot is-widget' : 'ios-drop-target ios-snap-slot';
      for (const k of ['left', 'top', 'width', 'height']) dropHint.style.removeProperty(k);
      dropHint.style.gridArea = gridAreaOf(dragId, cell);
      if (dropHint.parentElement !== grid) grid.append(dropHint);
      return;
    }
    const tile = previewState.dock.includes(dragId) ? tiles.get(dragId) : null;
    if (!tile) { dropHint.remove(); return; }
    dropHint.className = 'ios-drop-target ios-snap-slot is-dock';
    dropHint.style.removeProperty('grid-area');
    if (Number.isFinite(tile.offsetWidth) && tile.offsetWidth > 0) {
      Object.assign(dropHint.style, { left: tile.offsetLeft + 'px', top: tile.offsetTop + 'px', width: tile.offsetWidth + 'px', height: tile.offsetHeight + 'px' });
    }
    if (dropHint.parentElement !== dock) dock.append(dropHint);
  }

  function syncGridInPlace(data) {
    const prevHomes = homes, libOffset = index - prevHomes;
    renderGrid(data);
    if (homes !== prevHomes) go(libOffset >= 0 ? Math.min(homes + libOffset, track.children.length - 1) : Math.min(index, homes - 1));
  }

  function paint(next) {
    if (layout !== next) {
      const prev = layout;
      layout = next;
      dropHint.remove();
      dragId = draft = origin = previewState = lastTarget = null;
      lastSwapAt = 0; tempPageSpawned = false;
      const shown = [...layout.grid, ...layout.dock];
      const sameWidgets = Boolean(prev && prev.widgets.length === layout.widgets.length && layout.widgets.every(id => prev.widgets.includes(id)));
      const canReuse = sameWidgets && tiles.size > 0 && tiles.size === shown.length && shown.every(id => tiles.has(id));
      if (canReuse && lastSize) return syncGridInPlace(layout);
      if (!canReuse) {
        const more = Object.keys(IOS_APPS).filter(id => !shown.includes(id));
        const missing = Object.keys(WIDGETS).filter(id => !layout.widgets.includes(id));
        for (const tile of tiles.values()) tile.remove();
        tiles = new Map(shown.map(id => [id, makeTile(doc, id, 'grid')]));
        const hidden = [...more, ...missing].map(id => makeTile(doc, id, 'more'));
        groups = [[templates[0], hidden], [templates[1], shown.map(id => makeTile(doc, id, 'shown'))]];
        // 首次布局前也挂载图标，隐藏窗口恢复时无需重新请求图片。
        lib.firstElementChild.replaceChildren(title, ...hidden, ...groups[1][1]);
        for (const [id, tile] of tiles) (layout.dock.includes(id) ? dock : main.querySelector('.ios-grid')).append(tile);
      }
      reflow(true);
    } else if (morphGuard.isMorphing()) {
      morphGuard.defer();
    } else reflow();
  }

  function begin(item) {
    if (!layout) return;
    origin = freezeOriginSnapshot(layout, rows);
    previewState = { layout: origin.layout, cells: { ...origin.cells }, dock: [...origin.dock] };
    draft = origin.layout;
    dragId = item?.dataset?.widget || item?.dataset?.id || null;
    lastTarget = null; lastSwapAt = 0; tempPageSpawned = false;
    syncDropHint();
  }

  function canTurn(dir, item) {
    if (dir < 0) return index > 0;
    if (dir > 0) {
      if (index + 1 < homes) return true;
      if (!origin) return false;
      const id = item?.dataset?.widget || item?.dataset?.id;
      return canSpawnNextPage(origin, previewState?.layout || layout, id, index, 1, rows);
    }
    return false;
  }

  function dockSlotIndex(x, item) {
    const kids = dockKids(), dockRect = dock.getBoundingClientRect();
    if (!kids.length) return 0;
    if (dock.offsetWidth > 0 && dockRect.width > 0 && kids.every(el => el.offsetWidth > 0)) {
      const localX = (x - dockRect.left) * dock.offsetWidth / dockRect.width;
      if (!kids.includes(item) && kids.length < 4) {
        for (let i = 0; i < kids.length; i++) if (localX < kids[i].offsetLeft + kids[i].offsetWidth / 2) return i;
        return kids.length;
      }
      for (let i = 0; i < kids.length - 1; i++) if (localX < (kids[i].offsetLeft + kids[i].offsetWidth + kids[i + 1].offsetLeft) / 2) return i;
      return kids.length - 1;
    }
    for (let i = 0; i < kids.length; i++) {
      const el = kids[i], prev = el === item ? el.style.translate : '';
      if (prev) el.style.translate = '';
      const right = el.getBoundingClientRect().right;
      if (prev) el.style.translate = prev;
      if (x < right) return i;
    }
    return Math.min(3, kids.length);
  }

  const sameTarget = (a, b) => Boolean(a && b && a.zone === b.zone && (
    a.zone === 'dock' ? a.index === b.index : (a.page === b.page && a.row === b.row && a.col === b.col)
  ));

  const zoneOf = (st, id) => (
    st.dock.includes(id) ? 'dock' : (Number.isInteger(st.cells[id]) ? Math.floor(st.cells[id] / (rows * 4)) : -1)
  );

  function patchPreviewDom(patchIds, res) {
    const size = rows * 4;
    let maxPage = homes - 1;
    for (const pid of patchIds) if (pid in res.cells) maxPage = Math.max(maxPage, Math.floor(res.cells[pid] / size));
    if (maxPage + 1 > homes) ensureMainPages(maxPage + 1);
    const grids = [...track.querySelectorAll('.fx-ios-main .ios-grid')];
    for (const pid of patchIds) {
      const el = (pid in res.cells) && (widgets.get(pid) || tiles.get(pid));
      if (el) placeGridItem(el, pid, res.cells[pid], grids);
    }
    if (res.dock.length !== previewState.dock.length || res.dock.some((k, i) => k !== previewState.dock[i])) placeDockTiles(res.dock);
  }

  function preview(item, pos, beforeCommit) {
    const id = item?.dataset?.widget || item?.dataset?.id;
    if (!layout || !id) return false;
    if (!origin) begin(item);
    dragId = id;
    const x = pos.centerX ?? (pos.clientX - (pos.grabX || 0)), y = pos.centerY ?? (pos.clientY - (pos.grabY || 0));
    const box = dock.getBoundingClientRect();
    const dockTop = box.top + (lastTarget?.zone === 'dock' ? -DOCK_EDGE_HYST_PX : DOCK_EDGE_HYST_PX);
    let target;
    if (y >= dockTop && y <= box.bottom && x >= box.left && x <= box.right) {
      target = { zone: 'dock', index: dockSlotIndex(x, item) };
    } else {
      const grid = track.children[index]?.querySelector('.ios-grid');
      if (!grid || library()) return false;
      const rect = grid.getBoundingClientRect();
      if (!rect.width) return false;
      const style = win.getComputedStyle(grid);
      const pitch = (parseFloat(style.gridAutoRows) || 0) + (parseFloat(style.rowGap) || 0);
      if (!pitch) return false;
      const dy = (y - rect.top) * grid.offsetWidth / rect.width;
      if (dy < 0 || dy >= rows * pitch) return false;
      const span = spanOf(id);
      const prevCell = (lastTarget?.zone === 'grid' && lastTarget.page === index) ? { row: lastTarget.row, col: lastTarget.col } : null;
      const { row, col } = resolveHysteresisCell(prevCell, dy / pitch - span / 2, (x - rect.left) * 4 / rect.width - span / 2, rows - span, 4 - span);
      target = { zone: 'grid', page: index, row, col };
    }
    if (sameTarget(lastTarget, target)) return false;
    const now = Date.now();
    if (!pos.force && lastSwapAt && now - lastSwapAt < SWAP_THROTTLE_MS) return false;
    const res = computeSwapAction(origin, id, target);
    if (!res.valid) return false;
    lastTarget = target;
    const patchIds = diffMovedIds(previewState, res);
    if (!patchIds.length) return false;
    const flipEls = [];
    for (const fid of diffMovedIds(previewState, res, id)) {
      const prevZ = zoneOf(previewState, fid), nextZ = zoneOf(res, fid);
      if ((prevZ === index || prevZ === 'dock') && (nextZ === index || nextZ === 'dock')) {
        const el = widgets.get(fid) || tiles.get(fid);
        if (el) flipEls.push(el);
      }
    }
    beforeCommit?.(flipEls);
    patchPreviewDom(patchIds, res);
    previewState = { layout: res.layout, cells: res.cells, dock: res.dock };
    draft = res.layout; lastSwapAt = now;
    if (tempPageSpawned && index < homes - 1) trimEmptyTempPage();
    syncDropHint();
    return true;
  }

  function finish(commit) {
    dropHint.remove();
    const hadSession = Boolean(origin || draft);
    const snapOrigin = origin, snapPreview = previewState, hadTemp = tempPageSpawned;
    dragId = origin = previewState = draft = lastTarget = null;
    lastSwapAt = 0; tempPageSpawned = false;
    if (!hadSession) return;
    const changed = Boolean(snapOrigin && snapPreview && diffMovedIds(snapOrigin, snapPreview).length > 0);
    if (commit && changed) { save(compactCommittedLayout(snapPreview.layout, rows)); return; }
    if (!commit || hadTemp) syncGridInPlace(layout);
  }

  const panel = root.closest?.('#fx-main-panel') || null;
  let reflowRaf = 0;
  const cancelReflowRaf = () => {
    if (!reflowRaf) return;
    (win.cancelAnimationFrame || globalThis.cancelAnimationFrame || clearTimeout)(reflowRaf);
    reflowRaf = 0;
  };
  const morphGuard = bindMorphGuard(store, panel, () => { cancelReflowRaf(); reflow(); });
  const scheduleReflow = () => {
    if (morphGuard.isMorphing()) { morphGuard.defer(); return; }
    if (reflowRaf) return;
    const raf = win.requestAnimationFrame || globalThis.requestAnimationFrame;
    if (typeof raf === 'function') {
      reflowRaf = raf(() => { reflowRaf = 0; if (morphGuard.isMorphing()) morphGuard.defer(); else reflow(); });
    } else reflow();
  };
  const observer = win.ResizeObserver && new win.ResizeObserver(scheduleReflow);
  for (const el of [pager, dock, title]) observer?.observe(el);
  store.add(() => { dropHint.remove(); cancelReflowRaf(); observer?.disconnect(); });
  return { paint, go, state, library, begin, canTurn, preview, finish };
}
