/**
 * @file core/image-cache-helpers.js
 * @description 图片缓存的 Blob/DataURL 转换与表情名称归一化匹配助手
 */

import { FEIXUN_DB } from '../data/feixun-db.js';
import { getHostWin } from './host-env.js';

let normEmojiKeyMap = null;
let normEmojiKeyCount = -1;

export function fxInvalidateEmojiKeyIndex() {
  normEmojiKeyMap = null;
}

// 父窗口 fetch / IndexedDB 返回的 Blob 不属于脚本 iframe 的构造器。
export function isBlob(value) {
  const hostBlob = getHostWin()?.Blob;
  return (typeof Blob !== 'undefined' && value instanceof Blob) ||
    (typeof hostBlob === 'function' && value instanceof hostBlob);
}

export async function dataUrlToBlob(dataUrl) {
  if (!dataUrl || typeof dataUrl !== 'string' || !dataUrl.startsWith('data:')) return null;
  const hw = getHostWin();
  const fetchFn = typeof hw?.fetch === 'function' ? hw.fetch.bind(hw) : typeof fetch === 'function' ? fetch : null;
  if (fetchFn) {
    try {
      const res = await fetchFn(dataUrl);
      if (res?.ok && typeof res.blob === 'function') {
        const blob = await res.blob();
        if (isBlob(blob) && blob.size > 0) return blob;
      }
    } catch { /* fallback below when fetch is mocked in tests */ }
  }
  const m = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(dataUrl);
  if (!m || typeof Blob === 'undefined') return null;
  const mime = m[1] || 'image/png';
  if (m[2] && typeof Buffer !== 'undefined') return new Blob([Buffer.from(m[3], 'base64')], { type: mime });
  if (!m[2]) {
    try { return new Blob([decodeURIComponent(m[3])], { type: mime }); } catch { return null; }
  }
  return null;
}

export function readBlobAsDataUrl(blob) {
  if (typeof FileReader === 'undefined' && typeof Buffer !== 'undefined' && typeof blob?.arrayBuffer === 'function') {
    return blob.arrayBuffer().then((ab) => `data:${blob.type || 'application/octet-stream'};base64,${Buffer.from(ab).toString('base64')}`);
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener('load', () => resolve(String(reader.result || '')));
    reader.addEventListener('error', () => reject(reader.error));
    reader.readAsDataURL(blob);
  });
}

export function fxDataUrlToBlobUrl(input) {
  try {
    if (!input) return input;
    if (typeof input === 'string' && input.startsWith('blob:')) return input;
    if (isBlob(input)) {
      const hw = getHostWin();
      const api = typeof hw?.URL?.createObjectURL === 'function' ? hw.URL
        : typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' ? URL : null;
      return api?.createObjectURL(input) || '';
    }
    return input;
  } catch { return input; }
}

const EMOJI_NORM_MAP = {
  'ㄒㄧㄠˇ': '小', 'ㄧㄡˋ': '幼', '，': ', ', '？': '? ', '！': '! ', '：': ': ',
  '；': '; ', '（': '(', '）': ')', '、': ', ', '“': '"', '”': '"',
  '‘': "'", '’': "'", '…': '...', '—': '-', '～': '~',
};

export function fxNormalizeEmojiName(s) {
  return String(s || '')
    .replace(/ㄒㄧㄠˇ|ㄧㄡˋ|[，？！：；（）、“”‘’…—～]/g, (ch) => EMOJI_NORM_MAP[ch])
    .replace(/\s+/g, ' ')
    .trim();
}

function rebuildNormEmojiKeyMap() {
  const keys = Object.keys(FEIXUN_DB.emojis);
  normEmojiKeyMap = new Map();
  for (const k of keys) {
    const nk = fxNormalizeEmojiName(k);
    if (!normEmojiKeyMap.has(nk)) normEmojiKeyMap.set(nk, k);
  }
  normEmojiKeyCount = keys.length;
  return normEmojiKeyMap;
}

export function fxMatchEmojiKey(rawName) {
  if (!rawName) return null;
  if (Object.prototype.hasOwnProperty.call(FEIXUN_DB.emojis, rawName)) return rawName;
  const norm = fxNormalizeEmojiName(rawName);
  if (Object.prototype.hasOwnProperty.call(FEIXUN_DB.emojis, norm)) return norm;
  if (!normEmojiKeyMap) rebuildNormEmojiKeyMap();
  let hit = normEmojiKeyMap.get(norm);
  if (!hit && Object.keys(FEIXUN_DB.emojis).length !== normEmojiKeyCount) {
    hit = rebuildNormEmojiKeyMap().get(norm);
  }
  return hit && Object.prototype.hasOwnProperty.call(FEIXUN_DB.emojis, hit) ? hit : null;
}
