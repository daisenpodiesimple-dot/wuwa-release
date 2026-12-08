/**
 * @file add-char-ui.js
 * @description 飞讯「添加自定义角色」子视图事件绑定与 152×152 头像居中裁剪
 */

import { DisposableStore } from '../../../shared/utils/dom.js';
import { FEIXUN_DB, getDefaultAvatarBase64 } from '../data/feixun-db.js';
import {
  getJQ,
  apiGetVariables,
  apiInsertOrAssignVariables,
} from '../core/host-env.js';
import { registerRuntimeResettable } from '../core/services/store-kit.js';
import { switchSubView } from './shell-layout.js';
import { cropSquareImageDataUrl } from './kit/media.js';
import { showToast } from './kit/toast.js';

let addCharStore = null;

export function bindAddCharEvents(renderContactList, disposables = null) {
  const p$ = getJQ();
  if (!p$) return;

  addCharStore?.dispose();
  const store = new DisposableStore();
  addCharStore = store;
  registerRuntimeResettable('terminal:add-char', () => addCharStore?.dispose(), { scope: 'teardown' });
  if (disposables?.add) disposables.add(() => store.dispose());

  const listenSel = (sel, evt, fn) => {
    const $els = p$(sel);
    for (let i = 0; i < $els.length; i++) store.listen($els[i], evt, fn);
  };

  listenSel('#fx-show-add-char', 'click', () => {
    switchSubView('add-char');
    p$('#fx-addchar-name, #fx-addchar-sig, #fx-addchar-avatar-input').val('');
    p$('#fx-addchar-gender').val('女');
    p$('#fx-addchar-region').val('');
    p$('#fx-addchar-avatar-preview').attr('src', '').hide();
    p$('#fx-addchar-avatar-placeholder .fa-camera').show();
  });

  listenSel('#fx-addchar-avatar-placeholder, #fx-addchar-avatar-preview', 'click', () => {
    const fileInp = p$('#fx-addchar-avatar-input')[0];
    if (fileInp) fileInp.click();
  });

  listenSel('#fx-addchar-avatar-input', 'change', async (e) => {
    const inp = e.currentTarget;
    const file = inp?.files?.[0];
    if (inp) inp.value = '';
    if (!file) return;
    try {
      const dataUrl = await cropSquareImageDataUrl(file, 152);
      p$('#fx-addchar-avatar-preview').attr('src', dataUrl).show();
      p$('#fx-addchar-avatar-placeholder .fa-camera').hide();
    } catch { /* ignore */ }
  });

  listenSel('#fx-addchar-cancel', 'click', () => renderContactList());

  listenSel('#fx-addchar-confirm', 'click', async () => {
    const name = String(p$('#fx-addchar-name').val() || '').trim();
    if (!name) { showToast('请输入角色名字', { type: 'warning' }); return; }
    if (FEIXUN_DB.characters[name]) { showToast('该角色名已存在：' + name, { type: 'warning' }); return; }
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
    showToast('已创建自定义角色：' + name, { type: 'success' });
    renderContactList();
  });
}
