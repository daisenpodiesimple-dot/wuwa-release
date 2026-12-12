import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';

registerHooks({
  load: (u, c, n) => (!u.endsWith('.html') && !u.endsWith('.css')
    ? n(u, c)
    : { format: 'module', shortCircuit: true, source: `export default ${JSON.stringify(fs.readFileSync(fileURLToPath(u), 'utf8'))};` }),
});

const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const env = { chatVars: {}, globalVars: {}, mvuData: null, playerName: '漂泊者' };
const prevGlobals = {};

let momentsStore, momentsPlanner, momentsPrompts, composeAclUi;
let shareModal, composerDraft, composerTokens, aiGen, forumStore, mediaRender;

before(async () => {
  for (const k of ['SillyTavern', 'TavernHelper', 'Mvu', 'getVariables', 'insertOrAssignVariables', 'getLastMessageId']) {
    prevGlobals[k] = globalThis[k];
  }
  globalThis.SillyTavern = { getContext: () => ({ name1: env.playerName }) };
  globalThis.getVariables = ({ type } = {}) => (type === 'global' ? env.globalVars : env.chatVars);
  globalThis.insertOrAssignVariables = async (patch, { type } = {}) => {
    Object.assign(type === 'global' ? env.globalVars : env.chatVars, clone(patch));
  };
  globalThis.getLastMessageId = () => 18;
  globalThis.TavernHelper = {
    getVariables: globalThis.getVariables,
    insertOrAssignVariables: globalThis.insertOrAssignVariables,
    getLastMessageId: globalThis.getLastMessageId,
  };
  globalThis.Mvu = { getMvuData: () => ({ stat_data: env.mvuData }) };

  momentsStore = await import('../packages/terminal/core/moments-store.js');
  momentsPlanner = await import('../packages/terminal/core/moments-planner.js');
  momentsPrompts = await import('../packages/terminal/data/moments-prompts.js');
  composeAclUi = await import('../packages/terminal/ui/moments-compose-acl-ui.js');
  shareModal = await import('../packages/terminal/ui/chat-share-modal.js');
  composerDraft = await import('../packages/terminal/ui/composer-draft.js');
  composerTokens = await import('../packages/terminal/ui/composer-tokens.js');
  aiGen = await import('../packages/terminal/core/ai-generate.js');
  forumStore = await import('../packages/terminal/core/forum-store.js');
  mediaRender = await import('../packages/terminal/ui/chat-media-render.js');
});

after(() => {
  for (const [k, v] of Object.entries(prevGlobals)) {
    if (v === undefined) delete globalThis[k];
    else globalThis[k] = v;
  }
});

beforeEach(() => {
  env.playerName = '漂泊者';
  env.chatVars = {};
  env.globalVars = {};
  env.mvuData = {
    玩家: { 是否是漂泊者: false },
    世界: { 当前时间: '新历160年5月23日 18:00', 所在地点: '今州城' },
    剧情: { 事件: [] },
    角色: {
      今汐: { 联系方式: true, 性别: '女', 对主角关系: { 好感度: 85 } },
      秧秧: { 联系方式: true, 性别: '女', 对主角关系: { 好感度: 75 } },
      炽霞: { 联系方式: true, 性别: '女', 对主角关系: { 好感度: 68 } },
      安可: { 联系方式: true, 性别: '女', 对主角关系: { 好感度: 62 } },
      长离: { 联系方式: false, 性别: '女', 对主角关系: { 好感度: 90 } },
    },
  };
  composeAclUi.resetComposeAclState();
  composerTokens.resetComposerTokens();
});

test('发好友动态支持「部分可见 / 不给谁看」与「提醒谁看」，自动过滤被屏蔽者并优先保送提醒好友', async () => {
  const { setComposeAclState, resolveComposeAudienceAndReminds } = composeAclUi;
  const { addPlayerMomentPost } = momentsStore;
  const { buildMomentsPlan, selectMomentsParticipants } = momentsPlanner;
  const { buildMomentsUserInput } = momentsPrompts;

  setComposeAclState({ mode: 'exclude', keys: ['炽霞'], reminds: ['安可', '炽霞'] });
  const acl = resolveComposeAudienceAndReminds();
  assert.ok(!acl.audience.includes('炽霞'), '被排除的好友不应出现在可见名单中');
  assert.deepEqual(acl.remindFriends, ['安可'], '提醒名单自动剔除被排除的好友');
  assert.equal(acl.customAcl, true);

  const post = await addPlayerMomentPost({
    text: '今晚在边庭看星星',
    audience: acl.audience,
    remindFriends: acl.remindFriends,
    customAcl: acl.customAcl,
  });
  const plan = buildMomentsPlan(post.id);
  assert.ok(!plan.audience.includes('炽霞'));
  assert.deepEqual(plan.remindFriends, ['安可']);

  const picked = selectMomentsParticipants(plan.audience, {
    maxCount: 2,
    targetPost: plan.targetPost,
    mentionedFriends: plan.mentionedFriends,
  });
  assert.equal(picked[0], '安可', '被提醒查看的好友在单帖回应抽人时排在首位');

  const prompt = buildMomentsUserInput(plan, '', picked);
  assert.match(prompt, /玩家在发布这条动态时点名提醒了「安可」查看/);
  const payload = JSON.parse(prompt.slice(prompt.indexOf('\n\n') + 2));
  assert.deepEqual(payload['玩家发布动态提醒查看的好友'], ['安可']);
  assert.ok(!payload['可发言的精确姓名'].includes('炽霞'));

  // 在受限动态下评论 @被屏蔽的炽霞，严禁扩权，且刷新动态共享提示词对炽霞完全隔离
  await momentsStore.addPlayerMomentComment(post.id, '@炽霞 你看得到吗');
  const afterCommentPlan = buildMomentsPlan(post.id);
  assert.ok(!afterCommentPlan.audience.includes('炽霞'));
  assert.deepEqual(afterCommentPlan.mentionedFriends, []);

  const feedPlan = buildMomentsPlan(null);
  const refreshWithBlocked = buildMomentsUserInput(feedPlan, '', ['今汐', '炽霞'], ['今汐', '炽霞']);
  assert.doesNotMatch(refreshWithBlocked, /今晚在边庭看星星/, '含被屏蔽角色炽霞的刷动态提示词不得带入受限动态');
});

test('论坛帖子与好友动态转发：草稿解析、撤回无损还原、分享卡片渲染及匿名马甲有限视角上下文', async () => {
  const { buildForumSharePayload, buildMomentSharePayload } = shareModal;
  const { parseComposerDraft, materializeComposerParts, buildRestoredDraftFromMessages } = composerDraft;
  const { buildFeixunContext } = aiGen;
  const { buildChatShareCardHtml, formatChatMediaSummary } = mediaRender;

  const forumPost = {
    id: 'frm_secret_1',
    forum: 'jinya',
    title: '请问边庭加班怎么合理摸鱼？',
    author: '角角爱好者',
    authorRoleKey: '今汐',
    text: '最近公文太多了，想偷偷溜出去吃龙须酥但怕被发现。',
  };
  const shareMeta = buildForumSharePayload(forumPost);
  const draftParts = parseComposerDraft('这篇帖子怎么看着这么眼熟？', { type: 'share', share: shareMeta }, null);
  assert.equal(draftParts.length, 2, '顶部分享卡与输入文字自动拆成两条连续消息');
  assert.equal(draftParts[0].type, 'share');
  assert.equal(draftParts[1].content, '这篇帖子怎么看着这么眼熟？');

  const materialized = await materializeComposerParts(draftParts);
  const logEntry = {
    msgId: '#1', globalMsgId: 'g1', gameTime: '新历160年5月23日 18:05',
    isUser: true, senderName: '漂泊者', ...materialized[0],
  };

  const cardHtml = buildChatShareCardHtml(logEntry.share, '#1');
  assert.match(cardHtml, /class="fx-share-card is-clickable"/);
  assert.match(cardHtml, /请问边庭加班怎么合理摸鱼/);
  assert.doesNotMatch(cardHtml, /\bon\w+\s*=/i);
  assert.match(formatChatMediaSummary(logEntry.content) || '', /^\[帖子\] 请问边庭加班/);

  const ctxForJinxi = buildFeixunContext('今汐', [logEntry], ['g1']);
  assert.match(ctxForJinxi, /仅你本人知晓的私密事实：这篇匿名帖其实正是你自己披匿名马甲「角角爱好者」发的/);

  const ctxForYangyang = buildFeixunContext('秧秧', [logEntry], ['g1']);
  assert.doesNotMatch(ctxForYangyang, /正是你自己/, '发给其他好友时严禁泄露乱入角色马甲真身');
  assert.doesNotMatch(ctxForYangyang, /今汐/);

  const ctxForGroup = buildFeixunContext('group_1', [logEntry], ['g1']);
  assert.doesNotMatch(ctxForGroup, /正是你自己/, '发到群聊公共上下文时严禁泄露马甲真身');

  await forumStore.revealForumMask('frm_secret_1', '角角爱好者', '今汐');
  const ctxAfterReveal = buildFeixunContext('今汐', [logEntry], ['g1']);
  assert.match(ctxAfterReveal, /对方已经猜出了这是你的马甲/);

  const restoredSingle = buildRestoredDraftFromMessages([logEntry], new Set());
  assert.equal(restoredSingle.topAttachment?.type, 'share');
  assert.equal(restoredSingle.topAttachment?.share?.targetId, 'frm_secret_1');

  const momShare = buildMomentSharePayload({ id: 'mom_9', author: '秧秧', text: '风里有花香' });
  const momEntry = { msgId: '#2', globalMsgId: 'g2', isUser: true, senderName: '漂泊者', type: 'share', content: '[分享动态·秧秧] 风里有花香', share: momShare };
  const restoredMulti = buildRestoredDraftFromMessages([logEntry, momEntry], new Set());
  assert.match(restoredMulti.text, /\[分享#1:/);
  assert.match(restoredMulti.text, /\[分享#2:/);
});
