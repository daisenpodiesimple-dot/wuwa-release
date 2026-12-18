/**
 * @file moments-mention-ui.js
 * @description 好友动态评论框 @ 提及候选浮层、仅限已解锁联系人筛选、按钮/键入双触发与镜像高亮绑定
 */

import { DisposableStore, asElement, escHtml } from '../../../shared/utils/dom.js';
import { getDefaultAvatarBase64 } from '../data/feixun-db.js';
import { getHostDoc, getJQ } from '../core/host-env.js';
import { registerRuntimeResettable } from '../core/services/store-kit.js';
import { getDisplayName, fxResolveAvatar } from '../core/time-quote.js';
import { getMomentsStore } from '../core/moments-store.js';
import { getUnlockedMomentFriends, resolveMomentPostAudience } from '../core/moments-planner.js';
import { renderAvatarHtml, bindAvatarFallback } from './kit/avatar-media.js';
import { bindEmojiTokenInput } from './composer-tokens.js';
import { fxCloseEmojiPanel } from './emoji-panel-ui.js';

let activeInputEl = null;
let activeTriggerStart = -1;
let activeButtonMode = false;
let activeCandidates = [];
let activeFocusIdx = 0;
let mentionOverlayStore = null;
let momMentionCloseTimer = null;

function clearMomMentionCloseTimer() {
  if (momMentionCloseTimer) { clearTimeout(momMentionCloseTimer); momMentionCloseTimer = null; }
}

function emitInputEvent(el) {
  if (typeof el?.dispatchEvent === 'function') {
    el.dispatchEvent(typeof Event === 'function' ? new Event('input', { bubbles: true }) : { type: 'input', bubbles: true });
  }
}

function resolvePostIdFromInput(inputEl) {
  return String(inputEl?.closest?.('.fx-mom-reply-box')?.getAttribute?.('data-post-id') || '').trim();
}

function resolvePostMentionPool(postId = '') {
  const unlocked = getUnlockedMomentFriends();
  if (!unlocked.length || !postId) return unlocked;
  const post = (getMomentsStore().posts || []).find((p) => p && p.id === postId);
  return post ? resolveMomentPostAudience(post, unlocked) : unlocked;
}

export function getMomentsMentionCandidates(query = '', postId = '') {
  const pool = resolvePostMentionPool(postId);
  if (!pool.length) return [];
  const q = String(query || '').trim().toLowerCase();
  const items = pool.map((key) => {
    const name = getDisplayName(key) || key;
    return { key, name, avatar: fxResolveAvatar(key) || getDefaultAvatarBase64() };
  });
  if (!q) return items;
  return items.filter((it) => it.name.toLowerCase().includes(q) || String(it.key || '').toLowerCase().includes(q));
}

export function getMomentsReplyMentionNames(val, postId = '') {
  const text = String(val || '');
  if (!text.includes('@')) return [];
  const pool = resolvePostMentionPool(postId);
  if (!pool.length) return [];
  const names = [];
  const seen = new Set();
  for (const key of pool) {
    const dName = getDisplayName(key);
    if (dName && text.includes(`@${dName}`) && !seen.has(dName)) { seen.add(dName); names.push(dName); }
    if (key && text.includes(`@${key}`) && !seen.has(key)) { seen.add(key); names.push(key); }
  }
  return names;
}

export function isMomentsMentionPopupOpen() {
  return Boolean(activeInputEl && activeCandidates.length > 0 && (activeTriggerStart >= 0 || activeButtonMode));
}

export function closeMomentsMentionPopup(immediate = false) {
  activeInputEl = null;
  activeTriggerStart = -1;
  activeButtonMode = false;
  activeCandidates = [];
  activeFocusIdx = 0;
  const p$ = getJQ();
  if (!p$) { clearMomMentionCloseTimer(); return; }
  p$('#fx-mom-stream .fx-mom-reply-at-btn.is-active').removeClass('is-active');
  const $mp = p$('#fx-mom-mention-panel');
  if (!$mp.length) { clearMomMentionCloseTimer(); return; }
  if (!immediate && $mp.hasClass('is-closing')) return;
  clearMomMentionCloseTimer();
  if (immediate || !$mp.hasClass('is-open')) {
    $mp.removeClass('is-open is-closing is-below').hide();
    return;
  }
  $mp.removeClass('is-open').addClass('is-closing');
  momMentionCloseTimer = setTimeout(() => {
    momMentionCloseTimer = null;
    $mp.removeClass('is-closing is-below').hide();
  }, 195);
}

function positionMomentsMentionPopup() {
  const doc = getHostDoc();
  const panelEl = doc?.getElementById('fx-mom-mention-panel');
  const viewEl = doc?.getElementById('fx-view-moments');
  const boxEl = activeInputEl?.closest?.('.fx-mom-reply-box') || activeInputEl;
  if (!panelEl || !viewEl || !boxEl || !boxEl.isConnected) return false;
  if (typeof viewEl.getBoundingClientRect !== 'function' || typeof boxEl.getBoundingClientRect !== 'function') return true;
  const vRect = viewEl.getBoundingClientRect();
  const bRect = boxEl.getBoundingClientRect();
  if (vRect.height > 0 && (bRect.bottom < vRect.top + 52 || bRect.top > vRect.bottom - 12)) return false;
  const pad = 12;
  const gap = 6;
  const ph = panelEl.offsetHeight || Math.min(188, activeCandidates.length * 38 + 12);
  const left = Math.max(pad, Math.round(bRect.left - vRect.left));
  const width = Math.max(180, Math.min(Math.round(bRect.width || vRect.width - pad * 2), Math.round(vRect.width - left - pad)));
  const roomAbove = bRect.top - vRect.top - 58;
  const roomBelow = vRect.bottom - bRect.bottom - pad;
  const placeBelow = roomAbove < Math.min(ph, 128) && roomBelow > roomAbove;
  const top = placeBelow
    ? Math.min(Math.round(vRect.height - ph - pad), Math.round(bRect.bottom - vRect.top + gap))
    : Math.max(54, Math.round(bRect.top - vRect.top - ph - gap));

  panelEl.classList.toggle('is-below', placeBelow);
  panelEl.style.left = `${left}px`;
  panelEl.style.width = `${width}px`;
  panelEl.style.top = `${top}px`;
  return true;
}

function renderMomentsMentionPopup() {
  const p$ = getJQ();
  if (!p$) return;
  const $mp = p$('#fx-mom-mention-panel');
  if (!$mp.length || !activeCandidates.length || !activeInputEl) { closeMomentsMentionPopup(); return; }
  if (activeFocusIdx >= activeCandidates.length) activeFocusIdx = 0;
  if (activeFocusIdx < 0) activeFocusIdx = activeCandidates.length - 1;

  const listHtml = activeCandidates.map((it, idx) => {
    const avHtml = renderAvatarHtml({
      src: it.avatar, name: it.name, fallbackChar: it.name.slice(0, 1),
      imgClass: 'fx-mention-av', fallbackClass: 'fx-mention-av fx-avatar-fallback',
    });
    const cls = idx === activeFocusIdx ? 'fx-mention-item is-active' : 'fx-mention-item';
    return `<button type="button" class="${cls}" data-mom-mention-idx="${idx}">${avHtml}<span class="fx-mention-name">${escHtml(it.name)}</span></button>`;
  }).join('');

  fxCloseEmojiPanel(false);
  clearMomMentionCloseTimer();
  $mp.removeClass('is-closing').html(listHtml).css({ display: 'flex', visibility: 'hidden' });
  if (!positionMomentsMentionPopup()) { closeMomentsMentionPopup(true); return; }
  $mp.css('visibility', '').addClass('is-open');
  const activeEl = $mp.find('.fx-mention-item.is-active')[0];
  if (activeEl) { try { activeEl.scrollIntoView({ block: 'nearest' }); } catch { /* ignore */ } }
}

export function insertMomentsMentionToken(name, targetInput = activeInputEl) {
  const inputEl = targetInput || activeInputEl;
  if (!inputEl || !name) return;
  const val = String(inputEl.value || '');
  const caret = typeof inputEl.selectionStart === 'number' ? inputEl.selectionStart : val.length;
  const end = typeof inputEl.selectionEnd === 'number' ? inputEl.selectionEnd : caret;

  const useTrigger = activeTriggerStart >= 0 && inputEl === activeInputEl && activeTriggerStart <= caret;
  const before = val.slice(0, useTrigger ? activeTriggerStart : caret);
  const after = val.slice(end);
  const needLeadSpace = before.length > 0 && !/[\s,，。！？!?\]】]$/.test(before);
  const token = `${needLeadSpace ? ' ' : ''}@${name} `;
  inputEl.value = before + token + after;
  const nextPos = before.length + token.length;
  try { inputEl.setSelectionRange(nextPos, nextPos); } catch { /* ignore */ }

  closeMomentsMentionPopup();
  emitInputEvent(inputEl);
  try { inputEl.focus(); } catch { /* ignore */ }
}

function updateMomentsMentionFromCaret(inputEl) {
  if (!inputEl) { closeMomentsMentionPopup(); return; }
  const caret = typeof inputEl.selectionStart === 'number' ? inputEl.selectionStart : 0;
  const end = typeof inputEl.selectionEnd === 'number' ? inputEl.selectionEnd : caret;
  if (caret !== end) { closeMomentsMentionPopup(); return; }
  const before = String(inputEl.value || '').slice(0, caret);
  const m = /(?:^|[^A-Za-z0-9_@])@([^\s@]{0,20})$/.exec(before);
  if (!m) { closeMomentsMentionPopup(); return; }
  const query = m[1];
  const list = getMomentsMentionCandidates(query, resolvePostIdFromInput(inputEl));
  if (!list.length) { closeMomentsMentionPopup(); return; }
  activeInputEl = inputEl;
  activeTriggerStart = caret - query.length - 1;
  activeButtonMode = false;
  activeCandidates = list;
  activeFocusIdx = 0;
  getJQ()?.('#fx-mom-stream .fx-mom-reply-at-btn.is-active').removeClass('is-active');
  renderMomentsMentionPopup();
}

export function toggleMomentsMentionFromButton(triggerBtn, inputEl, { onEmpty = null } = {}) {
  if (!inputEl) return false;
  if (isMomentsMentionPopupOpen() && activeButtonMode && activeInputEl === inputEl) {
    closeMomentsMentionPopup();
    return false;
  }
  const postId = resolvePostIdFromInput(inputEl) || String(triggerBtn?.getAttribute?.('data-post-id') || '').trim();
  const list = getMomentsMentionCandidates('', postId);
  if (!list.length) { closeMomentsMentionPopup(); onEmpty?.(); return false; }
  activeInputEl = inputEl;
  activeTriggerStart = -1;
  activeButtonMode = true;
  activeCandidates = list;
  activeFocusIdx = 0;
  const p$ = getJQ();
  if (p$) {
    p$('#fx-mom-stream .fx-mom-reply-at-btn.is-active').removeClass('is-active');
    if (triggerBtn) p$(triggerBtn).addClass('is-active');
  }
  renderMomentsMentionPopup();
  try { inputEl.focus(); } catch { /* ignore */ }
  return true;
}

export function handleMomentsMentionKeydown(ev, inputEl) {
  if (!isMomentsMentionPopupOpen() || activeInputEl !== inputEl) return false;
  if (ev.key === 'ArrowDown') {
    ev.preventDefault();
    activeFocusIdx = (activeFocusIdx + 1) % activeCandidates.length;
    renderMomentsMentionPopup();
    return true;
  }
  if (ev.key === 'ArrowUp') {
    ev.preventDefault();
    activeFocusIdx = (activeFocusIdx - 1 + activeCandidates.length) % activeCandidates.length;
    renderMomentsMentionPopup();
    return true;
  }
  if (ev.key === 'Enter' || ev.key === 'Tab') {
    ev.preventDefault();
    ev.stopPropagation();
    const picked = activeCandidates[activeFocusIdx];
    if (picked) insertMomentsMentionToken(picked.name, inputEl);
    return true;
  }
  if (ev.key === 'Escape') {
    ev.preventDefault();
    ev.stopPropagation();
    closeMomentsMentionPopup();
    return true;
  }
  return false;
}

export function bindMomentsReplyInput(inputEl, disposables = null) {
  if (!inputEl) return;
  bindEmojiTokenInput(inputEl, null, disposables, {
    getMentionNames: (val) => getMomentsReplyMentionNames(val, resolvePostIdFromInput(inputEl)),
  });
  const listen = (type, fn) => (disposables?.listen ? disposables.listen(inputEl, type, fn) : inputEl.addEventListener(type, fn));
  listen('input', () => updateMomentsMentionFromCaret(inputEl));
  listen('click', () => { if (!activeButtonMode) updateMomentsMentionFromCaret(inputEl); });
  listen('keyup', (ev) => {
    if (['ArrowUp', 'ArrowDown', 'Enter', 'Tab', 'Escape'].includes(ev.key)) return;
    updateMomentsMentionFromCaret(inputEl);
  });
}

function disposeMomentsMentionRuntime() {
  closeMomentsMentionPopup(true);
  mentionOverlayStore?.dispose();
  mentionOverlayStore = null;
}

export function bindMomentsMentionOverlay(disposables = null) {
  const doc = getHostDoc();
  if (!doc) return;
  mentionOverlayStore?.dispose();
  const store = new DisposableStore();
  mentionOverlayStore = store;
  store.add(clearMomMentionCloseTimer);
  registerRuntimeResettable('terminal:moments-mention:session', () => closeMomentsMentionPopup(true), { scope: 'chat_changed' });
  registerRuntimeResettable('terminal:moments-mention', disposeMomentsMentionRuntime, { scope: 'teardown' });
  if (disposables?.add) disposables.add(() => store.dispose());

  const panelEl = doc.getElementById('fx-mom-mention-panel');
  const scrollEl = doc.getElementById('fx-mom-scroll');
  const mainPanelEl = doc.getElementById('fx-main-panel') || doc;

  if (panelEl) {
    bindAvatarFallback(panelEl, { disposables: store });
    const pickItem = (ev) => {
      const item = asElement(ev.target)?.closest?.('.fx-mention-item');
      if (!item) return;
      ev.preventDefault();
      ev.stopPropagation();
      const picked = activeCandidates[parseInt(item.getAttribute('data-mom-mention-idx') || '', 10)];
      if (picked) insertMomentsMentionToken(picked.name);
    };
    store.listen(panelEl, 'mousedown', pickItem);
    store.listen(panelEl, 'click', pickItem);
  }
  if (scrollEl) {
    store.listen(scrollEl, 'scroll', () => {
      if (isMomentsMentionPopupOpen() && !positionMomentsMentionPopup()) closeMomentsMentionPopup();
    }, { passive: true });
  }
  store.listen(mainPanelEl, 'mousedown', (ev) => {
    if (!isMomentsMentionPopupOpen()) return;
    const target = asElement(ev.target);
    if (!target || target.closest('#fx-mom-mention-panel') || target === activeInputEl || target.closest('[data-mom-mention-trigger="reply"]')) return;
    closeMomentsMentionPopup();
  });
}
