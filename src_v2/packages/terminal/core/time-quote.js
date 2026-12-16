/**
 * @file time-quote.js
 * @description 索拉里斯游戏内时间解析/分隔/校验、引用标记解析与角色状态查询辅助
 */

import { isYangyangXuanling } from '../../../shared/contracts/actor-identity.js';
import {
  FEIXUN_DB,
  FX_YY_NEW_AVATAR,
  FX_YY_NEW_SIGNATURE,
} from '../data/feixun-db.js';
import {
  getPlayerName,
  apiGetVariables,
  apiGetLastMessageId,
} from './host-env.js';
import { uiHooks } from './state.js';
import {
  getFeixunLogs,
  getFeixunGroups,
  getFxGlobalConfig,
  getFxUserProfile,
} from './storage-config.js';
import { fxImgMemCache } from './image-cache.js';
import {
  validateSolarisTime,
  parseSolarisTime,
  formatSolarisShortTime,
  shiftGameTimeMinutes,
  shouldShowTimeDivider,
} from './services/time-kit.js';
import {
  getStoryWeight,
  mutateMvu,
  readMvuSnapshot,
} from './services/mvu-bridge.js';

export function isPostludeModeActive() {
  try {
    const latest = apiGetVariables({ type: 'message', message_id: -1 })?.stat_data;
    const raw = latest?.['剧情']?.['是否为后日谈'];
    if (raw !== undefined) return raw === true || String(raw).toLowerCase() === 'true';
    const lastId = apiGetLastMessageId();
    for (let id = lastId - 1; id >= Math.max(0, lastId - 3); id--) {
      const s = apiGetVariables({ type: 'message', message_id: id })?.stat_data;
      const v = s?.['剧情']?.['是否为后日谈'];
      if (v !== undefined) return v === true || String(v).toLowerCase() === 'true';
    }
    const chatRaw = apiGetVariables({ type: 'chat' })?.stat_data?.['剧情']?.['是否为后日谈'];
    return chatRaw === true || String(chatRaw).toLowerCase() === 'true';
  } catch {
    return false;
  }
}

export function getCurrentGameTime() {
  try {
    const stat = readMvuSnapshot().statData;
    const t = stat?.['世界']?.['当前时间'] || stat?.['当前时间'];
    if (t) return t;
  } catch {
    // ignore
  }
  return '未知时间';
}

function extractWorldPlaceFromStat(stat) {
  if (!stat || typeof stat !== 'object') return '';
  const world = stat['世界'] && typeof stat['世界'] === 'object' ? stat['世界'] : {};
  const raw =
    world['所在地点'] ??
    stat['所在地点'] ??
    world['当前地点'] ??
    world['地点'] ??
    '';
  const clean = String(raw || '').trim();
  if (!clean || clean === '未知地点' || clean === '未知区域') return '';
  return clean;
}

export function getCurrentWorldPlace() {
  try {
    const latest = extractWorldPlaceFromStat(
      apiGetVariables({ type: 'message', message_id: -1 })?.stat_data
    );
    if (latest) return latest;
    const lastId = apiGetLastMessageId();
    for (let id = lastId - 1; id >= Math.max(0, lastId - 4); id--) {
      const p = extractWorldPlaceFromStat(
        apiGetVariables({ type: 'message', message_id: id })?.stat_data
      );
      if (p) return p;
    }
    return extractWorldPlaceFromStat(apiGetVariables({ type: 'chat' })?.stat_data);
  } catch {
    return '';
  }
}

export const fxValidateTime = validateSolarisTime;
export const fxParseGameTime = parseSolarisTime;
export const fxFormatShortGameTime = formatSolarisShortTime;
export const shiftGameTime = shiftGameTimeMinutes;
export const fxShouldShowTimeDivider = shouldShowTimeDivider;

async function persistWorldCurrentTime(nextTime) {
  try {
    await mutateMvu(
      (statData) => {
        if (!statData['世界'] || typeof statData['世界'] !== 'object') {
          statData['世界'] = {};
        }
        statData['世界']['当前时间'] = nextTime;
      },
      { applyStoryLogic: true, emitUpdate: true, source: 'terminal' }
    );
  } catch {
    // ignore
  }
  uiHooks.updateCurrentTimeBarUI();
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
  const rawStr = String(aiResponse || '');
  const elapsedMatches = [...rawStr.matchAll(/<elapsed>\s*([+-]?\d+)\s*<\/elapsed>/gi)];
  if (elapsedMatches.length > 0) {
    const rawMin = parseInt(elapsedMatches[elapsedMatches.length - 1][1], 10);
    const deltaMin = Math.max(1, Math.min(3, Number.isFinite(rawMin) ? rawMin : 1));
    let baseTime = getCurrentGameTime();
    if (!fxValidateTime(baseTime)) {
      baseTime = fxFindLastValidTime(charKey) || baseTime;
    }
    const nextTime = fxValidateTime(baseTime) ? shiftGameTime(baseTime, deltaMin) : baseTime;
    if (fxValidateTime(nextTime)) {
      await persistWorldCurrentTime(nextTime);
      return nextTime;
    }
  }

  const allTimeMatches = [
    ...rawStr.matchAll(/<time>((?:(?!<time>)[\s\S])*)<\/time>/gi),
  ];
  if (allTimeMatches.length === 0) return getCurrentGameTime();
  const lastTimeMatch = allTimeMatches[allTimeMatches.length - 1];
  const rawExtracted = lastTimeMatch[1].trim();
  const rawValid = fxValidateTime(rawExtracted);
  if (rawValid && rawExtracted.length <= 50) {
    await persistWorldCurrentTime(rawExtracted);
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
  const customNick = FEIXUN_DB.characters?.[key]?.nickname;
  if (typeof customNick === 'string' && customNick.trim()) {
    return customNick.trim();
  }
  return key.startsWith('漂泊者') ? '漂泊者' : key;
}

export function fxFormatQuoteForPrompt(replyTo) {
  if (!replyTo || !replyTo.content) return '';
  const who = getDisplayName(replyTo.senderName || '未知');
  const idTag = replyTo.msgId ? `${replyTo.msgId} ` : '';
  return ` (回复 ${idTag}${who}「${fxWashEmojiTags(replyTo.content)}」)`;
}

function normalizeQuoteMsgNum(raw) {
  const s = String(raw || '').trim().replace(/^#/, '').replace(/^no\.?\s*/i, '');
  return /^\d+$/.test(s) ? String(parseInt(s, 10)) : '';
}

export function fxParseAiQuotePrefix(rawText, visibleLogs) {
  const text = String(rawText || '').trim();
  const m = text.match(/^\[引用[：:]\s*#?([^\]]+)\]\s*/);
  if (!m) return { content: text, replyTo: null };
  const idClean = m[1].trim().replace(/^#/, '');
  const idLower = idClean.toLowerCase();
  const idNum = normalizeQuoteMsgNum(idClean);
  const stripped = text.slice(m[0].length).trim() || text;
  const list = (visibleLogs || []).filter((item) => item && item.type !== 'poke');
  let target = list.find((item) => {
    const itemId = String(item.msgId || '').trim().replace(/^#/, '');
    return itemId && itemId.toLowerCase() === idLower;
  });
  if (!target && idNum) {
    for (let i = list.length - 1; i >= 0; i--) {
      if (normalizeQuoteMsgNum(list[i].msgId) === idNum) {
        target = list[i];
        break;
      }
    }
  }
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
  return getStoryWeight(readMvuSnapshot().statData);
}

export function fxResolveAvatar(charKey) {
  const key = String(charKey || '');
  if (
    !key.startsWith('group_') &&
    (key === '秧秧' || !FEIXUN_DB.characters[key]) &&
    isYangyangXuanling(key, getCurrentPlotWeight())
  ) {
    const cached = fxImgMemCache.get(FX_YY_NEW_AVATAR);
    if (cached) return cached;
    return FX_YY_NEW_AVATAR;
  }
  if (FEIXUN_DB.characters[charKey]) return FEIXUN_DB.characters[charKey].avatar;
  if (key.startsWith('group_')) {
    const group = getFeixunGroups()[charKey];
    if (group?.avatar) return group.avatar;
  }
  return undefined;
}

export function fxResolveSignature(charKey) {
  const key = String(charKey || '');
  if (
    !key.startsWith('group_') &&
    (key === '秧秧' || !FEIXUN_DB.characters[key]) &&
    isYangyangXuanling(key, getCurrentPlotWeight())
  ) {
    return FX_YY_NEW_SIGNATURE;
  }
  if (FEIXUN_DB.characters[charKey]) return FEIXUN_DB.characters[charKey].signature;
  if (key.startsWith('group_')) {
    const group = getFeixunGroups()[charKey];
    if (group?.signature) return group.signature;
  }
  return undefined;
}

export function getKnownCharSet() {
  try {
    const mvuData = apiGetVariables({ type: 'message', message_id: -1 });
    const roles = mvuData?.stat_data?.['角色'];
    if (roles && typeof roles === 'object') return new Set(Object.keys(roles));
  } catch {
    // ignore
  }
  return new Set();
}

export function getRoverStatus() {
  try {
    const mvuData = apiGetVariables({ type: 'message', message_id: -1 });
    if (mvuData?.stat_data?.['世界']?.['NPC漂泊者']) {
      return mvuData.stat_data['世界']['NPC漂泊者'];
    }
  } catch {
    // ignore
  }
  return null;
}

export function getUserIdentityInfo() {
  try {
    const mvuData = apiGetVariables({ type: 'message', message_id: -1 });
    if (mvuData?.stat_data?.['玩家']?.['身份与额外设定']) {
      return mvuData.stat_data['玩家']['身份与额外设定'];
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
