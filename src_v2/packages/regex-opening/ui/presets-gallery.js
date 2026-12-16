/**
 * @file presets-gallery.js
 * @description 预设开场白选择弹窗：列表筛选、追加新开场白页、调用 MVU 原生接口重读初始变量并附带一键返回按钮
 */

import { emitMvuUpdated } from '../../../shared/contracts/mvu-keys.js';
import { escHtml } from '../../../shared/utils/dom.js';
import { codeFenceTicks, openXmlTag, closeXmlTag } from '../data/constants.js';
import { BUILTIN_OPENING_PRESETS, R2_OPENING_PRESETS_BASE } from '../data/presets-catalog.js';
import { ST_WIN, api_updateVariablesWith, getSTFn, toast, tryApplyStoryLogic } from '../core/host-api.js';
import { state, syncAutoCompanionPreference } from '../core/state.js';
import { injectCompanionIntoPresetText } from '../core/companion-init.js';

let cachedCatalog = null;
let cachedYamlLib = null;
let activeRegion = '全部';
let isLaunchingPreset = false;

const importRemoteEsm = new Function('url', 'return import(url)');
const YAML_CDN_URLS = [
  'https://testingcf.jsdelivr.net/npm/yaml@2.7.0/+esm',
  'https://fastly.jsdelivr.net/npm/yaml@2.7.0/+esm',
  'https://cdn.jsdelivr.net/npm/yaml@2.7.0/+esm',
];

async function resolveYamlLib() {
  for (const lib of [globalThis?.YAML, ST_WIN?.YAML, ST_WIN?.TavernHelper?.YAML]) {
    if (lib && (typeof lib.parseDocument === 'function' || typeof lib.parse === 'function')) return lib;
  }
  if (cachedYamlLib) return cachedYamlLib;
  for (const url of YAML_CDN_URLS) {
    try {
      const mod = await importRemoteEsm(url);
      const lib = mod?.default || mod;
      if (lib && (typeof lib.parseDocument === 'function' || typeof lib.parse === 'function')) {
        cachedYamlLib = lib;
        return lib;
      }
    } catch { /* try next mirror */ }
  }
  return null;
}

function extractInitvarYamlBody(rawText) {
  const text = String(rawText || '');
  const openTag = openXmlTag('initvar');
  const startIdx = text.indexOf(openTag);
  if (startIdx === -1) return '';
  const bodyStart = startIdx + openTag.length;
  const endIdx = text.indexOf(closeXmlTag('initvar'), bodyStart);
  if (endIdx === -1) return '';
  const body = text.slice(bodyStart, endIdx).trim();
  const fence = codeFenceTicks();
  if (body.startsWith(fence) && body.endsWith(fence)) {
    const firstNl = body.indexOf('\n');
    if (firstNl !== -1) return body.slice(firstNl + 1, body.length - fence.length);
  }
  return body;
}

/**
 * 按 MVU 原生流程解析预设 <initvar> 并完成 Schema 校验与剧情逻辑补算
 * （避免新版 MagVarUpdate 在同聊天 CHAT_CHANGED 去重时不重读 <initvar> 导致 stat_data 为 undefined）
 */
async function initializePresetSwipeMvuData(presetText, newSwipeId) {
  const rawYamlBody = extractInitvarYamlBody(presetText);
  if (!rawYamlBody.trim()) return null;

  const yamlLib = await resolveYamlLib();
  if (!yamlLib) {
    console.warn('[WuWa Opening] 未找到可用 YAML 解析库，回退交由 MVU 延迟初始化');
    return null;
  }

  const subMacros =
    getSTFn('substitudeMacros') || ST_WIN?.TavernHelper?.substitudeMacros ||
    getSTFn('substituteParams') || ST_WIN?.substituteParams || ((s) => s);
  let parsed = null;
  try {
    const expanded = subMacros(rawYamlBody);
    parsed = typeof yamlLib.parseDocument === 'function'
      ? yamlLib.parseDocument(expanded, { merge: true }).toJS()
      : yamlLib.parse(expanded);
  } catch (err) {
    console.error('[WuWa Opening] 解析预设 <initvar> YAML 失败:', err);
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;

  const mvu = ST_WIN?.Mvu || globalThis?.Mvu || null;
  const getCharWb = getSTFn('getCharWorldbookNames') || ST_WIN?.TavernHelper?.getCharWorldbookNames || null;
  let primaryBook = 'unknown';
  try { primaryBook = getCharWb?.('current')?.primary || 'unknown'; } catch { /* ignore */ }

  /** @type {Record<string, any>} */
  let swipeData = {
    initialized_lorebooks: { [primaryBook]: [] },
    stat_data: parsed,
    display_data: {},
    delta_data: {},
  };
  if (mvu && typeof mvu.reloadInitVar === 'function') {
    try { await mvu.reloadInitVar(swipeData); } catch (err) {
      console.warn('[WuWa Opening] Mvu.reloadInitVar 异常:', err);
    }
  }
  const emitEv = getSTFn('eventEmit') || ST_WIN?.TavernHelper?.eventEmit || null;
  if (emitEv) {
    try { await emitEv(mvu?.events?.VARIABLE_INITIALIZED || 'mag_variable_initialized', swipeData, newSwipeId); } catch (err) {
      console.warn('[WuWa Opening] VARIABLE_INITIALIZED 派发异常:', err);
    }
  }
  if (mvu && typeof mvu.parseMessage === 'function') {
    try {
      const parsedEnv = await mvu.parseMessage(presetText, swipeData);
      if (parsedEnv && typeof parsedEnv === 'object' && parsedEnv.stat_data) swipeData = parsedEnv;
    } catch (err) {
      console.warn('[WuWa Opening] Mvu.parseMessage 异常:', err);
    }
  }
  if (swipeData.stat_data && typeof swipeData.stat_data === 'object') {
    swipeData.stat_data = tryApplyStoryLogic(swipeData.stat_data);
  }
  if (swipeData.schema === undefined) swipeData.schema = '没有用别管这个';
  return swipeData;
}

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

export async function fetchPresetsCatalog() {
  const localCatalog = ST_WIN?.__WUWA_LOCAL_OPENING__?.presetsCatalog;
  if (Array.isArray(localCatalog) && localCatalog.length > 0) return localCatalog.map((item) => ({ ...item }));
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
    '      <span class="switch-label">角色自动附带当前版本前所有支线任务已经完成的记忆</span>',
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
    const localPresetText = ST_WIN?.__WUWA_LOCAL_OPENING__?.presetsByFile?.[target.file];
    let rawText = typeof localPresetText === 'string' ? localPresetText : '';
    if (typeof localPresetText !== 'string') {
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), 10000) : null;
      try {
        const res = await fetch(`${R2_OPENING_PRESETS_BASE}/${target.file}`, { signal: ctrl ? ctrl.signal : undefined });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        rawText = await res.text();
      } finally {
        if (timer) clearTimeout(timer);
      }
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

    // 追加新开场白页，并在切换前主动走 MVU 原生流程完成 <initvar> 初始化、Schema 校验与剧情逻辑补算
    const newSwipeId = prevSwipes.length;
    const nextSwipes = [...prevSwipes, finalPresetText];
    /** @type {Record<string, any>} */
    const updatePayload = {
      message_id: 0,
      swipes: nextSwipes,
      swipe_id: newSwipeId,
    };

    const initializedSwipeData = await initializePresetSwipeMvuData(finalPresetText, newSwipeId);
    if (initializedSwipeData) {
      const nextSwipesData = [];
      for (let i = 0; i < prevSwipes.length; i++) {
        nextSwipesData.push(
          rawSwipesData && rawSwipesData[i] !== undefined ? rawSwipesData[i] : {}
        );
      }
      nextSwipesData.push(initializedSwipeData);
      updatePayload.swipes_data = nextSwipesData;

      const updateVarsWith = api_updateVariablesWith();
      if (updateVarsWith) {
        try {
          await updateVarsWith(
            (vars) => Object.assign(vars || {}, initializedSwipeData),
            { type: 'chat' }
          );
        } catch {
          // ignore
        }
      }
    } else if (rawSwipesData && rawSwipesData.length > prevSwipes.length) {
      updatePayload.swipes_data = rawSwipesData.slice(0, prevSwipes.length);
    }

    await setMsgs([updatePayload], { refresh: 'all' });

    if (initializedSwipeData?.stat_data) {
      try {
        emitMvuUpdated(initializedSwipeData.stat_data, 'regex-opening');
      } catch {
        // ignore if iframe already detached during refresh
      }
    }
  } catch (err) {
    console.error('[WuWa Opening] 载入预设开场白失败:', err);
    toast.error(`载入失败：${err?.message || err}`);
    btnEl.removeAttribute('disabled');
    btnEl.textContent = oldLabel;
  } finally {
    isLaunchingPreset = false;
  }
}
