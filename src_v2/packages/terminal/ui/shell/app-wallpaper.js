/**
 * @file app-wallpaper.js
 * @description 手机应用桌面与通用设置共用同一张壁纸。预览只改变背景层，松开滑块再保存。
 */
import { appWallpaper, readAppWallpaper, saveAppWallpaper, uploadWallpaper, wallpaperLink } from '../../core/chat-wallpapers.js';
import { validateSkinImageUrl } from '../chat-appearance.js';
import { paintRangeSlider } from '../kit/settings-form.js';
import { bindSmoothDetails, setConditionalVisible } from '../kit/conditional-fold.js';
import { DEFAULT_DIM_OPACITY } from './ios-layout.js';
import { getIosHomeDim, getIosDimOpacity, setIosHomeDim } from './ios-home.js';

export function paintWallpaperDim(el, enabled, opacity) {
  el?.style?.setProperty('--ios-dim-alpha', String(enabled ? opacity / 100 : 0));
}

export function paintAppWallpaper(layer, data = readAppWallpaper(), preview = false) {
  if (!layer) return;
  const { src, brightness, blur } = data;
  const radius = preview ? blur / 4 : blur;
  layer.style.filter = brightness === 100 && !blur ? '' : `brightness(${brightness}%) blur(${radius}px)`;
  layer.style.inset = blur ? -radius * 1.5 + 'px' : '';
  const old = layer.querySelector('img');
  if (old?.getAttribute('src') === src && (!old.complete || old.naturalWidth)) return;
  old?.remove();
  if (!src) return;
  const img = layer.ownerDocument.createElement('img');
  img.alt = '';
  img.referrerPolicy = 'no-referrer';
  img.hidden = true;
  img.src = src;
  layer.append(img);
  // 图片不可用时露出原来的星空，旧请求完成也只能改动已经移除的图片。
  img.decode().then(() => { img.hidden = false; }).catch(() => {
    const errNote = preview && img.isConnected ? (layer.closest('details')?.querySelector('small[role="status"]') || layer.closest('details')?.querySelector('small')) : null;
    if (errNote) errNote.textContent = '壁纸暂时打不开，已显示默认图。';
  });
}

export function bindAppWallpaper(root, store) {
  if (!root) return;
  const find = selector => root.querySelector(selector);
  const fields = find('fieldset');
  const wall = find('.fx-app-wall');
  const file = find('input[type=file]');
  const link = find('input[type=url]');
  const note = find('small[role="status"]') || find('small');
  const stateBadge = find('#fx-paper-state') || find('summary span');
  const light = find('#fx-paper-light');
  const blur = find('#fx-paper-blur');
  const dimEl = find('#fx-paper-dark-dim');
  const mask = find('#fx-paper-mask-opacity');
  const sample = find('.fx-paper-preview');
  let active = true;
  let saved;
  store.add(() => { active = false; });

  function previewDim() {
    setConditionalVisible(mask.parentElement, dimEl.checked, { hidden: true, display: 'block' });
    paintRangeSlider(mask);
    mask.previousElementSibling.querySelector('output').textContent = mask.value + '%';
    paintWallpaperDim(sample, dimEl.checked, +mask.value);
  }
  function syncDim() {
    dimEl.checked = getIosHomeDim();
    mask.value = String(getIosDimOpacity());
    previewDim();
  }
  function updateStateBadge(data) {
    if (stateBadge) stateBadge.textContent = data?.src ? '自定义壁纸' : '默认壁纸';
  }
  updateStateBadge(readAppWallpaper());
  syncDim();

  function preview() {
    paintRangeSlider(light);
    paintRangeSlider(blur);
    light.previousElementSibling.querySelector('output').textContent = light.value + '%';
    blur.previousElementSibling.querySelector('output').textContent = blur.value + ' px';
    paintAppWallpaper(wall, { ...saved, brightness: +light.value, blur: +blur.value }, true);
  }

  function sync(data, syncLink = true) {
    saved = data;
    updateStateBadge(data);
    light.value = data.brightness;
    blur.value = data.blur;
    if (syncLink) link.value = wallpaperLink(data.src);
    preview();
  }

  function syncOnOpen() {
    if (!fields.disabled) {
      note.textContent = '支持本地图片或图片直链，保存在当前酒馆';
      sync(readAppWallpaper());
      syncDim();
    }
  }

  bindSmoothDetails(root, fields, store, { onBeforeOpen: syncOnOpen });
  store.listen(root, 'toggle', () => {
    if (root.open) syncOnOpen();
  });

  async function change(patch, image, reset = false) {
    if (fields.disabled) return;
    fields.disabled = true;
    note.textContent = image ? '正在上传…' : '正在保存…';
    try {
      if (image) patch.src = await uploadWallpaper(image);
      if (patch.src) {
        try { await validateSkinImageUrl(patch.src); }
        catch { throw new Error('图片打不开，已保留原壁纸。'); }
      }
      if (!active) return;
      const result = await saveAppWallpaper(patch);
      if (!active) return;
      if (reset) { setIosHomeDim(true, DEFAULT_DIM_OPACITY); syncDim(); }
      sync(result, 'src' in patch);
      // 上传时用户可能已回到首页。
      const home = root.closest('#fx-main-panel:not(.fx-classic):is([data-home-mode="ios"],[data-phone-home="ios"],[data-desktop-home="ios"],[data-phone-home="apps"])');
      const zone = home?.dataset.homeMode === 'ios' || home?.dataset.phoneHome === 'ios' || home?.dataset.desktopHome === 'ios' ? '.fx-ios' : '.fx-app-home';
      const visible = home?.querySelector('#fx-view-home.active ' + zone + ' .fx-app-wall');
      if (visible) paintAppWallpaper(visible, result);
      note.textContent = '已保存到当前酒馆';
    } catch (error) {
      if (!active) return;
      sync(readAppWallpaper(), false);
      note.textContent = error.message || '保存失败，请重试。';
    } finally {
      fields.disabled = false;
    }
  }

  function applyLink() {
    const src = wallpaperLink(link.value);
    if (src) return change({ src });
    note.textContent = '请填写 http 或 https 图片直链。';
  }
  store.listen(find('#fx-paper-apply'), 'click', applyLink);
  store.listen(link, 'keydown', e => {
    if (e.key !== 'Enter' || e.isComposing) return;
    e.preventDefault();
    e.stopPropagation();
    applyLink();
  });
  store.listen(find('#fx-paper-upload'), 'click', () => file.click());
  store.listen(file, 'change', () => {
    const image = file.files?.[0];
    file.value = '';
    if (image) void change({}, image);
  });
  store.listen(find('#fx-paper-reset'), 'click', () => change(appWallpaper(), null, true));
  for (const [slider, key] of [[light, 'brightness'], [blur, 'blur']]) {
    store.listen(slider, 'input', preview);
    store.listen(slider, 'change', () => change({ [key]: +slider.value }));
  }
  function saveDim() {
    previewDim();
    setIosHomeDim(dimEl.checked, +mask.value);
  }
  store.listen(mask, 'input', previewDim);
  store.listen(mask, 'change', saveDim);
  store.listen(dimEl, 'change', saveDim);
}
