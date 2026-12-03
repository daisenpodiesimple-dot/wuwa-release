/**
 * @file emoji-mgr-ui.js
 * @description 飞讯表情包面板「+」手动解锁管理页与强制解锁确认弹窗
 */

import { escHtml } from '../../../shared/utils/dom.js';
import { getHostDoc, getJQ, notify } from '../core/host-env.js';
import { getCurrentPlotWeight } from '../core/time-quote.js';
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
import { openFxModal, closeFxModal } from './drag-tabs-helper.js';

export function bindEmojiImgEvents(imgEl) {
  imgEl.addEventListener('load', () => fxEmojiImgLoadHandler(imgEl));
  imgEl.addEventListener('error', () => fxEmojiImgErrorHandler(imgEl));
}

export function fxConfirmForceUnlockEmojiGroup(chatKey, groupId, groupName, rerenderFn) {
  const p$ = getJQ();
  if (!groupId || !p$) return;
  const modalId = 'fx-emoji-unlock-modal';
  p$('#' + modalId).remove();
  const safeName = escHtml(groupName || groupId);
  p$('#fx-main-panel').append(`
    <div class="fx-modal fx-set-scope" id="${modalId}" data-theme="${p$('#fx-main-panel').attr('data-theme') || 'light'}">
      <div class="fx-modal-content fx-set-shell" style="max-width:340px;">
        <button type="button" class="fx-prof-close fx-eu-cancel" title="关闭" aria-label="关闭"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12"/></svg></button>
        <div class="fx-set-head"><span class="rule"></span><div class="ttl"><h3>强制解锁表情组</h3></div><span class="rule"></span></div>
        <div class="fx-modal-body fx-set-body">
          <div class="fx-set-card" style="padding:12px 14px; font-size:13px; line-height:1.6;">
            表情组 <b>【${safeName}】</b> 在当前聊天中尚未解锁。<br>是否强制解锁此组表情？确认后，该组全部表情将在当前聊天中立即可用。
          </div>
        </div>
        <div class="fx-modal-footer fx-set-foot" style="justify-content:flex-end;">
          <button type="button" class="fx-set-done fx-eu-confirm">强制解锁</button>
        </div>
      </div>
    </div>
  `);
  const $m = p$('#' + modalId);
  openFxModal($m);
  $m.on('click', (ev) => { ev.stopPropagation(); if (ev.target === $m[0]) closeFxModal($m, { remove: true }); });
  $m.find('.fx-eu-cancel').on('click', (ev) => { ev.stopPropagation(); closeFxModal($m, { remove: true }); });
  $m.find('.fx-eu-confirm').on('click', async (ev) => {
    ev.stopPropagation();
    const next = new Set(fxGetManualEmojiGroups());
    next.add(groupId);
    await fxSaveManualEmojiGroups([...next]);
    closeFxModal($m, { remove: true });
    notify('success', `已强制解锁【${groupName || groupId}】组表情包`);
    if (rerenderFn) rerenderFn(chatKey, true);
  });
}

export function renderEmojiManagerBody($panel, $body, chatKey, allGroups, manualSet, preserveMgrState, populateTabsBar, explicitMembers = null) {
  const p$ = getJQ();
  const docObj = getHostDoc();
  if (!p$ || !docObj) return;
  const fxEmojiMap = getFxEmojiMap();

  $panel.find('#fx-emoji-hdr-title').text('手动解锁表情包组');
  $panel.find('#fx-emoji-hdr-tag').text(`已手动 ${manualSet.size} 组`);
  const $mgr = p$('<div class="fx-emoji-mgr"></div>');
  const initKw = (preserveMgrState && preserveMgrState.kw) || '';
  const $search = p$('<input type="text" class="fx-emoji-mgr-search" placeholder="搜索角色或分组名...">').val(initKw);
  const $list = p$('<div class="fx-emoji-mgr-list"></div>');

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
      const $sec = p$(`<div class="fx-emoji-mgr-sec"><span>${escHtml(title)} (${rows.length})</span></div>`);
      if (isManualSec) {
        const $clr = p$('<button type="button" class="fx-emoji-mgr-clear">一键清空</button>');
        $clr.on('click', async (ev) => {
          ev.stopPropagation();
          await fxSaveManualEmojiGroups([]);
          $panel.find('#fx-emoji-hdr-tag').text('已手动 0 组');
          const nextActive = fxGetActiveEmojiGroups(chatKey, explicitMembers);
          $panel.attr('data-tabs-sig', nextActive.map((x) => x.group.id).join('|') + '@' + ((fxEmojiMap && fxEmojiMap.version) || ''));
          populateTabsBar($panel.find('.fx-emoji-tabs'), nextActive);
          renderMgrRows($search.val());
        });
        $sec.append($clr);
      }
      frag.appendChild($sec[0]);
      rows.forEach((g) => {
        const isChecked = isAutoSec || curManualSet.has(g.id);
        const iconOrig = fxEmojiFullUrl(g.icon);
        const iconSrc = fxResolveEmojiRenderSrc(iconOrig);
        const statusText = isAutoSec ? '自动启用' : curManualSet.has(g.id) ? '已手动解锁' : g.minWeight > curW ? '剧情未解锁' : `${g.items.length}张`;
        const $row = p$(`<label class="fx-emoji-mgr-row"><input type="checkbox" ${isChecked ? 'checked' : ''} ${isAutoSec ? 'disabled' : ''}><img src="${escHtml(iconSrc)}" data-orig-src="${escHtml(iconOrig)}" loading="lazy" decoding="async"><span>${escHtml(g.name)}</span><span class="fx-emoji-mgr-meta">${escHtml(statusText)}</span></label>`);
        $row.find('img[data-orig-src]').each(function () { bindEmojiImgEvents(this); });
        $row.on('click', (ev) => ev.stopPropagation());
        $row.find('input').on('change', async function (ev) {
          ev.stopPropagation();
          const next = new Set(fxGetManualEmojiGroups());
          if (this.checked) next.add(g.id);
          else next.delete(g.id);
          await fxSaveManualEmojiGroups([...next]);
          $row.find('.fx-emoji-mgr-meta').text(this.checked ? '已手动解锁' : g.minWeight > curW ? '剧情未解锁' : `${g.items.length}张`);
          $panel.find('#fx-emoji-hdr-tag').text(`已手动 ${next.size} 组`);
          const nextActive = fxGetActiveEmojiGroups(chatKey, explicitMembers);
          $panel.attr('data-tabs-sig', nextActive.map((x) => x.group.id).join('|') + '@' + ((fxEmojiMap && fxEmojiMap.version) || ''));
          populateTabsBar($panel.find('.fx-emoji-tabs'), nextActive);
        });
        frag.appendChild($row[0]);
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

  $search.on('click', (ev) => ev.stopPropagation());
  $search.on('input', function () { renderMgrRows(this.value); });
  renderMgrRows(initKw);
  $mgr.append($search, $list);
  $body.append($mgr);
  if (preserveMgrState && typeof preserveMgrState.scrollTop === 'number' && $list[0]) {
    $list[0].scrollTop = preserveMgrState.scrollTop;
  }
}
