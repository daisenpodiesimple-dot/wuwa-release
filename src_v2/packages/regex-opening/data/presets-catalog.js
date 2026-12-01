/**
 * @file presets-catalog.js
 * @description 云端精选角色固定开局默认内置索引（同时支持从 R2 presets-manifest.json 动态扩展新剧本）
 */

export const R2_OPENING_PRESETS_BASE = 'https://wuwaimages.dpdns.org/v2-beta/opening/presets';

export const BUILTIN_OPENING_PRESETS = [
  {
    "id": "preset-01-xin",
    "file": "preset-01-xin.txt",
    "character": "心（心月狐）",
    "region": "玄方地界",
    "title": "朝月会：未放出的月灯",
    "summary": "「心」在朝月会后独持月灯，走入灯火人群寻找御者。"
  },
  {
    "id": "preset-02-shorekeeper",
    "file": "preset-02-shorekeeper.txt",
    "character": "守岸人",
    "region": "黑海岸",
    "title": "泰缇斯花房：休憩的初日",
    "summary": "守岸人在索拉里斯花房照料白花，温柔陪伴漂泊者休整并等待下一站决定。"
  },
  {
    "id": "preset-03-aimisi-roof",
    "file": "preset-03-aimisi-roof.txt",
    "character": "爱弥斯",
    "region": "拉海洛",
    "title": "星炬天台：春风中的重逢",
    "summary": "爱弥斯归来后与你在黄昏天台重逢，胸前幽蓝声痕已化作真实的重量。"
  },
  {
    "id": "preset-04-aimisi-lake",
    "file": "preset-04-aimisi-lake.txt",
    "character": "爱弥斯",
    "region": "拉海洛",
    "title": "渐湖小屋：垂柳下的守候",
    "summary": "推开风雪覆盖的渐湖小屋金属门，在静谧冰原中照料爱弥斯遗留的躯壳。"
  },
  {
    "id": "preset-05-aimisi-live",
    "file": "preset-05-aimisi-live.txt",
    "character": "爱弥斯",
    "region": "拉海洛",
    "title": "星炬礼堂：飞行雪绒歌友会",
    "summary": "爱弥斯邀你同赴星炬学院礼堂，在鼎沸热浪中共赏复活歌姬的黄金席位演出。"
  },
  {
    "id": "preset-06-yangyang",
    "file": "preset-06-yangyang.txt",
    "character": "秧秧",
    "region": "瑝珑",
    "title": "今州边庭：晴日攀花之约",
    "summary": "在边庭休息室收到秧秧的飞讯邀约，趁晴好日光同往攀花饭馆小聚。"
  },
  {
    "id": "preset-07-changli",
    "file": "preset-07-changli.txt",
    "character": "长离",
    "region": "瑝珑",
    "title": "乘霄近海：虹镇温泉与佳肴",
    "summary": "乌篷小船破开薄雾，长离邀你共赴虹镇，在氤氲温泉与佳肴间卸下疲惫。"
  },
  {
    "id": "preset-08-carlotta",
    "file": "preset-08-carlotta.txt",
    "character": "珂莱塔",
    "region": "黎那汐塔",
    "title": "拉古那午后：露天画廊同游",
    "summary": "贡多拉划过粼粼运河，珂莱塔在自由广场邀你同游拉古那露天画廊。"
  },
  {
    "id": "preset-09-cartethyia",
    "file": "preset-09-cartethyia.txt",
    "character": "卡提希娅",
    "region": "黎那汐塔",
    "title": "亚格罗塔宫：清晨的栗子面包",
    "summary": "伴着拉古那清晨的水声与船歌，晨练归来的卡提希娅为你送上温热的栗子面包。"
  },
  {
    "id": "preset-10-zani",
    "file": "preset-10-zani.txt",
    "character": "赞妮",
    "region": "黎那汐塔",
    "title": "玛格烈特餐馆：下班拼桌晚餐",
    "summary": "烤炉芝士焦香扑面而来，刚下班的赞妮在喧闹餐馆邀你拼桌共进晚餐。"
  },
  {
    "id": "preset-11-lupa",
    "file": "preset-11-lupa.txt",
    "character": "露帕",
    "region": "七丘",
    "title": "列奥尼达酒店：热烈的晨练邀约",
    "summary": "被充满阳光气息的露帕唤醒，催你一同晨练并承诺随后享用沙丁布卡。"
  },
  {
    "id": "preset-12-iuno",
    "file": "preset-12-iuno.txt",
    "character": "尤诺",
    "region": "七丘",
    "title": "卡庇托总督宫：七丘屋顶漫步",
    "summary": "燥热野性的午后山风拂过露台，尤诺邀你离开总督宫去七丘屋顶散步。"
  },
  {
    "id": "preset-13-linnai",
    "file": "preset-13-linnai.txt",
    "character": "琳奈",
    "region": "拉海洛",
    "title": "学院宿舍：翘课改装摩托兜风",
    "summary": "从隔音睡眠舱醒来，琳奈敲门邀你翘课骑上改装科考摩托去兜风。"
  },
  {
    "id": "preset-14-moning",
    "file": "preset-14-moning.txt",
    "character": "莫宁",
    "region": "拉海洛",
    "title": "深空文献中心：赫利俄斯日落",
    "summary": "庆功数小时后的顶层天台，莫宁邀你并肩共同见证“赫利俄斯”的日落。"
  },
  {
    "id": "preset-15-phrolova",
    "file": "preset-15-phrolova.txt",
    "character": "弗洛洛",
    "region": "黎那汐塔",
    "title": "隐海试验场：失亡彼岸重逢",
    "summary": "重返死寂压抑的海底金属通道，在失亡彼岸入口再度直面弗洛洛。"
  },
  {
    "id": "preset-16-lili",
    "file": "preset-16-lili.txt",
    "character": "莉莉",
    "region": "拉海洛",
    "title": "星炬校长室：奔赴新联邦之前",
    "summary": "莉莉在星炬学院告别洛瑟菈与梦居主人，与你整装启程前往新联邦。"
  }
];
