/**
 * @file char-regions.js
 * @description 全角色有序地区归属标签（第一标签为主社交圈/常驻地）、剧情动态标签、刷新选区定义与同圈亲和度计算
 */

import { FEIXUN_DB } from './feixun-db.js';
import { getCurrentPlotWeight } from '../core/time-quote.js';

/** 主地区/大区映射：精确标签 -> 所属大区 */
export const REGION_PARENT_MAP = {
  今州: '瑝珑',
  玄方地界: '瑝珑',
  明庭: '瑝珑',
  梦州: '瑝珑',
  越州: '瑝珑',
  华胥研究院: '瑝珑',
  拉古那: '黎那汐塔',
  七丘: '黎那汐塔',
  黑海岸: '黑海岸',
  拉海洛: '拉海洛',
};

/** 属于四大刷新主区域的精确标签集合（不属于此集合的标签将归类至「其他」） */
export const MAJOR_REGION_TAGS = new Set([
  '今州',
  '玄方地界',
  '明庭',
  '梦州',
  '越州',
  '华胥研究院',
  '黑海岸',
  '拉古那',
  '七丘',
  '拉海洛',
]);

/** 特殊全图通行标签（NPC 漂泊者） */
export const ALL_REGIONS_TAG = '全地区';

/** 刷新动态时的精确选区分组定义 */
export const MOMENTS_REFRESH_GROUPS = [
  {
    groupLabel: '瑝珑',
    options: [
      { id: '瑝珑', label: '瑝珑', isParent: true },
      { id: '今州', label: '今州' },
      { id: '玄方地界', label: '玄方地界' },
    ],
  },
  {
    groupLabel: '黎那汐塔',
    options: [
      { id: '黎那汐塔', label: '黎那汐塔', isParent: true },
      { id: '拉古那', label: '拉古那' },
      { id: '七丘', label: '七丘' },
    ],
  },
  {
    groupLabel: '其他地区',
    options: [
      { id: '黑海岸', label: '黑海岸' },
      { id: '拉海洛', label: '拉海洛' },
    ],
  },
];

/** 自建角色可选标签列表 */
export const CUSTOM_CHAR_REGION_OPTIONS = [
  '今州',
  '玄方地界',
  '明庭',
  '梦州',
  '越州',
  '华胥研究院',
  '黑海岸',
  '拉古那',
  '七丘',
  '拉海洛',
  '新联邦',
  '残星会',
  '苇原',
  '夜之城',
];

/**
 * 全 60 位内置角色的有序归属标签（索引 0 为主要所在地 / 主要社交圈）
 */
export const CHAR_REGION_MAP = {
  // === 瑝珑 · 今州为主（19位） ===
  秧秧: ['今州'],
  维里奈: ['今州', '新联邦'],
  莫特斐: ['今州', '新联邦', '华胥研究院'],
  炽霞: ['今州'],
  白芷: ['今州', '华胥研究院'],
  今汐: ['今州'],
  散华: ['今州'],
  长离: ['今州', '明庭'],
  忌炎: ['今州'],
  桃祈: ['今州'],
  吟霖: ['今州'],
  折枝: ['今州'],
  相里要: ['今州', '华胥研究院'],
  丹瑾: ['今州'],
  鉴心: ['今州'],
  凌阳: ['今州'],
  渊武: ['今州'],
  釉瑚: ['今州'],
  灯灯: ['今州', '越州'],

  // === 瑝珑 · 玄方地界为主（6位） ===
  穗穗: ['玄方地界', '梦州', '明庭'],
  清宵: ['玄方地界'],
  景燃: ['玄方地界'],
  '「心」': ['玄方地界'],
  锁暝: ['玄方地界'],
  璇情: ['玄方地界'],

  // === 瑝珑 · 明庭（1位） ===
  仇远: ['明庭', '拉古那'],

  // === 黑海岸为主（6位） ===
  守岸人: ['黑海岸'],
  椿: ['黑海岸'],
  安可: ['黑海岸', '今州'],
  秋水: ['黑海岸', '今州'],
  卜灵: ['黑海岸', '梦州', '玄方地界', '今州'],
  嘉贝莉娜: ['黑海岸', '七丘', '拉古那'],

  // === 黎那汐塔 · 拉古那为主（8位） ===
  珂莱塔: ['拉古那'],
  赞妮: ['拉古那'],
  菲比: ['拉古那'],
  坎特蕾拉: ['拉古那'],
  布兰特: ['拉古那'],
  洛可可: ['拉古那'],
  夏空: ['拉古那'],
  卡提希娅: ['拉古那', '七丘'],

  // === 黎那汐塔 · 七丘为主（3位） ===
  奥古斯塔: ['七丘'],
  尤诺: ['七丘'],
  露帕: ['七丘'],

  // === 拉海洛为主（13位） ===
  爱弥斯: ['拉海洛'],
  莫宁: ['拉海洛', '新联邦'],
  西格莉卡: ['拉海洛'],
  洛瑟菈: ['拉海洛', '新联邦'],
  IRIS: ['拉海洛'],
  琳奈: ['拉海洛', '新联邦'],
  '陆·赫斯': ['拉海洛', '新联邦'],
  千咲: ['拉海洛', '苇原'],
  绯雪: ['拉海洛', '苇原'],
  达妮娅: ['拉海洛', '残星会'],
  露西: ['拉海洛', '夜之城'],
  丽贝卡: ['拉海洛', '夜之城'],
  莉莉: ['拉海洛', '新联邦'],

  // === 其他（2位） ===
  弗洛洛: ['残星会'],
  卡卡罗: ['新联邦', '黑海岸'],

  // === 特殊（NPC 漂泊者，2位） ===
  '漂泊者（男）': [ALL_REGIONS_TAG],
  '漂泊者（女）': [ALL_REGIONS_TAG],
};

/**
 * 随剧情权重动态演变的归属规则
 * - prepend：插入到第一位成为当前主所在地
 * - append：追加为次要关联标签
 */
const DYNAMIC_REGION_RULES = {
  秧秧: [{ minPlotWeight: 3502, prepend: ['玄方地界'] }],
  秋水: [{ minPlotWeight: 3403, append: ['拉海洛'] }],
};

export function getRegionParent(tag) {
  return REGION_PARENT_MAP[tag] || '';
}

/**
 * 获取角色当前生效的有序归属标签数组（第 0 项为第一标签/主社交圈）
 */
export function getCharRegions(charKey, plotWeight = null) {
  if (!charKey || String(charKey).startsWith('group_')) return [];
  const customTags = FEIXUN_DB.characters?.[charKey]?.regions;
  const base = Array.isArray(customTags) && customTags.length > 0
    ? customTags
        .filter((x) => typeof x === 'string' && x.trim())
        .map((x) => (x === '瑝珑明庭' ? '明庭' : x))
    : Array.isArray(CHAR_REGION_MAP[charKey])
      ? CHAR_REGION_MAP[charKey]
      : [];

  let result = base.slice();
  const rules = DYNAMIC_REGION_RULES[charKey];
  if (Array.isArray(rules) && rules.length > 0) {
    const pw = typeof plotWeight === 'number' ? plotWeight : getCurrentPlotWeight();
    for (const rule of rules) {
      if (pw > rule.minPlotWeight) {
        if (Array.isArray(rule.prepend)) {
          result = [...rule.prepend, ...result.filter((t) => !rule.prepend.includes(t))];
        }
        if (Array.isArray(rule.append)) {
          rule.append.forEach((t) => {
            if (!result.includes(t)) result.push(t);
          });
        }
      }
    }
  }
  return Array.from(new Set(result));
}

export function hasDynamicRegionShift(charKey, plotWeight = null) {
  const rules = DYNAMIC_REGION_RULES[charKey];
  if (!Array.isArray(rules)) return false;
  const pw = typeof plotWeight === 'number' ? plotWeight : getCurrentPlotWeight();
  return rules.some((r) => pw > r.minPlotWeight);
}

/**
 * 判断角色是否命中刷新选区 filterId，并返回命中等级：
 * - 0：未命中
 * - 1：次要标签命中（或全地区通行）
 * - 2：第一标签直接命中（最高优先）
 */
export function getRegionFilterMatchLevel(charKey, filterId, plotWeight = null) {
  if (!filterId || filterId === 'random') return 2;
  const tags = getCharRegions(charKey, plotWeight);
  if (tags.includes(ALL_REGIONS_TAG)) return 1;

  if (filterId === '其他') {
    const hasMajor = tags.some((t) => MAJOR_REGION_TAGS.has(t));
    return hasMajor ? 0 : 2;
  }

  const primary = tags[0] || '';
  if (filterId === '瑝珑' || filterId === '黎那汐塔') {
    if (primary && getRegionParent(primary) === filterId) return 2;
    if (tags.some((t) => getRegionParent(t) === filterId)) return 1;
    return 0;
  }

  if (primary === filterId) return 2;
  if (tags.includes(filterId)) return 1;
  return 0;
}

export function matchesRefreshRegion(charKey, filterId, plotWeight = null) {
  return getRegionFilterMatchLevel(charKey, filterId, plotWeight) > 0;
}

/**
 * 计算候选角色相对于锚点标签的亲和层级（用于分桶配额，避免人口大区稀释主标签）：
 * - tier 1：命中锚点第一标签（双方同为主标签 innerWeight=1.6，对方次标签命中 1.0）
 * - tier 2：命中锚点次要标签（记录最早命中的次标签顺位 secIdx，桶内按各次标签人数归一化并按顺位递减）
 * - tier 3：第一标签同属同一大区（瑝珑 / 黎那汐塔）
 * - tier 4：跨地区兜底（仅在前面各桶人数不足时补齐）
 */
export function classifyRegionBucket(anchorTags, candTags) {
  if (!Array.isArray(anchorTags) || anchorTags.length === 0) return { tier: 4, innerWeight: 1, secIdx: -1 };
  if (!Array.isArray(candTags) || candTags.length === 0) return { tier: 4, innerWeight: 1, secIdx: -1 };
  if (anchorTags.includes(ALL_REGIONS_TAG)) return { tier: 2, innerWeight: 1, secIdx: 1 };
  if (candTags.includes(ALL_REGIONS_TAG)) return { tier: 2, innerWeight: 0.85, secIdx: 1 };

  const anchorPrimary = anchorTags[0];
  const candPrimary = candTags[0];
  if (candPrimary === anchorPrimary) return { tier: 1, innerWeight: 1.6, secIdx: -1 };
  if (candTags.includes(anchorPrimary)) return { tier: 1, innerWeight: 1.0, secIdx: -1 };

  for (let i = 1; i < anchorTags.length; i++) {
    if (candTags.includes(anchorTags[i])) {
      const bonus = candPrimary === anchorTags[i] ? 1.25 : 1.0;
      return { tier: 2, innerWeight: bonus, secIdx: i };
    }
  }

  const anchorParent = getRegionParent(anchorPrimary);
  if (anchorParent) {
    if (getRegionParent(candPrimary) === anchorParent) return { tier: 3, innerWeight: 1.2, secIdx: -1 };
    if (candTags.some((t) => getRegionParent(t) === anchorParent)) return { tier: 3, innerWeight: 0.85, secIdx: -1 };
  }

  return { tier: 4, innerWeight: 1.0, secIdx: -1 };
}

function sampleWeightedItems(items, count) {
  const left = items.slice();
  const out = [];
  while (out.length < count && left.length > 0) {
    let total = 0;
    for (let i = 0; i < left.length; i++) total += Math.max(0.01, left[i].w);
    let r = Math.random() * total;
    let pickIdx = left.length - 1;
    for (let i = 0; i < left.length; i++) {
      r -= Math.max(0.01, left[i].w);
      if (r <= 0) { pickIdx = i; break; }
    }
    out.push(left.splice(pickIdx, 1)[0].k);
  }
  return out;
}

/**
 * 按有序标签分桶定额抽取互动角色：
 * - 多标签帖主：第一标签桶占 ~60%（如 7 席占 4 席），次标签桶占 ~40%（如 3 席，且第2/第3标签按组人数归一化 + 顺位 1 : 0.55 递减，不受地区总人数绑架）；
 * - 单标签帖主：第一标签桶为主，若存在同大区角色留 ~15%~20%（约 1 席）；
 * - 任一桶人数不足时，按 1→2→3→4 顺延自动补齐至 needCount。
 */
export function sampleByRegionBuckets(candidates, needCount, anchorTags, baseWeightFn, plotWeight = null) {
  if (!Array.isArray(candidates) || candidates.length === 0 || needCount <= 0) return [];
  if (candidates.length <= needCount) return candidates.slice();

  const b1 = [];
  const b2Raw = [];
  const b3 = [];
  const b4 = [];
  const secGroupCounts = {};

  for (const k of candidates) {
    const base = Math.max(1, Number(baseWeightFn(k)) || 1);
    const cls = classifyRegionBucket(anchorTags, getCharRegions(k, plotWeight));
    if (cls.tier === 1) b1.push({ k, w: base * cls.innerWeight });
    else if (cls.tier === 2) {
      secGroupCounts[cls.secIdx] = (secGroupCounts[cls.secIdx] || 0) + 1;
      b2Raw.push({ k, base, innerWeight: cls.innerWeight, secIdx: cls.secIdx });
    } else if (cls.tier === 3) b3.push({ k, w: base * cls.innerWeight });
    else b4.push({ k, w: base });
  }

  const secRankWeight = (idx) => (idx <= 1 ? 1.0 : idx === 2 ? 0.55 : 0.35);
  const b2 = b2Raw.map((x) => {
    const grpN = Math.max(1, secGroupCounts[x.secIdx] || 1);
    return { k: x.k, w: (x.base * x.innerWeight * secRankWeight(x.secIdx)) / grpN };
  });

  const chosen = [];
  const chosenSet = new Set();
  const takeFrom = (bucket, quota) => {
    const avail = bucket.filter((x) => !chosenSet.has(x.k));
    if (avail.length === 0 || quota <= 0) return;
    sampleWeightedItems(avail, Math.min(quota, needCount - chosen.length)).forEach((k) => {
      if (!chosenSet.has(k) && chosen.length < needCount) {
        chosenSet.add(k);
        chosen.push(k);
      }
    });
  };

  if (b2.length > 0) {
    const q1 = Math.max(1, Math.round(needCount * 0.6));
    const q2 = Math.max(1, needCount - q1);
    takeFrom(b1, q1);
    takeFrom(b2, q2);
  } else if (b3.length > 0) {
    const q3 = needCount >= 4 ? Math.min(b3.length, Math.max(1, Math.round(needCount * 0.18))) : 0;
    takeFrom(b1, needCount - q3);
    takeFrom(b3, q3);
  } else {
    takeFrom(b1, needCount);
  }

  // 任一桶人数不足时，严格按 1 -> 2 -> 3 -> 4 顺延凑齐人数
  if (chosen.length < needCount) takeFrom(b1, needCount - chosen.length);
  if (chosen.length < needCount) takeFrom(b2, needCount - chosen.length);
  if (chosen.length < needCount) takeFrom(b3, needCount - chosen.length);
  if (chosen.length < needCount) takeFrom(b4, needCount - chosen.length);

  return chosen;
}

/**
 * 计算候选角色与锚点角色的亲和倍率（用于指定地区发帖缺口补齐等单值权重场景）
 */
export function computeRegionAffinity(anchorTags, candTags) {
  const cls = classifyRegionBucket(anchorTags, candTags);
  if (cls.tier === 1) return cls.innerWeight > 1.2 ? 8.0 : 5.0;
  if (cls.tier === 2) return cls.secIdx <= 1 ? 3.2 : 2.0;
  if (cls.tier === 3) return 1.8;
  return 0.25;
}

export function computeMaxRegionAffinity(anchorKeys, candKey, plotWeight = null) {
  if (!Array.isArray(anchorKeys) || anchorKeys.length === 0) return 1;
  const candTags = getCharRegions(candKey, plotWeight);
  let best = 0.25;
  for (const ak of anchorKeys) {
    const score = computeRegionAffinity(getCharRegions(ak, plotWeight), candTags);
    if (score > best) best = score;
  }
  return best;
}

/**
 * 根据地点文字粗略推断所在地区（用于玩家发动态附带地点时的温和亲和加成）
 */
export function inferRegionFromPlace(placeStr) {
  const s = String(placeStr || '');
  if (!s) return '';
  if (/华胥/.test(s)) return '华胥研究院';
  if (/明庭/.test(s)) return '明庭';
  if (/梦州/.test(s)) return '梦州';
  if (/越州/.test(s)) return '越州';
  if (/今州|乘霄|虹镇|边庭|落泉|天工|巡宁|夜归/.test(s)) return '今州';
  if (/玄方|方擎|落渊|玄幽|玄元|雾隐|井栈|悬天|衔翎|神宫/.test(s)) return '玄方地界';
  if (/黑海岸|泰缇斯/.test(s)) return '黑海岸';
  if (/拉古那|阿维纽林|莫塔里|翡萨烈|隐海|埃弗拉德|玛格烈特|愚人/.test(s)) return '拉古那';
  if (/七丘|狩原|桑古伊斯|三王峰|总督|四方殿|角斗/.test(s)) return '七丘';
  if (/拉海洛|星炬|深空|罗伊|冰原|黯原|天槎|隧者|坠剑湖/.test(s)) return '拉海洛';
  if (/新联邦|联邦城/.test(s)) return '新联邦';
  return '';
}
