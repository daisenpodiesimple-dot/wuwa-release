/**
 * @file mainline-time.js
 * @description 索拉里斯历法分钟换算、正文消息时间补全与时间检查点相对/绝对时间解析
 */

import {
  getCurrentGameTime,
  fxValidateTime,
  fxParseGameTime,
} from './time-quote.js';

const FX_MONTH_DAYS = [0, 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];

export function formatMinutesToSolaris(totalMinutes, anchorParsed = null) {
  const safeMin = Math.max(1440, Math.round(Number(totalMinutes) || 1440));
  const totalDays = Math.floor(safeMin / 1440);
  const minInDay = ((safeMin % 1440) + 1440) % 1440;
  const hour = Math.floor(minInDay / 60);
  const minute = minInDay % 60;

  const zeroBasedDays = Math.max(0, totalDays - 1);
  const year = Math.floor(zeroBasedDays / 365) + 1;
  let remDay = (zeroBasedDays % 365) + 1;
  let month = 1;
  while (month < 12 && remDay > FX_MONTH_DAYS[month]) {
    remDay -= FX_MONTH_DAYS[month];
    month++;
  }
  const day = remDay;

  let weekPart = '';
  if (anchorParsed && anchorParsed.weekday) {
    const baseW = anchorParsed.weekday === '天' ? '日' : anchorParsed.weekday;
    const idx = WEEKDAYS.indexOf(baseW);
    if (idx >= 0) {
      const nextIdx = (((idx + (totalDays - anchorParsed.totalDays)) % 7) + 7) % 7;
      weekPart = ` 周${WEEKDAYS[nextIdx]}`;
    }
  }
  const hh = String(hour).padStart(2, '0');
  const mm = String(minute).padStart(2, '0');
  const era = anchorParsed?.era || '新历';
  return `${era}${year}年 ${month}月${day}日${weekPart} ${hh}:${mm}`;
}

function buildDayClockMinutes(year, month, day, hour, minute) {
  if (month < 1 || month > 12 || day < 1 || day > FX_MONTH_DAYS[month]) return null;
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  let dayOfYear = day;
  for (let i = 1; i < month; i++) dayOfYear += FX_MONTH_DAYS[i];
  const totalDays = (Math.max(1, year) - 1) * 365 + dayOfYear;
  return totalDays * 1440 + hour * 60 + minute;
}

export function normalizeSolarisMsgTime(rawTime, rawDate = '', anchorTimeStr = '') {
  const anchorRaw = fxValidateTime(anchorTimeStr) ? anchorTimeStr.trim() : getCurrentGameTime();
  const anchor = fxParseGameTime(anchorRaw);
  const combined = [String(rawDate || '').trim(), String(rawTime || '').trim()].filter(Boolean).join(' ').trim();

  if (!combined) return anchor ? formatMinutesToSolaris(anchor.totalMinutes, anchor) : anchorRaw;
  if (fxValidateTime(combined)) {
    const full = fxParseGameTime(combined);
    if (full) {
      return !full.weekday && anchor?.weekday ? formatMinutesToSolaris(full.totalMinutes, anchor) : full.raw;
    }
  }
  if (!anchor) return fxValidateTime(anchorRaw) ? anchorRaw : combined;

  const mdClock = combined.match(/(\d{1,2})月(\d{1,2})日(?:\s*(?:周|星期)[一二三四五六日天])?\s*(\d{1,2}):(\d{2})/);
  if (mdClock) {
    const mins = buildDayClockMinutes(
      anchor.year,
      parseInt(mdClock[1], 10),
      parseInt(mdClock[2], 10),
      parseInt(mdClock[3], 10),
      parseInt(mdClock[4], 10)
    );
    if (mins !== null) return formatMinutesToSolaris(mins, anchor);
  }

  const clockOnly = combined.match(/^(\d{1,2}):(\d{2})$/);
  if (clockOnly) {
    const h = parseInt(clockOnly[1], 10);
    const mi = parseInt(clockOnly[2], 10);
    if (h >= 0 && h <= 23 && mi >= 0 && mi <= 59) {
      let mins = anchor.totalDays * 1440 + h * 60 + mi;
      if (anchor.hasClock && mins < anchor.totalMinutes - 720) mins += 1440;
      return formatMinutesToSolaris(mins, anchor);
    }
  }
  return formatMinutesToSolaris(anchor.totalMinutes, anchor);
}

export function resolveCheckpointDueTime(rawDue, anchorTimeStr = '') {
  const s = String(rawDue || '').trim();
  const anchorRaw = fxValidateTime(anchorTimeStr) ? anchorTimeStr.trim() : getCurrentGameTime();
  const anchor = fxParseGameTime(anchorRaw);
  if (!s) return null;

  if (fxValidateTime(s)) {
    const p = fxParseGameTime(s);
    if (p) {
      return {
        dueTimeStr: !p.weekday && anchor?.weekday ? formatMinutesToSolaris(p.totalMinutes, anchor) : p.raw,
        dueMinutes: p.totalMinutes,
      };
    }
  }
  if (!anchor) return null;

  if (/^半小时后?$/.test(s)) {
    const dueMinutes = anchor.totalMinutes + 30;
    return { dueTimeStr: formatMinutesToSolaris(dueMinutes, anchor), dueMinutes };
  }

  const relMatch = s.match(
    /^\+?\s*(?:(\d+)\s*(?:d|天|日))?\s*(?:(\d+)\s*(?:h|小时|个小时))?\s*(?:(\d+)\s*(?:m|min|分|分钟))?\s*后?$/i
  );
  if (relMatch && (relMatch[1] || relMatch[2] || relMatch[3])) {
    const delta =
      parseInt(relMatch[1] || '0', 10) * 1440 +
      parseInt(relMatch[2] || '0', 10) * 60 +
      parseInt(relMatch[3] || '0', 10);
    if (delta > 0) {
      const dueMinutes = anchor.totalMinutes + delta;
      return { dueTimeStr: formatMinutesToSolaris(dueMinutes, anchor), dueMinutes };
    }
  }

  const dayWordClock = s.match(
    /^(今[天日早晚夜]?|明[天日早晚夜]?|后天|次日)\s*(?:(上午|下午|中午|傍晚|晚上|夜里|凌晨)\s*)?(\d{1,2})(?::(\d{2})|点(半|\d{1,2}分?)?)$/
  );
  if (dayWordClock) {
    const prefix = dayWordClock[1];
    const period = dayWordClock[2] || '';
    let h = parseInt(dayWordClock[3], 10);
    let mi = 0;
    if (dayWordClock[4] !== undefined) mi = parseInt(dayWordClock[4], 10);
    else if (dayWordClock[5] === '半') mi = 30;
    else if (dayWordClock[5]) mi = parseInt(dayWordClock[5], 10) || 0;
    if ((/[晚夜]/.test(prefix) || /下午|傍晚|晚上|夜里/.test(period)) && h < 12) h += 12;
    const dayOffset = prefix.startsWith('后') ? 2 : prefix.startsWith('明') || prefix === '次日' ? 1 : 0;
    if (h >= 0 && h <= 23 && mi >= 0 && mi <= 59) {
      let dueMinutes = (anchor.totalDays + dayOffset) * 1440 + h * 60 + mi;
      if (dayOffset === 0 && dueMinutes <= anchor.totalMinutes) dueMinutes += 1440;
      return { dueTimeStr: formatMinutesToSolaris(dueMinutes, anchor), dueMinutes };
    }
  }

  const cnPeriodClock = s.match(/^(上午|下午|中午|傍晚|晚上|夜里|凌晨)\s*(\d{1,2})(?::(\d{2})|点(半|\d{1,2}分?)?)$/);
  if (cnPeriodClock) {
    const period = cnPeriodClock[1];
    let h = parseInt(cnPeriodClock[2], 10);
    let mi = 0;
    if (cnPeriodClock[3] !== undefined) mi = parseInt(cnPeriodClock[3], 10);
    else if (cnPeriodClock[4] === '半') mi = 30;
    else if (cnPeriodClock[4]) mi = parseInt(cnPeriodClock[4], 10) || 0;
    if (/下午|傍晚|晚上|夜里/.test(period) && h < 12) h += 12;
    if (h >= 0 && h <= 23 && mi >= 0 && mi <= 59) {
      let dueMinutes = anchor.totalDays * 1440 + h * 60 + mi;
      if (dueMinutes <= anchor.totalMinutes) dueMinutes += 1440;
      return { dueTimeStr: formatMinutesToSolaris(dueMinutes, anchor), dueMinutes };
    }
  }

  const mdClock = s.match(/(\d{1,2})月(\d{1,2})日(?:\s*(?:周|星期)[一二三四五六日天])?\s*(\d{1,2}):(\d{2})/);
  if (mdClock) {
    let mins = buildDayClockMinutes(
      anchor.year,
      parseInt(mdClock[1], 10),
      parseInt(mdClock[2], 10),
      parseInt(mdClock[3], 10),
      parseInt(mdClock[4], 10)
    );
    if (mins !== null) {
      if (mins < anchor.totalMinutes - 1440) mins += 365 * 1440;
      return { dueTimeStr: formatMinutesToSolaris(mins, anchor), dueMinutes: mins };
    }
  }

  const clockOnly = s.match(/^(\d{1,2})(?::(\d{2})|点(半|\d{1,2}分?)?)$/);
  if (clockOnly) {
    const h = parseInt(clockOnly[1], 10);
    let mi = 0;
    if (clockOnly[2] !== undefined) mi = parseInt(clockOnly[2], 10);
    else if (clockOnly[3] === '半') mi = 30;
    else if (clockOnly[3]) mi = parseInt(clockOnly[3], 10) || 0;
    if (h >= 0 && h <= 23 && mi >= 0 && mi <= 59) {
      let dueMinutes = anchor.totalDays * 1440 + h * 60 + mi;
      if (dueMinutes <= anchor.totalMinutes) dueMinutes += 1440;
      return { dueTimeStr: formatMinutesToSolaris(dueMinutes, anchor), dueMinutes };
    }
  }
  return null;
}

/**
 * 解析 `stat_data.剧情.约定` 为结构化待履行/已履行/已失约列表
 * @param {Record<string, any> | null} statData
 * @param {string} [anchorTimeStr]
 */
export function parsePlotAppointments(statData, anchorTimeStr = '') {
  const apptObj = statData?.['剧情']?.['约定'];
  if (!apptObj || typeof apptObj !== 'object') return [];
  const baseTime = anchorTimeStr || statData?.['世界']?.['当前时间'] || getCurrentGameTime();
  const results = [];

  for (const [key, rawVal] of Object.entries(apptObj)) {
    const raw = String(rawVal || '').trim();
    if (!raw) continue;
    const statusMatch = raw.match(/约定状态\[([^\]]+)\]/);
    const status = statusMatch ? statusMatch[1].trim() : '待履行';
    const targetMatch = raw.match(/对象[：:]\s*([^|]+)/);
    const timeMatch = raw.match(/时间[：:]\s*([^|]+)/);
    const detailMatch = raw.match(/(?:内容与地点|内容|地点)[：:]\s*([\s\S]+)$/);

    const targetRaw = targetMatch ? targetMatch[1].trim() : key.split('_')[0] || '';
    const timeRaw = timeMatch ? timeMatch[1].trim() : '';
    const detail = detailMatch ? detailMatch[1].trim() : raw;
    const resolvedDue = timeRaw ? resolveCheckpointDueTime(timeRaw, baseTime) : null;

    results.push({
      key,
      status,
      targetRaw,
      timeRaw,
      dueTimeStr: resolvedDue?.dueTimeStr || timeRaw,
      dueMinutes: resolvedDue?.dueMinutes ?? null,
      detail,
      raw,
    });
  }

  return results.sort((a, b) => {
    const pa = a.status === '待履行' ? 0 : 1;
    const pb = b.status === '待履行' ? 0 : 1;
    if (pa !== pb) return pa - pb;
    return (a.dueMinutes ?? Infinity) - (b.dueMinutes ?? Infinity);
  });
}
