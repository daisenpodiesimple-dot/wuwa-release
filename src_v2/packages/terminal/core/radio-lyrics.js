/**
 * @file radio-lyrics.js
 * @description 先约电台 LRC 歌词解析器、演职员表识别、40 条 LRU 缓存、O(1) 递增行定位与下曲预取
 */

import { RADIO_EMBEDDED_LYRICS } from '../data/radio-curated-catalog.js';
import { getRadioConfig } from './radio-config.js';
import { fetchText } from './services/http-cache.js';
import { openIdbStore, TERMINAL_IDB_STORES } from './services/idb-kit.js';
import { getAlternateAssetUrl, resolveAssetUrl } from './radio-utils.js';

const MAX_CACHE = 40;
const LYRIC_IDB_PREFIX = 'lrc_v1:';
const TIME_TAG_RE = /\[(-?\d{1,3}):(\d{2})(?:\.(\d{1,3}))?\]/g;

const CREDIT_KEYWORD_START_RE = new RegExp(
  '^(?:' +
    '作词|作曲(?:及编曲)?|编曲|演唱|制作(?:人|团队|统筹|公司)?|出品|监制|音乐监制|音乐总监|音乐制作(?:人|公司)?|音乐出品|音乐统筹|配乐监督|音频编辑|人声编辑|人声后期修音|人声修音|人声特效采样|人声采样录音棚|人声录音(?:统筹)?|器乐录音|混音师?|母带(?:工程|工程师)?|录音(?:师|棚|监督|监制|承办人|工程师)?|乐团(?:录音棚|录音师)?|乐器(?:独奏)?|弦乐(?:录制|编写|团(?:指挥)?)?|木管录制|和声(?:编写|录音棚|录音师|演唱)?|和音(?:编写)?|伴唱|配唱(?:制作人?)?|配器|民乐(?:编写|演奏|录音)?|木管|木吉他(?:演奏)?|吉他(?:编写)?|贝斯|鼓|管乐|管弦|钢琴|二胡|古琴|琵琶|笛箫|古筝|鲁特琴|合唱团?|女和音|男和音|背景和声|民族和声|版权|特别呈现|特别鸣谢|文学顾问|辅助监督|联合制作|联合出品|企划统筹|项目执行|商务统筹|项目监制|器乐|词曲|谱务|助理(?:母带工程师)?|指挥|承办人|副歌选段|飞行雪绒粉丝合音团|' +
    '作詞|編曲|音楽(?:監督)?|音声|アレンジ|オーケストレーション|ギター|コーラス|ストリングス|ドラム|ピアノ|プロダクション|プロデューサー|ベース|ボーカル|マスタリング|ミキシング|ミックス|レコーディング|背景ボーカル|管楽器|合唱指導|' +
    '제작|작곡|작사|편곡|보컬|음악|믹싱|마스터링|믹스|기타|드럼|코러스|합창단|바이올린|베이스|관악기|오케스트레이터|프로듀서|' +
    'Songwriter|Song|Lyricist|Lyrics|Lyricsist|Arrangement|Arranger|Orchestrator|Orchestral Arranger|Composer|Composed|Producer|Production|Executive Producer|Vocalist|Vocal|Back(?:ing)? Vocal(?:s)?|Background Vox|Choir|Chorus|Chinese Opera|Yue Opera|Haicaiqiang|Acoustic Guitar|Electric Guitar|E-Guitar|Guitar|Guitars|Bass|Bassoon|Drum|Drums|Percussions?|Piano|Strings?|String Orchestra|(?:1st|2nd)\\s+Violin|Violin|Viola|Cello|Trumpet|Trombone|French Horn|Oboe|Clarinet|Cor Anglais|Saxophone|Winds|Synth|Erhu|Guqin|Guzheng|Pipa|Dizi|DiXiao|Dadi|Hulusi|Handpan|Tabla|Bansuri|Armenian Duduk|Hammered Dulcimer|Mixed|Mix\\/Mastering|Mixing|Mastered|Mastering|Recorded|Recording|Instrumental Recording|Engineered|Digital Edited|Editi?ng Engineer|Audio Editor|Contractor|Music Coordinator|Music Publisher|Music Supervisor|Music Supervisors|Music Producer|Performed|Words & Music|Score' +
  ')(?:$|\\s|\\/|&|（|\\(|[A-Z])',
  'i'
);

const CREDIT_BY_RE =
  /^(?:Song|Lyrics|Composed|Arranged|Arrangement|Mixed|Mastered|Recorded|Engineered|Performed|Produced)\s+by\b/i;

const CREDIT_SPACE_RE =
  /^(?:作词|作曲|编曲|演唱|制作人?|出品|监制|混音|母带|录音)(?:\s*\/\s*(?:作词|作曲|编曲|演唱|制作人?|出品|监制|混音|母带|录音)){0,3}\s+[^，。！？,.!?]{1,40}$/;

function isCreditLine(text, time) {
  const s = String(text || '').trim();
  if (!s) return false;
  const colonMatch = s.match(/^([^:：\r\n]{1,72})[:：]/);
  if (colonMatch && CREDIT_KEYWORD_START_RE.test(colonMatch[1].trim())) return true;
  if (CREDIT_BY_RE.test(s) || CREDIT_SPACE_RE.test(s)) return true;
  if (time <= 0.05 && (/鸣潮先约电台|先约电台/.test(s) || /^梦枢心相由心生/.test(s))) {
    return true;
  }
  return false;
}

function unwrapLineJson(rawBody) {
  const s = String(rawBody || '').trim();
  if (s.charCodeAt(0) === 123 && s.includes('"c"')) {
    try {
      const obj = JSON.parse(s);
      if (Array.isArray(obj?.c)) {
        return obj.c.map((part) => String(part?.tx || '')).join('').trim();
      }
    } catch {
      /* treat as plain text */
    }
  }
  return s;
}

const isLikelyZhTranslation = (s) => /[\u4e00-\u9fff]/.test(s) && !/[\u3040-\u30ff\uac00-\ud7af]/.test(s) && !/[A-Za-z]{4,}/.test(s);
const isLikelyForeignOriginal = (s) => /[\u3040-\u30ff\uac00-\ud7af]/.test(s) || (/[A-Za-z]{3,}/.test(s) && !/[\u4e00-\u9fff]/.test(s));
const INSTRUMENTAL_PLACEHOLDER_RE = /^[\[\(（【]?\s*(?:纯音乐[，,\s]*请欣赏|pure\s*music(?:\s*,?\s*please\s*enjoy)?)\s*[\]\)）】]?[!！。.\s]*$/i;

export function isInstrumentalPlaceholder(text) {
  const s = String(text || '').trim();
  return !s || INSTRUMENTAL_PLACEHOLDER_RE.test(s);
}

export function hasRealLyrics(lines) {
  return Array.isArray(lines) && lines.some((l) => Boolean(l && !l.isCredit && l.text && !isInstrumentalPlaceholder(l.text)));
}

export function parseLrc(rawText) {
  if (!rawText || typeof rawText !== 'string') return [];
  const rawLines = rawText.split(/\r?\n/);
  const entries = [];

  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();
    if (!trimmed || !trimmed.includes('[')) continue;

    const times = [];
    let match;
    TIME_TAG_RE.lastIndex = 0;
    while ((match = TIME_TAG_RE.exec(trimmed)) !== null) {
      const neg = match[1].charCodeAt(0) === 45;
      const min = Math.abs(parseInt(match[1], 10));
      const sec = parseInt(match[2], 10);
      const fracStr = match[3];
      const frac = fracStr
        ? parseInt(fracStr, 10) / (fracStr.length === 3 ? 1000 : fracStr.length === 2 ? 100 : 10)
        : 0;
      const rawSeconds = min * 60 + sec + frac;
      times.push(neg ? -rawSeconds : rawSeconds);
    }

    if (!times.length) continue;
    const text = unwrapLineJson(trimmed.replace(TIME_TAG_RE, '').trim());
    if (isInstrumentalPlaceholder(text)) continue;

    for (const rawSec of times) {
      const isNegative = rawSec < 0;
      const time = isNegative ? 0 : rawSec;
      const isCredit = isNegative || isCreditLine(text, time);
      entries.push({ time, text, isCredit });
    }
  }

  entries.sort((a, b) => a.time - b.time);

  // 合并自带同时间戳双语行的极个别曲目（如 23_021），确保原文为主(text)、译文为副(subText)
  const merged = [];
  let lastVocal = null;
  for (const item of entries) {
    if (item.isCredit) {
      merged.push(item);
      continue;
    }
    if (lastVocal && Math.abs(lastVocal.time - item.time) < 0.05) {
      if (isLikelyZhTranslation(lastVocal.text) && isLikelyForeignOriginal(item.text)) {
        const prevZh = lastVocal.text;
        lastVocal.text = item.text;
        lastVocal.subText = lastVocal.subText ? `${prevZh} · ${lastVocal.subText}` : prevZh;
      } else {
        lastVocal.subText = lastVocal.subText ? `${lastVocal.subText} · ${item.text}` : item.text;
      }
    } else {
      lastVocal = item;
      merged.push(item);
    }
  }
  return merged;
}

function createFastLyricLocator() {
  let lastLines = null;
  let lastLen = 0;
  let lastIdx = -1;

  function reset() {
    lastLines = null;
    lastLen = 0;
    lastIdx = -1;
  }

  function findActiveIndex(lines, currentTime) {
    if (!lines || !lines.length) {
      reset();
      return -1;
    }
    const n = lines.length;
    const t = (Number.isFinite(currentTime) ? currentTime : 0) + 0.12;
    let lo = 0;
    let hi = n - 1;
    let ans = -1;

    // 播放态单调递增 O(1) 快速命中（含相邻跨行与重复查询），跳转/回退无缝回落二分
    if (lines === lastLines && n === lastLen && lastIdx >= -1 && lastIdx < n) {
      const idx = lastIdx;
      if (idx === -1) {
        if (lines[0].time > t) return -1;
        let k = 0;
        while (k + 1 < n && lines[k + 1].time <= t && k < 3) k++;
        if (k + 1 >= n || lines[k + 1].time > t) { lastIdx = k; return k; }
        lo = k;
        ans = k;
      } else if (lines[idx].time <= t) {
        if (idx + 1 >= n || lines[idx + 1].time > t) return idx;
        let k = idx + 1;
        while (k + 1 < n && lines[k + 1].time <= t && k - idx < 4) k++;
        if (k + 1 >= n || lines[k + 1].time > t) { lastIdx = k; return k; }
        lo = k;
        ans = k;
      } else {
        if (idx === 0) { lastIdx = -1; return -1; }
        if (lines[idx - 1].time <= t) { lastIdx = idx - 1; return idx - 1; }
        hi = idx - 1;
      }
    }

    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (lines[mid].time <= t) {
        ans = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    lastLines = lines;
    lastLen = n;
    lastIdx = ans;
    return ans;
  }

  return { findActiveIndex, reset };
}

const defaultLocator = createFastLyricLocator();
export const findActiveIndex = defaultLocator.findActiveIndex;

export function createLyricsManager(opts = {}) {
  const cache = new Map();
  const inflightByTrackId = new Map();
  const locator = createFastLyricLocator();
  let cacheGen = 0;
  const resolveUrl = typeof opts.resolveUrl === 'function' ? opts.resolveUrl : resolveAssetUrl;
  const getAltUrl = typeof opts.getAlternateUrl === 'function' ? opts.getAlternateUrl : typeof opts.getAltUrl === 'function' ? opts.getAltUrl : getAlternateAssetUrl;
  const getEmbedded = typeof opts.getEmbeddedLyrics === 'function' ? opts.getEmbeddedLyrics : (trackId) => RADIO_EMBEDDED_LYRICS?.[trackId] || '';
  const isRemoteActive = typeof opts.isRemoteActive === 'function' ? opts.isRemoteActive : () => getRadioConfig().mediaSource !== 'local';
  const lyricStore = opts.useIdb === false ? null : (opts.idbStore || openIdbStore(TERMINAL_IDB_STORES.RADIO_CATALOG));

  async function readIdbLyric(track) {
    if (!lyricStore || !track?.id) return '';
    try {
      const val = await lyricStore.get(`${LYRIC_IDB_PREFIX}${track.id}`);
      if (typeof val === 'string') return val;
      if (val && typeof val === 'object' && typeof val.text === 'string') {
        return val.path && track.lyrics && val.path !== String(track.lyrics) ? '' : val.text;
      }
      return '';
    } catch { return ''; }
  }

  async function writeIdbLyric(track, raw) {
    if (!lyricStore || !track?.id || !raw) return;
    try {
      await lyricStore.put(`${LYRIC_IDB_PREFIX}${track.id}`, { text: raw, path: String(track.lyrics || ''), ts: Date.now() });
    } catch { /* ignore */ }
  }

  function getCached(trackId) {
    if (!cache.has(trackId)) return null;
    const val = cache.get(trackId);
    cache.delete(trackId);
    cache.set(trackId, val);
    return val;
  }

  function setCached(trackId, lines) {
    if (cache.has(trackId)) cache.delete(trackId);
    else if (cache.size >= MAX_CACHE) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) cache.delete(oldest);
    }
    cache.set(trackId, lines);
  }

  async function fetchLrcText(url) {
    try {
      return (await fetchText(url, { timeoutMs: 5000 })) || '';
    } catch {
      return '';
    }
  }

  function finalizeParsed(trackId, raw, gen = cacheGen) {
    const parsed = parseLrc(raw);
    const valid = hasRealLyrics(parsed) ? parsed : [];
    if (gen === cacheGen) setCached(trackId, valid);
    return valid;
  }

  async function loadTrackLyrics(track, overrideResolveUrl) {
    if (!track || !track.hasLyrics || !track.lyrics) return [];
    const hit = getCached(track.id);
    if (hit) return hit;
    if (inflightByTrackId.has(track.id)) {
      return inflightByTrackId.get(track.id);
    }

    const gen = cacheGen;
    const task = (async () => {
      const resolver = typeof overrideResolveUrl === 'function' ? overrideResolveUrl : resolveUrl;
      const embeddedRaw = getEmbedded(track.id);
      const remoteOn = Boolean(isRemoteActive());

      if (!remoteOn && embeddedRaw) {
        return finalizeParsed(track.id, embeddedRaw, gen);
      }

      const idbRaw = await readIdbLyric(track);
      if (idbRaw) {
        const idbLines = parseLrc(idbRaw);
        if (hasRealLyrics(idbLines)) {
          if (gen === cacheGen) setCached(track.id, idbLines);
          return idbLines;
        }
      }

      const primaryUrl = resolver(track.lyrics);
      const candidates = [primaryUrl].filter(Boolean);
      const altUrl = getAltUrl(primaryUrl, track.lyrics);
      if (altUrl) candidates.push(altUrl);

      for (const url of candidates) {
        const raw = await fetchLrcText(url);
        if (raw) {
          const lines = finalizeParsed(track.id, raw, gen);
          if (lines.length > 0 && gen === cacheGen) await writeIdbLyric(track, raw);
          return lines;
        }
      }

      if (embeddedRaw) {
        return finalizeParsed(track.id, embeddedRaw, gen);
      }
      return [];
    })();

    inflightByTrackId.set(track.id, task);
    try {
      return await task;
    } finally {
      if (inflightByTrackId.get(track.id) === task) {
        inflightByTrackId.delete(track.id);
      }
    }
  }

  function prefetchTrackLyrics(track, overrideResolveUrl) {
    if (!track || !track.hasLyrics || !track.lyrics || cache.has(track.id) || inflightByTrackId.has(track.id)) return;
    loadTrackLyrics(track, overrideResolveUrl).catch(() => {});
  }

  function findVocalCountdown(lines, currentTime) {
    if (!lines || !lines.length) return null;
    const activeIdx = locator.findActiveIndex(lines, currentTime);
    let nextIdx = -1;
    for (let i = Math.max(0, activeIdx + 1); i < lines.length; i++) {
      if (!lines[i].isCredit) { nextIdx = i; break; }
    }
    if (nextIdx < 0) return null;

    let prevVocalIdx = -1;
    for (let i = activeIdx; i >= 0; i--) {
      if (!lines[i].isCredit) { prevVocalIdx = i; break; }
    }

    let gapStart = 0;
    let minCountdown = 5.0;
    if (prevVocalIdx >= 0) {
      const gap = lines[nextIdx].time - lines[prevVocalIdx].time;
      if (gap < 13.0) return null;
      const prevLen = String(lines[prevVocalIdx].text || '').trim().length;
      const estSingDur = Math.max(4.8, Math.min(7.5, 3.2 + prevLen * 0.09));
      gapStart = lines[prevVocalIdx].time + estSingDur;
      minCountdown = 5.5;
    }
    const countdownLen = lines[nextIdx].time - gapStart;
    if (countdownLen < minCountdown || currentTime < gapStart || currentTime >= lines[nextIdx].time) {
      return null;
    }
    const progress = Math.max(0, Math.min(1, (currentTime - gapStart) / countdownLen));
    return { targetIdx: nextIdx, progress };
  }

  return {
    parseLrc,
    hasRealLyrics,
    isInstrumentalPlaceholder,
    loadTrackLyrics,
    prefetchTrackLyrics,
    findActiveIndex: locator.findActiveIndex,
    findVocalCountdown,
    clearCache: () => { cacheGen++; cache.clear(); inflightByTrackId.clear(); locator.reset(); },
  };
}
