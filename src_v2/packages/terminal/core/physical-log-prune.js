/**
 * @file physical-log-prune.js
 * @description 受损（元数据被 MVU 覆写抹除）物理 `<feixun_log>` 楼层纯文本解析与精准删条引擎
 */

import {
  parseFeixunRedPacketTag,
  parseFeixunTransferTag,
} from '../../../shared/contracts/feixun-log-format.js';
import { fxWashEmojiTags, getDisplayName } from './time-quote.js';
import { isRedPacketClaimNotice } from './redpacket-reaction.js';

const STANDALONE_FEIXUN_LOG_RE = /^<feixun_log\b([^>]*)>([\s\S]*?)<\/feixun_log>$/i;
const PLAYER_ATTR_DQ_RE = /\bplayer="([^"]*)"/i;
const PLAYER_ATTR_SQ_RE = /\bplayer='([^']*)'/i;
const CHANNEL_HEADER_RE = /^\[(私聊|群聊)\|([^|\]]+)(?:\|成员:([^\]]*))?\]$/;
const QUOTED_LINE_RE = /^\[([^\]]+)\]\s+([^:\n]+?)\s+\(回复\s+(?:#?\S+\s+)?(.+?)「([\s\S]*?)」\):(?:\s(.*)|$)$/;
const QUOTED_OPEN_RE = /^\[([^\]]+)\]\s+([^:\n]+?)\s+\(回复\s+(?:#?\S+\s+)?(.+?)「([\s\S]*)$/;
const QUOTED_CLOSE_RE = /^([\s\S]*?)」\):(?:\s(.*)|$)$/;
const MESSAGE_LINE_RE = /^\[([^\]]+)\]\s+(.+?):(?:\s(.*)|$)$/;

function decodeXmlAttr(val) {
  return String(val || '')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .trim();
}

function isAttachedSystemDetailLine(content) {
  const s = String(content || '');
  return s.startsWith('红包情况（') || s.startsWith('【关系变动已结算】');
}

/**
 * 判断楼层正文是否为纯 `<feixun_log ...>...</feixun_log>` 块（不含任何玩家正文文本或嵌套标签）
 * @param {string} rawMessage
 * @returns {boolean}
 */
export function isStandaloneFeixunLogMessage(rawMessage) {
  const trimmed = String(rawMessage || '').trim();
  const m = STANDALONE_FEIXUN_LOG_RE.exec(trimmed);
  if (!m) return false;
  return !/<\/?feixun_log\b/i.test(m[2]);
}

function appendContinuationLines(curSection, pendingBlanks, line) {
  if (!curSection || curSection.entries.length === 0) return;
  const lastEntry = curSection.entries[curSection.entries.length - 1];
  const linesToAppend = pendingBlanks.length > 0 ? [...pendingBlanks, line] : [line];
  for (const l of linesToAppend) {
    if (lastEntry.attachedRawLines.length > 0) {
      lastEntry.attachedRawLines.push(l);
    } else {
      lastEntry.content += '\n' + l;
      lastEntry.rawLines.push(l);
    }
  }
}

function parseNonQuotedMessageLine(line, curSection) {
  const msgMatch = MESSAGE_LINE_RE.exec(line);
  if (!msgMatch) return false;
  const time = msgMatch[1].trim();
  const sender = msgMatch[2].trim();
  const content = msgMatch[3] ?? '';

  if (sender === '系统') {
    const lastEntry = curSection.entries[curSection.entries.length - 1];
    if (lastEntry && lastEntry.type === 'msg' && isAttachedSystemDetailLine(content)) {
      lastEntry.attachedRawLines.push(line);
    } else {
      curSection.entries.push({
        type: 'poke',
        time,
        sender: '系统',
        quote: null,
        content,
        rawLines: [line],
        attachedRawLines: [],
        pruned: false,
      });
    }
    return true;
  }

  curSection.entries.push({
    type: 'msg',
    time,
    sender,
    quote: null,
    content,
    rawLines: [line],
    attachedRawLines: [],
    pruned: false,
  });
  return true;
}

function flushUnclosedQuote(pendingQuote, curSection) {
  if (!pendingQuote || !curSection) return;
  const [firstLine, ...rest] = pendingQuote.rawLines;
  const handled = parseNonQuotedMessageLine(firstLine, curSection);
  if (handled) {
    for (const l of rest) appendContinuationLines(curSection, [], l);
  }
}

function parseStandaloneFeixunLog(rawMessage) {
  const trimmed = String(rawMessage || '').trim();
  const outer = STANDALONE_FEIXUN_LOG_RE.exec(trimmed);
  if (!outer || /<\/?feixun_log\b/i.test(outer[2])) return null;

  const rawAttrs = outer[1] || '';
  const innerBody = outer[2] || '';
  const attrMatch = PLAYER_ATTR_DQ_RE.exec(rawAttrs) || PLAYER_ATTR_SQ_RE.exec(rawAttrs);
  const playerAttr = attrMatch ? decodeXmlAttr(attrMatch[1]) : '';

  const lines = innerBody.replace(/\r\n?/g, '\n').split('\n');
  const sections = [];
  let curSection = null;
  let pendingBlanks = [];
  let pendingQuote = null;

  const ensureSection = () => {
    if (!curSection) {
      curSection = {
        type: 'private',
        name: '飞讯记录',
        rawHeader: '[私聊|飞讯记录]',
        entries: [],
      };
      sections.push(curSection);
    }
    return curSection;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineTrimmed = line.trim();

    if (pendingQuote) {
      const chEarly = lineTrimmed ? CHANNEL_HEADER_RE.exec(lineTrimmed) : null;
      if (chEarly) {
        flushUnclosedQuote(pendingQuote, ensureSection());
        pendingQuote = null;
      } else {
        pendingQuote.rawLines.push(line);
        const closeMatch = QUOTED_CLOSE_RE.exec(line);
        if (closeMatch) {
          pendingQuote.quoteLines.push(closeMatch[1]);
          ensureSection().entries.push({
            type: 'msg',
            time: pendingQuote.time,
            sender: pendingQuote.sender,
            quote: {
              sender: pendingQuote.qSender,
              content: pendingQuote.quoteLines.join('\n'),
            },
            content: closeMatch[2] ?? '',
            rawLines: pendingQuote.rawLines,
            attachedRawLines: [],
            pruned: false,
          });
          pendingQuote = null;
        } else {
          pendingQuote.quoteLines.push(line);
        }
        continue;
      }
    }

    if (!lineTrimmed) {
      if (curSection && curSection.entries.length > 0) {
        pendingBlanks.push(line);
      }
      continue;
    }

    const chMatch = CHANNEL_HEADER_RE.exec(lineTrimmed);
    if (chMatch) {
      pendingBlanks = [];
      curSection = {
        type: chMatch[1] === '群聊' ? 'group' : 'private',
        name: chMatch[2].trim(),
        rawHeader: lineTrimmed,
        entries: [],
      };
      sections.push(curSection);
      continue;
    }

    const qMatch = QUOTED_LINE_RE.exec(line);
    if (qMatch) {
      pendingBlanks = [];
      ensureSection().entries.push({
        type: 'msg',
        time: qMatch[1].trim(),
        sender: qMatch[2].trim(),
        quote: { sender: qMatch[3].trim(), content: qMatch[4] },
        content: qMatch[5] ?? '',
        rawLines: [line],
        attachedRawLines: [],
        pruned: false,
      });
      continue;
    }

    const qOpenMatch = QUOTED_OPEN_RE.exec(line);
    if (qOpenMatch) {
      pendingBlanks = [];
      pendingQuote = {
        time: qOpenMatch[1].trim(),
        sender: qOpenMatch[2].trim(),
        qSender: qOpenMatch[3].trim(),
        quoteLines: [qOpenMatch[4]],
        rawLines: [line],
      };
      continue;
    }

    if (MESSAGE_LINE_RE.test(line)) {
      pendingBlanks = [];
      parseNonQuotedMessageLine(line, ensureSection());
      continue;
    }

    if (curSection && curSection.entries.length > 0) {
      appendContinuationLines(curSection, pendingBlanks, line);
      pendingBlanks = [];
    }
  }

  if (pendingQuote) {
    flushUnclosedQuote(pendingQuote, ensureSection());
  }

  return { rawAttrs, playerAttr, sections };
}

function doesSectionMatchCharKey(section, charKey, displayName, groupName) {
  if (!section || !charKey) return false;
  if (charKey.startsWith('group_')) {
    return section.type === 'group' && (section.name === groupName || section.name === charKey);
  }
  return section.type === 'private' && (section.name === displayName || section.name === charKey);
}

function isSamePaymentImmutablePayload(entryContent, targetRp, targetTx) {
  if (targetRp) {
    const entryRp = parseFeixunRedPacketTag(entryContent);
    return Boolean(
      entryRp &&
        entryRp.note === targetRp.note &&
        entryRp.mode === targetRp.mode &&
        entryRp.total === targetRp.total &&
        entryRp.count === targetRp.count
    );
  }
  if (targetTx) {
    const entryTx = parseFeixunTransferTag(entryContent);
    return Boolean(entryTx && entryTx.amount === targetTx.amount && entryTx.note === targetTx.note);
  }
  return false;
}

function buildTargetMatcher(target, { charKey, playerName, playerAttr, displayName }) {
  const isPoke = target.type === 'poke';
  const expectedContent = fxWashEmojiTags(target.content).replace(/\r\n?/g, '\n');
  const expectedTrimmed = expectedContent.trim();
  const expectedTime = String(target.gameTime || '').trim();
  const targetRp = isPoke ? null : parseFeixunRedPacketTag(expectedTrimmed);
  const targetTx = isPoke || targetRp ? null : parseFeixunTransferTag(expectedTrimmed);

  const expectedSenders = new Set();
  if (!isPoke) {
    if (target.isUser) {
      [playerName, playerAttr, target.senderName].forEach((s) => {
        const clean = String(s || '').trim();
        if (clean) expectedSenders.add(clean);
      });
    } else {
      [
        getDisplayName(target.senderName),
        target.senderName,
        ...(target.legacySenderNames || []),
        !charKey.startsWith('group_') ? displayName : '',
        !charKey.startsWith('group_') ? charKey : '',
      ].forEach((s) => {
        const clean = String(s || '').trim();
        if (clean) expectedSenders.add(clean);
      });
    }
  }

  let expectedQuote = null;
  if (target.replyTo && target.replyTo.content) {
    const qContent = fxWashEmojiTags(target.replyTo.content).replace(/\r\n?/g, '\n').trim();
    const rawQSender = String(target.replyTo.senderName || '').trim();
    const isPlayerQuoteSender = !rawQSender || rawQSender === playerName || rawQSender === '{{user}}';
    const qSenders = new Set(
      [
        rawQSender ? getDisplayName(rawQSender) : '',
        rawQSender,
        ...(target.replyTo.legacySenderNames || []),
        isPlayerQuoteSender ? playerName : '',
        isPlayerQuoteSender ? playerAttr : '',
      ]
        .map((s) => String(s || '').trim())
        .filter(Boolean)
    );
    expectedQuote = { content: qContent, senders: qSenders };
  }

  return (entry, requireTimeMatch) => {
    if (!entry || entry.pruned) return false;
    if (isPoke ? entry.type !== 'poke' : entry.type !== 'msg') return false;
    if (!isPoke && !expectedSenders.has(entry.sender)) return false;

    const eContent = String(entry.content || '').replace(/\r\n?/g, '\n');
    const exactMatch = eContent === expectedContent || eContent.trim() === expectedTrimmed;
    if (!exactMatch && !isSamePaymentImmutablePayload(eContent, targetRp, targetTx)) {
      return false;
    }

    if (expectedQuote) {
      if (!entry.quote) return false;
      const eQuoteContent = String(entry.quote.content || '').replace(/\r\n?/g, '\n').trim();
      if (eQuoteContent !== expectedQuote.content) return false;
      if (entry.quote.sender && !expectedQuote.senders.has(entry.quote.sender)) return false;
    } else if (entry.quote) {
      return false;
    }

    if (requireTimeMatch) {
      if (expectedTime) return entry.time === expectedTime;
      return entry.time === '未知' || !entry.time;
    }
    return true;
  };
}

/**
 * 按 1:1 消费语义从受损 `<feixun_log>` 文本中精确剔除已撤回/删除的消息及紧随附着系统明细行
 * @param {string} rawMessage
 * @param {{ charKey: string, targetMsgs: any[], playerName: string, displayName: string, groupName: string }} opts
 * @returns {{ changed: boolean, text: string, consumedIndices: Set<number> }}
 */
export function pruneDamagedFeixunLogText(rawMessage, opts) {
  const parsed = parseStandaloneFeixunLog(rawMessage);
  if (!parsed) {
    return { changed: false, text: rawMessage, consumedIndices: new Set() };
  }
  const { charKey, targetMsgs = [], playerName = '', displayName = '', groupName = '' } = opts || {};
  const matchingSections = parsed.sections.filter((sec) =>
    doesSectionMatchCharKey(sec, charKey, displayName, groupName) ||
    (sec.type === 'private' && !charKey.startsWith('group_') &&
      targetMsgs.some((m) => m.legacyContactNames?.includes(sec.name)))
  );
  if (matchingSections.length === 0) {
    return { changed: false, text: rawMessage, consumedIndices: new Set() };
  }

  const consumedIndices = new Set();
  for (let tIdx = 0; tIdx < targetMsgs.length; tIdx++) {
    const target = targetMsgs[tIdx];
    if (!target || target.source === 'main' || target.type === 'proactive_error') continue;
    if (isRedPacketClaimNotice(target)) continue;

    const matcher = buildTargetMatcher(target, {
      charKey,
      playerName,
      playerAttr: parsed.playerAttr,
      displayName,
    });
    const hasExplicitTime = Boolean(String(target.gameTime || '').trim());
    const passes = hasExplicitTime ? [true] : [true, false];

    let hit = false;
    for (const requireTime of passes) {
      for (let sIdx = matchingSections.length - 1; sIdx >= 0 && !hit; sIdx--) {
        const entries = matchingSections[sIdx].entries;
        for (let eIdx = entries.length - 1; eIdx >= 0; eIdx--) {
          if (matcher(entries[eIdx], requireTime)) {
            entries[eIdx].pruned = true;
            consumedIndices.add(tIdx);
            hit = true;
            break;
          }
        }
      }
      if (hit) break;
    }
  }

  if (consumedIndices.size === 0) {
    return { changed: false, text: rawMessage, consumedIndices };
  }

  const renderedSections = [];
  for (const sec of parsed.sections) {
    const surviving = sec.entries.filter((e) => !e.pruned);
    if (surviving.length === 0) continue;
    const lines = [sec.rawHeader];
    for (const e of surviving) {
      lines.push(...e.rawLines, ...e.attachedRawLines);
    }
    renderedSections.push(lines.join('\n'));
  }

  if (renderedSections.length === 0) {
    return { changed: true, text: '', consumedIndices };
  }
  return {
    changed: true,
    text: `<feixun_log${parsed.rawAttrs}>\n${renderedSections.join('\n\n')}\n</feixun_log>`,
    consumedIndices,
  };
}
