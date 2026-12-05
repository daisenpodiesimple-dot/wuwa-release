import { CHAR_REGION_MAP } from '../../shared/contracts/character-regions.js';

// Stable public affiliations in the card's character entries; current-floor fields take priority.
const affiliation = {
  秧秧:'今州 · 夜归', 忌炎:'今州 · 夜归', 炽霞:'今州 · 巡宁所', 白芷:'今州 · 华胥研究院', 相里要:'今州 · 华胥研究院', 莫特斐:'今州 · 华胥研究院', 散华:'今州 · 令尹府', 桃祈:'今州 · 天工部', 鉴心:'今州 · 风仪拳馆', 灯灯:'瑝珑 · 呜呜物流',
  科波拉:'黎那汐塔 · 莫塔里家族', 珂莱塔:'黎那汐塔 · 莫塔里家族', 赞妮:'黎那汐塔 · 莫塔里家族', 坎特蕾拉:'黎那汐塔 · 翡萨烈家族', 菲比:'黎那汐塔 · 隐海修会', 芬莱克:'黎那汐塔 · 隐海修会', 洛可可:'黎那汐塔 · 愚人剧团', 布兰特:'黎那汐塔 · 愚人剧团', 蒂娜:'愚人剧团', 佩洛:'愚人剧团', 莉莉贝:'七丘', 涅索:'七丘', 礼荣:'今州', 偃师:'今州',
  伤痕:'残星会', 克里斯托弗:'残星会', 清宵:'梦州 · 玄方城军策府', 穗穗:'梦州 · 昭明商会', 锁暝:'梦州 · 谛天鉴', 梅塔:'心之集域', 卡瓦莎:'旧联邦城 · 第五战区', 阿布:'漂泊者同行', 莫宁:'星炬学院 · 深空联合', 琳奈:'星炬学院', 千咲:'星炬学院 · 工学学部', 爱弥斯:'星炬学院 · 拉贝尔学部', 西格莉卡:'罗伊族 · 星炬学院',
};
const families = [
  ['coast',/黑海岸/], ['fract',/残星会/], ['dream',/心之集域/],
  ['meng',/梦[州洲]|玄方|谛天鉴|昭明商会/],
  ['rina',/黎那汐塔|拉古那|七丘|莫塔里|翡萨烈|隐海修会|愚人剧团/],
  ['lahai',/拉海洛|星炬学院|深空联合|罗伊/], ['federation',/新联邦|旧联邦城|夜之城/],
  ['jin',/瑝珑|今州|明庭|越州|夜归|华胥研究院|天工部|巡宁所|令尹府/],
];
export function dossierRegion(name,actor) {
  const key=name==='蕾贝卡'?'丽贝卡':name;
  const base=Object.hasOwn(CHAR_REGION_MAP,key)?CHAR_REGION_MAP[key][0]:'';
  const fallback=Object.hasOwn(affiliation,key)?affiliation[key]:'';
  for(const value of [actor?.所属地区,actor?.所属区域,base,actor?.势力归属,actor?.所属组织,actor?.所属势力,actor?.阵营,fallback]){
    if(typeof value!=='string')continue;
    const match=families.find(([,pattern])=>pattern.test(value));
    if(match)return match[0];
  }
  return 'neutral';
}
