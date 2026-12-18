import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const UI_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../packages/terminal/ui');
const readUi = (rel) => fs.readFileSync(path.join(UI_DIR, rel), 'utf8');

const OWNED_UI_FILES = [
  'styles/cg-gallery.css',
  'styles/radio-discovery.css',
  'styles/radio-library.css',
  'styles/radio-tokens.css',
  'styles/radio-now-playing.css',
  'templates/radio-view.html',
  'radio-now-playing-ui.js',
  'styles/moments.css',
  'styles/region-immersive.css',
  'styles/forum.css',
  'styles/forum-detail.css',
  'styles/bounty.css',
  'styles/oracle.css',
  'styles/me-tab.css',
  'styles/settings-tabs-extra.css',
];

test('PC 应用响应式改动遵守 <=420 行预算与零内联事件规范', () => {
  for (const rel of OWNED_UI_FILES) {
    const src = readUi(rel);
    const lines = src.split(/\r?\n/).length;
    assert.ok(lines <= 420, `${rel} 行数 ${lines} 超出 420L 预算`);
    assert.doesNotMatch(src, /\bon(?:click|change|input|keydown|mousedown)\s*=/i, `${rel} 禁止内联事件`);
  }
});

test('CG 图鉴：容器查询自适应多列网格、悬停反馈、PC 无跳动动效与灯箱尺寸约束', () => {
  const css = readUi('styles/cg-gallery.css');
  assert.match(css, /#fx-view-cg\s*\{[^}]*container-type:\s*inline-size;[^}]*container-name:\s*cg-view;/);
  assert.match(css, /@container\s+cg-view\s*\(min-width:\s*560px\)\s*\{[\s\S]*?repeat\(auto-fill,\s*minmax\(152px,\s*1fr\)\)/);
  assert.match(css, /@container\s+cg-view\s*\(min-width:\s*760px\)\s*\{[\s\S]*?repeat\(auto-fill,\s*minmax\(168px,\s*1fr\)\)/);
  assert.match(css, /\.cg-item\.unlocked:hover\s*\{[^}]*translateY\(-2px\)/);
  assert.match(css, /#cg-viewer\s+img\s*\{[^}]*max-width:\s*min\(92vw,\s*1280px\);[^}]*max-height:\s*min\(82dvh,\s*920px\);/);
  assert.match(css, /#fx-main-panel\.fx-desktop\s+\.cg-grid\.cg-grid-anim\s+\.cg-item\s*\{[^}]*fxCgFadeOnly/);
});

test('先约电台：容器查询自适应歌单/专辑网格、横排详情 Hero、宽屏双栏歌词、顶部横条与统一 PC 动效', () => {
  const discCss = readUi('styles/radio-discovery.css');
  const libCss = readUi('styles/radio-library.css');
  const tokCss = readUi('styles/radio-tokens.css');
  const npCss = readUi('styles/radio-now-playing.css');
  const radioHtml = readUi('templates/radio-view.html');
  const npJs = readUi('radio-now-playing-ui.js');

  assert.match(libCss, /\.am-views\s*\{[\s\S]*?container-type:\s*inline-size;\s*container-name:\s*radio-views;/);
  assert.match(discCss, /@container\s+radio-views\s*\(min-width:\s*540px\)\s*\{[\s\S]*?\.featured-playlist-grid\s*\{[^}]*repeat\(auto-fill,\s*minmax\(148px,\s*1fr\)\)/);
  assert.match(libCss, /@container\s+radio-views\s*\(min-width:\s*540px\)\s*\{[\s\S]*?\.album-grid\s*\{[^}]*repeat\(auto-fill,\s*minmax\(148px,\s*1fr\)\)/);
  assert.match(libCss, /@container\s+radio-views\s*\(min-width:\s*560px\)\s*\{[\s\S]*?\.detail-hero:has\(\.detail-cover\)\s*\{[\s\S]*?display:\s*grid;[\s\S]*?grid-template-columns:\s*184px\s+minmax\(0,\s*1fr\);/);

  // 宽屏横排双栏 Now Playing（>= 680px）同时保留窄屏 32.6px 竖排校准
  assert.match(npCss, /\.lyric-line-inner\s*\{[\s\S]*?font-size:\s*clamp\(30px,\s*8\.3cqw,\s*35px\);/);
  assert.match(npCss, /@container\s+np-sheet\s*\(min-width:\s*680px\)\s*\{[\s\S]*?grid-template-columns:\s*minmax\(320px,\s*clamp\(320px,\s*42cqw,\s*380px\)\)\s*minmax\(0,\s*1fr\);[\s\S]*?grid-column:\s*2;\s*grid-row:\s*1\s*\/\s*-1;/);

  assert.doesNotMatch(radioHtml, /npCloseBtn|np-close-btn/);
  assert.match(npCss, /\.np-grabber-zone/);
  assert.match(npJs, /els\.npGrabberZone/);

  // 统一 PC 电台入场/退场动效，消除顶部坠落与侧滑方向冲突
  assert.match(tokCss, /@keyframes\s+fxRadioPcFadeIn/);
  assert.match(tokCss, /#fx-main-panel\.fx-pc-wide\s+#fx-view-radio\s+\.apple-music-app\.launch-from-island\s*>\s*\.am-views[\s\S]*?animation:\s*fxRadioPcFadeIn/);
});

test('好友动态与地区沉浸顶栏：PC 经典三栏防遮挡 #fx-back-btn 与宽屏居中流', () => {
  const momCss = readUi('styles/moments.css');
  const regCss = readUi('styles/region-immersive.css');

  assert.match(momCss, /#fx-main-panel\.fx-pc-classic\.fx-moments-immersive\s+\.fx-header,[\s\S]*?#fx-main-panel\.fx-pc-classic\.fx-moments-immersive\s+#fx-global-status\s*\{\s*left:\s*60px;\s*\}/);
  assert.match(regCss, /#fx-main-panel\.fx-pc-classic\.fx-forum-immersive\s+\.fx-header,[\s\S]*?#fx-main-panel\.fx-pc-classic\.fx-forum-immersive\s+#fx-global-status\s*\{\s*left:\s*60px;\s*\}/);
  assert.match(momCss, /#fx-view-moments\s*\{[^}]*container-type:\s*inline-size;[^}]*container-name:\s*moments-view;/);
  assert.match(momCss, /@container\s+moments-view\s*\(min-width:\s*620px\)\s*\{[\s\S]*?max-width:\s*680px;[^}]*margin-inline:\s*auto;[\s\S]*?repeat\(3,\s*minmax\(0,\s*1fr\)\)/);
});

test('索拉论坛、地区委托、故事神鱼、「我」与设置页：宽屏多列/居中列与 PC 异常动画清理', () => {
  const frmCss = readUi('styles/forum.css');
  const frmDetCss = readUi('styles/forum-detail.css');
  const btyCss = readUi('styles/bounty.css');
  const oraCss = readUi('styles/oracle.css');
  const meCss = readUi('styles/me-tab.css');
  const setCss = readUi('styles/settings-tabs-extra.css');

  // Forum & Detail
  assert.match(frmCss, /#fx-view-forum\s*\{[\s\S]*?container-type:\s*inline-size;\s*container-name:\s*forum-view;/);
  assert.match(frmCss, /@container\s+forum-view\s*\(min-width:\s*680px\)\s*\{[\s\S]*?\.fx-frm-feed\s*\{[^}]*display:\s*grid;[^}]*repeat\(2,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(frmDetCss, /#fx-main-panel\.fx-desktop\s+\.fx-frm-card\s*\{\s*animation:\s*none;\s*\}/);
  assert.match(frmDetCss, /@container\s+forum-view\s*\(min-width:\s*680px\)\s*\{[\s\S]*?max-width:\s*720px;[^}]*margin-inline:\s*auto;/);

  // Bounty & Oracle
  assert.match(btyCss, /#fx-view-bounty\s*\{[\s\S]*?container-type:\s*inline-size;[\s\S]*?container-name:\s*bounty-view;/);
  assert.match(btyCss, /@container\s+bounty-view\s*\(min-width:\s*620px\)\s*\{[\s\S]*?\.fx-bty-list\s*\{[^}]*display:\s*grid;[^}]*repeat\(2,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(oraCss, /#fx-view-oracle\s*\{[\s\S]*?container-type:\s*inline-size;[\s\S]*?container-name:\s*oracle-view;/);
  assert.match(oraCss, /@container\s+oracle-view\s*\(min-width:\s*620px\)\s*\{[\s\S]*?\.fx-ora-sugs\s*\{[^}]*repeat\(2,\s*minmax\(0,\s*1fr\)\)/);

  // Me & Settings
  assert.match(meCss, /#fx-view-me,\s*#fx-view-settings,\s*#fx-view-set-features\s*\{[^}]*container-type:\s*inline-size;\s*container-name:\s*me-view;/);
  assert.match(meCss, /#fx-main-panel\.fx-desktop\s+#fx-view-me\.fx-anim-tab-in\s*\{\s*animation:\s*none;\s*\}/);
  assert.match(meCss, /#fx-main-panel\.fx-desktop\s+#fx-view-me\.fx-anim-tab-in\s+:is\(\.fx-me-avatar-wrap,\s*\.fx-me-meta,\s*\.fx-me-group\)\s*\{\s*animation:\s*none;\s*\}/);
  assert.doesNotMatch(meCss, /\bfxRailFadeIn\b/);
  assert.match(meCss, /@container\s+me-view\s*\(min-width:\s*560px\)\s*\{[\s\S]*?\.fx-me-group\s*\{[^}]*max-width:\s*660px;/);
  assert.match(setCss, /container-type:\s*inline-size;\s*container-name:\s*settings-view;/);
  assert.match(setCss, /@container\s+settings-view\s*\(min-width:\s*560px\)\s*\{[\s\S]*?max-width:\s*660px;[^}]*margin-inline:\s*auto;[\s\S]*?\.fx-icon-grid\s*\{\s*grid-template-columns:\s*repeat\(auto-fill,\s*minmax\(96px,\s*1fr\)\);/);
});
