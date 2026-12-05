/**
 * @file bounty-settings-ui.js
 * @description 地区委托二级设置页（刷新数量、接取上限、角色参考、自动刷新、世界书正文同步、可见摘要与清空数据）
 */

import { escHtml } from '../../../shared/utils/dom.js';
import { formatShellCredits } from '../../../shared/contracts/economy-constants.js';
import { getJQ, notify, hostConfirm } from '../core/host-env.js';
import { uiState, uiHooks } from '../core/state.js';
import { isPostludeModeActive } from '../core/time-quote.js';
import { syncBountyToWorldbook } from '../core/worldbook-sync.js';
import {
  DEFAULT_BOUNTY_CONFIG,
  getBountyConfig,
  saveBountyConfig,
  clearAllBounties,
  getMainlineSyncedBounties,
  formatBonusItemLabel,
} from '../core/bounty-store.js';
import { createDynamicModal } from './kit/overlay.js';
import { openOverlayView } from './shell-layout.js';
import { fxPaintSliders, bindNumEdit } from './settings-modals-ui.js';

export function openBountyDigestModal() {
  const cfg = getBountyConfig();
  const isPostlude = isPostludeModeActive();
  let meta = '';
  let bodyListHtml = '';

  if (!isPostlude) {
    meta = '当前未处于后日谈模式，地区委托世界书条目已自动卸载（已保存的委托进度保留在本地存档中）。';
    bodyListHtml = '<div class="fx-mom-empty" style="padding:26px 8px;">主线阶段暂不同步委托给正文</div>';
  } else if (cfg.sync_to_mainline === false) {
    meta = '当前已在「委托设置」中关闭正文同步，地区委托世界书条目已自动卸载。';
    bodyListHtml = '<div class="fx-mom-empty" style="padding:26px 8px;">未开启正文同步</div>';
  } else {
    const active = getMainlineSyncedBounties();
    meta = `独立世界书条目同步中（深度 ${cfg.sync_depth}）：当前共有 ${active.length} 条进行中委托对正文 AI 可见（无进行中委托时自动卸载）。`;
    if (active.length === 0) {
      bodyListHtml = '<div class="fx-mom-empty" style="padding:26px 8px;">当前暂无同步给正文的进行中委托</div>';
    } else {
      bodyListHtml = active
        .map((b) => {
          const bonusTxt = Array.isArray(b.bonusItems) && b.bonusItems.length
            ? b.bonusItems.map(formatBonusItemLabel).filter(Boolean).join(' · ')
            : '';
          const stageCount = Array.isArray(b.outline?.stages) ? b.outline.stages.length : 0;
          return (
            `<div class="fx-mom-digest-item">` +
              `<div class="fx-mom-digest-head"><span>[${escHtml(b.id)}] ${escHtml(b.title)}</span><span>${escHtml(formatShellCredits(b.reward))} 贝币</span></div>` +
              `<div>${escHtml(b.location)} · ${escHtml(b.issuerName)}${stageCount ? ` · ${stageCount}阶段大纲` : ''}</div>` +
              (bonusTxt ? `<div style="margin-top:4px;font-size:11px;color:var(--bty-accent,#d98a1c);">${escHtml(bonusTxt)}</div>` : '') +
            `</div>`
          );
        })
        .join('');
    }
  }

  createDynamicModal({
    id: 'fx-bty-digest-modal',
    title: '正文可见委托摘要',
    bodyHtml: `<div style="font-size:12px;color:var(--fx-time);margin-bottom:10px;line-height:1.5;">${escHtml(meta)}</div>${bodyListHtml}`,
    footerHtml: '<button type="button" class="fx-btn fx-btn-primary" data-close-fx-modal="1">确定</button>',
  });
}

export function fillBountySettingsUI() {
  const p$ = getJQ();
  if (!p$) return;
  const cfg = getBountyConfig();
  p$('#fx-bty-cfg-count').val(cfg.bounties_per_refresh);
  p$('#val-btycount').val(cfg.bounties_per_refresh);
  p$('#fx-bty-cfg-maxactive').val(cfg.max_active_bounties);
  p$('#val-btymaxactive').val(cfg.max_active_bounties);
  p$('#fx-bty-cfg-refchar').val(cfg.ref_char_count);
  p$('#val-btyrefchar').val(cfg.ref_char_count);
  p$('#fx-bty-cfg-futurespoiler').prop('checked', Boolean(cfg.allow_future_spoiler));
  p$('#fx-bty-cfg-autorefresh').prop('checked', Boolean(cfg.auto_refresh));
  p$('#fx-bty-cfg-floorgap').val(cfg.floor_gap);
  p$('#val-btyfloor').val(cfg.floor_gap);
  p$('#fx-bty-cfg-prob').val(cfg.probability);
  p$('#val-btyprob').val(cfg.probability);
  p$('#fx-bty-cfg-notify').prop('checked', Boolean(cfg.auto_notify));
  p$('#fx-bty-cfg-syncmain').prop('checked', Boolean(cfg.sync_to_mainline));
  p$('#fx-bty-cfg-syncdepth').val(cfg.sync_depth);
}

export function openBountySettingsView() {
  openOverlayView('set-bounty', {
    beforeSync: fillBountySettingsUI,
    afterSync: fxPaintSliders,
  });
}

export function bindBountySettingsEvents() {
  const p$ = getJQ();
  if (!p$) return;

  bindNumEdit('fx-bty-cfg-count', 'val-btycount', 3, 5, false);
  bindNumEdit('fx-bty-cfg-maxactive', 'val-btymaxactive', 1, 5, false);
  bindNumEdit('fx-bty-cfg-refchar', 'val-btyrefchar', 0, 10, false);
  bindNumEdit('fx-bty-cfg-floorgap', 'val-btyfloor', 3, 20, false);
  bindNumEdit('fx-bty-cfg-prob', 'val-btyprob', 5, 100, false);

  const persistFromDom = async () => {
    const refRaw = parseInt(p$('#fx-bty-cfg-refchar').val(), 10);
    const depthRaw = parseInt(p$('#fx-bty-cfg-syncdepth').val(), 10);
    await saveBountyConfig({
      bounties_per_refresh: Math.max(3, Math.min(5, parseInt(p$('#fx-bty-cfg-count').val(), 10) || 4)),
      max_active_bounties: Math.max(1, Math.min(5, parseInt(p$('#fx-bty-cfg-maxactive').val(), 10) || 3)),
      ref_char_count: Number.isNaN(refRaw) ? 4 : Math.max(0, Math.min(10, refRaw)),
      allow_future_spoiler: p$('#fx-bty-cfg-futurespoiler').is(':checked'),
      auto_refresh: p$('#fx-bty-cfg-autorefresh').is(':checked'),
      floor_gap: Math.max(3, Math.min(20, parseInt(p$('#fx-bty-cfg-floorgap').val(), 10) || 8)),
      probability: Math.max(5, Math.min(100, parseInt(p$('#fx-bty-cfg-prob').val(), 10) || 25)),
      auto_notify: p$('#fx-bty-cfg-notify').is(':checked'),
      sync_to_mainline: p$('#fx-bty-cfg-syncmain').is(':checked'),
      sync_depth: Number.isNaN(depthRaw) ? 4 : Math.max(0, Math.min(20, depthRaw)),
    });
    syncBountyToWorldbook().catch(() => {});
    if (uiState.activeRootTab === 'discover' && uiState.activeDiscoverSubView === 'bounty') {
      uiHooks.renderBountyView();
    }
  };

  p$('#fx-bty-cfg-futurespoiler, #fx-bty-cfg-autorefresh, #fx-bty-cfg-notify, #fx-bty-cfg-syncmain')
    .on('change', () => { persistFromDom().catch(() => {}); });

  p$('#fx-bty-cfg-count, #fx-bty-cfg-maxactive, #fx-bty-cfg-refchar, #fx-bty-cfg-floorgap, #fx-bty-cfg-prob, #fx-bty-cfg-syncdepth')
    .on('input change', () => {
      fxPaintSliders();
      persistFromDom().catch(() => {});
    });

  p$('#fx-bty-set-view-digest').on('click', () => {
    openBountyDigestModal();
  });

  p$('#fx-bty-clear-all').on('click', async () => {
    const ok = await hostConfirm('确定清空当前存档的全部委托记录与当地告示吗？此操作不可撤销。');
    if (!ok) return;
    await clearAllBounties();
    syncBountyToWorldbook().catch(() => {});
    uiState.bountyStatusText = '';
    uiHooks.updateDiscoverBadge();
    uiHooks.renderDiscoverTab();
    uiHooks.renderBountyView();
    notify('info', '已清空当前存档的地区委托');
  });

  p$('#fx-reset-bounty-defaults').on('click', async () => {
    const ok = await hostConfirm('确定将委托设置恢复为默认值吗？');
    if (!ok) return;
    await saveBountyConfig({ ...DEFAULT_BOUNTY_CONFIG });
    fillBountySettingsUI();
    fxPaintSliders();
    syncBountyToWorldbook().catch(() => {});
    notify('success', '委托设置已恢复默认');
  });
}
