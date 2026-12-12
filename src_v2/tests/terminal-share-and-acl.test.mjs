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
let shareModal, chatComposerUi, composerDraft, composerTokens, aiGen, forumStore, mediaRender;
let stateMod, pagerMod, momentsTabUi, forumTabUi, forumDetailUi;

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
  chatComposerUi = await import('../packages/terminal/ui/chat-composer-ui.js');
  composerDraft = await import('../packages/terminal/ui/composer-draft.js');
  composerTokens = await import('../packages/terminal/ui/composer-tokens.js');
  aiGen = await import('../packages/terminal/core/ai-generate.js');
  forumStore = await import('../packages/terminal/core/forum-store.js');
  mediaRender = await import('../packages/terminal/ui/chat-media-render.js');
  stateMod = await import('../packages/terminal/core/state.js');
  pagerMod = await import('../packages/terminal/core/feed-time-pager.js');
  momentsTabUi = await import('../packages/terminal/ui/moments-tab-ui.js');
  forumTabUi = await import('../packages/terminal/ui/forum-tab-ui.js');
  forumDetailUi = await import('../packages/terminal/ui/forum-detail-ui.js');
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

test('点击聊天分享卡跳回原动态/原帖：等待异步子页渲染完成、保持按时间排序后的分页且不丢失帖子详情', async () => {
  const { uiState, uiHooks, registerTerminalUiHooks } = stateMod;
  const { jumpToSharedTarget } = shareModal;
  const { getMomentsPageLimit, getForumPageLimit, resetMomentsPageLimit, resetForumPageLimit } = pagerMod;
  const { openMomentsSubView } = momentsTabUi;
  const { openForumSubView } = forumTabUi;
  const { getDetailPostId, resetForumDetailState } = forumDetailUi;

  // 构造 14 条动态（第 0 条时间最早，开启按时间排序后将排在第 14 位 -> 第 2 页）
  const posts = Array.from({ length: 14 }, (_, i) => ({
    id: `mom_page_${i + 1}`,
    author: '今汐',
    time: `新历160年5月${String(i + 1).padStart(2, '0')}日 12:00`,
    text: `第 ${i + 1} 条动态`,
    likes: [],
    comments: [],
  }));
  // 构造 14 条帖子（目标帖在第 2 页）
  const forumPosts = Array.from({ length: 14 }, (_, i) => ({
    id: `frm_page_${i + 1}`,
    forum: 'huanglong',
    title: `边庭讨论 #${i + 1}`,
    author: '匿名',
    time: `新历160年5月${String(i + 1).padStart(2, '0')}日 12:00`,
    text: `帖子正文 #${i + 1}`,
    likes: 0,
    replies: [],
  }));

  env.chatVars.fx_moments = { posts, unreadCount: 1, notifCount: 0, lastNotifAuthor: '' };
  await momentsStore.saveMomentsConfig({ sort_by_time: true });
  env.chatVars.fx_forum = { posts: forumPosts, hotWords: {}, unreadByForum: { huanglong: 1 }, notifCount: 0, notifications: [], revealedMasks: {}, guessCooldowns: {} };
  await forumStore.saveForumConfig({ sort_by_time: true });

  // 模拟 insertOrAssignVariables 异步落盘延迟（复现 markMomentsRead / markForumRead 竞态窗口）
  const origInsert = globalThis.insertOrAssignVariables;
  const origDoc = globalThis.document;
  const origWin = globalThis.window;
  const origJQ = globalThis.$;
  const origOpenMomHook = uiHooks.openMomentsSubView;
  const origOpenFrmHook = uiHooks.openForumSubView;
  const origRenderMomHook = uiHooks.renderMomentsView;
  const origUpdateDiscoverBadge = uiHooks.updateDiscoverBadge;

  let renderedMomIds = [];
  let scrolledId = '';
  let flashedId = '';
  const detailClasses = new Set();
  const fakeCard = {
    offsetWidth: 320,
    scrollIntoView: () => { scrolledId = 'mom_page_1'; },
    classList: {
      remove: () => {},
      add: (cls) => { if (cls === 'is-flash') flashedId = 'mom_page_1'; },
    },
  };
  const fakeDoc = {
    querySelector: (sel) => {
      if (sel === '#fx-mom-stream .fx-mom-card[data-post-id="mom_page_1"]' && renderedMomIds.includes('mom_page_1')) {
        return fakeCard;
      }
      return null;
    },
    getElementById: () => null,
  };
  const makeJqStub = (sel) => {
    const base = {
      length: sel === '#fx-frm-detail-screen' ? 1 : 0,
      0: null,
      val: () => '',
      text: () => '',
      html: () => proxy,
      attr: () => proxy,
      css: () => proxy,
      hide: () => proxy,
      show: () => proxy,
      toggle: () => proxy,
      closest: () => proxy,
      prop: () => proxy,
      trigger: () => proxy,
      addClass: (cls) => { if (sel === '#fx-frm-detail-screen') detailClasses.add(cls); return proxy; },
      removeClass: (cls) => { if (sel === '#fx-frm-detail-screen') detailClasses.delete(cls); return proxy; },
      toggleClass: () => proxy,
      find: () => makeJqStub(''),
      each: () => proxy,
    };
    const proxy = new Proxy(base, {
      get: (target, prop) => (prop in target ? target[prop] : () => proxy),
    });
    return proxy;
  };

  try {
    globalThis.document = fakeDoc;
    globalThis.window = { document: fakeDoc };
    globalThis.$ = makeJqStub;
    globalThis.insertOrAssignVariables = async (patch, opts) => {
      await new Promise((r) => setTimeout(r, 15));
      return origInsert(patch, opts);
    };

    resetMomentsPageLimit();
    resetForumPageLimit();
    resetForumDetailState();

    // 1. 验证动态分享跳回：必须等到 openMomentsSubView 内部 await markMomentsRead() 完成并渲染出第 2 页目标卡片
    let momSyncPending = false;
    let sawPendingForumDetailId = '';
    registerTerminalUiHooks({
      updateDiscoverBadge: () => {},
      openMomentsSubView: async (opts) => {
        const p = openMomentsSubView(opts);
        momSyncPending = true;
        await p;
        momSyncPending = false;
        const ordered = pagerMod.getOrderedMomentsPosts(momentsStore.getMomentsStore().posts);
        renderedMomIds = ordered.slice(0, getMomentsPageLimit()).map((x) => x.id);
      },
      openForumSubView: async (opts) => {
        const p = openForumSubView(opts);
        sawPendingForumDetailId = uiState.pendingForumReturnState?.detailPostId || '';
        await p;
      },
      renderMomentsView: () => {
        const ordered = pagerMod.getOrderedMomentsPosts(momentsStore.getMomentsStore().posts);
        renderedMomIds = ordered.slice(0, getMomentsPageLimit()).map((x) => x.id);
      },
    });

    uiState.chatReturnTarget = { type: 'moments', scrollTop: 100 };
    uiState.currentChatChar = '今汐';
    await jumpToSharedTarget({ kind: 'moment', targetId: 'mom_page_1' });

    assert.equal(momSyncPending, false, 'jumpToSharedTarget 必须 await openMomentsSubView 完成后再查询 DOM');
    assert.equal(getMomentsPageLimit(), 20, '按时间排序后位于第 14 位的目标动态应将分页扩至 20，不被重置为 10');
    assert.equal(scrolledId, 'mom_page_1', '目标动态卡片渲染就位后应触发 scrollIntoView');
    assert.equal(flashedId, 'mom_page_1', '目标动态卡片应触发 is-flash 高亮');
    assert.equal(uiState.chatReturnTarget, null);
    assert.equal(uiState.currentChatChar, null);

    // 2. 验证论坛帖子分享跳回：await openForumSubView({ detailPostId }) 后分页已扩至 20 且详情目标与回退状态就绪
    uiState.chatReturnTarget = { type: 'forum', listScrollTop: 50 };
    uiState.currentChatChar = '今汐';
    await jumpToSharedTarget({ kind: 'forum', targetId: 'frm_page_1' });

    assert.equal(sawPendingForumDetailId, 'frm_page_1', 'openForumSubView 应在首个 await 前同步写入 pendingForumReturnState');
    assert.equal(getForumPageLimit(), 20, '按时间排序后位于第 14 位的目标帖子应将论坛分页扩至 20');
    assert.equal(getDetailPostId(), 'frm_page_1', '跳回论坛后应打开目标帖子详情而非停留在列表页');
    assert.ok(detailClasses.has('is-open'), '帖子详情屏应进入 is-open 展示态');
    assert.equal(uiState.currentChatChar, null);
    assert.equal(uiState.chatReturnTarget, null);
  } finally {
    resetMomentsPageLimit();
    resetForumPageLimit();
    resetForumDetailState();
    uiState.pendingForumReturnState = null;
    uiState.pendingMomentsScrollTop = null;
    uiState.chatReturnTarget = null;
    uiState.currentChatChar = null;
    globalThis.insertOrAssignVariables = origInsert;
    if (origJQ === undefined) delete globalThis.$; else globalThis.$ = origJQ;
    if (origDoc === undefined) delete globalThis.document; else globalThis.document = origDoc;
    if (origWin === undefined) delete globalThis.window; else globalThis.window = origWin;
    registerTerminalUiHooks({
      openMomentsSubView: origOpenMomHook,
      openForumSubView: origOpenFrmHook,
      renderMomentsView: origRenderMomHook,
      updateDiscoverBadge: origUpdateDiscoverBadge,
    });
  }
});

test('全员可见存储语义一致，且转发到已有待发附件/草稿的会话自动降级为内联令牌不覆盖原附件', async () => {
  const { setComposeAclState, resolveComposeAudienceAndReminds } = composeAclUi;
  const { addPlayerMomentPost } = momentsStore;
  const { resolveMomentPostAudience, isRestrictedMomentPost } = momentsPlanner;
  const { buildForumSharePayload, buildMomentSharePayload } = shareModal;
  const { setPendingAttachment, commitShareAttachment, clearPendingAttachment } = chatComposerUi;
  const { parseComposerDraft } = composerDraft;
  const { uiState } = stateMod;

  // 1. 「不给谁看」未选任何人（或「部分可见」全选）时 customAcl=false，落盘 audience 应为 null，后续新解锁好友自动可见
  const composeUiSrc = fs.readFileSync(new URL('../packages/terminal/ui/moments-compose-ui.js', import.meta.url), 'utf8');
  assert.match(composeUiSrc, /audience:\s*acl\.customAcl\s*\?\s*acl\.audience\s*:\s*null/, '发动态在 customAcl=false 时应存储 audience: null');

  setComposeAclState({ mode: 'exclude', keys: [], reminds: ['今汐'] });
  const aclExcludeZero = resolveComposeAudienceAndReminds();
  assert.equal(aclExcludeZero.customAcl, false, '不给谁看选 0 人等价于公开');
  const publicPost = await addPlayerMomentPost({
    text: '公开茶话会邀请',
    audience: aclExcludeZero.customAcl ? aclExcludeZero.audience : null,
    remindFriends: aclExcludeZero.remindFriends,
    customAcl: aclExcludeZero.customAcl,
  });
  assert.equal(publicPost.audience, null);
  env.mvuData['角色']['长离']['联系方式'] = true;
  assert.ok(resolveMomentPostAudience(publicPost).includes('长离'), '新解锁的长离应能看到该公开动态');
  assert.equal(isRestrictedMomentPost(publicPost), false, '新解锁好友后仍不应被误判为受限动态');

  // 2. 转发到聊天：空输入框走顶部附件条；已有待发照片或已有待发分享时自动降级为内联令牌，保留原照片预览 URL
  const origJQ = globalThis.$;
  const origRevoke = globalThis.URL.revokeObjectURL;
  const revoked = [];
  const inputNode = {
    value: '',
    selectionStart: 0,
    selectionEnd: 0,
    setSelectionRange(s, e) { this.selectionStart = s; this.selectionEnd = e; },
    dispatchEvent() {},
  };
  const makeStub = (sel) => {
    const isInput = sel === '#fx-input';
    const obj = {
      length: isInput ? 1 : 0,
      0: isInput ? inputNode : null,
      val: (v) => (v === undefined ? (isInput ? inputNode.value : '') : (isInput && (inputNode.value = String(v)), proxy)),
      text: () => proxy,
      html: () => proxy,
      css: () => proxy,
      hide: () => proxy,
      empty: () => proxy,
    };
    const proxy = new Proxy(obj, { get: (t, p) => (p in t ? t[p] : () => proxy) });
    return proxy;
  };
  try {
    globalThis.$ = makeStub;
    globalThis.URL.revokeObjectURL = (u) => revoked.push(u);
    uiState.currentChatChar = '今汐';
    uiState.pendingReply = null;
    clearPendingAttachment(false);

    const share1 = buildForumSharePayload({ id: 'frm_1', forum: 'jinya', title: '第一篇帖子', author: '路人', text: '内容一' });
    const share2 = buildMomentSharePayload({ id: 'mom_2', author: '秧秧', text: '第二条动态' });

    // 空草稿且无待发附件 -> 挂在顶部附件预览条
    commitShareAttachment(share1);
    assert.equal(uiState.pendingAttachment?.type, 'share');
    assert.equal(uiState.pendingAttachment?.share?.targetId, 'frm_1');
    assert.equal(inputNode.value, '');

    // 连续转发第二条内容 -> 第一条分享与第二条分享一并保留在输入框令牌中，不覆盖丢失
    commitShareAttachment(share2);
    assert.equal(uiState.pendingAttachment, null);
    const twoShareParts = parseComposerDraft(inputNode.value, uiState.pendingAttachment, null);
    assert.deepEqual(twoShareParts.map((p) => p.share?.targetId), ['frm_1', 'mom_2'], '连续转发两条内容不应覆盖前一条');

    // 目标会话原本挂着待发本地照片 -> 转发时原照片不得被 revoke 覆盖，拆为 [photo, share] 两条消息
    inputNode.value = '';
    setPendingAttachment({ type: 'photo', desc: '刚出炉的今州烩', place: '攀花饭馆', previewUrl: 'blob:keep-photo-1' });
    revoked.length = 0;
    commitShareAttachment(share1);
    assert.equal(revoked.includes('blob:keep-photo-1'), false, '降级原待发照片时不得销毁其本地预览 Blob URL');
    assert.equal(uiState.pendingAttachment, null);
    const mixedParts = parseComposerDraft(inputNode.value, uiState.pendingAttachment, null);
    assert.equal(mixedParts.length, 2);
    assert.equal(mixedParts[0].type, 'photo');
    assert.equal(mixedParts[0].photo?.previewUrl, 'blob:keep-photo-1');
    assert.equal(mixedParts[1].type, 'share');
    assert.equal(mixedParts[1].share?.targetId, 'frm_1');
  } finally {
    clearPendingAttachment(true);
    uiState.currentChatChar = null;
    globalThis.URL.revokeObjectURL = origRevoke;
    if (origJQ === undefined) delete globalThis.$; else globalThis.$ = origJQ;
  }
});
