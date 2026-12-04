/**
 * @file bounty-store.js
 * @description 发现页「地区委托板」存档读写、配置（含世界书同步开关与默认深度 4）及进行中委托大纲摘要构造
 */

import { formatShellCredits } from '../../../shared/contracts/economy-constants.js';
import { apiGetVariables, apiInsertOrAssignVariables } from './host-env.js';
import { withStoreLock } from './state.js';
import { getFxGlobalConfig, saveFxGlobalConfig } from './storage-config.js';

const BOUNTY_STORE_KEY = 'fx_bounties';

export const MAX_ACTIVE_BOUNTIES = 3;

export const DEFAULT_BOUNTY_CONFIG = Object.freeze({
  sync_to_mainline: true,
  sync_depth: 4,
  bounties_per_refresh: 4,
});

function clampInt(val, min, max, fallback) {
  if (typeof val !== 'number' || Number.isNaN(val)) return fallback;
  return Math.max(min, Math.min(max, Math.round(val)));
}

export function getBountyConfig() {
  const g = getFxGlobalConfig()?.bounty || {};
  return {
    sync_to_mainline:
      typeof g.sync_to_mainline === 'boolean' ? g.sync_to_mainline : DEFAULT_BOUNTY_CONFIG.sync_to_mainline,
    sync_depth: clampInt(g.sync_depth, 0, 20, DEFAULT_BOUNTY_CONFIG.sync_depth),
    bounties_per_refresh: clampInt(g.bounties_per_refresh, 3, 5, DEFAULT_BOUNTY_CONFIG.bounties_per_refresh),
  };
}

export async function saveBountyConfig(patch) {
  const next = { ...getBountyConfig(), ...(patch || {}) };
  const globalCfg = getFxGlobalConfig();
  globalCfg.bounty = next;
  await saveFxGlobalConfig(globalCfg);
  return next;
}

export function emptyBountyStore() {
  return {
    items: [],
    notices: [],
    lastLocation: '',
    lastRegionId: 'huanglong',
    lastRefreshedAt: 0,
  };
}

export function getBountyStore() {
  try {
    const raw = apiGetVariables({ type: 'chat' })?.[BOUNTY_STORE_KEY];
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      return {
        items: Array.isArray(raw.items) ? raw.items : [],
        notices: Array.isArray(raw.notices) ? raw.notices : [],
        lastLocation: String(raw.lastLocation || ''),
        lastRegionId: String(raw.lastRegionId || 'huanglong'),
        lastRefreshedAt: Number(raw.lastRefreshedAt) || 0,
      };
    }
  } catch { /* ignore */ }
  return emptyBountyStore();
}

export async function saveBountyStore(store) {
  const clean = {
    items: Array.isArray(store?.items) ? store.items.slice(0, 60) : [],
    notices: Array.isArray(store?.notices) ? store.notices.slice(0, 4) : [],
    lastLocation: String(store?.lastLocation || ''),
    lastRegionId: String(store?.lastRegionId || 'huanglong'),
    lastRefreshedAt: Number(store?.lastRefreshedAt) || Date.now(),
  };
  await apiInsertOrAssignVariables({ [BOUNTY_STORE_KEY]: clean }, { type: 'chat' });
  return clean;
}

export async function mutateBountyStore(mutator) {
  return withStoreLock(async () => {
    const store = getBountyStore();
    const res = await mutator(store);
    await saveBountyStore(store);
    return res;
  });
}

export function getActiveBounties(store = null) {
  const st = store || getBountyStore();
  return st.items.filter((b) => b && (b.status === 'active' || b.status === 'ready_to_claim'));
}

export function getBountyPendingBadgeCount() {
  const st = getBountyStore();
  return st.items.filter((b) => b && b.status === 'ready_to_claim').length;
}

/**
 * 构造注入至 `[bounty_active]_<chatUid>` 世界书蓝灯条目的进行中委托与幕后大纲摘要
 * 无进行中委托时返回空串（自动卸载蓝灯条目，0 Token）
 */
export function buildBountyMainlineDigest() {
  const active = getBountyStore().items.filter((b) => b && b.status === 'active');
  if (active.length === 0) return '';

  const lines = [
    '# 当前已接取的地区委托与幕后大纲',
    '说明：以下为玩家当前在声骸终端承接的进行中委托。请按幕后大纲自然铺陈线索、波折与真相反转，保持局部故事张力与人物冲突，同时守住「事件规模边界」（勿擅自将局部事件升级为改变世界格局的主线/灭世危机）；当玩家完成交付后，在正文输出 <fx_bounty_done id="单号" note="一句话结果"/>，由终端统一打款。',
    '',
  ];

  active.forEach((b) => {
    lines.push(`## [${b.id}] ${b.title}`);
    lines.push(`- 委托人：${b.issuerName}${b.spoilerGuard ? '（匿名/代发，请按当前剧情权重保密身份）' : ''}`);
    lines.push(`- 地点：${b.location} | 委托报酬：${formatShellCredits(b.reward)} 贝币`);
    lines.push(`- 委托内容：${b.summary}`);
    lines.push(`- 交付方式：${b.delivery}`);
    if (b.outline) {
      if (b.outline.truth) lines.push(`- 【幕后真相与规模边界】${b.outline.truth}`);
      if (b.outline.twist) lines.push(`- 【过程波折】${b.outline.twist}`);
      if (b.outline.endings) lines.push(`- 【结局分支与抉择】${b.outline.endings}`);
    }
    lines.push('');
  });

  return lines.join('\n').trim();
}
