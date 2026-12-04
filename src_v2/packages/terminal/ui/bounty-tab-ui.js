/**
 * @file bounty-tab-ui.js
 * @description 发现页「地区委托」视图主控（完全复用发现页原生入口、论坛柔光沉浸天幕、滚顶吸顶、右上角菜单与悬浮刷新球）
 */

import bountyViewHtml from './templates/bounty-view.html';
import { escHtml } from '../../../shared/utils/dom.js';
import { formatShellCredits } from '../../../shared/contracts/economy-constants.js';
import { SHELL_CREDIT_ICON_URL, renderShellCreditIconImg } from '../../../shared/contracts/economy-icons.js';
import { fxResolveEmojiRenderSrc } from '../core/emoji-loader.js';
import { getHostDoc, getHostWin, getJQ, hostConfirm, notify } from '../core/host-env.js';
import { uiHooks, uiState } from '../core/state.js';
import { fxResolveAvatar } from '../core/time-quote.js';
import { getPlayerBalance } from '../core/economy-wallet.js';
import {
  MAX_ACTIVE_BOUNTIES,
  getActiveBounties,
  getBountyConfig,
  getBountyStore,
  saveBountyConfig,
} from '../core/bounty-store.js';
import {
  BOUNTY_REGION_OPTIONS,
  abandonBounty,
  acceptBounty,
  claimBountyReward,
  fillBountyActionToChatInput,
  hasPendingBountyTask,
  refreshLocalBounties,
  resolveBountyRegionContext,
} from '../core/bounty-engine.js';
import { syncMomentsToWorldbookIfNeeded } from '../core/worldbook-sync.js';
import { closeAllHdrPopovers, closeFxModal, createDynamicModal } from './kit/overlay.js';
import { createImmersiveScrollController, syncPanelHeaderHeight } from './kit/media.js';
import { syncHeaderAndViews } from './shell-layout.js';

let activeBountyTab = 'available';
let selectedRegionOpt = 'current';
let dockExpanded = false;
let dockScrollLeft = 0;

function syncBountyDockOverflow() {
  const p$ = getJQ();
  if (!p$) return;
  const dockEl = p$('#fx-bty-dock')[0];
  const btnEl = p$('#fx-bty-dock-expand-btn')[0];
  if (!dockEl || !btnEl) return;
  if (dockExpanded) {
    btnEl.style.display = 'inline-flex';
    return;
  }
  if (dockScrollLeft > 0) dockEl.scrollLeft = dockScrollLeft;
  const overflows = dockEl.scrollWidth > dockEl.clientWidth + 4;
  btnEl.style.display = overflows ? 'inline-flex' : 'none';
}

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

export function openBountySubView() {
  uiState.activeOverlayView = null;
  uiState.activeRootTab = 'discover';
  uiState.activeDiscoverSubView = 'bounty';
  syncHeaderAndViews();
}

function buildBountyCardHtml(b) {
  const av = b.issuerCharKey ? fxResolveAvatar(b.issuerCharKey) : '';
  const avHtml = av
    ? `<img class="fx-bty-av" src="${escHtml(av)}" alt="">`
    : `<span class="fx-bty-av-fallback">${escHtml((b.issuerName || '委').slice(0, 1))}</span>`;
  const creditSrc = fxResolveEmojiRenderSrc(SHELL_CREDIT_ICON_URL);
  return `
    <div class="fx-bty-card" data-bounty-open="${escHtml(b.id)}">
      <div class="fx-bty-card-top">
        <div class="fx-bty-card-issuer">
          ${avHtml}
          <span class="fx-bty-title">${escHtml(b.title)}</span>
        </div>
        ${BOUNTY_BADGE_MAP[b.status] || ''}
      </div>
      <div class="fx-bty-meta">
        <span>#${escHtml(b.id)} · ${escHtml(b.issuerName)} · ${escHtml(b.location)}</span>
        <span class="fx-bty-reward">${renderShellCreditIconImg(14, creditSrc)}<span>${escHtml(formatShellCredits(b.reward))}</span></span>
      </div>
      <div class="fx-bty-desc">${escHtml(b.summary)}</div>
    </div>`;
}

function openBountySettingsModal() {
  const p$ = getJQ();
  if (!p$) return;
  const cfg = getBountyConfig();
  const bodyHtml = `
    <div class="fx-bty-set-form">
      <label class="fx-bty-set-row">
        <span>同步进行中委托至世界书</span>
        <label class="fx-toggle"><input type="checkbox" id="fx-bty-sync-on"${cfg.sync_to_mainline ? ' checked' : ''}><span class="fx-slider"></span></label>
      </label>
      <label class="fx-bty-set-row">
        <span>世界书注入深度 (0~20)</span>
        <input type="number" min="0" max="20" id="fx-bty-sync-depth" class="fx-bty-set-input" value="${cfg.sync_depth}">
      </label>
      <label class="fx-bty-set-row">
        <span>每次刷新委托数量 (3~5)</span>
        <input type="number" min="3" max="5" id="fx-bty-count" class="fx-bty-set-input" value="${cfg.bounties_per_refresh}">
      </label>
    </div>`;
  const footerHtml = `<button type="button" class="fx-btn" data-close-fx-modal="1">取消</button><button type="button" class="fx-btn fx-btn-primary" id="fx-bty-set-save">保存</button>`;
  const $m = createDynamicModal({ id: 'fx-bty-settings-modal', title: '委托设置', bodyHtml, footerHtml });
  if (!$m) return;
  $m.find('#fx-bty-set-save').on('click', async () => {
    await saveBountyConfig({
      sync_to_mainline: $m.find('#fx-bty-sync-on').is(':checked'),
      sync_depth: Number($m.find('#fx-bty-sync-depth').val()),
      bounties_per_refresh: Number($m.find('#fx-bty-count').val()),
    });
    await syncMomentsToWorldbookIfNeeded();
    closeFxModal($m, { remove: true });
    notify('success', '委托设置已保存');
  });
}

function openBountyDetailModal(bountyId) {
  const p$ = getJQ();
  if (!p$) return;
  const b = getBountyStore().items.find((x) => x && x.id === bountyId);
  if (!b) return;

  const av = b.issuerCharKey ? fxResolveAvatar(b.issuerCharKey) : '';
  const isCompleted = b.status === 'completed';
  const creditSrc = fxResolveEmojiRenderSrc(SHELL_CREDIT_ICON_URL);

  let footerHtml = '';
  let truthBlockHtml = '';
  if (b.status === 'available') {
    footerHtml = `<button type="button" class="fx-btn" data-close-fx-modal="1">关闭</button><button type="button" class="fx-btn fx-btn-primary" id="fx-bty-accept">接取委托</button>`;
  } else if (b.status === 'active' || b.status === 'ready_to_claim') {
    const claimBtn =
      b.status === 'ready_to_claim'
        ? `<button type="button" class="fx-btn fx-btn-primary" id="fx-bty-claim">领取报酬</button>`
        : `<button type="button" class="fx-btn" id="fx-bty-claim-manual">已完成，领取报酬</button>`;
    const chatBtn = b.issuerCharKey ? `<button type="button" class="fx-btn" id="fx-bty-chat">联系委托人</button>` : '';
    footerHtml = `
      <div class="fx-bty-detail-ops">
        <button type="button" class="fx-btn fx-btn-primary" id="fx-bty-fill" style="flex:1;">填入输入框</button>
        ${chatBtn}
        ${claimBtn}
        <button type="button" class="fx-btn fx-bty-btn-danger" id="fx-bty-abandon">放弃</button>
      </div>`;
  } else {
    footerHtml = `<button type="button" class="fx-btn" data-close-fx-modal="1">关闭</button>`;
    if (isCompleted && b.outline) {
      truthBlockHtml = `
        <button type="button" class="fx-btn" id="fx-bty-truth-toggle" style="width:100%;">查看幕后大纲与分支</button>
        <div class="fx-bty-truth-box" id="fx-bty-truth-box">
          <div><b>真相与边界：</b>${escHtml(b.outline.truth || '-')}</div>
          ${b.outline.twist ? `<div style="margin-top:4px;"><b>过程波折：</b>${escHtml(b.outline.twist)}</div>` : ''}
          ${b.outline.endings ? `<div style="margin-top:4px;"><b>结局与抉择：</b>${escHtml(b.outline.endings)}</div>` : ''}
        </div>`;
    }
  }

  const bodyHtml = `
    <div class="fx-bty-detail-body">
      <div class="fx-bty-detail-head">
        ${av ? `<img src="${escHtml(av)}" alt="">` : `<span class="fx-bty-av-fallback" style="width:42px;height:42px;font-size:16px;">${escHtml((b.issuerName || '委').slice(0, 1))}</span>`}
        <div style="min-width:0;flex:1;">
          <div class="fx-bty-detail-title-row">
            <span class="fx-bty-detail-title">${escHtml(b.title)}</span>
            ${BOUNTY_BADGE_MAP[b.status] || ''}
          </div>
          <div class="fx-bty-detail-sub">#${escHtml(b.id)} · ${escHtml(b.issuerName)}</div>
        </div>
      </div>
      <div class="fx-bty-detail-meta-card">
        <div class="fx-bty-detail-meta-row">
          <span class="fx-bty-detail-meta-lbl">委托地点</span>
          <span class="fx-bty-detail-meta-val">${escHtml(b.location)}</span>
        </div>
        <div class="fx-bty-detail-meta-row">
          <span class="fx-bty-detail-meta-lbl">委托报酬</span>
          <span class="fx-bty-detail-reward">${renderShellCreditIconImg(16, creditSrc)}<span>${escHtml(formatShellCredits(b.reward))} 贝币</span></span>
        </div>
      </div>
      <div>
        <div class="fx-bty-detail-sec-lbl">委托内容</div>
        <div class="fx-bty-detail-box">${escHtml(b.summary)}</div>
      </div>
      <div>
        <div class="fx-bty-detail-sec-lbl">交付方式</div>
        <div class="fx-bty-detail-deliv">${escHtml(b.delivery)}</div>
      </div>
      ${b.completedNote ? `<div style="font-size:12px;color:#059669;line-height:1.5;"><b>完成情况：</b>${escHtml(b.completedNote)}</div>` : ''}
      ${truthBlockHtml}
    </div>`;

  const $m = createDynamicModal({
    id: 'fx-bounty-detail-modal',
    title: '委托详情',
    bodyHtml,
    footerHtml,
  });
  if (!$m) return;

  $m.find('#fx-bty-accept').on('click', async () => {
    if (await acceptBounty(b.id)) closeFxModal($m, { remove: true });
  });
  $m.find('#fx-bty-fill').on('click', () => {
    fillBountyActionToChatInput(b.id);
    closeFxModal($m, { remove: true });
  });
  $m.find('#fx-bty-chat').on('click', () => {
    closeFxModal($m, { remove: true });
    if (b.issuerCharKey) {
      uiState.chatReturnTarget = { type: 'bounty' };
      uiHooks.openChat?.(b.issuerCharKey);
    }
  });
  $m.find('#fx-bty-claim').on('click', async () => {
    if (await claimBountyReward(b.id, { manual: false })) closeFxModal($m, { remove: true });
  });
  $m.find('#fx-bty-claim-manual').on('click', async () => {
    if (!(await hostConfirm(`如果剧情里已经完成了该委托但未自动结算，确认直接领取报酬 ${formatShellCredits(b.reward)} 贝币吗？`))) return;
    if (await claimBountyReward(b.id, { manual: true })) closeFxModal($m, { remove: true });
  });
  $m.find('#fx-bty-abandon').on('click', async () => {
    if (!(await hostConfirm(`确定放弃委托「${b.title}」？`))) return;
    await abandonBounty(b.id);
    closeFxModal($m, { remove: true });
  });
  $m.find('#fx-bty-truth-toggle').on('click', () => {
    $m.find('#fx-bty-truth-box').toggle();
  });
}

export function renderBountyView() {
  const p$ = getJQ();
  if (!p$) return;
  const $v = p$('#fx-view-bounty');
  if (!$v.length) return;

  syncPanelHeaderHeight();
  const store = getBountyStore();
  const ctx = resolveBountyRegionContext(selectedRegionOpt);
  const atmoKey = ['huanglong', 'rinascita', 'lahai', 'blackshores'].includes(ctx.regionId) ? ctx.regionId : 'all';
  $v.attr('data-region', atmoKey);
  $v.find('[data-bty-atmo]').removeClass('is-active');
  $v.find(`[data-bty-atmo="${atmoKey}"]`).addClass('is-active');

  const bal = getPlayerBalance();
  const activeList = getActiveBounties(store);
  const availableList = store.items.filter((b) => b && b.status === 'available');
  const completedList = store.items.filter((b) => b && b.status === 'completed');
  const curList =
    activeBountyTab === 'active'
      ? activeList
      : activeBountyTab === 'completed'
        ? completedList
        : availableList;

  p$('#fx-bty-loc-name').text(ctx.exactLocation);
  const balSrc = fxResolveEmojiRenderSrc(SHELL_CREDIT_ICON_URL);
  p$('#fx-bty-bal-pill').html(`${renderShellCreditIconImg(14, balSrc)}<span>${escHtml(formatShellCredits(bal))}</span>`);

  const dockHtml = BOUNTY_REGION_OPTIONS.map(
    (o) => `<button type="button" class="fx-bty-dock-pill${o.id === selectedRegionOpt ? ' is-on' : ''}" data-bty-region="${o.id}">${escHtml(o.label)}</button>`
  ).join('');
  p$('#fx-bty-dock-bar').toggleClass('is-expanded', dockExpanded);
  p$('#fx-bty-dock').html(dockHtml);
  p$('#fx-bty-dock-expand-btn').attr('title', dockExpanded ? '收起地区列表' : '展开全部地区');
  const hw = getHostWin();
  const raf = hw?.requestAnimationFrame || globalThis.requestAnimationFrame || ((fn) => setTimeout(fn, 16));
  raf(syncBountyDockOverflow);

  const selectedLabel = BOUNTY_REGION_OPTIONS.find((o) => o.id === selectedRegionOpt)?.label || ctx.exactLocation;
  const mismatch =
    activeBountyTab === 'available' &&
    availableList.length > 0 &&
    store.lastLocation &&
    ((selectedRegionOpt !== 'current' && store.lastOptionId && store.lastOptionId !== selectedRegionOpt) ||
      (selectedRegionOpt === 'current' && store.lastOptionId && store.lastOptionId !== ctx.optionId));
  if (mismatch) {
    p$('#fx-bty-switch-hint')
      .text(`当前列表为「${store.lastLocation}」委托，点击右下角刷新按钮可获取「${selectedLabel}」委托`)
      .show();
  } else {
    p$('#fx-bty-switch-hint').hide().empty();
  }

  p$('#fx-bty-seg').html(`
    <button type="button" class="fx-bty-seg-btn${activeBountyTab === 'available' ? ' is-on' : ''}" data-bty-tab="available">可接取 (${availableList.length})</button>
    <button type="button" class="fx-bty-seg-btn${activeBountyTab === 'active' ? ' is-on' : ''}" data-bty-tab="active">进行中 (${activeList.length}/${MAX_ACTIVE_BOUNTIES})</button>
    <button type="button" class="fx-bty-seg-btn${activeBountyTab === 'completed' ? ' is-on' : ''}" data-bty-tab="completed">已完成 (${completedList.length})</button>
  `);

  const busy = hasPendingBountyTask();
  p$('#fx-bty-fab-refresh').toggleClass('is-spinning', busy);
  if (uiState.bountyStatusText) {
    p$('#fx-bty-status').html(`<i class="fa-solid fa-spinner fa-spin"></i><span>${escHtml(uiState.bountyStatusText)}</span>`).show();
  } else {
    p$('#fx-bty-status').hide().empty();
  }

  const noticesHtml =
    activeBountyTab === 'available' && store.notices.length > 0
      ? `<div class="fx-bty-notice"><div class="fx-bty-notice-hdr">当地告示</div>${store.notices.map((n) => `<div>· ${escHtml(n)}</div>`).join('')}</div>`
      : '';
  p$('#fx-bty-notices').html(noticesHtml);

  const listHtml = curList.length
    ? curList.map(buildBountyCardHtml).join('')
    : `<div class="fx-bty-empty">${
        activeBountyTab === 'available'
          ? '当前暂无委托，点击右下角刷新按钮获取当地委托'
          : activeBountyTab === 'active'
            ? '暂无进行中的委托'
            : '暂无已完成委托'
      }</div>`;
  p$('#fx-bty-list').html(listHtml);
  syncBountyScrollHeader(true);
}

export function mountAndBindBountyUI() {
  const p$ = getJQ();
  const doc = getHostDoc();
  if (!p$ || !doc) return;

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

  p$('#fx-discover-open-bounty').on('click', () => openBountySubView());
  p$('#fx-bty-scroll').on('scroll', () => syncBountyScrollHeader(false));
  p$('#fx-bty-pop-settings').on('click', () => {
    closeAllHdrPopovers();
    openBountySettingsModal();
  });

  p$('#fx-view-bounty')
    .on('click', '[data-bty-tab]', function () {
      activeBountyTab = p$(this).attr('data-bty-tab') || 'available';
      renderBountyView();
    })
    .on('click', '#fx-bty-dock-expand-btn', () => {
      dockExpanded = !dockExpanded;
      p$('#fx-bty-dock-bar').toggleClass('is-expanded', dockExpanded);
      p$('#fx-bty-dock-expand-btn').attr('title', dockExpanded ? '收起地区列表' : '展开全部地区');
      syncBountyDockOverflow();
    })
    .on('click', '[data-bty-region]', function () {
      const dockEl = p$('#fx-bty-dock')[0];
      if (dockEl) dockScrollLeft = dockEl.scrollLeft;
      selectedRegionOpt = p$(this).attr('data-bty-region') || 'current';
      renderBountyView();
    })
    .on('wheel', '#fx-bty-dock', function (ev) {
      if (dockExpanded) return;
      const oe = ev.originalEvent || ev;
      const delta = oe.deltaY || oe.deltaX || 0;
      if (!delta || this.scrollWidth <= this.clientWidth + 2) return;
      ev.preventDefault();
      this.scrollLeft += delta;
      dockScrollLeft = this.scrollLeft;
    })
    .on('click', '#fx-bty-fab-refresh', () => {
      refreshLocalBounties(selectedRegionOpt).catch(() => {});
    })
    .on('click', '[data-bounty-open]', function () {
      const id = p$(this).attr('data-bounty-open');
      if (id) openBountyDetailModal(id);
    });
}
