import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  COMPANION_CATALOG,
  REGIONS,
  STORY_CATALOG,
  VERSION_TITLES,
  getRegionForVersion,
  getVersionTitle,
} from '../packages/plot-logic/data/catalog.js';
import { ACTOR_AVATAR_PATHS, JOURNEY_ART_PATHS, getActorAvatarPath } from '../packages/plot-logic/data/journey-assets.js';
import { LOCAL_COMPANION_MAP, LOCAL_STORY_MAP } from '../packages/plot-logic/data/story-db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CATALOG_FILE = path.resolve(__dirname, '..', 'packages', 'plot-logic', 'data', 'catalog.js');

const SPOILER_AND_BANNED_RULES = [
  { label: '战斗胜负/终局结果剧透', re: /(?:最终击败|击败了|击溃|击碎|粉碎危机|终结了|终结.+?(?:命运|威胁)|斩断悲鸣|挽回.+?初心|救出|救回|救下)/ },
  { label: '谜底/真身揭晓剧透', re: /(?:真相大白|真相(?:终于)?浮现|真相(?:随之)?揭开|揭晓|揭开|揭露|揭破|真容|真正身份|真正(?:的)?名字)/ },
  { label: '结局/收束套话', re: /(?:尘埃落定|大结局|圆满落幕|圆满结束|风波平息|平息.+?危局)/ },
  { label: '角色牺牲剧透', re: /(?:牺牲自己|悲壮牺牲|献出生命)/ },
  { label: '网文/中二陈词滥调', re: /(?:宿命的齿轮|命运的齿轮|逆天改命)/ },
  { label: '打破第四面墙/技术黑话', re: /(?:本幕|玩家|解锁|\b(?:MVU|Shadow\s*DOM|CDN|Token)\b)/i },
  { label: '世界书/文案禁用破折号', re: /——/ },
];

function collectAllSummaries() {
  const list = [];
  for (const [id, entry] of Object.entries(STORY_CATALOG)) {
    list.push({ scope: 'STORY_CATALOG', id, title: entry.title, summary: entry.summary });
  }
  for (const [id, comp] of Object.entries(COMPANION_CATALOG)) {
    list.push({ scope: 'COMPANION_CATALOG', id, title: comp.title, summary: comp.summary });
    for (const part of comp.parts || []) {
      list.push({
        scope: 'COMPANION_CATALOG.parts',
        id: `${id}#${part.origPartNum}`,
        title: part.title,
        summary: part.summary,
      });
    }
  }
  return list;
}

test('STORY_CATALOG (65 幕主线) 与 COMPANION_CATALOG (14 项支线) 数量完整、非空且长度在 32~90 字符内', () => {
  const storyEntries = Object.entries(STORY_CATALOG);
  const compEntries = Object.entries(COMPANION_CATALOG);

  assert.equal(storyEntries.length, 65, `期望 65 幕主线剧情目录，实际为 ${storyEntries.length}`);
  assert.equal(compEntries.length, 14, `期望 14 项支线目录，实际为 ${compEntries.length}`);
  assert.equal(LOCAL_STORY_MAP.length, 20, `期望 20 个主线大版本，实际为 ${LOCAL_STORY_MAP.length}`);
  assert.equal(LOCAL_COMPANION_MAP.length, 14, `期望 14 项支线，实际为 ${LOCAL_COMPANION_MAP.length}`);
  assert.equal(STORY_CATALOG['3.4/1']?.weightPartNum, 4);
  assert.equal(STORY_CATALOG['3.4/2']?.weightPartNum, 5);
  assert.equal(COMPANION_CATALOG['赞妮']?.unlockAtVer, '2.2');
  assert.equal(COMPANION_CATALOG['唯你的长夏永不凋落']?.parts?.length, 2);
  assert.equal(COMPANION_CATALOG['边缘行者联动']?.parts?.length, 3);
  assert.equal(COMPANION_CATALOG['璇心如月寄尘情']?.parts?.length, 1);

  for (const [id, entry] of storyEntries) {
    assert.equal(typeof entry.summary, 'string', `STORY_CATALOG[${id}] summary 必须为字符串`);
    const trimmed = entry.summary.trim();
    assert.equal(trimmed, entry.summary, `STORY_CATALOG[${id}] summary 首尾不应有空白`);
    assert.ok(trimmed.length >= 32 && trimmed.length <= 90, `STORY_CATALOG[${id}] summary 长度异常 (${trimmed.length}): ${trimmed}`);
    assert.match(trimmed, /[。？！？」』”]$/, `STORY_CATALOG[${id}] summary 应以规范中文标点结尾: ${trimmed}`);
  }

  for (const [char, comp] of compEntries) {
    assert.equal(typeof comp.summary, 'string', `COMPANION_CATALOG[${char}] summary 必须为字符串`);
    const trimmed = comp.summary.trim();
    assert.equal(trimmed, comp.summary, `COMPANION_CATALOG[${char}] summary 首尾不应有空白`);
    assert.ok(trimmed.length >= 32 && trimmed.length <= 90, `COMPANION_CATALOG[${char}] summary 长度异常 (${trimmed.length}): ${trimmed}`);
    assert.match(trimmed, /[。？！？」』”]$/, `COMPANION_CATALOG[${char}] summary 应以规范中文标点结尾: ${trimmed}`);
    assert.ok(Array.isArray(comp.parts) && comp.parts.length >= 1, `COMPANION_CATALOG[${char}] parts 不应为空`);
    for (const part of comp.parts) {
      assert.ok(
        typeof part.summary === 'string' && part.summary.length >= 32 && part.summary.length <= 90,
        `COMPANION_CATALOG[${char}] 第 ${part.origPartNum} 幕分幕 summary 长度异常`
      );
    }
  }
});

test('全量 65 幕主线与 14 项支线梗概零剧透禁用词与破折号', () => {
  const all = collectAllSummaries();
  const violations = [];

  for (const item of all) {
    for (const rule of SPOILER_AND_BANNED_RULES) {
      const hit = item.summary.match(rule.re);
      if (hit) {
        violations.push(`[${item.scope} ${item.id} ${item.title}] 命中「${rule.label}」(${hit[0]}): ${item.summary}`);
      }
    }
  }

  assert.deepEqual(violations, [], `检测到剧透或禁用词违规:\n${violations.join('\n')}`);

  for (const region of REGIONS) {
    assert.ok(region.subtitle && !/——|玩家|解锁|MVU/.test(region.subtitle), `REGIONS[${region.id}] subtitle 不合规`);
  }
});

test('全部 id 唯一、全部 cast 有效映射至角色头像表、全部 ver 存在 VERSION_TITLES', () => {
  const raw = fs.readFileSync(CATALOG_FILE, 'utf8');
  const storyBlockMatch = raw.match(/export const STORY_CATALOG = Object\.freeze\(\{([\s\S]*?)\n\}\);/);
  assert.ok(storyBlockMatch, '未能定位 STORY_CATALOG 定义块');
  const rawStoryIds = [...storyBlockMatch[1].matchAll(/^\s*'(\d+\.\d+\/\d+)':\s*\{/gm)].map((m) => m[1]);
  assert.equal(rawStoryIds.length, 65, '源码中 STORY_CATALOG 键数应为 65');
  assert.equal(new Set(rawStoryIds).size, rawStoryIds.length, '源码中 STORY_CATALOG 存在重复 id');

  const compBlockMatch = raw.match(/export const COMPANION_CATALOG = Object\.freeze\(\{([\s\S]*?)\n\}\);/);
  assert.ok(compBlockMatch, '未能定位 COMPANION_CATALOG 定义块');
  const rawCompIds = [...compBlockMatch[1].matchAll(/^\s*((?:'[^']+'|[^\s:]+)):\s*buildSideQuest\(/gm)].map((m) => m[1]);
  assert.equal(rawCompIds.length, 14, '源码中 COMPANION_CATALOG 键数应为 14');
  assert.equal(new Set(rawCompIds).size, rawCompIds.length, '源码中 COMPANION_CATALOG 存在重复键');
  for (const sqArt of ['sq-fallen-leaves', 'sq-old-man-whale', 'sq-your-summer', 'sq-zephyr-journey', 'sq-edgerunners', 'sq-moonlike-heart']) {
    assert.ok(Object.hasOwn(JOURNEY_ART_PATHS, sqArt), `JOURNEY_ART_PATHS 缺少支线插画: ${sqArt}`);
  }

  for (const [id, entry] of Object.entries(STORY_CATALOG)) {
    const m = id.match(/^(\d+\.\d+)\/(\d+)$/);
    assert.ok(m, `非法章节 id 格式: ${id}`);
    const ver = m[1];
    assert.ok(Object.hasOwn(VERSION_TITLES, ver), `STORY_CATALOG[${id}] 所属版本 ${ver} 缺少 VERSION_TITLES`);
    assert.ok(getVersionTitle(ver).length > 0, `getVersionTitle(${ver}) 返回为空`);
    assert.equal(getRegionForVersion(ver).isFallback, undefined, `版本 ${ver} 未映射到四大正式地域`);

    assert.equal(entry.date, undefined, `STORY_CATALOG[${id}] 不应包含静态 date 字段`);
    assert.equal(entry.dateBasis, undefined, `STORY_CATALOG[${id}] 不应包含静态 dateBasis 字段`);
    for (const op of entry.openings || []) {
      assert.equal(op.时间, undefined, `STORY_CATALOG[${id}] openings 不应包含静态 时间 字段`);
    }
    assert.ok(Array.isArray(entry.cast) && entry.cast.length > 0, `STORY_CATALOG[${id}] cast 不应为空`);
    for (const actor of entry.cast) {
      const hasAvatar = Boolean(getActorAvatarPath(actor, 'm')) || Object.hasOwn(ACTOR_AVATAR_PATHS, actor);
      assert.ok(hasAvatar, `STORY_CATALOG[${id}] cast 中存在未映射角色: ${actor}`);
    }
  }

  for (const [char, comp] of Object.entries(COMPANION_CATALOG)) {
    assert.equal(comp.character, char, `COMPANION_CATALOG[${char}].character 与键名不一致`);
    assert.ok(Object.hasOwn(VERSION_TITLES, comp.sourceVer), `伴星 ${char} sourceVer(${comp.sourceVer}) 缺少 VERSION_TITLES`);
    assert.ok(Object.hasOwn(VERSION_TITLES, comp.unlockAtVer), `伴星 ${char} unlockAtVer(${comp.unlockAtVer}) 缺少 VERSION_TITLES`);
    assert.equal(comp.date, undefined, `COMPANION_CATALOG[${char}] 不应包含静态 date 字段`);
    assert.equal(comp.dateBasis, undefined, `COMPANION_CATALOG[${char}] 不应包含静态 dateBasis 字段`);
    for (const part of comp.parts || []) {
      assert.equal(part.date, undefined, `COMPANION_CATALOG[${char}] 分幕不应包含静态 date 字段`);
      assert.equal(part.dateBasis, undefined, `COMPANION_CATALOG[${char}] 分幕不应包含静态 dateBasis 字段`);
    }
    assert.ok(Array.isArray(comp.cast) && comp.cast.length > 0, `COMPANION_CATALOG[${char}] cast 不应为空`);
    for (const actor of comp.cast) {
      const hasAvatar = Boolean(getActorAvatarPath(actor, 'm')) || Object.hasOwn(ACTOR_AVATAR_PATHS, actor);
      assert.ok(hasAvatar, `COMPANION_CATALOG[${char}] cast 中存在未映射角色: ${actor}`);
    }
  }

  for (const verObj of LOCAL_STORY_MAP) {
    verObj.parts.forEach((_, idx) => {
      const id = `${verObj.version}/${idx + 1}`;
      assert.ok(Object.hasOwn(STORY_CATALOG, id), `LOCAL_STORY_MAP 条目 ${id} 在 STORY_CATALOG 中缺失`);
    });
  }
  for (const comp of LOCAL_COMPANION_MAP) {
    assert.ok(Object.hasOwn(COMPANION_CATALOG, comp.character), `LOCAL_COMPANION_MAP 角色 ${comp.character} 在 COMPANION_CATALOG 中缺失`);
  }
});
