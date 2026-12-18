/**
 * @file ios-home-swap.js
 * @description 零 DOM 依赖的 iOS 主屏快照重排引擎（原位快照、1×1 局部顺移/绕过 2×2 小组件、2×2 局部互换、Dock 顺移、2D 迟滞、局部 diff 与空页压缩）。
 */
import { IOS_APPS, IOS_LAYOUT_SCHEMA, WIDGETS } from './ios-layout.js';

export const COLS = 4;
const MAX_CELL = 120, DOCK_MAX = 4;
const spanOf = id => (Object.hasOwn(WIDGETS, id) ? 2 : 1);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const posToCell = (page, row, col, rows) => (page * rows + row) * COLS + col;
const cellToPos = (cell, rows) => ({ page: Math.floor(cell / (rows * COLS)), row: Math.floor((cell % (rows * COLS)) / COLS), col: cell % COLS });
const footprint = (span, page, row, col, rows) => {
  const b = posToCell(page, row, col, rows);
  return span === 2 ? [b, b + 1, b + COLS, b + COLS + 1] : [b];
};
const footprintAt = (id, cell, rows) => {
  const p = cellToPos(cell, rows);
  return footprint(spanOf(id), p.page, p.row, p.col, rows);
};

function packSnapshot(layout, rows) {
  const size = rows * COLS, taken = new Set(), cells = {};
  const ids = [...layout.widgets, ...layout.grid];
  const fits = (id, cell) => Number.isInteger(cell) && cell >= 0 &&
    cell % COLS + spanOf(id) <= COLS && Math.floor((cell % size) / COLS) + spanOf(id) <= rows &&
    footprintAt(id, cell, rows).every(n => !taken.has(n));
  const put = (id, cell) => {
    cells[id] = cell;
    for (const n of footprintAt(id, cell, rows)) taken.add(n);
  };
  for (const id of ids) if (!(id in cells) && fits(id, layout.cells?.[id])) put(id, layout.cells[id]);
  for (const id of ids) {
    if (id in cells) continue;
    let cell = 0;
    while (!fits(id, cell)) cell++;
    put(id, cell);
  }
  const pages = [...new Set(Object.values(cells).map(n => Math.floor(n / size)))].sort((a, b) => a - b);
  for (const id of ids) cells[id] = pages.indexOf(Math.floor(cells[id] / size)) * size + (cells[id] % size);
  return { cells, pageCount: Math.max(1, pages.length) };
}

export function freezeOriginSnapshot(layout, rows) {
  const r = Math.max(2, Math.floor(rows) || 2);
  const { cells, pageCount } = packSnapshot(layout, r);
  const owner = Object.create(null);
  for (const [id, cell] of Object.entries(cells)) {
    for (const n of footprintAt(id, cell, r)) owner[n] = id;
  }
  const widgets = Object.freeze([...layout.widgets]), dock = Object.freeze([...layout.dock]);
  const grid = Object.freeze([...layout.grid].sort((a, b) => cells[a] - cells[b]));
  const frozenCells = Object.freeze({ ...cells });
  const frozenLayout = Object.freeze({ ...layout, v: IOS_LAYOUT_SCHEMA, labels: false, widgets, grid, dock, cells: frozenCells });
  return Object.freeze({ rows: r, pageCount, widgets, grid, dock, cells: frozenCells, owner: Object.freeze(owner), layout: frozenLayout });
}

function locOf(state, id) {
  const dockIdx = state?.dock ? state.dock.indexOf(id) : -1;
  return dockIdx >= 0 ? `d:${dockIdx}` : (Number.isInteger(state?.cells?.[id]) ? `g:${state.cells[id]}` : '');
}

export function diffMovedIds(prevState, nextState, dragId) {
  const ids = new Set([
    ...Object.keys(prevState?.cells || {}), ...Object.keys(nextState?.cells || {}),
    ...(prevState?.dock || []), ...(nextState?.dock || []),
  ]);
  const moved = [];
  for (const id of ids) if ((dragId == null || id !== dragId) && locOf(prevState, id) !== locOf(nextState, id)) moved.push(id);
  return moved;
}

function makeSuccess(origin, nextCells, nextDock, nextGrid) {
  const sortedGrid = [...nextGrid].sort((a, b) => nextCells[a] - nextCells[b]);
  const changedIds = diffMovedIds(origin, { cells: nextCells, dock: nextDock });
  const isOrigin = changedIds.length === 0;
  const layout = isOrigin ? origin.layout : { ...origin.layout, v: IOS_LAYOUT_SCHEMA, labels: false, widgets: [...origin.widgets], grid: sortedGrid, dock: nextDock, cells: nextCells };
  return { valid: true, changed: !isOrigin, isOrigin, layout, cells: nextCells, dock: nextDock, changedIds };
}

function rankBetter(a, b) {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i];
  return false;
}

function swapAppIntoWidget(origin, dragId, oldCell, widgetId, targetCell, targetRow, targetCol) {
  const { rows, owner } = origin;
  const aOld = cellToPos(oldCell, rows);
  const wOld = cellToPos(origin.cells[widgetId], rows);
  const wOldFoot = footprint(2, wOld.page, wOld.row, wOld.col, rows);
  const wOldSet = new Set(wOldFoot);
  const targetDr = targetRow - wOld.row, targetDc = targetCol - wOld.col;

  let best = null;
  for (let dr = 0; dr <= 1; dr++) {
    for (let dc = 0; dc <= 1; dc++) {
      const cr = aOld.row - dr, cc = aOld.col - dc;
      if (cr < 0 || cr + 2 > rows || cc < 0 || cc + 2 > COLS) continue;
      const candCell = posToCell(aOld.page, cr, cc, rows);
      if (candCell < 0 || candCell >= MAX_CELL) continue;
      const wNewFoot = footprint(2, aOld.page, cr, cc, rows);
      if (wNewFoot.includes(targetCell)) continue;
      let blocked = false;
      const bystanders = [];
      for (const c of wNewFoot) {
        const occ = owner[c];
        if (!occ || occ === dragId || occ === widgetId) continue;
        if (spanOf(occ) === 2) { blocked = true; break; }
        if (!wOldSet.has(c)) bystanders.push({ id: occ, c });
      }
      if (blocked) continue;
      const wNewSet = new Set(wNewFoot);
      const freed = wOldFoot.filter(c => !wNewSet.has(c) && c !== targetCell);
      if (bystanders.length > freed.length) continue;
      const dist = (aOld.page === wOld.page ? 0 : 100) + Math.abs(cr - wOld.row) + Math.abs(cc - wOld.col);
      const rank = [bystanders.length, (dr === targetDr && dc === targetDc) ? 0 : 1, dist, cr, cc];
      if (!best || rankBetter(rank, best.rank)) best = { candCell, cr, cc, bystanders, freed, rank };
    }
  }
  if (!best) return { valid: false, reason: 'no-valid-widget-slot' };

  const nextCells = { ...origin.cells, [widgetId]: best.candCell, [dragId]: targetCell };
  const avail = new Set(best.freed), unmatched = [];
  for (const b of best.bystanders) {
    const bp = cellToPos(b.c, rows);
    const mirror = posToCell(wOld.page, wOld.row + (bp.row - best.cr), wOld.col + (bp.col - best.cc), rows);
    if (avail.has(mirror)) { nextCells[b.id] = mirror; avail.delete(mirror); }
    else unmatched.push(b);
  }
  const rest = [...avail];
  for (let i = 0; i < unmatched.length; i++) nextCells[unmatched[i].id] = rest[i];
  return makeSuccess(origin, nextCells, [...origin.dock], origin.grid);
}

function shiftChainOnPage(owner, dragId, targetCell, dir, pageStart, pageEnd) {
  const chain = [];
  let cur = targetCell;
  while (cur >= pageStart && cur <= pageEnd) {
    const occ = owner[cur];
    if (!occ || occ === dragId) return { chain, emptyCell: cur };
    if (spanOf(occ) === 1) chain.push({ id: occ, from: cur });
    cur += dir;
  }
  return { chain, emptyCell: -1 };
}

function applyShiftChain(nextCells, dragId, targetCell, chain, tailDest) {
  nextCells[dragId] = targetCell;
  for (let i = 0; i < chain.length; i++) {
    nextCells[chain[i].id] = i + 1 < chain.length ? chain[i + 1].from : tailDest;
  }
}

export function computeSwapLayout(origin, dragId, targetPage, targetRow, targetCol) {
  if (!origin || !dragId) return { valid: false, reason: 'invalid-args' };
  const { rows, owner } = origin, span = spanOf(dragId);
  const oldCell = origin.cells[dragId], oldDockIdx = origin.dock.indexOf(dragId);
  const fromDock = oldCell == null && oldDockIdx >= 0;
  if (oldCell == null && !fromDock) return { valid: false, reason: 'unknown-id' };
  if (!Number.isInteger(targetPage) || targetPage < 0 || !Number.isInteger(targetRow) || targetRow < 0 ||
      targetRow + span > rows || !Number.isInteger(targetCol) || targetCol < 0 || targetCol + span > COLS) {
    return { valid: false, reason: 'out-of-bounds' };
  }
  const targetCell = posToCell(targetPage, targetRow, targetCol, rows);
  if (targetCell < 0 || targetCell >= MAX_CELL) return { valid: false, reason: 'out-of-bounds' };
  if (!fromDock && targetCell === oldCell) return makeSuccess(origin, { ...origin.cells }, [...origin.dock], origin.grid);

  const targetFoot = footprint(span, targetPage, targetRow, targetCol, rows);
  const widgetHits = [], appHits = [], seen = new Set();
  for (const c of targetFoot) {
    const occ = owner[c];
    if (!occ || occ === dragId || seen.has(occ)) continue;
    seen.add(occ);
    (spanOf(occ) === 2 ? widgetHits : appHits).push(occ);
  }

  if (span === 1) {
    if (widgetHits.length === 1) {
      return fromDock ? { valid: false, reason: 'widget-cannot-enter-dock' }
        : swapAppIntoWidget(origin, dragId, oldCell, widgetHits[0], targetCell, targetRow, targetCol);
    }
    if (appHits.length === 1) {
      const size = rows * COLS, pageStart = targetPage * size, pageEnd = pageStart + size - 1;
      const nextCells = { ...origin.cells };
      if (!fromDock && Math.floor(oldCell / size) === targetPage) {
        const dir = targetCell < oldCell ? 1 : -1;
        const { chain, emptyCell } = shiftChainOnPage(owner, dragId, targetCell, dir, pageStart, pageEnd);
        applyShiftChain(nextCells, dragId, targetCell, chain, emptyCell);
        return makeSuccess(origin, nextCells, [...origin.dock], origin.grid);
      }
      const fwd = shiftChainOnPage(owner, dragId, targetCell, 1, pageStart, pageEnd);
      const bwd = fwd.emptyCell < 0 ? shiftChainOnPage(owner, dragId, targetCell, -1, pageStart, pageEnd) : null;
      const picked = fwd.emptyCell >= 0 ? fwd : (bwd?.emptyCell >= 0 ? bwd : null);
      if (picked) {
        applyShiftChain(nextCells, dragId, targetCell, picked.chain, picked.emptyCell);
        return makeSuccess(
          origin, nextCells,
          fromDock ? origin.dock.filter(k => k !== dragId) : [...origin.dock],
          fromDock ? [...origin.grid, dragId] : origin.grid,
        );
      }
      const displaced = fwd.chain[fwd.chain.length - 1].id;
      nextCells[dragId] = targetCell;
      for (let i = 0; i < fwd.chain.length - 1; i++) nextCells[fwd.chain[i].id] = fwd.chain[i + 1].from;
      if (fromDock) {
        delete nextCells[displaced];
        const nextDock = [...origin.dock];
        nextDock[oldDockIdx] = displaced;
        return makeSuccess(origin, nextCells, nextDock, origin.grid.filter(k => k !== displaced).concat(dragId));
      }
      nextCells[displaced] = oldCell;
      return makeSuccess(origin, nextCells, [...origin.dock], origin.grid);
    }
    return makeSuccess(
      origin, { ...origin.cells, [dragId]: targetCell },
      fromDock ? origin.dock.filter(k => k !== dragId) : [...origin.dock],
      fromDock ? [...origin.grid, dragId] : origin.grid,
    );
  }

  if (widgetHits.length > 1) return { valid: false, reason: 'multi-widget-collision' };
  if (widgetHits.length === 1) {
    const w2 = widgetHits[0], w2Cell = origin.cells[w2];
    const w2Foot = footprintAt(w2, w2Cell, rows);
    const overlap = targetFoot.filter(c => w2Foot.includes(c)).length;
    if (overlap === 4 || (overlap === 2 && appHits.length === 0)) {
      return makeSuccess(origin, { ...origin.cells, [dragId]: w2Cell, [w2]: oldCell }, [...origin.dock], origin.grid);
    }
    return { valid: false, reason: overlap === 1 ? 'widget-corner-graze' : 'widget-mixed-collision' };
  }

  const nextCells = { ...origin.cells, [dragId]: targetCell };
  if (appHits.length) {
    const oldPos = cellToPos(oldCell, rows);
    const dRow = targetRow - oldPos.row, dCol = targetCol - oldPos.col;
    const overlaps = targetPage === oldPos.page && Math.abs(dRow) <= 1 && Math.abs(dCol) <= 1;
    const sr = Math.sign(dRow), sc = Math.sign(dCol);
    for (const id of appHits) {
      const p = cellToPos(origin.cells[id], rows);
      const nr = overlaps ? ((p.row < oldPos.row || p.row > oldPos.row + 1) ? p.row - 2 * sr : p.row) : oldPos.row + (p.row - targetRow);
      const nc = overlaps ? ((p.col < oldPos.col || p.col > oldPos.col + 1) ? p.col - 2 * sc : p.col) : oldPos.col + (p.col - targetCol);
      nextCells[id] = posToCell(oldPos.page, nr, nc, rows);
    }
  }
  return makeSuccess(origin, nextCells, [...origin.dock], origin.grid);
}

export function computeDockSwapLayout(origin, dragId, targetIndex) {
  if (!origin || !dragId) return { valid: false, reason: 'invalid-args' };
  if (spanOf(dragId) === 2) return { valid: false, reason: 'widget-cannot-enter-dock' };
  if (!Object.hasOwn(IOS_APPS, dragId)) return { valid: false, reason: 'unknown-id' };
  const oldDockIdx = origin.dock.indexOf(dragId), oldCell = origin.cells[dragId];
  if (oldDockIdx < 0 && oldCell == null) return { valid: false, reason: 'unknown-id' };

  const rawIdx = Number.isFinite(targetIndex) ? Math.floor(targetIndex) : origin.dock.length;
  if (oldDockIdx >= 0) {
    const dest = clamp(rawIdx, 0, Math.max(0, origin.dock.length - 1));
    if (dest === oldDockIdx) return makeSuccess(origin, { ...origin.cells }, [...origin.dock], origin.grid);
    const nextDock = [...origin.dock];
    nextDock.splice(oldDockIdx, 1);
    nextDock.splice(dest, 0, dragId);
    return makeSuccess(origin, { ...origin.cells }, nextDock, origin.grid);
  }
  const nextCells = { ...origin.cells };
  delete nextCells[dragId];
  if (origin.dock.length < DOCK_MAX) {
    const slot = clamp(rawIdx, 0, origin.dock.length);
    const nextDock = [...origin.dock];
    nextDock.splice(slot, 0, dragId);
    return makeSuccess(origin, nextCells, nextDock, origin.grid.filter(k => k !== dragId));
  }
  const slot = clamp(rawIdx, 0, origin.dock.length - 1), displaced = origin.dock[slot];
  nextCells[displaced] = oldCell;
  const nextDock = [...origin.dock];
  nextDock[slot] = dragId;
  return makeSuccess(origin, nextCells, nextDock, origin.grid.filter(k => k !== dragId).concat(displaced));
}

export function computeSwapAction(origin, dragId, target) {
  if (!target || typeof target !== 'object') return { valid: false, reason: 'invalid-target' };
  if (target.zone === 'dock') return computeDockSwapLayout(origin, dragId, target.index);
  if (target.zone === 'grid') {
    if (Number.isInteger(target.cell) && target.row == null) {
      const p = cellToPos(target.cell, origin.rows);
      return computeSwapLayout(origin, dragId, p.page, p.row, p.col);
    }
    return computeSwapLayout(origin, dragId, target.page, target.row, target.col);
  }
  return { valid: false, reason: 'invalid-target' };
}

function resolveAxis(prev, val, max, t) {
  const p = clamp(prev, 0, max);
  if (val > p + 0.5 + t) return clamp(Math.floor(val + 0.5 - t), 0, max);
  if (val < p - 0.5 - t) return clamp(Math.ceil(val - 0.5 + t), 0, max);
  return p;
}

export function resolveHysteresisCell(prevCell, floatRow, floatCol, maxRow, maxCol, threshold = 0.14) {
  const t = clamp(Number.isFinite(threshold) ? threshold : 0.14, 0, 0.45);
  const mr = Math.max(0, Math.floor(maxRow) || 0), mc = Math.max(0, Math.floor(maxCol) || 0);
  if (!prevCell || !Number.isInteger(prevCell.row) || !Number.isInteger(prevCell.col)) {
    return { row: clamp(Math.round(floatRow), 0, mr), col: clamp(Math.round(floatCol), 0, mc) };
  }
  return { row: resolveAxis(prevCell.row, floatRow, mr, t), col: resolveAxis(prevCell.col, floatCol, mc, t) };
}

export function canSpawnNextPage(origin, currentLayout, dragId, page, dir, rows) {
  if (!origin || dir !== 1 || !Number.isInteger(page) || page < 0) return false;
  const r = Math.max(2, Math.floor(rows || origin.rows) || 2), size = r * COLS, nextPage = page + 1;
  if (nextPage * size >= MAX_CELL || nextPage !== origin.pageCount) return false;
  return Object.entries(currentLayout?.cells || origin.cells)
    .some(([id, cell]) => id !== dragId && Number.isInteger(cell) && Math.floor(cell / size) === page);
}

export function compactCommittedLayout(layout, rows) {
  if (!layout?.cells) return layout;
  const r = Math.max(2, Math.floor(rows) || 2), size = r * COLS;
  const ids = [...(layout.widgets || []), ...(layout.grid || [])];
  const pages = [...new Set(ids.map(id => layout.cells[id]).filter(Number.isInteger).map(c => Math.floor(c / size)))].sort((a, b) => a - b);
  if (!pages.some((p, i) => p !== i)) return layout;
  const cells = {};
  for (const id of ids) if (Number.isInteger(layout.cells[id])) cells[id] = pages.indexOf(Math.floor(layout.cells[id] / size)) * size + (layout.cells[id] % size);
  return { ...layout, cells, grid: [...layout.grid].sort((a, b) => (cells[a] ?? 0) - (cells[b] ?? 0)) };
}
