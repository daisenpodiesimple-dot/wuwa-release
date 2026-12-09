/**
 * @file index-extractors.mjs
 * @description 零新增依赖静态代码提取器：利用 esbuild metafile + 轻量行号扫描提取 JS/HTML/CSS 与单测映射
 */

import fs from 'node:fs';
import path from 'node:path';
import * as esbuild from 'esbuild';
import { classifyTerminalFile, extractTerminalUiHooks } from './index-terminal-domains.mjs';

const keepLineBreaks = (m) => m.replace(/[^\r\n]/g, '');

export function walkFiles(dir, exts, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, exts, out);
    else if (exts.some((ext) => entry.name.endsWith(ext))) out.push(full);
  }
  return out;
}

export function stripComments(code, isHtml = false) {
  if (isHtml) return code.replace(/<!--[\s\S]*?-->/g, keepLineBreaks);
  return code.replace(/\/\*[\s\S]*?\*\//g, keepLineBreaks).replace(/^[ \t]*\/\/.*$/gm, '');
}

const VOID_HTML_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr',
]);

function escReg(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function truncateText(str, maxLen = 36) {
  const s = String(str || '').replace(/\s+/g, ' ').trim();
  if (!s) return '';
  return s.length <= maxLen ? s : `${s.slice(0, maxLen - 1)}…`;
}

function lineAtIndex(text, idx) {
  let line = 1;
  for (let i = 0; i < idx; i++) {
    if (text.charCodeAt(i) === 10) line++;
  }
  return line;
}

function extractJsDescription(raw) {
  const head = raw.slice(0, 2000);
  const blockMatch = head.match(/\/\*\*([\s\S]*?)\*\//);
  if (!blockMatch) return '';
  const body = blockMatch[1];
  const descMatch = body.match(/@description\s+([^\r\n@*][^\r\n]*(?:\r?\n\s*\*\s+[^@\s*][^\r\n]*)*)/);
  if (descMatch) {
    return truncateText(descMatch[1].replace(/\r?\n\s*\*\s*/g, ' '));
  }
  const lines = body
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*\*\s?/, '').trim())
    .filter((l) => l && !l.startsWith('@'));
  return lines[0] ? truncateText(lines[0]) : '';
}

function findExportLine(cleaned, sym) {
  if (sym === 'default') {
    const m = cleaned.match(/^[ \t]*export\s+default\b/m);
    return m ? lineAtIndex(cleaned, m.index) : 1;
  }
  const s = escReg(sym);
  const declRe = new RegExp(`^[ \\t]*export\\s+(?:async\\s+)?(?:function\\*?|class|const|let|var)\\s+${s}\\b`, 'm');
  const m1 = declRe.exec(cleaned);
  if (m1) return lineAtIndex(cleaned, m1.index);
  const braceRe = new RegExp(`^[ \\t]*export\\s*\\{[^}]*\\b${s}\\b`, 'm');
  const m2 = braceRe.exec(cleaned);
  return m2 ? lineAtIndex(cleaned, m2.index) : 1;
}

function extractMatchesWithLines(text, regex, groupIdx = 1) {
  const out = [];
  regex.lastIndex = 0;
  let m;
  while ((m = regex.exec(text)) !== null) {
    const val = m[groupIdx];
    const offset = val ? Math.max(0, m[0].indexOf(val)) : 0;
    out.push({ name: val, line: lineAtIndex(text, m.index + offset) });
  }
  return out;
}

function extractEventAliasPairs(cleaned) {
  const pairs = [];
  const fxAssignRe = /\b(FX_EVENT_[A-Z0-9_]+)\s*=\s*(['"])(fx-[a-zA-Z0-9_:-]+)\2/g;
  let m;
  while ((m = fxAssignRe.exec(cleaned)) !== null) {
    pairs.push({ constName: m[1], eventName: m[3] });
  }
  const wuwaBlockRe = /\bWUWA_EVENTS\s*=\s*(?:Object\.freeze\s*\(\s*)?\{([\s\S]*?)\}/g;
  let bm;
  while ((bm = wuwaBlockRe.exec(cleaned)) !== null) {
    const entryRe = /\b([A-Z0-9_]+)\s*:\s*(['"])(wuwa:[a-zA-Z0-9_:-]+)\2/g;
    let em;
    while ((em = entryRe.exec(bm[1])) !== null) {
      pairs.push({ constName: `WUWA_EVENTS.${em[1]}`, eventName: em[3] });
    }
  }
  return pairs;
}

function extractCustomEvents(cleaned, knownFxEventValues) {
  const out = [];
  const seen = new Set();
  const push = (name, line, kind) => {
    const key = `${kind}|${name}|${line}`;
    if (!seen.has(key)) {
      seen.add(key);
      out.push({ name, line, kind });
    }
  };
  for (const x of extractMatchesWithLines(cleaned, /\b(FX_EVENT_[A-Z0-9_]+)\b/g, 1)) {
    push(x.name, x.line, 'fx-const');
  }
  for (const x of extractMatchesWithLines(cleaned, /(['"])(wuwa:[a-zA-Z0-9_:-]+)\1/g, 2)) {
    push(x.name, x.line, 'literal');
  }
  for (const x of extractMatchesWithLines(cleaned, /\bFX_EVENT_[A-Z0-9_]+\s*=\s*(['"])(fx-[a-zA-Z0-9_:-]+)\1/g, 2)) {
    push(x.name, x.line, 'literal');
  }
  const fxCallRe = /(?:addEventListener|removeEventListener|CustomEvent|EvCtor|dispatchHostEvent|listenHostEvent|\.listen)\s*\(\s*(?:[^,\n'"`(){}=]+\s*,\s*)?(['"])(fx-[a-zA-Z0-9_:-]+)\1/g;
  for (const x of extractMatchesWithLines(cleaned, fxCallRe, 2)) {
    push(x.name, x.line, 'literal');
  }
  if (knownFxEventValues && knownFxEventValues.size > 0) {
    for (const x of extractMatchesWithLines(cleaned, /(['"])(fx-[a-zA-Z0-9_:-]+)\1/g, 2)) {
      if (knownFxEventValues.has(x.name)) push(x.name, x.line, 'literal');
    }
  }
  return out;
}

function extractJsFileInfo({ absPath, relInPkg, pkgName, sharedDir, raw, meta, allowLargeSet, knownFxEventValues }) {
  const lines = raw.split(/\r?\n/).length;
  const bytes = Buffer.byteLength(raw, 'utf8');
  const cleaned = stripComments(raw, false);
  const isData = allowLargeSet.has(path.resolve(absPath)) || (bytes > 35 * 1024 && /(?:^|\/)data\//.test(relInPkg));
  const exportNames = meta?.exports || [];
  const exports = exportNames.map((name) => ({ name, line: findExportLine(cleaned, name) }));
  const topFunctions = extractMatchesWithLines(cleaned, /^(?:export\s+)?(?:async\s+)?function\*?\s+([A-Za-z_$][\w$]*)\s*\(/gm);

  const sharedDeps = [];
  const seenShared = new Set();
  for (const imp of meta?.imports || []) {
    if (!imp.path.startsWith('.')) continue;
    const resolved = path.resolve(path.dirname(absPath), imp.path.split(/[?#]/)[0]);
    if (resolved.startsWith(sharedDir + path.sep)) {
      const shRel = path.relative(sharedDir, resolved).replace(/\\/g, '/');
      if (!seenShared.has(shRel)) {
        seenShared.add(shRel);
        sharedDeps.push(shRel);
      }
    }
  }

  const events = extractMatchesWithLines(cleaned, /\bWUWA_EVENTS\.([A-Z0-9_]+)\b/g);
  const customEvents = extractCustomEvents(cleaned, knownFxEventValues);
  const globalKeys = extractMatchesWithLines(cleaned, /\bALLOWED_GLOBAL_KEYS\.([A-Z0-9_]+)\b/g);
  const dataActions = extractMatchesWithLines(cleaned, /\bdata-action=["']([a-zA-Z0-9_:-]+)["']/g);
  const uiHooks = pkgName === 'terminal' ? extractTerminalUiHooks(cleaned, relInPkg) : null;

  return {
    type: 'js',
    rel: relInPkg,
    pkg: pkgName,
    domain: pkgName === 'terminal' ? classifyTerminalFile(relInPkg) : null,
    lines,
    bytes,
    isData,
    desc: extractJsDescription(raw),
    exports,
    topFunctions,
    sharedDeps,
    events,
    customEvents,
    globalKeys,
    dataActions,
    uiHooks,
  };
}

function extractHtmlFileInfo({ relInPkg, pkgName, raw }) {
  const lines = raw.split(/\r?\n/).length;
  const bytes = Buffer.byteLength(raw, 'utf8');
  const commentMatch = raw.slice(0, 1200).match(/<!--([\s\S]*?)-->/);
  const desc = commentMatch ? truncateText(commentMatch[1].replace(/\r?\n/g, ' ')) : '';

  const keepBreaks = (m) => m.replace(/[^\r\n]/g, '');
  const stripped = stripComments(raw, true)
    .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, keepBreaks)
    .replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, keepBreaks);

  const tagRe = /<\/?([a-zA-Z][\w-]*)\b((?:"[^"]*"|'[^']*'|[^>"'])*)>/g;
  const stack = [];
  const idBlocks = [];
  let m;
  while ((m = tagRe.exec(stripped)) !== null) {
    const full = m[0];
    const tag = m[1].toLowerCase();
    const attrs = m[2] || '';
    const line = lineAtIndex(stripped, m.index);
    if (full.startsWith('</')) {
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i].tag === tag) {
          const popped = stack.splice(i, 1)[0];
          if (popped.block) popped.block.endLine = line;
          break;
        }
      }
      continue;
    }
    const idMatch = attrs.match(/\bid=["']([^"']+)["']/);
    const isVoid = VOID_HTML_TAGS.has(tag) || /\/>\s*$/.test(full);
    const block = idMatch ? { id: idMatch[1], tag, startLine: line, endLine: line, depth: stack.length } : null;
    if (block) idBlocks.push(block);
    if (!isVoid) stack.push({ tag, block });
  }

  const prefixCounts = new Map();
  for (const b of idBlocks) {
    const segs = b.id.split('-');
    const prefix = segs.length >= 2 ? `${segs[0]}-${segs[1]}` : segs[0];
    prefixCounts.set(prefix, (prefixCounts.get(prefix) || 0) + 1);
  }
  const idPrefixGroups = [...prefixCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  const dataActions = extractMatchesWithLines(stripped, /\bdata-action=["']([a-zA-Z0-9_:-]+)["']/g);

  return {
    type: 'html',
    rel: relInPkg,
    pkg: pkgName,
    domain: pkgName === 'terminal' ? classifyTerminalFile(relInPkg) : null,
    lines,
    bytes,
    desc,
    idBlocks,
    idPrefixGroups,
    dataActions,
  };
}

function extractCssFileInfo({ relInPkg, pkgName, raw }) {
  const lines = raw.split(/\r?\n/).length;
  const bytes = Buffer.byteLength(raw, 'utf8');
  const isDense = bytes > 15 * 1024 && bytes / Math.max(1, lines) > 65;

  const sections = [];
  const rawLines = raw.split(/\r?\n/);
  rawLines.forEach((lineText, idx) => {
    const trimmed = lineText.trim();
    const sm = trimmed.match(/^\/\*\s*(?:[=\-*]{2,}\s*)?([^/*].*?)(?:\s*[=\-*]{2,})?\s*\*\/$/);
    if (sm && !trimmed.includes('http') && sm[1].length >= 2 && sm[1].length <= 64) {
      sections.push({ title: truncateText(sm[1], 28), line: idx + 1 });
    }
  });

  const cleaned = stripComments(raw, false);
  const keyframes = extractMatchesWithLines(cleaned, /@keyframes\s+([A-Za-z0-9_-]+)/g);
  const prefixMap = new Map();
  const selRe = /(?:^|[},;\s])\.([a-z][a-z0-9_-]{1,30})/g;
  let cm;
  while ((cm = selRe.exec(cleaned)) !== null) {
    const parts = cm[1].split('-');
    const pref = parts.length >= 2 ? `.${parts[0]}-${parts[1]}-*` : `.${parts[0]}*`;
    prefixMap.set(pref, (prefixMap.get(pref) || 0) + 1);
  }
  const classPrefixes = [...prefixMap.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([p]) => p);

  return {
    type: 'css',
    rel: relInPkg,
    pkg: pkgName,
    domain: pkgName === 'terminal' ? classifyTerminalFile(relInPkg) : null,
    lines,
    bytes,
    isDense,
    desc: sections[0]?.title || '',
    sections,
    keyframes,
    classPrefixes,
  };
}

function extractTestMappings({ testFiles, metaByAbs, knownPkgs, workspaceRoot }) {
  const tests = [];
  const pkgRe = /packages\/([a-z0-9-]+)/g;
  for (const absPath of testFiles) {
    const rel = path.relative(workspaceRoot, absPath).replace(/\\/g, '/');
    const raw = fs.readFileSync(absPath, 'utf8');
    const lines = raw.split(/\r?\n/).length;
    const pkgs = new Set();
    let usesShared = false;
    const meta = metaByAbs.get(path.resolve(absPath));
    for (const imp of meta?.imports || []) {
      const m = imp.path.match(/packages\/([a-z0-9-]+)/);
      if (m && knownPkgs.has(m[1])) pkgs.add(m[1]);
      if (imp.path.includes('/shared/')) usesShared = true;
    }
    let pm;
    pkgRe.lastIndex = 0;
    while ((pm = pkgRe.exec(raw)) !== null) {
      if (knownPkgs.has(pm[1])) pkgs.add(pm[1]);
    }
    if (/shared\//.test(raw)) usesShared = true;
    const anchors = lines > 1000
      ? extractMatchesWithLines(raw, /^(?:test|describe)\(\s*(['"`])([^'"`\r\n]{1,60})\1/gm, 2)
      : [];
    tests.push({ file: rel, name: path.basename(absPath), lines, pkgs: [...pkgs].sort(), usesShared, anchors });
  }
  return tests;
}

/**
 * 扫描全量 src_v2/ 并返回结构化索引数据集
 * @param {string} workspaceRoot
 */
export function extractWorkspaceData(workspaceRoot) {
  const v2Root = path.join(workspaceRoot, 'src_v2');
  const sharedDir = path.join(v2Root, 'shared');
  const packagesDir = path.join(v2Root, 'packages');
  const testsDir = path.join(v2Root, 'tests');

  const pkgDirs = fs.existsSync(packagesDir)
    ? fs.readdirSync(packagesDir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort()
    : [];
  const knownPkgs = new Set(pkgDirs);

  const allowLargeSet = new Set();
  const pkgMetas = new Map();
  const pkgSourceRoots = [];
  for (const pkg of pkgDirs) {
    const pkgDir = path.join(packagesDir, pkg);
    const files = walkFiles(pkgDir, ['.js', '.mjs', '.css', '.html']);
    if (files.length === 0) continue;
    pkgSourceRoots.push({ pkg, dir: pkgDir, files });
    const metaPath = path.join(pkgDir, 'package.meta.json');
    if (fs.existsSync(metaPath)) {
      try {
        const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
        pkgMetas.set(pkg, meta);
        for (const rel of meta.allowLargeDataFiles || []) allowLargeSet.add(path.resolve(pkgDir, rel));
      } catch { /* ignore */ }
    }
  }

  const sharedJs = walkFiles(sharedDir, ['.js', '.mjs']);
  const pkgJs = pkgSourceRoots.flatMap((p) => p.files.filter((f) => f.endsWith('.js') || f.endsWith('.mjs')));
  const testFiles = walkFiles(testsDir, ['.test.mjs']);
  const allJsEntries = [...sharedJs, ...pkgJs, ...testFiles];

  const metaByAbs = new Map();
  if (allJsEntries.length > 0) {
    const res = esbuild.buildSync({
      entryPoints: allJsEntries,
      absWorkingDir: workspaceRoot,
      outdir: 'out',
      bundle: false,
      write: false,
      metafile: true,
      format: 'esm',
      logLevel: 'silent',
    });
    for (const outMeta of Object.values(res.metafile.outputs)) {
      if (outMeta.entryPoint) {
        metaByAbs.set(path.resolve(workspaceRoot, outMeta.entryPoint), outMeta);
      }
    }
  }

  const rawCache = new Map();
  const eventAliases = [];
  const knownFxEventValues = new Set();
  for (const absPath of [...sharedJs, ...pkgJs]) {
    const raw = fs.readFileSync(absPath, 'utf8');
    rawCache.set(absPath, raw);
    const cleaned = stripComments(raw, false);
    for (const pair of extractEventAliasPairs(cleaned)) {
      eventAliases.push(pair);
      if (pair.eventName.startsWith('fx-')) knownFxEventValues.add(pair.eventName);
    }
  }

  const sharedFiles = sharedJs.map((absPath) => extractJsFileInfo({
    absPath,
    relInPkg: path.relative(sharedDir, absPath).replace(/\\/g, '/'),
    pkgName: 'shared',
    sharedDir,
    raw: rawCache.get(absPath),
    meta: metaByAbs.get(path.resolve(absPath)),
    allowLargeSet,
    knownFxEventValues,
  }));

  const packages = [];
  for (const { pkg, dir, files } of pkgSourceRoots) {
    const entries = files.sort().map((absPath) => {
      const relInPkg = path.relative(dir, absPath).replace(/\\/g, '/');
      const raw = rawCache.get(absPath) ?? fs.readFileSync(absPath, 'utf8');
      if (absPath.endsWith('.html')) return extractHtmlFileInfo({ relInPkg, pkgName: pkg, raw });
      if (absPath.endsWith('.css')) return extractCssFileInfo({ relInPkg, pkgName: pkg, raw });
      return extractJsFileInfo({
        absPath,
        relInPkg,
        pkgName: pkg,
        sharedDir,
        raw,
        meta: metaByAbs.get(path.resolve(absPath)),
        allowLargeSet,
        knownFxEventValues,
      });
    });
    packages.push({ name: pkg, meta: pkgMetas.get(pkg) || {}, entries });
  }

  const tests = extractTestMappings({ testFiles, metaByAbs, knownPkgs, workspaceRoot });
  return { sharedFiles, packages, tests, eventAliases };
}
