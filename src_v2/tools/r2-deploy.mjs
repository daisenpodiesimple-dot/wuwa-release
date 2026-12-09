/**
 * src_v2/tools/r2-deploy.mjs — Cloudflare R2 V2 通道增量差异上传器
 *
 * 特性：
 *   1. 基于本地 `dist_r2/<channel>/.deploy-cache.json` 记录已上传对象的语义指纹（SHA-256），
 *      仅上传内容真正发生变化的文件，未变更文件自动跳过（传 `--force-r2` 可强制全量重传）。
 *   2. 对 JSON 清单自动忽略 `updatedAt` / `generatedAt` / `builtAt` 易变时间戳字段，避免无实质改动时重复上传。
 *   3. 内置瞬时网络断连（ECONNRESET / ETIMEDOUT）自动重试机制与逐文件落盘缓存。
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import https from 'node:https';

const sha256hex = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const hmac = (key, data) => crypto.createHmac('sha256', key).update(data).digest();
const rfc3986 = (str) =>
  encodeURIComponent(str).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());

function loadR2Config(r2ConfigPath) {
  const cfg = JSON.parse(fs.readFileSync(r2ConfigPath, 'utf8'));
  const endpointHost = new URL(cfg.endpoint).host;
  return { ...cfg, host: endpointHost, publicDomain: cfg.publicDomain.replace(/\/+$/, '') };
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

function computeFingerprint(buf, isJsonManifest = false) {
  if (!isJsonManifest) return sha256hex(buf);
  try {
    const parsed = JSON.parse(buf.toString('utf8'));
    return sha256hex(Buffer.from(JSON.stringify(stripVolatileTimestamps(parsed)), 'utf8'));
  } catch {
    return sha256hex(buf);
  }
}

function readDeployCache(cachePath) {
  try {
    if (!fs.existsSync(cachePath)) return {};
    const data = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
    return data && typeof data === 'object' ? data : {};
  } catch {
    return {};
  }
}

function writeDeployCache(cachePath, cacheObj) {
  fs.mkdirSync(path.dirname(cachePath), { recursive: true });
  fs.writeFileSync(cachePath, JSON.stringify(cacheObj, null, 2) + '\n', 'utf8');
}

function r2PutOnce(cfg, channelPrefix, key, buf, contentType, cacheControl) {
  if (!key.startsWith(`${channelPrefix}/`)) {
    throw new Error(`安全拦截：V2 构建器仅允许写入 ${channelPrefix}/ 前缀，实际目标: ${key}`);
  }
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const region = 'auto';
  const service = 's3';
  const payloadHash = sha256hex(buf);
  const pathEncoded = '/' + rfc3986(cfg.bucket) + '/' + key.split('/').map(rfc3986).join('/');

  const headers = {
    'cache-control': cacheControl,
    'content-length': String(buf.length),
    'content-type': contentType,
    host: cfg.host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };
  const sortedKeys = Object.keys(headers).sort();
  const canonicalHeaders = sortedKeys.map((k) => `${k}:${headers[k]}\n`).join('');
  const signedHeaders = sortedKeys.join(';');
  const canonicalReq = ['PUT', pathEncoded, '', canonicalHeaders, signedHeaders, payloadHash].join('\n');
  const scope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256hex(Buffer.from(canonicalReq))].join('\n');
  const kSigning = hmac(hmac(hmac(hmac('AWS4' + cfg.secretAccessKey, dateStamp), region), service), 'aws4_request');
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign).digest('hex');
  headers.authorization = `AWS4-HMAC-SHA256 Credential=${cfg.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  return new Promise((resolve, reject) => {
    const req = https.request(cfg.endpoint + pathEncoded, { method: 'PUT', headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    req.write(buf);
    req.end();
  });
}

async function r2PutWithRetry(cfg, channelPrefix, key, buf, contentType, cacheControl, maxRetries = 3) {
  let lastErr = null;
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const res = await r2PutOnce(cfg, channelPrefix, key, buf, contentType, cacheControl);
      if (res.status === 200) return res;
      lastErr = new Error(`上传 ${key} 失败: HTTP ${res.status}`);
    } catch (err) {
      lastErr = err;
    }
    if (attempt < maxRetries) {
      await new Promise((r) => setTimeout(r, 500 * attempt));
    }
  }
  throw lastErr;
}

export async function deployBetaArtifacts({
  r2ConfigPath,
  channelPrefix,
  r2ChannelDir,
  cardSyncDir,
  scriptResults,
  regexResults,
  releasePkg,
  forceAll = false,
}) {
  const cfg = loadR2Config(r2ConfigPath);
  const cachePath = path.join(r2ChannelDir, '.deploy-cache.json');
  const deployCache = forceAll ? {} : readDeployCache(cachePath);
  const nowIso = new Date().toISOString();
  let uploadedCount = 0;
  let skippedCount = 0;

  console.log(
    `\n🚀 ${forceAll ? '全量' : '增量'}部署 V2 云端产物至 R2 隔离通道 (${cfg.publicDomain}/${channelPrefix}/)...`
  );

  async function uploadIfChanged(key, buf, contentType, cacheControl, { isJsonManifest = false, silent = false } = {}) {
    const fp = computeFingerprint(buf, isJsonManifest);
    if (!forceAll && deployCache[key] === fp) {
      skippedCount++;
      return false;
    }
    await r2PutWithRetry(cfg, channelPrefix, key, buf, contentType, cacheControl);
    deployCache[key] = fp;
    writeDeployCache(cachePath, deployCache);
    uploadedCount++;
    if (!silent) console.log(`   ✅ ${key}`);
    return true;
  }

  // 1. 外置热更新脚本 + scripts/manifest.json（优先复用 build.mjs 落盘清单，保证本地与远端完全一致）
  const publishableScripts = scriptResults.filter((item) => !item.meta.skipR2Deploy);
  const localManifestPath = path.join(r2ChannelDir, 'scripts', 'manifest.json');
  const hasLocalManifest = fs.existsSync(localManifestPath);
  const scriptsMeta = {};
  for (const item of publishableScripts) {
    const buf = Buffer.from(item.code, 'utf8');
    const fullHash = item.fullHash || sha256hex(buf);
    const shortHash = item.shortHash || fullHash.slice(0, 8);
    const fileName = item.hashedFileName || `${item.meta.name}.${shortHash}.js`;
    const key = `${channelPrefix}/scripts/${fileName}`;
    await uploadIfChanged(key, buf, 'application/javascript; charset=utf-8', 'public, max-age=31536000, immutable');
    if (!hasLocalManifest) {
      scriptsMeta[item.meta.name] = {
        version: item.meta.version || '2.0.0',
        displayName: item.meta.displayName || item.meta.name,
        file: fileName,
        hash: fullHash,
        shortHash,
        size: buf.length,
        updatedAt: nowIso,
      };
    }
  }
  const sManifestBuf = hasLocalManifest
    ? fs.readFileSync(localManifestPath)
    : Buffer.from(
        JSON.stringify({ schema: 2, channel: channelPrefix, updatedAt: nowIso, scripts: scriptsMeta }, null, 2) + '\n',
        'utf8'
      );
  await uploadIfChanged(
    `${channelPrefix}/scripts/manifest.json`,
    sManifestBuf,
    'application/json; charset=utf-8',
    'no-cache, no-store, must-revalidate',
    { isJsonManifest: true }
  );

  // 2. 云端开局大厅 + 精选剧本 + 封面图
  for (const reg of regexResults) {
    const cloud = reg.cloudOpeningArtifacts;
    if (!cloud) continue;
    await uploadIfChanged(
      `${channelPrefix}/opening/${cloud.hallFileName}`,
      cloud.hallBuf,
      'text/html; charset=utf-8',
      'public, max-age=31536000, immutable'
    );
    await uploadIfChanged(
      `${channelPrefix}/opening/opening-manifest.json`,
      cloud.openingManifestBuf,
      'application/json; charset=utf-8',
      'no-cache, no-store, must-revalidate',
      { isJsonManifest: true }
    );

    let presetUploaded = 0;
    for (const p of cloud.presetFiles) {
      const changed = await uploadIfChanged(
        `${channelPrefix}/opening/presets/${p.file}`,
        Buffer.isBuffer(p.content) ? p.content : Buffer.from(p.content, 'utf8'),
        'text/plain; charset=utf-8',
        'no-cache',
        { silent: true }
      );
      if (changed) presetUploaded++;
    }
    if (presetUploaded > 0) {
      console.log(`   ✅ ${channelPrefix}/opening/presets/* (变更 ${presetUploaded}/${cloud.presetFiles.length} 篇剧本)`);
    }
    if (cloud.presetsManifestBuf) {
      await uploadIfChanged(
        `${channelPrefix}/opening/presets/presets-manifest.json`,
        cloud.presetsManifestBuf,
        'application/json; charset=utf-8',
        'no-cache, no-store, must-revalidate',
        { isJsonManifest: true }
      );
    }
  }

  const cardCoverPath = path.join(cardSyncDir, '头像.png');
  if (fs.existsSync(cardCoverPath)) {
    const coverBuf = fs.readFileSync(cardCoverPath);
    await uploadIfChanged(`${channelPrefix}/opening/cover.png`, coverBuf, 'image/png', 'no-cache');
  }

  // 3. 全量正则清单 + 受管脚本树清单 + 编码世界书包 + 总控 release-manifest.json
  if (releasePkg) {
    await uploadIfChanged(
      `${channelPrefix}/regex/regex-manifest.json`,
      Buffer.from(releasePkg.regexManifestText, 'utf8'),
      'application/json; charset=utf-8',
      'no-cache, no-store, must-revalidate',
      { isJsonManifest: true }
    );
    if (releasePkg.scriptTreesManifestText) {
      await uploadIfChanged(
        `${channelPrefix}/scripts/script-trees-manifest.json`,
        Buffer.from(releasePkg.scriptTreesManifestText, 'utf8'),
        'application/json; charset=utf-8',
        'no-cache, no-store, must-revalidate',
        { isJsonManifest: true }
      );
    }
    const wbBuf = releasePkg.wbPayloadBuf || Buffer.from(releasePkg.wbEncodedText, 'utf8');
    await uploadIfChanged(
      `${channelPrefix}/worldbook/${releasePkg.wbFileName}`,
      wbBuf,
      'application/octet-stream',
      'public, max-age=31536000, immutable'
    );
    if (typeof releasePkg.changelogText === 'string') {
      await uploadIfChanged(
        `${channelPrefix}/changelog.md`,
        Buffer.from(releasePkg.changelogText, 'utf8'),
        'text/markdown; charset=utf-8',
        'no-cache, no-store, must-revalidate'
      );
    }
    await uploadIfChanged(
      `${channelPrefix}/release-manifest.json`,
      Buffer.from(JSON.stringify(releasePkg.releaseManifest, null, 2) + '\n', 'utf8'),
      'application/json; charset=utf-8',
      'no-cache, no-store, must-revalidate',
      { isJsonManifest: true }
    );
  }

  console.log(`☁️  R2 同步完成：上传 ${uploadedCount} 个变更文件，跳过 ${skippedCount} 个未变更文件。`);
}
