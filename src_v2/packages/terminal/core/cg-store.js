/**
 * @file cg-store.js
 * @description CG 图鉴三级独立解锁、好感度读取、MVU 插图系统注入与远程 cg_map 热更新
 */

import { updateCgCharactersGlobal } from '../../../shared/contracts/cg-gallery-api.js';
import { CG_META_URL, LS_UNLOCK, LS_VIRTUAL, GV_CONFIG } from '../data/cg-embedded-map.js';
import {
  getHostDoc, notify, apiGetVariables, apiInsertOrAssignVariables, apiUpdateVariablesWith,
} from './host-env.js';
import { uiHooks } from './state.js';
import { STORE_LOCK_DOMAINS, withDomainLock } from './services/store-kit.js';
import { mutateMvu, readMvuSnapshot } from './services/mvu-bridge.js';
import { fetchJson } from './services/http-cache.js';
import {
  cgState, cacheEpoch, getCgCached, fetchAndCacheCg, preloadCgUrl,
  cacheCgBlobData, clearCgImgCache, imgUrl, parseSrc,
} from './cg-cache.js';

export {
  cgState, cacheEpoch, getCgCached, fetchAndCacheCg, preloadCgUrl,
  cacheCgBlobData, clearCgImgCache, imgUrl, parseSrc,
};

export function readCheatUnlock() {
  try {
    return Boolean(apiGetVariables({ type: 'chat' })?.cg_cheat_unlock);
  } catch {
    return false;
  }
}

export async function writeCheatUnlock(on) {
  await withDomainLock(STORE_LOCK_DOMAINS.CG, async () => {
    try {
      await apiUpdateVariablesWith((v) => ({ ...v, cg_cheat_unlock: Boolean(on) }), { type: 'chat' });
    } catch {
      await apiInsertOrAssignVariables({ cg_cheat_unlock: Boolean(on) }, { type: 'chat' });
    }
  });
}

export function readUnlock(virtual) {
  try {
    const v = apiGetVariables({ type: 'chat' });
    const key = virtual ? LS_VIRTUAL : LS_UNLOCK;
    return v && v[key] && typeof v[key] === 'object' ? v[key] : {};
  } catch {
    return {};
  }
}

async function persistUnlockRaw(data, virtual) {
  const key = virtual ? LS_VIRTUAL : LS_UNLOCK;
  await apiUpdateVariablesWith((v) => {
    v[key] = data;
    return v;
  }, { type: 'chat' });
}

export async function writeUnlock(data, virtual) {
  await withDomainLock(STORE_LOCK_DOMAINS.CG, () => persistUnlockRaw(data, virtual));
}

export function uKey(charName, form, cat) {
  return `${charName}/${form}/${cat}`;
}

export function readUnlockSnapshot() {
  return {
    real: readUnlock(false),
    virt: readUnlock(true),
    cheat: Boolean(cgState.cheatUnlock),
  };
}

export function isSceneUnlocked(charName, form, cat, scene, snapshot = null) {
  if (snapshot ? snapshot.cheat : cgState.cheatUnlock) return true;
  const k = uKey(charName, form, cat);
  const real = snapshot?.real || readUnlock(false);
  const virt = snapshot?.virt || readUnlock(true);
  return Boolean((real[k] && real[k][scene]) || (virt[k] && virt[k][scene]));
}

export async function recordCGUnlock(src) {
  try {
    const info = parseSrc(src);
    if (!info || !cgState.cgMap.角色[info.角色]) return;
    await withDomainLock(STORE_LOCK_DOMAINS.CG, async () => {
      const real = readUnlock(false);
      const k = uKey(info.角色, info.形态, info.分类);
      if (!real[k]) real[k] = {};
      if (!real[k][info.场景]) {
        real[k][info.场景] = true;
        await persistUnlockRaw(real, false);
      }
    });
  } catch {
    // ignore
  }
}

function countUnlockScenes(charName, unlockDict) {
  const info = cgState.cgMap.角色[charName];
  if (!info) return { count: 0, total: 0 };
  let count = 0;
  let total = 0;
  for (const form of info.形态) {
    for (const cat of ['SFW', 'NSFW']) {
      const scenes = cgState.cgMap.场景[cat] || [];
      total += scenes.length;
      const k = uKey(charName, form, cat);
      if (unlockDict[k]) count += scenes.filter((s) => unlockDict[k][s]).length;
    }
  }
  return { count, total };
}

export function getCharStats(charName, unlockDict = null) {
  const { count, total } = countUnlockScenes(charName, unlockDict || readUnlock(false));
  return { 已解锁: count, 总数: total };
}

export function isPreviewOpen(charName, virtDict = null) {
  const { count, total } = countUnlockScenes(charName, virtDict || readUnlock(true));
  return total > 0 && count >= total;
}

export function unlockAllForCharacter(charName, virtual) {
  const info = cgState.cgMap.角色[charName];
  if (!info) return 0;
  let n = 0;
  const data = readUnlock(virtual);
  for (const form of info.形态) {
    for (const cat of ['SFW', 'NSFW']) {
      const scenes = cgState.cgMap.场景[cat] || [];
      const k = uKey(charName, form, cat);
      if (!data[k]) data[k] = {};
      for (const s of scenes) {
        if (!data[k][s]) {
          data[k][s] = cgState.cgMap.编号上限 || 2;
          n++;
        }
      }
    }
  }
  if (n > 0) writeUnlock(data, virtual).catch(() => {});
  return n;
}

export function closePreviewForCharacter(charName) {
  const info = cgState.cgMap.角色[charName];
  if (!info) return;
  const data = readUnlock(true);
  let changed = false;
  for (const form of info.形态) {
    for (const cat of ['SFW', 'NSFW']) {
      const k = uKey(charName, form, cat);
      if (data[k]) {
        delete data[k];
        changed = true;
      }
    }
  }
  if (changed) writeUnlock(data, true).catch(() => {});
}

export function matchCGCharacter(name) {
  if (!name) return null;
  for (const [c, info] of Object.entries(cgState.cgMap.角色 || {})) {
    for (const t of info.触发词 || [c]) {
      if (t && String(name).includes(t)) return c;
    }
  }
  return null;
}

export async function refreshAffections() {
  try {
    const stat = readMvuSnapshot(-1).statData;
    if (!stat) return;
    const next = {};
    for (const src of [stat.角色, stat.女性角色, stat.羁绊列表]) {
      if (!src || typeof src !== 'object') continue;
      for (const [k, v] of Object.entries(src)) {
        const m = matchCGCharacter(k);
        const rawFav = v?.对主角关系?.好感度 ?? v?.好感度;
        if (m && rawFav != null && next[m] === undefined) {
          const n = Number(rawFav);
          if (!Number.isNaN(n)) next[m] = n;
        }
      }
    }
    cgState.affections = next;
  } catch {
    // ignore
  }
}

export function getAffection(charName) {
  return cgState.affections[charName] || 0;
}

export async function syncCgToVariables() {
  try {
    const snap = readMvuSnapshot(-1);
    if (snap?.statData && cgMapEqual(snap.statData.插图系统, cgState.cgMap)) {
      return false;
    }
    const res = await mutateMvu(
      (statData) => {
        if (cgMapEqual(statData.插图系统, cgState.cgMap)) return false;
        statData.插图系统 = cgState.cgMap;
        return true;
      },
      { messageId: -1, applyStoryLogic: false, emitUpdate: true, source: 'terminal' }
    );
    if (!res.ok) {
      if (res.reason !== 'missing_stat_data') {
        console.warn('[终端·CG图鉴] 写入 stat_data.插图系统 失败', res.error || res.reason);
      }
      return false;
    }
    return !res.skipped;
  } catch (e) {
    console.warn('[终端·CG图鉴] 写入 stat_data.插图系统 失败', e);
    return false;
  }
}

export function readGlobalCgConfig() {
  try {
    const cfg = apiGetVariables({ type: 'global' })?.[GV_CONFIG];
    if (cfg && typeof cfg === 'object' && cfg.角色 && cfg.场景 && Object.keys(cfg.角色).length > 0) {
      return cfg;
    }
  } catch {
    // ignore
  }
  return null;
}

export async function writeGlobalCgConfig(map, themeVal) {
  try {
    const data = {
      version: (map && map.version) || '',
      编号上限: (map && map.编号上限) || 2,
      角色: (map && map.角色) || {},
      场景: (map && map.场景) || { SFW: [], NSFW: [] },
      theme: themeVal || cgState.theme || 'light',
    };
    await withDomainLock(STORE_LOCK_DOMAINS.CG, () =>
      apiUpdateVariablesWith((v) => {
        v[GV_CONFIG] = data;
        return v;
      }, { type: 'global' })
    );
  } catch {
    // ignore
  }
}

export function cgMapEqual(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return a === b;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!cgMapEqual(a[i], b[i])) return false;
    return true;
  }
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  for (const k of ka) {
    if (!Object.prototype.hasOwnProperty.call(b, k) || !cgMapEqual(a[k], b[k])) return false;
  }
  return true;
}

async function applyRemoteCgMap(data) {
  cgState.cgMap = data;
  cgState.characters = Object.keys(data.角色);
  updateCgCharactersGlobal(cgState.characters);
  await syncCgToVariables();
  await writeGlobalCgConfig(cgState.cgMap, cgState.theme);
  uiHooks.renderCgTab();
}

const CG_MAP_TTL_MS = 30 * 60 * 1000;
let lastCgMapFetchAt = 0;

export async function initCgConfig() {
  lastCgMapFetchAt = 0;
  try {
    const saved = readGlobalCgConfig();
    if (saved && saved.角色 && saved.场景) {
      cgState.cgMap = {
        version: saved.version,
        编号上限: saved.编号上限 || 2,
        角色: saved.角色,
        场景: saved.场景,
      };
      cgState.characters = Object.keys(cgState.cgMap.角色);
      if (saved.theme) cgState.theme = saved.theme;
      updateCgCharactersGlobal(cgState.characters);
    } else {
      await writeGlobalCgConfig(cgState.cgMap, cgState.theme);
    }
  } catch {
    // ignore
  }
}

async function fetchRemoteCgMapData() {
  return fetchJson(`${CG_META_URL}?t=${Date.now()}`, { timeoutMs: 8000, cache: 'no-store' });
}

async function syncRemoteCgMapIfChanged(data) {
  if (cgMapEqual(data, cgState.cgMap)) return null;
  const oldV = cgState.cgMap.version || '-';
  await applyRemoteCgMap(data);
  return { oldV, newV: data.version || '-' };
}

export async function fetchCgMap({ force = false } = {}) {
  if (!force && lastCgMapFetchAt > 0 && Date.now() - lastCgMapFetchAt < CG_MAP_TTL_MS) return;
  try {
    const data = await fetchRemoteCgMapData();
    if (!(data && data.角色 && data.场景)) return;
    lastCgMapFetchAt = Date.now();
    const diff = await syncRemoteCgMapIfChanged(data);
    if (diff) notify('success', `CG 图鉴配置已自动更新：v${diff.oldV} → v${diff.newV}`);
  } catch (e) {
    console.warn('[终端·CG图鉴] 远程映射拉取失败，使用全局变量/内嵌数据', e);
  }
}

export async function checkCgUpdates() {
  const btn = getHostDoc()?.getElementById('cg-check-update');
  if (btn) btn.classList.add('cg-updating');
  try {
    const data = await fetchRemoteCgMapData();
    if (!(data && data.角色 && data.场景)) throw new Error('bad data');
    lastCgMapFetchAt = Date.now();
    const diff = await syncRemoteCgMapIfChanged(data);
    if (!diff) notify('info', `CG 图鉴无更新（当前 v${cgState.cgMap.version || '-'}）`);
    else notify('success', `检测到 CG 更新，已同步 v${diff.oldV} → v${diff.newV}`);
  } catch {
    notify('error', '无法连接更新服务器，请稍后重试');
  } finally {
    if (btn) btn.classList.remove('cg-updating');
  }
}
