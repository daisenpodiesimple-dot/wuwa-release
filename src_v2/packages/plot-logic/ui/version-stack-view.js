/**
 * @file version-stack-view.js
 * @description 同版本多幕相册堆叠分组与 Region 折叠/原位展开渲染（含跨版本支线与伴星双向挂靠）
 */

import { getRegionForVersion } from '../data/catalog.js';
import {
  applyReliableBgVar,
  btn,
  cleanChapterTitle,
  createRetryableImgSlot,
  createStatePill,
  el,
  extractVersionArcTitle,
  resolveGroupProgressInfo,
  resolveMainProgressInfo,
} from './ui-helpers.js';

function buildPillsByNodeId(rows, companionList) {
  const mainRows = rows.filter((r) => !r.isOptional);
  const branchRows = rows.filter((r) => r.isOptional);
  const lastMainByVer = new Map();
  mainRows.forEach((r) => lastMainByVer.set(r.version, r.id));
  const lastBranchByVer = new Map();
  branchRows.forEach((r) => lastBranchByVer.set(r.version, r.id));

  const pillsByNodeId = new Map();
  for (const c of Array.isArray(companionList) ? companionList : []) {
    const ver = c.unlockAtVer || c.sourceVer || '1.0';
    const targetId =
      lastMainByVer.get(ver) ||
      lastBranchByVer.get(ver) ||
      rows.find((r) => r.version === ver)?.anchorId ||
      mainRows.filter((r) => r.regionId === getRegionForVersion(ver)?.id).slice(-1)[0]?.id;
    if (!targetId) continue;
    if (!pillsByNodeId.has(targetId)) pillsByNodeId.set(targetId, []);
    pillsByNodeId.get(targetId).push(c);
  }
  return pillsByNodeId;
}

/**
 * 按版本号聚合同版本主线幕次，并挂靠伴星与可选分支
 */
export function buildVersionGroups(rows, companionList, activeInfo, bookmarkRowId) {
  const list = Array.isArray(rows) ? rows : [];
  const mainRows = list.filter((r) => !r.isOptional);
  const branchRows = list.filter((r) => r.isOptional);
  const pillsByNodeId = buildPillsByNodeId(list, companionList);

  const byVer = new Map();
  for (const row of mainRows) {
    let grp = byVer.get(row.version);
    if (!grp) {
      grp = { version: row.version, regionId: row.regionId, vi: row.vi, acts: [] };
      byVer.set(row.version, grp);
    }
    grp.acts.push(row);
  }

  const groups = [];
  for (const grp of byVer.values()) {
    const progress = resolveGroupProgressInfo(grp.acts, activeInfo, bookmarkRowId);
    const activeAct = progress.activeActIdx >= 0 ? grp.acts[progress.activeActIdx] : grp.acts[0];
    const actIds = new Set(grp.acts.map((a) => a.id));

    const companions = [];
    const seenChars = new Set();
    for (const act of grp.acts) {
      for (const comp of pillsByNodeId.get(act.id) || []) {
        if (!seenChars.has(comp.character)) {
          seenChars.add(comp.character);
          companions.push(comp);
        }
      }
    }

    const forks = branchRows
      .filter((r) => actIds.has(r.anchorId))
      .map((forkRow) => ({ row: forkRow, anchorId: forkRow.anchorId, companions: pillsByNodeId.get(forkRow.id) || [] }));

    groups.push({
      version: grp.version,
      regionId: grp.regionId,
      vi: grp.vi,
      acts: grp.acts,
      isStack: grp.acts.length >= 2,
      versionTitle: extractVersionArcTitle(grp.acts),
      coverArtRelPath: activeAct?.artRelPath || grp.acts[0]?.artRelPath || '',
      progress,
      companions,
      forks,
    });
  }

  return { groups, pillsByNodeId };
}

export function formatStackCountLabel(group) {
  if (group.progress.activeActIdx >= 0) {
    const cur = group.progress.activeActIdx + 1;
    const total = group.acts.length;
    return `第 ${cur}/${total} 幕`;
  }
  return `${group.acts.length} 幕`;
}

function makePillBar(doc, companions) {
  if (!Array.isArray(companions) || companions.length === 0) return null;
  const pillBar = el(doc, 'div', 'chapter-comp-pills');
  for (const c of companions) {
    const pBtn = btn(doc, c.completed ? `✓ ${c.character}伴星` : `✦ ${c.character}伴星`, 'comp-anchor-pill', 'open-companion-folio', {
      character: c.character,
    });
    pBtn.title = `${c.character}伴星：${c.title}`;
    pillBar.append(pBtn);
  }
  return pillBar;
}

function makeBranchSvg(doc) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = doc.createElementNS(ns, 'svg');
  svg.classList.add('fork-lines');
  svg.setAttribute('aria-hidden', 'true');
  svg.append(doc.createElementNS(ns, 'path'), doc.createElementNS(ns, 'circle'));
  return svg;
}

function makeTileBadges(doc, version, progress) {
  const wrap = el(doc, 'span', 'tile-badges');
  wrap.append(el(doc, 'span', 'ver-badge', `v${version}`), createStatePill(doc, progress));
  return wrap;
}

function makeSingleChapterTile(doc, row, progress, { actBadgeText = '', isStale, onBgError }) {
  const isTracked = progress.state === 'current' || progress.state === 'postscript';
  const tile = btn(doc, '', `tile chapter${isTracked ? ' is-tracked' : ''}`, 'open-main-folio', {
    key: row.id,
    vi: row.vi,
    pi: row.pi,
    regionId: row.regionId,
  });
  const art = el(doc, 'span', 'print');
  applyReliableBgVar(art, '--cover', row.artRelPath, isStale, onBgError);
  if (actBadgeText) art.append(el(doc, 'span', 'act-badge', actBadgeText));
  tile.append(
    art,
    makeTileBadges(doc, row.version, progress),
    el(doc, 'span', 'caption', cleanChapterTitle(row.title)),
    el(doc, 'span', 'pin', progress.state === 'done' ? '✓' : '◆')
  );
  return tile;
}

function makeCollapsedStackColumn(doc, group, { isStale, onBgError }) {
  const isTracked = group.progress.state === 'current' || group.progress.state === 'postscript';
  const activeAct = group.progress.activeActIdx >= 0 ? group.acts[group.progress.activeActIdx] : group.acts[0];
  const col = el(doc, 'div', `column is-stack ${group.progress.cls}`);
  col.dataset.version = group.version;

  const tile = btn(doc, '', `tile chapter version-stack${isTracked ? ' is-tracked' : ''}`, 'toggle-version-stack', {
    version: group.version,
    key: activeAct.id,
    actKeys: group.acts.map((a) => a.id).join(','),
    regionId: group.regionId,
  });
  tile.setAttribute('aria-expanded', 'false');

  const stackWrap = el(doc, 'span', 'print-stack-wrap');
  const art = el(doc, 'span', 'print');
  applyReliableBgVar(art, '--cover', group.coverArtRelPath, isStale, onBgError);
  art.append(el(doc, 'span', 'stack-count-badge', formatStackCountLabel(group)));
  stackWrap.append(art);

  const caption = el(doc, 'span', 'caption');
  caption.append(el(doc, 'span', 'stack-title-text', group.versionTitle), el(doc, 'span', 'stack-expand-hint', `展开 ${group.acts.length} 幕 ▾`));
  tile.append(stackWrap, makeTileBadges(doc, group.version, group.progress), caption, el(doc, 'span', 'pin', group.progress.state === 'done' ? '✓' : '◆'));
  col.append(tile);

  const pillBar = makePillBar(doc, group.companions);
  const hasQuickOpen = group.progress.activeActIdx >= 0;
  if (hasQuickOpen || pillBar) {
    const subRow = el(doc, 'div', 'stack-sub-row');
    if (hasQuickOpen) subRow.append(btn(doc, '直达当前幕 ›', 'stack-quick-open-btn', 'open-main-folio', { vi: activeAct.vi, pi: activeAct.pi }));
    if (pillBar) subRow.append(pillBar);
    col.append(subRow);
  }
  return col;
}

function makeBranchFan(doc, forkObj, orderIdx, { activeInfo, bookmarkRowId, isStale, onBgError }) {
  const { row, anchorId, companions } = forkObj;
  const progress = resolveMainProgressInfo(row, activeInfo, bookmarkRowId);
  const isTracked = progress.state === 'current' || progress.state === 'postscript';
  const fan = el(doc, 'div', `fan ${progress.cls}`);
  fan.dataset.anchor = anchorId;
  fan.dataset.order = String(orderIdx);

  const card = btn(doc, '', `tile fork${isTracked ? ' is-tracked' : ''}`, 'open-main-folio', {
    key: row.id,
    vi: row.vi,
    pi: row.pi,
    regionId: row.regionId,
  });
  card.classList.add(orderIdx % 2 ? 'lane-upper' : 'lane-lower');
  card.style.setProperty('--lane', `${[76, 23, 82, 18][orderIdx % 4]}%`);

  const art = el(doc, 'span', 'print');
  applyReliableBgVar(art, '--cover', row.artRelPath, isStale, onBgError);
  card.append(
    art,
    makeTileBadges(doc, row.version, progress),
    el(doc, 'span', 'caption', cleanChapterTitle(row.title)),
    el(doc, 'span', 'pin', progress.state === 'done' ? '✓' : '◇')
  );
  if (row.kindLabel) card.append(el(doc, 'span', 'kind', row.kindLabel));

  fan.append(makeBranchSvg(doc), card);
  const forkPills = makePillBar(doc, companions);
  if (forkPills) fan.append(forkPills);
  return fan;
}

function makeExpandedGroupBox(doc, group, pillsByNodeId, { activeInfo, bookmarkRowId, isStale, onBgError }) {
  const box = el(doc, 'div', `version-group-expanded ${group.progress.cls}`);
  box.dataset.version = group.version;

  const head = el(doc, 'div', 'version-group-head');
  const bar = el(doc, 'div', 'version-group-bar');
  const titleWrap = el(doc, 'div', 'version-group-title');
  titleWrap.append(el(doc, 'span', 'ver-badge', `v${group.version}`), el(doc, 'strong', '', group.versionTitle), createStatePill(doc, group.progress));
  const collapseBtn = btn(doc, '收起 ▴', 'stack-collapse-btn', 'toggle-version-stack', { version: group.version });
  collapseBtn.setAttribute('aria-expanded', 'true');
  bar.append(titleWrap, collapseBtn);
  head.append(bar);
  box.append(head);

  const lastActId = group.acts[group.acts.length - 1]?.id;
  const trailingForks = [];
  let forkOrder = 0;

  group.acts.forEach((act, idx) => {
    const actProg = resolveMainProgressInfo(act, activeInfo, bookmarkRowId);
    const subCol = el(doc, 'div', `act-subcol ${actProg.cls}`);
    subCol.append(makeSingleChapterTile(doc, act, actProg, { actBadgeText: `第 ${act.p} 幕`, isStale, onBgError }));
    const actPills = makePillBar(doc, pillsByNodeId.get(act.id));
    if (actPills) subCol.append(actPills);
    box.append(subCol);

    const attached = group.forks.filter((f) => f.anchorId === act.id);
    if (idx < group.acts.length - 1 && act.id !== lastActId) {
      for (const f of attached) box.append(makeBranchFan(doc, f, forkOrder++, { activeInfo, bookmarkRowId, isStale, onBgError }));
    } else {
      trailingForks.push(...attached);
    }
  });

  return { box, trailingForks, nextForkOrder: forkOrder };
}

/**
 * 渲染支持相册叠卡与原位展开的 Region 路线图轨道
 */
export function renderGroupedRegionRail(ctx) {
  const { doc, rail, rows, companionList, activeInfo, bookmarkRowId, expandedVersions, isStale, onBgError } = ctx;
  const { groups, pillsByNodeId } = buildVersionGroups(rows, companionList, activeInfo, bookmarkRowId);
  const expanded = expandedVersions instanceof Set ? expandedVersions : new Set();

  for (const group of groups) {
    if (!group.isStack) {
      const act = group.acts[0];
      const actProg = resolveMainProgressInfo(act, activeInfo, bookmarkRowId);
      const col = el(doc, 'div', `column ${actProg.cls}`);
      col.append(makeSingleChapterTile(doc, act, actProg, { isStale, onBgError }));
      const pillBar = makePillBar(doc, pillsByNodeId.get(act.id));
      if (pillBar) col.append(pillBar);
      rail.append(col);
      group.forks.forEach((f, idx) => rail.append(makeBranchFan(doc, f, idx, { activeInfo, bookmarkRowId, isStale, onBgError })));
      continue;
    }

    if (expanded.has(group.version)) {
      const { box, trailingForks, nextForkOrder } = makeExpandedGroupBox(doc, group, pillsByNodeId, { activeInfo, bookmarkRowId, isStale, onBgError });
      rail.append(box);
      trailingForks.forEach((f, idx) => rail.append(makeBranchFan(doc, f, nextForkOrder + idx, { activeInfo, bookmarkRowId, isStale, onBgError })));
    } else {
      rail.append(makeCollapsedStackColumn(doc, group, { isStale, onBgError }));
      group.forks.forEach((f, idx) => rail.append(makeBranchFan(doc, f, idx, { activeInfo, bookmarkRowId, isStale, onBgError })));
    }
  }
}

export function buildMinimalControlBar(doc, { activeInfo, statData, depth }) {
  const bar = el(doc, 'div', 'min-control-bar');
  const isZeroDepth = depth <= 0;
  const canAct = !isZeroDepth && !statData?._trans_prompt;

  let curText = '当前：未定位剧情进度';
  if (activeInfo?.activeCompanion) {
    const bp = activeInfo.activeMainRow;
    curText = `当前：${activeInfo.activeCompanion.character}伴星（主线断点：v${bp?.version || ''} ${bp?.title || ''}）`;
  } else if (activeInfo?.activeMainRow) {
    const r = activeInfo.activeMainRow;
    curText = `当前：v${r.version} · ${r.title}${activeInfo.isPostScript ? ' · 后日谈' : ''}`;
  }
  bar.append(el(doc, 'div', 'min-cur-summary', curText));

  const ops = el(doc, 'div', 'min-control-actions');
  if (isZeroDepth) {
    ops.append(el(doc, 'span', 'min-lock-note', '发送首条对话后可操作剧情'));
  } else if (activeInfo?.activeCompanion) {
    const ch = activeInfo.activeCompanion.character;
    ops.append(btn(doc, '继续伴星', 'primary-btn', 'open-companion-folio', { character: ch }), btn(doc, '暂离返回', 'quiet-btn', 'exit-companion', { character: ch }));
  } else {
    if (activeInfo?.pendingOffer) {
      ops.append(btn(doc, '查看推进建议', 'primary-btn', 'dock-review-ai-offer'));
    } else {
      const advBtn = btn(doc, '推进', 'primary-btn', 'dock-advance-live');
      advBtn.disabled = !canAct || Boolean(activeInfo?.nextStep?.hitFinalEnd);
      ops.append(advBtn);
    }
    const psBtn = btn(doc, activeInfo?.isPostScript ? '切回主线' : '切换后日谈', 'quiet-btn', 'toggle-postscript');
    psBtn.disabled = !canAct || !activeInfo?.activeMainRow;
    const jumpBtn = btn(doc, '快速跳转', 'quiet-btn', 'open-jump-modal');
    jumpBtn.disabled = !canAct;
    ops.append(psBtn, jumpBtn);
  }
  if (statData?._backupContext && !isZeroDepth) ops.append(btn(doc, '撤销', 'quiet-btn', 'undo-last-action'));
  bar.append(ops);
  return bar;
}

function buildMinimalActRow(doc, row, progress, { isBranch = false, canAct }) {
  const item = el(doc, 'div', `min-act-row ${progress.cls}${isBranch ? ' is-branch' : ''}`);
  const meta = el(doc, 'div', 'min-act-info');
  meta.append(el(doc, 'span', 'min-act-code', isBranch ? row.kindLabel || '支线' : `P${row.p}`), el(doc, 'span', 'min-act-title', cleanChapterTitle(row.title)), createStatePill(doc, progress));
  const btns = el(doc, 'div', 'min-act-actions');
  const jumpBtn = btn(doc, '跳转', 'quiet-btn', 'dock-jump-this-chapter', { vi: row.vi, pi: row.pi });
  jumpBtn.disabled = !canAct;
  btns.append(jumpBtn, btn(doc, '详情', 'quiet-btn', 'open-main-folio', { vi: row.vi, pi: row.pi }));
  item.append(meta, btns);
  return item;
}

function isActiveProgressState(state) {
  return state === 'current' || state === 'postscript' || state === 'bookmarked';
}

export function buildMinimalVersionCard(doc, group, { expanded, activeInfo, bookmarkRowId, canAct }) {
  const isActive =
    isActiveProgressState(group.progress.state) ||
    group.forks.some((f) => isActiveProgressState(resolveMainProgressInfo(f.row, activeInfo, bookmarkRowId).state));
  const card = el(doc, 'article', `min-ver-card ${group.progress.cls}${group.isStack ? ' is-stack' : ''}${isActive ? ' is-active' : ''}`);
  card.dataset.version = group.version;
  if (isActive) card.dataset.isActive = '1';

  const head = el(doc, 'div', 'min-ver-head');
  const thumbSlot = createRetryableImgSlot(doc, group.coverArtRelPath, { slotClass: 'img-slot min-thumb', alt: group.versionTitle, fallbackLabel: `v${group.version}`, compact: true });
  const info = el(doc, 'div', 'min-ver-info');
  const topLine = el(doc, 'div', 'min-ver-meta');
  topLine.append(el(doc, 'span', 'ver-badge', `v${group.version}`), createStatePill(doc, group.progress));
  if (group.isStack) topLine.append(el(doc, 'span', 'min-stack-tag', formatStackCountLabel(group)));
  info.append(topLine, el(doc, 'h3', 'min-ver-title', group.versionTitle));

  const mainActionBtn = group.isStack
    ? btn(doc, expanded.has(group.version) ? '收起 ▴' : '展开 ▾', 'quiet-btn min-ver-toggle', 'toggle-version-stack', { version: group.version })
    : btn(doc, '详情', 'quiet-btn min-ver-toggle', 'open-main-folio', { vi: group.acts[0].vi, pi: group.acts[0].pi });
  if (group.isStack) mainActionBtn.setAttribute('aria-expanded', String(expanded.has(group.version)));
  head.append(thumbSlot, info, mainActionBtn);
  card.append(head);

  if (!group.isStack) {
    const act = group.acts[0];
    const quickBar = el(doc, 'div', 'min-ver-extras');
    const jumpBtn = btn(doc, '跳转此章', 'quiet-btn min-fork-chip', 'dock-jump-this-chapter', { vi: act.vi, pi: act.pi });
    jumpBtn.disabled = !canAct;
    quickBar.append(jumpBtn);
    card.append(quickBar);
  }

  if (group.companions.length > 0 || group.forks.length > 0) {
    const extras = el(doc, 'div', 'min-ver-extras');
    for (const c of group.companions) extras.append(btn(doc, `${c.completed ? '✓' : '✦'} ${c.character}伴星`, 'comp-anchor-pill', 'open-companion-folio', { character: c.character }));
    for (const f of group.forks) {
      const fProg = resolveMainProgressInfo(f.row, activeInfo, bookmarkRowId);
      extras.append(btn(doc, `${f.row.version} ${cleanChapterTitle(f.row.title)}`, `min-fork-chip ${fProg.cls}`, 'open-main-folio', { vi: f.row.vi, pi: f.row.pi }));
      for (const fc of f.companions) extras.append(btn(doc, `${fc.completed ? '✓' : '✦'} ${fc.character}伴星`, 'comp-anchor-pill', 'open-companion-folio', { character: fc.character }));
    }
    card.append(extras);
  }

  if (group.isStack && expanded.has(group.version)) {
    const actList = el(doc, 'div', 'min-ver-acts');
    const lastId = group.acts[group.acts.length - 1]?.id;
    group.acts.forEach((act, idx) => {
      actList.append(buildMinimalActRow(doc, act, resolveMainProgressInfo(act, activeInfo, bookmarkRowId), { canAct }));
      if (idx < group.acts.length - 1 && act.id !== lastId) {
        for (const f of group.forks.filter((fk) => fk.anchorId === act.id)) {
          actList.append(buildMinimalActRow(doc, f.row, resolveMainProgressInfo(f.row, activeInfo, bookmarkRowId), { isBranch: true, canAct }));
        }
      }
    });
    card.append(actList);
  }
  return card;
}
