/**
 * @file mainline-sms-cards.js
 * @description 酒馆正文 <fx_msg> 内联飞讯对话卡渲染器（同对象邻接合并、真实头像/表情水合、深浅色同步与一键跳转回信）
 */

import { escHtml, asElement, isImgElement } from '../../../shared/utils/dom.js';
import { formatShellCredits } from '../../../shared/contracts/economy-constants.js';
import { SHELL_CREDIT_ICON_URL, renderShellCreditIconImg } from '../../../shared/contracts/economy-icons.js';
import { FEIXUN_DB, getDefaultAvatarBase64 } from '../data/feixun-db.js';
import { getHostWin, getHostDoc, getPlayerName, apiGetChatMessages } from './host-env.js';
import { uiHooks } from './state.js';
import { cgState } from './cg-store.js';
import { getFxGlobalConfig, getFxUserProfile } from './storage-config.js';
import { fxOrigEmojiUrls, fxMatchEmojiKey } from './image-cache.js';
import {
  fxResolveEmojiRenderSrc, fxEmojiImgLoadHandler, fxEmojiImgErrorHandler, fxEmojiManualRetry,
} from './emoji-system.js';
import {
  getCurrentGameTime, fxParseGameTime, fxFormatShortGameTime, getDisplayName, fxResolveAvatar,
} from './time-quote.js';
import {
  parseXmlAttrs, decodeXmlEntities, extractFloorStatData, isPlayerIdentity,
  resolveFeixunCharKey, resolveFeixunGroupKey, normalizeSolarisMsgTime,
} from './mainline-parser.js';

const renderedSlotCache = new WeakMap();

function createTransferPill(doc, from, amount, note, theme) {
  const fromChar = resolveFeixunCharKey(from, null);
  const label = fromChar ? getDisplayName(fromChar) : (from || '联系人');
  const amtText = formatShellCredits(Math.round(Number(amount) || 0));
  const wrap = doc.createElement('div');
  wrap.className = 'fx-inline-econ is-transfer';
  wrap.setAttribute('data-fx-econ', 'transfer');
  wrap.setAttribute('data-fx-theme', theme);
  const jumpBtn = fromChar
    ? `<button type="button" class="fx-inline-econ-btn" data-fx-open-thread="${escHtml(fromChar)}">去终端收取 ▸</button>`
    : '';
  const creditSrc = fxResolveEmojiRenderSrc(SHELL_CREDIT_ICON_URL);
  wrap.innerHTML = `<span class="fx-inline-econ-ico is-credit">${renderShellCreditIconImg(24, creditSrc)}</span><div class="fx-inline-econ-main"><div class="fx-inline-econ-title">${escHtml(label)} 发来 ${escHtml(amtText)} 贝币转账</div>${note ? `<div class="fx-inline-econ-sub">${escHtml(note)}</div>` : ''}</div>${jumpBtn}`;
  return wrap;
}

function createBountyDonePill(doc, bountyId, note, theme) {
  const wrap = doc.createElement('div');
  wrap.className = 'fx-inline-econ is-bounty';
  wrap.setAttribute('data-fx-econ', 'bounty');
  wrap.setAttribute('data-fx-theme', theme);
  wrap.innerHTML = `<span class="fx-inline-econ-ico">✓</span><div class="fx-inline-econ-main"><div class="fx-inline-econ-title">委托 #${escHtml(bountyId)} 已完成</div>${note ? `<div class="fx-inline-econ-sub">${escHtml(note)}</div>` : ''}</div><button type="button" class="fx-inline-econ-btn" data-fx-open-bounty="1">前往领赏 ▸</button>`;
  return wrap;
}

function upgradeRawEconomyNodes(rootEl, doc, theme) {
  if (!rootEl || !doc) return;
  rootEl.querySelectorAll('fx_transfer').forEach((el) => {
    if (el.closest('pre, code, textarea')) return;
    const from = el.getAttribute('from') || el.getAttribute('sender') || '';
    const amount = el.getAttribute('amount') || el.getAttribute('value') || '0';
    const note = el.getAttribute('note') || '';
    if (from && Number(amount) > 0 && el.parentNode) {
      el.parentNode.replaceChild(createTransferPill(doc, from, amount, note, theme), el);
    }
  });
  rootEl.querySelectorAll('fx_bounty_done').forEach((el) => {
    if (el.closest('pre, code, textarea')) return;
    const id = el.getAttribute('id') || el.getAttribute('bounty_id') || '';
    const note = el.getAttribute('note') || '';
    if (id && el.parentNode) {
      el.parentNode.replaceChild(createBountyDonePill(doc, id, note, theme), el);
    }
  });
  const econRe = /(<fx_(?:transfer|bounty_done)\b[^>]*?(?:\/>|>\s*<\/fx_(?:transfer|bounty_done)>))/gi;
  const walker = doc.createTreeWalker(rootEl, 4, {
    acceptNode(n) {
      if (!n.nodeValue || !/<fx_(?:transfer|bounty_done)\b/i.test(n.nodeValue)) return 2;
      const p = asElement(n.parentNode);
      if (p && p.closest('pre, code, textarea, [data-fx-econ]')) return 2;
      return 1;
    },
  });
  const textNodes = [];
  while (walker.nextNode()) textNodes.push(walker.currentNode);
  for (const node of textNodes) {
    const frag = doc.createDocumentFragment();
    for (const part of String(node.nodeValue || '').split(econRe)) {
      const mTx = /^<fx_transfer\b([^>]*?)(?:\/>|>\s*<\/fx_transfer>)$/i.exec(part);
      if (mTx) {
        const a = parseXmlAttrs(mTx[1]);
        const amt = parseInt(a.amount || a.value || '0', 10);
        if ((a.from || a.sender) && amt > 0) {
          frag.appendChild(createTransferPill(doc, a.from || a.sender, amt, a.note || '', theme));
          continue;
        }
      }
      const mBt = /^<fx_bounty_done\b([^>]*?)(?:\/>|>\s*<\/fx_bounty_done>)$/i.exec(part);
      if (mBt) {
        const a = parseXmlAttrs(mBt[1]);
        const id = a.id || a.bounty_id || '';
        if (id) {
          frag.appendChild(createBountyDonePill(doc, id, a.note || '', theme));
          continue;
        }
      }
      if (part) frag.appendChild(doc.createTextNode(part));
    }
    if (node.parentNode) node.parentNode.replaceChild(frag, node);
  }
}

function createSlotElement(doc, from, to, time, text) {
  const wrap = doc.createElement('div');
  wrap.className = 'fx-inline-sms';
  wrap.setAttribute('data-fx-sms', 'slot');
  wrap.dataset.fxRawFrom = from || '';
  wrap.dataset.fxRawTo = to || '';
  wrap.dataset.fxRawTime = time || '';
  wrap.dataset.fxRawText = text || '';
  return wrap;
}

function upgradeRawFxMsgNodes(rootEl, doc) {
  if (!rootEl || !doc) return;
  rootEl.querySelectorAll('fx_msg').forEach((el) => {
    if (el.closest('pre, code, textarea')) return;
    const from = el.getAttribute('from') || el.getAttribute('sender') || '';
    const to = el.getAttribute('to') || el.getAttribute('target') || '';
    const time = el.getAttribute('time') || el.getAttribute('t') || '';
    const text = (el.textContent || '').trim();
    if (from && to && text && el.parentNode) {
      el.parentNode.replaceChild(createSlotElement(doc, from, to, time, text), el);
    }
  });

  const walker = doc.createTreeWalker(rootEl, 4 /* NodeFilter.SHOW_TEXT */, {
    acceptNode(n) {
      if (!n.nodeValue || !/<fx_msg\b/i.test(n.nodeValue)) return 2;
      const p = asElement(n.parentNode);
      if (p && p.closest('pre, code, textarea, [data-fx-sms]')) return 2;
      return /<fx_msg\b[^>]*>[\s\S]*?<\/fx_msg>/i.test(n.nodeValue) ? 1 : 2;
    },
  });
  const textNodes = [];
  while (walker.nextNode()) textNodes.push(walker.currentNode);

  for (const node of textNodes) {
    const frag = doc.createDocumentFragment();
    const parts = String(node.nodeValue || '').split(/(<fx_msg\b[^>]*>[\s\S]*?<\/fx_msg>)/gi);
    for (const part of parts) {
      const m = /^<fx_msg\b([^>]*)>([\s\S]*?)<\/fx_msg>$/i.exec(part);
      if (m) {
        const attrs = parseXmlAttrs(m[1]);
        const body = decodeXmlEntities(m[2] || '').trim();
        const f = attrs.from || attrs.sender;
        const t = attrs.to || attrs.target;
        if (f && t && body) {
          frag.appendChild(createSlotElement(doc, f, t, attrs.time || attrs.t || '', body));
          continue;
        }
      }
      if (part) frag.appendChild(doc.createTextNode(part));
    }
    if (node.parentNode) node.parentNode.replaceChild(frag, node);
  }
}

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

function renderInlineBubbleHtml(rawText) {
  const cleaned = String(rawText || '').replace(/<\/?emoji>/gi, '').trim();
  const standaloneEmoji = /^(\[表情[：:].*?\])+$/.test(cleaned);
  const html = escHtml(cleaned).replace(/\[表情[：:]\s*(.*?)\]/g, (full, eNameEsc) => {
    const matchedKey = fxMatchEmojiKey(decodeXmlEntities(eNameEsc));
    if (!matchedKey) return full;
    const origUrl = fxOrigEmojiUrls[matchedKey] || FEIXUN_DB.emojis[matchedKey];
    const renderSrc = fxResolveEmojiRenderSrc(origUrl);
    return `<img src="${escHtml(renderSrc)}" data-orig-src="${escHtml(origUrl)}" class="feixun-emoji${standaloneEmoji ? ' is-large' : ''}" title="${escHtml(matchedKey)}" alt="">`;
  });
  return { html, standaloneEmoji };
}

function resolveSlotModel(slotEl, statData, playerName, baseTimeStr) {
  const raw = readSlotRawFields(slotEl);
  if (!raw.from || !raw.to || !raw.text) return null;

  const fromIsPlayer = isPlayerIdentity(raw.from, statData, playerName);
  const toIsPlayer = isPlayerIdentity(raw.to, statData, playerName);
  const fromChar = fromIsPlayer ? null : resolveFeixunCharKey(raw.from, statData);
  const toChar = toIsPlayer ? null : resolveFeixunCharKey(raw.to, statData);
  const toGroup = !toIsPlayer && !toChar ? resolveFeixunGroupKey(raw.to) : null;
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

function renderCardGroup(group, theme, useRichCard, nowParsed, userAvatar) {
  const head = group[0];
  const hostEl = head.node;
  const sig = [
    useRichCard ? 'card' : 'plain', theme, userAvatar ? 'uav' : 'nouav',
    ...group.map((g) => `${g.counterpartKey}|${g.outgoing ? 1 : 0}|${g.fullTime}|${g.text}|${g.avatarUrl}`),
  ].join('~');

  if (renderedSlotCache.get(hostEl) !== sig) {
    hostEl.hidden = false;
    hostEl.removeAttribute('data-fx-merged');
    hostEl.setAttribute('data-fx-theme', theme);

    if (!useRichCard) {
      hostEl.className = 'fx-inline-sms fx-inline-sms-plain';
      hostEl.innerHTML = group.map((item) => {
        const tp = fxParseGameTime(item.fullTime);
        const shortT = tp ? fxFormatShortGameTime(tp, nowParsed) : item.fullTime;
        const who = item.outgoing ? `我 → ${item.title}` : `${item.senderLabel}${item.kind === 'third_party' ? ` → ${item.title.split(' ⇄ ')[1] || ''}` : ''}`;
        return `<div class="fx-inline-plain-item"><span class="fx-inline-plain-meta">[飞讯 · ${escHtml(who)} · ${escHtml(shortT)}]</span> <span class="fx-inline-plain-text">${escHtml(item.text)}</span></div>`;
      }).join('');
    } else {
      hostEl.className = 'fx-inline-sms fx-inline-sms-card';
      const headTimeParsed = fxParseGameTime(head.fullTime);
      const headShortTime = headTimeParsed ? fxFormatShortGameTime(headTimeParsed, nowParsed) : head.fullTime;
      const canJump = Boolean(head.openThreadKey);
      const cueLabel = group.some((x) => !x.outgoing) ? '回信 ▸' : '查看会话 ▸';
      const avatarInner = head.avatarUrl
        ? `<img src="${escHtml(head.avatarUrl)}" class="fx-inline-sms-av-img" alt="">`
        : `<span class="fx-inline-sms-av-mono">${escHtml(head.monogram)}</span>`;
      const avatarTag = canJump
        ? `<button type="button" class="fx-inline-sms-av" data-fx-open-thread="${escHtml(head.openThreadKey)}" title="在飞讯中打开会话">${avatarInner}</button>`
        : `<div class="fx-inline-sms-av">${avatarInner}</div>`;
      const jumpBtn = canJump
        ? `<button type="button" class="fx-inline-sms-jump" data-fx-open-thread="${escHtml(head.openThreadKey)}">${cueLabel}</button>`
        : `<span class="fx-inline-sms-tag">场外通讯</span>`;

      const rowsHtml = [];
      let prevMinutes = headTimeParsed ? headTimeParsed.totalMinutes : null;
      group.forEach((item, idx) => {
        const curP = fxParseGameTime(item.fullTime);
        if (idx > 0 && curP && prevMinutes !== null && Math.abs(curP.totalMinutes - prevMinutes) >= 5) {
          rowsHtml.push(`<div class="fx-inline-sms-stamp">${escHtml(fxFormatShortGameTime(curP, nowParsed))}</div>`);
        }
        if (curP) prevMinutes = curP.totalMinutes;
        const { html: bodyHtml, standaloneEmoji } = renderInlineBubbleHtml(item.text);
        const showSender = !item.outgoing && (item.kind === 'group' || item.kind === 'third_party');
        const senderHtml = showSender ? `<div class="fx-inline-sms-sender">${escHtml(item.senderLabel)}</div>` : '';
        const rowAv = item.outgoing && userAvatar ? `<img src="${escHtml(userAvatar)}" class="fx-inline-sms-row-av" alt="">` : '';
        rowsHtml.push(`<div class="fx-inline-sms-row ${item.outgoing ? 'is-out' : 'is-in'}"><div class="fx-inline-sms-col">${senderHtml}<div class="fx-inline-sms-bubble${standaloneEmoji ? ' is-emoji-only' : ''}">${bodyHtml}</div></div>${rowAv}</div>`);
      });
      hostEl.innerHTML = `<div class="fx-inline-sms-head">${avatarTag}<div class="fx-inline-sms-meta"><span class="fx-inline-sms-title">${escHtml(head.title)}</span><span class="fx-inline-sms-sub">飞讯 · <span title="${escHtml(head.fullTime)}">${escHtml(headShortTime)}</span></span></div>${jumpBtn}</div><div class="fx-inline-sms-body">${rowsHtml.join('')}</div>`;
    }
    renderedSlotCache.set(hostEl, sig);
  }

  for (let i = 1; i < group.length; i++) {
    const subNode = group[i].node;
    const mergedSig = `merged~${sig}`;
    if (renderedSlotCache.get(subNode) !== mergedSig) {
      subNode.className = 'fx-inline-sms fx-inline-sms-merged';
      subNode.setAttribute('data-fx-merged', '1');
      subNode.hidden = true;
      subNode.innerHTML = '';
      renderedSlotCache.set(subNode, mergedSig);
    }
  }
}

export function renderAllMainlineSmsCards(force = false) {
  try {
    const doc = getHostDoc();
    if (!doc || !doc.body) return;
    const chatEl = doc.getElementById('chat') || doc.body;
    const useRichCard = getFxGlobalConfig().mainline_linkage?.inline_card !== false;
    const theme = cgState.theme === 'dark' ? 'dark' : 'light';
    const playerName = getPlayerName();
    const nowTimeStr = getCurrentGameTime();
    const nowParsed = fxParseGameTime(nowTimeStr);
    const userAvatar = getFxUserProfile().avatar || '';

    chatEl.querySelectorAll('.mes[mesid]').forEach((mesEl) => {
      const textEl = mesEl.querySelector('.mes_text');
      if (!textEl) return;
      upgradeRawFxMsgNodes(textEl, doc);
      upgradeRawEconomyNodes(textEl, doc, theme);
      textEl.querySelectorAll('[data-fx-econ]').forEach((el) => el.setAttribute('data-fx-theme', theme));
      const slots = Array.from(textEl.querySelectorAll('[data-fx-sms="slot"]'));
      if (slots.length === 0) return;

      const mesId = parseInt(mesEl.getAttribute('mesid') || '-1', 10);
      let statData = null;
      if (mesId >= 0) {
        try {
          statData = extractFloorStatData(apiGetChatMessages(mesId, { role: 'all', hide_state: 'all', include_swipes: false })?.[0]);
        } catch { /* ignore */ }
      }
      const floorBaseTime = statData?.['世界']?.['当前时间'] || statData?.['当前时间'] || nowTimeStr;
      const items = slots.map((s) => { if (force) renderedSlotCache.delete(s); return resolveSlotModel(s, statData, playerName, floorBaseTime); }).filter(Boolean);
      if (items.length === 0) return;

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
    });
  } catch (err) {
    console.warn('[终端] 正文飞讯卡片水合失败', err);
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
  const scheduleRender = () => {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => { debounceTimer = null; renderAllMainlineSmsCards(false); }, 180);
  };
  const MO = hw?.MutationObserver || globalThis.MutationObserver;
  if (MO) {
    const obs = new MO(scheduleRender);
    obs.observe(doc.getElementById('chat') || doc.body, { childList: true, subtree: true });
    disposables.add(() => { if (debounceTimer) clearTimeout(debounceTimer); obs.disconnect(); });
  }
  const initTimer = setTimeout(() => renderAllMainlineSmsCards(false), 500);
  disposables.add(() => clearTimeout(initTimer));
}
