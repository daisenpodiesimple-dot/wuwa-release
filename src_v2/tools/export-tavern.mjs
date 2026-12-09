#!/usr/bin/env node
/**
 * src_v2/tools/export-tavern.mjs — 导出可直接导入「酒馆助手」与「SillyTavern 正则」的 JSON 文件
 *
 * 纯依赖 GitHub 公开源码（不依赖本机 tavern_sync 或任何私有目录），供协作者本地改完源码后直接导入酒馆测试。
 *
 * 用法：
 *   npm run v2:export-th                      # 自动编译并导出全部脚本与正则 JSON
 *   npm run v2:export-th -- --readable        # 脚本内嵌未压缩可读代码（默认使用去空白压缩版）
 *   npm run v2:export-th -- --skip-build      # 复用已有 dist_card/dist_r2 构建产物直接导出
 *   npm run v2:export-th -- terminal          # 仅编译并导出指定包（可传文件夹名或 meta.name）
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const V2_ROOT = path.resolve(__dirname, '..');
const WORKSPACE_ROOT = path.resolve(V2_ROOT, '..');
const PACKAGES_DIR = path.join(V2_ROOT, 'packages');
const BUILD_SCRIPT = path.join(__dirname, 'build.mjs');

const DIST_CARD_DIR = path.join(WORKSPACE_ROOT, 'dist_card');
const DIST_R2_CHANNEL_DIR = path.join(WORKSPACE_ROOT, 'dist_r2', 'v2-beta');
const EXPORT_ROOT = path.join(DIST_CARD_DIR, 'tavern_import');
const EXPORT_SCRIPTS_DIR = path.join(EXPORT_ROOT, 'scripts');
const EXPORT_REGEX_DIR = path.join(EXPORT_ROOT, 'regex');

const SCRIPT_ORDER = ['var_schema', 'plot_logic', 'worldbook_ctrl', 'feixun', 'status_bar', 'sync_hub'];

const args = process.argv.slice(2);
const hasFlag = (flag) => args.includes(flag);
const useReadable = hasFlag('--readable') || hasFlag('--no-minify');
const skipBuild = hasFlag('--skip-build');
const requestedPkgs = args.filter((a) => !a.startsWith('--'));

function sanitizeFileName(name) {
  return String(name || 'unnamed')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim();
}

function discoverPackages() {
  if (!fs.existsSync(PACKAGES_DIR)) return [];
  const all = fs
    .readdirSync(PACKAGES_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory() && fs.existsSync(path.join(PACKAGES_DIR, d.name, 'package.meta.json')))
    .map((d) => {
      const dir = path.join(PACKAGES_DIR, d.name);
      const meta = JSON.parse(fs.readFileSync(path.join(dir, 'package.meta.json'), 'utf8'));
      return { folder: d.name, dir, meta };
    })
    .filter((p) => p.meta.enabled !== false);

  if (requestedPkgs.length === 0) return all;
  return all.filter((p) => requestedPkgs.includes(p.folder) || requestedPkgs.includes(p.meta.name));
}

function readBuiltScriptCode(targetSpec, manifestScripts) {
  const debugPath = path.join(DIST_CARD_DIR, 'debug', `${targetSpec.name}.bundle.js`);
  const r2ScriptsDir = path.join(DIST_R2_CHANNEL_DIR, 'scripts');

  if (!useReadable) {
    const manifestEntry = manifestScripts?.[targetSpec.name];
    if (manifestEntry?.file) {
      const p = path.join(r2ScriptsDir, manifestEntry.file);
      if (fs.existsSync(p)) return fs.readFileSync(p, 'utf8');
    }
    if (fs.existsSync(r2ScriptsDir)) {
      const matched = fs
        .readdirSync(r2ScriptsDir)
        .find((f) => f.startsWith(`${targetSpec.name}.`) && f.endsWith('.js'));
      if (matched) return fs.readFileSync(path.join(r2ScriptsDir, matched), 'utf8');
    }
  }

  if (fs.existsSync(debugPath)) {
    return fs.readFileSync(debugPath, 'utf8');
  }
  throw new Error(`未找到脚本 ${targetSpec.name} 的构建产物，请先运行 npm run v2:build`);
}

function loadOfficialScriptIdsFromCard(workspaceRoot) {
  const byFile = new Map();
  const byName = new Map();
  const indexPath = path.join(workspaceRoot, 'tavern_sync', 'Character', 'WuWa Solaris-3 MVU Edition', 'index.yaml');
  if (!fs.existsSync(indexPath)) return { byFile, byName };

  try {
    const raw = fs.readFileSync(indexPath, 'utf8');
    const lines = raw.split(/\r?\n/);
    let inScripts = false;
    let scriptsIndent = -1;
    let current = null;

    const flush = () => {
      if (!current || !current.id) return;
      if (current.file) byFile.set(current.file, current.id);
      if (current.name) byName.set(current.name, current.id);
    };

    for (const line of lines) {
      if (!inScripts) {
        const m = line.match(/^(\s*)脚本库:\s*$/);
        if (m) {
          inScripts = true;
          scriptsIndent = m[1].length;
        }
        continue;
      }
      if (/^\s*$/.test(line)) continue;
      const indent = line.match(/^(\s*)/)[1].length;
      if (indent <= scriptsIndent && !line.trimStart().startsWith('-')) {
        flush();
        current = null;
        break;
      }
      if (indent === scriptsIndent + 2) {
        const itemMatch = line.match(/^\s*-\s+名称:\s*(.+?)\s*$/);
        if (itemMatch) {
          flush();
          current = { name: itemMatch[1].replace(/^['"]|['"]$/g, '').trim(), id: '', file: '' };
          continue;
        }
      }
      if (!current) continue;
      const idMatch = line.match(/^\s+id:\s*([0-9a-fA-F-]{36})\s*$/);
      if (idMatch) {
        current.id = idMatch[1];
        continue;
      }
      const fileMatch = line.match(/^\s+文件:\s*(.+?)\s*$/);
      if (fileMatch) {
        const cleanFile = fileMatch[1].replace(/^['"]|['"]$/g, '').trim().replace(/^脚本[\\/]/, '');
        current.file = cleanFile.endsWith('.js') ? cleanFile : `${cleanFile}.js`;
      }
    }
    flush();
  } catch {
    // 非本地卡片环境忽略
  }
  return { byFile, byName };
}

function buildTavernScriptObject(targetSpec, code, officialIds) {
  const buttons = Array.isArray(targetSpec.tavernButtons)
    ? targetSpec.tavernButtons.map((b) => ({
        name: String(b.name || ''),
        visible: b.visible !== false,
      }))
    : [];

  const resolvedId =
    (typeof targetSpec.managedScriptId === 'string' && targetSpec.managedScriptId.trim()) ||
    (targetSpec.localCardScriptFile && officialIds?.byFile.get(targetSpec.localCardScriptFile)) ||
    officialIds?.byName.get(String(targetSpec.displayName || targetSpec.name)) ||
    crypto.randomUUID();

  return {
    type: 'script',
    enabled: true,
    name: String(targetSpec.displayName || targetSpec.name),
    id: resolvedId,
    content: code,
    info: `本地构建导出（${targetSpec.name} v${targetSpec.version || '2.0.0'}）`,
    button: {
      enabled: true,
      buttons,
    },
    data: {},
    export_with: {
      data: true,
      button: true,
    },
  };
}

function readBuiltRegexReplaceString(meta) {
  // 对云端加载壳正则（如开场白大厅），协作者本地测试需要完整本地 HTML 而非远端 R2 壳
  if (meta.cloudShell) {
    const openingManifestPath = path.join(DIST_R2_CHANNEL_DIR, 'opening', 'opening-manifest.json');
    if (fs.existsSync(openingManifestPath)) {
      const om = JSON.parse(fs.readFileSync(openingManifestPath, 'utf8'));
      const hallPath = path.join(DIST_R2_CHANNEL_DIR, 'opening', om.file || '');
      if (om.file && fs.existsSync(hallPath)) {
        const hallHtml = fs.readFileSync(hallPath, 'utf8').trim();
        const wrapFence = meta.wrapMarkdownHtmlFence !== false;
        const fenceLang = typeof meta.fenceLang === 'string' ? meta.fenceLang : 'html';
        return wrapFence ? `\`\`\`${fenceLang}\n${hallHtml}\n\`\`\`` : hallHtml;
      }
    }
  }

  const outFileName = meta.outputFileName || `${meta.scriptName || meta.name}.txt`;
  const txtPath = path.join(DIST_CARD_DIR, 'regex', outFileName);
  if (!fs.existsSync(txtPath)) {
    throw new Error(`未找到正则 ${meta.name} 的构建产物: ${txtPath}`);
  }
  return fs.readFileSync(txtPath, 'utf8').replace(/\r\n/g, '\n');
}

function buildSillyTavernRegexObject(meta, replaceString) {
  return {
    id: String(meta.managedId || crypto.randomUUID()),
    scriptName: String(meta.scriptName || meta.name),
    findRegex: String(meta.findRegex || ''),
    replaceString,
    trimStrings: Array.isArray(meta.trimStrings) ? meta.trimStrings : [],
    placement: Array.isArray(meta.placement) ? meta.placement : [2],
    disabled: Boolean(meta.defaultDisabled),
    markdownOnly: Boolean(meta.markdownOnly),
    promptOnly: Boolean(meta.promptOnly),
    runOnEdit: Boolean(meta.runOnEdit),
    substituteRegex: Number.isInteger(meta.substituteRegex) ? meta.substituteRegex : 0,
    minDepth: meta.minDepth ?? null,
    maxDepth: meta.maxDepth ?? null,
  };
}

function cleanDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
  for (const name of fs.readdirSync(dir)) {
    if (name.endsWith('.json')) {
      fs.unlinkSync(path.join(dir, name));
    }
  }
}

function main() {
  if (!skipBuild) {
    const buildArgs = [BUILD_SCRIPT, ...requestedPkgs];
    if (useReadable) buildArgs.push('--no-minify');
    const res = spawnSync(process.execPath, buildArgs, { stdio: 'inherit', cwd: WORKSPACE_ROOT });
    if (res.status !== 0) process.exit(res.status ?? 1);
  }

  const pkgs = discoverPackages();
  if (pkgs.length === 0) {
    console.error('❌ 未匹配到任何可导出的 V2 包。');
    process.exit(1);
  }

  const scriptsManifestPath = path.join(DIST_R2_CHANNEL_DIR, 'scripts', 'manifest.json');
  const manifestScripts = fs.existsSync(scriptsManifestPath)
    ? JSON.parse(fs.readFileSync(scriptsManifestPath, 'utf8')).scripts || {}
    : {};

  const scriptSpecs = [];
  const regexSpecs = [];
  for (const pkg of pkgs) {
    if (pkg.meta.kind === 'script') {
      scriptSpecs.push(pkg.meta);
      if (Array.isArray(pkg.meta.extraEntries)) {
        for (const sub of pkg.meta.extraEntries) {
          scriptSpecs.push({ version: pkg.meta.version, ...sub });
        }
      }
    } else if (pkg.meta.kind === 'regex') {
      regexSpecs.push(pkg.meta);
    }
  }

  scriptSpecs.sort((a, b) => {
    const ia = SCRIPT_ORDER.indexOf(a.name);
    const ib = SCRIPT_ORDER.indexOf(b.name);
    return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
  });

  if (requestedPkgs.length === 0) {
    cleanDir(EXPORT_SCRIPTS_DIR);
    cleanDir(EXPORT_REGEX_DIR);
  } else {
    fs.mkdirSync(EXPORT_SCRIPTS_DIR, { recursive: true });
    fs.mkdirSync(EXPORT_REGEX_DIR, { recursive: true });
  }

  const officialIds = loadOfficialScriptIdsFromCard(WORKSPACE_ROOT);
  const exportedScripts = [];
  for (const spec of scriptSpecs) {
    const code = readBuiltScriptCode(spec, manifestScripts);
    const scriptObj = buildTavernScriptObject(spec, code, officialIds);
    exportedScripts.push(scriptObj);

    const fileName = `酒馆助手脚本-${sanitizeFileName(scriptObj.name)}.json`;
    fs.writeFileSync(path.join(EXPORT_SCRIPTS_DIR, fileName), JSON.stringify(scriptObj, null, 2) + '\n', 'utf8');
    console.log(`📜 [script] ${fileName} (${(Buffer.byteLength(code) / 1024).toFixed(1)} KB)`);
  }

  if (exportedScripts.length > 1) {
    const folderObj = {
      type: 'folder',
      enabled: false,
      name: '鸣潮V2本地测试',
      id: crypto.randomUUID(),
      icon: 'fa-solid fa-folder',
      color: '#5aa9e6',
      scripts: exportedScripts,
    };
    const folderFile = '酒馆助手脚本文件夹-鸣潮V2全量.json';
    fs.writeFileSync(path.join(EXPORT_SCRIPTS_DIR, folderFile), JSON.stringify(folderObj, null, 2) + '\n', 'utf8');
    console.log(`📁 [folder] ${folderFile}（含 ${exportedScripts.length} 个脚本，可单文件一键导入）`);
  }

  const exportedRegexes = [];
  for (const meta of regexSpecs) {
    const replaceString = readBuiltRegexReplaceString(meta);
    const regexObj = buildSillyTavernRegexObject(meta, replaceString);
    exportedRegexes.push(regexObj);

    const fileName = `正则-${sanitizeFileName(regexObj.scriptName)}.json`;
    fs.writeFileSync(path.join(EXPORT_REGEX_DIR, fileName), JSON.stringify(regexObj, null, 2) + '\n', 'utf8');
    console.log(
      `🧩 [regex]  ${fileName} (${(Buffer.byteLength(replaceString) / 1024).toFixed(1)} KB${meta.cloudShell ? '，已内嵌本地完整大厅' : ''})`
    );
  }

  if (exportedRegexes.length > 1) {
    const bundleFile = '正则-鸣潮V2全量.json';
    fs.writeFileSync(path.join(EXPORT_REGEX_DIR, bundleFile), JSON.stringify(exportedRegexes, null, 2) + '\n', 'utf8');
    console.log(`📦 [regex]  ${bundleFile}（含 ${exportedRegexes.length} 条正则，可单文件一键导入）`);
  }

  console.log(`\n✅ 导出完成！产物目录: ${path.relative(WORKSPACE_ROOT, EXPORT_ROOT)}`);
  console.log('   - 酒馆助手 → 导入 → 选 scripts/*.json（支持单选文件夹一键全导，或多选单脚本批量导入）');
  console.log('   - SillyTavern 正则 → 导入 → 选 regex/*.json（支持单选全量数组一键全导，或按需单导）');
}

main();
