/**
 * @file bounty-tab-ui.js
 * @description 发现页「地区委托」视图主控（UI Kit 弹窗/空态/芯片栏/头像、DisposableStore 与沉浸滚顶）
 */

import bountyViewHtml from './templates/bounty-view.html';
import { DisposableStore, asElement, escHtml } from '../../../shared/utils/dom.js';
import { formatShellCredits } from '../../../shared/contracts/economy-constants.js';
import { SHELL_CREDIT_ICON_URL, renderShellCreditIconImg } from '../../../shared/contracts/economy-icons.js';
import { fxResolveEmojiRenderSrc } from '../core/emoji-loader.js';
import { getHostDoc, getHostWin, getJQ } from '../core/host-env.js';
import { uiHooks, uiState } from '../core/state.js';
import { fxResolveAvatar, isPostludeModeActive } from '../core/time-quote.js';
import { getPlayerBalance } from '../core/economy-wallet.js';
import { formatBonusItemLabel, getActiveBounties, getBountyConfig, getBountyStore } from '../core/bounty-store.js';
import {
  BOUNTY_REGION_OPTIONS, abandonBounty, acceptBounty, claimBountyReward,
  fillBountyActionToChatInput, hasPendingBountyTask, refreshLocalBounties, resolveBountyRegionContext,
} from '../core/bounty-engine.js';
import { closeModal, closeSheet, confirmDialog, openModal, openSheet } from './kit/dialog.js';
import { bindRefreshCountSlider, buildRefreshCountSliderHtml, readRefreshCountFrom } from './kit/settings-form.js';
import { showToast } from './kit/toast.js';
import { bindHorizontalDragScroll } from './kit/gestures.js';
import { bindAvatarFallback, renderAvatarHtml } from './kit/avatar-media.js';
import { renderChipBar, renderEmptyState, syncChipBarOverflow } from './kit/list-widgets.js';
import { closeAllHdrPopovers } from './kit/overlay.js';
import { createImmersiveScrollController } from './kit/media.js';
import { handleHeaderBack, syncHeaderAndViews } from './shell-layout.js';
import { openBountyDigestModal } from './bounty-settings-ui.js';

let activeBountyTab = 'available';
let selectedRegionOpt = 'current';
let dockExpanded = false;
let dockScrollLeft = 0;
let lastBountySig = '';
let [fallbackStore, activeStore, refreshSliderHandle] = [null, null, null];
let dockRaf = 0;

const BOUNTY_BADGE_MAP = {
  available: '<span class="fx-bty-badge is-available">可接取</span>',
  active: '<span class="fx-bty-badge is-active">进行中</span>',
  ready_to_claim: '<span class="fx-bty-badge is-ready">待领赏</span>',
  completed: '<span class="fx-bty-badge is-done">已结清</span>',
};

const syncBountyScrollHeader = createImmersiveScrollController({
  scrollSel: '#fx-bty-scroll',
  scrolledClass: 'fx-forum-scrolled',
  enterTop: 28,
  exitTop: 10,
  forceTop: 24,
  isViewActive: () =>
    uiState.activeRootTab === 'discover' &&
    uiState.activeDiscoverSubView === 'bounty' &&
    !uiState.activeOverlayView,
});

export function openBountySubView(opts = {}) {
  uiState.activeOverlayView = null;
  uiState.activeRootTab = 'discover';
  uiState.activeDiscoverSubView = 'bounty';
  syncHeaderAndViews({ ...(opts?.push ? { push: true } : {}), ...(opts?.root ? { root: true } : {}) });
}

const BOUNTY_GIFT_SVG = '<svg class="fx-bty-bonus-ico" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/><path d="M7.5 8a2.5 2.5 0 0 1 0-5C10 3 12 8 12 8s2-5 4.5-5a2.5 2.5 0 0 1 0 5"/></svg>';
const BOUNTY_ASSET_SVG = '<svg class="fx-bty-bonus-ico" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 10.5L12 3l9 7.5"/><path d="M5 10v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V10"/></svg>';

function renderBonusChipHtml(it, withTitle = false) {
  const raw = formatBonusItemLabel(it);
  if (!raw) return '';
  const ico = it?.target === 'asset' || raw.startsWith('🏠') ? BOUNTY_ASSET_SVG : BOUNTY_GIFT_SVG;
  const text = raw.replace(/^(?:🎁|🏠)\s*/, '');
  const titleAttr = withTitle ? ` title="${escHtml(it.desc || '')}"` : '';
  return `<span class="fx-bty-bonus-chip"${titleAttr}>${ico}<span>${escHtml(text)}</span></span>`;
}

function buildBountyCardHtml(b) {
  const av = b.issuerCharKey ? fxResolveAvatar(b.issuerCharKey) : '';
  const avHtml = renderAvatarHtml({
    src: av, name: b.issuerName || '委', fallbackChar: '委', size: 26, shape: 'circle',
    imgClass: 'fx-bty-av', fallbackClass: 'fx-bty-av-fallback', lazy: true,
  });
  const creditSrc = fxResolveEmojiRenderSrc(SHELL_CREDIT_ICON_URL);
  const bonusTags = Array.isArray(b.bonusItems) && b.bonusItems.length
    ? `<div class="fx-bty-bonus-tags">${b.bonusItems.map((it) => renderBonusChipHtml(it)).filter(Boolean).join('')}</div>`
    : '';
  return (
    `<div class="fx-bty-card" data-bounty-open="${escHtml(b.id)}">` +
      `<div class="fx-bty-card-top"><div class="fx-bty-card-issuer">${avHtml}<span class="fx-bty-title">${escHtml(b.title)}</span></div>${BOUNTY_BADGE_MAP[b.status] || ''}</div>` +
      `<div class="fx-bty-meta"><span>#${escHtml(b.id)} · ${escHtml(b.issuerName)} · ${escHtml(b.location)}</span>` +
        `<span class="fx-bty-reward">${renderShellCreditIconImg(14, creditSrc)}<span>${escHtml(formatShellCredits(b.reward))}</span></span></div>` +
      `${bonusTags}<div class="fx-bty-desc">${escHtml(b.summary)}</div></div>`
  );
}

function buildDetailFooterAndTruth(b) {
  if (b.status === 'available') {
    return {
      footerHtml: '<button type="button" class="fx-btn" data-dialog-close="1">关闭</button><button type="button" class="fx-btn fx-btn-primary" id="fx-bty-accept" data-action="accept">接取委托</button>',
      truthBlockHtml: '',
    };
  }
  if (b.status === 'active' || b.status === 'ready_to_claim') {
    const claimBtn = b.status === 'ready_to_claim'
      ? '<button type="button" class="fx-btn fx-btn-primary" id="fx-bty-claim" data-action="claim">领取报酬</button>'
      : '<button type="button" class="fx-btn" id="fx-bty-claim-manual" data-action="claim-manual">已完成，领取报酬</button>';
    const chatBtn = b.issuerCharKey ? '<button type="button" class="fx-btn" id="fx-bty-chat" data-action="chat">联系委托人</button>' : '';
    return {
      footerHtml: `<div class="fx-bty-detail-ops"><button type="button" class="fx-btn fx-btn-primary fx-bty-flex-1" id="fx-bty-fill" data-action="fill">填入输入框</button>${chatBtn}${claimBtn}<button type="button" class="fx-btn fx-bty-btn-danger" id="fx-bty-abandon" data-action="abandon">放弃</button></div>`,
      truthBlockHtml: '',
    };
  }
  let truthBlockHtml = '';
  if (b.status === 'completed' && b.outline) {
    const stagesHtml = Array.isArray(b.outline.stages) && b.outline.stages.length
      ? b.outline.stages.map((st, idx) => `<div class="fx-bty-stage-row"><b>阶段${st.step || idx + 1} · ${escHtml(st.name || '')}：</b>${escHtml(st.goal || '')}</div>`).join('')
      : `${b.outline.twist ? `<div class="fx-bty-stage-row"><b>过程波折：</b>${escHtml(b.outline.twist)}</div>` : ''}${b.outline.endings ? `<div class="fx-bty-stage-row"><b>结局与抉择：</b>${escHtml(b.outline.endings)}</div>` : ''}`;
    truthBlockHtml =
      `<button type="button" class="fx-btn fx-bty-full-btn" id="fx-bty-truth-toggle" data-action="toggle-truth">查看幕后大纲与分支</button>` +
      `<div class="fx-bty-truth-box" id="fx-bty-truth-box"><div><b>幕后原委：</b>${escHtml(b.outline.truth || '-')}</div>${stagesHtml}</div>`;
  }
  return { footerHtml: '<button type="button" class="fx-btn" data-dialog-close="1">关闭</button>', truthBlockHtml };
}

function openBountyDetailModal(bountyId) {
  const b = getBountyStore().items.find((x) => x && x.id === bountyId);
  if (!b) return;
  const av = b.issuerCharKey ? fxResolveAvatar(b.issuerCharKey) : '';
  const creditSrc = fxResolveEmojiRenderSrc(SHELL_CREDIT_ICON_URL);
  const { footerHtml, truthBlockHtml } = buildDetailFooterAndTruth(b);
  const avHtml = renderAvatarHtml({
    src: av, name: b.issuerName || '委', fallbackChar: '委', size: 42, shape: 'circle',
    imgClass: 'fx-bty-detail-av', fallbackClass: 'fx-bty-av-fallback',
  });
  const bonusRowHtml = Array.isArray(b.bonusItems) && b.bonusItems.length
    ? `<div class="fx-bty-detail-meta-row fx-bty-row-top"><span class="fx-bty-detail-meta-lbl">附赠酬谢</span><div class="fx-bty-bonus-tags fx-bty-bonus-right">${b.bonusItems.map((it) => renderBonusChipHtml(it, true)).filter(Boolean).join('')}</div></div>`
    : '';
  const bodyHtml =
    `<div class="fx-bty-detail-body">` +
      `<div class="fx-bty-detail-head">${avHtml}<div class="fx-bty-detail-head-meta">` +
        `<div class="fx-bty-detail-title-row"><span class="fx-bty-detail-title">${escHtml(b.title)}</span>${BOUNTY_BADGE_MAP[b.status] || ''}</div>` +
        `<div class="fx-bty-detail-sub">#${escHtml(b.id)} · ${escHtml(b.issuerName)}</div></div></div>` +
      `<div class="fx-bty-detail-meta-card">` +
        `<div class="fx-bty-detail-meta-row"><span class="fx-bty-detail-meta-lbl">委托地点</span><span class="fx-bty-detail-meta-val">${escHtml(b.location)}</span></div>` +
        `<div class="fx-bty-detail-meta-row"><span class="fx-bty-detail-meta-lbl">委托报酬</span><span class="fx-bty-detail-reward">${renderShellCreditIconImg(16, creditSrc)}<span>${escHtml(formatShellCredits(b.reward))} 贝币</span></span></div>` +
        `${bonusRowHtml}</div>` +
      `<div><div class="fx-bty-detail-sec-lbl">委托内容</div><div class="fx-bty-detail-box">${escHtml(b.summary)}</div></div>` +
      `<div><div class="fx-bty-detail-sec-lbl">交付方式</div><div class="fx-bty-detail-deliv">${escHtml(b.delivery)}</div></div>` +
      `${b.completedNote ? `<div class="fx-bty-done-note"><b>完成情况：</b>${escHtml(b.completedNote)}</div>` : ''}${truthBlockHtml}</div>`;

  const modalStore = new DisposableStore();
  const handle = openModal({ id: 'fx-bounty-detail-modal', title: '委托详情', bodyHtml, footerHtml, onClose: () => modalStore.dispose() });
  if (!handle?.el) return;

  modalStore.delegateActions(handle.el, 'click', {
    accept: async () => { if (await acceptBounty(b.id)) closeModal('fx-bounty-detail-modal'); },
    fill: () => { fillBountyActionToChatInput(b.id); closeModal('fx-bounty-detail-modal'); },
    chat: () => {
      closeModal('fx-bounty-detail-modal');
      if (b.issuerCharKey) { uiState.chatReturnTarget = { type: 'bounty' }; uiHooks.openChat?.(b.issuerCharKey, { push: true }); }
    },
    claim: async () => { if (await claimBountyReward(b.id, { manual: false })) closeModal('fx-bounty-detail-modal'); },
    'claim-manual': async () => {
      const ok = await confirmDialog({
        title: '确认领取报酬',
        message: `如果剧情里已经完成了该委托但未自动结算，确认直接领取报酬 ${formatShellCredits(b.reward)} 贝币吗？`,
      });
      if (ok && (await claimBountyReward(b.id, { manual: true }))) closeModal('fx-bounty-detail-modal');
    },
    abandon: async () => {
      if (!(await confirmDialog({ title: '放弃委托', message: `确定放弃委托「${b.title}」？`, danger: true }))) return;
      await abandonBounty(b.id);
      closeModal('fx-bounty-detail-modal');
    },
    'toggle-truth': () => { handle.el.querySelector('#fx-bty-truth-box')?.classList?.toggle('is-open'); },
  });
}

function scheduleDockOverflowSync(scrollEl, expandBtnEl) {
  const hw = getHostWin();
  const raf = hw?.requestAnimationFrame || globalThis.requestAnimationFrame;
  const caf = hw?.cancelAnimationFrame || globalThis.cancelAnimationFrame;
  if (dockRaf) { try { caf?.(dockRaf); } catch { /* ignore */ } dockRaf = 0; }
  const run = () => {
    dockRaf = 0;
    syncChipBarOverflow(scrollEl, expandBtnEl, { expanded: dockExpanded, scrollLeft: dockScrollLeft });
  };
  if (typeof raf === 'function') dockRaf = raf(run);
  else run();
}

function syncBountyDockBar(viewEl) {
  const dockHost = viewEl.querySelector('#fx-bty-dock-host');
  if (!dockHost) return;
  let scrollEl = dockHost.querySelector('.fx-chip-scroll');
  if (!scrollEl) {
    dockHost.innerHTML = renderChipBar({
      id: 'fx-bty-dock-bar',
      barClass: 'fx-bty-dock-bar',
      items: BOUNTY_REGION_OPTIONS.map((o) => ({ id: o.id, label: o.label })),
      activeId: selectedRegionOpt,
      action: 'select-region',
      idAttr: 'data-bty-region',
      chipClass: 'fx-bty-dock-pill',
      activeClass: 'is-on',
      expandBtn: true,
      expanded: dockExpanded,
      expandAction: 'toggle-dock',
      expandTitle: dockExpanded ? '收起地区列表' : '展开全部地区',
    });
    scrollEl = dockHost.querySelector('.fx-chip-scroll');
    if (scrollEl) {
      bindHorizontalDragScroll(scrollEl, {
        disposables: activeStore,
        onScroll: (sl) => { dockScrollLeft = sl; },
      });
    }
  } else {
    dockHost.querySelector('#fx-bty-dock-bar')?.classList?.toggle('is-expanded', dockExpanded);
    dockHost.querySelectorAll('[data-bty-region]').forEach((btn) => {
      btn.classList?.toggle('is-on', btn.getAttribute('data-bty-region') === selectedRegionOpt);
    });
  }
  const expBtn = dockHost.querySelector('.fx-chip-expand');
  if (expBtn) {
    expBtn.setAttribute('title', dockExpanded ? '收起地区列表' : '展开全部地区');
    expBtn.setAttribute('aria-expanded', dockExpanded ? 'true' : 'false');
  }
  scheduleDockOverflowSync(scrollEl, expBtn);
}

export function renderBountyView() {
  const p$ = getJQ();
  if (!p$) return;
  const $v = p$('#fx-view-bounty');
  if (!$v.length) return;

  const store = getBountyStore();
  const ctx = resolveBountyRegionContext(selectedRegionOpt);
  const bal = getPlayerBalance();
  const postlude = isPostludeModeActive();
  const pending = hasPendingBountyTask();
  const maxActive = getBountyConfig().max_active_bounties || 3;
  const itemsSig = (store.items || []).map((b) => `${b?.id}:${b?.status}:${b?.reward}:${b?.location}:${b?.completedNote?.length || 0}`).join('|');
  const bountySig = `${activeBountyTab}|${selectedRegionOpt}|${ctx.regionId}:${ctx.exactLocation}:${ctx.optionId}|${bal}|${postlude ? 1 : 0}|${pending ? 1 : 0}|${maxActive}|${uiState.bountyStatusText || ''}|${store.lastLocation || ''}|${store.lastOptionId || ''}|${(store.notices || []).join('\x01')}|${itemsSig}`;
  if (bountySig === lastBountySig && p$('#fx-bty-list')[0]?.children?.length > 0) {
    syncBountyScrollHeader(true);
    return;
  }

  const atmoKey = ['huanglong', 'rinascita', 'lahai', 'blackshores'].includes(ctx.regionId) ? ctx.regionId : 'all';
  $v.attr('data-region', atmoKey);
  $v.find('[data-bty-atmo]').removeClass('is-active');
  $v.find(`[data-bty-atmo="${atmoKey}"]`).addClass('is-active');

  const activeList = getActiveBounties(store);
  const availableList = store.items.filter((b) => b && b.status === 'available');
  const completedList = store.items.filter((b) => b && b.status === 'completed');
  const curList = activeBountyTab === 'active' ? activeList : activeBountyTab === 'completed' ? completedList : availableList;

  p$('#fx-bty-loc-name').text(ctx.exactLocation);
  const balSrc = fxResolveEmojiRenderSrc(SHELL_CREDIT_ICON_URL);
  p$('#fx-bty-bal-pill').html(`${renderShellCreditIconImg(14, balSrc)}<span>${escHtml(formatShellCredits(bal))}</span>`);
  syncBountyDockBar($v[0]);

  const selectedLabel = BOUNTY_REGION_OPTIONS.find((o) => o.id === selectedRegionOpt)?.label || ctx.exactLocation;
  const mismatch =
    activeBountyTab === 'available' && availableList.length > 0 && store.lastLocation &&
    ((selectedRegionOpt !== 'current' && store.lastOptionId && store.lastOptionId !== selectedRegionOpt) ||
      (selectedRegionOpt === 'current' && store.lastOptionId && store.lastOptionId !== ctx.optionId));
  if (mismatch) {
    p$('#fx-bty-switch-hint').text(`当前列表为「${store.lastLocation}」委托，点击刷新按钮可获取「${selectedLabel}」委托`).show();
  } else {
    p$('#fx-bty-switch-hint').hide().empty();
  }

  p$('#fx-bty-postlude-mask').css('display', postlude ? 'none' : 'flex');
  p$('#fx-bty-seg').html(
    `<button type="button" class="fx-bty-seg-btn${activeBountyTab === 'available' ? ' is-on' : ''}" data-bty-tab="available">可接取 (${availableList.length})</button>` +
    `<button type="button" class="fx-bty-seg-btn${activeBountyTab === 'active' ? ' is-on' : ''}" data-bty-tab="active">进行中 (${activeList.length}/${maxActive})</button>` +
    `<button type="button" class="fx-bty-seg-btn${activeBountyTab === 'completed' ? ' is-on' : ''}" data-bty-tab="completed">已完成 (${completedList.length})</button>`
  );

  p$('#fx-bty-fab-refresh').toggleClass('is-spinning', pending);
  if (uiState.bountyStatusText) {
    p$('#fx-bty-status').html(`<i class="fa-solid fa-spinner fa-spin"></i><span>${escHtml(uiState.bountyStatusText)}</span>`).show();
  } else {
    p$('#fx-bty-status').hide().empty();
  }

  const noticesHtml = activeBountyTab === 'available' && store.notices.length > 0
    ? `<div class="fx-bty-notice"><div class="fx-bty-notice-hdr">当地告示</div>${store.notices.map((n) => `<div>· ${escHtml(n)}</div>`).join('')}</div>`
    : '';
  p$('#fx-bty-notices').html(noticesHtml);

  const emptyDesc = activeBountyTab === 'available' ? '当前暂无委托，点击刷新按钮获取当地委托' : activeBountyTab === 'active' ? '暂无进行中的委托' : '暂无已完成委托';
  p$('#fx-bty-list').html(curList.length ? curList.map(buildBountyCardHtml).join('') : renderEmptyState({ desc: emptyDesc }));
  lastBountySig = bountySig;
  syncBountyScrollHeader(true);
}

export function mountAndBindBountyUI(disposables = null) {
  const p$ = getJQ();
  const doc = getHostDoc();
  if (!p$ || !doc) return;

  if (!disposables?.add) {
    if (fallbackStore) fallbackStore.dispose();
    fallbackStore = new DisposableStore();
  }
  const store = disposables?.add ? disposables : fallbackStore;
  activeStore = store;
  const hw = getHostWin();
  store.add(() => {
    lastBountySig = '';
    refreshSliderHandle?.dispose?.();
    refreshSliderHandle = null;
    if (activeStore === store) activeStore = null;
    if (dockRaf) { try { (hw?.cancelAnimationFrame || globalThis.cancelAnimationFrame)?.(dockRaf); } catch { /* ignore */ } dockRaf = 0; }
  });

  const holder = doc.createElement('div');
  holder.innerHTML = bountyViewHtml;
  const tplDiscoverCell = holder.querySelector('#fx-tpl-bounty-discover-cell');
  const tplHdrBtns = holder.querySelector('#fx-tpl-bounty-hdr-btns');
  const tplPopover = holder.querySelector('#fx-tpl-bounty-popover');
  const tplViews = holder.querySelector('#fx-tpl-bounty-views');

  if (tplDiscoverCell) {
    p$('#fx-view-discover .fx-discover-empty').remove();
    const $list = p$('#fx-view-discover .fx-discover-list');
    if ($list.length) $list.append(tplDiscoverCell.innerHTML);
    else p$('#fx-view-discover').append(`<div class="fx-discover-list">${tplDiscoverCell.innerHTML}</div>`);
  }
  if (tplHdrBtns) p$('#fx-float-close-btn').before(tplHdrBtns.innerHTML);
  if (tplPopover) p$('.fx-header-main').append(tplPopover.innerHTML);
  if (tplViews) p$('#fx-bottom-tabs').before(tplViews.innerHTML);
  p$('#fx-view-set-bounty').attr('data-theme', p$('#fx-main-panel').attr('data-theme') || 'light');

  const bindClick = (sel, fn) => { const el = doc.querySelector(sel); if (el) store.listen(el, 'click', fn); };
  bindClick('#fx-discover-open-bounty', () => openBountySubView());
  bindClick('#fx-bty-pop-digest', () => { closeAllHdrPopovers(); openBountyDigestModal(); });
  bindClick('#fx-bty-pop-settings', () => { closeAllHdrPopovers(); uiHooks.openBountySettingsView(); });
  bindClick('#fx-bty-mask-back-btn', () => handleHeaderBack());

  const scrollEl = doc.getElementById('fx-bty-scroll');
  if (scrollEl) store.listen(scrollEl, 'scroll', () => syncBountyScrollHeader(false), { passive: true });

  const viewEl = doc.getElementById('fx-view-bounty');
  if (!viewEl) return;
  bindAvatarFallback(viewEl, { disposables: store, defaultFallbackClass: 'fx-bty-av-fallback' });
  store.delegateActions(viewEl, 'click', {
    'select-region': (_ev, btn) => {
      const dockScrollEl = viewEl.querySelector('#fx-bty-dock-bar .fx-chip-scroll');
      if (dockScrollEl) dockScrollLeft = dockScrollEl.scrollLeft;
      selectedRegionOpt = btn.getAttribute('data-bty-region') || 'current';
      renderBountyView();
    },
    'toggle-dock': () => {
      dockExpanded = !dockExpanded;
      syncBountyDockBar(viewEl);
    },
  });
  const openBountyRefreshSheet = () => {
    if (!isPostludeModeActive()) { showToast('地区委托仅在后日谈模式下可用', { type: 'info' }); return; }
    if (hasPendingBountyTask()) { showToast('地区委托正在刷新中，请稍候...', { type: 'info' }); return; }
    const ctx = resolveBountyRegionContext(selectedRegionOpt);
    const label = selectedRegionOpt !== 'current'
      ? (BOUNTY_REGION_OPTIONS.find((o) => o.id === selectedRegionOpt)?.label || ctx.exactLocation) : ctx.exactLocation;
    p$('#fx-bty-refresh-loc').text(label);
    const def = getBountyConfig().bounties_per_refresh;
    const slotEl = doc.getElementById('fx-bty-refresh-count-slot');
    if (slotEl) {
      slotEl.innerHTML = buildRefreshCountSliderHtml({ id: 'fx-bty-refresh-count', label: '本次刷新委托数', min: 1, max: 6, value: def });
      refreshSliderHandle?.dispose?.();
      refreshSliderHandle = bindRefreshCountSlider(slotEl, { min: 1, max: 6, defaultValue: def, disposables: store });
    }
    openSheet('#fx-bty-refresh-sheet', { disposables: store });
  };
  bindClick('#fx-bty-refresh-confirm', () => {
    const count = readRefreshCountFrom(doc.getElementById('fx-bty-refresh-sheet'), { min: 1, max: 6, fallback: getBountyConfig().bounties_per_refresh });
    closeSheet('#fx-bty-refresh-sheet');
    refreshLocalBounties(selectedRegionOpt, { count }).catch(() => {});
  });

  store.listen(viewEl, 'click', (ev) => {
    const t = asElement(ev.target);
    if (!t) return;
    const tabBtn = t.closest('[data-bty-tab]');
    if (tabBtn) { activeBountyTab = tabBtn.getAttribute('data-bty-tab') || 'available'; renderBountyView(); return; }
    if (t.closest('#fx-bty-fab-refresh')) { openBountyRefreshSheet(); return; }
    const card = t.closest('[data-bounty-open]');
    const id = card?.getAttribute('data-bounty-open');
    if (id) openBountyDetailModal(id);
  });
}
