import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import {
  checkBuiltRegexContent,
  checkHtmlDivBalance,
  extractRelativeCssImports,
  extractRelativeJsImports,
  findDisallowedGlobalAssignments,
  runVerify,
  stripComments,
} from '../tools/verify.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..');

function withTempWorkspace(fn) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wuwa-verify-test-'));
  try {
    fs.mkdirSync(path.join(tmpDir, 'src_v2', 'shared'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, 'src_v2', 'packages', 'demo', 'core'), { recursive: true });
    fs.writeFileSync(
      path.join(tmpDir, 'src_v2', 'packages', 'demo', 'package.meta.json'),
      JSON.stringify({ name: 'demo', kind: 'script' }),
      'utf8'
    );
    fs.writeFileSync(
      path.join(tmpDir, 'src_v2', 'packages', 'demo', 'SPEC.md'),
      '# Demo Spec\n\n'.padEnd(130, 'a'),
      'utf8'
    );
    return fn(tmpDir);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

test('stripComments 保留多行块注释中的换行符避免行号漂移', () => {
  const js = [
    'const a = 1;',
    '/* comment line 2',
    ' * comment line 3',
    ' * onclick="evil()"',
    ' */',
    'const html = "<div onclick=\\"boom()\\"></div>";',
  ].join('\n');
  const cleanedJs = stripComments(js, false);
  assert.equal(cleanedJs.split('\n').length, js.split('\n').length);
  assert.equal(cleanedJs.split('\n')[3].includes('onclick='), false);
  assert.equal(cleanedJs.split('\n')[5].includes('onclick='), true);

  const html = ['<div>', '<!--', '  hidden line 3', '-->', '<span onclick="x()"></span>'].join('\n');
  const cleanedHtml = stripComments(html, true);
  assert.equal(cleanedHtml.split('\n').length, html.split('\n').length);
  assert.equal(cleanedHtml.split('\n')[4].includes('onclick='), true);
});

test('静态模块导入检查拦截缺失 JS/MJS/CSS 相对导入并忽略注释/字符串与外链', () => {
  const jsSample = `
    // import './commented.js';
    const text = "import foo from './in-string.js'";
    const tpl = \`export { a } from './in-template.js'\`;
    import './side-effect.js';
    import {
      alpha,
      beta,
    } from '../shared/util.js';
    export * from './reexport.mjs';
    import fs from 'node:fs';
    const dyn = () => import('./dynamic-ignored.js');
  `;
  const jsRefs = extractRelativeJsImports(jsSample).map((r) => r.spec);
  assert.deepEqual(jsRefs, ['./side-effect.js', '../shared/util.js', './reexport.mjs']);

  const cssSample = `
    /* @import './ignored.css'; */
    @import url("https://fonts.example.com/a.css");
    @import "./tokens.css";
    @import url('../shared/base.css');
  `;
  const cssRefs = extractRelativeCssImports(cssSample).map((r) => r.spec);
  assert.deepEqual(cssRefs, ['./tokens.css', '../shared/base.css']);

  withTempWorkspace((tmpDir) => {
    const pkgDir = path.join(tmpDir, 'src_v2', 'packages', 'demo');
    fs.writeFileSync(path.join(pkgDir, 'index.js'), "import './missing.js';\n", 'utf8');
    fs.writeFileSync(path.join(pkgDir, 'style.css'), "@import './missing.css';\n", 'utf8');

    const res = runVerify({ workspaceRoot: tmpDir, sourceOnly: true, silent: true });
    assert.ok(res.errorCount >= 2);
    assert.ok(res.errors.some((e) => e.includes('./missing.js')));
    assert.ok(res.errors.some((e) => e.includes('./missing.css')));
  });
});

test('checkBuiltRegexHtml 在缺失 .zcode/check-html.mjs 时不跳过：执行内置 div 配平与脚本沙盒校验', () => {
  assert.equal(checkHtmlDivBalance('<div><script>const x = "<div>";</script><!-- <div> --></div>', 'ok.txt').length, 0);
  assert.ok(checkHtmlDivBalance('<div><div></div>', 'unclosed.txt').length > 0);
  assert.ok(checkHtmlDivBalance('<div></div></div>', 'extra.txt').length > 0);

  const badScripts = [
    '<script>const s = "&quot;hello&quot;";</script>',
    '<script>const m = "{{bad_macro}}";</script>',
    '<script>const r = "a".replace(/a/, "$&");</script>',
    '<script>const p = "【鸣潮封面】";</script>',
    '<script>const broken = (;</script>',
  ];
  for (const html of badScripts) {
    assert.ok(checkBuiltRegexContent(html, 'bad.txt').length > 0, `预期拦截: ${html}`);
  }

  const goodHtml = '<script>const user = "{{user}}"; const char = "{{char}}";</script>';
  assert.equal(checkBuiltRegexContent(goodHtml, 'good.txt').length, 0);

  withTempWorkspace((tmpDir) => {
    fs.writeFileSync(path.join(tmpDir, 'src_v2', 'packages', 'demo', 'index.js'), 'export const x = 1;\n', 'utf8');
    const regexDir = path.join(tmpDir, 'dist_card', 'regex');
    fs.mkdirSync(regexDir, { recursive: true });
    fs.writeFileSync(
      path.join(regexDir, 'broken.txt'),
      '```html\n<div><span>unclosed</span>\n<script>const x = "$&";</script>\n```',
      'utf8'
    );

    const res = runVerify({ workspaceRoot: tmpDir, sourceOnly: false, silent: true });
    assert.ok(res.errors.some((e) => e.includes('未闭合的 <div>')));
    assert.ok(res.errors.some((e) => e.includes('$&')));

    const cli = spawnSync(process.execPath, [path.join(REPO_ROOT, 'src_v2', 'tools', 'verify.mjs'), '--workspace', tmpDir], {
      encoding: 'utf8',
    });
    assert.equal(cli.status, 1);
  });
});

test('GLOBAL_ASSIGN_RE 捕获字面量键/别名全局挂载且对仓库现有代码零误报', () => {
  const disallowed = findDisallowedGlobalAssignments(`
    window['__unregisteredA'] = 1;
    window.parent["__unregisteredB"] = 2;
    globalThis['__unregisteredC'] = 3;
    hostWin.__unregisteredD = 4;
    getHostWindow()['__unregisteredE'] = 5;
    Object.defineProperty(window, '__unregisteredF', { value: 6 });
  `);
  assert.deepEqual(disallowed, [
    '__unregisteredA',
    '__unregisteredB',
    '__unregisteredC',
    '__unregisteredD',
    '__unregisteredE',
    '__unregisteredF',
  ]);

  const allowed = findDisallowedGlobalAssignments(`
    window['__WUWA_V2_SYNC_HUB__'] = {};
    hostWin.SWITCHER_CONFIG = {};
    window[ALLOWED_GLOBAL_KEYS.WUWA_SHARED] = {};
  `);
  assert.deepEqual(allowed, []);

  // 遍历真实仓库 src_v2/shared 与 src_v2/packages 验证无合法代码误报
  const scanRoots = [path.join(REPO_ROOT, 'src_v2', 'shared'), path.join(REPO_ROOT, 'src_v2', 'packages')];
  const falsePositives = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.js') || entry.name.endsWith('.mjs')) {
        const cleaned = stripComments(fs.readFileSync(full, 'utf8'), false);
        const hits = findDisallowedGlobalAssignments(cleaned);
        if (hits.length > 0) falsePositives.push({ full, hits });
      }
    }
  };
  for (const r of scanRoots) walk(r);
  assert.deepEqual(falsePositives, []);
});
