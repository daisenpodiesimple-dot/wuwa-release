import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { extractWorkspaceData } from '../tools/index-extractors.mjs';
import { TERMINAL_DOMAINS, classifyTerminalFile } from '../tools/index-terminal-domains.mjs';
import { findKeywordMatches, verifyIndexFreshness } from '../tools/gen-index.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const GEN_INDEX_BIN = path.join(REPO_ROOT, 'src_v2', 'tools', 'gen-index.mjs');

function withTempWorkspace(fn) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wuwa-idx-test-'));
  try {
    fs.mkdirSync(path.join(tmpDir, 'src_v2', 'shared', 'contracts'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, 'src_v2', 'packages', 'demo', 'core'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, 'src_v2', 'packages', 'demo', 'ui'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, 'src_v2', 'packages', 'terminal', 'core'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, 'src_v2', 'tests'), { recursive: true });

    fs.writeFileSync(path.join(tmpDir, 'src_v2', 'MODULE_INDEX.md'), '# MODULE_INDEX\n', 'utf8');
    fs.writeFileSync(
      path.join(tmpDir, 'src_v2', 'shared', 'contracts', 'registry.js'),
      'export const ALLOWED_GLOBAL_KEYS = { DEMO: "__DEMO__" };\nexport const ALLOWED_GLOBAL_KEY_SET = new Set(["__DEMO__"]);\n',
      'utf8'
    );
    fs.writeFileSync(
      path.join(tmpDir, 'src_v2', 'packages', 'demo', 'package.meta.json'),
      JSON.stringify({ name: 'demo', kind: 'script', description: '示例包' }),
      'utf8'
    );
    fs.writeFileSync(
      path.join(tmpDir, 'src_v2', 'packages', 'demo', 'SPEC.md'),
      '# Demo\n\n'.padEnd(140, 'x'),
      'utf8'
    );
    fs.writeFileSync(
      path.join(tmpDir, 'src_v2', 'packages', 'demo', 'core', 'logic.js'),
      [
        '/**',
        ' * @description 示例核心逻辑模块',
        ' */',
        "import { ALLOWED_GLOBAL_KEYS } from '../../../shared/contracts/registry.js';",
        'export const DEMO_KEY = ALLOWED_GLOBAL_KEYS.DEMO;',
        'export function runDemoAction() { return "<button data-action=\\"demo-go\\"></button>"; }',
        '',
      ].join('\n'),
      'utf8'
    );
    fs.writeFileSync(
      path.join(tmpDir, 'src_v2', 'packages', 'demo', 'ui', 'view.html'),
      '<div id="demo-root">\n  <button data-action="save-demo">Save</button>\n</div>\n',
      'utf8'
    );
    fs.writeFileSync(
      path.join(tmpDir, 'src_v2', 'packages', 'demo', 'ui', 'style.css'),
      '/* === 顶部栏 === */\n.demo-btn { color: red; }\n@keyframes demoFade { from { opacity: 0; } to { opacity: 1; } }\n',
      'utf8'
    );
    fs.writeFileSync(
      path.join(tmpDir, 'src_v2', 'packages', 'terminal', 'package.meta.json'),
      JSON.stringify({ name: 'feixun', kind: 'script', description: '终端' }),
      'utf8'
    );
    fs.writeFileSync(
      path.join(tmpDir, 'src_v2', 'packages', 'terminal', 'SPEC.md'),
      '# Terminal\n\n'.padEnd(140, 't'),
      'utf8'
    );
    fs.writeFileSync(
      path.join(tmpDir, 'src_v2', 'packages', 'terminal', 'index.js'),
      'import { registerTerminalUiHooks } from "./core/state.js";\nregisterTerminalUiHooks({ pingTest: () => 1 });\n',
      'utf8'
    );
    fs.writeFileSync(
      path.join(tmpDir, 'src_v2', 'packages', 'terminal', 'core', 'state.js'),
      'export const uiHooks = { pingTest: () => {} };\nexport function registerTerminalUiHooks(p) { Object.assign(uiHooks, p); }\nexport function callPing() { return uiHooks.pingTest(); }\n',
      'utf8'
    );
    return fn(tmpDir);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

test('真实仓库提取 100% 覆盖 9 个业务包与 terminal 10 子域（0 未分类）', () => {
  const t0 = performance.now();
  const data = extractWorkspaceData(REPO_ROOT);
  const ms = performance.now() - t0;

  assert.ok(ms < 2500, `提取耗时应控制在合理范围，实际 ${ms.toFixed(1)} ms`);
  assert.equal(data.packages.length, 9);

  const terminalPkg = data.packages.find((p) => p.name === 'terminal');
  assert.ok(terminalPkg && terminalPkg.entries.length > 200);
  const unclassified = terminalPkg.entries.filter((e) => e.domain === 'unclassified');
  assert.deepEqual(unclassified, []);

  for (const dom of TERMINAL_DOMAINS) {
    assert.ok(fs.existsSync(path.join(REPO_ROOT, 'src_v2/packages/terminal/index', `${dom.id}.md`)), `缺少 ${dom.id}.md`);
  }
  for (const p of data.packages) {
    assert.ok(fs.existsSync(path.join(REPO_ROOT, 'src_v2/packages', p.name, 'INDEX.md')), `缺少 ${p.name}/INDEX.md`);
  }
  assert.equal(classifyTerminalFile('unknown-module.js'), 'unclassified');
});

test('gen-index 幂等保留 Zone A、兼容 CRLF/LF、检出漂移与死链', () => {
  withTempWorkspace((tmpDir) => {
    const demoIndex = path.join(tmpDir, 'src_v2', 'packages', 'demo', 'INDEX.md');
    const customZoneA = [
      '# demo — 自定义头部',
      '',
      '详见 [logic.js](./core/logic.js) 与 `ui/view.html`。',
      '',
      '<!-- AUTO-GEN:START -->',
      'old stale content',
      '<!-- AUTO-GEN:END -->',
      '',
      '<!-- 尾部人工备注 -->',
    ].join('\r\n');
    fs.writeFileSync(demoIndex, customZoneA, 'utf8');

    const run1 = spawnSync(process.execPath, [GEN_INDEX_BIN, '--workspace', tmpDir], { encoding: 'utf8' });
    assert.equal(run1.status, 0, run1.stderr);

    const afterRaw = fs.readFileSync(demoIndex, 'utf8');
    assert.ok(afterRaw.includes('\r\n'), '应保留既有 CRLF 换行风格');
    assert.ok(afterRaw.includes('# demo — 自定义头部'));
    assert.ok(afterRaw.includes('<!-- 尾部人工备注 -->'));
    assert.ok(!afterRaw.includes('old stale content'));
    assert.ok(afterRaw.includes('runDemoAction:6'));

    const chkPass = spawnSync(process.execPath, [GEN_INDEX_BIN, '--check', '--workspace', tmpDir], { encoding: 'utf8' });
    assert.equal(chkPass.status, 0, chkPass.stderr);

    // 1) 行号漂移触发 --check 失败
    const logicPath = path.join(tmpDir, 'src_v2', 'packages', 'demo', 'core', 'logic.js');
    fs.writeFileSync(logicPath, '\n\n' + fs.readFileSync(logicPath, 'utf8'), 'utf8');
    const chkStale = spawnSync(process.execPath, [GEN_INDEX_BIN, '--check', '--workspace', tmpDir], { encoding: 'utf8' });
    assert.equal(chkStale.status, 1);
    assert.ok(chkStale.stderr.includes('索引已过期，请运行 npm run v2:index 自动刷新'));

    // 刷新后恢复
    spawnSync(process.execPath, [GEN_INDEX_BIN, '--workspace', tmpDir], { encoding: 'utf8' });

    // 2) Zone A 死链检出
    fs.writeFileSync(demoIndex, fs.readFileSync(demoIndex, 'utf8').replace('./core/logic.js', './core/missing.js'), 'utf8');
    const freshAfterDeadLink = verifyIndexFreshness({ workspaceRoot: tmpDir });
    assert.equal(freshAfterDeadLink.ok, false);
    assert.ok(freshAfterDeadLink.deadLinks.some((d) => d.link === './core/missing.js'));

    // 3) terminal 未分类文件拦截
    fs.writeFileSync(path.join(tmpDir, 'src_v2', 'packages', 'terminal', 'mystery.js'), 'export const x = 1;\n', 'utf8');
    const freshUnclassified = verifyIndexFreshness({ workspaceRoot: tmpDir });
    assert.equal(freshUnclassified.ok, false);
    assert.deepEqual(freshUnclassified.unclassifiedTerminalFiles, ['mystery.js']);
  });
});

test('--find 内存反查命中导出符号、data-action、#id、@keyframes 与 uiHooks', () => {
  withTempWorkspace((tmpDir) => {
    const symHits = findKeywordMatches(tmpDir, 'runDemoAction');
    assert.ok(symHits.some((h) => h.kind === 'export' && h.loc === 'packages/demo/core/logic.js:6'));

    const actHits = findKeywordMatches(tmpDir, 'save-demo');
    assert.ok(actHits.some((h) => h.kind === 'action' && h.loc === 'packages/demo/ui/view.html:2'));

    const idHits = findKeywordMatches(tmpDir, '#demo-root');
    assert.ok(idHits.some((h) => h.kind === 'html-id' && h.loc === 'packages/demo/ui/view.html:1-3'));

    const kfHits = findKeywordMatches(tmpDir, 'demoFade');
    assert.ok(kfHits.some((h) => h.kind === 'keyframes' && h.loc === 'packages/demo/ui/style.css:3'));

    const hookHits = findKeywordMatches(tmpDir, 'pingTest');
    assert.ok(hookHits.some((h) => h.kind === 'uiHook:reg' && h.loc === 'packages/terminal/index.js:2'));
    assert.ok(hookHits.some((h) => h.kind === 'uiHook:call' && h.loc === 'packages/terminal/core/state.js:3'));
  });
});

test('P1-1 回归：含空行与单行注释的 JS 导出与函数行号不偏移', () => {
  const hits = findKeywordMatches(REPO_ROOT, 'openCGGallery');
  const expHit = hits.find((h) => h.kind === 'export' && h.loc.startsWith('packages/terminal/ui/cg-tab-ui.js:'));
  const fnHit = hits.find((h) => h.kind === 'func' && h.loc.startsWith('packages/terminal/ui/cg-tab-ui.js:'));
  assert.ok(expHit && fnHit);
  assert.equal(expHit.loc, fnHit.loc, 'openCGGallery 导出行号应与函数声明行号一致');
  const cgLines = fs.readFileSync(path.join(REPO_ROOT, 'src_v2/packages/terminal/ui/cg-tab-ui.js'), 'utf8').split(/\r?\n/);
  const actualCgLine = cgLines.findIndex((l) => l.startsWith('export function openCGGallery')) + 1;
  assert.ok(actualCgLine > 0);
  assert.equal(expHit.loc, `packages/terminal/ui/cg-tab-ui.js:${actualCgLine}`);

  const data = extractWorkspaceData(REPO_ROOT);
  const plotPkg = data.packages.find((p) => p.name === 'plot-logic');
  const plotIdx = plotPkg?.entries.find((e) => e.rel === 'index.js');
  assert.equal(plotIdx?.topFunctions.find((f) => f.name === 'bootPlotLogicRuntime')?.line, 53);

  const sbPkg = data.packages.find((p) => p.name === 'status-bar');
  const portraits = sbPkg?.entries.find((e) => e.rel === 'data/portraits.js');
  assert.equal(portraits?.exports.find((x) => x.name === 'PORTRAIT_MAP')?.line, 6);

  withTempWorkspace((tmpDir) => {
    const logicPath = path.join(tmpDir, 'src_v2', 'packages', 'demo', 'core', 'comment-lines.js');
    fs.writeFileSync(
      logicPath,
      ['// header', '', '  // indented comment', '', 'export const AFTER_BLANK = 1;', ''].join('\r\n'),
      'utf8'
    );
    const localHits = findKeywordMatches(tmpDir, 'AFTER_BLANK');
    assert.ok(localHits.some((h) => h.kind === 'export' && h.loc === 'packages/demo/core/comment-lines.js:5'));
  });
});

test('P1-2 回归：聚合单测锚点渲染含非空标题且无空前缀行号', () => {
  for (const pkgName of ['status-bar', 'plot-logic', 'terminal']) {
    const md = fs.readFileSync(path.join(REPO_ROOT, 'src_v2', 'packages', pkgName, 'INDEX.md'), 'utf8');
    const testSec = md.slice(md.indexOf('### 关联单测'));
    assert.ok(!/`:\d+`/.test(testSec), `${pkgName}/INDEX.md 不应出现无标题的空锚点`);
  }
  const sbMd = fs.readFileSync(path.join(REPO_ROOT, 'src_v2', 'packages', 'status-bar', 'INDEX.md'), 'utf8');
  assert.ok(/聚合测试段：`[^:`\r\n]+:\d+`/.test(sbMd), 'status-bar/INDEX.md 聚合测试段应包含可读标题');
});

test('P1-1 收尾回归：--find fx-phone-prefs-changed 与 FX_EVENT_PHONE_PREFS_CHANGED 命中多处跨包文件', () => {
  const expectedFiles = [
    'shared/contracts/feixun-assets.js:',
    'packages/regex-feixun-phone/index.js:',
    'packages/regex-feixun-phone/core/prefs-store.js:',
    'packages/terminal/core/group-assets-bridge.js:',
  ];
  for (const kw of ['fx-phone-prefs-changed', 'FX_EVENT_PHONE_PREFS_CHANGED']) {
    const hits = findKeywordMatches(REPO_ROOT, kw);
    for (const prefix of expectedFiles) {
      assert.ok(
        hits.some((h) => h.kind === 'event' && h.loc.startsWith(prefix)),
        `--find ${kw} 应命中 ${prefix}`
      );
    }
  }
  const cssClassHits = findKeywordMatches(REPO_ROOT, 'fx-main-panel');
  assert.equal(
    cssClassHits.filter((h) => h.kind === 'event').length,
    0,
    'UI CSS 类名 fx-main-panel 不应被误抽为跨包事件'
  );
});
