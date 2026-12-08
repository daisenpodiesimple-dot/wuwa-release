/**
 * @file time-kit.js
 * @description 索拉里斯历法统一解析、分钟偏移、简短时间格式化、气泡分隔判定与跨天 Key 工具
 */

export const SOLARIS_TIME_REGEX = /^(?:新历|第)\d+年\s*\d+月\d+日/;
export const SOLARIS_MONTH_DAYS = Object.freeze([0, 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]);
export const SOLARIS_WEEKDAYS = Object.freeze(['周日', '周一', '周二', '周三', '周四', '周五', '周六']);

/**
 * 校验字符串是否符合索拉里斯历法日期前缀（如 `新历624年 3月12日` 或 `第1年 3月12日`）
 * @param {unknown} timeStr
 * @returns {boolean}
 */
export function validateSolarisTime(timeStr) {
  return typeof timeStr === 'string' && SOLARIS_TIME_REGEX.test(timeStr.trim());
}

/**
 * 解析索拉里斯历法时间字符串为结构化字段与总分钟数
 * @param {unknown} timeStr
 * @returns {{
 *   era: string,
 *   year: number,
 *   month: number,
 *   day: number,
 *   weekday: string,
 *   hasClock: boolean,
 *   hour: number,
 *   minute: number,
 *   hhmm: string,
 *   totalDays: number,
 *   totalMinutes: number,
 *   raw: string,
 * } | null}
 */
export function parseSolarisTime(timeStr) {
  if (!validateSolarisTime(timeStr)) return null;
  const s = String(timeStr).trim();
  const m = s.match(
    /^(新历|第)(\d+)年\s*(\d+)月(\d+)日(?:\s*(?:周|星期)([一二三四五六日天]))?(?:\s*(\d{1,2}):(\d{2}))?/
  );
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
  for (let i = 1; i < month; i++) dayOfYear += SOLARIS_MONTH_DAYS[i];
  const totalDays = (year - 1) * 365 + dayOfYear;
  const totalMinutes = totalDays * 1440 + hour * 60 + minute;
  const hhmm = hasClock
    ? `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
    : '';
  return {
    era,
    year,
    month,
    day,
    weekday,
    hasClock,
    hour,
    minute,
    hhmm,
    totalDays,
    totalMinutes,
    raw: s,
  };
}

/**
 * 格式化相对当前游戏时间的简短显示（如 `14:30` / `2天前 14:30` / `3月12日 14:30`）
 * @param {ReturnType<typeof parseSolarisTime>} parsed
 * @param {ReturnType<typeof parseSolarisTime>} [nowParsed]
 * @returns {string}
 */
export function formatSolarisShortTime(parsed, nowParsed = null) {
  if (!parsed) return '';
  const clockPart = parsed.hhmm ? ` ${parsed.hhmm}` : '';
  if (nowParsed) {
    const diffDays = nowParsed.totalDays - parsed.totalDays;
    if (diffDays === 0) return parsed.hhmm || `${parsed.month}月${parsed.day}日`;
    if (diffDays >= 1 && diffDays <= 6) return `${diffDays}天前${clockPart}`;
    if (parsed.year === nowParsed.year && diffDays > 6) {
      return `${parsed.month}月${parsed.day}日${clockPart}`;
    }
  }
  return `${parsed.era || '新历'}${parsed.year}年 ${parsed.month}月${parsed.day}日${clockPart}`;
}

/**
 * 对索拉里斯时间字符串做带符号分钟偏移（正数向后推进，负数向前推算，保留原纪元前缀与星期）
 * @param {string} baseTimeStr
 * @param {number} deltaMinutes
 * @returns {string}
 */
export function shiftGameTimeMinutes(baseTimeStr, deltaMinutes) {
  if (!deltaMinutes) return baseTimeStr;
  const p = parseSolarisTime(baseTimeStr);
  if (!p) return baseTimeStr;
  const baseYear = 2000 + (p.year % 400);
  const orig = new Date(baseYear, p.month - 1, p.day, p.hour, p.minute);
  const d = new Date(orig.getTime() + deltaMinutes * 60000);
  const dayDelta = Math.round(
    (Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) -
      Date.UTC(orig.getFullYear(), orig.getMonth(), orig.getDate())) /
      86400000
  );
  const outYear = p.year + (d.getFullYear() - baseYear);
  const origWdMatch = String(baseTimeStr || '').match(/周[日一二三四五六]/);
  const origWdIdx = origWdMatch ? SOLARIS_WEEKDAYS.indexOf(origWdMatch[0]) : -1;
  const wd =
    origWdIdx >= 0
      ? SOLARIS_WEEKDAYS[((origWdIdx + dayDelta) % 7 + 7) % 7]
      : SOLARIS_WEEKDAYS[d.getDay()] || '';
  const isOrdinalEra = String(baseTimeStr || '').trim().startsWith('第');
  const useOrdinalEra = isOrdinalEra && outYear > 623;
  const eraPrefix = useOrdinalEra ? '第' : '新历';
  const displayYear = useOrdinalEra ? outYear - 623 : Math.max(0, outYear);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${eraPrefix}${displayYear}年 ${d.getMonth() + 1}月${d.getDate()}日 ${wd} ${hh}:${mm}`;
}

/**
 * 向前倒推指定正数分钟（用于动态/论坛发帖时间错峰，`minusMinutes <= 0` 时原样返回）
 * @param {string} baseTimeStr
 * @param {number} minusMinutes
 * @returns {string}
 */
export function subtractGameTimeMinutes(baseTimeStr, minusMinutes) {
  if (!minusMinutes || minusMinutes <= 0) return baseTimeStr;
  return shiftGameTimeMinutes(baseTimeStr, -Math.abs(minusMinutes));
}

/**
 * 判定飞讯消息流中是否需要插入居中时间分隔条
 * @param {ReturnType<typeof parseSolarisTime>} lastShownParsed
 * @param {ReturnType<typeof parseSolarisTime>} prevParsed
 * @param {ReturnType<typeof parseSolarisTime>} curParsed
 * @param {number} msgsSinceDivider
 * @returns {boolean}
 */
export function shouldShowTimeDivider(
  lastShownParsed,
  prevParsed,
  curParsed,
  msgsSinceDivider
) {
  if (!curParsed) return false;
  if (!lastShownParsed || !prevParsed) return true;
  if (
    lastShownParsed.totalDays !== curParsed.totalDays ||
    prevParsed.totalDays !== curParsed.totalDays
  ) {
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
 * 根据游戏时间生成用于每日额度/可用性缓存的稳定日期键（与正文楼层彻底解耦）
 * @param {unknown} gameTimeStr
 * @param {unknown} [fallbackTimeStr='']
 * @returns {string}
 */
export function getSolarisDayKey(gameTimeStr, fallbackTimeStr = '') {
  const raw = String(gameTimeStr || fallbackTimeStr || '').trim();
  const parsed = parseSolarisTime(raw);
  if (parsed) {
    return `${parsed.era || '新历'}${parsed.year}-${parsed.month}-${parsed.day}`;
  }
  const head = raw.split(/\s+/)[0];
  return head || 'default_day';
}

/**
 * 生成紧凑账单时间标签（如 `3月12日 14:30`）
 * @param {unknown} gameTimeStr
 * @param {unknown} [fallbackTimeStr='']
 * @returns {string}
 */
export function formatSolarisCompactTime(gameTimeStr, fallbackTimeStr = '') {
  const s = String(gameTimeStr || fallbackTimeStr || '').trim();
  const m = s.match(/(\d+月\d+日).*?(\d{1,2}:\d{2})/);
  if (m) return `${m[1]} ${m[2]}`;
  return s.slice(0, 18) || '近期';
}
