/**
 * @file cg-floor-cards.js
 * @description 正文楼层 <pic> 标签解析、图卡替换、{{roll:N}} 自愈、缓存水合与最新 AI 楼层非法插图自净
 */

import { escHtml, asElement, isImgElement } from '../../../shared/utils/dom.js';
import { getHostWin, getHostDoc, apiGetChatMessages, apiSetChatMessages } from './host-env.js';
import { uiHooks } from './state.js';
import {
  cgState, imgUrl, parseSrc, uKey, readUnlock, writeUnlock,
  recordCGUnlock, getCgCached, fetchAndCacheCg,
} from './cg-store.js';

let cgUnlockDone = {};

export function parseRollMacro(s) {
  const rm = /^\{\{roll:(\d+)\}\}$/i.exec(String(s == null ? '' : s).trim());
  if (rm) {
    const m = parseInt(rm[1], 10);
    if (m >= 1) return 1 + Math.floor(Math.random() * m);
  }
  return parseInt(String(s || ''), 10);
}

export function picCardInfo(path) {
  const parts = String(path || '').split('/').map((p) => p.trim());
  const info = {
    角色: parts[0] || '', 形态: parts[1] || '默认',
    分类: (parts[2] || 'SFW').toUpperCase(), 场景: parts[3] || '',
    编号: parseRollMacro(parts[4]),
  };
  if (!['SFW', 'NSFW'].includes(info.分类)) info.分类 = 'SFW';
  const max = cgState.cgMap.编号上限 || 2;
  if (!info.编号 || info.编号 < 1 || info.编号 > max) info.编号 = 1;
  return info;
}

export function parsePicInfoRaw(path) {
  const parts = String(path || '').split('/').map((p) => p.trim());
  let n = parseInt(parts[4], 10);
  if (Number.isNaN(n)) {
    const rm = /^\{\{roll:(\d+)\}\}$/i.exec(parts[4] || '');
    if (rm) n = parseInt(rm[1], 10);
  }
  return { 角色: parts[0] || '', 形态: parts[1] || '', 分类: (parts[2] || '').toUpperCase(), 场景: parts[3] || '', 编号: n };
}

export function isValidPic(info) {
  try {
    if (!info || !info.角色) return false;
    const c = cgState.cgMap.角色[info.角色];
    if (!c || !(c.形态 || []).includes(info.形态)) return false;
    if (info.分类 !== 'SFW' && info.分类 !== 'NSFW') return false;
    if (!(cgState.cgMap.场景[info.分类] || []).includes(info.场景)) return false;
    const max = cgState.cgMap.编号上限 || 2;
    return Boolean(info.编号 && info.编号 >= 1 && info.编号 <= max);
  } catch { return false; }
}

export async function scanLatestForUnlocks() {
  try {
    const opts = { role: 'all', hide_state: 'all', include_swipes: false };
    const msgs = [];
    for (const r of [-1, -2]) {
      try {
        const one = apiGetChatMessages(r, opts)?.[0];
        if (one && one.message_id != null && !msgs.some((m) => m.message_id === one.message_id)) {
          msgs.push(one);
        }
      } catch {
        // ignore
      }
    }
    if (!msgs.length) return;

    for (const latest of msgs) {
      if (!latest || latest.role !== 'assistant') continue;
      const mid = latest.message_id;
      const content = latest.message || latest.content || latest.mes || '';
      if (!content || mid == null) continue;
      if (cgUnlockDone[mid] === content) continue;
      cgUnlockDone[mid] = content;

      const tags = content.match(/<pic>[^\n<>]{1,120}<\/pic>/gi) || [];
      if (!tags.length) continue;

      const unlock = readUnlock(false);
      let unlockChanged = false;
      let newContent = content;
      let removedCount = 0;

      for (const tag of tags) {
        const rawPath = String(tag).replace(/<\/?pic>/gi, '').trim();
        const info = parsePicInfoRaw(rawPath);
        if (info && info.角色 && info.场景 && isValidPic(info)) {
          const k = uKey(info.角色, info.形态, info.分类);
          if (!unlock[k]) unlock[k] = {};
          if (!unlock[k][info.场景]) {
            unlock[k][info.场景] = true;
            unlockChanged = true;
          }
        } else {
          const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, '\\' + String.fromCharCode(36, 38));
          newContent = newContent.replace(
            new RegExp('[ \\t]*' + escaped + '[ \\t]*(?:\\r?\\n)?', 'g'),
            ''
          );
          removedCount++;
        }
      }

      cgUnlockDone[mid] = newContent || content;
      if (unlockChanged) await writeUnlock(unlock, false);
      if (removedCount > 0 && newContent !== content) {
        try {
          await apiSetChatMessages([{ message_id: mid, message: newContent }]);
          console.log(`[终端·CG图鉴] 已从楼层 ${mid} 删除 ${removedCount} 个非法插图标签`);
        } catch (e) {
          console.warn('[终端·CG图鉴] 删除非法插图标签失败', e);
        }
      }
    }

    const keys = Object.keys(cgUnlockDone);
    if (keys.length > 20) {
      keys.sort((a, b) => (Number(a) || 0) - (Number(b) || 0));
      const nm = {};
      keys.slice(-20).forEach((k) => {
        nm[k] = cgUnlockDone[k];
      });
      cgUnlockDone = nm;
    }
  } catch {
    // ignore
  }
}

export async function cgImgOnLoad(img) {
  try {
    const src = img && img.dataset ? img.dataset.cgSrc : null;
    if (src) await recordCGUnlock(src);
    if (src && !src.startsWith('data:')) fetchAndCacheCg(src);
  } catch {
    // ignore
  }
}

export async function cgSwitchImg(btn) {
  const card = btn && btn.closest ? btn.closest('.cg-card') : null;
  if (!card) return;
  const img = /** @type {HTMLImageElement | null} */ (card.querySelector('img[data-cg-src]'));
  if (!img) return;
  const info = parseSrc(img.dataset.cgSrc);
  if (!info) return;
  const max = cgState.cgMap.编号上限 || 2;
  let n = 1;
  if (max > 1) {
    do {
      n = 1 + Math.floor(Math.random() * max);
    } while (n === info.编号);
  }
  const url = imgUrl(info.角色, info.形态, info.分类, info.场景, n);
  img.dataset.cgSrc = url;
  const cached = await getCgCached(url);
  img.src = cached || url;
  if (!cached) fetchAndCacheCg(url);
}

export function openCGFull(img) {
  const src = img && img.dataset ? img.dataset.cgSrc || img.src : img && img.src;
  if (src) uiHooks.showCgViewer(src);
}

function resolveCardChar(el) {
  try {
    const card = el && el.closest ? el.closest('.cg-card') : null;
    const img = card ? /** @type {HTMLImageElement | null} */ (card.querySelector('img[data-cg-src]')) : null;
    const info = img ? parseSrc(img.dataset.cgSrc || img.src) : null;
    return info?.角色 || undefined;
  } catch {
    return undefined;
  }
}

export function bindCardHandlers() {
  try {
    const doc = getHostDoc();
    if (!doc) return;
    const cards = doc.querySelectorAll('.cg-card');
    for (const card of cards) {
      card.querySelectorAll('.cg-card-open').forEach((b) => {
        const el = /** @type {HTMLElement} */ (b);
        if (el.dataset.cgBound) return;
        el.dataset.cgBound = '1';
        el.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          uiHooks.openCGGallery(resolveCardChar(el));
        });
      });
      card.querySelectorAll('.cg-card-switch').forEach((b) => {
        const el = /** @type {HTMLElement} */ (b);
        if (el.dataset.cgBound) return;
        el.dataset.cgBound = '1';
        el.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          cgSwitchImg(el);
        });
      });
      card.querySelectorAll('img[data-cg-src]').forEach((node) => {
        const img = /** @type {HTMLImageElement} */ (node);
        if (img.dataset.cgBound) return;
        img.dataset.cgBound = '1';
        img.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          openCGFull(img);
        });
        img.addEventListener('load', () => cgImgOnLoad(img));
        if (img.complete) cgImgOnLoad(img);
        const src = img.dataset.cgSrc || img.src;
        if (src && src.includes('{{')) {
          const info = parseSrc(src);
          if (info) {
            const max = cgState.cgMap.编号上限 || 2;
            const n = 1 + Math.floor(Math.random() * max);
            const url = imgUrl(info.角色, info.形态, info.分类, info.场景, n);
            img.dataset.cgSrc = url;
            img.src = url;
          }
        }
      });
    }
  } catch {
    // ignore
  }
}

export async function scanCgCardCache() {
  try {
    const doc = getHostDoc();
    if (!doc) return;
    const imgs = doc.querySelectorAll('.cg-card img[data-cg-src]');
    for (const node of imgs) {
      const img = /** @type {HTMLImageElement} */ (node);
      const url = img.dataset.cgSrc;
      if (!url || url.startsWith('data:')) continue;
      cgImgOnLoad(img);
      const cached = await getCgCached(url);
      if (cached && img.src !== cached) img.src = cached;
    }
  } catch {
    // ignore
  }
}

function picCardHtml(path) {
  const info = picCardInfo(path);
  const url = imgUrl(info.角色, info.形态, info.分类, info.场景, info.编号);
  return `<div class="cg-card">
  <div class="cg-card-bar">
    <span class="cg-card-label"><i class="fa-solid fa-image"></i> 插图</span>
    <span class="cg-card-spacer"></span>
    <button class="cg-card-open" title="打开图鉴"><i class="fa-solid fa-images"></i> 图鉴</button>
    <button class="cg-card-switch" title="切换"><i class="fa-solid fa-arrows-rotate"></i></button>
  </div>
  <img src="${escHtml(url)}" data-cg-src="${escHtml(url)}" loading="lazy">
</div>`;
}

function buildCardEl(doc, path) {
  const cardEl = doc.createElement('div');
  cardEl.innerHTML = picCardHtml(path);
  cardEl.querySelectorAll('.cg-card-open').forEach((b) => {
    b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); uiHooks.openCGGallery(resolveCardChar(b)); });
  });
  cardEl.querySelectorAll('.cg-card-switch').forEach((b) => {
    b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); cgSwitchImg(/** @type {HTMLElement} */ (b)); });
  });
  cardEl.querySelectorAll('.cg-card img').forEach((node) => {
    const img = /** @type {HTMLImageElement} */ (node);
    img.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); openCGFull(img); });
    img.addEventListener('load', () => cgImgOnLoad(img));
    if (img.complete) cgImgOnLoad(img);
  });
  return cardEl;
}

export function renderPicCards() {
  try {
    const doc = getHostDoc();
    if (!doc || !doc.body) return;
    doc.querySelectorAll('pic').forEach((el) => {
      const path = (el.textContent || '').trim();
      const card = buildCardEl(doc, path);
      if (el.parentNode) el.parentNode.replaceChild(card, el);
    });

    const walker = doc.createTreeWalker(doc.body, 4 /* NodeFilter.SHOW_TEXT */, {
      acceptNode(n) {
        return n.nodeValue && /<pic>[\s\S]*?<\/pic>/i.test(n.nodeValue) ? 1 : 2;
      },
    });
    const targets = [];
    while (walker.nextNode()) targets.push(walker.currentNode);
    for (const node of targets) {
      const frag = doc.createDocumentFragment();
      const parts = String(node.nodeValue || '').split(/(<pic>[\s\S]*?<\/pic>)/gi);
      for (const part of parts) {
        const m = /^<pic>([\s\S]*?)<\/pic>$/i.exec(part);
        if (m) frag.appendChild(buildCardEl(doc, m[1]));
        else if (part) frag.appendChild(doc.createTextNode(part));
      }
      if (node.parentNode) node.parentNode.replaceChild(frag, node);
    }
  } catch {
    // ignore
  }
}

export function initCgHostObservers(disposables) {
  const doc = getHostDoc();
  const hw = getHostWin();
  if (!doc || !doc.body) return;

  disposables.listen(doc, 'click', (e) => {
    const target = asElement(e.target);
    if (!target) return;
    const openBtn = target.closest('.cg-card-open');
    if (openBtn) {
      e.preventDefault();
      e.stopPropagation();
      uiHooks.openCGGallery(resolveCardChar(openBtn));
      return;
    }
    const swBtn = /** @type {HTMLElement | null} */ (target.closest('.cg-card-switch'));
    if (swBtn) {
      e.preventDefault();
      e.stopPropagation();
      cgSwitchImg(swBtn);
      return;
    }
    const cardImg = /** @type {HTMLImageElement | null} */ (target.closest('.cg-card img'));
    if (cardImg) {
      e.preventDefault();
      e.stopPropagation();
      openCGFull(cardImg);
    }
  });

  disposables.listen(
    doc,
    'load',
    (e) => {
      const t = e.target;
      if (
        isImgElement(t) &&
        t.closest('.cg-card') &&
        t.dataset?.cgSrc
      ) {
        cgImgOnLoad(t);
      }
    },
    true
  );

  const runAll = () => {
    renderPicCards();
    bindCardHandlers();
    scanCgCardCache();
  };
  let picTimer = null;
  const MO = hw?.MutationObserver || globalThis.MutationObserver;
  if (MO) {
    const obs = new MO(() => {
      if (picTimer) clearTimeout(picTimer);
      picTimer = setTimeout(runAll, 300);
    });
    obs.observe(doc.body, { childList: true, subtree: true, characterData: true });
    disposables.add(() => {
      if (picTimer) clearTimeout(picTimer);
      obs.disconnect();
    });
  }
  const t1 = setTimeout(runAll, 900);
  const iv = setInterval(runAll, 6000);
  disposables.add(() => {
    clearTimeout(t1);
    clearInterval(iv);
  });
}
