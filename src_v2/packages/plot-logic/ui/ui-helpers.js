/**
 * @file ui-helpers.js
 * @description 漂泊行迹 DOM 构建、人物/时间解析、可靠背景注入与可重试图片槽封装
 */

import {
  attachImageRetryGuard,
  loadReliableBgUrl,
  resolveAssetUrl,
  retryAllBrokenImages,
  retrySingleImage,
} from '../../../shared/utils/cdn-image.js';
import {
  ACTOR_AVATAR_PATHS,
  JOURNEY_ART_PATHS,
  getActorAvatarPath,
  getChapterArtPath,
} from '../data/journey-assets.js';
import { COMPANION_CATALOG, REGIONS, STORY_CATALOG, getVersionTitle } from '../data/catalog.js';

const AWAKENING_YEAR = 624;

export function el(doc, tag, cls, text) {
  const node = doc.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = String(text);
  return node;
}

export function btn(doc, label, cls, action, dataset) {
  const node = el(doc, 'button', cls, label);
  node.type = 'button';
  if (action) node.dataset.action = action;
  if (dataset && typeof dataset === 'object') {
    for (const [k, v] of Object.entries(dataset)) {
      if (v != null) node.dataset[k] = String(v);
    }
  }
  return node;
}

export function cleanChapterTitle(raw) {
  return String(raw || '').replace(/\s*[（(]\s*([上中下])\s*[）)]/g, ' ($1)').trim();
}

export function stripActSuffix(raw) {
  return cleanChapterTitle(raw).replace(/\s*\([上中下]\)$/, '').trim();
}

export function formatSolarisTime(value) {
  return String(value ?? '').replace(/第(\d+)年/g, (_, n) => `新历${AWAKENING_YEAR + Number(n) - 1}年`);
}

function parseBoolFlag(val) {
  if ([true, 1, '1', '是', 'true'].includes(val)) return true;
  if ([false, 0, '0', '否', 'false'].includes(val)) return false;
  return null;
}

function normalizeSexVariant(val) {
  const s = String(val ?? '').trim().toLowerCase();
  if (['男', '男性', '男漂', 'male', 'm'].includes(s)) return 'm';
  if (['女', '女性', '女漂', 'female', 'f'].includes(s)) return 'f';
  return 'neutral';
}

export function resolveRoverVariant(statData) {
  const player = statData?.玩家 ?? statData?.主角信息 ?? {};
  const npc = statData?.世界?.NPC漂泊者 ?? statData?.NPC漂泊者 ?? {};
  const playerIsRover = parseBoolFlag(player.是否是漂泊者);
  if (playerIsRover === true) return normalizeSexVariant(player.性别);
  if (parseBoolFlag(npc.是否存在) === true) return normalizeSexVariant(npc.性别);
  const listed = normalizeSexVariant((statData?.角色 ?? statData?.女性角色)?.漂泊者?.性别);
  if (parseBoolFlag(npc.是否存在) !== false && listed !== 'neutral') return listed;
  return playerIsRover === false ? 'neutral' : normalizeSexVariant(player.性别);
}

export function extractPresentCast(statData) {
  const source = statData?.角色 || statData?.女性角色 || {};
  return Object.entries(source)
    .filter(([, c]) => parseBoolFlag(c?.是否在场 ?? c?.在场) === true)
    .map(([name, c]) => ({
      name,
      activity: c?.当前活动 || '',
      identity: c?.身份 || '',
      mood: c?.心情 || '',
    }));
}

export function getRegionMeta(regionId) {
  const list = Array.isArray(REGIONS) ? REGIONS : Object.values(REGIONS || {});
  return (
    list.find((r) => r && r.id === regionId) || {
      id: 'extra',
      name: '其他行迹',
      subtitle: '已载入的篇章',
      ink: '#bcc6d9',
    }
  );
}

export function resolveChapterArtRelPath(meta, roverVariant, regionId) {
  const fallbackKey = `scene-${regionId || 'jin'}`;
  const path = getChapterArtPath(meta || null, roverVariant || 'm', JOURNEY_ART_PATHS[fallbackKey] ? fallbackKey : 'cover-jin');
  return path || JOURNEY_ART_PATHS['cover-jin'] || 'JourneyArt/regions/cover_jinzhou.webp';
}

export function resolveRegionCoverPath(regionId) {
  const key = `cover-${regionId}`;
  return JOURNEY_ART_PATHS[key] || JOURNEY_ART_PATHS['cover-jin'] || 'JourneyArt/regions/cover_jinzhou.webp';
}

export function resolveRegionScenePath(regionId) {
  const key = `scene-${regionId}`;
  return JOURNEY_ART_PATHS[key] || JOURNEY_ART_PATHS['scene-jin'] || 'JourneyArt/regions/scene_jinzhou.webp';
}

export function resolveRegionSealPath(regionId) {
  const key = `seal-${regionId}`;
  return JOURNEY_ART_PATHS[key] || JOURNEY_ART_PATHS['seal-jin'] || '';
}

export function resolveRegionRomanPath(regionId) {
  const key = `rom-${regionId}`;
  return JOURNEY_ART_PATHS[key] || '';
}

export function resolveActorAvatarRelPath(name, roverVariant) {
  if (!name) return '';
  if (name === '漂泊者') {
    const key = roverVariant === 'f' ? 'rover-f' : 'rover-m';
    return JOURNEY_ART_PATHS[key] || ACTOR_AVATAR_PATHS['漂泊者'] || 'Avatars/rovermale.webp';
  }
  return getActorAvatarPath(name, roverVariant) || ACTOR_AVATAR_PATHS[name] || '';
}

let SHARED_LAZY_OBSERVER = null;
const LAZY_TASKS = new WeakMap();
const RESOLVED_BG_CACHE = new Map();

function getLazyObserver() {
  const IO = typeof IntersectionObserver === 'function' ? IntersectionObserver : null;
  if (!IO) return null;
  if (!SHARED_LAZY_OBSERVER) {
    SHARED_LAZY_OBSERVER = new IO((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const fn = LAZY_TASKS.get(entry.target);
        LAZY_TASKS.delete(entry.target);
        SHARED_LAZY_OBSERVER.unobserve(entry.target);
        fn?.();
      }
    }, { root: null, rootMargin: '280px 320px' });
  }
  return SHARED_LAZY_OBSERVER;
}

/**
 * 异步解析可靠背景 URL 后设置 CSS 变量（支持可选 IntersectionObserver 懒加载与生命周期保护）
 */
export function applyReliableBgVar(targetEl, cssVar, relPath, isStaleFn, onLoadError, opts = null) {
  if (!targetEl || !cssVar) return;
  if (!relPath) { targetEl.style.setProperty(cssVar, 'none'); return; }
  const cached = RESOLVED_BG_CACHE.get(relPath);
  if (cached) { targetEl.style.setProperty(cssVar, `url("${cached}")`); targetEl.classList.remove('is-bg-broken'); return; }
  const runLoad = () => {
    if (isStaleFn?.()) return;
    const immediate = resolveAssetUrl(relPath, 0);
    if (immediate) targetEl.style.setProperty(cssVar, `url("${immediate}")`);
    loadReliableBgUrl(relPath)
      .then((validUrl) => {
        if (validUrl) RESOLVED_BG_CACHE.set(relPath, validUrl);
        if (isStaleFn?.() || !targetEl.isConnected) return;
        if (validUrl) {
          targetEl.style.setProperty(cssVar, `url("${validUrl}")`);
          targetEl.classList.remove('is-bg-broken');
        } else {
          targetEl.style.setProperty(cssVar, 'none');
          targetEl.classList.add('is-bg-broken');
          onLoadError?.(relPath);
        }
      })
      .catch(() => {
        if (isStaleFn?.() || !targetEl.isConnected) return;
        targetEl.style.setProperty(cssVar, 'none');
        targetEl.classList.add('is-bg-broken');
        onLoadError?.(relPath);
      });
  };
  const obs = opts?.lazyRoot ? getLazyObserver() : null;
  if (obs) {
    LAZY_TASKS.set(targetEl, runLoad);
    obs.observe(targetEl);
    return;
  }
  runLoad();
}

/**
 * 创建带裂图占位与点击重试按钮的图片槽（零内联事件）
 */
export function createRetryableImgSlot(doc, relPath, { slotClass = 'img-slot', alt = '', fallbackLabel = '图片加载失败', compact = false } = {}) {
  const slot = el(doc, 'span', slotClass);
  slot.setAttribute('data-img-box', 'true');
  const fallback = el(doc, 'span', 'img-fallback');

  if (relPath) {
    const img = doc.createElement('img');
    img.alt = alt;
    img.draggable = false;
    img.loading = 'lazy';
    img.dataset.relPath = relPath;
    img.dataset.assetPath = relPath;
    img.dataset.imgState = 'loading';
    img.src = resolveAssetUrl(relPath, 0);
    slot.append(img);

    if (compact) {
      const retryBtn = btn(doc, fallbackLabel, 'img-retry-btn', 'retry-img');
      retryBtn.title = '图片加载失败，点击重试';
      fallback.append(retryBtn);
    } else {
      const txt = el(doc, 'span', '', fallbackLabel);
      const retryBtn = btn(doc, '点击重试', 'img-retry-btn', 'retry-img');
      fallback.append(txt, retryBtn);
    }
  } else {
    slot.classList.add('is-broken');
    fallback.append(el(doc, 'span', '', fallbackLabel));
  }

  slot.append(fallback);
  return slot;
}

export function bindShadowImageGuard(shadowRoot, disposables, onStatusChange) {
  if (!shadowRoot) return;
  attachImageRetryGuard(shadowRoot, disposables, {
    onStateChange: () => {
      const brokenCount = shadowRoot.querySelectorAll('img[data-img-state="broken"]').length;
      onStatusChange?.(brokenCount);
    },
  });
}

export function handleRetryImageAction(actionEl, shadowRoot) {
  const slot = actionEl?.closest?.('.img-slot');
  const img = slot?.querySelector?.('img');
  if (img) {
    retrySingleImage(img);
    return true;
  }
  if (shadowRoot) {
    retryAllBrokenImages(shadowRoot);
    return true;
  }
  return false;
}

export function retryAllShadowImages(shadowRoot, onDone) {
  if (!shadowRoot) return;
  retryAllBrokenImages(shadowRoot);
  onDone?.();
}

export function cleanLedgerDisplayValue(val) {
  if (typeof val !== 'string') return '';
  const trimmed = val.trim();
  if (
    !trimmed ||
    /^(?:无$|未知$|暂无$|等待AI|请依据|（系统指令|\(系统指令)/.test(trimmed) ||
    /立即停止并结束跳转前|从目标章节的主线事件|请依据目标章节资料更新|请将当前事件和当前节点更新为/.test(trimmed)
  ) {
    return '';
  }
  return trimmed;
}

export function getStoryCatalogEntry(verStr, partNum) {
  return STORY_CATALOG?.[`${verStr}/${partNum}`] || null;
}

export function stripSceneColon(text) {
  return String(text || '').replace(/::+$/, '').trim();
}

/**
 * 合并动态故事引擎的支线 `steps` 与静态展示目录的 `parts`（附带场景列表、梗概、地点、人物与封面）
 */
export function resolveCompanionActs(cInfo) {
  const char = cInfo?.character || '';
  const catParts = Array.isArray(COMPANION_CATALOG?.[char]?.parts) ? COMPANION_CATALOG[char].parts : [];
  const rawSteps = Array.isArray(cInfo?.steps) && cInfo.steps.length > 0
    ? cInfo.steps
    : Array.isArray(cInfo?.parts) && cInfo.parts.length > 0
      ? cInfo.parts
      : [];
  const len = Math.max(rawSteps.length, catParts.length);
  const acts = [];
  for (let i = 0; i < len; i += 1) {
    const s = rawSteps[i] || {};
    const c = catParts[i] || {};
    const rawScenes = Array.isArray(s.scenes) ? s.scenes : Array.isArray(c.scenes) ? c.scenes : [];
    const cast = Array.isArray(s.cast) && s.cast.length > 0 ? s.cast : Array.isArray(c.cast) ? c.cast : [];
    acts.push({
      origPartNum: s.origPartNum ?? c.origPartNum ?? i + 1,
      title: s.title || c.title || `第 ${i + 1} 幕`,
      keyword: s.keyword || c.keyword || '',
      entryName: s.entryName || c.entryName || '',
      place: s.place || c.place || '',
      date: s.date || c.date || '',
      summary: s.summary || c.summary || '',
      cast,
      art: s.art || c.art || '',
      femaleArt: s.femaleArt || c.femaleArt || '',
      artF: s.artF || c.artF || '',
      scenes: rawScenes.map(stripSceneColon).filter(Boolean),
    });
  }
  return acts;
}

export const DISPLAY_MODE_STORAGE_KEY = 'wuwa.plotTrail.displayMode';
export const TOUR_SEEN_STORAGE_KEY = 'wuwa.plotTrail.tourSeen.v1';

const memoryStorageFallback = new Map();

function withStorage(fn, fallbackVal) {
  for (const t of [typeof globalThis !== 'undefined' ? globalThis : null, typeof window !== 'undefined' ? window : null]) {
    try {
      const store = t?.localStorage;
      if (store && typeof store.getItem === 'function' && typeof store.setItem === 'function') {
        return fn(store);
      }
    } catch { /* 无痕或受限沙箱降级到内存存储 */ }
  }
  return fallbackVal();
}

export function loadDisplayMode() {
  const raw = withStorage((s) => s.getItem(DISPLAY_MODE_STORAGE_KEY), () => memoryStorageFallback.get(DISPLAY_MODE_STORAGE_KEY) ?? null);
  return raw === 'minimal' ? 'minimal' : 'full';
}

export function saveDisplayMode(mode) {
  const next = mode === 'minimal' ? 'minimal' : 'full';
  withStorage((s) => s.setItem(DISPLAY_MODE_STORAGE_KEY, next), () => memoryStorageFallback.set(DISPLAY_MODE_STORAGE_KEY, next));
  return next;
}

export function loadTourSeen() {
  const raw = withStorage((s) => s.getItem(TOUR_SEEN_STORAGE_KEY), () => memoryStorageFallback.get(TOUR_SEEN_STORAGE_KEY) ?? null);
  return raw === '1';
}

export function saveTourSeen(seen = true) {
  withStorage(
    (s) => (seen ? s.setItem(TOUR_SEEN_STORAGE_KEY, '1') : s.removeItem(TOUR_SEEN_STORAGE_KEY)),
    () => (seen ? memoryStorageFallback.set(TOUR_SEEN_STORAGE_KEY, '1') : memoryStorageFallback.delete(TOUR_SEEN_STORAGE_KEY))
  );
  return Boolean(seen);
}

/**
 * 提取大版本干净主标题（优先复用 catalog 校对的 VERSION_TITLES，回退去幕缀拼接）
 */
export function extractVersionArcTitle(acts) {
  if (!Array.isArray(acts) || acts.length === 0) return '';
  const ver = acts.find((a) => a?.version)?.version;
  const curated = ver ? getVersionTitle(ver) : '';
  if (curated) return curated;
  const seen = [];
  for (const act of acts) {
    const clean = stripActSuffix(act?.title || '');
    if (clean && !seen.includes(clean)) seen.push(clean);
  }
  return seen.join(' · ') || cleanChapterTitle(acts[0]?.title || '');
}

/**
 * 解析总览地区卡的进度状态与已抵达节数
 */
export function resolveAtlasRegionState(regionRows, activeMainRow, isTracked) {
  const list = Array.isArray(regionRows) ? regionRows : [];
  let reached = 0;
  if (activeMainRow) {
    for (const row of list) {
      if (row.vi < activeMainRow.vi || (row.vi === activeMainRow.vi && row.pi <= activeMainRow.pi)) {
        reached += 1;
      }
    }
  }
  if (isTracked) return { state: 'current', cls: 'is-state-current', reached, total: list.length };
  if (reached === 0) return { state: 'future', cls: 'is-state-future', reached, total: list.length };
  return { state: 'done', cls: 'is-state-done', reached, total: list.length };
}

/**
 * 解析单个主线/支线章节的三态进度标记
 */
export function resolveMainProgressInfo(row, activeInfo, bookmarkRowId) {
  if (!row) return { state: 'future', label: '未到达', cls: 'is-state-future' };
  if (bookmarkRowId && row.id === bookmarkRowId) {
    return { state: 'bookmarked', label: '主线断点', cls: 'is-state-bookmarked' };
  }
  const activeRow = activeInfo?.activeMainRow || null;
  const activeVi = Number.isFinite(Number(activeRow?.vi)) ? Number(activeRow.vi) : Number.isFinite(Number(activeInfo?.majorVerIdx)) ? Number(activeInfo.majorVerIdx) : -1;
  const activePi = Number.isFinite(Number(activeRow?.pi)) ? Number(activeRow.pi) : Number.isFinite(Number(activeInfo?.partIdx)) ? Number(activeInfo.partIdx) : 0;
  if (activeVi < 0) return { state: 'future', label: '未到达', cls: 'is-state-future' };

  const isHit = (activeRow?.id && row.id === activeRow.id) || (row.vi === activeVi && row.pi === activePi);
  if (isHit) {
    if (activeInfo?.isPostScript) return { state: 'postscript', label: '后日谈', cls: 'is-state-postscript' };
    return { state: 'current', label: activeInfo?.pendingOffer ? '待确认推进' : '进行中', cls: 'is-state-current' };
  }
  if (row.vi < activeVi || (row.vi === activeVi && !row.isOptional && row.pi < activePi)) {
    return { state: 'done', label: '✓ 已完成', cls: 'is-state-done' };
  }
  return { state: 'future', label: '未到达', cls: 'is-state-future' };
}

/**
 * 解析同版本多幕集合的整体三态进度与当前活跃幕下标
 */
export function resolveGroupProgressInfo(acts, activeInfo, bookmarkRowId) {
  if (!Array.isArray(acts) || acts.length === 0) {
    return { state: 'future', label: '未到达', cls: 'is-state-future', activeActIdx: -1 };
  }
  const perAct = acts.map((act) => resolveMainProgressInfo(act, activeInfo, bookmarkRowId));
  const bookIdx = perAct.findIndex((p) => p.state === 'bookmarked');
  if (bookIdx >= 0) return { ...perAct[bookIdx], activeActIdx: bookIdx };
  const liveIdx = perAct.findIndex((p) => p.state === 'current' || p.state === 'postscript');
  if (liveIdx >= 0) return { ...perAct[liveIdx], activeActIdx: liveIdx };
  if (perAct.every((p) => p.state === 'done')) return { state: 'done', label: '✓ 已完成', cls: 'is-state-done', activeActIdx: -1 };
  if (perAct.some((p) => p.state === 'done')) return { state: 'current', label: '进行中', cls: 'is-state-current', activeActIdx: -1 };
  return { state: 'future', label: '未到达', cls: 'is-state-future', activeActIdx: -1 };
}

/**
 * 生成统一三态进度胶囊徽章
 */
export function createStatePill(doc, info) {
  const st = info?.state || 'future';
  const tone = st === 'done' ? 'is-done' : st === 'future' ? 'is-future' : 'is-current';
  const extra = st === 'postscript' ? ' is-postscript' : st === 'bookmarked' ? ' is-bookmarked' : '';
  return el(doc, 'span', `state-pill ${tone}${extra}`, info?.label || '未到达');
}
