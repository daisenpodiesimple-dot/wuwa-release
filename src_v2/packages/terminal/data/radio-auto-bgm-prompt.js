/**
 * @file radio-auto-bgm-prompt.js
 * @description 先约电台 AI 自动配乐精简提示词、对话去噪、场景提取、6 列紧凑索引与曲目结果解析
 */

import { extractJsonObject, stripThinkTags } from '../core/services/ai-client.js';

export const RADIO_AUTO_BGM_SYSTEM_PROMPT = [
  '你是《鸣潮》剧情场景的背景音乐选曲助手。',
  '请根据【当前场景】【最近对话（最多 2 层）】与【可选曲库】（列格式：ID|曲名|声类|地区|角色|标签），选出最贴合当前氛围、地区、人物与张力的 3 到 5 首曲目组成场景循环歌单（第 1 首最贴合当下瞬间，后续几首保持相近氛围自然衔接）。',
  '规则：',
  '1. 只能从【可选曲库】中挑选 3 到 5 个真实存在且互不重复的 ID；',
  '2. 声类策略：日常对话、探索漫步、独白与轻度闲聊优先选「纯音乐」避免抢戏；剧情高潮、战斗爆发、表白重逢或角色高光时刻再选「人声」或对应「(角色曲)」，「(剧情)」为剧情关联曲；',
  '3. 若【近期已播】中列出了最近播放过的曲目，且曲库中有其他贴合曲目，优先换新以防连播重复；',
  '4. 严格只输出单个 JSON 对象，格式为 {"trackIds":["曲目ID1","曲目ID2","曲目ID3"],"reason":"15字以内简要理由"}，不要输出额外解释或代码块围栏。',
].join('\n');

const SHORT_REGION_ALIAS = {
  '瑝珑·今州/乘霄山': '今州',
  '黎那汐塔·拉古那': '拉古那',
  '黎那汐塔·七丘/狩原': '七丘',
  '拉海洛·星炬学院/冰原': '拉海洛',
  '梦州·玄方': '玄方地界',
  '梦州': '玄方地界',
  '穗波市/夏日尽头': '穗波市',
  '联动与特别特辑': '特别企划',
};

const sanitizeCell = (v) => String(v || '').replace(/[|\r\n]+/g, ' ').trim();

function compactPromptTitle(rawTitle) {
  const s = sanitizeCell(rawTitle).replace(/\s*[（(]Remastered[^)）]*[)）]/gi, '').trim();
  const m = s.match(/^([\u4e00-\u9fff·，、！：—《》「」]{2,})\s+[A-Za-z][A-Za-z0-9\s,'’\-!?:.()（）]+$/);
  return m ? m[1].trim() : s;
}

function normalizeShortRegion(rawRegion) {
  const s = String(rawRegion || '').trim();
  if (!s) return '';
  if (SHORT_REGION_ALIAS[s]) return SHORT_REGION_ALIAS[s];
  if (s.includes('·') || s.includes('/')) {
    return (s.split('·').pop() || s).split('/')[0].trim() || s;
  }
  return s;
}

function inferRegionHintFromPlace(placeStr) {
  const s = String(placeStr || '');
  if (!s) return '';
  if (/乘霄山|虹镇/.test(s)) return '乘霄山';
  if (/今州|边庭|落泉|天工|华胥|明庭|瑝珑/.test(s)) return '今州';
  if (/梦州|玄方|方擎|落渊|玄幽|玄元|雾隐/.test(s)) return '玄方地界';
  if (/黑海岸|泰缇斯/.test(s)) return '黑海岸';
  if (/拉古那|阿维纽林|莫塔里|翡萨烈|隐海|埃弗拉德|玛格烈特|黎那汐塔/.test(s)) return '拉古那';
  if (/七丘|狩原|桑古伊斯|三王峰|四方殿/.test(s)) return '七丘';
  if (/穗波/.test(s)) return '穗波市';
  if (/拉海洛|星炬|深空|冰原|罗伊|隧者|坠剑湖/.test(s)) return '拉海洛';
  return '';
}

export function cleanDialogueFloorText(rawText, maxChars = 1000) {
  let s = stripThinkTags(String(rawText || ''));
  if (!s) return '';

  // 剥离代码块、状态栏、MVU 变量更新块、飞讯内联记录、图卡与 HTML/脚本噪音
  s = s
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/<(?:status|StatusBar|StatusPlaceHolderImpl|UpdateVariable|update(?:variable)?|JSONPatch|variables|mvu\w*)[^>]*?(?:\/>|>[\s\S]*?<\/(?:status|StatusBar|StatusPlaceHolderImpl|UpdateVariable|update(?:variable)?|JSONPatch|variables|mvu\w*)>)/gi, '')
    .replace(/<(?:feixun_log|fx_msg|fx_call|fx_timer|fx_group|fx_forum_seed|fx_transfer|fx_bounty_done|pic|shorekeeper_is_watching|options|selection|details|style|script)[^>]*?(?:\/>|>[\s\S]*?<\/(?:feixun_log|fx_msg|fx_call|fx_timer|fx_group|fx_forum_seed|fx_transfer|fx_bounty_done|pic|shorekeeper_is_watching|options|selection|details|style|script)>)/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (s.length > maxChars) {
    const headLen = Math.floor(maxChars * 0.35);
    const tailLen = Math.max(80, maxChars - headLen - 7);
    s = `${s.slice(0, headLen)}\n...\n${s.slice(-tailLen)}`;
  }
  return s;
}

export function extractCompactSceneContext(statData) {
  if (!statData || typeof statData !== 'object') {
    return { location: '', regionHint: '', presentCharacters: [], time: '', atmosphere: '' };
  }
  const world = statData['世界'] && typeof statData['世界'] === 'object' ? statData['世界'] : {};
  const plot = statData['剧情'] && typeof statData['剧情'] === 'object' ? statData['剧情'] : {};

  const location = String(
    world['所在地点'] ?? world['当前地点'] ?? statData['所在地点'] ?? world['地点'] ?? ''
  ).trim();
  const time = String(world['当前时间'] ?? statData['当前时间'] ?? '').trim();

  const roles =
    statData['角色'] && typeof statData['角色'] === 'object'
      ? statData['角色']
      : statData['女性角色'] && typeof statData['女性角色'] === 'object'
        ? statData['女性角色']
        : {};

  const presentCharacters = [];
  for (const [name, role] of Object.entries(roles)) {
    if (!role || typeof role !== 'object') continue;
    const onScene = role['是否在场'];
    if (onScene !== true && onScene !== 'true' && onScene !== 1) continue;
    const mood = String(role['心情'] || '').trim();
    presentCharacters.push(mood && mood !== '平静' ? `${name}(${mood})` : name);
    if (presentCharacters.length >= 8) break;
  }

  const atmoParts = [];
  const weather = String(world['天气'] || '').trim();
  const envState = String(world['环境状态'] || '').trim();
  const combat = String(plot['战斗状态'] || '').trim();
  const curEvent = String(
    plot['主线进度']?.['当前事件'] ?? plot['主线进度']?.['当前节点'] ?? plot['剧情显示'] ?? ''
  ).trim();
  if (weather) atmoParts.push(`天气:${weather}`);
  if (envState) atmoParts.push(`环境:${envState}`);
  if (combat && combat !== '非战斗') atmoParts.push(`状态:${combat}`);
  if (curEvent) atmoParts.push(`事件:${curEvent}`);

  return {
    location,
    regionHint: inferRegionHintFromPlace(location),
    presentCharacters,
    time,
    atmosphere: atmoParts.join(' · '),
  };
}

function formatRoleColumn(item) {
  const chars = Array.isArray(item.characters) ? item.characters.map(sanitizeCell).filter(Boolean) : [];
  const storyChars = Array.isArray(item.storyCharacters) ? item.storyCharacters.map(sanitizeCell).filter(Boolean) : [];
  const single = sanitizeCell(item.character);
  const isTheme = typeof item.isCharacterTheme === 'boolean'
    ? item.isCharacterTheme
    : (chars.length > 0 || (Boolean(single) && storyChars.length === 0));

  if (isTheme) {
    const names = chars.length ? chars : (single ? [single] : []);
    return names.length ? `${names.join('、')}(角色曲)` : '';
  }
  const sNames = storyChars.length ? storyChars : (single ? [single] : []);
  return sNames.length ? `${sNames.join('、')}(剧情)` : '';
}

export function formatCompactCatalogLines(compactIndex) {
  return (compactIndex || [])
    .map((item) => {
      const id = sanitizeCell(item?.id);
      if (!id) return '';
      const title = compactPromptTitle(item.title);
      const rawVocal = String(item.vocalType || '').trim();
      const vocal = rawVocal === '纯音乐' || rawVocal === '纯音'
        ? '纯音乐'
        : rawVocal === '人声'
          ? '人声'
          : (item.hasLyrics === false ? '纯音乐' : '人声');
      const region = sanitizeCell(normalizeShortRegion(item.region || ''));
      const roleCol = formatRoleColumn(item);
      const rawTags = Array.isArray(item.tags) && item.tags.length ? item.tags : (item.scenes || []);
      const tags = rawTags.slice(0, 3).map(sanitizeCell).filter(Boolean).join(',');
      return `${id}|${title}|${vocal}|${region}|${roleCol}|${tags}`;
    })
    .filter(Boolean)
    .join('\n');
}

export function buildAutoBgmUserPrompt({
  scene,
  recentFloors,
  catalogIndex,
  avoidTrackIds = [],
  currentTrackId = '',
  vocalPref = 'auto',
}) {
  const loc = scene?.location || '未知';
  const locWithRegion = scene?.regionHint && !loc.includes(scene.regionHint)
    ? `${loc}（地区:${scene.regionHint}）`
    : loc;
  const sceneLines = [
    `地点: ${locWithRegion}`,
    `在场角色: ${scene?.presentCharacters?.length ? scene.presentCharacters.join('、') : '仅主角'}`,
    `时间: ${scene?.time || '未知'}`,
    scene?.atmosphere ? `氛围: ${scene.atmosphere}` : '',
    vocalPref === 'instrumental' ? '偏好: 优先纯音乐' : (vocalPref === 'vocal' ? '偏好: 优先人声' : ''),
  ].filter(Boolean);

  const floorLines = (recentFloors || [])
    .slice(-2)
    .map((f) => `[${f.role === 'user' ? '玩家' : f.name || '剧情'}] ${f.text}`)
    .join('\n\n');

  const avoidSet = Array.from(new Set([currentTrackId, ...(avoidTrackIds || [])].filter(Boolean)));
  const parts = [
    `【当前场景】\n${sceneLines.join('\n')}`,
    `【最近对话（最多 2 层）】\n${floorLines || '（暂无正文内容）'}`,
    avoidSet.length ? `【近期已播（尽量避开）】\n${avoidSet.join(', ')}` : '',
    `【可选曲库】\nID|曲名|声类|地区|角色|标签\n${formatCompactCatalogLines(catalogIndex)}`,
  ].filter(Boolean);

  return parts.join('\n\n');
}

export function parseAutoBgmSelection(rawTextOrObj, tracks = []) {
  const isObj = Boolean(rawTextOrObj && typeof rawTextOrObj === 'object' && !Array.isArray(rawTextOrObj));
  const cleaned = isObj
    ? ''
    : stripThinkTags(String(rawTextOrObj || '')).replace(/```(?:json)?/gi, '').replace(/```/g, '').trim();
  const obj = isObj ? rawTextOrObj : extractJsonObject(rawTextOrObj, { stripThink: true });

  const rawIds = [];
  let reason = '';
  if (obj && typeof obj === 'object') {
    const arr = obj.trackIds || obj.track_ids || obj.ids;
    if (Array.isArray(arr)) {
      arr.forEach((v) => {
        const s = String(v || '').trim();
        if (s) rawIds.push(s);
      });
    }
    const single = String(obj.trackId || obj.track_id || obj.id || '').trim();
    if (single && !rawIds.includes(single)) rawIds.unshift(single);
    reason = String(obj.reason || '').trim().slice(0, 48);
  }

  if (!rawIds.length && cleaned) {
    const arrMatch = cleaned.match(/(?:trackIds|track_ids|ids)["'\s:：]+\[([^\]]+)\]/i);
    if (arrMatch) {
      arrMatch[1].split(/[,，\s]+/).forEach((tok) => {
        const s = tok.replace(/^["'\s]+|["'\s]+$/g, '');
        if (s) rawIds.push(s);
      });
    }
  }
  if (!rawIds.length && cleaned) {
    const m = cleaned.match(/(?:trackId|track_id|id)["'\s:：]+([A-Za-z0-9_-]{2,24})/i);
    if (m) rawIds.push(m[1].trim());
  }

  const byId = new Map();
  const byLowerId = new Map();
  const byTitle = new Map();
  for (const t of tracks) {
    if (!t?.id) continue;
    byId.set(t.id, t);
    byLowerId.set(t.id.toLowerCase(), t);
    if (t.title) byTitle.set(String(t.title).trim().toLowerCase(), t);
  }

  const pickedTracks = [];
  const seen = new Set();
  const pushTrack = (t) => {
    if (!t?.id || seen.has(t.id) || pickedTracks.length >= 5) return;
    seen.add(t.id);
    pickedTracks.push(t);
  };

  for (const rid of rawIds) {
    const hit = byId.get(rid) || byLowerId.get(rid.toLowerCase()) || byTitle.get(rid.toLowerCase()) || null;
    if (hit) pushTrack(hit);
  }
  if (!pickedTracks.length && cleaned) {
    for (const t of tracks) {
      if (t?.id && cleaned.includes(t.id)) {
        pushTrack(t);
        if (pickedTracks.length >= 5) break;
      }
    }
  }

  const first = pickedTracks[0] || null;
  return {
    track: first,
    tracks: pickedTracks,
    trackId: first?.id || rawIds[0] || '',
    trackIds: pickedTracks.map((t) => t.id),
    reason,
  };
}
