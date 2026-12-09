#!/usr/bin/env node
/**
 * src_v2/tools/build-radio-catalog.mjs
 *
 * 从 Wave 2 精标曲库清单（tracks_165_curated.json）与默认歌单封面清单
 * （playlist_covers_manifest.json）一步生成双端统一真源产物：
 *   1. 前端内置兜底：`src_v2/packages/terminal/data/radio-curated-catalog.js`
 *   2. R2 云端清单：`dist_r2/radio/catalog_curated.json`
 *
 * 同时对 165 首曲目、85+ 张原专辑封面/预模糊图、歌单封面/预模糊图、音频及 LRC
 * 进行全量完整性强校验，确保双端 Schema v2 数据 100% 一致。
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..');

const DEFAULT_DIST_DIR = path.join(REPO_ROOT, 'dist_r2', 'radio');
const DEFAULT_OUT_JS = path.join(REPO_ROOT, 'src_v2', 'packages', 'terminal', 'data', 'radio-curated-catalog.js');
const DEFAULT_OUT_JSON = path.join(DEFAULT_DIST_DIR, 'catalog_curated.json');
const DEFAULT_R2_BASE = 'https://wuwaimages.dpdns.org/radio/';

const DEFAULT_SCRATCH_DIR = String(process.env.WUWA_RADIO_SCRATCH_DIR || '').trim();

function buildDefaultCandidates(scratchDir) {
  const scratchBase = scratchDir ? path.resolve(scratchDir) : '';
  const curated = [
    path.join(REPO_ROOT, 'src_v2', 'packages', 'terminal', 'data', 'tracks_165_curated.json'),
    ...(scratchBase ? [path.join(scratchBase, 'r9_staging', 'tracks_165_curated.json')] : []),
  ];
  const raw = scratchBase
    ? [path.join(scratchBase, 'r9_staging', 'tracks_165_raw.json')]
    : [];
  const playlistManifest = scratchBase
    ? [
        path.join(scratchBase, 'r9_playlist_covers', 'playlist_covers_manifest.json'),
        path.join(scratchBase, 'r9_staging', 'playlist_covers_manifest.json'),
      ]
    : [];
  return { curated, raw, playlistManifest };
}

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

function firstExisting(candidates) {
  for (const p of candidates) {
    if (p && fs.existsSync(p)) return p;
  }
  return candidates[0] || '';
}

function parseArgs(argv) {
  const args = {
    scratchDir: DEFAULT_SCRATCH_DIR,
    curated: String(process.env.WUWA_RADIO_CURATED || '').trim(),
    raw: String(process.env.WUWA_RADIO_RAW || '').trim(),
    playlistsManifest: String(process.env.WUWA_RADIO_PLAYLISTS_MANIFEST || '').trim(),
    distDir: DEFAULT_DIST_DIR,
    outJs: DEFAULT_OUT_JS,
    outJson: DEFAULT_OUT_JSON,
    version: '2.0-curated',
    dryRun: false,
    skipAssetCheck: false,
    embedAssets: false,
  };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--scratch-dir' && argv[i + 1]) args.scratchDir = path.resolve(argv[++i]);
    else if (a === '--curated' && argv[i + 1]) args.curated = path.resolve(argv[++i]);
    else if (a === '--raw' && argv[i + 1]) args.raw = path.resolve(argv[++i]);
    else if (a === '--playlists-manifest' && argv[i + 1]) args.playlistsManifest = path.resolve(argv[++i]);
    else if (a === '--dist-dir' && argv[i + 1]) args.distDir = path.resolve(argv[++i]);
    else if (a === '--out-js' && argv[i + 1]) args.outJs = path.resolve(argv[++i]);
    else if (a === '--out-json' && argv[i + 1]) args.outJson = path.resolve(argv[++i]);
    else if (a === '--version' && argv[i + 1]) args.version = String(argv[++i]).trim();
    else if (a === '--dry-run') args.dryRun = true;
    else if (a === '--skip-asset-check') args.skipAssetCheck = true;
    else if (a === '--embed-assets') args.embedAssets = true;
  }
  const defaults = buildDefaultCandidates(args.scratchDir);
  if (!args.curated) args.curated = firstExisting(defaults.curated);
  else args.curated = path.resolve(args.curated);
  if (!args.raw) args.raw = firstExisting(defaults.raw);
  else args.raw = path.resolve(args.raw);
  if (!args.playlistsManifest) args.playlistsManifest = firstExisting(defaults.playlistManifest);
  else args.playlistsManifest = path.resolve(args.playlistsManifest);
  return args;
}

const cleanStrArray = (arr) =>
  Array.isArray(arr) ? Array.from(new Set(arr.map((x) => String(x || '').trim()).filter(Boolean))) : [];

function normalizeRegion(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (REGION_ALIAS_MAP[s]) return REGION_ALIAS_MAP[s];
  if (s.includes('·') || s.includes('/')) {
    const tail = s.split('·').pop() || s;
    return tail.split('/')[0].trim() || s;
  }
  return s;
}

function normalizeVersion(raw) {
  return String(raw || '').trim().replace(/^v/i, '').replace(/版本$/u, '').trim();
}

function parseVersionScore(raw) {
  const clean = normalizeVersion(raw);
  if (!clean) return -1;
  const parts = clean.split('.').map((n) => parseInt(n, 10));
  if (parts.some(Number.isNaN)) return -1;
  return (parts[0] || 0) * 1000 + (parts[1] || 0);
}

function normalizeVocalType(raw, hasLyrics) {
  const s = String(raw || '').trim();
  if (s === '纯音乐' || s === '纯音') return '纯音乐';
  if (s === '人声') return '人声';
  return hasLyrics ? '人声' : '纯音乐';
}

function normalizeAccent(raw) {
  if (!Array.isArray(raw) || raw.length < 3) return [250, 45, 72];
  return raw.slice(0, 3).map((n) => Math.max(0, Math.min(255, Math.round(Number(n) || 0))));
}

const stripAssetPrefix = (p, fallback) => {
  const s = String(p || fallback || '').replace(/\\/g, '/').trim();
  return s.replace(/^\/+/, '').replace(/^dist_r2\/radio\//, '');
};

function indexPlaylistCoverManifest(manifestPath) {
  const map = new Map();
  if (!manifestPath || !fs.existsSync(manifestPath)) return map;
  const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const list = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.playlists)
      ? parsed.playlists
      : Array.isArray(parsed?.items)
        ? parsed.items
        : Object.entries(parsed || {}).map(([id, v]) => ({ id, ...(v || {}) }));
  for (const item of list) {
    const id = String(item?.id || item?.playlistId || '').trim();
    if (!id) continue;
    map.set(id, item);
  }
  return map;
}

function mostCommonNonEmpty(values) {
  const counts = new Map();
  for (const v of values) {
    if (!v) continue;
    counts.set(v, (counts.get(v) || 0) + 1);
  }
  let best = '';
  let bestCount = 0;
  for (const [k, c] of counts) {
    if (c > bestCount) { best = k; bestCount = c; }
  }
  return best;
}

function buildUnifiedData({ curatedData, rawData, playlistCoverMap, distDir, version, skipAssetCheck }) {
  const rawAlbumMap = new Map((rawData?.albums || []).map((a) => [a.id, a]));
  const rawTrackMap = new Map((rawData?.tracks || []).map((t) => [t.id, t]));

  const curatedTracks = Array.isArray(curatedData?.tracks)
    ? curatedData.tracks
    : (curatedData?.albums || []).flatMap((a) => (a.tracks || []).map((t) => ({ ...t, albumId: t.albumId || a.id })));

  if (!curatedTracks.length) {
    throw new Error('curated 输入中未找到任何曲目 (tracks / albums[].tracks)');
  }

  const curatedAlbumsList = Array.isArray(curatedData?.albums) ? curatedData.albums : [];
  const curatedAlbumMap = new Map(curatedAlbumsList.map((a) => [a.id, a]));
  const curatedAlbumOrder = new Map(curatedAlbumsList.map((a, idx) => [a.id, idx]));
  const albumOrder = [];
  const tracksByAlbum = new Map();
  const seenTrackIds = new Set();
  const embeddedLyrics = {};
  const accents = {};
  const blurredBgs = {};

  for (const srcTrack of curatedTracks) {
    const id = String(srcTrack?.id || '').trim();
    if (!id) throw new Error('存在缺少 id 的曲目');
    if (seenTrackIds.has(id)) throw new Error(`检测到重复曲目 ID: ${id}`);
    seenTrackIds.add(id);

    const rawFb = rawTrackMap.get(id) || {};
    const albumId = String(srcTrack.albumId || rawFb.albumId || '').trim();
    if (!albumId) throw new Error(`曲目 ${id} 缺少 albumId`);

    const audio = String(srcTrack.audio || rawFb.audio || `audio/${id}.mp3`).replace(/^\/+/, '');
    const hasLyrics = typeof srcTrack.hasLyrics === 'boolean'
      ? srcTrack.hasLyrics
      : Boolean(rawFb.realHasLyrics && (srcTrack.lyrics || rawFb.lyrics));
    const lyrics = hasLyrics ? String(srcTrack.lyrics || rawFb.lyrics || `lyrics/${id}.lrc`).replace(/^\/+/, '') : null;

    if (!skipAssetCheck) {
      const audAbs = path.join(distDir, audio);
      if (!fs.existsSync(audAbs) || fs.statSync(audAbs).size === 0) {
        throw new Error(`音频文件缺失或为空: ${audAbs}`);
      }
      if (hasLyrics) {
        const lyrAbs = path.join(distDir, lyrics);
        if (!fs.existsSync(lyrAbs) || fs.statSync(lyrAbs).size === 0) {
          throw new Error(`歌词文件缺失或为空: ${lyrAbs}`);
        }
        embeddedLyrics[id] = fs.readFileSync(lyrAbs, 'utf8');
      }
    } else if (hasLyrics) {
      const lyrAbs = path.join(distDir, lyrics);
      if (fs.existsSync(lyrAbs)) embeddedLyrics[id] = fs.readFileSync(lyrAbs, 'utf8');
    }

    const vocalType = normalizeVocalType(srcTrack.vocalType, hasLyrics);
    const isCharacterTheme = Boolean(srcTrack.isCharacterTheme);
    const rawChars = cleanStrArray(srcTrack.characters);
    const rawStoryChars = cleanStrArray(srcTrack.storyCharacters);
    const characters = isCharacterTheme ? rawChars : [];
    const storyCharacters = isCharacterTheme ? rawStoryChars : cleanStrArray([...rawStoryChars, ...rawChars]);
    const character = String(srcTrack.character || characters[0] || storyCharacters[0] || '').trim();

    const region = normalizeRegion(srcTrack.region || rawFb.oldMeta?.region || '');
    const ver = normalizeVersion(srcTrack.version || rawFb.oldMeta?.version || '');
    const tags = cleanStrArray(srcTrack.tags || srcTrack.scenes);
    const roleTag = isCharacterTheme ? '角色曲' : (storyCharacters.length > 0 ? '剧情相关' : '');
    const allTags = cleanStrArray([
      vocalType,
      roleTag,
      ...characters,
      ...storyCharacters,
      ...tags,
      region,
      ver ? `${ver}版本` : '',
    ]);

    const normTrack = {
      id,
      trackNumber: Number(srcTrack.trackNumber || rawFb.trackNumber || 0) || 1,
      title: String(srcTrack.title || rawFb.title || '').trim(),
      artist: String(srcTrack.artist || rawFb.artist || '鸣潮先约电台').trim(),
      duration: Number(srcTrack.duration || rawFb.duration || 0),
      audio,
      lyrics,
      hasLyrics,
      vocalType,
      isCharacterTheme,
      characters,
      storyCharacters,
      character,
      region,
      version: ver,
      tags,
      scenes: tags.slice(),
      allTags,
      ...(srcTrack.lang ? { lang: String(srcTrack.lang).trim() } : {}),
      ncmComments: srcTrack.ncmComments ?? rawFb.ncmComments ?? null,
    };

    if (!tracksByAlbum.has(albumId)) {
      tracksByAlbum.set(albumId, []);
      albumOrder.push(albumId);
    }
    tracksByAlbum.get(albumId).push(normTrack);
  }

  // Preserve curated 3.8 -> 1.0 descending order; fallback to version desc -> popularity desc -> trackCount desc
  const isCuratedAlbumsOrdered = curatedAlbumsList.length > 0 && curatedAlbumsList.every((alb, idx) => {
    if (idx === 0) return true;
    const prevScore = parseVersionScore(curatedAlbumsList[idx - 1]?.version);
    const curScore = parseVersionScore(alb?.version);
    return prevScore >= 0 && curScore >= 0 && prevScore >= curScore;
  });
  const getAlbumSortMetrics = (albumId) => {
    const curAlb = curatedAlbumMap.get(albumId) || {};
    const rawAlb = rawAlbumMap.get(albumId) || {};
    const tracks = tracksByAlbum.get(albumId) || [];
    const maxTrackVer = tracks.reduce((best, t) => Math.max(best, parseVersionScore(t.version)), -1);
    const albVer = parseVersionScore(curAlb.version || rawAlb.version || '');
    const verScore = albVer >= 0 ? albVer : maxTrackVer;
    const popularity = tracks.reduce((sum, t) => sum + (Number(t.ncmComments) || 0), 0);
    return { verScore, popularity, trackCount: tracks.length };
  };
  albumOrder.sort((a, b) => {
    if (isCuratedAlbumsOrdered) {
      const ia = curatedAlbumOrder.has(a) ? curatedAlbumOrder.get(a) : Number.MAX_SAFE_INTEGER;
      const ib = curatedAlbumOrder.has(b) ? curatedAlbumOrder.get(b) : Number.MAX_SAFE_INTEGER;
      if (ia !== ib) return ia - ib;
    }
    const ma = getAlbumSortMetrics(a);
    const mb = getAlbumSortMetrics(b);
    if (mb.verScore !== ma.verScore) return mb.verScore - ma.verScore;
    if (mb.popularity !== ma.popularity) return mb.popularity - ma.popularity;
    if (mb.trackCount !== ma.trackCount) return mb.trackCount - ma.trackCount;
    return a.localeCompare(b, 'en');
  });

  const albumsForJson = [];
  const albumsForJs = [];
  const seenAlbumIds = new Set();

  for (const albumId of albumOrder) {
    if (seenAlbumIds.has(albumId)) throw new Error(`重复专辑 ID: ${albumId}`);
    seenAlbumIds.add(albumId);

    const curAlb = curatedAlbumMap.get(albumId) || {};
    const rawAlb = rawAlbumMap.get(albumId) || {};
    const tracks = tracksByAlbum.get(albumId);
    tracks.sort((a, b) => a.trackNumber - b.trackNumber || a.id.localeCompare(b.id));
    tracks.forEach((t, idx) => { t.trackNumber = idx + 1; });

    const name = String(curAlb.name || curAlb.title || rawAlb.name || rawAlb.title || tracks[0]?.originalAlbum || '').trim();
    if (!name) throw new Error(`专辑 ${albumId} 缺少专辑名`);

    const cover = String(curAlb.cover || rawAlb.cover || `covers/${albumId}.webp`).replace(/^\/+/, '');
    const blurredCover = String(curAlb.blurredCover || rawAlb.blurredCover || `covers_blur/${albumId}.webp`).replace(/^\/+/, '');
    const blurredDataUrl = String(curAlb.blurredDataUrl || rawAlb.blurredDataUrl || '').trim();
    const accent = normalizeAccent(curAlb.accent || rawAlb.accent);

    if (!skipAssetCheck) {
      const covAbs = path.join(distDir, cover);
      const blurAbs = path.join(distDir, blurredCover);
      if (!fs.existsSync(covAbs) || fs.statSync(covAbs).size === 0) throw new Error(`原专辑封面缺失: ${covAbs}`);
      if (!fs.existsSync(blurAbs) || fs.statSync(blurAbs).size === 0) throw new Error(`原专辑模糊图缺失: ${blurAbs}`);
      if (!blurredDataUrl.startsWith('data:image/webp;base64,')) throw new Error(`专辑 ${albumId} 缺少有效的 blurredDataUrl`);
      if (blurredDataUrl.length > 1536) throw new Error(`专辑 ${albumId} blurredDataUrl 超出 1.5KB (${blurredDataUrl.length})`);
    }

    accents[albumId] = accent;
    if (blurredDataUrl) blurredBgs[albumId] = blurredDataUrl;

    const albRegion = normalizeRegion(curAlb.region || mostCommonNonEmpty(tracks.map((t) => t.region)));
    const albVersion = normalizeVersion(curAlb.version || rawAlb.version || tracks.map((t) => t.version).filter(Boolean).sort()[0] || '');
    const artist = String(curAlb.artist || rawAlb.artist || '鸣潮先约电台').trim();

    const baseAlbum = {
      id: albumId,
      name,
      title: name,
      artist,
      cover,
      blurredCover,
      accent,
      region: albRegion,
      version: albVersion,
      trackCount: tracks.length,
      tracks,
    };

    albumsForJson.push({
      ...baseAlbum,
      ...(blurredDataUrl ? { blurredDataUrl } : {}),
    });
    albumsForJs.push(baseAlbum);
  }

  // Assemble playlists + merge cover manifest
  const rawPlaylists = Array.isArray(curatedData?.playlists) ? curatedData.playlists : [];
  const playlistsForJson = [];
  const playlistsForJs = [];
  const seenPlaylistIds = new Set();

  for (const rawPl of rawPlaylists) {
    const pid = String(rawPl?.id || '').trim();
    if (!pid) continue;
    if (seenPlaylistIds.has(pid)) throw new Error(`重复歌单 ID: ${pid}`);
    seenPlaylistIds.add(pid);

    const covMeta = playlistCoverMap.get(pid) || {};
    const trackIds = cleanStrArray(rawPl.trackIds).filter((tid) => seenTrackIds.has(tid));
    const cover = stripAssetPrefix(covMeta.cover || rawPl.cover, `covers_pl/${pid}.webp`);
    const blurredCover = stripAssetPrefix(
      covMeta.blurredCover || covMeta.blurred_cover || rawPl.blurredCover,
      `covers_pl_blur/${pid}.webp`
    );
    const blurredDataUrl = String(
      covMeta.blurredDataUrl || covMeta.blurred_data_url || covMeta.dataUrl || rawPl.blurredDataUrl || ''
    ).trim();
    const accent = normalizeAccent(covMeta.accent || rawPl.accent);

    if (!skipAssetCheck) {
      const covAbs = path.join(distDir, cover);
      const blurAbs = path.join(distDir, blurredCover);
      if (!fs.existsSync(covAbs) || fs.statSync(covAbs).size === 0) throw new Error(`歌单封面缺失: ${covAbs}`);
      if (!fs.existsSync(blurAbs) || fs.statSync(blurAbs).size === 0) throw new Error(`歌单模糊图缺失: ${blurAbs}`);
      if (!blurredDataUrl.startsWith('data:image/webp;base64,')) throw new Error(`歌单 ${pid} 缺少有效的 blurredDataUrl`);
      if (blurredDataUrl.length > 1536) throw new Error(`歌单 ${pid} blurredDataUrl 超出 1.5KB (${blurredDataUrl.length})`);
    }

    accents[pid] = accent;
    if (blurredDataUrl) blurredBgs[pid] = blurredDataUrl;

    const category = String(rawPl.category || rawPl.kind || 'featured').trim().toLowerCase();
    const basePl = {
      id: pid,
      category: category === 'character' || category === 'region' ? category : 'featured',
      title: String(rawPl.title || rawPl.name || covMeta.title || '').trim(),
      subtitle: String(rawPl.subtitle || '').trim() || `${trackIds.length} 首曲目`,
      cover,
      blurredCover,
      accent,
      character: String(rawPl.character || '').trim(),
      region: normalizeRegion(rawPl.region || ''),
      tag: String(rawPl.tag || '').trim(),
      trackIds,
    };

    playlistsForJson.push({
      ...basePl,
      ...(blurredDataUrl ? { blurredDataUrl } : {}),
    });
    playlistsForJs.push(basePl);
  }

  // Build tagTaxonomy
  const allTracksFlat = albumsForJs.flatMap((a) => a.tracks);
  const countRank = (getter) => {
    const m = new Map();
    for (const t of allTracksFlat) {
      for (const v of getter(t)) {
        if (v) m.set(v, (m.get(v) || 0) + 1);
      }
    }
    return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-CN')).map(([k]) => k);
  };
  const taxIn = curatedData?.tagTaxonomy || {};
  const tagTaxonomy = {
    vocalTypes: cleanStrArray(taxIn.vocalTypes).length ? cleanStrArray(taxIn.vocalTypes) : ['人声', '纯音乐'],
    roles: cleanStrArray(taxIn.roles).length ? cleanStrArray(taxIn.roles) : ['角色曲', '剧情相关'],
    moods: cleanStrArray(taxIn.moods).length ? cleanStrArray(taxIn.moods) : countRank((t) => t.tags),
    regions: cleanStrArray(taxIn.regions).length ? cleanStrArray(taxIn.regions) : countRank((t) => [t.region]),
    versions: cleanStrArray(taxIn.versions).length
      ? cleanStrArray(taxIn.versions)
      : [...new Set(allTracksFlat.map((t) => t.version).filter(Boolean))].sort((a, b) => parseFloat(a) - parseFloat(b)),
  };

  const catalogBase = {
    schemaVersion: 2,
    version: curatedData?.version || version,
    name: '鸣潮·先约电台',
    assetLayout: 'flat',
    audioEncoding: 'mp3-128k',
    tagTaxonomy,
  };

  return {
    jsonCatalog: { ...catalogBase, playlists: playlistsForJson, albums: albumsForJson },
    jsCatalog: { ...catalogBase, playlists: playlistsForJs, albums: albumsForJs },
    accents,
    blurredBgs,
    embeddedLyrics,
    stats: {
      albumCount: albumsForJs.length,
      trackCount: allTracksFlat.length,
      playlistCount: playlistsForJs.length,
      lyricsCount: Object.keys(embeddedLyrics).length,
      realHasLyricsCount: allTracksFlat.filter((t) => t.hasLyrics).length,
      vocalCount: allTracksFlat.filter((t) => t.vocalType === '人声').length,
      instrumentalCount: allTracksFlat.filter((t) => t.vocalType === '纯音乐').length,
      accentCount: Object.keys(accents).length,
      blurredBgCount: Object.keys(blurredBgs).length,
    },
  };
}

function formatCompactCatalogLiteral(cat) {
  const { playlists = [], albums = [], ...head } = cat || {};
  const headStr = JSON.stringify(head).slice(0, -1);
  const plLines = playlists.map((p) => `  ${JSON.stringify(p)}`).join(',\r\n');
  const albLines = albums.map((alb) => {
    const { tracks = [], ...aHead } = alb;
    const aStr = JSON.stringify(aHead).slice(0, -1);
    const tLines = tracks.map((t) => `    ${JSON.stringify(t)}`).join(',\r\n');
    return `  ${aStr},"tracks":[\r\n${tLines}\r\n  ]}`;
  }).join(',\r\n');
  return `${headStr},"playlists":[\r\n${plLines}\r\n],"albums":[\r\n${albLines}\r\n]}`;
}

function formatRadioCuratedJs({ version, accents, blurredBgs, jsCatalog, embeddedLyrics, embedAssets = false }) {
  const trackCount = jsCatalog.albums.reduce((s, a) => s + a.tracks.length, 0);
  const descSuffix = embedAssets ? '主色 / 预模糊背景 / 内置 LRC' : '主色；模糊背景与 LRC 歌词按需走 R2/Canvas 兜底';
  const lines = [
    '/**',
    ' * @file radio-curated-catalog.js',
    ` * @description 先约电台精选曲库静态兜底数据（${jsCatalog.albums.length} 原专辑 / ${trackCount} 曲目 / ${jsCatalog.playlists.length} 歌单 / ${descSuffix}）`,
    ' * @generated 由 src_v2/tools/build-radio-catalog.mjs 自动生成，请勿手工直接编辑',
    ' */',
    '',
    `export const RADIO_CATALOG_VERSION = ${JSON.stringify(version)};`,
    `export const RADIO_DEFAULT_R2_BASE = ${JSON.stringify(DEFAULT_R2_BASE)};`,
    '',
    'export const RADIO_ALBUM_ACCENTS = {',
    ...Object.entries(accents).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)},`),
    '};',
    '',
    ...(embedAssets
      ? [
          'export const RADIO_BLURRED_BGS = {',
          ...Object.entries(blurredBgs).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)},`),
          '};',
        ]
      : ['export const RADIO_BLURRED_BGS = Object.freeze({});']),
    '',
    `export const RADIO_CURATED_CATALOG = ${formatCompactCatalogLiteral(jsCatalog)};`,
    '',
    embedAssets
      ? `export const RADIO_EMBEDDED_LYRICS = ${JSON.stringify(embeddedLyrics, null, 2)};`
      : 'export const RADIO_EMBEDDED_LYRICS = Object.freeze({});',
    '',
  ];
  return lines.join('\r\n');
}

function main() {
  const args = parseArgs(process.argv);
  if (!fs.existsSync(args.curated)) {
    throw new Error(`未找到精标曲库输入文件: ${args.curated}`);
  }
  const curatedData = JSON.parse(fs.readFileSync(args.curated, 'utf8'));
  const rawData = args.raw && fs.existsSync(args.raw) ? JSON.parse(fs.readFileSync(args.raw, 'utf8')) : null;
  const playlistCoverMap = indexPlaylistCoverManifest(args.playlistsManifest);

  const built = buildUnifiedData({
    curatedData,
    rawData,
    playlistCoverMap,
    distDir: args.distDir,
    version: args.version,
    skipAssetCheck: args.skipAssetCheck,
  });

  console.log('📻 先约电台曲库构建校验通过:', JSON.stringify(built.stats));
  if (args.dryRun) {
    console.log('ℹ️  --dry-run 模式：未写入输出文件。');
    return;
  }

  fs.mkdirSync(path.dirname(args.outJson), { recursive: true });
  fs.writeFileSync(args.outJson, JSON.stringify(built.jsonCatalog, null, 2) + '\n', 'utf8');

  fs.mkdirSync(path.dirname(args.outJs), { recursive: true });
  const jsText = formatRadioCuratedJs({
    version: built.jsonCatalog.version,
    accents: built.accents,
    blurredBgs: built.blurredBgs,
    jsCatalog: built.jsCatalog,
    embeddedLyrics: built.embeddedLyrics,
    embedAssets: args.embedAssets,
  });
  fs.writeFileSync(args.outJs, jsText, 'utf8');

  console.log(`✅ 已生成 R2 清单: ${args.outJson} (${(Buffer.byteLength(JSON.stringify(built.jsonCatalog)) / 1024).toFixed(1)} KB)`);
  console.log(`✅ 已生成内置兜底: ${args.outJs} (${(Buffer.byteLength(jsText) / 1024).toFixed(1)} KB)`);
}

try {
  main();
} catch (err) {
  console.error('❌ 构建失败:', err.message);
  process.exit(1);
}
