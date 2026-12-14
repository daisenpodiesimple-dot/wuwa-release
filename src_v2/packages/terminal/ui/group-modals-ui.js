/**
 * @file group-modals-ui.js
 * @description 飞讯发起群聊弹窗与群聊管理弹窗（改群名、邀请/请出群成员、2×2 拼图头像与随机群友反应）
 */

import { DisposableStore, asElement } from '../../../shared/utils/dom.js';
import { FEIXUN_DB, getDefaultAvatarBase64 } from '../data/feixun-db.js';
import {
  getJQ,
  getPlayerName,
  getNextMsgId,
  apiInsertOrAssignVariables,
} from '../core/host-env.js';
import { uiState, uiHooks, withStoreLock } from '../core/state.js';
import { registerRuntimeResettable } from '../core/services/store-kit.js';
import {
  getFeixunLogs,
  saveFeixunLogs,
  getFeixunGroups,
  saveFeixunGroups,
  getFxGlobalConfig,
  calcMsgCount,
} from '../core/storage-config.js';
import { fxNormalizeEmojiName } from '../core/image-cache.js';
import { isCharUnavailableToday, screenGroupAvailability } from '../core/availability-store.js';
import { getCurrentGameTime, getDisplayName } from '../core/time-quote.js';
import { togglePinContact, toggleBottomContact, dissolveGroupChat } from '../core/contact-ops.js';
import { fillGroupAvatar, setGroupAvatar } from '../core/group-assets-bridge.js';
import { cropSquareImageDataUrl } from './kit/media.js';
import { enqueueTask } from '../core/task-queue.js';
import { openModal, closeModal } from './kit/dialog.js';
import { showToast } from './kit/toast.js';
import { setHeaderTitle, setHeaderSubtitle } from './shell/shell-header.js';
import {
  getSortedUnlockedChars,
  buildCharPickerListHtml,
  resetPickerSearch,
  bindGroupPickerSearches,
  updateGrmConfirmBtn,
  updateCreateConfirmBtn,
  populateInviteList,
  populateKickList,
  renderGroupMgrProfile,
  renderGroupMgrOps,
  createGroupNoticeEntry,
} from './group-modals-render.js';

let activeGrmGroupId = null;
let groupModalsStore = null;

export function refreshGroupHeaderUI(groupId) {
  const p$ = getJQ();
  if (!p$) return;
  const group = getFeixunGroups()[groupId];
  if (!group) return;
  setHeaderSubtitle('群成员：' + (group.members || []).map((m) => getDisplayName(m)).join('、'));
  p$('#fx-mention-panel').empty().hide();
}

function triggerRandomGroupReaction(groupId) {
  const group = getFeixunGroups()[groupId];
  if (!group) return;
  const candidates = (group.members || []).filter((m) => m !== getPlayerName() && !isCharUnavailableToday(m));
  if (candidates.length === 0) return;
  const speaker = candidates[Math.floor(Math.random() * candidates.length)];
  const config = getFxGlobalConfig();
  enqueueTask({
    type: 'group',
    charKey: groupId,
    payload: {
      charKey: groupId,
      currentSpeaker: speaker,
      gameTime: getCurrentGameTime(),
      groupInfo: group,
      emojiListText: Object.keys(FEIXUN_DB.emojis).map((k) => `[表情: ${fxNormalizeEmojiName(k)}]`).join('、'),
      msgCount: calcMsgCount(config, true),
      hasSpoken: [getPlayerName()],
    },
  });
}

function switchGrmTab(p$, mode) {
  const isInvite = mode === 'invite';
  p$('#fx-grm-tab-invite').toggleClass('is-on', isInvite);
  p$('#fx-grm-tab-kick').toggleClass('is-on', !isInvite);
  p$('#fx-grm-invite-view, #fx-grm-invite-confirm').toggle(isInvite);
  p$('#fx-grm-kick-view, #fx-grm-kick-confirm').toggle(!isInvite);
}

export function openGroupMgrModal(groupId) {
  const p$ = getJQ();
  if (!p$ || !groupId || !String(groupId).startsWith('group_')) return;
  const group = getFeixunGroups()[groupId];
  if (!group) return;
  uiHooks.ensureModalsMounted?.();
  activeGrmGroupId = groupId;
  renderGroupMgrProfile(p$, groupId);
  renderGroupMgrOps(p$, groupId);
  switchGrmTab(p$, 'invite');
  populateInviteList(p$, groupId);
  p$('#fx-grm-name-input').val(group.name || '');
  openModal('#fx-group-mgr-modal', groupModalsStore ? { disposables: groupModalsStore } : {});
}

export function bindGroupModalsEvents(disposables = null) {
  const p$ = getJQ();
  if (!p$) return;

  groupModalsStore?.dispose();
  const store = new DisposableStore();
  groupModalsStore = store;
  registerRuntimeResettable('terminal:group-modals:session', () => { activeGrmGroupId = null; }, { scope: 'chat_changed' });
  registerRuntimeResettable('terminal:group-modals', () => {
    groupModalsStore?.dispose();
    groupModalsStore = null;
    activeGrmGroupId = null;
  }, { scope: 'teardown' });
  if (disposables?.add) disposables.add(() => store.dispose());

  const listenSel = (sel, evt, fn) => {
    const el = p$(sel)[0];
    if (el) store.listen(el, evt, fn);
  };

  bindGroupPickerSearches(p$, store);

  listenSel('#fx-show-create-group', 'click', () => {
    p$('#fx-group-members-list').html(buildCharPickerListHtml(getSortedUnlockedChars(), '暂无可用联系人'));
    resetPickerSearch(p$, '#fx-group-member-search', '#fx-group-member-search-clear', '#fx-group-members-list');
    p$('#fx-group-name').val('');
    openModal('#fx-group-modal', { disposables: store });
    updateCreateConfirmBtn(p$);
  });

  listenSel('#fx-group-members-list', 'change', () => updateCreateConfirmBtn(p$));
  listenSel('#fx-group-name', 'input', () => updateCreateConfirmBtn(p$));
  listenSel('#fx-cancel-group', 'click', () => closeModal('#fx-group-modal'));

  listenSel('#fx-confirm-group', 'click', async (e) => {
    const $btn = p$(e.currentTarget);
    if ($btn.prop('disabled')) return;
    const groupName = String(p$('#fx-group-name').val() || '').trim();
    const $checked = p$('#fx-group-members-list input:checked');
    if (!groupName || $checked.length < 2) {
      showToast(
        !groupName && $checked.length < 2 ? '请输入群聊名称并至少选择 2 位联系人' : !groupName ? '请先输入群聊名称' : '请至少选择 2 位联系人',
        { type: 'warning' }
      );
      return;
    }
    $btn.prop('disabled', true);
    try {
      const selectedMembers = [];
      $checked.each(function () { selectedMembers.push(p$(this).val()); });
      const members = [getPlayerName(), ...selectedMembers];
      const groupId = `group_fx_${Date.now()}`;
      const groupData = { groupId, name: groupName, avatar: getDefaultAvatarBase64(), members, createdAt: Date.now() };
      await withStoreLock(async () => {
        const allGroups = getFeixunGroups();
        const allLogs = getFeixunLogs();
        allGroups[groupId] = groupData;
        if (!allLogs[groupId]) allLogs[groupId] = [];
        allLogs[groupId].push(
          createGroupNoticeEntry('No.001', `群聊"${groupName}"已由 ${getPlayerName()} 创建。`),
          createGroupNoticeEntry(getNextMsgId(allLogs[groupId]), `群聊初始成员：${members.map((m) => getDisplayName(m)).join('、')}。`)
        );
        await apiInsertOrAssignVariables({ fx_groups: allGroups, feixun_logs: allLogs }, { type: 'chat' });
      });
      closeModal('#fx-group-modal');
      showToast('群聊创建成功！', { type: 'success' });
      uiHooks.buildContactList();
      screenGroupAvailability(groupId).catch(() => {});

      fillGroupAvatar(groupId, members);
    } finally {
      $btn.prop('disabled', false);
    }
  });

  listenSel('#fx-group-mgr-btn', 'click', () => {
    if (!uiState.currentChatChar || !uiState.currentChatChar.startsWith('group_')) return;
    openGroupMgrModal(uiState.currentChatChar);
  });
  listenSel('#fx-grm-close', 'click', () => closeModal('#fx-group-mgr-modal'));
  listenSel('#fx-grm-avatar', 'change', async ({ target }) => {
    const id = activeGrmGroupId;
    const file = target.files?.[0];
    if (!id || !file) return;
    target.value = '';
    target.disabled = true;
    try {
      const avatar = await cropSquareImageDataUrl(file);
      if (activeGrmGroupId !== id || !await setGroupAvatar(id, avatar)) return;
      if (activeGrmGroupId === id) renderGroupMgrProfile(p$, id);
      uiHooks.buildContactList();
      showToast('群头像已更新', { type: 'success' });
    } catch {
      showToast('群头像更换失败，请重新选图', { type: 'warning' });
    } finally {
      target.disabled = false;
    }
  });

  listenSel('#fx-grm-ops', 'click', async (e) => {
    const btn = asElement(e.target)?.closest('[data-grm-op]');
    if (!btn || !activeGrmGroupId) return;
    const op = btn.getAttribute('data-grm-op');
    if (op === 'pin') {
      await togglePinContact(activeGrmGroupId);
      renderGroupMgrOps(p$, activeGrmGroupId);
      uiHooks.buildContactList();
    } else if (op === 'bottom') {
      await toggleBottomContact(activeGrmGroupId);
      renderGroupMgrOps(p$, activeGrmGroupId);
      uiHooks.buildContactList();
    } else if (op === 'dissolve') {
      const targetId = activeGrmGroupId;
      if (await dissolveGroupChat(targetId)) {
        activeGrmGroupId = null;
        closeModal('#fx-group-mgr-modal');
        if (uiState.currentChatChar === targetId) { uiState.currentChatChar = null; uiHooks.renderContactList(); }
        else uiHooks.buildContactList();
      }
    }
  });

  listenSel('#fx-grm-name-save', 'click', async () => {
    const newName = String(p$('#fx-grm-name-input').val() || '').trim();
    if (!newName) { showToast('群名称不能为空', { type: 'warning' }); return; }
    const allGroups = getFeixunGroups();
    const group = allGroups[activeGrmGroupId];
    if (!group) return;
    const oldName = group.name || '';
    if (newName === oldName) { closeModal('#fx-group-mgr-modal'); return; }
    group.name = newName;
    await saveFeixunGroups(allGroups);
    await withStoreLock(async () => {
      const allLogs = getFeixunLogs();
      if (allLogs[activeGrmGroupId]) {
        allLogs[activeGrmGroupId].push(createGroupNoticeEntry(getNextMsgId(allLogs[activeGrmGroupId]), `群聊名称已由"${oldName}"修改为"${newName}"。`));
        await saveFeixunLogs(allLogs);
      }
    });
    if (uiState.currentChatChar === activeGrmGroupId) {
      setHeaderTitle(newName);
      refreshGroupHeaderUI(activeGrmGroupId);
      uiHooks.renderChatMessages(activeGrmGroupId, true);
    }
    renderGroupMgrProfile(p$, activeGrmGroupId);
    uiHooks.buildContactList();
    closeModal('#fx-group-mgr-modal');
    showToast('群名称已修改', { type: 'success' });
  });

  listenSel('#fx-grm-tab-invite', 'click', () => { switchGrmTab(p$, 'invite'); populateInviteList(p$, activeGrmGroupId); });
  listenSel('#fx-grm-tab-kick', 'click', () => { switchGrmTab(p$, 'kick'); populateKickList(p$, activeGrmGroupId); });
  listenSel('#fx-grm-invite-list', 'change', () => updateGrmConfirmBtn(p$, 'invite'));
  listenSel('#fx-grm-kick-list', 'change', () => updateGrmConfirmBtn(p$, 'kick'));

  const commitMemberChange = async (mode) => {
    const isInvite = mode === 'invite';
    const selected = [];
    p$(`${isInvite ? '#fx-grm-invite-list' : '#fx-grm-kick-list'} input:checked`).each(function () { selected.push(p$(this).val()); });
    if (selected.length === 0) return;
    const groupId = activeGrmGroupId;
    const allGroups = getFeixunGroups();
    const group = allGroups[groupId];
    if (!group) return;
    const names = selected.map((k) => getDisplayName(k)).join('、');
    if (isInvite) selected.forEach((key) => { if (!group.members.includes(key)) group.members.push(key); });
    else group.members = (group.members || []).filter((m) => !selected.includes(m));
    await saveFeixunGroups(allGroups);
    await withStoreLock(async () => {
      const allLogs = getFeixunLogs();
      if (!allLogs[groupId]) allLogs[groupId] = [];
      const notice = isInvite ? `${names} 被 ${getPlayerName()} 邀请进入了群聊` : `${names} 被 ${getPlayerName()} 请出了群聊`;
      allLogs[groupId].push(createGroupNoticeEntry(getNextMsgId(allLogs[groupId]), notice));
      await saveFeixunLogs(allLogs);
    });
    closeModal('#fx-group-mgr-modal');
    showToast(isInvite ? `已邀请 ${selected.length} 位新成员入群。` : `已请出 ${selected.length} 位成员。`, { type: 'success' });
    if (uiState.currentChatChar === groupId) { uiHooks.renderChatMessages(groupId, true); refreshGroupHeaderUI(groupId); }
    uiHooks.buildContactList();
    screenGroupAvailability(groupId).catch(() => {});
    triggerRandomGroupReaction(groupId);
  };

  listenSel('#fx-grm-invite-confirm', 'click', async (e) => { if (!p$(e.currentTarget).prop('disabled')) await commitMemberChange('invite'); });
  listenSel('#fx-grm-kick-confirm', 'click', async (e) => { if (!p$(e.currentTarget).prop('disabled')) await commitMemberChange('kick'); });
}
