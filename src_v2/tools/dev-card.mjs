#!/usr/bin/env node
/**
 * src_v2/tools/dev-card.mjs — 本地开发测试卡（WuWa Solaris-3 MVU Dev）构建、监听、同步、打包与世界书流转工具链
 *
 * 硬性隔离保证：
 *   - build / init / watch / auto / push / bundle 绝不上传 R2、绝不推送 GitHub、绝不写入正式卡目录
 *   - 仅显式执行 promote-wb 时，才在完整备份后将世界书条目合入正式卡
 */

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { bundleCssEntry, createAssetMinifyPlugin, injectVerifyToken } from './build-minify-plugin.mjs';
import { buildDevIosIconsMap } from './dev-card-icons.mjs';
import { runAuto, runBundle, runPush, runWatch } from './dev-card-runner.mjs';
import { runInitDevCard, runPromoteWb, runPullProdWb } from './dev-card-wb.mjs';
import { checkBuiltRegexContent, checkHtmlDivBalance } from './verify.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const V2_ROOT = path.resolve(__dirname, '..');
const WORKSPACE_ROOT = path.resolve(V2_ROOT, '..');
const PACKAGES_DIR = path.join(V2_ROOT, 'packages');
const SHARED_DIR = path.join(V2_ROOT, 'shared');

const DEV_CONFIG_KEY = 'WuWa_MVU_Dev';
const DEV_ROOT_DIR = path.join(WORKSPACE_ROOT, 'dev_card');
const DEV_CARD_DIR = path.join(DEV_ROOT_DIR, 'card');
const DEV_SYNC_DIR = path.join(DEV_ROOT_DIR, 'sync');
const DEV_SYNC_SCRIPT = path.join(DEV_SYNC_DIR, 'tavern_sync.mjs');
const DEV_WATCH_PID = path.join(DEV_SYNC_DIR, 'watch.pid');
const DEV_EXPORTS_DIR = path.join(DEV_ROOT_DIR, 'exports');
const DEV_EXPORT_PNG = path.join(DEV_EXPORTS_DIR, 'WuWa Solaris-3 MVU Dev.png');
const PROD_CARD_DIR = path.join(WORKSPACE_ROOT, 'tavern_sync', 'Character', 'WuWa Solaris-3 MVU Edition');
const PROD_WATCH_PID = path.join(WORKSPACE_ROOT, 'tavern_sync', 'watch.pid');
const TAVERN_SYNC_PORT = 6620;

const OPENING_LOCAL_SHELL_PATH = path.join(__dirname, 'opening-local-shell.template.html');
const VERIFY_SCRIPT = path.join(__dirname, 'verify.mjs');
const CHECK_HTML_SCRIPT = path.join(WORKSPACE_ROOT, '.zcode', 'check-html.mjs');

function discoverPackages() {
  if (!fs.existsSync(PACKAGES_DIR)) return [];
  return fs
    .readdirSync(PACKAGES_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory() && fs.existsSync(path.join(PACKAGES_DIR, d.name, 'package.meta.json')))
    .map((d) => {
      const dir = path.join(PACKAGES_DIR, d.name);
      return { folder: d.name, dir, meta: JSON.parse(fs.readFileSync(path.join(dir, 'package.meta.json'), 'utf8')) };
    })
    .filter((p) => p.meta.enabled !== false);
}

const getModularRegexFileSet = (pkgs) =>
  new Set(pkgs.filter((p) => p.meta.kind === 'regex').map((p) => p.meta.outputFileName || `${p.meta.scriptName || p.meta.name}.txt`));

function getExpectedScriptFiles(pkgs) {
  const files = [];
  for (const pkg of pkgs) {
    if (pkg.meta.kind !== 'script') continue;
    if (pkg.meta.localCardScriptFile) files.push(pkg.meta.localCardScriptFile);
    for (const sub of pkg.meta.extraEntries || []) {
      if (sub.localCardScriptFile) files.push(sub.localCardScriptFile);
    }
  }
  return files;
}

function getMissingCompiledOutputs(pkgs = discoverPackages()) {
  const scriptsOutDir = path.join(DEV_CARD_DIR, '脚本');
  const regexOutDir = path.join(DEV_CARD_DIR, '正则');
  const missingScripts = getExpectedScriptFiles(pkgs).filter((f) => !fs.existsSync(path.join(scriptsOutDir, f)));
  const missingRegexes = [...getModularRegexFileSet(pkgs)].filter((f) => !fs.existsSync(path.join(regexOutDir, f)));
  return { missingScripts, missingRegexes };
}

function verifyDevRegexFallback(regexOutDir) {
  const files = fs.readdirSync(regexOutDir, { withFileTypes: true })
    .filter((d) => d.isFile() && d.name.endsWith('.txt'))
    .map((d) => d.name)
    .sort();
  const errors = [];
  for (const name of files) {
    const raw = fs.readFileSync(path.join(regexOutDir, name), 'utf8');
    const label = `dev_card/card/正则/${name}`;
    errors.push(...checkHtmlDivBalance(raw, label), ...checkBuiltRegexContent(raw, label));
  }
  if (errors.length > 0) {
    for (const err of errors) console.error(`❌ [dev:html] ${err}`);
    throw new Error(`dev_card/card/正则 HTML 结构与内嵌脚本校验未通过（${errors.length} 处错误）`);
  }
  console.log(`✅ [dev:html] 已通过内置正则 HTML/脚本校验（共检查 ${files.length} 个文件）。`);
}

async function bundleJsWithDefine(entryPath, { minify = true, minifyIdentifiers = false, minifyAssets = false, define } = {}) {
  const opts = {
    entryPoints: [entryPath], bundle: true, write: false, format: 'iife', target: ['es2020'], charset: 'utf8',
    legalComments: 'none', minifyWhitespace: minify, minifySyntax: minify, minifyIdentifiers,
    plugins: minifyAssets ? [createAssetMinifyPlugin()] : [],
    loader: { '.css': 'text', '.html': 'text', '.txt': 'text' },
  };
  if (define) opts.define = define;
  return (await esbuild.build(opts)).outputFiles[0].text;
}

async function buildDevRegex(pkg, { noMinify, regexOutDir }) {
  const { dir, meta } = pkg;
  let fullHtml = fs.readFileSync(path.join(dir, meta.template || 'ui/template.html'), 'utf8').replace(/\r\n/g, '\n');

  if (meta.styleEntry) {
    const css = await bundleCssEntry(path.join(dir, meta.styleEntry), { minify: !noMinify });
    fullHtml = fullHtml.replace('/* __WUWA_V2_INLINE_CSS__ */', () => css);
  }
  if (meta.entry) {
    let js = await bundleJsWithDefine(path.join(dir, meta.entry), { minify: !noMinify, minifyIdentifiers: false, minifyAssets: !noMinify });
    js = js.replace(/&(?=(?:#\d+|#x[0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]+);)/g, '\\x26');
    fullHtml = fullHtml.replace('/* __WUWA_V2_INLINE_JS__ */', () => js.trim());
  }

  let openingPayload = null;
  let cardHtml = fullHtml;
  if (meta.cloudShell) {
    const srcPresetsDir = path.join(dir, 'presets');
    const presetsByFile = {};
    let presetsCatalog = [];
    if (fs.existsSync(srcPresetsDir)) {
      const catalogUrl = new URL(`../packages/${pkg.folder}/data/presets-catalog.js`, import.meta.url).href;
      const mod = await import(`${catalogUrl}?t=${Date.now()}`);
      presetsCatalog = Array.isArray(mod.BUILTIN_OPENING_PRESETS) ? mod.BUILTIN_OPENING_PRESETS : [];
      for (const item of presetsCatalog) {
        const pSrc = path.join(srcPresetsDir, item.file);
        if (fs.existsSync(pSrc)) presetsByFile[item.file] = fs.readFileSync(pSrc, 'utf8');
      }
    }
    openingPayload = { version: meta.version || '2.1.0', builtAt: new Date().toISOString(), hallHtml: fullHtml.trim(), presetsCatalog, presetsByFile };
    cardHtml = fs.readFileSync(OPENING_LOCAL_SHELL_PATH, 'utf8').replace(/\r\n/g, '\n');
  }

  const wrapFence = meta.wrapMarkdownHtmlFence !== false;
  const fenceLang = typeof meta.fenceLang === 'string' ? meta.fenceLang : 'html';
  const replaceString = wrapFence ? `\`\`\`${fenceLang}\n${cardHtml.trim()}\n\`\`\`` : cardHtml;
  const outFileName = meta.outputFileName || `${meta.scriptName || meta.name}.txt`;
  fs.writeFileSync(path.join(regexOutDir, outFileName), replaceString.replace(/\r?\n/g, '\r\n'), 'utf8');

  const kb = (Buffer.byteLength(replaceString, 'utf8') / 1024).toFixed(1);
  const note = openingPayload ? ` (+本地大厅与 ${openingPayload.presetsCatalog.length} 篇预设)` : '';
  console.log(`🧩 [dev:regex]  ${meta.scriptName || meta.name}: ${kb} KB → dev_card/card/正则/${outFileName}${note}`);
  return { outFileName, openingPayload };
}

async function buildDevScriptTarget(dir, targetSpec, { noMinify, scriptsOutDir, openingPayload, changelogText, devIosIconsMap }) {
  if (!targetSpec.localCardScriptFile) return;
  const isSyncHub = targetSpec.name === 'sync_hub';
  const isFeixun = targetSpec.name === 'feixun';
  const define = isSyncHub
    ? {
        __WUWA_DEV_LOCAL_MODE__: 'true',
        __WUWA_DEV_OPENING_PAYLOAD__: JSON.stringify(openingPayload || null),
        __WUWA_DEV_CHANGELOG__: JSON.stringify(changelogText || ''),
      }
    : isFeixun
      ? {
          __WUWA_DEV_IOS_ICONS__: JSON.stringify(devIosIconsMap || null),
        }
      : undefined;

  const bundled = await bundleJsWithDefine(path.join(dir, targetSpec.entry || 'index.js'), {
    minify: !noMinify, minifyIdentifiers: !noMinify, minifyAssets: !noMinify, define,
  });
  const finalCode = injectVerifyToken(bundled, targetSpec.verifyToken, { alwaysAppend: !noMinify });
  try { new vm.Script(finalCode, { filename: targetSpec.localCardScriptFile }); }
  catch (err) { throw new Error(`[dev:script] ${targetSpec.name} 语法检查失败:\n${err.message}`); }

  fs.writeFileSync(path.join(scriptsOutDir, targetSpec.localCardScriptFile), finalCode.replace(/\r?\n/g, '\r\n'), 'utf8');
  const kb = (Buffer.byteLength(finalCode, 'utf8') / 1024).toFixed(1);
  const iconCount = isFeixun && devIosIconsMap ? Object.keys(devIosIconsMap).length : 0;
  const tag = isSyncHub ? ' (纯本地模式)' : iconCount ? ` (+${iconCount} 枚内嵌 iOS 图标)` : '';
  console.log(`📦 [dev:script] ${targetSpec.name}: ${kb} KB → dev_card/card/脚本/${targetSpec.localCardScriptFile}${tag}`);
}

export async function runBuild({ noMinify = false } = {}) {
  if (fs.existsSync(VERIFY_SCRIPT)) {
    const res = spawnSync(process.execPath, [VERIFY_SCRIPT, '--source-only'], { stdio: 'inherit' });
    if (res.status !== 0) throw new Error('源码规范质检（verify.mjs --source-only）未通过');
  }

  const pkgs = discoverPackages();
  const scriptsOutDir = path.join(DEV_CARD_DIR, '脚本');
  const regexOutDir = path.join(DEV_CARD_DIR, '正则');
  fs.mkdirSync(scriptsOutDir, { recursive: true });
  fs.mkdirSync(regexOutDir, { recursive: true });

  let openingPayload = null;
  for (const pkg of pkgs) {
    if (pkg.meta.kind !== 'regex') continue;
    const res = await buildDevRegex(pkg, { noMinify, regexOutDir });
    if (res.openingPayload) openingPayload = res.openingPayload;
  }

  const changelogPath = path.join(WORKSPACE_ROOT, 'changelog.md');
  const changelogText = fs.existsSync(changelogPath) ? fs.readFileSync(changelogPath, 'utf8') : '';
  const devIosIconsMap = buildDevIosIconsMap(WORKSPACE_ROOT);
  for (const pkg of pkgs) {
    if (pkg.meta.kind !== 'script') continue;
    await buildDevScriptTarget(pkg.dir, pkg.meta, { noMinify, scriptsOutDir, openingPayload, changelogText, devIosIconsMap });
    for (const sub of pkg.meta.extraEntries || []) {
      await buildDevScriptTarget(pkg.dir, { version: pkg.meta.version, ...sub }, { noMinify, scriptsOutDir, openingPayload, changelogText, devIosIconsMap });
    }
  }

  if (fs.existsSync(CHECK_HTML_SCRIPT)) {
    const chk = spawnSync(process.execPath, [CHECK_HTML_SCRIPT, regexOutDir], { stdio: 'inherit' });
    if (chk.status !== 0) throw new Error('dev_card/card/正则 HTML 结构与内嵌脚本校验失败');
  } else {
    verifyDevRegexFallback(regexOutDir);
  }
  if (!fs.existsSync(path.join(DEV_CARD_DIR, 'index.yaml'))) {
    console.log('ℹ️  提示：尚未检测到 dev_card/card/index.yaml，如需初始化请运行 npm run dev:init');
  }
  console.log('✅ [dev:build] 本地开发测试卡构建完成（未触碰正式卡、未上传 R2）。');
}

function createRunnerContext() {
  return {
    devConfigKey: DEV_CONFIG_KEY,
    devSyncDir: DEV_SYNC_DIR,
    devSyncScript: DEV_SYNC_SCRIPT,
    devWatchPid: DEV_WATCH_PID,
    prodWatchPid: PROD_WATCH_PID,
    devExportsDir: DEV_EXPORTS_DIR,
    devExportPng: DEV_EXPORT_PNG,
    packagesDir: PACKAGES_DIR,
    sharedDir: SHARED_DIR,
    toolsDir: __dirname,
    openingLocalShellPath: OPENING_LOCAL_SHELL_PATH,
    port: TAVERN_SYNC_PORT,
    runBuild,
    getMissingCompiledOutputs,
  };
}

function parseTimeoutArg(argv) {
  const eq = argv.find((a) => a.startsWith('--timeout='));
  if (eq) return Number(eq.slice('--timeout='.length));
  const idx = argv.indexOf('--timeout');
  return idx !== -1 && argv[idx + 1] ? Number(argv[idx + 1]) : 30;
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const noMinify = rest.includes('--no-minify');
  const skipBuild = rest.includes('--skip-build');
  const dryRun = rest.includes('--dry-run');
  const forceWb = rest.includes('--force-wb');
  const runnerCtx = createRunnerContext();

  if (cmd === 'init') {
    runInitDevCard({ prodCardDir: PROD_CARD_DIR, devCardDir: DEV_CARD_DIR, forceWb, modularRegexFiles: getModularRegexFileSet(discoverPackages()) });
    await runBuild({ noMinify });
  } else if (cmd === 'build') await runBuild({ noMinify });
  else if (cmd === 'bundle') await runBundle(runnerCtx, { skipBuild, noMinify });
  else if (cmd === 'watch') await runWatch(runnerCtx, { noMinify });
  else if (cmd === 'auto') await runAuto(runnerCtx, { noMinify });
  else if (cmd === 'push') {
    const t = parseTimeoutArg(rest);
    await runPush(runnerCtx, { skipBuild, noMinify, timeoutSec: Number.isFinite(t) ? t : 30 });
  } else if (cmd === 'promote-wb') runPromoteWb({ workspaceRoot: WORKSPACE_ROOT, prodCardDir: PROD_CARD_DIR, devCardDir: DEV_CARD_DIR, dryRun });
  else if (cmd === 'pull-prod-wb') runPullProdWb({ prodCardDir: PROD_CARD_DIR, devCardDir: DEV_CARD_DIR, dryRun });
  else {
    console.log('用法: node src_v2/tools/dev-card.mjs <init|build|bundle|watch|auto|push|promote-wb|pull-prod-wb> [options]');
    process.exit(cmd ? 1 : 0);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]).toLowerCase() === path.resolve(fileURLToPath(import.meta.url)).toLowerCase()) {
  main().catch((err) => {
    console.error('❌ [WuWa Dev Card] 执行失败:', err.message || err);
    process.exit(1);
  });
}
