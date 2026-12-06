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
import { fxBuildEmojiMirrorUrls } from '../core/emoji-loader.js';
import {
  fxBlobUrlMap,
  fxImgMemCache,
  fxMemSet,
  fxGetCachedImage,
  fxDataUrlToBlobUrl,
  readBlobAsDataUrl,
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
  const curUrl = typeof URL !== 'undefined' ? URL : null;
  if (curUrl && typeof curUrl.revokeObjectURL === 'function') {
    try {
      curUrl.revokeObjectURL(url);
    } catch {
      // ignore current-realm revoke error
    }
  }
  const hostUrl = hostWin?.URL;
  if (hostUrl && hostUrl !== curUrl && typeof hostUrl.revokeObjectURL === 'function') {
    try {
      hostUrl.revokeObjectURL(url);
    } catch {
      // ignore host-realm revoke error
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

/**
 * 通过本地缓存 + 多 CDN 镜像自动重试解析皮肤图片 URL，返回稳定的本地 blob: URL
 * @param {string} origUrl
 * @returns {Promise<string>}
 */
async function resolveSkinAssetUrl(origUrl) {
  if (!origUrl || !/^https?:\/\//i.test(origUrl)) return origUrl || '';
  if (fxBlobUrlMap.has(origUrl)) return fxBlobUrlMap.get(origUrl);
  if (fxImgMemCache.has(origUrl)) {
    const b = fxDataUrlToBlobUrl(fxImgMemCache.get(origUrl));
    fxBlobUrlMap.set(origUrl, b);
    return b;
  }
  if (skinFetchInflight.has(origUrl)) return skinFetchInflight.get(origUrl);

  const task = (async () => {
    try {
      const cached = await fxGetCachedImage(origUrl);
      if (cached) {
        fxMemSet(origUrl, cached);
        const b = fxDataUrlToBlobUrl(cached);
        fxBlobUrlMap.set(origUrl, b);
        return b;
      }
    } catch {
      // ignore cache read error
    }

    const candidates = [origUrl, ...fxBuildEmojiMirrorUrls(origUrl)];
    for (const candidate of candidates) {
      try {
        const resp = await fetch(candidate, { cache: 'default' });
        if (!resp.ok) continue;
        const blob = await resp.blob();
        if (!blob || blob.size < 80) continue;
        const dataUrl = await readBlobAsDataUrl(blob);
        if (!dataUrl || !dataUrl.startsWith('data:image/')) continue;
        fxMemSet(origUrl, dataUrl);
        void fxPutCachedDataUrl(origUrl, dataUrl).catch(() => {});
        const blobUrl = fxDataUrlToBlobUrl(dataUrl);
        fxBlobUrlMap.set(origUrl, blobUrl);
        return blobUrl;
      } catch {
        // try next mirror
      }
    }
    return origUrl;
  })();

  skinFetchInflight.set(origUrl, task);
  try {
    return await task;
  } finally {
    skinFetchInflight.delete(origUrl);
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
    const hasBg = Boolean(currentSkin.bgUrl);
    const hasGameBubble = currentSkin.bubbleId !== 'none';

    if (hasBg) {
      target.style.setProperty('--fx-game-scene', toCssUrl(currentSkin.bgUrl));
      target.dataset.fxHasWallpaper = 'true';
    } else {
      target.style.removeProperty('--fx-game-scene');
      delete target.dataset.fxHasWallpaper;
    }

    if (hasGameBubble) {
      target.dataset.fxBubble = currentSkin.bubbleId;
      if (currentSkin.bubbleBase) target.style.setProperty('--fx-bubble-base', toCssUrl(currentSkin.bubbleBase));
      else target.style.removeProperty('--fx-bubble-base');
      if (currentSkin.bubbleLeft) target.style.setProperty('--fx-bubble-left', toCssUrl(currentSkin.bubbleLeft));
      else target.style.removeProperty('--fx-bubble-left');
      if (currentSkin.bubbleRight) target.style.setProperty('--fx-bubble-right', toCssUrl(currentSkin.bubbleRight));
      else target.style.removeProperty('--fx-bubble-right');
    } else {
      delete target.dataset.fxBubble;
      target.style.removeProperty('--fx-bubble-base');
      target.style.removeProperty('--fx-bubble-left');
      target.style.removeProperty('--fx-bubble-right');
    }

    if (currentSkin.boldText) {
      target.dataset.fxBold = 'true';
    } else {
      delete target.dataset.fxBold;
    }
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

    // 先用已知缓存或直连地址即时渲染，避免切换卡顿
    const resolveSync = (u) => (u && fxBlobUrlMap.has(u) ? fxBlobUrlMap.get(u) : u || '');
    currentSkin = {
      bgUrl: resolveSync(rawBgUrl),
      bubbleId: bubbleItem.id,
      bubbleBase: resolveSync(bubbleItem.base),
      bubbleLeft: resolveSync(bubbleItem.left),
      bubbleRight: resolveSync(bubbleItem.right),
      boldText,
    };
    applyAndBroadcast();

    // 异步走多镜像重试 + IndexedDB 本地缓存，确保断图自动切源补齐并永久秒开
    const [resolvedBg, resolvedBase, resolvedLeft, resolvedRight] = await Promise.all([
      resolveSkinAssetUrl(rawBgUrl),
      resolveSkinAssetUrl(bubbleItem.base),
      resolveSkinAssetUrl(bubbleItem.left),
      resolveSkinAssetUrl(bubbleItem.right),
    ]);
    if (!active || seq !== revision) return;

    if (
      resolvedBg !== currentSkin.bgUrl ||
      resolvedBase !== currentSkin.bubbleBase ||
      resolvedLeft !== currentSkin.bubbleLeft ||
      resolvedRight !== currentSkin.bubbleRight
    ) {
      currentSkin = {
        bgUrl: resolvedBg || '',
        bubbleId: bubbleItem.id,
        bubbleBase: resolvedBase || '',
        bubbleLeft: resolvedLeft || '',
        bubbleRight: resolvedRight || '',
        boldText,
      };
      applyAndBroadcast();
    }
  }

  function saveAndPaint() {
    const nextPrefs = {
      background: bgSelect ? bgSelect.value : fallbackBg,
      bubble: bubbleSelect ? bubbleSelect.value : fallbackBubble,
      boldText: boldToggle ? Boolean(boldToggle.checked) : fallbackBold,
    };
    fallbackBg = nextPrefs.background;
    fallbackBubble = nextPrefs.bubble;
    fallbackBold = nextPrefs.boldText;
    const ok = writeStorageJson(PREF_STORAGE_KEY, nextPrefs);
    if (!ok) setNote('当前浏览器未能保存外观设置。');
    void paint({ preserveNote: !ok });
  }

  async function reset() {
    if (bgSelect) bgSelect.value = DEFAULT_APPEARANCE_PREFS.background;
    if (bubbleSelect) bubbleSelect.value = DEFAULT_APPEARANCE_PREFS.bubble;
    if (boldToggle) boldToggle.checked = Boolean(DEFAULT_APPEARANCE_PREFS.boldText);
    fallbackBg = DEFAULT_APPEARANCE_PREFS.background;
    fallbackBubble = DEFAULT_APPEARANCE_PREFS.bubble;
    fallbackBold = Boolean(DEFAULT_APPEARANCE_PREFS.boldText);
    const ok = writeStorageJson(PREF_STORAGE_KEY, { ...DEFAULT_APPEARANCE_PREFS });
    if (!ok) setNote('当前浏览器未能保存外观设置。');
    await paint({ preserveNote: !ok });
  }

  const ctrl = { paint, reset };
  activeAppearanceCtrl = ctrl;

  disposables.listen(host, FX_EVENT_APPEARANCE_REQUEST, (ev) => {
    const target = /** @type {CustomEvent} */ (ev)?.detail?.target;
    applySkinToTarget(target);
  });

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
