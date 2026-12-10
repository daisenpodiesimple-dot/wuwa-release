/**
 * @file worldbook-sync.js
 * @description 终端世界书统一同步引擎：飞讯聊天记录 / 好友动态 / 索拉论坛共用一套写入、更新、深度控制与空记录自动卸载机制
 */

import { notify, generateUUID, resolveApiFn, apiGetVariables, apiInsertOrAssignVariables } from './host-env.js';
import { fnv1aHex } from './services/text-id-kit.js';
import { sharedQueue } from './state.js';
import { getFxGlobalConfig, getFeixunLogs, getFxSummaries } from './storage-config.js';
import { getDisplayName, fxFormatQuoteForPrompt, fxWashEmojiTags, isPostludeModeActive } from './time-quote.js';
import { syncAllPendingFeixunRecords } from './physical-sync.js';
import { getMomentsConfig } from './moments-store.js';
import { buildMomentsMainlineDigest } from './moments-planner.js';
import { getForumConfig } from './forum-store.js';
import { buildForumMainlineDigest } from './forum-planner.js';
import { getBountyConfig, buildBountyMainlineDigest } from './bounty-store.js';
import { formatRedPacketContextLine, isRedPacketClaimNotice } from './redpacket-reaction.js';

const WB_PREFIX_FEIXUN = '[chat_history]_';
const WB_PREFIX_MOMENTS = '[moments_history]_';
const WB_PREFIX_FORUM = '[forum_history]_';
const WB_PREFIX_BOUNTY = '[bounty_active]_';
const ALL_SCOPED_PREFIXES = [WB_PREFIX_FEIXUN, WB_PREFIX_MOMENTS, WB_PREFIX_FORUM, WB_PREFIX_BOUNTY];

let lastCheckedUid = null;
let isCleaningWb = false;
let wbOpQueue = Promise.resolve();

function runSerializedWbOp(task) {
  const next = wbOpQueue.then(task, task);
  wbOpQueue = next.catch(() => {});
  return next;
}

function getWbSigMap() {
  if (!sharedQueue.wbSyncSigs || typeof sharedQueue.wbSyncSigs !== 'object') {
    sharedQueue.wbSyncSigs = {};
  }
  return sharedQueue.wbSyncSigs;
}

export function resetWorldbookSyncCache() {
  sharedQueue.wbSyncSigs = {};
  sharedQueue.lastWbSyncSig = null;
}

export function fxResolveTargetWb() {
  const getCharWb = resolveApiFn('getCharWorldbookNames');
  const getWbNames = resolveApiFn('getWorldbookNames');
  if (!getCharWb) return null;
  const charWbs = getCharWb('current');
  const candidate =
    (charWbs && charWbs.primary) ||
    (charWbs && charWbs.additional && charWbs.additional.length ? charWbs.additional[0] : null);
  if (!candidate) return null;
  try {
    if (getWbNames && !getWbNames().includes(candidate)) return null;
  } catch {
    return null;
  }
  return candidate;
}

async function ensureChatWbUid() {
  const chatVars = apiGetVariables({ type: 'chat' }) || {};
  let chatUid = chatVars.fx_wb_uid;
  if (!chatUid) {
    chatUid = generateUUID();
    await apiInsertOrAssignVariables({ fx_wb_uid: chatUid }, { type: 'chat' });
  }
  return chatUid;
}

function computeDomainSig(targetWb, entryName, targetDepth, cleanContent) {
  if (!cleanContent) return `${targetWb}|${entryName}|__REMOVED__`;
  return `${targetWb}|${entryName}|${targetDepth}|${cleanContent.length}|${fnv1aHex(cleanContent)}`;
}

function buildScopedEntry(entryName, targetDepth, cleanContent, existingUid) {
  const entry = {
    name: entryName,
    enabled: true,
    strategy: { type: 'constant', keys: [], keys_secondary: { logic: 'and_any', keys: [] }, scan_depth: 'same_as_global' },
    position: { type: 'at_depth', depth: targetDepth, role: 'system' },
    content: cleanContent,
    probability: 100,
    recursion: { prevent_incoming: false, prevent_outgoing: false, delay_until: null },
    effect: { sticky: null, cooldown: null, delay: null },
  };
  if (existingUid !== undefined) entry.uid = existingUid;
  return entry;
}

function isSameScopedEntry(cur, targetDepth, cleanContent) {
  return Boolean(
    cur && cur.enabled === true && cur.strategy?.type === 'constant' &&
    cur.position?.type === 'at_depth' && cur.position?.depth === targetDepth &&
    cur.position?.role === 'system' && cur.content === cleanContent
  );
}

async function readWorldbookSnapshot(targetWb) {
  const readFn = resolveApiFn('getWorldbook') || resolveApiFn('getLorebookEntries');
  if (!readFn) return null;
  try { const entries = await readFn(targetWb); return Array.isArray(entries) ? entries : null; } catch { return null; }
}

function commitPendingSigs(sigMap, pending) {
  for (const p of pending) {
    sigMap[p.sigKey] = p.nextSig;
    if (p.sigKey === 'feixun') sharedQueue.lastWbSyncSig = p.cleanContent ? p.nextSig : null;
  }
}

async function applyWorldbookBatch({ chatUid = null, domains = [], cleanOtherChats = false }) {
  return runSerializedWbOp(async () => {
    const uid = chatUid || (await ensureChatWbUid());
    const targetWb = uid ? fxResolveTargetWb() : null;
    const updateWb = targetWb ? resolveApiFn('updateWorldbookWith') : null;
    if (!uid || !targetWb || !updateWb) return { changed: false, removedDirty: false, changedDomains: {} };

    const sigMap = getWbSigMap();
    const pending = [];
    for (const d of domains) {
      const sigKey = d.sigKey || d.prefix;
      const entryName = `${d.prefix}${uid}`;
      const cleanContent = d.enabled !== false ? String(d.content || '').trim() : '';
      const targetDepth = Math.max(0, Math.min(20, Math.round(Number(d.depth) || 0)));
      const nextSig = computeDomainSig(targetWb, entryName, targetDepth, cleanContent);
      if (sigMap[sigKey] !== nextSig) pending.push({ sigKey, entryName, cleanContent, targetDepth, nextSig });
    }
    if (!cleanOtherChats && pending.length === 0) return { changed: false, removedDirty: false, changedDomains: {} };

    const expectedNames = cleanOtherChats ? new Set(ALL_SCOPED_PREFIXES.map((p) => `${p}${uid}`)) : null;
    if (pending.every((p) => !p.cleanContent)) {
      const snap = await readWorldbookSnapshot(targetWb);
      if (snap) {
        const hasDirtyInSnap = cleanOtherChats && snap.some((e) => {
          const name = String(e?.name || '');
          return ALL_SCOPED_PREFIXES.some((p) => name.startsWith(p)) && !expectedNames.has(name);
        });
        const hasAnyToRemove = pending.some((p) => snap.some((e) => e && e.name === p.entryName));
        if (!hasDirtyInSnap && !hasAnyToRemove) {
          commitPendingSigs(sigMap, pending);
          return { changed: false, removedDirty: false, changedDomains: {} };
        }
      }
    }

    let removedDirty = false;
    const changedDomains = {};
    await updateWb(targetWb, (worldbook) => {
      const list = Array.isArray(worldbook) ? worldbook : [];
      let working = list;
      let mutated = false;
      if (cleanOtherChats) {
        const filtered = list.filter((entry) => {
          const name = String(entry?.name || '');
          if (ALL_SCOPED_PREFIXES.some((p) => name.startsWith(p)) && !expectedNames.has(name)) {
            removedDirty = true;
            return false;
          }
          return true;
        });
        if (removedDirty) { working = filtered; mutated = true; }
      }
      for (const p of pending) {
        const idx = working.findIndex((entry) => entry && entry.name === p.entryName);
        if (!p.cleanContent) {
          if (idx !== -1) {
            if (working === list) working = list.slice();
            working.splice(idx, 1);
            mutated = true;
            changedDomains[p.sigKey] = true;
          }
          continue;
        }
        const cur = idx !== -1 ? working[idx] : null;
        if (isSameScopedEntry(cur, p.targetDepth, p.cleanContent)) continue;
        if (working === list) working = list.slice();
        const nextEntry = buildScopedEntry(p.entryName, p.targetDepth, p.cleanContent, cur?.uid);
        if (idx !== -1) working[idx] = nextEntry;
        else working.push(nextEntry);
        mutated = true;
        changedDomains[p.sigKey] = true;
      }
      return mutated ? working : worldbook;
    });

    commitPendingSigs(sigMap, pending);
    return { changed: Object.keys(changedDomains).length > 0, removedDirty, changedDomains };
  });
}

/** 统一的「按聊天存档隔离」世界书条目同步核心函数 */
export async function syncScopedWorldbookEntry({
  prefix, content, depth = 4, enabled = true, sigKey = prefix, chatUid = null,
}) {
  try {
    const res = await applyWorldbookBatch({
      chatUid,
      domains: [{ prefix, content, depth, enabled, sigKey }],
      cleanOtherChats: false,
    });
    return Boolean(res.changedDomains[sigKey]);
  } catch (e) {
    console.error(`[终端] 世界书同步失败 (${prefix}):`, e);
    return false;
  }
}

export async function removeFeixunWorldbook() {
  const chatUid = apiGetVariables({ type: 'chat' })?.fx_wb_uid;
  if (!chatUid) return;
  await syncScopedWorldbookEntry({ prefix: WB_PREFIX_FEIXUN, content: '', enabled: false, sigKey: 'feixun', chatUid });
}

function buildFeixunDomainSpec() {
  const cfg = getFxGlobalConfig();
  const useWb = cfg.inject_mode === 'worldbook' || cfg.inject_mode === 'both';
  if (!useWb) return { prefix: WB_PREFIX_FEIXUN, content: '', depth: 4, enabled: false, sigKey: 'feixun' };

  const allLogs = getFeixunLogs();
  const allSummaries = getFxSummaries();
  let hasData = false;
  let contentStr = '---\n<Feixun_Chat_History>\n# 飞讯聊天记录\n\n';
  Object.keys(allLogs).forEach((charKey) => {
    if (sharedQueue.maskedCharKey === charKey) return;
    const logs = (allLogs[charKey] || []).filter((m) => m && m.type !== 'proactive_error');
    if (!logs.length) return;
    hasData = true;
    const isGroup = charKey.startsWith('group_');
    contentStr += `【${isGroup ? '群聊频道' : '私聊频道'}：${getDisplayName(charKey)}】\n`;
    const summaries = allSummaries[charKey] || [];
    if (summaries.length > 0) {
      contentStr += '[前期记忆摘要]\n';
      summaries.forEach((sum) => { contentStr += `- [${sum.startTime} ~ ${sum.endTime}] ${sum.content}\n`; });
    }
    const recentLogs = logs.filter((m) => !isRedPacketClaimNotice(m)).slice(-cfg.retain_raw_count);
    contentStr += '[近期通讯记录]\n';
    if (recentLogs.length > 0) {
      recentLogs.forEach((m) => {
        if (m.type === 'poke') {
          contentStr += `[${m.gameTime}] 系统: ${fxWashEmojiTags(m.content)}\n`;
        } else {
          const body = m.type === 'redpacket' && m.redpacket
            ? formatRedPacketContextLine(m, charKey)
            : fxWashEmojiTags(m.content);
          contentStr += `[${m.gameTime}] ${getDisplayName(m.senderName)}${fxFormatQuoteForPrompt(m.replyTo)}: ${body}\n`;
        }
      });
    } else {
      contentStr += '无\n';
    }
    contentStr += '\n';
  });
  contentStr += '</Feixun_Chat_History>\n---';
  return { prefix: WB_PREFIX_FEIXUN, content: hasData ? contentStr : '', depth: cfg.inject_depth ?? 4, enabled: true, sigKey: 'feixun' };
}

function buildDigestDomainSpec(cfg, buildDigestFn, prefix, tagName, sigKey, extraEnabled = true) {
  const enabled = cfg.sync_to_mainline !== false && extraEnabled;
  const digest = enabled ? buildDigestFn() : '';
  return {
    prefix,
    content: digest ? `---\n<${tagName}>\n${digest}\n</${tagName}>\n---` : '',
    depth: cfg.sync_depth ?? 4,
    enabled,
    sigKey,
  };
}

const buildMomentsDomainSpec = () => buildDigestDomainSpec(
  getMomentsConfig(), buildMomentsMainlineDigest, WB_PREFIX_MOMENTS, 'Feixun_Moments_History', 'moments',
);
const buildForumDomainSpec = () => buildDigestDomainSpec(
  getForumConfig(), buildForumMainlineDigest, WB_PREFIX_FORUM, 'Solaris_Forum_History', 'forum',
);
const buildBountyDomainSpec = () => buildDigestDomainSpec(
  getBountyConfig(), buildBountyMainlineDigest, WB_PREFIX_BOUNTY, 'Active_Region_Bounties', 'bounty', isPostludeModeActive(),
);

export const syncFeixunToWorldbook = (chatUid = null) => syncScopedWorldbookEntry({ ...buildFeixunDomainSpec(), chatUid });
export const syncMomentsToWorldbook = (chatUid = null) => syncScopedWorldbookEntry({ ...buildMomentsDomainSpec(), chatUid });
export const syncForumToWorldbook = (chatUid = null) => syncScopedWorldbookEntry({ ...buildForumDomainSpec(), chatUid });
export const syncBountyToWorldbook = (chatUid = null) => syncScopedWorldbookEntry({ ...buildBountyDomainSpec(), chatUid });

/** 供动态、论坛与委托改动后调用：单次原子批量同步对应的独立世界书条目 */
export async function syncMomentsToWorldbookIfNeeded() {
  try {
    await applyWorldbookBatch({
      domains: [buildMomentsDomainSpec(), buildForumDomainSpec(), buildBountyDomainSpec()],
      cleanOtherChats: false,
    });
  } catch (e) {
    console.error('[终端] 世界书批量同步失败:', e);
  }
}

/**
 * 切聊天 / 启动校验：单次原子清理旧存档脏条目并同步飞讯/动态/论坛/委托四域世界书条目
 */
export async function checkAndCleanDirtyWorldbook(forceRecheck = false) {
  if (isCleaningWb) return;
  try {
    const chatVars = apiGetVariables({ type: 'chat' }) || {};
    let chatUid = chatVars.fx_wb_uid;
    if (!forceRecheck && chatUid && lastCheckedUid === chatUid) return;

    isCleaningWb = true;
    if (!chatUid) {
      chatUid = generateUUID();
      await apiInsertOrAssignVariables({ fx_wb_uid: chatUid }, { type: 'chat' });
    }

    resetWorldbookSyncCache();
    const domains = [
      buildFeixunDomainSpec(),
      buildMomentsDomainSpec(),
      buildForumDomainSpec(),
      buildBountyDomainSpec(),
    ];
    const res = await applyWorldbookBatch({ chatUid, domains, cleanOtherChats: true });
    const hasAnyContent = domains.some((d) => d.enabled && String(d.content || '').trim());
    if (res.removedDirty && (res.changed || hasAnyContent)) {
      notify('info', '检测到对话切换，已自动同步当前存档的终端世界书记录。');
    }

    lastCheckedUid = chatUid;
  } catch (e) {
    console.error('[终端] 世界书脏数据校验失败', e);
  } finally {
    isCleaningWb = false;
  }
}

export async function dispatchFeixunSync() {
  const cfg = getFxGlobalConfig();
  const useWb = cfg.inject_mode === 'both' || cfg.inject_mode === 'worldbook';
  const existingUid = apiGetVariables({ type: 'chat' })?.fx_wb_uid;
  const domains = [];
  if (useWb || existingUid) domains.push(buildFeixunDomainSpec());
  domains.push(buildMomentsDomainSpec(), buildForumDomainSpec(), buildBountyDomainSpec());

  try {
    await applyWorldbookBatch({ chatUid: existingUid || null, domains, cleanOtherChats: false });
  } catch (e) {
    console.error('[终端] 世界书派发同步失败:', e);
  }
  if (cfg.inject_mode !== 'worldbook') {
    await syncAllPendingFeixunRecords({ awaitInFlight: true });
  }
}
