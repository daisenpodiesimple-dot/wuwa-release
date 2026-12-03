/**
 * @file feixun-log-format.js
 * @description 跨模块契约：飞讯写回聊天楼层的纯文本日志格式规范与常量正则（含表情、照片、位置与光晕调色板）
 *
 * 提供方：飞讯主脚本（06-physical-sync / 同步至楼层正文）
 * 消费方：[美化]飞讯记录小手机正则（解析 `$1` 玩家名与 `$2` 记录正文）
 */

/** 匹配单条表情包标签：`[表情: 组-名]` 或 `[表情：组-名]` */
export const FX_EMOJI_TAG_RE = /\[表情[：:]\s*([^\]]+)\]/g;

/** 判断整条消息是否仅由 1 个或多个表情包组成 */
export const FX_EMOJI_ONLY_RE = /^(\[表情[：:][^\]]+\]\s*)+$/;

/** 匹配整条照片标签：`[照片: 画面描述]`、`[照片·拍摄地点: 画面描述]`、`[图片: 画面描述]` */
export const FX_PHOTO_TAG_RE = /^\[(?:照片|图片)(?:[·•]([^\]：:]+))?[：:]\s*([\s\S]+?)\]$/;

/** 匹配整条位置标签：`[位置: 地点名称]`、`[定位: 地点名称]` */
export const FX_LOCATION_TAG_RE = /^\[(?:位置|定位)[：:]\s*([\s\S]+?)\]$/;

/** 匹配引用回复后缀：`发送者 (回复 [#id] 目标「内容」)` */
export const FX_QUOTE_SENDER_RE = /^(.+?)\s+\(回复\s+(?:#?\S+\s+)?(.+?)「([\s\S]*?)」\)$/;

/** 照片氛围光晕调色板（与好友动态同源） */
export const FX_SCENE_PALETTES = [
  ['#1d2a44', '#5b8def', '#93c5fd', '#38bdf8'],
  ['#2f2136', '#f59e0b', '#fb7185', '#f472b6'],
  ['#192f34', '#14b8a6', '#38bdf8', '#22d3ee'],
  ['#26203c', '#8b5cf6', '#c084fc', '#60a5fa'],
  ['#1b2e26', '#22c55e', '#34d399', '#67e8f9'],
  ['#332420', '#fb923c', '#f59e0b', '#fca5a5'],
  ['#1e2738', '#6366f1', '#38bdf8', '#818cf8'],
  ['#31212f', '#ec4899', '#a855f7', '#fb7185'],
  ['#1d2c36', '#0ea5e9', '#2dd4bf', '#93c5fd'],
  ['#2d2822', '#d97706', '#fbbf24', '#f472b6'],
];

/**
 * 稳定字符串哈希（用于照片卡片氛围光晕配色与定位）
 * @param {string} str
 * @returns {number}
 */
export function hashFeixunSceneSeed(str) {
  let h = 2166136261;
  const s = String(str || '');
  for (let i = 0; i < s.length; i++) {
    h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  }
  return h >>> 0;
}

/**
 * 生成氛围照片卡 CSS 自定义属性串
 * @param {string} seedKey
 * @returns {string}
 */
export function buildFeixunSceneStyleVars(seedKey) {
  const seed = hashFeixunSceneSeed(seedKey);
  const pal = FX_SCENE_PALETTES[seed % FX_SCENE_PALETTES.length];
  const x1 = 15 + (seed % 30);
  const y1 = 16 + ((seed >>> 5) % 28);
  const x2 = 62 + ((seed >>> 10) % 28);
  const y2 = 58 + ((seed >>> 15) % 30);
  const x3 = 34 + ((seed >>> 20) % 34);
  const y3 = 38 + ((seed >>> 24) % 30);
  return (
    `--sc-base:${pal[0]};--sc-c1:${pal[1]};--sc-c2:${pal[2]};--sc-c3:${pal[3]};` +
    `--sc-x1:${x1}%;--sc-y1:${y1}%;--sc-x2:${x2}%;--sc-y2:${y2}%;--sc-x3:${x3}%;--sc-y3:${y3}%;`
  );
}

/**
 * 清理消息中的残余 `<emoji>` 包装标签
 * @param {string} rawContent
 * @returns {string}
 */
export function cleanFeixunMessageText(rawContent) {
  return String(rawContent || '').replace(/<\/?emoji>/g, '').trim();
}

/**
 * 序列化标准照片纯文本标记（供日志、AI 上下文、世界书、楼层正则共享）
 * @param {string} desc
 * @param {string} [place]
 * @returns {string}
 */
export function formatFeixunPhotoTag(desc, place = '') {
  const d = String(desc || '').replace(/\s+/g, ' ').trim();
  const p = String(place || '').replace(/[\[\]·•：:\s]+/g, ' ').trim();
  if (p) return `[照片·${p}: ${d || '一张随手拍下的照片'}]`;
  return `[照片: ${d || '一张随手拍下的照片'}]`;
}

/**
 * 解析照片纯文本标记，若非照片消息则返回 null
 * @param {string} rawContent
 * @returns {{ desc: string, place: string } | null}
 */
export function parseFeixunPhotoTag(rawContent) {
  const clean = cleanFeixunMessageText(rawContent);
  const m = FX_PHOTO_TAG_RE.exec(clean);
  if (!m) return null;
  const place = String(m[1] || '').trim();
  const desc = String(m[2] || '').trim();
  if (!desc) return null;
  return { desc, place };
}

/**
 * 序列化标准位置纯文本标记
 * @param {string} place
 * @returns {string}
 */
export function formatFeixunLocationTag(place) {
  const p = String(place || '').replace(/\s+/g, ' ').trim();
  return `[位置: ${p}]`;
}

/**
 * 解析位置纯文本标记，若非位置消息则返回 null
 * @param {string} rawContent
 * @returns {{ place: string } | null}
 */
export function parseFeixunLocationTag(rawContent) {
  const clean = cleanFeixunMessageText(rawContent);
  const m = FX_LOCATION_TAG_RE.exec(clean);
  if (!m) return null;
  const place = String(m[1] || '').trim();
  if (!place) return null;
  return { place };
}
