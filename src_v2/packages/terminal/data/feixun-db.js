/**
 * @file feixun-db.js
 * @description 终端内置角色库、基础表情字典与内嵌表情包分组清单（离线兜底）
 */

export const FX_YY_NEW_AVATAR =
  'https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/Avatars/yangyang_new.webp';
export const FX_YY_NEW_SIGNATURE = '出差中，暂时不在今州。大家别担心，我一切安好。';

export function getDefaultAvatarBase64() {
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100"><rect width="100" height="100" fill="#e2e8f0"/><circle cx="50" cy="40" r="18" fill="#a0aec0"/><path d="M20 90 Q50 60 80 90" stroke="#a0aec0" stroke-width="12" fill="none" stroke-linecap="round"/></svg>';
  return `data:image/svg+xml;base64,${btoa(svg)}`;
}

const AVATAR_BASE = 'https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/Avatars/';
const EMOJI_BASE = 'https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/';

export const FEIXUN_DB = {
  characters: {
    秧秧: { name: '秧秧', gender: '女', avatar: `${AVATAR_BASE}yangyang.webp`, signature: '睨睆苍翩，啾啾其鸣。', plotWeight: 1003 },
    维里奈: { name: '维里奈', gender: '女', avatar: `${AVATAR_BASE}weilinai.webp`, signature: '需要向导的话，维里奈随时有空哦。', plotWeight: 1003 },
    炽霞: { name: '炽霞', gender: '女', avatar: `${AVATAR_BASE}chixia.webp`, signature: '想要成为英雄！', plotWeight: 1003 },
    菲比: { name: '菲比', gender: '女', avatar: `${AVATAR_BASE}feibi.webp`, signature: '愿岁主为迷途之人照亮前路。', plotWeight: 2003 },
    卡提希娅: { name: '卡提希娅', gender: '女', avatar: `${AVATAR_BASE}katixiya.webp`, signature: '修行中', plotWeight: 2203 },
    露帕: { name: '露帕', gender: '女', avatar: `${AVATAR_BASE}lupa.webp`, signature: '请继续支持露帕，谢谢大家！', plotWeight: 2403 },
    弗洛洛: { name: '弗洛洛', gender: '女', avatar: `${AVATAR_BASE}fuluoluo.webp`, signature: '……或许是时候去寻找新的道路了。', plotWeight: 2503 },
    布兰特: { name: '布兰特', gender: '男', avatar: `${AVATAR_BASE}bulante.webp`, signature: '噢噢噢噢噢噢！', plotWeight: 2003 },
    爱弥斯: { name: '爱弥斯', gender: '女', avatar: `${AVATAR_BASE}aimisi.webp`, signature: '学位证锐意补办中……Ow<', plotWeight: 3103 },
    琳奈: { name: '琳奈', gender: '女', avatar: `${AVATAR_BASE}linnai.webp`, signature: '请支持科考摩托百日训练ε=ε=ε=ε=┌( *｀ω´)┘', plotWeight: 3002 },
    仇远: { name: '仇远', gender: '男', avatar: `${AVATAR_BASE}qiuyuan.webp`, signature: '签名 语音输入', plotWeight: 2703 },
    千咲: { name: '千咲', gender: '女', avatar: `${AVATAR_BASE}qianxiao.webp`, signature: '普通学生（复课版)', plotWeight: 2802 },
    嘉贝莉娜: { name: '嘉贝莉娜', gender: '女', avatar: `${AVATAR_BASE}jiabeilina.webp`, signature: '全职猎魔，在线接单', plotWeight: 2703 },
    卜灵: { name: '卜灵', gender: '女', avatar: `${AVATAR_BASE}buling.webp`, signature: '喜欢查成分的小鬼们你们好啊', plotWeight: 2403 },
    灯灯: { name: '灯灯', gender: '女', avatar: `${AVATAR_BASE}dengdeng.webp`, signature: '期待每一单咧~', plotWeight: 1303 },
    相里要: { name: '相里要', gender: '男', avatar: `${AVATAR_BASE}xiangliyao.webp`, signature: '华胥研究院的研究员相里要。您好。', plotWeight: 1202 },
    折枝: { name: '折枝', gender: '女', avatar: `${AVATAR_BASE}zhezhi.webp`, signature: '如果没有及时回复就是在画画……很抱歉！', plotWeight: 1202, companionKey: '折枝' },
    '漂泊者（男）': { name: '漂泊者（男）', gender: '男', avatar: `${AVATAR_BASE}rovermale.webp`, signature: '我想留在大家身边……从过去，一同迈向明天。', plotWeight: 1000 },
    珂莱塔: { name: '珂莱塔', gender: '女', avatar: `${AVATAR_BASE}kelaita.webp`, signature: '谈生意，还是交朋友……以莫塔里的名义，合作愉快。', plotWeight: 2003, companionKey: '珂莱塔' },
    今汐: { name: '今汐', gender: '女', avatar: `${AVATAR_BASE}jinxi.webp`, signature: '今州边庭事物繁忙，回复不及时实属无奈，如有紧急要事请联络近卫散华。', plotWeight: 1103 },
    '漂泊者（女）': { name: '漂泊者（女）', gender: '女', avatar: `${AVATAR_BASE}roverfemale.webp`, signature: '我想留在大家身边……从过去，一同迈向明天。', plotWeight: 1000 },
    赞妮: { name: '赞妮', gender: '女', avatar: `${AVATAR_BASE}zanni.webp`, signature: '有事情留言，急事通讯。', plotWeight: 2302, companionKey: '赞妮' },
    白芷: { name: '白芷', gender: '女', avatar: `${AVATAR_BASE}baizhi.webp`, signature: '勤耕不辍，方见真章。', plotWeight: 1003 },
    长离: { name: '长离', gender: '女', avatar: `${AVATAR_BASE}changli.webp`, signature: '"为天地立心，为生民立命，为往圣继绝学，为万世开太平。"', plotWeight: 1103, companionKey: '长离' },
    秋水: { name: '秋水', gender: '男', avatar: `${AVATAR_BASE}qiushui.webp`, signature: 'AAA信息咨询服务。', plotWeight: 1003 },
    丹瑾: { name: '丹瑾', gender: '女', avatar: `${AVATAR_BASE}danjin.webp`, signature: '只要不被打中，就没什么大不了的！', plotWeight: 1003 },
    安可: { name: '安可', gender: '女', avatar: `${AVATAR_BASE}anke.webp`, signature: '安可想和大家多交朋友~', plotWeight: 1303, companionKey: '安可' },
    忌炎: { name: '忌炎', gender: '男', avatar: `${AVATAR_BASE}jiyan.webp`, signature: '岂日无衣，与子同袍。', plotWeight: 1003 },
    洛可可: { name: '洛可可', gender: '女', avatar: `${AVATAR_BASE}luokeke.webp`, signature: '"世界是个舞台，你我都是演员。"', plotWeight: 2003, companionKey: '洛可可' },
    吟霖: { name: '吟霖', gender: '女', avatar: `${AVATAR_BASE}yinlin.webp`, signature: '步步为营', plotWeight: 1003, companionKey: '吟霖' },
    卡卡罗: { name: '卡卡罗', gender: '男', avatar: `${AVATAR_BASE}kakaluo.webp`, signature: '你的委托，我一人足够。', plotWeight: 1003 },
    凌阳: { name: '凌阳', gender: '男', avatar: `${AVATAR_BASE}lingyang.webp`, signature: '诸邪避散，岁岁平安！', plotWeight: 1003 },
    渊武: { name: '渊武', gender: '男', avatar: `${AVATAR_BASE}yuanwu.webp`, signature: '欢迎来到渊武武馆。', plotWeight: 1003 },
    夏空: { name: '夏空', gender: '女', avatar: `${AVATAR_BASE}xiakong.webp`, signature: '愿我的歌伴你而行，跨过时间的海洋，在永恒中回响~', plotWeight: 2302 },
    尤诺: { name: '尤诺', gender: '女', avatar: `${AVATAR_BASE}younuo.webp`, signature: '没印象的话就重新认识吧，尤诺....这次要记好咯。', plotWeight: 2604 },
    奥古斯塔: { name: '奥古斯塔', gender: '女', avatar: `${AVATAR_BASE}aogusita.webp`, signature: '事务繁忙，留言漏回请催我，急事总督官面谈。', plotWeight: 2602 },
    '陆·赫斯': { name: '陆·赫斯', gender: '男', avatar: `${AVATAR_BASE}luhesi.webp`, signature: "不捣蛋就给糖！:'-).", plotWeight: 3105 },
    莫宁: { name: '莫宁', gender: '女', avatar: `${AVATAR_BASE}moning.webp`, signature: '消息都会回复的，未回请稍等。', plotWeight: 3004 },
    鉴心: { name: '鉴心', gender: '女', avatar: `${AVATAR_BASE}jianxin.webp`, signature: '内外合修，净尽无余，自得玄妙，造道之极。', plotWeight: 1003 },
    守岸人: { name: '守岸人', gender: '女', avatar: `${AVATAR_BASE}shouanren.webp`, signature: '黑海岸接口人，嗯……代行中', plotWeight: 1303 },
    椿: { name: '椿', gender: '女', avatar: `${AVATAR_BASE}chun.webp`, signature: '……一同起舞吧❤~', plotWeight: 1303, companionKey: '椿' },
    釉瑚: { name: '釉瑚', gender: '女', avatar: `${AVATAR_BASE}youhu.webp`, signature: '鉴宝大师釉瑚是也！', plotWeight: 1303 },
    坎特蕾拉: { name: '坎特蕾拉', gender: '女', avatar: `${AVATAR_BASE}kanteleila.webp`, signature: '特效药批发', plotWeight: 2203, companionKey: '坎特蕾拉' },
    桃祈: { name: '桃祈', gender: '女', avatar: `${AVATAR_BASE}taoqi.webp`, signature: '……想睡觉喵。', plotWeight: 1003 },
    散华: { name: '散华', gender: '女', avatar: `${AVATAR_BASE}sanhua.webp`, signature: '边庭相关事宜，或有事叨扰令尹，可以由我代为转达。', plotWeight: 1003 },
    西格莉卡: { name: '西格莉卡', gender: '女', avatar: `${AVATAR_BASE}xigelika.webp`, signature: '嘤嘤鹦真的不是雪衫帝小时候！', plotWeight: 3203 },
    洛瑟菈: { name: '洛瑟菈', gender: '女', avatar: `${AVATAR_BASE}luosela.webp`, signature: '风格在言语之前表达。', plotWeight: 3204 },
    绯雪: { name: '绯雪', gender: '女', avatar: `${AVATAR_BASE}feixue.webp`, signature: '请输入文本', plotWeight: 3303 },
    达妮娅: { name: '达妮娅', gender: '女', avatar: `${AVATAR_BASE}daniya.webp`, signature: '麻烦的事情明天再说，如果不麻烦的话……最好也明天哦~', plotWeight: 3307 },
    露西: { name: '露西', gender: '女', avatar: `${AVATAR_BASE}luxi.webp`, signature: '做了一个好梦。', plotWeight: 3403 },
    丽贝卡: { name: '丽贝卡', gender: '女', avatar: `${AVATAR_BASE}libeika.webp`, signature: '【系统提示：该签名含敏感词汇，已被屏蔽】', plotWeight: 3403 },
    IRIS: { name: 'IRIS', gender: '女', avatar: `${AVATAR_BASE}iris.png`, signature: '有问题？不妨试着问问我吧！', plotWeight: 3002 },
    莫特斐: { name: '莫特斐', gender: '男', avatar: `${AVATAR_BASE}motefei.webp`, signature: '请讲明重点，必要时附上数据。', plotWeight: 1003 },
    穗穗: { name: '穗穗', gender: '女', avatar: `${AVATAR_BASE}suisui.webp`, signature: '名下闲置楼盘出让，有意洽谈。', plotWeight: 3503 },
    清宵: { name: '清宵', gender: '女', avatar: `${AVATAR_BASE}qingxiao.webp`, signature: '近来学会了飞讯传书。', plotWeight: 3603 },
    景燃: { name: '景燃', gender: '男', avatar: `${AVATAR_BASE}jingran.webp`, signature: '人不在，《寻幽记》相关可咨询责编守词。', plotWeight: 3603 },
    '「心」': { name: '「心」', gender: '女', avatar: `${AVATAR_BASE}xinyuehu.webp`, signature: '狐在听，狐在说', plotWeight: 3703 },
    锁暝: { name: '锁暝', gender: '女', avatar: `${AVATAR_BASE}suoming.webp`, signature: '祝看到此处的各位，心驭万全。', plotWeight: 3703 },
    莉莉: { name: '莉莉', gender: '女', avatar: `${AVATAR_BASE}lili.webp`, signature: '愿您的灵魂不再迷惘，去迎接属于你的明天。', plotWeight: 3802 },
    璇情: { name: '璇情', gender: '女', avatar: `${AVATAR_BASE}xuanqing.webp`, signature: '心情不好就来份粘糕吧！', plotWeight: 3704 },
  },
  emojis: {
    '阿布-疑问': `${EMOJI_BASE}Abby/yiwen.png`,
    '阿布-哼，不理你了': `${EMOJI_BASE}Abby/heng-bulinile.png`,
    '阿布-石化了': `${EMOJI_BASE}Abby/shihuale.png`,
    '阿布-双手合十': `${EMOJI_BASE}Abby/shuangshouheshi.png`,
    '阿布-送你一朵小花花': `${EMOJI_BASE}Abby/songniyiduoxiaohuahua.png`,
    '阿布-太棒了，好喜欢': `${EMOJI_BASE}Abby/taibangle-haoxihuan.png`,
    '阿布-伸懒腰': `${EMOJI_BASE}Abby/shenlanyao.png`,
    '阿布-就这？嘲讽的笑容': `${EMOJI_BASE}Abby/jiuzhe-chaofengdexiaorong.png`,
    '阿布-火冒三丈': `${EMOJI_BASE}Abby/huomaosanzhang.png`,
    '阿布-摸摸头': `${EMOJI_BASE}Abby/momotou.png`,
    '阿布-干杯': `${EMOJI_BASE}Abby/ganbei.png`,
    '阿布-好难过，emo了': `${EMOJI_BASE}Abby/haonanguo-emole.png`,
    '阿布-点赞': `${EMOJI_BASE}Abby/dianzan.png`,
    '阿布-流口水': `${EMOJI_BASE}Abby/liukoushui.png`,
    '阿布-打招呼': `${EMOJI_BASE}Abby/dazhaohu.png`,
    '阿布-不好意思嘛': `${EMOJI_BASE}Abby/buhaoyisima.png`,
    '阿布-大哭': `${EMOJI_BASE}Abby/daku.png`,
    '阿布-疯狂打call': `${EMOJI_BASE}Abby/fengkuangdacall.png`,
    '阿布-我不听我不听': `${EMOJI_BASE}Abby/wobutingwobuting.png`,
    '阿布-我晕': `${EMOJI_BASE}Abby/woyun.png`,
    '咕咕河豚-庆祝': `${EMOJI_BASE}GuguHetun/qingzhu.gif`,
    '咕咕河豚-流汗了': `${EMOJI_BASE}GuguHetun/liuhanle.gif`,
    '咕咕河豚-冒泡': `${EMOJI_BASE}GuguHetun/maopao.png`,
    '咕咕河豚-求求你了': `${EMOJI_BASE}GuguHetun/qiuqiunile.png`,
    '咕咕河豚-wink': `${EMOJI_BASE}GuguHetun/wink.png`,
  },
};

export const FX_EMBEDDED_EMOJI_MAP = {
  version: 'embedded_v1',
  baseUrl: EMOJI_BASE,
  groups: [
    {
      id: 'guguhetun',
      name: '咕咕河豚',
      type: 'common',
      icon: 'GuguHetun/wink.png',
      triggers: [],
      minWeight: 0,
      items: [
        { name: '庆祝', file: 'GuguHetun/qingzhu.gif' },
        { name: '流汗了', file: 'GuguHetun/liuhanle.gif' },
        { name: '冒泡', file: 'GuguHetun/maopao.png' },
        { name: '求求你了', file: 'GuguHetun/qiuqiunile.png' },
        { name: 'wink', file: 'GuguHetun/wink.png' },
        { name: '给你心心', file: 'GuguHetun/geinixinxin.gif' },
        { name: '震惊', file: 'GuguHetun/zhenjing.gif' },
        { name: '好奇', file: 'GuguHetun/haoqi.gif' },
        { name: '躺平', file: 'GuguHetun/tangping.gif' },
        { name: '哭哭', file: 'GuguHetun/kuku.gif' },
        { name: '机智', file: 'GuguHetun/jizhi.png' },
        { name: '委屈', file: 'GuguHetun/weiqu.png' },
        { name: '哼', file: 'GuguHetun/heng.png' },
        { name: '贴贴', file: 'GuguHetun/tietie.png' },
        { name: '惬意', file: 'GuguHetun/qieyi.gif' },
        { name: '求投喂', file: 'GuguHetun/qiutouwei.gif' },
        { name: '登场', file: 'GuguHetun/dengchang.gif' },
        { name: '啪叽', file: 'GuguHetun/paji.gif' },
        { name: '擦鞋', file: 'GuguHetun/caxie.png' },
        { name: '吹你', file: 'GuguHetun/chuini.png' },
      ],
    },
    {
      id: 'abby',
      name: '阿布',
      type: 'common',
      icon: 'Abby/dazhaohu.png',
      triggers: [],
      minWeight: 1004,
      items: Object.entries(FEIXUN_DB.emojis)
        .filter(([k]) => k.startsWith('阿布-'))
        .map(([k, v]) => ({
          name: k.slice(3),
          file: v.replace(/^https?:\/\/[^/]+\/gh\/[^/]+\/[^/]+\//, ''),
        })),
    },
  ],
};
