/**
 * @file mvu-service.js
 * @description MVU V2 统一读写桥接（复用 shared withMvuDomainLock、applyHostStoryLogic、emitMvuUpdated）与共享提示词副标题工具
 */

import {
  applyHostStoryLogic,
  emitMvuUpdated,
  getMvuApi,
  withMvuDomainLock,
} from '../../../shared/contracts/mvu-keys.js';
import { resolveApiFn } from './dom-scope.js';
import { state, injectChangePrompt, triggerRerender, toast } from './state-settings.js';

export const injSub = (prefix = '') => {
  const tip = state.isInjectionEnabled ? '保存后将通知 AI 本次修改' : '';
  return prefix ? (tip ? `${prefix} · ${tip}` : prefix) : tip;
};

export const injTip = (prefix = '') => {
  const tip = state.isInjectionEnabled ? '提示词注入已开启：保存后将通知 AI' : '当前为静默调整，不会通知 AI';
  return prefix ? `${prefix} · ${tip}` : tip;
};

export const pickDiffs = (specs, src, values, allowEmpty = false) =>
  specs.reduce((acc, [key, label]) => {
    const prev = String(src?.[key] ?? '').trim();
    const next = String(values[key] ?? '').trim();
    if (next !== prev && (allowEmpty || next)) acc.push({ key, label, next });
    return acc;
  }, []);

function getFallbackMessageId() {
  return typeof state.targetMessageId === 'number' && state.targetMessageId >= 0
    ? state.targetMessageId
    : -1;
}

function readSyncStatData(fn, msgId) {
  if (typeof fn !== 'function') return null;
  try {
    const res = fn({ type: 'message', message_id: msgId });
    return res && typeof res.then !== 'function' && res.stat_data ? res.stat_data : null;
  } catch {
    return null;
  }
}

export function getData() {
  try {
    const mvu = getMvuApi();
    const getMvuFn = mvu && typeof mvu.getMvuData === 'function' ? mvu.getMvuData.bind(mvu) : null;
    const gv = resolveApiFn('getVariables');
    const latestMvuStat = readSyncStatData(getMvuFn, -1);
    if (latestMvuStat) return latestMvuStat;
    const latestVarStat = readSyncStatData(gv, -1);
    if (latestVarStat) return latestVarStat;

    const fallbackId = getFallbackMessageId();
    if (fallbackId >= 0) {
      const floorMvuStat = readSyncStatData(getMvuFn, fallbackId);
      if (floorMvuStat) return floorMvuStat;
      const floorVarStat = readSyncStatData(gv, fallbackId);
      if (floorVarStat) return floorVarStat;
    }

    const gav = resolveApiFn('getAllVariables');
    if (gav) return gav()?.stat_data || {};
  } catch {
    // ignore
  }
  return {};
}

async function readTargetMvuEnvelope() {
  const mvu = getMvuApi();
  if (!mvu || typeof mvu.getMvuData !== 'function') return { mvu: null, mvuData: null, messageId: -1 };
  let usedId = -1;
  let mvuData = null;
  try {
    mvuData = await mvu.getMvuData({ type: 'message', message_id: -1 });
  } catch {
    mvuData = null;
  }
  if (!mvuData || !mvuData.stat_data) {
    const fallbackId = getFallbackMessageId();
    if (fallbackId >= 0) {
      usedId = fallbackId;
      try {
        mvuData = await mvu.getMvuData({ type: 'message', message_id: fallbackId });
      } catch {
        mvuData = null;
      }
    }
  }
  return { mvu, mvuData, messageId: usedId };
}

export async function getEditData() {
  const { mvuData } = await readTargetMvuEnvelope();
  return mvuData?.stat_data || getData();
}

function ensureStatDomains(sd) {
  if (!sd.世界 || typeof sd.世界 !== 'object') sd.世界 = {};
  if (!sd.玩家 || typeof sd.玩家 !== 'object') sd.玩家 = {};
  if (!sd.角色 || typeof sd.角色 !== 'object') sd.角色 = {};
  if (!sd.剧情 || typeof sd.剧情 !== 'object') sd.剧情 = {};
  if (!sd.剧情.主线进度 || typeof sd.剧情.主线进度 !== 'object') sd.剧情.主线进度 = {};
  if (!sd.剧情.事件 || typeof sd.剧情.事件 !== 'object') sd.剧情.事件 = {};
  if (!sd.剧情.分歧 || typeof sd.剧情.分歧 !== 'object') sd.剧情.分歧 = {};
  if (!sd.剧情.约定 || typeof sd.剧情.约定 !== 'object') sd.剧情.约定 = {};
}

export function tryApplyStoryLogic(statData) {
  const nextData = applyHostStoryLogic(statData);
  try {
    Object.values(nextData?.角色 || {}).forEach((c) => {
      const rel = c?.对主角关系;
      if (!rel || typeof rel !== 'object') return;
      ['好感度', '信任度', '亲密度'].forEach((axis) => {
        if (rel[axis] !== undefined && rel[axis] !== null && rel[axis] !== '') {
          const n = Number(rel[axis]);
          if (!isNaN(n)) rel[axis] = Math.max(0, Math.min(100, n));
        }
      });
    });
  } catch { /* ignore */ }
  return nextData;
}

export function saveMvuAndRender(mutator) {
  return withMvuDomainLock(async () => {
    const { mvu, mvuData, messageId } = await readTargetMvuEnvelope();
    if (!mvu || !mvuData || typeof mvu.replaceMvuData !== 'function') return null;
    if (!mvuData.stat_data) mvuData.stat_data = {};
    ensureStatDomains(mvuData.stat_data);
    const shouldSave = mutator(mvuData);
    if (shouldSave === false) return mvuData;
    mvuData.stat_data = tryApplyStoryLogic(mvuData.stat_data);
    await mvu.replaceMvuData(mvuData, { type: 'message', message_id: messageId });
    emitMvuUpdated(mvuData.stat_data, 'status-bar');
    return mvuData;
  });
}

export async function applyMvuEdit(
  mutator,
  promptMsg,
  { toastType = 'success', toastMsg = '', force = false, beforeRerender = null } = {}
) {
  try {
    let aborted = false;
    const mvuData = await saveMvuAndRender((md) => {
      if (mutator(md) === false) {
        aborted = true;
        return false;
      }
    });
    if (aborted || !mvuData) return null;
    if (typeof beforeRerender === 'function') await beforeRerender(mvuData);
    const resolvedPrompt = typeof promptMsg === 'function' ? promptMsg(mvuData) : promptMsg;
    if (resolvedPrompt) injectChangePrompt(resolvedPrompt, force);
    if (toastMsg) toast[toastType]?.(toastMsg);
    triggerRerender(mvuData.stat_data);
    return mvuData;
  } catch (e) {
    console.error(e);
    return null;
  }
}
