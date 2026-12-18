/**
 * @file radio-auto-bgm-helpers.js
 * @description 先约电台自动配乐辅助模块：上下文采集、曲库索引合并、提示词装配与 `fx_radio_auto_state` 持久化
 */

import { RADIO_AUTO_BGM_SYSTEM_PROMPT, buildAutoBgmUserPrompt, cleanDialogueFloorText, extractCompactSceneContext } from '../data/radio-auto-bgm-prompt.js';
import { apiGetChatMessages, apiGetLastMessageId, apiGetVariables } from './host-env.js';
import { fxTailNoise, fxThinkingMessages, getFeixunFrontPrompts } from './ai-generate.js';
import { readMvuSnapshot } from './services/mvu-bridge.js';
import { createChatVarRepo } from './services/store-kit.js';
import { fnv1aHex } from './services/text-id-kit.js';

export const RADIO_AUTO_STATE_KEY = 'fx_radio_auto_state';
export const MAX_RECENT_FLOORS = 2;
export const MAX_RECENT_TRACK_MEMORY = 8;

/** 归一化自动配乐会话状态 */
export function normalizeRadioAutoState(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const turns = Number(s.turnsSinceLastPick);
  const floorId = Number(s.lastSeenFloorId);
  const cooldown = Number(s.manualCooldownTurnsLeft);
  return {
    turnsSinceLastPick: Number.isFinite(turns) && turns >= 0 ? Math.trunc(turns) : 0,
    lastSeenFloorId: Number.isFinite(floorId) ? Math.trunc(floorId) : -1,
    lastHandledSig: typeof s.lastHandledSig === 'string' ? s.lastHandledSig : '',
    lastPickedTrackId: typeof s.lastPickedTrackId === 'string' ? s.lastPickedTrackId : '',
    recentTrackIds: Array.isArray(s.recentTrackIds)
      ? s.recentTrackIds.map((id) => String(id || '').trim()).filter(Boolean).slice(0, MAX_RECENT_TRACK_MEMORY)
      : [],
    manualCooldownTurnsLeft: Number.isFinite(cooldown) && cooldown >= 0 ? Math.trunc(cooldown) : 0,
  };
}

const radioAutoStateRepo = createChatVarRepo(RADIO_AUTO_STATE_KEY, () => normalizeRadioAutoState(null), {
  domain: 'radio_auto_bgm',
  normalize: normalizeRadioAutoState,
});

/** 读取当前聊天已持久化的自动配乐去重状态（未初始化返回 null） */
export function readPersistedRadioAutoState() {
  try {
    const raw = apiGetVariables({ type: 'chat' })?.[RADIO_AUTO_STATE_KEY];
    if (!raw || typeof raw !== 'object') return null;
    return radioAutoStateRepo.read();
  } catch {
    return null;
  }
}

/** 写入当前聊天自动配乐去重状态至 `fx_radio_auto_state` */
export async function writePersistedRadioAutoState(state) {
  try {
    await radioAutoStateRepo.write(state);
  } catch {
    /* ignore variable store unavailability in isolated tests */
  }
}

export function isPlaceholderMessage(text) {
  const s = String(text || '').trim();
  if (!s) return true;
  if (s.includes('\u3010\u9e23\u6f6e\u5c01\u9762\u3011')) return true;
  if (s.includes('[\u89d2\u8272\u521b\u5efa\u4e0e\u6545\u4e8b\u5f00\u573a]')) return true;
  return false;
}

export function quickTextFingerprint(text) {
  const s = String(text || '');
  return `${s.length}_${fnv1aHex(s)}`;
}

export const pickArr = (a, b, fb = []) => (Array.isArray(a) && a.length ? a : (Array.isArray(b) && b.length ? b : fb));

export function collectRecentDialogueFloors(ctx = {}) {
  const maxCharsPerFloor = Number(ctx.maxCharsPerFloor) || 1000;
  if (Array.isArray(ctx.recentFloors)) {
    return ctx.recentFloors.slice(-MAX_RECENT_FLOORS).map((f, idx) => ({
      id: f?.id ?? idx,
      role: f?.role === 'user' ? 'user' : 'assistant',
      name: f?.name || (f?.role === 'user' ? '玩家' : '角色'),
      text: cleanDialogueFloorText(f?.text ?? f?.message ?? '', maxCharsPerFloor),
    })).filter((f) => f.text);
  }
  const lastId = Number.isFinite(ctx.floorId) ? ctx.floorId : apiGetLastMessageId();
  if (!Number.isFinite(lastId) || lastId < 0) return [];
  const opts = { role: 'all', hide_state: 'all', include_swipes: false };
  const collected = [];
  for (let id = lastId; id >= 0 && collected.length < MAX_RECENT_FLOORS; id--) {
    try {
      const m = apiGetChatMessages(id, opts)?.[0];
      if (!m || m.data?.is_feixun_record || m.is_system) continue;
      if (m.role !== 'user' && m.role !== 'assistant') continue;
      if (isPlaceholderMessage(m.message)) continue;
      const cleaned = cleanDialogueFloorText(m.message, maxCharsPerFloor);
      if (!cleaned) continue;
      collected.push({ id: m.message_id ?? id, role: m.role, name: m.name || (m.role === 'user' ? '玩家' : '角色'), text: cleaned });
    } catch { /* ignore message read failure */ }
  }
  return collected.reverse();
}

export function resolveSceneStatData(ctx = {}) {
  if (ctx.statData && typeof ctx.statData === 'object') return ctx.statData;
  if (ctx.mvuData?.stat_data && typeof ctx.mvuData.stat_data === 'object') return ctx.mvuData.stat_data;
  return readMvuSnapshot(Number.isFinite(ctx.floorId) ? ctx.floorId : -1).statData;
}

export function resolveLatestFloorInfo(ctx = {}) {
  if (Number.isFinite(ctx.floorId) && ctx.role) {
    return { floorId: ctx.floorId, role: ctx.role, message: ctx.message ?? '', isFeixunRecord: Boolean(ctx.isFeixunRecord) };
  }
  const lastId = Number.isFinite(ctx.floorId) ? ctx.floorId : apiGetLastMessageId();
  if (!Number.isFinite(lastId) || lastId < 1) return null;
  const m = apiGetChatMessages(lastId, { role: 'all', hide_state: 'all', include_swipes: false })?.[0];
  if (!m) return null;
  return { floorId: m.message_id ?? lastId, role: m.role, message: m.message || '', isFeixunRecord: Boolean(m.data?.is_feixun_record || m.is_system) };
}

export function buildMergedCatalogIndex(getCompactCatalog, getCatalog) {
  const rawIndex = getCompactCatalog();
  const catalog = getCatalog();
  const trackMap = catalog?.trackById instanceof Map ? catalog.trackById : new Map((catalog?.tracks || []).map((t) => [t.id, t]));
  const sourceList = Array.isArray(rawIndex) && rawIndex.length ? rawIndex : (catalog?.tracks || []);
  return sourceList.map((item) => {
    const full = trackMap.get(item?.id) || {};
    const characters = pickArr(item?.characters, full.characters);
    const storyCharacters = pickArr(item?.storyCharacters, full.storyCharacters);
    return {
      ...item,
      vocalType: item?.vocalType || full.vocalType || (full.hasLyrics === false ? '纯音乐' : '人声'),
      region: item?.region || full.region || '',
      isCharacterTheme: typeof item?.isCharacterTheme === 'boolean' ? item.isCharacterTheme : Boolean(full.isCharacterTheme),
      characters,
      storyCharacters,
      character: item?.character || full.character || characters[0] || storyCharacters[0] || '',
      tags: pickArr(item?.tags, full.tags, pickArr(item?.scenes, full.scenes)),
    };
  });
}

/** 构造自动配乐提示词载荷（严格零世界书 + 最近 2 层对话） */
export function buildAutoBgmPromptPayloadHelper({ ctx = {}, getCatalog, getCompactCatalog, getConfig, audioEngine, recentTrackIds = [] }) {
  const recentFloors = collectRecentDialogueFloors(ctx);
  const scene = extractCompactSceneContext(resolveSceneStatData(ctx));
  const catalogIndex = buildMergedCatalogIndex(getCompactCatalog, getCatalog);
  const cfg = getConfig();
  const currentTrackId = audioEngine?.getCurrentTrack?.()?.id || '';
  const avoidTrackIds = Array.from(new Set([currentTrackId, ...(recentTrackIds || [])].filter(Boolean))).slice(0, MAX_RECENT_TRACK_MEMORY);
  const userPrompt = buildAutoBgmUserPrompt({ scene, recentFloors, catalogIndex, avoidTrackIds, currentTrackId, vocalPref: cfg?.autoBgmVocalPref || 'auto' });
  const tailNoise = fxTailNoise();
  return {
    ordered_prompts: [
      ...getFeixunFrontPrompts(),
      { role: 'system', content: RADIO_AUTO_BGM_SYSTEM_PROMPT },
      { role: 'user', content: tailNoise ? `${userPrompt}\n\n${tailNoise}` : userPrompt, _wuwaContext: true },
      ...fxThinkingMessages(),
    ],
    max_chat_history: 0,
    injects: [],
    _wuwa_preset_meta: { taskKind: 'radio_bgm', staticBlocks: [], preserveUpdateVariable: false, preferContentTag: false },
    meta: { floorCount: recentFloors.length, floorIds: recentFloors.map((f) => f.id), scene, catalogCount: catalogIndex.length, avoidTrackIds },
  };
}

export function buildSuccessSelectionResult(pickedTracks, reason, payload) {
  const firstTrack = pickedTracks[0];
  return {
    ok: true,
    track: firstTrack,
    tracks: pickedTracks,
    reason: reason || '',
    vocalType: firstTrack.vocalType || '',
    region: firstTrack.region || '',
    tags: pickArr(firstTrack.tags, firstTrack.scenes),
    characters: pickArr(firstTrack.characters, []),
    storyCharacters: pickArr(firstTrack.storyCharacters, []),
    payload,
  };
}
