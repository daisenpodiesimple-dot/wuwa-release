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

test('旧动态评论中 @ 新解锁联系人好友时自动补入可见池、优先保送进单帖候选并写入提示词', async () => {
  const { addPlayerMomentPost, addPlayerMomentComment } = momentsStore;
  const { buildMomentsPlan, selectMomentsParticipants } = momentsPlanner;
  const { buildMomentsUserInput } = momentsPrompts;

  const post = await addPlayerMomentPost({
    text: '今天今州天气不错',
    place: '今州城',
    regionTag: '今州',
    audience: ['秧秧', '炽霞'],
  });
  await addPlayerMomentComment(post.id, '@安可 @长离 快来玩呀');

  const plan = buildMomentsPlan(post.id);
  assert.deepEqual(plan.mentionedFriends, ['安可'], '仅已解锁好友安可被识别，未解锁的长离被严格排除');
  assert.ok(plan.audience.includes('安可'), '新解锁但不在旧动态快照中的好友安可应自动补入本次可见池');
  assert.ok(!plan.audience.includes('长离'), '联系方式=false 的长离绝不进入可见池');

  const picked = selectMomentsParticipants(plan.audience, {
    maxCount: 2,
    targetPost: plan.targetPost,
    mentionedFriends: plan.mentionedFriends,
  });
  assert.equal(picked[0], '安可', '被 @提及 的已解锁好友在单帖抽人时排在首位保送进场');

  const promptText = buildMomentsUserInput(plan, '', picked);
  assert.match(promptText, /玩家在最新评论中 @提及 了「安可」.*优先由被提及的好友贴合人设与有限视角回复玩家/);
  const jsonPayload = JSON.parse(promptText.slice(promptText.indexOf('\n\n') + 2));
  assert.deepEqual(jsonPayload['玩家最新评论提及的好友'], ['安可']);
  assert.ok(!jsonPayload['可发言的精确姓名'].includes('长离'));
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
    cleanup?.();
  } finally {
    delete FEIXUN_DB.characters['今汐'].nickname;
  }
});

