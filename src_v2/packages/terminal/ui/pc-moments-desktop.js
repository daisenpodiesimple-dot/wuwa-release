/**
 * @file pc-moments-desktop.js
 * @description PC 宽屏（>= 720px）好友动态左侧资料与筛选栏控制器（零重复表单、不修改动态存储）
 */

import { escHtml, asElement } from '../../../shared/utils/dom.js';
import { getDefaultAvatarBase64 } from '../data/feixun-db.js';
import { getHostDoc, getJQ } from '../core/host-env.js';
import { getFxUserProfile } from '../core/storage-config.js';
import { fxResolveAvatar } from '../core/time-quote.js';
import { MOMENTS_PLAYER_TOKEN, getMomentsStore } from '../core/moments-store.js';
import { resolveMomentActorName } from '../core/moments-planner.js';
import { renderEmptyState } from './kit/list-widgets.js';

const PC_TABS = [['all', '全部动态'], ['mine', '我的动态']];
const ACTIONS = { cover: 'fx-mom-hero', profile: 'fx-mom-hero-avatar', compose: 'fx-moments-compose-fab', refresh: 'fx-moments-refresh-btn' };
const pcFilter = { tab: 'all', author: '' };
let lastAuthorsSig = '';
let boundStore = null;
const byId = (d, id) => d?.getElementById?.(id) || null;

export function isMomentsPcDesktopActive(panelEl = null) {
  const p = panelEl || byId(getHostDoc(), 'fx-main-panel') || getJQ()?.('#fx-main-panel')?.[0];
  if (!p || !p.classList?.contains?.('fx-desktop') || p.classList?.contains?.('fx-phone-home')) return false;
  const c = p.getAttribute?.('data-pc-companion') || p.dataset?.pcCompanion || '';
  return c !== 'left' && c !== 'right' && c !== 'float' && Number(p.clientWidth || p.getBoundingClientRect?.().width || 0) >= 720;
}

export const getMomentsPcFilterState = () => ({ ...pcFilter });
export const hasMomentsPcFilter = () => pcFilter.tab !== 'all' || Boolean(pcFilter.author);
export const resetMomentsPcFilter = () => { pcFilter.tab = 'all'; pcFilter.author = ''; lastAuthorsSig = ''; };

export function buildMomentsRecentAuthors(posts = [], limit = 12) {
  const map = new Map();
  const meAv = getFxUserProfile?.()?.avatar || '';
  for (const post of Array.isArray(posts) ? posts : []) {
    const key = String(post?.author || '').trim();
    if (!key) continue;
    const hit = map.get(key);
    if (hit) { hit.count += 1; continue; }
    map.set(key, {
      key,
      name: resolveMomentActorName(key) || key,
      avatar: key === MOMENTS_PLAYER_TOKEN ? meAv : (fxResolveAvatar(key) || getDefaultAvatarBase64()),
      count: 1,
    });
  }
  return Array.from(map.values()).slice(0, Math.max(0, limit));
}

export function matchesMomentsPcFilter(post, f = pcFilter) {
  if (!post) return false;
  if (f.tab === 'mine' && post.author !== MOMENTS_PLAYER_TOKEN) return false;
  return !f.author || post.author === f.author;
}

function buildSidebarHtml() {
  const tabs = PC_TABS.map(([id, t]) => `<button type="button" class="fx-mom-pc-tab${id === 'all' ? ' is-active' : ''}" role="tab" aria-selected="${id === 'all'}" data-mom-pc-tab="${id}">${t}</button>`).join('');
  return (
    `<div class="fx-mom-pc-card"><button type="button" class="fx-mom-pc-cover" data-mom-pc-action="cover" title="管理封面背景"><img id="fx-mom-pc-cover-img" src="" alt="" style="display:none"></button>` +
      `<div class="fx-mom-pc-profile"><button type="button" class="fx-mom-pc-avatar" data-mom-pc-action="profile" title="个人资料"><img id="fx-mom-pc-avatar-img" src="" alt="" style="display:none"><span id="fx-mom-pc-avatar-fb">漂</span></button>` +
        `<div class="fx-mom-pc-meta"><div class="fx-mom-pc-name" id="fx-mom-pc-name">漂泊者</div><div class="fx-mom-pc-sig" id="fx-mom-pc-sig" style="display:none"></div></div></div></div>` +
    `<div class="fx-mom-pc-actions"><button type="button" class="fx-mom-pc-compose" data-mom-pc-action="compose">` +
      `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.5 4h-5L7.5 6.5H4.5A2 2 0 0 0 2.5 8.5v9A2 2 0 0 0 4.5 19.5h15a2 2 0 0 0 2-2v-9a2 2 0 0 0-2-2h-3L14.5 4Z"/><circle cx="12" cy="13" r="3.3"/></svg>` +
      `<span>发布动态</span></button>` +
      `<button type="button" class="fx-mom-pc-refresh" id="fx-mom-pc-refresh" data-mom-pc-action="refresh"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg><span>刷新</span></button></div>` +
    `<div class="fx-mom-pc-tabs" role="tablist" aria-label="动态分类">${tabs}</div>` +
    `<div class="fx-mom-pc-sec"><div class="fx-mom-pc-hd">近期作者</div><div class="fx-mom-pc-authors" id="fx-mom-pc-authors"></div></div>`
  );
}

export function syncMomentsPcCover(url, doc = getHostDoc()) {
  const img = byId(doc, 'fx-mom-pc-cover-img');
  if (!img) return;
  if (img.getAttribute('src') !== (url || '')) img.setAttribute('src', url || '');
  img.style.display = url ? 'block' : 'none';
}

export function applyMomentsPcFilter(doc = getHostDoc(), postsOverride = null) {
  if (!doc?.getElementById) return;
  const active = isMomentsPcDesktopActive(byId(doc, 'fx-main-panel'));
  const sb = byId(doc, 'fx-mom-pc-sidebar');
  sb?.querySelectorAll?.('[data-mom-pc-tab]')?.forEach((b) => {
    const on = b.getAttribute('data-mom-pc-tab') === pcFilter.tab;
    b.classList?.toggle?.('is-active', on); b.setAttribute('aria-selected', String(on));
  });
  sb?.querySelectorAll?.('[data-mom-pc-author]')?.forEach((b) => {
    const on = Boolean(pcFilter.author) && b.getAttribute('data-mom-pc-author') === pcFilter.author;
    b.classList?.toggle?.('is-active', on); b.setAttribute('aria-pressed', String(on));
  });
  const stream = byId(doc, 'fx-mom-stream');
  if (!stream) return;
  const cards = Array.from(stream.querySelectorAll?.('.fx-mom-card') || []);
  stream.querySelector?.('.fx-mom-pc-empty')?.remove?.(); stream.querySelector?.('.fx-mom-search-empty')?.remove?.();
  const mountEmpty = (html, cls) => {
    if (!doc.createElement) return;
    const w = doc.createElement('div'); w.innerHTML = html;
    const el = w.firstElementChild || w;
    if (el === w) el.className = `fx-empty-state ${cls}`;
    stream.appendChild(el);
  };
  let vis = 0;
  if (!active || !hasMomentsPcFilter()) {
    for (const c of cards) { c.classList?.remove?.('is-pc-filtered-out'); if (c.style?.display !== 'none') vis += 1; }
    if (cards.length && !vis) mountEmpty(renderEmptyState({ desc: '没有匹配的动态', className: 'fx-mom-search-empty' }), 'fx-mom-search-empty');
    return;
  }
  const map = new Map((Array.isArray(postsOverride) ? postsOverride : (getMomentsStore().posts || [])).map((x) => [x?.id, x]));
  for (const c of cards) {
    const keep = matchesMomentsPcFilter(map.get(c.getAttribute('data-post-id')), pcFilter);
    c.classList?.toggle?.('is-pc-filtered-out', !keep);
    if (keep && c.style?.display !== 'none') vis += 1;
  }
  if (!cards.length || vis) return;
  const hasQ = Boolean(String(byId(doc, 'fx-mom-search-input')?.value || '').trim());
  mountEmpty(hasQ ? renderEmptyState({ desc: '没有匹配的动态', className: 'fx-mom-search-empty' }) : renderEmptyState({ desc: '暂无符合条件的动态', className: 'fx-mom-pc-empty' }), hasQ ? 'fx-mom-search-empty' : 'fx-mom-pc-empty');
}

export function syncMomentsPcSidebar({ playerName = '漂泊者', profile = {}, posts = null, refreshing = false, doc = getHostDoc() } = {}) {
  if (!byId(doc, 'fx-mom-pc-sidebar')) return;
  const nameEl = byId(doc, 'fx-mom-pc-name');
  if (nameEl) nameEl.textContent = playerName || '漂泊者';
  const [avImg, avFb, sigEl] = ['fx-mom-pc-avatar-img', 'fx-mom-pc-avatar-fb', 'fx-mom-pc-sig'].map((id) => byId(doc, id));
  if (avImg && avFb) {
    avImg.setAttribute('src', profile.avatar || ''); avImg.style.display = profile.avatar ? 'block' : 'none';
    if (!profile.avatar) avFb.textContent = (playerName || '漂').slice(0, 1);
    avFb.style.display = profile.avatar ? 'none' : 'inline';
  }
  if (sigEl) { sigEl.textContent = profile.signature || ''; sigEl.style.display = profile.signature ? 'block' : 'none'; }
  byId(doc, 'fx-mom-pc-refresh')?.classList?.toggle?.('is-spinning', Boolean(refreshing));

  const src = Array.isArray(posts) ? posts : (getMomentsStore().posts || []);
  const authors = buildMomentsRecentAuthors(src, 12);
  if (pcFilter.author && !authors.some((a) => a.key === pcFilter.author)) pcFilter.author = '';
  const sig = authors.map((a) => `${a.key}:${a.count}:${a.avatar ? 1 : 0}`).join('|');
  const box = byId(doc, 'fx-mom-pc-authors');
  if (box && sig !== lastAuthorsSig) {
    lastAuthorsSig = sig;
    box.innerHTML = authors.length
      ? authors.map((a) => `<button type="button" class="fx-mom-pc-author" data-mom-pc-author="${escHtml(a.key)}" aria-pressed="false"><span class="fx-mom-pc-aav">${a.avatar ? `<img src="${escHtml(a.avatar)}" alt="">` : escHtml(a.name.slice(0, 1) || '友')}</span><span class="fx-mom-pc-aname">${escHtml(a.name)}</span><span class="fx-mom-pc-acnt">${a.count}</span></button>`).join('')
      : '<div class="fx-mom-pc-aempty">暂无作者</div>';
  }
  applyMomentsPcFilter(doc, src);
}

export function mountMomentsPcSidebar(doc, store, { onFilterChange } = {}) {
  const view = byId(doc, 'fx-view-moments');
  if (!view || !store) return null;
  let sb = byId(doc, 'fx-mom-pc-sidebar');
  if (!sb) {
    sb = doc.createElement('aside');
    sb.id = 'fx-mom-pc-sidebar'; sb.className = 'fx-mom-pc-sidebar';
    sb.setAttribute('aria-label', '动态筛选'); sb.innerHTML = buildSidebarHtml();
    const scroll = byId(doc, 'fx-mom-scroll');
    if (scroll && scroll.parentNode === view) view.insertBefore(sb, scroll); else view.appendChild(sb);
  }
  if (boundStore === store && sb.dataset?.fxPcBound === '1') return sb;
  boundStore = store;
  if (sb.dataset) sb.dataset.fxPcBound = '1';
  store.add(() => { resetMomentsPcFilter(); if (sb.dataset) delete sb.dataset.fxPcBound; if (boundStore === store) boundStore = null; });
  store.listen(sb, 'click', (ev) => {
    const t = asElement(ev.target);
    const a = t?.closest?.('[data-mom-pc-action]');
    if (a) { byId(doc, ACTIONS[a.getAttribute('data-mom-pc-action')])?.click?.(); return; }
    const tab = t?.closest?.('[data-mom-pc-tab]');
    if (tab) { const n = tab.getAttribute('data-mom-pc-tab') || 'all'; if (pcFilter.tab !== n || pcFilter.author) { pcFilter.tab = n; pcFilter.author = ''; applyMomentsPcFilter(doc); onFilterChange?.(); } return; }
    const au = t?.closest?.('[data-mom-pc-author]');
    if (au) { const k = au.getAttribute('data-mom-pc-author') || ''; pcFilter.author = pcFilter.author === k ? '' : k; applyMomentsPcFilter(doc); onFilterChange?.(); }
  });
  const cover = byId(doc, 'fx-mom-cover-img');
  if (cover && typeof MutationObserver === 'function') {
    const obs = new MutationObserver(() => syncMomentsPcCover(cover.style?.display === 'none' ? '' : (cover.getAttribute('src') || ''), doc));
    obs.observe(cover, { attributes: true, attributeFilter: ['src', 'style'] });
    store.add(() => obs.disconnect());
  }
  return sb;
}
