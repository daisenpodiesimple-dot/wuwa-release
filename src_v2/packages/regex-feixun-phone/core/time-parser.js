/**
 * @file time-parser.js
 * @description 索拉里斯游戏内时间解析、相对简短时间格式化与居中时间分隔条判定
 *              （100% 等价复刻正式版与飞讯本体 05-time-quote.js 规则）
 */

import { getFeixunAssets } from '../../../shared/contracts/feixun-assets.js';

const FX_MONTH_DAYS = [0, 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const GAME_TIME_RE = /^(新历|第)(\d+)年\s*(\d+)月(\d+)日(?:\s*(?:周|星期)([一二三四五六日天]))?(?:\s*(\d{1,2}):(\d{2}))?/;

/**
 * 解析索拉里斯时间字符串，如 "新历624年 5月12日 周三 14:30"（同时兼容旧存档 "第1年 ..."）
 * @param {string} timeStr
 */
export function parseGameTime(timeStr) {
  if (typeof timeStr !== 'string') return null;
  const s = timeStr.trim();
  const m = s.match(GAME_TIME_RE);
  if (!m) return null;

  const rawEra = m[1];
  const rawYear = parseInt(m[2], 10);
  const era = rawEra === '第' ? '新历' : rawEra;
  const year = rawEra === '第' ? 623 + rawYear : rawYear;
  const month = parseInt(m[3], 10);
  const day = parseInt(m[4], 10);
  const weekday = m[5] || '';
  const hasClock = m[6] !== undefined && m[7] !== undefined;
  const hour = hasClock ? parseInt(m[6], 10) : 0;
  const minute = hasClock ? parseInt(m[7], 10) : 0;

  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) {
    return null;
  }

  let dayOfYear = day;
  for (let i = 1; i < month; i++) {
    dayOfYear += FX_MONTH_DAYS[i];
  }
  const totalDays = (year - 1) * 365 + dayOfYear;
  const totalMinutes = totalDays * 1440 + hour * 60 + minute;
  const hhmm = hasClock ? `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}` : '';

  return { era, year, month, day, weekday, hasClock, hour, minute, hhmm, totalDays, totalMinutes, raw: s };
}

/**
 * 将解析后的时间格式化为简短展示文案（当天 HH:mm / N天前 / 同年月/日 / 跨年完整）
 * @param {ReturnType<typeof parseGameTime>} parsed
 * @param {ReturnType<typeof parseGameTime>} nowParsed
 * @returns {string}
 */
export function formatShortGameTime(parsed, nowParsed) {
  if (!parsed) return '';
  const clockPart = parsed.hhmm ? ` ${parsed.hhmm}` : '';
  if (nowParsed) {
    const diffDays = nowParsed.totalDays - parsed.totalDays;
    if (diffDays === 0) return parsed.hhmm || `${parsed.month}月${parsed.day}日`;
    if (diffDays >= 1 && diffDays <= 6) return `${diffDays}天前${clockPart}`;
    if (parsed.year === nowParsed.year && diffDays > 6) return `${parsed.month}月${parsed.day}日${clockPart}`;
  }
  return `${parsed.era || '新历'}${parsed.year}年 ${parsed.month}月${parsed.day}日${clockPart}`;
}

/**
 * 判定当前消息前是否应插入居中时间分隔胶囊
 * @param {ReturnType<typeof parseGameTime>} lastShownParsed
 * @param {ReturnType<typeof parseGameTime>} prevParsed
 * @param {ReturnType<typeof parseGameTime>} curParsed
 * @param {number} msgsSinceDivider
 * @returns {boolean}
 */
export function shouldShowTimeDivider(lastShownParsed, prevParsed, curParsed, msgsSinceDivider) {
  if (!curParsed) return false;
  if (!lastShownParsed || !prevParsed) return true;
  if (lastShownParsed.totalDays !== curParsed.totalDays || prevParsed.totalDays !== curParsed.totalDays) {
    return true;
  }
  if (!prevParsed.hasClock || !curParsed.hasClock || !lastShownParsed.hasClock) {
    return prevParsed.raw !== curParsed.raw;
  }
  const stepDiff = Math.abs(curParsed.totalMinutes - prevParsed.totalMinutes);
  if (stepDiff >= 3) return true;
  const anchorDiff = Math.abs(curParsed.totalMinutes - lastShownParsed.totalMinutes);
  if (anchorDiff >= 5 && msgsSinceDivider >= 3) return true;
  if (msgsSinceDivider >= 16) return true;
  return false;
}

/**
 * 获取参考“当前游戏时间”（优先读取飞讯主脚本当前时间，回退会话末条消息时间）
 * @param {string} fallbackTimeStr
 */
export function getNowGameParsed(fallbackTimeStr) {
  const assets = getFeixunAssets();
  if (assets && typeof assets.getCurrentGameTime === 'function') {
    try {
      const cur = parseGameTime(assets.getCurrentGameTime());
      if (cur) return cur;
    } catch {
      // 忽略异常回退
    }
  }
  return parseGameTime(fallbackTimeStr || '');
}
