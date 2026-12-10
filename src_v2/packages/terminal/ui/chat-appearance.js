/**
 * @file chat-appearance.js
 * @description 飞讯会话外观控制（内置/本机壁纸、鸣潮气泡皮肤、多 CDN 镜像重试与 IndexedDB 本地缓存、消息加粗与跨楼层小手机同步）
 */

import { getHostDoc, getHostWin } from '../core/host-env.js';
import { readStorageJson, writeStorageJson } from '../../../shared/bridge/host.js';
import {
  FX_EVENT_APPEARANCE_REQUEST,
  FX_EVENT_APPEARANCE_CHANGED,
} from '../../../shared/contracts/feixun-assets.js';
import {
  compressLocalImageFile,
  saveMomentMediaBlob,
  loadMomentMediaUrl,
} from '../core/moments-media.js';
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

/** @type {{ paint: (opts?: { preserveNote?: boolean }) => Promise<void>, reset: () => Promise<void> } | null} */
let activeAppearanceCtrl = null;

function revokePreviewUrl(url, hostWin) {
  if (!url) return;
  for (const api of new Set([typeof URL !== 'undefined' ? URL : null, hostWin?.URL])) {
    if (api && typeof api.revokeObjectURL === 'function') {
      try { api.revokeObjectURL(url); } catch { /* ignore */ }
    }
  }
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
  return url ? `url("${url}")` : 'none';
}

/** 缓存命中和网络图片均需确认可解码，失效 Blob URL 也会失败。 */
async function validateSkinImageUrl(url) {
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

  const bgSelect = /** @type {HTMLSelectElement | null} */ (panel.querySelector('#fx-wallpaper'));
  const bubbleSelect = /** @type {HTMLSelectElement | null} */ (panel.querySelector('#fx-bubbles'));
  const boldToggle = /** @type {HTMLInputElement | null} */ (panel.querySelector('#fx-appearance-bold'));
  const fileInput = /** @type {HTMLInputElement | null} */ (panel.querySelector('#fx-wallpaper-file'));
  const uploadBtn = /** @type {HTMLButtonElement | null} */ (panel.querySelector('#fx-wallpaper-upload-btn'));
  const noteEl = panel.querySelector('#fx-appearance-note');
  const previewEl = panel.querySelector('#fx-skin-preview');
  const retryBtn = panel.querySelector('#fx-appearance-retry');
  const chatAreaEl = panel.querySelector('#fx-chat-area');

  const savedPrefs = readStorageJson(PREF_STORAGE_KEY, DEFAULT_APPEARANCE_PREFS) || DEFAULT_APPEARANCE_PREFS;
  const initBg = resolveWallpaperItem(savedPrefs.background).id;
  const initBubble = resolveBubbleItem(savedPrefs.bubble).id;
  const initBold = Boolean(savedPrefs.boldText);

  if (bgSelect) bgSelect.value = initBg;
  if (bubbleSelect) bubbleSelect.value = initBubble;
  if (boldToggle) boldToggle.checked = initBold;

  let fallbackBg = initBg;
  let fallbackBubble = initBubble;
  let fallbackBold = initBold;
  let revision = 0;
  let active = true;
  let uploading = false;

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
    for (const container of [chatAreaEl, previewEl]) {
      if (!container) continue;
      container.classList.toggle('fx-has-wallpaper', Boolean(currentSkin.bgUrl));
      if (currentSkin.bgUrl) {
        container.style.setProperty('--fx-scene', toCssUrl(currentSkin.bgUrl));
      } else {
        container.style.removeProperty('--fx-scene');
      }
    }
    try {
      host.dispatchEvent(new host.CustomEvent(FX_EVENT_APPEARANCE_CHANGED));
    } catch {
      // ignore cross-realm error
    }
  }

  async function paint(opts = {}) {
    const preserveNote = Boolean(opts && opts.preserveNote);
    const seq = ++revision;
    if (retryBtn) retryBtn.hidden = true;
    const selectedBgId = bgSelect ? bgSelect.value : fallbackBg;
    const selectedBubbleId = bubbleSelect ? bubbleSelect.value : fallbackBubble;
    const boldText = boldToggle ? Boolean(boldToggle.checked) : fallbackBold;
    const bgItem = resolveWallpaperItem(selectedBgId);
    const bubbleItem = resolveBubbleItem(selectedBubbleId);

    let rawBgUrl = bgItem.url;
    if (bgItem.id === 'upload') {
      try {
        rawBgUrl = await loadMomentMediaUrl(UPLOAD_MEDIA_KEY);
      } catch {
        rawBgUrl = '';
      }
      if (!active || seq !== revision) return;
      if (!preserveNote) {
        setNote(rawBgUrl ? '' : '本机尚无自选背景，请点击“选择图片”上传。');
      }
    } else if (!preserveNote) {
      setNote('');
    }

    // 本机图片立即显示；远程素材及其缓存均验证后再显示。
    const resolveSync = (u) => /^https?:/i.test(u || '') ? '' : u || '';
    currentSkin = {
      bgUrl: resolveSync(rawBgUrl),
      bubbleId: bubbleItem.id,
      bubbleBase: resolveSync(bubbleItem.base),
      bubbleLeft: resolveSync(bubbleItem.left),
      bubbleRight: resolveSync(bubbleItem.right),
      boldText,
    };
    applyAndBroadcast();

    // 每个素材完成后立即应用，装饰加载不会阻塞背景与底框。
    const failed = new Set();
    await Promise.all([
      ['bgUrl', rawBgUrl], ['bubbleBase', bubbleItem.base],
      ['bubbleLeft', bubbleItem.left], ['bubbleRight', bubbleItem.right],
    ].map(async ([field, url]) => {
      const resolved = await resolveSkinAssetUrl(url);
      if (!active || seq !== revision) return;
      currentSkin[field] = resolved || '';
      if (url && !resolved) failed.add(field);
      applyAndBroadcast();
      if (retryBtn) retryBtn.hidden = failed.size === 0;
      if (failed.size && !preserveNote) setNote('部分图片加载失败，请重新加载。');
    }));
  }

  function applyPrefsAndSave(nextPrefs) {
    fallbackBg = nextPrefs.background;
    fallbackBubble = nextPrefs.bubble;
    fallbackBold = Boolean(nextPrefs.boldText);
    const ok = writeStorageJson(PREF_STORAGE_KEY, nextPrefs);
    if (!ok) setNote('当前浏览器未能保存外观设置。');
    return paint({ preserveNote: !ok });
  }

  function saveAndPaint() {
    void applyPrefsAndSave({
      background: bgSelect ? bgSelect.value : fallbackBg,
      bubble: bubbleSelect ? bubbleSelect.value : fallbackBubble,
      boldText: boldToggle ? Boolean(boldToggle.checked) : fallbackBold,
    });
  }

  async function reset() {
    if (bgSelect) bgSelect.value = DEFAULT_APPEARANCE_PREFS.background;
    if (bubbleSelect) bubbleSelect.value = DEFAULT_APPEARANCE_PREFS.bubble;
    if (boldToggle) boldToggle.checked = Boolean(DEFAULT_APPEARANCE_PREFS.boldText);
    await applyPrefsAndSave({ ...DEFAULT_APPEARANCE_PREFS });
  }

  const ctrl = { paint, reset };
  activeAppearanceCtrl = ctrl;

  disposables.listen(host, FX_EVENT_APPEARANCE_REQUEST, (ev) => {
    const target = /** @type {CustomEvent} */ (ev)?.detail?.target;
    applySkinToTarget(target);
  });

  if (retryBtn) disposables.listen(retryBtn, 'click', () => { void paint(); });
  if (bgSelect) disposables.listen(bgSelect, 'change', saveAndPaint);
  if (bubbleSelect) disposables.listen(bubbleSelect, 'change', saveAndPaint);
  if (boldToggle) disposables.listen(boldToggle, 'change', saveAndPaint);
  if (uploadBtn && fileInput) {
    disposables.listen(uploadBtn, 'click', () => {
      if (!uploading) fileInput.click();
    });
  }

  if (fileInput) {
    disposables.listen(fileInput, 'change', async () => {
      const img = fileInput.files?.[0];
      fileInput.value = '';
      if (!img || uploading) return;

      uploading = true;
      if (uploadBtn) uploadBtn.disabled = true;
      if (bgSelect) bgSelect.disabled = true;
      try {
        const { blob, previewUrl } = await compressLocalImageFile(img, {
          maxSide: 1280,
          quality: 0.82,
        });
        revokePreviewUrl(previewUrl, host);
        if (!active) return;
        await saveMomentMediaBlob(UPLOAD_MEDIA_KEY, blob);
        if (!active) return;
        if (bgSelect) bgSelect.value = 'upload';
        saveAndPaint();
      } catch (err) {
        if (active) setNote(err?.message || '图片保存失败。');
      } finally {
        uploading = false;
        if (uploadBtn) uploadBtn.disabled = false;
        if (bgSelect) bgSelect.disabled = false;
      }
    });
  }

  disposables.add(() => {
    active = false;
    revision++;
    if (activeAppearanceCtrl === ctrl) activeAppearanceCtrl = null;
  });

  void paint();
}
