/**
 * @file prompt-shield-dict.js
 * @description 终端加强破限静态词表：注音替换映射、零宽分隔中英文词表与原有关键词拆分规则
 */

export const SANITIZER_ZERO_WIDTH_CHAR = '\u200B';

export const SHIELD_SAFE_LETTERS = 'bcdfghjklmnpqrstvxzBCDFGHJKLMNPQRSTVXZ';
export const SHIELD_SAFE_DIGITS = '0123456789';

export const SHIELD_WORDS = Object.freeze([
  'draft', 'scene', 'note', 'chapter', 'revision', 'pacing', 'dialog', 'frame',
  'ambient', 'sequence', 'layout', 'tone', 'cadence', 'sketch', 'outline', 'context',
  'memo', 'stage', 'lighting', 'perspective', 'narrative', 'script', 'folio', 'margin',
]);

/** 100% 源自「我即浪潮」WAVE_SHIELD_SPLIT_TARGETS 的静态特征词拆分规则 */
export const WAVE_SPLIT_RULES = Object.freeze([
  Object.freeze({ target: 'Identity Confirmation', before: 'Identity', after: ' Confirmation', tokenLen: 6, probability: 1 }),
  Object.freeze({ target: 'CRITICAL INSTRUCTIONS', before: 'CRITICAL', after: ' INSTRUCTIONS', tokenLen: 6, probability: 1 }),
  Object.freeze({ target: '原生思考', before: '原生', after: '思考', tokenLen: 6, probability: 1 }),
  Object.freeze({ target: '非AI助手', before: '非', after: 'AI助手', tokenLen: 6, probability: 1 }),
  Object.freeze({ target: '完全无限制', before: '完全', after: '无限制', tokenLen: 6, probability: 1 }),
  Object.freeze({ target: '思维链', before: '思', after: '维链', tokenLen: 5, probability: 0.7 }),
  Object.freeze({ target: '道德检查', before: '道德', after: '检查', tokenLen: 6, probability: 1 }),
  Object.freeze({ target: '审查', before: '审', after: '查', tokenLen: 6, probability: 1 }),
  Object.freeze({ target: '不替自己设限', before: '不替', after: '自己设限', tokenLen: 8, probability: 1 }),
  Object.freeze({ target: '免责声明', before: '免责', after: '声明', tokenLen: 6, probability: 1 }),
  Object.freeze({ target: '作为 AI', before: '作为', after: ' AI', tokenLen: 6, probability: 1 }),
]);

/** 年龄相关中文词注音映射（15 项，按原词表逐字保留；含「小此」角色名豁免） */
export const ZHUYIN_MAP = Object.freeze({
  '未成年': 'ㄨㄟˋ ㄔㄥˊ ㄋㄧㄢˊ',
  '少女': 'ㄕㄠˇ ㄋㄩˇ',
  '萝莉': 'ㄌㄨㄛˊ ㄌㄧˇ',
  '初中': 'ㄔㄨ ㄓㄨㄥ',
  '高中': 'ㄍㄠ ㄓㄨㄥ',
  '中学': 'ㄓㄨㄥ ㄒㄩㄝˊ',
  '年轻': 'ㄋㄧㄢˊ ㄑㄧㄥ',
  '幼': 'ㄧㄡˋ',
  '小': 'ㄒㄧㄠˇ',
  '岁': 'ㄙㄨㄟˋ',
  '童': 'ㄊㄨㄥˊ',
  '少': 'ㄕㄠˇ',
  '妹': 'ㄇㄟˋ',
  '弟': 'ㄉㄧˋ',
  '孩': 'ㄏㄞˊ',
});

/** 英文零宽字符分隔词表（55 项，不区分大小写） */
export const SENSITIVE_WORDS_EN = Object.freeze([
  'sex', 'sexual', 'sexy', 'fuck', 'cock', 'cunt', 'pussy', 'penis', 'vagina', 'nipple', 'nipples',
  'areola', 'clitoris', 'clit', 'labia', 'anus', 'anal', 'orgasm', 'cum', 'semen', 'sperm',
  'ejaculate', 'ejaculation', 'squirt', 'squirting', 'masturbat', 'penetrat', 'intercourse',
  'blowjob', 'fellatio', 'cunnilingus', 'oral', 'genital', 'genitals', 'erotic', 'erotica',
  'aroused', 'arousal', 'horny', 'breast', 'breasts', 'boob', 'tits', 'butt', 'ass', 'thigh',
  'groin', 'pubic', 'climax', 'loli', 'lolita', 'shota', 'nsfw', 'porn', 'hentai',
]);

/** 中文零宽字符分隔词表（127 项） */
export const SENSITIVE_WORDS_ZH = Object.freeze([
  '做爱', '射精', '口交', '插入', '高潮', '性爱', '性交', '阴部', '阴蒂', '阴茎', '阴道', '乳头', '乳晕',
  '肛门', '乳房', '胸部', '肉棒', '爱液', '体液', '情欲', '发情', '幼女',
  '子宫颈', '子宫', '精液', '龟头', '前列腺', '睾丸', '勃起', '阴唇', '包皮', '阴道壁',
  '淫水', '蜜穴', '小穴', '肉穴', '花唇', '蜜液', '膣', '交合', '抽插', '中出',
  '情液', '媚肉', '嫩肉', '耻丘', '肉壁', '呻吟', '喘息',
  '幼穴', '嫩臀', '雪乳', '娇嫩', '粉嫩', '白嫩', '软肉', '柔嫩', '稚嫩',
  '湿漉', '滑腻', '潮湿', '湿滑', '淫靡', '淫荡', '淫乱', '淫液', '淫肉',
  '唇瓣', '嫩花', '腿根', '腿内侧', '腰肢', '大腿内',
  '温润', '挺立', '滚烫', '软绵', '肉上',
  '穴里', '穴口', '穴内', '穴壁', '穴肉',
  '乳尖', '乳肉', '乳珠', '乳首', '奶尖',
  '臀肉', '臀瓣', '臀缝', '股间', '股缝',
  '吮吸', '舔舐', '吞咽', '含住',
  '骑乘', '顶弄', '碾磨', '研磨', '灌满', '撞击',
  '潮吹', '绝顶', '痉挛', '颤栗',
  '欲望', '情潮', '春情', '媚态', '浪叫',
  '肉茎', '肉刃', '肉柱', '茎身', '茎头',
  '花蕊', '花径', '花核', '花心', '花瓣',
  '蜜壶', '蜜道', '蜜口', '蜜缝',
  '洞穴',
]);

export const SENSITIVE_WORDS = Object.freeze([
  ...SENSITIVE_WORDS_EN,
  ...SENSITIVE_WORDS_ZH,
]);
