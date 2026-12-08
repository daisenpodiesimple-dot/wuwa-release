/**
 * @file ui/styles-bundle.js
 * @description 终端全量样式聚合与注入（抽离自 index.js 以控制主入口体积）
 */

import { uiState } from '../core/state.js';
import tokensCss from './styles/tokens.css';
import kitSharedCss from './styles/kit-shared.css';
import shellChatCss from './styles/shell-chat.css';
import chatAppearanceCss from './styles/chat-appearance.css';
import contactListCss from './styles/contact-list.css';
import contactProfileCss from './styles/contact-profile.css';
import wechatNavCss from './styles/wechat-nav.css';
import meTabCss from './styles/me-tab.css';
import modalsSettingsCss from './styles/modals-settings.css';
import settingsTabsExtraCss from './styles/settings-tabs-extra.css';
import cgGalleryCss from './styles/cg-gallery.css';
import mainlineSmsCss from './styles/mainline-sms.css';
import momentsCss from './styles/moments.css';
import forumCss from './styles/forum.css';
import forumDetailCss from './styles/forum-detail.css';
import chatComposerCss from './styles/chat-composer.css';
import chatMediaCardsCss from './styles/chat-media-cards.css';
import paymentCss from './styles/payment.css';
import paymentDetailCss from './styles/payment-detail.css';
import bountyCss from './styles/bounty.css';
import oracleCss from './styles/oracle.css';
import motionCss from './styles/motion.css';
import radioTokensCss from './styles/radio-tokens.css';
import radioLibraryCss from './styles/radio-library.css';
import radioDiscoveryCss from './styles/radio-discovery.css';
import radioNowPlayingCss from './styles/radio-now-playing.css';
import radioIslandCss from './styles/radio-island.css';

const TERMINAL_CSS_CHUNKS = [
  tokensCss,
  kitSharedCss,
  shellChatCss,
  chatAppearanceCss,
  contactListCss,
  contactProfileCss,
  wechatNavCss,
  meTabCss,
  modalsSettingsCss,
  settingsTabsExtraCss,
  cgGalleryCss,
  mainlineSmsCss,
  momentsCss,
  forumCss,
  forumDetailCss,
  chatComposerCss,
  chatMediaCardsCss,
  paymentCss,
  paymentDetailCss,
  bountyCss,
  oracleCss,
  motionCss,
  radioTokensCss,
  radioLibraryCss,
  radioDiscoveryCss,
  radioNowPlayingCss,
  radioIslandCss,
];

const TERMINATE_DOM_SELECTOR =
  '#fx-main-panel, #fx-backdrop, #fx-panel-reset-pill, .fx-modal, #fx-style, #fx-floating-ball, ' +
  '#cg-phone, .cg-shell, #cg-fx-style, .cg-fx-entry, #fx-view-radio, #dynamicIsland, #islandBackdrop';

/**
 * 向宿主文档注入终端样式表与正文 CG 图卡公共样式表
 */
export function injectTerminalStyles(doc, extraCssChunks = []) {
  if (!doc) return;
  const hostContainer = doc.head || doc.body;
  if (!hostContainer) return;

  const styleEl = doc.createElement('style');
  styleEl.id = 'fx-style';
  styleEl.textContent = [...TERMINAL_CSS_CHUNKS, ...extraCssChunks].filter(Boolean).join('\n');
  hostContainer.appendChild(styleEl);

  if (!doc.getElementById('cg-card-style')) {
    const cardStyle = doc.createElement('style');
    cardStyle.id = 'cg-card-style';
    const cardIdx = cgGalleryCss.indexOf('.cg-card');
    cardStyle.textContent = cardIdx >= 0 ? cgGalleryCss.slice(cardIdx) : cgGalleryCss;
    hostContainer.appendChild(cardStyle);
  }
}

/**
 * 清理宿主文档上的残留终端 DOM、样式与悬浮球实例
 */
export function purgeTerminalHostDom(doc, p$, beforeDone) {
  if (p$ && uiState.floatingBall) {
    try {
      uiState.floatingBall.off();
      if (uiState.floatingBall.data('ui-draggable')) uiState.floatingBall.draggable('destroy');
    } catch { /* ignore */ }
    uiState.floatingBall.remove();
    uiState.floatingBall = null;
  }
  if (p$) { try { p$(TERMINATE_DOM_SELECTOR).remove(); } catch { /* ignore */ } }
  if (doc) { try { doc.querySelectorAll(TERMINATE_DOM_SELECTOR).forEach((el) => el.remove()); } catch { /* ignore */ } }
  if (typeof document !== 'undefined' && document && document !== doc) {
    try { document.querySelectorAll(TERMINATE_DOM_SELECTOR).forEach((el) => el.remove()); } catch { /* ignore */ }
  }
  if (typeof beforeDone === 'function') beforeDone();
}
