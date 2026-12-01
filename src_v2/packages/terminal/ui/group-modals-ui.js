/**
 * @file group-modals-ui.js
 * @description 飞讯发起群聊弹窗与群聊管理弹窗（改群名、邀请/请出群成员、2×2 拼图头像与随机群友反应）
 */

import { escHtml } from '../../../shared/utils/dom.js';
import { FEIXUN_DB, getDefaultAvatarBase64 } from '../data/feixun-db.js';
import {
  getJQ,
  notify,
  generateUUID,
  getPlayerName,
  getNextMsgId,
  apiGetVariables,
  apiInsertOrAssignVariables,
} from '../core/host-env.js';
import { uiState, uiHooks, withStoreLock } from '../core/state.js';
import {
  getFeixunLogs,
  saveFeixunLogs,
  getFeixunGroups,
  saveFeixunGroups,
  getFxGlobalConfig,
  calcMsgCount,
} from '../core/storage-config.js';
import { fxNormalizeEmojiName } from '../core/image-cache.js';
import {
  getCurrentGameTime,
  getCurrentPlotWeight,
  getKnownCharSet,
  getRoverStatus,
  getDisplayName,
} from '../core/time-quote.js';
import { generateGroupAvatar } from '../core/group-assets-bridge.js';
import { enqueueTask } from '../core/task-queue.js';
import { buildContactList } from './contact-list-ui.js';

function getSortedUnlockedChars(excludeList = []) {
  const plotW = getCurrentPlotWeight();
  const chatVars = apiGetVariables({ type: 'chat' }) || {};
  const forced = chatVars.fx_forced_unlocks || [];
  const knownSet = getKnownCharSet();
  const pinnedChars = chatVars.fx_pinned_chars || [];
  const bottomChars = chatVars.fx_bottom_chars || [];
  const roverStatus = getRoverStatus();
  const available = [];

  Object.keys(FEIXUN_DB.characters).forEach((key) => {
    if (excludeList.includes(key)) return;
    if (key === '漂泊者（男）' || key === '漂泊者（女）') {
      let ok = false;
      if (roverStatus?.是否存在) {
        if (roverStatus.性别 === '男' && key === '漂泊者（男）') ok = true;
        if (roverStatus.性别 === '女' && key === '漂泊者（女）') ok = true;
      }
      if (!ok) return;
    }
    const data = FEIXUN_DB.characters[key];
    if (plotW > data.plotWeight || forced.includes(key) || knownSet.has(key)) {
      available.push({
        key,
        data,
        isPinned: pinnedChars.includes(key),
        isBottom: bottomChars.includes(key),
      });
    }
  });

  available.sort((a, b) => {
    if (a.isBottom !== b.isBottom) return a.isBottom ? 1 : -1;
    if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
    return (b.data.plotWeight || 0) - (a.data.plotWeight || 0);
  });
  return available;
}

export function refreshGroupHeaderUI(groupId) {
  const p$ = getJQ();
  if (!p$) return;
  const group = getFeixunGroups()[groupId];
  if (!group) return;
  const signText = '群成员：' + (group.members || []).map((m) => getDisplayName(m)).join('、');
  const $sign = p$('#fx-header-sign');
  $sign.text(signText).show().removeClass('fx-marquee');
  setTimeout(() => {
    const domNode = $sign[0];
    if (domNode && domNode.scrollWidth > domNode.clientWidth + 2) {
      $sign.html(`<div class="fx-marquee-content"><span>${escHtml(signText)}</span><span style="padding-left:30px;">${escHtml(signText)}</span></div>`).addClass('fx-marquee');
    }
  }, 400);

  const $mentionPanel = p$('#fx-mention-panel').empty().hide();
  const $allItem = p$('<div class="fx-mention-item" style="color:#4a9eff;font-weight:bold;border-bottom:1px solid var(--fx-border);margin-bottom:3px;">@所有人</div>');
  $allItem.on('click', () => {
    const $input = p$('#fx-input');
    $input.val(($input.val() || '') + '@所有人 ').trigger('input');
    $mentionPanel.hide();
  });
  $mentionPanel.append($allItem);
  (group.members || []).forEach((m) => {
    if (m !== getPlayerName()) {
      const dName = getDisplayName(m);
      const $mItem = p$(`<div class="fx-mention-item">@${escHtml(dName)}</div>`);
      $mItem.on('click', () => {
        const $input = p$('#fx-input');
        $input.val(($input.val() || '') + `@${dName} `).trigger('input');
        $mentionPanel.hide();
      });
      $mentionPanel.append($mItem);
    }
  });
}

function triggerRandomGroupReaction(groupId) {
  const group = getFeixunGroups()[groupId];
  if (!group) return;
  const candidates = (group.members || []).filter((m) => m !== getPlayerName());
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

export function bindGroupModalsEvents() {
  const p$ = getJQ();
  if (!p$) return;

  // 发起群聊
  p$('#fx-show-create-group').on('click', () => {
    const $list = p$('#fx-group-members-list').empty();
    const availableChars = getSortedUnlockedChars();
    availableChars.forEach((c) => {
      $list.append(`<label class="fx-modal-char"><input type="checkbox" value="${escHtml(c.key)}"><img src="${escHtml(c.data.avatar)}" style="width:30px;height:30px;border-radius:50%;object-fit:cover;"><span>${escHtml(getDisplayName(c.key))}</span></label>`);
    });
    p$('#fx-group-name').val('');
    p$('#fx-group-modal').css('display', 'flex');
    const $confirmBtn = p$('#fx-confirm-group');
    $confirmBtn.addClass('fx-disabled').css({ opacity: 0.4, cursor: 'not-allowed' });
    const validate = () => {
      const ok = String(p$('#fx-group-name').val() || '').trim() !== '' && p$('#fx-group-members-list input:checked').length >= 2;
      $confirmBtn.toggleClass('fx-disabled', !ok).css({ opacity: ok ? 1 : 0.4, cursor: ok ? 'pointer' : 'not-allowed' });
    };
    $list.find('input[type="checkbox"]').on('change', validate);
    p$('#fx-group-name').off('input.fxGrp').on('input.fxGrp', validate);
  });

  p$('#fx-cancel-group').on('click', () => p$('#fx-group-modal').hide());
  p$('#fx-confirm-group').on('click', async function () {
    const $btn = p$(this);
    if ($btn.prop('disabled')) return;
    const groupName = String(p$('#fx-group-name').val() || '').trim();
    const $checked = p$('#fx-group-members-list input:checked');
    if (!groupName || $checked.length < 2) {
      if (!groupName && $checked.length < 2) notify('warning', '请输入群聊名称并至少选择 2 位联系人');
      else if (!groupName) notify('warning', '请先输入群聊名称');
      else notify('warning', '请至少选择 2 位联系人');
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
        allLogs[groupId].push({
          msgId: 'No.001', globalMsgId: generateUUID(), timestamp: Date.now(), gameTime: getCurrentGameTime(),
          isUser: false, senderName: '系统', content: `群聊"${groupName}"已由 ${getPlayerName()} 创建。`,
          type: 'poke', isInjected: false, injectedFloorId: null,
        });
        allLogs[groupId].push({
          msgId: getNextMsgId(allLogs[groupId]), globalMsgId: generateUUID(), timestamp: Date.now(), gameTime: getCurrentGameTime(),
          isUser: false, senderName: '系统', content: `群聊初始成员：${members.map((m) => getDisplayName(m)).join('、')}。`,
          type: 'poke', isInjected: false, injectedFloorId: null,
        });
        await apiInsertOrAssignVariables({ fx_groups: allGroups, feixun_logs: allLogs }, { type: 'chat' });
      });
      p$('#fx-group-modal').hide();
      notify('success', '群聊创建成功！');
      buildContactList();

      generateGroupAvatar(members).then(async (avatarBase64) => {
        if (!avatarBase64 || avatarBase64 === groupData.avatar) return;
        await withStoreLock(async () => {
          const freshGroups = getFeixunGroups();
          if (freshGroups[groupId]) {
            freshGroups[groupId].avatar = avatarBase64;
            await saveFeixunGroups(freshGroups);
          }
        });
        if (!uiState.currentChatChar) buildContactList();
      }).catch(() => {});
    } finally {
      $btn.prop('disabled', false);
    }
  });

  // 群聊管理
  let fxGrmGroupId = null;
  const updateGrmConfirmBtn = (mode) => {
    const checked = mode === 'invite' ? p$('#fx-grm-invite-list input:checked').length : p$('#fx-grm-kick-list input:checked').length;
    const $btn = mode === 'invite' ? p$('#fx-grm-invite-confirm') : p$('#fx-grm-kick-confirm');
    $btn.prop('disabled', checked === 0).css({ opacity: checked > 0 ? 1 : 0.4, cursor: checked > 0 ? 'pointer' : 'not-allowed' });
  };

  const populateInviteList = (groupId) => {
    const group = getFeixunGroups()[groupId];
    const $list = p$('#fx-grm-invite-list').empty();
    const available = getSortedUnlockedChars(group?.members || []);
    if (available.length === 0) {
      $list.append('<div style="font-size:12px; color:var(--fx-time); padding:8px;">没有可邀请的联系人。</div>');
      updateGrmConfirmBtn('invite');
      return;
    }
    available.forEach((c) => {
      $list.append(`<label class="fx-modal-char"><input type="checkbox" value="${escHtml(c.key)}"><img src="${escHtml(c.data.avatar)}" style="width:30px;height:30px;border-radius:50%;object-fit:cover;"><span>${escHtml(getDisplayName(c.key))}</span></label>`);
    });
    $list.find('input[type=checkbox]').on('change', () => updateGrmConfirmBtn('invite'));
    updateGrmConfirmBtn('invite');
  };

  const populateKickList = (groupId) => {
    const group = getFeixunGroups()[groupId];
    const $list = p$('#fx-grm-kick-list').empty();
    const kickable = (group?.members || []).filter((m) => m !== getPlayerName());
    if (kickable.length === 0) {
      $list.append('<div style="font-size:12px; color:var(--fx-time); padding:8px;">没有可请出的成员。</div>');
      updateGrmConfirmBtn('kick');
      return;
    }
    kickable.forEach((m) => {
      const av = FEIXUN_DB.characters[m]?.avatar || '';
      $list.append(`<label class="fx-modal-char"><input type="checkbox" value="${escHtml(m)}">${av ? `<img src="${escHtml(av)}" style="width:30px;height:30px;border-radius:50%;object-fit:cover;">` : ''}<span>${escHtml(getDisplayName(m))}</span></label>`);
    });
    $list.find('input[type=checkbox]').on('change', () => updateGrmConfirmBtn('kick'));
    updateGrmConfirmBtn('kick');
  };

  p$('#fx-group-mgr-btn').on('click', () => {
    if (!uiState.currentChatChar || !uiState.currentChatChar.startsWith('group_')) return;
    fxGrmGroupId = uiState.currentChatChar;
    p$('#fx-grm-tab-invite').addClass('fx-btn-primary');
    p$('#fx-grm-tab-kick').removeClass('fx-btn-primary');
    p$('#fx-grm-invite-view, #fx-grm-invite-confirm').show();
    p$('#fx-grm-kick-view, #fx-grm-kick-confirm').hide();
    populateInviteList(fxGrmGroupId);
    p$('#fx-grm-name-input').val(getFeixunGroups()[fxGrmGroupId]?.name || '');
    p$('#fx-group-mgr-modal').css('display', 'flex');
  });

  p$('#fx-grm-close').on('click', () => p$('#fx-group-mgr-modal').hide());
  p$('#fx-grm-name-save').on('click', async () => {
    const newName = String(p$('#fx-grm-name-input').val() || '').trim();
    if (!newName) { notify('warning', '群名称不能为空'); return; }
    const allGroups = getFeixunGroups();
    const group = allGroups[fxGrmGroupId];
    if (!group) return;
    const oldName = group.name || '';
    if (newName === oldName) { p$('#fx-group-mgr-modal').hide(); return; }
    group.name = newName;
    await saveFeixunGroups(allGroups);
    await withStoreLock(async () => {
      const allLogs = getFeixunLogs();
      if (allLogs[fxGrmGroupId]) {
        allLogs[fxGrmGroupId].push({
          msgId: getNextMsgId(allLogs[fxGrmGroupId]), globalMsgId: generateUUID(), timestamp: Date.now(),
          gameTime: getCurrentGameTime(), isUser: false, senderName: '系统',
          content: `群聊名称已由"${oldName}"修改为"${newName}"。`, type: 'poke', isInjected: false, injectedFloorId: null,
        });
        await saveFeixunLogs(allLogs);
      }
    });
    p$('#fx-header-title').text(newName);
    refreshGroupHeaderUI(fxGrmGroupId);
    if (uiState.currentChatChar === fxGrmGroupId) uiHooks.renderChatMessages(fxGrmGroupId, true);
    p$('#fx-group-mgr-modal').hide();
    notify('success', '群名称已修改');
  });

  p$('#fx-grm-tab-invite').on('click', () => {
    p$('#fx-grm-tab-invite').addClass('fx-btn-primary');
    p$('#fx-grm-tab-kick').removeClass('fx-btn-primary');
    p$('#fx-grm-invite-view, #fx-grm-invite-confirm').show();
    p$('#fx-grm-kick-view, #fx-grm-kick-confirm').hide();
    populateInviteList(fxGrmGroupId);
  });
  p$('#fx-grm-tab-kick').on('click', () => {
    p$('#fx-grm-tab-kick').addClass('fx-btn-primary');
    p$('#fx-grm-tab-invite').removeClass('fx-btn-primary');
    p$('#fx-grm-kick-view, #fx-grm-kick-confirm').show();
    p$('#fx-grm-invite-view, #fx-grm-invite-confirm').hide();
    populateKickList(fxGrmGroupId);
  });

  p$('#fx-grm-invite-confirm').on('click', async function () {
    if (p$(this).prop('disabled')) return;
    const selected = [];
    p$('#fx-grm-invite-list input:checked').each(function () { selected.push(p$(this).val()); });
    if (selected.length === 0) return;
    const groupId = fxGrmGroupId;
    const allGroups = getFeixunGroups();
    const group = allGroups[groupId];
    if (!group) return;
    selected.forEach((key) => { if (!group.members.includes(key)) group.members.push(key); });
    const names = selected.map((k) => getDisplayName(k)).join('、');
    await saveFeixunGroups(allGroups);
    await withStoreLock(async () => {
      const allLogs = getFeixunLogs();
      if (!allLogs[groupId]) allLogs[groupId] = [];
      allLogs[groupId].push({
        msgId: getNextMsgId(allLogs[groupId]), globalMsgId: generateUUID(), timestamp: Date.now(),
        gameTime: getCurrentGameTime(), isUser: false, senderName: '系统',
        content: `${names} 被 ${getPlayerName()} 邀请进入了群聊`, type: 'poke', isInjected: false, injectedFloorId: null,
      });
      await saveFeixunLogs(allLogs);
    });
    p$('#fx-group-mgr-modal').hide();
    notify('success', `已邀请 ${selected.length} 位新成员入群。`);
    if (uiState.currentChatChar === groupId) { uiHooks.renderChatMessages(groupId, true); refreshGroupHeaderUI(groupId); }
    triggerRandomGroupReaction(groupId);
  });

  p$('#fx-grm-kick-confirm').on('click', async function () {
    if (p$(this).prop('disabled')) return;
    const selected = [];
    p$('#fx-grm-kick-list input:checked').each(function () { selected.push(p$(this).val()); });
    if (selected.length === 0) return;
    const groupId = fxGrmGroupId;
    const allGroups = getFeixunGroups();
    const group = allGroups[groupId];
    if (!group) return;
    const names = selected.map((k) => getDisplayName(k)).join('、');
    group.members = (group.members || []).filter((m) => !selected.includes(m));
    await saveFeixunGroups(allGroups);
    await withStoreLock(async () => {
      const allLogs = getFeixunLogs();
      if (!allLogs[groupId]) allLogs[groupId] = [];
      allLogs[groupId].push({
        msgId: getNextMsgId(allLogs[groupId]), globalMsgId: generateUUID(), timestamp: Date.now(),
        gameTime: getCurrentGameTime(), isUser: false, senderName: '系统',
        content: `${names} 被 ${getPlayerName()} 请出了群聊`, type: 'poke', isInjected: false, injectedFloorId: null,
      });
      await saveFeixunLogs(allLogs);
    });
    p$('#fx-group-mgr-modal').hide();
    notify('success', `已请出 ${selected.length} 位成员。`);
    if (uiState.currentChatChar === groupId) { uiHooks.renderChatMessages(groupId, true); refreshGroupHeaderUI(groupId); }
    triggerRandomGroupReaction(groupId);
  });
}
