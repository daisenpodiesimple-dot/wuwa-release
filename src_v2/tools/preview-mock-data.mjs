/**
 * @file src_v2/tools/preview-mock-data.mjs
 * @description 终端全模块离线预览的仿真 MVU、8 大模块示例数据、虚拟世界书与确定性 AI Mock 响应器
 */

export const PREVIEW_SCENES = {
  jinzhou: {
    label: '夜茶 · 今州城',
    time: '新历159年 6月15日 周一 21:30',
    location: '瑝珑 · 今州',
    weather: '多云',
    mood: '温和、松弛、灯火微暖',
    chapter: 'v1.0 今州日常',
    chapterDisplay: 'v1.0 Part 1',
    chapterTitle: 'v1.0 P1：城南阳光与茶香',
  },
  rain: {
    label: '夜雨 · 黑海岸',
    time: '新历159年 6月15日 周一 22:45',
    location: '黑海岸 · 泰缇斯枢纽长廊',
    weather: '细雨微光',
    mood: '静谧、微凉、星海余波',
    chapter: 'v1.3 海岸守望',
    chapterDisplay: 'v1.3 Part 2',
    chapterTitle: 'v1.3 P2：泰缇斯长廊的雨声',
  },
  battle: {
    label: '激战 · 黎那汐塔',
    time: '新历159年 6月16日 周二 01:15',
    location: '黎那汐塔 · 哀恸谷高台',
    weather: '雷暴聚拢',
    mood: '紧张、燃战、命运交锋',
    chapter: 'v2.0 狂欢与剑影',
    chapterDisplay: 'v2.0 Part 4',
    chapterTitle: 'v2.0 P4：高台钟鸣之下',
  },
};

export function createPreviewMockDataBundle() {
  const now = Date.now();
  const rel = (fav, trust, intimacy, relationTag, attitude) => ({
    好感度: fav,
    信任度: trust,
    亲密度: intimacy,
    关系定位: relationTag,
    _对主角的态度: attitude,
  });

  const ROLES_TEMPLATE = {
    守岸人: { 是否在场: true, 联系方式: true, 性别: '女', 心情: '温柔', 好感度: 100, 归属: '同行', 经济状况: '黑海岸调配充裕', 对主角关系: rel(100, 96, 86, '跨越星海的守望者', '温柔而坚定，始终在泰缇斯旁等待你的归讯') },
    今汐: { 是否在场: true, 联系方式: true, 性别: '女', 心情: '平静', 好感度: 92, 归属: '同行', 经济状况: '边庭俸禄优渥', 对主角关系: rel(92, 88, 65, '倾心相守的知己', '温和笃定，总会在事务间隙留一份心意给你') },
    爱弥斯: { 是否在场: false, 联系方式: true, 性别: '女', 心情: '期待', 好感度: 90, 归属: '同行', 经济状况: '星炬歌姬版税稳定', 对主角关系: rel(90, 89, 72, '星炬学院的闪耀伙伴', '俏皮明亮，随时给你发送新歌灵感') },
    长离: { 是否在场: false, 联系方式: true, 性别: '女', 心情: '从容', 好感度: 88, 归属: '相遇', 经济状况: '宽裕从容', 对主角关系: rel(88, 82, 62, '棋逢对手的知音', '言辞温雅含蓄，对你的去向始终留心') },
    椿: { 是否在场: false, 联系方式: true, 性别: '女', 心情: '愉悦', 好感度: 86, 归属: '相遇', 经济状况: '黑海岸供给', 对主角关系: rel(86, 70, 74, '宿命缠绕的共舞者', '热烈又带着偏执的偏爱') },
    珂莱塔: { 是否在场: false, 联系方式: true, 性别: '女', 心情: '优雅', 好感度: 85, 归属: '相遇', 经济状况: '莫塔里家族千金', 对主角关系: rel(85, 79, 60, '莫塔里的贵客与同伴', '从容礼貌中藏着不动声色的青睐') },
    秧秧: { 是否在场: false, 联系方式: true, 性别: '女', 心情: '关切', 好感度: 84, 归属: '同行', 经济状况: '夜归军常规津贴', 对主角关系: rel(84, 86, 58, '并肩同行的伙伴', '细心体贴，巡查间隙也会发来问候') },
    卡提希娅: { 是否在场: false, 联系方式: true, 性别: '女', 心情: '宁静', 好感度: 83, 归属: '相遇', 经济状况: '简朴够用', 对主角关系: rel(83, 80, 55, '同渡风暴的同伴', '坦率清澈，重视与你共度的闲暇时光') },
    千咲: { 是否在场: true, 联系方式: true, 性别: '女', 心情: '平静', 好感度: 81, 归属: '同行', 经济状况: '学院补助充足', 对主角关系: rel(81, 83, 52, '重逢后的安心同行者', '细心温和，习惯提前帮你备好所需') },
    菲比: { 是否在场: false, 联系方式: true, 性别: '女', 心情: '虔诚', 好感度: 79, 归属: '相遇', 经济状况: '日常节俭', 对主角关系: rel(79, 84, 48, '信赖有加的友人', '善良真诚，分享拉古那的风物与祈愿') },
    安可: { 是否在场: false, 联系方式: true, 性别: '女', 心情: '开心', 好感度: 78, 归属: '相遇', 经济状况: '黑海岸零花钱', 对主角关系: rel(78, 82, 45, '黑海岸的小太阳', '天真粘人，总爱拉着讲睡前故事') },
    莫宁: { 是否在场: false, 联系方式: true, 性别: '女', 心情: '专注', 好感度: 77, 归属: '相遇', 经济状况: '科研项目资助', 对主角关系: rel(77, 81, 46, '共研的学姐与朋友', '严谨温柔，从不错过你的消息') },
    赞妮: { 是否在场: false, 联系方式: true, 性别: '女', 心情: '略倦', 好感度: 76, 归属: '相遇', 经济状况: '金库高薪骨干', 对主角关系: rel(76, 81, 44, '默契的委托搭档', '务实可靠，下班后愿意喝一杯') },
    琳奈: { 是否在场: false, 联系方式: true, 性别: '女', 心情: '轻快', 好感度: 75, 归属: '相遇', 经济状况: '社团经费常吃紧', 对主角关系: rel(75, 78, 41, '热爱飙车的同学', '爽朗热情，总想载你兜风') },
    炽霞: { 是否在场: false, 联系方式: true, 性别: '女', 心情: '元气', 好感度: 74, 归属: '相遇', 经济状况: '巡尉月薪稳定', 对主角关系: rel(74, 80, 42, '直爽可靠的朋友', '热情仗义，随时准备一起巡逻打气') },
  };

  const FEMALE_ROLES_TEMPLATE = {};
  for (const [k, v] of Object.entries(ROLES_TEMPLATE)) {
    FEMALE_ROLES_TEMPLATE[k] = { 好感度: v.好感度 };
  }

  const INITIAL_FLOORS = [
    { message_id: 0, is_user: true, name: '漂泊者', mes: '[FLOOR_0_SENTINEL] 早期记录：在山脚苏醒时的对话（不应发往电台配乐 AI）。' },
    { message_id: 1, is_user: false, name: '秧秧', mes: '[FLOOR_1_SENTINEL] 早期记录：穿过今州界碑的旁白（不应发往电台配乐 AI）。' },
    { message_id: 2, is_user: true, name: '漂泊者', mes: '[FLOOR_2_SENTINEL] 中段记录：整备共鸣器后再度出发（不应发往电台配乐 AI）。' },
    {
      message_id: 3,
      is_user: false,
      name: '今汐',
      mes: '茶室檐下的灯笼映出暖意，今汐替你添了一盏热茶：“今晚难得风平浪静，先歇一会儿再看终端上的新委托也不迟。”',
    },
    {
      message_id: 4,
      is_user: false,
      name: '守岸人',
      mes: '星图仪上的微光一明一灭，守岸人轻声开口：“潮汐回响渐渐平和下来，这段频率或许还缺一段恰当的旋律。”\n<pic>守岸人/默认/SFW/开心/1</pic>',
    },
  ];

  const INITIAL_CHAT_VARS = {
    fx_wb_uid: 'preview_wb_uid_01',
    fx_user_profile: { avatar: '../Avatars/roverfemale.webp', signature: '循潮声而行的旅人' },
    fx_pinned_chars: ['group_jinzhou', '今汐', '守岸人'],
    fx_unread: { 今汐: 2, 爱弥斯: 1, group_jinzhou: 1 },
    fx_unavailable_chars: {
      长离: { dateKey: '新历159-6-15', reason: '乘霄山信标巡检中，暂离线', source: 'auto', updatedAt: now - 600e3 },
      椿: { dateKey: '新历159-6-15', reason: '深海花域频率遮蔽中', source: 'auto', updatedAt: now - 900e3 },
    },
    fx_groups: {
      group_jinzhou: {
        id: 'group_jinzhou',
        name: '今州夜茶与巡防群',
        notice: '今晚九点半今州茶馆茶歇，巡查结束的伙伴可顺路过来；云陵谷南坡声骸频段已复稳，出行注意携带共鸣终端。',
        members: ['今汐', '秧秧', '守岸人', '长离', '爱弥斯', '珂莱塔', '千咲', '炽霞', '漂泊者'],
        signature: '有茶歇也有巡查的日常联络站',
      },
    },
    feixun_logs: {
      守岸人: [
        { msgId: 'No.001', globalMsgId: 'pv_sk_1', timestamp: now - 3600e3, gameTime: '新历159年 6月15日 周一 20:15', isUser: false, senderName: '守岸人', content: '泰缇斯今晚的波动很平稳，你在今州那边还好吗？', type: 'text', isInjected: true, injectedFloorId: 3 },
        { msgId: 'No.002', globalMsgId: 'pv_sk_2', timestamp: now - 3400e3, gameTime: '新历159年 6月15日 周一 20:17', isUser: true, senderName: '漂泊者', content: '刚安顿下来，茶馆这边的晚风很舒服。', type: 'text', isInjected: true, injectedFloorId: 3 },
        { msgId: 'No.003', globalMsgId: 'pv_sk_3', timestamp: now - 3200e3, gameTime: '新历159年 6月15日 周一 20:18', isUser: false, senderName: '守岸人', content: '[照片: 泰缇斯星图仪旁泛着微蓝潮汐光的夜色花影]', type: 'photo', photo: { desc: '泰缇斯星图仪旁泛着微蓝潮汐光的夜色花影', place: '黑海岸 · 泰缇斯花房', imageId: '' }, isInjected: true, injectedFloorId: 3 },
        { msgId: 'No.004', globalMsgId: 'pv_sk_4', timestamp: now - 3000e3, gameTime: '新历159年 6月15日 周一 20:19', isUser: false, senderName: '守岸人', content: '[位置: 黑海岸 · 泰缇斯花房]', type: 'location', location: { place: '黑海岸 · 泰缇斯花房' }, isInjected: true, injectedFloorId: 3 },
        { msgId: 'No.005', globalMsgId: 'pv_sk_5', timestamp: now - 2800e3, gameTime: '新历159年 6月15日 周一 20:20', isUser: false, senderName: '守岸人', content: '<emoji>[表情: 咕咕河豚-wink]</emoji>', type: 'text', isInjected: true, injectedFloorId: 3 },
        { msgId: 'No.006', globalMsgId: 'pv_sk_6', timestamp: now - 2200e3, gameTime: '新历159年 6月15日 周一 20:50', isUser: true, senderName: '漂泊者', content: '[转账: 2000 贝币 | 带一份今州桂花糕 | accepted]', type: 'transfer', transfer: { txId: 'tx_pv_out_1', amount: 2000, note: '带一份今州桂花糕', status: 'accepted', fromUser: true }, isInjected: true, injectedFloorId: 3 },
        { msgId: 'No.007', globalMsgId: 'pv_sk_7', timestamp: now - 1600e3, gameTime: '新历159年 6月15日 周一 21:05', isUser: false, senderName: '守岸人', content: '[转账: 12000 贝币 | 夜茶点心费 | pending]', type: 'transfer', transfer: { txId: 'tx_pv_in_1', amount: 12000, note: '夜茶点心费', status: 'pending', fromUser: false }, isInjected: true, injectedFloorId: 3 },
      ],
      今汐: [
        { msgId: 'No.001', globalMsgId: 'pv_jx_1', timestamp: now - 5400e3, gameTime: '新历159年 6月15日 周一 19:50', isUser: false, senderName: '今汐', content: '傍晚城南的风势已经缓了下来，你今日奔波在外，回城时不妨先歇歇脚。', type: 'text', isInjected: true, injectedFloorId: 3 },
        { msgId: 'No.002', globalMsgId: 'pv_jx_2', timestamp: now - 4900e3, gameTime: '新历159年 6月15日 周一 20:02', isUser: true, senderName: '漂泊者', content: '刚到茶馆二楼靠窗的位置，今天今州云层挺厚，但晚风很凉快。', type: 'text', isInjected: true, injectedFloorId: 3 },
        { msgId: 'No.003', globalMsgId: 'pv_jx_3', timestamp: now - 4300e3, gameTime: '新历159年 6月15日 周一 20:14', isUser: false, senderName: '今汐', content: '[照片: 边庭书案旁刚沏好的乘霄春茶与一盏透亮灯笼]', type: 'photo', photo: { desc: '边庭书案旁刚沏好的乘霄春茶与一盏透亮灯笼', place: '今州城 · 边庭书阁', imageId: '' }, isInjected: true, injectedFloorId: 3 },
        { msgId: 'No.004', globalMsgId: 'pv_jx_4', timestamp: now - 3600e3, gameTime: '新历159年 6月15日 周一 20:28', isUser: false, senderName: '今汐', content: '[位置: 今州城 · 边庭东廊]', type: 'location', location: { place: '今州城 · 边庭东廊' }, isInjected: true, injectedFloorId: 3 },
        { msgId: 'No.005', globalMsgId: 'pv_jx_5', timestamp: now - 2800e3, gameTime: '新历159年 6月15日 周一 20:42', isUser: true, senderName: '漂泊者', content: '边庭的公文还没处理完吗？别熬太晚了，我帮你留着热茶。', type: 'text', isInjected: true, injectedFloorId: 3 },
        { msgId: 'No.006', globalMsgId: 'pv_jx_6', timestamp: now - 2100e3, gameTime: '新历159年 6月15日 周一 20:55', isUser: false, senderName: '今汐', content: '边庭今晚的公文已经批阅完毕，顺路去攀花那边带了桂花糕，待会儿茶馆见。', type: 'text', isInjected: true, injectedFloorId: 3 },
        { msgId: 'No.007', globalMsgId: 'pv_jx_7', timestamp: now - 1400e3, gameTime: '新历159年 6月15日 周一 21:08', isUser: false, senderName: '今汐', content: '<emoji>[表情: 咕咕河豚-庆祝]</emoji>', type: 'text', isInjected: true, injectedFloorId: 3 },
        { msgId: 'No.008', globalMsgId: 'pv_jx_8', timestamp: now - 900e3, gameTime: '新历159年 6月15日 周一 21:15', isUser: false, senderName: '今汐', content: '对了，我顺手在群里发了个茶歇红包，别忘了点开看看。', type: 'text', isInjected: true, injectedFloorId: 3 },
      ],
      爱弥斯: [
        { msgId: 'No.001', globalMsgId: 'pv_am_1', timestamp: now - 600e3, gameTime: '新历159年 6月15日 周一 21:20', isUser: false, senderName: '爱弥斯', content: '刚哼完一段新旋律！晚点在电台放给你听呀♪', type: 'text', isInjected: true, injectedFloorId: 3 },
      ],
      珂莱塔: [
        { msgId: 'No.001', globalMsgId: 'pv_kl_1', timestamp: now - 4800e3, gameTime: '新历159年 6月15日 周一 19:40', isUser: false, senderName: '珂莱塔', content: '拉古那这几日夜风正好，若你路过银行街，莫塔里随时留着你的位置。', type: 'text', isInjected: true, injectedFloorId: 3 },
      ],
      group_jinzhou: [
        { msgId: 'No.001', globalMsgId: 'pv_grp_0', timestamp: now - 2600e3, gameTime: '新历159年 6月15日 周一 20:45', isUser: false, senderName: '炽霞', content: '今州城南夜市今晚人超多，攀花饭馆门口排起长队啦！', type: 'text', isInjected: true, injectedFloorId: 3 },
        { msgId: 'No.002', globalMsgId: 'pv_grp_1', timestamp: now - 2100e3, gameTime: '新历159年 6月15日 周一 20:54', isUser: false, senderName: '秧秧', content: '城南巡查刚结束，云陵谷那边的频段已经稳定，街面很安静~', type: 'text', isInjected: true, injectedFloorId: 3 },
        { msgId: 'No.003', globalMsgId: 'pv_grp_2', timestamp: now - 1800e3, gameTime: '新历159年 6月15日 周一 20:59', isUser: false, senderName: '千咲', content: '我带了学院烘好的抹茶酥，待会儿分给大家尝尝。', type: 'text', isInjected: true, injectedFloorId: 3 },
        { msgId: 'No.004', globalMsgId: 'pv_grp_3', timestamp: now - 1600e3, gameTime: '新历159年 6月15日 周一 21:02', isUser: false, senderName: '爱弥斯', content: '好耶！那我点份冰奶昔边喝边听先约电台啦♪', type: 'text', isInjected: true, injectedFloorId: 3 },
        { msgId: 'No.005', globalMsgId: 'pv_grp_4', timestamp: now - 1400e3, gameTime: '新历159年 6月15日 周一 21:05', isUser: false, senderName: '守岸人', content: '黑海岸今晚潮声平缓，若茶席还有空位，我也想听听你们聊起今州近况。', type: 'text', isInjected: true, injectedFloorId: 3 },
        { msgId: 'No.006', globalMsgId: 'pv_grp_5', timestamp: now - 1300e3, gameTime: '新历159年 6月15日 周一 21:06', isUser: true, senderName: '漂泊者', content: '大家辛苦了，我这边茶已经沏好，位置都留着呢。', type: 'text', isInjected: true, injectedFloorId: 3 },
        {
          msgId: 'No.007',
          globalMsgId: 'pv_grp_6',
          timestamp: now - 1200e3,
          gameTime: '新历159年 6月15日 周一 21:08',
          isUser: false,
          senderName: '今汐',
          content: '[红包: 20000 贝币 | 4份 | lucky | 诸事顺遂，今夜茶歇同乐 | claimed]',
          type: 'redpacket',
          redpacket: {
            rpId: 'rp_pv_1',
            senderKey: '今汐',
            senderName: '今汐',
            fromUser: false,
            total: 20000,
            count: 4,
            mode: 'lucky',
            note: '诸事顺遂，今夜茶歇同乐',
            status: 'claimed',
            slots: [5800, 4200],
            claims: [
              { key: '秧秧', name: '秧秧', isUser: false, amount: 5900, time: '新历159年 6月15日 周一 21:09', ts: now - 1100e3 },
              { key: '爱弥斯', name: '爱弥斯', isUser: false, amount: 4100, time: '新历159年 6月15日 周一 21:10', ts: now - 1000e3 },
            ],
            pendingSchedule: [],
            screenPending: false,
            screenFailed: false,
            reacted: true,
          },
          isInjected: true,
          injectedFloorId: 3,
        },
        { msgId: 'No.008', globalMsgId: 'pv_grp_7', timestamp: now - 850e3, gameTime: '新历159年 6月15日 周一 21:16', isUser: false, senderName: '珂莱塔', content: '拉古那这边虽然隔着海，但祝各位今州茶歇愉快。', type: 'text', isInjected: true, injectedFloorId: 3 },
      ],
    },
    fx_wallet_ledger: [
      { id: 'wl_1', time: '新历159年 6月15日 周一 20:50', ts: now - 2200e3, delta: -2000, balanceAfter: 285000, summary: '转账给守岸人(带一份今州桂花糕)', category: 'transfer_out', counterpart: '守岸人', refId: 'tx_pv_out_1' },
      { id: 'wl_2', time: '新历159年 6月15日 周一 19:20', ts: now - 7200e3, delta: 45000, balanceAfter: 287000, summary: '委托结清 #JZ-108 夜巡声骸信号校准', category: 'bounty_reward', counterpart: '秧秧', refId: 'JZ-108' },
      { id: 'wl_3', time: '新历159年 6月14日 周日 17:10', ts: now - 90000e3, delta: -6800, balanceAfter: 242000, summary: '攀花饭馆聚餐分摊', category: 'transfer_out', counterpart: '炽霞', refId: 'tx_pv_hist_1' },
    ],
    unlocked_cg: {
      '守岸人/默认/SFW': { 通用: true, 开心: true, 害羞: true, 惊讶: true },
      '守岸人/默认/NSFW': { 亲吻: true },
      '今汐/默认/SFW': { 通用: true, 开心: true, 得意: true, 害羞: true },
      '今汐/桃夭灼灼服饰/SFW': { 通用: true, 开心: true },
      '爱弥斯/默认/SFW': { 通用: true, 开心: true, 得意: true },
      '长离/默认/SFW': { 通用: true, 得意: true },
      '椿/默认/SFW': { 通用: true, 战斗: true },
      '珂莱塔/默认/SFW': { 通用: true, 得意: true },
      '秧秧/默认/SFW': { 通用: true, 开心: true },
      '千咲/默认/SFW': { 通用: true, 害羞: true },
    },
    fx_moments: {
      unreadCount: 2,
      latestUnreadAuthor: '爱弥斯',
      checkedTickets: [],
      notifications: [
        { id: 'mn_1', postId: 'mom_pv_1', actor: '守岸人', kind: 'like', text: '赞了你的动态', postPreview: '今州城晚风', time: '新历159年 6月15日 周一 21:20', read: false },
      ],
      posts: [
        {
          id: 'mom_pv_1',
          author: '__PLAYER__',
          text: '刚到今州城茶室，茶香正好，今晚适合慢下来歇一歇。',
          place: '今州城 · 茶室',
          regionTag: '今州',
          imageId: '',
          scene: '灯影斜照下的今州竹窗木桌与两盏冒着微热清气的春茶',
          time: '新历159年 6月15日 周一 21:00',
          timestamp: now - 1800e3,
          floorId: 3,
          audience: ['守岸人', '今汐', '秧秧', '爱弥斯'],
          excludeFromMainline: false,
          likes: ['守岸人', '今汐', '秧秧'],
          comments: [
            { id: 'mc_1', author: '今汐', replyTo: '', text: '刚从边庭出来，正巧带了攀花送来的茶点。', time: '新历159年 6月15日 周一 21:05', timestamp: now - 1500e3 },
            { id: 'mc_2', author: '秧秧', replyTo: '今汐', text: '我也快结束晚班巡防了，祝两位茶歇愉快~', time: '新历159年 6月15日 周一 21:08', timestamp: now - 1300e3 },
          ],
        },
        {
          id: 'mom_pv_2',
          author: '爱弥斯',
          text: '星炬天台今晚的风声特别清亮，录到一段很适合写进副歌的和弦！[表情: 咕咕河豚-wink]',
          place: '星炬学院天台',
          regionTag: '拉海洛',
          imageId: '',
          scene: '冰原星空下挂着淡紫余晖的星炬学院天台栏杆与便携合成器',
          time: '新历159年 6月15日 周一 20:15',
          timestamp: now - 4500e3,
          floorId: 3,
          audience: ['千咲', '琳奈', '莫宁'],
          excludeFromMainline: false,
          likes: ['千咲', '琳奈'],
          comments: [
            { id: 'mc_3', author: '千咲', replyTo: '', text: '别吹太久夜风，记得带上外套。', time: '新历159年 6月15日 周一 20:22', timestamp: now - 4100e3 },
          ],
        },
        {
          id: 'mom_pv_3',
          author: '珂莱塔',
          text: '拉古那老宅的拍卖清单整理完毕，难得有一晚空闲品尝手冲浓缩。',
          place: '拉古那 · 莫塔里宅邸',
          regionTag: '拉古那',
          imageId: '',
          scene: '大理石窗台旁摆着鎏金瓷杯与火漆封缄请柬的拉古那夜色',
          time: '新历159年 6月15日 周一 18:40',
          timestamp: now - 10200e3,
          floorId: 3,
          audience: ['菲比', '赞妮'],
          excludeFromMainline: false,
          likes: ['赞妮', '菲比'],
          comments: [
            { id: 'mc_4', author: '赞妮', replyTo: '', text: '能准点收工已经很奢侈了，今晚我也喝一杯。', time: '新历159年 6月15日 周一 18:55', timestamp: now - 9300e3 },
          ],
        },
        {
          id: 'mom_pv_4',
          author: '今汐',
          text: '今日今州多云微凉，城南新换上的灯笼在暮色里透着温和的光，愿诸位归途顺遂。',
          place: '今州城 · 边庭长廊',
          regionTag: '今州',
          imageId: '',
          scene: '暮色多云映衬下挂满暖色纸灯的今州边庭飞檐与青石长廊',
          time: '新历159年 6月15日 周一 17:45',
          timestamp: now - 13500e3,
          floorId: 3,
          audience: ['漂泊者', '长离', '秧秧', '炽霞'],
          excludeFromMainline: false,
          likes: ['长离', '秧秧', '炽霞'],
          comments: [
            { id: 'mc_5', author: '长离', replyTo: '', text: '灯影衬得边庭静谧许多，令尹今夜也不必太晚歇息。', time: '新历159年 6月15日 周一 17:58', timestamp: now - 12700e3 },
          ],
        },
        {
          id: 'mom_pv_5',
          author: '守岸人',
          text: '花房的潮汐莲今晚比往日多绽开两瓣，记下这一刻的频率留给你回来时看。',
          place: '黑海岸 · 泰缇斯花房',
          regionTag: '黑海岸',
          imageId: '',
          scene: '幽蓝星光洒落玻璃穹顶、水池边盛放微光花瓣的黑海岸花房',
          time: '新历159年 6月15日 周一 16:30',
          timestamp: now - 18000e3,
          floorId: 3,
          audience: ['漂泊者', '安可', '椿'],
          excludeFromMainline: false,
          likes: ['安可', '今汐'],
          comments: [
            { id: 'mc_6', author: '安可', replyTo: '', text: '哇！明天安可也要带羊毛来花房画画！', time: '新历159年 6月15日 周一 16:45', timestamp: now - 17100e3 },
          ],
        },
      ],
    },
    fx_forum: {
      persona: { nickname: '今州散步中', ipMode: 'auto', manualIp: '' },
      unreadCount: 2,
      unreadByForum: { huanglong: 1, rinascita: 0, lahai: 1, blackshores: 0 },
      hotWords: {
        huanglong: ['攀花新品', '今州冒菜', '夜归巡防'],
        rinascita: ['狂欢节巡游', '玛格烈特', '贡多拉'],
        lahai: ['科考摩托', '飞行雪绒', '星炬食堂'],
        blackshores: ['泰缇斯调律', '花房夜灯', '信标校准'],
      },
      checkedTickets: [],
      notifications: [],
      pendingSeeds: [],
      revealedMasks: {},
      guessCooldowns: {},
      posts: [
        {
          id: 'frm_pv_1',
          forum: 'huanglong',
          title: '攀花饭馆今晚新上的酥炸小排和喜凌茶怎么搭配最绝？',
          author: '路过的巡尉',
          roleKey: '',
          ip: '今州',
          text: '刚结束巡查去攀花那边吃夜宵，听说老板娘新试了微辣椒盐版本的小排，配冰喜凌茶真的能解腻吗？求今州本地老饕测评！',
          place: '今州城 · 攀花饭馆',
          scene: '灯火通明的攀花饭馆木桌，一盘刚出锅金黄酥香的小排配青瓷茶碗',
          time: '新历159年 6月15日 周一 20:45',
          timestamp: now - 2700e3,
          likes: 42,
          replies: [
            {
              id: 'fr_1',
              floor: 2,
              author: '夜巡干饭王',
              roleKey: '炽霞',
              ip: '今州',
              text: '亲测超绝！！一定要加双份脆辣蒜酥，再配半糖冰茶一口闷，瞬间回血 [表情: 咕咕河豚-庆祝]',
              time: '新历159年 6月15日 周一 20:50',
              likes: 18,
              subs: [
                { id: 'fs_1', author: '天工加班人', roleKey: '', replyTo: '夜巡干饭王', ip: '今州', text: '这语气太熟悉了吧，巡尉姐姐又偷偷抢到第一锅了？', time: '新历159年 6月15日 周一 20:52', likes: 9 },
                { id: 'fs_2', author: '夜巡干饭王', roleKey: '炽霞', replyTo: '天工加班人', ip: '今州', text: '咳咳，路过顺便检查街头食品安全而已！', time: '新历159年 6月15日 周一 20:54', likes: 12 },
              ],
            },
            {
              id: 'fr_2',
              floor: 3,
              author: '边庭饮茶客',
              roleKey: '',
              ip: '今州',
              text: '热茶其实更衬香味，今州夜间微凉，少冰或温饮都不错。',
              time: '新历159年 6月15日 周一 21:00',
              likes: 7,
              subs: [],
            },
          ],
        },
        {
          id: 'frm_pv_2',
          forum: 'rinascita',
          title: '拉古那水岸夜间贡多拉观赏位避坑指南（个人向）',
          author: '贡多拉乘客',
          roleKey: '',
          ip: '拉古那',
          text: '银行街南侧的拱桥视角最开阔，晚上九点半之后彩灯倒影刚好铺满水渠，基本不用挤广场正中。',
          place: '',
          scene: '',
          time: '新历159年 6月15日 周一 19:20',
          timestamp: now - 7800e3,
          likes: 31,
          replies: [
            {
              id: 'fr_3',
              floor: 2,
              author: '莫塔里夜游客',
              roleKey: '',
              ip: '拉古那',
              text: '补充一条，顺路在玛格烈特外带一份热海皇梨披萨边走边吃体验翻倍。',
              time: '新历159年 6月15日 周一 19:35',
              likes: 11,
              subs: [],
            },
          ],
        },
        {
          id: 'frm_pv_3',
          forum: 'lahai',
          title: '罗伊冰原科考摩托低温启动预热多久比较稳？',
          author: '星炬赶早八',
          roleKey: '',
          ip: '星炬学院',
          text: '明天一早要去坠剑湖周边采样本，怕冰原晨风太冷直接打不着火，有没有经常跑外勤的同学给个准数？',
          place: '',
          scene: '',
          time: '新历159年 6月15日 周一 20:10',
          timestamp: now - 4800e3,
          likes: 27,
          replies: [
            {
              id: 'fr_4',
              floor: 2,
              author: '百日摩托练习生',
              roleKey: '琳奈',
              ip: '星炬学院',
              text: '先通电预热两分钟听清涡轮稳声再拧油门！顺便记得把防滑胎压调低半格~',
              time: '新历159年 6月15日 周一 20:18',
              likes: 15,
              subs: [
                { id: 'fs_3', author: '星炬赶早八', roleKey: '', replyTo: '百日摩托练习生', ip: '星炬学院', text: '收到！谢谢前辈经验分享。', time: '新历159年 6月15日 周一 20:21', likes: 4 },
              ],
            },
          ],
        },
        {
          id: 'frm_pv_4',
          forum: 'blackshores',
          title: '【内部记录】花房夜间声骸频率稳定，欢迎随时来散步',
          author: '黑海岸值班员',
          roleKey: '',
          ip: '黑海岸',
          text: '泰缇斯第三环路的灯带已经换成了柔和暖白光，今晚没有安排加测，想吹吹海风的成员可直接走花房侧门。',
          place: '',
          scene: '',
          time: '新历159年 6月15日 周一 21:05',
          timestamp: now - 1500e3,
          likes: 19,
          replies: [
            {
              id: 'fr_5',
              floor: 2,
              author: '咩咩侦探',
              roleKey: '安可',
              ip: '黑海岸',
              text: '太好了！安可今天要在长椅上数海浪边的萤火虫 [表情: 咕咕河豚-冒泡]',
              time: '新历159年 6月15日 周一 21:11',
              likes: 8,
              subs: [],
            },
          ],
        },
        {
          id: 'frm_pv_5',
          forum: 'huanglong',
          title: '今州城南茶馆二楼靠窗位是不是最适合雨前听风发呆？',
          author: '乘霄茶客',
          roleKey: '',
          ip: '今州',
          text: '今天云层压得低低的，在二楼点一壶喜凌春茶看街上灯笼一盏盏亮起来，配终端里的先约电台简直不想走了。',
          place: '今州城 · 今汐茶馆',
          scene: '多云暮色下的今州木窗茶座与远方错落亮起的灯火街巷',
          time: '新历159年 6月15日 周一 21:18',
          timestamp: now - 720e3,
          likes: 24,
          replies: [
            {
              id: 'fr_6',
              floor: 2,
              author: '清茶对弈',
              roleKey: '长离',
              ip: '今州',
              text: '二楼东侧第二张案几采光最好，若配一碟桂花糕，坐上一晚也不腻。',
              time: '新历159年 6月15日 周一 21:22',
              likes: 14,
              subs: [
                { id: 'fs_4', author: '乘霄茶客', roleKey: '', replyTo: '清茶对弈', ip: '今州', text: '行家！下次就按这个位置点单！', time: '新历159年 6月15日 周一 21:25', likes: 5 },
              ],
            },
          ],
        },
      ],
    },
    fx_bounties: {
      lastLocation: '瑝珑 · 今州城',
      lastRegionId: 'huanglong',
      lastOptionId: 'jinzhou',
      lastRefreshedAt: now - 1200e3,
      notices: [
        '近期今州城外云陵谷夜间偶有轻度潮汐残响波动，过往共鸣者请注意声骸终端预警提示。',
      ],
      items: [
        {
          id: 'JZ-201',
          regionId: 'huanglong',
          regionName: '瑝珑',
          location: '今州城 · 华胥研究院东侧库房',
          title: '核对丢失的古旧声纹拓片',
          issuerName: '今汐',
          issuerType: 'known',
          issuerCharKey: '今汐',
          spoilerGuard: false,
          summary: '库房搬迁时遗落了一匣记载乘霄古律的声纹拓片，据报曾在城南旧书摊流转，请代为寻回并核对完整度。',
          delivery: '寻回拓片后向今汐或终端确认交付',
          reward: 85000,
          bonusItems: [{ target: 'inventory', name: '乘霄清茶礼盒', category: '消耗品', qty: 1, desc: '凝神静气的今州贡茶' }],
          outline: {
            truth: '拓片被书摊摊主误当作古乐谱夹在旧琴谱箱中，被一位爱古风的小画师顺手借走临摹。',
            stages: [
              { step: 1, name: '旧摊问询', goal: '向城南书摊打听琴谱箱的去向' },
              { step: 2, name: '追查借主', goal: '顺藤摸瓜找到借走拓片箱的摊客' },
              { step: 3, name: '比对验真', goal: '对照终端波形确认拓片未受潮损' },
              { step: 4, name: '稳妥归还', goal: '留一份影印给借阅者并将原件送回边庭' },
            ],
          },
          status: 'available',
          createdAt: '新历159年 6月15日 周一 20:00',
          acceptedAt: '',
        },
        {
          id: 'JZ-202',
          regionId: 'huanglong',
          regionName: '瑝珑',
          location: '今州城外 · 云陵谷石阶',
          title: '清理误入商道的残象余波',
          issuerName: '秧秧',
          issuerType: 'known',
          issuerCharKey: '秧秧',
          spoilerGuard: false,
          summary: '夜间商队反映云陵谷南坡偶尔回荡失谐风鸣，虽然尚未出现大型残象，但请先去勘察频段并安抚受惊的驮兽。',
          delivery: '确认路段平稳后回信告知秧秧',
          reward: 62000,
          bonusItems: [],
          outline: {
            truth: '一处风蚀共鸣石柱因连日雨露轻微错位，产生了类似残象的低鸣。',
            stages: [
              { step: 1, name: '抵坡听风', goal: '在云陵谷石阶定位异常共振点' },
              { step: 2, name: '疏导风道', goal: '清理堵在石隙间的落枝与碎石' },
              { step: 3, name: '平复频率', goal: '用共鸣器轻敲石柱校准余音' },
              { step: 4, name: '安抚商队', goal: '确认道路恢复通畅并报平安' },
            ],
          },
          status: 'active',
          createdAt: '新历159年 6月15日 周一 19:10',
          acceptedAt: '新历159年 6月15日 周一 19:30',
        },
        {
          id: 'BS-104',
          regionId: 'blackshores',
          regionName: '黑海岸',
          location: '黑海岸 · 移转异象所外廊',
          title: '校准三号信标的潮汐偏移',
          issuerName: '守岸人',
          issuerType: 'known',
          issuerCharKey: '守岸人',
          spoilerGuard: false,
          summary: '夜间海潮上涨令三号信标产生微小频偏，相关数据已采集完毕，请前往领取委托报酬。',
          delivery: '终端核销领取托管赏金',
          reward: 95000,
          bonusItems: [{ target: 'inventory', name: '潮汐谐振晶片', category: '材料', qty: 2, desc: '黑海岸高精度调律耗材' }],
          outline: {
            truth: '海底洋流改道导致短暂的频率漂移，校准后即恢复稳定。',
            stages: [
              { step: 1, name: '读取基线', goal: '记录三号信标当前漂移参数' },
              { step: 2, name: '重新同步', goal: '接入泰缇斯校准脉冲' },
              { step: 3, name: '复核余波', goal: '观察半小时内无二次偏差' },
              { step: 4, name: '归档结单', goal: '向守岸人回报校准完成' },
            ],
          },
          status: 'ready_to_claim',
          createdAt: '新历159年 6月15日 周一 18:00',
          acceptedAt: '新历159年 6月15日 周一 18:10',
          completedNote: '信标频率已恢复零误差，可直接领取报酬',
        },
        {
          id: 'JZ-108',
          regionId: 'huanglong',
          regionName: '瑝珑',
          location: '今州城 · 城南驿站',
          title: '夜巡声骸信号校准',
          issuerName: '秧秧',
          issuerType: 'known',
          issuerCharKey: '秧秧',
          spoilerGuard: false,
          summary: '协助夜归巡防队完成城南三座监测信标的夜间频段比对。',
          delivery: '已完成核验交付',
          reward: 45000,
          bonusItems: [],
          outline: {
            truth: '例行巡防校准任务，全城节点频谱均已归正。',
            stages: [
              { step: 1, name: '东门检测', goal: '采集第一组基准波形' },
              { step: 2, name: '南桥复校', goal: '同步城南驿站中继器' },
              { step: 3, name: '归档交付', goal: '提交夜巡汇总清单' },
            ],
          },
          status: 'completed',
          createdAt: '新历159年 6月15日 周一 17:00',
          acceptedAt: '新历159年 6月15日 周一 17:15',
          completedAt: '新历159年 6月15日 周一 19:20',
          completedNote: '三座信标全部同步完成',
        },
        {
          id: 'RN-305',
          regionId: 'rinascita',
          regionName: '黎那汐塔',
          location: '拉古那 · 银行街拱桥',
          title: '护送莫塔里拍卖图录至金库侧门',
          issuerName: '赞妮',
          issuerType: 'known',
          issuerCharKey: '赞妮',
          spoilerGuard: false,
          summary: '狂欢节临近导致河岸游船拥堵，需要将一份火漆封缄的藏品清单准时送达银行街金库值班室。',
          delivery: '交予金库前台并由赞妮复核',
          reward: 78000,
          bonusItems: [{ target: 'inventory', name: '拉古那浓缩豆', category: '消耗品', qty: 1, desc: '香气醇厚的提神手冲豆' }],
          outline: {
            truth: '普通高保密加急递送，沿途需绕行广场巡游人流。',
            stages: [
              { step: 1, name: '核对封缄', goal: '确认火漆印完好无损' },
              { step: 2, name: '避开拥堵', goal: '走南侧拱桥水巷快速通行' },
              { step: 3, name: '签收归档', goal: '向赞妮完成交接' },
            ],
          },
          status: 'available',
          createdAt: '新历159年 6月15日 周一 19:40',
          acceptedAt: '',
        },
        {
          id: 'LH-402',
          regionId: 'lahai',
          regionName: '拉海洛',
          location: '罗伊冰原 · 星炬学院外环道',
          title: '回收冰原测候站离线数据芯',
          issuerName: '莫宁',
          issuerType: 'known',
          issuerCharKey: '莫宁',
          spoilerGuard: false,
          summary: '三号测候站因低温风雪中断自动回传，请协助前往外环道取回今日气象记录芯片。',
          delivery: '带回星炬实验室交予莫宁',
          reward: 68000,
          bonusItems: [],
          outline: {
            truth: '防冻密封圈结霜导致无线天线暂停工作，数据芯本身完好。',
            stages: [
              { step: 1, name: '抵达测候站', goal: '沿科考车辙定位三号站' },
              { step: 2, name: '取芯复机', goal: '更换备用防冻电池并取出芯片' },
              { step: 3, name: '回校交付', goal: '上传完整气象曲线' },
            ],
          },
          status: 'available',
          createdAt: '新历159年 6月15日 周一 18:50',
          acceptedAt: '',
        },
      ],
    },
    fx_oracle_logs: [
      {
        id: 'ora_pv_u1',
        role: 'user',
        mode: 'chat',
        ts: now - 1000e3,
        text: '帮我梳理一下当前场景氛围和接下来的对话切入点。',
      },
      {
        id: 'ora_pv_a1',
        role: 'oracle',
        mode: 'chat',
        auto: false,
        personaId: 'leviathan',
        ts: now - 980e3,
        floorId: 4,
        fedSummary: '自动 ±1（2 条）',
        reply:
          '潮声已为你收敛成清晰的脉络，漂泊者。\n\n### 当前局势核对\n- **场景位置**：当前正处于后日谈阶段的「今州日常 / 黑海岸守望」过渡时刻，守岸人与今汐均对你的近况保持关注。\n- **互动契机**：守岸人刚在飞讯转来茶点费用并提起夜晚的旋律，而今州群聊里也有未拆开的茶歇红包。\n\n### 下一步建议\n你可以顺势回应守岸人的频率感慨，或先打开飞讯领完红包再接续日常剧情。',
        patch: { found: false, doubleBlock: false, ops: [], dropped: [], applied: false },
        suggestions: [
          {
            title: '顺势回应守岸人',
            text: '“泰缇斯的夜风听起来很安宁。点开先约电台挑一首轻柔些的曲子，陪你听完这一程吧。”',
          },
          {
            title: '赴今汐茶室之约',
            text: '我端起茶盏轻抿一口，目光望向窗外亮起的街灯：“忙完今日份公文，难得这样安静坐下来喝杯茶。”',
          },
        ],
      },
    ],
    fx_oracle_chat_meta: { lastAutoFloor: 4, hasUnread: true },
  };

  const MOCK_WORLDBOOK = [
    {
      uid: 'wb_story_v10_p1',
      name: '✍️v1.0 P1：城南阳光与茶香',
      enabled: true,
      content:
        '[章节核心目标]\n在今州城茶室歇脚休整，与熟识的伙伴自然交流。\n[章节前置状态]\n- 所在地点：瑝珑 · 今州城今汐茶馆\n:: 主线事件 茶室小憩 ::\n> 事件概况：\n- 与今汐在茶馆闲话日常\n- 通过终端与各区伙伴保持联络\n[章节终止条件]\n完成茶歇并决定下一步行程。',
    },
    {
      uid: 'wb_story_v13_p2',
      name: '✍️v1.3 P2：泰缇斯长廊的雨声',
      enabled: true,
      content:
        '[章节核心目标]\n在黑海岸陪伴守岸人校准星图仪与潮汐余波。\n[章节前置状态]\n- 所在地点：黑海岸 · 泰缇斯枢纽长廊\n:: 主线事件 夜雨听潮 ::\n> 事件概况：\n- 守岸人感知潮汐频率变化\n- 两人于长廊听雨叙旧\n[章节终止条件]\n频率校准稳固后离开长廊。',
    },
    {
      uid: 'wb_pro_shorekeeper',
      name: '[Pro] 守岸人',
      enabled: true,
      content: '守岸人：黑海岸的守护者与中枢代行者，语气温柔克制却深情坚定。',
    },
    {
      uid: 'wb_status_anchor',
      name: '00_📌[默认]状态栏',
      enabled: true,
      content: '<status_current_variable>\n当前处于离线预览仿真环境。\n</status_current_variable>',
    },
    {
      uid: 'wb_secret_1',
      name: '世界观秘密设定',
      enabled: false,
      content: '[WORLDBOOK_SENTINEL_SECRET] 严禁透传至电台自动配乐 Prompt 的世界书机密正文。',
    },
  ];

  return {
    ROLES_TEMPLATE,
    FEMALE_ROLES_TEMPLATE,
    INITIAL_FLOORS,
    INITIAL_CHAT_VARS,
    MOCK_WORLDBOOK,
  };
}

/**
 * 自包含的离线确定性 AI 响应器（通过 .toString() 注入预览页面浏览器宿主）
 * @param {any} config
 * @param {{ sceneLabel: string, chatFloorsCount: number }} ctx
 */
export function buildMockAiResponse(config, ctx) {
  const ordered = Array.isArray(config?.ordered_prompts) ? config.ordered_prompts : [];
  const promptTexts = ordered
    .map((m) => (typeof m === 'string' ? m : String(m?.content || '')))
    .join('\n');
  const userInput = String(config?.user_input || '');
  const fullText = `${userInput}\n${promptTexts}`;

  const extractPromptJson = (src) => {
    const start = src.indexOf('{');
    if (start < 0) return null;
    try {
      return JSON.parse(src.slice(start));
    } catch {
      return null;
    }
  };

  if (fullText.includes('【可选曲库')) {
    const catIdx = fullText.indexOf('【可选曲库');
    const slice = catIdx >= 0 ? fullText.slice(catIdx) : fullText;
    const ids = [];
    for (const m of slice.matchAll(/^([A-Za-z0-9_-]{2,24})\s*\|\s*([^\n|]+)/gm)) {
      const id = m[1].trim();
      if (id.toUpperCase() !== 'ID') ids.push({ id, title: m[2].trim() });
    }
    const pick = ids[(ctx?.chatFloorsCount || 0) % Math.max(1, ids.length)] || { id: '02_005' };
    return JSON.stringify({ trackId: pick.id, reason: '契合当前场景：' + (ctx?.sceneLabel || '日常') });
  }

  if (fullText.includes('【后台状态核验】') || fullText.includes('ALL_AVAILABLE')) {
    return 'ALL_AVAILABLE';
  }

  if (fullText.includes('总结聊天记录')) {
    return '双方就近况、茶歇与巡防日常进行了简短温和的联络。';
  }

  if (fullText.includes('MOMENTS_COMMENTS')) {
    const payload = extractPromptJson(userInput) || {};
    const pool = Array.isArray(payload['可发言的精确姓名']) ? payload['可发言的精确姓名'] : ['守岸人', '今汐'];
    const postAuthor = payload['当前动态与已有评论']?.author || '';
    const actor = pool.find((n) => n !== postAuthor) || pool[0] || '守岸人';
    return JSON.stringify({
      likes: [actor],
      comments: [{ author: actor, replyTo: '', text: '今天这边的风也挺舒服的，忙完记得早点歇息。' }],
    });
  }

  if (fullText.includes('MOMENTS_POSTS')) {
    const payload = extractPromptJson(userInput) || {};
    const allowList = payload['允许发帖的精确姓名'] || payload['可发言的精确姓名'] || ['守岸人', '今汐'];
    const allPool = payload['可发言的精确姓名'] || allowList;
    const author = allowList[0] || '守岸人';
    const liker = allPool.find((n) => n !== author) || '';
    return JSON.stringify({
      posts: [
        {
          author,
          minutesAgo: 8,
          text: '刚走完一趟短途巡回，街角灯笼刚好点亮，夜色比预想的还要安宁。',
          scene: '灯影温柔的石阶巷道与微凉夜风',
          place: '今州城',
          likes: liker ? [liker] : [],
          comments: liker ? [{ author: liker, replyTo: '', text: '晚上记得添件外套哦。' }] : [],
        },
      ],
    });
  }

  if (fullText.includes('FORUM_POST_REPLIES')) {
    const payload = extractPromptJson(userInput) || {};
    const fInfo = payload['本次可用论坛列表']?.[0] || { id: 'huanglong', 可选属地示例: ['今州'] };
    const ip = fInfo['可选属地示例']?.[0] || '今州';
    return JSON.stringify({
      elapsedMinutes: 2,
      addLikes: 9,
      likeFloors: [],
      likeSubs: [],
      newFloors: [
        { author: '城南茶客', roleKey: '', ip, text: '刚刷到就点进来了，说得很有画面感！', likes: 4, subs: [] },
        { author: '夜归值班生', roleKey: '', ip, text: '同感，今晚这边确实特别安静适合歇脚。', likes: 2, subs: [] },
      ],
    });
  }

  if (fullText.includes('FORUM_THREAD_CONTINUE')) {
    const payload = extractPromptJson(userInput) || {};
    const post = payload['当前帖子与已有楼层'] || {};
    const fInfo = payload['本次可用论坛列表']?.[0] || { 可选属地示例: ['今州'] };
    const ip = fInfo['可选属地示例']?.[0] || '今州';
    const lastFl = Array.isArray(post.replies) && post.replies.length ? post.replies[post.replies.length - 1] : null;
    return JSON.stringify({
      elapsedMinutes: 2,
      addLikes: 4,
      likeFloors: lastFl ? [{ floorId: lastFl.floorId, add: 2 }] : [],
      likeSubs: [],
      appendSubs: lastFl
        ? [{ floorId: lastFl.floorId, author: '路过吃瓜人', roleKey: '', replyTo: lastFl.author, ip, text: '赞同这层，刚刚路过确实也是这样！', likes: 2 }]
        : [],
      newFloors: [{ author: '今州夜巡员', roleKey: '', ip, text: '顺手马克一下，回头也去看看。', likes: 3, subs: [] }],
    });
  }

  if (fullText.includes('FORUM_FEED')) {
    const payload = extractPromptJson(userInput) || {};
    const forums = Array.isArray(payload['本次可用论坛列表']) && payload['本次可用论坛列表'].length
      ? payload['本次可用论坛列表']
      : [{ id: 'huanglong', 可选属地示例: ['今州'] }];
    const posts = forums.slice(0, 2).map((f, idx) => {
      const ip = f['可选属地示例']?.[0] || '今州';
      return {
        forum: f.id,
        minutesAgo: 20 + idx * 90,
        title: idx === 0 ? '今晚夜风好舒服，有没有同城还在逛街的？' : '实测声骸终端夜间续航比上月更稳了',
        author: idx === 0 ? '晴空散步客' : '调律学徒',
        roleKey: '',
        ip,
        text: idx === 0 ? '刚买了一杯热饮慢慢走回家，顺手拍了下路边的灯影。' : '连续跑了一整天图文浏览和电台播放，电量几乎没掉。',
        place: ip,
        scene: idx === 0 ? '柔和暖光照亮的石板街道与灯笼影' : '',
        likes: 18 + idx * 6,
        replies: [
          { author: '巷口茶摊老板', roleKey: '', ip, text: '欢迎来喝一杯热茶再走~', likes: 5, subs: [] },
        ],
      };
    });
    const hotWords = {};
    forums.forEach((f) => { hotWords[f.id] = ['夜间散步', '终端新讯', '风物分享']; });
    return JSON.stringify({ posts, hotWords });
  }

  if (fullText.includes('地区公告板委托')) {
    const locMatch = userInput.match(/目标地点：([^\n（]+)/);
    const loc = locMatch ? locMatch[1].trim() : '今州城';
    return JSON.stringify({
      notices: [`${loc}近期交通平稳，商旅往来络绎不绝。`],
      bounties: [
        {
          title: '协助校验北门声骸信标',
          issuerName: '今州商行联络员',
          issuerKey: '',
          location: loc + ' · 北门石桥',
          summary: '商队马车经过石桥时偶发声骸终端微弱杂音，需要共鸣者前去查看频段干扰源并做简单清理。',
          delivery: '完成校准后在终端提交结果即可',
          reward: 72000,
          bonusItems: [{ target: 'inventory', name: '精致能量饮料', category: '消耗品', qty: 2, desc: '快速恢复精神' }],
          outline: {
            truth: '石桥下潮湿积水反射了旧航标残留频率。',
            stages: [
              { step: 1, name: '勘察桥面', goal: '测试杂音最明显的路段' },
              { step: 2, name: '定位旧标', goal: '在桥墩下方发现半埋的旧信标' },
              { step: 3, name: '消磁重置', goal: '切断残留电源并校准主频' },
              { step: 4, name: '回报商行', goal: '确认通车无误后结单领赏' },
            ],
          },
        },
        {
          title: '护送夜班药材箱至拾方药房',
          issuerName: '白芷',
          issuerKey: '白芷',
          location: loc + ' · 拾方药房',
          summary: '一批低温保存的草药刚刚运抵城外驿站，需要稳妥转交到药房冷柜中。',
          delivery: '送达拾方药房并签收',
          reward: 58000,
          bonusItems: [],
          outline: {
            truth: '普通紧急冷链护送任务，沿途偶遇好奇的流浪声骸。',
            stages: [
              { step: 1, name: '清点药箱', goal: '核对封条与温控指示' },
              { step: 2, name: '穿过南街', goal: '避开热闹夜市稳步前行' },
              { step: 3, name: '稳妥交付', goal: '交由白芷入库归档' },
            ],
          },
        },
      ],
    });
  }

  if (fullText.includes('故事神鱼变量诊断格式锁定')) {
    return (
      '### 变量核查结论\n- 当前时间、贝币余额、好感度三轴及后日谈标记均与仿真场景一致，未发现明显缺漏。\n\n' +
      '<UpdateVariable><Analysis>变量结构核对无误，无需修改。</Analysis><JSONPatch>[]</JSONPatch></UpdateVariable>'
    );
  }

  if (fullText.includes('故事神鱼剧情') || fullText.includes('回答系统提示中的 3 个问题')) {
    return (
      '### 剧情巡检分析\n1. **当前进度**：主线平稳停驻于当前章节，未发现大幅跑偏。\n2. **角色状态**：在场伙伴情感与互动自然连贯。\n3. **后续建议**：可自由触发日常闲谈或承接地区委托推进。\n\n' +
      '<OracleSuggestions>[{"title":"延续日常闲谈","text":"“今夜难得这么清静，要不要再续一盏热茶？”"}]</OracleSuggestions>'
    );
  }

  if (fullText.includes('故事神鱼格式锁定') || fullText.includes('故事神鱼')) {
    return (
      '潮声已为你梳拢完毕，漂泊者。\n\n当前场景节奏平稳，飞讯联系、地区委托与先约电台均处于正常联动状态。\n\n' +
      '<OracleSuggestions>[{"title":"顺势推进对话","text":"“我正好刷到了刚刚的新消息，咱们边听歌边聊吧。”"}]</OracleSuggestions>'
    );
  }

  if (fullText.includes('飞讯群聊接续回复')) {
    const spM = userInput.match(/身份是【([^】]+)】/);
    const speaker = spM ? spM[1] : '秧秧';
    return `<sms>${speaker}这边收到啦，等会儿碰头一起喝茶~</sms>\n<elapsed>1</elapsed>`;
  }

  // 默认：飞讯私聊回复（含自动收款标签支持）
  const charM = userInput.match(/你现在是([^\s，,]+)/);
  const charName = charM ? charM[1] : '守岸人';
  const txMatch = userInput.match(/<tx_act id="([^"]+)" action="accept"\/>/);
  const txTag = txMatch ? `\n<tx_act id="${txMatch[1]}" action="accept"/>` : '';
  const replyLine = txMatch
    ? `那我就不客气地收下啦，谢谢你的心意。`
    : `嗯，${charName}刚收到你的消息，今晚的频率听起来很安心。`;
  return `<sms>${replyLine}</sms>${txTag}\n<elapsed>1</elapsed>\n<rel fav="1" trust="0" intimacy="0"/>`;
}
