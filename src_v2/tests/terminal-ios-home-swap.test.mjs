import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import { iosLayout, WIDGETS } from '../packages/terminal/ui/shell/ios-layout.js';
import { bindIosGestures } from '../packages/terminal/ui/shell/ios-gestures.js';
import {
  COLS,
  freezeOriginSnapshot,
  computeSwapLayout,
  computeDockSwapLayout,
  computeSwapAction,
  resolveHysteresisCell,
  diffMovedIds,
  canSpawnNextPage,
  compactCommittedLayout,
} from '../packages/terminal/ui/shell/ios-home-swap.js';

const cellOf = (page, row, col, rows = 5) => (page * rows + row) * COLS + col;
const spanOf = id => (Object.hasOwn(WIDGETS, id) ? 2 : 1);
const makeLayout = ({ widgets = ['world', 'player'], grid = [], dock = ['feixun', 'cg', 'me', 'settings'], cells = {} } = {}) =>
  iosLayout({ v: 3, widgets, grid, dock, cells });

function assertInvariants(origin, res, rows, { maxPages = origin.pageCount } = {}) {
  assert.equal(res.valid, true, `expected valid result, got ${res.reason}`);
  const { layout, cells, dock } = res;
  assert.ok(dock.length <= 4, `dock overflow: ${dock.length}`);
  for (const id of dock) assert.equal(spanOf(id), 1, `widget ${id} must not enter dock`);
  const originAll = new Set([...origin.widgets, ...origin.grid, ...origin.dock]);
  const nextAll = [...layout.widgets, ...layout.grid, ...dock];
  assert.equal(nextAll.length, originAll.size, 'item count must be preserved');
  assert.deepEqual(new Set(nextAll), originAll, 'item set must be preserved without loss or duplication');
  const size = rows * COLS;
  const occupied = new Map();
  for (const id of [...layout.widgets, ...layout.grid]) {
    const c = cells[id];
    assert.ok(Number.isInteger(c) && c >= 0 && c < 120, `invalid cell ${c} for ${id}`);
    const page = Math.floor(c / size), rem = c % size, row = Math.floor(rem / COLS), col = rem % COLS, span = spanOf(id);
    assert.ok(row + span <= rows && col + span <= COLS, `${id} out of bounds at p${page}(${row},${col})`);
    assert.ok(page < maxPages, `unexpected overflow page ${page} >= ${maxPages} for ${id}`);
    for (const f of (span === 2 ? [c, c + 1, c + COLS, c + COLS + 1] : [c])) {
      assert.equal(occupied.has(f), false, `overlap at cell ${f}: ${occupied.get(f)} vs ${id}`);
      occupied.set(f, id);
    }
  }
}

test('1. freezeOriginSnapshot 不可变性与原位复原：滑过 B→C 自动回位、回起点 100% 还原', () => {
  const rows = 5;
  const origin = freezeOriginSnapshot(makeLayout({
    widgets: ['world'],
    grid: ['moments', 'forum', 'bounty'],
    cells: { world: cellOf(0, 0, 0, rows), moments: cellOf(0, 2, 0, rows), forum: cellOf(0, 2, 1, rows), bounty: cellOf(0, 2, 2, rows) },
  }), rows);
  for (const obj of [origin, origin.cells, origin.dock, origin.grid, origin.widgets, origin.owner, origin.layout]) {
    assert.equal(Object.isFrozen(obj), true);
  }
  const overB = computeSwapLayout(origin, 'moments', 0, 2, 1);
  assertInvariants(origin, overB, rows);
  assert.equal(overB.cells.moments, cellOf(0, 2, 1, rows));
  assert.equal(overB.cells.forum, cellOf(0, 2, 0, rows));

  // 继续基于同一 origin 滑到 C：B、C 顺次左移一格，moments 落至 (2,2)
  const overC = computeSwapLayout(origin, 'moments', 0, 2, 2);
  assertInvariants(origin, overC, rows);
  assert.equal(overC.cells.moments, cellOf(0, 2, 2, rows));
  assert.equal(overC.cells.forum, cellOf(0, 2, 0, rows), '顺移后 B 应左移到 (2,0)');
  assert.equal(overC.cells.bounty, cellOf(0, 2, 1, rows), '顺移后 C 应左移到 (2,1)');

  // 整排 4 图标 [A, B, C, D]：最右拖到最左 => [D, A, B, C]；最左拖到最右 => [B, C, D, A]
  const fullRow = freezeOriginSnapshot(makeLayout({
    widgets: ['world'],
    grid: ['moments', 'forum', 'bounty', 'oracle'],
    cells: {
      world: cellOf(0, 0, 0, rows),
      moments: cellOf(0, 2, 0, rows), forum: cellOf(0, 2, 1, rows),
      bounty: cellOf(0, 2, 2, rows), oracle: cellOf(0, 2, 3, rows),
    },
  }), rows);
  const rightToLeft = computeSwapLayout(fullRow, 'oracle', 0, 2, 0);
  assertInvariants(fullRow, rightToLeft, rows);
  assert.equal(rightToLeft.cells.oracle, cellOf(0, 2, 0, rows));
  assert.equal(rightToLeft.cells.moments, cellOf(0, 2, 1, rows));
  assert.equal(rightToLeft.cells.forum, cellOf(0, 2, 2, rows));
  assert.equal(rightToLeft.cells.bounty, cellOf(0, 2, 3, rows));
  const leftToRight = computeSwapLayout(fullRow, 'moments', 0, 2, 3);
  assertInvariants(fullRow, leftToRight, rows);
  assert.equal(leftToRight.cells.forum, cellOf(0, 2, 0, rows));
  assert.equal(leftToRight.cells.bounty, cellOf(0, 2, 1, rows));
  assert.equal(leftToRight.cells.oracle, cellOf(0, 2, 2, rows));
  assert.equal(leftToRight.cells.moments, cellOf(0, 2, 3, rows));

  // 中间遇空位即停：[A, B, _, D] 把 D 拖到 A => [D, A, B, _]
  const gappedRow = freezeOriginSnapshot(makeLayout({
    widgets: ['world'],
    grid: ['moments', 'forum', 'oracle'],
    cells: {
      world: cellOf(0, 0, 0, rows),
      moments: cellOf(0, 2, 0, rows), forum: cellOf(0, 2, 1, rows), oracle: cellOf(0, 2, 3, rows),
    },
  }), rows);
  const stopAtGap = computeSwapLayout(gappedRow, 'oracle', 0, 2, 0);
  assertInvariants(gappedRow, stopAtGap, rows);
  assert.equal(stopAtGap.cells.oracle, cellOf(0, 2, 0, rows));
  assert.equal(stopAtGap.cells.moments, cellOf(0, 2, 1, rows));
  assert.equal(stopAtGap.cells.forum, cellOf(0, 2, 2, rows));

  // 顺移自动绕过 2×2 小组件（不破坏小组件位置）
  const aroundWidget = freezeOriginSnapshot(makeLayout({
    widgets: ['world'],
    grid: ['moments', 'forum', 'bounty', 'oracle'],
    cells: {
      world: cellOf(0, 0, 0, rows),
      moments: cellOf(0, 0, 2, rows), forum: cellOf(0, 0, 3, rows),
      bounty: cellOf(0, 1, 2, rows), oracle: cellOf(0, 1, 3, rows),
    },
  }), rows);
  const hopWidget = computeSwapLayout(aroundWidget, 'oracle', 0, 0, 2);
  assertInvariants(aroundWidget, hopWidget, rows);
  assert.equal(hopWidget.cells.world, cellOf(0, 0, 0, rows), '小组件不动');
  assert.equal(hopWidget.cells.oracle, cellOf(0, 0, 2, rows));
  assert.equal(hopWidget.cells.moments, cellOf(0, 0, 3, rows));
  assert.equal(hopWidget.cells.forum, cellOf(0, 1, 2, rows));
  assert.equal(hopWidget.cells.bounty, cellOf(0, 1, 3, rows));

  // 拖回起点：100% 还原 origin
  const back = computeSwapLayout(origin, 'moments', 0, 2, 0);
  assert.equal(back.valid, true);
  assert.equal(back.isOrigin, true);
  assert.equal(back.changed, false);
  assert.deepEqual(back.changedIds, []);
  assert.equal(back.layout, origin.layout);
  assert.deepEqual(back.cells, origin.cells);
});

test('2. 碰撞规则 (a)(b)(c)：1×1→空、1×1↔1×1、2×2↔2×2 全重叠与半重叠吸附', () => {
  const rows = 5;
  const origin = freezeOriginSnapshot(makeLayout({
    widgets: ['world', 'player'],
    grid: ['moments', 'forum', 'bounty'],
    cells: {
      world: cellOf(0, 0, 0, rows), player: cellOf(0, 0, 2, rows),
      moments: cellOf(0, 2, 0, rows), forum: cellOf(0, 2, 1, rows), bounty: cellOf(0, 3, 3, rows),
    },
  }), rows);

  // (a) 1×1 → 空
  const toEmpty = computeSwapLayout(origin, 'moments', 0, 4, 2);
  assertInvariants(origin, toEmpty, rows);
  assert.equal(toEmpty.cells.moments, cellOf(0, 4, 2, rows));
  assert.deepEqual(toEmpty.changedIds, ['moments']);

  // (b) 1×1 ↔ 1×1 直换，无关项不动
  const swap11 = computeSwapLayout(origin, 'moments', 0, 2, 1);
  assertInvariants(origin, swap11, rows);
  assert.equal(swap11.cells.moments, cellOf(0, 2, 1, rows));
  assert.equal(swap11.cells.forum, cellOf(0, 2, 0, rows));
  assert.equal(swap11.cells.bounty, origin.cells.bounty);
  assert.deepEqual(swap11.changedIds.sort(), ['forum', 'moments']);

  // (c1) 2×2 ↔ 2×2 全重叠（4 格）直换
  const wFull = computeSwapLayout(origin, 'world', 0, 0, 2);
  assertInvariants(origin, wFull, rows);
  assert.equal(wFull.cells.world, cellOf(0, 0, 2, rows));
  assert.equal(wFull.cells.player, cellOf(0, 0, 0, rows));

  // (c2) 2×2 ↔ 2×2 主体半重叠（2 格）且无 1×1 干扰，平稳吸附为整体互换
  const wHalf = computeSwapLayout(origin, 'world', 0, 0, 1);
  assertInvariants(origin, wHalf, rows);
  assert.equal(wHalf.cells.world, cellOf(0, 0, 2, rows));
  assert.equal(wHalf.cells.player, cellOf(0, 0, 0, rows));
});

test('3. 碰撞规则 (d)：2×2 覆盖 1~4 个 1×1（正交平移 1 格 / 对角 1 格 / 跳移 / 跨页）及自逆双射', () => {
  const rows = 5;
  const origin = freezeOriginSnapshot(makeLayout({
    widgets: ['world'],
    grid: ['moments', 'forum', 'bounty', 'oracle', 'wallet', 'plot', 'book', 'radio', 'api'],
    cells: {
      world: cellOf(0, 0, 0, rows),
      moments: cellOf(0, 0, 2, rows), forum: cellOf(0, 1, 2, rows),
      bounty: cellOf(0, 2, 1, rows), oracle: cellOf(0, 2, 2, rows),
      wallet: cellOf(0, 3, 2, rows), plot: cellOf(0, 3, 3, rows),
      book: cellOf(0, 4, 2, rows), radio: cellOf(0, 4, 3, rows),
      api: cellOf(1, 0, 1, rows),
    },
  }), rows);

  // (d1) 正交右移 1 格：2 个 1×1 精准填入左侧腾出列，反向拖回严格自逆
  const ortho = computeSwapLayout(origin, 'world', 0, 0, 1);
  assertInvariants(origin, ortho, rows, { maxPages: 2 });
  assert.equal(ortho.cells.moments, cellOf(0, 0, 0, rows));
  assert.equal(ortho.cells.forum, cellOf(0, 1, 0, rows));
  assert.deepEqual(computeSwapLayout(freezeOriginSnapshot(ortho.layout, rows), 'world', 0, 0, 0).cells, origin.cells);

  // (d2) 对角平移 1 格：覆盖 3 个 1×1 精准填入 L 形 3 格，拖回严格自逆
  const diag = computeSwapLayout(origin, 'world', 0, 1, 1);
  assertInvariants(origin, diag, rows, { maxPages: 2 });
  assert.equal(diag.cells.forum, cellOf(0, 1, 0, rows));
  assert.equal(diag.cells.bounty, cellOf(0, 0, 1, rows));
  assert.equal(diag.cells.oracle, cellOf(0, 0, 0, rows));
  assert.deepEqual(computeSwapLayout(freezeOriginSnapshot(diag.layout, rows), 'world', 0, 0, 0).cells, origin.cells);

  // (d3) 非重叠跳移覆盖 4 个 1×1：整体相对坐标镜像回原 4 格，拖回严格自逆
  const jump = computeSwapLayout(origin, 'world', 0, 3, 2);
  assertInvariants(origin, jump, rows, { maxPages: 2 });
  assert.equal(jump.cells.wallet, cellOf(0, 0, 0, rows));
  assert.equal(jump.cells.plot, cellOf(0, 0, 1, rows));
  assert.equal(jump.cells.book, cellOf(0, 1, 0, rows));
  assert.equal(jump.cells.radio, cellOf(0, 1, 1, rows));
  assert.deepEqual(computeSwapLayout(freezeOriginSnapshot(jump.layout, rows), 'world', 0, 0, 0).cells, origin.cells);

  // (d4) 跨页落位覆盖第 2 页 1×1：被覆盖项回源页相对角位，拖回严格自逆
  const cross = computeSwapLayout(origin, 'world', 1, 0, 0);
  assertInvariants(origin, cross, rows, { maxPages: 2 });
  assert.equal(cross.cells.world, cellOf(1, 0, 0, rows));
  assert.equal(cross.cells.api, cellOf(0, 0, 1, rows));
  assert.deepEqual(computeSwapLayout(freezeOriginSnapshot(cross.layout, rows), 'world', 0, 0, 0).cells, origin.cells);
});

test('4. 碰撞规则 (e)(f)：1×1→2×2 旁观者最少优选与拒落、2×2 擦角/半骑夹杂拒落与越界守卫', () => {
  const rows = 5;
  // (e1) 旁观者最少优选：world 在 (0,0)，moments 在 (2,1)，仅候选 (2,1) 为 0 旁观者
  const originPref = freezeOriginSnapshot(makeLayout({
    widgets: ['world'],
    grid: ['moments', 'forum', 'bounty'],
    cells: { world: cellOf(0, 0, 0, rows), moments: cellOf(0, 2, 1, rows), forum: cellOf(0, 2, 0, rows), bounty: cellOf(0, 1, 2, rows) },
  }), rows);
  const resPref = computeSwapLayout(originPref, 'moments', 0, 0, 0);
  assertInvariants(originPref, resPref, rows);
  assert.equal(resPref.cells.moments, cellOf(0, 0, 0, rows));
  assert.equal(resPref.cells.world, cellOf(0, 2, 1, rows), '应优先选择 0 旁观者的 (2,1) 候选位');
  assert.equal(resPref.cells.forum, originPref.cells.forum);
  assert.equal(resPref.cells.bounty, originPref.cells.bounty);

  // (e2) 1×1→2×2 全部候选被另一 2×2 阻挡时平稳拒落
  const originBlocked = freezeOriginSnapshot(makeLayout({
    widgets: ['world', 'player'],
    grid: ['moments'],
    cells: { world: cellOf(0, 0, 2, rows), player: cellOf(0, 1, 0, rows), moments: cellOf(0, 0, 0, rows) },
  }), rows);
  assert.deepEqual(computeSwapLayout(originBlocked, 'moments', 0, 0, 2), { valid: false, reason: 'no-valid-widget-slot' });

  // (f1)(f2) 2×2 擦角（1 格）与半骑夹杂 1×1 平稳拒绝
  const originMixed = freezeOriginSnapshot(makeLayout({
    widgets: ['world', 'player'],
    grid: ['moments'],
    cells: { world: cellOf(0, 0, 0, rows), player: cellOf(0, 2, 2, rows), moments: cellOf(0, 2, 1, rows) },
  }), rows);
  assert.deepEqual(computeSwapLayout(originMixed, 'world', 0, 1, 1), { valid: false, reason: 'widget-corner-graze' });
  assert.deepEqual(computeSwapLayout(originMixed, 'world', 0, 2, 1), { valid: false, reason: 'widget-mixed-collision' });
  assert.equal(computeSwapLayout(originMixed, 'world', 0, 4, 3).reason, 'out-of-bounds');
  assert.equal(computeSwapLayout(originMixed, 'unknown_app', 0, 0, 0).reason, 'unknown-id');
  assert.equal(computeSwapAction(originMixed, 'moments', { zone: 'bad' }).reason, 'invalid-target');
});

test('5. Dock 全矩阵：2×2 拒入、Dock 内直换、满 4/命中槽互换、未满空区追加、Dock→桌面互换', () => {
  const rows = 5;
  const fullOrigin = freezeOriginSnapshot(makeLayout({
    widgets: ['world'],
    grid: ['moments', 'forum'],
    dock: ['feixun', 'cg', 'me', 'settings'],
    cells: { world: cellOf(0, 0, 0, rows), moments: cellOf(0, 2, 0, rows), forum: cellOf(0, 2, 1, rows) },
  }), rows);

  assert.deepEqual(computeDockSwapLayout(fullOrigin, 'world', 0), { valid: false, reason: 'widget-cannot-enter-dock' });

  // Dock 内插入顺移与回原槽
  const dockInner = computeDockSwapLayout(fullOrigin, 'feixun', 2);
  assertInvariants(fullOrigin, dockInner, rows);
  assert.deepEqual(dockInner.dock, ['cg', 'me', 'feixun', 'settings']);
  const dockRightToLeft = computeDockSwapLayout(fullOrigin, 'settings', 0);
  assertInvariants(fullOrigin, dockRightToLeft, rows);
  assert.deepEqual(dockRightToLeft.dock, ['settings', 'feixun', 'cg', 'me']);
  assert.equal(computeDockSwapLayout(fullOrigin, 'feixun', 0).isOrigin, true);

  // 满 4 项：桌面 1×1 → Dock[1] 精准 1 对 1 互换
  const deskToFull = computeDockSwapLayout(fullOrigin, 'moments', 1);
  assertInvariants(fullOrigin, deskToFull, rows);
  assert.deepEqual(deskToFull.dock, ['feixun', 'moments', 'me', 'settings']);
  assert.equal(deskToFull.cells.cg, cellOf(0, 2, 0, rows));
  assert.equal(deskToFull.cells.moments, undefined);

  // 未满 Dock：直接插入对应位置（不挤走已有项），落空区追加
  const partialOrigin = freezeOriginSnapshot(makeLayout({
    widgets: ['world'],
    grid: ['moments', 'forum'],
    dock: ['feixun', 'cg'],
    cells: { world: cellOf(0, 0, 0, rows), moments: cellOf(0, 2, 0, rows), forum: cellOf(0, 2, 1, rows) },
  }), rows);
  const hitSlot = computeDockSwapLayout(partialOrigin, 'moments', 1);
  assertInvariants(partialOrigin, hitSlot, rows);
  assert.deepEqual(hitSlot.dock, ['feixun', 'moments', 'cg']);
  assert.equal(hitSlot.cells.moments, undefined);

  const appendEmpty = computeDockSwapLayout(partialOrigin, 'moments', 2);
  assertInvariants(partialOrigin, appendEmpty, rows);
  assert.deepEqual(appendEmpty.dock, ['feixun', 'cg', 'moments']);
  assert.equal(appendEmpty.cells.moments, undefined);

  // Dock → 桌面：空位出栏 / 命中 1×1 顺移让位并出栏 / 2×2 拒落
  const dockToEmpty = computeSwapAction(fullOrigin, 'cg', { zone: 'grid', page: 0, row: 3, col: 0 });
  assertInvariants(fullOrigin, dockToEmpty, rows);
  assert.deepEqual(dockToEmpty.dock, ['feixun', 'me', 'settings']);
  assert.equal(dockToEmpty.cells.cg, cellOf(0, 3, 0, rows));

  const dockToApp = computeSwapAction(fullOrigin, 'cg', { zone: 'grid', cell: cellOf(0, 2, 1, rows) });
  assertInvariants(fullOrigin, dockToApp, rows);
  assert.deepEqual(dockToApp.dock, ['feixun', 'me', 'settings'], '目标页有空位时 Dock 项直接出栏插入');
  assert.equal(dockToApp.cells.cg, cellOf(0, 2, 1, rows));
  assert.equal(dockToApp.cells.forum, cellOf(0, 2, 2, rows), '被命中桌面图标向右顺移一格');
  assert.deepEqual(computeSwapLayout(fullOrigin, 'cg', 0, 0, 0), { valid: false, reason: 'widget-cannot-enter-dock' });
});

test('6. 跨页双向互换、canSpawnNextPage 防误建空页守卫与 compactCommittedLayout 空页压缩', () => {
  const rows = 4;
  const multi = freezeOriginSnapshot(makeLayout({
    widgets: ['world', 'player'],
    grid: ['moments', 'forum', 'bounty'],
    cells: {
      world: cellOf(0, 0, 0, rows), moments: cellOf(0, 2, 0, rows),
      player: cellOf(1, 0, 2, rows), forum: cellOf(1, 2, 3, rows), bounty: cellOf(1, 3, 0, rows),
    },
  }), rows);

  // 跨页 1×1 顺移让位（目标页有空位时顺移）与 2×2 ↔ 2×2 双向互换
  const cross11 = computeSwapLayout(multi, 'moments', 1, 2, 3);
  assertInvariants(multi, cross11, rows, { maxPages: 2 });
  assert.equal(cross11.cells.moments, cellOf(1, 2, 3, rows));
  assert.equal(cross11.cells.forum, cellOf(1, 3, 0, rows));
  assert.equal(cross11.cells.bounty, cellOf(1, 3, 1, rows));
  const cross22 = computeSwapLayout(multi, 'world', 1, 0, 2);
  assertInvariants(multi, cross22, rows, { maxPages: 2 });
  assert.equal(cross22.cells.world, cellOf(1, 0, 2, rows));
  assert.equal(cross22.cells.player, cellOf(0, 0, 0, rows));

  // canSpawnNextPage 守卫：末页有其他项可新建 1 页；仅剩 dragId/反向/非末页/已建页均禁建
  assert.equal(canSpawnNextPage(multi, multi.layout, 'forum', 1, 1, rows), true);
  assert.equal(canSpawnNextPage(multi, multi.layout, 'forum', 1, -1, rows), false);
  assert.equal(canSpawnNextPage(multi, multi.layout, 'moments', 0, 1, rows), false);
  assert.equal(canSpawnNextPage(multi, multi.layout, 'forum', 2, 1, rows), false);
  const soloLast = freezeOriginSnapshot(makeLayout({
    widgets: ['world'], grid: ['moments'],
    cells: { world: cellOf(0, 0, 0, rows), moments: cellOf(1, 0, 0, rows) },
  }), rows);
  assert.equal(canSpawnNextPage(soloLast, soloLast.layout, 'moments', 1, 1, rows), false, '末页仅剩自身时禁止造空页');

  // compactCommittedLayout：仅删除整页全空页，非空页内相对坐标绝对不变
  const gapped = makeLayout({
    widgets: ['world'], grid: ['moments', 'forum'],
    cells: { world: cellOf(0, 1, 2, rows), moments: cellOf(2, 3, 1, rows), forum: cellOf(2, 2, 3, rows) },
  });
  const compacted = compactCommittedLayout(gapped, rows);
  assert.equal(compacted.cells.world, cellOf(0, 1, 2, rows));
  assert.equal(compacted.cells.moments, cellOf(1, 3, 1, rows));
  assert.equal(compacted.cells.forum, cellOf(1, 2, 3, rows));
  assert.equal(compactCommittedLayout(compacted, rows), compacted, '无空页时原样返回不重排');
});

test('7. resolveHysteresisCell 2D 0.14 迟滞、diffMovedIds 局部 diff 与 500 步随机压测', () => {
  assert.deepEqual(resolveHysteresisCell(null, 1.49, 2.51, 4, 3), { row: 1, col: 3 });
  assert.deepEqual(resolveHysteresisCell({ row: 1, col: 1 }, 1.63, 1.64, 4, 3, 0.14), { row: 1, col: 1 });
  assert.deepEqual(resolveHysteresisCell({ row: 1, col: 1 }, 1.65, 0.35, 4, 3, 0.14), { row: 2, col: 0 });
  assert.deepEqual(resolveHysteresisCell({ row: 2, col: 0 }, 1.37, 0.63, 4, 3, 0.14), { row: 2, col: 0 });

  const s1 = { cells: { a: 0, b: 1, c: 2 }, dock: ['d1', 'd2'] };
  const s2 = { cells: { a: 1, b: 0, c: 2 }, dock: ['d2', 'd1'] };
  assert.deepEqual(diffMovedIds(s1, s2, 'a').sort(), ['b', 'd1', 'd2']);
  assert.deepEqual(diffMovedIds(s1, s1, 'a'), []);

  // 500 步确定性随机压测（零丢图标、零重叠、零意外溢出建页）
  const rows = 5;
  let state = makeLayout({
    widgets: ['world', 'player'],
    grid: ['moments', 'forum', 'bounty', 'oracle', 'wallet', 'plot', 'book'],
    dock: ['feixun', 'cg', 'me', 'settings'],
  });
  let seed = 0x5f3759df;
  const rand = (n) => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed % n; };
  let validMoves = 0;
  for (let step = 0; step < 500; step++) {
    const origin = freezeOriginSnapshot(state, rows);
    const allIds = [...origin.widgets, ...origin.grid, ...origin.dock];
    const dragId = allIds[rand(allIds.length)];
    const span = spanOf(dragId);
    let lastValid = null;
    for (let h = 0; h < 3; h++) {
      const res = rand(5) === 0
        ? computeDockSwapLayout(origin, dragId, rand(5))
        : computeSwapLayout(origin, dragId, rand(origin.pageCount), rand(rows - span + 1), rand(COLS - span + 1));
      if (res.valid) {
        assertInvariants(origin, res, rows, { maxPages: origin.pageCount });
        lastValid = res;
      }
    }
    if (lastValid && rand(4) !== 0) {
      state = compactCommittedLayout(lastValid.layout, rows);
      validMoves++;
    }
  }
  assert.ok(validMoves > 250, `expected >250 valid committed moves in 500 steps, got ${validMoves}`);
});

test('8. R20 Round-2 手感护栏：DOM 原地复用、中心点锚点补偿、起飞/落点/边缘光条/多页标与无常驻 will-change', () => {
  const readTerm = (rel) => fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../packages/terminal', rel), 'utf8');
  const pagesJs = readTerm('ui/shell/ios-pages.js');
  const gesturesJs = readTerm('ui/shell/ios-gestures.js');
  const homeCss = readTerm('ui/styles/ios-home.css');

  // 1) ios-pages.js 原地复用 .ios-tile DOM（成员不变走 syncGridInPlace，不销毁重建）
  assert.match(pagesJs, /const canReuse = sameWidgets && tiles\.size > 0 && tiles\.size === shown\.length && shown\.every\(id => tiles\.has\(id\)\);\s*if \(canReuse && lastSize\) return syncGridInPlace\(layout\);/);
  assert.match(pagesJs, /if \(!canReuse\) \{[\s\S]*?for \(const tile of tiles\.values\(\)\) tile\.remove\(\);/);
  assert.match(pagesJs, /editPage\.className = 'ios-edit-page';[\s\S]*?dropHint\.className = 'ios-drop-target ios-snap-slot';/);

  // 2) ios-gestures.js 中心点差值锚点补偿 syncDragAnchor 与起飞/220ms 落位动画
  assert.match(gesturesJs, /function syncDragAnchor\(before, after\) \{\s*const dx = \(after\.left \+ \(after\.width \|\| 0\) \/ 2\) - \(before\.left \+ \(before\.width \|\| 0\) \/ 2\);\s*const dy = \(after\.top \+ \(after\.height \|\| 0\) \/ 2\) - \(before\.top \+ \(before\.height \|\| 0\) \/ 2\);/);
  assert.match(gesturesJs, /drag\.item\.classList\.add\('ios-lift', 'ios-lifting'\);/);
  assert.match(gesturesJs, /item\.style\.transition = `translate 220ms \$\{FLIP_EASE\}, scale 220ms \$\{FLIP_EASE\}`;/);

  // 3) ios-home.css 落点框 / 边缘光条 / 编辑多页标 / 起飞关键帧，且 .fx-ios-track 保持无常驻 will-change
  assert.match(homeCss, /\.ios-snap-slot\s*\{[^}]*pointer-events:\s*none;[^}]*border:\s*1\.5px dashed/);
  assert.match(homeCss, /\.ios-snap-slot\.is-widget\s*\{[^}]*aspect-ratio:\s*1;/);
  assert.match(homeCss, /\.ios-snap-slot\.is-dock\s*\{[^}]*position:\s*absolute;/);
  assert.match(homeCss, /\.ios-edge-hint\s*\{[^}]*pointer-events:\s*none;[\s\S]*?@keyframes fx-ios-edge-charge/);
  assert.match(homeCss, /\.ios-edit-page\s*\{[^}]*font-variant-numeric:\s*tabular-nums;/);
  assert.match(homeCss, /\.ios-lift\.ios-lifting\s*\{\s*animation:\s*fx-ios-lift-in 130ms cubic-bezier\(0\.22, 1, 0\.36, 1\);\s*\}/);
  assert.match(homeCss, /@keyframes fx-ios-lift-in\s*\{\s*from\s*\{\s*transform:\s*translate3d\(0,\s*10px,\s*0\);\s*scale:\s*1;\s*\}\s*to\s*\{\s*transform:\s*translate3d\(0,\s*0,\s*0\);\s*scale:\s*1\.10;\s*\}\s*\}/);
  const trackBase = homeCss.match(/\.fx-ios-track\s*\{([^}]*)\}/);
  assert.ok(trackBase, 'ios-home.css must define .fx-ios-track');
  assert.doesNotMatch(trackBase[1], /will-change\s*:/, '.fx-ios-track must not permanently set will-change');

  // 4) R20 Round-3 合成 pointerup/pointermove 防呆：!drag || drag.pointer !== e.pointerId
  assert.match(gesturesJs, /store\.listen\(moveTarget, 'pointermove', e => \{\s*if \(!drag \|\| drag\.pointer !== e\.pointerId\) return;/);
  assert.match(gesturesJs, /store\.listen\(moveTarget, 'pointerup', e => \{\s*if \(!drag \|\| drag\.pointer !== e\.pointerId\) return;/);
  const listeners = new Map();
  const store = { listen(t, ev, fn) { listeners.set(ev, fn); }, add() {} };
  const doc = { defaultView: { matchMedia: () => ({ matches: false }) } };
  const root = { ownerDocument: doc, querySelector: () => null, classList: { contains: () => false, add() {}, remove() {} }, style: {} };
  let pageCalls = 0, finishCalls = 0;
  bindIosGestures(store, root, {
    inLibrary: () => false, edit() {}, preview: () => false, turn() {},
    state: () => ({ index: 0, homes: 2, count: 3 }),
    page: () => { pageCalls++; }, finish: () => { finishCalls++; },
  });
  assert.doesNotThrow(() => {
    listeners.get('pointermove')({ pointerId: 1, clientX: 80, clientY: 0 });
    listeners.get('pointerup')({ pointerId: 1, clientX: 120, clientY: 0 });
    listeners.get('pointerup')({ clientX: 120, clientY: 0 });
  }, '无 drag 时合成 pointermove/pointerup 必须静默忽略且零报错');
  listeners.get('pointerdown')({ isPrimary: true, button: 0, pointerId: 7, clientX: 200, clientY: 20, target: { closest: () => null } });
  assert.doesNotThrow(() => {
    listeners.get('pointermove')({ pointerId: 99, clientX: 20, clientY: 20 });
    listeners.get('pointerup')({ pointerId: 99, clientX: 20, clientY: 20 });
    listeners.get('pointerup')({ clientX: 20, clientY: 20 });
  }, 'pointerId 不匹配的合成 pointermove/pointerup 必须静默忽略');
  assert.equal(pageCalls, 0);
  assert.equal(finishCalls, 0);
  listeners.get('pointercancel')();
});
