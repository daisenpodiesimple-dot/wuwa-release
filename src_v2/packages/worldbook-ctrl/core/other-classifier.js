/**
 * @file other-classifier.js
 * @description 📖「条目」标签页静态分类器：首码点 Emoji 识别、VS16 彩色补齐、非角色分类与角色 Pro/Lite 合并
 */

import { OTHER_ENTRIES_CONFIG } from '../data/config.js';
import {
  getPrimaryWorldbookName,
  getWorldbookSafe,
  getContextSafe,
} from './host-env.js';
import {
  SWITCHER_STATE,
  OTHER_ENTRIES_STATE,
  rebuildOtherEntriesIndexes,
} from './state.js';
import { getCoreName, getEntryType } from './entry-scanner.js';
import { getSimpTradType, SIMP_TAG_RE, TRAD_TAG_RE } from './entry-meta.js';

export function firstCodePoint(s) {
  return s ? s.codePointAt(0) : -1;
}

export function emojiDisplay(tok) {
  if (!tok) return tok;
  if (tok.indexOf('\u200D') >= 0 || tok.indexOf('\uFE0F') >= 0) return tok;
  const cp = tok.codePointAt(0);
  const head = String.fromCodePoint(cp);
  const rest = tok.slice(cp > 0xffff ? 2 : 1);
  return head + '\uFE0F' + rest;
}

export function cpLookup(map, tok) {
  if (!tok) return undefined;
  const cp = firstCodePoint(tok);
  for (const k of Object.keys(map)) {
    if (firstCodePoint(k) === cp) return map[k];
  }
  return undefined;
}

function isEmojiStart(cp) {
  if (cp >= 0x1f000) return true;
  if (cp >= 0x2600 && cp <= 0x27bf) return true;
  if (cp >= 0x2190 && cp <= 0x21ff) return true;
  if (cp >= 0x2b00 && cp <= 0x2bff) return true;
  if (cp >= 0x1f1e6 && cp <= 0x1f1ff) return true;
  if (cp === 0x2640 || cp === 0x2642) return true;
  if (cp >= 0x2300 && cp <= 0x23ff) return true;
  return false;
}

export function splitLeadingEmojis(str) {
  const result = [];
  let i = 0;
  const n = str.length;
  while (i < n && result.length < 4) {
    const cp = str.codePointAt(i);
    if (!isEmojiStart(cp)) break;
    const start = i;
    i += cp > 0xffff ? 2 : 1;
    while (i < n) {
      const nx = str[i];
      const cc = str.codePointAt(i);
      if (nx === '\u200D') {
        i += cc > 0xffff ? 2 : 1;
        if (i < n) {
          const c2 = str.codePointAt(i);
          i += c2 > 0xffff ? 2 : 1;
        }
        continue;
      }
      if (nx === '\uFE0F') {
        i += 1;
        continue;
      }
      if (cc >= 0x1f3fb && cc <= 0x1f3ff) {
        i += 1;
        continue;
      }
      if (cc === 0x2640 || cc === 0x2642) {
        i += cc > 0xffff ? 2 : 1;
        continue;
      }
      break;
    }
    result.push(str.slice(start, i));
  }
  return result;
}

export function cleanOtherEntryName(name) {
  const toks = splitLeadingEmojis(name);
  const s = toks.length ? name.slice(toks.join('').length) : name;
  return s
    .replace(new RegExp(SIMP_TAG_RE.source, 'g'), '')
    .replace(new RegExp(TRAD_TAG_RE.source, 'g'), '')
    .replace(/\[Pro\]|\[Lite\]/gi, '')
    .replace(/@[^\s()（）]+/g, '')
    .replace(/[（(]\s*[)）]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function classifyNonCharEntry(entry) {
  const name = entry.name || '';
  const toks = splitLeadingEmojis(name);
  const cleanName = cleanOtherEntryName(name);
  if (toks.length === 0) return { excluded: '系统/变量', cleanName };
  if (/^0_|^\d+_📌|^\[/.test(name)) return { excluded: '系统/变量', cleanName };
  if (/\[默认\]|\[精简\]/.test(name)) return { excluded: '精简/默认变量', cleanName };
  if (/\[Pro\]|\[Lite\]/i.test(name)) return { excluded: 'Pro/Lite', cleanName };

  const curMode = SWITCHER_STATE.simpTradMode || 'simp';
  const st = getSimpTradType(name);
  if (st !== 'none' && st !== curMode) {
    return { excluded: st === 'trad' ? '繁体条目' : '简体条目', cleanName };
  }

  const e1 = toks[0];
  const ex = OTHER_ENTRIES_CONFIG.EXCLUDE_CP[firstCodePoint(e1)];
  if (ex) return { excluded: ex, cleanName };

  const miscHit = cpLookup(OTHER_ENTRIES_CONFIG.MISC, e1);
  if (miscHit) {
    return { l1: '✨ 杂项', l2: `${emojiDisplay(e1)} ${miscHit}`, cleanName };
  }

  const l1Hit = cpLookup(OTHER_ENTRIES_CONFIG.L1_CATEGORIES, e1);
  if (l1Hit) {
    let l2 = null;
    for (let k = 1; k < toks.length; k++) {
      const cp = toks[k].codePointAt(0);
      if (cp === 0x2640 || cp === 0x2642) continue;
      const reg = cpLookup(OTHER_ENTRIES_CONFIG.REGION_MAP, toks[k]);
      if (reg) {
        l2 = `${emojiDisplay(toks[k])} ${reg}`;
        break;
      }
    }
    return { l1: l1Hit, l2: l2 || '🌐 通用', cleanName };
  }

  return { l1: '❓ 未分类', l2: '⚠️ 待整理', cleanName };
}

export function buildClassifiedOtherEntries(allEntries) {
  const curMode = SWITCHER_STATE.simpTradMode || 'simp';
  const result = [];
  const charGroups = {};
  const nonCharEntries = [];

  for (const entry of allEntries) {
    const name = entry.name || '';
    const cp = name ? name.codePointAt(0) : -1;
    const isFemale = cp === 0x2640;
    const isMale = cp === 0x2642;
    if (isFemale || isMale) {
      const st = getSimpTradType(name);
      if (st === 'simp' && curMode === 'trad') continue;
      if (st === 'trad' && curMode === 'simp') continue;
      const core = getCoreName(name);
      if (!core) continue;
      if (!charGroups[core]) {
        charGroups[core] = { coreName: core, gender: isFemale ? 'female' : 'male', entries: [] };
      }
      charGroups[core].entries.push(entry);
    } else {
      nonCharEntries.push(entry);
    }
  }

  for (const entry of nonCharEntries) {
    const cls = classifyNonCharEntry(entry);
    if (!cls.excluded) result.push({ entry, ...cls });
  }

  for (const key of Object.keys(charGroups)) {
    const g = charGroups[key];
    const toks = splitLeadingEmojis(g.entries[0].name || '');
    let regionName = null;
    for (const tok of toks) {
      const reg = cpLookup(OTHER_ENTRIES_CONFIG.REGION_MAP, tok);
      if (reg) {
        regionName = `${emojiDisplay(tok)} ${reg}`;
        break;
      }
    }
    if (!regionName) regionName = '🌐 通用';

    let proEntry = null;
    let liteEntry = null;
    let plainEntry = null;
    for (const sub of g.entries) {
      const etype = getEntryType(sub.name || '');
      if (etype === 'pro') proEntry = sub;
      else if (etype === 'lite') liteEntry = sub;
      else plainEntry = sub;
    }

    const anyEnabled = g.entries.some((sub) => sub.enabled);
    const cleanName = cleanOtherEntryName(g.entries[0].name || '');
    result.push({
      entry: {
        uid: (liteEntry || proEntry || plainEntry).uid,
        name: (g.entries[0].name || '').replace(/\[\s*(pro|lite)\s*\]/gi, '').trim(),
        enabled: anyEnabled,
        strategyType: g.entries.some((sub) => sub.strategyType === 'constant') ? 'constant' : 'selective',
        bookName: g.entries[0].bookName,
      },
      l1: g.gender === 'female' ? '♀️ 女性角色' : '♂️ 男性角色',
      l2: regionName,
      cleanName,
      isChar: true,
      isProLiteChar: Boolean(proEntry || liteEntry),
      proUid: proEntry ? proEntry.uid : null,
      liteUid: liteEntry ? liteEntry.uid : null,
      plainUid: plainEntry ? plainEntry.uid : null,
      allUids: g.entries.map((sub) => sub.uid),
    });
  }

  return result;
}

export function isOtherEntryTriggered(entry, item) {
  const st = OTHER_ENTRIES_STATE;
  if (!entry) return false;
  if (st.triggeredUids.has(entry.uid)) return true;
  let uids = (item && item.allUids) || null;
  if (!uids) {
    const found = st.uidToClassifiedItem.get(entry.uid);
    if (found && found.allUids) uids = found.allUids;
  }
  return Boolean(uids && uids.some((u) => st.triggeredUids.has(u)));
}

export async function loadOtherEntriesData() {
  const bookName = getPrimaryWorldbookName();
  if (!bookName) {
    return {
      ok: false,
      errorHtml: "<div class='wb-msg-error'>⚠️ 未检测到绑定的世界书</div>",
    };
  }
  const rawEntries = await getWorldbookSafe(bookName);
  if (!rawEntries || rawEntries.length === 0) {
    return {
      ok: false,
      errorHtml: "<div class='wb-msg-error'>世界书为空</div>",
    };
  }

  const hiddenUids = new Set(
    rawEntries.filter((e) => String(e.content || '').includes('834.194')).map((e) => e.uid)
  );
  OTHER_ENTRIES_STATE.hiddenUids = hiddenUids;
  const visibleRaw = rawEntries.filter((e) => !hiddenUids.has(e.uid));

  // 仅保留轻量元数据，避免在内存长期驻留数 MB 世界书正文 content
  OTHER_ENTRIES_STATE.allEntries = visibleRaw.map((e) => ({
    uid: e.uid,
    name: e.name,
    enabled: e.enabled,
    strategyType: e.strategy?.type || (e.constant ? 'constant' : 'selective'),
    bookName,
  }));
  OTHER_ENTRIES_STATE.classified = buildClassifiedOtherEntries(OTHER_ENTRIES_STATE.allEntries);
  rebuildOtherEntriesIndexes();

  const ctx = getContextSafe();
  OTHER_ENTRIES_STATE._loaded = true;
  OTHER_ENTRIES_STATE._loadedChatId = ctx ? ctx.chatId || ctx.chat_id || '' : '';
  return { ok: true };
}
