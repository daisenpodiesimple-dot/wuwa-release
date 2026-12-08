/**
 * @file atlas-region-view.js
 * @description Atlas 地区总览声波轨道、Route 路线分支树调度与简洁模式零头图视图分发
 */

import { OPTIONAL_BRANCH_ANCHORS, REGIONS, getRegionForVersion } from '../data/catalog.js';
import { buildRegionProgressStats, buildUnifiedSideQuestList } from './branch-tree-model.js';
import { wireHorizontalDrag } from './interaction-utils.js';
import { renderMinimalAtlasView, renderMinimalRouteView } from './minimal-views.js';
import { bindAtlasWaveConnectors, bindRouteTreeConnectors, makeAtlasOrbStarsSvg } from './tree-svg-connectors.js';
import {
  applyReliableBgVar, btn, cleanChapterTitle, el, getRegionMeta, getStoryCatalogEntry,
  resolveChapterArtRelPath, resolveRegionCoverPath, resolveRegionRomanPath, resolveRegionSealPath,
} from './ui-helpers.js';
import { buildVersionGroups, formatStackCountLabel, renderGroupedRegionRail } from './version-stack-view.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const STATUS_ICONS = Object.freeze({
  done: 'M4.7 9.1 1.9 6.3l1-1 1.8 1.8 4.4-4.4 1 1z',
  available: 'M6.6 2v4.6l1.7-1.7.9.9L6 9.1 2.8 5.8l.9-.9 1.7 1.7V2z',
  current: 'M6 1.5 7.4 4.6 10.5 6 7.4 7.4 6 10.5 4.6 7.4 1.5 6 4.6 4.6z',
  future: 'M6 2.5a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7z',
});

function sanitizeKindLabel(raw) {
  return String(raw || '').replace(/\s*·\s*卡内行程/g, '').replace(/卡内行程/g, '').trim();
}

function makeStatusBadgeSvg(doc, state) {
  const svg = doc.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 12 12');
  svg.setAttribute('width', '11');
  svg.setAttribute('height', '11');
  svg.setAttribute('aria-hidden', 'true');
  const p = doc.createElementNS(SVG_NS, 'path');
  p.setAttribute('fill', 'currentColor');
  p.setAttribute('d', STATUS_ICONS[state] || STATUS_ICONS.future);
  svg.append(p);
  return svg;
}

function updateRailScrollVars(rail, shadowRoot) {
  if (!rail || !shadowRoot) return;
  const max = Math.max(0, (rail.scrollWidth || 0) - (rail.clientWidth || 0));
  const bar = shadowRoot.querySelector('.bar');
  if (bar) bar.style.setProperty('--at', `${(max ? (100 * (rail.scrollLeft || 0)) / max : 0).toFixed(2)}%`);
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
      const kindLabel = sanitizeKindLabel(catalog?.kindLabel || catalog?.kind || '') || (anchorId ? '支线' : '');
      rows.push({
        id,
        version,
        p,
        vi,
        pi,
        title: cleanChapterTitle(rawTitle),
        regionId,
        isOptional: Boolean(anchorId),
        anchorId,
        kindLabel,
        place: catalog?.place || '',
        summary: catalog?.summary || '',
        date: catalog?.date || '',
        cast: Array.isArray(catalog?.cast) ? catalog.cast : [],
        openings: Array.isArray(catalog?.openings) ? catalog.openings : [],
        scenes: Array.isArray(catalog?.scenes) ? catalog.scenes : [],
        artRelPath: resolveChapterArtRelPath(catalog, roverVariant, regionId),
      });
    });
  });

  return rows;
}

function renderAtlasRail({ doc, rail, rows, sideQuests, activeMainRow, isPostScript, isStale, onBgError }) {
  const regionList = Array.isArray(REGIONS) ? REGIONS : Object.values(REGIONS || {});
  const stats = buildRegionProgressStats({ regions: regionList, storyRows: rows, activeMainRow, isPostScript, sideQuests });

  stats.forEach((stat, idx) => {
    const tile = btn(doc, '', `tile territory${stat.isTracked ? ' tracked-territory' : ''} ${stat.cls}`, 'select-region', {
      key: stat.id,
      regionId: stat.id,
    });
    tile.style.setProperty('--dy', `${[0, 38, -12, 28][idx % 4]}px`);

    const orb = el(doc, 'span', `orb${stat.isTracked ? ' is-live' : ''}`);
    orb.append(makeAtlasOrbStarsSvg(doc));
    const stem = el(doc, 'span', 'stem');
    stem.setAttribute('aria-hidden', 'true');

    const head = el(doc, 'span', 'territory-head');
    const seal = el(doc, 'span', 'territory-seal');
    seal.setAttribute('aria-hidden', 'true');
    applyReliableBgVar(seal, '--seal', resolveRegionSealPath(stat.id), isStale);
    const count = el(doc, 'span', 'region-count');
    count.append(el(doc, 'b', '', String(stat.reached)), el(doc, 'i', '', `/${stat.total}`));
    head.append(seal, el(doc, 'span', 'region-name', stat.name), count);

    const plate = el(doc, 'span', 'plate');
    const print = el(doc, 'span', 'print');
    applyReliableBgVar(print, '--cover', resolveRegionCoverPath(stat.id), isStale, onBgError);
    const statusBar = el(doc, 'span', `territory-status-bar is-${stat.state}`);
    statusBar.append(makeStatusBadgeSvg(doc, stat.state), doc.createTextNode(stat.statusLabel));
    const roman = el(doc, 'span', 'roman-plaque');
    roman.setAttribute('aria-hidden', 'true');
    applyReliableBgVar(roman, '--roman', resolveRegionRomanPath(stat.id), isStale);
    print.append(statusBar, roman);
    plate.append(print);

    tile.append(orb, stem, head, plate, el(doc, 'span', 'region-sub', stat.subtitle));
    if (stat.availableSideCount > 0) tile.append(el(doc, 'span', 'territory-comp-tag', `可接取支线 ${stat.availableSideCount}`));
    rail.append(tile);
  });
}

function isVerticalRail(rail, hostWin) {
  const dir = typeof hostWin?.getComputedStyle === 'function' ? hostWin.getComputedStyle(rail)?.flexDirection : '';
  return dir === 'column' || (rail.scrollHeight > rail.clientHeight + 8 && rail.scrollWidth <= rail.clientWidth + 8);
}

function pickInitialMapTile(rail, { view, regionId, scrollToRegion, lastExpandedByRegion, expandedVersions, focusKey, scrollToKey, rows }) {
  let pickedTile = null;
  if (view === 'atlas') {
    rail.querySelectorAll('.tile').forEach((tile) => {
      const yes = Boolean(regionId && tile.dataset.key === regionId);
      tile.classList.toggle('picked', yes);
      tile.setAttribute('aria-pressed', String(yes));
      if (yes && !pickedTile) pickedTile = tile;
    });
    return pickedTile;
  }

  if (scrollToRegion) {
    const lastExpVer = lastExpandedByRegion instanceof Map
      ? lastExpandedByRegion.get(scrollToRegion)
      : lastExpandedByRegion?.[scrollToRegion] || '';
    if (lastExpVer && expandedVersions instanceof Set && expandedVersions.has(lastExpVer)) {
      pickedTile =
        rail.querySelector(`.version-group-expanded[data-version="${lastExpVer}"] .tile.chapter.is-tracked`) ||
        rail.querySelector(`.version-group-expanded[data-version="${lastExpVer}"] .tile.chapter`) ||
        rail.querySelector(`.tile[data-region-id="${scrollToRegion}"][data-version="${lastExpVer}"]`);
    }
    if (!pickedTile && focusKey && rows.some((r) => r.id === focusKey && r.regionId === scrollToRegion)) {
      pickedTile = [...rail.querySelectorAll('.tile')].find((tile) => {
        if (tile.dataset.regionId && tile.dataset.regionId !== scrollToRegion) return false;
        const actKeys = tile.dataset.actKeys ? tile.dataset.actKeys.split(',') : [];
        return tile.dataset.key === focusKey || actKeys.includes(focusKey);
      }) || null;
    }
    if (!pickedTile) pickedTile = rail.querySelector(`.tile[data-region-id="${scrollToRegion}"]`);
    rail.querySelectorAll('.tile').forEach((tile) => {
      const yes = Boolean(pickedTile && tile === pickedTile);
      tile.classList.toggle('picked', yes);
      tile.setAttribute('aria-pressed', String(yes));
    });
    return pickedTile;
  }

  const targetKey = scrollToKey || focusKey;
  rail.querySelectorAll('.tile').forEach((tile) => {
    const actKeys = tile.dataset.actKeys ? tile.dataset.actKeys.split(',') : [];
    const yes = Boolean(targetKey && (tile.dataset.key === targetKey || actKeys.includes(targetKey)));
    tile.classList.toggle('picked', yes);
    tile.setAttribute('aria-pressed', String(yes));
    if (yes && !pickedTile) pickedTile = tile;
  });
  return pickedTile;
}

/**
 * 渲染 Atlas / Region 轨道（含官方声波、支线分支树、Bug #1 定位与零头图简洁模式）
 */
export function renderMapStage(opts) {
  const {
    shadowRoot, hostWin, view = 'atlas', regionId = 'jin', rows = [], companionList = [], companionMap = null,
    completedMap = null, activeCompanion, currentMainVer = '', isPostScript = false, gender = null,
    activeMainRow = null, bookmarkRowId = null, focusKey = '', roverVariant = 'm',
    isReducedMotion = () => false, isStale = () => false, stageDisposables,
    onRegionScrollSync, onRegionBgSync, onBgError, displayMode = 'full',
    expandedVersions = new Set(), expandedBranchAnchors = new Set(), lastExpandedByRegion = null,
    justExpandedVersion = '', minimalRegionFilter = 'all', scrollToRegion = '', statData = null,
    activeInfo = null, depth = 0, animateStage = false, skipAutoCenter = false,
    forceCenterPicked = false, scrollToVersion = '', scrollToKey = '',
  } = opts;

  const doc = shadowRoot.ownerDocument;
  const scene = shadowRoot.querySelector('.scene');
  const railSlot = shadowRoot.querySelector('.rail-slot');
  if (!scene || !railSlot) return;

  const normalizedMode = displayMode === 'minimal' ? 'minimal' : 'full';
  scene.dataset.displayMode = normalizedMode;
  scene.style.setProperty('--ink', getRegionMeta(regionId).ink || '#a3b4c7');

  const resolvedMainRow = activeMainRow || activeInfo?.activeMainRow || null;
  const effectiveActiveInfo = activeInfo || (resolvedMainRow
    ? { activeMainRow: resolvedMainRow, majorVerIdx: resolvedMainRow.vi, partIdx: resolvedMainRow.pi, isPostScript: Boolean(isPostScript) }
    : null);

  const sideQuests = buildUnifiedSideQuestList({
    companionMap: Array.isArray(companionList) && companionList.length > 0 ? companionList : companionMap,
    state: statData,
    completedMap: completedMap || statData?.剧情?.已完成伴星,
    activeCompanion: activeCompanion !== undefined ? activeCompanion : effectiveActiveInfo?.activeCompanion,
    currentMainVer: currentMainVer || resolvedMainRow?.version || '',
    isPostScript: Boolean(isPostScript || effectiveActiveInfo?.isPostScript),
    gender: gender ?? roverVariant,
    roverVariant,
  });

  if (normalizedMode === 'minimal') {
    if (view === 'atlas') {
      renderMinimalAtlasView({ doc, railSlot, rows, sideQuests, activeInfo: effectiveActiveInfo, animateStage });
    } else {
      const { groups } = buildVersionGroups(rows, companionList, effectiveActiveInfo, bookmarkRowId, sideQuests);
      renderMinimalRouteView({
        doc, railSlot, groups, sideQuests, activeInfo: effectiveActiveInfo, bookmarkRowId, statData, depth,
        expandedVersions, expandedBranchAnchors, justExpandedVersion,
        minimalRegionFilter: scrollToRegion || minimalRegionFilter || 'all',
        animateStage, formatStackLabel: formatStackCountLabel,
      });
    }
    return;
  }

  const rail = el(doc, 'div', animateStage ? 'rail is-entering' : 'rail');
  rail.tabIndex = 0;
  rail.setAttribute('aria-label', view === 'atlas' ? '地区总览' : '主线与分支路线');

  if (view === 'atlas') {
    renderAtlasRail({
      doc, rail, rows, sideQuests, activeMainRow: resolvedMainRow,
      isPostScript: Boolean(isPostScript || effectiveActiveInfo?.isPostScript), isStale, onBgError,
    });
  } else {
    renderGroupedRegionRail({
      doc, rail, rows, companionList, sideQuests, activeInfo: effectiveActiveInfo, bookmarkRowId,
      expandedVersions, expandedBranchAnchors, justExpandedVersion, isStale, onBgError,
    });
  }

  railSlot.replaceChildren(rail);
  applyReliableBgVar(scene, '--region-seal', resolveRegionSealPath(regionId), isStale);
  const portraitRel = roverVariant === 'f' ? 'JourneyArt/atlas/atlas_rover_f.webp' : roverVariant === 'm' ? 'JourneyArt/atlas/atlas_rover_m.webp' : '';
  applyReliableBgVar(scene, '--rover-portrait', portraitRel, isStale);
  applyReliableBgVar(scene, '--base-texture', 'JourneyArt/atlas/bottom_terrain.webp', isStale);
  stageDisposables.listen(rail, 'wheel', (e) => {
    const drawer = e.target?.closest?.('.expanded-acts-drawer');
    if (drawer && drawer.scrollHeight > drawer.clientHeight + 2 && Math.abs(e.deltaY) >= Math.abs(e.deltaX)) {
      e.stopImmediatePropagation();
    }
  }, { passive: true });
  wireHorizontalDrag(rail, shadowRoot, isReducedMotion, stageDisposables);

  let syncedRegionId = scrollToRegion || regionId;
  if (view === 'atlas') {
    bindAtlasWaveConnectors(rail, hostWin, stageDisposables);
  } else {
    bindRouteTreeConnectors(rail, hostWin, stageDisposables);
    let followRaf = 0;
    let rafPending = false;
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
        if (dist < bestDist) { best = t; bestDist = dist; }
      }
      const nextRegId = best?.dataset?.regionId || rows.find((item) => item.id === best?.dataset?.key)?.regionId;
      if (nextRegId && nextRegId !== syncedRegionId) {
        syncedRegionId = nextRegId;
        onRegionScrollSync?.(nextRegId);
        onRegionBgSync?.(nextRegId);
      }
    };
    stageDisposables.listen(rail, 'scroll', () => {
      if (followRaf || isStale()) return;
      rafPending = true;
      const id = hostWin.requestAnimationFrame(syncCenterRegion);
      if (rafPending) followRaf = id;
    }, { passive: true });
    stageDisposables.add(() => { if (followRaf) hostWin.cancelAnimationFrame(followRaf); });
  }

  stageDisposables.listen(rail, 'keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    const tiles = [...rail.querySelectorAll('.tile')];
    if (tiles.length === 0) return;
    let idx = tiles.indexOf(shadowRoot.activeElement);
    idx = e.key === 'Home' ? 0 : e.key === 'End' ? tiles.length - 1 : Math.max(0, Math.min(tiles.length - 1, idx + (e.key === 'ArrowRight' ? 1 : -1)));
    const picked = tiles[idx];
    picked?.focus?.({ preventScroll: true });
    scrollTileToCenter(rail, picked, isReducedMotion());
  });

  const pickedTile = pickInitialMapTile(rail, {
    view, regionId, scrollToRegion, lastExpandedByRegion, expandedVersions, focusKey, scrollToKey, rows,
  });
  if (pickedTile && (!skipAutoCenter || forceCenterPicked || scrollToVersion || scrollToKey || scrollToRegion)) {
    scrollTileToCenter(rail, pickedTile, true);
    if (scrollToRegion) syncedRegionId = scrollToRegion;
    updateRailScrollVars(rail, shadowRoot);
  }
}

export function scrollTileToCenter(rail, tile, instant = false) {
  if (!rail || !tile) return;
  if (isVerticalRail(rail, rail.ownerDocument?.defaultView)) {
    tile.scrollIntoView?.({ block: 'center', behavior: instant ? 'instant' : 'smooth' });
    return;
  }
  const railRect = rail.getBoundingClientRect();
  const tileRect = tile.getBoundingClientRect();
  const left = rail.scrollLeft + tileRect.left - railRect.left + (tile.offsetWidth - rail.clientWidth) / 2;
  rail.scrollTo({ left, behavior: instant ? 'instant' : 'smooth' });
}
