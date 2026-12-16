/**
 * @file portraits.js
 * @description 状态栏内置角色立绘映射、多立绘配置、好感度态度映射与共鸣属性常量
 */
import { resolveCanonicalActorKey } from '../../../shared/contracts/actor-identity.js';
export const PORTRAIT_MAP = {
  '漂泊者': 'https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/StandingIllus/piaobozhe.webp',
  '秧秧': 'https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/StandingIllus/yangyang.webp',
  '炽霞': 'https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/StandingIllus/chixia.webp',
  '白芷': 'https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/StandingIllus/baizhi.webp',
  '散华': 'https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/StandingIllus/sanhua.webp',
  '今汐': 'https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/StandingIllus/jinxi.webp',
  '鉴心': 'https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/StandingIllus/jianxin.webp',
  '椿': 'https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/StandingIllus/chun.webp',
  '弗洛洛': 'https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/StandingIllus/fuluoluo.webp',
  '安可': 'https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/StandingIllus/anke.webp',
  '吟霖': 'https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/StandingIllus/yinlin.webp',
  '桃祈': 'https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/StandingIllus/taoqi.webp',
  '长离': 'https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/StandingIllus/changli.webp',
  '折枝': 'https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/StandingIllus/zhezhi.webp',
  '守岸人': 'https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/StandingIllus/shouanren.webp',
  '灯灯': 'https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/StandingIllus/dengdeng.webp',
  '珂莱塔': 'https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/StandingIllus/kelaita.webp',
  '赞妮': 'https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/StandingIllus/zanni.webp',
  '菲比': 'https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/StandingIllus/feibi.webp',
  '洛可可': 'https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/StandingIllus/luokeke.webp',
  '卡提希娅': 'https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/StandingIllus/katixiya.webp',
  '夏空': 'https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/StandingIllus/xiakong.webp',
  '坎特蕾拉': 'https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/StandingIllus/kanteleila.webp',
  '露帕': 'https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/StandingIllus/lupa.webp',
  '尤诺': 'https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/StandingIllus/younuo.webp',
  '嘉贝莉娜': 'https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/StandingIllus/jiabeilina.webp',
  '千咲': 'https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/StandingIllus/qianxiao.webp',
  '莫宁': 'https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/StandingIllus/moning.webp',
  '琳奈': 'https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/StandingIllus/linnai.webp',
  '爱弥斯': 'https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/StandingIllus/aimisi.webp',
  '西格莉卡': 'https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/StandingIllus/xigelika.webp',
  '绯雪': 'https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/StandingIllus/feixue.webp',
  '达妮娅': 'https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/StandingIllus/daniya.webp',
  '露西': 'https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/StandingIllus/luxi.webp',
  '丽贝卡': 'https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/StandingIllus/libeika.webp',
  '蕾贝卡': 'https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/StandingIllus/libeika.webp',
  '洛瑟菈': 'https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/StandingIllus/luosela.webp',
  '丹瑾': 'https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/StandingIllus/danjin.webp',
  '维里奈': 'https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/StandingIllus/weilinai.webp',
  '釉瑚': 'https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/StandingIllus/youhu.webp',
  '奥古斯塔': 'https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/StandingIllus/aogusita.webp',
  '卜灵': 'https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/StandingIllus/buling.webp',
  '穗穗': 'https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/StandingIllus/suisui.webp',
  '清宵': 'https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/StandingIllus/qingxiao.webp',
  '锁暝': 'https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/StandingIllus/suoming.webp',
  '莉莉': 'https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/StandingIllus/lili.webp',
  '心': 'https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/StandingIllus/xin.webp',
};

/** 拥有官方多立绘的角色：{角色名: 备选URL} */
export const OFFICIAL_ALT_PORTRAITS = {
  '秧秧': 'https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/StandingIllus/yangyang_new.webp',
};

/** 个人档案编辑弹窗：六大共鸣属性 */
export const PF_ATTR_OPTIONS = ['热熔', '气动', '导电', '冷凝', '衍射', '湮灭'];

/** 状态栏统一主题类名列表（唯一真源） */
export const THEME_LIST = [
  'theme-blue',
  'theme-purple',
  'theme-pink',
  'theme-slate',
  'theme-green',
  'theme-yellow',
];

/**
 * 判定角色是否归属「牵绊」分组（唯一真源）
 * @param {Record<string, any> | null | undefined} c
 * @returns {boolean}
 */
export function isBondChar(c) {
  if (!c || typeof c !== 'object') return false;
  if (c.归属 === '牵绊') return true;
  if (c.归属 === '同伴') return false;
  return Boolean(c.私密资料 || c.性爱状态);
}

/**
 * 规范化查找内置立绘键名（基于共享 actor-identity 契约，避免无边界子串误判）
 * @param {string} name
 * @returns {string}
 */
export function findBuiltinPortraitKey(name) {
  return resolveCanonicalActorKey(name, PORTRAIT_MAP);
}

/**
 * 规范化查找 OFFICIAL_ALT_PORTRAITS
 * @param {string} name
 * @returns {string | null}
 */
export function findAltPortrait(name) {
  const key = resolveCanonicalActorKey(name, OFFICIAL_ALT_PORTRAITS);
  return key ? OFFICIAL_ALT_PORTRAITS[key] : null;
}

/**
 * 好感度 → 态度简写标签映射（与逻辑核心中 getAttitudeByFavorability 严格对齐）
 * @param {number | string} favorability
 * @param {boolean} [isBond]
 * @returns {{ text: string, cls: string }}
 */
export function getAttitudeTag(favorability, isBond = true) {
  const fav = Number(favorability) || 0;
  if (fav < 10) return { text: '排斥', cls: 'att-hostile' };
  if (fav < 20) return { text: '生疏', cls: 'att-distant' };
  if (fav < 30) return { text: '中立', cls: 'att-neutral' };
  if (fav < 40) return { text: '眼熟', cls: 'att-acquainted' };
  if (fav < 50) return { text: '熟络', cls: 'att-familiar' };
  if (fav < 60) return { text: '好感', cls: 'att-fond' };
  if (fav < 70) return { text: '在意', cls: 'att-mindful' };
  if (!isBond) {
    if (fav < 80) return { text: '知交', cls: 'att-crush' };
    if (fav < 90) return { text: '挚友', cls: 'att-close' };
    if (fav < 100) return { text: '生死之交', cls: 'att-attached' };
    return { text: '至交', cls: 'att-devoted' };
  }
  if (fav < 80) return { text: '心动', cls: 'att-crush' };
  if (fav < 90) return { text: '倾心', cls: 'att-close' };
  if (fav < 100) return { text: '爱慕', cls: 'att-attached' };
  return { text: '挚爱', cls: 'att-devoted' };
}
