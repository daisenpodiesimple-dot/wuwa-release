/**
 * @file contact-list-ui.js
 * @description 飞讯联系人列表渲染（WhatsApp iOS 风格无缝排版）与角色资料/群聊管理统一入口
 */

import { DisposableStore, asElement, escHtml } from '../../../shared/utils/dom.js';
import { FEIXUN_DB, getDefaultAvatarBase64 } from '../data/feixun-db.js';
import { getHostDoc, getJQ, apiGetVariables, apiInsertOrAssignVariables } from '../core/host-env.js';
import { sharedQueue, uiHooks, uiState } from '../core/state.js';
import { registerRuntimeResettable } from '../core/services/store-kit.js';
import { getFeixunLogs, getFeixunGroups, getUnreadCounts } from '../core/storage-config.js';
import { fxPreloadImages } from '../core/image-cache.js';
import {
  getCurrentGameTime, fxParseGameTime, getCurrentPlotWeight, fxResolveAvatar,
  fxResolveSignature, getRoverStatus, getDisplayName, fxWashEmojiTags,
} from '../core/time-quote.js';
import { isCharContactUnlocked } from '../core/contact-unlock.js';
import { forceUnlockContact } from '../core/contact-ops.js';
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
const DEFAULT_GROUP_AVATAR_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100"><rect width="100" height="100" fill="#e2e8f0"/><circle cx="65" cy="41" r="11.5" fill="#94a3b8"/><path d="M51 80c1.5-11 7.5-17 15.5-17 8 0 14 6 15.5 17z" fill="#94a3b8"/><circle cx="39" cy="39" r="13.5" fill="#64748b"/><path d="M16 80c2-14 11-22 23-22s21 8 23 22z" fill="#64748b"/></svg>';
const getDefaultGroupAvatarUrl = () => `data:image/svg+xml;base64,${btoa(DEFAULT_GROUP_AVATAR_SVG)}`;

const contactMetaMap = new Map();
const renderedContactCache = new Map();
let renderedContactOrder = [];
let cachedIsRoverPlayer = true;

function getTypingState() {
  const activeTask = sharedQueue.isQueueRunning && sharedQueue.generationQueue.length > 0 ? sharedQueue.generationQueue[0] : null;
  const TYPES = new Set(['private', 'proactive', 'group', 'poke']);
  const typingKey = activeTask && !activeTask._cancelled && TYPES.has(activeTask.type) ? activeTask.charKey || '' : '';
  const typingSpeaker = activeTask?.type === 'group' ? activeTask.payload?.currentSpeaker || '' : activeTask?.type === 'poke' ? activeTask.payload?.targetName || '' : '';
  return { typingKey, typingSpeaker };
}

function buildContactRowInfo(c, { unreadCounts, typingKey, typingSpeaker, nowParsed, allLogs }) {
  const logs = allLogs[c.key] || [];
  let latestTime = 0, latestTimeText = '', latestMsg = '';
  if (logs.length > 0) {
    const lastLog = logs[logs.length - 1];
    latestTime = lastLog.timestamp || 0;
    latestTimeText = formatContactTime(lastLog.gameTime, nowParsed);
    if (lastLog.type === 'poke') latestMsg = String(lastLog.content || '').trim();
    else if (lastLog.type === 'proactive_error') latestMsg = '[通讯传输失败，点击重试]';
    else latestMsg = (c.isGroup ? (lastLog.isUser ? '我: ' : `${getDisplayName(lastLog.senderName)}: `) : '') + formatPreviewContent(lastLog.content);
  }
  const rawDisplayName = getDisplayName(c.key);
  const avatarUrl = fxResolveAvatar(c.key) || (c.isGroup ? getDefaultGroupAvatarUrl() : getDefaultAvatarBase64());
  const memberCount = c.isGroup ? (c.data?.members || []).length : 0;
  const rawSig = c.isGroup ? `${memberCount} 位成员` : fxResolveSignature(c.key) || c.data?.signature || '';
  const badgeCount = unreadCounts[c.key] || 0;
  const isTyping = typingKey === c.key;
  const typingLabel = isTyping ? (c.isGroup && typingSpeaker ? `${getDisplayName(typingSpeaker)} 正在输入...` : '正在输入...') : '';
  let previewClass = 'fx-ci-preview', previewText = '';
  if (isTyping) previewText = typingLabel;
  else if (logs.length > 0 && latestMsg) { previewClass += ' is-msg'; previewText = latestMsg; }
  else { previewClass += ' is-sign'; previewText = rawSig; }
  const selected = uiState.activeSubView === 'chat' && uiState.currentChatChar === c.key;
  const structSig = `${c.isUnlocked ? 1 : 0}|${c.isPinned ? 1 : 0}|${c.isBottom ? 1 : 0}|${c.isForced ? 1 : 0}|${c.isCustom ? 1 : 0}|${+selected}`;
  const sig = `${structSig}|${badgeCount}|${isTyping ? 1 : 0}|${typingLabel}|${latestTimeText}|${previewClass}|${previewText}|${avatarUrl}|${rawDisplayName}`;
  return { ...c, selected, latestTime, latestTimeText, latestMsg, hasLogs: logs.length > 0, rawDisplayName, avatarUrl, badgeCount, isTyping, typingLabel, previewClass, previewText, structSig, sig };
}

function contactRowClass(c) {
  return ['fx-contact-item', !c.isUnlocked && 'fx-locked', c.isPinned && c.isUnlocked && 'is-pinned', c.selected && 'is-current'].filter(Boolean).join(' ');
}

function buildContactRowHtml(c) {
  const rowCls = contactRowClass(c);
  const badgeHtml = c.badgeCount > 0 ? `<span class="fx-unread-badge">${c.badgeCount > 99 ? '99+' : c.badgeCount}</span>` : '';
  const timeHtml = c.latestTimeText ? `<span class="fx-ci-time">${escHtml(c.latestTimeText)}</span>` : '';
  const prevHtml = c.isTyping ? `<span class="fx-ci-typing">${escHtml(c.typingLabel)}</span>` : escHtml(c.previewText);
  const stateIco = c.isUnlocked ? (c.isPinned ? PIN_ICO_SVG : c.isBottom ? BOTTOM_ICO_SVG : '') : '';
  const moreBtn = c.isUnlocked || c.isCustom ? `<button type="button" class="fx-ci-more-btn" data-char="${escHtml(c.key)}" title="${c.isGroup ? '群聊管理' : '角色资料'}" aria-label="${c.isGroup ? '群聊管理' : '角色资料'}">${MORE_BTN_SVG}</button>` : '';
  return `<div class="${rowCls}" data-char="${escHtml(c.key)}" title="${escHtml(c.rawDisplayName)}"><div title="${escHtml(c.rawDisplayName)}" class="fx-ci-avatar-wrap${c.isTyping ? ' is-typing' : ''}"><img src="${escHtml(c.avatarUrl)}" class="fx-avatar-list" data-char="${escHtml(c.key)}" data-avatar-fallback="${escHtml(c.rawDisplayName.slice(0, 1))}" data-avatar-fallback-class="fx-avatar-list fx-avatar-fallback" loading="lazy" decoding="async" alt="">${badgeHtml}${!c.isUnlocked ? LOCK_BADGE_SVG : ''}</div><div class="fx-ci-body"><div class="fx-ci-top"><div class="fx-ci-title-group"><span class="fx-contact-name">${escHtml(c.rawDisplayName)}</span>${c.isGroup ? GROUP_BADGE_SVG : ''}${c.isForced ? FORCED_FLAG_SVG : ''}</div>${timeHtml}</div><div class="fx-ci-bottom"><div class="${c.previewClass}">${prevHtml}</div><div class="fx-ci-meta-right">${stateIco}${moreBtn}</div></div></div></div>`;
}

function patchContactRowDom(rowEl, doc, info) {
  if (!rowEl || !doc) return;
  rowEl.className = contactRowClass(info);
  rowEl.title = info.rawDisplayName;
  const avWrap = rowEl.querySelector('.fx-ci-avatar-wrap');
  if (avWrap) {
    avWrap.classList.toggle('is-typing', info.isTyping);
    avWrap.title = info.rawDisplayName;
    const img = avWrap.querySelector('.fx-avatar-list'), fb = info.rawDisplayName.slice(0, 1);
    if (img) {
      if (img.getAttribute('src') !== info.avatarUrl) img.setAttribute('src', info.avatarUrl);
      if (img.getAttribute('data-avatar-fallback') !== fb) img.setAttribute('data-avatar-fallback', fb);
    }
    let badge = avWrap.querySelector('.fx-unread-badge');
    if (info.badgeCount > 0) {
      const txt = info.badgeCount > 99 ? '99+' : String(info.badgeCount);
      if (!badge) {
        badge = doc.createElement('span');
        badge.className = 'fx-unread-badge';
        const lockEl = avWrap.querySelector('.fx-ci-lock-badge');
        if (lockEl && typeof avWrap.insertBefore === 'function') avWrap.insertBefore(badge, lockEl);
        else avWrap.appendChild(badge);
      }
      if (badge.textContent !== txt) badge.textContent = txt;
    } else if (badge) badge.remove();
  }
  const topEl = rowEl.querySelector('.fx-ci-top');
  if (topEl) {
    const nameEl = topEl.querySelector('.fx-contact-name');
    if (nameEl && nameEl.textContent !== info.rawDisplayName) nameEl.textContent = info.rawDisplayName;
    let timeEl = topEl.querySelector('.fx-ci-time');
    if (info.latestTimeText) {
      if (!timeEl) { timeEl = doc.createElement('span'); timeEl.className = 'fx-ci-time'; topEl.appendChild(timeEl); }
      if (timeEl.textContent !== info.latestTimeText) timeEl.textContent = info.latestTimeText;
    } else if (timeEl) timeEl.remove();
  }
  const prevEl = rowEl.querySelector('.fx-ci-preview');
  if (prevEl) {
    prevEl.className = info.previewClass;
    if (info.isTyping) prevEl.innerHTML = `<span class="fx-ci-typing">${escHtml(info.typingLabel)}</span>`;
    else prevEl.textContent = info.previewText;
  }
}

function syncCachedContactRow(cached, containerEl, doc, p$, info) {
  if (cached.structSig === info.structSig) { patchContactRowDom(cached.rowEl, doc, info); cached.sig = info.sig; return; }
  const html = buildContactRowHtml(info), t = doc.createElement('div');
  t.innerHTML = html;
  let nextRow = t.children?.[0] || null;
  if (!nextRow && p$) { p$(t).html(html); nextRow = t.children?.[0] || null; }
  if (nextRow) {
    if (typeof cached.rowEl.replaceWith === 'function') cached.rowEl.replaceWith(nextRow);
    else if (typeof containerEl?.insertBefore === 'function') { containerEl.insertBefore(nextRow, cached.rowEl); if (typeof cached.rowEl.remove === 'function') cached.rowEl.remove(); else containerEl.removeChild?.(cached.rowEl); }
    else if (containerEl?.children && typeof containerEl.children.splice === 'function') { const i = Array.from(containerEl.children).indexOf(cached.rowEl); if (i >= 0) { nextRow.parentNode = containerEl; cached.rowEl.parentNode = null; containerEl.children.splice(i, 1, nextRow); } }
    cached.rowEl = nextRow;
  } else patchContactRowDom(cached.rowEl, doc, info);
  cached.sig = info.sig;
  cached.structSig = info.structSig;
}

export function patchContactRow(charKey) {
  const [doc, cached] = [getHostDoc(), renderedContactCache.get(charKey)];
  const containerEl = getJQ()?.('#fx-contact-container')[0];
  if (!doc || !cached?.rowEl || (containerEl && cached.rowEl.parentNode !== containerEl)) return false;
  const meta = contactMetaMap.get(charKey);
  const allGroups = getFeixunGroups();
  const isGroup = Boolean(meta?.isGroup || allGroups[charKey]);
  const data = isGroup ? allGroups[charKey] : FEIXUN_DB.characters[charKey];
  if (!data) return false;
  const chatVars = apiGetVariables({ type: 'chat' }) || {};
  const pinnedChars = Array.isArray(chatVars.fx_pinned_chars) ? chatVars.fx_pinned_chars : [];
  const bottomChars = Array.isArray(chatVars.fx_bottom_chars) ? chatVars.fx_bottom_chars : [];
  const forcedUnlocks = Array.isArray(chatVars.fx_forced_unlocks) ? chatVars.fx_forced_unlocks : [];
  const { typingKey, typingSpeaker } = getTypingState();
  const info = buildContactRowInfo({
    key: charKey, isGroup, data, isUnlocked: meta ? (meta.isUnlocked || forcedUnlocks.includes(charKey)) : true, isCustom: Boolean(meta?.isCustom),
    isForced: forcedUnlocks.includes(charKey), isPinned: pinnedChars.includes(charKey), isBottom: bottomChars.includes(charKey),
  }, { unreadCounts: getUnreadCounts(), typingKey, typingSpeaker, nowParsed: fxParseGameTime(getCurrentGameTime()), allLogs: getFeixunLogs() });
  if (cached.sig !== info.sig) { if (meta) meta.displayName = info.rawDisplayName; syncCachedContactRow(cached, containerEl, doc, getJQ(), info); }
  return true;
}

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
  return fxWashEmojiTags(rawText).replace(/\[表情[：:]\s*([^\]]+)\]/g, '[$1]').replace(/\s+/g, ' ').trim();
}

export function applyLiveAvatarSrc() {
  const p$ = getJQ();
  if (!p$) return;
  const isSplit = p$('#fx-main-panel').hasClass('fx-split');
  p$('#fx-contact-container .fx-avatar-list').each(function () {
    const resolved = fxResolveAvatar(p$(this).attr('data-char'));
    if (isSplit && this.loading === 'lazy') this.loading = 'eager';
    if (resolved && p$(this).attr('src') !== resolved) this.src = resolved;
  });
  if (isSplit) {
    p$('#fx-chat-area img.fx-avatar').each(function () {
      if (this.loading === 'lazy') this.loading = 'eager';
      const ck = p$(this).attr('data-char') || uiState.currentChatChar;
      const resolved = ck ? fxResolveAvatar(ck) : '';
      if (resolved && p$(this).attr('src') !== resolved) this.src = resolved;
    });
  }
}

export async function renderContactList(navOpts = {}) {
  switchSubView('list', navOpts);
  updateCurrentTimeBarUI();
  buildContactList();
  fxPreloadImages();
}

export function buildContactList() {
  const [p$, doc] = [getJQ(), getHostDoc()];
  if (!p$) return;
  const $list = p$('#fx-contact-container');
  const containerEl = $list[0];
  contactMetaMap.clear();

  const currentPlotWeight = getCurrentPlotWeight();
  const mvuStat = apiGetVariables({ type: 'message', message_id: -1 })?.stat_data || {};
  const mvuRoles = mvuStat['角色'] || {};
  const isRoverPlayer = mvuStat['玩家']?.['是否是漂泊者'] !== false;
  cachedIsRoverPlayer = isRoverPlayer;

  const chatVars = apiGetVariables({ type: 'chat' }) || {};
  const forcedUnlocks = Array.isArray(chatVars.fx_forced_unlocks) ? chatVars.fx_forced_unlocks : [];
  const pinnedChars = Array.isArray(chatVars.fx_pinned_chars) ? chatVars.fx_pinned_chars : [];
  const bottomChars = Array.isArray(chatVars.fx_bottom_chars) ? chatVars.fx_bottom_chars : [];
  const unreadCounts = getUnreadCounts();
  const customObj = Object.assign({}, apiGetVariables({ type: 'global' })?.fx_custom_chars || {}, chatVars.fx_custom_chars || {});
  const customCharKeys = Object.keys(customObj);
  const customCharSet = new Set(customCharKeys);

  const searchTerm = String(p$('#fx-search-input').val() || '').toLowerCase();
  const allLogs = getFeixunLogs();
  const allGroups = getFeixunGroups();
  const roverStatus = getRoverStatus();
  const nowParsed = fxParseGameTime(getCurrentGameTime());
  const { typingKey, typingSpeaker } = getTypingState();
  const rowCtx = { unreadCounts, typingKey, typingSpeaker, nowParsed, allLogs };

  let displayList = [];
  Object.entries(FEIXUN_DB.characters).forEach(([key, data]) => {
    if (key === '漂泊者（男）' || key === '漂泊者（女）') {
      const ok = Boolean(roverStatus?.是否存在 && ((roverStatus.性别 === '男' && key === '漂泊者（男）') || (roverStatus.性别 === '女' && key === '漂泊者（女）')));
      if (!ok) return;
    }
    const isUnlocked = isCharContactUnlocked(key, {
      data, mvuRoles, isRoverPlayer, plotWeight: currentPlotWeight,
      forcedUnlocks, customKeys: customCharKeys, allLogs, statData: mvuStat,
    });
    displayList.push(buildContactRowInfo({
      key, isGroup: false, data, isUnlocked, isCustom: customCharSet.has(key),
      isForced: forcedUnlocks.includes(key), isPinned: pinnedChars.includes(key), isBottom: bottomChars.includes(key),
    }, rowCtx));
  });

  Object.entries(allGroups).forEach(([key, groupData]) => {
    displayList.push(buildContactRowInfo({
      key, isGroup: true, data: groupData, isUnlocked: true, isCustom: false, isForced: false,
      isPinned: pinnedChars.includes(key), isBottom: bottomChars.includes(key),
    }, rowCtx));
  });

  if (searchTerm) {
    displayList = displayList.filter((c) => getDisplayName(c.key).toLowerCase().includes(searchTerm) || String(c.key).toLowerCase().includes(searchTerm));
  }

  displayList.sort((a, b) => {
    const aU = unreadCounts[a.key] || 0, bU = unreadCounts[b.key] || 0;
    if ((aU > 0) !== (bU > 0)) return aU > 0 ? -1 : 1;
    const aB = a.isBottom && a.isUnlocked, bB = b.isBottom && b.isUnlocked;
    if (aB !== bB) return aB ? 1 : -1;
    const aP = a.isPinned && a.isUnlocked, bP = b.isPinned && b.isUnlocked;
    if (aP !== bP) return aP ? -1 : 1;
    if (a.isUnlocked !== b.isUnlocked) return a.isUnlocked ? -1 : 1;
    if (!a.isUnlocked) return (b.data.plotWeight || 0) - (a.data.plotWeight || 0);
    if (a.latestTime || b.latestTime) return (b.latestTime || 0) - (a.latestTime || 0);
    return (b.data.plotWeight || 0) - (a.data.plotWeight || 0);
  });

  displayList.forEach((c) => {
    contactMetaMap.set(c.key, { key: c.key, displayName: c.rawDisplayName, isGroup: c.isGroup, isUnlocked: c.isUnlocked, isCustom: Boolean(c.isCustom) });
  });

  const canIncremental = Boolean(
    doc && containerEl && containerEl.children?.length === displayList.length &&
    renderedContactOrder.length === displayList.length && displayList.every((c) => renderedContactCache.has(c.key))
  );
  const sameOrder = canIncremental && displayList.every((c, i) => renderedContactOrder[i] === c.key);
  if (sameOrder || (canIncremental && typeof containerEl.insertBefore === 'function')) {
    displayList.forEach((c, idx) => {
      const cached = renderedContactCache.get(c.key);
      if (cached.sig !== c.sig) syncCachedContactRow(cached, containerEl, doc, p$, c);
      if (!sameOrder && containerEl.children[idx] !== cached.rowEl) containerEl.insertBefore(cached.rowEl, containerEl.children[idx] || null);
    });
    renderedContactOrder = displayList.map((c) => c.key);
    return;
  }

  renderedContactCache.clear();
  renderedContactOrder = displayList.map((c) => c.key);
  $list.empty().html(displayList.map(buildContactRowHtml).join(''));
  if (containerEl?.children) {
    displayList.forEach((c, idx) => {
      if (containerEl.children[idx]) renderedContactCache.set(c.key, { rowEl: containerEl.children[idx], sig: c.sig, structSig: c.structSig });
    });
  }
}

export function bindContactAndAddCharEvents(disposables = null) {
  const p$ = getJQ();
  if (!p$) return;

  contactListStore?.dispose();
  const store = new DisposableStore();
  contactListStore = store;
  store.add(() => { renderedContactCache.clear(); renderedContactOrder = []; });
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
          title: '提前解锁联系人', message: warnMsg, confirmText: '解锁', cancelText: '取消', disposables: store,
        });
        if (confirmed) {
          await forceUnlockContact(charKey);
          uiState.chatReturnTarget = null;
          uiHooks.openChat(charKey);
        }
        return;
      }

      uiState.chatReturnTarget = null;
      if (uiState.currentChatChar === charKey && p$('#fx-main-panel').hasClass('fx-split') && uiState.activeSubView === 'chat') {
        p$('#fx-input')[0]?.focus();
        return;
      }
      uiHooks.openChat(charKey);
    });
  }

  bindToggleSearchBar({
    btnSel: '#fx-header-search-btn', barSel: '#fx-list-search-bar', inputSel: '#fx-search-input', clearSel: '#fx-search-clear',
    focusDelay: 40, debounceMs: 150, disposables: store, onSearch: () => buildContactList(),
  });

  bindAddCharEvents(renderContactList, store);
}
