/**
 * @file chat-appearance.js
 * @description 飞讯会话外观控制（统一与独立背景、鸣潮气泡皮肤、多 CDN 镜像重试与 IndexedDB 本地缓存、消息加粗与跨楼层小手机同步）
 */

import { getHostDoc, getHostWin } from '../core/host-env.js';
import { readStorageJson, writeStorageJson } from '../../../shared/bridge/host.js';
import {
  FX_EVENT_APPEARANCE_REQUEST,
  FX_EVENT_APPEARANCE_CHANGED,
} from '../../../shared/contracts/feixun-assets.js';
import { loadMomentMediaUrl } from '../core/moments-media.js';
import { bindWallpapers } from './chat-wallpapers-ui.js';
import { fetchBlob } from '../core/services/http-cache.js';
import { fxBuildEmojiMirrorUrls } from '../core/emoji-loader.js';
import {
  fxBlobUrlMap,
  fxGetCachedImage,
  getImageCacheGeneration,
  fxDeleteCachedImage,
  fxDataUrlToBlobUrl,
  fxPutCachedDataUrl,
} from '../core/image-cache.js';
import {
  DEFAULT_APPEARANCE_PREFS,
  resolveWallpaperItem,
  resolveBubbleItem,
} from '../data/feixun-skins.js';

const PREF_STORAGE_KEY = 'wuwa.feixun.appearance.v1';
const UPLOAD_MEDIA_KEY = 'wuwa.feixun.wallpaper.v1';

/** @type {Map<string, Promise<string>>} */
const skinFetchInflight = new Map();

/** @type {{ paint: (opts?: { preserveNote?: boolean }) => Promise<void>, reset: () => Promise<void>, sync: (key: string, open: boolean) => void } | null} */
let activeAppearanceCtrl = null;

function revokePreviewUrl(url, hostWin) {
  if (!url) return;
  for (const api of new Set([typeof URL !== 'undefined' ? URL : null, hostWin?.URL])) {
    if (api && typeof api.revokeObjectURL === 'function') {
      try { api.revokeObjectURL(url); } catch { /* ignore */ }
    }
  }
}

export function syncChatWallpaper(key, open = false) {
  activeAppearanceCtrl?.sync(key || '', open);
}

/**
 * 重绘并广播当前飞讯会话外观（用于图片缓存清理后重新解析并下发有效 URL）
 * @returns {Promise<void>}
 */
export async function refreshChatAppearance() {
  if (!activeAppearanceCtrl) return;
  await activeAppearanceCtrl.paint();
}

/**
 * 将飞讯会话外观恢复为默认配置、写回本地存储并重绘广播
 * @returns {Promise<void>}
 */
export async function resetChatAppearance() {
  if (activeAppearanceCtrl) {
    await activeAppearanceCtrl.reset();
    return;
  }
  writeStorageJson(PREF_STORAGE_KEY, { ...DEFAULT_APPEARANCE_PREFS });
}

function toCssUrl(url) {
  return url ? `url(${JSON.stringify(url)})` : 'none';
}

/** 缓存命中和网络图片均需确认可解码，失效 Blob URL 也会失败。 */
export async function validateSkinImageUrl(url) {
  if (!url) throw new Error('empty_image');
  const ImageCtor = getHostWin()?.Image || globalThis.Image;
  if (typeof ImageCtor !== 'function') return;
  await new Promise((resolve, reject) => {
    const image = new ImageCtor();
    const loaded = () => done();
    const failed = () => done(new Error('image_decode'));
    const done = (err) => {
      clearTimeout(timer);
      image.removeEventListener('load', loaded);
      image.removeEventListener('error', failed);
      err ? reject(err) : resolve();
    };
    const timer = setTimeout(() => done(new Error('image_timeout')), 4000);
    image.addEventListener('load', loaded, { once: true });
    image.addEventListener('error', failed, { once: true });
    image.referrerPolicy = 'no-referrer';
    image.src = url;
  });
}

/**
 * 通过本地缓存 + 多 CDN 镜像自动重试解析皮肤图片 URL，返回稳定的本地 blob: URL
 * @param {string} origUrl
 * @returns {Promise<string>}
 */
export async function resolveSkinAssetUrl(origUrl) {
  if (!origUrl || !/^https?:\/\//i.test(origUrl)) return origUrl || '';
  const generation = getImageCacheGeneration();
  const inflightKey = `${generation}:${origUrl}`;
  const isCurrent = () => generation === getImageCacheGeneration();
  if (skinFetchInflight.has(inflightKey)) return skinFetchInflight.get(inflightKey);

  const task = (async () => {
    try {
      const cached = await fxGetCachedImage(origUrl);
      if (!isCurrent()) return '';
      if (cached) {
        const url = fxDataUrlToBlobUrl(cached);
        try {
          await validateSkinImageUrl(url);
          if (!isCurrent()) return '';
          fxBlobUrlMap.set(origUrl, url);
          return url;
        } catch {
          if (!isCurrent()) return '';
          await fxDeleteCachedImage(origUrl);
          if (!isCurrent()) return '';
        }
      }
    } catch { /* ignore cache read error */ }

    if (!isCurrent()) return '';
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const checkCurrent = () => {
      if (!isCurrent()) { controller?.abort(); throw new Error('stale_image_request'); }
    };
    try {
      const blob = await fetchBlob(origUrl, {
        timeoutMs: 12000,
        totalTimeoutMs: 30000,
        preferAssetRouting: true,
        signal: controller?.signal,
        cache: 'default',
        minBytes: 80,
        validateBlob: async (blob) => {
          checkCurrent();
          if (blob.type && !/^image\//i.test(blob.type) && blob.type !== 'application/octet-stream') throw new Error('image_type');
          const url = fxDataUrlToBlobUrl(blob);
          try { await validateSkinImageUrl(url); checkCurrent(); }
          finally { revokePreviewUrl(url, getHostWin()); }
        },
        mirrors: () => fxBuildEmojiMirrorUrls(origUrl),
      });
      if (!isCurrent()) return '';
      if (blob && (!blob.type || /^image\//i.test(blob.type) || blob.type === 'application/octet-stream')) {
        await fxPutCachedDataUrl(origUrl, blob).catch(() => {});
        if (!isCurrent()) return '';
        const blobUrl = fxBlobUrlMap.get(origUrl) || fxDataUrlToBlobUrl(blob);
        if (blobUrl) {
          fxBlobUrlMap.set(origUrl, blobUrl);
          return blobUrl;
        }
      }
    } catch { /* keep default appearance until retry */ }
    return '';
  })();

  skinFetchInflight.set(inflightKey, task);
  try {
    return await task;
  } finally {
    if (skinFetchInflight.get(inflightKey) === task) skinFetchInflight.delete(inflightKey);
  }
}

/**
 * 绑定飞讯会话外观设置并同步应用到终端聊天区与楼层小手机
 * @param {import('../../../shared/utils/dom.js').DisposableStore} disposables
 */
export function bindChatAppearance(disposables) {
  const doc = getHostDoc();
  const host = getHostWin();
  const panel = doc.querySelector('#fx-main-panel');
  if (!panel) return;

  const bubbleSelect = /** @type {HTMLSelectElement | null} */ (panel.querySelector('#fx-bubbles'));
  const boldToggle = /** @type {HTMLInputElement | null} */ (panel.querySelector('#fx-appearance-bold'));
  const noteEl = panel.querySelector('#fx-appearance-note');
  const previewEl = panel.querySelector('#fx-skin-preview');
  const retryBtn = panel.querySelector('#fx-appearance-retry');
  const chatAreaEl = panel.querySelector('#fx-chat-area');

  const savedPrefs = readStorageJson(PREF_STORAGE_KEY, DEFAULT_APPEARANCE_PREFS) || DEFAULT_APPEARANCE_PREFS;
  const initBg = resolveWallpaperItem(savedPrefs.background).id;
  const initBubble = resolveBubbleItem(savedPrefs.bubble).id;
  const initBold = Boolean(savedPrefs.boldText);

  if (bubbleSelect) bubbleSelect.value = initBubble;
  if (boldToggle) boldToggle.checked = initBold;

  const backgrounds = bindWallpapers(panel, disposables, initBg, {
    paint, save: saveAndPaint, setNote, validate: validateSkinImageUrl,
  });
  let fallbackBubble = initBubble;
  let fallbackBold = initBold;
  let revision = 0;
  let active = true;
  let chatBg = null;

  /** @type {{ bgUrl: string, bubbleId: string, bubbleBase: string, bubbleLeft: string, bubbleRight: string, boldText: boolean }} */
  let currentSkin = {
    bgUrl: '',
    bubbleId: initBubble,
    bubbleBase: '',
    bubbleLeft: '',
    bubbleRight: '',
    boldText: initBold,
  };

  function setNote(text) {
    if (noteEl) noteEl.textContent = text || '';
  }

  /**
   * 将当前皮肤状态写入目标容器（支持终端主面板与楼层小手机外壳）
   * @param {HTMLElement | null | undefined} target
   */
  function applySkinToTarget(target) {
    if (!target || !target.style) return;
    if (currentSkin.bgUrl) {
      target.style.setProperty('--fx-game-scene', toCssUrl(currentSkin.bgUrl));
      target.dataset.fxHasWallpaper = 'true';
    } else {
      target.style.removeProperty('--fx-game-scene');
      delete target.dataset.fxHasWallpaper;
    }
    const hasGameBubble = currentSkin.bubbleId !== 'none' && Boolean(currentSkin.bubbleBase);
    if (hasGameBubble) target.dataset.fxBubble = currentSkin.bubbleId;
    else delete target.dataset.fxBubble;
    for (const [cssVar, field] of [['--fx-bubble-base', 'bubbleBase'], ['--fx-bubble-left', 'bubbleLeft'], ['--fx-bubble-right', 'bubbleRight']]) {
      if (hasGameBubble && currentSkin[field]) target.style.setProperty(cssVar, toCssUrl(currentSkin[field]));
      else target.style.removeProperty(cssVar);
    }
    if (currentSkin.boldText) target.dataset.fxBold = 'true';
    else delete target.dataset.fxBold;
  }

  function applyAndBroadcast() {
    applySkinToTarget(/** @type {HTMLElement} */ (panel));
    const effective = chatBg ?? currentSkin.bgUrl;
    for (const [container, bg] of [[chatAreaEl, effective], [previewEl, backgrounds.personal ? effective : currentSkin.bgUrl]]) {
      if (!container) continue;
      container.classList.toggle('fx-has-wallpaper', Boolean(bg));
      if (bg) container.style.setProperty('--fx-scene', toCssUrl(bg));
      else container.style.removeProperty('--fx-scene');
    }
    try {
      host.dispatchEvent(new host.CustomEvent(FX_EVENT_APPEARANCE_CHANGED));
    } catch {
      // ignore cross-realm error
    }
  }

  async function loadBackground(item) {
    if (item.value === 'inherit' || item.value === 'default') return '';
    if (item.value === 'upload') return loadMomentMediaUrl(UPLOAD_MEDIA_KEY);
    if (item.value === 'link' || item.value === 'image') {
      const url = item[item.value];
      await validateSkinImageUrl(url);
      return url;
    }
    return resolveSkinAssetUrl(resolveWallpaperItem(item.value).url);
  }

  async function paint(opts = {}) {
    const seq = ++revision;
    if (retryBtn) retryBtn.hidden = true;
    if (!opts.preserveNote) setNote('');
    const common = backgrounds.common();
    const individual = backgrounds.individual();
    const bubble = resolveBubbleItem(bubbleSelect ? bubbleSelect.value : fallbackBubble);
    // 切换时先清掉上一个角色的图片。只有统一背景参与正文小手机的外观广播。
    chatBg = individual.value === 'inherit' ? null : '';
    currentSkin = {
      bgUrl: '', bubbleId: bubble.id, bubbleBase: '', bubbleLeft: '', bubbleRight: '',
      boldText: boldToggle ? Boolean(boldToggle.checked) : fallbackBold,
    };
    applyAndBroadcast();

    async function load(field, task) {
      let result = '';
      try { result = await task; } catch { /* 下方统一提示 */ }
      if (!active || seq !== revision) return;
      if (field === 'chat') chatBg = result || null;
      else currentSkin[field] = result || '';
      if (!result) {
        if (retryBtn) retryBtn.hidden = false;
        if (!opts.preserveNote) setNote('部分图片加载失败，请重新加载。');
      }
      applyAndBroadcast();
    }

    const tasks = [];
    if (common.value !== 'default') tasks.push(load('bgUrl', loadBackground(common)));
    if (individual.value !== 'inherit' && individual.value !== 'default') tasks.push(load('chat', loadBackground(individual)));
    for (const [field, url] of [['bubbleBase', bubble.base], ['bubbleLeft', bubble.left], ['bubbleRight', bubble.right]]) {
      if (url) tasks.push(load(field, resolveSkinAssetUrl(url)));
    }
    await Promise.all(tasks);
  }

  function saveAndPaint(note = '') {
    fallbackBubble = bubbleSelect ? bubbleSelect.value : fallbackBubble;
    fallbackBold = boldToggle ? Boolean(boldToggle.checked) : fallbackBold;
    const ok = writeStorageJson(PREF_STORAGE_KEY, {
      background: backgrounds.localDefault, bubble: fallbackBubble, boldText: fallbackBold,
    });
    setNote(ok ? note : '当前浏览器未能保存外观设置。');
    return paint({ preserveNote: !ok || !!note });
  }

  async function reset() {
    await backgrounds.reset();
    fallbackBubble = DEFAULT_APPEARANCE_PREFS.bubble;
    fallbackBold = DEFAULT_APPEARANCE_PREFS.boldText;
    if (bubbleSelect) bubbleSelect.value = fallbackBubble;
    if (boldToggle) boldToggle.checked = fallbackBold;
    await saveAndPaint();
  }

  const ctrl = { paint, reset, sync: backgrounds.sync };
  activeAppearanceCtrl = ctrl;

  disposables.listen(host, FX_EVENT_APPEARANCE_REQUEST, (ev) => {
    const target = /** @type {CustomEvent} */ (ev)?.detail?.target;
    applySkinToTarget(target);
  });

  if (retryBtn) disposables.listen(retryBtn, 'click', () => { void paint(); });
  if (bubbleSelect) disposables.listen(bubbleSelect, 'change', () => void saveAndPaint());
  if (boldToggle) disposables.listen(boldToggle, 'change', () => void saveAndPaint());

  disposables.add(() => {
    active = false;
    revision++;
    if (activeAppearanceCtrl === ctrl) activeAppearanceCtrl = null;
  });

  void paint();
}
