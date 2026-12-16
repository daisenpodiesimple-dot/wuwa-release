/**
 * @file group-modals-render.js
 * @description 群聊/主动名单弹窗共享的已解锁角色排序、选择器渲染与群管视图装配
 */

import { escHtml } from '../../../shared/utils/dom.js';
import { FEIXUN_DB, getDefaultAvatarBase64 } from '../data/feixun-db.js';
import { apiGetVariables, generateUUID, getPlayerName } from '../core/host-env.js';
import { getFeixunGroups } from '../core/storage-config.js';
import {
  getCurrentGameTime,
  getCurrentPlotWeight,
  getRoverStatus,
  getDisplayName,
  fxResolveAvatar,
} from '../core/time-quote.js';
import { isCharContactUnlocked, getLogsSnapshot } from '../core/contact-unlock.js';
import { getContactFlags } from '../core/contact-ops.js';
import { renderAvatarHtml, bindAvatarFallback } from './kit/avatar-media.js';
import { renderCharPicker, filterCharPickerDom, bindCharPickerSearch } from './kit/list-widgets.js';

export function getSortedUnlockedChars(opts = {}) {
  const excludeList = Array.isArray(opts) ? opts : opts?.excludeList || [];
  const includeKeys = Array.isArray(opts) ? [] : opts?.includeKeys || [];

  const plotW = getCurrentPlotWeight();
  const mvuStat = apiGetVariables({ type: 'message', message_id: -1 })?.stat_data || {};
  const mvuRoles = mvuStat['角色'] || {};
  const isRoverPlayer = mvuStat['玩家']?.['是否是漂泊者'] !== false;
  const chatVars = apiGetVariables({ type: 'chat' }) || {};
  const forced = chatVars.fx_forced_unlocks || [];
  const gCustom = apiGetVariables({ type: 'global' })?.fx_custom_chars || {};
  const cCustom = chatVars.fx_custom_chars || {};
  const customKeys = Object.keys(Object.assign({}, gCustom, cCustom));
  const allLogs = getLogsSnapshot();
  const pinnedChars = chatVars.fx_pinned_chars || [];
  const bottomChars = chatVars.fx_bottom_chars || [];
  const roverStatus = getRoverStatus();
  const available = [];

  Object.keys(FEIXUN_DB.characters).forEach((key) => {
    if (excludeList.includes(key)) return;
    if (key === '漂泊者（男）' || key === '漂泊者（女）') {
      const ok = roverStatus?.是否存在 && ((roverStatus.性别 === '男' && key === '漂泊者（男）') || (roverStatus.性别 === '女' && key === '漂泊者（女）'));
      if (!ok) return;
    }
    const data = FEIXUN_DB.characters[key];
    const unlocked = isCharContactUnlocked(key, {
      data, mvuRoles, isRoverPlayer, plotWeight: plotW, forcedUnlocks: forced, customKeys, allLogs, statData: mvuStat,
    });
    if (unlocked || includeKeys.includes(key)) {
      available.push({
        key,
        data,
        name: getDisplayName(key),
        avatar: fxResolveAvatar(key) || data.avatar || '',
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

export function buildCharPickerListHtml(items, emptyText = '未找到匹配的联系人', selected = []) {
  return renderCharPicker({ items, mode: 'multi', selected, showSearch: false, emptyText });
}

export function resetPickerSearch(p$, inputSel, clearSel, listSel) {
  const $inp = p$(inputSel);
  if ($inp.length) $inp.val('');
  const clearEl = p$(clearSel)[0];
  if (clearEl?.style) clearEl.style.display = 'none';
  const listEl = p$(listSel)[0];
  if (listEl) filterCharPickerDom(listEl, '');
}

export function bindGroupPickerSearches(p$, store) {
  const specs = [
    ['#fx-group-modal', '#fx-group-member-search', '#fx-group-member-search-clear', '#fx-group-members-list'],
    ['#fx-grm-invite-view', '#fx-grm-invite-search', '#fx-grm-invite-search-clear', '#fx-grm-invite-list'],
    ['#fx-grm-kick-view', '#fx-grm-kick-search', '#fx-grm-kick-search-clear', '#fx-grm-kick-list'],
  ];
  for (const [rootSel, inputSel, clearSel, listSel] of specs) {
    bindCharPickerSearch({ rootEl: p$(rootSel)[0], inputSel, clearSel, listSel, disposables: store });
  }
  [p$('#fx-group-modal')[0], p$('#fx-group-mgr-modal')[0]].forEach((el) => {
    if (el) bindAvatarFallback(el, { disposables: store });
  });
}

export function updateGrmConfirmBtn(p$, mode) {
  const checked = mode === 'invite' ? p$('#fx-grm-invite-list input:checked').length : p$('#fx-grm-kick-list input:checked').length;
  const $btn = mode === 'invite' ? p$('#fx-grm-invite-confirm') : p$('#fx-grm-kick-confirm');
  $btn.prop('disabled', checked === 0).toggleClass('fx-btn-disabled', checked === 0);
}

export function updateCreateConfirmBtn(p$) {
  const ok = String(p$('#fx-group-name').val() || '').trim() !== '' && p$('#fx-group-members-list input:checked').length >= 2;
  p$('#fx-confirm-group').toggleClass('fx-disabled fx-btn-disabled', !ok);
}

export function populateInviteList(p$, groupId) {
  const group = getFeixunGroups()[groupId];
  p$('#fx-grm-invite-list').html(buildCharPickerListHtml(getSortedUnlockedChars(group?.members || []), '没有可邀请的联系人'));
  resetPickerSearch(p$, '#fx-grm-invite-search', '#fx-grm-invite-search-clear', '#fx-grm-invite-list');
  updateGrmConfirmBtn(p$, 'invite');
}

export function populateKickList(p$, groupId) {
  const group = getFeixunGroups()[groupId];
  const kickable = (group?.members || [])
    .filter((m) => m !== getPlayerName())
    .map((m) => ({ key: m, name: getDisplayName(m), avatar: fxResolveAvatar(m) || FEIXUN_DB.characters[m]?.avatar || '' }));
  p$('#fx-grm-kick-list').html(buildCharPickerListHtml(kickable, '没有可请出的成员'));
  resetPickerSearch(p$, '#fx-grm-kick-search', '#fx-grm-kick-search-clear', '#fx-grm-kick-list');
  updateGrmConfirmBtn(p$, 'kick');
}

export function renderGroupMgrProfile(p$, groupId) {
  const group = getFeixunGroups()[groupId];
  if (!group) return;
  const name = group.name || '未命名群聊';
  const avatar = fxResolveAvatar(groupId) || getDefaultAvatarBase64();
  const members = group.members || [];
  const avatarHtml = renderAvatarHtml({
    src: avatar,
    name,
    fallbackChar: name.slice(0, 1),
    imgClass: 'fx-prof-avatar',
    fallbackClass: 'fx-prof-avatar fx-prof-avatar-fb',
  });
  p$('#fx-grm-profile').html(
    `<label for="fx-grm-avatar" class="fx-prof-avatar-edit" title="更换群头像">${avatarHtml}<span class="fx-prof-avatar-cam"><i class="fa-solid fa-camera"></i></span></label>
    <div class="fx-prof-head-meta"><div class="fx-prof-name-row"><span class="fx-prof-name">${escHtml(name)}</span><span class="fx-gender-badge is-male">${members.length} 人</span></div><div class="fx-prof-sign">${escHtml(members.map((m) => getDisplayName(m)).join('、') || '暂无成员')}</div></div>`
  );
}

export function renderGroupMgrOps(p$, groupId) {
  const cur = getContactFlags(groupId);
  p$('#fx-grm-ops').html(
    `<button type="button" class="fx-prof-act-btn${cur.isPinned ? ' is-active' : ''}" data-grm-op="pin"><i class="fa-solid fa-thumbtack"></i><span>${cur.isPinned ? '取消置顶' : '置顶聊天'}</span></button>` +
    `<button type="button" class="fx-prof-act-btn${cur.isBottom ? ' is-active' : ''}" data-grm-op="bottom"><i class="fa-solid fa-arrow-down"></i><span>${cur.isBottom ? '取消沉底' : '沉底收纳'}</span></button>` +
    `<button type="button" class="fx-prof-act-btn is-full is-danger" data-grm-op="dissolve"><i class="fa-solid fa-trash-can"></i><span>解散群聊</span></button>`
  );
}

export function createGroupNoticeEntry(msgId, content) {
  return {
    msgId,
    globalMsgId: generateUUID(),
    timestamp: Date.now(),
    gameTime: getCurrentGameTime(),
    isUser: false,
    senderName: '系统',
    content,
    type: 'poke',
    isInjected: false,
    injectedFloorId: null,
  };
}
