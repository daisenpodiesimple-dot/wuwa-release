/**
 * @file radio-catalog-normalize.js
 * @description 先约电台曲库 Schema v2/v1 归一化、字段回填、指纹计算、可见标签与多维筛选纯函数模块
 */

import { hasRealLyrics, parseLrc } from './radio-lyrics.js';

const REGION_ALIAS_MAP = {
  '瑝珑·今州/乘霄山': '今州',
  '黎那汐塔·拉古那': '拉古那',
  '黎那汐塔·七丘/狩原': '七丘',
  '拉海洛·星炬学院/冰原': '拉海洛',
  '梦州·玄方': '玄方地界',
  '梦州': '玄方地界',
  '穗波市/夏日尽头': '穗波市',
  '联动与特别特辑': '特别企划',
};

const cleanStrArray = (arr) =>
  Array.isArray(arr) ? Array.from(new Set(arr.map((x) => String(x || '').trim()).filter(Boolean))) : [];
const toStrArray = (v) => (Array.isArray(v) ? cleanStrArray(v) : (v && v !== '全部' ? [String(v).trim()].filter(Boolean) : []));

export function normalizeVocalType(rawVocal, hasLyrics = false) {
  const s = String(rawVocal || '').trim();
  if (s === '纯音乐' || s === '纯音') return '纯音乐';
  if (s === '人声') return '人声';
  return hasLyrics ? '人声' : '纯音乐';
}

export function normalizeRegionName(rawRegion) {
  const s = String(rawRegion || '').trim();
  if (!s) return '';
  if (REGION_ALIAS_MAP[s]) return REGION_ALIAS_MAP[s];
  if (s.includes('·') || s.includes('/')) return (s.split('·').pop() || s).split('/')[0].trim() || s;
  return s;
}

export const normalizeVersionCode = (rawVer) => String(rawVer || '').trim().replace(/^v/i, '').replace(/版本$/u, '').trim();

/** 解析语义版本号段（用于版本降序比较） */
export function parseVersionParts(rawVer) {
  const clean = normalizeVersionCode(rawVer);
  if (!clean) return null;
  const parts = clean.split('.').map((seg) => (/^\d+$/.test(seg) ? Number(seg) : NaN));
  return parts.length && parts.every(Number.isFinite) ? parts : null;
}

/** 语义版本号降序比较器（如 3.8 → 3.7 → ... → 1.0） */
export function compareVersionDesc(a, b) {
  const [pa, pb] = [parseVersionParts(a), parseVersionParts(b)];
  if (pa && pb) {
    const len = Math.max(pa.length, pb.length);
    for (let i = 0; i < len; i++) {
      const diff = (pb[i] || 0) - (pa[i] || 0);
      if (diff !== 0) return diff;
    }
    return 0;
  }
  if (pa) return -1;
  if (pb) return 1;
  return String(b).localeCompare(String(a), 'zh-CN');
}

export function normalizeAccentRgb(rawAccent) {
  if (!Array.isArray(rawAccent) || rawAccent.length < 3) return null;
  const nums = rawAccent.slice(0, 3).map((n) => Math.max(0, Math.min(255, Math.round(Number(n) || 0))));
  return nums.every(Number.isFinite) ? nums : null;
}

export function computeCatalogFingerprint(rawCatalog) {
  const isArr = Array.isArray(rawCatalog);
  const schemaVer = isArr ? 1 : Number(rawCatalog?.schemaVersion) || 1;
  const ver = isArr ? '' : String(rawCatalog?.version || '').trim();
  const albums = isArr ? rawCatalog : (rawCatalog?.albums || []);
  const playlists = isArr ? [] : (rawCatalog?.playlists || []);
  const parts = [`sv:${schemaVer}|v:${ver}|pl:${playlists.length}`];

  for (const pl of playlists) {
    if (!pl?.id) continue;
    const tids = Array.isArray(pl.trackIds) ? pl.trackIds.join(',') : '';
    parts.push(`P:${pl.id}|${pl.category || pl.kind || ''}|${pl.title || ''}|${pl.cover || ''}|${pl.blurredCover || ''}|${tids}`);
  }
  for (const alb of albums) {
    if (!alb?.id) continue;
    const tStr = (alb.tracks || []).map((t) => {
      const tagList = Array.isArray(t.tags) && t.tags.length ? t.tags : (t.scenes || []);
      const chars = Array.isArray(t.characters) ? t.characters.join(',') : (t.character || '');
      const sChars = Array.isArray(t.storyCharacters) ? t.storyCharacters.join(',') : '';
      return [
        t.id, t.title || '', t.artist || '', t.audio || '', t.lyrics || '', t.hasLyrics === false ? 0 : 1,
        t.vocalType || '', t.isCharacterTheme ? 1 : 0, chars, sChars, t.region || '', t.version || '', tagList.join(','),
      ].join('|');
    }).join(';');
    parts.push(`A:${alb.id}|${alb.title || alb.name || ''}|${alb.artist || ''}|${alb.cover || ''}|${alb.blurredCover || ''}|${alb.region || ''}|${alb.version || ''}:[${tStr}]`);
  }

  const str = parts.join('\n');
  let [h1, h2] = [0x811c9dc5, 0x9e3779b9];
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ (c + (i & 0xff)), 0x85ebca6b);
  }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}

function normalizeTrack(rawTrack, rawAlbum, idx, schemaVer, fb, embeddedLyrics) {
  const id = String(rawTrack.id).trim();
  const lyrics = rawTrack.lyrics ? String(rawTrack.lyrics).trim() : '';
  let hasLyrics = Boolean(lyrics) && rawTrack.hasLyrics !== false;
  if (hasLyrics && schemaVer < 2) {
    const emb = embeddedLyrics?.[id];
    if (typeof emb === 'string' && emb.trim()) hasLyrics = hasRealLyrics(parseLrc(emb));
    else if (typeof fb?.hasLyrics === 'boolean' && fb.lyrics === lyrics) hasLyrics = fb.hasLyrics;
  }

  const vocalType = normalizeVocalType(rawTrack.vocalType || fb?.vocalType, hasLyrics);
  const rawChars = cleanStrArray(rawTrack.characters);
  const rawStoryChars = cleanStrArray(rawTrack.storyCharacters);
  const rawSingle = String(rawTrack.character || '').trim();
  const isCharacterTheme = typeof rawTrack.isCharacterTheme === 'boolean'
    ? rawTrack.isCharacterTheme
    : (typeof fb?.isCharacterTheme === 'boolean' && !rawChars.length && !rawStoryChars.length)
      ? fb.isCharacterTheme
      : (rawChars.length > 0 || (Boolean(rawSingle) && rawStoryChars.length === 0));

  let characters = rawChars;
  let storyCharacters = rawStoryChars;
  if (isCharacterTheme && !characters.length) characters = rawSingle ? [rawSingle] : cleanStrArray(fb?.characters);
  else if (!isCharacterTheme && !storyCharacters.length) storyCharacters = rawSingle ? [rawSingle] : cleanStrArray(fb?.storyCharacters);

  const character = rawSingle || characters[0] || storyCharacters[0] || fb?.character || '';
  const region = normalizeRegionName(rawTrack.region || rawAlbum.region || fb?.region || '');
  const version = normalizeVersionCode(rawTrack.version || rawAlbum.version || fb?.version || '');
  const rawTags = cleanStrArray(rawTrack.tags);
  const rawScenes = cleanStrArray(rawTrack.scenes);
  const tags = rawTags.length ? rawTags : (rawScenes.length ? rawScenes : cleanStrArray(fb?.tags || fb?.scenes));
  const roleTag = isCharacterTheme ? '角色曲' : (storyCharacters.length > 0 ? '剧情相关' : '');
  const allTags = cleanStrArray([vocalType, roleTag, ...characters, ...storyCharacters, ...tags, region, version ? `${version}版本` : '']);
  const trackNumber = Number.isFinite(Number(rawTrack.trackNumber))
    ? Number(rawTrack.trackNumber) : (Number.isFinite(Number(rawTrack.index)) ? Number(rawTrack.index) : idx + 1);
  const [title, artist, albumTitle, albumName, albumTitleEn] = [
    String(rawTrack.title || '').trim(),
    String(rawTrack.artist || rawAlbum.artist || '鸣潮先约电台').trim(),
    String(rawAlbum.title || rawAlbum.name || '').trim(),
    String(rawAlbum.name || rawAlbum.title || '').trim(),
    String(rawAlbum.titleEn || '').trim(),
  ];
  const _searchHay = [
    id, title, artist, albumTitle, albumName, albumTitleEn, vocalType, roleTag, character,
    ...characters, ...storyCharacters, region, version ? `${version} ${version}版本` : '',
    ...tags, ...allTags,
  ].filter(Boolean).join(' ').toLowerCase();

  return {
    ...rawTrack, id, trackNumber, index: Number.isFinite(Number(rawTrack.index)) ? Number(rawTrack.index) : trackNumber,
    title, artist, duration: Number.isFinite(Number(rawTrack.duration)) ? Number(rawTrack.duration) : 0,
    audio: String(rawTrack.audio || '').trim(), lyrics, hasLyrics, vocalType, isCharacterTheme,
    characters, storyCharacters, character, region, version, tags, scenes: tags.slice(), allTags,
    lang: rawTrack.lang ? String(rawTrack.lang).trim() : (fb?.lang || ''),
    ncmComments: rawTrack.ncmComments ?? fb?.ncmComments ?? null,
    albumId: rawAlbum.id, albumTitle, albumName, albumTitleEn,
    cover: String(rawTrack.cover || rawAlbum.cover || '').trim(),
    blurredCover: String(rawTrack.blurredCover || rawAlbum.blurredCover || '').trim(), _searchHay,
  };
}

function buildTrackIdsFromRule(rule, tracks) {
  if (!rule || typeof rule !== 'object') return [];
  return tracks.filter((t) => {
    if (rule.character && !t.characters.includes(rule.character) && !t.storyCharacters.includes(rule.character) && t.character !== rule.character) return false;
    if (Array.isArray(rule.regions) && rule.regions.length && !rule.regions.includes(t.region)) return false;
    if (rule.region && t.region !== normalizeRegionName(rule.region)) return false;
    if (rule.vocalType && t.vocalType !== normalizeVocalType(rule.vocalType)) return false;
    if (rule.tag && !t.tags.includes(rule.tag)) return false;
    return true;
  }).map((t) => t.id);
}

function deriveFallbackPlaylists(tracks, albums) {
  const charGroups = new Map();
  const regionGroups = new Map();
  for (const t of tracks) {
    const ch = t.characters[0] || t.storyCharacters[0] || '';
    if (ch) { if (!charGroups.has(ch)) charGroups.set(ch, []); charGroups.get(ch).push(t); }
    if (t.region) { if (!regionGroups.has(t.region)) regionGroups.set(t.region, []); regionGroups.get(t.region).push(t); }
  }
  const makePl = (id, category, title, list, extra = {}) => ({
    id, category, title, subtitle: `${list.length} 首曲目`, cover: list[0]?.cover || albums[0]?.cover || '',
    blurredCover: list[0]?.blurredCover || '', blurredDataUrl: '', accent: null, character: '', region: '', tag: '',
    trackIds: list.map((t) => t.id), ...extra,
  });
  const out = [];
  for (const [ch, list] of Array.from(charGroups.entries()).sort((a, b) => b[1].length - a[1].length).slice(0, 10)) {
    if (list.length >= 2) out.push(makePl(`pl_char_${ch}`, 'character', ch, list, { character: ch }));
  }
  for (const [reg, list] of Array.from(regionGroups.entries()).sort((a, b) => b[1].length - a[1].length)) {
    out.push(makePl(`pl_region_${reg}`, 'region', reg, list, { region: reg }));
  }
  const vocals = tracks.filter((t) => t.vocalType === '人声');
  if (vocals.length) out.push(makePl('pl_feat_vocal', 'featured', '人气声乐', vocals, { tag: '人声', subtitle: `${vocals.length} 首人声曲目` }));
  return out;
}

function normalizePlaylists(rawPlaylists, tracks, trackById, albums, builtinPlaylists) {
  const sourceList = Array.isArray(rawPlaylists)
    ? rawPlaylists : (Array.isArray(builtinPlaylists) && builtinPlaylists.length ? builtinPlaylists : deriveFallbackPlaylists(tracks, albums));
  const out = [];
  const byId = new Map();
  for (const rawPl of sourceList) {
    if (!rawPl?.id) continue;
    const rawCat = String(rawPl.category || rawPl.kind || 'featured').trim().toLowerCase();
    const category = rawCat === 'character' || rawCat === 'region' ? rawCat : 'featured';
    let trackIds = cleanStrArray(rawPl.trackIds).filter((id) => trackById.has(id));
    if (!trackIds.length && rawPl.rule) trackIds = buildTrackIdsFromRule(rawPl.rule, tracks);
    const first = trackIds.length ? trackById.get(trackIds[0]) : null;
    const pl = {
      id: String(rawPl.id).trim(), category, title: String(rawPl.title || rawPl.name || '').trim(),
      subtitle: String(rawPl.subtitle || '').trim() || `${trackIds.length} 首曲目`,
      cover: String(rawPl.cover || first?.cover || '').trim(),
      blurredCover: String(rawPl.blurredCover || first?.blurredCover || '').trim(),
      blurredDataUrl: String(rawPl.blurredDataUrl || '').trim(), accent: normalizeAccentRgb(rawPl.accent),
      character: String(rawPl.character || rawPl.rule?.character || '').trim(),
      region: normalizeRegionName(rawPl.region || rawPl.rule?.region || ''),
      tag: String(rawPl.tag || rawPl.rule?.tag || '').trim(), trackIds,
    };
    out.push(pl);
    byId.set(pl.id, pl);
  }
  return { playlists: out, playlistById: byId };
}

export function normalizeAndEnrichCatalog(rawCatalog, builtinLookups = null, { embeddedLyrics = null } = {}) {
  const schemaVersion = Number(rawCatalog?.schemaVersion) || 1;
  const [albums, tracks, trackById, albumById] = [[], [], new Map(), new Map()];

  for (const rawAlbum of rawCatalog?.albums || []) {
    if (!rawAlbum?.id) continue;
    const title = String(rawAlbum.title || rawAlbum.name || '').trim();
    const name = String(rawAlbum.name || rawAlbum.title || '').trim();
    const normTracks = [];
    for (let i = 0; i < (rawAlbum.tracks || []).length; i++) {
      const rawTrack = rawAlbum.tracks[i];
      if (!rawTrack?.id) continue;
      const fbTrack = builtinLookups?.trackById?.get(String(rawTrack.id).trim()) || null;
      const track = normalizeTrack(rawTrack, rawAlbum, i, schemaVersion, fbTrack, embeddedLyrics);
      normTracks.push(track); tracks.push(track); trackById.set(track.id, track);
    }
    const album = {
      ...rawAlbum, id: String(rawAlbum.id).trim(), name, title, titleEn: String(rawAlbum.titleEn || '').trim(),
      artist: String(rawAlbum.artist || '').trim() || '鸣潮先约电台',
      cover: String(rawAlbum.cover || '').trim(), blurredCover: String(rawAlbum.blurredCover || normTracks[0]?.blurredCover || '').trim(),
      blurredDataUrl: String(rawAlbum.blurredDataUrl || '').trim(), accent: normalizeAccentRgb(rawAlbum.accent),
      region: normalizeRegionName(rawAlbum.region || normTracks[0]?.region || ''),
      version: normalizeVersionCode(rawAlbum.version || normTracks[0]?.version || ''),
      releaseYear: rawAlbum.releaseYear ?? null, tracks: normTracks, trackCount: normTracks.length,
    };
    albums.push(album); albumById.set(album.id, album);
  }

  const { playlists, playlistById } = normalizePlaylists(rawCatalog?.playlists, tracks, trackById, albums, builtinLookups?.playlists);
  const facets = buildTagFacets(tracks, rawCatalog?.tagTaxonomy);
  const tax = rawCatalog?.tagTaxonomy && typeof rawCatalog.tagTaxonomy === 'object' ? rawCatalog.tagTaxonomy : {};
  const pickTax = (k, f) => (cleanStrArray(tax[k]).length ? cleanStrArray(tax[k]) : f.map((x) => x.value));
  const tagTaxonomy = {
    vocalTypes: pickTax('vocalTypes', facets.vocalTypes), roles: pickTax('roles', facets.roles),
    moods: pickTax('moods', facets.moods), regions: pickTax('regions', facets.regions), versions: pickTax('versions', facets.versions),
  };

  return {
    schemaVersion, version: String(rawCatalog?.version || '').trim() || '1.0-curated',
    tagTaxonomy, facets, albums, tracks, trackById, albumById, playlists, playlistById,
  };
}

export function buildTrackDisplayTags(track) {
  if (!track || typeof track !== 'object') return [];
  const vocal = normalizeVocalType(track.vocalType, Boolean(track.hasLyrics));
  const tags = [{ label: vocal, kind: 'vocal', value: vocal }];
  const [chars, storyChars] = [cleanStrArray(track.characters), cleanStrArray(track.storyCharacters)];
  const single = String(track.character || '').trim();
  const isTheme = typeof track.isCharacterTheme === 'boolean'
    ? track.isCharacterTheme : (chars.length > 0 || (Boolean(single) && storyChars.length === 0));

  if (isTheme) {
    tags.push({ label: '角色曲', kind: 'role', value: '角色曲' });
    for (const ch of (chars.length ? chars : (single ? [single] : []))) tags.push({ label: ch, kind: 'char', value: ch });
  } else if (storyChars.length > 0) {
    tags.push({ label: '剧情相关', kind: 'role', value: '剧情相关' });
    for (const ch of storyChars) tags.push({ label: ch, kind: 'char', value: ch });
  }
  for (const m of cleanStrArray(Array.isArray(track.tags) && track.tags.length ? track.tags : track.scenes)) {
    tags.push({ label: m, kind: 'mood', value: m });
  }
  const region = normalizeRegionName(track.region);
  if (region) tags.push({ label: region, kind: 'region', value: region });
  const ver = normalizeVersionCode(track.version);
  if (ver) tags.push({ label: `${ver}版本`, kind: 'version', value: ver });
  return tags;
}

function toSortedFacetList(map, orderList = [], formatLabel = (v) => v) {
  const rank = new Map((orderList || []).map((v, i) => [v, i]));
  return Array.from(map.entries())
    .sort((a, b) => (b[1] !== a[1] ? b[1] - a[1] : ((rank.get(a[0]) ?? 9999) - (rank.get(b[0]) ?? 9999)) || a[0].localeCompare(b[0], 'zh-CN')))
    .map(([value, count]) => ({ value, label: formatLabel(value), count }));
}

export function buildTagFacets(tracks, tagTaxonomy = null) {
  const [vocalMap, roleMap, moodMap, regionMap, versionMap, charMap] = [new Map(), new Map(), new Map(), new Map(), new Map(), new Map()];
  const inc = (m, k) => { if (k) m.set(k, (m.get(k) || 0) + 1); };
  for (const t of tracks || []) {
    inc(vocalMap, normalizeVocalType(t.vocalType, Boolean(t.hasLyrics)));
    if (t.isCharacterTheme) inc(roleMap, '角色曲');
    else if (t.storyCharacters?.length > 0) inc(roleMap, '剧情相关');
    for (const tag of (t.tags || t.scenes || [])) inc(moodMap, tag);
    inc(regionMap, normalizeRegionName(t.region));
    inc(versionMap, normalizeVersionCode(t.version));
    const seen = new Set([...(t.characters || []), ...(t.storyCharacters || []), ...(!t.characters?.length && !t.storyCharacters?.length && t.character ? [t.character] : [])]);
    for (const c of seen) inc(charMap, c);
  }
  return {
    vocalTypes: toSortedFacetList(vocalMap, tagTaxonomy?.vocalTypes || ['人声', '纯音乐']),
    roles: toSortedFacetList(roleMap, tagTaxonomy?.roles || ['角色曲', '剧情相关']),
    moods: toSortedFacetList(moodMap, tagTaxonomy?.moods || []),
    regions: toSortedFacetList(regionMap, tagTaxonomy?.regions || []),
    versions: Array.from(versionMap.entries())
      .sort((a, b) => compareVersionDesc(a[0], b[0]))
      .map(([value, count]) => ({ value, label: `${value}版本`, count })),
    characters: toSortedFacetList(charMap),
  };
}

function matchesCharacter(track, targetChar) {
  const q = String(targetChar || '').trim();
  if (!q) return true;
  const pool = [...(track.characters || []), ...(track.storyCharacters || []), track.character || ''].filter(Boolean);
  return pool.includes(q) || (q === '秧秧' && pool.some((c) => c.startsWith('秧秧')));
}

function matchesRegion(track, targetRegion) {
  const norm = normalizeRegionName(targetRegion);
  if (!norm) return true;
  if (norm === '今州与乘霄山' || norm === '瑝珑') return track.region === '今州' || track.region === '乘霄山' || track.region === norm;
  return track.region === norm;
}

export function filterTracksInCatalog(tracks, criteria = {}) {
  const queryTokens = String(criteria.query || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  const vocalRaw = String(criteria.vocalType || '').trim();
  const targetVocal = vocalRaw && vocalRaw !== '全部' ? normalizeVocalType(vocalRaw) : '';
  const targetRole = String(criteria.role || '').trim();
  const tagList = toStrArray(criteria.tags);
  const regionList = toStrArray(criteria.region);
  const verList = toStrArray(criteria.version).map(normalizeVersionCode).filter(Boolean);
  const charList = toStrArray(criteria.character);

  return (tracks || []).filter((t) => {
    if (targetVocal && t.vocalType !== targetVocal) return false;
    if (targetRole === '角色曲' && !t.isCharacterTheme) return false;
    if (targetRole === '剧情相关' && (t.isCharacterTheme || !t.storyCharacters?.length)) return false;
    if (tagList.length && !tagList.every((tg) => t.tags?.includes(tg) || t.allTags?.includes(tg))) return false;
    if (regionList.length && !regionList.some((rg) => matchesRegion(t, rg))) return false;
    if (verList.length && !verList.includes(normalizeVersionCode(t.version))) return false;
    if (charList.length && !charList.some((ch) => matchesCharacter(t, ch))) return false;
    if (queryTokens.length) {
      const hay = typeof t._searchHay === 'string'
        ? t._searchHay
        : [
          t.id, t.title, t.artist, t.albumTitle, t.albumName, t.albumTitleEn, t.vocalType,
          t.isCharacterTheme ? '角色曲' : (t.storyCharacters?.length ? '剧情相关' : ''), t.character,
          ...(t.characters || []), ...(t.storyCharacters || []), t.region, t.version ? `${t.version} ${t.version}版本` : '',
          ...(t.tags || []), ...(t.allTags || []),
        ].filter(Boolean).join(' ').toLowerCase();
      if (!queryTokens.every((tok) => hay.includes(tok))) return false;
    }
    return true;
  });
}
