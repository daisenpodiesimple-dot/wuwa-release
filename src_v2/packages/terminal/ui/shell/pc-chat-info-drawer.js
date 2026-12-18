/**
 * @file ui/shell/pc-chat-info-drawer.js
 * @description PC 宽屏飞讯右侧统一会话侧边栏（>= 960px 吸收顶部 ··· 菜单，群聊默认展开、私聊默认收起）
 */

import { escHtml } from '../../../../shared/utils/dom.js';
import { FEIXUN_DB } from '../../data/feixun-db.js';
import { getCharRegions } from '../../data/char-regions.js';
import { getHostDoc, getHostWin, getPlayerName, safeLocalStorage } from '../../core/host-env.js';
import { uiState } from '../../core/state.js';
import { getFeixunGroups, getFxUserProfile } from '../../core/storage-config.js';
import { fxResolveAvatar, fxResolveSignature, getDisplayName } from '../../core/time-quote.js';
import { isCharUnavailableToday } from '../../core/availability-store.js';
import { getCharRelationSnapshot } from '../../core/relation-sync.js';
import { bindAvatarFallback, renderAvatarHtml } from '../kit/avatar-media.js';
import { openCharTagsModal } from '../char-tags-modal.js';
import { onGroupMutated } from '../group-modals-ui.js';
import { isPcCompactMode } from './pc-companion.js';
import { bindMorphGuard } from './pc-window-morph.js';
import { INVITE_PLUS_SVG, KICK_X_SVG, buildInspectorQuickGridHtml, dispatchInspectorAction, handleQuickKickMember } from './pc-chat-inspector-actions.js';

export const PC_DRAWER_MIN_PANEL_W = 960;
export const PC_DRAWER_MIN_PAGES_W = 880;
export const PC_DRAWER_LS_GROUP = 'wuwa.fx.pcDrawer.group';
export const PC_DRAWER_LS_DM = 'wuwa.fx.pcDrawer.dm';

const DRAWER_ICO = '<svg class="fx-sb-ico fx-sb-ico-right" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path class="fx-sb-fill" d="M15 4h3a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3h-3V4Z" fill="currentColor" stroke="none"/><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M15 4v16"/></svg>';

export function readDrawerPref(isGroup) {
  try {
    const raw = safeLocalStorage()?.getItem(isGroup ? PC_DRAWER_LS_GROUP : PC_DRAWER_LS_DM);
    if (raw === '1' || raw === '0') return raw === '1';
  } catch { /* ignore */ }
  return Boolean(isGroup);
}

export function writeDrawerPref(isGroup, open) {
  try { safeLocalStorage()?.setItem(isGroup ? PC_DRAWER_LS_GROUP : PC_DRAWER_LS_DM, open ? '1' : '0'); } catch { /* ignore */ }
}

export function isPcDrawerEligible(panel, desktop = true) {
  if (!panel || !desktop || isPcCompactMode(panel, true)) return false;
  const cl = panel.classList;
  if (!cl?.contains?.('fx-split') || !cl?.contains?.('fx-in-chat') || cl?.contains?.('fx-pc-mid')) return false;
  const pages = panel.querySelector?.('.fx-thread-pages');
  if (!pages?.querySelector?.('#fx-view-chat.active') || !uiState.currentChatChar) return false;
  return Number(panel.clientWidth || 0) >= PC_DRAWER_MIN_PANEL_W || Number(pages.clientWidth || 0) >= PC_DRAWER_MIN_PAGES_W;
}

export function ensurePcInfoDrawerDom(panel) {
  const pages = panel?.querySelector?.('.fx-thread-pages');
  const doc = panel?.ownerDocument || getHostDoc();
  if (!pages || typeof doc?.createElement !== 'function') return { drawer: null, toggleBtn: null };

  let drawer = pages.querySelector?.('#fx-pc-info-drawer') || null;
  if (!drawer) {
    drawer = doc.createElement('aside');
    drawer.id = 'fx-pc-info-drawer';
    drawer.className = 'fx-pc-info-drawer';
    drawer.setAttribute?.('aria-label', '会话详情');
    const chat = pages.querySelector?.('#fx-view-chat');
    if (chat?.after) chat.after(drawer);
    else pages.appendChild?.(drawer);
  }

  const hdrRight = panel.querySelector?.('.fx-header-right');
  let toggleBtn = hdrRight?.querySelector?.('#fx-chat-drawer-toggle') || panel.querySelector?.('#fx-chat-drawer-toggle') || null;
  if (!toggleBtn && hdrRight) {
    toggleBtn = doc.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.id = 'fx-chat-drawer-toggle';
    toggleBtn.className = 'fx-hdr-icon-btn fx-pc-drawer-toggle';
    toggleBtn.setAttribute?.('data-action', 'pc-info-drawer-toggle');
    toggleBtn.setAttribute?.('title', '展开会话侧边栏');
    toggleBtn.setAttribute?.('aria-label', '展开会话侧边栏');
    toggleBtn.setAttribute?.('aria-expanded', 'false');
    toggleBtn.innerHTML = DRAWER_ICO;
    const more = hdrRight.querySelector?.('#fx-chat-more-btn');
    if (more?.before) more.before(toggleBtn);
    else hdrRight.insertBefore?.(toggleBtn, more || null) || hdrRight.appendChild?.(toggleBtn);
  }
  return { drawer, toggleBtn };
}

const avHtml = (src, name, size, cls, shape = 'circle') =>
  renderAvatarHtml({ src, name, size, shape, imgClass: cls, fallbackClass: `${cls} fx-avatar-fallback` });

function buildGroupHtml(groupId) {
  const group = getFeixunGroups?.()?.[groupId] || {};
  const rawPlayer = getPlayerName?.();
  const player = rawPlayer && rawPlayer !== '{{user}}' ? rawPlayer : '漂泊者';
  const others = (Array.isArray(group.members) ? group.members : []).filter((m) => m && m !== player && m !== rawPlayer);
  const total = 1 + others.length;

  const ownerRow = `<div class="fx-pcd-m is-owner" data-ms="${escHtml(player.toLowerCase())}"><span class="fx-pcd-m-main">${avHtml(getFxUserProfile?.()?.avatar || '', player, 26, 'fx-pcd-av')}<span class="fx-pcd-mn">${escHtml(player)}</span></span><span class="fx-pcd-pill is-owner">群主</span></div>`;
  const rows = others.map((m) => {
    const name = getDisplayName(m);
    const av = fxResolveAvatar(m) || FEIXUN_DB.characters[m]?.avatar || '';
    const reg = getCharRegions(m)?.[0] || '';
    const pill = isCharUnavailableToday(m)
      ? '<span class="fx-pcd-pill is-offline">离线</span>'
      : reg ? `<span class="fx-pcd-pill is-region">${escHtml(reg)}</span>` : '';
    return `<div class="fx-pcd-m is-member" data-ms="${escHtml(`${name} ${m} ${reg}`.trim().toLowerCase())}"><button type="button" class="fx-pcd-m-main" data-drawer-member="${escHtml(m)}" title="查看 ${escHtml(name)} 资料">${avHtml(av, name, 26, 'fx-pcd-av')}<span class="fx-pcd-mn">${escHtml(name)}</span>${pill}</button><button type="button" class="fx-pcd-kick" data-drawer-kick="${escHtml(m)}" title="请出群聊" aria-label="将 ${escHtml(name)} 请出群聊">${KICK_X_SVG}</button></div>`;
  }).join('');

  const filter = total > 6 ? '<input type="text" class="fx-pcd-flt" data-drawer-role="member-filter" placeholder="搜索成员..." autocomplete="off">' : '';
  const inviteBtn = `<button type="button" class="fx-pcd-invite-btn" data-drawer-act="quick-invite" title="邀请新成员" aria-label="邀请新成员">${INVITE_PLUS_SVG}<span>邀请</span></button>`;
  return `<div class="fx-pcd-body is-group">${buildInspectorQuickGridHtml(groupId, true)}<div class="fx-pcd-div"></div><div class="fx-pcd-sec fx-pcd-ms"><div class="fx-pcd-hdr"><span>群聊成员 ${total}</span>${inviteBtn}</div>${filter}<div class="fx-pcd-mlist">${ownerRow}${rows}<div class="fx-pcd-mempty" hidden>未找到匹配成员</div></div></div></div>`;
}

function readLiveRel(panel, charKey) {
  const bar = panel?.querySelector?.('#fx-header-rel-bar');
  if (bar && bar.style?.display !== 'none') {
    const rd = (ax) => {
      const raw = String(bar.querySelector?.(`.fx-rel-chip[data-rel-axis="${ax}"] .fx-rel-val`)?.textContent ?? '').trim();
      if (!raw) return null;
      const n = Number(raw);
      return Number.isFinite(n) ? Math.trunc(n) : null;
    };
    const [fav, trust, intimacy] = [rd('fav'), rd('trust'), rd('intimacy')];
    if (fav !== null && trust !== null && intimacy !== null) return { fav, trust, intimacy };
  }
  const s = getCharRelationSnapshot?.(charKey);
  return s ? { fav: s.fav, trust: s.trust, intimacy: s.intimacy } : null;
}

function buildDmHtml(panel, charKey) {
  const name = getDisplayName(charKey);
  const av = fxResolveAvatar(charKey) || FEIXUN_DB.characters[charKey]?.avatar || '';
  const sig = String(fxResolveSignature(charKey) || '').trim();
  const g = FEIXUN_DB.characters[charKey]?.gender;
  const gBadge = g === '女' ? '<span class="fx-gender-badge is-female">♀ 女</span>' : g === '男' ? '<span class="fx-gender-badge is-male">♂ 男</span>' : '';
  const reg = getCharRegions(charKey)?.[0] || '';
  const badges = [gBadge, reg ? `<span class="fx-pcd-pill is-region">${escHtml(reg)}</span>` : ''].filter(Boolean).join('');
  const rel = readLiveRel(panel, charKey);

  const relSec = rel
    ? `<div class="fx-pcd-div"></div><div class="fx-pcd-sec"><div class="fx-pcd-hdr"><span>三轴关系</span></div><div class="fx-pcd-rel">${[
        ['好感', rel.fav, 'is-fav'], ['信任', rel.trust, 'is-trust'], ['亲密', rel.intimacy, 'is-intimacy'],
      ].map(([l, v, c]) => `<div class="fx-pcd-rr"><span>${l}</span><div class="fx-pcd-rt"><div class="fx-pcd-rf ${c}" style="width:${Math.max(0, Math.min(100, Math.round(Number(v) || 0)))}%"></div></div><b>${escHtml(String(v))}</b></div>`).join('')}</div></div>`
    : '';

  return `<div class="fx-pcd-body is-dm"><div class="fx-pcd-dm">${avHtml(av, name, 56, 'fx-pcd-dav', 'circle')}<div class="fx-pcd-dn">${escHtml(name)}</div>${badges ? `<div class="fx-pcd-db">${badges}</div>` : ''}<div class="fx-pcd-ds${sig ? '' : ' is-empty'}">${escHtml(sig || '暂无个性签名')}</div></div>${relSec}<div class="fx-pcd-div"></div>${buildInspectorQuickGridHtml(charKey, false)}</div>`;
}

export function syncPcInfoDrawer(panel, desktop = true) {
  const pages = panel?.querySelector?.('.fx-thread-pages');
  if (!pages) return false;
  const { drawer, toggleBtn } = ensurePcInfoDrawerDom(panel);
  const eligible = isPcDrawerEligible(panel, desktop);
  const key = eligible ? String(uiState.currentChatChar || '') : '';
  const isGroup = key.startsWith('group_');
  const open = eligible && readDrawerPref(isGroup);

  panel.classList?.toggle?.('fx-pc-drawer-ready', eligible);
  if (eligible) {
    const morePop = panel.querySelector?.('#fx-chat-more-popover');
    morePop?.classList?.remove?.('is-open', 'is-closing');
  }
  pages.classList?.toggle?.('fx-info-drawer-open', open);
  if (drawer) { drawer.inert = !open; drawer.setAttribute?.('aria-hidden', String(!open)); }
  if (toggleBtn) {
    const expanded = Boolean(eligible && open);
    const lbl = expanded ? '收起会话侧边栏' : '展开会话侧边栏';
    toggleBtn.hidden = !eligible;
    toggleBtn.setAttribute?.('aria-expanded', String(expanded));
    toggleBtn.setAttribute?.('title', lbl);
    toggleBtn.setAttribute?.('aria-label', lbl);
    toggleBtn.classList?.toggle?.('is-active', expanded);
  }
  if (open && drawer) {
    const html = isGroup ? buildGroupHtml(key) : buildDmHtml(panel, key);
    if (drawer._fxLastHtml !== html || drawer.dataset?.chatKey !== key) {
      drawer.innerHTML = html;
      drawer._fxLastHtml = html;
      if (drawer.dataset) drawer.dataset.chatKey = key;
    }
  }
  return open;
}

export function bindPcInfoDrawer(store, panel) {
  if (!store || !panel) return;
  const { drawer } = ensurePcInfoDrawerDom(panel);
  if (drawer) bindAvatarFallback(drawer, { disposables: store });

  const refreshDrawer = () => syncPcInfoDrawer(panel, panel.classList?.contains?.('fx-desktop') !== false);
  const unsubGroup = onGroupMutated((gid) => { if (!gid || uiState.currentChatChar === gid) refreshDrawer(); });
  store.add?.(unsubGroup);

  store.listen(panel, 'click', (ev) => {
    const tgl = ev.target?.closest?.('[data-action="pc-info-drawer-toggle"]');
    if (tgl && panel.contains?.(tgl)) {
      ev.stopPropagation?.();
      const desktop = panel.classList?.contains?.('fx-desktop') !== false;
      if (!isPcDrawerEligible(panel, desktop)) return;
      const isGroup = String(uiState.currentChatChar || '').startsWith('group_');
      writeDrawerPref(isGroup, !panel.querySelector?.('.fx-thread-pages')?.classList?.contains?.('fx-info-drawer-open'));
      syncPcInfoDrawer(panel, desktop);
      return;
    }
    const kickBtn = ev.target?.closest?.('[data-drawer-kick]');
    if (kickBtn && panel.contains?.(kickBtn)) {
      ev.stopPropagation?.();
      kickBtn.blur?.();
      const mk = kickBtn.getAttribute?.('data-drawer-kick');
      const ck = String(uiState.currentChatChar || '');
      if (mk && ck.startsWith('group_')) void handleQuickKickMember(ck, mk, { onDone: refreshDrawer });
      return;
    }
    const mBtn = ev.target?.closest?.('[data-drawer-member]');
    if (mBtn && panel.contains?.(mBtn)) {
      mBtn.blur?.();
      const mk = mBtn.getAttribute?.('data-drawer-member');
      if (mk) openCharTagsModal(mk, { onClose: () => { mBtn.blur?.(); refreshDrawer(); } });
      return;
    }
    const aBtn = ev.target?.closest?.('[data-drawer-act]');
    if (aBtn && panel.contains?.(aBtn)) {
      const act = aBtn.getAttribute?.('data-drawer-act');
      void dispatchInspectorAction(panel, act, String(uiState.currentChatChar || ''), { refreshDrawer });
    }
  });

  store.listen(panel, 'input', (ev) => {
    const inp = ev.target?.closest?.('#fx-pc-info-drawer [data-drawer-role="member-filter"]');
    const cur = inp && panel.querySelector?.('#fx-pc-info-drawer');
    if (!cur) return;
    const q = String(inp.value || '').trim().toLowerCase();
    let shown = 0;
    for (const row of cur.querySelectorAll?.('.fx-pcd-m') || []) {
      const ok = !q || String(row.getAttribute?.('data-ms') || '').includes(q);
      row.hidden = !ok;
      if (ok) shown += 1;
    }
    const empty = cur.querySelector?.('.fx-pcd-mempty');
    if (empty) empty.hidden = shown > 0;
  });

  const sizeKey = () => `${Number(panel.clientWidth || 0)}:${Number(panel.querySelector?.('.fx-thread-pages')?.clientWidth || 0)}`;
  let prevKey = sizeKey();
  const syncSize = () => { const next = sizeKey(); if (next !== prevKey) { prevKey = next; refreshDrawer(); } };
  const morphGuard = bindMorphGuard(store, panel, syncSize);
  const onResize = () => (morphGuard.isMorphing() ? morphGuard.defer() : syncSize());
  const hw = getHostWin?.(), RO = hw?.ResizeObserver || globalThis.ResizeObserver;
  if (typeof RO === 'function') { try { const ro = new RO(onResize); ro.observe(panel); store.add?.(() => ro.disconnect()); } catch { /* ignore */ } }
  if (hw?.addEventListener) store.listen(hw, 'resize', onResize);
}
