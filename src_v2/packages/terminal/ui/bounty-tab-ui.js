/**
 * @file bounty-tab-ui.js
 * @description 发现页「地区委托板」UI（复用论坛沉浸头图、支持当前地点/自选地区、隐藏幕后大纲、完成后真相复盘与世界书注入设置）
 */

import { escHtml } from '../../../shared/utils/dom.js';
import { formatShellCredits } from '../../../shared/contracts/economy-constants.js';
import { getHostDoc, getJQ, notify } from '../core/host-env.js';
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
  refreshLocalBounties,
  resolveBountyRegionContext,
} from '../core/bounty-engine.js';
import { syncMomentsToWorldbookIfNeeded } from '../core/worldbook-sync.js';
import { CLOSE_X_SVG, closeFxModal, createDynamicModal, openFxModal } from './kit/overlay.js';
import { syncHeaderAndViews } from './shell-layout.js';

let activeBountyTab = 'available';
let selectedRegionOpt = 'current';

export function openBountySubView() {
  uiState.activeOverlayView = null;
  uiState.activeRootTab = 'discover';
  uiState.activeDiscoverSubView = 'bounty';
  syncHeaderAndViews();
}

function buildBountyCardHtml(b) {
  const badgeMap = {
    available: '<span style="font-size:10.5px;padding:2px 6px;border-radius:4px;background:rgba(16,185,129,0.14);color:#059669;font-weight:600;">可接取</span>',
    active: '<span style="font-size:10.5px;padding:2px 6px;border-radius:4px;background:rgba(59,130,246,0.14);color:#2563eb;font-weight:600;">进行中</span>',
    ready_to_claim: '<span style="font-size:10.5px;padding:2px 6px;border-radius:4px;background:rgba(245,158,11,0.18);color:#d97706;font-weight:700;">待领赏</span>',
    completed: '<span style="font-size:10.5px;padding:2px 6px;border-radius:4px;background:rgba(100,116,139,0.15);color:var(--fx-time);font-weight:600;">已结清</span>',
  };
  const av = b.issuerCharKey ? fxResolveAvatar(b.issuerCharKey) : '';
  return `
    <div class="fx-wallet-row" style="flex-direction:column;align-items:stretch;gap:6px;cursor:pointer;" data-bounty-open="${escHtml(b.id)}">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
        <div style="display:flex;align-items:center;gap:6px;min-width:0;">
          ${av ? `<img src="${escHtml(av)}" style="width:22px;height:22px;border-radius:5px;object-fit:cover;flex-shrink:0;" alt="">` : '<span style="width:22px;height:22px;border-radius:5px;background:rgba(245,158,11,0.16);color:#d97706;display:inline-flex;align-items:center;justify-content:center;font-size:11px;flex-shrink:0;"><i class="fa-solid fa-scroll"></i></span>'}
          <span class="fx-wallet-row-title" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escHtml(b.title)}</span>
        </div>
        ${badgeMap[b.status] || ''}
      </div>
      <div class="fx-wallet-row-sub" style="display:flex;justify-content:space-between;gap:8px;">
        <span>#${escHtml(b.id)} · ${escHtml(b.issuerName)} · ${escHtml(b.location)}</span>
        <span style="color:#d97706;font-weight:700;white-space:nowrap;">${escHtml(formatShellCredits(b.reward))} 贝币</span>
      </div>
      <div style="font-size:12px;color:var(--fx-text);opacity:0.86;line-height:1.45;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;">${escHtml(b.summary)}</div>
    </div>`;
}

function openBountySettingsModal() {
  const p$ = getJQ();
  if (!p$) return;
  const cfg = getBountyConfig();
  const bodyHtml = `
    <div style="display:flex;flex-direction:column;gap:12px;font-size:13px;color:var(--fx-text);">
      <label style="display:flex;justify-content:space-between;align-items:center;gap:10px;">
        <span>同步进行中委托至世界书</span>
        <input type="checkbox" id="fx-bty-sync-on"${cfg.sync_to_mainline ? ' checked' : ''}>
      </label>
      <label style="display:flex;justify-content:space-between;align-items:center;gap:10px;">
        <span>世界书注入深度 (0~20)</span>
        <input type="number" min="0" max="20" id="fx-bty-sync-depth" value="${cfg.sync_depth}" style="width:72px;padding:4px 8px;border-radius:6px;border:1px solid var(--fx-border);background:var(--fx-input-bg);color:var(--fx-text);">
      </label>
      <label style="display:flex;justify-content:space-between;align-items:center;gap:10px;">
        <span>每次刷新委托数量 (3~5)</span>
        <input type="number" min="3" max="5" id="fx-bty-count" value="${cfg.bounties_per_refresh}" style="width:72px;padding:4px 8px;border-radius:6px;border:1px solid var(--fx-border);background:var(--fx-input-bg);color:var(--fx-text);">
      </label>
    </div>`;
  const footerHtml = `<button type="button" class="fx-btn" data-close-fx-modal="1">取消</button><button type="button" class="fx-tx-submit-btn" id="fx-bty-set-save" style="height:34px;min-width:84px;font-size:13px;">保存</button>`;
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

  const modalId = 'fx-bounty-detail-modal';
  p$('#' + modalId).remove();
  const av = b.issuerCharKey ? fxResolveAvatar(b.issuerCharKey) : '';
  const isCompleted = b.status === 'completed';

  let actionsHtml = '';
  if (b.status === 'available') {
    actionsHtml = `<button type="button" class="fx-tx-submit-btn" id="fx-bty-accept" style="width:100%;height:40px;">揭榜接取</button>`;
  } else if (b.status === 'active' || b.status === 'ready_to_claim') {
    const claimBtn =
      b.status === 'ready_to_claim'
        ? `<button type="button" class="fx-tx-submit-btn" id="fx-bty-claim" style="flex:1;height:38px;">领取报酬</button>`
        : `<button type="button" class="fx-btn" id="fx-bty-claim-manual" style="padding:8px 10px;font-size:12px;">手动核销</button>`;
    const chatBtn = b.issuerCharKey
      ? `<button type="button" class="fx-btn" id="fx-bty-chat" style="padding:8px 10px;font-size:12px;">联系委托人</button>`
      : '';
    actionsHtml = `
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button type="button" class="fx-btn" id="fx-bty-fill" style="flex:1;padding:8px 10px;font-size:12.5px;font-weight:600;">填入行动</button>
        ${chatBtn}
        ${claimBtn}
        <button type="button" class="fx-btn" id="fx-bty-abandon" style="padding:8px 10px;font-size:12px;color:#e53e3e;border-color:#e53e3e;">放弃</button>
      </div>`;
  } else if (isCompleted && b.outline) {
    actionsHtml = `<button type="button" class="fx-btn" id="fx-bty-truth-toggle" style="width:100%;padding:8px;">查看幕后大纲与分支</button>
      <div id="fx-bty-truth-box" style="display:none;margin-top:10px;padding:10px;border-radius:8px;background:var(--fx-input-bg);font-size:12px;line-height:1.55;text-align:left;">
        <div><b>真相与边界：</b>${escHtml(b.outline.truth || '-')}</div>
        ${b.outline.twist ? `<div style="margin-top:4px;"><b>过程波折：</b>${escHtml(b.outline.twist)}</div>` : ''}
        ${b.outline.endings ? `<div style="margin-top:4px;"><b>结局与抉择：</b>${escHtml(b.outline.endings)}</div>` : ''}
      </div>`;
  }

  p$('#fx-main-panel').append(`
    <div class="fx-modal" id="${modalId}" data-fx-dynamic="1">
      <div class="fx-fp-sheet" style="text-align:left;max-width:340px;max-height:80vh;overflow-y:auto;">
        <button type="button" class="fx-fp-close" data-close-fx-modal="1" aria-label="关闭">${CLOSE_X_SVG}</button>
        <div style="display:flex;align-items:center;gap:8px;margin-bottom:10px;padding-right:24px;">
          ${av ? `<img src="${escHtml(av)}" style="width:32px;height:32px;border-radius:6px;object-fit:cover;" alt="">` : ''}
          <div>
            <div style="font-size:15px;font-weight:700;color:var(--fx-text);">${escHtml(b.title)}</div>
            <div style="font-size:11.5px;color:var(--fx-time);">#${escHtml(b.id)} · ${escHtml(b.issuerName)}</div>
          </div>
        </div>
        <div style="font-size:12px;color:var(--fx-time);margin-bottom:8px;">地点：${escHtml(b.location)}</div>
        <div style="font-size:13px;line-height:1.6;color:var(--fx-text);padding:10px 12px;border-radius:10px;background:var(--fx-input-bg);margin-bottom:10px;">${escHtml(b.summary)}</div>
        <div style="font-size:12px;color:var(--fx-text);margin-bottom:6px;"><b>交付方式：</b>${escHtml(b.delivery)}</div>
        <div style="font-size:13px;color:#d97706;font-weight:700;margin-bottom:14px;">托管报酬：${escHtml(formatShellCredits(b.reward))} 贝币</div>
        ${b.completedNote ? `<div style="font-size:12px;color:#059669;margin-bottom:10px;">结果：${escHtml(b.completedNote)}</div>` : ''}
        ${actionsHtml}
      </div>
    </div>
  `);

  const $m = p$('#' + modalId);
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
    if (!confirm(`确认委托「${b.title}」已在正文中完成并领取 ${formatShellCredits(b.reward)} 贝币？`)) return;
    if (await claimBountyReward(b.id, { manual: true })) closeFxModal($m, { remove: true });
  });
  $m.find('#fx-bty-abandon').on('click', async () => {
    if (!confirm(`确定放弃委托「${b.title}」？`)) return;
    await abandonBounty(b.id);
    closeFxModal($m, { remove: true });
  });
  $m.find('#fx-bty-truth-toggle').on('click', () => {
    $m.find('#fx-bty-truth-box').toggle();
  });
  openFxModal($m);
}

export function renderBountyView() {
  const p$ = getJQ();
  if (!p$) return;
  const $v = p$('#fx-view-bounty');
  if (!$v.length) return;

  const store = getBountyStore();
  const ctx = resolveBountyRegionContext(selectedRegionOpt);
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

  const regionOptionsHtml = BOUNTY_REGION_OPTIONS.map(
    (o) => `<option value="${o.id}" style="color:#1e293b;background:#fff;"${o.id === selectedRegionOpt ? ' selected' : ''}>${escHtml(o.label)}</option>`
  ).join('');

  const noticesHtml =
    activeBountyTab === 'available' && store.notices.length > 0
      ? `<div style="margin:8px 14px 4px;padding:8px 12px;border-radius:10px;background:rgba(245,158,11,0.1);border:1px solid rgba(245,158,11,0.25);font-size:12px;color:var(--fx-text);line-height:1.5;">
          <div style="font-weight:700;color:#d97706;margin-bottom:2px;">当地公告</div>
          ${store.notices.map((n) => `<div>· ${escHtml(n)}</div>`).join('')}
        </div>`
      : '';

  const listHtml = curList.length
    ? curList.map(buildBountyCardHtml).join('')
    : `<div style="text-align:center;padding:34px 16px;font-size:12.5px;color:var(--fx-time);">${
        activeBountyTab === 'available'
          ? '当前暂无委托，点击右上角「刷新委托」获取当地委托'
          : activeBountyTab === 'active'
            ? '暂无进行中的委托'
            : '暂无已完成委托'
      }</div>`;

  $v.html(`
    <div style="height:100%;overflow-y:auto;background:var(--fx-bg);">
      <div class="fx-frm-hero ${escHtml(ctx.channel.orbClass || 'is-huanglong')}" style="padding:52px 16px 14px;min-height:auto;">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;position:relative;z-index:2;">
          <div style="min-width:0;">
            <div style="font-size:18px;font-weight:800;color:#fff;">地区委托</div>
            <div style="font-size:12px;color:rgba(255,255,255,0.88);margin-top:3px;">${escHtml(ctx.exactLocation)} · 余额 ${escHtml(formatShellCredits(bal))} 贝币</div>
          </div>
          <div style="display:flex;gap:6px;flex-shrink:0;">
            <button type="button" class="fx-btn" id="fx-bty-refresh-btn" style="padding:5px 10px;font-size:12px;background:rgba(255,255,255,0.18);color:#fff;border-color:rgba(255,255,255,0.3);">刷新委托</button>
            <button type="button" class="fx-btn" id="fx-bty-set-btn" style="padding:5px 9px;font-size:12px;background:rgba(255,255,255,0.18);color:#fff;border-color:rgba(255,255,255,0.3);" title="委托设置"><i class="fa-solid fa-gear"></i></button>
          </div>
        </div>
        <div style="display:flex;gap:8px;align-items:center;margin-top:10px;position:relative;z-index:2;">
          <select id="fx-bty-region-sel" style="padding:4px 8px;border-radius:6px;border:1px solid rgba(255,255,255,0.3);background:rgba(0,0,0,0.22);color:#fff;font-size:12px;">${regionOptionsHtml}</select>
        </div>
      </div>
      <div style="display:flex;gap:6px;padding:10px 14px 4px;">
        <button type="button" class="fx-rp-cover-chip${activeBountyTab === 'available' ? ' is-on' : ''}" data-bty-tab="available">可接取 (${availableList.length})</button>
        <button type="button" class="fx-rp-cover-chip${activeBountyTab === 'active' ? ' is-on' : ''}" data-bty-tab="active">进行中 (${activeList.length}/${MAX_ACTIVE_BOUNTIES})</button>
        <button type="button" class="fx-rp-cover-chip${activeBountyTab === 'completed' ? ' is-on' : ''}" data-bty-tab="completed">已完成 (${completedList.length})</button>
      </div>
      ${noticesHtml}
      <div class="fx-wallet-list" style="margin-top:6px;">${listHtml}</div>
    </div>
  `);
}

export function mountAndBindBountyUI() {
  const p$ = getJQ();
  const doc = getHostDoc();
  if (!p$ || !doc) return;

  // 在发现页列表追加第三入口「地区委托」
  const cellHtml = `
    <button type="button" class="fx-discover-cell" id="fx-discover-open-bounty">
      <span class="fx-discover-ico" style="background:linear-gradient(135deg,#f59e0b,#d97706);color:#fff;"><i class="fa-solid fa-scroll"></i></span>
      <span class="fx-discover-label">地区委托</span>
      <span class="fx-discover-count-badge" id="fx-discover-bounty-badge" style="display:none;">0</span>
      <svg class="fx-me-arrow" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>
    </button>`;
  p$('#fx-view-discover .fx-discover-empty').remove();
  const $list = p$('#fx-view-discover .fx-discover-list');
  if ($list.length) $list.append(cellHtml);
  else p$('#fx-view-discover').append(`<div class="fx-discover-list">${cellHtml}</div>`);

  if (!p$('#fx-view-bounty').length) {
    p$('#fx-bottom-tabs').before('<div class="fx-view" id="fx-view-bounty" data-swipe-back="1"></div>');
  }

  p$('#fx-discover-open-bounty').on('click', () => openBountySubView());

  p$('#fx-view-bounty')
    .on('click', '[data-bty-tab]', function () {
      activeBountyTab = p$(this).attr('data-bty-tab') || 'available';
      renderBountyView();
    })
    .on('change', '#fx-bty-region-sel', function () {
      selectedRegionOpt = p$(this).val() || 'current';
      renderBountyView();
    })
    .on('click', '#fx-bty-refresh-btn', () => {
      refreshLocalBounties(selectedRegionOpt).catch(() => {});
    })
    .on('click', '#fx-bty-set-btn', () => openBountySettingsModal())
    .on('click', '[data-bounty-open]', function () {
      const id = p$(this).attr('data-bounty-open');
      if (id) openBountyDetailModal(id);
    });
}
