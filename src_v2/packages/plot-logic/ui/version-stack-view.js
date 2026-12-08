/**
 * @file version-stack-view.js
 * @description 主线相册叠卡、原位展开与官方向下弯曲支线分支树渲染（PC 金轴垂枝 + 移动左轴缩进树）
 */

import { getRegionForVersion } from '../data/catalog.js';
import { buildUnifiedSideQuestList, compareSideQuestPriority, groupSideQuestsByAnchor } from './branch-tree-model.js';
import { createMainlineWaveformSvg, makeMainlineNodeIcon, makeSideQuestNodeIcon } from './tree-svg-connectors.js';
import {
  applyReliableBgVar, btn, cleanChapterTitle, createStatePill, el,
  extractVersionArcTitle, getRegionMeta, resolveGroupProgressInfo, resolveMainProgressInfo, resolveRegionSealPath,
} from './ui-helpers.js';

const STATE_SORT_RANK = Object.freeze({ current: 0, postscript: 0, bookmarked: 0, available: 1, future: 2, done: 3 });
const REGION_ROMAN_TEXT = Object.freeze({ jin: 'I', rina: 'II', lahai: 'III', meng: 'IV' });

function toPillTone(state) {
  if (state === 'done') return 'is-done';
  if (state === 'available') return 'is-available';
  if (state === 'future') return 'is-future';
  if (state === 'postscript') return 'is-current is-postscript';
  if (state === 'bookmarked') return 'is-current is-bookmarked';
  return 'is-current';
}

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
 * 按版本号聚合同版本主线幕次，并挂靠统一支线与可选分支
 */
export function buildVersionGroups(rows, companionList, activeInfo, bookmarkRowId, sideQuests = null) {
  const list = Array.isArray(rows) ? rows : [];
  const mainRows = list.filter((r) => !r.isOptional);
  const branchRows = list.filter((r) => r.isOptional);
  const pillsByNodeId = buildPillsByNodeId(list, companionList);
  const resolvedSides = Array.isArray(sideQuests)
    ? sideQuests
    : buildUnifiedSideQuestList({
        companionMap: companionList,
        activeCompanion: activeInfo?.activeCompanion,
        currentMainVer: activeInfo?.activeMainRow?.version || '',
        isPostScript: Boolean(activeInfo?.isPostScript),
      });
  const sideByAnchor = groupSideQuestsByAnchor(resolvedSides);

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
        if (!seenChars.has(comp.character)) { seenChars.add(comp.character); companions.push(comp); }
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
      sideQuests: sideByAnchor[grp.version] || [],
    });
  }

  return { groups, pillsByNodeId, sideByAnchor };
}

export function formatStackCountLabel(group) {
  if (group.progress.activeActIdx >= 0) return `第 ${group.progress.activeActIdx + 1}/${group.acts.length} 幕`;
  return `${group.acts.length} 幕`;
}

function makeTileBadges(doc, version, progress) {
  const wrap = el(doc, 'span', 'tile-badges');
  wrap.append(el(doc, 'span', 'ver-badge', `v${version}`), createStatePill(doc, progress));
  return wrap;
}

function makeMainlinePlateRow(doc, version, title, extraNode = null, { hideVerTag = false } = {}) {
  const row = el(doc, 'span', 'node-plate-row');
  const plate = el(doc, 'span', 'caption node-plate');
  plate.append(makeMainlineNodeIcon(doc));
  if (!hideVerTag) plate.append(el(doc, 'span', 'node-ver-tag', `v${version}`));
  plate.append(el(doc, 'span', extraNode || hideVerTag ? 'node-title stack-title-text' : 'node-title', title));
  if (extraNode) plate.append(extraNode);
  row.append(createMainlineWaveformSvg(doc, 'left', 'gold'), plate, createMainlineWaveformSvg(doc, 'right', 'gold'));
  return row;
}

function makeSingleChapterTile(doc, row, progress, { actBadgeText = '', isStale, onBgError, lazyRoot = null }) {
  const isTracked = progress.state === 'current' || progress.state === 'postscript';
  const tile = btn(doc, '', `tile chapter${isTracked ? ' is-tracked' : ''}`, 'open-main-folio', {
    key: row.id, vi: row.vi, pi: row.pi, version: row.version, regionId: row.regionId,
  });
  const art = el(doc, 'span', 'print');
  applyReliableBgVar(art, '--cover', row.artRelPath, isStale, onBgError, { lazyRoot });
  if (actBadgeText) art.append(el(doc, 'span', 'act-badge', actBadgeText));
  tile.append(art, makeTileBadges(doc, row.version, progress), makeMainlinePlateRow(doc, row.version, cleanChapterTitle(row.title)), el(doc, 'span', 'pin', progress.state === 'done' ? '✓' : '◆'));
  return tile;
}

function makeCollapsedStackColumn(doc, group, { isStale, onBgError, lazyRoot = null }) {
  const isTracked = group.progress.state === 'current' || group.progress.state === 'postscript';
  const activeAct = group.progress.activeActIdx >= 0 ? group.acts[group.progress.activeActIdx] : group.acts[0];
  const col = el(doc, 'div', `column is-stack ${group.progress.cls}`);
  col.dataset.version = group.version;
  col.dataset.regionId = group.regionId;

  const tile = btn(doc, '', `tile chapter version-stack${isTracked ? ' is-tracked' : ''}`, 'toggle-version-stack', {
    version: group.version, key: activeAct.id, actKeys: group.acts.map((a) => a.id).join(','), regionId: group.regionId,
  });
  tile.setAttribute('aria-expanded', 'false');

  const stackWrap = el(doc, 'span', 'print-stack-wrap');
  const art = el(doc, 'span', 'print');
  applyReliableBgVar(art, '--cover', group.coverArtRelPath, isStale, onBgError, { lazyRoot });
  art.append(
    el(doc, 'span', 'ver-corner-badge', `v${group.version}`),
    el(doc, 'span', 'stack-count-badge', formatStackCountLabel(group))
  );
  stackWrap.append(art);

  tile.append(
    stackWrap,
    makeTileBadges(doc, group.version, group.progress),
    makeMainlinePlateRow(doc, group.version, group.versionTitle, null, { hideVerTag: true }),
    el(doc, 'span', 'pin', group.progress.state === 'done' ? '✓' : '◆')
  );
  col.append(tile);
  return col;
}

function makeBranchNodeTile(doc, item, { activeInfo, bookmarkRowId, isStale, onBgError, lazyRoot = null }) {
  const isFork = Boolean(item.isForkRow);
  const row = isFork ? item.row : null;
  const progress = isFork ? resolveMainProgressInfo(row, activeInfo, bookmarkRowId) : null;
  const state = isFork ? progress.state : item.state;
  const stateCls = isFork ? progress.cls : item.stateCls;
  const stateLabel = isFork ? progress.label : item.stateLabel;
  const isTracked = state === 'current' || state === 'postscript';

  const tile = isFork
    ? btn(doc, '', `tile branch-node ${stateCls}${isTracked ? ' is-tracked' : ''}`, 'open-main-folio', {
        key: row.id, vi: row.vi, pi: row.pi, version: row.version, regionId: row.regionId, anchor: row.anchorId || '',
      })
    : btn(doc, '', `tile branch-node ${stateCls}${isTracked ? ' is-tracked' : ''}`, 'open-companion-folio', {
        character: item.key, questKey: item.key, key: `side:${item.key}`, regionId: item.regionId, unlockVer: item.unlockAtVer,
      });

  const art = el(doc, 'span', 'print');
  applyReliableBgVar(art, '--cover', isFork ? row.artRelPath : item.artRelPath, isStale, onBgError, { lazyRoot });
  if (!isFork && item.actCount > 1) art.append(el(doc, 'span', 'stack-count-badge', `共 ${item.actCount} 幕`));

  const badges = el(doc, 'span', 'tile-badges');
  badges.append(el(doc, 'span', `branch-status-tab state-pill ${toPillTone(state)}`, stateLabel));

  const plate = el(doc, 'span', 'caption node-plate');
  const kindText = isFork ? row.kindLabel || '支线' : item.kindLabel || (item.questType === 'character' ? '伴星' : '支线');
  const kindTag = el(doc, 'span', 'branch-kind-tag', kindText);
  kindTag.dataset.questType = isFork ? 'side' : item.questType || 'side';
  plate.append(
    makeSideQuestNodeIcon(doc, isFork ? 'side' : item.questType),
    kindTag,
    el(doc, 'span', 'node-title', isFork ? cleanChapterTitle(row.title) : item.displayTitle)
  );
  tile.append(art, badges, plate);
  return tile;
}

function makeBranchAnchorColumn(doc, anchorKey, regionId, items, opts, stateCls = '') {
  const { expandedBranchAnchors, activeInfo, bookmarkRowId, isStale, onBgError } = opts;
  const col = el(doc, 'div', `branch-anchor-col branch-cluster${stateCls ? ` ${stateCls}` : ''}`);
  col.dataset.anchorVer = anchorKey;
  col.dataset.regionId = regionId;

  const isExpanded = expandedBranchAnchors instanceof Set && expandedBranchAnchors.has(anchorKey);
  col.dataset.expanded = String(isExpanded);
  const hasOverflow = items.length > 2;
  const visible = hasOverflow && !isExpanded ? items.slice(0, 2) : items;
  const hiddenCount = Math.max(0, items.length - visible.length);

  const nodesBox = el(doc, 'div', `branch-nodes${isExpanded ? ' is-branch-expanded' : ''}`);
  for (const item of visible) {
    nodesBox.append(makeBranchNodeTile(doc, item, { activeInfo, bookmarkRowId, isStale, onBgError }));
  }
  if (hasOverflow) {
    const moreBtn = btn(doc, isExpanded ? '收起支线 ▴' : `+ 其余 ${hiddenCount} 条支线 ▾`, 'branch-more-btn', 'toggle-branch-group', { anchorVer: anchorKey });
    moreBtn.setAttribute('aria-expanded', String(isExpanded));
    nodesBox.append(moreBtn);
  }
  col.append(nodesBox);
  return col;
}

function mergeCollapsedBranchItems(group, sideQuests, activeInfo, bookmarkRowId) {
  const forks = (group.forks || []).map((f) => {
    const prog = resolveMainProgressInfo(f.row, activeInfo, bookmarkRowId);
    return { isForkRow: true, row: f.row, sortRank: STATE_SORT_RANK[prog.state] ?? 2, isNewlyUnlocked: false, timelineOrder: -1 };
  });
  return [...forks, ...(sideQuests || [])].sort(compareSideQuestPriority);
}

function makeDrawerActTile(doc, act, progress, { isStale, onBgError, lazyRoot = null }) {
  const isTracked = progress.state === 'current' || progress.state === 'postscript';
  const tile = btn(doc, '', `tile chapter is-drawer-act ${progress.cls}${isTracked ? ' is-tracked' : ''}`, 'open-main-folio', {
    key: act.id, vi: act.vi, pi: act.pi, version: act.version, regionId: act.regionId,
  });
  const art = el(doc, 'span', 'print drawer-act-thumb');
  applyReliableBgVar(art, '--cover', act.artRelPath, isStale, onBgError, { lazyRoot });
  art.append(el(doc, 'span', 'ver-corner-badge', `第 ${act.p} 幕`));

  const badges = el(doc, 'span', 'tile-badges');
  badges.append(createStatePill(doc, progress));

  const body = el(doc, 'span', 'drawer-act-body caption node-plate');
  const meta = el(doc, 'span', 'drawer-act-meta');
  meta.append(el(doc, 'span', 'act-badge', `第 ${act.p} 幕`), createStatePill(doc, progress));
  body.append(makeMainlineNodeIcon(doc), meta, el(doc, 'span', 'drawer-act-title node-title', cleanChapterTitle(act.title)));
  tile.append(art, badges, body);
  return tile;
}

function makeExpandedGroupBox(doc, group, opts) {
  const { activeInfo, bookmarkRowId, isJustExpanded = false, isStale, onBgError, lazyRoot = null } = opts;
  const isTracked = group.progress.state === 'current' || group.progress.state === 'postscript';
  const box = el(doc, 'div', `version-group-expanded is-downward ${group.progress.cls}${isJustExpanded ? ' is-just-expanded' : ''}`);
  box.dataset.version = group.version;
  box.dataset.regionId = group.regionId;

  const anchorCard = el(doc, 'div', `expanded-anchor-card ${group.progress.cls}${isTracked ? ' is-tracked' : ''}`);
  anchorCard.dataset.action = 'toggle-version-stack';
  anchorCard.dataset.version = group.version;
  anchorCard.dataset.regionId = group.regionId;
  anchorCard.setAttribute('role', 'button');
  anchorCard.setAttribute('tabindex', '0');
  anchorCard.setAttribute('aria-expanded', 'true');
  anchorCard.title = '点击收起';
  const anchorHead = el(doc, 'div', 'expanded-anchor-visual');
  const anchorThumb = el(doc, 'span', 'print expanded-anchor-thumb');
  applyReliableBgVar(anchorThumb, '--cover', group.coverArtRelPath, isStale, onBgError, { lazyRoot });
  anchorThumb.append(
    el(doc, 'span', 'ver-corner-badge', `v${group.version}`),
    el(doc, 'span', 'stack-count-badge', formatStackCountLabel(group))
  );
  const anchorBadges = el(doc, 'span', 'tile-badges');
  anchorBadges.append(createStatePill(doc, group.progress));
  anchorHead.append(anchorThumb, anchorBadges);

  const anchorPlateRow = el(doc, 'div', 'node-plate-row expanded-anchor-plate');
  const anchorPlate = el(doc, 'div', 'caption node-plate');
  anchorPlate.append(
    makeMainlineNodeIcon(doc),
    el(doc, 'strong', 'node-title', group.versionTitle)
  );
  const collapseBtn = btn(doc, '收起 ▴', 'stack-collapse-btn', 'toggle-version-stack', { version: group.version, regionId: group.regionId });
  collapseBtn.setAttribute('aria-expanded', 'true');
  anchorPlate.append(collapseBtn);
  anchorPlateRow.append(createMainlineWaveformSvg(doc, 'left', 'gold'), anchorPlate, createMainlineWaveformSvg(doc, 'right', 'gold'));
  anchorCard.append(anchorHead, anchorPlateRow);
  box.append(anchorCard);

  const drawer = el(doc, 'div', 'expanded-acts-drawer');
  drawer.dataset.version = group.version;
  drawer.dataset.regionId = group.regionId;
  for (const act of group.acts) {
    const actProg = resolveMainProgressInfo(act, activeInfo, bookmarkRowId);
    drawer.append(makeDrawerActTile(doc, act, actProg, { isStale, onBgError, lazyRoot }));
  }
  box.append(drawer);

  return { box, trailingForks: [...(group.forks || [])] };
}

function makeRegionDividerCol(doc, regionId, stateCls, { isStale, lazyRoot }) {
  const meta = getRegionMeta(regionId);
  const col = el(doc, 'div', `region-divider-col ${stateCls || ''}`.trim());
  col.dataset.regionId = regionId;
  col.setAttribute('aria-label', `地区章节：${meta.name}`);
  if (meta.ink) col.style.setProperty('--region-ink', meta.ink);

  const emblem = el(doc, 'span', 'region-divider-emblem');
  emblem.setAttribute('aria-hidden', 'true');
  const seal = el(doc, 'span', 'region-divider-seal');
  applyReliableBgVar(seal, '--seal', resolveRegionSealPath(regionId), isStale, null, { lazyRoot });
  emblem.append(seal);

  const link = el(doc, 'span', 'region-divider-link');
  link.setAttribute('aria-hidden', 'true');
  link.append(el(doc, 'span', 'region-divider-diamond'));

  const textWrap = el(doc, 'div', 'region-divider-text');
  const titleRow = el(doc, 'div', 'region-divider-title-row');
  const romanTxt = REGION_ROMAN_TEXT[regionId] || '';
  if (romanTxt) titleRow.append(el(doc, 'span', 'region-divider-roman', romanTxt));
  titleRow.append(el(doc, 'span', 'region-divider-name', meta.name));
  textWrap.append(titleRow);
  if (meta.subtitle) textWrap.append(el(doc, 'span', 'region-divider-sub', meta.subtitle));

  const card = el(doc, 'div', 'region-divider-card');
  card.append(emblem, link, textWrap);
  col.append(card);
  return col;
}

/**
 * 渲染支持相册叠卡、正下方大卡展开、地区标题分割与官方向下分支树的 Region 路线图轨道
 */
export function renderGroupedRegionRail(ctx) {
  const {
    doc, rail, rows, companionList, sideQuests = null, activeInfo, bookmarkRowId,
    expandedVersions, expandedBranchAnchors = new Set(), justExpandedVersion = '', isStale, onBgError,
  } = ctx;

  const { groups, sideByAnchor } = buildVersionGroups(rows, companionList, activeInfo, bookmarkRowId, sideQuests);
  const expanded = expandedVersions instanceof Set ? expandedVersions : new Set();
  const branchExpanded = expandedBranchAnchors instanceof Set ? expandedBranchAnchors : new Set();
  let lastRegionId = '';
  let prevMainWasDone = false;

  for (const group of groups) {
    const isGroupDone = group.progress.state === 'done';
    if (group.regionId && group.regionId !== lastRegionId) {
      lastRegionId = group.regionId;
      const dividerCls = isGroupDone ? 'is-state-done' : group.progress.cls;
      const dividerCol = makeRegionDividerCol(doc, group.regionId, dividerCls, { isStale, lazyRoot: rail });
      if (prevMainWasDone) dividerCol.dataset.prevDone = 'true';
      rail.append(dividerCol);
    }
    const anchoredSides = sideByAnchor[group.version] || [];
    const branchOpts = { expandedBranchAnchors: branchExpanded, activeInfo, bookmarkRowId, isStale, onBgError, lazyRoot: rail };

    if (!group.isStack) {
      const act = group.acts[0];
      const actProg = resolveMainProgressInfo(act, activeInfo, bookmarkRowId);
      const col = el(doc, 'div', `column ${actProg.cls}`);
      col.dataset.version = group.version;
      col.dataset.regionId = group.regionId;
      if (prevMainWasDone) col.dataset.prevDone = 'true';
      col.append(makeSingleChapterTile(doc, act, actProg, { isStale, onBgError, lazyRoot: rail }));
      rail.append(col);
      const items = mergeCollapsedBranchItems(group, anchoredSides, activeInfo, bookmarkRowId);
      if (items.length > 0) rail.append(makeBranchAnchorColumn(doc, group.version, group.regionId, items, branchOpts, actProg.cls));
      prevMainWasDone = actProg.state === 'done';
      continue;
    }

    if (expanded.has(group.version)) {
      const { box, trailingForks } = makeExpandedGroupBox(doc, group, {
        ...branchOpts, isJustExpanded: Boolean(justExpandedVersion && justExpandedVersion === group.version),
      });
      if (prevMainWasDone) box.dataset.prevDone = 'true';
      rail.append(box);
      const trailingItems = mergeCollapsedBranchItems({ forks: trailingForks }, anchoredSides, activeInfo, bookmarkRowId);
      if (trailingItems.length > 0) rail.append(makeBranchAnchorColumn(doc, group.version, group.regionId, trailingItems, branchOpts, group.progress.cls));
    } else {
      const stackCol = makeCollapsedStackColumn(doc, group, { isStale, onBgError, lazyRoot: rail });
      if (prevMainWasDone) stackCol.dataset.prevDone = 'true';
      rail.append(stackCol);
      const items = mergeCollapsedBranchItems(group, anchoredSides, activeInfo, bookmarkRowId);
      if (items.length > 0) rail.append(makeBranchAnchorColumn(doc, group.version, group.regionId, items, branchOpts, group.progress.cls));
    }
    prevMainWasDone = isGroupDone;
  }
}
