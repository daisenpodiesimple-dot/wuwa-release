/**
 * @file minimal-views.js
 * @description 简洁模式（Minimal Mode）彻底零头图视图：总览地区进度总表 & 路线树状缩进清单
 */

import { REGIONS } from '../data/catalog.js';
import { buildRegionProgressStats, groupSideQuestsByAnchor } from './branch-tree-model.js';
import {
  btn,
  cleanChapterTitle,
  createStatePill,
  el,
  getRegionMeta,
  resolveMainProgressInfo,
} from './ui-helpers.js';

const REGION_ROMAN = Object.freeze({
  jin: 'I',
  rina: 'II',
  lahai: 'III',
  meng: 'IV',
  extra: 'V',
});

function toPillTone(state) {
  if (state === 'done') return 'is-done';
  if (state === 'available') return 'is-available';
  if (state === 'future') return 'is-future';
  return 'is-current';
}

function isActiveProgressState(state) {
  return state === 'current' || state === 'postscript' || state === 'bookmarked';
}

function buildMinimalActRow(doc, row, progress, { isBranch = false, canAct }) {
  const item = el(doc, 'div', `min-act-row ${progress.cls}${isBranch ? ' is-branch' : ''}`);
  const meta = el(doc, 'div', 'min-act-info');
  if (isBranch) {
    meta.append(el(doc, 'span', 'min-tree-glyph', '└ 支线'));
  }
  meta.append(
    el(doc, 'span', 'min-act-code', isBranch ? row.kindLabel || '纪闻' : `P${row.p}`),
    el(doc, 'span', 'min-act-title', cleanChapterTitle(row.title)),
    createStatePill(doc, progress)
  );
  const btns = el(doc, 'div', 'min-act-actions');
  const jumpBtn = btn(doc, '跳转', 'quiet-btn', 'dock-jump-this-chapter', { vi: row.vi, pi: row.pi });
  jumpBtn.disabled = !canAct;
  btns.append(jumpBtn, btn(doc, '详情', 'quiet-btn', 'open-main-folio', { vi: row.vi, pi: row.pi }));
  item.append(meta, btns);
  return item;
}

function buildMinimalSideRow(doc, item, { canAct }) {
  if (item.isForkRow) {
    const row = item.row;
    return buildMinimalActRow(doc, row, item.progress, { isBranch: true, canAct });
  }
  const rowEl = el(doc, 'div', `min-branch-row ${item.stateCls}`);
  const info = el(doc, 'div', 'min-branch-info');
  const kindText = item.kindLabel || (item.questType === 'character' ? '伴星' : '支线');
  info.append(
    el(doc, 'span', 'min-tree-glyph', `└ ${kindText}`),
    el(doc, 'span', 'ver-badge', `v${item.sourceVer}`),
    el(doc, 'span', 'min-branch-title', item.displayTitle)
  );
  if (item.actCount > 1) {
    info.append(el(doc, 'span', 'min-stack-tag', `共 ${item.actCount} 幕`));
  }
  info.append(el(doc, 'span', `state-pill ${toPillTone(item.state)}`, item.stateLabel));
  const actions = el(doc, 'div', 'min-branch-actions');
  const startLabel = item.isCurrent ? '继续' : item.completed ? '重温' : '开启';
  actions.append(
    btn(doc, startLabel, 'quiet-btn', item.isCurrent ? 'open-companion-folio' : 'start-companion', {
      character: item.key,
      questKey: item.key,
    }),
    btn(doc, '详情', 'quiet-btn', 'open-companion-folio', {
      character: item.key,
      questKey: item.key,
    })
  );
  rowEl.append(info, actions);
  return rowEl;
}

function buildMinimalVersionRowCard(doc, group, sideItems, opts) {
  const { expanded, expandedBranches, activeInfo, bookmarkRowId, canAct, justExpandedVersion, formatStackLabel } = opts;
  const isExpanded = expanded.has(group.version);
  const sideActive = sideItems.some((item) => item.state === 'current' || isActiveProgressState(item.progress?.state));
  const isActive = isActiveProgressState(group.progress.state) || sideActive;

  const card = el(doc, 'article', `min-ver-card ${group.progress.cls}${group.isStack ? ' is-stack' : ''}${isActive ? ' is-active' : ''}`);
  card.dataset.version = group.version;
  card.dataset.regionId = group.regionId;
  if (isActive) card.dataset.isActive = '1';

  const head = el(doc, 'div', 'min-ver-head');
  const info = el(doc, 'div', 'min-ver-info');
  const topLine = el(doc, 'div', 'min-ver-meta');
  topLine.append(el(doc, 'span', 'ver-badge', `v${group.version}`), createStatePill(doc, group.progress));
  if (group.isStack) topLine.append(el(doc, 'span', 'min-stack-tag', formatStackLabel(group)));
  info.append(topLine, el(doc, 'h3', 'min-ver-title', group.versionTitle));

  const headActions = el(doc, 'div', 'min-ver-head-actions');
  if (group.isStack) {
    const toggleBtn = btn(doc, isExpanded ? '收起 ▴' : '展开 ▾', 'quiet-btn min-ver-toggle', 'toggle-version-stack', {
      version: group.version,
      regionId: group.regionId,
    });
    toggleBtn.setAttribute('aria-expanded', String(isExpanded));
    headActions.append(toggleBtn);
  } else {
    const act = group.acts[0];
    const jumpBtn = btn(doc, '跳转', 'quiet-btn min-act-jump', 'dock-jump-this-chapter', { vi: act.vi, pi: act.pi });
    jumpBtn.disabled = !canAct;
    headActions.append(
      jumpBtn,
      btn(doc, '详情', 'quiet-btn min-ver-toggle', 'open-main-folio', { vi: act.vi, pi: act.pi })
    );
  }
  head.append(info, headActions);
  card.append(head);

  const inlineForkIds = new Set();
  if (group.isStack && isExpanded) {
    const isJustExpanded = Boolean(justExpandedVersion && justExpandedVersion === group.version);
    const actList = el(doc, 'div', `min-ver-acts${isJustExpanded ? ' is-just-expanded' : ''}`);
    const lastId = group.acts[group.acts.length - 1]?.id;
    group.acts.forEach((act, idx) => {
      actList.append(buildMinimalActRow(doc, act, resolveMainProgressInfo(act, activeInfo, bookmarkRowId), { canAct }));
      if (idx < group.acts.length - 1 && act.id !== lastId) {
        for (const f of group.forks.filter((fk) => fk.anchorId === act.id)) {
          inlineForkIds.add(f.row.id);
          actList.append(buildMinimalActRow(doc, f.row, resolveMainProgressInfo(f.row, activeInfo, bookmarkRowId), { isBranch: true, canAct }));
        }
      }
    });
    card.append(actList);
  }

  const remainingSides = sideItems.filter((item) => !(item.isForkRow && inlineForkIds.has(item.row.id)));
  if (remainingSides.length > 0) {
    const branchExpanded = expandedBranches.has(group.version);
    const hasOverflow = remainingSides.length > 2;
    const shownSides = hasOverflow && !branchExpanded ? remainingSides.slice(0, 2) : remainingSides;
    const hiddenCount = remainingSides.length - shownSides.length;
    const tree = el(doc, 'div', 'min-branch-tree');
    for (const side of shownSides) {
      tree.append(buildMinimalSideRow(doc, side, { canAct }));
    }
    if (hasOverflow) {
      const moreBtn = btn(
        doc,
        branchExpanded ? '收起支线 ▴' : `+ 其余 ${hiddenCount} 条支线 ▾`,
        'quiet-btn min-branch-more-btn',
        'toggle-branch-group',
        { anchorVer: group.version }
      );
      moreBtn.setAttribute('aria-expanded', String(branchExpanded));
      tree.append(moreBtn);
    }
    card.append(tree);
  }

  return card;
}

/**
 * 渲染简洁模式 · 总览页（零头图纯文字四大地区进度总表）
 */
export function renderMinimalAtlasView({ doc, railSlot, rows = [], sideQuests = [], activeInfo = null, animateStage = false }) {
  const wrap = el(doc, 'div', `minimal-stage is-minimal-atlas${animateStage ? ' is-entering' : ''}`);
  const activeMainRow = activeInfo?.activeMainRow || null;
  const activeComp = activeInfo?.activeCompanion || null;
  const stats = buildRegionProgressStats({
    regions: REGIONS,
    storyRows: rows,
    activeMainRow,
    isPostScript: Boolean(activeInfo?.isPostScript),
    sideQuests,
  });

  const totalMain = stats.reduce((acc, s) => acc + s.total, 0);
  const totalReached = stats.reduce((acc, s) => acc + s.reached, 0);
  const totalSides = sideQuests.length;
  const doneSides = sideQuests.filter((q) => q.completed).length;

  const coordBar = el(doc, 'section', 'min-coord-bar');
  const coordText = el(doc, 'div', 'min-coord-text');
  const activeCompItem = activeComp ? sideQuests.find((q) => q.key === activeComp.character) : null;
  const coordTitle = activeComp
    ? `当前进行：${activeCompItem?.kindLabel || '支线'} · ${activeComp.character}`
    : activeMainRow
      ? `当前进度：v${activeMainRow.version} · ${cleanChapterTitle(activeMainRow.title)}${activeInfo?.isPostScript ? ' · 后日谈' : ''}`
      : '当前进度：尚未定位章节';
  coordText.append(
    el(doc, 'strong', '', coordTitle),
    el(doc, 'span', '', `主线 ${totalReached}/${totalMain} · 支线 ${doneSides}/${totalSides}`)
  );
  coordBar.append(coordText, btn(doc, '查看路线 →', 'quiet-btn min-coord-cta', 'open-region-map'));
  wrap.append(coordBar);

  const list = el(doc, 'div', 'min-atlas-list');
  for (const stat of stats) {
    const cardBtn = btn(doc, '', `min-atlas-card ${stat.cls}`, 'select-region', {
      key: stat.id,
      regionId: stat.id,
    });
    const left = el(doc, 'span', 'min-atlas-left');
    left.append(el(doc, 'span', 'min-atlas-roman', REGION_ROMAN[stat.id] || '·'));
    const idCol = el(doc, 'span', 'min-atlas-id');
    const titleRow = el(doc, 'span', 'min-atlas-title-row');
    titleRow.append(el(doc, 'strong', '', stat.name));
    if (stat.versionSpan) {
      titleRow.append(el(doc, 'span', 'min-atlas-span', stat.versionSpan));
    }
    idCol.append(titleRow, el(doc, 'span', 'min-atlas-sub', stat.subtitle));
    left.append(idCol);

    const right = el(doc, 'span', 'min-atlas-right');
    const progRow = el(doc, 'span', 'min-atlas-progress-row');
    const track = el(doc, 'span', 'min-progress-track');
    const fill = el(doc, 'span', 'min-progress-fill');
    fill.style.width = `${stat.pct}%`;
    track.append(fill);
    const numText = `主线 ${stat.reached}/${stat.total}${stat.totalSideCount > 0 ? ` · 支线 ${stat.doneSideCount}/${stat.totalSideCount}` : ''}`;
    progRow.append(track, el(doc, 'span', 'min-atlas-nums', numText));

    const badgeRow = el(doc, 'span', 'min-atlas-badges');
    badgeRow.append(el(doc, 'span', `state-pill ${toPillTone(stat.state)}`, stat.statusLabel));
    if (stat.availableSideCount > 0) {
      badgeRow.append(el(doc, 'span', 'min-atlas-side-count', `可接取支线 ${stat.availableSideCount}`));
    }
    right.append(progRow, badgeRow);
    cardBtn.append(left, right);
    list.append(cardBtn);
  }
  wrap.append(list);
  railSlot.replaceChildren(wrap);
}

/**
 * 渲染简洁模式 · 路线页（零头图纯文字主线与 └ 支线树状缩进清单）
 */
export function renderMinimalRouteView(ctx) {
  const {
    doc,
    railSlot,
    groups = [],
    sideQuests = [],
    activeInfo = null,
    bookmarkRowId = null,
    statData = null,
    depth = 0,
    expandedVersions = new Set(),
    expandedBranchAnchors = new Set(),
    justExpandedVersion = '',
    minimalRegionFilter = 'all',
    animateStage = false,
    formatStackLabel = (g) => `${g.acts.length} 幕`,
  } = ctx;

  const wrap = el(doc, 'div', `minimal-stage is-minimal-route${animateStage ? ' is-entering' : ''}`);
  const expanded = expandedVersions instanceof Set ? expandedVersions : new Set();
  const expandedBranches = expandedBranchAnchors instanceof Set ? expandedBranchAnchors : new Set();
  const canAct = depth > 0 && !statData?._trans_prompt;
  const sideByAnchor = groupSideQuestsByAnchor(sideQuests);

  const regionList = Array.isArray(REGIONS) ? REGIONS : Object.values(REGIONS || {});
  const visibleRegions = regionList.filter((r) => groups.some((g) => g.regionId === r.id));

  const targetRegions = minimalRegionFilter && minimalRegionFilter !== 'all'
    ? visibleRegions.filter((r) => r.id === minimalRegionFilter)
    : visibleRegions;
  const visibleSections = targetRegions
    .map((reg) => ({ reg, regGroups: groups.filter((g) => g.regionId === reg.id) }))
    .filter((entry) => entry.regGroups.length > 0);
  const stackGroups = visibleSections.flatMap((entry) => entry.regGroups).filter((g) => g.isStack);
  const allStacksExpanded = stackGroups.length > 0 && stackGroups.every((g) => expanded.has(g.version));

  const filterBar = el(doc, 'div', 'min-filter-bar');
  const allBtn = btn(doc, '全部', 'min-filter-pill', 'filter-minimal-region', { regionId: 'all' });
  allBtn.setAttribute('aria-pressed', String(!minimalRegionFilter || minimalRegionFilter === 'all'));
  filterBar.append(allBtn);
  for (const reg of visibleRegions) {
    const b = btn(doc, reg.name, 'min-filter-pill', 'filter-minimal-region', { regionId: reg.id });
    b.setAttribute('aria-pressed', String(minimalRegionFilter === reg.id));
    filterBar.append(b);
  }
  const barActions = el(doc, 'div', 'min-filter-actions');
  if (stackGroups.length > 0) {
    const expandAllBtn = btn(
      doc,
      allStacksExpanded ? '收起全部' : '展开全部',
      'btn-min-expand-all',
      'toggle-minimal-expand-all'
    );
    expandAllBtn.setAttribute('aria-pressed', String(allStacksExpanded));
    expandAllBtn.title = allStacksExpanded ? '收起当前可见多幕版本' : '展开当前可见全部多幕版本';
    barActions.append(expandAllBtn);
  }
  const locateBtn = btn(doc, '定位当前', 'btn-min-locate', 'minimal-scroll-current');
  locateBtn.title = '滚动到当前进度版本';
  barActions.append(locateBtn);
  filterBar.append(barActions);
  wrap.append(filterBar);

  for (const { reg, regGroups } of visibleSections) {
    const sec = el(doc, 'section', 'min-region-section');
    const regHead = el(doc, 'div', 'min-region-head');
    regHead.append(el(doc, 'h2', '', getRegionMeta(reg.id).name), el(doc, 'span', '', `${regGroups.length} 个版本`));
    const routeList = el(doc, 'div', 'min-route-list');
    for (const grp of regGroups) {
      const forkItems = (grp.forks || []).map((f) => ({
        isForkRow: true,
        row: f.row,
        progress: resolveMainProgressInfo(f.row, activeInfo, bookmarkRowId),
      }));
      const mergedSides = [...forkItems, ...(sideByAnchor[grp.version] || [])];
      routeList.append(
        buildMinimalVersionRowCard(doc, grp, mergedSides, {
          expanded,
          expandedBranches,
          activeInfo,
          bookmarkRowId,
          canAct,
          justExpandedVersion,
          formatStackLabel,
        })
      );
    }
    sec.append(regHead, routeList);
    wrap.append(sec);
  }

  railSlot.replaceChildren(wrap);
}

export const renderMinimalAtlasOverview = renderMinimalAtlasView;
export const renderMinimalRouteTree = renderMinimalRouteView;
