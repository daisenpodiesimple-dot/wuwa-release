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
import { getCurrentPlotWeight, getCurrentWorldPlace } from './time-quote.js';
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
  return arr.slice().sort(() => Math.random() - 0.5).slice(0, maxCount);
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

/**
 * 按 35% 已解锁联系人 / 20% 当地未结识角色 / 10% 未登场角色(防剧透匿名) / 35% 本地 NPC 规划本批委托人与叙事原型槽位
 */
export function planIssuerSlots(ctx, count, { refCharCount = 2, allowFutureSpoiler = true } = {}) {
  const pw = getCurrentPlotWeight();
  const unlockedSet = new Set(getUnlockedMomentFriends({ genderFilter: 'all' }));
  const allChars = Object.keys(FEIXUN_DB.characters || {}).filter(
    (k) => k && !k.startsWith('group_') && k !== '漂泊者（男）' && k !== '漂泊者（女）'
  );
  const localUnlocked = allChars.filter((k) => unlockedSet.has(k) && charMatchesRegion(k, ctx, pw));
  const localUnknown = allChars.filter(
    (k) => !unlockedSet.has(k) && charMatchesRegion(k, ctx, pw) && (FEIXUN_DB.characters[k]?.plotWeight || 0) <= pw
  );
  const localFuture = allowFutureSpoiler
    ? allChars.filter((k) => !unlockedSet.has(k) && charMatchesRegion(k, ctx, pw) && (FEIXUN_DB.characters[k]?.plotWeight || 0) > pw)
    : [];

  const pickOne = (arr, used) => {
    const pool = arr.filter((k) => !used.has(k));
    if (pool.length === 0) return null;
    const hit = pool[Math.floor(Math.random() * pool.length)];
    used.add(hit);
    return hit;
  };

  const used = new Set();
  const slots = [];
  let charSlotsLeft = Math.max(0, Math.round(Number(refCharCount) ?? 2));
  for (let i = 0; i < count; i++) {
    if (charSlotsLeft > 0) {
      const r = Math.random();
      if (r < 0.45) {
        const k = pickOne(localUnlocked, used);
        if (k) { slots.push({ issuerType: 'contact', charKey: k, spoilerGuard: false }); charSlotsLeft--; continue; }
      } else if (r < 0.78) {
        const k = pickOne(localUnknown, used);
        if (k) { slots.push({ issuerType: 'unknown_char', charKey: k, spoilerGuard: false }); charSlotsLeft--; continue; }
      } else if (allowFutureSpoiler) {
        const k = pickOne(localFuture, used);
        if (k) { slots.push({ issuerType: 'future_char', charKey: k, spoilerGuard: true }); charSlotsLeft--; continue; }
      }
    }
    slots.push({ issuerType: 'npc', charKey: '', spoilerGuard: false });
  }

  const corePool = BOUNTY_ARCHETYPES.filter((a) => a.id !== 'persona').sort(() => Math.random() - 0.5);
  const personaArc = BOUNTY_ARCHETYPES.find((a) => a.id === 'persona');
  let coreCursor = 0;
  let usedPersona = false;
  return slots.map((s) => {
    const canPersona = !usedPersona && personaArc && !s.spoilerGuard && s.charKey;
    if (canPersona && Math.random() < 0.55) {
      usedPersona = true;
      return { ...s, archetype: personaArc };
    }
    const arc = corePool[coreCursor % corePool.length];
    coreCursor++;
    return { ...s, archetype: arc };
  });
}
