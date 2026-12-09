/**
 * @file radio-catalog.js
 * @description 先约电台曲库中心（内置兜底 + Schema v2 归一化 + R2 增量比对热更新 + IDB 缓存门禁 + 多维标签检索 API）
 */

import {
  RADIO_CATALOG_VERSION,
  RADIO_CURATED_CATALOG,
  RADIO_DEFAULT_R2_BASE,
  RADIO_EMBEDDED_LYRICS,
} from '../data/radio-curated-catalog.js';
import { safeLocalStorage } from './host-env.js';
import { openIdbStore, TERMINAL_IDB_STORES } from './services/idb-kit.js';
import { fetchWithTimeout } from './services/http-cache.js';
import { getRadioConfig, normalizeRadioBaseUrl } from './radio-config.js';
import { registerDynamicCoverMeta } from './radio-utils.js';
import {
  buildTagFacets,
  buildTrackDisplayTags,
  computeCatalogFingerprint,
  filterTracksInCatalog,
  normalizeAndEnrichCatalog,
} from './radio-catalog-normalize.js';

const META_STORAGE_KEY = 'wuwa_radio_catalog_meta_v2';
const DATA_FALLBACK_KEY = 'wuwa_radio_catalog_data_v2';
const IDB_KEY = 'remote_catalog_v2';
const catalogStore = openIdbStore(TERMINAL_IDB_STORES.RADIO_CATALOG);
const BUILTIN_SCHEMA_VERSION = Number(RADIO_CURATED_CATALOG?.schemaVersion) || 1;

const listeners = new Set();
let [inflightRefresh, inflightForce, initialized, builtinReady, builtinLookups] = [null, false, false, false, null];
let builtinFingerprint = '';

let catalogState = {
  schemaVersion: BUILTIN_SCHEMA_VERSION,
  version: RADIO_CATALOG_VERSION || '1.0-curated',
  source: 'builtin',
  catalogHash: '',
  fingerprint: '',
  etag: '',
  updatedAt: '',
  isRefreshing: false,
  lastError: '',
  tagTaxonomy: { vocalTypes: [], roles: [], moods: [], regions: [], versions: [] },
  facets: null,
  albums: [],
  tracks: [],
  playlists: [],
  trackById: new Map(),
  albumById: new Map(),
  playlistById: new Map(),
  localFallbackCount: 0,
  remoteTrackCount: 0,
};

const isValidCatalogData = (raw) =>
  Boolean(raw && Array.isArray(raw.albums) && raw.albums.some((a) => a?.id && Array.isArray(a.tracks) && a.tracks.length > 0));

function registerCatalogCoverMeta(albums, playlists) {
  for (const item of [...(albums || []), ...(playlists || [])]) {
    if (item?.id) registerDynamicCoverMeta(item.id, item);
  }
}

function applyCatalogData(rawCatalog, meta = {}) {
  const norm = normalizeAndEnrichCatalog(rawCatalog, builtinLookups, { embeddedLyrics: RADIO_EMBEDDED_LYRICS });
  registerCatalogCoverMeta(norm.albums, norm.playlists);
  const fingerprint = meta.fingerprint || computeCatalogFingerprint(norm);
  const nextSource = meta.source || 'builtin';
  catalogState = {
    ...catalogState,
    schemaVersion: norm.schemaVersion,
    version: rawCatalog?.version || meta.version || norm.version || RADIO_CATALOG_VERSION || '1.0-curated',
    source: nextSource,
    catalogHash: meta.catalogHash || fingerprint,
    fingerprint,
    etag: meta.etag || '',
    updatedAt: meta.updatedAt || '',
    lastError: meta.lastError ?? '',
    tagTaxonomy: norm.tagTaxonomy,
    facets: norm.facets || null,
    albums: norm.albums,
    tracks: norm.tracks,
    playlists: norm.playlists,
    trackById: norm.trackById,
    albumById: norm.albumById,
    playlistById: norm.playlistById,
    remoteTrackCount: nextSource !== 'builtin' ? norm.tracks.length : 0,
  };
  return fingerprint;
}

function ensureBuiltinReady() {
  if (builtinReady) return;
  builtinReady = true;
  builtinFingerprint = applyCatalogData(RADIO_CURATED_CATALOG, {
    source: 'builtin',
    version: RADIO_CURATED_CATALOG?.version || RADIO_CATALOG_VERSION,
  });
  builtinLookups = { trackById: catalogState.trackById, albumById: catalogState.albumById, playlists: catalogState.playlists };
  catalogState.localFallbackCount = catalogState.tracks.length;
}

/** 零拷贝返回当前曲库专辑/曲目/歌单计数（未归一化前直接统计内置元数据） */
export function getCatalogCounts() {
  if (builtinReady) {
    return {
      albumCount: catalogState.albums.length,
      trackCount: catalogState.tracks.length,
      playlistCount: catalogState.playlists.length,
      source: catalogState.source,
    };
  }
  const albums = Array.isArray(RADIO_CURATED_CATALOG?.albums) ? RADIO_CURATED_CATALOG.albums : [];
  let trackCount = 0;
  for (const alb of albums) trackCount += Array.isArray(alb?.tracks) ? alb.tracks.length : 0;
  const playlistCount = Array.isArray(RADIO_CURATED_CATALOG?.playlists) ? RADIO_CURATED_CATALOG.playlists.length : 0;
  return { albumCount: albums.length, trackCount, playlistCount, source: 'builtin' };
}

const snapshotState = () => ({
  ...catalogState,
  albums: catalogState.albums.slice(),
  tracks: catalogState.tracks.slice(),
  playlists: catalogState.playlists.slice(),
});

function notifySubscribers() {
  const snap = snapshotState();
  for (const fn of Array.from(listeners)) {
    try { fn(snap); } catch (err) { console.warn('[先约电台] radio-catalog 订阅回调异常:', err); }
  }
}

function readMetaStorage() {
  try {
    const raw = safeLocalStorage()?.getItem(META_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch { return {}; }
}

function writeMetaStorage(meta) {
  try { safeLocalStorage()?.setItem(META_STORAGE_KEY, JSON.stringify(meta || {})); } catch { /* ignore */ }
}

async function readCachedCatalogJson(meta = {}) {
  const idbVal = await catalogStore.get(IDB_KEY);
  if (isValidCatalogData(idbVal)) return idbVal;
  if (meta?.storage === 'idb') return null;
  try {
    const raw = safeLocalStorage()?.getItem(DATA_FALLBACK_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return isValidCatalogData(parsed) ? parsed : null;
  } catch { return null; }
}

async function writeCachedCatalogJson(catalogData) {
  const ok = await catalogStore.put(IDB_KEY, catalogData);
  if (ok) {
    try { safeLocalStorage()?.removeItem(DATA_FALLBACK_KEY); } catch { /* ignore */ }
    return 'idb';
  }
  try { safeLocalStorage()?.setItem(DATA_FALLBACK_KEY, JSON.stringify(catalogData)); } catch { /* ignore */ }
  return 'ls';
}

async function clearCachedCatalogStorage() {
  await catalogStore.delete(IDB_KEY);
  try {
    const ls = safeLocalStorage();
    ls?.removeItem(DATA_FALLBACK_KEY);
    ls?.removeItem(META_STORAGE_KEY);
  } catch { /* ignore */ }
}

function resolveRemoteBaseUrl() {
  const cfg = getRadioConfig();
  const raw = cfg.mediaSource === 'custom' ? cfg.customBaseUrl || cfg.r2BaseUrl : cfg.r2BaseUrl || RADIO_DEFAULT_R2_BASE;
  return normalizeRadioBaseUrl(raw);
}

function hasTrustedSyncedState(meta = {}) {
  if (catalogState.source === 'builtin') return false;
  if (Number(catalogState.schemaVersion) < BUILTIN_SCHEMA_VERSION) return false;
  if (!catalogState.tracks.length || !catalogState.catalogHash) return false;
  return !meta.catalogHash || meta.catalogHash === catalogState.catalogHash;
}

export async function refreshRemoteCatalog({ force = false, bypassCache = false } = {}) {
  ensureBuiltinReady();
  while (inflightRefresh) {
    if (!force || inflightForce) return inflightRefresh;
    await inflightRefresh.catch(() => {});
  }
  inflightForce = Boolean(force);
  inflightRefresh = (async () => {
    const cfg = getRadioConfig();
    if (!force && cfg.mediaSource === 'local') return { updated: false, skipped: true, reason: 'local_source', state: snapshotState() };
    const baseUrl = resolveRemoteBaseUrl();
    if (!baseUrl) return { updated: false, skipped: true, reason: 'empty_base_url', state: snapshotState() };
    if (/^file:/i.test(baseUrl)) return { updated: false, skipped: true, reason: 'file_protocol', state: snapshotState() };

    catalogState.isRefreshing = true;
    catalogState.lastError = '';
    notifySubscribers();
    const meta = readMetaStorage();
    const noCache = force || bypassCache;
    const cacheMode = noCache ? 'no-store' : 'no-cache';

    try {
      let [catalogRelPath, remoteHash, remoteVersion, remoteUpdatedAt] = ['catalog_curated.json', '', '', ''];
      let nextManifestEtag = meta.manifestEtag || '';
      const bust = noCache ? `?_t=${Date.now()}` : '';
      const canShortCircuit = !noCache && hasTrustedSyncedState(meta);

      const mRes = await fetchWithTimeout(`${baseUrl}r2_manifest.json${bust}`, {
        method: 'GET',
        etag: canShortCircuit && meta.manifestEtag ? meta.manifestEtag : '',
        cache: cacheMode,
        timeoutMs: 10000,
      });
      if (mRes.status === 304 && canShortCircuit) {
        catalogState.source = 'remote';
        return { updated: false, reason: 'up_to_date', source: 'remote', state: snapshotState() };
      }
      if (mRes.ok) {
        nextManifestEtag = mRes.headers?.get?.('etag') || nextManifestEtag;
        const manifest = await mRes.json();
        const manifestSchema = manifest?.schemaVersion != null ? Number(manifest.schemaVersion) : null;
        if (manifestSchema !== null && Number.isFinite(manifestSchema) && manifestSchema < BUILTIN_SCHEMA_VERSION) {
          return { updated: false, skipped: true, reason: 'remote_schema_older', state: snapshotState() };
        }
        remoteHash = String(manifest?.catalogHash || manifest?.hash || '').trim();
        remoteVersion = String(manifest?.version || '').trim();
        remoteUpdatedAt = String(manifest?.updatedAt || '').trim();
        if (typeof manifest?.catalogPath === 'string' && manifest.catalogPath.trim()) catalogRelPath = manifest.catalogPath.replace(/^\/+/, '');
        const sameHash = Boolean(remoteHash && remoteHash === meta.catalogHash && catalogState.catalogHash === remoteHash);
        const sameVer = !remoteVersion || remoteVersion === meta.version;
        if (canShortCircuit && sameHash && sameVer) {
          writeMetaStorage({ ...meta, manifestEtag: nextManifestEtag });
          catalogState.source = 'remote';
          if (remoteUpdatedAt) catalogState.updatedAt = remoteUpdatedAt;
          return { updated: false, reason: 'up_to_date', source: 'remote', state: snapshotState() };
        }
      } else if (mRes.status !== 404 && mRes.status !== 304) {
        throw new Error(`manifest_http_${mRes.status}`);
      }

      let cRes = await fetchWithTimeout(`${baseUrl}${catalogRelPath}${bust}`, {
        method: 'GET',
        etag: canShortCircuit && !remoteHash && meta.catalogEtag ? meta.catalogEtag : '',
        cache: cacheMode,
        timeoutMs: 10000,
      });
      if (cRes.status === 304) {
        if (canShortCircuit) {
          writeMetaStorage({ ...meta, manifestEtag: nextManifestEtag });
          catalogState.source = 'remote';
          return { updated: false, reason: 'up_to_date', source: 'remote', state: snapshotState() };
        }
        cRes = await fetchWithTimeout(`${baseUrl}${catalogRelPath}?_t=${Date.now()}`, {
          method: 'GET',
          cache: 'no-store',
          timeoutMs: 10000,
        });
      }
      if (!cRes.ok) throw new Error(`catalog_http_${cRes.status}`);

      const remoteCatalog = await cRes.json();
      if (!isValidCatalogData(remoteCatalog)) throw new Error('invalid_remote_catalog');
      const remoteSchema = Number(remoteCatalog.schemaVersion) || 1;
      if (remoteSchema < BUILTIN_SCHEMA_VERSION) return { updated: false, skipped: true, reason: 'remote_schema_older', state: snapshotState() };

      const nextCatalogEtag = cRes.headers?.get?.('etag') || '';
      const nextFp = computeCatalogFingerprint(remoteCatalog);
      const tracksChanged = nextFp !== catalogState.fingerprint;
      const nextHash = remoteHash || nextFp;

      const cacheStorage = await writeCachedCatalogJson(remoteCatalog);
      writeMetaStorage({
        manifestEtag: nextManifestEtag, catalogEtag: nextCatalogEtag, catalogHash: nextHash, storage: cacheStorage,
        fingerprint: nextFp, schemaVersion: remoteSchema, version: remoteVersion || remoteCatalog.version || '', updatedAt: remoteUpdatedAt,
      });

      if (tracksChanged || catalogState.source !== 'remote') {
        applyCatalogData(remoteCatalog, {
          source: 'remote', catalogHash: nextHash, etag: nextCatalogEtag || nextManifestEtag,
          updatedAt: remoteUpdatedAt, version: remoteVersion || remoteCatalog.version, fingerprint: nextFp,
        });
      }
      return { updated: tracksChanged, reason: tracksChanged ? 'updated' : 'up_to_date', source: 'remote', state: snapshotState() };
    } catch (err) {
      catalogState.lastError = err?.message || String(err);
      return { updated: false, reason: 'error', error: catalogState.lastError, source: catalogState.source, state: snapshotState() };
    } finally {
      catalogState.isRefreshing = false;
      inflightRefresh = null;
      inflightForce = false;
      notifySubscribers();
    }
  })();
  return inflightRefresh;
}

export async function initRadioCatalog({ awaitRemote = false } = {}) {
  ensureBuiltinReady();
  let staleCacheDiscarded = false;
  if (!initialized) {
    initialized = true;
    const meta = readMetaStorage();
    const cached = await readCachedCatalogJson(meta);
    if (isValidCatalogData(cached)) {
      const cachedSchemaVer = Number(cached.schemaVersion || meta.schemaVersion) || 1;
      if (cachedSchemaVer < BUILTIN_SCHEMA_VERSION) {
        await clearCachedCatalogStorage();
        staleCacheDiscarded = true;
      } else {
        const cachedFp = computeCatalogFingerprint(cached);
        if (cachedFp !== builtinFingerprint || cached.albums.length !== catalogState.albums.length) {
          applyCatalogData(cached, {
            source: 'cache', catalogHash: meta.catalogHash || cachedFp, etag: meta.catalogEtag || meta.manifestEtag || '',
            updatedAt: meta.updatedAt || '', version: meta.version || cached.version, fingerprint: cachedFp,
          });
          notifySubscribers();
        }
      }
    }
  }
  const syncPromise = refreshRemoteCatalog({ force: false, bypassCache: staleCacheDiscarded })
    .catch(() => ({ updated: false, state: snapshotState() }));
  if (awaitRemote) await syncPromise;
  return snapshotState();
}

export const getCatalogState = () => { ensureBuiltinReady(); return snapshotState(); };
export function subscribeRadioCatalog(fn) {
  if (typeof fn !== 'function') return () => {};
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
export function getPlaylists(category) {
  ensureBuiltinReady();
  if (!category) return catalogState.playlists.slice();
  const cat = String(category).trim().toLowerCase();
  return catalogState.playlists.filter((p) => p.category === cat);
}
export const getPlaylistById = (id) => { ensureBuiltinReady(); return id ? catalogState.playlistById.get(String(id).trim()) || null : null; };
export function getPlaylistTracks(id) {
  ensureBuiltinReady();
  const pl = getPlaylistById(id);
  return pl ? (pl.trackIds || []).map((tid) => catalogState.trackById.get(tid)).filter(Boolean) : [];
}
export const getTagFacets = () => {
  ensureBuiltinReady();
  if (!catalogState.facets) catalogState.facets = buildTagFacets(catalogState.tracks, catalogState.tagTaxonomy);
  return catalogState.facets;
};
export const filterTracks = (criteria = {}) => { ensureBuiltinReady(); return filterTracksInCatalog(catalogState.tracks, criteria); };
export const getTrackDisplayTags = (track) => buildTrackDisplayTags(track);
export function getCompactCatalogIndex() {
  ensureBuiltinReady();
  return catalogState.tracks.map((t) => ({
    id: t.id, title: t.title, vocalType: t.vocalType, region: t.region || '',
    isCharacterTheme: Boolean(t.isCharacterTheme),
    characters: Array.isArray(t.characters) ? t.characters.slice(0, 3) : [],
    storyCharacters: Array.isArray(t.storyCharacters) ? t.storyCharacters.slice(0, 3) : [],
    character: t.character || '', tags: Array.isArray(t.tags) ? t.tags.slice(0, 4) : [],
    scenes: Array.isArray(t.scenes) ? t.scenes.slice(0, 4) : [],
  }));
}
export function resetRadioCatalogForTest() {
  [initialized, inflightRefresh, inflightForce, builtinReady] = [false, null, false, true];
  builtinFingerprint = applyCatalogData(RADIO_CURATED_CATALOG, { source: 'builtin', version: RADIO_CURATED_CATALOG?.version || RADIO_CATALOG_VERSION });
  builtinLookups = { trackById: catalogState.trackById, albumById: catalogState.albumById, playlists: catalogState.playlists };
  catalogState.localFallbackCount = catalogState.tracks.length;
}
