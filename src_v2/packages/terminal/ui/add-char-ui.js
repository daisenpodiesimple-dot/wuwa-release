/**
 * @file add-char-ui.js
 * @description 飞讯「添加自定义角色」子视图事件绑定与 152×152 头像居中裁剪
 */

import { FEIXUN_DB, getDefaultAvatarBase64 } from '../data/feixun-db.js';
import {
  getJQ,
  notify,
  apiGetVariables,
  apiInsertOrAssignVariables,
} from '../core/host-env.js';
import { switchSubView } from './shell-layout.js';
import { cropSquareImageDataUrl } from './kit/media.js';

export function bindAddCharEvents(renderContactList) {
  const p$ = getJQ();
  if (!p$) return;

  p$('#fx-show-add-char').on('click', () => {
    switchSubView('add-char');
    p$('#fx-addchar-name, #fx-addchar-sig, #fx-addchar-avatar-input').val('');
    p$('#fx-addchar-gender').val('女');
    p$('#fx-addchar-region').val('');
    p$('#fx-addchar-avatar-preview').attr('src', '').hide();
    p$('#fx-addchar-avatar-placeholder .fa-camera').show();
  });

  p$('#fx-addchar-avatar-placeholder, #fx-addchar-avatar-preview').on('click', () => {
    const fileInp = p$('#fx-addchar-avatar-input')[0];
    if (fileInp) fileInp.click();
  });

  p$('#fx-addchar-avatar-input').on('change', async function () {
    const file = this.files && this.files[0];
    this.value = '';
    if (!file) return;
    try {
      const dataUrl = await cropSquareImageDataUrl(file, 152);
      p$('#fx-addchar-avatar-preview').attr('src', dataUrl).show();
      p$('#fx-addchar-avatar-placeholder .fa-camera').hide();
    } catch { /* ignore */ }
  });

  p$('#fx-addchar-cancel').on('click', () => renderContactList());

  p$('#fx-addchar-confirm').on('click', async () => {
    const name = String(p$('#fx-addchar-name').val() || '').trim();
    if (!name) { notify('warning', '请输入角色名字'); return; }
    if (FEIXUN_DB.characters[name]) { notify('warning', '该角色名已存在：' + name); return; }
    const previewSrc = p$('#fx-addchar-avatar-preview').attr('src');
    const avatar = previewSrc || getDefaultAvatarBase64();
    const sig = String(p$('#fx-addchar-sig').val() || '').trim();
    const rawGender = String(p$('#fx-addchar-gender').val() || '未知');
    const gender = ['女', '男', '未知'].includes(rawGender) ? rawGender : '未知';
    const rawRegion = String(p$('#fx-addchar-region').val() || '').trim();
    const newChar = {
      name,
      gender,
      avatar,
      signature: sig,
      plotWeight: 1,
      ...(rawRegion ? { regions: [rawRegion] } : {}),
    };
    FEIXUN_DB.characters[name] = newChar;
    try {
      const customChars = apiGetVariables({ type: 'chat' })?.fx_custom_chars || {};
      customChars[name] = newChar;
      await apiInsertOrAssignVariables({ fx_custom_chars: customChars }, { type: 'chat' });
      const gCustomChars = apiGetVariables({ type: 'global' })?.fx_custom_chars || {};
      gCustomChars[name] = newChar;
      await apiInsertOrAssignVariables({ fx_custom_chars: gCustomChars }, { type: 'global' });
      const pinnedChars = (apiGetVariables({ type: 'chat' })?.fx_pinned_chars || []).slice();
      if (!pinnedChars.includes(name)) pinnedChars.unshift(name);
      await apiInsertOrAssignVariables({ fx_pinned_chars: pinnedChars }, { type: 'chat' });
    } catch (e) {
      console.warn('[终端] 持久化自定义角色失败', e);
    }
    notify('success', '已创建自定义角色：' + name);
    renderContactList();
  });
}
