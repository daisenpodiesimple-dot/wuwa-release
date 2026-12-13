/**
 * @file composer-draft.js
 * @description 飞讯输入框草稿解析（强制打断照片/位置/回复独立成条）、本地图落盘、光标智能插入与批量撤回无损还原
 */

import {
  formatFeixunPhotoTag,
  formatFeixunLocationTag,
  parseFeixunPhotoTag,
  parseFeixunLocationTag,
} from '../../../shared/contracts/feixun-log-format.js';
import { getPlayerName } from '../core/host-env.js';
import { getDisplayName, fxWashEmojiTags } from '../core/time-quote.js';
import { saveMomentMediaBlob } from '../core/moments-media.js';
import { makeUniqueMomentId } from '../core/moments-store.js';
import {
  formatFeixunShareTag,
  normalizeShareMeta,
  resolveChatShareMeta,
} from '../core/chat-share-format.js';
import {
  resetComposerTokens,
  registerReplyToken,
  registerPhotoToken,
  registerLocationToken,
  registerShareToken,
  getRegisteredToken,
} from './composer-tokens.js';

/**
 * 解析当前草稿（含顶部预览条 + 输入框全文），强制把照片/位置/回复切分为独立消息项
 * 发送、仅发出与小飞机计数角标全部复用此函数，保证条数 100% 一致
 */
export function parseComposerDraft(rawText, pendingAttachment = null, pendingReply = null) {
  const parts = [];
  let topReply =
    pendingReply && pendingReply.msgId
      ? {
          msgId: pendingReply.msgId,
          senderName: pendingReply.senderName,
          content: pendingReply.content,
        }
      : null;

  const takeTopReply = () => {
    const r = topReply;
    topReply = null;
    return r;
  };

  if (pendingAttachment && pendingAttachment.type === 'photo') {
    const desc = String(pendingAttachment.desc || '').trim() || '一张随手拍下的照片';
    const place = String(pendingAttachment.place || '').trim();
    const part = {
      type: 'photo',
      content: formatFeixunPhotoTag(desc, place),
      photo: {
        desc,
        place,
        imageId: pendingAttachment.imageId || '',
        blob: pendingAttachment.blob || null,
        previewUrl: pendingAttachment.previewUrl || '',
      },
    };
    const r = takeTopReply();
    if (r) part.replyTo = r;
    parts.push(part);
  } else if (pendingAttachment && pendingAttachment.type === 'location') {
    const place = String(pendingAttachment.place || '').trim();
    if (place) {
      const part = {
        type: 'location',
        content: formatFeixunLocationTag(place),
        location: { place },
      };
      const r = takeTopReply();
      if (r) part.replyTo = r;
      parts.push(part);
    }
  } else if (pendingAttachment && pendingAttachment.type === 'share') {
    const share = normalizeShareMeta(pendingAttachment.share);
    if (share) {
      const part = { type: 'share', content: formatFeixunShareTag(share), share };
      const r = takeTopReply();
      if (r) part.replyTo = r;
      parts.push(part);
    }
  }

  const lines = String(rawText || '').split('\n');
  const structRe = /\[(回复|照片|位置|分享)#(\d+):[^\[\]\n]+\]/g;

  for (const line of lines) {
    if (!line.trim()) continue;
    let lineReply = null;
    let cursor = 0;
    structRe.lastIndex = 0;
    let m;

    const takeEffectiveReply = () => {
      if (lineReply) {
        const r = lineReply;
        lineReply = null;
        return r;
      }
      if (parts.length === 0 && topReply) return takeTopReply();
      return null;
    };

    const pushTextSegment = (rawSeg) => {
      const txt = String(rawSeg || '').trim();
      if (!txt) return;
      const item = { type: 'text', content: txt };
      const r = takeEffectiveReply();
      if (r) item.replyTo = r;
      parts.push(item);
    };

    while ((m = structRe.exec(line)) !== null) {
      const entry = getRegisteredToken(m[2]);
      const expectedKind = m[1] === '回复' ? 'reply' : m[1] === '照片' ? 'photo' : m[1] === '分享' ? 'share' : 'location';
      if (!entry || entry.kind !== expectedKind) continue;

      pushTextSegment(line.slice(cursor, m.index));
      cursor = structRe.lastIndex;

      if (expectedKind === 'reply') {
        lineReply = {
          msgId: entry.msgId,
          senderName: entry.senderName,
          content: entry.content,
        };
      } else if (expectedKind === 'photo') {
        const desc = String(entry.desc || '').trim() || '一张随手拍下的照片';
        const place = String(entry.place || '').trim();
        const item = {
          type: 'photo',
          content: formatFeixunPhotoTag(desc, place),
          photo: {
            desc,
            place,
            imageId: entry.imageId || '',
            blob: entry.blob || null,
            previewUrl: entry.previewUrl || '',
          },
        };
        const r = takeEffectiveReply();
        if (r) item.replyTo = r;
        parts.push(item);
      } else if (expectedKind === 'location' && entry.place) {
        const item = {
          type: 'location',
          content: formatFeixunLocationTag(entry.place),
          location: { place: entry.place },
        };
        const r = takeEffectiveReply();
        if (r) item.replyTo = r;
        parts.push(item);
      } else if (expectedKind === 'share' && entry.share) {
        const share = normalizeShareMeta(entry.share);
        if (share) {
          const item = { type: 'share', content: formatFeixunShareTag(share), share };
          const r = takeEffectiveReply();
          if (r) item.replyTo = r;
          parts.push(item);
        }
      }
    }

    pushTextSegment(line.slice(cursor));
  }

  return parts;
}

/**
 * 将解析后的草稿项落盘（写入未持久化的本地图片 Blob 至 IndexedDB），产出可供 send-engine 发送的干净数组
 */
export async function materializeComposerParts(parts) {
  const out = [];
  for (const part of parts || []) {
    if (!part) continue;
    if (part.type === 'photo' && part.photo) {
      let imageId = part.photo.imageId || '';
      if (!imageId && part.photo.blob) {
        imageId = makeUniqueMomentId('fximg');
        await saveMomentMediaBlob(imageId, part.photo.blob);
      }
      const cleanPart = {
        type: 'photo',
        content: part.content,
        photo: {
          desc: part.photo.desc || '一张随手拍下的照片',
          place: part.photo.place || '',
          imageId,
        },
      };
      if (part.replyTo) cleanPart.replyTo = { ...part.replyTo };
      out.push(cleanPart);
    } else if (part.type === 'location' && part.location?.place) {
      const cleanPart = {
        type: 'location',
        content: part.content,
        location: { place: part.location.place },
      };
      if (part.replyTo) cleanPart.replyTo = { ...part.replyTo };
      out.push(cleanPart);
    } else if (part.type === 'share' && part.share) {
      const share = normalizeShareMeta(part.share);
      if (share) {
        const cleanPart = { type: 'share', content: part.content || formatFeixunShareTag(share), share };
        if (part.replyTo) cleanPart.replyTo = { ...part.replyTo };
        out.push(cleanPart);
      }
    } else if (part.content) {
      const cleanPart = { type: 'text', content: String(part.content).trim() };
      if (part.replyTo) cleanPart.replyTo = { ...part.replyTo };
      out.push(cleanPart);
    }
  }
  return out;
}

/**
 * 在当前光标位置插入行内文字（如表情标签）
 */
export function insertInlineTextAtCaret(inputEl, text) {
  if (!inputEl) return;
  const val = String(inputEl.value || '');
  const start = typeof inputEl.selectionStart === 'number' ? inputEl.selectionStart : val.length;
  const end = typeof inputEl.selectionEnd === 'number' ? inputEl.selectionEnd : start;
  inputEl.value = val.slice(0, start) + text + val.slice(end);
  const next = start + text.length;
  try {
    inputEl.setSelectionRange(next, next);
  } catch {
    // ignore
  }
}

/**
 * 强制前后换行打断插入独立块令牌（照片 / 位置）
 */
export function insertBlockTokenAtCaret(inputEl, tokenText) {
  if (!inputEl) return;
  const val = String(inputEl.value || '');
  const start = typeof inputEl.selectionStart === 'number' ? inputEl.selectionStart : val.length;
  const end = typeof inputEl.selectionEnd === 'number' ? inputEl.selectionEnd : start;
  const before = val.slice(0, start);
  const after = val.slice(end);
  const lead = before.length > 0 && !before.endsWith('\n') ? '\n' : '';
  const needTrailNl = after.length === 0 || !after.startsWith('\n');
  const trail = needTrailNl ? '\n' : '';
  inputEl.value = before + lead + tokenText + trail + after;
  const nextCaret = before.length + lead.length + tokenText.length + (needTrailNl ? 1 : 0);
  try {
    inputEl.setSelectionRange(nextCaret, nextCaret);
  } catch {
    // ignore
  }
}

/**
 * 在当前光标所在行的行首插入或更新 [回复#n: xxx] 令牌；若该行已有回复且已有正文则自动换行开启新一条
 */
export function insertReplyTokenOnCaretLine(inputEl, tokenText) {
  if (!inputEl) return;
  const val = String(inputEl.value || '');
  const caret = typeof inputEl.selectionStart === 'number' ? inputEl.selectionStart : val.length;
  const lineStart = val.lastIndexOf('\n', Math.max(0, caret - 1)) + 1;
  const nextNl = val.indexOf('\n', caret);
  const lineEnd = nextNl === -1 ? val.length : nextNl;
  const line = val.slice(lineStart, lineEnd);

  const existingReplyRe = /^\s*\[回复#(\d+):[^\[\]\n]+\]\s*/;
  const m = existingReplyRe.exec(line);
  if (m && getRegisteredToken(m[1])) {
    const restOfLine = line.slice(m[0].length).trim();
    if (!restOfLine) {
      const replacement = `${tokenText} `;
      inputEl.value = val.slice(0, lineStart) + replacement + val.slice(lineEnd);
      const pos = lineStart + replacement.length;
      try { inputEl.setSelectionRange(pos, pos); } catch { /* ignore */ }
      return;
    }
    const insertStr = `\n${tokenText} `;
    inputEl.value = val.slice(0, lineEnd) + insertStr + val.slice(lineEnd);
    const pos = lineEnd + insertStr.length;
    try { inputEl.setSelectionRange(pos, pos); } catch { /* ignore */ }
    return;
  }

  const prefix = `${tokenText} `;
  inputEl.value = val.slice(0, lineStart) + prefix + val.slice(lineStart);
  const pos = Math.max(lineStart + prefix.length, caret + prefix.length);
  try { inputEl.setSelectionRange(pos, pos); } catch { /* ignore */ }
}

/**
 * 将一批被撤回的连续用户消息构造成可无损回填的草稿方案（单条走顶部条，多条走有序令牌行）
 */
export function buildRestoredDraftFromMessages(userMessages, survivingMsgIdSet) {
  resetComposerTokens();
  const validReply = (msg) => {
    if (!msg?.replyTo?.msgId) return null;
    if (survivingMsgIdSet && !survivingMsgIdSet.has(msg.replyTo.msgId)) return null;
    return {
      msgId: msg.replyTo.msgId,
      senderName: msg.replyTo.senderName || '',
      content: msg.replyTo.content || '',
    };
  };

  if (userMessages.length === 1) {
    const item = userMessages[0];
    const reply = validReply(item);
    const photoMeta = item.type === 'photo' && item.photo
      ? item.photo
      : parseFeixunPhotoTag(item.content);
    if (photoMeta) {
      return {
        text: '',
        topReply: reply,
        topAttachment: {
          type: 'photo',
          desc: photoMeta.desc || '',
          place: photoMeta.place || '',
          imageId: photoMeta.imageId || '',
        },
      };
    }
    const locMeta = item.type === 'location' && item.location?.place
      ? item.location
      : parseFeixunLocationTag(item.content);
    if (locMeta && locMeta.place) {
      return {
        text: '',
        topReply: reply,
        topAttachment: { type: 'location', place: locMeta.place },
      };
    }
    const shareMeta = resolveChatShareMeta(item);
    if (shareMeta) {
      return {
        text: '',
        topReply: reply,
        topAttachment: { type: 'share', share: shareMeta },
      };
    }
    return { text: String(item.content || ''), topReply: reply, topAttachment: null };
  }

  const lines = [];
  for (const item of userMessages) {
    const reply = validReply(item);
    let prefix = '';
    if (reply) {
      const senderDisplay =
        reply.senderName === getPlayerName() ? getPlayerName() : getDisplayName(reply.senderName);
      prefix = `${registerReplyToken({ ...reply, senderDisplay }).text} `;
    }
    const photoMeta = item.type === 'photo' && item.photo
      ? item.photo
      : parseFeixunPhotoTag(item.content);
    if (photoMeta) {
      const tok = registerPhotoToken({
        desc: photoMeta.desc || '',
        place: photoMeta.place || '',
        imageId: photoMeta.imageId || '',
      });
      lines.push(`${prefix}${tok.text}`);
      continue;
    }
    const locMeta = item.type === 'location' && item.location?.place
      ? item.location
      : parseFeixunLocationTag(item.content);
    if (locMeta && locMeta.place) {
      const tok = registerLocationToken(locMeta.place);
      lines.push(`${prefix}${tok.text}`);
      continue;
    }
    const shareMeta = resolveChatShareMeta(item);
    if (shareMeta) {
      const tok = registerShareToken(shareMeta);
      lines.push(`${prefix}${tok.text}`);
      continue;
    }
    const cleanTxt = fxWashEmojiTags(item.content || '').trim();
    if (cleanTxt) lines.push(`${prefix}${cleanTxt}`);
  }
  return { text: lines.join('\n'), topReply: null, topAttachment: null };
}
