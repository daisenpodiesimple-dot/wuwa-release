/**
 * @file mainline-sms-cards.js
 * @description 酒馆正文 <fx_msg> 内联飞讯对话卡编排与监听（同对象邻接合并、真实头像水合与一键跳转回信）
 */

import { asElement, isImgElement } from '../../../shared/utils/dom.js';
import { getDefaultAvatarBase64 } from '../data/feixun-db.js';
import { getHostWin, getHostDoc, getPlayerName, apiGetChatMessages } from './host-env.js';
import { uiHooks } from './state.js';
import { fnv1aHex } from './services/text-id-kit.js';
import { cgState } from './cg-store.js';
import { getFxGlobalConfig, getFxUserProfile } from './storage-config.js';
import { fxEmojiImgLoadHandler, fxEmojiImgErrorHandler, fxEmojiManualRetry } from './emoji-system.js';
import { getCurrentGameTime, fxParseGameTime, getDisplayName, fxResolveAvatar } from './time-quote.js';
import {
  extractFloorStatData, isPlayerIdentity,
  resolveFeixunCharKey, resolveMainlineContactKey, resolveFeixunGroupKey, normalizeSolarisMsgTime,
} from './mainline-parser.js';
import {
  upgradeRawEconomyNodes, upgradeRawFxMsgNodes, renderCardGroup, invalidateRenderedSlot,
} from './mainline-sms-render.js';

function readSlotRawFields(slotEl) {
  if (slotEl.dataset.fxRawText === undefined) {
    const getF = (n) => String(slotEl.querySelector(`[data-fx-field="${n}"]`)?.textContent || '').trim();
    slotEl.dataset.fxRawFrom = getF('from');
    slotEl.dataset.fxRawTo = getF('to');
    slotEl.dataset.fxRawTime = getF('time');
    slotEl.dataset.fxRawText = getF('text');
  }
  return {
    from: slotEl.dataset.fxRawFrom || '', to: slotEl.dataset.fxRawTo || '',
    time: slotEl.dataset.fxRawTime || '', text: slotEl.dataset.fxRawText || '',
  };
}

function isDirectlyAdjacent(nodeA, nodeB) {
  const doc = nodeA?.ownerDocument;
  if (!doc || typeof doc.createRange !== 'function') return false;
  try {
    const range = doc.createRange();
    range.setStartAfter(nodeA);
    range.setEndBefore(nodeB);
    if (range.collapsed) return true;
    const frag = range.cloneContents();
    return String(frag.textContent || '').trim() === '' && !frag.querySelector('*:not(br):not(p)');
  } catch { return false; }
}

function resolveSlotModel(slotEl, statData, playerName, baseTimeStr) {
  const raw = readSlotRawFields(slotEl);
  if (!raw.from || !raw.to || !raw.text) return null;

  const fromIsPlayer = isPlayerIdentity(raw.from, statData, playerName);
  const toIsPlayer = isPlayerIdentity(raw.to, statData, playerName);
  const knownToChar = toIsPlayer ? null : resolveFeixunCharKey(raw.to, statData);
  const toGroup = !toIsPlayer && !knownToChar ? resolveFeixunGroupKey(raw.to) : null;
  const fromChar = fromIsPlayer ? null : (toIsPlayer || toGroup ? resolveMainlineContactKey : resolveFeixunCharKey)(raw.from, statData);
  const toChar = knownToChar || (toIsPlayer || toGroup ? null : (fromIsPlayer ? resolveMainlineContactKey : resolveFeixunCharKey)(raw.to, statData));
  const fullTime = normalizeSolarisMsgTime(raw.time, '', baseTimeStr);

  if (toIsPlayer && (fromChar || raw.from)) {
    const targetKey = fromChar || '';
    const label = fromChar ? getDisplayName(fromChar) : raw.from;
    return {
      node: slotEl, kind: 'private', counterpartKey: targetKey || `raw:${raw.from}`, openThreadKey: targetKey,
      title: label, senderLabel: label, outgoing: false,
      avatarUrl: fromChar ? fxResolveAvatar(fromChar) || getDefaultAvatarBase64() : '',
      monogram: label.slice(0, 1) || '讯', fullTime, text: raw.text,
    };
  }
  if (fromIsPlayer && (toChar || toGroup || raw.to)) {
    if (toGroup) {
      return {
        node: slotEl, kind: 'group', counterpartKey: toGroup.groupId, openThreadKey: toGroup.groupId,
        title: toGroup.group.name || '群聊', senderLabel: playerName, outgoing: true,
        avatarUrl: fxResolveAvatar(toGroup.groupId) || getDefaultAvatarBase64(),
        monogram: '群', fullTime, text: raw.text,
      };
    }
    const targetKey = toChar || '';
    const label = toChar ? getDisplayName(toChar) : raw.to;
    return {
      node: slotEl, kind: 'private', counterpartKey: targetKey || `raw:${raw.to}`, openThreadKey: targetKey,
      title: label, senderLabel: playerName, outgoing: true,
      avatarUrl: toChar ? fxResolveAvatar(toChar) || getDefaultAvatarBase64() : '',
      monogram: label.slice(0, 1) || '讯', fullTime, text: raw.text,
    };
  }
  if (toGroup) {
    const sLabel = fromChar ? getDisplayName(fromChar) : raw.from;
    return {
      node: slotEl, kind: 'group', counterpartKey: toGroup.groupId, openThreadKey: toGroup.groupId,
      title: toGroup.group.name || '群聊', senderLabel: sLabel, outgoing: false,
      avatarUrl: fxResolveAvatar(toGroup.groupId) || getDefaultAvatarBase64(),
      monogram: '群', fullTime, text: raw.text,
    };
  }
  return {
    node: slotEl, kind: 'third_party', counterpartKey: `3p:${[raw.from, raw.to].sort().join('|')}`, openThreadKey: '',
    title: `${raw.from} ⇄ ${raw.to}`, senderLabel: raw.from, outgoing: false,
    avatarUrl: fromChar ? fxResolveAvatar(fromChar) || '' : '',
    monogram: raw.from.slice(0, 1) || '讯', fullTime, text: raw.text,
  };
}

const floorSigCache = new WeakMap();
const dirtyMesSet = new Set();
let activeChatObserver = null;
let isApplyingSmsDom = false;

function computeFloorSig(textEl, mesId, theme, useRichCard, userAvatar) {
  const rawText = textEl.textContent || '';
  return `${mesId}|${theme}|${useRichCard ? 1 : 0}|${userAvatar}|${textEl.childElementCount}|${rawText.length}|${fnv1aHex(rawText)}`;
}

function renderSmsFloors(floors, force = false) {
  if (!floors || floors.length === 0) return;
  try {
    const doc = getHostDoc();
    if (!doc || !doc.body) return;
    const useRichCard = getFxGlobalConfig().mainline_linkage?.inline_card !== false;
    const theme = cgState.theme === 'dark' ? 'dark' : 'light';
    const playerName = getPlayerName();
    const nowTimeStr = getCurrentGameTime();
    const nowParsed = fxParseGameTime(nowTimeStr);
    const userAvatar = getFxUserProfile().avatar || '';

    isApplyingSmsDom = true;
    try {
      for (const mesEl of floors) {
        if (!mesEl || mesEl.isConnected === false) continue;
        const textEl = mesEl.querySelector('.mes_text');
        if (!textEl) continue;

        const mesId = parseInt(mesEl.getAttribute('mesid') || '-1', 10);
        const preSig = computeFloorSig(textEl, mesId, theme, useRichCard, userAvatar);
        const cachedSig = floorSigCache.get(mesEl) || mesEl.dataset?.fxSmsFloorSig || '';
        if (!force && cachedSig === preSig) continue;

        upgradeRawFxMsgNodes(textEl, doc);
        upgradeRawEconomyNodes(textEl, doc, theme);
        textEl.querySelectorAll('[data-fx-econ]').forEach((el) => el.setAttribute('data-fx-theme', theme));
        const slots = Array.from(textEl.querySelectorAll('[data-fx-sms="slot"]'));

        if (slots.length > 0) {
          let statData = null;
          if (mesId >= 0) {
            try {
              statData = extractFloorStatData(apiGetChatMessages(mesId, { role: 'all', hide_state: 'all', include_swipes: false })?.[0]);
            } catch { /* ignore */ }
          }
          const floorBaseTime = statData?.['世界']?.['当前时间'] || statData?.['当前时间'] || nowTimeStr;
          const items = slots.map((s) => {
            if (force) invalidateRenderedSlot(s);
            return resolveSlotModel(s, statData, playerName, floorBaseTime);
          }).filter(Boolean);

          if (items.length > 0) {
            const groups = [];
            for (const item of items) {
              const lastGrp = groups[groups.length - 1];
              const prev = lastGrp ? lastGrp[lastGrp.length - 1] : null;
              if (useRichCard && prev && prev.counterpartKey === item.counterpartKey && isDirectlyAdjacent(prev.node, item.node)) {
                lastGrp.push(item);
              } else {
                groups.push([item]);
              }
            }
            groups.forEach((grp) => renderCardGroup(grp, theme, useRichCard, nowParsed, userAvatar));
          }
        }

        const postSig = computeFloorSig(textEl, mesId, theme, useRichCard, userAvatar);
        floorSigCache.set(mesEl, postSig);
        if (mesEl.dataset) mesEl.dataset.fxSmsFloorSig = postSig;
      }
    } finally {
      activeChatObserver?.takeRecords?.();
      isApplyingSmsDom = false;
    }
  } catch (err) {
    console.warn('[终端] 正文飞讯卡片水合失败', err);
  }
}

export function renderAllMainlineSmsCards(force = false) {
  try {
    const doc = getHostDoc();
    if (!doc || !doc.body) return;
    const chatEl = doc.getElementById('chat');
    if (!chatEl) return;
    dirtyMesSet.clear();
    renderSmsFloors(Array.from(chatEl.querySelectorAll('.mes[mesid]')), force);
  } catch (err) {
    console.warn('[终端] 正文飞讯卡片水合失败', err);
  }
}

function collectDirtySmsFloors(records) {
  for (const rec of records || []) {
    const targetEl = asElement(rec.target);
    if (targetEl?.closest('.fx-inline-sms, .fx-inline-econ')) continue;
    for (const node of rec.addedNodes || []) {
      const el = asElement(node);
      if (!el) {
        const mes = targetEl?.closest('.mes[mesid]');
        if (mes) dirtyMesSet.add(mes);
        continue;
      }
      if (el.matches('.fx-inline-sms, .fx-inline-econ') || el.closest('.fx-inline-sms, .fx-inline-econ')) continue;
      if (el.matches('.mes[mesid]')) { dirtyMesSet.add(el); continue; }
      const closestMes = el.closest('.mes[mesid]');
      if (closestMes) { dirtyMesSet.add(closestMes); continue; }
      el.querySelectorAll?.('.mes[mesid]').forEach((m) => dirtyMesSet.add(m));
    }
    if (rec.removedNodes && rec.removedNodes.length > 0) {
      const mes = targetEl?.closest('.mes[mesid]');
      if (mes) dirtyMesSet.add(mes);
    }
  }
}

export function initMainlineSmsCardObserver(disposables) {
  const doc = getHostDoc();
  const hw = getHostWin();
  if (!doc || !doc.body) return;

  disposables.listen(doc, 'click', (e) => {
    const target = asElement(e.target);
    if (!target) return;
    const openBtn = target.closest('[data-fx-open-thread]');
    if (openBtn) {
      e.preventDefault();
      e.stopPropagation();
      const threadKey = openBtn.getAttribute('data-fx-open-thread');
      if (threadKey) uiHooks.openTerminalToChat(threadKey);
      return;
    }
    const bountyBtn = target.closest('[data-fx-open-bounty]');
    if (bountyBtn) {
      e.preventDefault();
      e.stopPropagation();
      uiHooks.openBountySubView?.();
      return;
    }
    const emojiImg = target.closest('.fx-inline-sms-card img.feixun-emoji');
    if (isImgElement(emojiImg) && fxEmojiManualRetry(emojiImg)) e.stopPropagation();
  });

  disposables.listen(doc, 'load', (e) => {
    if (isImgElement(e.target) && e.target.closest('.fx-inline-sms-card, .fx-inline-econ') && e.target.dataset.origSrc) fxEmojiImgLoadHandler(e.target);
  }, true);
  disposables.listen(doc, 'error', (e) => {
    if (isImgElement(e.target) && e.target.closest('.fx-inline-sms-card, .fx-inline-econ') && e.target.dataset.origSrc) fxEmojiImgErrorHandler(e.target);
  }, true);

  let debounceTimer = null;
  let waitObs = null;
  const flushDirty = () => {
    debounceTimer = null;
    if (dirtyMesSet.size === 0) return;
    const floors = Array.from(dirtyMesSet);
    dirtyMesSet.clear();
    renderSmsFloors(floors, false);
  };
  const scheduleDirtyFlush = () => {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(flushDirty, 180);
  };

  const MO = hw?.MutationObserver || globalThis.MutationObserver;
  const attachChatObserver = (chatEl) => {
    if (!MO || !chatEl || activeChatObserver) return;
    const obs = new MO((records) => {
      if (isApplyingSmsDom) return;
      collectDirtySmsFloors(records);
      if (dirtyMesSet.size > 0) scheduleDirtyFlush();
    });
    obs.observe(chatEl, { childList: true, subtree: true });
    activeChatObserver = obs;
    disposables.add(() => {
      if (activeChatObserver === obs) activeChatObserver = null;
      obs.disconnect();
    });
  };

  const initialChat = doc.getElementById('chat');
  if (initialChat) {
    attachChatObserver(initialChat);
  } else if (MO) {
    waitObs = new MO(() => {
      const chatEl = doc.getElementById('chat');
      if (!chatEl) return;
      waitObs.disconnect(); waitObs = null;
      attachChatObserver(chatEl);
      renderAllMainlineSmsCards(false);
    });
    waitObs.observe(doc.body, { childList: true, subtree: true });
    disposables.add(() => { waitObs?.disconnect(); waitObs = null; });
  }

  const initTimer = setTimeout(() => renderAllMainlineSmsCards(false), 500);
  disposables.add(() => {
    clearTimeout(initTimer);
    if (debounceTimer) clearTimeout(debounceTimer);
    dirtyMesSet.clear();
  });
}
