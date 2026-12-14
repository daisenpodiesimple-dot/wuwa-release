/**
 * @file emoji-mgr-ui.js
 * @description 飞讯表情包面板「+」手动解锁管理页与强制解锁确认弹窗
 */

import { isComposingKey } from '../../../shared/utils/panel-keyboard.js';
import { DisposableStore, asElement, escHtml } from '../../../shared/utils/dom.js';
import { getHostDoc, getJQ } from '../core/host-env.js';
import { registerRuntimeResettable } from '../core/services/store-kit.js';
import { getCurrentPlotWeight } from '../core/time-quote.js';
import { fxOrigEmojiUrls, fxNormalizeEmojiName } from '../core/image-cache.js';
import {
  getFxEmojiMap,
  fxEmojiFullUrl,
  fxGetManualEmojiGroups,
  fxSaveManualEmojiGroups,
  fxGetActiveEmojiGroups,
  fxResolveEmojiRenderSrc,
  fxEmojiImgLoadHandler,
  fxEmojiImgErrorHandler,
} from '../core/emoji-system.js';
import { confirmDialog } from './kit/dialog.js';
import { showToast } from './kit/toast.js';

let fallbackMgrStore = null;

export function bindEmojiImgEvents(imgEl) {
  if (!imgEl || imgEl.dataset?.fxImgEvtBound === '1') return;
  if (imgEl.dataset) imgEl.dataset.fxImgEvtBound = '1';
  imgEl.addEventListener('load', () => fxEmojiImgLoadHandler(imgEl));
  imgEl.addEventListener('error', () => fxEmojiImgErrorHandler(imgEl));
}

export function buildEmojiSearchResults(allGroups, activeIds, rawQuery) {
  const q = fxNormalizeEmojiName(rawQuery).toLowerCase();
  if (!q) return [];
  const unlocked = [];
  const locked = [];
  allGroups.forEach((g) => {
    const gMatch =
      fxNormalizeEmojiName(g.name).toLowerCase().includes(q) ||
      (g.triggers || []).some((t) => fxNormalizeEmojiName(t).toLowerCase().includes(q));
    const isLocked = !activeIds.has(g.id);
    (g.items || []).forEach((it) => {
      const fk = `${g.name}-${it.name}`;
      const itMatch =
        gMatch ||
        fxNormalizeEmojiName(it.name).toLowerCase().includes(q) ||
        fxNormalizeEmojiName(fk).toLowerCase().includes(q);
      if (!itMatch) return;
      const entry = {
        fullKey: fk,
        shortName: gMatch && !fxNormalizeEmojiName(it.name).toLowerCase().includes(q) ? it.name : `${g.name}·${it.name}`,
        origUrl: fxOrigEmojiUrls[fk] || fxEmojiFullUrl(it.file),
        isLocked,
        groupId: g.id,
        groupName: g.name,
      };
      if (isLocked) locked.push(entry);
      else unlocked.push(entry);
    });
  });
  return unlocked.concat(locked);
}

export async function fxConfirmForceUnlockEmojiGroup(chatKey, groupId, groupName, rerenderFn) {
  if (!groupId) return;
  const displayGroup = groupName || groupId;
  const ok = await confirmDialog({
    id: 'fx-emoji-unlock-modal',
    title: '强制解锁表情组',
    message: `表情组【${displayGroup}】在当前聊天中尚未解锁。\n是否强制解锁此组表情？确认后，该组全部表情将在当前聊天中立即可用。`,
    confirmText: '强制解锁',
    cancelText: '取消',
  });
  if (!ok) return;
  const next = new Set(fxGetManualEmojiGroups());
  next.add(groupId);
  await fxSaveManualEmojiGroups([...next]);
  showToast(`已强制解锁【${displayGroup}】组表情包`, { type: 'success' });
  if (rerenderFn) rerenderFn(chatKey, true);
}

export function renderEmojiManagerBody(
  $panel, $body, chatKey, allGroups, manualSet, preserveMgrState, populateTabsBar, explicitMembers = null, disposables = null
) {
  const p$ = getJQ();
  const docObj = getHostDoc();
  if (!p$ || !docObj) return;

  let store = disposables;
  if (!store) {
    fallbackMgrStore?.dispose();
    store = new DisposableStore();
    fallbackMgrStore = store;
    registerRuntimeResettable('terminal:emoji-mgr', () => {
      fallbackMgrStore?.dispose();
      fallbackMgrStore = null;
    });
  }

  const fxEmojiMap = getFxEmojiMap();
  $panel.find('#fx-emoji-hdr-title').text('手动解锁表情包组');
  $panel.find('#fx-emoji-hdr-tag').text(`已手动 ${manualSet.size} 组`);
  const $mgr = p$('<div class="fx-emoji-mgr"></div>');
  const initKw = (preserveMgrState && preserveMgrState.kw) || '';
  const $search = p$('<input type="text" class="fx-emoji-mgr-search" placeholder="搜索角色或分组名...">').val(initKw);
  const $list = p$('<div class="fx-emoji-mgr-list"></div>');

  const syncTabsAfterChange = (count) => {
    $panel.find('#fx-emoji-hdr-tag').text(`已手动 ${count} 组`);
    const nextActive = fxGetActiveEmojiGroups(chatKey, explicitMembers);
    $panel.attr('data-tabs-sig', nextActive.map((x) => x.group.id).join('|') + '@' + ((fxEmojiMap && fxEmojiMap.version) || ''));
    populateTabsBar($panel.find('.fx-emoji-tabs'), nextActive);
  };

  const renderMgrRows = (kw = '') => {
    $list.empty();
    const q = String(kw || '').trim().toLowerCase();
    const curW = Number(getCurrentPlotWeight() || 0);
    const curManualSet = new Set(fxGetManualEmojiGroups());
    const curActiveList = fxGetActiveEmojiGroups(chatKey, explicitMembers);
    const frag = docObj.createDocumentFragment();
    const secManual = [];
    const secAuto = [];
    const secLocked = [];

    allGroups.forEach((g) => {
      if (q && !g.name.toLowerCase().includes(q) && !(g.triggers || []).some((t) => t.toLowerCase().includes(q))) return;
      const autoOn = curActiveList.some((x) => x.group.id === g.id && x.reason !== '手动解锁');
      if (autoOn) secAuto.push(g);
      else if (curManualSet.has(g.id)) secManual.push(g);
      else secLocked.push(g);
    });

    const appendSection = (title, rows, isManualSec, isAutoSec) => {
      if (rows.length === 0) return;
      const secEl = docObj.createElement('div');
      secEl.className = 'fx-emoji-mgr-sec';
      secEl.innerHTML = `<span>${escHtml(title)} (${rows.length})</span>` +
        (isManualSec ? '<button type="button" class="fx-emoji-mgr-clear">一键清空</button>' : '');
      frag.appendChild(secEl);

      rows.forEach((g) => {
        const isChecked = isAutoSec || curManualSet.has(g.id);
        const iconOrig = fxEmojiFullUrl(g.icon);
        const iconSrc = fxResolveEmojiRenderSrc(iconOrig);
        const statusText = isAutoSec ? '自动启用' : curManualSet.has(g.id) ? '已手动解锁' : g.minWeight > curW ? '剧情未解锁' : `${g.items.length}张`;
        const row = docObj.createElement('label');
        row.className = 'fx-emoji-mgr-row';
        row.dataset.emojiGid = g.id;
        row.dataset.emojiCount = String(g.items.length);
        row.dataset.emojiMinWeight = String(g.minWeight || 0);
        row.innerHTML = `<input type="checkbox" ${isChecked ? 'checked' : ''} ${isAutoSec ? 'disabled' : ''}><img src="${escHtml(iconSrc)}" data-orig-src="${escHtml(iconOrig)}" loading="lazy" decoding="async" alt=""><span>${escHtml(g.name)}</span><span class="fx-emoji-mgr-meta">${escHtml(statusText)}</span>`;
        frag.appendChild(row);
      });
    };

    appendSection('已手动解锁', secManual, true, false);
    appendSection('当前自动启用', secAuto, false, true);
    appendSection('其他角色 / 表情组', secLocked, false, false);
    if (secManual.length + secAuto.length + secLocked.length === 0) {
      const emptyEl = docObj.createElement('div');
      emptyEl.className = 'fx-emoji-empty';
      emptyEl.textContent = '没有匹配的表情包分组';
      frag.appendChild(emptyEl);
    }
    $list[0].appendChild(frag);
  };

  renderMgrRows(initKw);
  $mgr.append($search, $list);
  $body.append($mgr);

  const mgrEl = $mgr[0];
  let mgrSearchTimer = null;
  const clearMgrSearchTimer = () => { if (mgrSearchTimer) { clearTimeout(mgrSearchTimer); mgrSearchTimer = null; } };
  store.add(clearMgrSearchTimer);

  if (mgrEl) {
    store.listen(mgrEl, 'click', async (ev) => {
      const target = asElement(ev.target);
      if (!target) return;
      if (target.closest('.fx-emoji-mgr-clear')) {
        ev.stopPropagation();
        clearMgrSearchTimer();
        await fxSaveManualEmojiGroups([]);
        syncTabsAfterChange(0);
        renderMgrRows($search.val());
        return;
      }
      if (target.closest('.fx-emoji-mgr-row, .fx-emoji-mgr-search')) {
        ev.stopPropagation();
      }
    });
    store.listen(mgrEl, 'change', async (ev) => {
      const input = asElement(ev.target);
      if (!input || String(input.tagName || '').toUpperCase() !== 'INPUT') return;
      ev.stopPropagation();
      const row = input.closest('.fx-emoji-mgr-row');
      const gid = row?.dataset?.emojiGid;
      if (!gid) return;
      const next = new Set(fxGetManualEmojiGroups());
      if (input.checked) next.add(gid);
      else next.delete(gid);
      await fxSaveManualEmojiGroups([...next]);
      const curW = Number(getCurrentPlotWeight() || 0);
      const minW = Number(row.dataset.emojiMinWeight || 0);
      const cnt = Number(row.dataset.emojiCount || 0);
      const metaEl = row.querySelector('.fx-emoji-mgr-meta');
      if (metaEl) metaEl.textContent = input.checked ? '已手动解锁' : minW > curW ? '剧情未解锁' : `${cnt}张`;
      syncTabsAfterChange(next.size);
    });
    const searchInp = $search[0];
    if (searchInp) {
      store.listen(searchInp, 'input', () => {
        clearMgrSearchTimer();
        const val = String(searchInp.value || '');
        if (!val.trim()) { renderMgrRows(''); return; }
        mgrSearchTimer = setTimeout(() => {
          mgrSearchTimer = null;
          renderMgrRows(searchInp.value || '');
        }, 150);
      });
      store.listen(searchInp, 'keydown', (ev) => {
        if (isComposingKey(ev)) return;
        if (ev.key !== 'Enter') return;
        ev.preventDefault();
        clearMgrSearchTimer();
        renderMgrRows(searchInp.value || '');
      });
    }
  }

  if (preserveMgrState && typeof preserveMgrState.scrollTop === 'number' && $list[0]) {
    $list[0].scrollTop = preserveMgrState.scrollTop;
  }
}
