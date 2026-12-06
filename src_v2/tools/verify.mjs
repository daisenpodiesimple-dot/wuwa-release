#!/usr/bin/env node
/**
 * src_v2/tools/verify.mjs — V2 模块化代码规范与防呆自动化质检器
 *
 * 强制卡点：
 *   1. 包完备性检查：packages/<pkg> 一旦含源码，必须具备 package.meta.json 与非空 SPEC.md
 *   2. 文件粒度检查：>400 行告警，>500 行报错阻断（仅 allowLargeDataFiles 声明的数据文件豁免）
 *   3. 零内联事件检查：拦截 HTML/JS 中的 onclick= / onchange= / onload= 等内联事件属性
 *   4. 零隐式全局污染：拦截未在 shared/contracts/registry.js 登记的全局属性/字面量键挂载
 *   5. 静态模块导入检查：校验 src_v2/ 下 JS/MJS 相对 import/export 与 CSS 相对 @import 目标是否存在
 *   6. JS 语法与产物 HTML div 配平 + 正则脚本沙盒安全校验
 */

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ALLOWED_GLOBAL_KEY_SET } from '../shared/contracts/registry.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_WORKSPACE_ROOT = path.resolve(__dirname, '..', '..');

const WARN_LINES = 400;
const MAX_LINES = 500;

const INLINE_EVENT_RE = /\bon(?:click|dblclick|change|input|submit|focus|blur|keydown|keyup|keypress|mousedown|mouseup|mouseenter|mouseleave|mouseover|mouseout|touchstart|touchend|touchmove|load|error)\s*=/i;
const GLOBAL_TARGET_PREFIX = '(?:window(?:\\s*\\.\\s*(?:parent|top|self))?|globalThis|self|getHostWin(?:dow)?\\s*\\(\\s*\\)|hostWin|hw|ST_WIN|pWindow|pWin|topWin)';
export const GLOBAL_ASSIGN_RE = new RegExp(
  `(?:^|[^\\w$.])${GLOBAL_TARGET_PREFIX}\\s*(?:\\.\\s*([A-Za-z_$][\\w$]*)|\\[\\s*(['"\`])([^'"\`\\r\\n]+)\\2\\s*\\])\\s*(?:\\?\\?|\\|\\||&&)?=(?!=)`,
  'g'
);
const GLOBAL_DEFINE_RE = new RegExp(
  `(?:Object\\.defineProperty|Reflect\\.set)\\s*\\(\\s*${GLOBAL_TARGET_PREFIX}\\s*,\\s*(['"\`])([^'"\`\\r\\n]+)\\1`,
  'g'
);
const CSS_IMPORT_RE = /@import\s+(?:url\(\s*(?:(['"])([^'"\r\n]+)\1|([^)\s;]+))\s*\)|(['"])([^'"\r\n]+)\4)/gi;
const REGEX_PREV_KEYWORDS = /^(?:return|throw|case|in|of|typeof|void|delete|await|yield|else|do)$/;
const EXPORT_DECL_KEYWORDS = /^(?:function|class|const|let|var|default|async)$/;

function keepLineBreaks(match) {
  return match.replace(/[^\r\n]/g, '');
}

function walkFiles(dir, exts, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, exts, out);
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      out.push(full);
    }
  }
  return out;
}

export function stripComments(code, isHtml = false) {
  if (isHtml) {
    return code.replace(/<!--[\s\S]*?-->/g, keepLineBreaks);
  }
  return code
    .replace(/\/\*[\s\S]*?\*\//g, keepLineBreaks)
    .replace(/^\s*\/\/.*$/gm, '');
}

export function findDisallowedGlobalAssignments(cleanedCode) {
  const hits = [];
  let m;
  GLOBAL_ASSIGN_RE.lastIndex = 0;
  while ((m = GLOBAL_ASSIGN_RE.exec(cleanedCode)) !== null) {
    const key = m[1] || m[3];
    if (key && !ALLOWED_GLOBAL_KEY_SET.has(key)) hits.push(key);
  }
  GLOBAL_DEFINE_RE.lastIndex = 0;
  while ((m = GLOBAL_DEFINE_RE.exec(cleanedCode)) !== null) {
    const key = m[2];
    if (key && !ALLOWED_GLOBAL_KEY_SET.has(key)) hits.push(key);
  }
  return hits;
}

export function extractRelativeJsImports(code) {
  const tokens = [];
  const tplStack = [];
  let i = 0;
  let line = 1;
  let depth = 0;
  let prev = '';
  const n = code.length;

  const advance = (end) => {
    for (let k = i; k < end; k++) {
      if (code[k] === '\n') line++;
    }
    i = end;
  };
  const skipTemplate = () => {
    i++;
    while (i < n) {
      if (code[i] === '\\') { advance(Math.min(n, i + 2)); continue; }
      if (code[i] === '\n') { line++; i++; continue; }
      if (code[i] === '`') { i++; return; }
      if (code[i] === '$' && code[i + 1] === '{') {
        i += 2;
        tplStack.push(depth);
        depth++;
        return;
      }
      i++;
    }
  };

  while (i < n) {
    const ch = code[i];
    if (ch === '\n') { line++; i++; continue; }
    if (/\s/.test(ch)) { i++; continue; }
    if (ch === '/' && code[i + 1] === '/') {
      while (i < n && code[i] !== '\n') i++;
      continue;
    }
    if (ch === '/' && code[i + 1] === '*') {
      const end = code.indexOf('*/', i + 2);
      advance(end === -1 ? n : end + 2);
      continue;
    }
    if (ch === '\'' || ch === '"') {
      const startLine = line;
      i++;
      let val = '';
      while (i < n && code[i] !== ch) {
        if (code[i] === '\\') { val += code.slice(i, i + 2); advance(Math.min(n, i + 2)); continue; }
        if (code[i] === '\n') line++;
        val += code[i++];
      }
      if (code[i] === ch) i++;
      tokens.push({ type: 'str', val, line: startLine, depth });
      prev = ch;
      continue;
    }
    if (ch === '`') { skipTemplate(); prev = '`'; continue; }
    if (ch === '/' && (!prev || /^[(\[{,;:?!~+\-*%&|^=<>]$/.test(prev) || REGEX_PREV_KEYWORDS.test(prev))) {
      i++;
      let inClass = false;
      while (i < n) {
        if (code[i] === '\\') { i += 2; continue; }
        if (code[i] === '[') inClass = true;
        else if (code[i] === ']') inClass = false;
        else if ((code[i] === '/' && !inClass) || code[i] === '\n') { i++; break; }
        i++;
      }
      while (i < n && /[a-z]/i.test(code[i])) i++;
      prev = '/';
      continue;
    }
    if (ch === '{') { tokens.push({ type: 'p', val: '{', line, depth }); depth++; prev = '{'; i++; continue; }
    if (ch === '}') {
      depth = Math.max(0, depth - 1);
      tokens.push({ type: 'p', val: '}', line, depth });
      prev = '}';
      i++;
      if (tplStack.length > 0 && tplStack[tplStack.length - 1] === depth) {
        tplStack.pop();
        skipTemplate();
        prev = '`';
      }
      continue;
    }
    if (/[A-Za-z_$]/.test(ch)) {
      const start = i;
      while (i < n && /[\w$]/.test(code[i])) i++;
      const val = code.slice(start, i);
      tokens.push({ type: 'id', val, line, depth });
      prev = val;
      continue;
    }
    tokens.push({ type: 'p', val: ch, line, depth });
    prev = ch;
    i++;
  }

  const out = [];
  for (let t = 0; t < tokens.length; t++) {
    const tok = tokens[t];
    if (tok.depth !== 0 || tok.type !== 'id' || (t > 0 && tokens[t - 1].val === '.')) continue;
    const next = tokens[t + 1];
    if (!next) continue;
    if (tok.val === 'import') {
      if (next.val === '(' || next.val === '.') continue;
      if (next.type === 'str') {
        if (next.val.startsWith('./') || next.val.startsWith('../')) out.push({ spec: next.val, line: next.line });
        continue;
      }
    } else if (tok.val !== 'export' || (next.val !== '{' && next.val !== '*')) {
      continue;
    }
    for (let k = t + 1; k < tokens.length; k++) {
      const cur = tokens[k];
      if (cur.depth === 0 && cur.val === ';') break;
      if (cur.depth === 0 && cur.type === 'id' && cur.val === 'from' && tokens[k + 1]?.type === 'str') {
        const spec = tokens[k + 1].val;
        if (spec.startsWith('./') || spec.startsWith('../')) out.push({ spec, line: tokens[k + 1].line });
        t = k + 1;
        break;
      }
      if (cur.depth === 0 && cur.type === 'id' && (cur.val === 'import' || cur.val === 'export' || EXPORT_DECL_KEYWORDS.test(cur.val))) break;
    }
  }
  return out;
}

export function extractRelativeCssImports(rawCss) {
  const cleaned = stripComments(rawCss, false);
  const out = [];
  const linesBefore = (idx) => cleaned.slice(0, idx).split('\n').length;
  CSS_IMPORT_RE.lastIndex = 0;
  let m;
  while ((m = CSS_IMPORT_RE.exec(cleaned)) !== null) {
    const spec = (m[2] || m[3] || m[5] || '').trim();
    if (spec.startsWith('./') || spec.startsWith('../')) {
      out.push({ spec, line: linesBefore(m.index) });
    }
  }
  return out;
}

export function checkHtmlDivBalance(rawHtml, relLabel) {
  const errors = [];
  let html = String(rawHtml || '').replace(/^```[^\r\n]*\r?\n/, '').replace(/\r?\n```\s*$/, '');
  html = html
    .replace(/<!--[\s\S]*?-->/g, keepLineBreaks)
    .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, keepLineBreaks)
    .replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, keepLineBreaks);

  const stack = [];
  const tagRe = /<\/?div(?=\s|>|\/)(?:"[^"]*"|'[^']*'|[^>"'])*>/gi;
  let m;
  let lastIdx = 0;
  let line = 1;
  while ((m = tagRe.exec(html)) !== null) {
    for (let k = lastIdx; k < m.index; k++) {
      if (html[k] === '\n') line++;
    }
    lastIdx = m.index;
    const tag = m[0];
    if (/^<\/div/i.test(tag)) {
      if (stack.length === 0) {
        errors.push(`${relLabel}:${line} 检测到多余的闭合标签 </div>（无匹配的 <div>）`);
      } else {
        stack.pop();
      }
    } else if (!/\/>\s*$/.test(tag)) {
      stack.push(line);
    }
  }
  if (stack.length > 0) {
    errors.push(`${relLabel}:${stack[stack.length - 1]} 存在 ${stack.length} 个未闭合的 <div>`);
  }
  return errors;
}

export function checkBuiltRegexContent(raw, relLabel) {
  const errors = [];
  const scriptBlocks = [...String(raw || '').matchAll(/<script\b[^>]*>([\s\S]*?)<\/script\s*>/gi)];
  for (let i = 0; i < scriptBlocks.length; i++) {
    const js = scriptBlocks[i][1];
    if (!js.trim() || /<%|%>/.test(js)) continue;

    const entityHit = js.match(/&(?:#\d+|#x[0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]+);/);
    if (entityHit) {
      errors.push(`${relLabel} script#${i + 1} 含有字面量 HTML 实体 "${entityHit[0]}"，酒馆代码块反转义会破坏 JS 语法/逻辑，请用 String.fromCharCode(38) 动态拼接`);
    }
    const illegalMacro = [...js.matchAll(/\{\{([\s\S]{1,120}?)\}\}/g)].find((m) => !/^(?:user|char)$/i.test(m[1].trim()));
    if (illegalMacro) {
      errors.push(`${relLabel} script#${i + 1} 含有非预期的连续双花括号 "${illegalMacro[0].slice(0, 40)}"，可能被酒馆宏引擎误替换`);
    }
    const replaceSpecialHit = js.match(/\$[&`'$]/);
    if (replaceSpecialHit) {
      errors.push(`${relLabel} script#${i + 1} 含有正则特殊替换符 "${replaceSpecialHit[0]}"，会被 String.replace 破坏`);
    }
    if (js.includes('【鸣潮封面】') || js.includes('[角色创建与故事开场]')) {
      errors.push(`${relLabel} script#${i + 1} 含有明文开场占位符字面量，会触发其他正则二次匹配截断代码，请改用运行时字符构造`);
    }
    const decoded = js.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
    try {
      new vm.Script(decoded);
    } catch (err) {
      errors.push(`${relLabel} script#${i + 1} 经酒馆 HTML 实体解码后语法崩溃: ${err.message}`);
    }
  }
  return errors;
}

export function runVerify({ workspaceRoot = DEFAULT_WORKSPACE_ROOT, sourceOnly = false, silent = false } = {}) {
  const v2Root = path.join(workspaceRoot, 'src_v2');
  const packagesDir = path.join(v2Root, 'packages');
  const sharedDir = path.join(v2Root, 'shared');
  const distRegexDir = path.join(workspaceRoot, 'dist_card', 'regex');
  const distR2OpeningDir = path.join(workspaceRoot, 'dist_r2', 'v2-beta', 'opening');
  const checkHtmlScript = path.join(workspaceRoot, '.zcode', 'check-html.mjs');

  let errorCount = 0;
  let warnCount = 0;
  let checkedFiles = 0;
  const errors = [];
  const warnings = [];
  const fail = (msg) => {
    errorCount++;
    errors.push(msg);
    if (!silent) console.error(`❌ [FAIL] ${msg}`);
  };
  const warn = (msg) => {
    warnCount++;
    warnings.push(msg);
    if (!silent) console.warn(`⚠️ [WARN] ${msg}`);
  };

  // 1. 包完备性检查
  const allowLargeSet = new Set();
  if (fs.existsSync(packagesDir)) {
    for (const entry of fs.readdirSync(packagesDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const pkgDir = path.join(packagesDir, entry.name);
      if (walkFiles(pkgDir, ['.js', '.mjs', '.css', '.html']).length === 0) continue;
      const metaPath = path.join(pkgDir, 'package.meta.json');
      const specPath = path.join(pkgDir, 'SPEC.md');
      if (!fs.existsSync(metaPath)) {
        fail(`packages/${entry.name} 缺少 package.meta.json`);
      } else {
        try {
          const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
          if (!meta.name || !['script', 'regex'].includes(meta.kind)) {
            fail(`packages/${entry.name}/package.meta.json 必须声明合法的 name 与 kind ("script" | "regex")`);
          }
          for (const rel of meta.allowLargeDataFiles || []) allowLargeSet.add(path.resolve(pkgDir, rel));
        } catch (e) {
          fail(`packages/${entry.name}/package.meta.json JSON 解析失败: ${e.message}`);
        }
      }
      if (!fs.existsSync(specPath)) {
        fail(`packages/${entry.name} 缺少 SPEC.md（重构铁律：未写功能验收清单禁止编写业务代码）`);
      } else if (fs.readFileSync(specPath, 'utf8').trim().length < 100) {
        fail(`packages/${entry.name}/SPEC.md 内容过短，请先完整盘点功能点与验收项`);
      }
    }
  }

  // 2. 源码规范检查（shared + packages）
  const files = [...walkFiles(sharedDir, ['.js', '.mjs', '.css', '.html']), ...walkFiles(packagesDir, ['.js', '.mjs', '.css', '.html'])];
  for (const file of files) {
    checkedFiles++;
    const rel = path.relative(workspaceRoot, file).replace(/\\/g, '/');
    const raw = fs.readFileSync(file, 'utf8');
    const lines = raw.split(/\r?\n/);
    const isHtml = file.endsWith('.html');
    const isJs = file.endsWith('.js') || file.endsWith('.mjs');

    if (!allowLargeSet.has(path.resolve(file))) {
      if (lines.length > MAX_LINES) fail(`${rel} 共 ${lines.length} 行，超过单文件硬红线 (${MAX_LINES} 行)，请按职责拆分模块`);
      else if (lines.length > WARN_LINES) warn(`${rel} 共 ${lines.length} 行，接近上限（建议控制在 150~350 行）`);
    }
    const cleaned = stripComments(raw, isHtml);
    cleaned.split(/\r?\n/).forEach((lineText, idx) => {
      if (INLINE_EVENT_RE.test(lineText)) fail(`${rel}:${idx + 1} 检测到禁止使用的内联事件属性，请改用 DisposableStore / data-action 事件委托`);
    });
    if (isJs) {
      for (const key of findDisallowedGlobalAssignments(cleaned)) {
        fail(`${rel} 检测到未登记的全局属性挂载 "${key}"，若确需跨模块暴露请先在 shared/contracts/registry.js 登记`);
      }
      const syntaxRes = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
      if (syntaxRes.status !== 0) fail(`${rel} JS 语法错误:\n${(syntaxRes.stderr || '').trim()}`);
    }
  }

  // 3. 静态模块导入检查（全量 src_v2/ 下 .js / .mjs / .css）
  for (const file of walkFiles(v2Root, ['.js', '.mjs', '.css'])) {
    const rel = path.relative(workspaceRoot, file).replace(/\\/g, '/');
    const raw = fs.readFileSync(file, 'utf8');
    const refs = file.endsWith('.css') ? extractRelativeCssImports(raw) : extractRelativeJsImports(raw);
    for (const ref of refs) {
      const cleanSpec = ref.spec.split(/[?#]/)[0];
      const resolved = path.resolve(path.dirname(file), cleanSpec);
      if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
        fail(`${rel}:${ref.line} 静态导入目标不存在: "${ref.spec}"`);
      }
    }
  }

  // 4. 构建产物正则 HTML 配平与沙盒脚本安全检查
  if (!sourceOnly) {
    const dirsToScan = [distRegexDir, distR2OpeningDir].filter((d) => fs.existsSync(d));
    const txtFiles = [];
    for (const d of dirsToScan) {
      for (const f of walkFiles(d, ['.txt', '.html'])) {
        if (!f.includes(`${path.sep}presets${path.sep}`)) txtFiles.push(f);
      }
    }
    if (txtFiles.length > 0) {
      const usedExternalCheck = fs.existsSync(checkHtmlScript) && fs.existsSync(distRegexDir);
      if (usedExternalCheck) {
        const res = spawnSync(process.execPath, [checkHtmlScript, distRegexDir], { encoding: 'utf8' });
        if (res.stdout && !silent) process.stdout.write(res.stdout);
        if (res.status !== 0) fail(`dist_card/regex 正则 HTML 结构或内嵌脚本校验未通过:\n${(res.stderr || '').trim()}`);
      }
      for (const file of txtFiles) {
        const rel = path.relative(workspaceRoot, file).replace(/\\/g, '/');
        const raw = fs.readFileSync(file, 'utf8');
        if (!usedExternalCheck || !file.startsWith(distRegexDir + path.sep)) {
          for (const err of checkHtmlDivBalance(raw, rel)) fail(err);
        }
        for (const err of checkBuiltRegexContent(raw, rel)) fail(err);
      }
    }
  }

  return { errorCount, warnCount, checkedFiles, errors, warnings };
}

const isMain = (() => {
  if (!process.argv[1]) return false;
  try {
    const argPath = fs.realpathSync.native(path.resolve(process.argv[1]));
    const selfPath = fs.realpathSync.native(fileURLToPath(import.meta.url));
    return process.platform === 'win32' ? argPath.toLowerCase() === selfPath.toLowerCase() : argPath === selfPath;
  } catch {
    return path.resolve(process.argv[1]).toLowerCase() === path.resolve(fileURLToPath(import.meta.url)).toLowerCase();
  }
})();

if (isMain) {
  console.log('🔎 [WuWa V2 Verify] 开始执行代码规范与防呆质检...');
  const sourceOnly = process.argv.includes('--source-only');
  const wsIdx = process.argv.indexOf('--workspace');
  const workspaceRoot = wsIdx !== -1 && process.argv[wsIdx + 1] ? path.resolve(process.argv[wsIdx + 1]) : DEFAULT_WORKSPACE_ROOT;
  const res = runVerify({ workspaceRoot, sourceOnly, silent: false });
  if (res.errorCount > 0) {
    console.error(`\n💥 质检未通过：扫描 ${res.checkedFiles} 个源码文件，发现 ${res.errorCount} 个错误、${res.warnCount} 个警告。`);
    process.exit(1);
  }
  console.log(`✅ 质检全绿通过：共扫描 ${res.checkedFiles} 个源码文件（0 errors, ${res.warnCount} warnings）。`);
}
