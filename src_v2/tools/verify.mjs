#!/usr/bin/env node
/**
 * src_v2/tools/verify.mjs — V2 模块化代码规范与防呆自动化质检器
 *
 * 强制卡点：
 *   1. 包完备性检查：packages/<pkg> 一旦含源码，必须具备 package.meta.json 与非空 SPEC.md
 *   2. 文件粒度检查：>400 行告警，>500 行报错阻断（仅 allowLargeDataFiles 声明的数据文件豁免）
 *   3. 零内联事件检查：拦截 HTML/JS 中的 onclick= / onchange= / onload= 等内联事件属性
 *   4. 零隐式全局污染：拦截未在 shared/contracts/registry.js 登记的 window/parent/globalThis 挂载
 *   5. JS 语法与产物 HTML div 配平检查（联动 .zcode/check-html.mjs）
 */

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ALLOWED_GLOBAL_KEY_SET } from '../shared/contracts/registry.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const V2_ROOT = path.resolve(__dirname, '..');
const WORKSPACE_ROOT = path.resolve(V2_ROOT, '..');
const PACKAGES_DIR = path.join(V2_ROOT, 'packages');
const SHARED_DIR = path.join(V2_ROOT, 'shared');
const DIST_REGEX_DIR = path.join(WORKSPACE_ROOT, 'dist_card', 'regex');
const DIST_R2_OPENING_DIR = path.join(WORKSPACE_ROOT, 'dist_r2', 'v2-beta', 'opening');
const CHECK_HTML_SCRIPT = path.join(WORKSPACE_ROOT, '.zcode', 'check-html.mjs');

const WARN_LINES = 400;
const MAX_LINES = 500;

const INLINE_EVENT_RE = /\bon(?:click|dblclick|change|input|submit|focus|blur|keydown|keyup|keypress|mousedown|mouseup|mouseenter|mouseleave|mouseover|mouseout|touchstart|touchend|touchmove|load|error)\s*=/i;
const GLOBAL_ASSIGN_RE = /\b(?:window(?:\.parent|\.top)?|globalThis)\s*(?:\.\s*([A-Za-z_$][\w$]*)|\[\s*['"`]([^'"`]+)['"`]\s*\])\s*=(?!=)/g;

let errorCount = 0;
let warnCount = 0;
let checkedFiles = 0;

function fail(msg) {
  errorCount++;
  console.error(`❌ [FAIL] ${msg}`);
}

function warn(msg) {
  warnCount++;
  console.warn(`⚠️ [WARN] ${msg}`);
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

function stripComments(code, isHtml) {
  if (isHtml) {
    return code.replace(/<!--[\s\S]*?-->/g, '');
  }
  return code
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
}

function checkPackageFolders() {
  const allowLargeSet = new Set();
  if (!fs.existsSync(PACKAGES_DIR)) return allowLargeSet;

  for (const entry of fs.readdirSync(PACKAGES_DIR, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const pkgDir = path.join(PACKAGES_DIR, entry.name);
    const codeFiles = walkFiles(pkgDir, ['.js', '.mjs', '.css', '.html']);
    if (codeFiles.length === 0) continue;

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
        for (const rel of meta.allowLargeDataFiles || []) {
          allowLargeSet.add(path.resolve(pkgDir, rel));
        }
      } catch (e) {
        fail(`packages/${entry.name}/package.meta.json JSON 解析失败: ${e.message}`);
      }
    }

    if (!fs.existsSync(specPath)) {
      fail(`packages/${entry.name} 缺少 SPEC.md（重构铁律：未写功能验收清单禁止编写业务代码）`);
    } else {
      const specContent = fs.readFileSync(specPath, 'utf8').trim();
      if (specContent.length < 100) {
        fail(`packages/${entry.name}/SPEC.md 内容过短，请先完整盘点功能点与验收项`);
      }
    }
  }
  return allowLargeSet;
}

function checkSourceFiles(allowLargeSet) {
  const files = [
    ...walkFiles(SHARED_DIR, ['.js', '.mjs', '.css', '.html']),
    ...walkFiles(PACKAGES_DIR, ['.js', '.mjs', '.css', '.html']),
  ];

  for (const file of files) {
    checkedFiles++;
    const rel = path.relative(WORKSPACE_ROOT, file).replace(/\\/g, '/');
    const raw = fs.readFileSync(file, 'utf8');
    const lines = raw.split(/\r?\n/);
    const isHtml = file.endsWith('.html');
    const isJs = file.endsWith('.js') || file.endsWith('.mjs');

    // 1. 行数红线检查
    if (!allowLargeSet.has(path.resolve(file))) {
      if (lines.length > MAX_LINES) {
        fail(`${rel} 共 ${lines.length} 行，超过单文件硬红线 (${MAX_LINES} 行)，请按职责拆分模块`);
      } else if (lines.length > WARN_LINES) {
        warn(`${rel} 共 ${lines.length} 行，接近上限（建议控制在 150~350 行）`);
      }
    }

    // 2. 零内联事件检查
    const cleaned = stripComments(raw, isHtml);
    const cleanedLines = cleaned.split(/\r?\n/);
    cleanedLines.forEach((line, idx) => {
      if (INLINE_EVENT_RE.test(line)) {
        fail(`${rel}:${idx + 1} 检测到禁止使用的内联事件属性，请改用 DisposableStore / data-action 事件委托`);
      }
    });

    // 3. 全局变量挂载白名单检查 + Node 语法检查
    if (isJs) {
      let m;
      GLOBAL_ASSIGN_RE.lastIndex = 0;
      while ((m = GLOBAL_ASSIGN_RE.exec(cleaned)) !== null) {
        const key = m[1] || m[2];
        if (key && !ALLOWED_GLOBAL_KEY_SET.has(key)) {
          fail(`${rel} 检测到未登记的全局属性挂载 "${key}"，若确需跨模块暴露请先在 shared/contracts/registry.js 登记`);
        }
      }

      const syntaxRes = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
      if (syntaxRes.status !== 0) {
        fail(`${rel} JS 语法错误:\n${(syntaxRes.stderr || '').trim()}`);
      }
    }
  }
}

function checkBuiltRegexHtml() {
  const dirsToScan = [DIST_REGEX_DIR, DIST_R2_OPENING_DIR].filter((d) => fs.existsSync(d));
  if (dirsToScan.length === 0) return;

  const txtFiles = [];
  for (const d of dirsToScan) {
    for (const f of walkFiles(d, ['.txt', '.html'])) {
      if (f.includes(`${path.sep}presets${path.sep}`)) continue;
      txtFiles.push(f);
    }
  }
  if (txtFiles.length === 0 || !fs.existsSync(CHECK_HTML_SCRIPT)) return;

  const res = spawnSync(process.execPath, [CHECK_HTML_SCRIPT, DIST_REGEX_DIR], { encoding: 'utf8' });
  if (res.stdout) process.stdout.write(res.stdout);
  if (res.status !== 0) {
    fail(`dist_card/regex 正则 HTML 结构或内嵌脚本校验未通过:\n${(res.stderr || '').trim()}`);
  }

  // 额外模拟酒馆正则管道的 3 道特殊变换：
  //   1. HTML 实体反转义（&quot; -> " 等，酒馆助手提取代码块注入 iframe 时触发）
  //   2. SillyTavern {{...}} 宏误匹配
  //   3. String.replace 特殊替换符 ($&, $`, $', $$)
  for (const file of txtFiles) {
    const rel = path.relative(WORKSPACE_ROOT, file).replace(/\\/g, '/');
    const raw = fs.readFileSync(file, 'utf8');
    const scriptBlocks = [...raw.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script\s*>/gi)];
    for (let i = 0; i < scriptBlocks.length; i++) {
      const js = scriptBlocks[i][1];
      if (!js.trim() || /<%|%>/.test(js)) continue;

      const entityHit = js.match(/&(?:#\d+|#x[0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]+);/);
      if (entityHit) {
        fail(`${rel} script#${i + 1} 含有字面量 HTML 实体 "${entityHit[0]}"，酒馆代码块反转义会破坏 JS 语法/逻辑，请用 String.fromCharCode(38) 动态拼接`);
      }

      const macroMatches = [...js.matchAll(/\{\{([\s\S]{1,120}?)\}\}/g)];
      const illegalMacro = macroMatches.find(
        (m) => !/^(?:user|char)$/i.test(m[1].trim())
      );
      if (illegalMacro) {
        fail(`${rel} script#${i + 1} 含有非预期的连续双花括号 "${illegalMacro[0].slice(0, 40)}"，可能被酒馆宏引擎误替换`);
      }

      const replaceSpecialHit = js.match(/\$[&`'$]/);
      if (replaceSpecialHit) {
        fail(`${rel} script#${i + 1} 含有正则特殊替换符 "${replaceSpecialHit[0]}"，会被 String.replace 破坏`);
      }

      if (js.includes('【鸣潮封面】') || js.includes('[角色创建与故事开场]')) {
        fail(`${rel} script#${i + 1} 含有明文开场占位符字面量，会触发其他正则二次匹配截断代码，请改用运行时字符构造`);
      }

      const decoded = js
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&');
      try {
        new vm.Script(decoded);
      } catch (err) {
        fail(`${rel} script#${i + 1} 经酒馆 HTML 实体解码后语法崩溃: ${err.message}`);
      }
    }
  }
}

console.log('🔎 [WuWa V2 Verify] 开始执行代码规范与防呆质检...');
const sourceOnly = process.argv.includes('--source-only');
const allowLargeSet = checkPackageFolders();
checkSourceFiles(allowLargeSet);
if (!sourceOnly) {
  checkBuiltRegexHtml();
}

if (errorCount > 0) {
  console.error(`\n💥 质检未通过：扫描 ${checkedFiles} 个源码文件，发现 ${errorCount} 个错误、${warnCount} 个警告。`);
  process.exit(1);
} else {
  console.log(`✅ 质检全绿通过：共扫描 ${checkedFiles} 个源码文件（0 errors, ${warnCount} warnings）。`);
}
