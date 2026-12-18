/**
 * @file panel-markup.js
 * @description 世界书控制主面板 HTML 骨架与主题/减动效探测辅助
 */

import { getHostDoc, getHostWin } from '../core/host-env.js';
import {
  ICON_BACK_CHEVRON,
  ICON_CLOSE,
  ICON_INFO,
  ICON_MOON,
  ICON_SEARCH,
  ICON_SLIDERS,
  ICON_SUN,
} from './icons.js';

export function isReducedMotion() {
  try {
    return Boolean(getHostWin()?.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  } catch {
    return false;
  }
}

export function detectDocumentThemeHint() {
  const doc = getHostDoc();
  if (!doc) return null;
  const fxPanel = doc.getElementById?.('fx-main-panel');
  if (fxPanel) {
    const dt = fxPanel.getAttribute?.('data-theme');
    if (dt === 'light' || dt === 'dark') return dt;
    if (fxPanel.classList?.contains('fx-light') || fxPanel.classList?.contains('theme-light')) {
      return 'light';
    }
  }
  const rootTheme =
    doc.documentElement?.getAttribute?.('data-theme') || doc.body?.getAttribute?.('data-theme');
  if (rootTheme === 'light' || rootTheme === 'dark') return rootTheme;
  if (
    doc.documentElement?.classList?.contains('light-theme') ||
    doc.body?.classList?.contains('light-theme')
  ) {
    return 'light';
  }
  return null;
}

export function resolvePanelTheme(options) {
  if (options?.theme === 'dark' || options?.theme === 'light') {
    return options.theme === 'dark';
  }
  if (options?.returnToTerminal) {
    const hinted = detectDocumentThemeHint();
    if (hinted === 'dark' || hinted === 'light') return hinted === 'dark';
  }
  return null;
}

export function buildSwitcherPanelHtml({
  isDark,
  isLarge,
  autoMode,
  floatVisible,
  simpTradMode,
  currentView,
  showBackBtn,
}) {
  const theme = isDark ? 'dark' : 'light';
  const backBtnHtml = showBackBtn
    ? `<button type='button' id='wb-back-terminal' class='wb-back-btn' data-action='panel-close' aria-label='返回终端'>${ICON_BACK_CHEVRON}<span>返回终端</span></button>`
    : '';
  const themeLabel = isDark ? '切换浅色模式' : '切换深色模式';

  return (
    `<div id='wb-switcher-backdrop' data-theme='${theme}'></div>` +
    `<div id='wb-switcher-panel' data-theme='${theme}' role='dialog' aria-label='世界书控制'>` +
      `<div class='wb-sheet-grabber' aria-hidden='true'></div>` +
      `<div class='wb-panel-head'>` +
        `<div class='wb-panel-head-l'>${backBtnHtml}<h3>世界书控制</h3></div>` +
        `<div class='wb-panel-head-r'>` +
          `<button type='button' id='wb-simp-trad-toggle' data-action='panel-simp-trad' title='切换 赛博朋克(简体) / 電馭叛客(繁體)'>${simpTradMode === 'simp' ? '🌙赛博：简' : '🌙電馭：繁'}</button>` +
          `<button type='button' id='wb-theme-toggle' data-action='panel-theme' title='${themeLabel}' aria-label='${themeLabel}'>${isDark ? ICON_SUN : ICON_MOON}</button>` +
          `<button type='button' id='wb-switcher-close' data-action='panel-close' title='关闭' aria-label='关闭'>${ICON_CLOSE}</button>` +
        `</div>` +
      `</div>` +
      `<div class='wb-panel-tabs' role='tablist'>` +
        `<button type='button' id='wb-tab-chars' class='wb-tab-btn${currentView === 'chars' ? ' is-active' : ''}' data-action='tab-chars'>角色</button>` +
        `<button type='button' id='wb-tab-stories' class='wb-tab-btn${currentView === 'stories' ? ' is-active' : ''}' data-action='tab-stories'>剧情</button>` +
        `<button type='button' id='wb-tab-summaries' class='wb-tab-btn${currentView === 'summaries' ? ' is-active' : ''}' data-action='tab-summaries'>梗概</button>` +
        `<button type='button' id='wb-tab-others' class='wb-tab-btn${currentView === 'others' ? ' is-active' : ''}' data-action='tab-others'>其他</button>` +
      `</div>` +
      `<div class='wb-panel-controls'>` +
        `<div class='wb-toolbar-row'>` +
          `<button type='button' id='wb-toggle-auto' class='wb-tb-btn${autoMode ? ' is-on' : ''}' data-action='panel-toggle-auto' aria-pressed='${autoMode ? 'true' : 'false'}'><span>自动</span><span class='wb-auto-pill' aria-hidden='true'></span></button>` +
          `<button type='button' id='wb-toggle-float' class='wb-tb-btn${floatVisible ? ' is-on' : ''}' data-action='panel-toggle-float'>${floatVisible ? '隐藏悬浮' : '悬浮窗'}</button>` +
          `<button type='button' id='wb-float-size' class='wb-tb-btn${isLarge ? ' is-on' : ''}' data-action='panel-float-size' title='${isLarge ? '切换为标准悬浮窗 (1×)' : '切换为大悬浮窗 (1.5×)'}'>${isLarge ? '1.5×' : '1×'}</button>` +
          `<button type='button' id='wb-settings-btn' class='wb-tb-btn' data-action='panel-settings' title='设置 Pro 数量上限'>${ICON_SLIDERS}<span>上限</span></button>` +
          `<button type='button' id='wb-info-btn' class='wb-tb-btn' data-action='panel-info' title='使用说明'>${ICON_INFO}<span>说明</span></button>` +
        `</div>` +
        `<div id='wb-current-book-display'>正在检测...</div>` +
        `<div class='wb-search-wrap'>` +
          ICON_SEARCH +
          `<input type='text' id='wb-switcher-search' placeholder='搜索角色或条目...'>` +
          `<span id='wb-switcher-search-clear' data-action='panel-search-clear'>✕</span>` +
        `</div>` +
        `<div id='wb-global-btns'></div>` +
        `<div id='wb-virgin-btns'></div>` +
      `</div>` +
      `<div id='wb-switcher-list'><div class='wb-msg-muted'>加载中...</div></div>` +
      `<div class='wb-panel-foot'>点击切换，变更自动保存</div>` +
    `</div>`
  );
}
