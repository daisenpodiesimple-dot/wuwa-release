/**
 * @file radio-library-ui.js
 * @description 鸣潮先约电台主页/资料库/收藏/搜索/详情协调器（委托拆分模块，管理 Tab、详情栈与点击事件）
 */

import { getHostDoc } from '../core/host-env.js';
import * as defaultCatalogApi from '../core/radio-catalog.js';
import { DisposableStore, escHtml } from '../../../shared/utils/dom.js';
import {
  buildDetailViewHtml, renderAlbumCard, renderTrackRows,
  resolvePlaylistsByCategory, resolvePlaylistItem, resolvePlaylistTrackList,
} from './radio-track-renderer.js';
import { createRadioHomeUI } from './radio-home-ui.js';
import { createRadioSearchUI } from './radio-search-ui.js';

export function createRadioLibraryUI({ viewEl, appEl, audio, getCatalogState, catalogApi = defaultCatalogApi, utils, uiKit, callbacks = {} }) {
  const doc = getHostDoc() || appEl?.ownerDocument;
  const api = catalogApi || defaultCatalogApi;
  const store = new DisposableStore();
  const g = (id) => appEl?.querySelector(`#${id}`) || null;

  const tabViews = { home: g('tabHome'), library: g('tabLibrary'), favorites: g('tabFavorites'), search: g('tabSearch') };
  const viewsWrapEl = appEl?.querySelector('.am-views') || null;
  const tabBtns = Array.from(appEl?.querySelectorAll('.am-tab-btn[data-tab]') || []);
  const bottomNavEl = g('amBottomNav');
  const [libPlaylistCountEl, libAlbumCountEl, libSongCountEl, libRecentCountEl, libSourceStatusEl, libAlbumGridEl] = [
    g('libPlaylistCount'), g('libAlbumCount'), g('libSongCount'), g('libRecentCount'), g('libSourceStatus'), g('libraryAlbumGrid'),
  ];
  const [favCountSubEl, favPlayAllBtn, favShuffleBtn, favListEl] = [g('favoritesCountSub'), g('favPlayAllBtn'), g('favShuffleBtn'), g('favoritesList')];
  const [searchInputEl, searchClearBtn] = [g('searchInput'), g('searchClearBtn')];
  const [detailViewEl, detailAmbientEl, detailHeroEl, detailTrackListEl] = [
    g('albumDetailView'), g('detailAmbient'), g('detailHero'), g('detailTrackList'),
  ];

  let [activeTab, detailContext, detailStack, detailVocalFilter] = ['home', null, [], ''];
  let [detailAmbientSeq, detailAnimTimer] = [0, null];
  const favorites = utils.loadFavorites();
  let recents = utils.loadRecents();

  const coverUrl = (path) => (path ? utils.resolveAssetUrl(path) : '');
  const isDetailOpen = () => Boolean(detailViewEl?.classList.contains('open'));
  const trackVocalType = (tr) => String(tr?.vocalType || (tr?.hasLyrics ? '人声' : '纯音乐'));
  const clearDetailAnimTimer = () => { if (detailAnimTimer) { clearTimeout(detailAnimTimer); detailAnimTimer = null; } };
  const resetViewsScroll = () => { if (viewsWrapEl) viewsWrapEl.scrollLeft = 0; };
  store.add(clearDetailAnimTimer);

  function playTracks(tracks, shuffleMode = false) {
    if (!tracks.length) return;
    audio.shuffle = shuffleMode;
    audio.setQueue(tracks, shuffleMode ? Math.floor(Math.random() * tracks.length) : 0, true);
  }

  const homeUI = createRadioHomeUI({ appEl, getCatalogState, catalogApi: api, coverUrl });
  const searchUI = createRadioSearchUI({
    appEl, audio, getCatalogState, catalogApi: api, favorites, uiKit, coverUrl,
    callbacks: { onPlayList: (list, shuf) => playTracks(list, shuf) },
  });

  function getFavoriteTracks() {
    const { trackById } = getCatalogState();
    const out = [];
    for (const id of favorites) {
      const tr = trackById.get(id);
      if (tr) out.push(tr);
    }
    return out;
  }

  function getRawDetailTracks() {
    if (!detailContext) return [];
    const { tracks, albumById, trackById } = getCatalogState();
    if (detailContext.type === 'album') return albumById.get(detailContext.albumId)?.tracks || [];
    if (detailContext.type === 'playlist') return resolvePlaylistTrackList(api, getCatalogState, detailContext.playlistId);
    if (detailContext.kind === 'recent') return recents.map((id) => trackById.get(id)).filter(Boolean);
    if (detailContext.kind === 'favorites') return getFavoriteTracks();
    return detailContext.kind === 'all-songs' ? tracks : [];
  }

  function getDetailTracks() {
    const list = getRawDetailTracks();
    return detailVocalFilter ? list.filter((tr) => trackVocalType(tr) === detailVocalFilter) : list;
  }

  function renderLibrary() {
    const state = getCatalogState();
    if (libPlaylistCountEl) libPlaylistCountEl.textContent = `${resolvePlaylistsByCategory(api, getCatalogState).length} 个`;
    if (libAlbumCountEl) libAlbumCountEl.textContent = `${state.albums.length} 张`;
    if (libSongCountEl) libSongCountEl.textContent = `${state.tracks.length} 首`;
    if (libRecentCountEl) libRecentCountEl.textContent = `${recents.length} 首`;
    if (libSourceStatusEl) libSourceStatusEl.textContent = state.isRefreshing ? '同步曲库中' : (state.remoteTrackCount > 0 ? '云端曲库' : '先约频道');
    if (libAlbumGridEl) libAlbumGridEl.innerHTML = state.albums.map((a) => renderAlbumCard(a, { coverUrl })).join('');
  }

  function renderFavorites() {
    const favTracks = getFavoriteTracks();
    if (favCountSubEl) favCountSubEl.textContent = `${favTracks.length} 首已收藏`;
    if (!favListEl) return;
    favListEl.innerHTML = favTracks.length
      ? renderTrackRows(favTracks, {
        showAlbum: true, numbered: true, favorites,
        currentTrackId: audio.getCurrentTrack()?.id || '', isPlaying: audio.isPlaying,
        coverUrl, getStarSvg: uiKit.getStarSvg, catalogApi: api,
      })
      : '<div class="empty-state"><div class="empty-state-title">暂无收藏歌曲</div><div class="empty-state-desc">播放时点击星标，即可将喜欢的曲目加入这里。</div></div>';
  }

  function setDetailAmbient(id, coverPath) {
    const seq = ++detailAmbientSeq;
    if (!detailAmbientEl) return;
    if (!id || !coverPath) { detailAmbientEl.classList.remove('is-active'); detailAmbientEl.style.backgroundImage = ''; return; }
    const cov = coverUrl(coverPath);
    const applyBg = (bg) => {
      if (seq !== detailAmbientSeq || !detailAmbientEl) return;
      if (!bg) { detailAmbientEl.classList.remove('is-active'); return; }
      detailAmbientEl.style.backgroundImage = /^url\(/i.test(bg) ? bg : `url("${String(bg).replace(/"/g, '\\"')}")`;
      detailAmbientEl.classList.add('is-active');
    };
    const syncBg = utils.getSyncBlurredBg(id, cov);
    if (syncBg) applyBg(syncBg);
    else detailAmbientEl.classList.remove('is-active');
    utils.getBlurredBg(id, cov, applyBg);
  }

  function resolveDetailHeaderTitle() {
    if (!detailContext) return '先约电台';
    if (detailContext.type === 'album') {
      const alb = getCatalogState().albumById.get(detailContext.albumId);
      return alb?.title || alb?.name || '专辑详情';
    }
    if (detailContext.type === 'playlist') return resolvePlaylistItem(api, getCatalogState, detailContext.playlistId)?.title || '歌单详情';
    return detailContext.title || '曲目列表';
  }

  function renderDetailContent() {
    if (!detailContext || !detailHeroEl || !detailTrackListEl) return;
    const { albums, albumById } = getCatalogState();
    const album = detailContext.type === 'album' ? albumById.get(detailContext.albumId) : null;
    const playlist = detailContext.type === 'playlist' ? resolvePlaylistItem(api, getCatalogState, detailContext.playlistId) : null;
    if ((detailContext.type === 'album' && !album) || (detailContext.type === 'playlist' && !playlist)) { closeDetail(); return; }
    const catNames = { character: '角色合集', region: '地区漫游', featured: '标签精选' };
    const cats = detailContext.category ? [detailContext.category] : ['character', 'region', 'featured'];
    const playlistsByCat = detailContext.kind === 'playlists'
      ? cats.map((cat) => ({ cat, title: catNames[cat] || '歌单', items: resolvePlaylistsByCategory(api, getCatalogState, cat) })).filter((gItem) => gItem.items.length > 0)
      : [];

    const view = buildDetailViewHtml({
      detailContext, album, playlist, rawTracks: getRawDetailTracks(), tracks: getDetailTracks(),
      albums, playlistsByCat, vocalFilter: detailVocalFilter, getVocalFn: trackVocalType, uiKit, coverUrl,
      rowOpts: { favorites, currentTrackId: audio.getCurrentTrack()?.id || '', isPlaying: audio.isPlaying, coverUrl, getStarSvg: uiKit.getStarSvg, catalogApi: api },
    });
    setDetailAmbient(view.ambientId, view.ambientCover);
    detailHeroEl.innerHTML = view.heroHtml;
    detailTrackListEl.innerHTML = view.listHtml;
  }

  function playDetailTransition(cls) {
    if (!detailViewEl || !cls) return;
    clearDetailAnimTimer();
    detailViewEl.classList.remove('is-push-in', 'is-pop-back');
    void detailViewEl.offsetWidth;
    detailViewEl.classList.add(cls);
    detailAnimTimer = setTimeout(() => { detailAnimTimer = null; detailViewEl?.classList.remove('is-push-in', 'is-pop-back'); }, 320);
  }

  function openDetail(ctx, { push = false } = {}) {
    if (!detailViewEl) return;
    const wasOpen = isDetailOpen();
    resetViewsScroll();
    if (push && detailContext) detailStack.push({ ctx: detailContext, vocalFilter: detailVocalFilter });
    else if (!push) detailStack = [];
    detailVocalFilter = '';
    detailContext = ctx;
    renderDetailContent();
    const scrollBox = detailViewEl.querySelector('.detail-scroll');
    if (scrollBox) scrollBox.scrollTop = 0;
    detailViewEl.classList.add('open');
    viewEl?.classList.add('fx-radio-detail-open');
    if (wasOpen) playDetailTransition('is-push-in');
    callbacks.onHeaderTitleChange?.(resolveDetailHeaderTitle());
  }

  function closeDetail(forceRoot = false) {
    resetViewsScroll();
    if (!forceRoot && detailStack.length > 0) {
      const prev = detailStack.pop();
      detailContext = prev.ctx;
      detailVocalFilter = prev.vocalFilter || '';
      renderDetailContent();
      const scrollBox = detailViewEl?.querySelector('.detail-scroll');
      if (scrollBox) scrollBox.scrollTop = 0;
      playDetailTransition('is-pop-back');
      callbacks.onHeaderTitleChange?.(resolveDetailHeaderTitle());
      return;
    }
    const wasOpen = Boolean(detailContext || isDetailOpen());
    clearDetailAnimTimer();
    detailViewEl?.classList.remove('is-push-in', 'is-pop-back');
    detailStack = [];
    detailContext = null;
    detailVocalFilter = '';
    setDetailAmbient('', '');
    detailViewEl?.classList.remove('open');
    viewEl?.classList.remove('fx-radio-detail-open');
    resetViewsScroll();
    if (wasOpen) callbacks.onHeaderTitleChange?.('先约电台');
    callbacks.onScrollTop?.(tabViews[activeTab]?.scrollTop || 0);
  }

  function switchTab(nextTab) {
    if (!tabViews[nextTab]) return;
    activeTab = nextTab;
    closeDetail(true);
    Object.keys(tabViews).forEach((k) => tabViews[k]?.classList.toggle('active', k === nextTab));
    tabBtns.forEach((btn) => btn.classList.toggle('active', btn.getAttribute('data-tab') === nextTab));
    resetViewsScroll();
    callbacks.onScrollTop?.(tabViews[nextTab]?.scrollTop || 0);
    callbacks.onTabChange?.(nextTab);
  }

  function openTagSearch({ kind, value }) {
    if (!value) return;
    switchTab('search');
    searchUI.applyTagFilter({ kind, value });
    resetViewsScroll();
    if (tabViews.search) tabViews.search.scrollTop = 0;
  }

  function toggleFavorite(trackId) {
    if (!trackId) return false;
    const added = !favorites.has(trackId);
    if (added) favorites.add(trackId); else favorites.delete(trackId);
    utils.saveFavorites(favorites);
    appEl?.querySelectorAll('.track-fav-btn[data-fav-id]').forEach((btn) => {
      if (btn.getAttribute('data-fav-id') !== trackId) return;
      btn.classList.toggle('active', added);
      btn.innerHTML = uiKit.getStarSvg(added);
    });
    renderFavorites();
    callbacks.onFavoritesChange?.(trackId, added);
    return added;
  }

  function refreshPlayingState() {
    const curId = audio.getCurrentTrack()?.id || '';
    const eqHtml = `<span class="mini-eq${audio.isPlaying ? '' : ' paused'}"><span></span><span></span><span></span></span>`;
    appEl?.querySelectorAll('.track-row[data-track-id]').forEach((row) => {
      const match = row.getAttribute('data-track-id') === curId;
      row.classList.toggle('playing', match);
      const numEl = row.querySelector('.track-row-num');
      if (numEl) numEl.innerHTML = match ? eqHtml : escHtml(numEl.getAttribute('data-orig-num') || '');
    });
  }

  function bindEvents() {
    store.listen(bottomNavEl, 'click', (e) => {
      const tab = e.target?.closest?.('[data-tab]')?.getAttribute('data-tab');
      if (tab) switchTab(tab);
    });
    store.listen(favPlayAllBtn, 'click', () => playTracks(getFavoriteTracks(), false));
    store.listen(favShuffleBtn, 'click', () => playTracks(getFavoriteTracks(), true));
    store.listen(searchInputEl, 'input', () => searchUI.render());
    store.listen(searchClearBtn, 'click', () => {
      if (searchInputEl) { searchInputEl.value = ''; searchInputEl.focus(); }
      searchUI.render();
    });

    store.listen(viewsWrapEl, 'click', (e) => {
      const target = e.target;
      const favBtn = target?.closest?.('.track-fav-btn[data-fav-id]');
      if (favBtn) { e.stopPropagation(); toggleFavorite(favBtn.getAttribute('data-fav-id')); return; }

      const actionEl = target?.closest?.('[data-action]');
      const act = actionEl?.getAttribute('data-action');
      if (act === 'filter-by-tag') {
        e.stopPropagation();
        openTagSearch({ kind: actionEl.getAttribute('data-tag-kind') || '', value: actionEl.getAttribute('data-tag-value') || '' });
        return;
      }
      if (act === 'open-all-playlists') {
        const cat = actionEl.getAttribute('data-category') || '';
        openDetail({ type: 'collection', kind: 'playlists', category: cat, title: cat === 'character' ? '角色合集' : '默认歌单' });
        return;
      }
      if (act === 'detail-play-all') { playTracks(getDetailTracks(), false); return; }
      if (act === 'detail-shuffle') { playTracks(getDetailTracks(), true); return; }
      if (act === 'detail-vocal-filter') { detailVocalFilter = actionEl.getAttribute('data-vocal') || ''; renderDetailContent(); return; }
      if (act && searchUI.handleAction(act, actionEl)) return;

      const cat = target?.closest?.('[data-cat]')?.getAttribute('data-cat');
      const catTitles = { playlists: '默认歌单', albums: '原声专辑', 'all-songs': '全部歌曲', recent: '最近播放' };
      if (cat && catTitles[cat]) { openDetail({ type: 'collection', kind: cat, title: catTitles[cat] }); return; }

      const trackEl = target?.closest?.('[data-track-id]');
      if (trackEl) {
        const tid = trackEl.getAttribute('data-track-id');
        let customQueue = null;
        if (trackEl.closest('#favoritesList')) customQueue = getFavoriteTracks();
        else if (trackEl.closest('#detailTrackList')) customQueue = getDetailTracks();
        else if (trackEl.closest('#searchResults')) customQueue = searchUI.getResultTracks();
        else if (trackEl.closest('#homeRecentShelf')) customQueue = homeUI.getRecentTracks();
        callbacks.onPlayTrackRequest?.(tid, customQueue?.length ? customQueue : null);
        return;
      }

      const playlistId = target?.closest?.('[data-playlist-id]')?.getAttribute('data-playlist-id');
      if (playlistId) { openDetail({ type: 'playlist', playlistId }, { push: isDetailOpen() }); return; }

      const albumId = target?.closest?.('[data-album-id]')?.getAttribute('data-album-id');
      if (albumId) openDetail({ type: 'album', albumId }, { push: isDetailOpen() });
    });

    Object.values(tabViews).forEach((el) => {
      if (!el) return;
      store.listen(el, 'scroll', () => {
        if (el.classList.contains('active') && !isDetailOpen()) callbacks.onScrollTop?.(el.scrollTop);
      }, { passive: true });
    });
  }

  function refreshAll() {
    homeUI.render(recents);
    renderLibrary();
    renderFavorites();
    searchUI.render();
    if (isDetailOpen()) renderDetailContent();
  }

  bindEvents();
  refreshAll();

  return {
    switchTab, getActiveTab: () => activeTab, openTagSearch,
    focusSearchInput: () => { try { searchInputEl?.focus?.(); } catch { /* ignore */ } },
    openAlbum: (albumId) => albumId && openDetail({ type: 'album', albumId }),
    openPlaylist: (playlistId) => playlistId && openDetail({ type: 'playlist', playlistId }),
    closeDetail: (forceRoot = false) => closeDetail(Boolean(forceRoot)), isDetailOpen,
    isFavorite: (id) => favorites.has(id), toggleFavorite,
    recordRecent: (trackId) => {
      if (!trackId) return;
      recents = utils.pushRecent(trackId);
      if (libRecentCountEl) libRecentCountEl.textContent = `${recents.length} 首`;
      homeUI.renderRecents(recents);
      if (detailContext?.kind === 'recent') renderDetailContent();
    },
    refreshFavorites: renderFavorites, refreshPlayingState, refreshAll, updateCatalog: refreshAll,
    destroy: () => {
      clearDetailAnimTimer();
      if (doc && searchInputEl === doc.activeElement) searchInputEl.blur?.();
      store.dispose();
    },
  };
}
