/**
 * @file forum-settings-ui.js
 * @description 索拉论坛二级设置页（四区解锁进度、刷新帖数 1~5、随机地区角色数、自动回应与后台刷新、独立世界书注入深度与清空数据）
 */

import { escHtml } from '../../../shared/utils/dom.js';
import { FORUM_CHANNELS } from '../data/forum-config.js';
import { getJQ, notify, hostConfirm } from '../core/host-env.js';
import { uiState, uiHooks } from '../core/state.js';
import { syncForumToWorldbook } from '../core/worldbook-sync.js';
import {
  DEFAULT_FORUM_CONFIG,
  getForumConfig,
  saveForumConfig,
  clearAllForum,
} from '../core/forum-store.js';
import { getForumUnlockStatus } from '../core/forum-planner.js';
import { openOverlayView } from './shell-layout.js';
import { fxPaintSliders, bindNumEdit } from './settings-modals-ui.js';
import { openForumDigestModal } from './forum-tab-ui.js';

function renderForumUnlockProgressCard() {
  const p$ = getJQ();
  if (!p$) return;
  const $box = p$('#fx-frm-set-unlock-list');
  if (!$box.length) return;
  const stMap = getForumUnlockStatus();
  const rows = FORUM_CHANNELS.map((ch) => {
    const info = stMap[ch.id];
    const cnt = info?.count || 0;
    const min = info?.minRequired || 3;
    const ok = Boolean(info?.unlocked);
    const pct = Math.min(100, Math.round((cnt / min) * 100));
    const names = (info?.friends || []).slice(0, 6).join('、');
    const subTxt = ok
      ? `已开放 · 已结识 ${cnt} 位${ch.region}好友${names ? `（${names}${cnt > 6 ? ' 等' : ''}）` : ''}`
      : `还差 ${Math.max(0, min - cnt)} 位${ch.region}好友开放${names ? `（已结识：${names}）` : ''}`;
    return (
      `<div class="fx-frm-unlock-row${ok ? ' is-open' : ''}">` +
        `<div class="fx-frm-unlock-top">` +
          `<span class="fx-frm-unlock-name">${escHtml(ch.name)}</span>` +
          `<span class="fx-frm-unlock-cnt">${ok ? '已开放' : `${cnt}/${min}`}</span>` +
        `</div>` +
        `<div class="fx-frm-unlock-bar"><span style="width:${pct}%"></span></div>` +
        `<div class="fx-frm-unlock-sub">${escHtml(subTxt)}</div>` +
      `</div>`
    );
  }).join('');
  $box.html(rows);
}

export function fillForumSettingsUI() {
  const p$ = getJQ();
  if (!p$) return;
  const cfg = getForumConfig();
  p$('#fx-frm-cfg-postcount').val(cfg.posts_per_refresh);
  p$('#val-frmposts').val(cfg.posts_per_refresh);
  p$('#fx-frm-cfg-refchar').val(cfg.ref_char_count);
  p$('#val-frmrefchar').val(cfg.ref_char_count);
  p$('#fx-frm-cfg-autoreply').prop('checked', Boolean(cfg.auto_reply_player));
  p$('#fx-frm-cfg-autorefresh').prop('checked', Boolean(cfg.auto_refresh));
  p$('#fx-frm-cfg-floorgap').val(cfg.floor_gap);
  p$('#val-frmfloor').val(cfg.floor_gap);
  p$('#fx-frm-cfg-prob').val(cfg.probability);
  p$('#val-frmprob').val(cfg.probability);
  p$('#fx-frm-cfg-notify').prop('checked', Boolean(cfg.auto_notify));
  p$('#fx-frm-cfg-syncmain').prop('checked', Boolean(cfg.sync_to_mainline));
  p$('#fx-frm-cfg-syncinteracted').prop('checked', Boolean(cfg.sync_prioritize_interacted));
  p$('#fx-frm-cfg-synclimit').val(cfg.sync_limit);
  p$('#val-frmsynclim').val(cfg.sync_limit);
  p$('#fx-frm-cfg-syncdepth').val(cfg.sync_depth);
  renderForumUnlockProgressCard();
}

export function openForumSettingsView() {
  openOverlayView('set-forum', {
    beforeSync: fillForumSettingsUI,
    afterSync: fxPaintSliders,
  });
}

export function bindForumSettingsEvents() {
  const p$ = getJQ();
  if (!p$) return;

  bindNumEdit('fx-frm-cfg-postcount', 'val-frmposts', 1, 5, false);
  bindNumEdit('fx-frm-cfg-refchar', 'val-frmrefchar', 0, 5, false);
  bindNumEdit('fx-frm-cfg-floorgap', 'val-frmfloor', 3, 20, false);
  bindNumEdit('fx-frm-cfg-prob', 'val-frmprob', 5, 100, false);
  bindNumEdit('fx-frm-cfg-synclimit', 'val-frmsynclim', 2, 8, false);

  const persistFromDom = async () => {
    const postsPerRefresh = Math.max(1, Math.min(5, parseInt(p$('#fx-frm-cfg-postcount').val(), 10) || 3));
    const refCharRaw = parseInt(p$('#fx-frm-cfg-refchar').val(), 10);
    const refCharCount = Number.isNaN(refCharRaw) ? 3 : Math.max(0, Math.min(5, refCharRaw));
    const floorGap = Math.max(3, Math.min(20, parseInt(p$('#fx-frm-cfg-floorgap').val(), 10) || 8));
    const prob = Math.max(5, Math.min(100, parseInt(p$('#fx-frm-cfg-prob').val(), 10) || 25));
    const syncLimit = Math.max(2, Math.min(8, parseInt(p$('#fx-frm-cfg-synclimit').val(), 10) || 4));
    const depthRaw = parseInt(p$('#fx-frm-cfg-syncdepth').val(), 10);
    const syncDepth = Number.isNaN(depthRaw) ? 4 : Math.max(0, Math.min(20, depthRaw));
    await saveForumConfig({
      posts_per_refresh: postsPerRefresh,
      ref_char_count: refCharCount,
      auto_reply_player: p$('#fx-frm-cfg-autoreply').is(':checked'),
      auto_refresh: p$('#fx-frm-cfg-autorefresh').is(':checked'),
      floor_gap: floorGap,
      probability: prob,
      auto_notify: p$('#fx-frm-cfg-notify').is(':checked'),
      sync_to_mainline: p$('#fx-frm-cfg-syncmain').is(':checked'),
      sync_prioritize_interacted: p$('#fx-frm-cfg-syncinteracted').is(':checked'),
      sync_limit: syncLimit,
      sync_depth: syncDepth,
    });
    syncForumToWorldbook().catch(() => {});
    if (uiState.activeRootTab === 'discover' && uiState.activeDiscoverSubView === 'forum') {
      uiHooks.renderForumView();
    }
  };

  p$('#fx-frm-cfg-autoreply, #fx-frm-cfg-autorefresh, #fx-frm-cfg-notify, #fx-frm-cfg-syncmain, #fx-frm-cfg-syncinteracted')
    .on('change', () => { persistFromDom().catch(() => {}); });

  p$('#fx-frm-cfg-postcount, #fx-frm-cfg-refchar, #fx-frm-cfg-floorgap, #fx-frm-cfg-prob, #fx-frm-cfg-synclimit, #fx-frm-cfg-syncdepth')
    .on('input change', () => {
      fxPaintSliders();
      persistFromDom().catch(() => {});
    });

  p$('#fx-frm-set-view-digest').on('click', () => {
    openForumDigestModal();
  });

  p$('#fx-frm-clear-all').on('click', async () => {
    const ok = await hostConfirm('确定清空当前存档的全部论坛帖子、回复与配图吗？此操作不可撤销。');
    if (!ok) return;
    await clearAllForum();
    syncForumToWorldbook().catch(() => {});
    uiState.forumStatusText = '';
    uiHooks.updateDiscoverBadge();
    uiHooks.renderDiscoverTab();
    uiHooks.renderForumView();
    notify('info', '已清空当前存档的论坛数据');
  });

  p$('#fx-reset-forum-defaults').on('click', async () => {
    const ok = await hostConfirm('确定将论坛设置恢复为默认值吗？');
    if (!ok) return;
    await saveForumConfig({ ...DEFAULT_FORUM_CONFIG });
    fillForumSettingsUI();
    fxPaintSliders();
    syncForumToWorldbook().catch(() => {});
    notify('success', '论坛设置已恢复默认');
  });
}
