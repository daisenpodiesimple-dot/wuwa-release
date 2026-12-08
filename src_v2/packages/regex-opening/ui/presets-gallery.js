/**
 * @file presets-gallery.js
 * @description 预设开场白选择弹窗：列表筛选、追加新开场白页、调用 MVU 原生接口重读初始变量并附带一键返回按钮
 */

import { escHtml } from '../../../shared/utils/dom.js';
import { BUILTIN_OPENING_PRESETS, R2_OPENING_PRESETS_BASE } from '../data/presets-catalog.js';
import { getSTFn, toast } from '../core/host-api.js';
import { state, syncAutoCompanionPreference } from '../core/state.js';
import { injectCompanionIntoPresetText } from '../core/companion-init.js';

let cachedCatalog = null;
let activeRegion = '全部';
let isLaunchingPreset = false;

// 运行时构造占位符与隐藏注释，避免明文被相邻正则误匹配
const COVER_PLACEHOLDER = [12304, 40483, 28526, 23553, 38754, 12305]
  .map((c) => String.fromCharCode(c))
  .join('');
const OPENING_PLACEHOLDER = [91, 35282, 33394, 21019, 24314, 19982, 25925, 20107, 24320, 22330, 93]
  .map((c) => String.fromCharCode(c))
  .join('');
const HIDE_RET_OPEN = [60, 33, 45, 45].map((c) => String.fromCharCode(c)).join('') + 'AI_HIDE_OPENING_RETURN_START' + [45, 45, 62].map((c) => String.fromCharCode(c)).join('');
const HIDE_RET_CLOSE = [60, 33, 45, 45].map((c) => String.fromCharCode(c)).join('') + 'AI_HIDE_OPENING_RETURN_END' + [45, 45, 62].map((c) => String.fromCharCode(c)).join('');

function appendReturnToHallButton(rawPresetText) {
  const text = String(rawPresetText || '').trimEnd();
  if (text.includes('data-opening-jump=')) return text;
  const returnBlock = [
    '',
    HIDE_RET_OPEN,
    '<div style="margin:12px 0;text-align:center">',
    '  <button type="button" data-opening-jump="2" style="min-height:34px;padding:8px 16px;border:1px solid #94a3b8;border-radius:8px;background:rgba(148,163,184,.14);color:inherit;font:inherit;font-size:14px;cursor:pointer">返回开局选择</button>',
    '</div>',
    HIDE_RET_CLOSE,
  ].join('\n');
  return text + '\n' + returnBlock;
}

async function fetchPresetsCatalog() {
  if (cachedCatalog) return cachedCatalog;
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), 5000) : null;
  try {
    const res = await fetch(`${R2_OPENING_PRESETS_BASE}/presets-manifest.json?t=${Date.now()}`, {
      cache: 'no-store',
      signal: ctrl ? ctrl.signal : undefined,
    });
    if (res.ok) {
      const json = await res.json();
      if (json && Array.isArray(json.items) && json.items.length > 0) {
        cachedCatalog = json.items;
        return cachedCatalog;
      }
    }
  } catch {
    // 回退内置列表
  } finally {
    if (timer) clearTimeout(timer);
  }
  cachedCatalog = BUILTIN_OPENING_PRESETS;
  return cachedCatalog;
}

function ensureGalleryModalDom(disposables, onChange) {
  let overlay = document.getElementById('ww-presets-overlay');
  if (overlay) return overlay;

  const appEl = document.getElementById('ww-app') || document.body;
  overlay = document.createElement('div');
  overlay.className = 'ww-presets-overlay';
  overlay.id = 'ww-presets-overlay';
  overlay.innerHTML = [
    '<div class="ww-presets-modal" role="region" aria-label="选择预设开场白">',
    '  <div class="ww-presets-head">',
    '    <div class="ww-presets-title">选择预设开场白</div>',
    '    <button type="button" class="ww-presets-back" data-action="close-presets-gallery">← 返回</button>',
    '  </div>',
    '  <div class="ww-presets-filters" id="ww-presets-filters"></div>',
    '  <div class="ww-presets-options">',
    '    <label class="ww-switch-row ww-preset-switch-row">',
    '      <input type="checkbox" id="ww-preset-auto-companion" checked>',
    '      <span class="switch-track"></span>',
    '      <span class="switch-label">角色自动附带当前版本前所有伴星任务已经完成的记忆</span>',
    '    </label>',
    '  </div>',
    '  <div class="ww-presets-grid" id="ww-presets-grid"></div>',
    '</div>',
  ].join('');

  appEl.appendChild(overlay);
  const chk = /** @type {HTMLInputElement | null} */ (
    overlay.querySelector('#ww-preset-auto-companion')
  );
  if (chk) {
    chk.checked = Boolean(state.autoUnlockCompanion);
    const handleToggle = (e) => {
      state.autoCompanionUserTouched = true;
      const next = Boolean(/** @type {HTMLInputElement} */ (e.target).checked);
      syncAutoCompanionPreference(next);
      onChange?.();
    };
    if (disposables && typeof disposables.listen === 'function') {
      disposables.listen(chk, 'change', handleToggle);
    } else {
      chk.addEventListener('change', handleToggle);
    }
  }
  return overlay;
}

function renderGalleryItems(items) {
  const filtersEl = document.getElementById('ww-presets-filters');
  const gridEl = document.getElementById('ww-presets-grid');
  if (!filtersEl || !gridEl) return;

  const regions = ['全部', ...new Set(items.map((x) => x.region).filter(Boolean))];
  filtersEl.innerHTML = regions
    .map(
      (reg) =>
        `<button type="button" class="ww-preset-chip${reg === activeRegion ? ' active' : ''}" data-action="filter-preset-region" data-region="${escHtml(reg)}">${escHtml(reg)}</button>`
    )
    .join('');

  const filtered = activeRegion === '全部' ? items : items.filter((x) => x.region === activeRegion);
  gridEl.innerHTML = filtered
    .map(
      (item) => `
      <div class="ww-preset-card">
        <div>
          <div class="ww-preset-meta">
            <span class="ww-preset-char">${escHtml(item.character)}</span>
            <span class="ww-preset-region">${escHtml(item.region)}</span>
          </div>
          <div class="ww-preset-name">${escHtml(item.title)}</div>
          <div class="ww-preset-desc">${escHtml(item.summary)}</div>
        </div>
        <button type="button" class="ww-preset-go" data-action="launch-preset-opening" data-preset-id="${escHtml(item.id)}">选择此开场白</button>
      </div>`
    )
    .join('');
}

export async function openPresetsGallery(disposables, onChange) {
  const overlay = ensureGalleryModalDom(disposables, onChange);
  const chk = /** @type {HTMLInputElement | null} */ (
    overlay.querySelector('#ww-preset-auto-companion')
  );
  if (chk) chk.checked = Boolean(state.autoUnlockCompanion);
  const appEl = document.getElementById('ww-app');
  if (appEl) appEl.classList.add('presets-open');
  overlay.classList.add('open');
  appEl?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  const items = await fetchPresetsCatalog();
  renderGalleryItems(items);
}

export function closePresetsGallery() {
  const appEl = document.getElementById('ww-app');
  if (appEl) appEl.classList.remove('presets-open');
  const overlay = document.getElementById('ww-presets-overlay');
  if (overlay) overlay.classList.remove('open');
  appEl?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

export async function handleFilterPresetRegion(el) {
  const reg = el.getAttribute('data-region') || '全部';
  activeRegion = reg;
  const items = await fetchPresetsCatalog();
  renderGalleryItems(items);
}

export async function handleLaunchPresetOpening(btnEl, { onStopMusic } = {}) {
  if (isLaunchingPreset) return;
  const presetId = btnEl.getAttribute('data-preset-id') || '';
  const items = await fetchPresetsCatalog();
  const target = items.find((x) => x.id === presetId);
  if (!target) return;

  const setMsgs = getSTFn('setChatMessages');
  const getMsgs = getSTFn('getChatMessages');
  if (!setMsgs) {
    toast.error('未找到酒馆助手 setChatMessages 接口');
    return;
  }

  isLaunchingPreset = true;
  btnEl.setAttribute('disabled', 'disabled');
  const oldLabel = btnEl.textContent;
  btnEl.textContent = '正在加载...';

  try {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), 10000) : null;
    let rawText = '';
    try {
      const res = await fetch(`${R2_OPENING_PRESETS_BASE}/${target.file}`, {
        signal: ctrl ? ctrl.signal : undefined,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      rawText = await res.text();
    } finally {
      if (timer) clearTimeout(timer);
    }

    if (!rawText || rawText.trim().length < 50) {
      throw new Error('开场白内容为空');
    }

    onStopMusic?.();

    const presetChk = /** @type {HTMLInputElement | null} */ (
      document.getElementById('ww-preset-auto-companion')
    );
    const autoUnlock = Boolean(presetChk ? presetChk.checked : state.autoUnlockCompanion);
    const injectedPresetText = injectCompanionIntoPresetText(rawText, autoUnlock);
    const finalPresetText = appendReturnToHallButton(injectedPresetText);

    let prevSwipes = [COVER_PLACEHOLDER, OPENING_PLACEHOLDER];
    let rawSwipesData = null;
    if (getMsgs) {
      const m0 = getMsgs(0, { include_swipes: true });
      if (Array.isArray(m0) && m0[0] && Array.isArray(m0[0].swipes) && m0[0].swipes.length >= 2) {
        prevSwipes = [...m0[0].swipes];
        if (Array.isArray(m0[0].swipes_data)) {
          rawSwipesData = m0[0].swipes_data;
        }
      }
    }

    // 始终追加生成一页全新开场白并切换过去，保留新页变量槽为空并触发 refresh: 'all'，由 MVU 原生自动读取 <initvar>
    const newSwipeId = prevSwipes.length;
    const nextSwipes = [...prevSwipes, finalPresetText];
    /** @type {Record<string, any>} */
    const updatePayload = {
      message_id: 0,
      swipes: nextSwipes,
      swipe_id: newSwipeId,
    };
    if (rawSwipesData && rawSwipesData.length > prevSwipes.length) {
      updatePayload.swipes_data = rawSwipesData.slice(0, prevSwipes.length);
    }

    await setMsgs([updatePayload], { refresh: 'all' });
  } catch (err) {
    console.error('[WuWa Opening] 载入预设开场白失败:', err);
    toast.error(`载入失败：${err?.message || err}`);
    btnEl.removeAttribute('disabled');
    btnEl.textContent = oldLabel;
  } finally {
    isLaunchingPreset = false;
  }
}
