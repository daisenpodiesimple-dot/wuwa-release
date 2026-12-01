/**
 * @file custom-portrait-panel.js
 * @description 设置页自定义立绘列表渲染、上传替换与全量恢复默认
 */

import { escHtml } from '../../../shared/utils/dom.js';
import { PORTRAIT_MAP, findAltPortrait } from '../data/portraits.js';
import { state, saveSettings, toast } from '../core/state-settings.js';
import {
  saveCustomPortrait,
  deleteCustomPortrait,
  clearPortraitCache,
  updateCacheStatus,
} from '../core/portrait-db.js';

export function renderCustomCharPanel(name) {
  if (!name) {
    $('#custom-char-panel').html('');
    return;
  }
  const hasCustom = state.customPortraitConfig[name];
  const safeName = escHtml(name);
  let html =
    '<div class="custom-portrait-row" style="margin-top:6px; padding:6px; background:var(--surface); border:1px solid var(--border-soft); border-radius:6px;">';
  html +=
    '<span style="font-size:12px; font-weight:bold; color:var(--text-main); flex:0 0 auto;">' +
    safeName +
    '</span>';
  if (hasCustom) {
    html += `<span class="custom-upload-btn" data-action="upload-custom-portrait" data-char="${safeName}">重新上传</span>`;
    html += `<span class="custom-reset-btn" data-action="reset-custom-portrait" data-char="${safeName}">恢复默认</span>`;
  } else {
    html += `<span class="custom-upload-btn" data-action="upload-custom-portrait" data-char="${safeName}">上传图片</span>`;
  }
  html += '</div>';
  $('#custom-char-panel').html(html);
}

export function renderCustomPortraitList() {
  const builtInKeys = Object.keys(PORTRAIT_MAP).filter((v, i, a) => a.indexOf(v) === i);
  const sel = $('#custom-char-select');
  const curVal = sel.val() || '';
  let opts = '<option value="">-- 选择角色 --</option>';
  builtInKeys.forEach((name) => {
    opts += `<option value="${escHtml(name)}">${escHtml(name)}${state.customPortraitConfig[name] ? ' ✦' : ''}</option>`;
  });
  sel.html(opts);
  sel.val(curVal);
  $('#portrait-fit-mode').val(state.portraitFitMode);
  renderCustomCharPanel(String(curVal));

  let addedHtml = '';
  Object.keys(state.customAddedPortraits).forEach((trigger) => {
    const safeTrig = escHtml(trigger);
    addedHtml += '<div class="custom-portrait-row">';
    addedHtml += `<input type="text" class="custom-trigger-input" value="${safeTrig}" disabled style="opacity:0.7">`;
    addedHtml += `<span class="custom-upload-btn" data-action="replace-custom-added" data-trigger="${safeTrig}">重新上传</span>`;
    addedHtml += `<span class="custom-delete-btn" data-action="delete-custom-added" data-trigger="${safeTrig}">删除</span>`;
    addedHtml += '</div>';
  });
  $('#custom-added-list').html(addedHtml);
}

export function onCustomCharSelect(e) {
  if (e) e.stopPropagation();
  renderCustomCharPanel(/** @type {HTMLSelectElement} */ (e.target).value);
}

export function filterCustomCharSelect(e) {
  if (e) e.stopPropagation();
  const q = (/** @type {HTMLInputElement} */ (e.target).value || '').trim();
  const builtInKeys = Object.keys(PORTRAIT_MAP).filter((v, i, a) => a.indexOf(v) === i);
  const sel = $('#custom-char-select');
  const curVal = sel.val() || '';
  let opts = '<option value="">-- 选择角色 --</option>';
  builtInKeys.forEach((name) => {
    if (!q || name.indexOf(q) >= 0) {
      opts += `<option value="${escHtml(name)}">${escHtml(name)}${state.customPortraitConfig[name] ? ' ✦' : ''}</option>`;
    }
  });
  sel.html(opts);
  sel.val(curVal);
}

function pickLocalImageFile(onPicked) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  input.addEventListener('change', async (ev) => {
    const file = /** @type {HTMLInputElement} */ (ev.target).files?.[0];
    if (!file) return;
    await onPicked(file);
  });
  input.click();
}

export function uploadCustomPortrait(e, name) {
  if (e) e.stopPropagation();
  if (!name) return;
  pickLocalImageFile(async (file) => {
    try {
      await saveCustomPortrait(name, file);
      state.customPortraitConfig[name] = true;
      if (!findAltPortrait(name)) state.portraitSwitchIndex[name] = 1;
      saveSettings();
      renderCustomPortraitList();
    } catch (err) {
      toast.error('上传失败：' + (err.message || err));
    }
  });
}

export async function resetCustomPortrait(e, name) {
  if (e) e.stopPropagation();
  if (!name) return;
  await deleteCustomPortrait(name);
  delete state.customPortraitConfig[name];
  if (state.portraitSwitchIndex[name] && !findAltPortrait(name)) state.portraitSwitchIndex[name] = 0;
  saveSettings();
  renderCustomPortraitList();
}

export function addCustomPortraitBtn(e) {
  if (e) e.stopPropagation();
  const trigger = String($('#new-custom-trigger').val() || '').trim();
  if (!trigger) { toast.warning('请输入触发词'); return; }
  if (state.customAddedPortraits[trigger]) { toast.warning('该触发词已存在'); return; }
  pickLocalImageFile(async (file) => {
    try {
      await saveCustomPortrait(trigger, file);
      state.customAddedPortraits[trigger] = true;
      saveSettings();
      $('#new-custom-trigger').val('');
      renderCustomPortraitList();
    } catch (err) {
      toast.error('上传失败：' + (err.message || err));
    }
  });
}

export function replaceCustomAdded(e, trigger) {
  if (e) e.stopPropagation();
  if (!trigger) return;
  pickLocalImageFile(async (file) => {
    try {
      await saveCustomPortrait(trigger, file);
      toast.success('立绘已替换');
    } catch (err) {
      toast.error('上传失败：' + (err.message || err));
    }
  });
}

export async function deleteCustomAdded(e, trigger) {
  if (e) e.stopPropagation();
  if (!trigger) return;
  await deleteCustomPortrait(trigger);
  delete state.customAddedPortraits[trigger];
  saveSettings();
  renderCustomPortraitList();
}

export async function resetAllSettingsBtn(e) {
  if (e) e.stopPropagation();
  if (!confirm('确认恢复默认设置？\n\n此操作将删除所有自定义立绘、自定义角色和图片缓存，不可撤销！')) return;
  await clearPortraitCache();
  state.customPortraitCache = {};
  state.customPortraitConfig = {};
  state.customAddedPortraits = {};
  saveSettings();
  renderCustomPortraitList();
  await updateCacheStatus();
  toast.success('已恢复默认设置');
}
