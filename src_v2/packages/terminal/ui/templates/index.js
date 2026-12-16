/**
 * @file ui/templates/index.js
 * @description 终端 HTML 模板按需切片索引（首屏仅导出核心壳 panelHtml，重型设置页/弹窗/发现入口按需提取）
 */

import panelHtml from './panel.html';
import settingsViewsHtml from './settings-views.html';
import homeSettingsHtml from '../shell/home-settings.html';
import appWallpaperHtml from '../shell/app-wallpaper.html';
import modalsHtml from './modals.html';
import momentsViewHtml from './moments-view.html';
import forumViewHtml from './forum-view.html';
import bountyViewHtml from './bounty-view.html';
import oracleHtml from './oracle.html';

export { panelHtml, modalsHtml };

const SETTINGS_VIEW_IDS = {
  'set-general': 'fx-view-set-general',
  'set-feixun': 'fx-view-set-feixun',
  'set-radio': 'fx-view-set-radio',
  api: 'fx-view-api',
  about: 'fx-view-about',
};

const DISCOVER_CELL_SPEC = {
  moments: { tplId: 'fx-tpl-discover-menu', html: momentsViewHtml, unwrapList: true },
  forum: { tplId: 'fx-tpl-forum-discover-cell', html: forumViewHtml },
  bounty: { tplId: 'fx-tpl-bounty-discover-cell', html: bountyViewHtml },
  oracle: { tplId: 'fx-tpl-oracle-discover-cell', html: oracleHtml },
};

const RADIO_DISCOVER_CELL_HTML =
  '<div class="fx-me-group fx-discover-radio-group" data-lazy-placeholder="1">' +
  '  <button type="button" class="fx-me-cell fx-discover-radio-cell" id="fx-discover-open-radio" data-discover-app="radio">' +
  '    <span class="fx-me-ico is-rose" aria-hidden="true">' +
  '      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
  '        <path d="M9 18V5l11-2v13"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>' +
  '      </svg>' +
  '    </span>' +
  '    <span class="fx-me-label">先约电台</span>' +
  '    <span class="fx-discover-radio-pill is-idle is-paused" id="fx-discover-radio-pill">' +
  '      <span class="fx-mini-bars" aria-hidden="true"><span></span><span></span><span></span></span>' +
  '      <span class="fx-discover-radio-title" id="fx-discover-radio-now">先约电台</span>' +
  '    </span>' +
  '    <svg class="fx-me-arrow" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>' +
  '  </button>' +
  '</div>';

const RADIO_FEATURES_ENTRY_HTML =
  '<button type="button" class="fx-me-cell" id="fx-me-open-radio" data-lazy-placeholder="1">' +
  '<span class="fx-me-ico is-rose" aria-hidden="true">' +
  '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l11-2v13"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/></svg>' +
  '</span>' +
  '<span class="fx-me-label">电台设置</span>' +
  '<svg class="fx-me-arrow" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>' +
  '</button>';

let settingsMapCache = null;

function ensureSettingsMap(doc) {
  if (settingsMapCache) return settingsMapCache;
  settingsMapCache = new Map();
  if (!doc) return settingsMapCache;
  const holder = doc.createElement('div');
  holder.innerHTML = settingsViewsHtml;
  holder.querySelector('#fx-view-set-general .fx-set-card')?.insertAdjacentHTML('afterbegin', homeSettingsHtml + appWallpaperHtml);
  for (const child of Array.from(holder.children || [])) {
    if (child?.id) settingsMapCache.set(child.id, child.outerHTML);
  }
  return settingsMapCache;
}

/**
 * 提取单个二级设置视图 HTML（按 viewKey 懒解析并缓存）
 * @param {string} viewKey
 * @param {Document | null} doc
 * @returns {string}
 */
export function getSettingsViewHtml(viewKey, doc) {
  const domId = SETTINGS_VIEW_IDS[viewKey];
  if (!domId || !doc) return '';
  return ensureSettingsMap(doc).get(domId) || '';
}

function extractTemplateInner(doc, rawHtml, tplId) {
  if (!doc || !rawHtml) return '';
  const holder = doc.createElement('div');
  holder.innerHTML = rawHtml;
  const tpl = holder.querySelector(`#${tplId}`);
  return tpl ? tpl.innerHTML : '';
}

/**
 * 提取「发现」页轻量级单行入口占位 HTML（避免冷启动挂载重型子应用全文模板）
 * @param {'moments'|'forum'|'bounty'|'oracle'|'radio'} appKey
 * @param {Document | null} doc
 * @returns {string}
 */
export function getDiscoverPlaceholderHtml(appKey, doc) {
  if (appKey === 'radio') return RADIO_DISCOVER_CELL_HTML;
  const spec = DISCOVER_CELL_SPEC[appKey];
  if (!spec || !doc) return '';
  const inner = extractTemplateInner(doc, spec.html, spec.tplId);
  if (!inner) return '';
  const box = doc.createElement('div');
  box.innerHTML = inner;
  const node = spec.unwrapList ? box.querySelector('.fx-me-group') : box.firstElementChild;
  if (!node) return '';
  node.setAttribute('data-lazy-placeholder', '1');
  if (appKey === 'moments') node.classList.add('fx-discover-moments-group');
  return node.outerHTML;
}

/**
 * 提取「功能设置」内故事神鱼/先约电台轻量入口按钮 HTML
 * @param {'oracle'|'radio'} appKey
 * @param {Document | null} doc
 * @returns {string}
 */
export function getFeaturesPlaceholderHtml(appKey, doc) {
  if (appKey === 'radio') return RADIO_FEATURES_ENTRY_HTML;
  if (appKey !== 'oracle' || !doc) return '';
  const inner = extractTemplateInner(doc, oracleHtml, 'fx-tpl-oracle-me-cell');
  if (!inner) return '';
  const box = doc.createElement('div');
  box.innerHTML = inner;
  const btn = box.firstElementChild;
  if (!btn) return '';
  btn.setAttribute('data-lazy-placeholder', '1');
  return btn.outerHTML;
}
