/**
 * @file portrait-pool-edges.js
 * @description 立绘候选池匹配/轮切、Base64 转 Blob URL 与边缘羽化渐变计算
 */

import { PORTRAIT_MAP, findAltPortrait } from '../data/portraits.js';
import { state, saveSettings } from './state-settings.js';
import { fetchAndCachePortrait, getCustomPortraitArray } from './portrait-db.js';

let currentPortraitUrl = '';
let currentPortraitNatural = { w: 0, h: 0 };
let currentPortraitBlobUrl = null;
let portraitResizeTimer = null;

export async function getPortraitPool(name) {
  const pool = [];
  for (const trigger of Object.keys(state.customAddedPortraits)) {
    const words = trigger.split(/\s+/).filter(Boolean);
    if (words.some((w) => name.includes(w))) {
      const arr = await getCustomPortraitArray(trigger);
      if (arr && arr.length > 0) arr.forEach((img) => pool.push({ local: img }));
    }
  }
  const builtin = Object.entries(PORTRAIT_MAP).find(([k]) => name.includes(k));
  if (builtin) {
    pool.push({ remote: builtin[1] });
    let customArr = null;
    if (state.customPortraitConfig[name]) customArr = await getCustomPortraitArray(name);
    if (customArr && customArr.length > 0) {
      customArr.forEach((img) => pool.push({ local: img }));
    } else if (findAltPortrait(name)) {
      pool.push({ remote: findAltPortrait(name) });
    }
  }
  return pool;
}

export async function getPortraitCount(name) {
  return (await getPortraitPool(name)).length;
}

export async function matchPortrait(name) {
  const pool = await getPortraitPool(name);
  if (pool.length === 0) return '';
  const idx = Math.min(state.portraitSwitchIndex[name] || 0, pool.length - 1);
  const cand = pool[idx];
  return cand.remote ? await fetchAndCachePortrait(cand.remote) : cand.local;
}

export async function precacheAllPortraits(name) {
  const tasks = [];
  for (const [keyword, url] of Object.entries(PORTRAIT_MAP)) {
    if (name.includes(keyword)) {
      tasks.push(fetchAndCachePortrait(url));
      break;
    }
  }
  const altUrl = findAltPortrait(name);
  if (altUrl) tasks.push(fetchAndCachePortrait(altUrl));
  await Promise.all(tasks);
}

export async function switchPortraitIndex(name) {
  const count = await getPortraitCount(name);
  if (count <= 1) return false;
  const curIdx = state.portraitSwitchIndex[name] || 0;
  state.portraitSwitchIndex[name] = (curIdx + 1) % count;
  saveSettings();
  return true;
}

function setPortraitFadeVars(leftEdgePct, rightEdgePct, fadeW) {
  const feL = leftEdgePct.toFixed(1);
  const fsL = (leftEdgePct + fadeW).toFixed(1);
  const fsR = (rightEdgePct - fadeW).toFixed(1);
  const feR = rightEdgePct.toFixed(1);
  document.documentElement.style.setProperty('--fade-end-left', feL + '%');
  document.documentElement.style.setProperty('--fade-start-left', fsL + '%');
  document.documentElement.style.setProperty('--fade-start-right', fsR + '%');
  document.documentElement.style.setProperty('--fade-end-right', feR + '%');
}

function clearPortraitFadeVars() {
  document.documentElement.style.setProperty('--fade-end-left', '0%');
  document.documentElement.style.setProperty('--fade-start-left', '0%');
  document.documentElement.style.setProperty('--fade-start-right', '100%');
  document.documentElement.style.setProperty('--fade-end-right', '100%');
}

export function calcPortraitEdges() {
  const layer = document.querySelector('.char-portrait-layer');
  if (
    !layer ||
    !currentPortraitUrl ||
    !currentPortraitNatural.w ||
    state.portraitFitMode === 'width'
  ) {
    clearPortraitFadeVars();
    return;
  }
  const rect = layer.getBoundingClientRect();
  const layerW = rect.width;
  const layerH = rect.height;
  if (!layerW || !layerH) {
    clearPortraitFadeVars();
    return;
  }
  const renderW = layerH * (currentPortraitNatural.w / currentPortraitNatural.h);
  if (renderW >= layerW) {
    clearPortraitFadeVars();
    return;
  }
  const leftPct = (((layerW - renderW) / 2) / layerW) * 100;
  const rightPct = 100 - leftPct;
  if (leftPct < 2) {
    clearPortraitFadeVars();
    return;
  }
  const fadeW = Math.min(4, leftPct * 0.8);
  setPortraitFadeVars(leftPct, rightPct, fadeW);
}

export function revokeCurrentPortraitBlob() {
  try {
    if (currentPortraitBlobUrl) {
      URL.revokeObjectURL(currentPortraitBlobUrl);
      currentPortraitBlobUrl = null;
    }
  } catch {
    // ignore
  }
}

export function setCurrentPortraitBlobUrl(url) {
  currentPortraitBlobUrl = url && url.startsWith('blob:') ? url : null;
}

export async function portraitToBlobUrl(url) {
  if (!url || !url.startsWith('data:')) return url;
  try {
    const m = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(url);
    if (!m) return url;
    const mime = m[1] || 'image/png';
    const isB64 = !!m[2];
    const data = isB64 ? atob(m[3]) : decodeURIComponent(m[3]);
    const bytes = new Uint8Array(data.length);
    for (let i = 0; i < data.length; i++) bytes[i] = data.charCodeAt(i);
    const blob = new Blob([bytes], { type: mime });
    return URL.createObjectURL(blob);
  } catch {
    return url;
  }
}

export function updatePortraitEdges(url) {
  currentPortraitUrl = url;
  if (!url) {
    currentPortraitNatural = { w: 0, h: 0 };
    clearPortraitFadeVars();
    return;
  }
  if (state.portraitFitMode === 'width') {
    clearPortraitFadeVars();
    return;
  }
  const img = new Image();
  img.addEventListener('load', () => {
    currentPortraitNatural = { w: img.naturalWidth, h: img.naturalHeight };
    setTimeout(calcPortraitEdges, 50);
  });
  img.src = url;
}

export function bindPortraitResize(disposables) {
  disposables.listen(window, 'resize', () => {
    if (!currentPortraitUrl) return;
    if (portraitResizeTimer) clearTimeout(portraitResizeTimer);
    portraitResizeTimer = setTimeout(calcPortraitEdges, 100);
  });
  disposables.add(() => {
    if (portraitResizeTimer) clearTimeout(portraitResizeTimer);
    revokeCurrentPortraitBlob();
  });
}
