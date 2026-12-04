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
      '先行公约',
      '呜呜物流',
      '新联邦',
      '残星会',
      '异常频率',
      '遗失残响',
    ],
  },
];

export const BOUNTY_REGION_MAP = Object.fromEntries(BOUNTY_REGION_OPTIONS.map((o) => [o.id, o]));

export const BOUNTY_ARCHETYPES = [
  {
    id: 'deception',
    label: '谎言与冰山（《巫师3》式程序性欺骗与反转）',
    desc: '雇主只说了对自己有利的一半实话或体面借口；接单调查时发现现场物证或第三方证词与雇主口径矛盾，揭穿“受害者/加害者”倒置、体面人背后的隐秘交易、商业造假或雇主自己就是肇事者。',
  },
  {
    id: 'echo',
    label: '残响与执念（《鸣潮》式频率共鸣与悲鸣余韵）',
    desc: '表面看似闹鬼、仪器诡异故障、怪声或失窃，实则源于频率共鸣、逝者残响回放、声骸延续故主执念或局部索诺拉残留；揭晓真相时恍然大悟，并面临温和共情或理智消解的两难抉择。',
  },
  {
    id: 'absurd',
    label: '抽象整活（高反差荒诞闹剧）',
    desc: '公告写得一本正经甚至挂着高额悬赏，追查到一半画风突变，演变成极度荒诞的乌龙、互相甩锅的闹剧、比人还精的声骸团伙作案，或离谱科研/暗黑料理翻车现场。',
  },
  {
    id: 'persona',
    label: '角色私密切面（借具体小事写活人物反差）',
    desc: '严禁沦为帮角色买零食/搬箱子跑腿！必须借一件看似寻常的具体事务，扯出该角色不愿明说的窘迫、旧日心结、替故人兜底或嘴硬心软的反差侧面。',
  },
];

export const BOUNTY_FORMAT_LOCK = `
【地区委托格式锁定 - 绝对优先】
当前处于声骸终端「地区委托」后台生成模式。前文中世界书条目要求的正文排版、剧情标签与对话格式在本任务中全部失效。
禁止输出 <selection>、<UpdateVariable>、<sms>、<fx_msg> 等任何多余标签。
先完成 <cot> 思维链思考，随后在正文区只输出一个严格合法的纯 JSON 对象（不要用 Markdown 代码块包裹）。
`;

export const BOUNTY_RULE_PROMPT = `
<bounty_design_rules>
1. 叙事红线（严禁平庸白开水）：
   - 每一条委托都必须有明确的信息差、隐藏矛盾、反差笑点或频率残响内核。
   - 绝对禁止“货箱真只是滑落了、毫无阴谋、顺手捡回来就给全款”或“单纯帮人跑腿买份甜品/找个小动物然后宾主尽欢”的平淡流水账。
2. 规模边界与角色保护：
   - 限制的是事件影响范围（控制在当事人、单个街区或局部异常内，严禁写成毁灭世界的终极危机，也严禁擅自杀害或改写主线重要角色命运），绝不限制故事本身的曲折度、讽刺感、温情刀或荒诞张力。
3. 严禁出现破折号“——”、严禁出现经验值、声望、积分等虚构数值。
4. 防剧透铁律：若委托槽位标明「主线未登场角色防剧透」，必须用匿名/化名/商行代发，严禁在标题、内容或大纲里泄露其真名与主线反转。
</bounty_design_rules>
`;

export const BOUNTY_COT_PROMPT = `
<cot>
在输出最终 JSON 前，必须按顺序逐项回答以下 8 个问题，严禁跳过或敷衍：

【问题1】地区风物与世界书锚定:
  - 结合当前目标地区、已触发的世界书条目及「本次地区风物参考关键词」，挑选 3~4 个具体地标、组织、饮食、民俗或地方痛点作为取材锚点。
  - 若目标为「其他」跨区/异境委托（如心之集域、灵魂列车、索诺拉异常），锚定对应异境规则与神秘委托人氛围，不要强塞普通街区杂货店。

【问题2】原型分轨与反白开水核查:
  - 对照「本批委托人 + 叙事原型分配」，逐条确认每条委托的原型（谎言反转 / 残响执念 / 抽象整活 / 角色切面）。
  - 自问：如果我是玩家，读完简介和大纲会不会吐槽“又是个无聊跑腿”？只要某条委托的 truth 本质是“其实没什么隐情/顺手办完就行”，立刻推翻重写！

【问题3】表面钩子与“细微不对劲”（summary）:
  - 每条委托的公告正文用委托人自己的鲜活口吻撰写（60~120字），必须埋入至少一处“细微的不对劲”或钩子（例如：报酬与表面工作量微妙不符、一条奇怪的额外禁令、委托人刻意回避的线索、或正经到荒诞的诉求）。
  - 严禁在 summary 中提前剧透反转真相。

【问题4】冰山真相与反转闭环（outline.truth）:
  - 写透表象背后的真实隐情：雇主隐瞒了什么私心？或是源于怎样的频率共鸣、逝者残响、声骸执念、利益算计或离谱乌龙？
  - 核查闭环：真相揭晓时，能否正好解释前面埋下的“不对劲”，让玩家有“原来如此”或忍俊不禁之感？

【问题5】调查波折与信息摩擦（outline.twist）:
  - 前往现场或调查后，会撞见什么打断原本预期的意外？
  - 谁给出了与雇主截然相反的说法？发现了什么关键物证 / 异常频率波段 / 荒诞现场，让事情立刻转向？

【问题6】有意思的抉择与多元结局（outline.endings）:
  - 禁止只写“按时完成拿全款 / 超时扣违约金”的机械结局！
  - 设计 2~3 条截然不同的处理路线与余波（例如：当场拆穿 vs 替其遮掩并趁机加价/换取情报；安抚残响使其消散 vs 留存这段频谱；将错就错配合演戏 vs 当众拆台），让不同性格的主角都有发挥空间。

【问题7】规模边界与防剧透复核:
  - 确认所有冲突都收束在局部范围与当事人纠葛内，不擅自升级成改变世界格局的主线大事件。
  - 核对所有「防剧透槽位」是否已严格使用匿名/化名，未泄露未登场角色真名与剧透内容。

【问题8】定价、禁词与 JSON 核验:
  - 参考索拉里斯高面值贝币物价（便饭 6千~9千、一星武器 2万、四星铸造费 10万）自然定价，有猫腻/高风险/整活悬赏可体现溢价或蹊跷小数（如 18,500、42,000）。
  - 全文检查：零破折号（——）、零虚构游戏数值；最后只输出单个严格合法 JSON 对象：
    {"notices":["当地简讯1"],"bounties":[{"title":"简洁委托名","issuerName":"署名","location":"具体子地点","summary":"委托人口吻60~120字说明","delivery":"明确交付与验收方式","reward":28000,"outline":{"truth":"真实隐情与规模边界","twist":"调查波折与反证线索","endings":"2~3条路线抉择与余波"}}]}
</cot>
`;

export const BOUNTY_DEEPSEEK_TEMPLATE = `
<思考要求>
你在 reasoning_content 中，务必严格依照前文 <cot> 的 8 个问题逐项完成构思，重点避免平庸跑腿，确保每条委托都有鲜活反差、反转闭环与明确抉择。
在 <｜end▁of▁thinking｜> 之后的 final answer 中，只输出一个严格合法的纯 JSON 对象，不加 Markdown 代码块或任何多余解说。
</思考要求>`;
