/**
 * @file chat-mention-ui.js
 * @description 群聊输入框智能 @ 提及触发、模糊筛选候选浮层、镜像蓝色高亮与退格整块删除
 */

import { DisposableStore, asElement, escHtml } from '../../../shared/utils/dom.js';
import { getDefaultAvatarBase64 } from '../data/feixun-db.js';
import { getJQ, getPlayerName } from '../core/host-env.js';
import { uiState } from '../core/state.js';
import { registerRuntimeResettable } from '../core/services/store-kit.js';
import { getFeixunGroups } from '../core/storage-config.js';
import { getDisplayName, fxResolveAvatar } from '../core/time-quote.js';
import { renderAvatarHtml, bindAvatarFallback } from './kit/avatar-media.js';
import { renderComposerMirror, handleComposerTokenKeydown } from './composer-tokens.js';

const confirmedMentions = new Set();
let activeTriggerStart = -1;
let activeCandidates = [];
let activeFocusIdx = 0;
let mentionStore = null;
let mentionCloseTimer = null;

function clearMentionCloseTimer() {
  if (mentionCloseTimer) { clearTimeout(mentionCloseTimer); mentionCloseTimer = null; }
}

function emitInputEvent(el) {
  if (typeof el?.dispatchEvent === 'function') {
    el.dispatchEvent(typeof Event === 'function' ? new Event('input', { bubbles: true }) : { type: 'input', bubbles: true });
  }
}

function getCurrentGroupCandidates(query) {
  const ck = uiState.currentChatChar;
  if (!ck || !ck.startsWith('group_')) return [];
  const group = getFeixunGroups()[ck];
  if (!group || !Array.isArray(group.members)) return [];
  const player = getPlayerName();
  const q = String(query || '').trim().toLowerCase();

  const items = [{ key: '所有人', name: '所有人', isAll: true, avatar: '' }];
  group.members.forEach((m) => {
    if (!m || m === player) return;
    const dName = getDisplayName(m);
    items.push({
      key: m,
      name: dName,
      isAll: false,
      avatar: fxResolveAvatar(m) || getDefaultAvatarBase64(),
    });
  });

  if (!q) return items;
  return items.filter(
    (it) => it.name.toLowerCase().includes(q) || String(it.key || '').toLowerCase().includes(q)
  );
}

function getActiveMentionNames(val) {
  if (!uiState.currentChatChar?.startsWith('group_') || confirmedMentions.size === 0) return [];
  const alive = [];
  confirmedMentions.forEach((name) => {
    if (val.includes(`@${name}`)) alive.push(name);
    else confirmedMentions.delete(name);
  });
  return alive;
}

/**
 * 同步输入框下层镜像高亮（覆盖 @提及 / 表情 / 回复 / 照片 / 位置 全部 5 类令牌）
 */
export function syncMentionHighlight() {
  const p$ = getJQ();
  if (!p$) return;
  const inputEl = p$('#fx-input')[0];
  const mirrorEl = p$('#fx-input-mirror')[0];
  if (!inputEl || !mirrorEl) return;
  const val = String(inputEl.value || '');
  renderComposerMirror(inputEl, mirrorEl, getActiveMentionNames(val));
}

/**
 * 批量撤回还原文本时，自动把文本里匹配当前群成员的 @提及 重新登记，恢复蓝色高亮与整块删
 */
export function restoreMentionsFromText(text, charKey) {
  const ck = charKey || uiState.currentChatChar;
  if (!ck || !ck.startsWith('group_') || !text) return;
  const val = String(text);
  const group = getFeixunGroups()[ck];
  const names = ['所有人'];
  if (group && Array.isArray(group.members)) {
    group.members.forEach((m) => {
      if (!m) return;
      names.push(getDisplayName(m));
      if (m !== getDisplayName(m)) names.push(m);
    });
  }
  names.forEach((n) => {
    if (n && val.includes(`@${n}`)) confirmedMentions.add(n);
  });
}

export function syncMentionMirrorScroll() {
  const p$ = getJQ();
  if (!p$) return;
  const inputEl = p$('#fx-input')[0];
  const mirrorEl = p$('#fx-input-mirror')[0];
  if (inputEl && mirrorEl) mirrorEl.scrollTop = inputEl.scrollTop;
}

export function closeMentionPopup(immediate = false) {
  activeTriggerStart = -1;
  activeCandidates = [];
  activeFocusIdx = 0;
  const p$ = getJQ();
  if (!p$) { clearMentionCloseTimer(); return; }
  const $mp = p$('#fx-mention-panel');
  if (!$mp.length) { clearMentionCloseTimer(); return; }
  if (!immediate && $mp.hasClass('is-closing')) return;
  clearMentionCloseTimer();
  if (immediate || !$mp.hasClass('is-open')) {
    $mp.removeClass('is-open is-closing').hide();
    return;
  }
  $mp.removeClass('is-open').addClass('is-closing');
  mentionCloseTimer = setTimeout(() => {
    mentionCloseTimer = null;
    $mp.removeClass('is-closing').hide();
  }, 195);
}

export function isMentionPopupOpen() {
  return activeTriggerStart >= 0 && activeCandidates.length > 0;
}

export function resetMentionState() {
  confirmedMentions.clear();
  closeMentionPopup(true);
  syncMentionHighlight();
}

function renderMentionPopup() {
  const p$ = getJQ();
  if (!p$) return;
  const $mp = p$('#fx-mention-panel');
  if (!activeCandidates.length) {
    closeMentionPopup();
    return;
  }
  if (activeFocusIdx >= activeCandidates.length) activeFocusIdx = 0;
  if (activeFocusIdx < 0) activeFocusIdx = activeCandidates.length - 1;

  const listHtml = activeCandidates
    .map((it, idx) => {
      const avHtml = it.isAll
        ? '<span class="fx-mention-av is-all"><i class="fa-solid fa-users"></i></span>'
        : renderAvatarHtml({
            src: it.avatar,
            name: it.name,
            fallbackChar: it.name.slice(0, 1),
            imgClass: 'fx-mention-av',
            fallbackClass: 'fx-mention-av fx-avatar-fallback',
          });
      const cls = idx === activeFocusIdx ? 'fx-mention-item is-active' : 'fx-mention-item';
      return (
        `<button type="button" class="${cls}" data-mention-idx="${idx}">` +
          `${avHtml}` +
          `<span class="fx-mention-name">${escHtml(it.isAll ? '@所有人' : it.name)}</span>` +
        `</button>`
      );
    })
    .join('');

  clearMentionCloseTimer();
  $mp.removeClass('is-closing').html(listHtml).css('display', 'flex').addClass('is-open');
  const activeEl = $mp.find('.fx-mention-item.is-active')[0];
  if (activeEl) {
    try { activeEl.scrollIntoView({ block: 'nearest' }); } catch { /* ignore */ }
  }
}

/**
 * 选中候选成员，将当前 @查询 替换为高亮提及块
 * @param {string} name
 * @param {boolean} [replaceTrigger]
 */
export function insertMentionToken(name, replaceTrigger = true) {
  const p$ = getJQ();
  if (!p$ || !name) return;
  const inputEl = p$('#fx-input')[0];
  if (!inputEl) return;

  const val = String(inputEl.value || '');
  const token = `@${name} `;
  confirmedMentions.add(name);

  if (replaceTrigger && activeTriggerStart >= 0) {
    const caret = typeof inputEl.selectionStart === 'number' ? inputEl.selectionStart : val.length;
    const before = val.slice(0, activeTriggerStart);
    const after = val.slice(caret);
    inputEl.value = before + token + after;
    const nextPos = before.length + token.length;
    try { inputEl.setSelectionRange(nextPos, nextPos); } catch { /* ignore */ }
  } else {
    const caret = typeof inputEl.selectionStart === 'number' ? inputEl.selectionStart : val.length;
    const lineStart = val.lastIndexOf('\n', Math.max(0, caret - 1)) + 1;
    const nextNl = val.indexOf('\n', caret);
    const lineEnd = nextNl === -1 ? val.length : nextNl;
    const curLine = val.slice(lineStart, lineEnd);
    if (!curLine.includes(`@${name}`)) {
      const replyPrefixMatch = /^\s*\[回复#\d+:[^\[\]\n]+\]\s*/.exec(curLine);
      const insertAt = lineStart + (replyPrefixMatch ? replyPrefixMatch[0].length : 0);
      inputEl.value = val.slice(0, insertAt) + token + val.slice(insertAt);
      const nextPos = Math.max(insertAt + token.length, caret + token.length);
      try { inputEl.setSelectionRange(nextPos, nextPos); } catch { /* ignore */ }
    }
  }

  closeMentionPopup();
  emitInputEvent(inputEl);
  try { inputEl.focus(); } catch { /* ignore */ }
}

function updateMentionTriggerFromCaret(inputEl) {
  if (!inputEl || !uiState.currentChatChar?.startsWith('group_')) {
    closeMentionPopup();
    return;
  }
  const caret = typeof inputEl.selectionStart === 'number' ? inputEl.selectionStart : 0;
  const end = typeof inputEl.selectionEnd === 'number' ? inputEl.selectionEnd : caret;
  if (caret !== end) {
    closeMentionPopup();
    return;
  }
  const before = String(inputEl.value || '').slice(0, caret);
  const m = /(?:^|[\s,，。！？!?])@([^\s@]{0,20})$/.exec(before);
  if (!m) {
    closeMentionPopup();
    return;
  }
  const query = m[1];
  const atIndex = caret - query.length - 1;
  const list = getCurrentGroupCandidates(query);
  if (!list.length) {
    closeMentionPopup();
    return;
  }
  activeTriggerStart = atIndex;
  activeCandidates = list;
  activeFocusIdx = 0;
  renderMentionPopup();
}

/**
 * 拦截 Backspace 整块删除已确认的 @提及，以及候选列表上下键/回车/Esc
 * @param {KeyboardEvent} e
 * @param {HTMLTextAreaElement} inputEl
 * @returns {boolean} true 表示已消费按键事件
 */
export function handleMentionKeydown(e, inputEl) {
  if (isMentionPopupOpen()) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      activeFocusIdx = (activeFocusIdx + 1) % activeCandidates.length;
      renderMentionPopup();
      return true;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      activeFocusIdx = (activeFocusIdx - 1 + activeCandidates.length) % activeCandidates.length;
      renderMentionPopup();
      return true;
    }
    if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault();
      const picked = activeCandidates[activeFocusIdx];
      if (picked) insertMentionToken(picked.name, true);
      return true;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      closeMentionPopup();
      return true;
    }
  }

  if (inputEl && (e.key === 'Backspace' || e.key === 'Delete')) {
    const val = String(inputEl.value || '');
    return handleComposerTokenKeydown(e, inputEl, getActiveMentionNames(val), () => emitInputEvent(inputEl));
  }
  return false;
}

/**
 * 绑定群聊智能 @ 提及事件（输入、滚屏同步、浮层点选）
 */
export function bindChatMentionEvents(disposables = null) {
  const p$ = getJQ();
  if (!p$) return;
  mentionStore?.dispose();
  const store = new DisposableStore();
  mentionStore = store;
  store.add(clearMentionCloseTimer);
  registerRuntimeResettable('terminal:chat-mention:session', () => {
    resetMentionState();
  }, { scope: 'chat_changed' });
  registerRuntimeResettable('terminal:chat-mention', () => {
    closeMentionPopup(true);
    mentionStore?.dispose();
    mentionStore = null;
  }, { scope: 'teardown' });
  if (disposables?.add) disposables.add(() => store.dispose());

  const inputEl = p$('#fx-input')[0];
  const panelEl = p$('#fx-mention-panel')[0];
  if (inputEl) {
    store.listen(inputEl, 'input', () => {
      syncMentionHighlight();
      updateMentionTriggerFromCaret(inputEl);
    });
    store.listen(inputEl, 'scroll', () => syncMentionMirrorScroll(), { passive: true });
    store.listen(inputEl, 'click', () => updateMentionTriggerFromCaret(inputEl));
    store.listen(inputEl, 'keyup', (ev) => {
      if (['ArrowUp', 'ArrowDown', 'Enter', 'Tab', 'Escape'].includes(ev.key)) return;
      updateMentionTriggerFromCaret(inputEl);
    });
  }

  if (panelEl) {
    bindAvatarFallback(panelEl, { disposables: store });
    const pickItem = (e) => {
      const item = asElement(e.target)?.closest('.fx-mention-item');
      if (!item) return;
      e.preventDefault();
      e.stopPropagation();
      const idx = parseInt(item.getAttribute('data-mention-idx') || '', 10);
      const picked = activeCandidates[idx];
      if (picked) insertMentionToken(picked.name, true);
    };
    store.listen(panelEl, 'mousedown', pickItem);
    store.listen(panelEl, 'click', pickItem);
  }
}
