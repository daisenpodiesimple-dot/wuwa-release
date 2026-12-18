import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { EMPTY_CREST_SVG, renderEmptyState, renderCharPicker, renderSummaryCard } from '../packages/terminal/ui/kit/list-widgets.js';
import { buildLyricsListMarkup } from '../packages/terminal/ui/radio-lyrics-helpers.js';

const UI_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../packages/terminal/ui');
const readUi = (rel) => fs.readFileSync(path.join(UI_DIR, rel), 'utf8');

/**
 * Strip CSS comments and collect every rule block's selector + final `font-size`
 * (or `font` shorthand containing `px`). In CSS, when a rule specifies a legacy
 * fallback `font-size` followed immediately by a scaled `calc(...)` override, the
 * final `font-size` declaration wins and is what this auditor validates.
 */
function findUnscaledFontDeclarations(cssText) {
  const clean = cssText.replace(/\/\*[\s\S]*?\*\//g, '');
  const violations = [];
  const blockRe = /([^{}@]+)\{([^{}]+)\}/g;
  let m;
  while ((m = blockRe.exec(clean)) !== null) {
    const selector = m[1].trim().replace(/\s+/g, ' ');
    const body = m[2];
    const decls = body.split(';').map((s) => s.trim()).filter(Boolean);
    let lastFontSize = null;
    for (const d of decls) {
      const fsMatch = d.match(/^font-size\s*:\s*(.+)$/i);
      if (fsMatch) lastFontSize = fsMatch[1].trim();
      const shortMatch = d.match(/^font\s*:\s*(.+)$/i);
      if (shortMatch && /\b\d+(?:\.\d+)?px\b/i.test(shortMatch[1]) && !shortMatch[1].includes('--fx-font-scale') && !shortMatch[1].includes('--fx-icon-scale')) {
        violations.push({ selector, value: `font: ${shortMatch[1].trim()}` });
      }
    }
    if (!lastFontSize) continue;
    const isScaled = /var\(--fx-font-scale(?:-tight|-display)?\b|var\(--fx-icon-scale\b|var\(--fx-font-size\b|\binherit\b|\b\d+(?:\.\d+)?em\b/i.test(lastFontSize);
    if (!isScaled) violations.push({ selector, value: `font-size: ${lastFontSize}` });
  }
  return violations;
}

// Documented pure icon glyphs, close buttons, chevron/arrow glyphs, and micro index badges
const ICON_AND_MICRO_BADGE_ALLOWLIST = {
  'styles/forum.css': [
    /\.fx-frm-orb-lock\b/,
    /\.fx-frm-dock-lock\b/,
    /\.fx-frm-notif-pill i:last-child\b/,
  ],
  'styles/forum-detail.css': [
    /\.fx-frm-emoji-btn\b/,
    /\.fx-frm-persona-auto-left i\b/,
    /\.fx-frm-guess-q\b/,
    /\.fx-frm-reveal-fallback\b/,
  ],
  'styles/moments.css': [
    /\.fx-mom-notif-pill i\b/,
    /\.fx-mom-aud-arrow\b/,
    /\.fx-mom-place i\b/,
    /\.fx-mom-del-link\.is-icon-only\b/,
    /\.fx-mom-reply-(?:at|emoji)-btn\b/,
    /\.fx-mom-likes i\b/,
    /\.fx-mom-c-del\b/,
  ],
  'styles/oracle.css': [
    /\.fx-ora-tip-close\b/,
  ],
  'styles/payment.css': [],
  'styles/payment-detail.css': [],
  'styles/radio-library.css': [
    /\.search-clear-btn\b/,
  ],
  'styles/radio-discovery.css': [
    /&::after\b/,
  ],
  'styles/radio-now-playing.css': [],
  'styles/radio-island.css': [],
  'styles/modals-settings.css': [
    /\.fx-num-btn\b/,
    /\.fa-camera\b/,
  ],
  'styles/settings-tabs-extra.css': [
    /\.fx-emoji-up-chip i\b/,
    /\.fx-pc-set-item :is\(i, svg\)/,
    /\.fx-rail-pop-row :is\(i, svg\)/,
  ],
  'styles/me-tab.css': [
    /\.fx-me-avatar-empty i\b/,
    /\.fx-me-ico\b/,
    /\.fx-discover-empty-ico\b/,
    /\.fx-bty-discover-ico\b/,
    /\.fx-me-ext-sum::after\b/,
  ],
  'styles/contact-profile.css': [
    /\.fx-prof-avatar-cam\b/,
    /\.fx-ctag-rank\b/,
    /\.fx-ctag-opt-idx\b/,
    /\.fx-member-search-(?:ico|clear)\b/,
  ],
  'styles/pc-modals-dialogs.css': [],
  'styles/kit-shared.css': [
    /\.fx-lock-ring\b/,
    /\.fx-empty-icon\b/,
    /\.fx-lightbox-close\b/,
    /\.fx-sheet-close\b/,
    /\.fx-compose-thumb-rm\b/,
    /\.fx-compose-scene-(?:ico|rm)\b/,
  ],
  'styles/chat-media-cards.css': [],
  'styles/chat-appearance.css': [],
  'styles/contact-list.css': [],
  'styles/motion.css': [],
};

test('1. Zero unscaled hardcoded text font-size across all 20 Round-8 sub-app stylesheets', () => {
  for (const [rel, allowPatterns] of Object.entries(ICON_AND_MICRO_BADGE_ALLOWLIST)) {
    const css = readUi(rel);
    const unscaled = findUnscaledFontDeclarations(css).filter(
      ({ selector }) => !allowPatterns.some((re) => re.test(selector)),
    );
    assert.deepEqual(
      unscaled,
      [],
      `${rel} has unscaled text font-size declarations: ${JSON.stringify(unscaled)}`,
    );
  }
});

test('2. Adaptive minmax(min(100%, calc(...))) multi-column grids and flexible large-font controls', () => {
  const frmCss = readUi('styles/forum.css');
  assert.match(frmCss, /\.fx-frm-feed\s*\{[^}]*repeat\(auto-fill,\s*minmax\(min\(100%,\s*calc\(280px\s*\*\s*var\(--fx-font-scale,\s*1\)\)\),\s*1fr\)\)/);
  assert.match(frmCss, /#fx-frm-grid\s*\{[^}]*repeat\(auto-fill,\s*minmax\(min\(100%,\s*calc\(140px\s*\*\s*var\(--fx-font-scale-tight,\s*1\)\)\),\s*1fr\)\)/);
  assert.match(frmCss, /\.fx-frm-grid-name\s*\{[^}]*overflow:\s*hidden;\s*text-overflow:\s*ellipsis;/);
  assert.match(frmCss, /\.fx-frm-pc-compose\s*\{[^}]*min-height:\s*32px;\s*height:\s*auto;/);
  assert.match(frmCss, /\.fx-frm-pc-refresh\s*\{[^}]*min-height:\s*32px;\s*height:\s*auto;/);

  const frmDetCss = readUi('styles/forum-detail.css');
  assert.match(frmDetCss, /\.fx-frm-compose-forums\s*\{[^}]*repeat\(auto-fill,\s*minmax\(min\(100%,\s*calc\(76px\s*\*\s*var\(--fx-font-scale,\s*1\)\)\),\s*1fr\)\)/);
  assert.match(frmDetCss, /\.fx-frm-reg-grid\s*\{[^}]*repeat\(auto-fill,\s*minmax\(min\(100%,\s*calc\(140px\s*\*\s*var\(--fx-font-scale,\s*1\)\)\),\s*1fr\)\)/);

  const momCss = readUi('styles/moments.css');
  assert.match(momCss, /\.fx-mom-reg-grid\s*\{[^}]*repeat\(auto-fill,\s*minmax\(min\(100%,\s*calc\(106px\s*\*\s*var\(--fx-font-scale,\s*1\)\)\),\s*1fr\)\)/);
  assert.match(momCss, /\.fx-mom-reg-grid\.is-cols-2\s*\{[^}]*repeat\(auto-fill,\s*minmax\(min\(100%,\s*calc\(148px\s*\*\s*var\(--fx-font-scale,\s*1\)\)\),\s*1fr\)\)/);
  assert.match(momCss, /\.fx-mom-acl-tabs\s*\{[^}]*repeat\(auto-fit,\s*minmax\(min\(100%,\s*calc\(92px\s*\*\s*var\(--fx-font-scale,\s*1\)\)\),\s*1fr\)\)/);
  assert.match(momCss, /\.fx-mom-pc-compose\s*\{[^}]*min-height:\s*32px;\s*height:\s*auto;/);

  const oraCss = readUi('styles/oracle.css');
  assert.match(oraCss, /\.fx-ora-sugs\s*\{[^}]*repeat\(auto-fill,\s*minmax\(min\(100%,\s*calc\(240px\s*\*\s*var\(--fx-font-scale,\s*1\)\)\),\s*1fr\)\)/);
  assert.match(oraCss, /\.fx-ora-ch-list\s*\{[^}]*repeat\(auto-fill,\s*minmax\(min\(100%,\s*calc\(240px\s*\*\s*var\(--fx-font-scale,\s*1\)\)\),\s*1fr\)\)/);

  const meCss = readUi('styles/me-tab.css');
  assert.match(meCss, /\.fx-me-dos-grid\s*\{[^}]*repeat\(auto-fill,\s*minmax\(min\(100%,\s*calc\(220px\s*\*\s*var\(--fx-font-scale,\s*1\)\)\),\s*1fr\)\)/);

  const setExtraCss = readUi('styles/settings-tabs-extra.css');
  assert.match(setExtraCss, /\.fx-icon-grid\s*\{[^}]*repeat\(auto-fill,\s*minmax\(min\(100%,\s*calc\(92px\s*\*\s*var\(--fx-font-scale-tight,\s*1\)\)\),\s*1fr\)\)/);
  assert.match(setExtraCss, /\.fx-pc-rail-popover\.fx-hdr-popover\s*\{[^}]*clamp\(216px,\s*calc\(216px\s*\*\s*var\(--fx-font-scale-tight,\s*1\)\)/);
  assert.match(setExtraCss, /\.fx-pc-set-item:where\([^)]*\)\s*\{[^}]*min-height:\s*34px;\s*height:\s*auto;/);
  assert.match(setExtraCss, /\.fx-rail-pop-row:where\([^)]*\)\s*\{[^}]*min-height:\s*34px;\s*height:\s*auto;/);

  const discCss = readUi('styles/radio-discovery.css');
  assert.match(discCss, /\.search-mood-grid\s*\{[^}]*repeat\(auto-fill,\s*minmax\(min\(100%,\s*calc\(156px\s*\*\s*var\(--fx-font-scale,\s*1\)\)\),\s*1fr\)\)/);
  assert.match(discCss, /\.detail-filter-pill\s*\{[^}]*min-height:\s*26px;\s*height:\s*auto;/);

  const libCss = readUi('styles/radio-library.css');
  assert.match(libCss, /\.am-bottom-nav\s*\{[^}]*min-height:\s*54px;\s*height:\s*auto;/);
  assert.match(libCss, /:is\(\.am-tab-btn,\s*\.am-pc-nav-link\)\s*\{[^}]*min-height:\s*35px;\s*height:\s*auto;/);

  const payDetCss = readUi('styles/payment-detail.css');
  assert.match(payDetCss, /\.fx-wallet-cta-btn:where\([^)]*\)\s*\{[^}]*min-height:\s*42px;\s*height:\s*auto;\s*padding:\s*8px\s+12px;/);
  assert.match(payDetCss, /\.fx-wallet-hero-val\s*\{[^}]*var\(--fx-font-scale-display,\s*1\)/);

  const modSetCss = readUi('styles/modals-settings.css');
  assert.match(modSetCss, /\.fx-set-row\s*\{[^}]*flex-wrap:\s*wrap;[^}]*row-gap:\s*8px;/);
  assert.match(modSetCss, /\.fx-set-row\s+\.lbl\s*\{[^}]*min-width:\s*140px;/);
  assert.match(modSetCss, /#fx-img-progress\s*\{[^}]*min-height:\s*26px;\s*height:\s*auto;/);
  assert.match(modSetCss, /\.fx-addchar-seg\s+button\s*\{[^}]*white-space:\s*normal;\s*line-height:\s*1\.3;/);

  const pcDlgCss = readUi('styles/pc-modals-dialogs.css');
  assert.match(pcDlgCss, /min\(calc\(var\(--fx-dlg-w,\s*460px\)\s*\*\s*var\(--fx-font-scale-tight,\s*1\)\),\s*calc\(100%\s*-\s*32px\)\)/);
  assert.match(pcDlgCss, /min\(calc\(var\(--fx-sheet-w,\s*440px\)\s*\*\s*var\(--fx-font-scale-tight,\s*1\)\),\s*calc\(100%\s*-\s*32px\)\)/);
  assert.match(pcDlgCss, /\.fx-ppop-k\s*\{[^}]*min-width:\s*calc\(42px\s*\*\s*var\(--fx-font-scale,\s*1\)\)/);
  assert.match(pcDlgCss, /\.fx-ppop-act-btn:where\([^)]*\)\s*\{[^}]*min-height:\s*32px;\s*height:\s*auto;/);
});

test('3. Inline font-size helpers in list-widgets.js and radio-lyrics-helpers.js use --fx-font-scale', () => {
  const listSrc = readUi('kit/list-widgets.js');
  assert.doesNotMatch(listSrc, /font-size:\s*\d+(?:\.\d+)?px/i);
  assert.match(listSrc, /font-size:calc\(11px \* var\(--fx-font-scale, 1\)\)/);
  assert.match(listSrc, /font-size:calc\(10px \* var\(--fx-font-scale, 1\)\)/);

  const pickerHtml = renderCharPicker({
    items: [{ key: 'a', name: '今汐', subText: '今州', badgeText: '离线' }],
    mode: 'single',
  });
  assert.match(pickerHtml, /font-size:calc\(11px \* var\(--fx-font-scale, 1\)\)/);
  assert.match(pickerHtml, /font-size:calc\(10px \* var\(--fx-font-scale, 1\)\)/);

  const cardHtml = renderSummaryCard({ title: '摘要', body: '正文', sub: '补充说明' });
  assert.match(cardHtml, /font-size:calc\(11px \* var\(--fx-font-scale, 1\)\)/);

  const lyricsSrc = readUi('radio-lyrics-helpers.js');
  assert.doesNotMatch(lyricsSrc, /font-size:\s*\d+(?:\.\d+)?px/i);
  const emptyRes = buildLyricsListMarkup([]);
  assert.equal(emptyRes.isEmpty, true);
  assert.match(emptyRes.html, /font-size:calc\(15px \* var\(--fx-font-scale, 1\)\)/);
});

test('4. Strict line-cap compliance and zero inline events across all 22 owned files', () => {
  const caps = [
    ['styles/forum.css', 360],
    ['styles/forum-detail.css', 395],
    ['styles/moments.css', 395],
    ['styles/oracle.css', 395],
    ['styles/payment.css', 500],
    ['styles/payment-detail.css', 500],
    ['styles/radio-library.css', 500],
    ['styles/radio-discovery.css', 500],
    ['styles/radio-now-playing.css', 385],
    ['styles/radio-island.css', 500],
    ['styles/modals-settings.css', 400],
    ['styles/settings-tabs-extra.css', 330],
    ['styles/me-tab.css', 348],
    ['styles/contact-profile.css', 375],
    ['styles/pc-modals-dialogs.css', 400],
    ['styles/kit-shared.css', 500],
    ['styles/chat-media-cards.css', 500],
    ['styles/chat-appearance.css', 500],
    ['styles/contact-list.css', 500],
    ['styles/motion.css', 500],
    ['kit/list-widgets.js', 500],
    ['radio-lyrics-helpers.js', 420],
  ];
  for (const [rel, cap] of caps) {
    const src = readUi(rel);
    const lines = src.split(/\r?\n/).length;
    assert.ok(lines <= cap, `${rel} is ${lines}L (strict cap ${cap}L)`);
    assert.doesNotMatch(src, /\bon(?:click|change|input|keydown|mousedown|pointerdown)\s*=/i, `${rel} forbids inline events`);
  }
});

test('5. Round-9 proportional icon scaling (--fx-icon-scale) across scaled stylesheets with fixed exclusions intact', () => {
  const scaledCssChecks = [
    ['styles/wechat-nav.css', /\.fx-hdr-icon-btn[^{]*\{[^}]*calc\(32px \* var\(--fx-icon-scale, 1\)\)/],
    ['styles/region-immersive.css', /\.fx-hdr-icon-btn\.fx-frm-hdr-btn\s*\{[^}]*calc\(32px \* var\(--fx-icon-scale, 1\)\)/],
    ['styles/chat-composer.css', /\.fx-icon-btn svg\s*\{[^}]*calc\(20px \* var\(--fx-icon-scale, 1\)\)/],
    ['styles/settings-tabs-extra.css', /\.fx-pc-set-item :is\(i, svg\)\s*\{[^}]*calc\(16px \* var\(--fx-icon-scale, 1\)\)/],
    ['styles/modals-settings.css', /\.fx-set-scope \.fx-set-btn svg\s*\{[^}]*calc\(14px \* var\(--fx-icon-scale, 1\)\)/],
    ['styles/kit-shared.css', /\.fx-fab-primary\s*\{[^}]*calc\(48px \* var\(--fx-icon-scale, 1\)\)/],
    ['styles/shell-chat.css', /\.fx-discover-oracle-ico\s*\{[^}]*calc\(24px \* var\(--fx-icon-scale, 1\)\)/],
    ['styles/radio-library.css', /\.am-tab-btn svg\s*\{[^}]*calc\(20px \* var\(--fx-icon-scale, 1\)\)/],
    ['styles/radio-now-playing.css', /\.np-ctrl-btn\.play-main\s*\{[^}]*calc\(62px \* var\(--fx-icon-scale, 1\)\)/],
    ['styles/radio-discovery.css', /\.search-mini-pill svg\s*\{[^}]*calc\(12px \* var\(--fx-icon-scale, 1\)\)/],
    ['styles/radio-island.css', /\.island-ctrl-btn\.primary svg\s*\{[^}]*calc\(26px \* var\(--fx-icon-scale, 1\)\)/],
    ['styles/me-tab.css', /\.fx-me-ico svg\s*\{[^}]*calc\(20px \* var\(--fx-icon-scale, 1\)\)/],
    ['styles/moments.css', /\.fx-mom-hdr-btn\s*\{[^}]*calc\(32px \* var\(--fx-icon-scale, 1\)\)/],
    ['styles/bounty.css', /\.fx-bty-bonus-ico\s*\{[^}]*calc\(13px \* var\(--fx-icon-scale, 1\)\)/],
    ['styles/oracle.css', /\.fx-ora-tip-close\s*\{[^}]*calc\(13px \* var\(--fx-icon-scale, 1\)\)/],
    ['styles/cg-gallery.css', /#cg-v-close\s*\{[^}]*calc\(38px \* var\(--fx-icon-scale, 1\)\)/],
    ['styles/payment.css', /\.fx-fp-close[^{]*\{[^}]*calc\(28px \* var\(--fx-icon-scale, 1\)\)/],
    ['styles/payment-detail.css', /\.fx-wallet-cta-ico svg\s*\{[^}]*calc\(18px \* var\(--fx-icon-scale, 1\)\)/],
  ];
  for (const [rel, pattern] of scaledCssChecks) {
    const css = readUi(rel);
    assert.match(css, pattern, `${rel} must apply --fx-icon-scale to icon/button sizing`);
  }

  const shellCss = readUi('styles/shell-chat.css');
  assert.doesNotMatch(shellCss.slice(0, shellCss.indexOf('#fx-main-panel {')), /--fx-icon-scale/, '#fx-floating-ball must stay fixed');
  assert.match(shellCss, /\.fx-unread-badge\s*\{[^}]*min-width:\s*18px;\s*height:\s*18px;[^}]*font-size:\s*10px;/, '.fx-unread-badge must stay fixed');

  const cgCss = readUi('styles/cg-gallery.css');
  const cgCardBlock = cgCss.slice(cgCss.indexOf('.cg-card {'));
  assert.doesNotMatch(cgCardBlock, /--fx-icon-scale/, 'Host-level .cg-card floor block must stay fixed');
});

test('6. Round-9 unified empty-state watermark icon across kit, PC Moments, Forum detail, and Radio', () => {
  assert.match(EMPTY_CREST_SVG, /class="fx-empty-mark"/);
  assert.match(EMPTY_CREST_SVG, /viewBox="0 0 72 72"/);

  const defHtml = renderEmptyState({ desc: '暂无数据' });
  assert.match(defHtml, /class="fx-empty-state"/);
  assert.match(defHtml, /class="fx-empty-mark-wrap" aria-hidden="true"/);
  assert.match(defHtml, /class="fx-empty-mark"/);

  const compactHtml = renderEmptyState({ desc: '暂无记录', compact: true });
  assert.match(compactHtml, /class="fx-empty-state is-compact"/);
  assert.doesNotMatch(compactHtml, /padding:26px 12px/, 'compact empty state must use .is-compact class instead of inline padding');
  assert.match(compactHtml, /class="fx-empty-mark"/);

  const noMarkHtml = renderEmptyState({ desc: '暂无结果', compact: true, showMark: false });
  assert.doesNotMatch(noMarkHtml, /fx-empty-mark/);

  const loadHtml = renderEmptyState({ desc: '加载中', loading: true });
  assert.match(loadHtml, /fx-spin-ring/);
  assert.doesNotMatch(loadHtml, /fx-empty-mark/);

  const customIconHtml = renderEmptyState({ desc: '自定义', iconHtml: '<i>*</i>' });
  assert.match(customIconHtml, /fx-empty-icon/);
  assert.doesNotMatch(customIconHtml, /fx-empty-mark/);

  const emptyPickerHtml = renderCharPicker({ items: [], emptyText: '无联系人' });
  assert.match(emptyPickerHtml, /class="fx-empty-state is-compact"/);
  assert.doesNotMatch(emptyPickerHtml, /fx-empty-mark/, 'renderCharPicker compact empty row must pass showMark: false');

  const pcMomSrc = readUi('pc-moments-desktop.js');
  assert.match(pcMomSrc, /import\s*\{[^}]*\brenderEmptyState\b[^}]*\}\s*from\s*'\.\/kit\/list-widgets\.js'/);
  assert.match(pcMomSrc, /renderEmptyState\(\{\s*desc:\s*'暂无符合条件的动态',\s*className:\s*'fx-mom-pc-empty'\s*\}\)/);

  const frmDetSrc = readUi('forum-detail-ui.js');
  assert.match(frmDetSrc, /import\s*\{[^}]*\bEMPTY_CREST_SVG\b[^}]*\}\s*from\s*'\.\/kit\/list-widgets\.js'/);
  assert.match(frmDetSrc, /PC_EMPTY_CREST_HTML\s*=\s*`<div class="fx-frm-pc-empty"/);

  for (const rel of ['radio-library-ui.js', 'radio-search-ui.js', 'radio-track-renderer.js']) {
    const src = readUi(rel);
    const lines = src.split(/\r?\n/).length;
    assert.ok(lines <= 400, `${rel} is ${lines}L (cap 400L)`);
    assert.match(src, /import\s*\{[^}]*\bEMPTY_CREST_SVG\b[^}]*\}\s*from\s*'\.\/kit\/list-widgets\.js'/);
    assert.match(src, /fx-empty-mark-wrap/);
  }

  const kitCss = readUi('styles/kit-shared.css');
  assert.match(kitCss, /\.fx-empty-state\.is-compact\s*\{[^}]*padding:\s*26px 12px;/);
  assert.match(kitCss, /\.fx-empty-mark-wrap\s*\{[^}]*opacity:\s*0\.2;/);
  assert.match(kitCss, /\.fx-empty-state\.is-compact \.fx-empty-mark\s*\{[^}]*width:\s*42px;\s*height:\s*42px;/);
  assert.match(kitCss, /#fx-main-panel\.fx-is-translucent \.fx-empty-mark-wrap/);

  const radioLibCss = readUi('styles/radio-library.css');
  assert.match(radioLibCss, /#fx-view-radio \.empty-state\s*\{[^}]*display:\s*flex;\s*flex-direction:\s*column;\s*align-items:\s*center;/);
  assert.match(radioLibCss, /#fx-view-radio \.empty-state \.fx-empty-mark-wrap\s*\{[^}]*opacity:\s*0\.2;/);
});
