/**
 * @file nav-chrome.js
 * @description 状态栏主题同步、导航分段滑块与页签显隐/错误占位辅助
 */

import { escHtml } from '../../../shared/utils/dom.js';
import { THEME_LIST } from '../data/portraits.js';
import { byId, getSbRoot, getShadowRoot, q, qa } from './dom-scope.js';
import { state } from './state-settings.js';
import { syncPortraitActive } from '../ui/tab-chars.js';

let lastNavIndicatorWidth = -1;

export function resetNavIndicatorCache() {
  lastNavIndicatorWidth = -1;
}

export const syncGearActive = (active) =>
  byId('gear-settings-btn')?.classList.toggle('active', Boolean(active));

export const syncFloatBtnActive = (isOpen) => {
  state.isFloatHudOpen = Boolean(isOpen);
  byId('btn-toggle-float')?.classList.toggle('active', state.isFloatHudOpen);
};

export function syncHostVisualFlags(floatingHud) {
  const hostEl = getShadowRoot()?.host;
  const sbRoot = getSbRoot();
  let activeTheme = '';
  if (sbRoot) {
    for (const cls of THEME_LIST) {
      const has = sbRoot.classList.contains(cls);
      if (has) activeTheme = cls;
      hostEl?.classList.toggle(cls, has);
    }
  }
  if (hostEl) hostEl.classList.toggle('light-mode', !state.isDarkMode);
  if (activeTheme) floatingHud?.setTheme?.(activeTheme);
  else if (floatingHud?.isOpen?.()) floatingHud?.setTheme?.('theme-blue');
}

export function applyThemeClass(themeClass, floatingHud) {
  const valid = THEME_LIST.includes(themeClass) ? themeClass : 'theme-blue';
  for (const target of [getSbRoot(), getShadowRoot()?.host]) {
    if (!target) continue;
    target.classList.remove(...THEME_LIST);
    target.classList.add(valid);
  }
  floatingHud?.setTheme?.(valid);
}

export function syncNavIndicator() {
  const card = q('.tide-card');
  const nav = q('.tide-nav');
  const ind = /** @type {HTMLElement | null} */ (nav?.querySelector('.nav-indicator') || null);
  if (!nav || !ind) return;
  const activeBtn = /** @type {HTMLElement | null} */ (nav.querySelector('.nav-btn.active'));
  const show = Boolean(
    card?.classList.contains('expanded') && !byId('page-settings')?.classList.contains('active') && activeBtn
  );
  const width = show ? activeBtn.offsetWidth : 0;
  if (!show || !Number.isFinite(width) || width <= 0) {
    ind.style.opacity = '0';
    ind.classList.remove('is-visible');
    nav.classList.remove('has-indicator');
    return;
  }
  const left = Number.isFinite(activeBtn.offsetLeft) ? activeBtn.offsetLeft : 0;
  nav.classList.add('has-indicator');
  if (Math.abs(width - lastNavIndicatorWidth) > 0.5 || !ind.style.width) {
    lastNavIndicatorWidth = width;
    ind.style.width = `${width}px`;
  }
  ind.style.transform = `translateX(${left}px)`;
  ind.style.opacity = '1';
  ind.classList.add('is-visible');
}

export function activateTabPage(id) {
  const targetPage = byId(id);
  for (const p of qa('.tab-page')) if (p !== targetPage) p.classList.remove('active');
  if (targetPage && !targetPage.classList.contains('active')) targetPage.classList.add('active');
}

export function syncUiChromeState() {
  syncNavIndicator();
  syncPortraitActive();
  const activeChar =
    q('.tide-card')?.classList.contains('expanded') && byId('page-chars')?.classList.contains('active')
      ? state.currentActiveChar
      : null;
  for (const c of qa('#head-party .ww-party-chip, #head-party .party-chip')) {
    c.classList.toggle('is-active', Boolean(activeChar && c.dataset?.char === activeChar));
  }
}

export function collapseCard(card) {
  card.classList.remove('expanded');
  for (const b of qa('.nav-btn')) b.classList.remove('active');
  syncGearActive(false);
  syncUiChromeState();
}

export function showTabRenderError(tabId, err) {
  const pageEl = byId(tabId);
  if (pageEl) {
    pageEl.innerHTML = `<div style="padding:20px;color:#f87171;font-size:12px">UI Error: ${escHtml(err?.message || err)}</div>`;
  }
}
