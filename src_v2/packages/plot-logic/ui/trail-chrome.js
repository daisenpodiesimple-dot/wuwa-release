/**
 * @file trail-chrome.js
 * @description 漂泊行迹样式聚合（CSSStyleSheet 复用）、顶栏分段导航、底栏指令舱调度与通知条渲染
 */

import { getSkippedSummariesState } from '../core/jump-handoff.js';
import tokensThemeCss from './styles/00-tokens-theme.css';
import chromeLayersCss from './styles/00-chrome-layers.css';
import atlasRegionCss from './styles/01-atlas-region.css';
import routeTreeCss from './styles/01-route-tree.css';
import regionMobileCss from './styles/01-region-mobile.css';
import folioDockCss from './styles/02-folio-dock.css';
import companionsCss from './styles/03-companions.css';
import dialogsMobileCss from './styles/04-dialogs-mobile.css';
import stackMinimalCss from './styles/05-stack-minimal.css';
import chromeCommandTourCss from './styles/06-chrome-command-tour.css';
import minimalModeCss from './styles/07-minimal-mode.css';
import { renderCommandDock } from './command-dock.js';
import { btn, el, formatVerSpan } from './dom-kit.js';
import { getRegionMeta } from './media-loader.js';
import { buildActiveInfo, computeUiFingerprint, rebuildSnapshot, shouldSyncFocusCommand } from './trail-snapshot.js';

export { buildActiveInfo, computeUiFingerprint, rebuildSnapshot, shouldSyncFocusCommand };

export const COMBINED_CSS = [
  tokensThemeCss,
  chromeLayersCss,
  atlasRegionCss,
  routeTreeCss,
  regionMobileCss,
  folioDockCss,
  companionsCss,
  dialogsMobileCss,
  stackMinimalCss,
  chromeCommandTourCss,
  minimalModeCss,
].join('\n');

let cachedStyleSheet = null;

/**
 * 复用模块级 CSSStyleSheet（adoptedStyleSheets），不支持时回退 <style> 节点
 */
export function mountCombinedStyles(doc, root) {
  if (!root) return;
  if ('adoptedStyleSheets' in root && typeof CSSStyleSheet === 'function') {
    try {
      if (!cachedStyleSheet) {
        const sheet = new CSSStyleSheet();
        if (typeof sheet.replaceSync === 'function') {
          sheet.replaceSync(COMBINED_CSS);
          cachedStyleSheet = sheet;
        }
      }
      if (cachedStyleSheet) {
        root.adoptedStyleSheets = [...(root.adoptedStyleSheets || []), cachedStyleSheet];
        return;
      }
    } catch {
      // 沙盒不支持 Constructable Stylesheets 时回退 <style>
    }
  }
  const styleEl = doc.createElement('style');
  styleEl.textContent = COMBINED_CSS;
  root.prepend(styleEl);
}

/**
 * 顶部通知条瘦身渲染（仅在收到推进建议、临时跨版本梗概或图片加载受限时显示）
 */
export function renderNoticeStrip(uiState) {
  const strip = uiState.shadowRoot?.querySelector('.notice-strip');
  if (!strip) return;
  const doc = uiState.shadowRoot.ownerDocument;
  const { activeInfo } = uiState;
  const totalBroken = (uiState.brokenImageCount || 0) + (uiState.brokenBgPaths?.size || 0);
  const wbState = getSkippedSummariesState();
  uiState.tempWbState = wbState;
  const wbActive = Boolean(wbState?.active);
  const wbRange = wbActive ? formatVerSpan(wbState.versions, { emptyText: '过往版本' }) : '';
  const wbSig = wbActive ? `${(wbState.versions || []).join(',')}:${wbState.uids?.length || 0}` : '0';

  let kind = '';
  let noticeSig = '';
  if (activeInfo?.pendingOffer) {
    kind = 'offer';
    const o = activeInfo.pendingOffer;
    noticeSig = `offer:${o.revision || ''}|${o.stamp || ''}|${o.termCond || ''}`;
  } else if (totalBroken > 0) {
    kind = 'broken';
    noticeSig = `broken:${totalBroken}`;
  } else if (wbActive) {
    kind = 'temp-wb';
    noticeSig = `temp-wb:${wbSig}`;
  }

  if (!kind) {
    uiState.currentNoticeSig = '';
    strip.replaceChildren();
    strip.hidden = true;
    return;
  }

  const fullSig = `${noticeSig}|b:${totalBroken}|wb:${wbSig}`;
  uiState.currentNoticeSig = fullSig;
  if (uiState.dismissedNoticeSig && uiState.dismissedNoticeSig === fullSig) {
    strip.replaceChildren();
    strip.hidden = true;
    return;
  }

  strip.replaceChildren();
  strip.hidden = false;
  const txt = el(doc, 'div', 'notice-strip-text');
  const actions = el(doc, 'div', 'notice-strip-actions');

  if (kind === 'offer') {
    txt.append(el(doc, 'strong', '', '收到剧情推进建议：'), doc.createTextNode(activeInfo.pendingOffer.termCond || '点击确认后续走向'));
    actions.append(btn(doc, '查看建议', 'notice-strip-btn', 'dock-review-ai-offer'));
  } else if (kind === 'broken') {
    txt.append(doc.createTextNode(`当前有 ${totalBroken} 处资源图片加载受限，可尝试切换线路重试。`));
    actions.append(btn(doc, '重试加载', 'notice-strip-btn', 'retry-all-images'));
  } else {
    const isForceTrans = String(wbState?.sourceLabel || '').startsWith('强制推进:');
    const labelText = isForceTrans
      ? `过渡期间已同时保留上一章节 (${wbRange})`
      : `已临时加载过往梗概 (${wbRange})`;
    txt.append(el(doc, 'strong', '', labelText), doc.createTextNode('（1 轮对话后自动关闭）'));
    const reopenBtn = btn(doc, '过渡指令', 'notice-wb-inline', 'reopen-jump-handoff');
    reopenBtn.title = '查看或重新填入跳转过渡指令';
    actions.append(reopenBtn, btn(doc, '立即恢复', 'notice-strip-btn', 'clear-temp-wb-summaries'));
  }

  if (kind !== 'temp-wb' && wbActive) {
    const reopenBtn = btn(doc, '过渡指令', 'notice-wb-inline', 'reopen-jump-handoff');
    reopenBtn.title = '查看或重新填入跳转过渡指令';
    actions.append(reopenBtn, btn(doc, `临时梗概 (${wbRange}) · 立即恢复`, 'notice-wb-inline', 'clear-temp-wb-summaries'));
  }
  if (kind !== 'broken' && totalBroken > 0) {
    actions.append(btn(doc, `重试图片 (${totalBroken})`, 'notice-retry-btn', 'retry-all-images'));
  }
  const dismissBtn = btn(doc, '×', 'notice-dismiss-btn', 'dismiss-notice');
  dismissBtn.setAttribute('aria-label', '暂收起提示');
  dismissBtn.title = '本次打开期间暂收起提示';
  actions.append(dismissBtn);

  strip.append(txt, actions);
}

function updateSegmentedNav(root, uiState) {
  const specs = [
    ['.view-tabs [data-action="nav-back"]', uiState.view === 'atlas'],
    ['.view-tabs [data-action="open-region-map"]', uiState.view === 'region'],
    ['.view-tabs [data-action="open-companions"]', uiState.view === 'companions'],
  ];
  for (const [sel, active] of specs) {
    const tab = root.querySelector(sel);
    if (!tab) continue;
    tab.classList.toggle('is-active', active);
    tab.setAttribute('aria-selected', String(active));
  }
  const compTab = root.querySelector('.view-tabs [data-action="open-companions"]');
  const badge = compTab?.querySelector('.badge-count');
  if (badge) {
    const pendingNew = (uiState.companionList || []).filter((c) => !c.completed && (c.isNewThisVersion || c.unlocked)).length;
    badge.hidden = pendingNew === 0;
    badge.textContent = String(pendingNew);
  }
}

export function renderChrome(uiState) {
  const root = uiState.shadowRoot;
  const scene = root?.querySelector('.scene');
  if (!scene) return;
  const theme = uiState.darkMode ? 'dark' : 'light';
  const displayMode = uiState.displayMode === 'minimal' ? 'minimal' : 'full';
  scene.dataset.view = uiState.view;
  scene.dataset.page = uiState.page;
  scene.dataset.theme = theme;
  scene.dataset.displayMode = displayMode;
  scene.classList.toggle('is-tour-open', Boolean(uiState.tourOpen));
  if (root.host) root.host.dataset.theme = theme;
  root.querySelectorAll('dialog.advance-confirm').forEach((dlg) => {
    dlg.dataset.theme = theme;
  });

  const backBtn = root.querySelector('.heading [data-action="nav-back"]');
  if (backBtn) backBtn.hidden = uiState.view === 'atlas' && uiState.page === 'map';

  const crumb = root.querySelector('.crumb');
  if (crumb) {
    if (uiState.view === 'companions') {
      crumb.textContent = '支线';
    } else if (displayMode === 'minimal') {
      if (uiState.view === 'atlas') {
        crumb.textContent = '地区总览';
      } else {
        const filterId = uiState.minimalRegionFilter || 'all';
        crumb.textContent = filterId === 'all' ? '全部地区' : getRegionMeta(filterId).name;
      }
    } else {
      crumb.textContent = uiState.view === 'atlas' ? '索拉里斯' : getRegionMeta(uiState.regionId).name;
    }
  }

  updateSegmentedNav(root, uiState);

  const modeBtn = root.querySelector('[data-action="toggle-display-mode"]');
  if (modeBtn) {
    const isMin = displayMode === 'minimal';
    modeBtn.classList.toggle('is-active', isMin);
    modeBtn.setAttribute('aria-pressed', String(isMin));
    modeBtn.title = isMin ? '切换为完整视图' : '切换为简洁模式';
    const fullLbl = modeBtn.querySelector('.btn-label-full');
    const shortLbl = modeBtn.querySelector('.btn-label-short');
    if (fullLbl) fullLbl.textContent = isMin ? '完整视图' : '简洁模式';
    if (shortLbl) shortLbl.textContent = isMin ? '完整' : '简洁';
  }

  const searchBtn = root.querySelector('[data-action="toggle-search"]');
  if (searchBtn) {
    searchBtn.classList.toggle('is-active', Boolean(uiState.searchOpen));
    searchBtn.setAttribute('aria-pressed', String(Boolean(uiState.searchOpen)));
  }

  const helpBtn = root.querySelector('[data-action="open-help-guide"]');
  if (helpBtn) {
    helpBtn.classList.toggle('is-active', Boolean(uiState.helpOpen));
    helpBtn.setAttribute('aria-pressed', String(Boolean(uiState.helpOpen)));
  }

  const themeBtn = root.querySelector('[data-action="toggle-theme"]');
  if (themeBtn) {
    const label = uiState.darkMode ? '切换为浅色手账模式' : '切换为深海暗色模式';
    themeBtn.title = label;
    themeBtn.setAttribute('aria-label', label);
    themeBtn.dataset.themeIcon = uiState.darkMode ? 'sun' : 'moon';
    const sunIcon = themeBtn.querySelector('.icon-sun');
    const moonIcon = themeBtn.querySelector('.icon-moon');
    for (const [icon, hide] of [[sunIcon, !uiState.darkMode], [moonIcon, Boolean(uiState.darkMode)]]) {
      if (!icon) continue;
      if (hide) icon.setAttribute('hidden', '');
      else icon.removeAttribute('hidden');
      icon.classList?.toggle?.('is-hidden', hide);
    }
  }

  renderNoticeStrip(uiState);
  renderCommandDock(root, uiState);
}
