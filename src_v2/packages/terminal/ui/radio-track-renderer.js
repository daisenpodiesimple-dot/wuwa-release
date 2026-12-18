/**
 * @file radio-track-renderer.js
 * @description 先约电台共用曲目、歌单、专辑、详情视图与可见标签微胶囊渲染器（纯模板输出，零内联事件）
 */

import { escHtml } from '../../../shared/utils/dom.js';
import * as defaultCatalogApi from '../core/radio-catalog.js';
import { EMPTY_CREST_SVG } from './kit/list-widgets.js';
const EMPTY_MARK_HTML = `<div class="fx-empty-mark-wrap" aria-hidden="true">${EMPTY_CREST_SVG}</div>`;

export const RADIO_TRACK_BATCH_SIZE = 45;

const TAG_KIND_CLASS = {
  vocal: 'rt-tag-vocal', inst: 'rt-tag-inst', theme: 'rt-tag-theme', story: 'rt-tag-story',
  char: 'rt-tag-char', mood: 'rt-tag-mood', region: 'rt-tag-meta', version: 'rt-tag-meta',
};

/** 格式化版本号展示文本 */
export function formatVersionLabel(ver) {
  const raw = String(ver || '').trim();
  if (!raw) return '';
  return /版本$/.test(raw) ? raw : `${raw}版本`;
}

/** 归一化分面项（兼容字符串与 { value, label, count } 对象） */
export function normalizeFacetItem(item, kind = '') {
  const isObj = Boolean(item && typeof item === 'object');
  const value = String(isObj ? (item.value ?? item.label ?? item.name ?? '') : (item || '')).trim();
  if (!value) return null;
  const rawLabel = isObj ? (String(item.label ?? item.name ?? value).trim() || value) : value;
  return {
    value,
    label: kind === 'version' ? formatVersionLabel(rawLabel) : rawLabel,
    count: isObj ? (Number(item.count) || 0) : 0,
  };
}

/** 解析曲目可见标签列表（优先调用 catalogApi.getTrackDisplayTags，兼容旧版数据） */
export function resolveTrackDisplayTags(track, catalogApi = defaultCatalogApi) {
  if (!track) return [];
  const api = catalogApi || defaultCatalogApi;
  if (typeof api?.getTrackDisplayTags === 'function') {
    try {
      const apiTags = api.getTrackDisplayTags(track);
      if (Array.isArray(apiTags) && apiTags.length > 0) {
        return apiTags.filter((t) => t && t.label && t.kind);
      }
    } catch { /* fallback below */ }
  }
  const out = [];
  const vocal = String(track.vocalType || (track.hasLyrics ? '人声' : '纯音乐')).trim();
  if (vocal) out.push({ label: vocal, kind: 'vocal', value: vocal });

  const chars = Array.isArray(track.characters) && track.characters.length
    ? track.characters.filter(Boolean)
    : (track.character ? [track.character] : []);
  const storyChars = Array.isArray(track.storyCharacters) ? track.storyCharacters.filter(Boolean) : [];
  const isTheme = typeof track.isCharacterTheme === 'boolean'
    ? track.isCharacterTheme
    : (chars.length > 0 && storyChars.length === 0);

  if (isTheme) {
    out.push({ label: '角色曲', kind: 'role', value: '角色曲' });
    chars.forEach((c) => out.push({ label: c, kind: 'char', value: c }));
  } else if (storyChars.length > 0) {
    out.push({ label: '剧情相关', kind: 'role', value: '剧情相关' });
    storyChars.forEach((c) => out.push({ label: c, kind: 'char', value: c }));
  }

  const moods = Array.isArray(track.tags) && track.tags.length
    ? track.tags
    : (Array.isArray(track.scenes) ? track.scenes : []);
  for (const m of moods) {
    if (m) out.push({ label: String(m), kind: 'mood', value: String(m) });
  }
  if (track.region) out.push({ label: String(track.region), kind: 'region', value: String(track.region) });
  if (track.version) out.push({ label: formatVersionLabel(track.version), kind: 'version', value: String(track.version) });
  return out;
}

/** 挑选标签微胶囊语义样式类 */
export function getTagChipClass(tag) {
  if (!tag) return 'rt-tag-mood';
  if (tag.kind === 'vocal') return tag.value === '人声' ? TAG_KIND_CLASS.vocal : TAG_KIND_CLASS.inst;
  if (tag.kind === 'role') return tag.value === '角色曲' ? TAG_KIND_CLASS.theme : TAG_KIND_CLASS.story;
  return TAG_KIND_CLASS[tag.kind] || TAG_KIND_CLASS.mood;
}

/** 渲染可点击标签微胶囊串 */
export function renderTagChips(tags, { maxCount = 8, chipClass = 'rt-tag-chip' } = {}) {
  const list = Array.isArray(tags) ? tags.slice(0, maxCount) : [];
  if (!list.length) return '';
  return list.map((t) => {
    const cls = getTagChipClass(t);
    return `<button type="button" class="${chipClass} ${cls}" data-action="filter-by-tag"`
      + ` data-tag-kind="${escHtml(t.kind)}" data-tag-value="${escHtml(t.value)}">${escHtml(t.label)}</button>`;
  }).join('');
}

/** 格式化原专辑副标题（绝不输出 undefined） */
export function formatAlbumSubtitle(album) {
  if (!album) return '鸣潮原声';
  const ver = album.version ? formatVersionLabel(album.version) : '';
  const region = album.region ? String(album.region).trim() : '';
  const artist = album.artist ? String(album.artist).trim() : '';
  const parts = [];
  if (ver) parts.push(ver);
  if (region) parts.push(region);
  else if (artist) parts.push(artist);
  return parts.join(' · ') || '鸣潮原声';
}

/** 渲染 1:1 原声专辑卡片 */
export function renderAlbumCard(album, { coverUrl, shelf = false } = {}) {
  const title = album?.title || album?.name || '未命名专辑';
  const img = escHtml(album?.cover ? coverUrl(album.cover) : '');
  const cls = shelf ? 'album-card h-shelf-card' : 'album-card';
  const count = Number(album?.trackCount ?? album?.tracks?.length) || 0;
  return `<div class="${cls}" data-album-id="${escHtml(album.id)}">`
    + `<div class="album-cover-wrap"><img src="${img}" alt="" loading="lazy" decoding="async" />`
    + `<span class="album-count-pill">${count} 首</span></div>`
    + `<div class="album-card-title">${escHtml(title)}</div>`
    + `<div class="album-card-sub">${escHtml(formatAlbumSubtitle(album))}</div></div>`;
}

/** 渲染 1:1 默认歌单卡片（角色合集 / 地区漫游 / 标签精选） */
export function renderPlaylistCard(playlist, { coverUrl, variant = 'shelf' } = {}) {
  if (!playlist) return '';
  const img = escHtml(playlist.cover ? coverUrl(playlist.cover) : '');
  const count = Number(playlist.trackCount ?? playlist.trackIds?.length) || 0;
  const sub = playlist.subtitle ? String(playlist.subtitle).trim() : (count ? `${count} 首歌曲` : '');
  const cls = variant === 'grid' ? 'playlist-card is-grid' : 'playlist-card h-shelf-card';
  return `<div class="${cls}" data-playlist-id="${escHtml(playlist.id)}">`
    + `<div class="playlist-cover-wrap"><img src="${img}" alt="" loading="lazy" decoding="async" />`
    + (count > 0 ? `<span class="album-count-pill">${count} 首</span>` : '')
    + `</div>`
    + `<div class="album-card-title">${escHtml(playlist.title || '')}</div>`
    + (sub ? `<div class="album-card-sub">${escHtml(sub)}</div>` : '')
    + `</div>`;
}

/** 渲染带可见微胶囊标签的歌曲列表行 */
export function renderTrackRows(tracks, opts = {}) {
  const {
    numbered = false,
    showAlbum = false,
    favorites = new Set(),
    currentTrackId = '',
    isPlaying = false,
    coverUrl = (p) => p,
    getStarSvg = () => '',
    catalogApi = defaultCatalogApi,
    maxTags = 7,
    startIndex = 0,
  } = opts;
  const list = Array.isArray(tracks) ? tracks : [];
  const eqHtml = `<span class="mini-eq${isPlaying ? '' : ' paused'}"><span></span><span></span><span></span></span>`;

  return list.map((tr, i) => {
    const playing = tr.id === currentTrackId;
    const fav = favorites.has(tr.id);
    const origNum = numbered ? startIndex + i + 1 : (tr.trackNumber || tr.index || startIndex + i + 1);
    const albumName = tr.albumTitle || tr.originalAlbum || '';
    const artistText = String(tr.artist || '').trim();
    const subText = showAlbum && albumName
      ? (artistText ? `${artistText} · ${albumName}` : albumName)
      : artistText;
    const tags = resolveTrackDisplayTags(tr, catalogApi);
    const tagsHtml = tags.length ? `<div class="track-row-tags">${renderTagChips(tags, { maxCount: maxTags })}</div>` : '';

    return `<div class="track-row${playing ? ' playing' : ''}" data-track-id="${escHtml(tr.id)}">`
      + `<span class="track-row-num" data-orig-num="${origNum}">${playing ? eqHtml : origNum}</span>`
      + `<img class="track-row-thumb" src="${escHtml(coverUrl(tr.cover))}" alt="" loading="lazy" decoding="async" />`
      + `<div class="track-row-info"><div class="track-row-title">${escHtml(tr.title)}</div>`
      + (subText ? `<div class="track-row-artist">${escHtml(subText)}</div>` : '')
      + `${tagsHtml}</div>`
      + `<button type="button" class="track-fav-btn${fav ? ' active' : ''}" data-fav-id="${escHtml(tr.id)}" aria-label="收藏">${getStarSvg(fav)}</button></div>`;
  }).join('');
}

/** 渲染详情页内人声/纯音乐筛选胶囊 */
export function renderDetailVocalFilter(rawTracks, activeVocal = '', getVocalFn) {
  const types = Array.from(new Set((rawTracks || []).map(getVocalFn).filter(Boolean)));
  if (types.length < 2) return '';
  return `<div class="detail-filter-bar">`
    + `<button type="button" class="detail-filter-pill${!activeVocal ? ' active' : ''}" data-action="detail-vocal-filter" data-vocal="">全部</button>`
    + types.map((v) => `<button type="button" class="detail-filter-pill${activeVocal === v ? ' active' : ''}" data-action="detail-vocal-filter" data-vocal="${escHtml(v)}">${escHtml(v)}</button>`).join('')
    + `</div>`;
}

/** 构建详情页顶部 Hero 与列表 HTML */
export function buildDetailViewHtml({ detailContext, album, playlist, rawTracks, tracks, albums, playlistsByCat, vocalFilter, getVocalFn, uiKit, coverUrl, rowOpts, initialLimit = 0 }) {
  const pills = `<div class="action-pill-row" style="width:100%;margin-top:14px;"><button type="button" class="am-pill-btn primary" data-action="detail-play-all">${uiKit.ICONS.play}<span>播放全部</span></button><button type="button" class="am-pill-btn" data-action="detail-shuffle">${uiKit.ICONS.shuffle}<span>随机播放</span></button></div>`;

  if ((detailContext.type === 'album' && album) || (detailContext.type === 'playlist' && playlist)) {
    const isAlbum = detailContext.type === 'album';
    const item = isAlbum ? album : playlist;
    const safeRaw = isAlbum ? (Array.isArray(rawTracks) ? rawTracks : (album.tracks || [])) : rawTracks;
    const safeTracks = isAlbum ? (Array.isArray(tracks) ? tracks : safeRaw) : tracks;
    const shownTracks = initialLimit > 0 ? safeTracks.slice(0, initialLimit) : safeTracks;
    const subtitle = isAlbum ? formatAlbumSubtitle(album) : (playlist.subtitle || '');
    return {
      ambientId: item.id,
      ambientCover: item.cover,
      heroHtml: `<img class="detail-cover" src="${escHtml(coverUrl(item.cover))}" alt="" loading="lazy" decoding="async" />`
        + `<div class="detail-title">${escHtml(item.title || item.name || '')}</div>`
        + (subtitle ? `<div class="detail-subtitle">${escHtml(subtitle)}</div>` : '')
        + `<div class="detail-meta">${safeTracks.length} 首歌曲</div>`
        + renderDetailVocalFilter(safeRaw, vocalFilter, getVocalFn) + (safeTracks.length ? pills : ''),
      listHtml: safeTracks.length
        ? renderTrackRows(shownTracks, isAlbum ? rowOpts : { ...rowOpts, showAlbum: true, numbered: true })
        : `<div class="empty-state">${EMPTY_MARK_HTML}<div class="empty-state-title">暂无符合条件的歌曲</div></div>`,
    };
  }
  if (detailContext.kind === 'playlists') {
    const groups = playlistsByCat || [];
    const total = groups.reduce((acc, grp) => acc + grp.items.length, 0);
    return {
      ambientId: '',
      ambientCover: '',
      heroHtml: `<div class="detail-title">${escHtml(detailContext.title || '默认歌单')}</div><div class="detail-meta">${total} 个歌单</div>`,
      listHtml: groups.length
        ? groups.map((grp) => (groups.length > 1 ? `<div class="detail-group-title">${escHtml(grp.title)}</div>` : '')
          + `<div class="album-grid">${grp.items.map((pl) => renderPlaylistCard(pl, { coverUrl, variant: 'grid' })).join('')}</div>`).join('')
        : `<div class="empty-state">${EMPTY_MARK_HTML}<div class="empty-state-title">暂无歌单</div></div>`,
    };
  }
  if (detailContext.kind === 'albums') {
    return {
      ambientId: '',
      ambientCover: '',
      heroHtml: `<div class="detail-title">原声专辑</div><div class="detail-meta">${albums.length} 张专辑</div>`,
      listHtml: `<div class="album-grid">${albums.map((a) => renderAlbumCard(a, { coverUrl })).join('')}</div>`,
    };
  }
  const filterHtml = detailContext.kind === 'all-songs' ? renderDetailVocalFilter(rawTracks, vocalFilter, getVocalFn) : '';
  const shownTracks = initialLimit > 0 ? tracks.slice(0, initialLimit) : tracks;
  return {
    ambientId: '',
    ambientCover: '',
    heroHtml: `<div class="detail-title">${escHtml(detailContext.title || '曲目列表')}</div><div class="detail-meta">${tracks.length} 首歌曲</div>${filterHtml}${tracks.length ? pills : ''}`,
    listHtml: tracks.length
      ? renderTrackRows(shownTracks, { ...rowOpts, showAlbum: true, numbered: true })
      : `<div class="empty-state">${EMPTY_MARK_HTML}<div class="empty-state-title">暂无记录</div></div>`,
  };
}

function findTrackRowsById(appEl, id) {
  if (!appEl || !id) return [];
  const esc = typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
    ? CSS.escape(id)
    : String(id).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  return appEl.querySelectorAll(`.track-row[data-track-id="${esc}"]`);
}

function applyRowPlayingState(row, active, paused) {
  row.classList.toggle('playing', active);
  const numEl = row.querySelector('.track-row-num');
  if (!numEl) return;
  if (!active) {
    numEl.textContent = numEl.getAttribute('data-orig-num') || '';
    return;
  }
  const eqEl = numEl.querySelector('.mini-eq');
  if (eqEl) eqEl.classList.toggle('paused', paused);
  else numEl.innerHTML = `<span class="mini-eq${paused ? ' paused' : ''}"><span></span><span></span><span></span></span>`;
}

/** O(1) 仅更新上一首与当前播放行的播放态与动效图标 */
export function syncTrackRowsPlayingState(appEl, prevTrackId, curTrackId, isPlaying) {
  const paused = !isPlaying;
  if (prevTrackId && prevTrackId !== curTrackId) {
    findTrackRowsById(appEl, prevTrackId).forEach((row) => applyRowPlayingState(row, false, paused));
  }
  if (curTrackId) {
    findTrackRowsById(appEl, curTrackId).forEach((row) => applyRowPlayingState(row, true, paused));
  }
}

/** 解析指定分类的歌单列表 */
export function resolvePlaylistsByCategory(api, getCatalogState, category) {
  if (typeof api?.getPlaylists === 'function') {
    try { const list = api.getPlaylists(category); if (Array.isArray(list)) return list; } catch { /* ignore */ }
  }
  const all = Array.isArray(getCatalogState?.()?.playlists) ? getCatalogState().playlists : [];
  return category ? all.filter((p) => p?.category === category || p?.kind === category) : all;
}

/** 按 ID 查找歌单对象 */
export function resolvePlaylistItem(api, getCatalogState, id) {
  if (!id) return null;
  if (typeof api?.getPlaylistById === 'function') {
    try { const hit = api.getPlaylistById(id); if (hit) return hit; } catch { /* ignore */ }
  }
  return resolvePlaylistsByCategory(api, getCatalogState).find((p) => p?.id === id) || null;
}

/** 解析歌单关联曲目列表 */
export function resolvePlaylistTrackList(api, getCatalogState, id) {
  if (!id) return [];
  if (typeof api?.getPlaylistTracks === 'function') {
    try { const list = api.getPlaylistTracks(id); if (Array.isArray(list)) return list; } catch { /* ignore */ }
  }
  const pl = resolvePlaylistItem(api, getCatalogState, id);
  const { trackById } = getCatalogState();
  return (pl?.trackIds || []).map((tid) => trackById.get(tid)).filter(Boolean);
}

const QUEUE_BARS_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><line x1="4" y1="7" x2="20" y2="7"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="17" x2="20" y2="17"/></svg>';

/** 渲染播放队列列表 HTML */
export function renderQueueRowsHtml(list, currentIndex, isPlaying, resolveAssetUrl) {
  const eqHtml = `<span class="mini-eq${isPlaying ? '' : ' paused'}"><span></span><span></span><span></span></span>`;
  return (list || []).map((tr, idx) => {
    const isCur = idx === currentIndex;
    return `<div class="queue-item${isCur ? ' current' : ''}" data-index="${idx}">`
      + `<img src="${escHtml(tr.cover ? resolveAssetUrl(tr.cover) : '')}" alt="" loading="lazy" decoding="async" />`
      + `<div class="queue-item-meta"><div class="queue-item-title">${escHtml(tr.title)}</div>`
      + `<div class="queue-item-artist">${escHtml(tr.artist || '')}</div></div>`
      + `<span class="queue-item-tail" aria-hidden="true">${isCur ? eqHtml : QUEUE_BARS_SVG}</span></div>`;
  }).join('');
}

/** 创建封面双击星标粒子爆裂动画节点（并纳管清理定时器） */
export function spawnFavBurstDom({ coverCardEl, doc, starFilledSvg, scale = 1, added, clientX, clientY, burstTimers }) {
  if (!coverCardEl || !doc) return;
  const r = coverCardEl.getBoundingClientRect();
  const sparks = Array.from({ length: 6 }, (_, i) =>
    `<span class="np-fav-spark" style="--sx:${Math.round(Math.cos((i * Math.PI) / 3) * 40)}px;--sy:${Math.round(Math.sin((i * Math.PI) / 3) * 40)}px;"></span>`).join('');
  const burst = doc.createElement('div');
  burst.className = `np-fav-burst${added ? ' added' : ''}`;
  burst.style.left = `${(clientX ? (clientX - r.left) / scale : r.width / (2 * scale)).toFixed(1)}px`;
  burst.style.top = `${(clientY ? (clientY - r.top) / scale : r.height / (2 * scale)).toFixed(1)}px`;
  burst.innerHTML = starFilledSvg + sparks;
  coverCardEl.appendChild(burst);
  const tid = setTimeout(() => { burstTimers?.delete?.(tid); burst.remove(); }, 700);
  burstTimers?.add?.(tid);
}

const NP_ELEMENT_IDS = [
  'miniPlayer', 'miniCover', 'miniTitle', 'miniArtist', 'miniPlayBtn', 'miniNextBtn', 'npGrabberZone', 'npCompactCover', 'npCompactMeta', 'npCompactTitle',
  'npCompactArtist', 'npCompactFavBtn', 'npCompactMoreBtn', 'npCoverCard', 'npCoverPrevImg', 'npCoverImg', 'npFullbleedPrevImg', 'npFullbleedImg', 'npAmbient1', 'npAmbient2',
  'npLyricsStage', 'npLyricsScroll', 'npQueueStage', 'npQueueScroll', 'npQueueShuffleBtn', 'npQueueRepeatBtn', 'npQueueRepeatLabel', 'npQueueSubtitle', 'npQueueList',
  'npTitle', 'npArtist', 'npTagRow', 'npFavBtn', 'npMoreBtn', 'npProgressTrack', 'npProgressBuffered', 'npProgressFill',
  'npTimeElapsed', 'npTimeRemaining', 'npPrevBtn', 'npPlayBtn', 'npNextBtn', 'npLowerDeck', 'npVolMuteBtn', 'npVolumeTrack',
  'npVolumeFill', 'npVolMaxBtn', 'npLyricsToggleBtn', 'npFullcoverToggleBtn', 'npQueueToggleBtn', 'npMoreBackdrop', 'npMorePopover',
];
const REPEAT_LABELS = { all: '列表循环', one: '单曲循环', off: '顺序播放' };

/** 批量索引 Now Playing 视图 DOM 引用 */
export function queryNpElements(appEl) {
  const els = Object.create(null);
  for (const id of NP_ELEMENT_IDS) els[id] = appEl?.querySelector(`#${id}`) || null;
  return els;
}

/** 渲染播放队列头部状态、曲目列表与当前曲目定位 */
export function renderQueuePanelDom({ els, audio, resolveAssetUrl, scrollCurrentIntoView = false }) {
  const list = audio.queue || [];
  const curTrack = audio.getCurrentTrack();
  els.npQueueShuffleBtn?.classList.toggle('active', Boolean(audio.shuffle));
  if (els.npQueueRepeatBtn) {
    const label = REPEAT_LABELS[audio.repeat] || '列表循环';
    if (els.npQueueRepeatLabel) els.npQueueRepeatLabel.textContent = label;
    else els.npQueueRepeatBtn.textContent = label;
    els.npQueueRepeatBtn.classList.toggle('active', audio.repeat !== 'off');
  }
  if (els.npQueueSubtitle) {
    const albumName = curTrack?.albumTitle || curTrack?.originalAlbum || list[0]?.albumTitle || list[0]?.originalAlbum || '先约电台';
    els.npQueueSubtitle.textContent = `来自 ${albumName}`;
  }
  if (!els.npQueueList) return;
  els.npQueueList.innerHTML = renderQueueRowsHtml(list, audio.currentIndex, audio.isPlaying, resolveAssetUrl);
  if (scrollCurrentIntoView && els.npQueueScroll) {
    const curEl = els.npQueueList.querySelector('.queue-item.current');
    if (curEl) els.npQueueScroll.scrollTop = Math.max(0, curEl.offsetTop - 48);
  }
}
