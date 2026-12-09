/**
 * @file relation-sync.js
 * @description 飞讯私聊/主动消息与 MVU 三轴关系（好感度/信任度/亲密度）同步、每日限额护栏与撤回回退引擎
 */

import {
  apiGetVariables,
  apiInsertOrAssignVariables,
} from './host-env.js';
import { getFxGlobalConfig } from './storage-config.js';
import { getCurrentGameTime } from './time-quote.js';
import { mutateMvu, readMvuSnapshot } from './services/mvu-bridge.js';
import { getMvuRoleEntry } from './mvu-role-resolver.js';
import { withDomainLock } from './services/store-kit.js';
import { getSolarisDayKey } from './services/time-kit.js';
import { clampInt } from './services/text-id-kit.js';

export const REL_DELTA_MIN = -5;
export const REL_DELTA_MAX = 1;
export const REL_DAILY_POS_CAP = 3;

const REL_QUOTA_VAR_KEY = 'fx_rel_daily_quota';
const REL_QUOTA_LOCK_DOMAIN = 'rel_quota';
const REL_AXIS_LABELS = { fav: '好感度', trust: '信任度', intimacy: '亲密度' };

function clampStat(val) {
  const n = Math.round(Number(val));
  return Number.isFinite(n) ? clampInt(n, 0, 100, 0) : 0;
}

function readRelAxes(rel) {
  return {
    fav: clampStat(rel['好感度'] ?? 20),
    trust: clampStat(rel['信任度'] ?? 20),
    intimacy: clampStat(rel['亲密度'] ?? 0),
  };
}

function writeRelAxes(rel, vals) {
  rel['好感度'] = vals.fav;
  rel['信任度'] = vals.trust;
  rel['亲密度'] = vals.intimacy;
}

function normalizeNonNegAxes(rec) {
  return {
    fav: Math.max(0, Math.trunc(Number(rec?.fav) || 0)),
    trust: Math.max(0, Math.trunc(Number(rec?.trust) || 0)),
    intimacy: Math.max(0, Math.trunc(Number(rec?.intimacy) || 0)),
  };
}

/**
 * 仅按游戏内日期生成每日额度锚点（与正文推进楼层彻底无关）
 */
export function resolveGameDayKey(gameTimeStr) {
  return getSolarisDayKey(gameTimeStr, getCurrentGameTime());
}

export function isFeixunRelSyncEnabled() {
  try {
    return getFxGlobalConfig().allow_rel_change !== false;
  } catch {
    return true;
  }
}

/**
 * 读取已建档角色的三轴关系快照；未建档返回 null
 */
export function getCharRelationSnapshot(charKey) {
  if (!charKey || String(charKey).startsWith('group_')) return null;
  const { statData } = readMvuSnapshot();
  const role = getMvuRoleEntry(statData?.['角色'], charKey, statData);
  if (!role || typeof role !== 'object') return null;
  const rel = role['对主角关系'];
  if (!rel || typeof rel !== 'object') return null;
  return {
    ...readRelAxes(rel),
    attitude: String(rel['_对主角的态度'] || '').trim(),
    relationTag: String(rel['关系定位'] || '').trim(),
  };
}

/**
 * 供私聊/主动消息提示词注入的统一三轴上下文块
 */
export function buildFeixunRelationContext(charKey, displayName, userName) {
  const snap = getCharRelationSnapshot(charKey);
  const { statData } = readMvuSnapshot();
  const role = getMvuRoleEntry(statData?.['角色'], charKey, statData);
  const playerTokens = statData?.['玩家']?.['信物'];
  let block = '';
  if (snap) {
    block += `\n【${displayName}对${userName}的当前关系】好感度: ${snap.fav} | 信任度: ${snap.trust} | 亲密度: ${snap.intimacy}`;
    if (snap.relationTag) block += `\n【关系定位】${snap.relationTag}`;
    if (snap.attitude) block += `\n【对主角的态度】${snap.attitude}`;
  }
  const econState = String(role?.['经济状况'] || '').trim();
  if (econState) {
    block += `\n【${displayName}的当前经济状况】${econState}`;
  }
  const receivedGifts = role?.['收到赠礼'];
  if (receivedGifts && typeof receivedGifts === 'object' && Object.keys(receivedGifts).length > 0) {
    const gList = Object.entries(receivedGifts).map(([k, v]) => `${k}(${v})`).join('；');
    block += `\n【${displayName}曾收到${userName}的重要赠礼】${gList}`;
  }
  if (playerTokens && typeof playerTokens === 'object') {
    const givenByChar = Object.entries(playerTokens)
      .filter(([, v]) => String(v || '').includes(displayName) || String(v || '').includes(charKey))
      .map(([k, v]) => `${k}(${v})`);
    if (givenByChar.length > 0) {
      block += `\n【${displayName}曾赠予${userName}的信物】${givenByChar.join('；')}`;
    }
  }
  return block ? block + '\n' : '';
}

/**
 * 仅在“全局开关开启 + 非群聊 + 角色已在 stat_data.角色 中建档”时启用关系变动
 */
export function shouldEnableRelSyncForChar(charKey) {
  if (!isFeixunRelSyncEnabled()) return false;
  return Boolean(getCharRelationSnapshot(charKey));
}

/**
 * 从 AI 回复中提取并彻底剥离 <rel .../> 标签（必须在解析 <sms> 和 <time> 之前调用）
 */
export function extractAndStripRelTag(aiResponse) {
  const text = String(aiResponse || '');
  const relRegex = /<rel\b([^>]*?)(?:\/>|>\s*<\/rel>)/gi;
  let lastAttrs = null;
  let match;
  while ((match = relRegex.exec(text)) !== null) {
    lastAttrs = match[1] || '';
  }
  const cleaned = text.replace(relRegex, '').trim();
  if (lastAttrs === null) {
    return { cleaned, rawDelta: null };
  }

  const pickAttr = (keys) => {
    for (const k of keys) {
      const m = lastAttrs.match(new RegExp(`(?:^|\\s)${k}\\s*=\\s*["']?([+-]?\\d+)["']?`, 'i'));
      if (m) return clampInt(m[1], REL_DELTA_MIN, REL_DELTA_MAX);
    }
    return 0;
  };

  return {
    cleaned,
    rawDelta: {
      fav: pickAttr(['fav', 'favor', 'favorability', '好感', '好感度']),
      trust: pickAttr(['trust', '信任', '信任度']),
      intimacy: pickAttr(['intimacy', '亲密', '亲密度']),
    },
  };
}

function getDailyQuotaMap() {
  try {
    const raw = apiGetVariables({ type: 'chat' })?.[REL_QUOTA_VAR_KEY];
    return raw && typeof raw === 'object' ? { ...raw } : {};
  } catch {
    return {};
  }
}

async function saveDailyQuotaMap(map) {
  try {
    await apiInsertOrAssignVariables({ [REL_QUOTA_VAR_KEY]: map }, { type: 'chat' });
  } catch (e) {
    console.warn('[终端] 保存每日关系额度表失败:', e);
  }
}

function readUsedPosToday(rec, dayKey) {
  if (!rec || rec.dayKey !== dayKey) return { fav: 0, trust: 0, intimacy: 0 };
  return normalizeNonNegAxes(rec);
}

/**
 * 纯函数计算真实可生效的变动（严格依次经过：单次截断 -> 单项每日正向+3上限 -> 0~100边界）
 * 返回的 actualDelta 保证等于 (after - before)，并标注本轮触发每日上限的维度名称
 */
export function computeActualRelationDelta(before, rawDelta, usedPosToday = null) {
  const bFav = clampStat(before?.fav ?? 20);
  const bTrust = clampStat(before?.trust ?? 20);
  const bIntimacy = clampStat(before?.intimacy ?? 0);

  const reqFav = clampInt(rawDelta?.fav ?? 0, REL_DELTA_MIN, REL_DELTA_MAX);
  const reqTrust = clampInt(rawDelta?.trust ?? 0, REL_DELTA_MIN, REL_DELTA_MAX);
  const reqIntimacy = clampInt(rawDelta?.intimacy ?? 0, REL_DELTA_MIN, REL_DELTA_MAX);

  const usedMap = normalizeNonNegAxes(usedPosToday);
  const cappedAxes = [];

  const resolveAxis = (axis, curVal, req) => {
    const used = usedMap[axis];
    if (req > 0) {
      const remain = Math.max(0, REL_DAILY_POS_CAP - used);
      const headroom = Math.max(0, 100 - curVal);
      const gain = Math.min(req, headroom, remain);
      const usedAfter = used + gain;
      if (headroom > 0 && ((gain > 0 && usedAfter >= REL_DAILY_POS_CAP) || (gain === 0 && remain === 0))) {
        cappedAxes.push(REL_AXIS_LABELS[axis]);
      }
      return { after: curVal + gain, actual: gain, usedAfter };
    }
    if (req < 0) {
      const next = clampStat(curVal + req);
      return { after: next, actual: next - curVal, usedAfter: used };
    }
    return { after: curVal, actual: 0, usedAfter: used };
  };

  const rFav = resolveAxis('fav', bFav, reqFav);
  const rTrust = resolveAxis('trust', bTrust, reqTrust);
  const rIntimacy = resolveAxis('intimacy', bIntimacy, reqIntimacy);
  const actualDelta = { fav: rFav.actual, trust: rTrust.actual, intimacy: rIntimacy.actual };
  return {
    actualDelta,
    after: { fav: rFav.after, trust: rTrust.after, intimacy: rIntimacy.after },
    usedAfter: { fav: rFav.usedAfter, trust: rTrust.usedAfter, intimacy: rIntimacy.usedAfter },
    hasPosConsumed: actualDelta.fav > 0 || actualDelta.trust > 0 || actualDelta.intimacy > 0,
    cappedAxes,
    hasChange: actualDelta.fav !== 0 || actualDelta.trust !== 0 || actualDelta.intimacy !== 0,
  };
}

/**
 * 将飞讯 AI 的关系变动落盘到最新楼层 MVU，返回 { delta, cappedAxes }
 */
export async function applyFeixunRelationDelta(charKey, rawDelta, gameTimeStr) {
  if (!charKey || String(charKey).startsWith('group_') || !rawDelta) return null;
  if (!isFeixunRelSyncEnabled()) return null;

  return withDomainLock(REL_QUOTA_LOCK_DOMAIN, async () => {
    const dayKey = resolveGameDayKey(gameTimeStr);
    const quotaMap = getDailyQuotaMap();
    const usedPosToday = readUsedPosToday(quotaMap[charKey], dayKey);
    let calc = null;

    const mvuRes = await mutateMvu((statData) => {
      const rel = getMvuRoleEntry(statData?.['角色'], charKey, statData)?.['对主角关系'];
      if (!rel || typeof rel !== 'object') return { commit: false, result: null };
      calc = computeActualRelationDelta(readRelAxes(rel), rawDelta, usedPosToday);
      if (!calc.hasChange) {
        return {
          commit: false,
          result: calc.cappedAxes.length > 0 ? { delta: null, cappedAxes: calc.cappedAxes } : null,
        };
      }
      writeRelAxes(rel, calc.after);
      return true;
    });

    if (mvuRes.skipped) return mvuRes.result;
    if (!mvuRes.ok || !calc) return null;
    if (calc.hasPosConsumed) {
      quotaMap[charKey] = { dayKey, ...calc.usedAfter };
      await saveDailyQuotaMap(quotaMap);
    }
    return {
      delta: { ...calc.actualDelta, dayKey },
      cappedAxes: calc.cappedAxes,
    };
  });
}

/**
 * 汇总一组被删除/撤回消息上挂载的真实变动（用于确认弹窗与回退执行）
 */
export function summarizeMessagesRelDeltas(messages) {
  let fav = 0;
  let trust = 0;
  let intimacy = 0;
  const posByDay = {};

  for (const m of messages || []) {
    const d = m && m.relDelta;
    if (!d || typeof d !== 'object') continue;
    const df = Math.trunc(Number(d.fav) || 0);
    const dt = Math.trunc(Number(d.trust) || 0);
    const di = Math.trunc(Number(d.intimacy) || 0);
    fav += df;
    trust += dt;
    intimacy += di;
    if (d.dayKey && (df > 0 || dt > 0 || di > 0)) {
      if (!posByDay[d.dayKey]) posByDay[d.dayKey] = { fav: 0, trust: 0, intimacy: 0 };
      if (df > 0) posByDay[d.dayKey].fav += df;
      if (dt > 0) posByDay[d.dayKey].trust += dt;
      if (di > 0) posByDay[d.dayKey].intimacy += di;
    }
  }

  return {
    fav,
    trust,
    intimacy,
    posByDay,
    hasChange: fav !== 0 || trust !== 0 || intimacy !== 0,
  };
}

/**
 * 格式化数值变动文本（例如：好感 +1、信任 -2）
 */
export function formatRelDeltaText(delta) {
  if (!delta) return '';
  const parts = [];
  const push = (label, n) => {
    const v = Math.trunc(Number(n) || 0);
    if (v !== 0) parts.push(`${label} ${v > 0 ? '+' : ''}${v}`);
  };
  push('好感', delta.fav);
  push('信任', delta.trust);
  push('亲密', delta.intimacy);
  return parts.join('、');
}

/**
 * 撤回/批量删除时精确回退关系数值与当日正向额度，返回实际回退变动对象
 */
export async function rollbackFeixunRelationDeltas(charKey, removedMessages) {
  if (!charKey || String(charKey).startsWith('group_')) return null;
  const sum = summarizeMessagesRelDeltas(removedMessages);
  if (!sum.hasChange) return null;

  return withDomainLock(REL_QUOTA_LOCK_DOMAIN, async () => {
    let rollbackActual = null;
    const mvuRes = await mutateMvu((statData) => {
      const rel = getMvuRoleEntry(statData?.['角色'], charKey, statData)?.['对主角关系'];
      if (!rel || typeof rel !== 'object') return false;

      const before = readRelAxes(rel);
      const after = {
        fav: clampStat(before.fav - sum.fav),
        trust: clampStat(before.trust - sum.trust),
        intimacy: clampStat(before.intimacy - sum.intimacy),
      };
      rollbackActual = {
        fav: after.fav - before.fav,
        trust: after.trust - before.trust,
        intimacy: after.intimacy - before.intimacy,
      };
      writeRelAxes(rel, after);
      return true;
    });

    if (!mvuRes.ok || mvuRes.skipped || !rollbackActual) return null;

    // 退还当日对应维度的已用正向额度
    const quotaMap = getDailyQuotaMap();
    const curRec = quotaMap[charKey];
    const dayRefund = curRec?.dayKey ? sum.posByDay[curRec.dayKey] : null;
    if (curRec && dayRefund) {
      const curUsed = readUsedPosToday(curRec, curRec.dayKey);
      quotaMap[charKey] = {
        dayKey: curRec.dayKey,
        fav: Math.max(0, curUsed.fav - (dayRefund.fav || 0)),
        trust: Math.max(0, curUsed.trust - (dayRefund.trust || 0)),
        intimacy: Math.max(0, curUsed.intimacy - (dayRefund.intimacy || 0)),
      };
      await saveDailyQuotaMap(quotaMap);
    }

    return rollbackActual.fav !== 0 || rollbackActual.trust !== 0 || rollbackActual.intimacy !== 0
      ? rollbackActual
      : null;
  });
}
