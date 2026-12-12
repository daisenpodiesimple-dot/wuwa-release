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

let FEIXUN_DB, momentsHelpers, momentsPlanner, momentsPrompts, momentsStore, momentsRender, momentsMentionUi, composerTokens;

before(async () => {
  for (const k of ['SillyTavern', 'TavernHelper', 'Mvu', 'getVariables', 'insertOrAssignVariables', 'getLastMessageId']) {
    prevGlobals[k] = globalThis[k];
  }
  globalThis.SillyTavern = { getContext: () => ({ name1: env.playerName }) };
  globalThis.getVariables = ({ type } = {}) => (type === 'global' ? env.globalVars : env.chatVars);
  globalThis.insertOrAssignVariables = async (patch, { type } = {}) => {
    Object.assign(type === 'global' ? env.globalVars : env.chatVars, clone(patch));
  };
  globalThis.getLastMessageId = () => 12;
  globalThis.TavernHelper = {
    getVariables: globalThis.getVariables,
    insertOrAssignVariables: globalThis.insertOrAssignVariables,
    getLastMessageId: globalThis.getLastMessageId,
  };
  globalThis.Mvu = {
    getMvuData: () => ({ stat_data: env.mvuData }),
  };

  ({ FEIXUN_DB } = await import('../packages/terminal/data/feixun-db.js'));
  momentsHelpers = await import('../packages/terminal/core/moments-helpers.js');
  momentsPlanner = await import('../packages/terminal/core/moments-planner.js');
  momentsPrompts = await import('../packages/terminal/data/moments-prompts.js');
  momentsStore = await import('../packages/terminal/core/moments-store.js');
  momentsRender = await import('../packages/terminal/ui/moments-render.js');
  momentsMentionUi = await import('../packages/terminal/ui/moments-mention-ui.js');
  composerTokens = await import('../packages/terminal/ui/composer-tokens.js');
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
    世界: { 当前时间: '新历160年5月23日 14:30', 所在地点: '今州城' },
    剧情: { 事件: [] },
    角色: {
      今汐: { 联系方式: true, 性别: '女', 对主角关系: { 好感度: 80 } },
      秧秧: { 联系方式: true, 性别: '女', 对主角关系: { 好感度: 70 } },
      炽霞: { 联系方式: true, 性别: '女', 对主角关系: { 好感度: 65 } },
      白芷: { 联系方式: true, 性别: '女', 对主角关系: { 好感度: 55 } },
      安可: { 联系方式: true, 性别: '女', 对主角关系: { 好感度: 60 } },
      长离: { 联系方式: false, 性别: '女', 对主角关系: { 好感度: 95 } },
    },
  };
});

test('extractMomentCommentMentions 仅识别已解锁好友（支持备注名、括号名、连续提及与表情衔接，严格忽略未解锁与前缀误判）', () => {
  const { extractMomentCommentMentions } = momentsHelpers;
  const unlocked = ['今汐', '安可', '漂泊者（女）', 'custom_1'];
  const nickMap = { 今汐: '汐汐', custom_1: 'Star Rover' };
  const resolveName = (k) => nickMap[k] || k;

  assert.deepEqual(
    extractMomentCommentMentions('@汐汐 看看这个！@漂泊者（女）[表情: 今汐_微笑] 还有@Star Rover，一起去吧', unlocked, resolveName),
    ['今汐', '漂泊者（女）', 'custom_1']
  );
  assert.deepEqual(
    extractMomentCommentMentions('@安可丽 你好 @所有人 @全体成员 @长离 mail@安可', unlocked, resolveName),
    []
  );
  assert.deepEqual(
    extractMomentCommentMentions('快看@安可@今汐', unlocked, resolveName),
    ['安可', '今汐']
  );
});

test('评论 @ 严格受限于动态自身可见名单：严禁绕过受限可见范围自动扩权，仅对可见好友生效优先回复', async () => {
  const { addPlayerMomentPost, addPlayerMomentComment } = momentsStore;
  const { buildMomentsPlan, selectMomentsParticipants } = momentsPlanner;
  const { buildMomentsUserInput } = momentsPrompts;
  const { getMomentsMentionCandidates, getMomentsReplyMentionNames } = momentsMentionUi;

  // 动态仅给今汐、秧秧可见；炽霞虽已解锁联系人，但被排除在此动态可见名单之外
  const post = await addPlayerMomentPost({
    text: '偷偷给今汐准备的今州茶点',
    place: '今州城',
    regionTag: '今州',
    audience: ['今汐', '秧秧'],
  });
  await addPlayerMomentComment(post.id, '@炽霞 @今汐 @长离 快来尝尝');

  const plan = buildMomentsPlan(post.id);
  assert.deepEqual(plan.audience.slice().sort(), ['今汐', '秧秧'].sort(), '评论 @炽霞 绝不能把被屏蔽的炽霞扩权拉入可见池');
  assert.deepEqual(plan.mentionedFriends, ['今汐'], '仅在该动态可见范围内的今汐触发 @ 优先回复，炽霞与未解锁长离均被拦截');

  assert.deepEqual(
    getMomentsMentionCandidates('', post.id).map((c) => c.key).sort(),
    ['今汐', '秧秧'].sort(),
    '评论框 @ 候选列表仅展示该条动态可见范围内的已解锁好友'
  );
  assert.deepEqual(getMomentsReplyMentionNames('@炽霞 @今汐', post.id), ['今汐']);

  const picked = selectMomentsParticipants(['今汐', '秧秧', '炽霞', '安可'], {
    maxCount: 1,
    targetPost: plan.targetPost,
  });
  assert.deepEqual(picked, ['今汐'], '直接调用选人函数也严格按动态可见范围收口并优先保送今汐');

  const promptText = buildMomentsUserInput(plan, '', ['今汐', '秧秧', '炽霞']);
  assert.match(promptText, /玩家在最新评论中 @提及 了「今汐」.*优先由被提及的好友贴合人设与有限视角回复玩家/);
  const jsonPayload = JSON.parse(promptText.slice(promptText.indexOf('\n\n') + 2));
  assert.deepEqual(jsonPayload['可发言的精确姓名'], ['今汐', '秧秧'], '被排除的炽霞即使传入候选数组也会被二次拦截剔除');
  assert.deepEqual(jsonPayload['玩家最新评论提及的好友'], ['今汐']);
});

test('受限动态隔离共享 AI 提示词与正文世界书摘要：含被屏蔽角色时剔除，同圈可见时携带可见名单', async () => {
  const { addPlayerMomentPost } = momentsStore;
  const { buildMomentsPlan, buildMomentsMainlineDigest } = momentsPlanner;
  const { buildMomentsUserInput } = momentsPrompts;

  await addPlayerMomentPost({
    text: '大家今天去哪玩',
    audience: null,
  });
  await addPlayerMomentPost({
    text: '只给今汐和秧秧看的秘密行程',
    audience: ['今汐', '秧秧'],
  });

  const feedPlan = buildMomentsPlan(null);
  // 刷新动态时候选包含被屏蔽的炽霞 -> 受限动态必须彻底从近期动态中剔除，杜绝上下文泄密
  const mixedPrompt = buildMomentsUserInput(feedPlan, '', ['今汐', '炽霞'], ['今汐', '炽霞']);
  const mixedPayload = JSON.parse(mixedPrompt.slice(mixedPrompt.indexOf('\n\n') + 2));
  const mixedRecent = mixedPayload['近期已发布的动态（请勿重复相同话题）'] || [];
  assert.equal(mixedRecent.some((p) => p.text.includes('秘密行程')), false, '共享提示词含被屏蔽角色炽霞时严禁混入受限动态');
  assert.equal(mixedRecent.some((p) => p.text.includes('大家今天去哪玩')), true);

  // 刷新动态时候选全部位于该受限动态可见名单内 -> 允许参考且必须携带 visibleTo 名单
  const scopedPrompt = buildMomentsUserInput(feedPlan, '', ['今汐', '秧秧'], ['今汐', '秧秧']);
  const scopedPayload = JSON.parse(scopedPrompt.slice(scopedPrompt.indexOf('\n\n') + 2));
  const secretEntry = (scopedPayload['近期已发布的动态（请勿重复相同话题）'] || []).find((p) => p.text.includes('秘密行程'));
  assert.ok(secretEntry, '全部候选人均有权查看时保留近期动态');
  assert.deepEqual(secretEntry.visibleTo.slice().sort(), ['今汐', '秧秧'].sort());

  // 正文同步世界书摘要必须显式携带「仅可见好友」
  const digest = buildMomentsMainlineDigest();
  assert.match(digest, /"动态":"只给今汐和秧秧看的秘密行程","仅可见好友":\["今汐","秧秧"\]|"仅可见好友":\["秧秧","今汐"\]/);
});

test('空可见名单边界：严格区分「旧数据未设名单 null/undefined」与「明确无人可见 []」', async () => {
  const { addPlayerMomentPost, addPlayerMomentComment } = momentsStore;
  const { healMomentsStoreIds } = momentsHelpers;
  const { resolveMomentPostAudience, buildMomentsPlan, getMainlineSyncedPosts } = momentsPlanner;
  const { buildMomentsUserInput } = momentsPrompts;

  // 1. 未传 audience（旧数据无名单）-> 存储为 null，读取回退为全部已解锁好友
  const legacyPost = await addPlayerMomentPost({ text: '旧版未限定名单动态' });
  assert.equal(legacyPost.audience, null);
  const legacyVis = resolveMomentPostAudience(legacyPost);
  assert.ok(legacyVis.includes('今汐') && legacyVis.includes('炽霞'));
  assert.ok(!legacyVis.includes('长离'));

  // 2. 明确传入空数组 [] -> 原样保留 []，绝不回退成全部好友，也不进入正文同步或共享刷帖提示词
  const privatePost = await addPlayerMomentPost({ text: '明确无人可见的私密记录', audience: [] });
  assert.deepEqual(privatePost.audience, []);
  const healed = healMomentsStoreIds({ posts: [legacyPost, privatePost, { id: 'raw_legacy', author: '__PLAYER__', text: '无字段' }] });
  assert.equal(healed.store.posts[0].audience, null);
  assert.deepEqual(healed.store.posts[1].audience, []);
  assert.equal(healed.store.posts[2].audience, undefined);
  assert.ok(resolveMomentPostAudience(healed.store.posts[2]).includes('今汐'));
  assert.deepEqual(resolveMomentPostAudience(healed.store.posts[1]), [], '空数组 [] 必须严格解析为空可见池');

  await addPlayerMomentComment(privatePost.id, '@今汐 自言自语');
  const emptyPlan = buildMomentsPlan(privatePost.id);
  assert.deepEqual(emptyPlan.audience, [], '无人可见动态即使评论 @今汐 也保持 0 可见好友');
  assert.deepEqual(emptyPlan.mentionedFriends, []);
  assert.equal(getMainlineSyncedPosts().some((p) => p.id === privatePost.id), false, '无人可见动态不进入正文同步');

  const feedPlan = buildMomentsPlan(null);
  const feedPrompt = buildMomentsUserInput(feedPlan, '', ['今汐'], ['今汐']);
  assert.doesNotMatch(feedPrompt, /明确无人可见的私密记录/);
});

test('单条评论同时 @ 多位好友时最多优先保送前 3 位，避免挤占全部单帖名额', () => {
  const { selectTargetPostParticipants } = momentsHelpers;
  const pool = ['秧秧', '炽霞', '白芷', '安可', '今汐', '忌炎', '折枝', '守岸人'];
  const targetPost = {
    id: 'mom_1',
    author: '忌炎',
    comments: [{ id: 'mc_1', author: '__PLAYER__', text: '@守岸人 @折枝 @今汐 @安可 大家都在吗' }],
  };
  const chosen = selectTargetPostParticipants(
    pool,
    5,
    targetPost,
    () => 20,
    100,
    ['守岸人', '折枝', '今汐', '安可']
  );
  assert.equal(chosen.length, 5);
  assert.deepEqual(chosen.slice(0, 4), ['守岸人', '折枝', '今汐', '忌炎'], '前 3 位被 @ 好友与帖主均优先保留');
});

test('动态评论 UI 候选列表仅含已解锁联系人，回复框与评论区高亮渲染无内联事件且兼容镜像整块删除', () => {
  const { getMomentsMentionCandidates, getMomentsReplyMentionNames, insertMomentsMentionToken } = momentsMentionUi;
  const { buildReplyDrawerInnerHtml, buildInteractBoxHtml } = momentsRender;
  const { bindEmojiTokenInput } = composerTokens;

  if (FEIXUN_DB?.characters?.['今汐']) delete FEIXUN_DB.characters['今汐'].nickname;
  FEIXUN_DB.characters['今汐'].nickname = '汐汐';
  try {
    const allCandidates = getMomentsMentionCandidates('');
    const keys = allCandidates.map((c) => c.key);
    assert.ok(keys.includes('今汐') && keys.includes('安可'));
    assert.ok(!keys.includes('长离'), '未解锁角色不出现在动态 @ 候选列表');
    assert.ok(!keys.includes('所有人'), '动态评论不提供 @所有人');
    assert.deepEqual(getMomentsMentionCandidates('汐').map((c) => c.key), ['今汐']);

    const drawerHtml = buildReplyDrawerInnerHtml('mom_test', '秧秧');
    assert.match(drawerHtml, /data-mom-mention-trigger="reply"/);
    assert.doesNotMatch(drawerHtml, /\bon\w+\s*=/i);

    const interactHtml = buildInteractBoxHtml({
      id: 'mom_test',
      likes: [],
      comments: [
        { id: 'c1', author: '__PLAYER__', replyTo: '', text: '你好 @汐汐 和 @长离 来看' },
      ],
    }, '', ['今汐', '秧秧']);
    assert.match(interactHtml, /class="fx-mom-c-mention fx-mom-actor-link" data-mom-open-chat="今汐"[^>]*>@汐汐<\/span>/);
    assert.doesNotMatch(interactHtml, /data-mom-open-chat="长离"/);
    assert.match(interactHtml, /和 @长离 来看/);

    const mirrorEl = { innerHTML: '', scrollTop: 0, scrollLeft: 0 };
    const listeners = {};
    const inputEl = {
      value: '',
      selectionStart: 0,
      selectionEnd: 0,
      scrollTop: 0,
      scrollLeft: 0,
      dataset: {},
      isConnected: true,
      parentElement: { querySelector: () => mirrorEl },
      addEventListener(type, fn) { (listeners[type] ||= []).push(fn); },
      removeEventListener() {},
      setSelectionRange(s, e) { this.selectionStart = s; this.selectionEnd = e; },
      dispatchEvent(ev) { (listeners[ev.type] || []).forEach((fn) => fn(ev)); },
      focus() {},
    };

    const cleanup = bindEmojiTokenInput(inputEl, mirrorEl, null, {
      getMentionNames: getMomentsReplyMentionNames,
    });
    insertMomentsMentionToken('汐汐', inputEl);
    assert.equal(inputEl.value, '@汐汐 ');
    assert.match(mirrorEl.innerHTML, /<mark class="fx-at-hi">@汐汐<\/mark>/);

    let prevented = false;
    inputEl.dispatchEvent({
      type: 'keydown',
      key: 'Backspace',
      preventDefault() { prevented = true; },
    });
    assert.equal(prevented, true, '退格键应整块删除已确认的已解锁好友 @提及');
    assert.equal(inputEl.value, '');

    inputEl.value = '快看@汐汐[表情: 今汐_微笑]和@安可、';
    inputEl.dispatchEvent({ type: 'input' });
    assert.match(mirrorEl.innerHTML, /<mark class="fx-at-hi">@汐汐<\/mark><mark class="fx-tok-hi is-emoji">\[表情: 今汐_微笑\]<\/mark>/, '紧邻中文与表情包时仍应高亮 @提及');
    assert.match(mirrorEl.innerHTML, /<mark class="fx-at-hi">@安可<\/mark>、/, '紧邻中文顿号时仍应高亮 @提及');
    cleanup?.();
  } finally {
    delete FEIXUN_DB.characters['今汐'].nickname;
  }
});

