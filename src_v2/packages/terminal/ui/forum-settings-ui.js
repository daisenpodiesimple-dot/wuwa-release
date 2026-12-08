/**
 * @file forum-settings-ui.js
 * @description 索拉论坛二级设置页（基于 settings-form 与 dialog，管理刷新帖数、随机参考、同步与清空）
 */

import { DisposableStore } from '../../../shared/utils/dom.js';
import { getHostDoc } from '../core/host-env.js';
import { uiState, uiHooks } from '../core/state.js';
import { syncForumToWorldbook } from '../core/worldbook-sync.js';
import {
  DEFAULT_FORUM_CONFIG,
  getForumConfig,
  saveForumConfig,
  clearAllForum,
} from '../core/forum-store.js';
import { openOverlayView } from './shell-layout.js';
import { createSettingsBinder } from './kit/settings-form.js';
import { confirmDialog } from './kit/dialog.js';
import { showToast } from './kit/toast.js';
import { openForumDigestModal } from './forum-tab-ui.js';

let forumBinder = null;
let settingsStore = null;

const FORUM_SETTING_FIELDS = {
  posts_per_refresh: { type: 'range', selector: '#fx-frm-cfg-postcount', numberSelector: '#val-frmposts', min: 1, max: 5, defaultValue: 3 },
  ref_char_count: { type: 'range', selector: '#fx-frm-cfg-refchar', numberSelector: '#val-frmrefchar', min: 0, max: 5, defaultValue: 3 },
  auto_reply_player: { type: 'checkbox', selector: '#fx-frm-cfg-autoreply', defaultValue: true },
  auto_refresh: { type: 'checkbox', selector: '#fx-frm-cfg-autorefresh', defaultValue: false },
  floor_gap: { type: 'range', selector: '#fx-frm-cfg-floorgap', numberSelector: '#val-frmfloor', min: 3, max: 20, defaultValue: 8 },
  probability: { type: 'range', selector: '#fx-frm-cfg-prob', numberSelector: '#val-frmprob', min: 5, max: 100, step: 5, defaultValue: 25 },
  auto_notify: { type: 'checkbox', selector: '#fx-frm-cfg-notify', defaultValue: true },
  sync_to_mainline: { type: 'checkbox', selector: '#fx-frm-cfg-syncmain', defaultValue: true },
  sync_prioritize_interacted: { type: 'checkbox', selector: '#fx-frm-cfg-syncinteracted', defaultValue: true },
  sync_limit: { type: 'range', selector: '#fx-frm-cfg-synclimit', numberSelector: '#val-frmsynclim', min: 2, max: 8, defaultValue: 4 },
  sync_depth: { type: 'number', selector: '#fx-frm-cfg-syncdepth', min: 0, max: 20, defaultValue: 4 },
};

function createBinder(disposables) {
  return createSettingsBinder({
    root: '#fx-view-set-forum',
    doc: getHostDoc(),
    load: getForumConfig,
    defaults: DEFAULT_FORUM_CONFIG,
    fields: FORUM_SETTING_FIELDS,
    disposables,
    save: async (next) => {
      await saveForumConfig(next);
      syncForumToWorldbook().catch(() => {});
      if (uiState.activeRootTab === 'discover' && uiState.activeDiscoverSubView === 'forum') {
        uiHooks.renderForumView();
      }
    },
  });
}

export function fillForumSettingsUI() {
  if (forumBinder) {
    forumBinder.sync();
    return;
  }
  const tempBinder = createBinder(null);
  tempBinder.sync();
  tempBinder.dispose();
}

export function openForumSettingsView() {
  openOverlayView('set-forum', {
    beforeSync: fillForumSettingsUI,
    afterSync: () => forumBinder?.paintSliders?.(),
  });
}

export function bindForumSettingsEvents(disposables = null) {
  const doc = getHostDoc();
  const rootEl = doc?.querySelector?.('#fx-view-set-forum');
  if (!doc || !rootEl) return;

  settingsStore?.dispose?.();
  const store = new DisposableStore();
  settingsStore = store;
  if (disposables?.add) disposables.add(() => store.dispose());
  store.add(() => {
    if (settingsStore === store) {
      settingsStore = null;
      forumBinder = null;
    }
  });

  forumBinder = createBinder(store);

  const bindIdClick = (id, handler) => {
    const el = doc.getElementById(id);
    if (el) store.listen(el, 'click', handler);
  };

  bindIdClick('fx-frm-set-view-digest', () => openForumDigestModal());
  bindIdClick('fx-frm-clear-all', async () => {
    const ok = await confirmDialog({
      title: '清空论坛数据',
      message: '确定清空当前存档的全部论坛帖子、回复与配图吗？此操作不可撤销。',
      confirmText: '清空',
      danger: true,
    });
    if (!ok) return;
    await clearAllForum();
    syncForumToWorldbook().catch(() => {});
    uiState.forumStatusText = '';
    uiHooks.updateDiscoverBadge();
    uiHooks.renderDiscoverTab();
    uiHooks.renderForumView();
    showToast('已清空当前存档的论坛数据', { type: 'info' });
  });
  bindIdClick('fx-reset-forum-defaults', async () => {
    const ok = await confirmDialog({
      title: '恢复默认设置',
      message: '确定将论坛设置恢复为默认值吗？',
      confirmText: '恢复默认',
      danger: true,
    });
    if (!ok) return;
    await forumBinder.reset({ ...DEFAULT_FORUM_CONFIG });
    forumBinder.paintSliders();
    syncForumToWorldbook().catch(() => {});
    showToast('论坛设置已恢复默认', { type: 'success' });
  });
}
