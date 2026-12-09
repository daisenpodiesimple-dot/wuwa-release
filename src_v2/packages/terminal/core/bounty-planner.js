/**
 * @file bounty-planner.js
 * @description 地区委托板区域解析、关键词抽样、角色/叙事原型槽位分配与四模式思维链装配
 */

import { FEIXUN_DB } from '../data/feixun-db.js';
import { FEIXUN_OUTPUT_DEEPSEEK_REASONING } from '../data/ai-prompts-data.js';
import {
  BOUNTY_ARCHETYPES,
  BOUNTY_DEEPSEEK_TEMPLATE,
  BOUNTY_REGION_MAP,
} from '../data/bounty-prompts.js';
import { getCharRegions } from '../data/char-regions.js';
import { readMvuSnapshot } from './services/mvu-bridge.js';
import { clampInt, shuffleArray } from './services/text-id-kit.js';
import { getFeixunLogs } from './storage-config.js';
import { getCurrentPlotWeight, getCurrentWorldPlace, getDisplayName } from './time-quote.js';
import { getUnlockedMomentFriends } from './moments-planner.js';
import { fxThinkingMessages, fxThinkingMode } from './ai-generate.js';

export function buildBountyThinkingMessages() {
  if (fxThinkingMode() === 'deepseek') {
    return [
      { role: 'user', content: BOUNTY_DEEPSEEK_TEMPLATE },
      { role: 'user', content: FEIXUN_OUTPUT_DEEPSEEK_REASONING },
    ];
  }
  return fxThinkingMessages();
}

export function sampleRegionKeywords(pool, maxCount = 12) {
  const arr = Array.isArray(pool) ? pool.filter(Boolean) : [];
  if (arr.length <= maxCount) return arr.slice();
  return shuffleArray(arr).slice(0, maxCount);
}

export function sampleBountyReferenceKeywords(ctx, localCount = 12, crossCount = 4) {
  const mainPicked = sampleRegionKeywords(ctx?.keywords || [], localCount);
  const crossPool = BOUNTY_REGION_MAP.other?.keywords || [];
  const remainingCross = crossPool.filter((k) => !mainPicked.includes(k));
  const crossPicked = sampleRegionKeywords(remainingCross, crossCount);
  return Array.from(new Set([...mainPicked, ...crossPicked]));
}

function detectRegionOptFromPlace(worldPlace) {
  const s = String(worldPlace || '');
  const lower = s.toLowerCase();
  if (/今州|乘霄|虹镇|华胥|边庭|归墟|虎口|怨鸟泽|无光之森/.test(s)) return 'jinzhou';
  if (/玄方|梦州/.test(s)) return 'xuanfang';
  if (/瑝珑|明庭|越州|重州/.test(s)) return 'huanglong';
  if (/拉古那|黎乔利|莉莉兰德|阿维纽林|悲叹|莫塔里|翡萨烈|银行街/.test(s)) return 'ragunna';
  if (/七丘|桑古伊斯|卡庇托|呓语镇|四方殿/.test(s)) return 'septimont';
  if (/黎那汐塔/.test(s)) return 'rinascita';
  if (/拉海洛|星炬|罗伊|浮光林|坠剑湖|黯原|深空|天槎/.test(s)) return 'lahai';
  if (/黑海岸|泰缇斯/.test(s) || lower.includes('blackshore')) return 'blackshores';
  if (/心之集域|夜之城|索诺拉|灵魂列车|新联邦|苇原|守门人/.test(s)) return 'other';
  return '';
}

export function resolveBountyRegionContext(selectedOpt = 'current') {
  const worldPlace = String(getCurrentWorldPlace() || '').trim() || '瑝珑-今州城';
  const explicitOpt = selectedOpt && selectedOpt !== 'current' ? BOUNTY_REGION_MAP[selectedOpt] : null;
  if (explicitOpt) {
    return {
      optionId: explicitOpt.id,
      regionId: explicitOpt.atmoKey,
      regionName: explicitOpt.regionName,
      exactLocation: explicitOpt.exactPrefix,
      keywords: explicitOpt.keywords,
      charMatchTags: explicitOpt.charMatchTags,
    };
  }
  const hitId = detectRegionOptFromPlace(worldPlace);
  const opt = hitId ? BOUNTY_REGION_MAP[hitId] : null;
  return {
    optionId: opt ? opt.id : 'roaming',
    regionId: opt ? opt.atmoKey : 'all',
    regionName: opt ? opt.regionName : '索拉里斯',
    exactLocation: worldPlace,
    keywords: opt ? opt.keywords : [],
    charMatchTags: opt ? opt.charMatchTags : [],
  };
}

function charMatchesRegion(charKey, ctx, pw) {
  const matchTags = ctx?.charMatchTags || [];
  if (!charKey || matchTags.length === 0) return true;
  const tags = getCharRegions(charKey, pw);
  if (tags.length === 0 || tags.includes('全地区')) return false;
  return tags.some((t) => matchTags.includes(t));
}

function weightedPickWithoutReplacement(pool, count, weightFn) {
  const left = pool.slice();
  const picked = [];
  while (picked.length < count && left.length > 0) {
    let total = 0;
    const weights = left.map((k) => {
      const w = Math.max(1, Number(weightFn(k)) || 1);
      total += w;
      return w;
    });
    let r = Math.random() * total;
    let idx = left.length - 1;
    for (let i = 0; i < weights.length; i++) {
      r -= weights[i];
      if (r <= 0) { idx = i; break; }
    }
    picked.push(left.splice(idx, 1)[0]);
  }
  return picked;
}

/**
 * 抽样当地委托候选角色池（不锁死单条槽位，交由 AI 自主挑选角色与搭配叙事原型）
 */
export function sampleBountyCandidatePool(ctx, { refCharCount = 4, allowFutureSpoiler = true } = {}) {
  const limit = clampInt(refCharCount, 0, 10, 4);
  const pw = getCurrentPlotWeight();
  const unlockedList = getUnlockedMomentFriends({ genderFilter: 'all' });
  const unlockedSet = new Set(unlockedList);
  const allPlayableKeys = Array.from(
    new Set([...Object.keys(FEIXUN_DB.characters || {}), ...unlockedList])
  ).filter((k) => k && !k.startsWith('group_') && k !== '漂泊者（男）' && k !== '漂泊者（女）');

  const futureCount = allowFutureSpoiler
    ? allPlayableKeys.filter(
        (k) => !unlockedSet.has(k) && charMatchesRegion(k, ctx, pw) && (FEIXUN_DB.characters[k]?.plotWeight || 0) > pw
      ).length
    : 0;

  if (limit === 0) {
    return {
      contacts: [],
      unknowns: [],
      candidateKeys: [],
      allPlayableKeys,
      unlockedSet,
      plotWeight: pw,
      allowFutureSpoiler: Boolean(allowFutureSpoiler && futureCount > 0),
    };
  }

  const mvuRoles = readMvuSnapshot(-1).statData?.['角色'] || {};
  const allLogs = getFeixunLogs();
  const weightOf = (k) => {
    const onScene = mvuRoles[k]?.['是否在场'] === true ? 1.5 : 1.0;
    const hasChat = Array.isArray(allLogs[k]) && allLogs[k].length > 0 ? 1.25 : 1.0;
    const fav = Number(mvuRoles[k]?.['对主角关系']?.['好感度']) || 0;
    return Math.max(8, (20 + Math.max(0, fav) * 0.35) * onScene * hasChat);
  };

  const localUnlocked = allPlayableKeys.filter((k) => unlockedSet.has(k) && charMatchesRegion(k, ctx, pw));
  const localUnknown = allPlayableKeys.filter(
    (k) => !unlockedSet.has(k) && charMatchesRegion(k, ctx, pw) && (FEIXUN_DB.characters[k]?.plotWeight || 0) <= pw
  );

  const contactQuota = Math.min(localUnlocked.length, Math.max(1, Math.round(limit * 0.7)));
  const pickedContacts = weightedPickWithoutReplacement(localUnlocked, contactQuota, weightOf);
  const remainAfterContacts = Math.max(0, limit - pickedContacts.length);
  const pickedUnknowns = weightedPickWithoutReplacement(localUnknown, remainAfterContacts, weightOf);
  const remainTotal = Math.max(0, limit - pickedContacts.length - pickedUnknowns.length);
  if (remainTotal > 0) {
    const restUnlocked = localUnlocked.filter((k) => !pickedContacts.includes(k));
    pickedContacts.push(...weightedPickWithoutReplacement(restUnlocked, remainTotal, weightOf));
  }

  return {
    contacts: pickedContacts,
    unknowns: pickedUnknowns,
    candidateKeys: [...pickedContacts, ...pickedUnknowns],
    allPlayableKeys,
    unlockedSet,
    plotWeight: pw,
    allowFutureSpoiler: Boolean(allowFutureSpoiler && futureCount > 0),
  };
}

/**
 * 组装给 AI 自主搭配的「可选当地角色参考池 + 故事路数」提示块
 */
export function buildBountyPoolPromptLines(poolInfo, count) {
  const contactNames = (poolInfo.contacts || []).map((k) => getDisplayName(k));
  const unknownNames = (poolInfo.unknowns || []).map((k) => getDisplayName(k));
  const poolLines = [
    `- 飞讯已结识好友（可直接署真名发单）：${contactNames.length ? contactNames.join('、') : '暂无'}`,
    `- 当地已登场未结识角色（可署真名发单）：${unknownNames.length ? unknownNames.join('、') : '暂无'}`,
    '- 本地普通人 / 地方组织（如商行、餐馆、巡尉、研究员、修会执事、异境守门人等具体鲜活小人物）：可随时选用',
    poolInfo.allowFutureSpoiler
      ? '- 未登场角色匿名槽位（防剧透）：若剧情合适，可自选 0~1 条采用匿名/化名/商行代发（严禁泄露真名）'
      : '',
  ].filter(Boolean);
  const archetypeLines = BOUNTY_ARCHETYPES.map((a) => `- 【${a.label}】：${a.desc}`);
  return [
    '【可选当地角色参考池（由你自主挑选，不强制全用）】',
    ...poolLines,
    '',
    '【可选故事路数（自由搭配）】',
    ...archetypeLines,
    '',
    count <= 2
      ? `发单分配要求：请从参考池与本地普通人中自行组合搭配本批 ${count} 条委托（可灵活选用本地普通人、地方组织或与近期剧情贴合的合适角色），自行决定每条委托的故事路数。若某条由参考池中的角色发单，在 JSON 的 issuerKey 填入其精确姓名，普通人或防剧透匿名单 issuerKey 留空串 ""。`
      : `发单分配要求：请从参考池与本地普通人中自行组合搭配本批 ${count} 条委托（保留至少 1~2 条本地普通人或地方组织单子，挑选性格与近期剧情贴合的角色发出其余委托，熟人不过半），自行决定每条委托的故事路数。若某条由参考池中的角色发单，在 JSON 的 issuerKey 填入其精确姓名，普通人或防剧透匿名单 issuerKey 留空串 ""。`,
  ].join('\n');
}

function matchPlayableCharKey(text, keys) {
  const t = String(text || '').trim();
  if (!t) return '';
  for (const k of keys) {
    if (k === t || getDisplayName(k) === t) return k;
  }
  return '';
}

/** 根据 AI 实际返回的 issuerKey / issuerName 反查委托人类型与头像映射（防剧透拦截未登场角色） */
export function resolveBountyIssuerMeta(bountyItem, poolInfo) {
  const rawKey = String(bountyItem?.issuerKey || '').trim();
  const rawName = String(bountyItem?.issuerName || '').trim();
  const unlockedSet = poolInfo?.unlockedSet || new Set();
  const allKeys = poolInfo?.allPlayableKeys || [];
  const candidateKeys = poolInfo?.candidateKeys || [];
  const pw = Number(poolInfo?.plotWeight) || 0;

  let matchedKey = matchPlayableCharKey(rawKey, candidateKeys) || matchPlayableCharKey(rawKey, allKeys);
  if (!matchedKey && rawName) {
    matchedKey = matchPlayableCharKey(rawName, candidateKeys) || matchPlayableCharKey(rawName, Array.from(unlockedSet));
  }
  if (!matchedKey) {
    return { issuerType: 'npc', issuerCharKey: '', spoilerGuard: false };
  }
  const isUnlocked = unlockedSet.has(matchedKey);
  const isIntroduced = (FEIXUN_DB.characters[matchedKey]?.plotWeight || 0) <= pw;
  if (!isUnlocked && !isIntroduced) {
    return { issuerType: 'future_char', issuerCharKey: '', spoilerGuard: true };
  }
  return {
    issuerType: isUnlocked ? 'contact' : 'unknown_char',
    issuerCharKey: matchedKey,
    spoilerGuard: false,
  };
}
