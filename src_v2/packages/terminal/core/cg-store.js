/**
 * @file cg-store.js
 * @description CG 图鉴三级独立解锁、好感度读取、MVU 插图系统注入与远程 cg_map 热更新
 */

import { updateCgCharactersGlobal } from '../../../shared/contracts/cg-gallery-api.js';
import {
  CG_META_URL,
  LS_UNLOCK,
  LS_VIRTUAL,
  GV_CONFIG,
} from '../data/cg-embedded-map.js';
import {
  getHostWin,
  getHostDoc,
  notify,
  apiGetVariables,
  apiInsertOrAssignVariables,
  apiUpdateVariablesWith,
} from './host-env.js';
import { uiHooks } from './state.js';
import {
  cgState,
  cacheEpoch,
  getCgCached,
  fetchAndCacheCg,
  preloadCgUrl,
  cacheCgBlobData,
  clearCgImgCache,
  imgUrl,
  parseSrc,
} from './cg-cache.js';

export {
  cgState,
  cacheEpoch,
  getCgCached,
  fetchAndCacheCg,
  preloadCgUrl,
  cacheCgBlobData,
  clearCgImgCache,
  imgUrl,
  parseSrc,
};

export function readCheatUnlock() {
  try {
    return Boolean(apiGetVariables({ type: 'chat' })?.cg_cheat_unlock);
  } catch {
    return false;
  }
}

export async function writeCheatUnlock(on) {
  try {
    await apiUpdateVariablesWith(
      (v) => {
        v.cg_cheat_unlock = Boolean(on);
        return v;
      },
      { type: 'chat' }
    );
  } catch {
    await apiInsertOrAssignVariables({ cg_cheat_unlock: Boolean(on) }, { type: 'chat' });
  }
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

export async function writeUnlock(data, virtual) {
  const key = virtual ? LS_VIRTUAL : LS_UNLOCK;
  await apiUpdateVariablesWith(
    (v) => {
      v[key] = data;
      return v;
    },
    { type: 'chat' }
  );
}

export function uKey(charName, form, cat) {
  return `${charName}/${form}/${cat}`;
}

export function isSceneUnlocked(charName, form, cat, scene) {
  if (cgState.cheatUnlock) return true;
  const k = uKey(charName, form, cat);
  const real = readUnlock(false);
  const virt = readUnlock(true);
  return Boolean((real[k] && real[k][scene]) || (virt[k] && virt[k][scene]));
}

export async function recordCGUnlock(src) {
  try {
    const info = parseSrc(src);
    if (!info || !cgState.cgMap.角色[info.角色]) return;
    const real = readUnlock(false);
    const k = uKey(info.角色, info.形态, info.分类);
    if (!real[k]) real[k] = {};
    if (!real[k][info.场景]) {
      real[k][info.场景] = true;
      await writeUnlock(real, false);
    }
  } catch {
    // ignore
  }
}

export function getCharStats(charName) {
  const real = readUnlock(false);
  const info = cgState.cgMap.角色[charName];
  if (!info) return { 已解锁: 0, 总数: 0 };
  let u = 0;
  let t = 0;
  for (const form of info.形态) {
    for (const cat of ['SFW', 'NSFW']) {
      const scenes = cgState.cgMap.场景[cat] || [];
      t += scenes.length;
      const k = uKey(charName, form, cat);
      if (real[k]) u += scenes.filter((s) => real[k][s]).length;
    }
  }
  return { 已解锁: u, 总数: t };
}

export function isPreviewOpen(charName) {
  const virt = readUnlock(true);
  const info = cgState.cgMap.角色[charName];
  if (!info) return false;
  let done = 0;
  let t = 0;
  for (const form of info.形态) {
    for (const cat of ['SFW', 'NSFW']) {
      const scenes = cgState.cgMap.场景[cat] || [];
      t += scenes.length;
      const k = uKey(charName, form, cat);
      if (virt[k]) done += scenes.filter((s) => virt[k][s]).length;
    }
  }
  return t > 0 && done >= t;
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
  if (n > 0) writeUnlock(data, virtual);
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
  if (changed) writeUnlock(data, true);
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
    let stat = null;
    const mvu = getHostWin()?.Mvu || globalThis.Mvu;
    if (mvu && typeof mvu.getMvuData === 'function') {
      try {
        const m = await mvu.getMvuData({ type: 'message', message_id: -1 });
        stat = m && m.stat_data;
      } catch {
        // ignore
      }
    }
    if (!stat) stat = apiGetVariables({ type: 'message', message_id: -1 })?.stat_data;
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
    const mvu = getHostWin()?.Mvu || globalThis.Mvu;
    if (!mvu || typeof mvu.getMvuData !== 'function') return;
    const mvuData = await mvu.getMvuData({ type: 'message', message_id: -1 });
    if (!mvuData || typeof mvuData !== 'object') return;
    if (!mvuData.stat_data || typeof mvuData.stat_data !== 'object') mvuData.stat_data = {};
    mvuData.stat_data.插图系统 = cgState.cgMap;
    await mvu.replaceMvuData(mvuData, { type: 'message', message_id: -1 });
  } catch (e) {
    console.warn('[终端·CG图鉴] 写入 stat_data.插图系统 失败', e);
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
    await apiUpdateVariablesWith(
      (v) => {
        v[GV_CONFIG] = data;
        return v;
      },
      { type: 'global' }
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

export async function initCgConfig() {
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

export async function fetchCgMap() {
  try {
    const r = await fetch(`${CG_META_URL}?t=${Date.now()}`, { cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const data = await r.json();
    if (data && data.角色 && data.场景 && !cgMapEqual(data, cgState.cgMap)) {
      const oldV = cgState.cgMap.version || '-';
      await applyRemoteCgMap(data);
      notify('success', `CG 图鉴配置已自动更新：v${oldV} → v${data.version || '-'}`);
    }
  } catch (e) {
    console.warn('[终端·CG图鉴] 远程映射拉取失败，使用全局变量/内嵌数据', e);
  }
}

export async function checkCgUpdates() {
  const btn = getHostDoc()?.getElementById('cg-check-update');
  if (btn) btn.classList.add('cg-updating');
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    let r;
    try {
      r = await fetch(`${CG_META_URL}?t=${Date.now()}`, { cache: 'no-store', signal: ctrl.signal });
    } finally {
      clearTimeout(timer);
    }
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const data = await r.json();
    if (!(data && data.角色 && data.场景)) throw new Error('bad data');
    if (cgMapEqual(data, cgState.cgMap)) {
      notify('info', `CG 图鉴无更新（当前 v${cgState.cgMap.version || '-'}）`);
    } else {
      const oldV = cgState.cgMap.version || '-';
      await applyRemoteCgMap(data);
      notify('success', `检测到 CG 更新，已同步 v${oldV} → v${data.version || '-'}`);
    }
  } catch {
    notify('error', '无法连接更新服务器，请稍后重试');
  } finally {
    if (btn) btn.classList.remove('cg-updating');
  }
}
