/**
 * @file bounty-settings-ui.js
 * @description 地区委托二级设置页（接入 createSettingsBinder、confirmDialog、openModal、renderEmptyState/renderSummaryCardList 与 showToast）
 */

import { DisposableStore, asElement, escHtml } from '../../../shared/utils/dom.js';
import { formatShellCredits } from '../../../shared/contracts/economy-constants.js';
import { getHostDoc } from '../core/host-env.js';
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
import { confirmDialog, openModal } from './kit/dialog.js';
import { renderEmptyState, renderSummaryCardList } from './kit/list-widgets.js';
import { createSettingsBinder } from './kit/settings-form.js';
import { showToast } from './kit/toast.js';
import { openOverlayView } from './shell-layout.js';

let settingsBinder = null;
let fallbackStore = null;

function createBountyBinder(store = null) {
  return createSettingsBinder({
    root: '#fx-view-set-bounty',
    disposables: store,
    load: getBountyConfig,
    defaults: DEFAULT_BOUNTY_CONFIG,
    save: async (next) => {
      await saveBountyConfig(next);
    },
    onChange: () => {
      syncBountyToWorldbook().catch(() => {});
      if (uiState.activeRootTab === 'discover' && uiState.activeDiscoverSubView === 'bounty') {
        uiHooks.renderBountyView?.();
      }
    },
    fields: {
      bounties_per_refresh: { selector: '#fx-bty-cfg-count', numberSelector: '#val-btycount', type: 'range', min: 3, max: 5, step: 1, defaultValue: 4 },
      max_active_bounties: { selector: '#fx-bty-cfg-maxactive', numberSelector: '#val-btymaxactive', type: 'range', min: 1, max: 5, step: 1, defaultValue: 3 },
      ref_char_count: { selector: '#fx-bty-cfg-refchar', numberSelector: '#val-btyrefchar', type: 'range', min: 0, max: 10, step: 1, defaultValue: 4 },
      allow_future_spoiler: { selector: '#fx-bty-cfg-futurespoiler', type: 'checkbox', defaultValue: true },
      auto_refresh: { selector: '#fx-bty-cfg-autorefresh', type: 'checkbox', defaultValue: false },
      floor_gap: { selector: '#fx-bty-cfg-floorgap', numberSelector: '#val-btyfloor', type: 'range', min: 3, max: 20, step: 1, defaultValue: 8 },
      probability: { selector: '#fx-bty-cfg-prob', numberSelector: '#val-btyprob', type: 'range', min: 5, max: 100, step: 5, defaultValue: 25 },
      auto_notify: { selector: '#fx-bty-cfg-notify', type: 'checkbox', defaultValue: true },
      sync_to_mainline: { selector: '#fx-bty-cfg-syncmain', type: 'checkbox', defaultValue: true },
      sync_depth: { selector: '#fx-bty-cfg-syncdepth', type: 'number', min: 0, max: 20, step: 1, defaultValue: 4 },
    },
  });
}

export function openBountyDigestModal() {
  const cfg = getBountyConfig();
  const isPostlude = isPostludeModeActive();
  let meta = '';
  let bodyListHtml = '';

  if (!isPostlude) {
    meta = '当前未处于后日谈模式，地区委托世界书条目已自动卸载（已保存的委托进度保留在本地存档中）。';
    bodyListHtml = renderEmptyState({ desc: '主线阶段暂不同步委托给正文', compact: true });
  } else if (cfg.sync_to_mainline === false) {
    meta = '当前已在「委托设置」中关闭正文同步，地区委托世界书条目已自动卸载。';
    bodyListHtml = renderEmptyState({ desc: '未开启正文同步', compact: true });
  } else {
    const active = getMainlineSyncedBounties();
    meta = `独立世界书条目同步中（深度 ${cfg.sync_depth}）：当前共有 ${active.length} 条进行中委托对正文 AI 可见（无进行中委托时自动卸载）。`;
    const items = active.map((b) => {
      const bonusTxt = Array.isArray(b.bonusItems) && b.bonusItems.length
        ? b.bonusItems.map(formatBonusItemLabel).filter(Boolean).join(' · ')
        : '';
      const stageCount = Array.isArray(b.outline?.stages) ? b.outline.stages.length : 0;
      return {
        title: `[${b.id}] ${b.title}`,
        metaRight: `${formatShellCredits(b.reward)} 贝币`,
        body: `${b.location} · ${b.issuerName}${stageCount ? ` · ${stageCount}阶段大纲` : ''}`,
        sub: bonusTxt,
        extraClass: 'fx-bty-digest-item',
      };
    });
    bodyListHtml = renderSummaryCardList({
      items,
      emptyDesc: '当前暂无同步给正文的进行中委托',
    });
  }

  openModal({
    id: 'fx-bty-digest-modal',
    title: '正文可见委托摘要',
    bodyHtml: `<div class="fx-bty-digest-meta">${escHtml(meta)}</div>${bodyListHtml}`,
    footerHtml: '<button type="button" class="fx-btn fx-btn-primary" data-dialog-close="1">确定</button>',
  });
}

export function fillBountySettingsUI() {
  if (!settingsBinder) settingsBinder = createBountyBinder(fallbackStore);
  settingsBinder.sync();
}

export function openBountySettingsView() {
  openOverlayView('set-bounty', {
    beforeSync: fillBountySettingsUI,
    afterSync: () => settingsBinder?.paintSliders(),
  });
}

export function bindBountySettingsEvents(disposables = null) {
  const doc = getHostDoc();
  const rootEl = doc?.getElementById('fx-view-set-bounty');
  if (!rootEl) return;

  if (!disposables?.add) {
    if (fallbackStore) fallbackStore.dispose();
    fallbackStore = new DisposableStore();
  }
  const store = disposables?.add ? disposables : fallbackStore;

  settingsBinder = createBountyBinder(store);
  store.add(() => { settingsBinder = null; });

  // 防止冒泡到遗留 #fx-main-panel 步进委托导致双倍增减
  store.listen(rootEl, 'click', (ev) => {
    if (asElement(ev.target)?.closest?.('.fx-num-up, .fx-num-dn')) ev.stopPropagation();
  });

  const digestBtn = rootEl.querySelector('#fx-bty-set-view-digest');
  const clearBtn = rootEl.querySelector('#fx-bty-clear-all');
  const resetBtn = rootEl.querySelector('#fx-reset-bounty-defaults');

  if (digestBtn) store.listen(digestBtn, 'click', () => openBountyDigestModal());

  if (clearBtn) {
    store.listen(clearBtn, 'click', async () => {
      const ok = await confirmDialog({
        title: '清空地区委托',
        message: '确定清空当前存档的全部委托记录与当地告示吗？此操作不可撤销。',
        danger: true,
      });
      if (!ok) return;
      await clearAllBounties();
      syncBountyToWorldbook().catch(() => {});
      uiState.bountyStatusText = '';
      uiHooks.updateDiscoverBadge();
      uiHooks.renderDiscoverTab();
      uiHooks.renderBountyView();
      showToast('已清空当前存档的地区委托', { type: 'info' });
    });
  }

  if (resetBtn) {
    store.listen(resetBtn, 'click', async () => {
      const ok = await confirmDialog({
        title: '恢复默认设置',
        message: '确定将委托设置恢复为默认值吗？',
      });
      if (!ok) return;
      await settingsBinder?.reset(DEFAULT_BOUNTY_CONFIG);
      syncBountyToWorldbook().catch(() => {});
      showToast('委托设置已恢复默认', { type: 'success' });
    });
  }
}
