import test from 'node:test';
import assert from 'node:assert/strict';
import { iosLayout, placeIosApp } from '../packages/terminal/ui/shell/ios-layout.js';
import { moveHome, packHome, spanOf } from '../packages/terminal/ui/shell/ios-grid.js';
import { createHomePages } from '../packages/terminal/ui/shell/ios-pages.js';
import { cancelPanelMorph } from '../packages/terminal/ui/shell/pc-window-morph.js';
import { DisposableStore } from '../shared/utils/dom.js';

function check(layout, rows) {
  const { cells, count } = packHome(layout, rows);
  const taken = new Set();
  assert.equal(Object.keys(cells).length, layout.grid.length + layout.widgets.length);
  for (const [id, cell] of Object.entries(cells)) {
    const size = spanOf(id);
    assert.ok(cell % 4 + size <= 4);
    assert.ok(Math.floor(cell / 4) % rows + size <= rows);
    assert.ok(cell < count * rows * 4);
    for (let i = 0; i < size; i++) for (let j = 0; j < size; j++) {
      const n = cell + i * 4 + j;
      assert.ok(!taken.has(n), id + ' 重叠');
      taken.add(n);
    }
  }
  return count;
}

test('旧桌面保留小组件顺序，移除及找回后不会重复，底栏不接收小组件', () => {
  const layout = iosLayout({ grid: ['book'], dock: [], reverse: true });
  assert.deepEqual(layout.widgets, ['player', 'world']);
  const removed = placeIosApp(placeIosApp(layout, 'player', 'more'), 'world', 'more');
  assert.deepEqual(iosLayout(JSON.parse(JSON.stringify(removed))).widgets, []);
  const restored = placeIosApp(placeIosApp(removed, 'world', 'grid'), 'world', 'grid');
  assert.deepEqual(restored.widgets, ['world']);
  assert.equal(moveHome(restored, 3, 'world', 'dock', 0), restored);
});

test('短窗口拆页，恢复高度后自动合页且不改存档', () => {
  const layout = iosLayout();
  const before = JSON.stringify(layout);
  assert.deepEqual([6, 3, 2, 4].map(rows => check(layout, rows)), [1, 2, 2, 1]);
  assert.equal(JSON.stringify(layout), before);
});

test('图标可放空位、对调、跨页，与小组件共用格位', () => {
  let layout = moveHome(iosLayout(), 6, 'book', 'grid', 23);
  assert.equal(layout.cells.book, 23);
  layout = moveHome(layout, 6, 'world', 'grid', 9);
  assert.equal(layout.cells.world, 9);
  layout = moveHome(layout, 6, 'player', 'grid', 9);
  assert.equal(layout.cells.player, 9);
  assert.equal(layout.cells.world, 2);
  layout = moveHome(layout, 3, 'book', 'grid', 7);
  assert.equal(layout.cells.book, 7);
  assert.deepEqual(iosLayout(JSON.parse(JSON.stringify(layout))), layout);
  for (const rows of [2, 3, 4, 6]) check(layout, rows);
});

test('全量应用、底栏换位和短窗口反复拖动不丢项、不重叠', () => {
  let layout = iosLayout();
  for (const id of ['radio', 'api']) layout = placeIosApp(layout, id, 'grid');
  for (let i = 0; i < 60; i++) {
    const rows = 2 + i % 4;
    const id = [...layout.grid, ...layout.widgets, ...layout.dock][i % 15];
    const size = spanOf(id);
    const target = (i % check(layout, rows) * rows + i % (rows + 1 - size)) * 4 + i % (5 - size);
    layout = i % 5 ? moveHome(layout, rows, id, 'grid', target) : moveHome(layout, rows, id, 'dock', i % 4);
    assert.equal(new Set([...layout.grid, ...layout.dock]).size, 13);
    assert.ok(layout.dock.length <= 4);
    check(layout, rows);
  }
});

test('createHomePages: ResizeObserver 在 morph 期间跳过 reflow，并在 fx:panel-morph-end 时一次性收敛', (t) => {
  const makeClassList = (initial = []) => {
    const set = new Set(initial);
    return {
      add: (...c) => c.forEach(x => x && set.add(x)),
      remove: (...c) => c.forEach(x => set.delete(x)),
      contains: c => set.has(c),
      toggle: (c, f) => (f === undefined ? (set.has(c) ? (set.delete(c), false) : (set.add(c), true)) : (f ? set.add(c) : set.delete(c), Boolean(f))),
    };
  };
  const makeEl = (tag = 'div', cls = []) => {
    const el = {
      tagName: tag.toUpperCase(),
      classList: makeClassList(cls),
      dataset: {},
      style: { setProperty(k, v) { this[k] = String(v); }, removeProperty(k) { delete this[k]; } },
      children: [],
      parentElement: null,
      attrs: new Map(),
      hidden: false,
      inert: false,
      offsetTop: 0,
      offsetHeight: 20,
      clientHeight: 600,
      clientWidth: 360,
      textContent: '',
      get childElementCount() { return this.children.length; },
      get firstElementChild() { return this.children[0] || null; },
      setAttribute(k, v) { this.attrs.set(k, String(v)); },
      getAttribute(k) { return this.attrs.get(k) ?? null; },
      remove() {
        if (!this.parentElement) return;
        const i = this.parentElement.children.indexOf(this);
        if (i >= 0) this.parentElement.children.splice(i, 1);
        this.parentElement = null;
      },
      append(...nodes) {
        for (const n of nodes) {
          if (!n) continue;
          n.remove?.();
          n.parentElement = this;
          this.children.push(n);
        }
      },
      insertBefore(node, ref) {
        node.remove?.();
        node.parentElement = this;
        const idx = ref ? this.children.indexOf(ref) : -1;
        if (idx >= 0) this.children.splice(idx, 0, node);
        else this.children.push(node);
      },
      replaceChildren(...nodes) {
        for (const c of [...this.children]) c.parentElement = null;
        this.children.length = 0;
        this.append(...nodes);
      },
      cloneNode(deep = false) {
        const copy = makeEl(tag, []);
        copy.dataset = { ...this.dataset };
        copy.offsetTop = this.offsetTop;
        copy.offsetHeight = this.offsetHeight;
        copy.clientHeight = this.clientHeight;
        copy.clientWidth = this.clientWidth;
        copy.textContent = this.textContent;
        // copy classes via known list
        for (const k of ['fx-ios-main', 'ios-library', 'ios-grid', 'ios-lib-card', 'ios-lib-count', 'ios-lib-title', 'ios-tile', 'ios-label', 'ios-page-dot']) {
          if (this.classList.contains(k)) copy.classList.add(k);
        }
        if (deep) copy.append(...this.children.map(c => c.cloneNode(true)));
        return copy;
      },
      closest(sel) {
        const key = sel.startsWith('.') ? sel.slice(1) : sel.startsWith('#') ? sel.slice(1) : sel;
        let cur = this;
        while (cur) {
          if (sel.startsWith('.') && cur.classList.contains(key)) return cur;
          if (sel.startsWith('#') && cur.id === key) return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
      querySelectorAll(sel) {
        const parts = sel.split(',').map(s => s.trim());
        const out = [];
        const matchPart = (node, p) => {
          const tokens = p.split(/\s+/);
          const last = tokens[tokens.length - 1];
          const clsName = last.startsWith('.') ? last.slice(1) : '';
          if (clsName && !node.classList.contains(clsName)) return false;
          if (tokens.length === 1) return true;
          const anc = tokens[0].startsWith('.') ? tokens[0].slice(1) : '';
          let pNode = node.parentElement;
          while (pNode) {
            if (pNode.classList.contains(anc)) return true;
            pNode = pNode.parentElement;
          }
          return false;
        };
        const walk = (n) => {
          for (const ch of n.children) {
            if (parts.some(p => matchPart(ch, p))) out.push(ch);
            walk(ch);
          }
        };
        walk(this);
        return out;
      },
    };
    return el;
  };

  const listeners = new Map();
  const panel = makeEl('div', ['fx-desktop']);
  panel.id = 'fx-main-panel';
  panel.addEventListener = (type, fn) => {
    if (!listeners.has(type)) listeners.set(type, new Set());
    listeners.get(type).add(fn);
  };
  panel.removeEventListener = (type, fn) => listeners.get(type)?.delete(fn);
  panel.dispatchEvent = (ev) => { for (const fn of [...(listeners.get(ev.type) || [])]) fn(ev); return true; };

  let roCallback = null;
  let rafSeq = 0;
  const rafQueue = new Map();
  let reflowReads = 0;
  const win = {
    ResizeObserver: class MockRO { constructor(cb) { roCallback = cb; } observe() {} disconnect() {} },
    requestAnimationFrame: (cb) => { const id = ++rafSeq; rafQueue.set(id, cb); return id; },
    cancelAnimationFrame: (id) => { rafQueue.delete(id); },
    getComputedStyle: () => { reflowReads += 1; return { rowGap: '12px', gridTemplateColumns: '60px', paddingTop: '16px' }; },
  };
  const doc = { defaultView: win, createElement: (tag) => makeEl(tag) };

  const root = makeEl('div', ['fx-ios']);
  root.ownerDocument = doc;
  panel.append(root);
  const pager = makeEl('div', ['fx-ios-pager']); pager.clientHeight = 620; pager.clientWidth = 360;
  const track = makeEl('div', ['fx-ios-track']);
  const main = makeEl('section', ['fx-ios-main']);
  const mainInner = makeEl('div');
  mainInner.append(makeEl('div', ['ios-grid']));
  main.append(mainInner);
  const lib = makeEl('section', ['ios-library']);
  const libInner = makeEl('div');
  const title = makeEl('div', ['ios-lib-title']);
  const makeCard = () => {
    const card = makeEl('div', ['ios-lib-card']);
    card.append(makeEl('span', ['ios-lib-count']), makeEl('div', ['ios-grid']));
    return card;
  };
  libInner.append(title, makeCard(), makeCard());
  lib.append(libInner);
  track.append(main, lib);
  pager.append(track);
  const dock = makeEl('div', ['ios-dock']);
  const dots = makeEl('div', ['ios-pages']); dots.offsetTop = 540;
  const dot = makeEl('button', ['ios-page-dot']);
  const done = makeEl('button', ['ios-done-pill']);
  dots.append(dot, done);
  const stash = makeEl('div', ['fx-ios-widgets']);
  for (const w of ['world', 'player']) { const el = makeEl('div'); el.dataset.widget = w; stash.append(el); }
  root.append(pager, dock, dots, stash);

  const makeTile = (d, id) => {
    const tile = makeEl('div', ['ios-tile']);
    tile.dataset.id = id;
    const lbl = makeEl('span', ['ios-label']); lbl.offsetHeight = 16;
    tile.append(lbl);
    return tile;
  };

  const store = new DisposableStore();
  t.after(() => store.dispose());
  const pages = createHomePages(root, store, makeTile, () => {});
  pages.paint(iosLayout());
  const baselineReads = reflowReads;
  assert.ok(baselineReads > 0, 'initial paint must trigger reflow');

  // 1. RO callbacks during .fx-panel-morphing are skipped and deferred
  panel.classList.add('fx-panel-morphing');
  pager.clientHeight = 700;
  roCallback();
  roCallback();
  assert.equal(rafQueue.size, 0, 'must not schedule rAF while .fx-panel-morphing is active');
  assert.equal(reflowReads, baselineReads, 'must skip reflow during .fx-panel-morphing');

  // 2. RO callbacks during data-fx-morphing="1" are also skipped
  panel.classList.remove('fx-panel-morphing');
  panel.dataset.fxMorphing = '1';
  pager.clientHeight = 720;
  roCallback();
  assert.equal(reflowReads, baselineReads, 'must skip reflow during data-fx-morphing="1"');

  // 3. Single settle runs on fx:panel-morph-end
  delete panel.dataset.fxMorphing;
  panel.dispatchEvent({ type: 'fx:panel-morph-end' });
  const afterMorphEndReads = reflowReads;
  assert.ok(afterMorphEndReads > baselineReads, 'pending reflow must execute once on fx:panel-morph-end');

  // Second fx:panel-morph-end with no pending RO is a no-op
  panel.dispatchEvent({ type: 'fx:panel-morph-end' });
  assert.equal(reflowReads, afterMorphEndReads, 'no-op when no reflow is pending');

  // 3b. External cancelPanelMorph mid-flight settles deferred reflow via fx:panel-morph-end
  panel.classList.add('fx-panel-morphing');
  pager.clientHeight = 740;
  roCallback();
  assert.equal(reflowReads, afterMorphEndReads, 'reflow deferred while morphing');
  cancelPanelMorph(panel);
  const afterCancelReads = reflowReads;
  assert.ok(afterCancelReads > afterMorphEndReads, 'external cancelPanelMorph must settle deferred reflow');

  // 4. Non-morph RO callbacks batch into a single rAF
  pager.clientHeight = 760;
  roCallback();
  roCallback();
  assert.equal(rafQueue.size, 1, 'multiple non-morph RO calls must coalesce into one rAF');
  assert.equal(reflowReads, afterCancelReads, 'non-morph RO must wait for rAF');
  for (const [id, cb] of [...rafQueue]) { rafQueue.delete(id); cb(); }
  assert.ok(reflowReads > afterCancelReads, 'flushing rAF executes batched reflow');

  // 5. Store teardown cancels pending rAF and detaches fx:panel-morph-end listener
  pager.clientHeight = 800;
  roCallback();
  assert.equal(rafQueue.size, 1);
  store.dispose();
  assert.equal(rafQueue.size, 0, 'dispose must cancel pending rAF');
  assert.equal(listeners.get('fx:panel-morph-end')?.size || 0, 0, 'dispose must detach morph-end listener');
});
