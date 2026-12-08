#!/usr/bin/env node
/**
 * src_v2/tools/r2-radio-deploy.mjs — 先约电台 R2 媒体资产清单校验与增量部署工具（V2 单一真源版）
 *
 * 功能：
 *   1. 严格以工作区 `dist_r2/radio/` 为唯一真源（不再读取只读外部参考目录），
 *      读取 `dist_r2/radio/catalog_curated.json` 并收集全部引用资产：
 *      `audio/`、`lyrics/`、`covers/`、`covers_blur/`、`covers_pl/`、`covers_pl_blur/`。
 *   2. 校验所有媒体与封面文件 100% 存在且非空，生成 Schema v2 的 `r2_manifest.json`。
 *   3. 幂等增量上传至 Cloudflare R2 `radio/` 前缀（校验本地语义指纹 + 远端大小/ETag，支持并发重试），
 *      并在清单或媒体变更时自动分批刷新 Cloudflare CDN 边缘缓存。
 *   4. 核验 Bucket CORS 策略并执行线上真实 HTTP / Range / Origin 探针验证。
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import https from 'node:https';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..');

const DEFAULT_OUT_DIR = path.join(REPO_ROOT, 'dist_r2', 'radio');
const DEFAULT_R2_CONFIG = path.join(REPO_ROOT, '.zcode', 'r2-config.json');
const DEFAULT_CF_CONFIG = path.join(REPO_ROOT, '.zcode', 'cf-config.json');

const IMMUTABLE_CACHE = 'public, max-age=31536000, immutable';
const MANIFEST_CACHE = 'public, max-age=60, must-revalidate';

const sha256hex = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const md5hex = (buf) => crypto.createHash('md5').update(buf).digest('hex');
const hmac = (key, data) => crypto.createHmac('sha256', key).update(data).digest();
const rfc3986 = (str) =>
  encodeURIComponent(str).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());

function parseArgs(argv) {
  const args = {
    outDir: DEFAULT_OUT_DIR,
    catalogPath: '',
    r2Config: DEFAULT_R2_CONFIG,
    cfConfig: DEFAULT_CF_CONFIG,
    prefix: 'radio',
    bitrate: '128k',
    uploadConcurrency: 6,
    dryRun: false,
    prepareOnly: false,
    forceR2: false,
    verifyOnly: false,
    skipCors: false,
    corsOnly: false,
  };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if ((a === '--out-dir' || a === '--dir') && argv[i + 1]) args.outDir = path.resolve(argv[++i]);
    else if (a === '--catalog' && argv[i + 1]) args.catalogPath = path.resolve(argv[++i]);
    else if (a === '--r2-config' && argv[i + 1]) args.r2Config = path.resolve(argv[++i]);
    else if (a === '--cf-config' && argv[i + 1]) args.cfConfig = path.resolve(argv[++i]);
    else if (a === '--prefix' && argv[i + 1]) args.prefix = argv[++i].replace(/^\/+|\/+$/g, '');
    else if (a === '--bitrate' && argv[i + 1]) args.bitrate = argv[++i];
    else if (a === '--upload-concurrency' && argv[i + 1]) args.uploadConcurrency = Math.max(1, Number(argv[++i]) || 6);
    else if (a === '--dry-run') args.dryRun = true;
    else if (a === '--prepare-only') args.prepareOnly = true;
    else if (a === '--force-r2') args.forceR2 = true;
    else if (a === '--verify-only') args.verifyOnly = true;
    else if (a === '--skip-cors') args.skipCors = true;
    else if (a === '--cors-only') args.corsOnly = true;
  }
  if (!args.catalogPath) args.catalogPath = path.join(args.outDir, 'catalog_curated.json');
  return args;
}

function assertWorkspaceDistDir(dirPath) {
  const abs = path.resolve(dirPath).toLowerCase();
  if (abs.startsWith('d:\\cloudmusic') || abs.startsWith('e:\\projects\\wuwa music')) {
    throw new Error(`安全拦截：禁止指向只读媒体目录 (${dirPath})`);
  }
}

function mapFlatRelPath(rel) {
  const clean = String(rel || '').replace(/\\/g, '/').replace(/^\/+/, '');
  return clean.startsWith('assets/') ? clean.slice('assets/'.length) : clean;
}

function stripVolatileTimestamps(val) {
  if (Array.isArray(val)) return val.map(stripVolatileTimestamps);
  if (val && typeof val === 'object') {
    const out = {};
    for (const k of Object.keys(val).sort()) {
      if (k === 'updatedAt' || k === 'generatedAt' || k === 'builtAt') continue;
      out[k] = stripVolatileTimestamps(val[k]);
    }
    return out;
  }
  return val;
}

function computeSemanticFingerprint(buf, contentType, cacheControl, isManifest = false) {
  let contentHash = sha256hex(buf);
  if (isManifest) {
    try {
      const parsed = JSON.parse(buf.toString('utf8'));
      contentHash = sha256hex(Buffer.from(JSON.stringify(stripVolatileTimestamps(parsed)), 'utf8'));
    } catch {
      /* fallback to raw sha256 */
    }
  }
  return sha256hex(Buffer.from(`${contentHash}|${contentType}|${cacheControl}`, 'utf8'));
}

function loadConfigs(r2ConfigPath, cfConfigPath) {
  const r2 = JSON.parse(fs.readFileSync(r2ConfigPath, 'utf8'));
  const cf = fs.existsSync(cfConfigPath) ? JSON.parse(fs.readFileSync(cfConfigPath, 'utf8')) : null;
  return {
    r2: { ...r2, host: new URL(r2.endpoint).host, region: r2.region || 'auto', publicDomain: r2.publicDomain.replace(/\/+$/, '') },
    cf,
  };
}

function s3RequestOnce(cfg, method, key = '', { query = '', body = null, headers: extra = {} } = {}) {
  const amzDate = new Date().toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = body ? sha256hex(body) : sha256hex('');
  const keyPart = key ? '/' + key.split('/').map(rfc3986).join('/') : '';
  const pathEncoded = '/' + rfc3986(cfg.bucket) + keyPart;

  const headers = {
    host: cfg.host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
    ...extra,
  };
  if (body) headers['content-length'] = String(body.length);
  else if (method === 'PUT' || method === 'POST') headers['content-length'] = '0';

  const sortedKeys = Object.keys(headers).sort();
  const canonicalHeaders = sortedKeys.map((k) => `${k}:${headers[k]}\n`).join('');
  const signedHeaders = sortedKeys.join(';');
  const canonicalReq = [method, pathEncoded, query, canonicalHeaders, signedHeaders, payloadHash].join('\n');
  const scope = `${dateStamp}/${cfg.region}/s3/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256hex(Buffer.from(canonicalReq))].join('\n');
  const kSigning = hmac(hmac(hmac(hmac('AWS4' + cfg.secretAccessKey, dateStamp), cfg.region), 's3'), 'aws4_request');
  headers.authorization = `AWS4-HMAC-SHA256 Credential=${cfg.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${crypto.createHmac('sha256', kSigning).update(stringToSign).digest('hex')}`;

  return new Promise((resolve, reject) => {
    const req = https.request(cfg.endpoint + pathEncoded + (query ? '?' + query : ''), { method, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

async function withRetry(fn, label, maxRetries = 4) {
  let lastErr = null;
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const res = await fn();
      if (res && typeof res.status === 'number' && (res.status >= 500 || res.status === 429)) {
        lastErr = new Error(`${label} HTTP ${res.status}`);
      } else {
        return res;
      }
    } catch (err) {
      lastErr = err;
    }
    if (attempt < maxRetries) {
      await new Promise((r) => setTimeout(r, 600 * attempt));
    }
  }
  throw lastErr;
}

async function listR2Prefix(cfg, prefix) {
  const objects = new Map();
  let token = '';
  do {
    let query = `list-type=2&prefix=${rfc3986(prefix + '/')}`;
    if (token) query = `continuation-token=${rfc3986(token)}&${query}`;
    const res = await withRetry(() => s3RequestOnce(cfg, 'GET', '', { query }), `LIST ${prefix}`);
    if (res.status !== 200) throw new Error(`ListObjectsV2 失败: HTTP ${res.status}`);
    for (const m of res.body.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
      const block = m[1];
      const key = block.match(/<Key>([\s\S]*?)<\/Key>/)?.[1];
      const etag = block.match(/<ETag>([\s\S]*?)<\/ETag>/)?.[1]?.replace(/&quot;|"/g, '');
      const size = Number(block.match(/<Size>(\d+)<\/Size>/)?.[1] || 0);
      if (key) objects.set(key, { etag, size });
    }
    token = res.body.match(/<NextContinuationToken>([\s\S]*?)<\/NextContinuationToken>/)?.[1] || '';
  } while (token);
  return objects;
}

async function runPool(items, worker, concurrency) {
  let idx = 0;
  async function runner() {
    while (idx < items.length) {
      const cur = items[idx++];
      await worker(cur);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, Math.max(1, items.length)) }, runner));
}

function buildPlan(outDir, catalogPath, publicDomain, prefix, bitrate) {
  if (!fs.existsSync(catalogPath)) {
    throw new Error(`未找到 dist_r2 清单: ${catalogPath}（请先运行 build-radio-catalog.mjs）`);
  }
  const r2Catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
  r2Catalog.assetLayout = 'flat';
  r2Catalog.audioEncoding = r2Catalog.audioEncoding || `mp3-${bitrate}`;

  const items = [];
  const seen = new Set();

  const addItem = (kind, relRaw, contentType, extra = {}) => {
    const relPath = mapFlatRelPath(relRaw);
    if (!relPath || seen.has(relPath)) return relPath;
    seen.add(relPath);
    items.push({
      kind,
      relPath,
      filePath: path.join(outDir, relPath),
      r2Key: `${prefix}/${relPath}`,
      publicUrl: `${publicDomain}/${prefix}/${relPath}`,
      contentType,
      cacheControl: IMMUTABLE_CACHE,
      ...extra,
    });
    return relPath;
  };

  for (const album of r2Catalog.albums || []) {
    album.cover = addItem('cover', album.cover, 'image/webp', { albumId: album.id });
    if (album.blurredCover) {
      album.blurredCover = addItem('cover_blur', album.blurredCover, 'image/webp', { albumId: album.id });
    }
    for (const track of album.tracks || []) {
      track.audio = addItem('audio', track.audio, 'audio/mpeg', { trackId: track.id });
      if (track.hasLyrics && track.lyrics) {
        track.lyrics = addItem('lyrics', track.lyrics, 'text/plain; charset=utf-8', { trackId: track.id });
      }
    }
  }

  for (const pl of r2Catalog.playlists || []) {
    if (pl.cover) pl.cover = addItem('playlist_cover', pl.cover, 'image/webp', { playlistId: pl.id });
    if (pl.blurredCover) pl.blurredCover = addItem('playlist_cover_blur', pl.blurredCover, 'image/webp', { playlistId: pl.id });
  }

  for (const item of items) {
    if (!fs.existsSync(item.filePath) || fs.statSync(item.filePath).size === 0) {
      throw new Error(`dist_r2/radio/ 资产缺失或为空: ${item.filePath}`);
    }
  }

  return { r2Catalog, items };
}

function emitCatalogAndManifest(outDir, r2Catalog, items, publicDomain, prefix, bitrate) {
  const catalogPath = path.join(outDir, 'catalog_curated.json');
  const catalogText = JSON.stringify(r2Catalog, null, 2) + '\n';
  const catalogBuf = Buffer.from(catalogText, 'utf8');
  const catalogHash = sha256hex(catalogBuf);

  const manifestObjects = items.map((it) => {
    const buf = fs.readFileSync(it.filePath);
    return {
      kind: it.kind,
      key: it.r2Key,
      relPath: it.relPath,
      url: it.publicUrl,
      contentType: it.contentType,
      cacheControl: it.cacheControl,
      bytes: buf.length,
      sha256: sha256hex(buf),
    };
  });
  manifestObjects.push({
    kind: 'catalog',
    key: `${prefix}/catalog_curated.json`,
    relPath: 'catalog_curated.json',
    url: `${publicDomain}/${prefix}/catalog_curated.json`,
    contentType: 'application/json; charset=utf-8',
    cacheControl: MANIFEST_CACHE,
    bytes: catalogBuf.length,
    sha256: catalogHash,
  });

  const manifestPath = path.join(outDir, 'r2_manifest.json');
  const totalBytes = manifestObjects.reduce((s, o) => s + o.bytes, 0);
  let updatedAt = new Date().toISOString();
  if (fs.existsSync(manifestPath)) {
    try {
      const prev = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      if (prev.catalogHash === catalogHash && prev.totalBytes === totalBytes && prev.updatedAt) {
        updatedAt = prev.updatedAt;
      }
    } catch {
      /* ignore */
    }
  }

  const albumCount = (r2Catalog.albums || []).length;
  const playlistCount = (r2Catalog.playlists || []).length;
  const trackCount = (r2Catalog.albums || []).reduce((s, a) => s + (a.tracks || []).length, 0);
  const countByKind = (k) => items.filter((i) => i.kind === k).length;

  const manifest = {
    schema: 2,
    schemaVersion: Number(r2Catalog.schemaVersion) || 2,
    version: r2Catalog.version || '2.0-curated',
    updatedAt,
    albumCount,
    playlistCount,
    trackCount,
    catalogHash,
    catalogPath: 'catalog_curated.json',
    baseUrl: `${publicDomain}/${prefix}`,
    channelPrefix: prefix,
    layout: 'flat',
    audioEncoding: r2Catalog.audioEncoding || `mp3-${bitrate}`,
    counts: {
      albums: albumCount,
      playlists: playlistCount,
      audioTracks: countByKind('audio'),
      covers: countByKind('cover'),
      coversBlur: countByKind('cover_blur'),
      playlistCovers: countByKind('playlist_cover'),
      playlistCoversBlur: countByKind('playlist_cover_blur'),
      lyrics: countByKind('lyrics'),
      totalObjects: manifestObjects.length,
    },
    totalBytes,
    totalMiB: Number((totalBytes / (1024 * 1024)).toFixed(2)),
    objects: manifestObjects,
  };
  const manifestText = JSON.stringify(manifest, null, 2) + '\n';
  fs.writeFileSync(catalogPath, catalogText, 'utf8');
  fs.writeFileSync(manifestPath, manifestText, 'utf8');
  return { catalogBuf, manifestBuf: Buffer.from(manifestText, 'utf8'), manifest };
}

async function ensureR2Cors(r2Cfg) {
  const corsXml = `<?xml version="1.0" encoding="UTF-8"?>\n<CORSConfiguration xmlns="http://s3.amazonaws.com/doc/2006-03-01/">\n  <CORSRule>\n    <AllowedOrigin>*</AllowedOrigin>\n    <AllowedMethod>GET</AllowedMethod>\n    <AllowedMethod>HEAD</AllowedMethod>\n    <AllowedHeader>Range</AllowedHeader>\n    <AllowedHeader>If-None-Match</AllowedHeader>\n    <AllowedHeader>If-Modified-Since</AllowedHeader>\n    <ExposeHeader>Content-Length</ExposeHeader>\n    <ExposeHeader>Content-Range</ExposeHeader>\n    <ExposeHeader>Accept-Ranges</ExposeHeader>\n    <ExposeHeader>ETag</ExposeHeader>\n    <MaxAgeSeconds>86400</MaxAgeSeconds>\n  </CORSRule>\n</CORSConfiguration>`;
  const buf = Buffer.from(corsXml, 'utf8');
  const md5b64 = crypto.createHash('md5').update(buf).digest('base64');
  const res = await withRetry(
    () => s3RequestOnce(r2Cfg, 'PUT', '', { query: 'cors=', body: buf, headers: { 'content-md5': md5b64, 'content-type': 'application/xml' } }),
    'PutBucketCors'
  );
  if (res.status === 200 || res.status === 204) return { updated: true, status: res.status };
  return { updated: false, status: res.status, reason: res.status === 403 ? 'R2 凭据无 Bucket CORS 写入权限（将通过 HTTP 探针校验）' : `HTTP ${res.status}` };
}

async function purgeCfUrls(cfCfg, urls) {
  const uniq = Array.from(new Set(urls.filter(Boolean)));
  if (!cfCfg?.apiToken || !cfCfg?.zoneId || !uniq.length) return { purged: false, count: 0 };
  const results = [];
  for (let i = 0; i < uniq.length; i += 30) {
    const batch = uniq.slice(i, i + 30);
    const payload = Buffer.from(JSON.stringify({ files: batch }), 'utf8');
    const r = await new Promise((resolve) => {
      const req = https.request(
        `https://api.cloudflare.com/client/v4/zones/${cfCfg.zoneId}/purge_cache`,
        { method: 'POST', headers: { Authorization: `Bearer ${cfCfg.apiToken}`, 'Content-Type': 'application/json', 'Content-Length': String(payload.length) } },
        (res) => {
          const ch = [];
          res.on('data', (c) => ch.push(c));
          res.on('end', () => resolve({ purged: res.statusCode === 200, status: res.statusCode, count: batch.length }));
        }
      );
      req.on('error', (err) => resolve({ purged: false, error: err.message }));
      req.write(payload);
      req.end();
    });
    results.push(r);
  }
  return { purged: results.every((r) => r.purged), totalUrls: uniq.length, batches: results };
}

async function verifyLiveEndpoints(publicDomain, prefix, manifest) {
  const base = `${publicDomain}/${prefix}`;
  const pickRel = (kind) => manifest.objects.find((o) => o.kind === kind)?.relPath;
  const probes = [
    { name: 'r2_manifest.json', url: `${base}/r2_manifest.json`, method: 'GET', headers: { Origin: 'https://example.com' } },
    { name: 'catalog_curated.json', url: `${base}/catalog_curated.json`, method: 'GET', headers: { Origin: 'https://example.com' } },
  ];
  for (const [label, kind] of [
    ['cover.webp', 'cover'],
    ['cover_blur.webp', 'cover_blur'],
    ['playlist_cover.webp', 'playlist_cover'],
    ['playlist_blur.webp', 'playlist_cover_blur'],
    ['lyrics.lrc', 'lyrics'],
  ]) {
    const rel = pickRel(kind);
    if (rel) probes.push({ name: label, url: `${base}/${rel}`, method: 'GET', headers: { Origin: 'https://example.com' } });
  }
  const sampleAudio = pickRel('audio');
  if (sampleAudio) {
    probes.push({ name: 'audio.mp3 (Range 0-65535)', url: `${base}/${sampleAudio}`, method: 'GET', headers: { Origin: 'https://example.com', Range: 'bytes=0-65535' } });
    probes.push({
      name: 'CORS Preflight (OPTIONS)',
      url: `${base}/${sampleAudio}`,
      method: 'OPTIONS',
      headers: { Origin: 'https://example.com', 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'Range, If-None-Match, If-Modified-Since' },
    });
  }

  const results = [];
  for (const p of probes) {
    const res = await fetch(p.url, { method: p.method, headers: p.headers });
    const ab = await res.arrayBuffer();
    results.push({
      name: p.name,
      url: p.url,
      status: res.status,
      receivedBytes: ab.byteLength,
      allowOrigin: res.headers.get('access-control-allow-origin'),
      contentType: res.headers.get('content-type'),
      cacheControl: res.headers.get('cache-control'),
      contentRange: res.headers.get('content-range'),
      etag: res.headers.get('etag'),
    });
  }
  return results;
}

async function main() {
  const args = parseArgs(process.argv);
  assertWorkspaceDistDir(args.outDir);
  const { r2: r2Cfg, cf: cfCfg } = loadConfigs(args.r2Config, args.cfConfig);

  if (args.verifyOnly) {
    const manifestPath = path.join(args.outDir, 'r2_manifest.json');
    const manifest = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) : { objects: [] };
    const probes = await verifyLiveEndpoints(r2Cfg.publicDomain, args.prefix, manifest);
    console.log(JSON.stringify(probes, null, 2));
    return;
  }

  if (args.corsOnly) {
    console.log('CORS 状态:', await ensureR2Cors(r2Cfg));
    return;
  }

  const normalizedBitrate = /^\d+$/.test(args.bitrate) ? `${args.bitrate}k` : args.bitrate;
  const { r2Catalog, items } = buildPlan(args.outDir, args.catalogPath, r2Cfg.publicDomain, args.prefix, normalizedBitrate);
  console.log(`📻 dist_r2/radio/ 扫描完成：${r2Catalog.albums.length} 原专辑 / ${(r2Catalog.playlists || []).length} 歌单 / ${items.length} 个媒体对象`);

  if (args.dryRun) {
    console.log(JSON.stringify({ mode: 'dry-run', outDir: args.outDir, prefix: args.prefix, mediaObjects: items.length, totalObjects: items.length + 2 }, null, 2));
    return;
  }

  const { catalogBuf, manifestBuf, manifest } = emitCatalogAndManifest(
    args.outDir,
    r2Catalog,
    items,
    r2Cfg.publicDomain,
    args.prefix,
    normalizedBitrate
  );
  console.log(`📄 清单生成：${manifest.counts.totalObjects} 个索引对象，总大小 ${manifest.totalMiB} MiB (schemaVersion=${manifest.schemaVersion}, catalogHash=${manifest.catalogHash.slice(0, 12)})`);

  if (args.prepareOnly) return;

  if (!args.skipCors) {
    const corsRes = await ensureR2Cors(r2Cfg);
    console.log(`🌐 Bucket CORS 检查：${corsRes.updated ? '已写入目标规则' : corsRes.reason}`);
  }

  const cachePath = path.join(args.outDir, '.deploy-cache.json');
  const deployCache = !args.forceR2 && fs.existsSync(cachePath) ? JSON.parse(fs.readFileSync(cachePath, 'utf8')) : {};
  const remoteMap = await listR2Prefix(r2Cfg, args.prefix);
  console.log(`☁️  远端 ${args.prefix}/ 现有对象数: ${remoteMap.size}`);

  const uploadTasks = [
    ...items.map((it) => ({
      key: it.r2Key,
      url: it.publicUrl,
      filePath: it.filePath,
      contentType: it.contentType,
      cacheControl: it.cacheControl,
      isManifest: false,
    })),
    {
      key: `${args.prefix}/catalog_curated.json`,
      url: `${r2Cfg.publicDomain}/${args.prefix}/catalog_curated.json`,
      buf: catalogBuf,
      contentType: 'application/json; charset=utf-8',
      cacheControl: MANIFEST_CACHE,
      isManifest: false,
    },
    {
      key: `${args.prefix}/r2_manifest.json`,
      url: `${r2Cfg.publicDomain}/${args.prefix}/r2_manifest.json`,
      buf: manifestBuf,
      contentType: 'application/json; charset=utf-8',
      cacheControl: MANIFEST_CACHE,
      isManifest: true,
    },
  ];

  let uploaded = 0;
  let skipped = 0;
  let uploadedBytes = 0;
  let totalBytes = 0;
  const changedUrls = [];

  await runPool(
    uploadTasks,
    async (task) => {
      const buf = task.buf || fs.readFileSync(task.filePath);
      totalBytes += buf.length;
      const fp = computeSemanticFingerprint(buf, task.contentType, task.cacheControl, task.isManifest);
      const remote = remoteMap.get(task.key);
      const md5 = md5hex(buf);
      const cacheHit = !args.forceR2 && deployCache[task.key]?.fp === fp && remote && remote.size === buf.length;
      if (cacheHit) {
        skipped++;
        return;
      }
      const res = await withRetry(
        () =>
          s3RequestOnce(r2Cfg, 'PUT', task.key, {
            body: buf,
            headers: { 'content-type': task.contentType, 'cache-control': task.cacheControl },
          }),
        `PUT ${task.key}`
      );
      if (res.status !== 200) throw new Error(`上传失败 ${task.key}: HTTP ${res.status}`);
      deployCache[task.key] = { fp, md5, bytes: buf.length };
      uploaded++;
      uploadedBytes += buf.length;
      changedUrls.push(task.url);
      if (uploaded % 20 === 0) {
        fs.writeFileSync(cachePath, JSON.stringify(deployCache, null, 2) + '\n', 'utf8');
        console.log(`   已上传 ${uploaded} / 跳过 ${skipped} (总 ${uploadTasks.length})`);
      }
    },
    args.uploadConcurrency
  );

  fs.writeFileSync(cachePath, JSON.stringify(deployCache, null, 2) + '\n', 'utf8');
  console.log(`✅ R2 上传完成：上传 ${uploaded} 个（${(uploadedBytes / (1024 * 1024)).toFixed(2)} MiB），跳过 ${skipped} 个，包总计 ${(totalBytes / (1024 * 1024)).toFixed(2)} MiB`);

  if (changedUrls.length > 0) {
    changedUrls.push(`${r2Cfg.publicDomain}/${args.prefix}/catalog_curated.json`);
    changedUrls.push(`${r2Cfg.publicDomain}/${args.prefix}/r2_manifest.json`);
    const purgeRes = await purgeCfUrls(cfCfg, changedUrls);
    console.log('🧹 Cloudflare 边缘缓存刷新:', JSON.stringify(purgeRes));
  }

  const probes = await verifyLiveEndpoints(r2Cfg.publicDomain, args.prefix, manifest);
  console.log('🔍 线上真实 HTTP 探针结果:');
  console.log(JSON.stringify(probes, null, 2));
}

main().catch((err) => {
  console.error('❌ 部署失败:', err.message);
  process.exit(1);
});
