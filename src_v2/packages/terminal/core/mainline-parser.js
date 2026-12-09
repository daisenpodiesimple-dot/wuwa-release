/**
 * @file mainline-parser.js
 * @description 酒馆正文 ↔ 飞讯终端联动标签解析器（<fx_msg> / <fx_call> / <fx_timer> / <fx_group>）
 */

import { FEIXUN_DB } from '../data/feixun-db.js';
import { getPlayerName, apiGetVariables } from './host-env.js';
import { getFeixunGroups } from './storage-config.js';
import { getCurrentGameTime } from './time-quote.js';
import {
  formatMinutesToSolaris,
  normalizeSolarisMsgTime,
  resolveCheckpointDueTime,
} from './mainline-time.js';

export { formatMinutesToSolaris, normalizeSolarisMsgTime, resolveCheckpointDueTime };

export function decodeXmlEntities(str) {
  return String(str || '')
    .replace(/&#123;/g, '{')
    .replace(/&#125;/g, '}')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

export function parseXmlAttrs(attrStr) {
  const attrs = Object.create(null);
  if (!attrStr) return attrs;
  const re = /([a-zA-Z_][\w-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|“([^”]*)”)/g;
  let m;
  while ((m = re.exec(attrStr)) !== null) {
    attrs[m[1].toLowerCase()] = decodeXmlEntities(m[2] ?? m[3] ?? m[4] ?? '').trim();
  }
  return attrs;
}

export function computeMainlineHash(input) {
  const s = String(input || '');
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export function stripMainlineNonStoryBlocks(rawText) {
  return String(rawText || '')
    .replace(/```[\s\S]*?```/g, '')
    .replace(/<[a-zA-Z]*think[a-zA-Z]*>[\s\S]*?<\/[a-zA-Z]*think[a-zA-Z]*>/gi, '')
    .replace(/<!--\s*begin_of_Subtext_think\s*-->[\s\S]*?<!--\s*end_of_Subtext_think\s*-->/gi, '')
    .replace(/<CoT>[\s\S]*?<\/CoT>/gi, '')
    .replace(/<(update(?:variable)?)>[\s\S]*?<\/\1>/gi, '')
    .replace(/<shorekeeper_is_watching>[\s\S]*?<\/shorekeeper_is_watching>/gi, '')
    .replace(/<(options|selection)>[\s\S]*?<\/\1>/gi, '')
    .replace(/<feixun_log(?:\s[^>]*)?>[\s\S]*?<\/feixun_log>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '');
}

function cleanActorToken(raw) {
  return String(raw || '').trim().replace(/^[【「『\s]+|[】」』\s]+$/g, '').trim();
}

export function extractFloorStatData(floorMsg) {
  try {
    if (floorMsg?.variables) {
      const swipeId = typeof floorMsg.swipe_id === 'number' ? floorMsg.swipe_id : 0;
      const v = Array.isArray(floorMsg.variables) ? floorMsg.variables[swipeId] : floorMsg.variables;
      if (v?.stat_data && typeof v.stat_data === 'object') return v.stat_data;
    }
    if (floorMsg?.data?.stat_data && typeof floorMsg.data.stat_data === 'object') {
      return floorMsg.data.stat_data;
    }
    const latest = apiGetVariables({ type: 'message', message_id: -1 });
    if (latest?.stat_data) return latest.stat_data;
  } catch {
    // ignore
  }
  return null;
}

export function isPlayerIdentity(rawName, statData = null, playerName = '') {
  const token = cleanActorToken(rawName);
  if (!token) return false;
  const lower = token.toLowerCase();
  if (lower === 'user' || lower === '{{user}}' || token === '玩家' || token === '我') return true;
  const pName = cleanActorToken(playerName || getPlayerName());
  if (pName && token === pName) return true;
  if (token === '漂泊者') {
    const npcRover = statData?.['世界']?.['NPC漂泊者'];
    const isPlayerRover = statData?.['玩家']?.['是否是漂泊者'];
    if (isPlayerRover !== false && !npcRover?.['是否存在']) return true;
  }
  return false;
}

export function resolveFeixunCharKey(rawName, statData = null) {
  const token = cleanActorToken(rawName);
  if (!token) return null;
  if (
    token === '漂泊者' ||
    token === '漂泊者（男）' ||
    token === '漂泊者（女）' ||
    token === '漂泊者(男)' ||
    token === '漂泊者(女)'
  ) {
    const npcRover = statData?.['世界']?.['NPC漂泊者'];
    if (npcRover?.['是否存在']) {
      return npcRover['性别'] === '女' ? '漂泊者（女）' : '漂泊者（男）';
    }
    return null;
  }
  if (FEIXUN_DB.characters && FEIXUN_DB.characters[token]) return token;
  for (const [k, v] of Object.entries(FEIXUN_DB.characters || {})) {
    if (v && typeof v.nickname === 'string' && v.nickname.trim() === token) return k;
  }
  try {
    const cCustom = apiGetVariables({ type: 'chat' })?.fx_custom_chars;
    if (cCustom && cCustom[token]) return token;
    for (const [k, v] of Object.entries(cCustom || {})) {
      if (v && typeof v.nickname === 'string' && v.nickname.trim() === token) return k;
    }
    const gCustom = apiGetVariables({ type: 'global' })?.fx_custom_chars;
    if (gCustom && gCustom[token]) return token;
    for (const [k, v] of Object.entries(gCustom || {})) {
      if (v && typeof v.nickname === 'string' && v.nickname.trim() === token) return k;
    }
  } catch {
    // ignore
  }
  return null;
}

export function resolveFeixunGroupKey(rawGroup) {
  const token = cleanActorToken(rawGroup);
  if (!token) return null;
  const allGroups = getFeixunGroups() || {};
  if (allGroups[token]) return { groupId: token, group: allGroups[token] };
  for (const [gid, g] of Object.entries(allGroups)) {
    if (g && cleanActorToken(g.name) === token) return { groupId: gid, group: g };
  }
  return null;
}

export function parseMainlineGroups(rawText, opts = {}) {
  const { floorId = -1, statData = null } = opts;
  const cleaned = stripMainlineNonStoryBlocks(rawText);
  const groups = [];
  const groupRe = /<fx_group\b([^>]*?)(?:\/>|>\s*<\/fx_group>)/gi;
  let gm;
  while ((gm = groupRe.exec(cleaned)) !== null) {
    const attrs = parseXmlAttrs(gm[1]);
    const name = cleanActorToken(attrs.name || attrs.title || '').slice(0, 24);
    const rawMembers = String(attrs.members || attrs.chars || '')
      .split(/[,，、|/\s]+/)
      .map((x) => resolveFeixunCharKey(x, statData))
      .filter(Boolean);
    const uniqMembers = Array.from(new Set(rawMembers));
    if (name && uniqMembers.length >= 1) {
      groups.push({
        floorId,
        name,
        members: uniqMembers,
        hash: computeMainlineHash(`grp|${name}|${uniqMembers.join(',')}`),
      });
    }
  }
  return groups;
}

export function parseMainlineProtocols(rawText, opts = {}) {
  const { floorId = -1, statData = null, anchorTimeStr = '', playerName = '' } = opts;
  const cleaned = stripMainlineNonStoryBlocks(rawText);
  const pName = playerName || getPlayerName();
  const baseTime =
    anchorTimeStr || statData?.['世界']?.['当前时间'] || statData?.['当前时间'] || getCurrentGameTime();

  const groups = parseMainlineGroups(rawText, { floorId, statData });
  const messages = [];
  const calls = [];
  const forumSeeds = [];
  const transfers = [];
  const bountyDones = [];

  const msgRe = /<fx_msg\b([^>]*)>([\s\S]*?)<\/fx_msg>/gi;
  let mm;
  let seq = 0;
  while ((mm = msgRe.exec(cleaned)) !== null) {
    const attrs = parseXmlAttrs(mm[1]);
    // 正文直发不允许杜撰 [表情: ...] 占位符，做兜底清洗防失效图占位
    const body = decodeXmlEntities(mm[2] || '')
      .replace(/\[表情[：:][^\]]{1,40}\]/g, '')
      .trim();
    const rawFrom = attrs.from || attrs.sender || '';
    const rawTo = attrs.to || attrs.target || '';
    if (!body || !rawFrom || !rawTo) continue;

    const fromIsPlayer = isPlayerIdentity(rawFrom, statData, pName);
    const toIsPlayer = isPlayerIdentity(rawTo, statData, pName);
    if (fromIsPlayer && toIsPlayer) continue;

    const fromChar = fromIsPlayer ? null : resolveFeixunCharKey(rawFrom, statData);
    const toChar = toIsPlayer ? null : resolveFeixunCharKey(rawTo, statData);
    const toGroup = !toIsPlayer && !toChar ? resolveFeixunGroupKey(rawTo) : null;
    const gameTime = normalizeSolarisMsgTime(attrs.time || attrs.t || '', attrs.date || attrs.d || '', baseTime);

    let direction = 'third_party';
    let threadKey = null;
    let senderName = cleanActorToken(rawFrom);
    if (toIsPlayer && fromChar) {
      direction = 'incoming';
      threadKey = fromChar;
      senderName = fromChar;
    } else if (fromIsPlayer && toChar) {
      direction = 'outgoing';
      threadKey = toChar;
      senderName = pName;
    } else if (toGroup && (fromIsPlayer || fromChar)) {
      direction = fromIsPlayer ? 'group_out' : 'group_in';
      threadKey = toGroup.groupId;
      senderName = fromIsPlayer ? pName : fromChar;
    }

    seq++;
    messages.push({
      floorId,
      seq,
      direction,
      threadKey,
      fromChar,
      toChar,
      rawFrom: cleanActorToken(rawFrom),
      rawTo: cleanActorToken(rawTo),
      senderName,
      isUser: fromIsPlayer,
      gameTime,
      content: body,
      hash: computeMainlineHash(`msg|${floorId}|${seq}|${senderName}|${threadKey || rawTo}|${body}`),
    });
  }

  const callRe = /<fx_call\b([^>]*?)(?:\/>|>([\s\S]*?)<\/fx_call>)/gi;
  let cm;
  while ((cm = callRe.exec(cleaned)) !== null) {
    const attrs = parseXmlAttrs(cm[1]);
    const intent = (attrs.intent || attrs.reason || attrs.topic || decodeXmlEntities(cm[2] || '')).trim();
    const rawGroup = attrs.group || '';
    const rawChar = attrs.char || attrs.from || attrs.target || '';
    const charKey = rawChar ? resolveFeixunCharKey(rawChar, statData) : null;
    if (rawGroup || charKey) {
      calls.push({
        floorId,
        charKey,
        rawGroup: cleanActorToken(rawGroup),
        intent,
        hash: computeMainlineHash(`call|${floorId}|${charKey || rawGroup}|${intent}`),
      });
    }
  }

  const seedRe = /<fx_forum_seed\b([^>]*?)(?:\/>|>([\s\S]*?)<\/fx_forum_seed>)/gi;
  let sm;
  while ((sm = seedRe.exec(cleaned)) !== null) {
    const attrs = parseXmlAttrs(sm[1]);
    const topic = (attrs.topic || attrs['话题'] || attrs.title || decodeXmlEntities(sm[2] || '')).trim().slice(0, 40);
    const forum = (attrs.forum || attrs.region || attrs['论坛'] || '').trim();
    if (topic) {
      forumSeeds.push({
        floorId,
        forum,
        topic,
        time: baseTime,
        hash: computeMainlineHash(`fseed|${floorId}|${forum}|${topic}`),
      });
    }
  }

  const txRe = /<fx_transfer\b([^>]*?)(?:\/>|>([\s\S]*?)<\/fx_transfer>)/gi;
  let tm;
  let txSeq = 0;
  while ((tm = txRe.exec(cleaned)) !== null) {
    const attrs = parseXmlAttrs(tm[1]);
    const rawFrom = attrs.from || attrs.char || attrs.sender || '';
    const charKey = resolveFeixunCharKey(rawFrom, statData);
    const amount = Math.max(0, parseInt(String(attrs.amount || attrs['金额'] || '0').replace(/[,，\s]/g, ''), 10) || 0);
    const note = (attrs.note || attrs['说明'] || attrs['备注'] || decodeXmlEntities(tm[2] || '')).trim().slice(0, 40);
    if (charKey && amount > 0) {
      txSeq++;
      transfers.push({
        floorId,
        charKey,
        amount,
        note,
        gameTime: baseTime,
        hash: computeMainlineHash(`tx|${floorId}|${txSeq}|${charKey}|${amount}|${note}`),
      });
    }
  }

  const bdRe = /<fx_bounty_done\b([^>]*?)(?:\/>|>([\s\S]*?)<\/fx_bounty_done>)/gi;
  let bm;
  while ((bm = bdRe.exec(cleaned)) !== null) {
    const attrs = parseXmlAttrs(bm[1]);
    const bountyId = (attrs.id || attrs['单号'] || '').trim();
    const note = (attrs.note || attrs['结果'] || decodeXmlEntities(bm[2] || '')).trim().slice(0, 60);
    if (bountyId) {
      bountyDones.push({
        floorId,
        bountyId,
        note,
        hash: computeMainlineHash(`bdone|${floorId}|${bountyId}`),
      });
    }
  }

  return { groups, messages, calls, forumSeeds, transfers, bountyDones };
}
