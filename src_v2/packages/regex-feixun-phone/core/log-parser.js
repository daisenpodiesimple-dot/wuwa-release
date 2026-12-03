/**
 * @file log-parser.js
 * @description 解析 `<feixun_log player="$1">$2</feixun_log>` 中的纯文本通讯记录与顶部摘要统计
 */

import { FX_QUOTE_SENDER_RE } from '../../../shared/contracts/feixun-log-format.js';
import { parseGameTime } from './time-parser.js';

const CHANNEL_HEADER_RE = /^\[(私聊|群聊)\|([^|\]]+)(?:\|成员:([^\]]*))?\]$/;
const MESSAGE_LINE_RE = /^\[([^\]]+)\]\s+(.+?):\s(.*)$/;

/**
 * 解析飞讯记录原始文本为结构化频道与消息列表
 * @param {string} playerName
 * @param {string} rawBody
 */
export function parseLogText(playerName, rawBody) {
  const player = String(playerName || '').trim() || '漂泊者';
  const lines = String(rawBody || '').replace(/\r\n?/g, '\n').split('\n');
  const channels = [];
  let cur = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed) continue;

    const chMatch = trimmed.match(CHANNEL_HEADER_RE);
    if (chMatch) {
      cur = {
        type: chMatch[1] === '群聊' ? 'group' : 'private',
        name: chMatch[2].trim(),
        members: chMatch[3]
          ? chMatch[3].split(',').map((s) => s.trim()).filter(Boolean)
          : [],
        messages: [],
      };
      channels.push(cur);
      continue;
    }

    const msgMatch = line.match(MESSAGE_LINE_RE);
    if (msgMatch) {
      if (!cur) {
        cur = { type: 'private', name: '飞讯记录', members: [], messages: [] };
        channels.push(cur);
      }
      const time = msgMatch[1].trim();
      let senderRaw = msgMatch[2].trim();
      const content = msgMatch[3];

      if (senderRaw === '系统') {
        const isRel = content.startsWith('【关系变动已结算】');
        cur.messages.push({
          type: isRel ? 'rel' : 'poke',
          time,
          sender: '系统',
          content,
        });
        continue;
      }

      let quote = null;
      const qMatch = senderRaw.match(FX_QUOTE_SENDER_RE);
      if (qMatch) {
        senderRaw = qMatch[1].trim();
        quote = { sender: qMatch[2].trim(), content: qMatch[3] };
      }

      cur.messages.push({
        type: 'text',
        time,
        sender: senderRaw,
        isMine: senderRaw === player,
        quote,
        content,
      });
    } else if (cur && cur.messages.length > 0) {
      cur.messages[cur.messages.length - 1].content += '\n' + line;
    }
  }

  return { player, channels };
}

/**
 * 计算手机顶部状态栏时间、消息计数徽章与折叠态会话预览文案
 * @param {ReturnType<typeof parseLogText>} parsed
 */
export function computeLogSummary(parsed) {
  const totalMsgs = parsed.channels.reduce((sum, c) => sum + c.messages.length, 0);
  let latestParsed = null;
  let latestFallbackTime = '';

  for (const c of parsed.channels) {
    for (const m of c.messages) {
      const t = String(m.time || '').trim();
      if (!t || t === '未知') continue;
      latestFallbackTime = t;
      const p = parseGameTime(t);
      if (p && (!latestParsed || p.totalMinutes >= latestParsed.totalMinutes)) {
        latestParsed = p;
      }
    }
  }

  const latestStatusTime = latestParsed ? latestParsed.raw : latestFallbackTime;
  const summaryChipText = parsed.channels.length > 1
    ? `${parsed.channels.length} 个会话 · ${totalMsgs} 条`
    : `${totalMsgs} 条消息`;
  const collapsedPreviewText = parsed.channels.length > 0
    ? parsed.channels.map((c) => (c.type === 'group' ? `[群]${c.name}` : c.name)).join('、')
    : '暂无消息记录';

  return {
    totalMsgs,
    latestStatusTime,
    summaryChipText,
    collapsedPreviewText,
  };
}
