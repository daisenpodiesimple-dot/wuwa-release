import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  BUILTIN_COMPANIONS,
  OFFICIAL_SIDE_QUEST_KEYS,
  computeAutoCompletedCompanions,
} from '../shared/contracts/companion.js';
import { LOCAL_STORY_MAP } from '../packages/plot-logic/data/story-db.js';
import { STORY_CATALOG } from '../packages/plot-logic/data/catalog.js';
import { BUILTIN_OPENING_PRESETS } from '../packages/regex-opening/data/presets-catalog.js';
import {
  injectCompanionFieldsIntoYaml,
  injectCompanionIntoPresetText,
} from '../packages/regex-opening/core/companion-init.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PRESETS_DIR = path.resolve(__dirname, '..', 'packages', 'regex-opening', 'presets');

function extractPresetStoryState(rawText) {
  const blockMatch = rawText.match(/_storyState:\s*\r?\n([\s\S]*?)(?:\r?\n\S|\r?\n<\/initvar>|$)/);
  if (!blockMatch) return null;
  const block = blockMatch[1];
  const getNum = (k) => {
    const m = block.match(new RegExp(`^\\s*${k}:\\s*(\\d+)`, 'm'));
    return m ? Number(m[1]) : null;
  };
  const getBool = (k) => {
    const m = block.match(new RegExp(`^\\s*${k}:\\s*(true|false)`, 'm'));
    return m ? m[1] === 'true' : null;
  };
  const getStr = (k) => {
    const m = block.match(new RegExp(`^\\s*${k}:\\s*['"]?([^\\s'"]+)['"]?`, 'm'));
    return m ? m[1] : null;
  };
  return {
    majorVerIdx: getNum('majorVerIdx'),
    partIdx: getNum('partIdx'),
    isPostScript: getBool('isPostScript'),
    anchorVer: getStr('_anchorVer'),
  };
}

test('全部精选开场预设 majorVerIdx 与 20 版纯主线 LOCAL_STORY_MAP 精确零偏差对齐', () => {
  assert.equal(LOCAL_STORY_MAP.length, 20);

  const expectedAnchors = new Map([
    ['preset-14-moning.txt', { ver: '3.0', idx: 11 }],
    ['preset-04-aimisi-lake.txt', { ver: '3.1', idx: 12 }],
    ['preset-05-aimisi-live.txt', { ver: '3.1', idx: 12 }],
    ['preset-03-aimisi-roof.txt', { ver: '3.3', idx: 14 }],
    ['preset-01-xin.txt', { ver: '3.7', idx: 18 }],
    ['preset-16-lili.txt', { ver: '3.8', idx: 19 }],
  ]);

  const files = fs.readdirSync(PRESETS_DIR).filter((f) => f.endsWith('.txt')).sort();
  assert.equal(files.length, BUILTIN_OPENING_PRESETS.length);

  for (const file of files) {
    const raw = fs.readFileSync(path.join(PRESETS_DIR, file), 'utf8');
    const st = extractPresetStoryState(raw);
    assert.ok(st, `${file} 缺少 _storyState 块`);
    if (st.anchorVer === '9.0') {
      assert.equal(st.majorVerIdx, 100, `${file} 最新动态预设应保持 sentinel majorVerIdx=100`);
      continue;
    }
    assert.ok(
      Number.isInteger(st.majorVerIdx) && st.majorVerIdx >= 0 && st.majorVerIdx < LOCAL_STORY_MAP.length,
      `${file} majorVerIdx(${st.majorVerIdx}) 越界`
    );
    const mappedVer = LOCAL_STORY_MAP[st.majorVerIdx];
    assert.equal(
      mappedVer.version,
      st.anchorVer,
      `${file} majorVerIdx(${st.majorVerIdx}) 指向 ${mappedVer.version}，与 _anchorVer(${st.anchorVer}) 不一致`
    );
    assert.ok(
      Number.isInteger(st.partIdx) && st.partIdx >= 0 && st.partIdx < mappedVer.parts.length,
      `${file} partIdx(${st.partIdx}) 超出 ${mappedVer.version} 幕数`
    );
    assert.ok(
      Object.hasOwn(STORY_CATALOG, `${mappedVer.version}/${st.partIdx + 1}`),
      `${file} STORY_CATALOG 缺少对应条目`
    );

    if (expectedAnchors.has(file)) {
      const exp = expectedAnchors.get(file);
      assert.equal(st.anchorVer, exp.ver, `${file} 版本应为 ${exp.ver}`);
      assert.equal(st.majorVerIdx, exp.idx, `${file} majorVerIdx 应精确等于 ${exp.idx}`);
    }
  }
});

test('开场支线记忆初始化涵盖全部 14 项统一支线并自动写入 preset <initvar>', () => {
  assert.equal(BUILTIN_COMPANIONS.length, 14);
  for (const key of OFFICIAL_SIDE_QUEST_KEYS) {
    assert.ok(BUILTIN_COMPANIONS.some((c) => c.character === key), `BUILTIN_COMPANIONS 缺少官方支线: ${key}`);
  }

  const mapAt38 = computeAutoCompletedCompanions('3.8', BUILTIN_COMPANIONS);
  assert.equal(Object.keys(mapAt38).length, 14);
  assert.equal(Object.values(mapAt38).every(Boolean), true);

  const mapAt22 = computeAutoCompletedCompanions('2.2', BUILTIN_COMPANIONS);
  assert.equal(mapAt22.吟霖, true);
  assert.equal(mapAt22.叶落无声, true);
  assert.equal(mapAt22.老人鱼海, true);
  assert.equal(Boolean(mapAt22.赞妮), false);
  assert.equal(Boolean(mapAt22.唯你的长夏永不凋落), false);

  const liliRaw = fs.readFileSync(path.join(PRESETS_DIR, 'preset-16-lili.txt'), 'utf8');
  const injected = injectCompanionIntoPresetText(liliRaw, true);
  assert.ok(injected.includes('  已完成支线:\r\n') || injected.includes('  已完成支线:\n'));
  assert.ok(injected.includes('    边缘行者联动: true'));
  assert.ok(injected.includes('    璇心如月寄尘情: true'));
  assert.ok(injected.includes('  当前支线: null'));
  assert.ok(!injected.includes('已完成支线: {'), '不应输出单行 JSON 流式映射');
  assert.ok(!injected.includes('已完成伴星'), '不应残留旧键 已完成伴星');
  assert.ok(!injected.includes('当前伴星'), '不应残留旧键 当前伴星');
  assert.ok(injected.includes('_schemaVer: 4'));

  const injectedOff = injectCompanionIntoPresetText(liliRaw, false);
  assert.ok(injectedOff.includes('  已完成支线: {}'));
  assert.ok(injectedOff.includes('  当前支线: null'));
  assert.ok(!injectedOff.includes('已完成伴星'));
  assert.ok(!injectedOff.includes('当前伴星'));
});

test('injectCompanionFieldsIntoYaml 就地迁移旧键 已完成伴星/当前伴星 并去重不残留重复键', () => {
  // 1. 纯旧键（含多行块级子项与非空当前伴星） -> 就地替换为新键并清理旧子项
  const legacyBlockYaml = [
    '_storyState:',
    '  majorVerIdx: 3',
    '  partIdx: 2',
    '剧情:',
    '  剧情显示: v1.3 后日谈',
    '  已完成伴星:',
    '    旧条目A: true',
    '    旧条目B: true',
    '  当前伴星: 吟霖',
    '  战斗状态: 非战斗',
  ].join('\n');

  const migrated = injectCompanionFieldsIntoYaml(legacyBlockYaml, {
    completedMap: { 吟霖: true, 长离: true },
    autoUnlock: true,
  });
  assert.ok(migrated.includes('  已完成支线:\n    吟霖: true\n    长离: true'));
  assert.ok(migrated.includes('  当前支线: null'));
  assert.ok(migrated.includes('  战斗状态: 非战斗'));
  assert.ok(!migrated.includes('已完成伴星'), '迁移后不应残留 已完成伴星');
  assert.ok(!migrated.includes('当前伴星'), '迁移后不应残留 当前伴星');
  assert.ok(!migrated.includes('旧条目A'), '旧块级映射子项应被完整清理');
  assert.ok(!migrated.includes('旧条目B'), '旧块级映射子项应被完整清理');

  // 2. 新旧键并存的混合 YAML -> 去重仅保留一份新键且无旧键残留
  const mixedDupYaml = [
    '_storyState:',
    '  majorVerIdx: 4',
    '剧情:',
    '  已完成伴星:',
    '    折枝: true',
    '  已完成支线: {}',
    '  当前伴星: 椿',
    '  当前支线: 吟霖',
    '  战斗状态: 非战斗',
  ].join('\r\n');

  const deduped = injectCompanionFieldsIntoYaml(mixedDupYaml, {
    completedMap: { 吟霖: true },
    autoUnlock: true,
  });
  assert.equal((deduped.match(/^\s+已完成支线:/gm) || []).length, 1, '已完成支线 只能出现一次');
  assert.equal((deduped.match(/^\s+当前支线:/gm) || []).length, 1, '当前支线 只能出现一次');
  assert.ok(deduped.includes('  已完成支线:\r\n    吟霖: true'));
  assert.ok(deduped.includes('  当前支线: null'));
  assert.ok(!deduped.includes('已完成伴星'));
  assert.ok(!deduped.includes('当前伴星'));
  assert.ok(!deduped.includes('折枝: true'));
});
