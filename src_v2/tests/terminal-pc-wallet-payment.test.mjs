import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readRel = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('1. 贝币钱包 @container 680px PC 双栏工作区与统一蓝色主题 Hero', () => {
  const detailCss = readRel('packages/terminal/ui/styles/payment-detail.css');
  const walletUi = readRel('packages/terminal/ui/wallet-view-ui.js');

  assert.match(detailCss, /#fx-view-wallet\s*\{\s*container-type:\s*inline-size;\s*container-name:\s*wallet-view;\s*\}/);
  assert.match(detailCss, /@container\s+wallet-view\s*\(min-width:\s*680px\)\s*\{[\s\S]*?max-width:\s*820px;[\s\S]*?grid-template-columns:\s*280px\s+minmax\(0,\s*1fr\);[\s\S]*?\.fx-wallet-aside\s*\{\s*position:\s*sticky;/);
  assert.match(detailCss, /\.fx-wallet-hero\s*\{[^}]*linear-gradient\(135deg,\s*#2f7de0\s+0%,\s*#1d5fc4\s+100%\)/);
  assert.match(detailCss, /#fx-main-panel\[data-theme="dark"\]\s+\.fx-wallet-hero\s*\{[^}]*linear-gradient\(135deg,\s*#2563c0\s+0%,\s*#1a478f\s+100%\)/);
  assert.match(walletUi, /fx-wallet-workspace/);
  assert.match(walletUi, /openTransferFlow/);
  assert.match(walletUi, /openRedPacketFlow/);
});

test('2. 终端与飞讯小手机全局零残留旧版微信绿 (#07c160 / #06ad56)', () => {
  const stylesDir = path.join(ROOT, 'packages/terminal/ui/styles');
  const cssFiles = fs.readdirSync(stylesDir).filter((f) => f.endsWith('.css'));
  assert.ok(cssFiles.length >= 25, 'expected full terminal styles directory');
  for (const file of cssFiles) {
    const css = fs.readFileSync(path.join(stylesDir, file), 'utf8');
    assert.doesNotMatch(css, /#07c160|#06ad56/i, `${file} must not contain legacy WeChat green`);
  }
  for (const rel of [
    'packages/terminal/ui/payment-icons.js',
    'packages/terminal/ui/chat-media-render.js',
    'packages/regex-feixun-phone/ui/avatar-emoji.js',
  ]) {
    assert.doesNotMatch(readRel(rel), /#07c160|#06ad56/i, `${rel} must not contain legacy WeChat green`);
  }
});

test('3. 全应用头像统一圆形 (border-radius: 50%) 与发红包工具栏单色线框图标', () => {
  const cssChecks = [
    ['packages/terminal/ui/styles/desktop-chat.css', /\.fx-rail-avatar\s*\{[^}]*border-radius:\s*50%;\s*overflow:\s*hidden;/],
    ['packages/terminal/ui/styles/desktop-chat.css', /\.fx-pc-classic\.fx-split\s+\.fx-avatar-list\s*\{[^}]*border-radius:\s*50%;\s*overflow:\s*hidden;/],
    ['packages/terminal/ui/styles/me-tab.css', /\.fx-me-avatar-wrap\s*\{[^}]*border-radius:\s*50%;/],
    ['packages/terminal/ui/styles/payment.css', /\.fx-tx-peer-avatar\s*\{[^}]*border-radius:\s*50%;\s*overflow:\s*hidden;/],
    ['packages/terminal/ui/styles/payment-detail.css', /\.fx-rp-open-avatar\s*\{[^}]*border-radius:\s*50%;\s*overflow:\s*hidden;/],
    ['packages/terminal/ui/styles/payment-detail.css', /\.fx-rpd-sender-av\s*\{[^}]*border-radius:\s*50%;\s*overflow:\s*hidden;/],
    ['packages/terminal/ui/styles/payment-detail.css', /\.fx-rpd-item-av\s*\{[^}]*border-radius:\s*50%;\s*overflow:\s*hidden;/],
    ['packages/terminal/ui/styles/contact-profile.css', /\.fx-pcd-dav\s*\{[^}]*border-radius:\s*50%;\s*overflow:\s*hidden;/],
    ['packages/terminal/ui/styles/bounty.css', /\.fx-bty-av[\s\S]*?border-radius:\s*50%;\s*overflow:\s*hidden;/],
  ];
  for (const [rel, re] of cssChecks) {
    assert.match(readRel(rel), re, `${rel} must enforce circular avatar`);
  }
  assert.doesNotMatch(readRel('packages/terminal/ui/shell/pc-chat-info-drawer.js'), /shape:\s*'rounded'/);
  assert.doesNotMatch(readRel('packages/terminal/ui/bounty-tab-ui.js'), /shape:\s*'rounded'/);

  // Composer RedPacket SVG 必须为单色线框（currentColor、无红金填充）
  const payIcons = readRel('packages/terminal/ui/payment-icons.js');
  const composerSvgMatch = payIcons.match(/export const COMPOSER_REDPACKET_SVG\s*=\s*`([\s\S]*?)`;/);
  assert.ok(composerSvgMatch, 'COMPOSER_REDPACKET_SVG must be exported');
  assert.match(composerSvgMatch[1], /fill="none"\s+stroke="currentColor"/);
  assert.doesNotMatch(composerSvgMatch[1], /#e3503e|#f5c469|#c43b2b/i);

  const panelHtml = readRel('packages/terminal/ui/templates/panel.html');
  const rpBtnHtml = panelHtml.match(/<button[^>]*id="fx-plus-redpacket-btn"[\s\S]*?<\/button>/)?.[0] || '';
  assert.ok(rpBtnHtml, '#fx-plus-redpacket-btn must exist in panel.html');
  assert.match(rpBtnHtml, /fill="none"\s+stroke="currentColor"/);
  assert.doesNotMatch(rpBtnHtml, /#e3503e|#f5c469/i);
});

test('4. PC 指纹确认弹窗走 openModal (layer: modal) 高层级、5 级 PC 弹窗规范与世界书去文字阴影', () => {
  const payPagesJs = readRel('packages/terminal/ui/payment-pages-ui.js');
  const pcModalsCss = readRel('packages/terminal/ui/styles/pc-modals-dialogs.css');
  const wbStylesJs = readRel('packages/worldbook-ctrl/data/styles.js');

  assert.match(
    payPagesJs,
    /openModal\(\{\s*id:\s*modalId,\s*maxWidth:\s*'348px',\s*layer:\s*'modal',\s*showClose:\s*false,\s*extraClass:\s*'fx-fp-modal'/
  );
  assert.match(payPagesJs, /openSheet\(\{\s*id:\s*modalId,\s*extraClass:\s*'fx-fp-sheet'/);

  // 5 级 PC 弹窗与 Sheet 居中转换严格限定在 #fx-main-panel.fx-pc-wide
  assert.match(pcModalsCss, /#fx-main-panel\.fx-pc-wide\s+\.fx-modal\[data-dlg-size="sm"\]\s*\{\s*--fx-dlg-w:\s*400px;/);
  assert.match(pcModalsCss, /#fx-main-panel\.fx-pc-wide\s+\.fx-modal\[data-dlg-size="md"\]\s*\{\s*--fx-dlg-w:\s*460px;/);
  assert.match(pcModalsCss, /#fx-main-panel\.fx-pc-wide\s+\.fx-modal\[data-dlg-size="lg"\]\s*\{\s*--fx-dlg-w:\s*540px;/);
  assert.match(pcModalsCss, /#fx-main-panel\.fx-pc-wide\s+\.fx-sheet-mask\s*\{\s*align-items:\s*center;/);
  assert.match(pcModalsCss, /#fx-main-panel\.fx-pc-wide\s+\.fx-view\.fx-pc-dialog-view\.active\s*\{/);
  assert.match(pcModalsCss, /#fx-pc-profile-popover[\s\S]*?width:\s*304px;/);

  // 世界书控制隔离 SillyTavern 宿主 text-shadow
  assert.match(wbStylesJs, /#wb-switcher-panel,\s*#wb-float-monitor,\s*#wb-switcher-backdrop\s*\{[\s\S]*?text-shadow:\s*none\s*!important;/);
  assert.match(wbStylesJs, /#wb-switcher-panel \*,\s*#wb-float-monitor \*\s*\{\s*text-shadow:\s*none\s*!important;\s*\}/);
});

test('5. PC 宽屏左锚定灵动岛 (--island-tx) 与 PC 紧凑单行 38px 融合状态栏', () => {
  const islandCss = readRel('packages/terminal/ui/styles/radio-island.css');
  const desktopCss = readRel('packages/terminal/ui/styles/desktop-chat.css');
  const iosHomeCss = readRel('packages/terminal/ui/styles/ios-home.css');
  const wiringJs = readRel('packages/terminal/ui/shell/pc-shell-wiring.js');

  // PC 宽屏左锚定灵动岛，--island-tx 参数化消除跃迁，且不再隐藏
  assert.match(islandCss, /--island-tx:\s*-50%;/);
  assert.match(islandCss, /#fx-main-panel\.fx-pc-wide\s+\.dynamic-island\s*\{\s*--island-tx:\s*0px;[^}]*left:\s*var\(--fx-island-left,/);
  assert.match(islandCss, /transform-origin:\s*46px\s+-14px;/);
  assert.match(islandCss, /@keyframes\s+islandAbsorbPop[\s\S]*?var\(--island-tx,\s*-50%\)/);
  assert.doesNotMatch(islandCss, /\.fx-pc-unified-bar\s+#dynamicIsland\s*\{\s*display:\s*none/);
  assert.match(wiringJs, /export function syncPcWideIslandAnchor\(/);

  // PC 紧凑单行 38px 融合状态栏
  assert.match(desktopCss, /#fx-main-panel\.fx-desktop\[data-pc-companion\]\s*\{\s*--fx-pc-winbar-h:\s*0px;\s*\}/);
  assert.match(desktopCss, /#fx-main-panel\.fx-desktop\[data-pc-companion\]\s+#fx-pc-titlebar\s*\{\s*display:\s*none\s*!important;\s*\}/);
  assert.match(desktopCss, /#fx-main-panel\.fx-desktop\[data-pc-companion\]\s+\.fx-statusbar\s*\{[^}]*height:\s*38px;\s*padding:\s*0\s+12px;/);
  assert.match(desktopCss, /#fx-main-panel\.fx-desktop\[data-pc-companion\]\s+\.fx-statusbar\s+#fx-pc-companion-btn\s*\{[^}]*width:\s*calc\(24px \* var\(--fx-icon-scale, 1\)\);[^}]*height:\s*calc\(22px \* var\(--fx-icon-scale, 1\)\);/);
  assert.match(desktopCss, /#fx-main-panel\.fx-desktop\[data-pc-companion\]\s+\.fx-statusbar\s+#fx-ios-home-close-btn\s*\{[^}]*width:\s*calc\(22px \* var\(--fx-icon-scale, 1\)\);[^}]*height:\s*calc\(22px \* var\(--fx-icon-scale, 1\)\);/);
  assert.match(iosHomeCss, /#fx-main-panel\.fx-desktop\[data-pc-companion\]:not\(\.fx-classic\)\[data-home-mode="ios"\]\s+\.fx-ios-control\s*\{\s*right:\s*40px;\s*width:\s*64px;\s*\}/);
  assert.match(wiringJs, /export function syncPcCompactBar\(/);
});
