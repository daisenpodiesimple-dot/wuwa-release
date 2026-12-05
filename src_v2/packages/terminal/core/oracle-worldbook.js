/**
 * @file oracle-worldbook.js
 * @description 故事神「鱼」世界书读取（✍️章节解析与自选、00_📌 / [mvu_update] / 人格Pro词条 EJS渲染、隐藏代码变量打包）
 */

import { resolveActiveStoryMap } from '../../../shared/contracts/story-shared.js';
import { readLatestMvuData } from '../../../shared/contracts/mvu-keys.js';
import {
  getHostWin,
  resolveApiFn,
  apiGetChatMessages,
  apiGetLastMessageId,
} from './host-env.js';
import { fxResolveTargetWb } from './worldbook-sync.js';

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

const STORY_NAME_RE = /✍️\s*v(\d+)\.(\d+)[\s_]*[Pp](?:art\s*)?(\d+)\s*(?:[：:]|\s+)\s*(.+)$/;
const KEY_VER_PART_RE = /v(\d+)\.(\d+)[\s_]*[Pp](?:art\s*)?(\d+)/i;

function cleanEntryTitle(raw) {
  return String(raw || '')
    .replace(/^(?:\(简\)|（简）|\(繁\)|（繁）)\s*/, '')
    .replace(/^🌙\s*/, '')
    .replace(/\s*\[@[^\]]+\]\s*$/, '')
    .replace(/(?:[\s_]+@[^\s\]]+|@[^\s\])）]+)\s*$/, '')
    .replace(/\s*（(上|中|下)）/g, ' ($1)')
    .trim();
}

function collectEntryKeys(entry) {
  const raw = [];
  if (Array.isArray(entry?.strategy?.keys)) raw.push(...entry.strategy.keys);
  if (Array.isArray(entry?.keys)) raw.push(...entry.keys);
  if (Array.isArray(entry?.key)) raw.push(...entry.key);
  return raw
    .map((k) => {
      if (k instanceof RegExp) return k.source;
      if (typeof k === 'string') return k.replace(/^\/|\/[gimsuy]*$/g, '');
      return '';
    })
    .filter(Boolean);
}

export async function readBoundWorldbookEntries() {
  const bookName = fxResolveTargetWb();
  if (!bookName) return { bookName: '', entries: [] };

  const getWb = resolveApiFn('getWorldbook');
  if (getWb) {
    try {
      const list = await getWb(bookName);
      if (Array.isArray(list)) return { bookName, entries: list };
    } catch { /* fallback */ }
  }

  const hw = getHostWin();
  const th = globalThis.TavernHelper || hw?.TavernHelper;
  if (th && typeof th.getLorebookEntries === 'function') {
    try {
      const list = await th.getLorebookEntries(bookName);
      if (Array.isArray(list)) return { bookName, entries: list };
    } catch { /* ignore */ }
  }
  return { bookName, entries: [] };
}

export async function renderWorldbookEjs(rawContent, statData = null) {
  const text = String(rawContent || '');
  if (!text || !text.includes('<%')) return text;
  const hw = getHostWin();
  if (hw?.EjsTemplate && typeof hw.EjsTemplate.evalTemplate === 'function') {
    try {
      const ejsCtx = await hw.EjsTemplate.prepareContext();
      const curStat = statData || readLatestMvuData(-1)?.stat_data || null;
      if (curStat) ejsCtx.mvu = curStat;
      const out = await hw.EjsTemplate.evalTemplate(text, ejsCtx);
      if (typeof out === 'string' && out.trim()) return out.trim();
    } catch (e) {
      console.warn('[终端·故事神鱼] EJS 渲染异常，启用纯文本兜底:', e);
    }
  }
  return text.replace(/<%[\s\S]*?%>/g, '').trim();
}

function extractSection(text, headerRe) {
  const m = headerRe.exec(text);
  if (!m) return '';
  const start = m.index + m[0].length;
  const rest = text.slice(start);
  const next = rest.search(/\n(?:\[[^\]]{2,20}\]|::\s*主[线線]事件|---+|#{1,3}\s+)/);
  return (next >= 0 ? rest.slice(0, next) : rest).trim();
}

export function parseStoryAnchorContent(entry) {
  const text = String(entry?.content || '');
  const coreGoal = extractSection(text, /\[章[节節]核心目[标標]\]/i).slice(0, 360);
  const preState = extractSection(text, /\[章[节節]前置[状狀][态態]\]/i).slice(0, 300);
  const endCondition = extractSection(text, /\[章[节節][终終]止[条條]件\]/i).slice(0, 320);

  let expectedLocation = '';
  const locMatch = preState.match(/(?:[-*•]\s*)?(?:预期|預期|初始|所在)?地[点點](?:\/环[境境])?[:：]\s*([^\n]+)/);
  if (locMatch) expectedLocation = locMatch[1].trim();

  const events = [];
  const evRe = /::\s*主[线線]事件\s*([^\n:：]{1,60}?)\s*::/g;
  const evMatches = [...text.matchAll(evRe)];
  for (let i = 0; i < evMatches.length; i++) {
    const cur = evMatches[i];
    const nextStart = i + 1 < evMatches.length ? evMatches[i + 1].index : text.length;
    const block = text.slice(cur.index + cur[0].length, nextStart);
    const title = cur[1].trim();
    const summaries = [];
    const ovMatch = block.match(/(?:^|\n)\s*>\s*事件概[况況][:：]?\s*\n([\s\S]*?)(?=\n\s*(?:>|\[|::|---)|$)/);
    if (ovMatch) {
      for (const ln of ovMatch[1].split(/\r?\n/)) {
        const t = ln.replace(/^\s*[-*•>]\s*/, '').trim();
        if (t) summaries.push(t);
      }
    }
    events.push({ index: i + 1, title, summaries: summaries.slice(0, 6) });
  }

  return { coreGoal, preState, expectedLocation, events, endCondition };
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
        content: String(entry?.content || ''),
        _score: score,
        anchor: parseStoryAnchorContent(entry),
      });
    }
  }

  const list = [...byKey.values()].sort(
    (a, b) => a.major * 10000 + a.minor * 100 + a.part - (b.major * 10000 + b.minor * 100 + b.part)
  );
  return { bookName, entries, list, byKey };
}

export function resolveCurrentChapterInfo(statData, storyMap, list) {
  const isPostScript =
    Boolean(statData?._storyState?.isPostScript) ||
    String(statData?.剧情?.是否为后日谈 ?? '').toLowerCase() === 'true';
  const display = String(statData?.剧情?.剧情显示 || statData?.剧情显示 || '').trim();
  const dm = display.match(/v(\d+\.\d+)\s*(?:Part|P)\s*(\d+)/i);
  if (dm) return { version: dm[1], part: parseInt(dm[2], 10) || 1, isPostScript, display };

  const st = statData?._storyState;
  if (st && Array.isArray(storyMap) && storyMap.length > 0) {
    let idx = parseInt(st.majorVerIdx, 10);
    if (st._anchorVer) {
      const found = storyMap.findIndex((v) => v.version === st._anchorVer);
      if (found >= 0) idx = found;
    }
    if (Number.isFinite(idx) && storyMap[idx]) {
      const ver = storyMap[idx].version;
      const partNum = (parseInt(st.partIdx, 10) || 0) + 1;
      const disp = display || (isPostScript ? `v${ver} 后日谈` : `v${ver} Part ${partNum}`);
      return { version: ver, part: partNum, isPostScript, display: disp };
    }
  }

  if (list.length > 0) {
    return {
      version: list[0].version,
      part: list[0].part,
      isPostScript,
      display: display || list[0].key,
    };
  }
  return { version: '1.0', part: 1, isPostScript, display: display || 'v1.0 Part 1' };
}

function formatBriefAnchor(item, tag) {
  const a = item.anchor;
  const evNames = a.events.map((e) => e.title).slice(0, 8).join('、');
  const loc = a.expectedLocation ? `｜地点：${a.expectedLocation.slice(0, 70)}` : '';
  const goal = a.coreGoal ? `｜目标：${a.coreGoal.slice(0, 120)}` : '';
  const end = a.endCondition ? `｜终止：${a.endCondition.slice(0, 90)}` : '';
  return `- [${tag}] ${item.key} ${item.title}${loc}${goal}${evNames ? `｜事件：${evNames}` : ''}${end}`;
}

export async function buildStoryOutlinePack(statData, { windowSize = 1, manualKeys = null } = {}) {
  const storyMap = resolveActiveStoryMap([]);
  const { bookName, list, byKey } = await loadStoryWorldbookCatalog();
  const cur = resolveCurrentChapterInfo(statData, storyMap, list);
  const currentKey = `v${cur.version} P${cur.part}`;

  const customList = Array.isArray(manualKeys) && manualKeys.length > 0
    ? manualKeys.map((k) => byKey.get(k)).filter(Boolean)
    : null;

  if (customList && customList.length > 0) {
    const blocks = [];
    for (const item of customList) {
      const fullText = await renderWorldbookEjs(item.content, statData);
      blocks.push(`=== [自选章节] ${item.key}：${item.title} ===\n${fullText}`);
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

  const win = Math.max(1, Math.min(2, Number(windowSize) || 1));
  const versionOrder = [];
  const pushVer = (v) => { if (v && !versionOrder.includes(v)) versionOrder.push(v); };
  storyMap.forEach((s) => pushVer(s?.version));
  list.forEach((item) => pushVer(item.version));
  pushVer(cur.version);

  const curVerIdx = Math.max(0, versionOrder.indexOf(cur.version));
  const minIdx = Math.max(0, curVerIdx - win);
  const maxIdx = Math.min(versionOrder.length - 1, curVerIdx + win);

  const currentItem = byKey.get(currentKey) || list.find((x) => x.version === cur.version) || null;
  const siblingItems = [];
  const pastItems = [];
  const futureItems = [];
  for (const item of list) {
    const vIdx = versionOrder.indexOf(item.version);
    if (vIdx < minIdx || vIdx > maxIdx || item === currentItem) continue;
    if (vIdx < curVerIdx) pastItems.push(item);
    else if (vIdx > curVerIdx) futureItems.push(item);
    else siblingItems.push(item);
  }

  const sections = [];
  if (currentItem) {
    const fullText = await renderWorldbookEjs(currentItem.content, statData);
    sections.push(`=== [当前章节原文] ${currentItem.key}：${currentItem.title} ===\n${fullText}`);
  } else {
    sections.push(`=== [当前章节] ${cur.display}（世界书中未匹配到对应 ✍️ 条目）===`);
  }
  if (siblingItems.length) {
    sections.push('【同版本其他章节摘要】\n' + siblingItems.map((it) => formatBriefAnchor(it, '同版')).join('\n'));
  }
  if (pastItems.length) {
    sections.push('【前序版本摘要】\n' + pastItems.map((it) => formatBriefAnchor(it, '前章')).join('\n'));
  }
  if (futureItems.length) {
    sections.push('【后续版本摘要（用于判断是否提前演了后续主线或应切章）】\n' + futureItems.map((it) => formatBriefAnchor(it, '后章')).join('\n'));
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

export function buildSystemInternalStateBlock(statData) {
  const storyMap = resolveActiveStoryMap([]);
  const catalogLines = storyMap.map((v) => {
    const cnt = Array.isArray(v?.parts) ? v.parts.length : 1;
    return `v${v.version}: Part 1 ~ Part ${cnt}`;
  });
  const payload = {
    _storyState: statData?._storyState || null,
    剧情显示: statData?.剧情?.剧情显示 || statData?.剧情显示 || '',
    剧情权重: statData?.剧情?.剧情权重 ?? statData?.剧情权重 ?? 0,
    是否为后日谈: Boolean(statData?.剧情?.是否为后日谈 ?? statData?._storyState?.isPostScript),
    指令当前值: {
      推进剧情: statData?.指令?.推进剧情 ?? null,
      跳转版本: statData?.指令?.跳转版本 ?? null,
      跳转版本_选项: statData?.指令?.跳转版本_选项 ?? null,
      修改后日谈模式为: statData?.指令?.修改后日谈模式为 ?? null,
      重置高潮计数_角色名: statData?.指令?.重置高潮计数_角色名 ?? null,
    },
    可用章节目录: catalogLines,
  };
  return `<system_internal_state>\n${JSON.stringify(payload, null, 2)}\n</system_internal_state>`;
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

export async function readFallbackMvuRulesIfDisabled(statData) {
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
  if (!rulePair.enabled && rulePair.entry?.content) {
    parts.push('【变量更新规则】\n' + (await renderWorldbookEjs(rulePair.entry.content, statData)));
  }
  if (!fmtPair.enabled && fmtPair.entry?.content) {
    let fmtText = await renderWorldbookEjs(fmtPair.entry.content, statData);
    fmtText = fmtText.replace(/\n\s*7\.\s*禁词规避：[\s\S]*?(?=\n\s*<\/Analysis>)/, '');
    parts.push('【变量输出格式】\n' + fmtText);
  }
  return parts.length ? `<card_mvu_rules>\n${parts.join('\n\n')}\n</card_mvu_rules>` : '';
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
