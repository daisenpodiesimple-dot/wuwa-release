/**
 * @file styles/index.js
 * @description 状态栏双样式聚合（主面板 MAIN_CSS_TEXT 与精简悬浮窗 FLOAT_CSS_TEXT）及 Constructable Stylesheets 共享注入
 */

import tokensThemeCss from './00-tokens-theme.css';
import dockHeaderCss from './01-dock-header.css';
import panelsContentCss from './02-panels-content.css';
import panelsCharsCss from './02b-panels-chars.css';
import portraitStageCss from './03-portrait-stage.css';
import editModalCss from './04-edit-modal.css';
import floatingHudCss from './05-floating-hud.css';
export { applyShadowStyles } from './apply.js';

export const MAIN_CSS_TEXT = [
  tokensThemeCss,
  dockHeaderCss,
  panelsContentCss,
  panelsCharsCss,
  portraitStageCss,
  editModalCss,
].join('\n');

export const FLOAT_CSS_TEXT = [tokensThemeCss, floatingHudCss].join('\n');
