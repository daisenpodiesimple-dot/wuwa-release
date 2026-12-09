/**
 * @file gen-index.mjs
 * @description L2/子域双区 Markdown 索引生成器、防漂移校验器与内存符号反查 CLI
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ALLOWED_GLOBAL_KEY_SET } from '../shared/contracts/registry.js';
import { extractWorkspaceData, walkFiles } from './index-extractors.mjs';
import { TERMINAL_DOMAINS } from './index-terminal-domains.mjs';
import {
  END_MARKER,
  START_MARKER,
  defaultZoneAForPkg,
  estimateTokens,
  renderJsTable,
  renderStandardPackageZoneB,
  renderTerminalDomainDoc,
  renderTerminalRootZoneB,
} from './index-renderers.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_WORKSPACE_ROOT = path.resolve(__dirname, '..', '..');

function normalizeLf(text) {
  return String(text || '').replace(/\r\n/g, '\n').trimEnd() + '\n';
}

function applyEol(lfText, preferCrlf) {
  const clean = normalizeLf(lfText);
  return preferCrlf ? clean.replace(/\n/g, '\r\n') : clean;
}

function mergeAutoGenFile(filePath, zoneB, defaultZoneA) {
  const exists = fs.existsSync(filePath);
  const existingRaw = exists ? fs.readFileSync(filePath, 'utf8') : '';
  const preferCrlf = exists ? /\r\n/.test(existingRaw) : false;
  let mergedLf;
  if (!exists) {
    mergedLf = `${defaultZoneA.trimEnd()}\n\n${START_MARKER}\n${zoneB.trimEnd()}\n${END_MARKER}\n`;
  } else {
    const lf = existingRaw.replace(/\r\n/g, '\n');
    const sIdx = lf.indexOf(START_MARKER);
    const eIdx = lf.indexOf(END_MARKER);
    if (sIdx !== -1 && eIdx !== -1 && eIdx > sIdx) {
      mergedLf = `${lf.slice(0, sIdx)}${START_MARKER}\n${zoneB.trimEnd()}\n${lf.slice(eIdx)}`;
    } else {
      mergedLf = `${lf.trimEnd()}\n\n${START_MARKER}\n${zoneB.trimEnd()}\n${END_MARKER}\n`;
    }
  }
  return { lfText: normalizeLf(mergedLf), diskText: applyEol(mergedLf, preferCrlf), existingRaw };
}

function findZoneADeadLinks(filePath, workspaceRoot) {
  if (!fs.existsSync(filePath)) return [];
  const raw = fs.readFileSync(filePath, 'utf8').replace(/\r\n/g, '\n');
  const zoneA = raw.replace(/<!--\s*AUTO-GEN:START(?::[a-zA-Z0-9_-]+)?\s*-->[\s\S]*?<!--\s*AUTO-GEN:END(?::[a-zA-Z0-9_-]+)?\s*-->/g, '');
  const dir = path.dirname(filePath);
  const v2Root = path.join(workspaceRoot, 'src_v2');
  const candidates = new Set();

  for (const m of zoneA.matchAll(/\[[^\]]*\]\(([^)\s#]+)(?:#[^)]*)?\)/g)) {
    candidates.add(m[1]);
  }
  for (const m of zoneA.matchAll(/`([^`\r\n]+)`/g)) {
    const t = m[1].trim();
    if (!/[*{}<> ]/.test(t) && t.includes('/') && /\.(?:js|mjs|css|html|md|json|txt)$/.test(t)) {
      candidates.add(t);
    }
  }
  const dead = [];
  for (const ref of candidates) {
    if (/^(?:https?:|mailto:|file:|#)/.test(ref)) continue;
    const bases = [dir, v2Root, workspaceRoot];
    if (!bases.some((b) => fs.existsSync(path.resolve(b, ref)))) dead.push(ref);
  }
  return dead;
}

function computeTargets(workspaceRoot) {
  const data = extractWorkspaceData(workspaceRoot);
  const v2Root = path.join(workspaceRoot, 'src_v2');
  const packagesDir = path.join(v2Root, 'packages');
  const targets = [];
  const unclassifiedTerminalFiles = [];

  for (const pkg of data.packages) {
    const pkgDir = path.join(packagesDir, pkg.name);
    const indexPath = path.join(pkgDir, 'INDEX.md');
    const zoneB = pkg.name === 'terminal'
      ? renderTerminalRootZoneB(pkg, data.tests)
      : renderStandardPackageZoneB(pkg, data.tests);
    const merged = mergeAutoGenFile(indexPath, zoneB, defaultZoneAForPkg(pkg));
    targets.push({ filePath: indexPath, ...merged, kind: 'pkg-index', pkg: pkg.name });

    if (pkg.name === 'terminal') {
      for (const e of pkg.entries) {
        if (e.domain === 'unclassified') unclassifiedTerminalFiles.push(e.rel);
      }
      for (const dom of TERMINAL_DOMAINS) {
        const domEntries = pkg.entries.filter((e) => e.domain === dom.id);
        const domPath = path.join(pkgDir, 'index', `${dom.id}.md`);
        const exists = fs.existsSync(domPath);
        const existingRaw = exists ? fs.readFileSync(domPath, 'utf8') : '';
        const lfText = normalizeLf(renderTerminalDomainDoc(dom, domEntries, pkg.entries));
        targets.push({
          filePath: domPath,
          lfText,
          diskText: applyEol(lfText, exists ? /\r\n/.test(existingRaw) : false),
          existingRaw,
          kind: 'terminal-domain',
          domain: dom.id,
        });
      }
    }
  }

  const moduleIndexPath = path.join(v2Root, 'MODULE_INDEX.md');
  if (fs.existsSync(moduleIndexPath)) {
    const existingRaw = fs.readFileSync(moduleIndexPath, 'utf8');
    const lf = existingRaw.replace(/\r\n/g, '\n');
    const blockMap = {
      packages: () => [
        '| 包名 | 类型 | 入口名 | 文件数 | 描述 |',
        '|---|---|---|---:|---|',
        ...data.packages.map((p) => `| \`${p.name}\` | ${p.meta.kind || '—'} | \`${p.meta.name || p.name}\` | ${p.entries.length} | ${p.meta.description || '—'} |`),
      ].join('\n'),
      shared: () => renderJsTable(data.sharedFiles),
    };
    let updated = lf;
    let touched = false;
    for (const [tag, renderFn] of Object.entries(blockMap)) {
      const sTag = `<!-- AUTO-GEN:START:${tag} -->`;
      const eTag = `<!-- AUTO-GEN:END:${tag} -->`;
      const sIdx = updated.indexOf(sTag);
      const eIdx = updated.indexOf(eTag);
      if (sIdx !== -1 && eIdx !== -1 && eIdx > sIdx) {
        updated = `${updated.slice(0, sIdx)}${sTag}\n${renderFn()}\n${updated.slice(eIdx)}`;
        touched = true;
      }
    }
    if (touched) {
      targets.push({
        filePath: moduleIndexPath,
        lfText: normalizeLf(updated),
        diskText: applyEol(updated, /\r\n/.test(existingRaw)),
        existingRaw,
        kind: 'module-index',
      });
    }
  }
  return { data, targets, unclassifiedTerminalFiles };
}

function checkLegacyModuleIndexDrift(workspaceRoot) {
  const v2Root = path.join(workspaceRoot, 'src_v2');
  const indexPath = path.join(v2Root, 'MODULE_INDEX.md');
  const warnings = [];
  if (!fs.existsSync(indexPath)) {
    warnings.push('缺少 src_v2/MODULE_INDEX.md，跳过模块索引防漂移检查');
    return warnings;
  }
  const indexText = fs.readFileSync(indexPath, 'utf8');
  const sharedDir = path.join(v2Root, 'shared');
  const packagesDir = path.join(v2Root, 'packages');
  for (const file of walkFiles(sharedDir, ['.js'])) {
    const rel = path.relative(sharedDir, file).replace(/\\/g, '/');
    if (!indexText.includes(rel)) warnings.push(`MODULE_INDEX.md 漏登公共模块: shared/${rel}`);
  }
  if (fs.existsSync(packagesDir)) {
    for (const entry of fs.readdirSync(packagesDir, { withFileTypes: true })) {
      if (entry.isDirectory() && walkFiles(path.join(packagesDir, entry.name), ['.js', '.mjs', '.css', '.html']).length > 0 && !indexText.includes(entry.name)) {
        warnings.push(`MODULE_INDEX.md 漏登业务包目录: packages/${entry.name}`);
      }
    }
  }
  for (const key of ALLOWED_GLOBAL_KEY_SET) {
    if (!indexText.includes(key)) warnings.push(`MODULE_INDEX.md 漏登全局契约键: ${key}`);
  }
  return warnings;
}

export function verifyIndexFreshness({ workspaceRoot = DEFAULT_WORKSPACE_ROOT } = {}) {
  const { targets, unclassifiedTerminalFiles } = computeTargets(workspaceRoot);
  const staleFiles = [];
  const deadLinks = [];
  for (const t of targets) {
    const rel = path.relative(workspaceRoot, t.filePath).replace(/\\/g, '/');
    if (!fs.existsSync(t.filePath) || normalizeLf(t.existingRaw) !== t.lfText) {
      staleFiles.push(rel);
    }
    if (t.kind === 'pkg-index' || t.kind === 'module-index') {
      for (const link of findZoneADeadLinks(t.filePath, workspaceRoot)) {
        deadLinks.push({ file: rel, link });
      }
    }
  }
  const driftWarnings = checkLegacyModuleIndexDrift(workspaceRoot);
  const ok = staleFiles.length === 0 && deadLinks.length === 0 && unclassifiedTerminalFiles.length === 0;
  return { ok, staleFiles, deadLinks, unclassifiedTerminalFiles, driftWarnings };
}

export function findKeywordMatches(workspaceRoot, keyword) {
  const kw = String(keyword || '').trim().toLowerCase();
  if (!kw) return [];
  const data = extractWorkspaceData(workspaceRoot);
  const eventKws = [kw];
  for (const pair of data.eventAliases || []) {
    const cLow = pair.constName.toLowerCase();
    const eLow = pair.eventName.toLowerCase();
    if (cLow.includes(kw) && !eventKws.includes(eLow)) eventKws.push(eLow);
    if (eLow.includes(kw) && !eventKws.includes(cLow)) eventKws.push(cLow);
  }
  const matchEvent = (name) => {
    const low = name.toLowerCase();
    return eventKws.some((k) => low.includes(k));
  };

  const allEntries = [
    ...data.sharedFiles.map((e) => ({ ...e, fileLabel: `shared/${e.rel}` })),
    ...data.packages.flatMap((p) => p.entries.map((e) => ({ ...e, fileLabel: `packages/${p.name}/${e.rel}` }))),
  ];
  const hits = [];
  const seenHits = new Set();
  const pushHit = (kind, match, loc) => {
    const key = `${kind}|${match}|${loc}`;
    if (!seenHits.has(key)) {
      seenHits.add(key);
      hits.push({ kind, match, loc });
    }
  };
  for (const e of allEntries) {
    if (e.fileLabel.toLowerCase().includes(kw)) pushHit('file', e.fileLabel, `${e.fileLabel}:1`);
    if (e.type === 'js') {
      for (const x of e.exports) if (x.name.toLowerCase().includes(kw)) pushHit('export', x.name, `${e.fileLabel}:${x.line}`);
      for (const x of e.topFunctions) if (x.name.toLowerCase().includes(kw)) pushHit('func', x.name, `${e.fileLabel}:${x.line}`);
      for (const x of e.dataActions) if (x.name.toLowerCase().includes(kw)) pushHit('action', x.name, `${e.fileLabel}:${x.line}`);
      for (const x of e.events) {
        const fullName = `WUWA_EVENTS.${x.name}`;
        if (matchEvent(fullName)) pushHit('event', fullName, `${e.fileLabel}:${x.line}`);
      }
      for (const x of e.customEvents || []) {
        if (matchEvent(x.name)) pushHit('event', x.name, `${e.fileLabel}:${x.line}`);
      }
      for (const x of e.globalKeys) if (x.name.toLowerCase().includes(kw)) pushHit('global', `ALLOWED_GLOBAL_KEYS.${x.name}`, `${e.fileLabel}:${x.line}`);
      if (e.uiHooks) {
        for (const x of e.uiHooks.defs || []) if (`uihooks.${x.name}`.includes(kw) || x.name.toLowerCase().includes(kw)) pushHit('uiHook:def', `uiHooks.${x.name}`, `${e.fileLabel}:${x.line}`);
        for (const x of e.uiHooks.regs) if (`uihooks.${x.name}`.includes(kw) || x.name.toLowerCase().includes(kw)) pushHit('uiHook:reg', `uiHooks.${x.name}`, `${e.fileLabel}:${x.line}`);
        for (const x of e.uiHooks.calls) if (`uihooks.${x.name}`.includes(kw) || x.name.toLowerCase().includes(kw)) pushHit('uiHook:call', `uiHooks.${x.name}`, `${e.fileLabel}:${x.line}`);
      }
    } else if (e.type === 'html') {
      for (const x of e.idBlocks) if (`#${x.id}`.toLowerCase().includes(kw)) pushHit('html-id', `#${x.id}`, `${e.fileLabel}:${x.startLine}-${x.endLine}`);
      for (const x of e.dataActions) if (x.name.toLowerCase().includes(kw)) pushHit('action', x.name, `${e.fileLabel}:${x.line}`);
    } else if (e.type === 'css') {
      for (const x of e.keyframes) if (x.name.toLowerCase().includes(kw)) pushHit('keyframes', x.name, `${e.fileLabel}:${x.line}`);
    }
  }
  return hits;
}

const isMain = (() => {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync.native(path.resolve(process.argv[1])).toLowerCase() === fs.realpathSync.native(fileURLToPath(import.meta.url)).toLowerCase();
  } catch { return false; }
})();

if (isMain) {
  const args = process.argv.slice(2);
  const wsIdx = args.indexOf('--workspace');
  const workspaceRoot = wsIdx !== -1 && args[wsIdx + 1] ? path.resolve(args[wsIdx + 1]) : DEFAULT_WORKSPACE_ROOT;
  const findIdx = args.indexOf('--find');

  if (findIdx !== -1) {
    const t0 = performance.now();
    const kw = args[findIdx + 1] || args.find((a) => !a.startsWith('-')) || '';
    const hits = findKeywordMatches(workspaceRoot, kw);
    const ms = (performance.now() - t0).toFixed(1);
    console.log(`🔍 [--find "${kw}"] 命中 ${hits.length} 条（${ms} ms）：`);
    for (const h of hits.slice(0, 80)) console.log(`  [${h.kind}] ${h.match} -> ${h.loc}`);
    if (hits.length > 80) console.log(`  ... 另有 ${hits.length - 80} 条，请缩小关键词`);
  } else if (args.includes('--check')) {
    const t0 = performance.now();
    const res = verifyIndexFreshness({ workspaceRoot });
    const ms = (performance.now() - t0).toFixed(1);
    if (!res.ok) {
      for (const f of res.staleFiles) console.error(`❌ 索引过期/缺失: ${f}`);
      for (const d of res.deadLinks) console.error(`❌ Zone A 死链: ${d.file} -> ${d.link}`);
      for (const u of res.unclassifiedTerminalFiles) console.error(`❌ terminal 未分类文件: ${u}`);
      console.error('索引已过期，请运行 npm run v2:index 自动刷新');
      process.exit(1);
    }
    console.log(`✅ 全部索引最新且无死链（${ms} ms）`);
  } else {
    const t0 = performance.now();
    const { data, targets, unclassifiedTerminalFiles } = computeTargets(workspaceRoot);
    let written = 0;
    const domainStats = [];
    for (const t of targets) {
      fs.mkdirSync(path.dirname(t.filePath), { recursive: true });
      if (!fs.existsSync(t.filePath) || normalizeLf(t.existingRaw) !== t.lfText) {
        fs.writeFileSync(t.filePath, t.diskText, 'utf8');
        written++;
      }
      if (t.kind === 'terminal-domain') {
        domainStats.push({ domain: t.domain, tokens: estimateTokens(t.lfText), bytes: Buffer.byteLength(t.lfText, 'utf8') });
      }
    }
    const ms = (performance.now() - t0).toFixed(1);
    const totalFiles = data.sharedFiles.length + data.packages.reduce((s, p) => s + p.entries.length, 0);
    console.log(`✅ 索引生成完成（${ms} ms）：覆盖 ${totalFiles} 个源码文件、${data.tests.length} 个单测，写入/更新 ${written}/${targets.length} 份索引`);
    for (const d of domainStats) console.log(`   - terminal/index/${d.domain}.md: ~${d.tokens} tokens (${(d.bytes / 1024).toFixed(1)} KB)`);
    if (unclassifiedTerminalFiles.length > 0) {
      console.warn(`⚠️ terminal 存在未分类文件: ${unclassifiedTerminalFiles.join(', ')}`);
    }
  }
}
