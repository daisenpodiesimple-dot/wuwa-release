#!/usr/bin/env node
/**
 * scripts_src/build.mjs — 鸣潮角色卡脚本统一模块化打包、校验、安全压缩与 R2 热更新发布工具
 *
 * 支持目标：feixun | worldbook_ctrl | plot_logic | cg_gallery | --all
 *
 * 常用命令：
 *   node scripts_src/build.mjs feixun                      # 打包 + esbuild 安全压缩 + 校验飞讯
 *   node scripts_src/build.mjs feixun --deploy             # 打包 + 压缩 + 校验 + 上传 R2 并更新 manifest.json
 *   node scripts_src/build.mjs --all --deploy              # 全量打包 + 压缩 + 校验 + 上传 R2
 *   node scripts_src/build.mjs feixun --no-minify          # 跳过压缩，直接输出/部署可读源码版
 *   node scripts_src/build.mjs --all --install-loader      # 将所有轻量 Loader 写入 tavern_sync/.../脚本/
 *   node scripts_src/build.mjs feixun --local              # 切回离线完整单文件写入 tavern_sync/.../脚本/
 *   node scripts_src/build.mjs feixun --verify-exact <备份路径>  # 验证与原文件逐字等价
 *   node scripts_src/build.mjs feixun --watch [--deploy|--local] # 监听源码变动自动打包/发布
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import https from 'node:https';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const LOADER_TEMPLATE_PATH = path.join(__dirname, 'loader.template.js');
const R2_CONFIG_PATH = path.join(ROOT_DIR, '.zcode', 'r2-config.json');
const ALL_TARGETS = ['feixun', 'worldbook_ctrl', 'plot_logic', 'cg_gallery'];

const args = process.argv.slice(2);
const hasFlag = (f) => args.includes(f);
const getFlagValue = (f) => {
  const i = args.indexOf(f);
  return i >= 0 ? args[i + 1] : null;
};

const sha256hex = (data) => crypto.createHash('sha256').update(data).digest('hex');
const hmac = (key, data) => crypto.createHmac('sha256', key).update(data).digest();
const rfc3986 = (s) =>
  encodeURIComponent(s).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());

function getTargetList() {
  if (hasFlag('--all')) return [...ALL_TARGETS];
  const explicit = args.filter((a) => !a.startsWith('--') && ALL_TARGETS.includes(a));
  if (explicit.length) return explicit;
  console.log(`用法: node scripts_src/build.mjs <${ALL_TARGETS.join('|')}|--all> [--deploy] [--local] [--install-loader] [--verify-exact <file>] [--watch]`);
  process.exit(1);
}

function readManifest(targetName) {
  const dir = path.join(__dirname, targetName);
  const manifestPath = path.join(dir, 'manifest.json');
  return { dir, manifest: JSON.parse(fs.readFileSync(manifestPath, 'utf8')) };
}

function escapeTemplateLiteral(str) {
  return str.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$\{/g, '\\${');
}

let cachedEsbuild;
async function loadEsbuild() {
  if (cachedEsbuild !== undefined) return cachedEsbuild;
  try {
    cachedEsbuild = await import('esbuild');
  } catch {
    cachedEsbuild = null;
  }
  return cachedEsbuild;
}

function compactHtmlSafe(html) {
  return html
    .replace(/<!--[\s\S]*?-->/g, '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n');
}

async function assembleBundle(targetDir, manifest, { compactAssets = false, esbuildMod = null } = {}) {
  const parts = [];
  if (manifest.header && manifest.header.length) {
    parts.push(manifest.header.join('\n'));
  }

  const wrapper = manifest.wrapper || 'none';
  if (wrapper === 'async-iife') {
    parts.push('');
    parts.push('(async () => {');
  } else if (wrapper === 'async-iife-tight') {
    parts.push('(async () => {');
  }

  for (const mod of manifest.modules) {
    if (mod.type === 'js') {
      const content = fs.readFileSync(path.join(targetDir, mod.file), 'utf8').replace(/\r\n/g, '\n');
      parts.push(content);
    } else if (mod.type === 'css') {
      let css = fs.readFileSync(path.join(targetDir, mod.file), 'utf8').replace(/\r\n/g, '\n').replace(/\n$/, '');
      if (compactAssets && esbuildMod) {
        const minCss = await esbuildMod.transform(css, { loader: 'css', minify: true, legalComments: 'none' });
        css = minCss.code.trim();
      }
      const indent = mod.indent ?? '    ';
      const comment = mod.comment ? `${mod.comment}\n` : '';
      const closeIndent = mod.closeIndent ?? indent;
      parts.push(
        `${comment}${indent}const ${mod.varName} = \`\n` +
        escapeTemplateLiteral(css) +
        `\n${closeIndent}\`;\n`
      );
    } else if (mod.type === 'html') {
      let html = fs.readFileSync(path.join(targetDir, mod.file), 'utf8').replace(/\r\n/g, '\n').replace(/\n$/, '');
      if (compactAssets) {
        html = compactHtmlSafe(html);
      }
      const indent = mod.indent ?? '    ';
      const closeIndent = mod.closeIndent ?? indent;
      parts.push(
        `${indent}const ${mod.varName} = \`\n` +
        escapeTemplateLiteral(html) +
        `\n${closeIndent}\`;\n`
      );
    } else if (mod.type === 'initUI') {
      const bodyParts = mod.files.map((f) =>
        fs.readFileSync(path.join(targetDir, f), 'utf8').replace(/\r\n/g, '\n')
      );
      parts.push(
        '    function initUI() {\n' +
        "        if (p$('#fx-main-panel').length === 0) {\n" +
        "            p$('head').append(`<style id=\"fx-style\">${FX_CSS}</style>`);\n" +
        "            p$('body').append(FX_HTML);\n\n" +
        bodyParts.join('\n') +
        '\n        }\n' +
        '        initFloatingBall();\n' +
        '        updateGlobalBannerUI();\n' +
        '    }\n'
      );
    } else if (mod.type === 'sentinel') {
      const tplPath = path.join(__dirname, 'shared', 'sentinel.template.js');
      const tpl = fs.readFileSync(tplPath, 'utf8').replace(/\r\n/g, '\n');
      parts.push(tpl.replaceAll('__INST__', mod.instanceId || 'WC'));
    } else {
      throw new Error(`未知模块类型: ${mod.type}`);
    }
  }

  if (wrapper === 'async-iife' || wrapper === 'async-iife-tight') {
    parts.push('})();\n');
  }

  return parts.join('\n');
}

function runChecks(targetDir, manifest, bundlePath) {
  const jsRes = spawnSync(process.execPath, ['--check', bundlePath], { encoding: 'utf8' });
  if (jsRes.status !== 0) {
    console.error(`❌ [${manifest.name}] JS 语法校验失败:\n`, jsRes.stderr || jsRes.stdout);
    return false;
  }
  console.log(`✅ [${manifest.name}] JS 语法校验通过 (node --check)`);

  const checkHtmlScript = path.join(ROOT_DIR, '.zcode', 'check-html.mjs');
  for (const mod of manifest.modules) {
    if (mod.type === 'html' && fs.existsSync(checkHtmlScript)) {
      const htmlPath = path.join(targetDir, mod.file);
      const htmlRes = spawnSync(process.execPath, [checkHtmlScript, htmlPath], { encoding: 'utf8' });
      if (htmlRes.status !== 0) {
        console.error(`❌ [${manifest.name}] HTML 结构校验失败 (${mod.file}):\n`, htmlRes.stderr || htmlRes.stdout);
        return false;
      }
      console.log(`✅ [${manifest.name}] HTML 结构校验通过 (${mod.file})`);
    }
  }
  return true;
}

// ============ R2 SigV4 上传 ============
function loadR2Config() {
  if (!fs.existsSync(R2_CONFIG_PATH)) {
    throw new Error(`找不到 R2 配置文件: ${R2_CONFIG_PATH}`);
  }
  const raw = JSON.parse(fs.readFileSync(R2_CONFIG_PATH, 'utf8'));
  return {
    accessKeyId: raw.accessKeyId,
    secretAccessKey: raw.secretAccessKey,
    bucket: raw.bucket,
    endpoint: raw.endpoint,
    region: raw.region || 'auto',
    publicDomain: raw.publicDomain.replace(/\/+$/, ''),
  };
}

function r2Sign(cfg, method, pathEncoded, query, headers) {
  const amzDate = headers['x-amz-date'];
  const dateStr = amzDate.slice(0, 8);
  const payloadHash = headers['x-amz-content-sha256'];
  const sortedKeys = Object.keys(headers).sort();
  const canonicalHeaders = sortedKeys.map((k) => `${k}:${headers[k]}\n`).join('');
  const signedHeaders = sortedKeys.join(';');
  const canonicalRequest = [method, pathEncoded, query, canonicalHeaders, signedHeaders, payloadHash].join('\n');
  const scope = `${dateStr}/${cfg.region}/s3/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256hex(canonicalRequest)].join('\n');
  const kDate = hmac('AWS4' + cfg.secretAccessKey, dateStr);
  const kRegion = hmac(kDate, cfg.region);
  const kService = hmac(kRegion, 's3');
  const kSigning = hmac(kService, 'aws4_request');
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign).digest('hex');
  return `AWS4-HMAC-SHA256 Credential=${cfg.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
}

function r2Request(cfg, method, key, { buf = null, contentType = null, cacheControl = null } = {}) {
  const host = new URL(cfg.endpoint).host;
  const amzDate = new Date().toISOString().replace(/[:-]|\.\d{3}/g, '');
  const payloadHash = buf ? sha256hex(buf) : sha256hex('');
  const headers = {
    host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };
  if (cacheControl) headers['cache-control'] = cacheControl;
  if (buf) {
    headers['content-type'] = contentType || 'application/octet-stream';
    headers['content-length'] = String(buf.length);
  }
  const pathEncoded = '/' + rfc3986(cfg.bucket) + '/' + key.split('/').map(rfc3986).join('/');
  headers['authorization'] = r2Sign(cfg, method, pathEncoded, '', headers);

  return new Promise((resolve, reject) => {
    const req = https.request(cfg.endpoint + pathEncoded, { method, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    if (buf) req.write(buf);
    req.end();
  });
}

function httpGetJson(url) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        if (res.statusCode === 404) return resolve(null);
        if (res.statusCode !== 200) return reject(new Error(`HTTP ${res.statusCode}`));
        try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
        catch (e) { reject(e); }
      });
    });
    req.on('error', reject);
  });
}

async function httpHead(url, retries = 3) {
  for (let i = 1; i <= retries; i++) {
    try {
      return await new Promise((resolve, reject) => {
        const req = https.request(url, { method: 'HEAD' }, (res) => {
          resolve({ status: res.statusCode, headers: res.headers });
        });
        req.on('error', reject);
        req.end();
      });
    } catch (e) {
      if (i === retries) throw e;
      await new Promise((r) => setTimeout(r, 600 * i));
    }
  }
}

async function fetchRemoteManifestFromR2(cfg, manifestKey, retries = 3) {
  for (let i = 1; i <= retries; i++) {
    try {
      const res = await r2Request(cfg, 'GET', manifestKey);
      if (res.status === 404) return null;
      if (res.status !== 200) throw new Error(`R2 GET ${manifestKey} HTTP ${res.status}`);
      return JSON.parse(res.body);
    } catch (e) {
      if (i === retries) throw e;
      await new Promise((r) => setTimeout(r, 700 * i));
    }
  }
}

async function deployBatchToR2(builtItems) {
  const cfg = loadR2Config();
  const manifestKey = 'scripts/manifest.json';

  let remoteManifest = { schema: 1, updatedAt: '', scripts: {} };
  const existing = await fetchRemoteManifestFromR2(cfg, manifestKey);
  if (existing && typeof existing === 'object' && existing.scripts) {
    remoteManifest = existing;
  }

  console.log(`\n🚀 开始部署 ${builtItems.length} 个脚本到 R2 (${cfg.publicDomain})...`);
  const nowIso = new Date().toISOString();
  const verifyUrls = [];

  for (const { manifest, bundleCode } of builtItems) {
    const buf = Buffer.from(bundleCode, 'utf8');
    const fullHash = sha256hex(buf);
    const shortHash = fullHash.slice(0, 8);
    const fileName = `${manifest.name}.${shortHash}.js`;
    const bundleKey = `scripts/${fileName}`;

    const putBundle = await r2Request(cfg, 'PUT', bundleKey, {
      buf,
      contentType: 'application/javascript; charset=utf-8',
      cacheControl: 'public, max-age=31536000, immutable',
    });
    if (putBundle.status !== 200) {
      throw new Error(`上传 ${bundleKey} 失败: HTTP ${putBundle.status} ${putBundle.body.slice(0, 200)}`);
    }
    console.log(`✅ 已上传 ${bundleKey} (${(buf.length / 1024).toFixed(1)} KB, sha256: ${shortHash})`);

    remoteManifest.scripts = remoteManifest.scripts || {};
    remoteManifest.scripts[manifest.name] = {
      version: manifest.version,
      displayName: manifest.displayName,
      file: fileName,
      hash: fullHash,
      shortHash,
      size: buf.length,
      updatedAt: nowIso,
    };
    verifyUrls.push({ name: manifest.name, url: `${cfg.publicDomain}/${bundleKey}` });
  }

  remoteManifest.schema = 1;
  remoteManifest.updatedAt = nowIso;
  const manifestBuf = Buffer.from(JSON.stringify(remoteManifest, null, 2) + '\n', 'utf8');
  const putManifest = await r2Request(cfg, 'PUT', manifestKey, {
    buf: manifestBuf,
    contentType: 'application/json; charset=utf-8',
    cacheControl: 'no-cache, no-store, must-revalidate',
  });
  if (putManifest.status !== 200) {
    throw new Error(`上传 ${manifestKey} 失败: HTTP ${putManifest.status}`);
  }
  console.log(`✅ 已更新 ${manifestKey} (no-cache)`);

  console.log('🔍 公网验证:');
  for (const item of verifyUrls) {
    const head = await httpHead(item.url);
    console.log(`   [${item.name}] HTTP ${head.status} | ${head.headers['content-type'] || '-'} | ${item.url}`);
    if (head.status !== 200) throw new Error(`${item.name} 公网验证失败: HTTP ${head.status}`);
  }
  const mHead = await httpHead(`${cfg.publicDomain}/${manifestKey}?t=${Date.now()}`);
  console.log(`   [manifest] HTTP ${mHead.status} | ${mHead.headers['content-type'] || '-'} | ${cfg.publicDomain}/${manifestKey}`);
  if (mHead.status !== 200) throw new Error('manifest 公网验证失败');
}

function renderLoader(manifest) {
  const tpl = fs.readFileSync(LOADER_TEMPLATE_PATH, 'utf8');
  return tpl
    .replaceAll('__SCRIPT_KEY__', manifest.name)
    .replaceAll('__DISPLAY_NAME__', manifest.displayName)
    .replaceAll('__VERSION__', manifest.version)
    .replaceAll('__VERIFY_TOKEN__', manifest.verifyToken || '');
}

function normalizeForExactDiff(code) {
  return code
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trimEnd())
    .filter((l) => l.length > 0)
    .join('\n');
}

async function runTargets(targets) {
  const builtItems = [];
  const skipMinify = hasFlag('--no-minify');
  const esbuildMod = skipMinify ? null : await loadEsbuild();
  if (!skipMinify && !esbuildMod) {
    console.warn('⚠️  未检测到 esbuild，回退为未压缩模式（可运行 npm install 启用自动压缩）');
  }

  for (const name of targets) {
    const { dir, manifest } = readManifest(name);
    const bundleCode = await assembleBundle(dir, manifest);
    const distPath = path.join(dir, 'dist', `${manifest.name}.bundle.js`);
    fs.mkdirSync(path.dirname(distPath), { recursive: true });
    fs.writeFileSync(distPath, bundleCode, 'utf8');
    const rawBytes = Buffer.byteLength(bundleCode, 'utf8');
    console.log(`📦 [${name}] 已打包: scripts_src/${name}/dist/${manifest.name}.bundle.js (${(rawBytes / 1024).toFixed(1)} KB, ${bundleCode.split('\n').length} 行)`);

    if (!runChecks(dir, manifest, distPath)) {
      process.exitCode = 1;
      return false;
    }

    let publishCode = bundleCode;
    if (esbuildMod) {
      const compactSource = await assembleBundle(dir, manifest, { compactAssets: true, esbuildMod });
      // 安全压缩：去空白/注释 + 语法精简，保留标识符名（确保内联 onclick 与 Loader verifyToken 100% 不受影响）
      const minRes = await esbuildMod.transform(compactSource, {
        loader: 'js',
        minifyWhitespace: true,
        minifySyntax: true,
        minifyIdentifiers: false,
        legalComments: 'none',
        target: 'es2020',
      });
      const minCode = minRes.code;
      const minPath = path.join(dir, 'dist', `${manifest.name}.min.js`);
      fs.writeFileSync(minPath, minCode, 'utf8');

      const minChk = spawnSync(process.execPath, ['--check', minPath], { encoding: 'utf8' });
      if (minChk.status !== 0) {
        console.error(`❌ [${manifest.name}] 压缩产物 JS 语法校验失败:\n`, minChk.stderr || minChk.stdout);
        process.exitCode = 1;
        return false;
      }
      if (manifest.verifyToken && !minCode.includes(manifest.verifyToken)) {
        console.error(`❌ [${manifest.name}] 压缩产物缺失 verifyToken (${manifest.verifyToken})，已中止`);
        process.exitCode = 1;
        return false;
      }
      const minBytes = Buffer.byteLength(minCode, 'utf8');
      const savedPct = (((rawBytes - minBytes) / rawBytes) * 100).toFixed(1);
      console.log(`🗜️  [${name}] esbuild 安全压缩: ${(rawBytes / 1024).toFixed(1)} KB → ${(minBytes / 1024).toFixed(1)} KB (-${savedPct}%)`);
      publishCode = minCode;
    }

    const verifyPath = getFlagValue('--verify-exact');
    if (verifyPath) {
      const orig = fs.readFileSync(path.resolve(ROOT_DIR, verifyPath), 'utf8');
      const a = normalizeForExactDiff(orig);
      const b = normalizeForExactDiff(bundleCode);
      if (a === b) {
        console.log(`✅ [${name}] 等价校验 100% 通过：与原文件完全逐字一致！`);
      } else {
        const aLines = a.split('\n');
        const bLines = b.split('\n');
        console.error(`❌ [${name}] 等价校验发现差异: 原 ${aLines.length} 非空行 vs 新 ${bLines.length} 非空行`);
        for (let i = 0; i < Math.max(aLines.length, bLines.length); i++) {
          if (aLines[i] !== bLines[i]) {
            console.error(`   首个差异在非空第 ${i + 1} 行:\n   原: ${JSON.stringify(aLines[i])}\n   新: ${JSON.stringify(bLines[i])}`);
            break;
          }
        }
        process.exitCode = 1;
        return false;
      }
    }

    if (hasFlag('--local')) {
      const target = path.resolve(ROOT_DIR, manifest.targetLocalPath);
      fs.writeFileSync(target, publishCode, 'utf8');
      console.log(`💾 [${name}] 已写入本地完整单文件: ${manifest.targetLocalPath} (${(Buffer.byteLength(publishCode, 'utf8') / 1024).toFixed(1)} KB)`);
    }

    if (hasFlag('--install-loader')) {
      const target = path.resolve(ROOT_DIR, manifest.targetLocalPath);
      const loaderCode = renderLoader(manifest);
      fs.writeFileSync(target, loaderCode, 'utf8');
      const chk = spawnSync(process.execPath, ['--check', target], { encoding: 'utf8' });
      if (chk.status !== 0) {
        console.error(`❌ [${name}] Loader 语法校验失败:\n`, chk.stderr);
        process.exitCode = 1;
        return false;
      }
      console.log(`⚡ [${name}] 已写入轻量热更新加载器: ${manifest.targetLocalPath} (${(Buffer.byteLength(loaderCode, 'utf8') / 1024).toFixed(2)} KB)`);
    }

    builtItems.push({ manifest, bundleCode: publishCode });
  }

  if (hasFlag('--deploy') && builtItems.length) {
    await deployBatchToR2(builtItems);
  }
  return true;
}

const targets = getTargetList();
await runTargets(targets);

if (hasFlag('--watch')) {
  if (targets.length !== 1) {
    console.error('❌ --watch 模式下请指定单个目标脚本');
    process.exit(1);
  }
  const srcDir = path.join(__dirname, targets[0], 'src');
  console.log(`\n👀 正在监听 ${srcDir} 变动... (Ctrl+C 退出)`);
  let timer = null;
  fs.watch(srcDir, { recursive: true }, (_evt, filename) => {
    if (!filename) return;
    clearTimeout(timer);
    timer = setTimeout(async () => {
      console.log(`\n🔄 检测到变更: ${filename}`);
      try { await runTargets(targets); } catch (e) { console.error('❌ 构建/部署出错:', e.message); }
    }, 300);
  });
}
