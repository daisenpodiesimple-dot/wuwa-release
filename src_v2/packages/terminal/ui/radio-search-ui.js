/**
 * @file radio-search-ui.js
 * @description 先约电台多维标签找歌与实时搜索页（声类/类型/氛围/地区/版本/角色组合筛选 + 筛选结果顺播队列）
 */

import { DisposableStore, escHtml } from '../../../shared/utils/dom.js';
import * as defaultCatalogApi from '../core/radio-catalog.js';
import { compareVersionDesc } from '../core/radio-catalog-normalize.js';
import { bindScrollLoadMore, EMPTY_CREST_SVG } from './kit/list-widgets.js';
import {
  RADIO_TRACK_BATCH_SIZE, formatVersionLabel, normalizeFacetItem, renderAlbumCard, renderTrackRows,
} from './radio-track-renderer.js';

const SEARCH_DEBOUNCE_MS = 120;

function fallbackFacets(tracks = []) {
  const countMap = () => new Map();
  const add = (map, val) => { const s = String(val || '').trim(); if (s) map.set(s, (map.get(s) || 0) + 1); };
  const [vocals, roles, moods, regions, versions, chars] = [countMap(), countMap(), countMap(), countMap(), countMap(), countMap()];

  for (const t of tracks) {
    add(vocals, t.vocalType || (t.hasLyrics ? '人声' : '纯音乐'));
    const cList = Array.isArray(t.characters) ? t.characters : (t.character ? [t.character] : []);
    const sList = Array.isArray(t.storyCharacters) ? t.storyCharacters : [];
    if (t.isCharacterTheme) add(roles, '角色曲');
    else if (sList.length || cList.length) add(roles, '剧情相关');
    [...cList, ...sList].forEach((c) => add(chars, c));
    (Array.isArray(t.tags) && t.tags.length ? t.tags : t.scenes || []).forEach((m) => add(moods, m));
    add(regions, t.region);
    add(versions, t.version);
  }
  const toArr = (map, kind = '') => Array.from(map.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([value, count]) => ({ value, label: kind === 'version' ? formatVersionLabel(value) : value, count }));
  return {
    vocalTypes: toArr(vocals),
    roles: toArr(roles),
    moods: toArr(moods),
    regions: toArr(regions),
    versions: Array.from(versions.entries()).sort((a, b) => compareVersionDesc(a[0], b[0])).map(([value, count]) => ({ value, label: formatVersionLabel(value), count })),
    characters: toArr(chars),
  };
}

function fallbackFilterTracks(tracks, criteria) {
  const tokens = String(criteria.query || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  return tracks.filter((t) => {
    const vocal = String(t.vocalType || (t.hasLyrics ? '人声' : '纯音乐')).trim();
    if (criteria.vocalType && vocal !== criteria.vocalType) return false;
    const cList = Array.isArray(t.characters) ? t.characters : (t.character ? [t.character] : []);
    const sList = Array.isArray(t.storyCharacters) ? t.storyCharacters : [];
    const roleVal = t.isCharacterTheme ? '角色曲' : ((sList.length || cList.length) ? '剧情相关' : '');
    if (criteria.role && roleVal !== criteria.role) return false;
    if (criteria.region && String(t.region || '').trim() !== criteria.region) return false;
    if (criteria.version && String(t.version || '').trim() !== criteria.version) return false;
    const allChars = new Set([...cList, ...sList].filter(Boolean));
    if (criteria.character && !allChars.has(criteria.character)) return false;
    const moodList = Array.isArray(t.tags) && t.tags.length ? t.tags : (t.scenes || []);
    if (criteria.tags?.length && !criteria.tags.every((tag) => moodList.includes(tag))) return false;
    if (tokens.length) {
      const hay = [
        t.id, t.title, t.artist, t.albumTitle, t.originalAlbum,
        t.region, t.version, vocal, roleVal, ...allChars, ...moodList,
      ].filter(Boolean).join(' ').toLowerCase();
      if (!tokens.every((tok) => hay.includes(tok))) return false;
    }
    return true;
  });
}

export function createRadioSearchUI({ appEl, audio, getCatalogState, catalogApi = defaultCatalogApi, favorites, uiKit, coverUrl, callbacks = {} }) {
  const api = catalogApi || defaultCatalogApi;
  const g = (id) => appEl?.querySelector(`#${id}`) || null;
  const [tabSearchEl, searchInputEl, searchClearBtn, filterPanelEl, resultsEl] = [
    g('tabSearch'), g('searchInput'), g('searchClearBtn'), g('searchFilterPanel'), g('searchResults'),
  ];
  const store = new DisposableStore();

  const filterState = {
    query: '', vocalType: '', role: '', tags: [],
    region: '', version: '', character: '', moreOpen: false, moodsOpen: false,
  };
  let [currentResultTracks, renderedResultCount] = [[], 0];
  let [cachedRawFacets, cachedNormFacets, facetsEpoch] = [null, null, 0];
  let [lastFilterPanelKey, debounceTimer] = ['', null];

  const cancelPendingRender = () => { if (debounceTimer) { clearTimeout(debounceTimer); debounceTimer = null; } };
  store.add(cancelPendingRender);

  let [pendingSync, morphPanel] = [false, null];
  const getMoodRow = () => filterPanelEl?.querySelector?.('.search-mood-row') || null;
  const getMoodChips = () => getMoodRow()?.querySelector?.('.search-chip-scroll') || filterPanelEl?.querySelector?.('.search-chip-scroll') || null;
  function syncMoodToggle() {
    const row = getMoodRow();
    const [chips, toggle] = [row?.querySelector?.('.search-chip-scroll'), row?.querySelector?.('.search-mood-toggle')];
    if (!toggle || !chips || !row.clientWidth) return;
    toggle.hidden = !filterState.moodsOpen && chips.scrollWidth <= row.clientWidth;
  }
  const syncMoodOpenDom = () => {
    const row = getMoodRow();
    const toggle = row?.querySelector?.('.search-mood-toggle');
    row?.classList?.toggle?.('is-open', filterState.moodsOpen);
    if (toggle) {
      toggle.setAttribute('aria-expanded', String(filterState.moodsOpen));
      toggle.setAttribute('aria-label', `${filterState.moodsOpen ? '收起' : '展开'}氛围标签`);
    }
    syncMoodToggle();
    return toggle;
  };
  const onMorphEnd = () => { if (!pendingSync) return; pendingSync = false; syncMoodToggle(); };
  const resolveMorphPanel = () => {
    if (!morphPanel) {
      morphPanel = appEl?.closest?.('#fx-main-panel') || null;
      if (morphPanel) store.listen(morphPanel, 'fx:panel-morph-end', onMorphEnd);
    }
    return morphPanel;
  };
  const Observer = appEl?.ownerDocument?.defaultView?.ResizeObserver;
  if (filterPanelEl && Observer) {
    resolveMorphPanel();
    const resize = new Observer(() => {
      const panel = resolveMorphPanel();
      if (panel?.classList?.contains?.('fx-panel-morphing') || panel?.dataset?.fxMorphing === '1') {
        pendingSync = true; return;
      }
      pendingSync = false;
      syncMoodToggle();
    });
    resize.observe(filterPanelEl);
    store.add(() => resize.disconnect());
  }

  const hasActiveCriteria = () => Boolean(
    filterState.query || filterState.vocalType || filterState.role || filterState.tags.length
    || filterState.region || filterState.version || filterState.character
  );

  function readFacets() {
    if (typeof api?.getTagFacets === 'function') {
      try {
        const f = api.getTagFacets();
        if (f && typeof f === 'object') {
          if (f === cachedRawFacets && cachedNormFacets) return cachedNormFacets;
          cachedRawFacets = f;
          facetsEpoch++;
          cachedNormFacets = {
            vocalTypes: (f.vocalTypes || []).map((x) => normalizeFacetItem(x)).filter(Boolean),
            roles: (f.roles || []).map((x) => normalizeFacetItem(x)).filter(Boolean),
            moods: (f.moods || []).map((x) => normalizeFacetItem(x)).filter(Boolean),
            regions: (f.regions || []).map((x) => normalizeFacetItem(x)).filter(Boolean),
            versions: (f.versions || []).map((x) => normalizeFacetItem(x, 'version')).filter(Boolean),
            characters: (f.characters || []).map((x) => normalizeFacetItem(x)).filter(Boolean),
          };
          return cachedNormFacets;
        }
      } catch { /* fallback below */ }
    }
    facetsEpoch++;
    return fallbackFacets(getCatalogState().tracks);
  }

  function renderChipGroup(items, kind, isActiveFn) {
    return items.map((item) => {
      const active = isActiveFn(item.value);
      return `<button type="button" class="search-chip${active ? ' active' : ''}" data-action="search-toggle-facet"`
        + ` data-facet-kind="${escHtml(kind)}" data-facet-value="${escHtml(item.value)}">${escHtml(item.label)}</button>`;
    }).join('');
  }

  function renderFilterPanel(facets) {
    if (!filterPanelEl) return;
    const moreCount = [filterState.region, filterState.version, filterState.character].filter(Boolean).length;
    const vocalRow = `<button type="button" class="search-chip${!filterState.vocalType ? ' active' : ''}" data-action="search-toggle-facet" data-facet-kind="vocal" data-facet-value="">全部</button>`
      + renderChipGroup(facets.vocalTypes, 'vocal', (v) => filterState.vocalType === v)
      + `<span class="search-chip-sep" aria-hidden="true"></span>`
      + renderChipGroup(facets.roles, 'role', (v) => filterState.role === v)
      + `<button type="button" class="search-more-btn${filterState.moreOpen || moreCount > 0 ? ' active' : ''}" data-action="search-toggle-more">`
      + `<span>${filterState.moreOpen ? '收起' : (moreCount ? `筛选 (${moreCount})` : '更多筛选')}</span></button>`;

    const moodRow = facets.moods.length
      ? `<div class="search-mood-row${filterState.moodsOpen ? ' is-open' : ''}"><div class="search-chip-scroll" id="radio-mood-tags">${renderChipGroup(facets.moods, 'mood', (v) => filterState.tags.includes(v))}</div>`
        + `<button type="button" class="search-mood-toggle" data-action="search-toggle-moods" aria-controls="radio-mood-tags" aria-expanded="${filterState.moodsOpen}" aria-label="${filterState.moodsOpen ? '收起' : '展开'}氛围标签"></button></div>`
      : '';

    const moreDrawer = filterState.moreOpen
      ? `<div class="search-more-drawer">`
        + (facets.regions.length ? `<div class="search-dim-row"><span class="search-dim-label">地区</span><div class="search-chip-wrap">${renderChipGroup(facets.regions, 'region', (v) => filterState.region === v)}</div></div>` : '')
        + (facets.versions.length ? `<div class="search-dim-row"><span class="search-dim-label">版本</span><div class="search-chip-wrap">${renderChipGroup(facets.versions, 'version', (v) => filterState.version === v)}</div></div>` : '')
        + (facets.characters.length ? `<div class="search-dim-row"><span class="search-dim-label">角色</span><div class="search-chip-wrap">${renderChipGroup(facets.characters, 'char', (v) => filterState.character === v)}</div></div>` : '')
        + `</div>`
      : '';

    const activeChips = [];
    if (filterState.vocalType) activeChips.push({ kind: 'vocal', value: filterState.vocalType, label: filterState.vocalType });
    if (filterState.role) activeChips.push({ kind: 'role', value: filterState.role, label: filterState.role });
    filterState.tags.forEach((t) => activeChips.push({ kind: 'mood', value: t, label: t }));
    if (filterState.region) activeChips.push({ kind: 'region', value: filterState.region, label: filterState.region });
    if (filterState.version) activeChips.push({ kind: 'version', value: filterState.version, label: formatVersionLabel(filterState.version) });
    if (filterState.character) activeChips.push({ kind: 'char', value: filterState.character, label: filterState.character });

    const activeBar = activeChips.length
      ? `<div class="search-active-bar">`
        + activeChips.map((c) => `<button type="button" class="search-active-chip" data-action="search-remove-chip" data-facet-kind="${escHtml(c.kind)}" data-facet-value="${escHtml(c.value)}">${escHtml(c.label)} ×</button>`).join('')
        + `<button type="button" class="search-reset-btn" data-action="search-clear-filters">清空</button></div>`
      : '';

    const prevScroll = !filterState.moodsOpen ? (getMoodChips()?.scrollLeft || 0) : 0;
    filterPanelEl.innerHTML = `<div class="search-primary-row">${vocalRow}</div>${moodRow}${moreDrawer}${activeBar}`;
    if (!filterState.moodsOpen && prevScroll > 0) {
      const nextChips = getMoodChips();
      if (nextChips) nextChips.scrollLeft = prevScroll;
    }
    const panel = resolveMorphPanel();
    if (panel?.classList?.contains?.('fx-panel-morphing') || panel?.dataset?.fxMorphing === '1') pendingSync = true;
    else syncMoodToggle();
  }

  function queryFilteredTracks() {
    const payload = {
      query: filterState.query, vocalType: filterState.vocalType, role: filterState.role,
      tags: filterState.tags.slice(), region: filterState.region, version: filterState.version, character: filterState.character,
    };
    if (typeof api?.filterTracks === 'function') {
      try {
        const res = api.filterTracks(payload);
        if (Array.isArray(res)) return res;
      } catch { /* fallback below */ }
    }
    return fallbackFilterTracks(getCatalogState().tracks, payload);
  }

  const buildRowOpts = (startIndex = 0) => ({
    showAlbum: true, numbered: true, startIndex, favorites,
    currentTrackId: audio.getCurrentTrack()?.id || '', isPlaying: audio.isPlaying,
    coverUrl, getStarSvg: uiKit.getStarSvg, catalogApi: api,
  });

  function appendNextSearchBatch() {
    if (!resultsEl || renderedResultCount >= currentResultTracks.length) return;
    const start = renderedResultCount;
    const slice = currentResultTracks.slice(start, start + RADIO_TRACK_BATCH_SIZE);
    if (!slice.length) return;
    renderedResultCount = start + slice.length;
    resultsEl.insertAdjacentHTML('beforeend', renderTrackRows(slice, buildRowOpts(start)));
  }

  bindScrollLoadMore(tabSearchEl, {
    threshold: 180,
    canLoadMore: () => renderedResultCount < currentResultTracks.length,
    onLoadMore: appendNextSearchBatch,
    disposables: store,
  });

  function render() {
    cancelPendingRender();
    if (!resultsEl) return;
    filterState.query = (searchInputEl?.value || '').trim();
    searchClearBtn?.classList.toggle('visible', filterState.query.length > 0);

    const facets = readFacets();
    const filterKey = JSON.stringify([
      facetsEpoch, filterState.vocalType, filterState.role, filterState.tags,
      filterState.region, filterState.version, filterState.character, filterState.moreOpen,
    ]);
    if (filterKey !== lastFilterPanelKey || !filterPanelEl?.innerHTML) {
      lastFilterPanelKey = filterKey;
      renderFilterPanel(facets);
    }
    const { albums } = getCatalogState();

    if (!hasActiveCriteria()) {
      currentResultTracks = [];
      renderedResultCount = 0;
      const topMoods = facets.moods.slice(0, 8);
      const moodGridHtml = topMoods.length
        ? `<div class="am-section-header"><h2 class="am-section-title">按氛围找歌</h2></div>`
          + `<div class="search-mood-grid">${topMoods.map((m) => `<button type="button" class="search-mood-tile" data-action="search-toggle-facet" data-facet-kind="mood" data-facet-value="${escHtml(m.value)}">`
            + `<span class="search-mood-name">${escHtml(m.label)}</span>`
            + (m.count > 0 ? `<span class="search-mood-count">${m.count} 首</span>` : '')
            + `</button>`).join('')}</div>`
        : '';
      const albumGridHtml = `<div class="am-section-header"><h2 class="am-section-title">浏览原声专辑</h2></div>`
        + `<div class="album-grid">${albums.slice(0, 8).map((a) => renderAlbumCard(a, { coverUrl })).join('')}</div>`;
      resultsEl.innerHTML = `${moodGridHtml}${albumGridHtml}`;
      return;
    }

    const qLower = filterState.query.toLowerCase();
    const onlyQuery = Boolean(qLower) && !filterState.vocalType && !filterState.role && !filterState.tags.length && !filterState.region && !filterState.version && !filterState.character;
    const hitAlbums = onlyQuery
      ? albums.filter((a) => `${a.title || a.name || ''} ${a.artist || ''} ${a.region || ''} ${a.version || ''}`.toLowerCase().includes(qLower)).slice(0, 6)
      : [];
    const hitTracks = queryFilteredTracks();
    currentResultTracks = hitTracks;

    if (!hitAlbums.length && !hitTracks.length) {
      renderedResultCount = 0;
      resultsEl.innerHTML = `<div class="empty-state"><div class="fx-empty-mark-wrap" aria-hidden="true">${EMPTY_CREST_SVG}</div><div class="empty-state-title">未找到匹配歌曲</div><div class="empty-state-desc">试试更换关键词或减少筛选条件。</div></div>`;
      return;
    }

    let html = hitAlbums.length
      ? `<div class="am-section-header"><h2 class="am-section-title">原声专辑</h2></div><div class="album-grid" style="margin-bottom:18px;">${hitAlbums.map((a) => renderAlbumCard(a, { coverUrl })).join('')}</div>`
      : '';

    const firstSlice = hitTracks.slice(0, RADIO_TRACK_BATCH_SIZE);
    renderedResultCount = firstSlice.length;
    if (hitTracks.length) {
      html += `<div class="search-result-bar"><span class="search-result-count">共 ${hitTracks.length} 首歌曲</span>`
        + `<div class="search-result-actions">`
        + `<button type="button" class="search-mini-pill primary" data-action="search-play-all">${uiKit.ICONS.play}<span>播放全部</span></button>`
        + `<button type="button" class="search-mini-pill" data-action="search-shuffle">${uiKit.ICONS.shuffle}<span>随机</span></button>`
        + `</div></div>`
        + renderTrackRows(firstSlice, buildRowOpts(0));
    }
    resultsEl.innerHTML = html;
  }

  function scheduleRender() {
    searchClearBtn?.classList.toggle('visible', (searchInputEl?.value || '').trim().length > 0);
    cancelPendingRender();
    debounceTimer = setTimeout(() => { debounceTimer = null; render(); }, SEARCH_DEBOUNCE_MS);
  }

  function resetAllFilters({ clearInput = false } = {}) {
    Object.assign(filterState, { vocalType: '', role: '', tags: [], region: '', version: '', character: '' });
    if (clearInput && searchInputEl) { searchInputEl.value = ''; filterState.query = ''; }
  }

  function toggleFacet(kind, value, forceSingle = false) {
    if (kind === 'vocal') filterState.vocalType = (filterState.vocalType === value && !forceSingle) ? '' : value;
    else if (kind === 'role') filterState.role = (filterState.role === value && !forceSingle) ? '' : value;
    else if (kind === 'region') filterState.region = (filterState.region === value && !forceSingle) ? '' : value;
    else if (kind === 'version') filterState.version = (filterState.version === value && !forceSingle) ? '' : value;
    else if (kind === 'char') filterState.character = (filterState.character === value && !forceSingle) ? '' : value;
    else if (kind === 'mood') {
      if (forceSingle) filterState.tags = value ? [value] : [];
      else if (filterState.tags.includes(value)) filterState.tags = filterState.tags.filter((t) => t !== value);
      else if (value) filterState.tags = [...filterState.tags, value];
    }
    render();
  }

  function applyTagFilter({ kind, value }) {
    if (!value) return;
    resetAllFilters({ clearInput: true });
    filterState.moreOpen = false;
    filterState.moodsOpen = false;
    toggleFacet(kind || 'mood', value, true);
    syncMoodOpenDom();
    const activeChip = getMoodChips()?.querySelector?.('.search-chip.active')
      || filterPanelEl?.querySelector?.('.search-chip-scroll .search-chip.active');
    activeChip?.scrollIntoView?.({ inline: 'nearest', block: 'nearest' });
  }

  function handleAction(action, targetEl) {
    if (action === 'search-toggle-moods') {
      filterState.moodsOpen = !filterState.moodsOpen;
      syncMoodOpenDom()?.focus?.({ preventScroll: true });
      return true;
    }
    if (action === 'search-toggle-more') { filterState.moreOpen = !filterState.moreOpen; render(); return true; }
    if (action === 'search-clear-filters') { resetAllFilters({ clearInput: false }); render(); return true; }
    if (action === 'search-play-all') { callbacks.onPlayList?.(currentResultTracks, false); return true; }
    if (action === 'search-shuffle') { callbacks.onPlayList?.(currentResultTracks, true); return true; }
    if (action === 'search-toggle-facet' || action === 'search-remove-chip') {
      const kind = targetEl?.getAttribute('data-facet-kind') || '';
      const val = targetEl?.getAttribute('data-facet-value') || '';
      if (action === 'search-remove-chip') {
        if (kind === 'vocal') filterState.vocalType = '';
        else if (kind === 'role') filterState.role = '';
        else if (kind === 'region') filterState.region = '';
        else if (kind === 'version') filterState.version = '';
        else if (kind === 'char') filterState.character = '';
        else if (kind === 'mood') filterState.tags = filterState.tags.filter((t) => t !== val);
        render();
      } else {
        toggleFacet(kind, val, false);
      }
      return true;
    }
    return false;
  }

  return {
    render, scheduleRender, applyTagFilter, handleAction,
    getResultTracks: () => currentResultTracks.slice(),
    destroy: () => store.dispose(),
  };
}
