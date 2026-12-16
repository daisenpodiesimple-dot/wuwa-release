/**
 * @file src_v2/tools/dev-card-wb.mjs
 * @description 本地开发测试卡初始化（init）与世界书双向同步（promote-wb / pull-prod-wb）模块
 */

import fs from 'node:fs';
import path from 'node:path';

export const PROD_WB_NAME = 'WuWa World Info MVU';
export const DEV_WB_NAME = 'WuWa World Info MVU Dev';
const DEV_REMARK_LINE = '备注: "本地开发测试卡，与正式版分离，默认禁用云端覆写。"';

const detectEol = (text) => (text.includes('\r\n') ? '\r\n' : '\n');
const toLfLines = (text) => String(text || '').replace(/\r\n/g, '\n').split('\n');

export function normalizeIndexFilePaths(text, sep = '/') {
  return String(text || '')
    .split('\n')
    .map((line) => line.replace(/^(\s*(?:-\s+)?文件:\s*)(.*)$/, (_m, prefix, val) => `${prefix}${val.replace(/[\\/]+/g, sep)}`))
    .join('\n');
}

function detectFilePathSep(text, fallback = '\\') {
  for (const line of toLfLines(text)) {
    const m = line.match(/^\s*(?:-\s+)?文件:\s*(.*)$/);
    if (!m) continue;
    if (m[1].includes('\\')) return '\\';
    if (m[1].includes('/')) return '/';
  }
  return fallback;
}

function findTopLevelSection(lines, keyName) {
  const start = lines.findIndex((l) => l.startsWith(`${keyName}:`));
  if (start === -1) return null;
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (/^[^\s#][^:\r\n]*:/.test(lines[i])) {
      end = i;
      break;
    }
  }
  return { start, end };
}

export function transformProdIndexToDev(prodYamlText) {
  const eol = detectEol(prodYamlText);
  const lines = toLfLines(prodYamlText);

  const wbIdx = lines.findIndex((l) => l.startsWith('世界书名称:'));
  if (wbIdx === -1) throw new Error('正式版 index.yaml 中未找到顶层字段 "世界书名称:"');
  lines[wbIdx] = `世界书名称: ${DEV_WB_NAME}`;

  const remarkSec = findTopLevelSection(lines, '备注');
  if (remarkSec) lines.splice(remarkSec.start, remarkSec.end - remarkSec.start, DEV_REMARK_LINE, '');
  return normalizeIndexFilePaths(lines.join('\n'), '/').split('\n').join(eol);
}

export function extractIndexVersionAndEntries(yamlText) {
  const lines = toLfLines(yamlText);
  const versionLine = lines.find((l) => l.startsWith('版本:')) || '';
  const entriesSec = findTopLevelSection(lines, '条目');
  if (!entriesSec) throw new Error('index.yaml 中未找到顶层字段 "条目:"');

  let trimEnd = entriesSec.end;
  while (trimEnd > entriesSec.start + 1 && lines[trimEnd - 1].trim() === '') trimEnd--;
  const entriesLines = lines.slice(entriesSec.start, trimEnd);
  const entriesBlock = entriesLines.join('\n');
  const entryCount = entriesLines.filter((l) => /^  - 名称:/.test(l)).length;
  const buildMatch = entriesBlock.match(/"build"\s*:\s*(\d+)/);

  return {
    versionLine,
    versionValue: versionLine.replace(/^版本:\s*/, '').trim(),
    entriesBlock,
    entryCount,
    stampBuild: buildMatch ? buildMatch[1] : null,
  };
}

export function replaceIndexVersionAndEntries(targetYamlText, { versionLine, entriesBlock }) {
  const eol = detectEol(targetYamlText);
  const beforeLines = toLfLines(targetYamlText);
  const snapExt = (ls) => {
    const s = findTopLevelSection(ls, '扩展字段');
    return s ? ls.slice(s.start, s.end).join('\n') : '';
  };

  const wbBefore = beforeLines.find((l) => l.startsWith('世界书名称:')) || '';
  const extBefore = snapExt(beforeLines);
  const lines = [...beforeLines];

  if (versionLine) {
    const verIdx = lines.findIndex((l) => l.startsWith('版本:'));
    if (verIdx === -1) throw new Error('目标 index.yaml 缺少顶层字段 "版本:"');
    lines[verIdx] = versionLine;
  }

  const entriesSec = findTopLevelSection(lines, '条目');
  if (!entriesSec) throw new Error('目标 index.yaml 缺少顶层字段 "条目:"');

  const repLines = toLfLines(entriesBlock);
  while (repLines.length > 1 && repLines[repLines.length - 1].trim() === '') repLines.pop();
  if (entriesSec.end < lines.length) repLines.push('');
  lines.splice(entriesSec.start, entriesSec.end - entriesSec.start, ...repLines);

  const wbAfter = lines.find((l) => l.startsWith('世界书名称:')) || '';
  if (wbBefore !== wbAfter) throw new Error(`安全校验失败：世界书名称意外变动 (${wbBefore} -> ${wbAfter})`);
  if (extBefore !== snapExt(lines)) throw new Error('安全校验失败：扩展字段（正则/脚本库）意外变动，已中止写入');

  return lines.join(eol);
}

function listFilesMap(dir) {
  const map = new Map();
  if (!fs.existsSync(dir)) return map;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isFile() && entry.name !== '.gitkeep') map.set(entry.name, path.join(dir, entry.name));
  }
  return map;
}

export function diffWorldbookDirs(srcDir, dstDir) {
  const srcFiles = listFilesMap(srcDir);
  const dstFiles = listFilesMap(dstDir);
  const added = [];
  const modified = [];
  const deleted = [];
  let unchanged = 0;

  for (const [name, srcPath] of srcFiles) {
    const dstPath = dstFiles.get(name);
    if (!dstPath) added.push(name);
    else if (Buffer.compare(fs.readFileSync(srcPath), fs.readFileSync(dstPath)) !== 0) modified.push(name);
    else unchanged++;
  }
  for (const name of dstFiles.keys()) {
    if (!srcFiles.has(name)) deleted.push(name);
  }
  added.sort();
  modified.sort();
  deleted.sort();
  return { added, modified, deleted, unchanged, totalSrc: srcFiles.size, totalDst: dstFiles.size };
}

function applyWorldbookFileSync(srcDir, dstDir, diff) {
  fs.mkdirSync(dstDir, { recursive: true });
  for (const name of [...diff.added, ...diff.modified]) {
    fs.copyFileSync(path.join(srcDir, name), path.join(dstDir, name));
  }
  for (const name of diff.deleted) fs.unlinkSync(path.join(dstDir, name));
}

function formatDiffPreview(label, list, limit = 20) {
  if (list.length === 0) return;
  console.log(`   ${label} (${list.length}):`);
  for (const name of list.slice(0, limit)) console.log(`     - ${name}`);
  if (list.length > limit) console.log(`     ... 其余 ${list.length - limit} 项`);
}

function formatTimestamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}_${pad(date.getHours())}${pad(date.getMinutes())}`;
}

export function runInitDevCard({ prodCardDir, devCardDir, forceWb = false, modularRegexFiles = new Set() }) {
  const prodIndexPath = path.join(prodCardDir, 'index.yaml');
  if (!fs.existsSync(prodIndexPath)) {
    throw new Error(`未找到正式版角色卡目录或 index.yaml: ${prodIndexPath}`);
  }

  const devWbDir = path.join(devCardDir, '世界书');
  const devRegexDir = path.join(devCardDir, '正则');
  fs.mkdirSync(devWbDir, { recursive: true });
  fs.mkdirSync(devRegexDir, { recursive: true });
  fs.mkdirSync(path.join(devCardDir, '脚本'), { recursive: true });

  const prodAvatar = path.join(prodCardDir, '头像.png');
  if (fs.existsSync(prodAvatar)) fs.copyFileSync(prodAvatar, path.join(devCardDir, '头像.png'));

  const prodRegexDir = path.join(prodCardDir, '正则');
  let copiedRegexCount = 0;
  if (fs.existsSync(prodRegexDir)) {
    for (const entry of fs.readdirSync(prodRegexDir, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith('.txt') || modularRegexFiles.has(entry.name)) continue;
      fs.copyFileSync(path.join(prodRegexDir, entry.name), path.join(devRegexDir, entry.name));
      copiedRegexCount++;
    }
  }

  const existingDevWbCount = listFilesMap(devWbDir).size;
  const devIndexPath = path.join(devCardDir, 'index.yaml');
  const prodWbDir = path.join(prodCardDir, '世界书');

  if (existingDevWbCount === 0 || forceWb) {
    const diff = diffWorldbookDirs(prodWbDir, devWbDir);
    applyWorldbookFileSync(prodWbDir, devWbDir, diff);
    fs.writeFileSync(devIndexPath, transformProdIndexToDev(fs.readFileSync(prodIndexPath, 'utf8')), 'utf8');
    console.log(
      `✅ [dev:init] 已初始化本地测试卡世界书 (${diff.totalSrc} 个条目文件) 与 index.yaml（非模块化正则 ${copiedRegexCount} 个）`
    );
  } else {
    if (!fs.existsSync(devIndexPath)) {
      fs.writeFileSync(devIndexPath, transformProdIndexToDev(fs.readFileSync(prodIndexPath, 'utf8')), 'utf8');
    }
    console.log(
      `ℹ️  [dev:init] 检测到已有 ${existingDevWbCount} 个本地测试世界书文件，已保留未覆盖（如需重置请加 --force-wb）；已刷新头像与 ${copiedRegexCount} 个非模块化正则`
    );
  }
}

function syncWorldbookDirection({
  directionLabel,
  srcCardDir,
  dstCardDir,
  backupRootDir = null,
  dryRun = false,
  fallbackTransformToDev = false,
  targetPathSep = null,
}) {
  const srcIndexPath = path.join(srcCardDir, 'index.yaml');
  const dstIndexPath = path.join(dstCardDir, 'index.yaml');
  const srcWbDir = path.join(srcCardDir, '世界书');
  const dstWbDir = path.join(dstCardDir, '世界书');

  if (!fs.existsSync(srcIndexPath) || !fs.existsSync(srcWbDir)) {
    throw new Error(`[${directionLabel}] 源目录缺少 index.yaml 或 世界书/: ${srcCardDir}`);
  }
  if (!fallbackTransformToDev && (!fs.existsSync(dstIndexPath) || !fs.existsSync(dstWbDir))) {
    throw new Error(`[${directionLabel}] 目标目录缺少 index.yaml 或 世界书/: ${dstCardDir}`);
  }

  const diff = diffWorldbookDirs(srcWbDir, dstWbDir);
  const srcYaml = fs.readFileSync(srcIndexPath, 'utf8');
  const srcMeta = extractIndexVersionAndEntries(srcYaml);
  const dstExists = fs.existsSync(dstIndexPath);
  const dstYaml = dstExists ? fs.readFileSync(dstIndexPath, 'utf8') : '';
  const dstMeta = dstExists ? extractIndexVersionAndEntries(dstYaml) : null;
  const resolvedSep = targetPathSep || detectFilePathSep(dstMeta?.entriesBlock || dstYaml, fallbackTransformToDev ? '/' : '\\');
  const normalizedSrcMeta = {
    ...srcMeta,
    entriesBlock: normalizeIndexFilePaths(srcMeta.entriesBlock, resolvedSep),
  };

  const indexChanged = !dstMeta || normalizedSrcMeta.versionLine !== dstMeta.versionLine || normalizedSrcMeta.entriesBlock !== dstMeta.entriesBlock;
  const hasAnyChange = diff.added.length > 0 || diff.modified.length > 0 || diff.deleted.length > 0 || indexChanged;

  console.log(`🔎 [${directionLabel}] 差异对比结果：`);
  console.log(
    `   世界书文件: +${diff.added.length} 新增 / ~${diff.modified.length} 修改 / -${diff.deleted.length} 删除 / ${diff.unchanged} 未变更`
  );
  formatDiffPreview('新增文件', diff.added);
  formatDiffPreview('修改文件', diff.modified);
  formatDiffPreview('删除文件', diff.deleted);
  console.log(
    `   index.yaml: 版本 ${dstMeta ? dstMeta.versionValue : '(新建)'} -> ${srcMeta.versionValue} | 条目数 ${dstMeta ? dstMeta.entryCount : 0} -> ${srcMeta.entryCount} | 条目区${indexChanged ? '有变更' : '无变更'}`
  );

  if (!hasAnyChange) {
    console.log(`✅ [${directionLabel}] 两端世界书完全一致，无需同步。`);
    return { changed: false };
  }
  if (dryRun) {
    console.log(`🧪 [${directionLabel}] --dry-run 预览模式，未修改任何文件。`);
    return { changed: true, dryRun: true };
  }

  const nextYaml = dstExists ? replaceIndexVersionAndEntries(dstYaml, normalizedSrcMeta) : transformProdIndexToDev(srcYaml);

  let backupDir = null;
  if (backupRootDir) {
    const baseName = `备份_dev世界书合并_${formatTimestamp()}`;
    backupDir = path.join(backupRootDir, baseName);
    if (fs.existsSync(backupDir)) {
      backupDir = path.join(backupRootDir, `${baseName}_${String(new Date().getSeconds()).padStart(2, '0')}`);
    }
    const backupWbDir = path.join(backupDir, '世界书');
    fs.mkdirSync(backupWbDir, { recursive: true });
    fs.copyFileSync(dstIndexPath, path.join(backupDir, 'index.yaml'));
    for (const [name, fullPath] of listFilesMap(dstWbDir)) {
      fs.copyFileSync(fullPath, path.join(backupWbDir, name));
    }
    console.log(`💾 [${directionLabel}] 已备份正式版世界书至: ${backupDir}`);
  }

  applyWorldbookFileSync(srcWbDir, dstWbDir, diff);
  fs.writeFileSync(dstIndexPath, nextYaml, 'utf8');

  console.log(`✅ [${directionLabel}] 同步完成（仅更新世界书文件与 index.yaml 的版本/条目区）。`);
  return { changed: true, backupDir };
}

export function runPromoteWb({ workspaceRoot, prodCardDir, devCardDir, dryRun = false }) {
  const res = syncWorldbookDirection({
    directionLabel: 'dev:promote-wb',
    srcCardDir: devCardDir,
    dstCardDir: prodCardDir,
    backupRootDir: path.join(workspaceRoot, 'WorldInfoWriter'),
    dryRun,
  });
  if (res.changed && !dryRun) {
    console.log('ℹ️  提示：推正式版前请确认已递增 🔧[系统]世界书版本印章 的 build 并更新 changelog.md。');
  }
  return res;
}

export function runPullProdWb({ prodCardDir, devCardDir, dryRun = false }) {
  return syncWorldbookDirection({
    directionLabel: 'dev:pull-prod-wb',
    srcCardDir: prodCardDir,
    dstCardDir: devCardDir,
    dryRun,
    fallbackTransformToDev: true,
    targetPathSep: '/',
  });
}
