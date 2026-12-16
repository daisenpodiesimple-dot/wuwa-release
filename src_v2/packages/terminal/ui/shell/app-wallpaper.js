/**
 * @file app-wallpaper.js
 * @description 手机应用桌面与通用设置共用同一张壁纸。预览只改变背景层，松开滑块再保存。
 */
import { appWallpaper, readAppWallpaper, saveAppWallpaper, uploadWallpaper, wallpaperLink } from '../../core/chat-wallpapers.js';
import { validateSkinImageUrl } from '../chat-appearance.js';
import { paintRangeSlider } from '../kit/settings-form.js';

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
    if (preview && img.isConnected) layer.closest('details').querySelector('small').textContent = '壁纸暂时打不开，已显示默认图。';
  });
}

export function bindAppWallpaper(root, store) {
  if (!root) return;
  const find = selector => root.querySelector(selector);
  const fields = find('fieldset');
  const wall = find('.fx-app-wall');
  const file = find('input[type=file]');
  const link = find('input[type=url]');
  const note = find('small');
  const light = find('#fx-paper-light');
  const blur = find('#fx-paper-blur');
  let active = true;
  let saved;
  store.add(() => { active = false; });

  function preview() {
    paintRangeSlider(light);
    paintRangeSlider(blur);
    light.previousElementSibling.querySelector('output').textContent = light.value + '%';
    blur.previousElementSibling.querySelector('output').textContent = blur.value + ' px';
    paintAppWallpaper(wall, { ...saved, brightness: +light.value, blur: +blur.value }, true);
  }

  function sync(data, syncLink = true) {
    saved = data;
    light.value = data.brightness;
    blur.value = data.blur;
    if (syncLink) link.value = wallpaperLink(data.src);
    preview();
  }

  store.listen(root, 'toggle', () => {
    if (root.open && !fields.disabled) {
      note.textContent = '上传至当前酒馆，同账号同步';
      sync(readAppWallpaper());
    }
  });

  async function change(patch, image) {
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
      sync(result, 'src' in patch);
      // 上传时用户可能已回到首页。
      const home = root.closest('#fx-main-panel:not(.fx-desktop):is([data-phone-home="apps"],[data-phone-home="ios"])');
      const zone = home?.dataset.phoneHome === 'ios' ? '.fx-ios' : '.fx-app-home';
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
  store.listen(find('#fx-paper-reset'), 'click', () => change(appWallpaper()));
  for (const [slider, key] of [[light, 'brightness'], [blur, 'blur']]) {
    store.listen(slider, 'input', preview);
    store.listen(slider, 'change', () => change({ [key]: +slider.value }));
  }
}
