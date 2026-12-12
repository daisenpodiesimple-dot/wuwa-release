/**
 * @file oracle-worldbook.js
 * @description 故事神鱼世界书读取（✍️章节解析与自选、00_📌 / [mvu_update] / 人格Pro词条 EJS渲染、隐藏代码变量打包）
 */

import { resolveActiveStoryMap } from '../../../shared/contracts/story-shared.js';
import { compareVersionStr, getCompanionStatusList, getCompletedSideQuestsMap } from '../../../shared/contracts/companion.js';
import { apiGetChatMessages, apiGetLastMessageId } from './host-env.js';
import { fxResolveTargetWb } from './worldbook-sync.js';
import {
  loadBoundWorldbookEntries,
  prepareEjsContext,
  renderEjsText,
} from './services/worldbook-ejs.js';
import {
  KEY_VER_PART_RE,
  STORY_NAME_RE,
  buildSystemInternalStateBlock,
  cleanEntryTitle,
  collectEntryKeys,
  formatBriefAnchor,
  matchCompanionByStep,
  parseStoryAnchorContent,
  resolveActiveCompanionMap,
  resolveCurrentChapterInfo,
} from './oracle-wb-helpers.js';

export {
  buildSystemInternalStateBlock,
  parseStoryAnchorContent,
  resolveCurrentChapterInfo,
};

const GH_CDN_ROOT =
  'https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/';
export const LEVIATHAN_COLOR_URL = `${GH_CDN_ROOT}TerminalIcons/leviathan_color.svg`;
export const ABBY_AVATAR_URL = `${GH_CDN_ROOT}Abby/dazhaohu.png`;
export const AIMEISI_AVATAR_URL = `${GH_CDN_ROOT}TerminalIcons/aimisi_pixel.webp`;

export function getOraclePersonaAvatarUrl(personaId) {
  if (personaId === 'abby') return ABBY_AVATAR_URL;
  if (personaId === 'aimeisi') return AIMEISI_AVATAR_URL;
  return LEVIATHAN_COLOR_URL;
}

export async function readBoundWorldbookEntries() {
  const bookName = fxResolveTargetWb();
  if (!bookName) return { bookName: '', entries: [] };
  const { entries } = await loadBoundWorldbookEntries({ bookNames: [bookName] });
  return { bookName, entries };
}

export async function renderWorldbookEjs(rawContent, statData = null, ejsCtx = null) {
  const text = String(rawContent || '');
  if (!text || !text.includes('<%')) return text;
  const out = await renderEjsText(text, { statData, ejsCtx, stripTagsOnError: true });
  const trimmed = String(out || '').trim();
  return trimmed || text.replace(/<%[\s\S]*?%>/g, '').trim();
}

export async function loadStoryWorldbookCatalog() {
  const { bookName, entries } = await readBoundWorldbookEntries();
  const byKey = new Map();

  for (const entry of entries) {
    const rawName = String(entry?.name || entry?.comment || '').trim();
    if (!rawName.includes('✍️')) continue;

    let major = 0;
    let minor = 0;
    let part = 0;
    let title = '';
    const nameMatch = rawName.match(STORY_NAME_RE);
    if (nameMatch) {
      major = parseInt(nameMatch[1], 10);
      minor = parseInt(nameMatch[2], 10);
      part = parseInt(nameMatch[3], 10);
      title = cleanEntryTitle(nameMatch[4]);
    } else {
      const keys = collectEntryKeys(entry);
      const km = keys.map((k) => k.match(KEY_VER_PART_RE)).find(Boolean);
      if (!km) continue;
      major = parseInt(km[1], 10);
      minor = parseInt(km[2], 10);
      part = parseInt(km[3], 10);
      title = cleanEntryTitle(rawName.replace(/✍️/g, ''));
    }

    if (!Number.isFinite(part) || part < 1) continue;
    const version = `${major}.${minor}`;
    const key = `v${version} P${part}`;
    const isTrad = /\(繁\)|（繁）/.test(rawName);
    const enabled = entry?.enabled !== false;
    const score = (enabled ? 4 : 0) + (isTrad ? 0 : 2) + (entry?.content ? 1 : 0);
    const compInfo = matchCompanionByStep(version, part, title, rawName);

    const prev = byKey.get(key);
    if (!prev || score > prev._score) {
      byKey.set(key, {
        key,
        version,
        major,
        minor,
        part,
        title: title || key,
        rawName,
        enabled,
        isCompanion: compInfo.isCompanion,
        companionCharacter: compInfo.character,
        companionDisplayName: compInfo.displayName,
        questType: compInfo.questType,
        content: String(entry?.content || ''),
        _score: score,
        anchor: parseStoryAnchorContent(entry),
      });
    }
  }

  const list = [...byKey.values()].sort(
    (a, b) => a.major * 10000 + a.minor * 100 + a.part - (b.major * 10000 + b.minor * 100 + b.part)
  );
  const mainlineList = list.filter((it) => !it.isCompanion);
  const sideList = list.filter((it) => it.isCompanion);
  return { bookName, entries, list, mainlineList, sideList, byKey };
}

function buildUnlockedSideBriefLines(statData, anchorVer, sideList) {
  const companionMap = resolveActiveCompanionMap();
  const statusList = getCompanionStatusList(anchorVer, companionMap, getCompletedSideQuestsMap(statData), {
    isPostScript: true,
  });
  const pending = statusList
    .filter((sq) => sq.unlocked && !sq.completed)
    .sort(
      (a, b) =>
        Number(b.isNewThisVersion) - Number(a.isNewThisVersion) ||
        compareVersionStr(b.unlockAtVer || b.sourceVer, a.unlockAtVer || a.sourceVer)
    )
    .slice(0, 6);
  const lines = [];
  for (const sq of pending) {
    const firstItem = sideList.find((it) => it.companionCharacter === sq.character);
    const tag = sq.isNewThisVersion ? '本版新解锁支线' : '已解锁待体验支线';
    if (firstItem) {
      lines.push(`${formatBriefAnchor(firstItem, tag)}（支线键名：${sq.character}）`);
    } else {
      lines.push(`- [${tag}] ${sq.displayName}（支线键名：${sq.character}）`);
    }
  }
  return lines;
}

export async function buildStoryOutlinePack(statData, { windowSize = 1, manualKeys = null } = {}) {
  const storyMap = resolveActiveStoryMap([]);
  const { bookName, list, mainlineList, sideList, byKey } = await loadStoryWorldbookCatalog();
  const cur = resolveCurrentChapterInfo(statData, storyMap, list);
  const currentKey = `v${cur.version} P${cur.part}`;

  const customList = Array.isArray(manualKeys) && manualKeys.length > 0
    ? manualKeys.map((k) => byKey.get(k)).filter(Boolean)
    : null;

  if (customList && customList.length > 0) {
    const ejsCtx = await prepareEjsContext(statData);
    const blocks = [];
    for (const item of customList) {
      const fullText = await renderWorldbookEjs(item.content, statData, ejsCtx);
      const label = item.isCompanion ? '自选支线' : '自选章节';
      blocks.push(`=== [${label}] ${item.key}：${item.title} ===\n${fullText}`);
    }
    return {
      bookName,
      isManual: true,
      currentKey,
      currentDisplay: cur.display,
      fedSummary: `自选 ${customList.length} 章`,
      fedKeys: customList.map((x) => x.key),
      promptText: blocks.join('\n\n'),
      catalog: list,
    };
  }

  const rawHit = byKey.get(currentKey);
  const matchesTrack = (it) =>
    Boolean(it) && (cur.sideQuest ? it.isCompanion && it.companionCharacter === cur.sideQuest.character : !it.isCompanion);
  let currentItem = matchesTrack(rawHit) ? rawHit : null;
  if (!currentItem) {
    if (cur.sideQuest) {
      currentItem = sideList.find((x) => x.companionCharacter === cur.sideQuest.character && x.version === cur.version)
        || sideList.find((x) => x.companionCharacter === cur.sideQuest.character) || null;
    } else {
      const sameVerMain = mainlineList.filter((x) => x.version === cur.version);
      if (sameVerMain.length > 0) {
        const rawIdx = parseInt(statData?._storyState?.partIdx, 10);
        const idx = cur.mode === 'epilogue'
          ? sameVerMain.length - 1
          : (Number.isFinite(rawIdx) ? Math.max(0, Math.min(rawIdx, sameVerMain.length - 1)) : 0);
        currentItem = sameVerMain[idx];
      }
    }
  }

  // 支线模式：只投喂当前支线当前幕原文 + 当前支线其余幕摘要 + 主线冻结断点说明
  if (cur.mode === 'side' && cur.sideQuest) {
    const sq = cur.sideQuest;
    const sameSideItems = sideList.filter((it) => it.companionCharacter === sq.character);
    const sections = [];
    const fedKeys = [];
    if (currentItem) {
      const fullText = await renderWorldbookEjs(currentItem.content, statData);
      sections.push(
        `=== [当前支线原文 · ${sq.displayName}（第 ${sq.stepIdx + 1}/${sq.totalSteps} 幕）] ${currentItem.key}：${currentItem.title} ===\n${fullText}`
      );
      fedKeys.push(currentItem.key);
    } else {
      sections.push(`=== [当前支线 · ${sq.displayName}] ${cur.display}（世界书中未匹配到对应 ✍️ 条目）===`);
    }
    const curOrder = cur.part;
    const otherActs = sameSideItems.filter((it) => it !== currentItem);
    if (otherActs.length) {
      const lines = otherActs.map((it) => {
        const verCmp = compareVersionStr(it.version, cur.version);
        const isBefore = verCmp !== 0 ? verCmp < 0 : it.part < curOrder;
        return formatBriefAnchor(it, isBefore ? '支线前幕' : '支线后幕');
      });
      sections.push(`【当前支线其余幕摘要（用于判断是否推进至下一幕或完结）】\n${lines.join('\n')}`);
      otherActs.forEach((it) => fedKeys.push(it.key));
    }
    if (cur.returnMainDisplay) {
      sections.push(`【主线冻结断点】主线当前停留在 ${cur.returnMainDisplay}（支线期间主线进度与剧情权重刻意冻结，完结或退出支线后自动恢复）。`);
    }
    return {
      bookName,
      isManual: false,
      currentKey,
      currentDisplay: cur.display,
      fedSummary: `支线 ${sq.displayName}（${fedKeys.length} 条）`,
      fedKeys,
      promptText: sections.join('\n\n'),
      catalog: list,
    };
  }

  const win = Math.max(1, Math.min(2, Number(windowSize) || 1));
  const versionSet = new Set();
  storyMap.forEach((s) => { if (s?.version) versionSet.add(s.version); });
  mainlineList.forEach((item) => { if (item?.version) versionSet.add(item.version); });
  const anchorVer = cur.mainlineVersion || cur.version;
  if (anchorVer && versionSet.size === 0) versionSet.add(anchorVer);
  const versionOrder = [...versionSet].sort(compareVersionStr);

  const rawCurVerIdx = versionOrder.indexOf(anchorVer);
  const curVerIdx = rawCurVerIdx >= 0 ? rawCurVerIdx : Math.max(0, versionOrder.length - 1);
  const minIdx = Math.max(0, curVerIdx - win);
  const maxIdx = Math.min(versionOrder.length - 1, curVerIdx + win);

  const siblingItems = [];
  const pastItems = [];
  const futureItems = [];
  for (const item of mainlineList) {
    const vIdx = versionOrder.indexOf(item.version);
    if (vIdx < minIdx || vIdx > maxIdx || item === currentItem) continue;
    if (vIdx < curVerIdx) pastItems.push(item);
    else if (vIdx > curVerIdx) futureItems.push(item);
    else siblingItems.push(item);
  }

  const sections = [];
  if (currentItem) {
    const fullText = await renderWorldbookEjs(currentItem.content, statData);
    const curTag = cur.mode === 'epilogue' ? '当前主线章节原文（当前处于后日谈）' : '当前章节原文';
    sections.push(`=== [${curTag}] ${currentItem.key}：${currentItem.title} ===\n${fullText}`);
  } else {
    sections.push(`=== [当前章节] ${cur.display}（世界书中未匹配到对应 ✍️ 条目）===`);
  }
  if (siblingItems.length) {
    sections.push('【同版本其他主线章节摘要】\n' + siblingItems.map((it) => formatBriefAnchor(it, '同版')).join('\n'));
  }
  if (pastItems.length) {
    sections.push('【前序主线版本摘要】\n' + pastItems.map((it) => formatBriefAnchor(it, '前章')).join('\n'));
  }
  if (futureItems.length) {
    sections.push('【后续主线版本摘要（用于判断是否提前演了后续主线或应切章）】\n' + futureItems.map((it) => formatBriefAnchor(it, '后章')).join('\n'));
  }
  if (cur.mode === 'epilogue') {
    const sideLines = buildUnlockedSideBriefLines(statData, anchorVer, sideList);
    if (sideLines.length) {
      sections.push('【当前已解锁待体验支线摘要（后日谈可随时开启，若正文已演进对应支线情节可建议切入）】\n' + sideLines.join('\n'));
    }
  }

  const fedKeys = [
    ...(currentItem ? [currentItem.key] : []),
    ...siblingItems.map((x) => x.key),
    ...pastItems.map((x) => x.key),
    ...futureItems.map((x) => x.key),
  ];
  const fedSummary = fedKeys.length > 0 ? `自动 ±${win}（${fedKeys.length} 条）` : bookName ? '无匹配章节' : '未绑定世界书';

  return {
    bookName,
    isManual: false,
    currentKey,
    currentDisplay: cur.display,
    fedSummary,
    fedKeys,
    promptText: sections.join('\n\n'),
    catalog: list,
  };
}

export async function renderCurrentStatusVariableBlock(statData) {
  const { entries } = await readBoundWorldbookEntries();
  const statusEntries = entries.filter((e) => {
    const n = String(e?.name || e?.comment || '');
    return n.includes('00_📌') && (n.includes('[默认]') || n.includes('[精简]'));
  });
  const picked =
    statusEntries.find((e) => e?.enabled !== false && String(e?.name || e?.comment || '').includes('[默认]')) ||
    statusEntries.find((e) => e?.enabled !== false) ||
    statusEntries.find((e) => String(e?.name || e?.comment || '').includes('[默认]')) ||
    statusEntries[0];

  if (picked?.content) {
    const rendered = await renderWorldbookEjs(picked.content, statData);
    if (rendered && rendered.includes('<status_current_variable>')) return rendered;
    if (rendered) return `<status_current_variable>\n${rendered}\n</status_current_variable>`;
  }
  const fallback = statData ? JSON.stringify(statData, null, 1) : '（暂无 MVU 状态数据）';
  return `<status_current_variable>\n${fallback}\n</status_current_variable>`;
}

// Preserve reference examples through MVU's ordinary-request UpdateVariable cleanup.
export function formatOracleUpdateReference(text) {
  return String(text || '').replace(/(^|\r?\n)(?=<UpdateVariable\b)/gi, '$1    ');
}

export async function readOracleMvuRules(statData) {
  const { entries } = await readBoundWorldbookEntries();
  const findPair = (keyword) => {
    const all = entries.filter((e) => String(e?.name || e?.comment || '').includes(keyword));
    if (!all.length) return { enabled: false, entry: null };
    const active = all.find((e) => e?.enabled !== false);
    if (active) return { enabled: true, entry: active };
    const def = all.find((e) => String(e?.name || e?.comment || '').includes('[默认]')) || all[0];
    return { enabled: false, entry: def };
  };

  const rulePair = findPair('[mvu_update]变量更新规则');
  const fmtPair = findPair('[mvu_update]变量输出格式');
  const parts = [];
  if (rulePair.entry?.content) {
    parts.push('【变量更新规则】\n' + (await renderWorldbookEjs(rulePair.entry.content, statData)));
  }
  if (fmtPair.entry?.content) {
    let fmtText = await renderWorldbookEjs(fmtPair.entry.content, statData);
    fmtText = fmtText.replace(/\n\s*7\.\s*禁词规避：[\s\S]*?(?=\n\s*<\/Analysis>)/, '');
    parts.push('【变量输出格式】\n' + fmtText);
  }
  return parts.length ? `<card_mvu_rules>\n以下条目提供本轮变量操作的字段定义、更新依据与补丁格式。请结合随后给出的当前状态，按后文已有的思维链和本轮任务格式完成处理。\n${formatOracleUpdateReference(parts.join('\n\n'))}\n</card_mvu_rules>` : '';
}

/**
 * 若当前说话人格指定了 Pro 词条（如小爱同学 -> 爱弥斯 [Pro]），且该词条在世界书里未启用，则主动读取并跑 EJS 补发
 */
export async function readPersonaProEntryIfDisabled(charName, statData) {
  if (!charName) return '';
  const { entries } = await readBoundWorldbookEntries();
  const proEntry = entries.find((e) => {
    const n = String(e?.name || e?.comment || '');
    return /\[Pro\]/i.test(n) && n.includes(charName);
  });
  if (!proEntry?.content || proEntry.enabled !== false) return '';
  return await renderWorldbookEjs(proEntry.content, statData);
}

/**
 * 找到正文里最新一条真实用户楼层（放入资料块前置，触发世界书扫描且不抢占末尾指令注意力）
 */
export function getLatestRealUserFloorRef() {
  try {
    const lastId = apiGetLastMessageId();
    if (lastId < 0) return '';
    const opts = { role: 'all', hide_state: 'all', include_swipes: false };
    for (let id = lastId; id >= 0; id--) {
      const m = apiGetChatMessages(id, opts)?.[0];
      if (!m || m.role !== 'user' || m.data?.is_feixun_record) continue;
      const body = String(m.message || '').trim();
      if (!body) continue;
      return `[${m.name || '玩家'} · 第 #${id} 楼] ${body}`;
    }
  } catch { /* ignore */ }
  return '';
}
