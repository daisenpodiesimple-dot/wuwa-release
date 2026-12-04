/**
 * @file redpacket-reaction.js
 * @description 群聊红包缓慢抢领时间线生成、手气最佳统计与随机顺序群友反应联动
 */

import { formatShellCredits } from '../../../shared/contracts/economy-constants.js';
import { FEIXUN_DB } from '../data/feixun-db.js';
import { getPlayerName } from './host-env.js';
import { calcMsgCount, getFeixunGroups, getFxGlobalConfig } from './storage-config.js';
import { fxNormalizeEmojiName } from './image-cache.js';
import { getCurrentGameTime, getDisplayName } from './time-quote.js';
import { enqueueTask } from './task-queue.js';
import { getEligibleGroupMembers } from './availability-store.js';

function getEmojiListText() {
  return Object.keys(FEIXUN_DB.emojis).map((k) => `[表情: ${fxNormalizeEmojiName(k)}]`).join('、');
}

export function computeBestLuckyClaim(claims) {
  if (!Array.isArray(claims) || claims.length === 0) return null;
  return claims.reduce((best, cur) => (cur.amount > best.amount ? cur : best), claims[0]);
}

export function buildPendingScheduleForRedPacket(groupId, rpObj) {
  const eligible = getEligibleGroupMembers(groupId).filter(
    (k) => k !== rpObj.senderKey && !(rpObj.claims || []).some((c) => c.key === k)
  );
  const slotCount = Math.min(eligible.length, (rpObj.slots || []).length);
  if (slotCount <= 0) return [];
  const shuffled = eligible.slice().sort(() => Math.random() - 0.5);
  let cursorTs = Date.now();
  const stepMin = rpObj.fromUser ? 1200 : 4000;
  const stepSpan = rpObj.fromUser ? 2200 : 4800;
  return shuffled.slice(0, slotCount).map((memberKey) => {
    cursorTs += stepMin + Math.floor(Math.random() * stepSpan);
    return { key: memberKey, name: getDisplayName(memberKey), at: cursorTs };
  });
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
  const restPool = eligible.filter((k) => !speakers.includes(k)).sort(() => Math.random() - 0.5);
  while (speakers.length < maxSpeakers && restPool.length > 0) speakers.push(restPool.shift());
  for (let i = speakers.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [speakers[i], speakers[j]] = [speakers[j], speakers[i]];
  }
  if (speakers.length === 0) return;

  const summaryLines = claims
    .map((c) => `${c.name} 抢到 ${formatShellCredits(c.amount)} 贝币${best && c.key === best.key ? '（手气最佳）' : ''}`)
    .join('；');
  const directiveIntent = `群聊刚刚结束了「${rpObj.senderName}」发出的 ${formatShellCredits(rpObj.total)} 贝币红包（祝福语：${rpObj.note}）。领取结果：${summaryLines || '无人领取'}。请结合你是否抢到及手气情况在群里自然聊两句。`;
  const emojiListText = getEmojiListText();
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
        directiveIntent,
      },
    });
  });
}
