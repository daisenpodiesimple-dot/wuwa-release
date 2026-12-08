/**
 * @file atlas-region-view.js
 * @description Atlas 地区总览轨道与 Region 主线/可选分支时间轴渲染（桌面横滑+贝塞尔分支 / 移动纵轴列表）
 */

import { OPTIONAL_BRANCH_ANCHORS, REGIONS, getRegionForVersion } from '../data/catalog.js';
import {
  bindBranchForkLines,
  drawAtlasRibbonLayers,
  mountAtlasParallaxSeals,
  wireHorizontalDrag,
} from './interaction-utils.js';
import {
  applyReliableBgVar,
  btn,
  cleanChapterTitle,
  el,
  getRegionMeta,
  getStoryCatalogEntry,
  resolveChapterArtRelPath,
  resolveRegionCoverPath,
  resolveRegionRomanPath,
  resolveRegionScenePath,
  resolveRegionSealPath,
} from './ui-helpers.js';
import {
  buildMinimalControlBar,
  buildMinimalVersionCard,
  buildVersionGroups,
  renderGroupedRegionRail,
} from './version-stack-view.js';

function sanitizeKindLabel(raw) {
  return String(raw || '')
    .replace(/\s*·\s*卡内行程/g, '')
    .replace(/卡内行程/g, '')
    .trim();
}

/**
 * 将主线 STORY_MAP 展开为带元数据、区域归属与分支锚点的视图行
 */
export function buildMainlineRows(storyMap, roverVariant) {
  const rows = [];
  if (!Array.isArray(storyMap)) return rows;

  storyMap.forEach((verObj, vi) => {
    const version = String(verObj?.version || '');
    const parts = Array.isArray(verObj?.parts) ? verObj.parts : [];
    const regionId = getRegionForVersion(version)?.id || 'extra';
    parts.forEach((rawTitle, pi) => {
      const p = pi + 1;
      const id = `${version}/${p}`;
      const catalog = getStoryCatalogEntry(version, p);
      const anchorId = OPTIONAL_BRANCH_ANCHORS?.[id] || null;
      const title = cleanChapterTitle(rawTitle);
      const rawKind = catalog?.kindLabel || catalog?.kind || '';
      const kindLabel = sanitizeKindLabel(rawKind) || (anchorId ? '支线' : '');
      const scenes = Array.isArray(catalog?.scenes) ? catalog.scenes : [];
      rows.push({
        id,
        version,
        p,
        vi,
        pi,
        title,
        regionId,
        isOptional: Boolean(anchorId),
        anchorId,
        kindLabel,
        place: catalog?.place || '',
        summary: catalog?.summary || '',
        date: catalog?.date || '',
        cast: Array.isArray(catalog?.cast) ? catalog.cast : [],
        openings: Array.isArray(catalog?.openings) ? catalog.openings : [],
        scenes,
        artRelPath: resolveChapterArtRelPath(catalog, roverVariant, regionId),
      });
    });
  });

  return rows;
}

function renderAtlasRail(ctx) {
  const { doc, rail, rows, companionList, activeMainRow, isStale, onBgError } = ctx;
  const regionList = Array.isArray(REGIONS) ? REGIONS : Object.values(REGIONS || {});
  const activeRegionId = activeMainRow?.regionId || 'jin';

  const visibleRegions = regionList.filter((r) => rows.some((row) => !row.isOptional && row.regionId === r.id));
  visibleRegions.forEach((r, idx) => {
    const regionRows = rows.filter((row) => !row.isOptional && row.regionId === r.id);
    const tracked = activeRegionId === r.id;
    let reached = 0;
    if (activeMainRow) {
      for (const row of regionRows) {
        if (row.vi < activeMainRow.vi || (row.vi === activeMainRow.vi && row.pi <= activeMainRow.pi)) {
          reached += 1;
        }
      }
    }

    const tile = btn(doc, '', `tile territory${tracked ? ' tracked-territory' : ''}`, 'select-region', {
      key: r.id,
      regionId: r.id,
    });
    tile.style.setProperty('--dy', `${[0, 44, -6, 34][idx % 4]}px`);

    const orb = el(doc, 'span', `orb${tracked ? ' is-live' : ''}`, tracked ? '' : '◇');
    if (tracked) {
      orb.append(el(doc, 'i', 'track-arrow'), el(doc, 'small', '', '追踪中'));
    }

    const plate = el(doc, 'span', 'plate');
    const print = el(doc, 'span', 'print');
    applyReliableBgVar(print, '--cover', resolveRegionCoverPath(r.id), isStale, onBgError);
    const roman = el(doc, 'span', 'chapter-roman');
    applyReliableBgVar(roman, '--roman', resolveRegionRomanPath(r.id), isStale);
    print.append(roman);
    plate.append(print);

    const line = el(doc, 'span', 'region-line');
    line.append(el(doc, 'span', 'region-name', r.name));
    const count = el(doc, 'span', 'region-count');
    count.append(el(doc, 'b', '', String(reached)), el(doc, 'i', '', `/${regionRows.length}`));
    line.append(count);

    tile.append(orb, el(doc, 'span', 'stem'), plate, line, el(doc, 'span', 'region-sub', r.subtitle));

    const regionCompanions = companionList.filter((c) => (getRegionForVersion(c.sourceVer)?.id || 'jin') === r.id);
    const pendingInRegion = regionCompanions.filter((c) => !c.completed);
    if (pendingInRegion.length > 0) {
      tile.append(el(doc, 'span', 'territory-comp-tag', `可体验伴星 ${pendingInRegion.length}`));
    }
    rail.append(tile);
  });
}

function isVerticalRail(rail, hostWin) {
  const dir = typeof hostWin?.getComputedStyle === 'function' ? hostWin.getComputedStyle(rail)?.flexDirection : '';
  return dir === 'column' || (rail.scrollHeight > rail.clientHeight + 8 && rail.scrollWidth <= rail.clientWidth + 8);
}

function renderMinimalStageView({ doc, railSlot, rows, companionList, activeInfo, bookmarkRowId, statData, depth = 0, expandedVersions = new Set(), minimalRegionFilter = 'all' }) {
  const wrap = el(doc, 'div', 'minimal-stage');
  const { groups } = buildVersionGroups(rows, companionList, activeInfo, bookmarkRowId);
  const expanded = expandedVersions instanceof Set ? expandedVersions : new Set();
  const canAct = depth > 0 && !statData?._trans_prompt;
  const regionList = Array.isArray(REGIONS) ? REGIONS : Object.values(REGIONS || {});
  const visibleRegions = regionList.filter((r) => groups.some((g) => g.regionId === r.id));

  const filterBar = el(doc, 'div', 'min-filter-bar');
  const allBtn = btn(doc, '全部', 'min-filter-pill', 'filter-minimal-region', { regionId: 'all' });
  allBtn.setAttribute('aria-pressed', String(minimalRegionFilter === 'all'));
  filterBar.append(allBtn);
  for (const reg of visibleRegions) {
    const b = btn(doc, reg.name, 'min-filter-pill', 'filter-minimal-region', { regionId: reg.id });
    b.setAttribute('aria-pressed', String(minimalRegionFilter === reg.id));
    filterBar.append(b);
  }
  const locateBtn = btn(doc, '定位当前', 'btn-min-locate', 'minimal-scroll-current');
  locateBtn.title = '滚动到当前进度版本';
  filterBar.append(locateBtn);
  wrap.append(filterBar, buildMinimalControlBar(doc, { activeInfo, statData, depth }));

  const targetRegions = minimalRegionFilter && minimalRegionFilter !== 'all' ? visibleRegions.filter((r) => r.id === minimalRegionFilter) : visibleRegions;
  for (const reg of targetRegions) {
    const regGroups = groups.filter((g) => g.regionId === reg.id);
    if (regGroups.length === 0) continue;
    const sec = el(doc, 'section', 'min-region-section');
    const regHead = el(doc, 'div', 'min-region-head');
    regHead.append(el(doc, 'h2', '', getRegionMeta(reg.id).name), el(doc, 'span', '', `${regGroups.length} 个版本`));
    const grid = el(doc, 'div', 'min-grid');
    for (const grp of regGroups) grid.append(buildMinimalVersionCard(doc, grp, { expanded, activeInfo, bookmarkRowId, canAct }));
    sec.append(regHead, grid);
    wrap.append(sec);
  }
  railSlot.replaceChildren(wrap);
}

/**
 * 渲染 Atlas / Region 轨道（含相册堆叠折叠与简洁模式），并绑定拖拽、视差、流光与滚动跟随
 */
export function renderMapStage(opts) {
  const {
    shadowRoot,
    hostWin,
    view,
    regionId,
    rows,
    companionList,
    activeMainRow,
    bookmarkRowId,
    focusKey,
    roverVariant,
    isReducedMotion,
    isStale,
    stageDisposables,
    onRegionScrollSync,
    onBgError,
    displayMode = 'full',
    expandedVersions = new Set(),
    minimalRegionFilter = 'all',
    statData = null,
    activeInfo = null,
    depth = 0,
  } = opts;

  const doc = shadowRoot.ownerDocument;
  const scene = shadowRoot.querySelector('.scene');
  const railSlot = shadowRoot.querySelector('.rail-slot');
  if (!scene || !railSlot) return;

  const normalizedMode = displayMode === 'minimal' ? 'minimal' : 'full';
  scene.dataset.displayMode = normalizedMode;
  const regMeta = getRegionMeta(regionId);
  scene.style.setProperty('--ink', regMeta.ink || '#a3b4c7');

  const effectiveActiveInfo =
    activeInfo ||
    (activeMainRow
      ? { activeMainRow, majorVerIdx: activeMainRow.vi, partIdx: activeMainRow.pi, isPostScript: false }
      : null);

  if (normalizedMode === 'minimal') {
    renderMinimalStageView({
      doc,
      railSlot,
      rows,
      companionList,
      activeInfo: effectiveActiveInfo,
      bookmarkRowId,
      statData,
      depth,
      expandedVersions,
      minimalRegionFilter,
    });
    return;
  }

  const rail = el(doc, 'div', 'rail');
  rail.tabIndex = 0;
  rail.setAttribute('aria-label', view === 'atlas' ? '地区总览' : '主线与分支路线');

  if (view === 'atlas') {
    renderAtlasRail({ doc, rail, rows, companionList, activeMainRow, isStale, onBgError });
  } else {
    renderGroupedRegionRail({
      doc,
      rail,
      rows,
      companionList,
      activeInfo: effectiveActiveInfo,
      bookmarkRowId,
      expandedVersions,
      isStale,
      onBgError,
    });
  }

  railSlot.replaceChildren(rail);

  applyReliableBgVar(scene, '--region-seal', resolveRegionSealPath(regionId), isStale);

  const portraitRel = roverVariant === 'f' ? 'JourneyArt/atlas/atlas_rover_f.webp' : roverVariant === 'm' ? 'JourneyArt/atlas/atlas_rover_m.webp' : '';
  applyReliableBgVar(scene, '--rover-portrait', portraitRel, isStale);
  applyReliableBgVar(
    scene,
    '--land',
    view === 'atlas' && portraitRel ? portraitRel : resolveRegionScenePath(regionId),
    isStale,
    onBgError
  );
  applyReliableBgVar(scene, '--base-texture', 'JourneyArt/atlas/bottom_terrain.webp', isStale);

  wireHorizontalDrag(rail, shadowRoot, isReducedMotion, stageDisposables);

  if (view === 'atlas') {
    drawAtlasRibbonLayers(shadowRoot, doc, stageDisposables);
    mountAtlasParallaxSeals(rail, hostWin, isStale, stageDisposables);
  } else {
    bindBranchForkLines(rail, hostWin, stageDisposables);
    let followRaf = 0;
    let rafPending = false;
    let syncedRegionId = regionId;
    const tiles = [...rail.querySelectorAll('.tile[data-region-id]')];
    const syncCenterRegion = () => {
      followRaf = 0;
      rafPending = false;
      const box = rail.getBoundingClientRect();
      const vertical = isVerticalRail(rail, hostWin);
      const center = vertical ? box.top + box.height / 2 : box.left + box.width / 2;
      let best = null;
      let bestDist = Infinity;
      for (const t of tiles) {
        const r = t.getBoundingClientRect();
        if (!r.width && !r.height) continue;
        const dist = vertical ? Math.abs(r.top + r.height / 2 - center) : Math.abs(r.left + r.width / 2 - center);
        if (dist < bestDist) {
          best = t;
          bestDist = dist;
        }
      }
      const nextRegId = best?.dataset?.regionId || rows.find((item) => item.id === best?.dataset?.key)?.regionId;
      if (nextRegId && nextRegId !== syncedRegionId) {
        syncedRegionId = nextRegId;
        onRegionScrollSync?.(nextRegId);
      }
    };
    stageDisposables.listen(
      rail,
      'scroll',
      () => {
        if (followRaf || isStale()) return;
        rafPending = true;
        const id = hostWin.requestAnimationFrame(syncCenterRegion);
        if (rafPending) followRaf = id;
      },
      { passive: true }
    );
    stageDisposables.add(() => {
      if (followRaf) hostWin.cancelAnimationFrame(followRaf);
    });
  }

  // 键盘左右/Home/End 聚焦切换
  stageDisposables.listen(rail, 'keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    const tiles = [...rail.querySelectorAll('.tile')];
    if (tiles.length === 0) return;
    let idx = tiles.indexOf(shadowRoot.activeElement);
    if (e.key === 'Home') idx = 0;
    else if (e.key === 'End') idx = tiles.length - 1;
    else idx = Math.max(0, Math.min(tiles.length - 1, idx + (e.key === 'ArrowRight' ? 1 : -1)));
    const picked = tiles[idx];
    picked?.focus?.({ preventScroll: true });
    scrollTileToCenter(rail, picked, isReducedMotion());
  });

  // 高亮当前选中项并居中（兼容折叠版叠卡的 actKeys 集合）
  const targetKey = view === 'atlas' ? regionId : focusKey;
  let pickedTile = null;
  rail.querySelectorAll('.tile').forEach((tile) => {
    const actKeys = tile.dataset.actKeys ? tile.dataset.actKeys.split(',') : [];
    const yes = Boolean(targetKey && (tile.dataset.key === targetKey || actKeys.includes(targetKey)));
    tile.classList.toggle('picked', yes);
    tile.setAttribute('aria-pressed', String(yes));
    if (yes && !pickedTile) pickedTile = tile;
  });
  if (pickedTile) {
    scrollTileToCenter(rail, pickedTile, true);
  }
}

export function scrollTileToCenter(rail, tile, instant = false) {
  if (!rail || !tile) return;
  const compact = isVerticalRail(rail, rail.ownerDocument?.defaultView);
  if (compact) {
    tile.scrollIntoView?.({ block: 'center', behavior: instant ? 'instant' : 'smooth' });
    return;
  }
  const railRect = rail.getBoundingClientRect();
  const tileRect = tile.getBoundingClientRect();
  const left = rail.scrollLeft + tileRect.left - railRect.left + (tile.offsetWidth - rail.clientWidth) / 2;
  rail.scrollTo({ left, behavior: instant ? 'instant' : 'smooth' });
}
