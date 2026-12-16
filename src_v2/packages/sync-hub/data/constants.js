/**
 * @file constants.js
 * @description `sync-hub` 云端同步中枢常量、隔离前缀地址与存储键配置
 */

export const SYNC_HUB_VERSION = '2.0.0';

export const R2_PUBLIC_ORIGIN = 'https://wuwaimages.dpdns.org';
export const R2_CHANNEL_PREFIX = 'v2-beta';
export const RELEASE_MANIFEST_URL = `${R2_PUBLIC_ORIGIN}/${R2_CHANNEL_PREFIX}/release-manifest.json`;
export const SCRIPTS_MANIFEST_URL = `${R2_PUBLIC_ORIGIN}/${R2_CHANNEL_PREFIX}/scripts/manifest.json`;

export const DEFAULT_WORLDBOOK_NAME = 'WuWa World Info MVU';
export const WORLDBOOK_META_ENTRY_NAME = '🔧[系统]世界书版本印章';

export const SYNC_BUTTON_NAME = '🔄 检查云端更新';

export const CODEC_SCHEME_V1 = 'wuwa-b64-xor-v1';
export const CODEC_SCHEME_V2 = 'wuwa-gzip-xor-v2';
export const CODEC_XOR_KEY = 'WuWaSolaris3V2SyncKey2026';

export const STORAGE_KEYS = Object.freeze({
  REGEX_HASH: 'wuwa_v2_sync_regex_hash',
  SCRIPT_TREES_HASH: 'wuwa_v2_sync_script_trees_hash',
  DECLINED_WB_BUILD: 'wuwa_v2_declined_wb_build',
  WORLDBOOK_BASELINE: 'wuwa_v2_wb_official_baseline',
  AUTO_UPDATE_DISABLED: 'wuwa_v2_auto_update_disabled',
  SILENT_AUTO_CHANGELOG: 'wuwa_v2_silent_auto_changelog',
  CACHED_CHANGELOG: 'wuwa_v2_cached_changelog',
  CACHED_CHANGELOG_HASH: 'wuwa_v2_cached_changelog_hash',
  CACHED_VERSION_LABEL: 'wuwa_v2_cached_version_label',
  SEEN_CHANGELOG_SIG: 'wuwa_v2_seen_changelog_sig',
});

export const MANIFEST_TIMEOUT_MS = 8000;
export const ASSET_TIMEOUT_MS = 30000;
export const FETCH_RETRY_DELAY_MS = 500;
export const STARTUP_DELAY_MS = 500;
export const HANDOFF_TTL_MS = 30000;
