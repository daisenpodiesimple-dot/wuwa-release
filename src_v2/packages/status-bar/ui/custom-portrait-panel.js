/**
 * @file custom-portrait-panel.js
 * @description 设置页自定义立绘列表渲染、上传替换与全量恢复默认
 */

import { escHtml } from '../../../shared/utils/dom.js';
import { PORTRAIT_MAP, findAltPortrait } from '../data/portraits.js';
import { byId, getHostDocument } from '../core/dom-scope.js';
import { state, saveSettings, toast } from '../core/state-settings.js';
import { openConfirmModal } from './edit-modal.js';
import {
  saveCustomPortrait,
  deleteCustomPortrait,
  clearPortraitCache,
  updateCacheStatus,
} from '../core/portrait-db.js';
import { disposePortraitCache } from '../core/portrait-pool-edges.js';
import { invalidateTabSignature } from '../core/render-signatures.js';

export function renderCustomCharPanel(name) {
  const panel = byId('custom-char-panel');
  if (!panel) return;
  if (!name) {
    panel.innerHTML = '';
    return;
  }
  const hasCustom = state.customPortraitConfig[name];
  const safeName = escHtml(name);
  let html =
    '<div class="custom-portrait-row" style="margin-top:6px;padding:6px;background:var(--surface);border:1px solid var(--border-soft);border-radius:6px;">';
  html += `<span style="font-size:12px;font-weight:bold;color:var(--text-main);flex:0 0 auto;">${safeName}</span>`;
  if (hasCustom) {
    html += `<span class="custom-upload-btn" data-action="upload-custom-portrait" data-char="${safeName}">重新上传</span>`;
    html += `<span class="custom-reset-btn" data-action="reset-custom-portrait" data-char="${safeName}">恢复默认</span>`;
  } else {
    html += `<span class="custom-upload-btn" data-action="upload-custom-portrait" data-char="${safeName}">上传图片</span>`;
  }
  html += '</div>';
  panel.innerHTML = html;
}

export function renderCustomPortraitList() {
  const builtInKeys = Object.keys(PORTRAIT_MAP).filter((v, i, a) => a.indexOf(v) === i);
  const sel = /** @type {HTMLSelectElement | null} */ (byId('custom-char-select'));
  const curVal = sel?.value || '';
  if (sel) {
    let opts = '<option value="">-- 选择角色 --</option>';
    for (const name of builtInKeys) {
      opts += `<option value="${escHtml(name)}">${escHtml(name)}${state.customPortraitConfig[name] ? ' ✦' : ''}</option>`;
    }
    sel.innerHTML = opts;
    sel.value = curVal;
  }

  const fitMode = /** @type {HTMLSelectElement | null} */ (byId('portrait-fit-mode'));
  if (fitMode) fitMode.value = state.portraitFitMode;
  renderCustomCharPanel(String(curVal));

  let addedHtml = '';
  for (const trigger of Object.keys(state.customAddedPortraits)) {
    const safeTrig = escHtml(trigger);
    addedHtml += '<div class="custom-portrait-row">';
    addedHtml += `<input type="text" class="custom-trigger-input" value="${safeTrig}" disabled style="opacity:0.7">`;
    addedHtml += `<span class="custom-upload-btn" data-action="replace-custom-added" data-trigger="${safeTrig}">重新上传</span>`;
    addedHtml += `<span class="custom-delete-btn" data-action="delete-custom-added" data-trigger="${safeTrig}">删除</span>`;
    addedHtml += '</div>';
  }
  const addedList = byId('custom-added-list');
  if (addedList) addedList.innerHTML = addedHtml;
}

export function onCustomCharSelect(e) {
  if (e) e.stopPropagation();
  renderCustomCharPanel(/** @type {HTMLSelectElement} */ (e.target).value);
}

export function filterCustomCharSelect(e) {
  if (e) e.stopPropagation();
  const query = (/** @type {HTMLInputElement} */ (e.target).value || '').trim();
  const builtInKeys = Object.keys(PORTRAIT_MAP).filter((v, i, a) => a.indexOf(v) === i);
  const sel = /** @type {HTMLSelectElement | null} */ (byId('custom-char-select'));
  if (!sel) return;
  const curVal = sel.value || '';
  let opts = '<option value="">-- 选择角色 --</option>';
  for (const name of builtInKeys) {
    if (!query || name.indexOf(query) >= 0) {
      opts += `<option value="${escHtml(name)}">${escHtml(name)}${state.customPortraitConfig[name] ? ' ✦' : ''}</option>`;
    }
  }
  sel.innerHTML = opts;
  sel.value = curVal;
}

function pickLocalImageFile(onPicked) {
  const doc = getHostDocument() || document;
  const input = doc.createElement('input');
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
      toast.success(`已更新「${name}」立绘`);
    } catch (err) {
      toast.error('上传失败：' + (err.message || err));
    }
  });
}

export async function resetCustomPortrait(e, name) {
  if (e) e.stopPropagation();
  if (!name) return;
  const ok = await openConfirmModal({
    title: '恢复默认立绘',
    message: `确定清除「${name}」的自定义立绘并恢复默认吗？`,
    confirmText: '恢复默认',
    danger: true,
  });
  if (!ok) return;
  await deleteCustomPortrait(name);
  delete state.customPortraitConfig[name];
  if (state.portraitSwitchIndex[name] && !findAltPortrait(name)) state.portraitSwitchIndex[name] = 0;
  saveSettings();
  renderCustomPortraitList();
  toast.success(`已恢复「${name}」默认立绘`);
}

export function addCustomPortraitBtn(e) {
  if (e) e.stopPropagation();
  const triggerInput = /** @type {HTMLInputElement | null} */ (byId('new-custom-trigger'));
  const trigger = String(triggerInput?.value || '').trim();
  if (!trigger) {
    toast.warning('请输入触发词');
    return;
  }
  if (state.customAddedPortraits[trigger]) {
    toast.warning('该触发词已存在');
    return;
  }
  pickLocalImageFile(async (file) => {
    try {
      await saveCustomPortrait(trigger, file);
      state.customAddedPortraits[trigger] = true;
      saveSettings();
      if (triggerInput) triggerInput.value = '';
      renderCustomPortraitList();
      toast.success('自定义立绘已添加');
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
  const ok = await openConfirmModal({
    title: '删除自定义立绘',
    message: `确定删除触发词「${trigger}」的自定义立绘吗？`,
    confirmText: '删除',
    danger: true,
  });
  if (!ok) return;
  await deleteCustomPortrait(trigger);
  delete state.customAddedPortraits[trigger];
  saveSettings();
  renderCustomPortraitList();
  toast.success('已删除自定义立绘');
}

export async function resetAllSettingsBtn(e) {
  if (e) e.stopPropagation();
  const ok = await openConfirmModal({
    title: '清除缓存并恢复默认设置',
    message: '确定清除图片缓存并恢复默认设置吗？\n\n此操作将删除所有自定义立绘、自定义角色和图片缓存，不可撤销。',
    confirmText: '确认清除',
    danger: true,
  });
  if (!ok) return;
  await clearPortraitCache();
  disposePortraitCache();
  state.customPortraitCache = {};
  state.customPortraitConfig = {};
  state.portraitStageChoice = {};
  state.customAddedPortraits = {};
  state.tabRendered['page-chars'] = false;
  invalidateTabSignature('page-chars');
  saveSettings();
  renderCustomPortraitList();
  await updateCacheStatus();
  toast.success('已清除缓存并恢复默认设置');
}
