/**
 * @file composer-tokens.js
 * @description 飞讯输入框统一令牌注册表、5 类令牌扫描、镜像胶囊高亮与退格/Delete 整块删除
 */

import { DisposableStore, escHtml } from '../../../shared/utils/dom.js';
import { getDisplayName } from '../core/time-quote.js';
import { registerRuntimeResettable } from '../core/services/store-kit.js';

const tokenRegistry = new Map();
const tokenInputStores = new Set();
let tokenSeq = 0;

function escapeRegex(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function sanitizeLabel(text, maxLen = 12) {
  const clean = String(text || '')
    .replace(/[\[\]\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return '';
  return clean.length > maxLen ? `${clean.slice(0, maxLen)}…` : clean;
}

function revokeTokenPreview(entry) {
  if (entry && !entry.imageId && entry.previewUrl && String(entry.previewUrl).startsWith('blob:')) {
    try {
      URL.revokeObjectURL(entry.previewUrl);
    } catch {
      // ignore
    }
  }
}

export function resetComposerTokens() {
  tokenRegistry.forEach((entry) => revokeTokenPreview(entry));
  tokenRegistry.clear();
  tokenSeq = 0;
}

function disposeComposerTokenBindings() {
  for (const cleanup of Array.from(tokenInputStores)) {
    cleanup();
  }
  tokenInputStores.clear();
}

function pruneDisconnectedTokenInputs() {
  for (const cleanup of Array.from(tokenInputStores)) {
    const el = cleanup._fxEl;
    if (el && el.isConnected) cleanup._fxWasConnected = true;
    else if (cleanup._fxWasConnected && el && el.isConnected === false) cleanup();
  }
}

export function getComposerTokenBindingCount() {
  return tokenInputStores.size;
}

export function registerReplyToken(replyData) {
  const id = String(++tokenSeq);
  const senderDisplay = sanitizeLabel(
    replyData.senderDisplay || getDisplayName(replyData.senderName || '未知'),
    10
  );
  const meta = {
    kind: 'reply',
    msgId: replyData.msgId || '',
    senderName: replyData.senderName || '',
    content: replyData.content || '',
  };
  tokenRegistry.set(id, meta);
  return { id, text: `[回复#${id}: ${senderDisplay || '消息'}]` };
}

export function registerPhotoToken(photoData) {
  const id = String(++tokenSeq);
  const desc = String(photoData.desc || '').trim();
  const place = String(photoData.place || '').trim();
  const label = sanitizeLabel(desc || place || '图片', 12) || '图片';
  const meta = {
    kind: 'photo',
    desc: desc || '一张随手拍下的照片',
    place,
    blob: photoData.blob || null,
    previewUrl: photoData.previewUrl || '',
    imageId: photoData.imageId || '',
  };
  tokenRegistry.set(id, meta);
  return { id, text: `[照片#${id}: ${label}]` };
}

export function registerLocationToken(place) {
  const id = String(++tokenSeq);
  const clean = String(place || '').trim();
  const label = sanitizeLabel(clean, 14) || '位置';
  const meta = { kind: 'location', place: clean };
  tokenRegistry.set(id, meta);
  return { id, text: `[位置#${id}: ${label}]` };
}

export function registerShareToken(shareData) {
  const id = String(++tokenSeq);
  const s = shareData && typeof shareData === 'object' ? shareData : {};
  const rawLabel = s.kind === 'forum' ? s.title || s.sourceLabel : s.snippet || s.authorName;
  const label = sanitizeLabel(rawLabel || '分享内容', 14) || '分享';
  const meta = { kind: 'share', share: { ...s } };
  tokenRegistry.set(id, meta);
  return { id, text: `[分享#${id}: ${label}]` };
}

export function getRegisteredToken(id) {
  return tokenRegistry.get(String(id)) || null;
}

export function hasRegisteredInlineTokens(text) {
  const val = String(text || '');
  if (!val) return false;
  const re = /\[(回复|照片|位置|分享)#(\d+):[^\[\]\n]+\]/g;
  let m;
  while ((m = re.exec(val)) !== null) {
    if (tokenRegistry.has(m[2])) return true;
  }
  return false;
}

/**
 * 扫描输入文本中全部可高亮/整块删除的令牌区间（按 start 升序且互不重叠）
 * @param {string} text
 * @param {string[]} [mentionNames]
 */
export function scanAllComposerTokens(text, mentionNames = []) {
  const val = String(text || '');
  if (!val) return [];
  const rawMatches = [];

  const structRe = /\[(回复|照片|位置|分享)#(\d+):[^\[\]\n]+\]/g;
  let m;
  while ((m = structRe.exec(val)) !== null) {
    const entry = tokenRegistry.get(m[2]);
    if (!entry) continue;
    const expectedKind = m[1] === '回复' ? 'reply' : m[1] === '照片' ? 'photo' : m[1] === '分享' ? 'share' : 'location';
    if (entry.kind !== expectedKind) continue;
    rawMatches.push({
      start: m.index,
      end: structRe.lastIndex,
      kind: expectedKind,
      id: m[2],
      raw: m[0],
      meta: entry,
    });
  }

  const emojiRe = /\[表情[：:][^\[\]\n]+\]/g;
  while ((m = emojiRe.exec(val)) !== null) {
    rawMatches.push({
      start: m.index,
      end: emojiRe.lastIndex,
      kind: 'emoji',
      raw: m[0],
    });
  }

  if (Array.isArray(mentionNames) && mentionNames.length > 0) {
    const sorted = [...mentionNames].filter(Boolean).sort((a, b) => b.length - a.length);
    if (sorted.length > 0) {
      const mRe = new RegExp(`@(?:${sorted.map(escapeRegex).join('|')})(?=[\\s,，。！？!?、；;：:~～…—\\-@\\[\\]【】「」『』]|$)`, 'g');
      while ((m = mRe.exec(val)) !== null) {
        const prev = m.index > 0 ? val.charAt(m.index - 1) : '';
        if (m.index === 0 || !/[A-Za-z0-9_]/.test(prev)) {
          rawMatches.push({
            start: m.index,
            end: mRe.lastIndex,
            kind: 'mention',
            raw: m[0],
          });
        }
      }
    }
  }

  rawMatches.sort((a, b) => a.start - b.start || (b.end - b.start) - (a.end - a.start));
  const out = [];
  let cursor = 0;
  for (const item of rawMatches) {
    if (item.start >= cursor) {
      out.push(item);
      cursor = item.end;
    }
  }
  return out;
}

const MIRROR_CLASS_MAP = {
  mention: 'fx-at-hi',
  emoji: 'fx-tok-hi is-emoji',
  reply: 'fx-tok-hi is-reply',
  photo: 'fx-tok-hi is-photo',
  location: 'fx-tok-hi is-loc',
  share: 'fx-tok-hi is-share',
};

export function renderComposerMirror(inputEl, mirrorEl, mentionNames = []) {
  if (!inputEl || !mirrorEl) return;
  const val = String(inputEl.value || '');
  if (!val) {
    mirrorEl.innerHTML = '';
    return;
  }
  const tokens = scanAllComposerTokens(val, mentionNames);
  if (tokens.length === 0) {
    mirrorEl.innerHTML = '';
    return;
  }
  let html = '';
  let last = 0;
  for (const tok of tokens) {
    if (tok.start > last) html += escHtml(val.slice(last, tok.start));
    const cls = MIRROR_CLASS_MAP[tok.kind] || 'fx-tok-hi';
    html += `<mark class="${cls}">${escHtml(tok.raw)}</mark>`;
    last = tok.end;
  }
  if (last < val.length) html += escHtml(val.slice(last));
  if (val.endsWith('\n')) html += '\n ';
  mirrorEl.innerHTML = html;
  mirrorEl.scrollTop = inputEl.scrollTop;
  mirrorEl.scrollLeft = inputEl.scrollLeft;
}

/**
 * 为动态 / 论坛等输入控件统一挂载表情与可选 @提及 令牌镜像高亮及 Backspace/Delete 整块删除
 */
export function bindEmojiTokenInput(inputEl, mirrorEl, disposables = null, opts = null) {
  if (!inputEl) return null;
  pruneDisconnectedTokenInputs();
  const getMentionNames = typeof opts?.getMentionNames === 'function' ? opts.getMentionNames : null;
  if (typeof inputEl._fxTokCleanup === 'function') {
    if (
      inputEl.dataset?.fxTokBound === '1' &&
      inputEl._fxTokDisposables === disposables &&
      inputEl._fxTokGetMentions === getMentionNames &&
      (!mirrorEl || inputEl._fxTokMirror === mirrorEl)
    ) {
      return inputEl._fxTokCleanup;
    }
    inputEl._fxTokCleanup();
  }
  registerRuntimeResettable('terminal:composer-tokens', resetComposerTokens);
  registerRuntimeResettable('terminal:composer-token-bindings', disposeComposerTokenBindings, { scope: 'teardown' });
  if (inputEl.dataset) inputEl.dataset.fxTokBound = '1';
  const mirror = mirrorEl || inputEl.parentElement?.querySelector('.fx-tok-mirror') || null;
  const resolveMentions = () => (getMentionNames ? getMentionNames(String(inputEl.value || '')) : []);
  const sync = () => {
    if (mirror) renderComposerMirror(inputEl, mirror, resolveMentions());
  };
  const store = new DisposableStore();
  store.listen(inputEl, 'input', sync);
  store.listen(inputEl, 'scroll', () => {
    if (!mirror) return;
    mirror.scrollTop = inputEl.scrollTop;
    mirror.scrollLeft = inputEl.scrollLeft;
  });
  store.listen(inputEl, 'keydown', (e) => {
    handleComposerTokenKeydown(e, inputEl, resolveMentions(), sync);
  });

  const cleanup = () => {
    store.dispose();
    tokenInputStores.delete(cleanup);
    if (inputEl.dataset) delete inputEl.dataset.fxTokBound;
    if (inputEl._fxTokCleanup === cleanup) {
      delete inputEl._fxTokCleanup;
      delete inputEl._fxTokDisposables;
      delete inputEl._fxTokMirror;
      delete inputEl._fxTokGetMentions;
    }
  };
  cleanup._fxEl = inputEl;
  cleanup._fxWasConnected = Boolean(inputEl.isConnected);
  inputEl._fxTokCleanup = cleanup;
  inputEl._fxTokDisposables = disposables;
  inputEl._fxTokMirror = mirrorEl;
  inputEl._fxTokGetMentions = getMentionNames;
  tokenInputStores.add(cleanup);
  if (disposables?.add) disposables.add(cleanup);

  sync();
  return cleanup;
}

/**
 * 在光标处插入表情令牌并同步触发 input 事件刷新镜像胶囊高亮
 */
export function insertEmojiTokenAtCursor(el, text) {
  if (!el) return;
  const start = typeof el.selectionStart === 'number' ? el.selectionStart : el.value.length;
  const end = typeof el.selectionEnd === 'number' ? el.selectionEnd : el.value.length;
  el.value = el.value.slice(0, start) + text + el.value.slice(end);
  const pos = start + text.length;
  try { el.setSelectionRange(pos, pos); } catch { /* ignore */ }
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.focus();
}

/**
 * 拦截 Backspace / Delete 实现 5 类令牌整块删除
 * @returns {boolean} true 表示已处理并阻止默认行为
 */
export function handleComposerTokenKeydown(e, inputEl, mentionNames = [], triggerInputFn) {
  if (!inputEl || (e.key !== 'Backspace' && e.key !== 'Delete')) return false;
  const start = inputEl.selectionStart;
  const end = inputEl.selectionEnd;
  if (typeof start !== 'number' || start !== end) return false;

  const val = String(inputEl.value || '');
  const tokens = scanAllComposerTokens(val, mentionNames);
  if (tokens.length === 0) return false;

  if (e.key === 'Backspace' && start > 0) {
    for (const tok of tokens) {
      const eatTrailingSpace =
        (tok.kind === 'mention' || tok.kind === 'reply') &&
        start === tok.end + 1 &&
        val.charAt(tok.end) === ' ';
      const insideOrAtEnd = start > tok.start && start <= tok.end;
      if (insideOrAtEnd || eatTrailingSpace) {
        e.preventDefault();
        const delEnd = eatTrailingSpace ? tok.end + 1 : tok.end;
        inputEl.value = val.slice(0, tok.start) + val.slice(delEnd);
        try { inputEl.setSelectionRange(tok.start, tok.start); } catch { /* ignore */ }
        if (typeof triggerInputFn === 'function') triggerInputFn();
        return true;
      }
    }
  }

  if (e.key === 'Delete' && start < val.length) {
    for (const tok of tokens) {
      if (start >= tok.start && start < tok.end) {
        e.preventDefault();
        const hasTrailSpace =
          (tok.kind === 'mention' || tok.kind === 'reply') && val.charAt(tok.end) === ' ';
        const delEnd = hasTrailSpace ? tok.end + 1 : tok.end;
        inputEl.value = val.slice(0, tok.start) + val.slice(delEnd);
        try { inputEl.setSelectionRange(tok.start, tok.start); } catch { /* ignore */ }
        if (typeof triggerInputFn === 'function') triggerInputFn();
        return true;
      }
    }
  }
  return false;
}
