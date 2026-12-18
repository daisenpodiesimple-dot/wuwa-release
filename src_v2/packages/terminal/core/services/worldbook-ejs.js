/**
 * @file worldbook-ejs.js
 * @description 终端统一世界书读取、短时 TTL 缓存、EJS 渲染与单次扫描批量 [Pro] 词条检索服务
 */

import { apiGetVariables, getHostWin, resolveApiFn } from '../host-env.js';
import { readMvuSnapshot } from './mvu-bridge.js';
import { registerRuntimeResettable } from './store-kit.js';

const DEFAULT_WB_TTL_MS = 5000;

let wbCache = {
  th: null,
  bookKey: '',
  bookNames: [],
  entries: [],
  expiresAt: 0,
};
let wbCacheGen = 0;
let unregWbReset = null;
const inflightLoads = new Map();
let inflightBoundNames = null;

function resolveTavernHelper() {
  const hw = getHostWin();
  return hw?.TavernHelper || globalThis.TavernHelper || null;
}

function collectEntryKeywords(entry) {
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

function ensureWbResetRegistered() {
  if (!unregWbReset) {
    unregWbReset = registerRuntimeResettable(
      'terminal:worldbook-ejs',
      () => invalidateWorldbookCache(),
      { scope: 'both' }
    );
  }
}

/**
 * 主动使世界书短时缓存失效
 */
export function invalidateWorldbookCache() {
  wbCacheGen++;
  wbCache = { th: null, bookKey: '', bookNames: [], entries: [], expiresAt: 0 };
  inflightLoads.clear();
  inflightBoundNames = null;
  if (unregWbReset) {
    const unreg = unregWbReset;
    unregWbReset = null;
    unreg();
  }
}

async function fetchBoundWorldbookNames() {
  const th = resolveTavernHelper();
  const getCharLorebooks = th && typeof th.getCharLorebooks === 'function'
    ? th.getCharLorebooks.bind(th)
    : resolveApiFn('getCharLorebooks');
  if (getCharLorebooks) {
    try {
      const charLorebooks = await getCharLorebooks({ type: 'all' });
      const names = [];
      if (charLorebooks?.primary) names.push(charLorebooks.primary);
      if (Array.isArray(charLorebooks?.additional)) names.push(...charLorebooks.additional);
      const unique = Array.from(new Set(names.filter(Boolean)));
      if (unique.length > 0) return unique;
    } catch {
      // fallback
    }
  }
  const getCharWbNames = resolveApiFn('getCharWorldbookNames');
  if (getCharWbNames) {
    try {
      const info = await getCharWbNames('current');
      const names = [];
      if (info?.primary) names.push(info.primary);
      if (Array.isArray(info?.additional)) names.push(...info.additional);
      return Array.from(new Set(names.filter(Boolean)));
    } catch {
      // ignore
    }
  }
  return [];
}

/**
 * 获取当前角色绑定的全部世界书名称（primary + additional）
 * @returns {Promise<string[]>}
 */
export async function getBoundWorldbookNames() {
  if (inflightBoundNames) return inflightBoundNames.then((names) => names.slice());
  const task = fetchBoundWorldbookNames();
  inflightBoundNames = task;
  try {
    const names = await task;
    return names.slice();
  } finally {
    if (inflightBoundNames === task) inflightBoundNames = null;
  }
}

/**
 * 读取指定（或当前绑定）世界书的全部条目，带可失效的短时 TTL 缓存与并发去重
 * @param {{ bookNames?: string[], ttlMs?: number, force?: boolean }} [opts]
 * @returns {Promise<{ bookNames: string[], entries: any[] }>}
 */
export async function loadBoundWorldbookEntries(opts = {}) {
  const th = resolveTavernHelper();
  const ttlMs = Number.isFinite(opts.ttlMs) ? Math.max(0, opts.ttlMs) : DEFAULT_WB_TTL_MS;
  const bookNames = Array.isArray(opts.bookNames) && opts.bookNames.length > 0
    ? Array.from(new Set(opts.bookNames.filter(Boolean)))
    : await getBoundWorldbookNames();
  if (bookNames.length === 0) return { bookNames: [], entries: [] };

  const bookKey = bookNames.join('\n');
  const now = Date.now();
  if (
    !opts.force &&
    ttlMs > 0 &&
    wbCache.th === th &&
    wbCache.bookKey === bookKey &&
    now < wbCache.expiresAt
  ) {
    return { bookNames: wbCache.bookNames.slice(), entries: wbCache.entries.slice() };
  }

  const getEntries = (th && typeof th.getLorebookEntries === 'function' ? th.getLorebookEntries.bind(th) : null)
    || resolveApiFn('getLorebookEntries')
    || resolveApiFn('getWorldbook');
  if (!getEntries) return { bookNames, entries: [] };

  if (!opts.force && inflightLoads.has(bookKey)) {
    const shared = await inflightLoads.get(bookKey);
    return { bookNames: shared.bookNames.slice(), entries: shared.entries.slice() };
  }

  const gen = wbCacheGen;
  ensureWbResetRegistered();
  const task = (async () => {
    const lists = await Promise.all(
      bookNames.map((name) =>
        Promise.resolve()
          .then(() => getEntries(name))
          .catch(() => [])
      )
    );
    const entries = [];
    for (const list of lists) {
      if (Array.isArray(list)) entries.push(...list);
    }
    if (gen === wbCacheGen) {
      wbCache = {
        th,
        bookKey,
        bookNames: bookNames.slice(),
        entries: entries.slice(),
        expiresAt: ttlMs > 0 ? Date.now() + ttlMs : 0,
      };
    }
    return { bookNames, entries };
  })();

  if (!opts.force) inflightLoads.set(bookKey, task);
  try {
    const res = await task;
    return { bookNames: res.bookNames.slice(), entries: res.entries.slice() };
  } finally {
    if (!opts.force && inflightLoads.get(bookKey) === task) {
      inflightLoads.delete(bookKey);
    }
  }
}

/**
 * 准备宿主 EJS 渲染上下文（自动注入最新 MVU stat_data）
 * @param {Record<string, any> | null} [statData]
 */
export async function prepareEjsContext(statData = null) {
  const hw = getHostWin();
  const ejsApi = hw?.EjsTemplate || globalThis.EjsTemplate;
  if (!ejsApi || typeof ejsApi.evalTemplate !== 'function') return null;
  try {
    const ctx = typeof ejsApi.prepareContext === 'function' ? await ejsApi.prepareContext() : {};
    if (statData) {
      ctx.mvu = statData;
      return ctx;
    }
    const snap = readMvuSnapshot(-1);
    if (snap.mvu && snap.statData) {
      ctx.mvu = snap.statData;
      return ctx;
    }
    const mvu = hw?.Mvu || globalThis.Mvu;
    if (mvu && typeof mvu.getMvuData === 'function') {
      try {
        const mvuObj = await mvu.getMvuData({ type: 'message', message_id: -1 });
        if (mvuObj?.stat_data && typeof mvuObj.stat_data === 'object') {
          ctx.mvu = mvuObj.stat_data;
          return ctx;
        }
      } catch {
        // fallback to readMvuSnapshot below
      }
    }
    if (snap.statData) ctx.mvu = snap.statData;
    return ctx;
  } catch {
    return null;
  }
}

/**
 * 渲染任意包含 `<% ... %>` 的文本内容
 * @param {string} rawContent
 * @param {{ ejsCtx?: Record<string, any> | null, statData?: Record<string, any> | null, stripTagsOnError?: boolean }} [opts]
 * @returns {Promise<string>}
 */
export async function renderEjsText(rawContent, opts = {}) {
  const text = String(rawContent || '');
  if (!text || !text.includes('<%')) return text;
  const hw = getHostWin();
  const ejsApi = hw?.EjsTemplate || globalThis.EjsTemplate;
  if (ejsApi && typeof ejsApi.evalTemplate === 'function') {
    try {
      const ctx = opts.ejsCtx || (await prepareEjsContext(opts.statData || null));
      if (ctx) {
        const out = await ejsApi.evalTemplate(text, ctx);
        if (typeof out === 'string') return out;
      }
    } catch (e) {
      console.warn('[终端] 世界书 EJS 渲染失败，使用兜底文本:', e);
    }
  }
  return opts.stripTagsOnError ? text.replace(/<%[\s\S]*?%>/g, '').trim() : text;
}

/**
 * 渲染单条世界书词条内容
 * @param {{ content?: string } | null | undefined} entry
 * @param {{ ejsCtx?: Record<string, any> | null, statData?: Record<string, any> | null, stripTagsOnError?: boolean }} [opts]
 * @returns {Promise<string>}
 */
export async function renderWorldbookEntry(entry, opts = {}) {
  if (!entry || !entry.content) return '';
  return await renderEjsText(entry.content, opts);
}

function isWorldbookEntryEnabled(entry) {
  if (typeof entry?.enabled === 'boolean') return entry.enabled;
  if (typeof entry?.disable === 'boolean') return !entry.disable;
  return false;
}

function matchProEntryForChar(proEntries, matchNames) {
  let hit = proEntries.find((e) => {
    const label = String(e.comment || e.name || '');
    return matchNames.some((n) => n && label.includes(n));
  });
  if (hit) return hit;
  return proEntries.find((e) => {
    const keyText = `${collectEntryKeywords(e).join(' ')} ${String(e.comment || e.name || '')}`;
    return matchNames.some((n) => n && keyText.includes(n));
  }) || null;
}

/**
 * 单次扫描绑定世界书，批量匹配并渲染角色 `[Pro]` 设定词条（替代串行 N 次扫库）
 * @param {string[]} charKeys
 * @param {{
 *   limit?: number,
 *   displayNameResolver?: (charKey: string) => string,
 *   bookNames?: string[],
 *   ttlMs?: number,
 *   force?: boolean,
 *   renderEjs?: boolean,
 *   joiner?: string,
 *   onlyDisabled?: boolean,
 * }} [opts]
 * @returns {Promise<{ items: Array<{ charKey: string, entry: any, content: string }>, contents: string[], text: string }>}
 */
export async function loadProEntriesBatch(charKeys, opts = {}) {
  const limit = Number.isFinite(opts.limit) ? Math.max(1, opts.limit) : 6;
  const resolveName = typeof opts.displayNameResolver === 'function' ? opts.displayNameResolver : (k) => k;
  const shouldRender = opts.renderEjs !== false;
  const joiner = typeof opts.joiner === 'string' ? opts.joiner : '\n\n';
  let onlyDisabled = false;
  if (typeof opts.onlyDisabled === 'boolean') {
    onlyDisabled = opts.onlyDisabled;
  } else {
    try {
      onlyDisabled = apiGetVariables({ type: 'global' })?.fx_global_config?.use_builtin_preset === false;
    } catch {
      onlyDisabled = false;
    }
  }

  const targets = Array.from(
    new Set((Array.isArray(charKeys) ? charKeys : []).filter((k) => k && !String(k).startsWith('group_')))
  ).slice(0, limit);
  if (targets.length === 0) return { items: [], contents: [], text: '' };

  const { entries } = await loadBoundWorldbookEntries({
    bookNames: opts.bookNames,
    ttlMs: opts.ttlMs,
    force: opts.force,
  });
  const proEntries = entries.filter(
    (e) => e && e.content && /\[Pro\]/i.test(String(e.comment || e.name || ''))
  );
  if (proEntries.length === 0) return { items: [], contents: [], text: '' };

  let ejsCtx = null;
  let ejsCtxLoaded = false;
  const items = [];
  const contents = [];
  const usedEntries = new Set();

  for (const charKey of targets) {
    const rawKey = String(charKey).trim();
    const displayName = String(resolveName(rawKey) || rawKey).trim();
    const matchNames = displayName && displayName !== rawKey ? [displayName, rawKey] : [rawKey];
    const entry = matchProEntryForChar(proEntries, matchNames);
    if (!entry || usedEntries.has(entry)) continue;
    if (onlyDisabled && isWorldbookEntryEnabled(entry)) continue;
    usedEntries.add(entry);

    let text = String(entry.content || '');
    if (shouldRender && text.includes('<%')) {
      if (!ejsCtxLoaded) {
        ejsCtxLoaded = true;
        ejsCtx = await prepareEjsContext();
      }
      text = await renderEjsText(text, { ejsCtx });
    }
    const trimmed = String(text || '').trim();
    if (trimmed) {
      items.push({ charKey: rawKey, entry, content: trimmed });
      contents.push(trimmed);
    }
  }

  return { items, contents, text: contents.join(joiner) };
}
