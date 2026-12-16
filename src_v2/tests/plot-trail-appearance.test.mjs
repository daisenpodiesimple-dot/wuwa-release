import test from 'node:test';
import assert from 'node:assert/strict';
import { extractPresentCast, resolveRoverVariant } from '../packages/plot-logic/ui/progress-model.js';
import { resolveActorAvatarRelPath } from '../packages/plot-logic/ui/media-loader.js';
import { buildMainlineRows } from '../packages/plot-logic/ui/atlas-region-view.js';
import { LOCAL_STORY_MAP } from '../packages/plot-logic/data/story-db.js';
import { getPortraitStage, getPortraitPool, switchPortraitIndex } from '../packages/status-bar/core/portrait-pool-edges.js';
import { state, flushSettings } from '../packages/status-bar/core/state-settings.js';
import { computeTabSignature } from '../packages/status-bar/core/render-signatures.js';
import { resolvePlotWeightFromStat } from '../shared/contracts/actor-identity.js';

const here = { 是否在场: true };
const away = { 是否在场: false };
const host = name1 => ({ SillyTavern: { getContext: () => ({ name1 }) } });
const sd = weight => ({ 剧情: { 剧情权重: weight }, 玩家: { 是否是漂泊者: true, 性别: '女' },
  世界: { NPC漂泊者: { 是否存在: false, 性别: '男' } }, 角色: { 秧秧: here, 今汐: away } });
const names = (data, user) => extractPresentCast(data, host(user)).map(p => p.name);

test('只读在场 NPC，玩家任意命名、不在角色表、旧档和未展开的宏均不会补入玩家', () => {
  for (const user of ['星弦', '漂泊者', '漂泊者（女）', '漂泊者(女)', '女漂泊者']) {
    const data = sd(3503);
    assert.deepEqual(names(data, user), ['秧秧']);
    Object.assign(data.角色, { 玩家: here, '{{user}}': here, [user]: here, 漂泊者: here, NPC漂泊者: here });
    const before = structuredClone(data);
    assert.deepEqual(names(data, user), ['秧秧']);
    assert.deepEqual(data, before);
  }
  const legacy = { 主角信息: { 是否是漂泊者: '是' }, 女性角色: { 星弦: here, 漂泊者: here, 秧秧: { 在场: '是' } } };
  assert.deepEqual(extractPresentCast(legacy, { substituteParams: () => '星弦' }).map(p => p.name), ['秧秧']);
  const original = sd(3502);
  original.玩家.是否是漂泊者 = false;
  original.角色 = { 星弦: here, 玩家: here, 阿布: away };
  assert.deepEqual(names(original, '星弦'), []);
});

test('双漂同场只保留在场的 NPC，性别独立，玩家仍决定章节插画', () => {
  const data = sd(3503);
  data.世界.NPC漂泊者.是否存在 = true;
  Object.assign(data.角色, { 漂泊者: { ...here, 性别: '女' }, NPC漂泊者: here, 男漂泊者: here, 女漂泊者: here });
  const cast = extractPresentCast(data, host('漂泊者'));
  assert.deepEqual(cast.map(p => p.name), ['秧秧', 'NPC漂泊者']);
  assert.equal(resolveRoverVariant(data), 'f');
  assert.equal(resolveActorAvatarRelPath(cast[1].avatarKey, cast[1].avatarVariant), 'JourneyArt/atlas/rover_portrait_m.webp');
  data.角色 = { 漂泊者: away };
  assert.deepEqual(names(data, '星弦'), []);
  data.玩家.是否是漂泊者 = false;
  data.角色 = { 漂泊者: here };
  data.世界.NPC漂泊者.性别 = '女';
  assert.equal(extractPresentCast(data, host('星弦'))[0].avatarVariant, 'f');
  data.角色.漂泊者 = { ...here, 性别: '女' };
  data.世界.NPC漂泊者.性别 = '男';
  assert.equal(extractPresentCast(data, host('星弦'))[0].avatarVariant, 'm');
  assert.equal(resolveActorAvatarRelPath('漂泊者', 'neutral'), '');
});

test('NPC 存在不代表在场，同名玩家、别名和旧记录不能代替缺席的 NPC', () => {
  const data = sd(3503);
  data.世界.NPC漂泊者.是否存在 = true;
  data.角色 = { 秧秧: here, 漂泊者: here, '{{USER}}': here };
  assert.deepEqual(names(data, '漂泊者'), ['秧秧']);
  data.角色.漂泊者.性别 = '女';
  assert.deepEqual(names(data, '星弦'), ['秧秧']);
  data.角色.漂泊者.性别 = '男';
  assert.deepEqual(names(data, '漂泊者'), ['秧秧', '漂泊者']);
  data.角色.NPC漂泊者 = away;
  data.角色.男漂泊者 = here;
  assert.deepEqual(names(data, '漂泊者'), ['秧秧']);
  data.角色.NPC漂泊者 = here;
  assert.deepEqual(names(data, '漂泊者'), ['秧秧', 'NPC漂泊者']);
});

test('3.5 中下篇的边界、旧档权重和只改权重的重绘', async () => {
  const rows = buildMainlineRows(LOCAL_STORY_MAP, 'f');
  const pool = await getPortraitPool('秧秧', 3502);
  for (const [id, weight, stage, file] of [['3.5/2', 3502, 0, 'yangyang.webp'], ['3.5/3', 3503, 1, 'yangyang_new.webp']]) {
    assert.equal(rows.find(row => row.id === id).appearanceWeight, weight);
    assert.equal(getPortraitStage('秧秧', weight), stage);
    assert.ok(pool[stage].remote.endsWith('/StandingIllus/' + file));
    assert.equal(resolveActorAvatarRelPath('秧秧', 'm', { plotWeight: weight }), 'Avatars/' + file);
  }
  assert.notEqual(computeTabSignature('page-chars', sd(3502)), computeTabSignature('page-chars', sd(3503)));
  assert.equal(resolvePlotWeightFromStat({ 剧情权重: '3503' }), 3503);
  assert.equal(resolvePlotWeightFromStat({ ...sd(3502), 剧情权重: 3503 }), 3502);
  assert.equal(resolvePlotWeightFromStat({}), 0);
  assert.equal(resolveActorAvatarRelPath('今汐', 'm', { plotWeight: 3503 }), 'Avatars/jinxi.webp');
});

test('手动切换从当前官方形态开始，跨阶段恢复剧情默认，私有图片不传给行迹', async () => {
  const mock = { __WUWA_STATUS_BAR_READY__: { getPortraitStage } };
  const image = weight => resolveActorAvatarRelPath('秧秧', 'f', { plotWeight: weight, hostWin: mock });
  try {
    assert.equal(image(3503), 'Avatars/yangyang_new.webp');
    await switchPortraitIndex('秧秧', sd(3503));
    assert.equal(image(3503), 'Avatars/yangyang.webp');
    assert.equal(resolveActorAvatarRelPath('秧秧', 'f', { plotWeight: 3503 }), 'Avatars/yangyang_new.webp');
    assert.equal(getPortraitStage('秧秧（玄翎）', 3503), 0);
    await switchPortraitIndex('秧秧', sd(3503));
    assert.equal(image(3503), 'Avatars/yangyang_new.webp');
    assert.equal(image(3502), 'Avatars/yangyang.webp');
    state.customPortraitConfig.秧秧 = true;
    state.customPortraitCache.秧秧 = ['private'];
    const pool = await getPortraitPool('秧秧', 3503);
    assert.ok(pool[0].remote.endsWith('/StandingIllus/yangyang_new.webp'));
    assert.equal(pool[1].local, 'private');
    assert.equal(image(3503), 'Avatars/yangyang_new.webp');
  } finally {
    await flushSettings();
    for (const map of [state.portraitSwitchIndex, state.portraitStageChoice, state.customPortraitConfig, state.customPortraitCache]) delete map.秧秧;
  }
});

test('玄翎别名只匹配秧秧，其他角色保留自身头像', () => {
  for (const name of ['玄翎', '秧秧（玄翎）', '秧秧(玄翎)', '「秧秧（玄翎）」']) {
    assert.equal(resolveActorAvatarRelPath(name, 'm', { plotWeight: 1 }), 'Avatars/yangyang_new.webp');
    assert.equal(getPortraitStage(name, 1), 1);
  }
  for (const name of ['玄翎卫兵', '小秧秧', '秧秧的朋友', '今汐（玄翎）']) {
    assert.equal(getPortraitStage(name, 3503), null);
    assert.equal(resolveActorAvatarRelPath(name, 'm', { plotWeight: 3503 }), name.startsWith('今汐') ? 'Avatars/jinxi.webp' : '');
  }
});

test('手动选择旧阶段的新立绘后，跨阶段从新默认图继续轮换', async () => {
  try {
    await switchPortraitIndex('秧秧', sd(3502));
    assert.equal(getPortraitStage('秧秧', 3502), 1);
    assert.equal(getPortraitStage('秧秧', 3503), 1);
    await switchPortraitIndex('秧秧', sd(3503));
    assert.equal(getPortraitStage('秧秧', 3503), 0);
    assert.equal(getPortraitStage('秧秧', 3502), 0);
  } finally {
    await flushSettings();
    delete state.portraitSwitchIndex.秧秧;
    delete state.portraitStageChoice.秧秧;
  }
});

test('仅保留上传设置、当前设备无自定义图片时仍可轮换两张官方图', async () => {
  const name = '秧秧（玄翎）';
  try {
    state.customPortraitConfig.秧秧 = true;
    state.customPortraitCache.秧秧 = [];
    assert.equal((await getPortraitPool(name, 3503)).length, 2);
    for (const expected of [0, 1]) {
      assert.equal(await switchPortraitIndex(name, sd(3503)), true);
      assert.equal(getPortraitStage(name, 3503), expected);
      assert.equal(getPortraitStage('秧秧', 3503), expected);
    }
  } finally {
    await flushSettings();
    delete state.portraitSwitchIndex[name];
    for (const map of [state.portraitStageChoice, state.customPortraitConfig, state.customPortraitCache]) delete map.秧秧;
  }
});

test('身份比较去掉成对外引号，保留性别后缀和卷宗显示名', () => {
  const data = sd(3503);
  data.世界.NPC漂泊者.是否存在 = true;
  data.角色 = { '「玩家」': here, '【{{USER}}】': here, '「星弦」': here, '「漂泊者（男）」': here, '「心」': here };
  assert.deepEqual(names(data, '星弦'), ['「漂泊者（男）」', '「心」']);
  data.角色['「NPC漂泊者」'] = away;
  assert.deepEqual(names(data, '“星弦”'), ['「心」']);
  data.角色['「NPC漂泊者」'] = here;
  assert.deepEqual(names(data, '星弦'), ['「心」', '「NPC漂泊者」']);
  data.角色.NPC漂泊者 = away;
  assert.deepEqual(names(data, '星弦'), ['「心」']);
});
