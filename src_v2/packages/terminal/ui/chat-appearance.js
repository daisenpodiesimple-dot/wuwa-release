/**
 * @file chat-appearance.js
 * @description 飞讯会话外观控制（统一与独立背景、双层无闪烁舞台、鸣潮气泡皮肤、缓存快路径与跨楼层小手机同步）
 */

import { getHostDoc, getHostWin } from '../core/host-env.js';
import { readStorageJson, writeStorageJson } from '../../../shared/bridge/host.js';
import { FX_EVENT_APPEARANCE_REQUEST, FX_EVENT_APPEARANCE_CHANGED } from '../../../shared/contracts/feixun-assets.js';
import { loadMomentMediaUrl } from '../core/moments-media.js';
import { bindWallpapers } from './chat-wallpapers-ui.js';
import { disposeChatBgStage, swapStageBackground } from './chat-bg-stage.js';
import { fetchBlob } from '../core/services/http-cache.js';
import { fxBuildEmojiMirrorUrls } from '../core/emoji-loader.js';
import {
  fxBlobUrlMap, fxGetCachedImage, getImageCacheGeneration,
  fxDeleteCachedImage, fxDataUrlToBlobUrl, fxPutCachedDataUrl,
} from '../core/image-cache.js';
import { DEFAULT_APPEARANCE_PREFS, resolveWallpaperItem, resolveBubbleItem } from '../data/feixun-skins.js';

const PREF_STORAGE_KEY = 'wuwa.feixun.appearance.v1';
const UPLOAD_MEDIA_KEY = 'wuwa.feixun.wallpaper.v1';
const GLOBAL_SKIN_FIELDS = ['bgUrl', 'bubbleId', 'bubbleBase', 'bubbleLeft', 'bubbleRight', 'boldText'];
const BUBBLE_CSS_VARS = [['--fx-bubble-base', 'bubbleBase'], ['--fx-bubble-left', 'bubbleLeft'], ['--fx-bubble-right', 'bubbleRight']];

/** @type {Map<string, Promise<string>>} */
const skinFetchInflight = new Map();
const verifiedSkinUrls = new Set();
const decodedUrlSet = new Set();
let assetCacheGen = -1;

/** @type {{ paint: (opts?: { preserveNote?: boolean, force?: boolean }) => Promise<void>, reset: () => Promise<void>, sync: (key: string, open: boolean) => void } | null} */
let activeAppearanceCtrl = null;

function syncAssetCacheGeneration() {
  const gen = getImageCacheGeneration();
  if (gen !== assetCacheGen) {
    assetCacheGen = gen;
    verifiedSkinUrls.clear();
    decodedUrlSet.clear();
  }
  return gen;
}

function revokePreviewUrl(url, hostWin) {
  if (!url) return;
  for (const api of new Set([typeof URL !== 'undefined' ? URL : null, hostWin?.URL])) {
    if (typeof api?.revokeObjectURL === 'function') { try { api.revokeObjectURL(url); } catch { /* ignore */ } }
  }
}

export function syncChatWallpaper(key, open = false) { activeAppearanceCtrl?.sync(key || '', open); }

/** 重绘并广播当前飞讯会话外观（用于图片缓存清理后重新解析并下发有效 URL） */
export async function refreshChatAppearance() {
  if (activeAppearanceCtrl) await activeAppearanceCtrl.paint({ force: true });
}

/** 将飞讯会话外观恢复为默认配置、写回本地存储并重绘广播 */
export async function resetChatAppearance() {
  if (activeAppearanceCtrl) { await activeAppearanceCtrl.reset(); return; }
  writeStorageJson(PREF_STORAGE_KEY, { ...DEFAULT_APPEARANCE_PREFS });
}

const toCssUrl = (url) => (url ? `url(${JSON.stringify(url)})` : 'none');

/** 缓存命中和网络图片均需确认可解码，失效 Blob URL 也会失败。 */
export async function validateSkinImageUrl(url) {
  if (!url) throw new Error('empty_image');
  const ImageCtor = getHostWin()?.Image || globalThis.Image;
  if (typeof ImageCtor !== 'function') return;
  await new Promise((resolve, reject) => {
    const image = new ImageCtor();
    const done = (err) => {
      clearTimeout(timer);
      image.removeEventListener('load', loaded);
      image.removeEventListener('error', failed);
      err ? reject(err) : resolve();
    };
    const loaded = () => done();
    const failed = () => done(new Error('image_decode'));
    const timer = setTimeout(() => done(new Error('image_timeout')), 4000);
    image.addEventListener('load', loaded, { once: true });
    image.addEventListener('error', failed, { once: true });
    image.referrerPolicy = 'no-referrer';
    image.src = url;
  });
}

/** 预解码即将切入的背景图片，避免切换首帧闪白或未解码卡顿 */
async function decodeImageUrl(url) {
  if (!url) return '';
  syncAssetCacheGeneration();
  if (decodedUrlSet.has(url)) return url;
  const ImageCtor = getHostWin()?.Image || globalThis.Image;
  if (typeof ImageCtor !== 'function') return url;
  const img = new ImageCtor();
  if (typeof img.decode === 'function') {
    img.referrerPolicy = 'no-referrer';
    img.src = url;
    let timer = null;
    try {
      await Promise.race([
        img.decode(),
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('decode_timeout')), 4000); }),
      ]);
    } finally { if (timer) clearTimeout(timer); }
  } else {
    await validateSkinImageUrl(url);
  }
  decodedUrlSet.add(url);
  return url;
}

async function verifyOrEvictCachedUrl(origUrl, url, isCurrent) {
  try {
    await validateSkinImageUrl(url);
    if (!isCurrent()) return '';
    fxBlobUrlMap.set(origUrl, url);
    verifiedSkinUrls.add(url);
    return url;
  } catch {
    if (isCurrent()) await fxDeleteCachedImage(origUrl);
    return '';
  }
}

/** 通过内存快路径 + 本地缓存 + 多 CDN 镜像自动重试解析皮肤图片 URL，返回稳定的本地 blob: URL */
export async function resolveSkinAssetUrl(origUrl) {
  if (!origUrl || !/^https?:\/\//i.test(origUrl)) return origUrl || '';
  const generation = syncAssetCacheGeneration();
  const memUrl = fxBlobUrlMap.get(origUrl);
  if (memUrl && verifiedSkinUrls.has(memUrl)) return memUrl;
  const inflightKey = `${generation}:${origUrl}`;
  const isCurrent = () => generation === getImageCacheGeneration();
  if (skinFetchInflight.has(inflightKey)) return skinFetchInflight.get(inflightKey);

  const task = (async () => {
    const cachedBlobUrl = fxBlobUrlMap.get(origUrl);
    if (cachedBlobUrl) {
      const ok = await verifyOrEvictCachedUrl(origUrl, cachedBlobUrl, isCurrent);
      if (ok || !isCurrent()) return ok;
    }
    try {
      const cached = await fxGetCachedImage(origUrl);
      if (!isCurrent()) return '';
      if (cached) {
        const ok = await verifyOrEvictCachedUrl(origUrl, fxDataUrlToBlobUrl(cached), isCurrent);
        if (ok || !isCurrent()) return ok;
      }
    } catch { /* ignore cache read error */ }

    if (!isCurrent()) return '';
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const checkCurrent = () => { if (!isCurrent()) { controller?.abort(); throw new Error('stale_image_request'); } };
    try {
      const blob = await fetchBlob(origUrl, {
        timeoutMs: 12000, totalTimeoutMs: 30000, preferAssetRouting: true,
        signal: controller?.signal, cache: 'default', minBytes: 80,
        validateBlob: async (val) => {
          checkCurrent();
          if (val.type && !/^image\//i.test(val.type) && val.type !== 'application/octet-stream') throw new Error('image_type');
          const url = fxDataUrlToBlobUrl(val);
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
          verifiedSkinUrls.add(blobUrl);
          return blobUrl;
        }
      }
    } catch { /* keep default appearance until retry */ }
    return '';
  })();

  skinFetchInflight.set(inflightKey, task);
  try { return await task; }
  finally { if (skinFetchInflight.get(inflightKey) === task) skinFetchInflight.delete(inflightKey); }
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

  const setNote = (text) => { if (noteEl) noteEl.textContent = text || ''; };
  const backgrounds = bindWallpapers(panel, disposables, initBg, {
    paint, save: saveAndPaint, setNote, validate: validateSkinImageUrl,
  });
  let fallbackBubble = initBubble;
  let fallbackBold = initBold;
  let revision = 0;
  let active = true;
  let chatBg = null;
  const last = { committed: false, common: '', individual: '', bubble: '', cacheGen: -1, previewBg: '' };
  let currentSkin = { bgUrl: '', bubbleId: initBubble, bubbleBase: '', bubbleLeft: '', bubbleRight: '', boldText: initBold };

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
    for (const [cssVar, field] of BUBBLE_CSS_VARS) {
      if (hasGameBubble && currentSkin[field]) target.style.setProperty(cssVar, toCssUrl(currentSkin[field]));
      else target.style.removeProperty(cssVar);
    }
    if (currentSkin.boldText) target.dataset.fxBold = 'true';
    else delete target.dataset.fxBold;
  }

  function applySceneContainers(effective, previewBg) {
    for (const [container, bg] of [[chatAreaEl, effective], [previewEl, previewBg]]) {
      if (!container) continue;
      container.classList.toggle('fx-has-wallpaper', Boolean(bg));
      if (bg) container.style.setProperty('--fx-scene', toCssUrl(bg));
      else container.style.removeProperty('--fx-scene');
    }
    swapStageBackground(/** @type {HTMLElement} */ (panel), effective);
  }

  function broadcastAppearanceChanged() {
    try { host.dispatchEvent(new host.CustomEvent(FX_EVENT_APPEARANCE_CHANGED)); }
    catch { /* ignore cross-realm error */ }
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
    const force = Boolean(opts.force);
    const cacheGen = syncAssetCacheGeneration();
    const cacheUnchanged = last.committed && !force && cacheGen === last.cacheGen;

    const common = backgrounds.common();
    const individual = backgrounds.individual();
    const bubble = resolveBubbleItem(bubbleSelect ? bubbleSelect.value : fallbackBubble);
    const nextBold = boldToggle ? Boolean(boldToggle.checked) : fallbackBold;
    const commonKey = JSON.stringify(common);
    const individualKey = JSON.stringify(individual);
    const bubbleKey = bubble.id;

    const reuseCommon = cacheUnchanged && commonKey === last.common && (common.value === 'default' || Boolean(currentSkin.bgUrl));
    const reuseInd = cacheUnchanged && individualKey === last.individual && (individual.value === 'inherit' || individual.value === 'default' || Boolean(chatBg));
    const reuseBubble = cacheUnchanged && bubbleKey === last.bubble
      && (!bubble.base || Boolean(currentSkin.bubbleBase))
      && (!bubble.left || Boolean(currentSkin.bubbleLeft))
      && (!bubble.right || Boolean(currentSkin.bubbleRight));

    const nextSkin = {
      bgUrl: reuseCommon ? currentSkin.bgUrl : '',
      bubbleId: bubble.id,
      bubbleBase: reuseBubble ? currentSkin.bubbleBase : '',
      bubbleLeft: reuseBubble ? currentSkin.bubbleLeft : '',
      bubbleRight: reuseBubble ? currentSkin.bubbleRight : '',
      boldText: nextBold,
    };
    let nextChatBg = reuseInd ? chatBg : (individual.value === 'inherit' ? null : '');
    let hadFailure = false;

    const resolveField = async (task, assign) => {
      let result = '';
      try { result = await task; } catch { /* 下方统一提示 */ }
      if (!result) hadFailure = true;
      assign(result || '');
    };

    const tasks = [];
    if (!reuseCommon && common.value !== 'default') tasks.push(resolveField(loadBackground(common), (u) => { nextSkin.bgUrl = u; }));
    if (!reuseInd && individual.value !== 'inherit' && individual.value !== 'default') tasks.push(resolveField(loadBackground(individual), (u) => { nextChatBg = u || null; }));
    if (!reuseBubble) {
      for (const [field, url] of [['bubbleBase', bubble.base], ['bubbleLeft', bubble.left], ['bubbleRight', bubble.right]]) {
        if (url) tasks.push(resolveField(resolveSkinAssetUrl(url), (u) => { nextSkin[field] = u; }));
      }
    }

    if (tasks.length) await Promise.all(tasks);
    if (!active || seq !== revision) return;

    const prevEffective = chatBg ?? currentSkin.bgUrl;
    const nextEffective = nextChatBg ?? nextSkin.bgUrl;
    const nextPreview = backgrounds.personal ? nextEffective : nextSkin.bgUrl;
    const globalChanged = GLOBAL_SKIN_FIELDS.some((k) => nextSkin[k] !== currentSkin[k]);

    if (retryBtn) retryBtn.hidden = !hadFailure;
    if (!opts.preserveNote) setNote(hadFailure ? '部分图片加载失败，请重新加载。' : '');

    if (last.committed && !force && !hadFailure && nextEffective === prevEffective && nextPreview === last.previewBg && !globalChanged) {
      Object.assign(last, { common: commonKey, individual: individualKey, bubble: bubbleKey, cacheGen });
      return;
    }

    if (nextEffective && nextEffective !== prevEffective) {
      try { await decodeImageUrl(nextEffective); } catch { /* 解码超时或异常时仍按原地址提交 */ }
      if (!active || seq !== revision) return;
    }

    const firstCommit = !last.committed;
    chatBg = nextChatBg;
    currentSkin = nextSkin;
    Object.assign(last, { committed: true, common: commonKey, individual: individualKey, bubble: bubbleKey, cacheGen, previewBg: nextPreview });

    if (firstCommit || globalChanged) applySkinToTarget(/** @type {HTMLElement} */ (panel));
    applySceneContainers(nextEffective, nextPreview);
    if (firstCommit || globalChanged) broadcastAppearanceChanged();
  }

  function saveAndPaint(note = '') {
    fallbackBubble = bubbleSelect ? bubbleSelect.value : fallbackBubble;
    fallbackBold = boldToggle ? Boolean(boldToggle.checked) : fallbackBold;
    const ok = writeStorageJson(PREF_STORAGE_KEY, { background: backgrounds.localDefault, bubble: fallbackBubble, boldText: fallbackBold });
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
  disposables.listen(host, FX_EVENT_APPEARANCE_REQUEST, (ev) => applySkinToTarget(/** @type {CustomEvent} */ (ev)?.detail?.target));
  if (retryBtn) disposables.listen(retryBtn, 'click', () => { void paint({ force: true }); });
  if (bubbleSelect) disposables.listen(bubbleSelect, 'change', () => void saveAndPaint());
  if (boldToggle) disposables.listen(boldToggle, 'change', () => void saveAndPaint());
  disposables.add(() => {
    active = false;
    revision++;
    disposeChatBgStage(/** @type {HTMLElement} */ (panel));
    if (activeAppearanceCtrl === ctrl) activeAppearanceCtrl = null;
  });

  void paint();
}
