/**
 * @file moments-settings-ui.js
 * @description 好友动态二级设置页（单次生成数、接入角色上限、自动刷新频率、正文同步条数与摘要预览、封面与清空数据）
 */

import { getJQ, notify, hostConfirm } from '../core/host-env.js';
import { uiState, uiHooks } from '../core/state.js';
import { syncMomentsToWorldbookIfNeeded } from '../core/worldbook-sync.js';
import {
  DEFAULT_MOMENTS_CONFIG,
  getMomentsConfig,
  saveMomentsConfig,
  clearAllMoments,
} from '../core/moments-store.js';
import { loadMomentsCoverUrl, clearMomentsCover } from '../core/moments-media.js';
import { openOverlayView } from './shell-layout.js';
import { fxSyncSeg, fxPaintSliders, bindNumEdit } from './settings-modals-ui.js';
import { openMomentsDigestModal } from './moments-tab-ui.js';

function refreshCoverSettingPreview() {
  const p$ = getJQ();
  if (!p$) return;
  loadMomentsCoverUrl().then((url) => {
    const $thumb = p$('#fx-mom-set-cover-thumb');
    const $rm = p$('#fx-mom-reset-cover');
    if (url) {
      $thumb.attr('src', url).show();
      $rm.prop('disabled', false);
    } else {
      $thumb.attr('src', '').hide();
      $rm.prop('disabled', true);
    }
  }).catch(() => {});
}

export function fillMomentsSettingsUI() {
  const p$ = getJQ();
  if (!p$) return;
  const cfg = getMomentsConfig();
  p$('#fx-mom-cfg-postcount').val(cfg.posts_per_refresh);
  p$('#val-momposts').val(cfg.posts_per_refresh);
  p$('#fx-mom-cfg-maxchar').val(cfg.max_participants);
  p$('#val-mommaxchar').val(cfg.max_participants);
  p$('#fx-mom-cfg-autoreact').prop('checked', Boolean(cfg.auto_react_player));
  p$('#fx-mom-cfg-autorefresh').prop('checked', Boolean(cfg.auto_refresh));
  p$('#fx-mom-cfg-floorgap').val(cfg.floor_gap);
  p$('#val-momfloor').val(cfg.floor_gap);
  p$('#fx-mom-cfg-prob').val(cfg.probability);
  p$('#val-momprob').val(cfg.probability);
  p$('#fx-mom-cfg-notify').prop('checked', Boolean(cfg.auto_notify));
  p$('#fx-mom-cfg-gender').val(cfg.gender_filter);
  fxSyncSeg('fx-seg-momgender', cfg.gender_filter);
  p$('#fx-mom-cfg-syncmain').prop('checked', Boolean(cfg.sync_to_mainline));
  p$('#fx-mom-cfg-syncinteracted').prop('checked', Boolean(cfg.sync_prioritize_interacted));
  p$('#fx-mom-cfg-synclimit').val(cfg.sync_limit);
  p$('#val-momsynclim').val(cfg.sync_limit);
  p$('#fx-mom-cfg-syncdepth').val(cfg.sync_depth);
  refreshCoverSettingPreview();
}

export function openMomentsSettingsView() {
  openOverlayView('set-moments', {
    beforeSync: fillMomentsSettingsUI,
    afterSync: fxPaintSliders,
  });
}

export function bindMomentsSettingsEvents() {
  const p$ = getJQ();
  if (!p$) return;

  bindNumEdit('fx-mom-cfg-postcount', 'val-momposts', 1, 5, false);
  bindNumEdit('fx-mom-cfg-maxchar', 'val-mommaxchar', 4, 15, false);
  bindNumEdit('fx-mom-cfg-floorgap', 'val-momfloor', 3, 20, false);
  bindNumEdit('fx-mom-cfg-prob', 'val-momprob', 5, 100, false);
  bindNumEdit('fx-mom-cfg-synclimit', 'val-momsynclim', 3, 10, false);

  const persistFromDom = async () => {
    const postsPerRefresh = Math.max(1, Math.min(5, parseInt(p$('#fx-mom-cfg-postcount').val(), 10) || 3));
    const maxParticipants = Math.max(4, Math.min(15, parseInt(p$('#fx-mom-cfg-maxchar').val(), 10) || 8));
    const floorGap = Math.max(3, Math.min(20, parseInt(p$('#fx-mom-cfg-floorgap').val(), 10) || 8));
    const prob = Math.max(5, Math.min(100, parseInt(p$('#fx-mom-cfg-prob').val(), 10) || 25));
    const syncLimit = Math.max(3, Math.min(10, parseInt(p$('#fx-mom-cfg-synclimit').val(), 10) || 5));
    const depthRaw = parseInt(p$('#fx-mom-cfg-syncdepth').val(), 10);
    const syncDepth = Number.isNaN(depthRaw) ? 4 : Math.max(0, Math.min(20, depthRaw));
    const gender = String(p$('#fx-mom-cfg-gender').val() || 'all');
    await saveMomentsConfig({
      posts_per_refresh: postsPerRefresh,
      max_participants: maxParticipants,
      auto_react_player: p$('#fx-mom-cfg-autoreact').is(':checked'),
      auto_refresh: p$('#fx-mom-cfg-autorefresh').is(':checked'),
      floor_gap: floorGap,
      probability: prob,
      auto_notify: p$('#fx-mom-cfg-notify').is(':checked'),
      gender_filter: ['all', 'female', 'male'].includes(gender) ? gender : 'all',
      sync_to_mainline: p$('#fx-mom-cfg-syncmain').is(':checked'),
      sync_prioritize_interacted: p$('#fx-mom-cfg-syncinteracted').is(':checked'),
      sync_limit: syncLimit,
      sync_depth: syncDepth,
    });
    syncMomentsToWorldbookIfNeeded().catch(() => {});
    if (uiState.activeRootTab === 'discover' && uiState.activeDiscoverSubView === 'moments') {
      uiHooks.renderMomentsView();
    }
  };

  p$('#fx-mom-cfg-autoreact, #fx-mom-cfg-autorefresh, #fx-mom-cfg-notify, #fx-mom-cfg-syncmain, #fx-mom-cfg-syncinteracted')
    .on('change', () => { persistFromDom().catch(() => {}); });

  p$('#fx-mom-cfg-postcount, #fx-mom-cfg-maxchar, #fx-mom-cfg-floorgap, #fx-mom-cfg-prob, #fx-mom-cfg-synclimit, #fx-mom-cfg-syncdepth')
    .on('input change', () => {
      fxPaintSliders();
      persistFromDom().catch(() => {});
    });

  p$('#fx-seg-momgender').on('click', 'button', function () {
    const val = p$(this).attr('data-val') || 'all';
    p$('#fx-mom-cfg-gender').val(val);
    fxSyncSeg('fx-seg-momgender', val);
    persistFromDom().catch(() => {});
  });

  p$('#fx-mom-set-view-digest').on('click', () => {
    openMomentsDigestModal();
  });

  p$('#fx-mom-set-cover').on('click', () => {
    const inp = p$('#fx-mom-cover-input')[0];
    if (inp) inp.click();
  });

  p$('#fx-mom-reset-cover').on('click', async () => {
    await clearMomentsCover();
    p$('#fx-mom-cover-img').attr('src', '').hide();
    refreshCoverSettingPreview();
    notify('info', '已移除背景图片');
  });

  p$('#fx-mom-clear-all').on('click', async () => {
    const ok = await hostConfirm('确定清空当前存档的全部好友动态、评论与配图吗？此操作不可撤销。');
    if (!ok) return;
    await clearAllMoments();
    syncMomentsToWorldbookIfNeeded().catch(() => {});
    uiState.momentsStatusText = '';
    uiHooks.updateDiscoverBadge();
    uiHooks.renderDiscoverTab();
    uiHooks.renderMomentsView();
    notify('info', '已清空当前存档的好友动态');
  });

  p$('#fx-reset-moments-defaults').on('click', async () => {
    const ok = await hostConfirm('确定将动态设置恢复为默认值吗？');
    if (!ok) return;
    await saveMomentsConfig({ ...DEFAULT_MOMENTS_CONFIG });
    fillMomentsSettingsUI();
    fxPaintSliders();
    syncMomentsToWorldbookIfNeeded().catch(() => {});
    notify('success', '动态设置已恢复默认');
  });
}
