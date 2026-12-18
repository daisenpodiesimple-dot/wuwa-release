/**
 * @file redpacket-reaction.js
 * @description 群聊红包缓慢抢领时间线生成、上下文实时详情序列化、手气最佳统计与随机顺序群友反应联动
 */

import { formatShellCredits } from '../../../shared/contracts/economy-constants.js';
import { FEIXUN_DB } from '../data/feixun-db.js';
import { getPlayerName } from './host-env.js';
import { calcMsgCount, getFeixunGroups, getFxGlobalConfig } from './storage-config.js';
import { fxNormalizeEmojiName } from './image-cache.js';
import { getCurrentGameTime, getDisplayName } from './time-quote.js';
import { buildEmojiPromptLine, shuffleArray } from './services/text-id-kit.js';
import { enqueueTask } from './task-queue.js';
import { fxConsumeQuietPending } from './send-engine.js';
import { getEligibleGroupMembers, isCharUnavailableToday } from './availability-store.js';

const RP_CLAIM_NOTICE_RE = /领取了(?:你的|自己发的|.+?的)红包(?:（.+?）)?$/;

export function isRedPacketClaimNotice(msg) {
  if (!msg || msg.type !== 'poke') return false;
  if (msg.subtype === 'rp_claim') return true;
  return RP_CLAIM_NOTICE_RE.test(String(msg.content || '').trim());
}

export function computeBestLuckyClaim(claims) {
  if (!Array.isArray(claims) || claims.length === 0) return null;
  return claims.reduce((best, cur) => (cur.amount > best.amount ? cur : best), claims[0]);
}

export function isRedPacketReadyForReaction(rp) {
  if (!rp || rp.scope === 'private' || rp.screenPending || rp.screenFailed || rp.reacted) return false;
  const slotsLeft = Array.isArray(rp.slots) ? rp.slots.length : 0;
  if (slotsLeft === 0) return true;
  const schedLen = Array.isArray(rp.pendingSchedule) ? rp.pendingSchedule.length : 0;
  const claims = Array.isArray(rp.claims) ? rp.claims : [];
  if (schedLen > 0 || claims.length === 0) return false;
  return Boolean(rp.fromUser || claims.some((c) => c.isUser));
}

export function buildPendingScheduleForRedPacket(groupId, rpObj) {
  const eligible = getEligibleGroupMembers(groupId).filter(
    (k) => !(rpObj.claims || []).some((c) => c.key === k)
  );
  const slotCount = Math.min(eligible.length, (rpObj.slots || []).length);
  if (slotCount <= 0) return [];
  const shuffled = shuffleArray(eligible);
  let cursorTs = Date.now();
  const stepMin = 1200;
  const stepSpan = 2200;
  return shuffled.slice(0, slotCount).map((memberKey) => {
    cursorTs += stepMin + Math.floor(Math.random() * stepSpan);
    return { key: memberKey, name: getDisplayName(memberKey), at: cursorTs };
  });
}

export function formatRedPacketDetailParts(rp, groupId) {
  if (!rp) return '';
  if (rp.scope === 'private') {
    if (rp.status === 'open') return '私聊红包尚未拆开（金额未知）';
    const claimerName = rp.claims?.[0]?.name || (rp.fromUser ? getDisplayName(groupId) : getPlayerName());
    return `领取记录：${claimerName} ${formatShellCredits(rp.total)}贝币`;
  }
  const claims = Array.isArray(rp.claims) ? rp.claims : [];
  const totalCount = Math.max(1, Number(rp.count) || 1);
  const slotsLeft = Array.isArray(rp.slots) ? rp.slots.length : Math.max(0, totalCount - claims.length);
  const schedLeft = Array.isArray(rp.pendingSchedule) ? rp.pendingSchedule.length : 0;
  const best =
    claims.length > 0 && (slotsLeft === 0 || (claims.length >= 2 && schedLeft === 0))
      ? computeBestLuckyClaim(claims)
      : null;

  const parts = [];
  if (claims.length > 0) {
    const claimTxt = claims
      .map((c) => {
        const tag = best && c.key === best.key ? (slotsLeft === 0 ? '(手气最佳)' : '(当前手气最佳)') : '';
        return `${c.name} ${formatShellCredits(c.amount)}贝币${tag}`;
      })
      .join('、');
    parts.push(`领取记录：${claimTxt}`);
  } else {
    parts.push('暂无人领取');
  }

  if (Number(rp.refundedAmount) > 0) {
    parts.push(`未领余款 ${formatShellCredits(rp.refundedAmount)}贝币已退回`);
  } else if (slotsLeft > 0 && !rp.screenPending && !rp.screenFailed) {
    const group = getFeixunGroups()?.[groupId];
    const members = Array.isArray(group?.members) ? group.members.filter(Boolean) : [];
    const playerName = getPlayerName();
    const totalMembers = members.length
      ? (members.includes(playerName) ? members.length : members.length + 1)
      : 0;
    const claimedKeys = new Set(claims.map((c) => c.key));
    const userClaimed = claims.some((c) => c.isUser);
    const unavailNames = members
      .filter((m) => m !== playerName && !claimedKeys.has(m) && isCharUnavailableToday(m))
      .map((m) => getDisplayName(m));
    const overflow = totalMembers > 0 ? Math.max(0, totalCount - totalMembers) : 0;

    if (schedLeft === 0) {
      const reasons = [];
      if (unavailNames.length > 0) {
        reasons.push(`群成员「${unavailNames.join('、')}」当前无法使用飞讯/暂不可联络，未能领取`);
      }
      if (!userClaimed && slotsLeft > unavailNames.length + overflow) {
        reasons.push(`${playerName}尚未领取`);
      }
      if (overflow > 0) {
        reasons.push(`另有 ${overflow} 份因超出本群 ${totalMembers} 人总人数而无人可领`);
      }
      parts.push(
        reasons.length > 0
          ? `未领情况：还剩 ${slotsLeft} 份未领取（${reasons.join('；')}）`
          : `未领情况：还剩 ${slotsLeft} 份未领取`
      );
    } else {
      parts.push(`尚有 ${slotsLeft} 份待领取`);
    }
  }
  return parts.join('；');
}

export function formatRedPacketContextLine(msg, groupId) {
  const rp = msg?.redpacket;
  if (!rp) return String(msg?.content || '');
  const note = String(rp.note || '恭喜发财，大吉大利').trim();
  if (rp.scope === 'private') {
    if (rp.status === 'open') return `[红包: ${note} | 私聊红包 · 未拆开，金额未知]`;
    const claimerName = rp.claims?.[0]?.name || (rp.fromUser ? getDisplayName(groupId) : getPlayerName());
    return `[红包: ${note} | 私聊红包 · 已拆开，金额 ${formatShellCredits(rp.total)} 贝币（${claimerName}已领取）]`;
  }
  const modeLabel = rp.mode === 'normal' ? '普通' : '拼手气';
  const claims = Array.isArray(rp.claims) ? rp.claims : [];
  const totalCount = Math.max(1, Number(rp.count) || 1);
  const detail = formatRedPacketDetailParts(rp, groupId);
  return `[红包: ${note} | ${modeLabel} 共${formatShellCredits(rp.total)}贝币 | 已领 ${claims.length}/${totalCount} 份]${detail ? `（${detail}）` : ''}`;
}

export function formatRedPacketDetailSuffix(msg, groupId) {
  const rp = msg?.redpacket;
  if (!rp) return '';
  if (rp.scope === 'private') {
    if (rp.status === 'open') return '私聊红包尚未拆开（金额未知）';
    const claimerName = rp.claims?.[0]?.name || (rp.fromUser ? getDisplayName(groupId) : getPlayerName());
    return `私聊红包已拆开：${claimerName} 领取了 ${formatShellCredits(rp.total)} 贝币`;
  }
  const claims = Array.isArray(rp.claims) ? rp.claims : [];
  const totalCount = Math.max(1, Number(rp.count) || 1);
  const detail = formatRedPacketDetailParts(rp, groupId);
  return detail ? `红包情况（${claims.length}/${totalCount} 份）：${detail}` : '';
}

export function triggerRedPacketGroupReaction(groupId, rpObj) {
  const group = getFeixunGroups()?.[groupId];
  if (!group) return;
  const config = getFxGlobalConfig();
  const eligible = getEligibleGroupMembers(groupId);
  if (eligible.length === 0) return;

  const claims = Array.isArray(rpObj.claims) ? rpObj.claims : [];
  const best = computeBestLuckyClaim(claims);
  const maxSpeakers = Math.min(Math.max(1, config.group_responder_max || 2), eligible.length);
  const speakers = [];
  if (best && !best.isUser && eligible.includes(best.key)) speakers.push(best.key);
  const restPool = shuffleArray(eligible.filter((k) => !speakers.includes(k)));
  while (speakers.length < maxSpeakers && restPool.length > 0) speakers.push(restPool.shift());
  shuffleArray(speakers, { inPlace: true });
  if (speakers.length === 0) return;

  const quietBatchIds = fxConsumeQuietPending(groupId).map((item) => item.globalMsgId);
  const emojiListText = buildEmojiPromptLine(FEIXUN_DB.emojis, fxNormalizeEmojiName);
  const hasSpoken = [getPlayerName()];
  const gameTime = getCurrentGameTime();
  speakers.forEach((sp) => {
    hasSpoken.push(sp);
    enqueueTask({
      type: 'group',
      charKey: groupId,
      payload: {
        charKey: groupId,
        currentSpeaker: sp,
        gameTime,
        groupInfo: group,
        emojiListText,
        msgCount: calcMsgCount(config, true),
        hasSpoken,
        ...(quietBatchIds.length > 0 ? { batchIds: quietBatchIds } : {}),
      },
    });
  });
}
