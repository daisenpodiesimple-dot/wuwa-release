/**
 * @file moments-settings-ui.js
 * @description 好友动态二级设置页（基于 settings-form 与 dialog，管理生成、自动刷新、正文同步、封面与清空）
 */

import { DisposableStore } from '../../../shared/utils/dom.js';
import { getHostDoc, getJQ } from '../core/host-env.js';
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
import { createSettingsBinder } from './kit/settings-form.js';
import { confirmDialog } from './kit/dialog.js';
import { showToast } from './kit/toast.js';
import { openMomentsDigestModal } from './moments-tab-ui.js';

let momentsBinder = null;
let settingsStore = null;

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

const MOMENTS_SETTING_FIELDS = {
  posts_per_refresh: { type: 'range', selector: '#fx-mom-cfg-postcount', numberSelector: '#val-momposts', min: 1, max: 6, defaultValue: 4 },
  max_participants: { type: 'range', selector: '#fx-mom-cfg-maxchar', numberSelector: '#val-mommaxchar', min: 4, max: 15, defaultValue: 8 },
  gender_filter: {
    type: 'seg',
    selector: '#fx-seg-momgender',
    hiddenSelector: '#fx-mom-cfg-gender',
    activeClass: 'on',
    defaultValue: 'all',
    transformSave: (v) => (['all', 'female', 'male'].includes(v) ? v : 'all'),
  },
  auto_react_player: { type: 'checkbox', selector: '#fx-mom-cfg-autoreact', defaultValue: true },
  auto_refresh: { type: 'checkbox', selector: '#fx-mom-cfg-autorefresh', defaultValue: false },
  floor_gap: { type: 'range', selector: '#fx-mom-cfg-floorgap', numberSelector: '#val-momfloor', min: 3, max: 20, defaultValue: 8 },
  probability: { type: 'range', selector: '#fx-mom-cfg-prob', numberSelector: '#val-momprob', min: 5, max: 100, defaultValue: 25 },
  auto_notify: { type: 'checkbox', selector: '#fx-mom-cfg-notify', defaultValue: true },
  sync_to_mainline: { type: 'checkbox', selector: '#fx-mom-cfg-syncmain', defaultValue: true },
  sync_prioritize_interacted: { type: 'checkbox', selector: '#fx-mom-cfg-syncinteracted', defaultValue: false },
  sync_limit: { type: 'range', selector: '#fx-mom-cfg-synclimit', numberSelector: '#val-momsynclim', min: 3, max: 10, defaultValue: 5 },
  sync_depth: { type: 'number', selector: '#fx-mom-cfg-syncdepth', min: 0, max: 20, defaultValue: 4 },
};

function createBinder(disposables) {
  const doc = getHostDoc();
  return createSettingsBinder({
    root: '#fx-view-set-moments',
    doc,
    load: getMomentsConfig,
    defaults: DEFAULT_MOMENTS_CONFIG,
    fields: MOMENTS_SETTING_FIELDS,
    disposables,
    save: async (next) => {
      await saveMomentsConfig(next);
      syncMomentsToWorldbookIfNeeded().catch(() => {});
      if (uiState.activeRootTab === 'discover' && uiState.activeDiscoverSubView === 'moments') {
        uiHooks.renderMomentsView();
      }
    },
    onSync: () => refreshCoverSettingPreview(),
  });
}

export function fillMomentsSettingsUI() {
  if (momentsBinder) {
    momentsBinder.sync();
    return;
  }
  const tempBinder = createBinder(null);
  tempBinder.sync();
  tempBinder.dispose();
}

export function openMomentsSettingsView() {
  openOverlayView('set-moments', {
    beforeSync: fillMomentsSettingsUI,
    afterSync: () => momentsBinder?.paintSliders?.(),
  });
}

export function bindMomentsSettingsEvents(disposables = null) {
  const doc = getHostDoc();
  const rootEl = doc?.querySelector?.('#fx-view-set-moments');
  if (!doc || !rootEl) return;

  settingsStore?.dispose?.();
  const store = new DisposableStore();
  settingsStore = store;
  if (disposables?.add) disposables.add(() => store.dispose());
  store.add(() => {
    if (settingsStore === store) {
      settingsStore = null;
      momentsBinder = null;
    }
  });

  momentsBinder = createBinder(store);

  const bindIdClick = (id, handler) => {
    const el = doc.getElementById(id);
    if (el) store.listen(el, 'click', handler);
  };

  bindIdClick('fx-mom-set-view-digest', () => openMomentsDigestModal());
  bindIdClick('fx-mom-set-cover', () => doc.getElementById('fx-mom-cover-input')?.click?.());
  bindIdClick('fx-mom-reset-cover', async () => {
    await clearMomentsCover();
    uiHooks.updateHomeRecord?.();
    const coverEl = doc.getElementById('fx-mom-cover-img');
    if (coverEl) { coverEl.setAttribute('src', ''); coverEl.style.display = 'none'; }
    refreshCoverSettingPreview();
    showToast('已移除背景图片', { type: 'info' });
  });
  bindIdClick('fx-mom-clear-all', async () => {
    const ok = await confirmDialog({
      title: '清空好友动态',
      message: '确定清空当前存档的全部好友动态、评论与配图吗？此操作不可撤销。',
      confirmText: '清空',
      danger: true,
    });
    if (!ok) return;
    await clearAllMoments();
    syncMomentsToWorldbookIfNeeded().catch(() => {});
    uiState.momentsStatusText = '';
    uiHooks.updateDiscoverBadge();
    uiHooks.renderDiscoverTab();
    uiHooks.renderMomentsView();
    showToast('已清空当前存档的好友动态', { type: 'info' });
  });
  bindIdClick('fx-reset-moments-defaults', async () => {
    const ok = await confirmDialog({
      title: '恢复默认设置',
      message: '确定将动态设置恢复为默认值吗？',
      confirmText: '恢复默认',
      danger: true,
    });
    if (!ok) return;
    await momentsBinder.reset({ ...DEFAULT_MOMENTS_CONFIG });
    momentsBinder.paintSliders();
    syncMomentsToWorldbookIfNeeded().catch(() => {});
    showToast('动态设置已恢复默认', { type: 'success' });
  });
}
