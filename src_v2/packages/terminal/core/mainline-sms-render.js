/**
 * @file mainline-sms-render.js
 * @description 正文 <fx_msg> / <fx_transfer> / <fx_bounty_done> 节点升级与飞讯卡片 DOM 渲染
 */

import { escHtml, asElement } from '../../../shared/utils/dom.js';
import { formatShellCredits } from '../../../shared/contracts/economy-constants.js';
import { SHELL_CREDIT_ICON_URL, renderShellCreditIconImg } from '../../../shared/contracts/economy-icons.js';
import { FEIXUN_DB } from '../data/feixun-db.js';
import { fxOrigEmojiUrls, fxMatchEmojiKey } from './image-cache.js';
import { fxResolveEmojiRenderSrc } from './emoji-system.js';
import { fxParseGameTime, fxFormatShortGameTime, getDisplayName } from './time-quote.js';
import { parseXmlAttrs, decodeXmlEntities, resolveFeixunCharKey } from './mainline-parser.js';

const renderedSlotCache = new WeakMap();

export function invalidateRenderedSlot(slotEl) {
  if (slotEl) renderedSlotCache.delete(slotEl);
}

function collectMatchingTextNodes(rootEl, doc, acceptFn) {
  const walker = doc.createTreeWalker(rootEl, 4, {
    acceptNode(n) {
      return acceptFn(n) ? 1 : 2;
    },
  });
  const textNodes = [];
  while (walker.nextNode()) textNodes.push(walker.currentNode);
  return textNodes;
}

export function createTransferPill(doc, from, amount, note, theme) {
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

export function createBountyDonePill(doc, bountyId, note, theme) {
  const wrap = doc.createElement('div');
  wrap.className = 'fx-inline-econ is-bounty';
  wrap.setAttribute('data-fx-econ', 'bounty');
  wrap.setAttribute('data-fx-theme', theme);
  wrap.innerHTML = `<span class="fx-inline-econ-ico">✓</span><div class="fx-inline-econ-main"><div class="fx-inline-econ-title">委托 #${escHtml(bountyId)} 已完成</div>${note ? `<div class="fx-inline-econ-sub">${escHtml(note)}</div>` : ''}</div><button type="button" class="fx-inline-econ-btn" data-fx-open-bounty="1">前往领赏 ▸</button>`;
  return wrap;
}

export function upgradeRawEconomyNodes(rootEl, doc, theme) {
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
  const lowerText = (rootEl.textContent || '').toLowerCase();
  if (!lowerText.includes('<fx_transfer') && !lowerText.includes('<fx_bounty_done')) return;
  const econRe = /(<fx_(?:transfer|bounty_done)\b[^>]*?(?:\/>|>\s*<\/fx_(?:transfer|bounty_done)>))/gi;
  const textNodes = collectMatchingTextNodes(rootEl, doc, (n) => {
    if (!n.nodeValue || !/<fx_(?:transfer|bounty_done)\b/i.test(n.nodeValue)) return false;
    const p = asElement(n.parentNode);
    return !(p && p.closest('pre, code, textarea, [data-fx-econ]'));
  });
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

export function upgradeRawFxMsgNodes(rootEl, doc) {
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

  if (!(rootEl.textContent || '').toLowerCase().includes('<fx_msg')) return;
  const textNodes = collectMatchingTextNodes(rootEl, doc, (n) => {
    if (!n.nodeValue || !/<fx_msg\b/i.test(n.nodeValue)) return false;
    const p = asElement(n.parentNode);
    if (p && p.closest('pre, code, textarea, [data-fx-sms]')) return false;
    return /<fx_msg\b[^>]*>[\s\S]*?<\/fx_msg>/i.test(n.nodeValue);
  });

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

export function renderInlineBubbleHtml(rawText) {
  const cleaned = String(rawText || '').replace(/<\/?emoji>/gi, '').trim();
  const standaloneEmoji = /^(\[表情[：:].*?\])+$/.test(cleaned);
  const html = escHtml(cleaned).replace(/\[表情[：:]\s*(.*?)\]/g, (full, eNameEsc) => {
    const matchedKey = fxMatchEmojiKey(decodeXmlEntities(eNameEsc));
    if (!matchedKey) return full;
    const origUrl = fxOrigEmojiUrls[matchedKey] || FEIXUN_DB.emojis[matchedKey];
    const renderSrc = fxResolveEmojiRenderSrc(origUrl);
    return `<img src="${escHtml(renderSrc)}" data-orig-src="${escHtml(origUrl)}" class="feixun-emoji${standaloneEmoji ? ' is-large' : ''}" title="${escHtml(matchedKey)}" loading="lazy" decoding="async" alt="">`;
  });
  return { html, standaloneEmoji };
}

export function renderCardGroup(group, theme, useRichCard, nowParsed, userAvatar) {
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
        ? `<img src="${escHtml(head.avatarUrl)}" class="fx-inline-sms-av-img" loading="lazy" decoding="async" alt="">`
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
        const rowAv = item.outgoing && userAvatar ? `<img src="${escHtml(userAvatar)}" class="fx-inline-sms-row-av" loading="lazy" decoding="async" alt="">` : '';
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
