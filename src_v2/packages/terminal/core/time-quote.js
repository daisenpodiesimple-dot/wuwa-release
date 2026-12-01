/**
 * @file time-quote.js
 * @description 索拉里斯游戏内时间解析/分隔/校验、引用标记解析与角色状态查询辅助
 */

import {
  FEIXUN_DB,
  FX_YY_NEW_AVATAR,
  FX_YY_NEW_SIGNATURE,
} from '../data/feixun-db.js';
import {
  getPlayerName,
  apiGetVariables,
  apiInsertOrAssignVariables,
} from './host-env.js';
import { uiHooks } from './state.js';
import {
  getFeixunLogs,
  getFeixunGroups,
  getFxGlobalConfig,
  getFxUserProfile,
} from './storage-config.js';
import { fxImgMemCache } from './image-cache.js';

const FX_TIME_REGEX = /^第\d+年\s*\d+月\d+日/;
const FX_MONTH_DAYS = [0, 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

export function getCurrentGameTime() {
  try {
    const mvuData = apiGetVariables({ type: 'message', message_id: -1 });
    if (mvuData?.stat_data?.['当前时间']) return mvuData.stat_data['当前时间'];
  } catch {
    // ignore
  }
  return '未知时间';
}

export function fxValidateTime(timeStr) {
  return typeof timeStr === 'string' && FX_TIME_REGEX.test(timeStr.trim());
}

export function fxParseGameTime(timeStr) {
  if (!fxValidateTime(timeStr)) return null;
  const s = timeStr.trim();
  const m = s.match(
    /^第(\d+)年\s*(\d+)月(\d+)日(?:\s*(?:周|星期)([一二三四五六日天]))?(?:\s*(\d{1,2}):(\d{2}))?/
  );
  if (!m) return null;
  const year = parseInt(m[1], 10);
  const month = parseInt(m[2], 10);
  const day = parseInt(m[3], 10);
  const weekday = m[4] || '';
  const hasClock = m[5] !== undefined && m[6] !== undefined;
  const hour = hasClock ? parseInt(m[5], 10) : 0;
  const minute = hasClock ? parseInt(m[6], 10) : 0;
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) {
    return null;
  }
  let dayOfYear = day;
  for (let i = 1; i < month; i++) dayOfYear += FX_MONTH_DAYS[i];
  const totalDays = (year - 1) * 365 + dayOfYear;
  const totalMinutes = totalDays * 1440 + hour * 60 + minute;
  const hhmm = hasClock
    ? `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
    : '';
  return {
    year,
    month,
    day,
    weekday,
    hasClock,
    hour,
    minute,
    hhmm,
    totalDays,
    totalMinutes,
    raw: s,
  };
}

export function fxFormatShortGameTime(parsed, nowParsed) {
  if (!parsed) return '';
  const clockPart = parsed.hhmm ? ` ${parsed.hhmm}` : '';
  if (nowParsed) {
    const diffDays = nowParsed.totalDays - parsed.totalDays;
    if (diffDays === 0) return parsed.hhmm || `${parsed.month}月${parsed.day}日`;
    if (diffDays >= 1 && diffDays <= 6) return `${diffDays}天前${clockPart}`;
    if (parsed.year === nowParsed.year && diffDays > 6) {
      return `${parsed.month}月${parsed.day}日${clockPart}`;
    }
  }
  return `第${parsed.year}年 ${parsed.month}月${parsed.day}日${clockPart}`;
}

export function fxShouldShowTimeDivider(
  lastShownParsed,
  prevParsed,
  curParsed,
  msgsSinceDivider
) {
  if (!curParsed) return false;
  if (!lastShownParsed || !prevParsed) return true;
  if (
    lastShownParsed.totalDays !== curParsed.totalDays ||
    prevParsed.totalDays !== curParsed.totalDays
  ) {
    return true;
  }
  if (!prevParsed.hasClock || !curParsed.hasClock || !lastShownParsed.hasClock) {
    return prevParsed.raw !== curParsed.raw;
  }
  const stepDiff = Math.abs(curParsed.totalMinutes - prevParsed.totalMinutes);
  if (stepDiff >= 3) return true;
  const anchorDiff = Math.abs(curParsed.totalMinutes - lastShownParsed.totalMinutes);
  if (anchorDiff >= 5 && msgsSinceDivider >= 3) return true;
  if (msgsSinceDivider >= 16) return true;
  return false;
}

export function fxFindLastValidTime(charKey, beforeIndex) {
  const logs = getFeixunLogs()[charKey] || [];
  const start = beforeIndex !== undefined ? beforeIndex - 1 : logs.length - 1;
  for (let i = start; i >= 0; i--) {
    if (fxValidateTime(logs[i]?.gameTime)) return logs[i].gameTime;
  }
  return null;
}

export async function fxResolveAiExtractedTime(aiResponse, charKey) {
  const allTimeMatches = [
    ...String(aiResponse || '').matchAll(/<time>((?:(?!<time>)[\s\S])*)<\/time>/gi),
  ];
  if (allTimeMatches.length === 0) return getCurrentGameTime();
  const lastTimeMatch = allTimeMatches[allTimeMatches.length - 1];
  const rawExtracted = lastTimeMatch[1].trim();
  const rawValid = fxValidateTime(rawExtracted);
  if (rawValid && rawExtracted.length <= 50) {
    try {
      const mvuData = apiGetVariables({ type: 'message', message_id: -1 });
      if (mvuData?.stat_data) {
        mvuData.stat_data['当前时间'] = rawExtracted;
        await apiInsertOrAssignVariables(mvuData, { type: 'message', message_id: -1 });
      }
    } catch {
      // ignore
    }
    uiHooks.updateCurrentTimeBarUI();
    return rawExtracted;
  }
  if (getFxGlobalConfig().auto_fix_time) {
    const vt = fxFindLastValidTime(charKey);
    if (vt) return vt;
    const cur = getCurrentGameTime();
    if (fxValidateTime(cur)) return cur;
  }
  return rawExtracted || getCurrentGameTime();
}

export function fxWashEmojiTags(s) {
  return String(s || '').replace(/<\/?emoji>/g, '');
}

export function getDisplayName(charKey) {
  const key = String(charKey || '');
  if (key.startsWith('group_')) {
    const groupInfo = getFeixunGroups()[key];
    return groupInfo ? groupInfo.name : '未知群聊';
  }
  return key.startsWith('漂泊者') ? '漂泊者' : key;
}

export function fxFormatQuoteForPrompt(replyTo) {
  if (!replyTo || !replyTo.content) return '';
  const who = getDisplayName(replyTo.senderName || '未知');
  const idTag = replyTo.msgId ? `${replyTo.msgId} ` : '';
  return ` (回复 ${idTag}${who}「${fxWashEmojiTags(replyTo.content)}」)`;
}

export function fxParseAiQuotePrefix(rawText, visibleLogs) {
  const text = String(rawText || '').trim();
  const m = text.match(/^\[引用[：:]\s*#?([^\]]+)\]\s*/);
  if (!m) return { content: text, replyTo: null };
  const idClean = m[1].trim().replace(/^#/, '');
  const stripped = text.slice(m[0].length).trim() || text;
  const target = (visibleLogs || []).find((item) => {
    if (!item || item.type === 'poke') return false;
    const itemId = String(item.msgId || '').trim().replace(/^#/, '');
    return itemId && itemId === idClean;
  });
  if (!target) return { content: stripped, replyTo: null };
  return {
    content: stripped,
    replyTo: {
      msgId: target.msgId,
      senderName: target.isUser ? getPlayerName() : target.senderName,
      content: fxWashEmojiTags(target.content).trim(),
    },
  };
}

export function getCurrentPlotWeight() {
  try {
    const mvuData = apiGetVariables({ type: 'message', message_id: -1 });
    if (mvuData?.stat_data?.['剧情权重'] !== undefined) {
      return Number(mvuData.stat_data['剧情权重']);
    }
  } catch {
    // ignore
  }
  return 0;
}

export function fxResolveAvatar(charKey) {
  if (charKey === '秧秧' && getCurrentPlotWeight() > 3503) {
    const cached = fxImgMemCache.get(FX_YY_NEW_AVATAR);
    if (cached) return cached;
    return FX_YY_NEW_AVATAR;
  }
  if (FEIXUN_DB.characters[charKey]) return FEIXUN_DB.characters[charKey].avatar;
  if (String(charKey || '').startsWith('group_')) {
    const group = getFeixunGroups()[charKey];
    if (group?.avatar) return group.avatar;
  }
  return undefined;
}

export function fxResolveSignature(charKey) {
  if (charKey === '秧秧' && getCurrentPlotWeight() > 3503) return FX_YY_NEW_SIGNATURE;
  if (FEIXUN_DB.characters[charKey]) return FEIXUN_DB.characters[charKey].signature;
  if (String(charKey || '').startsWith('group_')) {
    const group = getFeixunGroups()[charKey];
    if (group?.signature) return group.signature;
  }
  return undefined;
}

export function getKnownCharSet() {
  try {
    const mvuData = apiGetVariables({ type: 'message', message_id: -1 });
    const arr = mvuData?.stat_data?.['_已知角色名单'];
    if (Array.isArray(arr)) return new Set(arr);
  } catch {
    // ignore
  }
  return new Set();
}

export function getRoverStatus() {
  try {
    const mvuData = apiGetVariables({ type: 'message', message_id: -1 });
    if (mvuData?.stat_data?.['NPC漂泊者']) return mvuData.stat_data['NPC漂泊者'];
  } catch {
    // ignore
  }
  return null;
}

export function getUserIdentityInfo() {
  try {
    const mvuData = apiGetVariables({ type: 'message', message_id: -1 });
    if (mvuData?.stat_data?.['主角信息']?.['身份与额外设定']) {
      return mvuData.stat_data['主角信息']['身份与额外设定'];
    }
  } catch {
    // ignore
  }
  return null;
}

export function buildFeixunIdentitySuffix(userName) {
  try {
    const identityText = getUserIdentityInfo() || '';
    if (identityText.includes('漂泊者') && !String(userName || '').includes('漂泊者')) {
      return `\n【称呼约束】“漂泊者”仅为称号，并非${userName}的真实姓名。除特殊情况尽量不要称呼${userName}为“漂泊者”，应以“${userName}”作为其真实姓名进行称呼。若角色对${userName}有特殊称呼，可酌情适当使用。\n`;
    }
  } catch {
    // ignore
  }
  return '';
}

export function buildFeixunUserIdentityBlock(userName) {
  try {
    const rawIdentity = String(getUserIdentityInfo() || '').trim();
    const userSig = String(getFxUserProfile().signature || '').trim();
    if (!rawIdentity && !userSig) return '';
    const lines = [];
    if (rawIdentity) lines.push(rawIdentity);
    if (userSig) lines.push(`${userName}的飞讯个性签名：${userSig}`);
    return `\n【关于 ${userName} 的当前身份设定】：\n${lines.join('\n')}${buildFeixunIdentitySuffix(userName)}\n`;
  } catch {
    return '';
  }
}
