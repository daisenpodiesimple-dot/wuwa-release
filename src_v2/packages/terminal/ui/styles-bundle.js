/**
 * @file ui/styles-bundle.js
 * @description 终端核心样式注入与子应用按需样式加载（降低首屏 CSSOM 解析负担）
 */

import { getHostDoc } from '../core/host-env.js';
import { uiState } from '../core/state.js';
import tokensCss from './styles/tokens.css';
import kitSharedCss from './styles/kit-shared.css';
import shellChatCss from './styles/shell-chat.css';
import chatAppearanceCss from './styles/chat-appearance.css';
import contactListCss from './styles/contact-list.css';
import contactProfileCss from './styles/contact-profile.css';
import wechatNavCss from './styles/wechat-nav.css';
import mobileHomeCss from './styles/mobile-home.css';
import quickButtonsCss from './styles/quick-buttons.css';
import appHomeCss from './styles/app-home.css';
import iosHomeCss from './styles/ios-home.css';
import iosControlCenterCss from './styles/ios-control-center.css';
import desktopChatCss from './styles/desktop-chat.css';
import pcChatInspectorCss from './styles/pc-chat-inspector.css';
import pcModalsDialogsCss from './styles/pc-modals-dialogs.css';
import meTabCss from './styles/me-tab.css';
import modalsSettingsCss from './styles/modals-settings.css';
import settingsTabsExtraCss from './styles/settings-tabs-extra.css';
import settingsGeneralCss from './styles/settings-general.css';
import cgGalleryCss from './styles/cg-gallery.css';
import mainlineSmsCss from './styles/mainline-sms.css';
import momentsCss from './styles/moments.css';
import forumCss from './styles/forum.css';
import regionImmersiveCss from './styles/region-immersive.css';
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
import translucentGlassCss from './styles/translucent-glass.css';

const CORE_CSS_CHUNKS = [
  tokensCss,
  kitSharedCss,
  shellChatCss,
  chatAppearanceCss,
  contactListCss,
  contactProfileCss,
  wechatNavCss,
  mobileHomeCss,
  appHomeCss,
  iosHomeCss,
  iosControlCenterCss,
  meTabCss,
  modalsSettingsCss,
  quickButtonsCss,
  settingsTabsExtraCss,
  settingsGeneralCss,
  mainlineSmsCss,
  chatComposerCss,
  desktopChatCss,
  pcChatInspectorCss,
  chatMediaCardsCss,
  paymentCss,
  paymentDetailCss,
  pcModalsDialogsCss,
  motionCss,
  translucentGlassCss,
];

const CORE_INCLUDED_SUB_APPS = new Set(['modals', 'settings']);

const SUB_APP_CSS_MAP = {
  moments: [momentsCss],
  forum: [regionImmersiveCss, forumCss, forumDetailCss],
  bounty: [regionImmersiveCss, bountyCss],
  oracle: [oracleCss],
  cg: [cgGalleryCss],
  radio: [radioTokensCss, radioLibraryCss, radioDiscoveryCss, radioNowPlayingCss, radioIslandCss],
};

const SUB_STYLE_ID_PREFIX = 'fx-style-sub-';

const TERMINATE_DOM_SELECTOR =
  '#fx-main-panel, #fx-backdrop, .fx-modal, #fx-style, #fx-floating-ball, ' +
  '#cg-phone, .cg-shell, #cg-fx-style, .cg-fx-entry, #fx-view-radio, #dynamicIsland, #islandBackdrop';

/**
 * 向宿主文档注入正文 CG 图卡公共样式表
 */
export function injectCgCardStyles(doc = getHostDoc()) {
  if (!doc) return null;
  const hostContainer = doc.head || doc.body;
  if (!hostContainer) return null;

  const existing = doc.getElementById('cg-card-style');
  if (existing) return existing;

  const cardStyle = doc.createElement('style');
  cardStyle.id = 'cg-card-style';
  const cardIdx = cgGalleryCss.indexOf('.cg-card');
  cardStyle.textContent = cardIdx >= 0 ? cgGalleryCss.slice(cardIdx) : cgGalleryCss;
  hostContainer.appendChild(cardStyle);
  return cardStyle;
}

/**
 * 幂等按需注入指定子应用样式表（moments/forum/bounty/oracle/radio/cg；settings/modals 已并入首屏核心样式，安全幂等返回）
 */
export function ensureSubAppStyle(appKey, doc = getHostDoc()) {
  if (!appKey || !doc) return false;
  const hostContainer = doc.head || doc.body;
  if (!hostContainer) return false;

  if (CORE_INCLUDED_SUB_APPS.has(appKey)) return true;

  const chunks = SUB_APP_CSS_MAP[appKey];
  if (!chunks || !chunks.length) return false;

  const styleId = `${SUB_STYLE_ID_PREFIX}${appKey}`;
  if (doc.getElementById(styleId)) return true;

  const styleEl = doc.createElement('style');
  styleEl.id = styleId;
  styleEl.textContent = chunks.filter(Boolean).join('\n');
  hostContainer.appendChild(styleEl);
  return true;
}

/**
 * 清理所有按需注入的子应用样式节点（供卸载/热重载调用）
 */
export function resetSubAppStyles(doc = getHostDoc()) {
  const docs = new Set([doc, typeof document !== 'undefined' ? document : null].filter(Boolean));
  for (const targetDoc of docs) {
    try {
      targetDoc.querySelectorAll(`style[id^="${SUB_STYLE_ID_PREFIX}"]`).forEach((el) => el.remove());
    } catch { /* ignore */ }
  }
}

/**
 * 向宿主文档注入终端外壳与聊天核心样式表，并确保正文 CG 图卡样式存在
 */
export function injectTerminalStyles(doc = getHostDoc(), extraCssChunks = []) {
  if (!doc) return;
  const hostContainer = doc.head || doc.body;
  if (!hostContainer) return;

  const existing = doc.getElementById('fx-style');
  if (existing) existing.remove();

  const styleEl = doc.createElement('style');
  styleEl.id = 'fx-style';
  styleEl.textContent = [...CORE_CSS_CHUNKS, ...extraCssChunks].filter(Boolean).join('\n');
  hostContainer.appendChild(styleEl);

  injectCgCardStyles(doc);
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
  resetSubAppStyles(doc);
  if (p$) { try { p$(TERMINATE_DOM_SELECTOR).remove(); } catch { /* ignore */ } }
  if (doc) { try { doc.querySelectorAll(TERMINATE_DOM_SELECTOR).forEach((el) => el.remove()); } catch { /* ignore */ } }
  if (typeof document !== 'undefined' && document && document !== doc) {
    try { document.querySelectorAll(TERMINATE_DOM_SELECTOR).forEach((el) => el.remove()); } catch { /* ignore */ }
  }
  if (typeof beforeDone === 'function') beforeDone();
}
