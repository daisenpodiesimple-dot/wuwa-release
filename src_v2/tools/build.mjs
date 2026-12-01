#!/usr/bin/env node
/**
 * src_v2/tools/build.mjs — V2 标准 ESM 统一构建器（脚本 + 正则 + 云端开场大厅 + 世界书包 + R2 v2-beta 部署）
 *
 * 用法：
 *   node src_v2/tools/build.mjs                          # 构建所有 packages/* 并执行 verify
 *   node src_v2/tools/build.mjs --sync-local             # 将完整构建脚本与正则写入 tavern_sync 本地离线联调
 *   node src_v2/tools/build.mjs --install-loader         # 将轻量 R2 Loader 与云端加载壳正则写入 tavern_sync
 *   node src_v2/tools/build.mjs --deploy-beta            # 全量构建 + 打包世界书/正则清单 + 上传 R2 v2-beta/
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import https from 'node:https';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { buildFullReleaseBundle } from './release-packager.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const V2_ROOT = path.resolve(__dirname, '..');
const WORKSPACE_ROOT = path.resolve(V2_ROOT, '..');
const PACKAGES_DIR = path.join(V2_ROOT, 'packages');
const BETA_R2_PREFIX = 'v2-beta';
const DIST_CARD_DIR = path.join(WORKSPACE_ROOT, 'dist_card');
const DIST_R2_CHANNEL_DIR = path.join(WORKSPACE_ROOT, 'dist_r2', BETA_R2_PREFIX);
const CARD_SYNC_DIR = path.join(WORKSPACE_ROOT, 'tavern_sync', 'Character', 'WuWa Solaris-3 MVU Edition');
const VERIFY_SCRIPT = path.join(__dirname, 'verify.mjs');
const CHECK_HTML_SCRIPT = path.join(WORKSPACE_ROOT, '.zcode', 'check-html.mjs');
const SENTINEL_TEMPLATE_PATH = path.join(WORKSPACE_ROOT, 'scripts_src', 'shared', 'sentinel.template.js');
const LOADER_V2_TEMPLATE_PATH = path.join(__dirname, 'loader.v2.template.js');
const OPENING_SHELL_TEMPLATE_PATH = path.join(__dirname, 'opening-shell.template.html');
const R2_CONFIG_PATH = path.join(WORKSPACE_ROOT, '.zcode', 'r2-config.json');

const args = process.argv.slice(2);
const hasFlag = (f) => args.includes(f);
const noMinify = hasFlag('--no-minify');
const deployBeta = hasFlag('--deploy-beta');
const syncLocal = hasFlag('--sync-local');
const installLoader = hasFlag('--install-loader');
const packageRelease = hasFlag('--package-release') || deployBeta;

const sha256hex = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const hmac = (key, data) => crypto.createHmac('sha256', key).update(data).digest();
const rfc3986 = (s) =>
  encodeURIComponent(s).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());

function discoverPackages() {
  if (!fs.existsSync(PACKAGES_DIR)) return [];
  const requested = args.filter((a) => !a.startsWith('--'));
  const all = fs
    .readdirSync(PACKAGES_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory() && fs.existsSync(path.join(PACKAGES_DIR, d.name, 'package.meta.json')))
    .map((d) => {
      const dir = path.join(PACKAGES_DIR, d.name);
      const meta = JSON.parse(fs.readFileSync(path.join(dir, 'package.meta.json'), 'utf8'));
      return { folder: d.name, dir, meta };
    })
    .filter((p) => p.meta.enabled !== false);

  if (requested.length === 0) return all;
  return all.filter((p) => requested.includes(p.folder) || requested.includes(p.meta.name));
}

async function bundleJsEntry(entryPath, { minify = false } = {}) {
  const result = await esbuild.build({
    entryPoints: [entryPath],
    bundle: true,
    write: false,
    format: 'iife',
    target: ['es2020'],
    charset: 'utf8',
    legalComments: 'none',
    minifyWhitespace: minify,
    minifySyntax: minify,
    minifyIdentifiers: false,
    loader: { '.css': 'text', '.html': 'text', '.txt': 'text' },
  });
  return result.outputFiles[0].text;
}

async function bundleCssEntry(cssPath, { minify = false } = {}) {
  const result = await esbuild.build({
    entryPoints: [cssPath],
    bundle: true,
    write: false,
    charset: 'utf8',
    legalComments: 'none',
    minify,
  });
  return result.outputFiles[0].text.trim();
}

function renderV2Loader(targetSpec) {
  const tpl = fs.readFileSync(LOADER_V2_TEMPLATE_PATH, 'utf8');
  return tpl
    .replaceAll('__SCRIPT_KEY__', targetSpec.name)
    .replaceAll('__DISPLAY_NAME__', targetSpec.displayName || targetSpec.name)
    .replaceAll('__VERSION__', targetSpec.version || '2.0.0')
    .replaceAll('__VERIFY_TOKEN__', targetSpec.verifyToken || '');
}

async function compileSingleScriptTarget(dir, targetSpec) {
  const entry = path.join(dir, targetSpec.entry || 'index.js');
  const debugDir = path.join(DIST_CARD_DIR, 'debug');
  const loaderDir = path.join(DIST_CARD_DIR, 'loaders');
  const r2ScriptsDir = path.join(DIST_R2_CHANNEL_DIR, 'scripts');
  fs.mkdirSync(debugDir, { recursive: true });
  fs.mkdirSync(loaderDir, { recursive: true });
  fs.mkdirSync(r2ScriptsDir, { recursive: true });

  let readableCode = await bundleJsEntry(entry, { minify: false });
  if (targetSpec.sentinelInstanceId && fs.existsSync(SENTINEL_TEMPLATE_PATH)) {
    const sentinelRaw = fs.readFileSync(SENTINEL_TEMPLATE_PATH, 'utf8').replace(/\r\n/g, '\n');
    readableCode += '\n' + sentinelRaw.replaceAll('__INST__', targetSpec.sentinelInstanceId);
  }

  const minRes = await esbuild.transform(readableCode, {
    loader: 'js',
    minifyWhitespace: true,
    minifySyntax: true,
    minifyIdentifiers: false,
    legalComments: 'none',
    charset: 'utf8',
    target: 'es2020',
  });
  const minCode = minRes.code;
  const finalCode = noMinify ? readableCode : minCode;

  const fullHash = sha256hex(Buffer.from(finalCode, 'utf8'));
  const shortHash = fullHash.slice(0, 8);
  const hashedFileName = `${targetSpec.name}.${shortHash}.js`;

  const bundlePath = path.join(debugDir, `${targetSpec.name}.bundle.js`);
  const r2ScriptPath = path.join(r2ScriptsDir, hashedFileName);
  const loaderPath = path.join(loaderDir, `${targetSpec.name}.loader.js`);
  const loaderCode = renderV2Loader(targetSpec);

  for (const old of fs.readdirSync(r2ScriptsDir)) {
    if (old.startsWith(`${targetSpec.name}.`) && old.endsWith('.js') && old !== hashedFileName) {
      fs.unlinkSync(path.join(r2ScriptsDir, old));
    }
  }

  fs.writeFileSync(bundlePath, readableCode, 'utf8');
  fs.writeFileSync(r2ScriptPath, finalCode, 'utf8');
  fs.writeFileSync(loaderPath, loaderCode, 'utf8');

  for (const checkFile of [r2ScriptPath, loaderPath]) {
    const checkRes = spawnSync(process.execPath, ['--check', checkFile], { encoding: 'utf8' });
    if (checkRes.status !== 0) {
      throw new Error(`[${targetSpec.name}] 语法检查失败 (${path.basename(checkFile)}):\n${checkRes.stderr}`);
    }
  }
  if (targetSpec.verifyToken && !finalCode.includes(targetSpec.verifyToken)) {
    throw new Error(`[${targetSpec.name}] 产物缺少 verifyToken "${targetSpec.verifyToken}"`);
  }

  const rawKb = (Buffer.byteLength(readableCode) / 1024).toFixed(1);
  const minKb = (Buffer.byteLength(finalCode) / 1024).toFixed(1);
  console.log(`📦 [script] ${targetSpec.name}: ${rawKb} KB → ${minKb} KB (R2: ${hashedFileName} | loader ${(Buffer.byteLength(loaderCode) / 1024).toFixed(1)} KB)`);

  return { kind: 'script', meta: targetSpec, code: finalCode, loaderCode, fullHash, shortHash, hashedFileName };
}

async function buildScriptPackage(pkg) {
  const { dir, meta } = pkg;
  const outputs = [await compileSingleScriptTarget(dir, meta)];
  if (Array.isArray(meta.extraEntries)) {
    for (const sub of meta.extraEntries) {
      outputs.push(await compileSingleScriptTarget(dir, { version: meta.version, ...sub }));
    }
  }
  return outputs;
}

async function buildRegexPackage(pkg) {
  const { dir, meta } = pkg;
  const outDir = path.join(DIST_CARD_DIR, 'regex');
  fs.mkdirSync(outDir, { recursive: true });

  const tplPath = path.join(dir, meta.template || 'ui/template.html');
  let fullHtml = fs.readFileSync(tplPath, 'utf8').replace(/\r\n/g, '\n');

  if (meta.styleEntry) {
    const css = await bundleCssEntry(path.join(dir, meta.styleEntry), { minify: !noMinify });
    fullHtml = fullHtml.replace('/* __WUWA_V2_INLINE_CSS__ */', () => css);
  }
  if (meta.entry) {
    let js = await bundleJsEntry(path.join(dir, meta.entry), { minify: !noMinify });
    js = js.replace(/&(?=(?:#\d+|#x[0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]+);)/g, '\\x26');
    fullHtml = fullHtml.replace('/* __WUWA_V2_INLINE_JS__ */', () => js.trim());
  }

  let cloudOpeningArtifacts = null;
  let cardHtml = fullHtml;

  if (meta.cloudShell) {
    const openingOutDir = path.join(DIST_R2_CHANNEL_DIR, 'opening');
    const presetsOutDir = path.join(openingOutDir, 'presets');
    fs.mkdirSync(presetsOutDir, { recursive: true });

    const hallBuf = Buffer.from(fullHtml.trim(), 'utf8');
    const hallHash = sha256hex(hallBuf);
    const hallShort = hallHash.slice(0, 8);
    const hallFileName = `hall.${hallShort}.html`;
    for (const old of fs.readdirSync(openingOutDir)) {
      if (old.startsWith('hall.') && old.endsWith('.html') && old !== hallFileName) {
        fs.unlinkSync(path.join(openingOutDir, old));
      }
    }
    const hallPath = path.join(openingOutDir, hallFileName);
    fs.writeFileSync(hallPath, fullHtml.trim(), 'utf8');

    if (fs.existsSync(CHECK_HTML_SCRIPT)) {
      const hallChk = spawnSync(process.execPath, [CHECK_HTML_SCRIPT, hallPath], { encoding: 'utf8' });
      if (hallChk.status !== 0) {
        throw new Error(`[${meta.name}] 云端开局大厅 HTML 校验失败:\n${hallChk.stdout}\n${hallChk.stderr}`);
      }
    }

    const openingManifest = {
      schema: 'wuwa-opening-hall/v2',
      version: meta.version || '2.1.0',
      file: hallFileName,
      hash: hallHash,
      updatedAt: new Date().toISOString(),
    };
    fs.writeFileSync(path.join(openingOutDir, 'opening-manifest.json'), JSON.stringify(openingManifest, null, 2) + '\n', 'utf8');

    // 导出精选角色固定开局剧本与清单
    const srcPresetsDir = path.join(dir, 'presets');
    const presetFiles = [];
    if (fs.existsSync(srcPresetsDir)) {
      const { BUILTIN_OPENING_PRESETS } = await import(
        new URL(`../packages/${pkg.folder}/data/presets-catalog.js`, import.meta.url).href
      );
      for (const item of BUILTIN_OPENING_PRESETS) {
        const pSrc = path.join(srcPresetsDir, item.file);
        const pDest = path.join(presetsOutDir, item.file);
        fs.copyFileSync(pSrc, pDest);
        presetFiles.push({ file: item.file, content: fs.readFileSync(pSrc) });
      }
      const presetsManifest = {
        schema: 'wuwa-opening-presets/v2',
        updatedAt: new Date().toISOString(),
        items: BUILTIN_OPENING_PRESETS,
      };
      fs.writeFileSync(
        path.join(presetsOutDir, 'presets-manifest.json'),
        JSON.stringify(presetsManifest, null, 2) + '\n',
        'utf8'
      );
    }

    cardHtml = fs.readFileSync(OPENING_SHELL_TEMPLATE_PATH, 'utf8').replace(/\r\n/g, '\n');
    cloudOpeningArtifacts = {
      hallFileName,
      hallBuf,
      openingManifestBuf: Buffer.from(JSON.stringify(openingManifest, null, 2) + '\n', 'utf8'),
      presetFiles,
      presetsManifestBuf: fs.existsSync(path.join(presetsOutDir, 'presets-manifest.json'))
        ? fs.readFileSync(path.join(presetsOutDir, 'presets-manifest.json'))
        : null,
    };
    console.log(
      `☁️  [opening] 云端开局大厅已分离: ${hallFileName} (${(hallBuf.length / 1024).toFixed(1)} KB) + ${presetFiles.length} 篇云端剧本`
    );
  }

  const wrapFence = meta.wrapMarkdownHtmlFence !== false;
  const fenceLang = typeof meta.fenceLang === 'string' ? meta.fenceLang : 'html';
  const replaceString = wrapFence ? `\`\`\`${fenceLang}\n${cardHtml.trim()}\n\`\`\`` : cardHtml;
  const outFileName = meta.outputFileName || `${meta.scriptName || meta.name}.txt`;
  const outPath = path.join(outDir, outFileName);
  fs.writeFileSync(outPath, replaceString.replace(/\n/g, '\r\n'), 'utf8');

  if (fs.existsSync(CHECK_HTML_SCRIPT)) {
    const res = spawnSync(process.execPath, [CHECK_HTML_SCRIPT, outPath], { encoding: 'utf8' });
    if (res.status !== 0) {
      throw new Error(`[${meta.name}] 正则 HTML 校验失败:\n${res.stdout}\n${res.stderr}`);
    }
  }

  const kb = (Buffer.byteLength(replaceString) / 1024).toFixed(1);
  console.log(`🧩 [regex]  ${meta.scriptName || meta.name}: ${kb} KB → dist_card/regex/${outFileName}`);

  return { kind: 'regex', meta, replaceString, outFileName, cloudOpeningArtifacts };
}

function loadR2Config() {
  const cfg = JSON.parse(fs.readFileSync(R2_CONFIG_PATH, 'utf8'));
  const endpointHost = new URL(cfg.endpoint).host;
  return { ...cfg, host: endpointHost, publicDomain: cfg.publicDomain.replace(/\/+$/, '') };
}

function r2Put(cfg, key, buf, contentType, cacheControl) {
  if (!key.startsWith(`${BETA_R2_PREFIX}/`)) {
    throw new Error(`安全拦截：V2 构建器仅允许写入 ${BETA_R2_PREFIX}/ 前缀，实际目标: ${key}`);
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

async function deployBetaArtifacts(scriptResults, regexResults, releasePkg) {
  const cfg = loadR2Config();
  console.log(`\n🚀 部署 V2 全套云端产物至 R2 隔离通道 (${cfg.publicDomain}/${BETA_R2_PREFIX}/)...`);
  const nowIso = new Date().toISOString();

  // 1. 外置热更新脚本 + scripts/manifest.json
  const publishableScripts = scriptResults.filter((item) => !item.meta.skipR2Deploy);
  const scriptsMeta = {};
  for (const item of publishableScripts) {
    const buf = Buffer.from(item.code, 'utf8');
    const fullHash = sha256hex(buf);
    const shortHash = fullHash.slice(0, 8);
    const fileName = `${item.meta.name}.${shortHash}.js`;
    const key = `${BETA_R2_PREFIX}/scripts/${fileName}`;
    const res = await r2Put(cfg, key, buf, 'application/javascript; charset=utf-8', 'public, max-age=31536000, immutable');
    if (res.status !== 200) throw new Error(`上传 ${key} 失败: HTTP ${res.status}`);
    console.log(`   ✅ ${key}`);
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
  const sManifestBuf = Buffer.from(
    JSON.stringify({ schema: 2, channel: BETA_R2_PREFIX, updatedAt: nowIso, scripts: scriptsMeta }, null, 2) + '\n',
    'utf8'
  );
  const smRes = await r2Put(cfg, `${BETA_R2_PREFIX}/scripts/manifest.json`, sManifestBuf, 'application/json; charset=utf-8', 'no-cache, no-store, must-revalidate');
  if (smRes.status !== 200) throw new Error(`上传 scripts/manifest.json 失败: HTTP ${smRes.status}`);
  console.log(`   ✅ ${BETA_R2_PREFIX}/scripts/manifest.json`);

  // 2. 云端开局大厅 + 16 篇精选剧本 + 封面图
  for (const reg of regexResults) {
    const cloud = reg.cloudOpeningArtifacts;
    if (!cloud) continue;
    await r2Put(cfg, `${BETA_R2_PREFIX}/opening/${cloud.hallFileName}`, cloud.hallBuf, 'text/html; charset=utf-8', 'public, max-age=31536000, immutable');
    await r2Put(cfg, `${BETA_R2_PREFIX}/opening/opening-manifest.json`, cloud.openingManifestBuf, 'application/json; charset=utf-8', 'no-cache, no-store, must-revalidate');
    console.log(`   ✅ ${BETA_R2_PREFIX}/opening/${cloud.hallFileName} + opening-manifest.json`);

    for (const p of cloud.presetFiles) {
      await r2Put(cfg, `${BETA_R2_PREFIX}/opening/presets/${p.file}`, p.content, 'text/plain; charset=utf-8', 'no-cache');
    }
    if (cloud.presetsManifestBuf) {
      await r2Put(cfg, `${BETA_R2_PREFIX}/opening/presets/presets-manifest.json`, cloud.presetsManifestBuf, 'application/json; charset=utf-8', 'no-cache, no-store, must-revalidate');
      console.log(`   ✅ ${BETA_R2_PREFIX}/opening/presets/* (${cloud.presetFiles.length} 篇剧本)`);
    }
  }

  const cardCoverPath = path.join(CARD_SYNC_DIR, '头像.png');
  if (fs.existsSync(cardCoverPath)) {
    const coverBuf = fs.readFileSync(cardCoverPath);
    const covRes = await r2Put(cfg, `${BETA_R2_PREFIX}/opening/cover.png`, coverBuf, 'image/png', 'no-cache');
    if (covRes.status === 200) console.log(`   ✅ ${BETA_R2_PREFIX}/opening/cover.png`);
  }

  // 3. 全量正则清单 + 编码世界书包 + 总控 release-manifest.json
  if (releasePkg) {
    await r2Put(
      cfg,
      `${BETA_R2_PREFIX}/regex/regex-manifest.json`,
      Buffer.from(releasePkg.regexManifestText, 'utf8'),
      'application/json; charset=utf-8',
      'no-cache, no-store, must-revalidate'
    );
    await r2Put(
      cfg,
      `${BETA_R2_PREFIX}/worldbook/${releasePkg.wbFileName}`,
      Buffer.from(releasePkg.wbEncodedText, 'utf8'),
      'application/octet-stream',
      'public, max-age=31536000, immutable'
    );
    const relRes = await r2Put(
      cfg,
      `${BETA_R2_PREFIX}/release-manifest.json`,
      Buffer.from(JSON.stringify(releasePkg.releaseManifest, null, 2) + '\n', 'utf8'),
      'application/json; charset=utf-8',
      'no-cache, no-store, must-revalidate'
    );
    if (relRes.status !== 200) throw new Error(`上传 release-manifest.json 失败: HTTP ${relRes.status}`);
    console.log(`   ✅ ${BETA_R2_PREFIX}/regex/regex-manifest.json`);
    console.log(`   ✅ ${BETA_R2_PREFIX}/worldbook/${releasePkg.wbFileName}`);
    console.log(`   ✅ ${BETA_R2_PREFIX}/release-manifest.json`);
  }
}

async function main() {
  const preVerify = spawnSync(process.execPath, [VERIFY_SCRIPT, '--source-only'], { stdio: 'inherit' });
  if (preVerify.status !== 0) process.exit(preVerify.status ?? 1);

  const pkgs = discoverPackages();
  const scriptResults = [];
  const regexResults = [];

  for (const pkg of pkgs) {
    if (pkg.meta.kind === 'script') {
      scriptResults.push(...(await buildScriptPackage(pkg)));
    } else if (pkg.meta.kind === 'regex') {
      regexResults.push(await buildRegexPackage(pkg));
    }
  }

  const postVerify = spawnSync(process.execPath, [VERIFY_SCRIPT], { stdio: 'inherit' });
  if (postVerify.status !== 0) process.exit(postVerify.status ?? 1);

  if (syncLocal || installLoader) {
    for (const item of regexResults) {
      const dest = path.join(CARD_SYNC_DIR, '正则', item.outFileName);
      fs.writeFileSync(dest, item.replaceString.replace(/\r?\n/g, '\r\n'), 'utf8');
      console.log(`🔄 [card] 已写入本地卡片正则: 正则/${item.outFileName}`);
    }
    for (const item of scriptResults) {
      if (item.meta.localCardScriptFile) {
        const dest = path.join(CARD_SYNC_DIR, '脚本', item.meta.localCardScriptFile);
        const contentToWrite = installLoader ? item.loaderCode : item.code;
        fs.writeFileSync(dest, contentToWrite.replace(/\r?\n/g, '\r\n'), 'utf8');
        console.log(
          `🔄 [card] 已写入本地卡片脚本 (${installLoader ? 'R2 Loader' : '完整包'}): 脚本/${item.meta.localCardScriptFile}`
        );
      }
    }
  }

  // 始终将 scripts/manifest.json 与封面图同步落盘至 dist_r2/<channel>/，保持本地 R2 镜像 100% 完整
  const nowBuildIso = new Date().toISOString();
  const publishableForLocal = scriptResults.filter((item) => !item.meta.skipR2Deploy);
  if (publishableForLocal.length > 0) {
    const localScriptsMeta = {};
    for (const item of publishableForLocal) {
      localScriptsMeta[item.meta.name] = {
        version: item.meta.version || '2.0.0',
        displayName: item.meta.displayName || item.meta.name,
        file: item.hashedFileName,
        hash: item.fullHash,
        shortHash: item.shortHash,
        size: Buffer.byteLength(item.code, 'utf8'),
        updatedAt: nowBuildIso,
      };
    }
    const r2ScriptsDir = path.join(DIST_R2_CHANNEL_DIR, 'scripts');
    fs.mkdirSync(r2ScriptsDir, { recursive: true });
    fs.writeFileSync(
      path.join(r2ScriptsDir, 'manifest.json'),
      JSON.stringify({ schema: 2, channel: BETA_R2_PREFIX, updatedAt: nowBuildIso, scripts: localScriptsMeta }, null, 2) + '\n',
      'utf8'
    );
  }
  const localCoverSrc = path.join(CARD_SYNC_DIR, '头像.png');
  if (fs.existsSync(localCoverSrc)) {
    const openingOutDir = path.join(DIST_R2_CHANNEL_DIR, 'opening');
    fs.mkdirSync(openingOutDir, { recursive: true });
    fs.copyFileSync(localCoverSrc, path.join(openingOutDir, 'cover.png'));
  }

  let releasePkg = null;
  if (packageRelease) {
    releasePkg = buildFullReleaseBundle({
      workspaceRoot: WORKSPACE_ROOT,
      r2ChannelDir: DIST_R2_CHANNEL_DIR,
      cardSyncDir: CARD_SYNC_DIR,
      channelPrefix: BETA_R2_PREFIX,
    });
  }

  if (deployBeta) {
    await deployBetaArtifacts(scriptResults, regexResults, releasePkg);
  }
  console.log('🎉 [WuWa V2 Build] 全部构建与校验完成！');
}

main().catch((err) => {
  console.error('❌ [WuWa V2 Build] 构建失败:', err);
  process.exit(1);
});
