/**
 * @file chat-mention-ui.js
 * @description 群聊输入框智能 @ 提及触发、模糊筛选候选浮层、镜像蓝色高亮与退格整块删除
 */

import { escHtml } from '../../../shared/utils/dom.js';
import { getDefaultAvatarBase64 } from '../data/feixun-db.js';
import { getJQ, getPlayerName } from '../core/host-env.js';
import { uiState } from '../core/state.js';
import { getFeixunGroups } from '../core/storage-config.js';
import { getDisplayName, fxResolveAvatar } from '../core/time-quote.js';

const confirmedMentions = new Set();
let activeTriggerStart = -1;
let activeCandidates = [];
let activeFocusIdx = 0;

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

function escapeRegex(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * 同步输入框下层镜像高亮（只高亮已确认的 @提及，原生 textarea 保持 100% 稳定输入法体验）
 */
export function syncMentionHighlight() {
  const p$ = getJQ();
  if (!p$) return;
  const inputEl = p$('#fx-input')[0];
  const mirrorEl = p$('#fx-input-mirror')[0];
  if (!inputEl || !mirrorEl) return;

  const val = String(inputEl.value || '');
  if (!val || confirmedMentions.size === 0 || !uiState.currentChatChar?.startsWith('group_')) {
    mirrorEl.innerHTML = '';
    return;
  }

  // 仅保留仍在文本中出现的已确认提及，避免集合无限增长
  const aliveNames = [];
  confirmedMentions.forEach((name) => {
    if (val.includes(`@${name}`)) aliveNames.push(name);
    else confirmedMentions.delete(name);
  });
  if (aliveNames.length === 0) {
    mirrorEl.innerHTML = '';
    return;
  }

  aliveNames.sort((a, b) => b.length - a.length);
  const re = new RegExp(`@(?:${aliveNames.map(escapeRegex).join('|')})(?=[\\s,，。！？!?]|$)`, 'g');
  let html = '';
  let last = 0;
  let m;
  while ((m = re.exec(val)) !== null) {
    if (m.index > last) html += escHtml(val.slice(last, m.index));
    html += `<mark class="fx-at-hi">${escHtml(m[0])}</mark>`;
    last = re.lastIndex;
  }
  if (last < val.length) html += escHtml(val.slice(last));
  if (val.endsWith('\n')) html += '\n ';
  mirrorEl.innerHTML = html;
  mirrorEl.scrollTop = inputEl.scrollTop;
}

export function syncMentionMirrorScroll() {
  const p$ = getJQ();
  if (!p$) return;
  const inputEl = p$('#fx-input')[0];
  const mirrorEl = p$('#fx-input-mirror')[0];
  if (inputEl && mirrorEl) mirrorEl.scrollTop = inputEl.scrollTop;
}

export function closeMentionPopup() {
  activeTriggerStart = -1;
  activeCandidates = [];
  activeFocusIdx = 0;
  const p$ = getJQ();
  if (p$) p$('#fx-mention-panel').removeClass('is-open').hide();
}

export function isMentionPopupOpen() {
  return activeTriggerStart >= 0 && activeCandidates.length > 0;
}

export function resetMentionState() {
  confirmedMentions.clear();
  closeMentionPopup();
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
        : `<img class="fx-mention-av" src="${escHtml(it.avatar)}" alt="">`;
      const cls = idx === activeFocusIdx ? 'fx-mention-item is-active' : 'fx-mention-item';
      return (
        `<button type="button" class="${cls}" data-mention-idx="${idx}">` +
          `${avHtml}` +
          `<span class="fx-mention-name">${escHtml(it.isAll ? '@所有人' : it.name)}</span>` +
        `</button>`
      );
    })
    .join('');

  $mp.html(listHtml).css('display', 'flex').addClass('is-open');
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
  } else if (!val.includes(`@${name}`)) {
    inputEl.value = val ? `${token}${val}` : token;
    const nextPos = inputEl.value.length;
    try { inputEl.setSelectionRange(nextPos, nextPos); } catch { /* ignore */ }
  }

  closeMentionPopup();
  p$(inputEl).trigger('input');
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

  if (
    e.key === 'Backspace' &&
    inputEl &&
    confirmedMentions.size > 0 &&
    uiState.currentChatChar?.startsWith('group_')
  ) {
    const start = inputEl.selectionStart;
    const end = inputEl.selectionEnd;
    if (typeof start === 'number' && start === end && start > 0) {
      const val = String(inputEl.value || '');
      const before = val.slice(0, start);
      const sorted = Array.from(confirmedMentions).sort((a, b) => b.length - a.length);
      for (const name of sorted) {
        const suffixWithSpace = `@${name} `;
        const suffixBare = `@${name}`;
        let delLen = 0;
        if (before.endsWith(suffixWithSpace)) delLen = suffixWithSpace.length;
        else if (before.endsWith(suffixBare)) delLen = suffixBare.length;
        if (delLen > 0) {
          const tokenStart = start - delLen;
          if (tokenStart === 0 || /[\s,，。！？!?]/.test(val.charAt(tokenStart - 1))) {
            e.preventDefault();
            inputEl.value = val.slice(0, tokenStart) + val.slice(start);
            try { inputEl.setSelectionRange(tokenStart, tokenStart); } catch { /* ignore */ }
            const p$ = getJQ();
            if (p$) p$(inputEl).trigger('input');
            return true;
          }
        }
      }
    }
  }
  return false;
}

/**
 * 绑定群聊智能 @ 提及事件（输入、滚屏同步、浮层点选）
 */
export function bindChatMentionEvents() {
  const p$ = getJQ();
  if (!p$) return;
  const $input = p$('#fx-input');

  $input
    .on('input', function () {
      syncMentionHighlight();
      updateMentionTriggerFromCaret(this);
    })
    .on('scroll', () => syncMentionMirrorScroll())
    .on('click keyup', function (ev) {
      if (ev.type === 'keyup' && ['ArrowUp', 'ArrowDown', 'Enter', 'Tab', 'Escape'].includes(ev.key)) return;
      updateMentionTriggerFromCaret(this);
    });

  p$('#fx-mention-panel').on('mousedown click', '.fx-mention-item', function (e) {
    e.preventDefault();
    e.stopPropagation();
    const idx = parseInt(p$(this).attr('data-mention-idx'), 10);
    const picked = activeCandidates[idx];
    if (picked) insertMentionToken(picked.name, true);
  });
}
