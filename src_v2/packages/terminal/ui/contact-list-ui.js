/**
 * @file contact-list-ui.js
 * @description 飞讯联系人列表渲染（WhatsApp iOS 风格无缝排版）与角色资料/群聊管理统一入口
 */

import { DisposableStore, asElement, escHtml } from '../../../shared/utils/dom.js';
import {
  FEIXUN_DB,
  getDefaultAvatarBase64,
} from '../data/feixun-db.js';
import {
  getJQ,
  apiGetVariables,
  apiInsertOrAssignVariables,
} from '../core/host-env.js';
import { sharedQueue, uiHooks, uiState } from '../core/state.js';
import { registerRuntimeResettable } from '../core/services/store-kit.js';
import {
  getFeixunLogs,
  getFeixunGroups,
  getUnreadCounts,
} from '../core/storage-config.js';
import { fxPreloadImages } from '../core/image-cache.js';
import {
  getCurrentGameTime,
  fxParseGameTime,
  getCurrentPlotWeight,
  fxResolveAvatar,
  fxResolveSignature,
  getRoverStatus,
  getDisplayName,
  fxWashEmojiTags,
} from '../core/time-quote.js';
import { isCharContactUnlocked } from '../core/contact-unlock.js';
import { switchSubView, updateCurrentTimeBarUI } from './shell-layout.js';
import { bindToggleSearchBar } from './kit/overlay.js';
import { confirmDialog } from './kit/dialog.js';
import { bindAvatarFallback } from './kit/avatar-media.js';
import { openCharTagsModal } from './char-tags-modal.js';
import { openGroupMgrModal } from './group-modals-ui.js';
import { bindAddCharEvents } from './add-char-ui.js';
import { formatChatMediaSummary } from './chat-media-render.js';

let contactListStore = null;

const GROUP_BADGE_SVG =
  '<span class="fx-group-badge" title="群聊" aria-label="群聊"><svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M16 11c1.66 0 2.99-1.34 2.99-3S17.66 5 16 5s-3 1.34-3 3 1.34 3 3 3Zm-8 0c1.66 0 2.99-1.34 2.99-3S9.66 5 8 5 5 6.34 5 8s1.34 3 3 3Zm0 2c-2.33 0-7 1.17-7 3.5V19h14v-2.5c0-2.33-4.67-3.5-7-3.5Zm8 0c-.29 0-.62.02-.97.05 1.16.84 1.97 1.97 1.97 3.45V19h6v-2.5c0-2.33-4.67-3.5-7-3.5Z"/></svg></span>';
const LOCK_BADGE_SVG =
  '<span class="fx-ci-lock-badge" aria-hidden="true"><svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg></span>';
const FORCED_FLAG_SVG =
  '<span class="fx-forced-flag" title="已提前解锁（可在右侧资料菜单中重新锁定）" aria-hidden="true"><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.6-1.6"/></svg></span>';
const PIN_ICO_SVG =
  '<span class="fx-ci-state-ico is-pin" title="已置顶" aria-hidden="true"><i class="fa-solid fa-thumbtack"></i></span>';
const BOTTOM_ICO_SVG =
  '<span class="fx-ci-state-ico is-bottom" title="已沉底" aria-hidden="true"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14"/><path d="m19 12-7 7-7-7"/></svg></span>';
const MORE_BTN_SVG =
  '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>';

const contactMetaMap = new Map();
let cachedIsRoverPlayer = true;

function formatContactTime(gameTimeStr, nowParsed) {
  const parsed = fxParseGameTime(gameTimeStr);
  if (!parsed) return '';
  if (nowParsed) {
    const diffDays = nowParsed.totalDays - parsed.totalDays;
    if (diffDays === 0) return parsed.hhmm || `${parsed.month}月${parsed.day}日`;
    if (diffDays === 1) return '昨天';
    if (diffDays >= 2 && diffDays <= 6) return `${diffDays}天前`;
    if (parsed.year === nowParsed.year && diffDays > 6) return `${parsed.month}月${parsed.day}日`;
  }
  return `${parsed.month}月${parsed.day}日`;
}

function formatPreviewContent(rawText) {
  const mediaSummary = formatChatMediaSummary(rawText);
  if (mediaSummary) return mediaSummary;
  return fxWashEmojiTags(rawText)
    .replace(/\[表情[：:]\s*([^\]]+)\]/g, '[$1]')
    .replace(/\s+/g, ' ')
    .trim();
}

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
  contactMetaMap.clear();

  const currentPlotWeight = getCurrentPlotWeight();
  const mvuStat = apiGetVariables({ type: 'message', message_id: -1 })?.stat_data || {};
  const mvuRoles = mvuStat['角色'] || {};
  const isRoverPlayer = mvuStat['玩家']?.['是否是漂泊者'] !== false;
  cachedIsRoverPlayer = isRoverPlayer;

  const chatVars = apiGetVariables({ type: 'chat' }) || {};
  const forcedUnlocks = Array.isArray(chatVars.fx_forced_unlocks) ? chatVars.fx_forced_unlocks.slice() : [];
  const pinnedChars = Array.isArray(chatVars.fx_pinned_chars) ? chatVars.fx_pinned_chars.slice() : [];
  const bottomChars = Array.isArray(chatVars.fx_bottom_chars) ? chatVars.fx_bottom_chars.slice() : [];
  const unreadCounts = getUnreadCounts();
  const gCustom = apiGetVariables({ type: 'global' })?.fx_custom_chars || {};
  const cCustom = chatVars.fx_custom_chars || {};
  const customCharKeys = Object.keys(Object.assign({}, gCustom, cCustom));
  const customCharSet = new Set(customCharKeys);

  const searchTerm = String(p$('#fx-search-input').val() || '').toLowerCase();
  const allLogs = getFeixunLogs();
  const allGroups = getFeixunGroups();
  const roverStatus = getRoverStatus();
  const nowParsed = fxParseGameTime(getCurrentGameTime());
  const activeTask =
    sharedQueue.isQueueRunning && sharedQueue.generationQueue.length > 0
      ? sharedQueue.generationQueue[0]
      : null;
  const TYPING_TASK_TYPES = new Set(['private', 'proactive', 'group', 'poke']);
  const typingKey =
    activeTask && !activeTask._cancelled && TYPING_TASK_TYPES.has(activeTask.type)
      ? activeTask.charKey || ''
      : '';
  const typingSpeaker =
    activeTask?.type === 'group'
      ? activeTask.payload?.currentSpeaker || ''
      : activeTask?.type === 'poke'
        ? activeTask.payload?.targetName || ''
        : '';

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
    const isUnlocked = isCharContactUnlocked(key, {
      data, mvuRoles, isRoverPlayer, plotWeight: currentPlotWeight,
      forcedUnlocks, customKeys: customCharKeys, allLogs, statData: mvuStat,
    });
    displayList.push({
      key, isGroup: false, data, isUnlocked,
      isCustom: customCharSet.has(key),
      isForced: forcedUnlocks.includes(key),
      isPinned: pinnedChars.includes(key),
      isBottom: bottomChars.includes(key),
    });
  });

  Object.entries(allGroups).forEach(([key, groupData]) => {
    displayList.push({
      key, isGroup: true, data: groupData, isUnlocked: true, isCustom: false, isForced: false,
      isPinned: pinnedChars.includes(key), isBottom: bottomChars.includes(key),
    });
  });

  displayList = displayList.map((c) => {
    const logs = allLogs[c.key] || [];
    c.latestTime = 0; c.latestTimeText = ''; c.latestMsg = ''; c.hasLogs = logs.length > 0;
    if (logs.length > 0) {
      const lastLog = logs[logs.length - 1];
      c.latestTime = lastLog.timestamp || 0;
      c.latestTimeText = formatContactTime(lastLog.gameTime, nowParsed);
      if (lastLog.type === 'poke') {
        c.latestMsg = String(lastLog.content || '').trim();
      } else if (lastLog.type === 'proactive_error') {
        c.latestMsg = '[通讯传输失败，点击重试]';
      } else {
        const prefix = c.isGroup ? (lastLog.isUser ? '我: ' : `${getDisplayName(lastLog.senderName)}: `) : '';
        c.latestMsg = prefix + formatPreviewContent(lastLog.content);
      }
    }
    return c;
  });

  if (searchTerm) {
    displayList = displayList.filter(
      (c) =>
        getDisplayName(c.key).toLowerCase().includes(searchTerm) ||
        String(c.key).toLowerCase().includes(searchTerm)
    );
  }

  displayList.sort((a, b) => {
    const aUnread = unreadCounts[a.key] || 0;
    const bUnread = unreadCounts[b.key] || 0;
    if (aUnread > 0 || bUnread > 0) {
      if (aUnread > 0 && bUnread === 0) return -1;
      if (bUnread > 0 && aUnread === 0) return 1;
    }
    const aBot = a.isBottom && a.isUnlocked;
    const bBot = b.isBottom && b.isUnlocked;
    if (aBot !== bBot) return aBot ? 1 : -1;
    const aPin = a.isPinned && a.isUnlocked;
    const bPin = b.isPinned && b.isUnlocked;
    if (aPin !== bPin) return aPin ? -1 : 1;
    if (a.isUnlocked !== b.isUnlocked) return a.isUnlocked ? -1 : 1;
    if (!a.isUnlocked) return (b.data.plotWeight || 0) - (a.data.plotWeight || 0);
    if (a.latestTime || b.latestTime) return (b.latestTime || 0) - (a.latestTime || 0);
    return (b.data.plotWeight || 0) - (a.data.plotWeight || 0);
  });

  const rowsHtml = [];
  displayList.forEach((c) => {
    const rawDisplayName = getDisplayName(c.key);
    const displayName = escHtml(rawDisplayName);
    const avatarUrl = fxResolveAvatar(c.key) || getDefaultAvatarBase64();
    const memberCount = c.isGroup ? (c.data.members || []).length : 0;
    const rawSig = c.isGroup ? `${memberCount} 位成员` : fxResolveSignature(c.key) || c.data.signature || '';
    const badgeCount = unreadCounts[c.key] || 0;
    const isTyping = typingKey === c.key;

    contactMetaMap.set(c.key, {
      key: c.key, displayName: rawDisplayName, isGroup: c.isGroup, isUnlocked: c.isUnlocked, isCustom: Boolean(c.isCustom),
    });

    const rowClasses = ['fx-contact-item'];
    if (!c.isUnlocked) rowClasses.push('fx-locked');
    if (c.isPinned && c.isUnlocked) rowClasses.push('is-pinned');
    const badgeHtml = badgeCount > 0 ? `<span class="fx-unread-badge">${badgeCount > 99 ? '99+' : badgeCount}</span>` : '';
    const lockHtml = !c.isUnlocked ? LOCK_BADGE_SVG : '';
    const groupHtml = c.isGroup ? GROUP_BADGE_SVG : '';
    const forcedHtml = c.isForced ? FORCED_FLAG_SVG : '';
    const timeHtml = c.latestTimeText ? `<span class="fx-ci-time">${escHtml(c.latestTimeText)}</span>` : '';

    let previewClass = 'fx-ci-preview';
    let previewHtml = '';
    if (isTyping) {
      const typingLabel =
        c.isGroup && typingSpeaker
          ? `${escHtml(getDisplayName(typingSpeaker))} 正在输入...`
          : '正在输入...';
      previewHtml = `<span class="fx-ci-typing">${typingLabel}</span>`;
    } else if (c.hasLogs && c.latestMsg) {
      previewClass += ' is-msg';
      previewHtml = escHtml(c.latestMsg);
    } else {
      previewClass += ' is-sign';
      previewHtml = escHtml(rawSig);
    }

    const stateIcoHtml = c.isUnlocked ? (c.isPinned ? PIN_ICO_SVG : c.isBottom ? BOTTOM_ICO_SVG : '') : '';
    const moreBtnHtml = c.isUnlocked || c.isCustom
      ? `<button type="button" class="fx-ci-more-btn" data-char="${escHtml(c.key)}" title="${c.isGroup ? '群聊管理' : '角色资料'}" aria-label="${c.isGroup ? '群聊管理' : '角色资料'}">${MORE_BTN_SVG}</button>`
      : '';

    rowsHtml.push(`
      <div class="${rowClasses.join(' ')}" data-char="${escHtml(c.key)}">
        <div class="fx-ci-avatar-wrap${isTyping ? ' is-typing' : ''}">
          <img src="${escHtml(avatarUrl)}" class="fx-avatar-list" data-char="${escHtml(c.key)}" data-avatar-fallback="${escHtml(rawDisplayName.slice(0, 1))}" data-avatar-fallback-class="fx-avatar-list fx-avatar-fallback" alt="">
          ${badgeHtml}${lockHtml}
        </div>
        <div class="fx-ci-body">
          <div class="fx-ci-top">
            <div class="fx-ci-title-group"><span class="fx-contact-name">${displayName}</span>${groupHtml}${forcedHtml}</div>
            ${timeHtml}
          </div>
          <div class="fx-ci-bottom"><div class="${previewClass}">${previewHtml}</div><div class="fx-ci-meta-right">${stateIcoHtml}${moreBtnHtml}</div></div>
        </div>
      </div>
    `);
  });

  $list.html(rowsHtml.join(''));
}

export function bindContactAndAddCharEvents(disposables = null) {
  const p$ = getJQ();
  if (!p$) return;

  contactListStore?.dispose();
  const store = new DisposableStore();
  contactListStore = store;
  registerRuntimeResettable('terminal:contact-list', () => contactListStore?.dispose(), { scope: 'teardown' });
  if (disposables?.add) disposables.add(() => store.dispose());

  const containerEl = p$('#fx-contact-container')[0];
  if (containerEl) {
    bindAvatarFallback(containerEl, { disposables: store });
    store.listen(containerEl, 'click', async (e) => {
      const el = asElement(e.target);
      const moreBtn = el?.closest('.fx-ci-more-btn');
      if (moreBtn) {
        e.stopPropagation();
        const charKey = moreBtn.getAttribute('data-char');
        const meta = charKey ? contactMetaMap.get(charKey) : null;
        if (!meta || (!meta.isUnlocked && !meta.isCustom)) return;
        if (meta.isGroup) openGroupMgrModal(charKey);
        else openCharTagsModal(charKey);
        return;
      }

      const row = el?.closest('.fx-contact-item');
      if (!row) return;
      const charKey = row.getAttribute('data-char');
      const meta = charKey ? contactMetaMap.get(charKey) : null;
      if (!meta) return;

      if (!meta.isUnlocked) {
        const dName = meta.displayName;
        const warnMsg = meta.isCustom
          ? `自定义角色「${dName}」当前设为正文认识并交换飞讯后解锁。\n\n正常解锁方式：在正文中向对方询问或交换联系方式即可自动解锁（也可点击右侧 ··· 修改角色资料或解锁方式）。\n\n确定要现在强制提前解锁吗？`
          : cachedIsRoverPlayer
            ? `「${dName}」尚未达到剧情解锁进度。\n\n正常解锁方式：推进主线剧情，或在正文中向对方询问/交换联系方式即可解锁。\n\n⚠️ 强制提前解锁可能导致角色对话与当前剧情脱节或提前剧透。确定要强行解锁吗？`
            : `尚未获得「${dName}」的飞讯联系方式。\n\n正常解锁方式：在正文中向对方询问或交换联系方式即可自动解锁。\n\n⚠️ 强制提前解锁可能导致对方在飞讯中还不认识你或引发剧情逻辑错位。确定要强行解锁吗？`;
        const confirmed = await confirmDialog({
          title: '提前解锁联系人',
          message: warnMsg,
          confirmText: '解锁',
          cancelText: '取消',
          disposables: store,
        });
        if (confirmed) {
          const chatVars = apiGetVariables({ type: 'chat' }) || {};
          const forcedUnlocks = Array.isArray(chatVars.fx_forced_unlocks) ? chatVars.fx_forced_unlocks.slice() : [];
          if (!forcedUnlocks.includes(charKey)) forcedUnlocks.push(charKey);
          await apiInsertOrAssignVariables({ fx_forced_unlocks: forcedUnlocks }, { type: 'chat' });
          uiState.chatReturnTarget = null;
          uiHooks.openChat(charKey);
        }
        return;
      }

      uiState.chatReturnTarget = null;
      uiHooks.openChat(charKey);
    });
  }

  bindToggleSearchBar({
    btnSel: '#fx-header-search-btn',
    barSel: '#fx-list-search-bar',
    inputSel: '#fx-search-input',
    clearSel: '#fx-search-clear',
    focusDelay: 40,
    onSearch: () => buildContactList(),
  });

  bindAddCharEvents(renderContactList, store);
}
