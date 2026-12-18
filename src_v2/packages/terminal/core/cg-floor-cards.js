/**
 * @file cg-floor-cards.js
 * @description 正文楼层 <pic> 标签解析、图卡替换、{{roll:N}} 自愈、缓存水合与最新 AI 楼层非法插图自净
 */

import { escHtml, asElement, isImgElement } from '../../../shared/utils/dom.js';
import { getHostWin, getHostDoc, resolveApiFn, apiGetChatMessages, apiSetChatMessages } from './host-env.js';
import { uiHooks } from './state.js';
import {
  cgState, cacheEpoch, imgUrl, parseSrc, uKey, readUnlock, writeUnlock,
  recordCGUnlock, getCgCached, fetchAndCacheCg,
} from './cg-store.js';

let cgUnlockDone = {};
const inflightHydrateByKey = new Map();
const inflightImgs = new WeakMap();

export function parseRollMacro(s) {
  const rm = /^\{\{roll:(\d+)\}\}$/i.exec(String(s == null ? '' : s).trim());
  const m = rm ? parseInt(rm[1], 10) : 0;
  return m >= 1 ? 1 + Math.floor(Math.random() * m) : parseInt(String(s || ''), 10);
}

export function parsePicInfoRaw(path) {
  const p = String(path || '').split('/').map((x) => x.trim());
  let n = parseInt(p[4], 10);
  if (Number.isNaN(n)) {
    const rm = /^\{\{roll:(\d+)\}\}$/i.exec(p[4] || '');
    if (rm) n = parseInt(rm[1], 10);
  }
  return { 角色: p[0] || '', 形态: p[1] || '', 分类: (p[2] || '').toUpperCase(), 场景: p[3] || '', 编号: n };
}

export function picCardInfo(path) {
  const raw = parsePicInfoRaw(path);
  const max = cgState.cgMap.编号上限 || 2;
  const parts = String(path || '').split('/').map((x) => x.trim());
  let num = parseRollMacro(parts[4]);
  if (!num || num < 1 || num > max) num = 1;
  return {
    角色: raw.角色, 形态: raw.形态 || '默认',
    分类: (raw.分类 === 'SFW' || raw.分类 === 'NSFW') ? raw.分类 : 'SFW', 场景: raw.场景, 编号: num,
  };
}

export function isValidPic(info) {
  try {
    const c = info?.角色 ? cgState.cgMap.角色[info.角色] : null;
    if (!c || !(c.形态 || []).includes(info.形态)) return false;
    if (info.分类 !== 'SFW' && info.分类 !== 'NSFW') return false;
    if (!(cgState.cgMap.场景[info.分类] || []).includes(info.场景)) return false;
    return Boolean(info.编号 && info.编号 >= 1 && info.编号 <= (cgState.cgMap.编号上限 || 2));
  } catch { return false; }
}

export async function scanLatestForUnlocks() {
  try {
    const opts = { role: 'all', hide_state: 'all', include_swipes: false };
    const msgs = [];
    for (const r of [-1, -2]) {
      try {
        const one = apiGetChatMessages(r, opts)?.[0];
        if (one?.message_id != null && !msgs.some((m) => m.message_id === one.message_id)) msgs.push(one);
      } catch { /* ignore */ }
    }
    for (const latest of msgs) {
      if (!latest || latest.role !== 'assistant') continue;
      const mid = latest.message_id;
      const content = latest.message || latest.content || latest.mes || '';
      if (!content || mid == null || cgUnlockDone[mid] === content) continue;
      cgUnlockDone[mid] = content;
      const tags = content.match(/<pic>[^\n<>]{1,120}<\/pic>/gi) || [];
      if (!tags.length) continue;

      const unlock = readUnlock(false);
      let unlockChanged = false, newContent = content, removedCount = 0;
      for (const tag of tags) {
        const info = parsePicInfoRaw(String(tag).replace(/<\/?pic>/gi, '').trim());
        if (info?.角色 && info.场景 && isValidPic(info)) {
          const k = uKey(info.角色, info.形态, info.分类);
          if (!unlock[k]) unlock[k] = {};
          if (!unlock[k][info.场景]) { unlock[k][info.场景] = true; unlockChanged = true; }
        } else {
          const esc = tag.replace(/[.*+?^${}()|[\]\\]/g, '\\' + String.fromCharCode(36, 38));
          newContent = newContent.replace(new RegExp('[ \\t]*' + esc + '[ \\t]*(?:\\r?\\n)?', 'g'), '');
          removedCount++;
        }
      }
      cgUnlockDone[mid] = newContent || content;
      if (unlockChanged) await writeUnlock(unlock, false);
      if (removedCount > 0 && newContent !== content) {
        try {
          await apiSetChatMessages([{ message_id: mid, message: newContent }]);
          console.log(`[终端·CG图鉴] 已从楼层 ${mid} 删除 ${removedCount} 个非法插图标签`);
        } catch (e) { console.warn('[终端·CG图鉴] 删除非法插图标签失败', e); }
      }
    }
    const keys = Object.keys(cgUnlockDone);
    if (keys.length > 20) {
      keys.sort((a, b) => (Number(a) || 0) - (Number(b) || 0));
      const nm = {};
      keys.slice(-20).forEach((k) => { nm[k] = cgUnlockDone[k]; });
      cgUnlockDone = nm;
    }
  } catch { /* ignore */ }
}

const isCachedImgSrc = (url) => Boolean(url && (url.startsWith('data:') || url.startsWith('blob:')));
function clearImgHydrateState(img) {
  delete img.dataset.cgHydrated; delete img.dataset.cgHydratedKey; delete img.dataset.cgUnlockRecorded;
}
function applyHydratedImg(img, cachedUrl, rawSrc, cgKey) {
  if (!img?.dataset || img.dataset.cgSrc !== rawSrc || !cachedUrl || cachedUrl === rawSrc || !isCachedImgSrc(cachedUrl)) return;
  if (img.src !== cachedUrl) img.src = cachedUrl;
  img.dataset.cgHydrated = '1';
  img.dataset.cgHydratedKey = cgKey;
}
async function resolveCachedCgByKey(url, cgKey, preferCacheFirst = true) {
  if (preferCacheFirst) { const hit = await getCgCached(url); if (hit) return hit; }
  let task = inflightHydrateByKey.get(cgKey);
  if (!task) {
    task = Promise.resolve(fetchAndCacheCg(url)).finally(() => {
      if (inflightHydrateByKey.get(cgKey) === task) inflightHydrateByKey.delete(cgKey);
    });
    inflightHydrateByKey.set(cgKey, task);
  }
  return await task;
}

function prepareCardImg(img) {
  if (!img) return;
  if (!img.getAttribute('loading')) img.setAttribute('loading', 'lazy');
  if (!img.getAttribute('decoding')) img.setAttribute('decoding', 'async');
  const src = img.dataset?.cgSrc || img.src;
  const info = src && src.includes('{{') ? parseSrc(src) : null;
  if (!info) return;
  const n = 1 + Math.floor(Math.random() * (cgState.cgMap.编号上限 || 2));
  const url = imgUrl(info.角色, info.形态, info.分类, info.场景, n);
  img.dataset.cgSrc = url;
  img.src = url;
  clearImgHydrateState(img);
}

async function hydrateCgCardImg(img, { awaitUnlock = false, preferCacheFirst = true } = {}) {
  if (!img?.dataset) return;
  prepareCardImg(img);
  const url = img.dataset.cgSrc || '';
  if (!url) return;
  if (isCachedImgSrc(url)) { img.dataset.cgHydrated = '1'; img.dataset.cgHydratedKey = url; return; }
  const cgKey = `${cacheEpoch()}:${url}`;
  if ((img.dataset.cgHydrated === '1' && img.dataset.cgHydratedKey === cgKey) || inflightImgs.get(img) === cgKey) return;

  inflightImgs.set(img, cgKey);
  try {
    if (img.dataset.cgUnlockRecorded !== cgKey) {
      img.dataset.cgUnlockRecorded = cgKey;
      const p = recordCGUnlock(url);
      if (awaitUnlock) await p; else void p;
    }
    applyHydratedImg(img, await resolveCachedCgByKey(url, cgKey, preferCacheFirst), url, cgKey);
  } finally {
    if (inflightImgs.get(img) === cgKey) inflightImgs.delete(img);
  }
}

export async function cgImgOnLoad(img) {
  try { await hydrateCgCardImg(img, { awaitUnlock: true, preferCacheFirst: false }); } catch { /* ignore */ }
}

// 让首页重选当前正文最后一张普通插图，避免旧楼层切图或其他分类抢占封面。
function refreshHomeCover() {
  if (uiHooks.isPanelVisible()) uiHooks.updateHomeArt?.();
}

export async function cgSwitchImg(btn) {
  const img = /** @type {HTMLImageElement | null} */ (btn?.closest?.('.cg-card')?.querySelector('img[data-cg-src]'));
  const info = img ? parseSrc(img.dataset.cgSrc) : null;
  if (!img || !info) return;
  const max = cgState.cgMap.编号上限 || 2;
  let n = 1;
  if (max > 1) { do { n = 1 + Math.floor(Math.random() * max); } while (n === info.编号); }
  const url = imgUrl(info.角色, info.形态, info.分类, info.场景, n);
  img.dataset.cgSrc = url;
  clearImgHydrateState(img);
  refreshHomeCover();
  const cached = await getCgCached(url);
  if (img.dataset.cgSrc !== url) return;
  img.src = cached || url;
  void hydrateCgCardImg(img);
}

export function openCGFull(img) {
  const src = img?.dataset ? img.dataset.cgSrc || img.src : img?.src;
  if (src) uiHooks.showCgViewer(src);
}

function resolveCardChar(el) {
  try {
    const img = /** @type {HTMLImageElement | null} */ (el?.closest?.('.cg-card')?.querySelector('img[data-cg-src]'));
    return (img ? parseSrc(img.dataset.cgSrc || img.src) : null)?.角色 || undefined;
  } catch { return undefined; }
}

const resolveScanRoot = (doc, root) => (root && typeof root.querySelectorAll === 'function' ? root : (doc?.getElementById('chat') || null));

export function bindCardHandlers(root = null) {
  try {
    resolveScanRoot(getHostDoc(), root)?.querySelectorAll('.cg-card img[data-cg-src]').forEach((node) => {
      const img = /** @type {HTMLImageElement} */ (node);
      prepareCardImg(img);
      if (img.complete && img.dataset.cgHydrated !== '1') void cgImgOnLoad(img);
    });
  } catch { /* ignore */ }
}

export async function scanCgCardCache(root = null) {
  try {
    const targetRoot = resolveScanRoot(getHostDoc(), root);
    if (!targetRoot) return;
    for (const node of targetRoot.querySelectorAll('.cg-card img[data-cg-src]')) {
      await hydrateCgCardImg(/** @type {HTMLImageElement} */ (node));
    }
  } catch { /* ignore */ }
}

function buildCardEl(doc, path) {
  const info = picCardInfo(path);
  const url = imgUrl(info.角色, info.形态, info.分类, info.场景, info.编号);
  const cardEl = doc.createElement('div');
  cardEl.innerHTML = `<div class="cg-card"><div class="cg-card-bar"><span class="cg-card-label"><i class="fa-solid fa-image"></i> 插图</span><span class="cg-card-spacer"></span><button class="cg-card-open" title="打开图鉴"><i class="fa-solid fa-images"></i> 图鉴</button><button class="cg-card-switch" title="切换"><i class="fa-solid fa-arrows-rotate"></i></button></div><img src="${escHtml(url)}" data-cg-src="${escHtml(url)}" loading="lazy" decoding="async"></div>`;
  return cardEl;
}

export function renderPicCards(root = null) {
  try {
    const doc = getHostDoc();
    const targetRoot = resolveScanRoot(doc, root);
    if (!doc || !targetRoot) return;
    targetRoot.querySelectorAll('pic').forEach((el) => {
      if (!el.closest('pre, code, textarea, .cg-card') && el.parentNode) {
        el.parentNode.replaceChild(buildCardEl(doc, (el.textContent || '').trim()), el);
      }
    });
    if (!(targetRoot.textContent || '').toLowerCase().includes('<pic')) return;
    const walker = doc.createTreeWalker(targetRoot, 4, {
      acceptNode(n) {
        if (!n.nodeValue || !/<pic>[\s\S]*?<\/pic>/i.test(n.nodeValue)) return 2;
        const p = asElement(n.parentNode);
        return p?.closest('pre, code, textarea, .cg-card') ? 2 : 1;
      },
    });
    const targets = [];
    while (walker.nextNode()) targets.push(walker.currentNode);
    for (const node of targets) {
      const frag = doc.createDocumentFragment();
      for (const part of String(node.nodeValue || '').split(/(<pic>[\s\S]*?<\/pic>)/gi)) {
        const m = /^<pic>([\s\S]*?)<\/pic>$/i.exec(part);
        if (m) frag.appendChild(buildCardEl(doc, m[1]));
        else if (part) frag.appendChild(doc.createTextNode(part));
      }
      if (node.parentNode) node.parentNode.replaceChild(frag, node);
    }
  } catch { /* ignore */ }
}

function collectDirtyCgFloors(records, dirtySet) {
  for (const rec of records || []) {
    const targetEl = asElement(rec.target);
    if (targetEl?.closest('.cg-card')) continue;
    for (const node of rec.addedNodes || []) {
      const el = asElement(node);
      if (!el) { const mes = targetEl?.closest('.mes'); if (mes) dirtySet.add(mes); continue; }
      if (el.matches('.cg-card') || el.closest('.cg-card')) continue;
      if (el.matches('.mes')) { dirtySet.add(el); continue; }
      const closestMes = el.closest('.mes');
      if (closestMes) { dirtySet.add(closestMes); continue; }
      el.querySelectorAll?.('.mes').forEach((m) => dirtySet.add(m));
    }
  }
}

function bindHostEv(disposables, evName, handler) {
  const eventOnFn = resolveApiFn('eventOn');
  const eventOffFn = resolveApiFn('eventRemoveListener');
  if (!eventOnFn || !evName) return;
  try {
    const sub = eventOnFn(evName, handler);
    disposables.add(() => {
      try { if (sub?.stop) sub.stop(); else if (eventOffFn) eventOffFn(evName, handler); } catch { /* ignore */ }
    });
  } catch { /* ignore */ }
}

function handleCgHostClick(e) {
  const target = asElement(e.target);
  if (!target) return;
  const openBtn = target.closest('.cg-card-open');
  if (openBtn) { e.preventDefault(); e.stopPropagation(); uiHooks.openCGGallery(resolveCardChar(openBtn)); return; }
  const swBtn = /** @type {HTMLElement | null} */ (target.closest('.cg-card-switch'));
  if (swBtn) { e.preventDefault(); e.stopPropagation(); cgSwitchImg(swBtn); return; }
  const cardImg = /** @type {HTMLImageElement | null} */ (target.closest('.cg-card img'));
  if (cardImg) { e.preventDefault(); e.stopPropagation(); openCGFull(cardImg); }
}

export function initCgHostObservers(disposables) {
  const doc = getHostDoc();
  const hw = getHostWin();
  if (!doc || !doc.body) return;

  disposables.listen(doc, 'click', handleCgHostClick);
  disposables.listen(doc, 'load', (e) => {
    const t = e.target;
    if (isImgElement(t) && t.closest('.cg-card') && t.dataset?.cgSrc) void cgImgOnLoad(t);
  }, true);

  let chatObs = null, picTimer = null, chatTimer = null, isMutatingDom = false;
  const dirtyMesSet = new Set();
  const processScope = (scopeEl) => {
    if (!scopeEl) return;
    isMutatingDom = true;
    try { renderPicCards(scopeEl); } finally { chatObs?.takeRecords?.(); isMutatingDom = false; }
    void scanCgCardCache(scopeEl);
  };
  const scheduleFloorFlush = (delayMs = 300) => {
    if (picTimer) clearTimeout(picTimer);
    picTimer = setTimeout(() => {
      picTimer = null;
      if (!dirtyMesSet.size) return;
      const floors = Array.from(dirtyMesSet).filter((el) => el.isConnected !== false);
      dirtyMesSet.clear();
      floors.forEach(processScope);
      if (floors.length) refreshHomeCover();
    }, delayMs);
  };
  const scanChatRoot = () => {
    const chatEl = doc.getElementById('chat');
    if (chatEl) { dirtyMesSet.clear(); processScope(chatEl); refreshHomeCover(); }
  };

  const MO = hw?.MutationObserver || globalThis.MutationObserver;
  if (MO) {
    const mountChatObs = (chatEl) => {
      chatObs = new MO((records) => {
        if (isMutatingDom) return;
        collectDirtyCgFloors(records, dirtyMesSet);
        if (dirtyMesSet.size > 0) scheduleFloorFlush(300);
      });
      chatObs.observe(chatEl, { childList: true, subtree: true });
    };
    const initialChat = doc.getElementById('chat');
    if (initialChat) mountChatObs(initialChat);
    else {
      chatObs = new MO(() => {
        const chatEl = doc.getElementById('chat');
        if (!chatEl) return;
        chatObs.disconnect(); chatObs = null;
        mountChatObs(chatEl);
        scanChatRoot();
      });
      chatObs.observe(doc.body, { childList: true, subtree: true });
    }
    disposables.add(() => { chatObs?.disconnect(); chatObs = null; });
  }

  const te = hw?.tavern_events || globalThis.tavern_events;
  bindHostEv(disposables, te?.CHAT_CHANGED || 'chat_id_changed', () => {
    if (chatTimer) clearTimeout(chatTimer);
    chatTimer = setTimeout(() => { chatTimer = null; scanChatRoot(); }, 180);
  });
  const queueLatestFloors = () => {
    const floors = doc.getElementById('chat')?.querySelectorAll('.mes');
    if (!floors?.length) return;
    dirtyMesSet.add(floors[floors.length - 1]);
    if (floors.length > 1) dirtyMesSet.add(floors[floors.length - 2]);
    scheduleFloorFlush(120);
  };
  bindHostEv(disposables, te?.MESSAGE_RECEIVED || 'message_received', queueLatestFloors);
  bindHostEv(disposables, te?.GENERATION_ENDED || 'generation_ended', queueLatestFloors);

  const onCacheReady = () => { void scanCgCardCache(doc.getElementById('chat')); };
  if (hw?.addEventListener) {
    disposables.listen(hw, 'wuwa:cg-cache-ready', onCacheReady);
    disposables.listen(hw, 'fx-assets-ready', onCacheReady);
  }
  const t1 = setTimeout(scanChatRoot, 900);
  disposables.add(() => { clearTimeout(t1); clearTimeout(picTimer); clearTimeout(chatTimer); dirtyMesSet.clear(); });
}
