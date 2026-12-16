import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ROVER_KEY_MALE,
  ROVER_KEY_FEMALE,
  YANGYANG_XUANLING_WEIGHT,
  ROVER_ROLE_TOKENS,
  normalizeActorBaseName,
  isRoverRoleToken,
  isRoverActorAlias,
  getRoverTokenGender,
  normalizeGenderToVariant,
  resolveRoverAvatarVariant,
  resolvePlotWeightFromStat,
  computeChapterPlotWeight,
  isYangyangXuanling,
  resolveCanonicalActorKey,
} from '../shared/contracts/actor-identity.js';
import {
  PORTRAIT_MAP,
  OFFICIAL_ALT_PORTRAITS,
  findBuiltinPortraitKey,
  findAltPortrait,
} from '../packages/status-bar/data/portraits.js';
import {
  getPortraitCountSync,
  hasPortraitSync,
  getPortraitPool,
} from '../packages/status-bar/core/portrait-pool-edges.js';
import {
  JOURNEY_ART_PATHS,
  YANGYANG_XUANLING_AVATAR_PATH,
  getActorAvatarPath,
} from '../packages/plot-logic/data/journey-assets.js';
import { resolveActorAvatarRelPath } from '../packages/plot-logic/ui/media-loader.js';
import { extractPresentCast } from '../packages/plot-logic/ui/progress-model.js';
import {
  ROVER_KEY_MALE as TERMINAL_ROVER_MALE,
  ROVER_KEY_FEMALE as TERMINAL_ROVER_FEMALE,
  getRoverTokenGender as terminalGetRoverTokenGender,
  isRoverRoleToken as terminalIsRoverRoleToken,
  resolveBuiltinRoverKeyFromMvu,
} from '../packages/terminal/core/mvu-role-resolver.js';

test('actor-identity: normalizeActorBaseName strips paired quotes and trailing subtitles safely', () => {
  assert.equal(normalizeActorBaseName('秧秧（玄翎）'), '秧秧');
  assert.equal(normalizeActorBaseName('秧秧(玄翎)'), '秧秧');
  assert.equal(normalizeActorBaseName('「心」'), '心');
  assert.equal(normalizeActorBaseName('“心”'), '心');
  assert.equal(normalizeActorBaseName('『心』'), '心');
  assert.equal(normalizeActorBaseName('「心」（心月狐）'), '心');
  assert.equal(normalizeActorBaseName('鉴心'), '鉴心');
  assert.equal(normalizeActorBaseName(''), '');
});

test('actor-identity: Rover token & alias helpers recognize full/half-width and prefix variants', () => {
  assert.equal(ROVER_KEY_MALE, '漂泊者（男）');
  assert.equal(ROVER_KEY_FEMALE, '漂泊者（女）');
  assert.equal(ROVER_ROLE_TOKENS.has('女漂泊者'), true);

  for (const name of ['漂泊者', '男漂泊者', '女漂泊者', '漂泊者（男）', '漂泊者（女）', '漂泊者(男)', '漂泊者(女)', '「女漂泊者」']) {
    assert.equal(isRoverRoleToken(name), true, `expected token: ${name}`);
    assert.equal(isRoverActorAlias(name), true, `expected alias: ${name}`);
  }

  assert.equal(isRoverRoleToken('玩家'), false);
  assert.equal(isRoverActorAlias('玩家'), true);
  assert.equal(isRoverActorAlias('NPC漂泊者'), true);
  assert.equal(isRoverActorAlias('秧秧'), false);

  assert.equal(getRoverTokenGender('女漂泊者'), '女');
  assert.equal(getRoverTokenGender('漂泊者(女)'), '女');
  assert.equal(getRoverTokenGender('漂泊者（女）'), '女');
  assert.equal(getRoverTokenGender('男漂泊者'), '男');
  assert.equal(getRoverTokenGender('漂泊者(男)'), '男');
  assert.equal(getRoverTokenGender('漂泊者'), '');
  assert.equal(normalizeGenderToVariant('女性'), 'f');
  assert.equal(normalizeGenderToVariant('male'), 'm');
  assert.equal(normalizeGenderToVariant('未知'), 'neutral');
});

test('actor-identity: resolveRoverAvatarVariant enforces 4-level priority (fixes dual-Rover gender bug)', () => {
  // 1. 名称显式性别优先于角色自身/NPC/玩家变体
  assert.equal(
    resolveRoverAvatarVariant('女漂泊者', { actorGender: '男', npcRoverGender: '男', fallbackVariant: 'm' }),
    'f'
  );
  assert.equal(
    resolveRoverAvatarVariant('漂泊者(男)', { actorGender: '女', npcRoverGender: '女', fallbackVariant: 'f' }),
    'm'
  );

  // 2. 双漂泊者共存：玩家为男漂泊者(fallbackVariant='m')，在场角色「漂泊者」性别为女 -> 必须解析为 'f'
  assert.equal(
    resolveRoverAvatarVariant('漂泊者', { actorGender: '女', npcRoverGender: '男', fallbackVariant: 'm' }),
    'f'
  );

  // 3. 在场角色无性别字段时，回退至 NPC漂泊者.性别
  assert.equal(
    resolveRoverAvatarVariant('漂泊者', { actorGender: '', npcRoverGender: '女', fallbackVariant: 'm' }),
    'f'
  );

  // 4. 历史/未来章节预览无实时现场性别时，回退至 fallbackVariant
  assert.equal(
    resolveRoverAvatarVariant('漂泊者', { fallbackVariant: 'm' }),
    'm'
  );
  assert.equal(
    resolveRoverAvatarVariant('漂泊者', { fallbackVariant: 'neutral' }),
    'neutral'
  );
});

test('actor-identity: Yangyang Xuanling threshold and chapter weight calculation', () => {
  assert.equal(YANGYANG_XUANLING_WEIGHT, 3502);
  assert.equal(resolvePlotWeightFromStat({ 剧情: { 剧情权重: 3503 } }), 3503);
  assert.equal(resolvePlotWeightFromStat({}), 0);

  assert.equal(computeChapterPlotWeight('3.5', 2, false), 3502);
  assert.equal(computeChapterPlotWeight('3.5', 2, true), 3503);
  assert.equal(computeChapterPlotWeight('3.5', 3, false), 3503);

  assert.equal(isYangyangXuanling('秧秧', 3502), false);
  assert.equal(isYangyangXuanling('秧秧', 3503), true);
  assert.equal(isYangyangXuanling('秧秧（玄翎）', 1001), true);
  assert.equal(isYangyangXuanling('秧秧(玄翎)', 0), true);
  assert.equal(isYangyangXuanling('炽霞', 4000), false);
});

test('plot-logic avatar resolver: handles 女漂泊者, dual-Rover NPC female, Yangyang Xuanling, and 「心」', () => {
  // 女漂泊者 / 漂泊者(女) 不再回退为空字符串
  assert.equal(getActorAvatarPath('女漂泊者', 'm'), JOURNEY_ART_PATHS['rover-f']);
  assert.equal(resolveActorAvatarRelPath('女漂泊者', 'm'), JOURNEY_ART_PATHS['rover-f']);
  assert.equal(resolveActorAvatarRelPath('漂泊者(女)', 'm'), JOURNEY_ART_PATHS['rover-f']);
  assert.equal(resolveActorAvatarRelPath('男漂泊者', 'f'), JOURNEY_ART_PATHS['rover-m']);

  // 双漂泊者：玩家为男漂(m)，在场「漂泊者」角色性别为女 -> 显示女漂头像
  assert.equal(
    resolveActorAvatarRelPath('漂泊者', 'm', { actorGender: '女', npcRoverGender: '女' }),
    JOURNEY_ART_PATHS['rover-f']
  );

  // 秧秧：<= 3502 普通头像，> 3502 或显式玄翎 -> 玄翎头像
  assert.equal(resolveActorAvatarRelPath('秧秧', 'm', { plotWeight: 3502 }), 'Avatars/yangyang.webp');
  assert.equal(resolveActorAvatarRelPath('秧秧', 'm', { plotWeight: 3503 }), YANGYANG_XUANLING_AVATAR_PATH);
  assert.equal(resolveActorAvatarRelPath('秧秧（玄翎）', 'm', { plotWeight: 1001 }), YANGYANG_XUANLING_AVATAR_PATH);

  // 包裹引号与单字名安全：各种引号包裹的心都映射到 xinyuehu，鉴心不受影响
  assert.equal(resolveActorAvatarRelPath('「心」', 'm'), 'Avatars/xinyuehu.webp');
  assert.equal(resolveActorAvatarRelPath('“心”', 'm'), 'Avatars/xinyuehu.webp');
  assert.equal(resolveActorAvatarRelPath('「心」（心月狐）', 'm'), 'Avatars/xinyuehu.webp');
  assert.equal(resolveActorAvatarRelPath('鉴心', 'm'), 'Avatars/jianxin.webp');
  assert.equal(resolveActorAvatarRelPath('露希尔', 'm'), 'Avatars/luxier.webp');
});

test('plot-logic progress-model: extractPresentCast preserves character gender for live Rover disambiguation', () => {
  const cast = extractPresentCast({
    角色: {
      漂泊者: { 是否在场: true, 性别: '女', 关系状态: { 关系定位: '同行者' } },
      秧秧: { 是否在场: true, 性别: '女' },
      炽霞: { 是否在场: false, 性别: '女' },
    },
  });
  assert.equal(cast.length, 2);
  const rover = cast.find((p) => p.name === '漂泊者');
  assert.equal(rover?.gender, '女');
});

test('terminal mvu-role-resolver: re-exports shared Rover identity contract cleanly', () => {
  assert.equal(TERMINAL_ROVER_MALE, ROVER_KEY_MALE);
  assert.equal(TERMINAL_ROVER_FEMALE, ROVER_KEY_FEMALE);
  assert.equal(terminalGetRoverTokenGender('女漂泊者'), '女');
  assert.equal(terminalIsRoverRoleToken('女漂泊者'), true);
  assert.equal(
    resolveBuiltinRoverKeyFromMvu('女漂泊者', { 性别: '女' }, {
      玩家: { 是否是漂泊者: true },
      世界: { NPC漂泊者: { 是否存在: true, 性别: '女' } },
    }),
    ROVER_KEY_FEMALE
  );
});

test('status-bar portraits: uses shared actor-identity and prevents 天演溯心 / 莉莉贝 / 露西娅 substring false positives', async () => {
  // 防止无边界 includes 子串误匹配
  assert.equal(resolveCanonicalActorKey('天演溯心', PORTRAIT_MAP), '');
  assert.equal(findBuiltinPortraitKey('天演溯心'), '');
  assert.equal(hasPortraitSync('天演溯心'), false);
  assert.equal(getPortraitCountSync('天演溯心'), 0);
  assert.deepEqual(await getPortraitPool('天演溯心'), []);

  assert.equal(findBuiltinPortraitKey('莉莉贝'), '');
  assert.equal(findBuiltinPortraitKey('露西娅'), '');
  assert.equal(findBuiltinPortraitKey('大椿树'), '');

  // 正常精确名、引号包裹、括号副标题、漂泊者别名与秧秧玄翎均正常命中
  assert.equal(findBuiltinPortraitKey('心'), '心');
  assert.equal(findBuiltinPortraitKey('「心」'), '心');
  assert.equal(findBuiltinPortraitKey('“心”'), '心');
  assert.equal(findBuiltinPortraitKey('「心」（心月狐）'), '心');
  assert.equal(findBuiltinPortraitKey('鉴心'), '鉴心');

  for (const roverName of ['漂泊者', '女漂泊者', '男漂泊者', '漂泊者（女）', '漂泊者(男)']) {
    assert.equal(findBuiltinPortraitKey(roverName), '漂泊者', `expected 漂泊者 for ${roverName}`);
    assert.equal(hasPortraitSync(roverName), true);
  }

  for (const yyName of ['秧秧', '秧秧（玄翎）', '秧秧(玄翎)', '玄翎']) {
    assert.equal(findBuiltinPortraitKey(yyName), '秧秧', `expected 秧秧 for ${yyName}`);
    assert.equal(findAltPortrait(yyName), OFFICIAL_ALT_PORTRAITS['秧秧']);
    const pool = await getPortraitPool(yyName);
    assert.equal(pool.length, 2);
    assert.equal(pool[0].remote, PORTRAIT_MAP['秧秧']);
    assert.equal(pool[1].remote, OFFICIAL_ALT_PORTRAITS['秧秧']);
  }
});
