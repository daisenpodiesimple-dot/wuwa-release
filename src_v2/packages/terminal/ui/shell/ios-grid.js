/** 四列桌面。只在用户拖动后记录格位，窗口缩放不改存档。 */
import { WIDGETS, placeIosApp } from './ios-layout.js';
import {
  freezeOriginSnapshot,
  computeSwapLayout,
  computeDockSwapLayout,
  compactCommittedLayout,
} from './ios-home-swap.js';

export const spanOf = id => Object.hasOwn(WIDGETS, id) ? 2 : 1;

function footprint(id, cell) {
  return spanOf(id) === 2 ? [cell, cell + 1, cell + 4, cell + 5] : [cell];
}

export function packHome(layout, rows, priority) {
  rows = Math.max(2, Math.floor(rows) || 2);
  const size = rows * 4;
  const taken = new Set(), cells = {};
  const ids = [...layout.widgets, ...layout.grid];
  const fits = (id, cell) => Number.isInteger(cell) && cell >= 0 &&
    cell % 4 + spanOf(id) <= 4 && Math.floor(cell % size / 4) + spanOf(id) <= rows &&
    footprint(id, cell).every(n => !taken.has(n));
  function put(id, cell) {
    cells[id] = cell;
    for (const n of footprint(id, cell)) taken.add(n);
  }
  if (ids.includes(priority) && fits(priority, layout.cells[priority])) put(priority, layout.cells[priority]);
  for (const id of ids) {
    if (!(id in cells) && fits(id, layout.cells[id])) put(id, layout.cells[id]);
  }
  for (const id of ids) {
    if (id in cells) continue;
    let cell = 0;
    while (!fits(id, cell)) cell++;
    put(id, cell);
  }
  // 高度变化可能在两个有内容的页面间留下整页空白。
  const pages = [...new Set(Object.values(cells).map(n => Math.floor(n / size)))].sort((a, b) => a - b);
  for (const id of ids) cells[id] = pages.indexOf(Math.floor(cells[id] / size)) * size + cells[id] % size;
  return { cells, count: Math.max(1, pages.length) };
}

export function moveHome(layout, rows, id, zone, target) {
  rows = Math.max(2, Math.floor(rows) || 2);
  const origin = freezeOriginSnapshot(layout, rows);
  if (zone === 'dock') {
    const res = computeDockSwapLayout(origin, id, target);
    return res.valid && res.changed ? compactCommittedLayout(res.layout, rows) : layout;
  }
  if (!Number.isInteger(target) || target < 0 || target >= 120) return layout;
  const size = rows * 4;
  const page = Math.floor(target / size);
  const rem = target % size;
  const res = computeSwapLayout(origin, id, page, Math.floor(rem / 4), rem % 4);
  if (res.valid) return res.changed ? compactCommittedLayout(res.layout, rows) : layout;
  // 兼容旧单步调用：短窗口强行跨页落入小组件且源页无可用 2×2 空槽时回退重排。
  if (res.reason === 'no-valid-widget-slot') {
    const cells = { ...origin.cells };
    const next = cells[id] == null ? placeIosApp(layout, id, 'grid') : { ...layout };
    cells[id] = target;
    next.cells = packHome({ ...next, cells }, rows, id).cells;
    next.grid = [...next.grid].sort((a, b) => next.cells[a] - next.cells[b]);
    return next;
  }
  return layout;
}
