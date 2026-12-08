/**
 * @file radio-home-ui.js
 * @description 先约电台主页（快捷标签探索条、1:1 角色合集、地区漫游、标签精选、有历史时才展示的最近播放）
 */

import { escHtml } from '../../../shared/utils/dom.js';
import * as defaultCatalogApi from '../core/radio-catalog.js';
import { normalizeFacetItem, renderPlaylistCard, resolvePlaylistsByCategory } from './radio-track-renderer.js';

const QUICK_TAG_PRIORITY = [
  { kind: 'vocal', value: '人声' },
  { kind: 'vocal', value: '纯音乐' },
  { kind: 'role', value: '角色曲' },
  { kind: 'mood', value: '治愈' },
  { kind: 'mood', value: '激昂' },
  { kind: 'mood', value: '浪漫' },
  { kind: 'mood', value: '抒情' },
  { kind: 'mood', value: '悲伤' },
  { kind: 'mood', value: '史诗' },
  { kind: 'mood', value: '空灵' },
  { kind: 'mood', value: '燃向' },
  { kind: 'region', value: '拉海洛' },
  { kind: 'region', value: '拉古那' },
  { kind: 'region', value: '黑海岸' },
  { kind: 'region', value: '今州' },
  { kind: 'region', value: '七丘' },
  { kind: 'region', value: '梦州' },
];

export function createRadioHomeUI({ appEl, getCatalogState, catalogApi = defaultCatalogApi, coverUrl }) {
  const api = catalogApi || defaultCatalogApi;
  const g = (id) => appEl?.querySelector(`#${id}`) || null;
  const tagBarEl = g('homeTagQuickBar');
  const charSecEl = g('homeCharSection');
  const charShelfEl = g('homeCharShelf');
  const regionSecEl = g('homeRegionSection');
  const regionShelfEl = g('homeRegionShelf');
  const featSecEl = g('homeFeaturedSection');
  const featGridEl = g('homeFeaturedGrid');
  const recentSecEl = g('homeRecentSection');
  const recentShelfEl = g('homeRecentShelf');

  let cachedRecentTracks = [];

  const resolvePlaylists = (category) => resolvePlaylistsByCategory(api, getCatalogState, category);

  function buildQuickTags() {
    const facets = typeof api?.getTagFacets === 'function' ? (api.getTagFacets() || {}) : {};
    const avail = {
      vocal: new Set((facets.vocalTypes || []).map((x) => normalizeFacetItem(x)?.value).filter(Boolean)),
      role: new Set((facets.roles || []).map((x) => normalizeFacetItem(x)?.value).filter(Boolean)),
      mood: new Set((facets.moods || []).map((x) => normalizeFacetItem(x)?.value).filter(Boolean)),
      region: new Set((facets.regions || []).map((x) => normalizeFacetItem(x)?.value).filter(Boolean)),
    };

    const picked = [];
    const seen = new Set();
    const pushTag = (kind, value, label = value) => {
      const k = `${kind}:${value}`;
      if (!value || seen.has(k)) return;
      seen.add(k);
      picked.push({ kind, value, label });
    };

    for (const item of QUICK_TAG_PRIORITY) {
      const set = avail[item.kind];
      if (!set || set.size === 0 || set.has(item.value)) {
        if (item.kind === 'vocal' && !set?.size) {
          pushTag(item.kind, item.value);
        } else if (set?.has(item.value)) {
          pushTag(item.kind, item.value);
        }
      }
    }

    for (const raw of (facets.moods || [])) {
      const norm = normalizeFacetItem(raw);
      if (norm) pushTag('mood', norm.value, norm.label);
      if (picked.length >= 16) break;
    }
    return picked.slice(0, 16);
  }

  function renderQuickTags() {
    if (!tagBarEl) return;
    const tags = buildQuickTags();
    tagBarEl.innerHTML = tags.map((t) => {
      const extraCls = t.kind === 'vocal' ? (t.value === '人声' ? ' is-vocal' : ' is-inst') : (t.kind === 'role' ? ' is-role' : '');
      return `<button type="button" class="home-tag-pill${extraCls}" data-action="filter-by-tag"`
        + ` data-tag-kind="${escHtml(t.kind)}" data-tag-value="${escHtml(t.value)}">${escHtml(t.label)}</button>`;
    }).join('');
  }

  function renderShelfSection(sectionEl, containerEl, list, variant = 'shelf') {
    if (!sectionEl || !containerEl) return;
    const items = Array.isArray(list) ? list : [];
    sectionEl.hidden = items.length === 0;
    containerEl.innerHTML = items.map((pl) => renderPlaylistCard(pl, { coverUrl, variant })).join('');
  }

  function renderRecents(recents = []) {
    if (!recentSecEl || !recentShelfEl) return;
    const { trackById } = getCatalogState();
    const items = (Array.isArray(recents) ? recents : [])
      .map((id) => trackById.get(id))
      .filter(Boolean)
      .slice(0, 12);
    cachedRecentTracks = items;
    if (!items.length) {
      recentSecEl.hidden = true;
      recentShelfEl.innerHTML = '';
      return;
    }
    recentSecEl.hidden = false;
    recentShelfEl.innerHTML = items.map((tr) => `<div class="album-card h-shelf-card" data-track-id="${escHtml(tr.id)}" data-queue-source="home-recent">`
      + `<div class="album-cover-wrap"><img src="${escHtml(tr.cover ? coverUrl(tr.cover) : '')}" alt="" loading="lazy" decoding="async" /></div>`
      + `<div class="album-card-title">${escHtml(tr.title)}</div>`
      + `<div class="album-card-sub">${escHtml(tr.artist || '')}</div></div>`).join('');
  }

  function render(recents = []) {
    renderQuickTags();
    renderShelfSection(charSecEl, charShelfEl, resolvePlaylists('character'), 'shelf');
    renderShelfSection(regionSecEl, regionShelfEl, resolvePlaylists('region'), 'shelf');
    renderShelfSection(featSecEl, featGridEl, resolvePlaylists('featured'), 'grid');
    renderRecents(recents);
  }

  return {
    render,
    renderRecents,
    getRecentTracks: () => cachedRecentTracks.slice(),
  };
}
