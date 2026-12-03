/**
 * @file message-list.js
 * @description 当前激活频道的消息列表渲染与居中时间胶囊点击切换交互
 */

import { escHtml } from '../../../shared/utils/dom.js';
import {
  formatShortGameTime,
  getNowGameParsed,
  parseGameTime,
  shouldShowTimeDivider,
} from '../core/time-parser.js';
import { renderAvatarHtml, renderMessageContent, renderUserAvatarHtml } from './avatar-emoji.js';

/**
 * 渲染当前激活频道的所有消息气泡与时间分隔条
 * @param {HTMLElement} chatEl
 * @param {{ messages: any[] } | undefined} channel
 */
export function renderChannelMessages(chatEl, channel) {
  if (!channel || channel.messages.length === 0) {
    chatEl.innerHTML = '<div class="fxp-poke"><span>暂无飞讯消息</span></div>';
    return;
  }

  const latestMsgTime =
    channel.messages[channel.messages.length - 1]?.time || channel.messages[0]?.time || '';
  const nowParsed = getNowGameParsed(latestMsgTime);

  let lastValidTimeParsed = null;
  let lastShownDividerParsed = null;
  let msgsSinceLastDivider = 0;

  const html = channel.messages
    .map((m) => {
      let divider = '';
      const curParsed = parseGameTime(m.time);

      if (
        curParsed &&
        shouldShowTimeDivider(
          lastShownDividerParsed,
          lastValidTimeParsed,
          curParsed,
          msgsSinceLastDivider
        )
      ) {
        const shortTime = formatShortGameTime(curParsed, nowParsed);
        const fullTime = curParsed.raw;
        divider =
          `<div class="fxp-time-divider">` +
          `<span class="fxp-time-pill" data-short="${escHtml(shortTime)}" data-full="${escHtml(fullTime)}" data-expanded="0" title="点击切换完整时间">${escHtml(shortTime)}</span>` +
          `</div>`;
        lastShownDividerParsed = curParsed;
        msgsSinceLastDivider = 0;
      } else if (!curParsed && m.time && m.time !== '未知' && !lastShownDividerParsed) {
        divider = `<div class="fxp-time-divider"><span class="fxp-time-pill">${escHtml(m.time)}</span></div>`;
        msgsSinceLastDivider = 0;
      }

      if (curParsed) lastValidTimeParsed = curParsed;
      msgsSinceLastDivider++;

      if (m.type === 'rel') {
        const display = String(m.content || '').replace(/^【关系变动已结算】\s*/, '');
        const hasNeg = /-\d/.test(display);
        const hasPos = /\+\d/.test(display);
        const cls = hasPos && !hasNeg ? 'is-up' : hasNeg && !hasPos ? 'is-down' : 'is-mixed';
        return `${divider}<div class="fxp-poke fxp-rel-pill ${cls}"><span>${escHtml(display)}</span></div>`;
      }

      if (m.type === 'poke') {
        return `${divider}<div class="fxp-poke"><span>${escHtml(m.content)}</span></div>`;
      }

      const side = m.isMine ? 'mine' : 'other';
      const avHtml = m.isMine ? renderUserAvatarHtml('fxp-msg-av') : renderAvatarHtml(m.sender, false, 34, 'fxp-msg-av');
      const rendered = renderMessageContent(m.content);
      const quoteHtml =
        m.quote && m.quote.content
          ? `<div class="fxp-quote" title="${escHtml(m.quote.sender + '：' + m.quote.content)}"><strong>${escHtml(m.quote.sender)}:</strong> ${escHtml(m.quote.content)}</div>`
          : '';
      const timeBadge =
        m.time && m.time !== '未知'
          ? `<span class="fxp-sender-time">${escHtml(m.time)}</span>`
          : '';

      return `
        ${divider}
        <div class="fxp-row ${side}">
          ${avHtml}
          <div class="fxp-wrap ${side}">
            <div class="fxp-sender ${side}">
              <span class="fxp-sender-name">${escHtml(m.sender)}</span>
              ${timeBadge}
            </div>
            <div class="fxp-bubble${rendered.isEmojiOnly ? ' is-emoji-only' : ''}${rendered.isMediaCard ? ' is-media-card' : ''}">${rendered.html}</div>
            ${quoteHtml}
          </div>
        </div>
      `;
    })
    .join('');

  chatEl.classList.remove('fxp-chat-anim');
  void chatEl.offsetWidth;
  chatEl.innerHTML = html;
  chatEl.classList.add('fxp-chat-anim');
  chatEl.scrollTop = 0;
}

/**
 * 在消息容器上委托绑定居中时间胶囊点击切换简短/完整时间（一次绑定永久生效）
 * @param {import('../../../shared/utils/dom.js').DisposableStore} disposables
 * @param {HTMLElement | null} chatEl
 */
export function bindMessageListInteractions(disposables, chatEl) {
  if (!chatEl) return;
  disposables.listen(chatEl, 'click', (e) => {
    const pill = e.target instanceof Element ? e.target.closest('.fxp-time-pill[data-full]') : null;
    if (!pill || !chatEl.contains(pill)) return;
    const expanded = pill.getAttribute('data-expanded') === '1';
    pill.setAttribute('data-expanded', expanded ? '0' : '1');
    pill.textContent = expanded
      ? pill.getAttribute('data-short') || ''
      : pill.getAttribute('data-full') || '';
  });
}
