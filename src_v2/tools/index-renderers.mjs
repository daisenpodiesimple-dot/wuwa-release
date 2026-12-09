/**
 * @file index-renderers.mjs
 * @description L2/子域 Markdown 索引渲染器与 Token 估算工具
 */

import { truncateText } from './index-extractors.mjs';
import { TERMINAL_DOMAINS } from './index-terminal-domains.mjs';

export const START_MARKER = '<!-- AUTO-GEN:START -->';
export const END_MARKER = '<!-- AUTO-GEN:END -->';

export function estimateTokens(text) {
  const cjk = (text.match(/[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/g) || []).length;
  return Math.ceil(cjk * 0.75 + (text.length - cjk) * 0.28);
}

function formatSymbols(entry, capOverride = null) {
  const list = entry.exports.length > 0 ? entry.exports : entry.topFunctions;
  if (!list || list.length === 0) return '—';
  const cap = capOverride ?? (entry.isData ? 4 : 8);
  const shown = list.slice(0, cap).map((s) => `${s.name}:${s.line}`).join(', ');
  const rest = list.length > cap ? ` (+${list.length - cap})` : '';
  return `\`${shown}\`${rest}`;
}

function formatContracts(entry, compact = false) {
  const parts = [];
  if (entry.sharedDeps.length > 0) {
    const cap = compact ? 1 : 4;
    const shortDeps = entry.sharedDeps
      .map((d) => (compact ? d.split('/').pop() : d).replace(/\.js$/, ''))
      .slice(0, cap);
    const suffix = entry.sharedDeps.length > cap ? `(+${entry.sharedDeps.length - cap})` : '';
    parts.push(`${compact ? 'sh' : 'shared'}:${shortDeps.join(',')}${suffix}`);
  }
  if (entry.events.length > 0) {
    const uniq = [...new Set(entry.events.map((e) => e.name))];
    const cap = compact ? 1 : 3;
    parts.push(`ev:${uniq.slice(0, cap).join(',')}${uniq.length > cap ? `(+${uniq.length - cap})` : ''}`);
  }
  if (entry.globalKeys.length > 0) {
    const uniq = [...new Set(entry.globalKeys.map((g) => g.name))];
    const cap = compact ? 1 : 3;
    parts.push(`gk:${uniq.slice(0, cap).join(',')}${uniq.length > cap ? `(+${uniq.length - cap})` : ''}`);
  }
  if (entry.dataActions.length > 0) {
    const cap = compact ? 1 : 3;
    const acts = entry.dataActions.slice(0, cap).map((a) => `${a.name}:${a.line}`);
    const suffix = entry.dataActions.length > cap ? `(+${entry.dataActions.length - cap})` : '';
    parts.push(`act:${acts.join(',')}${suffix}`);
  }
  return parts.length > 0 ? parts.join(compact ? '·' : ' · ') : '—';
}

export function renderJsTable(jsEntries, compact = false) {
  if (jsEntries.length === 0) return '';
  const rows = [
    '| 文件(行) | 职责摘要 | 导出/顶层符号(:行号) | 依赖与契约 |',
    '|---|---|---|---|',
  ];
  const symCap = compact ? (jsEntries.length > 40 ? 2 : 3) : null;
  const descCap = compact ? (jsEntries.length > 45 ? 12 : 18) : 36;
  for (const e of jsEntries) {
    const tag = e.isData ? ' `[DATA]`' : '';
    const desc = truncateText(e.desc, descCap) || '—';
    rows.push(`| \`${e.rel}\` (${e.lines}L)${tag} | ${desc.replace(/\|/g, '\\|')} | ${formatSymbols(e, symCap)} | ${formatContracts(e, compact)} |`);
  }
  return rows.join('\n');
}

function renderHtmlLines(htmlEntries) {
  if (htmlEntries.length === 0) return '';
  return htmlEntries.map((e) => {
    const prefixStr = e.idPrefixGroups.map(([p, c]) => `\`#${p}*\`×${c}`).join(', ') || '无';
    const keyBlocks = e.idBlocks.filter((b) => b.depth <= 2).slice(0, 8);
    const blockStr = (keyBlocks.length > 0 ? keyBlocks : e.idBlocks.slice(0, 6))
      .map((b) => `\`#${b.id}:${b.startLine}-${b.endLine}\``)
      .join(', ');
    const acts = e.dataActions.slice(0, 6).map((a) => `\`${a.name}:${a.line}\``).join(', ');
    const actMore = e.dataActions.length > 6 ? ` (+${e.dataActions.length - 6})` : '';
    return (
      `- **\`${e.rel}\` (${e.lines}L)**：#id 共 ${e.idBlocks.length} 个（${prefixStr}）` +
      (blockStr ? `；区块 ${blockStr}` : '') +
      (acts ? `；\`data-action\`：${acts}${actMore}` : '')
    );
  }).join('\n');
}

function renderCssLines(cssEntries, compact = false) {
  if (cssEntries.length === 0) return '';
  const secCap = compact ? 2 : 5;
  const secTitleCap = compact ? 12 : 28;
  const kfCap = compact ? 2 : 3;
  const prefCap = compact ? 2 : 3;
  return cssEntries.map((e) => {
    const kb = (e.bytes / 1024).toFixed(1);
    const dense = e.isDense ? ` **[DENSE: ${kb} KB]**` : '';
    const secs = e.sections.slice(0, secCap).map((s) => `${truncateText(s.title, secTitleCap)}:${s.line}`).join(', ');
    const kfs = e.keyframes.slice(0, kfCap).map((k) => `${k.name}:${k.line}`).join(', ');
    const prefs = e.classPrefixes.slice(0, prefCap).join(', ');
    const detail = [
      secs ? `区块 \`${secs}\`` : '',
      kfs ? `@kf \`${kfs}\`` : '',
      prefs ? `类 \`${prefs}\`` : '',
    ].filter(Boolean).join('；');
    return `- **\`${e.rel}\` (${e.lines}L, ${kb} KB)**${dense}${detail ? `：${detail}` : ''}`;
  }).join('\n');
}

function renderTestsBlock(tests, pkgName) {
  const matched = tests.filter((t) => t.pkgs.includes(pkgName));
  if (matched.length === 0) return '- 暂无直接关联单测（仅受 `v2:verify` 与 `v2:build` 覆盖）';
  return matched.map((t) => {
    const anchorStr = t.anchors.length > 0
      ? `（聚合测试段：${t.anchors.slice(0, 6).map((a) => `\`${truncateText(a.name, 24)}:${a.line}\``).join(', ')}${t.anchors.length > 6 ? ` (+${t.anchors.length - 6})` : ''}）`
      : '';
    return `- \`${t.file}\` (${t.lines}L)${anchorStr}`;
  }).join('\n');
}

function buildUiHooksIndex(terminalEntries) {
  const map = new Map();
  const ensure = (name) => {
    if (!map.has(name)) map.set(name, { name, defs: [], regs: [], calls: [] });
    return map.get(name);
  };
  for (const e of terminalEntries) {
    if (!e.uiHooks) continue;
    for (const d of e.uiHooks.defs || []) ensure(d.name).defs.push(`${e.rel}:${d.line}`);
    for (const r of e.uiHooks.regs) ensure(r.name).regs.push(`${e.rel}:${r.line}`);
    for (const c of e.uiHooks.calls) ensure(c.name).calls.push(`${e.rel}:${c.line}`);
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export function renderStandardPackageZoneB(pkg, tests) {
  const jsEntries = pkg.entries.filter((e) => e.type === 'js');
  const htmlEntries = pkg.entries.filter((e) => e.type === 'html');
  const cssEntries = pkg.entries.filter((e) => e.type === 'css');
  const compactJs = jsEntries.length > 25;
  const compactCss = cssEntries.length > 8 || (compactJs && cssEntries.length > 5);
  const parts = ['## 源码符号与行号速查（自动生成，勿手改）'];
  if (jsEntries.length > 0) parts.push(`\n### JS 模块 (${jsEntries.length})\n${renderJsTable(jsEntries, compactJs)}`);
  if (htmlEntries.length > 0) parts.push(`\n### HTML 模板 (${htmlEntries.length})\n${renderHtmlLines(htmlEntries)}`);
  if (cssEntries.length > 0) parts.push(`\n### CSS 样式 (${cssEntries.length})\n${renderCssLines(cssEntries, compactCss)}`);
  parts.push(`\n### 关联单测\n${renderTestsBlock(tests, pkg.name)}`);
  return parts.join('\n');
}

export function renderTerminalRootZoneB(pkg, tests) {
  const byDom = new Map(TERMINAL_DOMAINS.map((d) => [d.id, []]));
  for (const e of pkg.entries) {
    if (byDom.has(e.domain)) byDom.get(e.domain).push(e);
  }
  const domRows = ['| 子域 | 索引文档 | 文件数 | 总行数 | 职责范围 |', '|---|---|---:|---:|---|'];
  for (const d of TERMINAL_DOMAINS) {
    const list = byDom.get(d.id) || [];
    const linesSum = list.reduce((s, x) => s + x.lines, 0);
    domRows.push(`| \`${d.id}\` | [./index/${d.id}.md](./index/${d.id}.md) | ${list.length} | ${linesSum}L | ${d.desc} |`);
  }
  const blacklist = pkg.entries
    .filter((e) => e.isData || e.isDense)
    .map((e) => `- \`${e.rel}\` (${e.lines}L, ${(e.bytes / 1024).toFixed(1)} KB) ${e.isData ? '`[DATA]`' : '`[DENSE]`'}`);
  return [
    '## 子域索引路由（自动生成，勿手改）',
    '',
    domRows.join('\n'),
    '',
    '### 高 Token 禁全读黑名单（请用行号切片或 `--find`）',
    blacklist.join('\n') || '- 无',
    '',
    '### 关联单测',
    renderTestsBlock(tests, 'terminal'),
  ].join('\n');
}

export function renderTerminalDomainDoc(domain, entries, allTerminalEntries) {
  const jsEntries = entries.filter((e) => e.type === 'js');
  const htmlEntries = entries.filter((e) => e.type === 'html');
  const cssEntries = entries.filter((e) => e.type === 'css');
  const compactJs = jsEntries.length > 25;
  const sections = [`# terminal / ${domain.id} — ${domain.title}`, '', `> ${domain.desc}（自动生成，勿手改；返回总览见 [../INDEX.md](../INDEX.md)）。`, '', START_MARKER];
  if (jsEntries.length > 0) sections.push(`## JS 模块 (${jsEntries.length})\n${renderJsTable(jsEntries, compactJs)}`);
  if (htmlEntries.length > 0) sections.push(`## HTML 模板 (${htmlEntries.length})\n${renderHtmlLines(htmlEntries)}`);
  if (cssEntries.length > 0) sections.push(`## CSS 样式 (${cssEntries.length})\n${renderCssLines(cssEntries, cssEntries.length > 10)}`);
  if (domain.id === 'shell-kit-infra') {
    const hooks = buildUiHooksIndex(allTerminalEntries);
    const byReg = new Map();
    for (const h of hooks) {
      const regLoc = h.regs[0] || 'unregistered';
      const regFile = regLoc.split(':')[0];
      if (!byReg.has(regFile)) byReg.set(regFile, []);
      const lineNum = regLoc.includes(':')
        ? `:${regLoc.split(':')[1]}`
        : (h.defs[0] ? `(def:${h.defs[0]})` : '');
      const callPart = h.calls.length === 0 ? '无' : `${h.calls[0].replace(/\.js(?=:)/, '')}${h.calls.length > 1 ? `(+${h.calls.length - 1})` : ''}`;
      byReg.get(regFile).push(`${h.name}${lineNum}→${callPart}`);
    }
    const lines = [...byReg.entries()].map(([regFile, items]) => `- **\`${regFile}\`**：${items.join('；')}`);
    sections.push(`## uiHooks 注册→调用清单 (${hooks.length})\n${lines.join('\n')}`);
  }
  sections.push(END_MARKER);
  return sections.join('\n') + '\n';
}

export function defaultZoneAForPkg(pkg) {
  const desc = pkg.meta?.description || `${pkg.name} 模块开发索引`;
  return [
    `# ${pkg.name} — 开发速查索引（L2）`,
    '',
    `> ${desc}（Zone A 人工维护区：可在此补充任务路由、状态结构与红线；详细契约见 [SPEC.md](./SPEC.md)）。`,
  ].join('\n');
}
