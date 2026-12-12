/**
 * @file chat-share-format.js
 * @description 飞讯聊天「论坛帖子 / 好友动态」分享卡序列化、纯文本回退解析与有限视角 AI 上下文构造
 */

import { fxWashEmojiTags } from './time-quote.js';
import { getForumStore, makeForumMaskKey } from './forum-store.js';

const FX_SHARE_POST_RE = /^\[分享帖子(?:[·•]([^\]：:]+))?\][：:\s]*《([^》\n]+)》(?:[：:\s]*([\s\S]*))?$/;
const FX_SHARE_MOMENT_RE = /^\[分享动态(?:[·•]([^\]：:]+))?\][：:\s]*([\s\S]+)$/;

function cleanInlineText(str, maxLen = 120) {
  const s = String(fxWashEmojiTags(str || ''))
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) return '';
  return s.length > maxLen ? `${s.slice(0, maxLen)}…` : s;
}

export function normalizeShareMeta(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const kind = raw.kind === 'forum' ? 'forum' : raw.kind === 'moment' ? 'moment' : '';
  if (!kind) return null;
  return {
    kind,
    targetId: String(raw.targetId || '').trim(),
    sourceLabel: cleanInlineText(raw.sourceLabel || (kind === 'forum' ? '索拉论坛' : '好友动态'), 30),
    authorName: cleanInlineText(raw.authorName || '', 24),
    title: kind === 'forum' ? cleanInlineText(raw.title || '无标题帖子', 60) : '',
    snippet: cleanInlineText(raw.snippet || '', 120),
    hiddenAuthorRoleKey: kind === 'forum' ? String(raw.hiddenAuthorRoleKey || '').trim() : '',
  };
}

export function formatFeixunShareTag(rawShare) {
  const s = normalizeShareMeta(rawShare);
  if (!s) return '';
  if (s.kind === 'forum') {
    const src = s.sourceLabel || '索拉论坛';
    const tail = s.snippet ? `：${s.snippet}` : '';
    return `[分享帖子·${src}] 《${s.title || '帖子'}》${tail}`;
  }
  const who = s.authorName || s.sourceLabel || '好友';
  return `[分享动态·${who}] ${s.snippet || '分享了一条好友动态'}`;
}

export function parseFeixunShareTag(rawContent) {
  const clean = String(fxWashEmojiTags(rawContent || '')).trim();
  if (!clean.startsWith('[分享')) return null;
  const pm = FX_SHARE_POST_RE.exec(clean);
  if (pm) {
    return {
      kind: 'forum',
      targetId: '',
      sourceLabel: String(pm[1] || '索拉论坛').trim(),
      authorName: '',
      title: String(pm[2] || '').trim(),
      snippet: String(pm[3] || '').trim(),
      hiddenAuthorRoleKey: '',
    };
  }
  const mm = FX_SHARE_MOMENT_RE.exec(clean);
  if (mm) {
    const who = String(mm[1] || '').trim();
    return {
      kind: 'moment',
      targetId: '',
      sourceLabel: '好友动态',
      authorName: who,
      title: '',
      snippet: String(mm[2] || '').trim(),
      hiddenAuthorRoleKey: '',
    };
  }
  return null;
}

export function resolveChatShareMeta(msg) {
  if (!msg) return null;
  if (msg.type === 'share' && msg.share) {
    const norm = normalizeShareMeta(msg.share);
    if (norm) return norm;
  }
  return parseFeixunShareTag(msg.content);
}

export function formatShareContextLine(msg, charKey = '') {
  const meta = resolveChatShareMeta(msg);
  if (!meta) return fxWashEmojiTags(msg?.content || '');
  if (meta.kind === 'moment') {
    const who = meta.authorName ? `发布人「${meta.authorName}」` : '好友动态';
    return `[分享的好友动态 | ${who}] 内容：「${meta.snippet || '（配图动态）'}」`;
  }
  const authorPart = meta.authorName ? ` | 匿名楼主「${meta.authorName}」` : '';
  const bodyPart = meta.snippet ? ` | 正文摘要：「${meta.snippet}」` : '';
  let selfHint = '';
  const isPrivate = Boolean(charKey && !String(charKey).startsWith('group_'));
  if (isPrivate && meta.hiddenAuthorRoleKey && meta.hiddenAuthorRoleKey === charKey) {
    const maskKey = meta.targetId && meta.authorName ? makeForumMaskKey(meta.targetId, meta.authorName) : '';
    const isRevealed = Boolean(maskKey && getForumStore().revealedMasks?.[maskKey] === charKey);
    selfHint = isRevealed
      ? `（注：这篇匿名帖正是你自己用马甲「${meta.authorName}」发的，且对方已经猜出了这是你的马甲）`
      : `（仅你本人知晓的私密事实：这篇匿名帖其实正是你自己披匿名马甲「${meta.authorName || '楼主'}」发的，对方未必确切知道是你，请结合人设与当前关系自然反应，可装傻、嘴硬、试探或坦白）`;
  }
  return `[分享的论坛帖子 | ${meta.sourceLabel || '索拉论坛'}${authorPart}] 标题：《${meta.title}》${bodyPart}${selfHint}`;
}
