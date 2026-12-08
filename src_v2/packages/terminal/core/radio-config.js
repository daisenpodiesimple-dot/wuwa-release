/**
 * @file radio-config.js
 * @description 先约电台持久化配置与订阅中心（兼容 SillyTavern 隐藏 iframe）
 */

import { RADIO_DEFAULT_R2_BASE } from '../data/radio-curated-catalog.js';
import { safeLocalStorage } from './host-env.js';

const RADIO_CONFIG_KEY = 'wuwa_radio_config_v2';

export const RADIO_AUTO_BGM_INTERVAL_MIN = 1;
export const RADIO_AUTO_BGM_INTERVAL_MAX = 20;
export const RADIO_VOCAL_PREF_VALUES = Object.freeze(['auto', 'vocal', 'instrumental']);

export const RADIO_CONFIG_DEFAULTS = Object.freeze({
  autoBgmEnabled: false,
  autoBgmInterval: 4,
  autoBgmVocalPref: 'auto',
  islandEnabled: true,
  volume: 0.85,
  mediaSource: 'r2',
  r2BaseUrl: RADIO_DEFAULT_R2_BASE || 'https://wuwaimages.dpdns.org/radio/',
});

const listeners = new Set();
let cachedConfig = null;

export function normalizeRadioBaseUrl(raw) {
  const val = String(raw ?? '').trim();
  if (!val || val === '.' || val === './' || val.toLowerCase() === 'local') {
    return '';
  }
  if (val.toLowerCase() === 'r2') {
    return RADIO_CONFIG_DEFAULTS.r2BaseUrl;
  }
  return val.endsWith('/') ? val : `${val}/`;
}

function clampVolume(raw) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return RADIO_CONFIG_DEFAULTS.volume;
  return Math.max(0, Math.min(1, Math.round(n * 1000) / 1000));
}

function clampInterval(raw) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return RADIO_CONFIG_DEFAULTS.autoBgmInterval;
  return Math.max(RADIO_AUTO_BGM_INTERVAL_MIN, Math.min(RADIO_AUTO_BGM_INTERVAL_MAX, Math.round(n)));
}

function normalizeVocalPref(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'vocal' || s === 'instrumental' || s === 'auto') return s;
  return RADIO_CONFIG_DEFAULTS.autoBgmVocalPref;
}

function normalizeMediaSource(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'local' || s === 'custom' || s === 'r2') return s;
  return RADIO_CONFIG_DEFAULTS.mediaSource;
}

function normalizeConfig(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const r2Normalized = normalizeRadioBaseUrl(src.r2BaseUrl);
  const out = {
    autoBgmEnabled:
      typeof src.autoBgmEnabled === 'boolean'
        ? src.autoBgmEnabled
        : RADIO_CONFIG_DEFAULTS.autoBgmEnabled,
    autoBgmInterval: clampInterval(src.autoBgmInterval),
    autoBgmVocalPref: normalizeVocalPref(src.autoBgmVocalPref),
    islandEnabled:
      typeof src.islandEnabled === 'boolean'
        ? src.islandEnabled
        : RADIO_CONFIG_DEFAULTS.islandEnabled,
    volume: clampVolume(src.volume),
    mediaSource: normalizeMediaSource(src.mediaSource),
    r2BaseUrl: r2Normalized || RADIO_CONFIG_DEFAULTS.r2BaseUrl,
  };
  if (typeof src.customBaseUrl === 'string' && src.customBaseUrl.trim()) {
    out.customBaseUrl = normalizeRadioBaseUrl(src.customBaseUrl);
  }
  return out;
}

function readStoredConfig() {
  try {
    const ls = safeLocalStorage();
    const raw = ls?.getItem(RADIO_CONFIG_KEY);
    if (!raw) return normalizeConfig(RADIO_CONFIG_DEFAULTS);
    return normalizeConfig(JSON.parse(raw));
  } catch {
    return normalizeConfig(RADIO_CONFIG_DEFAULTS);
  }
}

function writeStoredConfig(cfg) {
  try {
    const ls = safeLocalStorage();
    ls?.setItem(RADIO_CONFIG_KEY, JSON.stringify(cfg));
  } catch {
    /* ignore storage quota or sandbox restrictions */
  }
}

export function getEffectiveRadioBaseUrl(cfg = getRadioConfig()) {
  if (!cfg || cfg.mediaSource === 'local') return '';
  if (cfg.mediaSource === 'custom') {
    return normalizeRadioBaseUrl(cfg.customBaseUrl || cfg.r2BaseUrl || '');
  }
  return normalizeRadioBaseUrl(cfg.r2BaseUrl || RADIO_CONFIG_DEFAULTS.r2BaseUrl);
}

export function getRadioConfig() {
  if (!cachedConfig) {
    cachedConfig = readStoredConfig();
  }
  return { ...cachedConfig };
}

export function updateRadioConfig(patch) {
  const prev = getRadioConfig();
  const next = normalizeConfig({
    ...prev,
    ...(patch && typeof patch === 'object' ? patch : {}),
  });
  cachedConfig = next;
  writeStoredConfig(next);

  const changed =
    prev.autoBgmEnabled !== next.autoBgmEnabled ||
    prev.autoBgmInterval !== next.autoBgmInterval ||
    prev.autoBgmVocalPref !== next.autoBgmVocalPref ||
    prev.islandEnabled !== next.islandEnabled ||
    prev.volume !== next.volume ||
    prev.mediaSource !== next.mediaSource ||
    prev.r2BaseUrl !== next.r2BaseUrl ||
    prev.customBaseUrl !== next.customBaseUrl;

  if (changed) {
    const snapshot = { ...next };
    for (const fn of Array.from(listeners)) {
      try {
        fn(snapshot, { ...prev });
      } catch (err) {
        console.warn('[先约电台] radio-config 订阅回调异常:', err);
      }
    }
  }
  return { ...next };
}

export function subscribeRadioConfig(fn) {
  if (typeof fn !== 'function') return () => {};
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function resetRadioConfigCacheForTest() {
  cachedConfig = null;
}
