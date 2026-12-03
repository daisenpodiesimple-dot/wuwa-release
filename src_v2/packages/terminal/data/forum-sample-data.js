/**
 * @file forum-sample-data.js
 * @description 匿名论坛频道元信息（复用 GitHub FactionLogos 远程图标）与纯前端展示填充帖子数据
 */

const FACTION_LOGO_BASE =
  'https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/FactionLogos/';

export const FORUM_CHANNELS = [
  { id: 'huanglong', name: '今涯论坛', region: '瑝珑', desc: '上今涯，知天下', ip: '今州', orbClass: 'is-huanglong', logoUrl: `${FACTION_LOGO_BASE}01_huanglong.png` },
  { id: 'rinascita', name: '假面沙龙', region: '黎那汐塔', desc: '戴上面具，畅所欲言', ip: '拉古那', orbClass: 'is-rinascita', logoUrl: `${FACTION_LOGO_BASE}04_rinascita.png` },
  { id: 'lahai', name: '星炬论坛', region: '拉海洛', desc: '星炬校园日常与情报', ip: '拉海洛', orbClass: 'is-lahai', logoUrl: `${FACTION_LOGO_BASE}06_startorch.png` },
  { id: 'blackshores', name: '黑海岸内网', region: '黑海岸', desc: '黑海岸成员内部交流', ip: '黑海岸', orbClass: 'is-blackshores', logoUrl: `${FACTION_LOGO_BASE}03_black_shores.png` },
];

export const FORUM_CHANNEL_MAP = Object.fromEntries(FORUM_CHANNELS.map((item) => [item.id, item]));

export const FORUM_IP_PRESETS = ['瑝珑', '今州', '玄方地界', '黎那汐塔', '拉古那', '七丘', '拉海洛', '黑海岸', '未知'];

export const FORUM_RANDOM_NICKS = [
  '匿名共鸣者',
  '今州散步中',
  '拉古那晚风',
  '星炬赶早八',
  '黑海岸值班员',
  '乘霄山云游客',
  '七丘观赛席',
  '声骸研究员',
  '路过的巡尉',
  '贡多拉乘客',
  '冰原信号塔',
  '玄方听雨客',
];

export const FORUM_REFRESH_GROUPS = [
  {
    forumId: 'huanglong',
    groupLabel: '今涯论坛',
    options: [
      { id: 'huanglong:all', forum: 'huanglong', ip: '', label: '今涯论坛', isParent: true },
      { id: 'huanglong:今州', forum: 'huanglong', ip: '今州', label: '今州' },
      { id: 'huanglong:玄方地界', forum: 'huanglong', ip: '玄方地界', label: '玄方地界' },
    ],
  },
  {
    forumId: 'rinascita',
    groupLabel: '假面沙龙',
    options: [
      { id: 'rinascita:all', forum: 'rinascita', ip: '', label: '假面沙龙', isParent: true },
      { id: 'rinascita:拉古那', forum: 'rinascita', ip: '拉古那', label: '拉古那' },
      { id: 'rinascita:七丘', forum: 'rinascita', ip: '七丘', label: '七丘' },
    ],
  },
  {
    forumId: '',
    groupLabel: '其他论坛',
    options: [
      { id: 'blackshores:黑海岸', forum: 'blackshores', ip: '黑海岸', label: '黑海岸内网', subLabel: '黑海岸', showLogo: true },
      { id: 'lahai:拉海洛', forum: 'lahai', ip: '拉海洛', label: '星炬论坛', subLabel: '拉海洛', showLogo: true },
    ],
  },
];

export const FORUM_SAMPLE_POSTS = [
  {
    id: 'frm_p1', forum: 'huanglong', title: '求助！今州城里有没有接急单的画师？',
    author: '记得按时吃饭', ip: '今州', time: '8分钟前', likes: 38, liked: false,
    text: '家里长辈过寿想定制一幅山水立轴，跑了两家画廊工期都排到下个月了，有没有靠谱画师推荐 [表情: 咕咕河豚-求求你了]',
    replies: [
      {
        id: 'frm_r1', floor: 2, author: '没猫饼', ip: '今州', time: '6分钟前', likes: 66, liked: false,
        text: '需要画哪种风格呀？山水画的话强推折枝哦，笔触细腻而且特别准时。',
        subs: [
          { id: 'frm_s1', author: '记得按时吃饭', replyTo: '没猫饼', ip: '今州', time: '5分钟前', likes: 23, liked: false, text: '对！就是要山水画！感谢你，怎么联系这位画师啊？' },
          { id: 'frm_s2', author: '孤独de花', replyTo: '记得按时吃饭', ip: '今州', time: '5分钟前', likes: 19, liked: false, text: '+1，折枝老师画得真的很稳，上次约的扇面当场惊艳 [表情: 咕咕河豚-给你心心]' },
          { id: 'frm_s2b', author: '记得按时吃饭', replyTo: '孤独de花', ip: '今州', time: '4分钟前', likes: 7, liked: false, text: '那我放心了，这就去问排期。' },
          { id: 'frm_s3', author: 'aBCd6785', replyTo: '没猫饼', ip: '今州', time: '3分钟前', likes: 3, liked: false, text: '同求联系方式。' },
        ],
      },
      {
        id: 'frm_r2', floor: 3, author: '今州摸鱼巡尉', ip: '今州', time: '2分钟前', likes: 14, liked: false,
        text: '折枝老师档期也很紧吧，建议去中枢信标附近那条巷子问问看。', subs: [],
      },
    ],
  },
  {
    id: 'frm_p2', forum: 'rinascita', title: '昨晚银行街那家餐馆怎么排到运河桥上了？',
    author: '不愿加班的柜员', ip: '拉古那', time: '14分钟前', likes: 92, liked: false,
    text: '下班路过玛格烈特餐馆，贡多拉都在码头堵成一排了，是又出了新披萨还是狂欢节排练结束了？',
    place: '拉古那 · 银行街',
    scene: '运河水面浮着暖黄色的街灯倒影，玛格烈特餐馆门口排起长队，声骸烤炉焙焙正冒着刚出炉的披萨香气。',
    replies: [
      {
        id: 'frm_r3', floor: 2, author: '甜品雷达', ip: '拉古那', time: '11分钟前', likes: 41, liked: false,
        text: '刚排出来，今天限定的青枝果披萨加双份芝士，真的香迷糊了 [表情: 咕咕河豚-庆祝]',
        subs: [
          { id: 'frm_s4', author: '七丘代购小哥', replyTo: '甜品雷达', ip: '七丘', time: '9分钟前', likes: 12, liked: false, text: '看得我也想坐明天头班船过去吃了。' },
          { id: 'frm_s5', author: '甜品雷达', replyTo: '七丘代购小哥', ip: '拉古那', time: '7分钟前', likes: 8, liked: false, text: '建议避开晚饭点，或者直接外带去自由广场边看演出边吃。' },
        ],
      },
    ],
  },
  {
    id: 'frm_p3', forum: 'lahai', title: '半夜三点教学楼东侧谁在试车，声浪震得宿舍窗户都在响',
    author: '早八已死', ip: '星炬学院', time: '29分钟前', likes: 154, liked: false,
    text: '刚躺下准备补觉，楼下嗡一声飞过去一道蓝白残影，宿管阿姨追出去两条街都没撵上 [表情: 咕咕河豚-流汗了]',
    replies: [
      {
        id: 'frm_r4', floor: 2, author: '机械系老油条', ip: '星炬学院', time: '22分钟前', likes: 87, liked: false,
        text: '听这动静大概率又是某位把喷漆罐挂车把上的学姐在试改装引擎。',
        subs: [
          { id: 'frm_s6', author: '早八已死', replyTo: '机械系老油条', ip: '星炬学院', time: '19分钟前', likes: 31, liked: false, text: '求放过明天还有流体力学小测的人吧。' },
          { id: 'frm_s7', author: '值班纠察', replyTo: '机械系老油条', ip: '星炬学院', time: '15分钟前', likes: 24, liked: false, text: '别猜了，监控拍到涂装了，明天上午通报批评贴公告栏 [表情: 咕咕河豚-wink]' },
        ],
      },
    ],
  },
  {
    id: 'frm_p4', forum: 'blackshores', title: '【内部提示】三号便捷门今早又有同事把咖啡带进去洒了一地',
    author: '考勤组库班班', ip: '黑海岸', time: '42分钟前', likes: 73, liked: false,
    text: '清洁小库已经在擦第三遍了！不要边走传送门边端无盖浓缩咖啡，真的会因为空间微颤泼到自己衣服上。',
    replies: [
      {
        id: 'frm_r5', floor: 2, author: '地上仙', ip: '今州', time: '35分钟前', likes: 52, liked: false,
        text: '刚出外勤回来就看到这帖，还好我喝的是保温杯里的枸杞茶。',
        subs: [
          { id: 'frm_s8', author: '天下咩', replyTo: '地上仙', ip: '黑海岸', time: '31分钟前', likes: 44, liked: false, text: '那杯撒掉的不会是库默尼边翘班边顺走的吧！' },
          { id: 'frm_s9', author: '诚信商人库默尼', replyTo: '天下咩', ip: '黑海岸', time: '27分钟前', likes: 29, liked: false, text: '库库库，没有证据可不能乱讲，我只是顺路巡检资产 [表情: 咕咕河豚-冒泡]' },
        ],
      },
    ],
  },
  {
    id: 'frm_p5', forum: 'rinascita', title: '七丘大竞技场这周末淘汰赛，大家更看好哪组搭档？',
    author: '卡庇托看台常客', ip: '七丘', time: '55分钟前', likes: 118, liked: false,
    text: '烈日酒馆里已经吵翻天了，上半区火药味特别浓，沙丁布卡摊老板说今年门票比往年难抢两倍。',
    place: '七丘 · 奥利多斯竞技场',
    scene: '傍晚的石砌看台被斜阳染成暗金色，场边几只小声骸啪嗒正举着彩旗围成一圈蹦跳预热。',
    replies: [
      {
        id: 'frm_r6', floor: 2, author: '自由广场卖花人', ip: '拉古那', time: '49分钟前', likes: 27, liked: false,
        text: '外地人问一句，七丘看赛现场真的会有小声骸啪嗒给选手喊加油吗？好想看。',
        subs: [
          { id: 'frm_s10', author: '卡庇托看台常客', replyTo: '自由广场卖花人', ip: '七丘', time: '41分钟前', likes: 35, liked: false, text: '必须有，而且越到决胜局跳得越欢，前排座位记得护住烤肉串。' },
        ],
      },
    ],
  },
  {
    id: 'frm_p6', forum: 'huanglong', title: '攀花饭馆今天新上的辣肉拌面分量也太扎实了',
    author: '今州干饭王', ip: '今州', time: '1小时前', likes: 84, liked: false,
    text: '刚练完招饿得前胸贴后背，老板娘多给舀了一大勺肉臊，配一碗冰酸梅汤直接原地复活。',
    place: '今州城 · 攀花饭馆',
    scene: '青瓷海碗里堆满油亮红润的辣肉臊和脆生豆芽，热气裹着花椒与醋香直往鼻尖钻。',
    replies: [
      {
        id: 'frm_r7', floor: 2, author: '夜班哨兵', ip: '今州', time: '52分钟前', likes: 29, liked: false,
        text: '别说了，我正在北落野哨塔站岗刷到这条直接破防 [表情: 咕咕河豚-流汗了]',
        subs: [
          { id: 'frm_s11', author: '今州干饭王', replyTo: '夜班哨兵', ip: '今州', time: '46分钟前', likes: 11, liked: false, text: '辛苦辛苦，下班早点来，晚七点半以后肉臊就容易卖光。' },
        ],
      },
    ],
  },
  {
    id: 'frm_p7', forum: 'rinascita', title: '自由广场今晚有愚人剧团加演，前排台阶还有空位',
    author: '戴帽子的观众', ip: '拉古那', time: '1小时前', likes: 136, liked: false,
    text: '刚路过广场就听见号角和鼓点响起来了，花船道具直接架在水池边，台词把修会老古董阴阳了一遍，全场笑疯了。',
    place: '拉古那 · 自由广场',
    scene: '广场上空飘着彩色丝带与焰火余光，戴着假面的观众沿石阶围坐，水池中央的剧团幕布正缓缓拉开。',
    replies: [
      {
        id: 'frm_r8', floor: 2, author: '路过买吉拉朵', ip: '拉古那', time: '58分钟前', likes: 43, liked: false,
        text: '刚买完冰淇淋赶过去，还能挤到中间看清舞台吗？',
        subs: [
          { id: 'frm_s12', author: '戴帽子的观众', replyTo: '路过买吉拉朵', ip: '拉古那', time: '54分钟前', likes: 18, liked: false, text: '靠阿里托圣井那一侧台阶视野最好，人也少点。' },
        ],
      },
    ],
  },
  {
    id: 'frm_p8', forum: 'lahai', title: '图书馆四楼空调是不是坏了，冷得像在雪原做外业',
    author: '赶论文的咸鱼', ip: '星炬学院', time: '2小时前', likes: 61, liked: false,
    text: '穿了厚外套还手抖，旁边哥们已经披着毛毯敲公式了，后勤处报修单排到明天下午。',
    place: '星炬学院 · 图书馆四层',
    scene: '落地玻璃窗外浮着淡蓝的极光云层，靠窗长桌上摆着两杯早已放凉的速溶咖啡与一叠手写推导草稿。',
    replies: [
      { id: 'frm_r9', floor: 2, author: '能源系助教', ip: '星炬学院', time: '1小时前', likes: 34, liked: false, text: '三楼西区温控刚修好，挪下来一层就行，四楼温感阀明天才换件。', subs: [] },
    ],
  },
  {
    id: 'frm_p9', forum: 'huanglong', title: '乘霄山最近雪化了没？周末打算带家里人去虹镇转一圈',
    author: '石桥听雨', ip: '今州', time: '2小时前', likes: 47, liked: false,
    text: '看船运公告说这周海风不大，就是不知道山上台阶还滑不滑，老人走路方不方便。',
    replies: [
      {
        id: 'frm_r10', floor: 2, author: '虹镇温泉常客', ip: '乘霄山', time: '2小时前', likes: 39, liked: false,
        text: '镇子主路都清得很干净了，石阶背阴处早上有点薄霜，中午去最舒服，顺便泡个温泉正好。',
        subs: [
          { id: 'frm_s13', author: '石桥听雨', replyTo: '虹镇温泉常客', ip: '今州', time: '1小时前', likes: 9, liked: false, text: '太感谢了，那我们订上午十点那班船过去。' },
        ],
      },
    ],
  },
  {
    id: 'frm_p10', forum: 'blackshores', title: '温室花房这周蓝花开得特别盛，散步路过可以顺眼看看',
    author: '花房轮值员', ip: '黑海岸', time: '3小时前', likes: 95, liked: false,
    text: '傍晚六点左右光线最柔和，不用登记预约，安静走过别踩草坪就行。',
    place: '黑海岸 · 温室花房',
    scene: '玻璃穹顶透下温柔的海面暮光，成片幽蓝花瓣在微风里轻轻起伏，空气中带着湿润的海盐气息。',
    replies: [
      { id: 'frm_r11', floor: 2, author: '记录员404', ip: '黑海岸', time: '2小时前', likes: 28, liked: false, text: '昨晚值完夜班绕路去坐了十分钟，比喝三杯黑咖啡还解乏 [表情: 咕咕河豚-给你心心]', subs: [] },
    ],
  },
  {
    id: 'frm_p11', forum: 'rinascita', title: '吐槽一下，埃弗拉德银行柜台周五下午永远像在打仗',
    author: '莫内数到眼花', ip: '拉古那', time: '3小时前', likes: 109, liked: false,
    text: '一到发薪日和旧币兑换截止前，大厅里全是来办汇兑的商船管事，连最淡定的老员工都恨不得长出三双手。',
    replies: [
      {
        id: 'frm_r12', floor: 2, author: '摸鱼达人', ip: '拉古那', time: '3小时前', likes: 56, liked: false,
        text: '上次看见大厅角落有位戴领带的白发大姐一个人顶三条队，下班背影都透着一股别惹我的气场。',
        subs: [
          { id: 'frm_s14', author: '莫内数到眼花', replyTo: '摸鱼达人', ip: '拉古那', time: '2小时前', likes: 31, liked: false, text: '懂的都懂，那位平时能不加班绝不加班，真加起班来全行没一个人敢去催她。' },
        ],
      },
    ],
  },
  {
    id: 'frm_p12', forum: 'lahai', title: '【避雷/求证】旧天文台顶楼晚上真的有自动亮灯的观测镜吗？',
    author: '夜游社新人', ip: '星炬学院', time: '4小时前', likes: 88, liked: false,
    text: '听高年级学长讲了半天校园怪谈，说阴天也能从镜筒里看见晴空星图，是真的还是老生吓唬新生的传统节目？',
    replies: [
      {
        id: 'frm_r13', floor: 2, author: '天文社前社长', ip: '星炬学院', time: '3小时前', likes: 64, liked: false,
        text: '镜筒里贴了上一届留下的全息校准膜片，开关接触不良一刮风就自己通电，已经吓跑三届新生了。',
        subs: [
          { id: 'frm_s15', author: '夜游社新人', replyTo: '天文社前社长', ip: '星炬学院', time: '3小时前', likes: 22, liked: false, text: '草，亏我昨天还专门带了护身符去蹲点 [表情: 咕咕河豚-流汗了]' },
        ],
      },
    ],
  },
  {
    id: 'frm_p13', forum: 'huanglong', title: '马和杂货铺新进的茶饼品质怎么样，有人买过吗？',
    author: '喝茶不加糖', ip: '今州', time: '5小时前', likes: 33, liked: false,
    text: '想给外地朋友寄两饼当伴手礼，怕买到陈茶砸招牌，求买过的街坊说句实话。',
    replies: [
      { id: 'frm_r14', floor: 2, author: '老茶客', ip: '今州', time: '4小时前', likes: 21, liked: false, text: '春茶那批还行，记得当面让老板拆封闻一下干茶香，挑青纸包的那款就行。', subs: [] },
    ],
  },
  {
    id: 'frm_p14', forum: 'blackshores', title: '外勤归档表单为什么每次提交都要重新填一次出发坐标？',
    author: '刚回岛的执花', ip: '黑海岸', time: '6小时前', likes: 67, liked: false,
    text: '从黎那汐塔跑完一趟回来累得眼睛都睁不开，填完三页附件点提交结果超时清空，心态差点崩了。',
    replies: [
      {
        id: 'frm_r15', floor: 2, author: '技术组小库', ip: '黑海岸', time: '5小时前', likes: 49, liked: false,
        text: '已收到反馈，今晚维护窗口会加上草稿自动暂存功能，各位外勤辛苦了。',
        subs: [
          { id: 'frm_s16', author: '刚回岛的执花', replyTo: '技术组小库', ip: '黑海岸', time: '5小时前', likes: 18, liked: false, text: '感谢效率，终于不用每次手打一遍坐标了 [表情: 咕咕河豚-庆祝]' },
        ],
      },
    ],
  },
];
