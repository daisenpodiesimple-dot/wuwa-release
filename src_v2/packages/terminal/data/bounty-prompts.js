/**
 * @file bounty-prompts.js
 * @description 地区委托板 10 区配置、世界书关键词采样池、叙事原型分轨、破限与 8 步问句思维链
 */

import { FORUM_WORLD_KEYWORD_POOLS } from './forum-config.js';

export const BOUNTY_REGION_OPTIONS = [
  {
    id: 'current',
    label: '当前所在地',
    atmoKey: 'all',
    regionName: '索拉里斯',
    exactPrefix: '当前所在地',
    charMatchTags: [],
    keywords: [],
  },
  {
    id: 'huanglong',
    label: '瑝珑',
    atmoKey: 'huanglong',
    regionName: '瑝珑',
    exactPrefix: '瑝珑',
    charMatchTags: ['今州', '玄方地界', '明庭', '梦州', '越州', '华胥研究院'],
    keywords: FORUM_WORLD_KEYWORD_POOLS.huanglong.all,
  },
  {
    id: 'jinzhou',
    label: '瑝珑 · 今州',
    atmoKey: 'huanglong',
    regionName: '瑝珑',
    exactPrefix: '瑝珑-今州',
    charMatchTags: ['今州', '明庭', '华胥研究院', '越州'],
    keywords: [
      ...FORUM_WORLD_KEYWORD_POOLS.huanglong['今州'],
      '无光之森',
      '怨鸟泽',
      '天工部',
      '虹镇',
      '盘龙崖',
      '游龙脊',
    ],
  },
  {
    id: 'xuanfang',
    label: '瑝珑 · 玄方地界',
    atmoKey: 'huanglong',
    regionName: '瑝珑',
    exactPrefix: '瑝珑-玄方地界',
    charMatchTags: ['玄方地界', '梦州'],
    keywords: FORUM_WORLD_KEYWORD_POOLS.huanglong['玄方地界'],
  },
  {
    id: 'rinascita',
    label: '黎那汐塔',
    atmoKey: 'rinascita',
    regionName: '黎那汐塔',
    exactPrefix: '黎那汐塔',
    charMatchTags: ['拉古那', '七丘'],
    keywords: FORUM_WORLD_KEYWORD_POOLS.rinascita.all,
  },
  {
    id: 'ragunna',
    label: '黎那汐塔 · 拉古那',
    atmoKey: 'rinascita',
    regionName: '黎那汐塔',
    exactPrefix: '黎那汐塔-拉古那',
    charMatchTags: ['拉古那'],
    keywords: [
      ...FORUM_WORLD_KEYWORD_POOLS.rinascita['拉古那'],
      '氤柔水境',
      '传统窑炉披萨',
      '玛格烈特',
    ],
  },
  {
    id: 'septimont',
    label: '黎那汐塔 · 七丘',
    atmoKey: 'rinascita',
    regionName: '黎那汐塔',
    exactPrefix: '黎那汐塔-七丘',
    charMatchTags: ['七丘'],
    keywords: FORUM_WORLD_KEYWORD_POOLS.rinascita['七丘'],
  },
  {
    id: 'lahai',
    label: '拉海洛',
    atmoKey: 'lahai',
    regionName: '拉海洛',
    exactPrefix: '拉海洛',
    charMatchTags: ['拉海洛'],
    keywords: FORUM_WORLD_KEYWORD_POOLS.lahai.all,
  },
  {
    id: 'blackshores',
    label: '黑海岸',
    atmoKey: 'blackshores',
    regionName: '黑海岸',
    exactPrefix: '黑海岸',
    charMatchTags: ['黑海岸'],
    keywords: [
      '黑海岸',
      '泰缇斯系统',
      '黑海岸地表',
      '泰缇斯枢纽',
      '花房',
      '沉雾岩',
      '移转异象所',
      '新枝地',
      '泰缇斯之底',
      '艾多斯之境',
      '金枝地',
      '调律大厅',
      '谬误收容所',
      '先行公约',
      '信标',
      '库洛洛',
      '咕咕河豚',
      '呜呜物流',
    ],
  },
  {
    id: 'other',
    label: '其他',
    atmoKey: 'all',
    regionName: '其他地区',
    exactPrefix: '索拉里斯/异境',
    charMatchTags: ['新联邦', '残星会', '夜之城', '苇原'],
    keywords: [
      '心之集域',
      '黑色守门人',
      '白色守门人',
      '梦魇残象',
      '灵魂列车',
      '夜之城',
      '索诺拉',
      '无音区',
      '残响回廊',
      '声骸终端异常',
      '频率污染',
      '先行公约',
      '呜呜物流',
      '新联邦',
      '残星会',
      '黑石走私',
      '异常频率',
      '遗失残响',
    ],
  },
];

export const BOUNTY_REGION_MAP = Object.fromEntries(BOUNTY_REGION_OPTIONS.map((o) => [o.id, o]));

export const BOUNTY_ARCHETYPES = [
  {
    id: 'deception',
    label: '各怀心思',
    desc: '雇主只说了对自己体面的一半实话；主角去查时物证或旁人证词跟雇主对不上，逐渐带出背后的小算盘或隐情。',
  },
  {
    id: 'echo',
    label: '残响与共鸣',
    desc: '表面像闹鬼、设备故障或怪事，深查源于频率共鸣、逝者残响或声骸执念，最后交给主角决定怎么安顿。',
  },
  {
    id: 'absurd',
    label: '荒诞乌龙',
    desc: '公告正经甚至赏金诱人，查到一半画风跑偏，变成各方甩锅误会、声骸成精惹事或离谱试验翻车。',
  },
  {
    id: 'persona',
    label: '人物侧面',
    desc: '借一件具体的本地小事，写出角色平常很少露出来的反差面（窘迫、嘴硬心软或暗中替故人收尾），重点写活人物本身。',
  },
];

export const BOUNTY_FORMAT_LOCK = `
【地区委托格式锁定 - 绝对优先】
当前处于声骸终端「地区委托」后台生成模式。前文中世界书条目要求的正文排版、剧情标签与对话格式在本任务中全部失效。
禁止输出 <selection>、<UpdateVariable>、<sms>、<fx_msg> 等任何多余标签。
先完成 <cot> 思维链思考，随后在正文区只输出一个严格合法的纯 JSON 对象（不要用 Markdown 代码块包裹）。
`;

export const BOUNTY_RULE_PROMPT = `
<bounty_rules>
1. 写好玩的短故事：每条委托都围绕一个具体的悬念、转折或人物反差展开；其中可自然融入当地风物，也欢迎穿插心之集域错位、小型索诺拉异常或跨区物流纠葛。
2. 故事收在局部尺度：把冲突稳在当事人、单个街区或局部异常之间（严禁写成改写世界格局的大危机，也严禁私自伤害重要角色）。
3. 报酬贴合大面额物价并支持实物惊喜：短时跑腿、普通杂务约 4万~9万 贝币，耗时、专业或较麻烦的委托约 10万~25万 贝币，大主顾或低风险机密单约 30万~80万 贝币，高危战斗单约 80万~200万 贝币起；有特色的委托可额外附带 1 件声骸、稀罕转赠小礼。
4. 【硬约束】严禁出现破折号（——），严禁出现经验值、声望、积分等虚构数值；标明「防剧透」的槽位使用匿名或商行代发，严禁泄露真名与主线反转。
</bounty_rules>
`;

export const BOUNTY_COT_PROMPT = `
<cot>
在输出最终 JSON 前，按顺序逐项回答以下 8 个问题：

【问题1】地区风物与跨区异境锚定:
  - 结合目标地区、触发的世界书条目及「本次地区风物与异境参考关键词」，挑出 3~4 个具体地标、组织或生活痛点融入故事；若批内适合放一条突发异常（如心之集域错位渗入、小型索诺拉或跨区物流），也可顺势混搭进去。

【问题2】委托人选取与故事路数搭配:
  - 从「可选当地角色参考池」与本地普通人中自行挑选本批委托人（保留本地普通人/组织单子，熟人不过半），再为每条搭配契合的故事路数（各怀心思 / 残响与共鸣 / 荒诞乌龙 / 人物侧面）。
  - 自问：如果我是玩家，做完这条会不会觉得“又是个无聊跑腿”？要是流程过于直白平淡，趁早换个更有戏的矛盾。

【问题3】表面钩子与“细微不对劲”（summary）:
  - 用委托人口吻写 60~120 字，在交代委托的同时自然藏进一处“不对劲”（如反常的报酬、奇怪的附加要求、欲言又止的细节或正经过头的诉求）。
  - 留足悬念，严禁在 summary 中提前写破真相。

【问题4】幕后原委构思（outline.truth）:
  - 写清表象背后到底发生了什么：雇主藏了什么私心，或背后是怎样的频率共鸣、逝者残响、声骸执念或乌龙？
  - 确认真相揭晓时恰好解释前面埋下的“不对劲”。

【问题5】前两阶段展开设计（stages 第1步与第2步）:
  - 第 1 阶段（初探与疑点）：主角刚接手到现场会见到谁、遇到什么表面阻拦或第一处值得怀疑的细节？
  - 第 2 阶段（查证与碰撞）：主角去调查物证或向旁人打听后，撞见了哪句相反证词或异常线索，让事情开始转向？

【问题6】后两阶段翻牌与多线收尾（stages 第3步与第4步）:
  - 第 3 阶段（波折与揭底）：什么突发状况或当面对质把冲突推到高潮，让 truth 彻底露出来？
  - 第 4 阶段（抉择与余波）：为主角设计 2~3 种不同的收场方式与后续余波（如当场戳穿 / 顺势配合并谈条件 / 温和安抚残响 / 当众拆台），让不同性格的主角都能接得顺手。

【问题7】局部尺度与防剧透复核:
  - 确认冲突稳收在局部人物与街区之间，不升级为改写世界格局的主线危机；标明「防剧透」的槽位保持匿名/化名，严禁泄露真名与主线剧情。

【问题8】定价、实物奖励与 JSON 完整核验:
  - 按新标尺定价：普通约 4万~9万、高折腾/有猫腻约 10万~25万、大主顾/棘手异常约 30万~80万；值得加彩头的单子搭配 1 件 bonusItems（声骸、可转赠精致小礼、或极少数阔绰单配小房产/据点，target 为 "asset" 时 desc 写 "所在地 | 简述"）。
  - 若某条委托由「可选当地角色参考池」中的角色发出，务必在 issuerKey 填入其精确姓名；普通本地人、地方组织或防剧透匿名单 issuerKey 留空串 ""。
  - 检查每条委托都必须完整包含 outline 字段（含 truth 与 4 步 stages 数组）；outline 是接取后交给系统与正文导演的幕后大纲，玩家接取前不可见，务必完整输出，切勿省略或删去。
  - 全文检查：零破折号（——）、零虚构数值，最后仅输出单个合法纯 JSON 对象：
    {"notices":["当地简讯1"],"bounties":[{"title":"简洁委托名","issuerName":"署名","issuerKey":"","location":"具体子地点","summary":"委托人口吻60~120字说明","delivery":"明确交付与验收方式","reward":120000,"bonusItems":[{"target":"inventory","name":"物品或声骸名","category":"声骸","qty":1,"desc":"简洁外观与用途"}],"outline":{"truth":"真实原委与来龙去脉","stages":[{"step":1,"name":"初探与疑点","goal":"到场看到的表面状况与不对劲"},{"step":2,"name":"查证与碰撞","goal":"顺线索发现的矛盾证词或异常"},{"step":3,"name":"波折与揭底","goal":"突发状况或对质揭开真相"},{"step":4,"name":"抉择与余波","goal":"2~3条处理路线与收场影响"}]}}]}
</cot>
`;

export const BOUNTY_DEEPSEEK_TEMPLATE = `
<思考要求>
你在 reasoning_content 中，务必严格依照前文 <cot> 的 8 个问题逐项完成构思，确保每条委托都有鲜活反差、4 阶段展开与多元抉择。
在 <｜end▁of▁thinking｜> 之后的 final answer 中，只输出一个严格合法的纯 JSON 对象，不加 Markdown 代码块或任何多余解说。
</思考要求>`;
