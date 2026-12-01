/**
 * @file contact-list-ui.js
 * @description 飞讯联系人列表渲染、置顶/沉底/强解/删群/删自建角色与添加自定义角色（152×152 头像居中裁剪）
 */

import { escHtml } from '../../../shared/utils/dom.js';
import {
  FEIXUN_DB,
  getDefaultAvatarBase64,
} from '../data/feixun-db.js';
import {
  getHostDoc,
  getJQ,
  notify,
  apiGetVariables,
  apiInsertOrAssignVariables,
  apiUpdateVariablesWith,
  apiDeleteVariable,
  hostConfirm,
} from '../core/host-env.js';
import { uiHooks } from '../core/state.js';
import {
  getFeixunLogs,
  getFeixunGroups,
  getUnreadCounts,
} from '../core/storage-config.js';
import { fxPreloadImages } from '../core/image-cache.js';
import {
  getCurrentPlotWeight,
  fxResolveAvatar,
  fxResolveSignature,
  getKnownCharSet,
  getRoverStatus,
  getDisplayName,
  fxWashEmojiTags,
} from '../core/time-quote.js';
import { deletePhysicalFeixunMessage } from '../core/physical-sync.js';
import { switchSubView, updateCurrentTimeBarUI } from './shell-layout.js';

export function applyLiveAvatarSrc() {
  const p$ = getJQ();
  if (!p$) return;
  p$('#fx-contact-container .fx-avatar-list').each(function () {
    const key = p$(this).attr('data-char');
    const resolved = fxResolveAvatar(key);
    if (resolved && p$(this).attr('src') !== resolved) {
      p$(this).attr('src', resolved);
    }
  });
}

export async function renderContactList() {
  switchSubView('list');
  updateCurrentTimeBarUI();
  buildContactList();
  fxPreloadImages();
}

export function buildContactList() {
  const p$ = getJQ();
  if (!p$) return;
  const $list = p$('#fx-contact-container').empty();
  const currentPlotWeight = getCurrentPlotWeight();
  const chatVars = apiGetVariables({ type: 'chat' }) || {};
  const forcedUnlocks = Array.isArray(chatVars.fx_forced_unlocks) ? chatVars.fx_forced_unlocks.slice() : [];
  const knownSet = getKnownCharSet();
  const pinnedChars = Array.isArray(chatVars.fx_pinned_chars) ? chatVars.fx_pinned_chars.slice() : [];
  const bottomChars = Array.isArray(chatVars.fx_bottom_chars) ? chatVars.fx_bottom_chars.slice() : [];
  const unreadCounts = getUnreadCounts();
  const gCustom = apiGetVariables({ type: 'global' })?.fx_custom_chars || {};
  const cCustom = chatVars.fx_custom_chars || {};
  const customCharKeys = Object.keys(Object.assign({}, gCustom, cCustom));

  const searchTerm = String(p$('#fx-search-input').val() || '').toLowerCase();
  const allLogs = getFeixunLogs();
  const allGroups = getFeixunGroups();
  const roverStatus = getRoverStatus();

  let displayList = [];
  Object.entries(FEIXUN_DB.characters).forEach(([key, data]) => {
    if (key === '漂泊者（男）' || key === '漂泊者（女）') {
      let ok = false;
      if (roverStatus?.是否存在) {
        if (roverStatus.性别 === '男' && key === '漂泊者（男）') ok = true;
        if (roverStatus.性别 === '女' && key === '漂泊者（女）') ok = true;
      }
      if (!ok) return;
    }
    displayList.push({
      key,
      isGroup: false,
      data,
      isUnlocked: currentPlotWeight > data.plotWeight || forcedUnlocks.includes(key) || knownSet.has(key),
      isForced: forcedUnlocks.includes(key),
      isPinned: pinnedChars.includes(key),
      isBottom: bottomChars.includes(key),
      isCustomChar: customCharKeys.includes(key),
    });
  });

  Object.entries(allGroups).forEach(([key, groupData]) => {
    displayList.push({
      key,
      isGroup: true,
      data: groupData,
      isUnlocked: true,
      isForced: false,
      isPinned: pinnedChars.includes(key),
      isBottom: bottomChars.includes(key),
      isCustomChar: false,
    });
  });

  displayList = displayList.map((c) => {
    const logs = allLogs[c.key] || [];
    c.latestTime = 0;
    c.latestMsg = '';
    if (logs.length > 0) {
      const lastLog = logs[logs.length - 1];
      c.latestTime = lastLog.timestamp;
      if (lastLog.type === 'poke') {
        c.latestMsg = `[系统] ${lastLog.content}`;
      } else {
        const prefix = c.isGroup && !lastLog.isUser
          ? `${getDisplayName(lastLog.senderName)}: `
          : c.isGroup && lastLog.isUser
            ? '我: '
            : '';
        c.latestMsg = prefix + fxWashEmojiTags(lastLog.content);
      }
    }
    return c;
  });

  if (searchTerm) {
    displayList = displayList.filter((c) => getDisplayName(c.key).toLowerCase().includes(searchTerm));
  }

  displayList.sort((a, b) => {
    const aUnread = unreadCounts[a.key] || 0;
    const bUnread = unreadCounts[b.key] || 0;
    if (aUnread > 0 || bUnread > 0) {
      if (aUnread > 0 && bUnread === 0) return -1;
      if (bUnread > 0 && aUnread === 0) return 1;
    }
    if (a.isBottom !== b.isBottom) return a.isBottom ? 1 : -1;
    if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
    if (a.isUnlocked !== b.isUnlocked) return a.isUnlocked ? -1 : 1;
    if (!a.isUnlocked) return (b.data.plotWeight || 0) - (a.data.plotWeight || 0);
    if (a.latestTime || b.latestTime) return (b.latestTime || 0) - (a.latestTime || 0);
    return (b.data.plotWeight || 0) - (a.data.plotWeight || 0);
  });

  displayList.forEach((c) => {
    const lockedClass = c.isUnlocked ? '' : 'fx-locked';
    const displayName = escHtml(getDisplayName(c.key));
    const latestMsgHtml = c.latestMsg ? `<div class="fx-contact-latest-msg">${escHtml(c.latestMsg)}</div>` : '';
    const unlockHtml = c.isForced
      ? `<i class="fa-solid fa-unlock fx-relock-btn" title="重新锁定角色" data-char="${escHtml(c.key)}"></i>`
      : '';
    const groupTagHtml = c.isGroup ? '<span class="fx-group-tag">群聊</span>' : '';
    const signature = escHtml(
      c.isGroup ? `${(c.data.members || []).length} 人` : fxResolveSignature(c.key) || c.data.signature || ''
    );
    const badgeCount = unreadCounts[c.key] || 0;
    const badgeHtml = badgeCount > 0 ? `<div class="fx-unread-badge">${badgeCount > 99 ? '99+' : badgeCount}</div>` : '';

    let actionsHtml = '<div class="fx-contact-actions">';
    if (c.isUnlocked) {
      actionsHtml += `<i class="fa-solid fa-thumbtack fx-action-btn ${c.isPinned ? 'active-pin' : ''}" title="置顶" data-action="pin" data-char="${escHtml(c.key)}"></i>`;
      actionsHtml += `<i class="fa-solid fa-arrow-down fx-action-btn ${c.isBottom ? 'active-bottom' : ''}" title="沉底" data-action="bottom" data-char="${escHtml(c.key)}"></i>`;
      if (c.isGroup) actionsHtml += `<i class="fa-solid fa-trash-can fx-action-btn" title="解散群聊" data-action="delete-group" data-char="${escHtml(c.key)}"></i>`;
      if (c.isCustomChar) actionsHtml += `<i class="fa-solid fa-trash-can fx-action-btn" title="删除自定义角色" data-action="delete-char" data-char="${escHtml(c.key)}"></i>`;
    }
    actionsHtml += '</div>';

    const $item = p$(`
      <div class="fx-contact-item fx-anim-fade-up ${lockedClass}">
        <div style="position:relative;">
          <img src="${escHtml(fxResolveAvatar(c.key) || getDefaultAvatarBase64())}" class="fx-avatar-list" data-char="${escHtml(c.key)}">
          ${badgeHtml}
        </div>
        <div class="fx-contact-info">
          <div class="fx-contact-name"><span>${displayName}</span> ${groupTagHtml} ${unlockHtml}</div>
          <div class="fx-contact-sign">${signature}</div>
          ${latestMsgHtml}
        </div>
        ${actionsHtml}
      </div>
    `);

    $item.find('.fx-relock-btn').on('click', async function (e) {
      e.stopPropagation();
      const char = p$(this).attr('data-char');
      const idx = forcedUnlocks.indexOf(char);
      if (idx > -1) {
        forcedUnlocks.splice(idx, 1);
        await apiInsertOrAssignVariables({ fx_forced_unlocks: forcedUnlocks }, { type: 'chat' });
        notify('success', `已重新锁定：${getDisplayName(char)}`);
        buildContactList();
      }
    });

    $item.find('.fx-action-btn').on('click', async function (e) {
      e.stopPropagation();
      const action = p$(this).attr('data-action');
      const char = p$(this).attr('data-char');
      const dName = getDisplayName(char);
      if (action === 'pin') {
        if (pinnedChars.includes(char)) {
          pinnedChars.splice(pinnedChars.indexOf(char), 1);
          notify('info', `已取消置顶：${dName}`);
        } else {
          pinnedChars.push(char);
          const i = bottomChars.indexOf(char);
          if (i > -1) bottomChars.splice(i, 1);
          notify('success', `已置顶：${dName}`);
        }
        await apiInsertOrAssignVariables({ fx_pinned_chars: pinnedChars, fx_bottom_chars: bottomChars }, { type: 'chat' });
      } else if (action === 'bottom') {
        if (bottomChars.includes(char)) {
          bottomChars.splice(bottomChars.indexOf(char), 1);
          notify('info', `已取消沉底：${dName}`);
        } else {
          bottomChars.push(char);
          const i = pinnedChars.indexOf(char);
          if (i > -1) pinnedChars.splice(i, 1);
          notify('success', `已沉底：${dName}`);
        }
        await apiInsertOrAssignVariables({ fx_pinned_chars: pinnedChars, fx_bottom_chars: bottomChars }, { type: 'chat' });
      } else if (action === 'delete-group') {
        if (hostConfirm(`确定要解散群聊【${dName}】并删除所有记录吗？\n此操作将同步抹除正文中相关的通讯楼层！`)) {
          const groupLogs = getFeixunLogs()[char] || [];
          if (groupLogs.length > 0) {
            notify('info', '正在清理物理通讯记录，请稍候...');
            for (let i = 0; i < groupLogs.length; i++) await deletePhysicalFeixunMessage(char, groupLogs[i]);
          }
          try {
            const updated = await apiUpdateVariablesWith((v) => {
              if (v.feixun_logs && v.feixun_logs[char]) delete v.feixun_logs[char];
              if (v.fx_groups && v.fx_groups[char]) delete v.fx_groups[char];
              return v;
            }, { type: 'chat' });
            if (!updated) {
              await apiDeleteVariable(`feixun_logs.${char}`, { type: 'chat' });
              await apiDeleteVariable(`fx_groups.${char}`, { type: 'chat' });
            }
          } catch { /* ignore */ }
          notify('success', `已解散群聊：${dName}`);
        }
      } else if (action === 'delete-char') {
        if (hostConfirm(`确定要删除自定义角色【${dName}】吗？\n其聊天记录将保留，可重新创建同名角色。`)) {
          delete FEIXUN_DB.characters[char];
          try {
            await apiUpdateVariablesWith((v) => {
              if (v.fx_custom_chars && v.fx_custom_chars[char]) delete v.fx_custom_chars[char];
              if (Array.isArray(v.fx_pinned_chars)) v.fx_pinned_chars = v.fx_pinned_chars.filter((x) => x !== char);
              if (Array.isArray(v.fx_bottom_chars)) v.fx_bottom_chars = v.fx_bottom_chars.filter((x) => x !== char);
              if (Array.isArray(v.fx_forced_unlocks)) v.fx_forced_unlocks = v.fx_forced_unlocks.filter((x) => x !== char);
              return v;
            }, { type: 'chat' });
            await apiUpdateVariablesWith((v) => {
              if (v.fx_custom_chars && v.fx_custom_chars[char]) delete v.fx_custom_chars[char];
              return v;
            }, { type: 'global' });
            const groups = apiGetVariables({ type: 'chat' })?.fx_groups || {};
            let groupChanged = false;
            Object.keys(groups).forEach((gid) => {
              const g = groups[gid];
              if (g && Array.isArray(g.members) && g.members.includes(char)) {
                g.members = g.members.filter((m) => m !== char);
                groupChanged = true;
              }
            });
            if (groupChanged) await apiInsertOrAssignVariables({ fx_groups: groups }, { type: 'chat' });
          } catch (err) {
            console.warn('[终端] 删除自定义角色失败', err);
          }
          notify('success', `已删除自定义角色：${dName}`);
        }
      }
      buildContactList();
    });

    $item.on('click', async () => {
      if (!c.isUnlocked) {
        if (hostConfirm('当前角色未达到剧情解锁条件，是否强行提前解锁？')) {
          forcedUnlocks.push(c.key);
          await apiInsertOrAssignVariables({ fx_forced_unlocks: forcedUnlocks }, { type: 'chat' });
          uiHooks.openChat(c.key);
        }
      } else {
        uiHooks.openChat(c.key);
      }
    });
    $list.append($item);
  });
}

export function bindContactAndAddCharEvents() {
  const p$ = getJQ();
  const doc = getHostDoc();
  if (!p$) return;

  p$('#fx-search-input').on('input', () => {
    buildContactList();
    p$('#fx-search-clear').toggle(Boolean(p$('#fx-search-input').val()));
  });
  p$('#fx-search-clear').on('click', () => {
    const $inp = p$('#fx-search-input');
    $inp.val('').trigger('input');
    try { $inp.focus(); } catch { /* ignore */ }
  });

  p$('#fx-show-add-char').on('click', () => {
    switchSubView('add-char');
    p$('#fx-addchar-name, #fx-addchar-sig, #fx-addchar-avatar-input').val('');
    p$('#fx-addchar-avatar-preview').attr('src', '').hide();
    p$('#fx-addchar-avatar-placeholder .fa-camera').show();
  });

  p$('#fx-addchar-avatar-placeholder, #fx-addchar-avatar-preview').on('click', () => {
    const fileInp = p$('#fx-addchar-avatar-input')[0];
    if (fileInp) fileInp.click();
  });

  p$('#fx-addchar-avatar-input').on('change', function () {
    const file = this.files && this.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.addEventListener('load', (e) => {
      const img = new Image();
      img.addEventListener('load', () => {
        const canvas = (doc || document).createElement('canvas');
        const W = 152;
        const H = 152;
        canvas.width = W;
        canvas.height = H;
        const ctx = canvas.getContext('2d');
        const srcSize = Math.min(img.width, img.height);
        const sx = (img.width - srcSize) / 2;
        const sy = (img.height - srcSize) / 2;
        ctx.drawImage(img, sx, sy, srcSize, srcSize, 0, 0, W, H);
        let dataUrl;
        try { dataUrl = canvas.toDataURL('image/webp', 0.92); } catch { dataUrl = canvas.toDataURL('image/png'); }
        p$('#fx-addchar-avatar-preview').attr('src', dataUrl).show();
        p$('#fx-addchar-avatar-placeholder .fa-camera').hide();
      });
      img.addEventListener('error', () => notify('error', '图片加载失败'));
      img.src = String(e.target?.result || '');
    });
    reader.readAsDataURL(file);
  });

  p$('#fx-addchar-cancel').on('click', () => renderContactList());

  p$('#fx-addchar-confirm').on('click', async () => {
    const name = String(p$('#fx-addchar-name').val() || '').trim();
    if (!name) { notify('warning', '请输入角色名字'); return; }
    if (FEIXUN_DB.characters[name]) { notify('warning', '该角色名已存在：' + name); return; }
    const previewSrc = p$('#fx-addchar-avatar-preview').attr('src');
    const avatar = previewSrc || getDefaultAvatarBase64();
    const sig = String(p$('#fx-addchar-sig').val() || '').trim();
    const newChar = { name, avatar, signature: sig, plotWeight: 1 };
    FEIXUN_DB.characters[name] = newChar;
    try {
      const customChars = apiGetVariables({ type: 'chat' })?.fx_custom_chars || {};
      customChars[name] = newChar;
      await apiInsertOrAssignVariables({ fx_custom_chars: customChars }, { type: 'chat' });
      const gCustomChars = apiGetVariables({ type: 'global' })?.fx_custom_chars || {};
      gCustomChars[name] = newChar;
      await apiInsertOrAssignVariables({ fx_custom_chars: gCustomChars }, { type: 'global' });
      const pinnedChars = (apiGetVariables({ type: 'chat' })?.fx_pinned_chars || []).slice();
      if (!pinnedChars.includes(name)) pinnedChars.unshift(name);
      await apiInsertOrAssignVariables({ fx_pinned_chars: pinnedChars }, { type: 'chat' });
    } catch (e) {
      console.warn('[终端] 持久化自定义角色失败', e);
    }
    notify('success', '已创建自定义角色：' + name);
    renderContactList();
  });
}
