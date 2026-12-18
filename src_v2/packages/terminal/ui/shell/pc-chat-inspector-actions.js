/**
 * @file ui/shell/pc-chat-inspector-actions.js
 * @description PC 宽屏会话右侧栏 2×3 快捷操作网格、动作分发、一键邀请弹窗与快捷请出确认流
 */

import { DisposableStore, escHtml } from '../../../../shared/utils/dom.js';
import { uiHooks } from '../../core/state.js';
import { getFeixunGroups, getFeixunLogs } from '../../core/storage-config.js';
import { getContactFlags, togglePinContact } from '../../core/contact-ops.js';
import { fxEnterBatchMode } from '../../core/send-delete.js';
import { getDisplayName } from '../../core/time-quote.js';
import { confirmDialog, openModal, closeModal } from '../kit/dialog.js';
import { showToast } from '../kit/toast.js';
import { bindAvatarFallback } from '../kit/avatar-media.js';
import { bindCharPickerSearch } from '../kit/list-widgets.js';
import { openCharTagsModal } from '../char-tags-modal.js';
import { openGroupMgrModal, mutateGroupMembers } from '../group-modals-ui.js';
import { getSortedUnlockedChars, buildCharPickerListHtml } from '../group-modals-render.js';
import { openSummaryModal } from '../summary-modal-ui.js';

export const INVITE_PLUS_SVG = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
export const KICK_X_SVG = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12"/></svg>';
export const SEARCH_LENS_SVG = '<svg class="fx-member-search-ico" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.6-3.6"/></svg>';

const Q_ICONS = {
  'group-mgr': '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="3.5"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a3.5 3.5 0 0 1 0 6.75"/></svg>',
  'char-tags': '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="9.2" cy="11" r="2.2"/><path d="M6 16.5c.8-1.6 2-2.3 3.2-2.3s2.4.7 3.2 2.3"/><path d="M14.5 10h4M14.5 14h3"/></svg>',
  summary: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v18H6.5A2.5 2.5 0 0 1 4 18.5Z"/><path d="M4 18.5A2.5 2.5 0 0 1 6.5 16H20"/><path d="M9 8h6M9 12h4"/></svg>',
  'batch-msg': '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="4.5" width="6" height="6" rx="1.2"/><path d="M5.2 7.5l1.2 1.2 2-2.2"/><path d="M13 7.5h7.5"/><rect x="3.5" y="13.5" width="6" height="6" rx="1.2"/><path d="M13 16.5h7.5"/></svg>',
  'toggle-pin': '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 17v5"/><path d="M9 4h6l1 6 2.5 2.5V14h-13v-1.5L8 10l1-6Z"/></svg>',
  'feixun-settings': '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.08a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.08a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/></svg>',
  'api-settings': '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22v-5"/><path d="M9 8V2"/><path d="M15 8V2"/><path d="M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8Z"/></svg>',
};

const activeKickKeys = new Set();

export function buildInspectorQuickGridHtml(chatKey, isGroup) {
  let isPinned = false;
  try { isPinned = Boolean(chatKey && getContactFlags(chatKey)?.isPinned); } catch { /* ignore */ }
  const firstTile = isGroup
    ? { act: 'group-mgr', label: '群聊管理', title: '群聊管理（改群名/沉底/解散）' }
    : { act: 'char-tags', label: '角色资料', title: '查看或编辑角色资料' };
  const tiles = [
    firstTile,
    { act: 'summary', label: '记忆归档', title: '记忆归档日志' },
    { act: 'batch-msg', label: '批量管理', title: '批量勾选删除消息' },
    { act: 'toggle-pin', label: isPinned ? '已置顶' : '置顶聊天', title: isPinned ? '取消置顶聊天' : '置顶聊天', active: isPinned },
    { act: 'feixun-settings', label: '飞讯设置', title: '飞讯设置 / 会话外观' },
    { act: 'api-settings', label: '独立 API', title: '独立 API 设置' },
  ];
  const html = tiles.map((t) =>
    `<button type="button" class="fx-pcd-qbtn${t.active ? ' is-active' : ''}" data-drawer-act="${t.act}" title="${escHtml(t.title)}" aria-label="${escHtml(t.title)}">${Q_ICONS[t.act] || ''}<span>${escHtml(t.label)}</span></button>`
  ).join('');
  return `<div class="fx-pcd-qgrid">${html}</div>`;
}

export function openQuickInviteModal(groupId, { onDone } = {}) {
  if (!groupId || !String(groupId).startsWith('group_')) return null;
  const group = getFeixunGroups?.()?.[groupId];
  if (!group) return null;

  const modalId = 'fx-quick-invite-modal';
  const modalStore = new DisposableStore();
  const candidates = getSortedUnlockedChars(group.members || []);
  const bodyHtml = `
    <div class="fx-qi-wrap">
      <div class="fx-member-search-box">
        ${SEARCH_LENS_SVG}
        <input type="text" id="fx-qi-search" class="fx-member-search-input" placeholder="搜索联系人..." autocomplete="off">
        <span class="fx-member-search-clear" id="fx-qi-search-clear" style="display:none;">✕</span>
      </div>
      <div id="fx-qi-list" class="fx-qi-list">${buildCharPickerListHtml(candidates, '没有可邀请的联系人')}</div>
    </div>`;
  const footerHtml =
    '<button type="button" class="fx-set-btn" data-dialog-close="1">取消</button>' +
    '<button type="button" class="fx-set-btn is-primary" id="fx-qi-confirm" disabled>确认邀请</button>';

  const handle = openModal({
    id: modalId,
    size: 'sm',
    title: '邀请群成员',
    extraClass: 'fx-qi-modal',
    bodyHtml,
    footerHtml,
    onClose: () => modalStore.dispose(),
  });
  const modalEl = handle?.el;
  if (!modalEl) { modalStore.dispose(); return null; }

  bindCharPickerSearch({
    rootEl: modalEl,
    inputSel: '#fx-qi-search',
    clearSel: '#fx-qi-search-clear',
    listSel: '#fx-qi-list',
    disposables: modalStore,
  });
  bindAvatarFallback(modalEl, { disposables: modalStore });

  const listEl = modalEl.querySelector('#fx-qi-list');
  const confirmBtn = modalEl.querySelector('#fx-qi-confirm');
  let submitting = false;

  const getSelected = () => Array.from(listEl?.querySelectorAll?.('input[type="checkbox"]:checked') || [])
    .map((inp) => String(inp.value || '').trim())
    .filter(Boolean);

  const syncConfirmBtn = () => {
    if (!confirmBtn) return;
    const count = getSelected().length;
    confirmBtn.disabled = submitting || count === 0;
    confirmBtn.textContent = count > 0 ? `确认邀请 (${count})` : '确认邀请';
  };

  if (listEl) modalStore.listen(listEl, 'change', syncConfirmBtn);
  if (confirmBtn) {
    modalStore.listen(confirmBtn, 'click', async () => {
      if (submitting) return;
      const selected = getSelected();
      if (selected.length === 0) return;
      submitting = true;
      syncConfirmBtn();
      try {
        await mutateGroupMembers(groupId, 'invite', selected);
        closeModal(modalId);
        onDone?.();
      } finally {
        submitting = false;
      }
    });
  }
  return handle;
}

export async function handleQuickKickMember(groupId, memberKey, { onDone } = {}) {
  const mk = String(memberKey || '').trim();
  if (!groupId || !String(groupId).startsWith('group_') || !mk) return { ok: false, changed: [], remaining: 0 };
  const guardKey = `${groupId}:${mk}`;
  if (activeKickKeys.has(guardKey)) return { ok: false, changed: [], remaining: 0 };
  activeKickKeys.add(guardKey);
  try {
    const displayName = getDisplayName(mk);
    const ask = typeof uiHooks.confirmDialog === 'function' ? uiHooks.confirmDialog : confirmDialog;
    const ok = await ask({
      title: '请出群成员',
      message: `确定将「${displayName}」请出群聊吗？`,
      confirmText: '请出',
      danger: true,
    });
    if (!ok) return { ok: false, changed: [], remaining: 0 };
    const res = await mutateGroupMembers(groupId, 'kick', [mk]);
    if (res?.ok) onDone?.();
    return res;
  } finally {
    activeKickKeys.delete(guardKey);
  }
}

export async function dispatchInspectorAction(panel, act, chatKey, { refreshDrawer } = {}) {
  const ck = String(chatKey || '');
  if (act === 'group-mgr' && ck.startsWith('group_')) {
    openGroupMgrModal(ck);
  } else if (act === 'char-tags' && ck && !ck.startsWith('group_')) {
    openCharTagsModal(ck, { onClose: refreshDrawer });
  } else if (act === 'summary' && ck) {
    openSummaryModal(ck);
  } else if (act === 'batch-msg' && ck) {
    const logs = getFeixunLogs?.()?.[ck] || [];
    if (!logs.length) {
      showToast('当前暂无可管理的消息', { type: 'info' });
      return;
    }
    fxEnterBatchMode(ck);
  } else if (act === 'toggle-pin' && ck) {
    await togglePinContact(ck);
    uiHooks.buildContactList?.();
    refreshDrawer?.();
  } else if (act === 'feixun-settings' || act === 'appearance') {
    panel?.querySelector?.('[data-open-fx-settings]')?.click?.();
  } else if (act === 'api-settings') {
    panel?.querySelector?.('[data-open-fx-api]')?.click?.();
  } else if (act === 'quick-invite' && ck.startsWith('group_')) {
    openQuickInviteModal(ck, { onDone: refreshDrawer });
  }
}
