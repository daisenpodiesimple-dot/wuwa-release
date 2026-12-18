/**
 * @file chat-wallpapers-ui.js
 * @description 区分当前对话、设置预览和统一背景，切换角色时隔离未完成的图片请求。
 */
import { getDisplayName } from '../core/time-quote.js';
import { readWallpapers, uploadWallpaper, wallpaperFor, wallpaperLink, writeWallpaper } from '../core/chat-wallpapers.js';
import { resolveWallpaperItem } from '../data/feixun-skins.js';

export function bindWallpapers(panel, disposables, localDefault, { paint, save, setNote, validate }) {
  const field = suffix => panel.querySelector('#fx-wallpaper' + suffix);
  const select = field('');
  const scope = field('-scope');
  const hint = field('-hint');
  const file = field('-file');
  const upload = field('-upload-btn');
  const input = field('-link');
  const apply = field('-apply');
  let records = readWallpapers();
  let chat = '';
  let personal = false;
  let settingsOpen = false;
  let generation = 0;

  const common = () => wallpaperFor(records, '', localDefault);
  const individual = () => chat ? wallpaperFor(records, chat, localDefault) : { value: 'inherit' };
  const selection = () => personal ? individual() : common();

  function enableOption(control, value, enabled) {
    const item = control?.querySelector('option[value="' + value + '"]');
    if (item) item.disabled = item.hidden = !enabled;
    return item;
  }

  function syncControls() {
    const item = selection();
    const chatOption = enableOption(scope, 'chat', !!chat);
    const name = chat ? getDisplayName(chat) : '';
    if (chatOption) chatOption.textContent = chat ? '仅 ' + name : '仅当前对话';
    if (scope) scope.value = personal ? 'chat' : 'all';
    if (hint) hint.textContent = personal ? '只更改这段对话' :
      item.value === 'upload' ? '原图仅存本机，重新选择可同步' : '单独设置的对话不受影响';
    for (const label of panel.querySelectorAll('#fx-skin-preview [data-preview-name]')) {
      label.textContent = personal ? name : '守岸人';
    }
    if (input) input.value = item.link;
    enableOption(select, 'inherit', personal);
    enableOption(select, 'image', !!item.image);
    enableOption(select, 'link', !!item.link);
    enableOption(select, 'upload', !personal && localDefault === 'upload');
    if (select) select.value = item.value;
  }

  function setBusy(busy) {
    for (const el of [scope, select, upload, input, apply]) if (el) el.disabled = busy;
  }

  function sync(key, open) {
    const changed = chat !== key;
    const opening = open && !settingsOpen;
    settingsOpen = open;
    if (!changed && !opening) return;
    chat = key;
    personal = !!chat;
    records = readWallpapers();
    generation++;
    setBusy(false);
    syncControls();
    void paint();
  }

  async function change(value, img) {
    const seq = ++generation;
    const key = personal ? chat : '';
    const item = { ...selection(), value };
    setBusy(true);
    try {
      if (img) {
        setNote('正在上传图片…');
        item.image = await uploadWallpaper(img);
      } else if (value === 'link' && input) {
        item.link = wallpaperLink(input.value);
        if (!item.link) throw new Error('请填写以 https:// 或 http:// 开头的图片直链。');
        setNote('正在检查图片…');
      }
      if (value === 'link' || value === 'image') {
        try { await validate(item[value]); }
        catch { throw new Error('图片打不开，已保留原背景。'); }
      }
      if (seq !== generation) return;
      const synced = await writeWallpaper(key, item);
      if (seq !== generation) return;
      if (synced) {
        records = readWallpapers();
        if (selection().value !== value) throw new Error('酒馆未能保存背景，请重试。');
      } else if (!key && resolveWallpaperItem(value).id === value) localDefault = value;
      else throw new Error('酒馆暂时无法保存背景，请稍后重试。');
      syncControls();
      save(synced ? '' : '背景仅保存到本机。');
    } catch (err) {
      if (seq !== generation) return;
      if (select) select.value = selection().value;
      setNote(err?.message || '背景保存失败，请重试。');
    } finally {
      if (seq === generation) setBusy(false);
    }
  }

  if (scope) disposables.listen(scope, 'change', () => {
    personal = !!chat && scope.value === 'chat';
    syncControls();
    void paint();
  });
  if (select) disposables.listen(select, 'change', () => void change(select.value));
  if (apply) disposables.listen(apply, 'click', () => void change('link'));
  if (input) disposables.listen(input, 'keydown', ev => {
    if (ev.key === 'Enter' && !ev.isComposing) {
      ev.preventDefault();
      ev.stopPropagation();
      void change('link');
    }
  });
  if (upload && file) {
    disposables.listen(upload, 'click', () => file.click());
    disposables.listen(file, 'change', () => {
      const img = file.files?.[0];
      file.value = '';
      if (img) void change('image', img);
    });
  }

  disposables.add(() => { generation++; });
  syncControls();
  return {
    sync, common, individual,
    get personal() { return personal; },
    get localDefault() { return localDefault; },
    async reset() {
      generation++;
      setBusy(false);
      await writeWallpaper('', { value: 'default' }, true);
      records = {};
      localDefault = 'default';
      syncControls();
    },
  };
}
