/**
 * @file bounty-store.js
 * @description 发现页「地区委托板」存档读写、配置（含世界书同步开关与默认深度 4）及进行中委托大纲摘要构造
 */

import { formatShellCredits } from '../../../shared/contracts/economy-constants.js';
import { apiInsertOrAssignVariables } from './host-env.js';
import {
  STORE_LOCK_DOMAINS,
  createChatVarRepo,
  patchGlobalConfigSlice,
  withDomainLock,
} from './services/store-kit.js';
import { clampInt } from './services/text-id-kit.js';
import { getFxGlobalConfig, normalizeFxGlobalConfig } from './storage-config.js';
import { isPostludeModeActive } from './time-quote.js';

const BOUNTY_STORE_KEY = 'fx_bounties';
const BOUNTY_AUTO_STATE_KEY = 'fx_bounty_auto_state';

export const MAX_ACTIVE_BOUNTIES = 3;

export const DEFAULT_BOUNTY_CONFIG = Object.freeze({
  bounties_per_refresh: 4,
  max_active_bounties: 3,
  ref_char_count: 4,
  allow_future_spoiler: true,
  auto_refresh: false,
  floor_gap: 8,
  probability: 25,
  auto_notify: true,
  sync_to_mainline: true,
  sync_depth: 4,
});

function normalizeBountyConfig(raw) {
  const g = raw && typeof raw === 'object' ? raw : {};
  return {
    bounties_per_refresh: clampInt(g.bounties_per_refresh, 3, 5, DEFAULT_BOUNTY_CONFIG.bounties_per_refresh),
    max_active_bounties: clampInt(g.max_active_bounties, 1, 5, DEFAULT_BOUNTY_CONFIG.max_active_bounties),
    ref_char_count: clampInt(g.ref_char_count, 0, 10, DEFAULT_BOUNTY_CONFIG.ref_char_count),
    allow_future_spoiler:
      typeof g.allow_future_spoiler === 'boolean' ? g.allow_future_spoiler : DEFAULT_BOUNTY_CONFIG.allow_future_spoiler,
    auto_refresh: typeof g.auto_refresh === 'boolean' ? g.auto_refresh : DEFAULT_BOUNTY_CONFIG.auto_refresh,
    floor_gap: clampInt(g.floor_gap, 3, 20, DEFAULT_BOUNTY_CONFIG.floor_gap),
    probability: clampInt(g.probability, 5, 100, DEFAULT_BOUNTY_CONFIG.probability),
    auto_notify: typeof g.auto_notify === 'boolean' ? g.auto_notify : DEFAULT_BOUNTY_CONFIG.auto_notify,
    sync_to_mainline:
      typeof g.sync_to_mainline === 'boolean' ? g.sync_to_mainline : DEFAULT_BOUNTY_CONFIG.sync_to_mainline,
    sync_depth: clampInt(g.sync_depth, 0, 20, DEFAULT_BOUNTY_CONFIG.sync_depth),
  };
}

export function getBountyConfig() {
  return normalizeBountyConfig(getFxGlobalConfig()?.bounty);
}

export async function saveBountyConfig(patch) {
  let next = null;
  await patchGlobalConfigSlice(
    'bounty',
    (cur) => {
      next = normalizeBountyConfig({ ...(cur || {}), ...(patch || {}) });
      return next;
    },
    { normalize: normalizeFxGlobalConfig }
  );
  return next || getBountyConfig();
}

const bountyAutoRepo = createChatVarRepo(BOUNTY_AUTO_STATE_KEY, () => ({ last_floor: 0 }), {
  domain: STORE_LOCK_DOMAINS.BOUNTY,
  clone: false,
  normalize: (raw) => ({ last_floor: raw && typeof raw === 'object' ? Number(raw.last_floor) || 0 : 0 }),
});

export function getBountyAutoState() {
  return bountyAutoRepo.read();
}

export async function saveBountyAutoState(patch) {
  return bountyAutoRepo.mutate((cur) => ({ ...cur, ...(patch || {}) }));
}

export async function clearAllBounties() {
  return withDomainLock(STORE_LOCK_DOMAINS.BOUNTY, async () => {
    const clean = emptyBountyStore();
    await apiInsertOrAssignVariables(
      { [BOUNTY_STORE_KEY]: clean, [BOUNTY_AUTO_STATE_KEY]: { last_floor: 0 } },
      { type: 'chat' }
    );
    return clean;
  });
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

function normalizeBountyStoreRead(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return emptyBountyStore();
  return {
    items: Array.isArray(raw.items) ? raw.items : [],
    notices: Array.isArray(raw.notices) ? raw.notices : [],
    lastLocation: String(raw.lastLocation || ''),
    lastRegionId: String(raw.lastRegionId || 'huanglong'),
    lastOptionId: String(raw.lastOptionId || ''),
    lastRefreshedAt: Number(raw.lastRefreshedAt) || 0,
  };
}

const bountyStoreRepo = createChatVarRepo(BOUNTY_STORE_KEY, emptyBountyStore, {
  domain: STORE_LOCK_DOMAINS.BOUNTY,
  clone: false,
  normalize: normalizeBountyStoreRead,
});

export function getBountyStore(opts) {
  return bountyStoreRepo.read(opts);
}

export async function saveBountyStore(store) {
  const clean = {
    items: Array.isArray(store?.items) ? store.items.slice(0, 60) : [],
    notices: Array.isArray(store?.notices) ? store.notices.slice(0, 4) : [],
    lastLocation: String(store?.lastLocation || ''),
    lastRegionId: String(store?.lastRegionId || 'huanglong'),
    lastOptionId: String(store?.lastOptionId || ''),
    lastRefreshedAt: Number(store?.lastRefreshedAt) || Date.now(),
  };
  await bountyStoreRepo.write(clean);
  return clean;
}

export async function mutateBountyStore(mutator) {
  return withDomainLock(STORE_LOCK_DOMAINS.BOUNTY, async () => {
    const store = getBountyStore({ clone: true });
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

export function formatBonusItemLabel(item) {
  if (!item || !item.name) return '';
  if (item.target === 'asset') return `🏠 附赠资产：${item.name}`;
  const qtyTxt = item.qty > 1 ? ` ×${item.qty}` : '';
  return `🎁 附赠：${item.category || '物品'} · ${item.name}${qtyTxt}`;
}

export function getMainlineSyncedBounties() {
  if (!isPostludeModeActive()) return [];
  return getBountyStore().items.filter((b) => b && b.status === 'active');
}

/**
 * 构造注入至 `[bounty_active]_<chatUid>` 世界书蓝灯条目的进行中委托与 4 阶段大纲摘要
 * 非后日谈模式或无进行中委托时返回空串（自动卸载蓝灯条目，0 Token）
 */
export function buildBountyMainlineDigest() {
  const active = getMainlineSyncedBounties();
  if (active.length === 0) return '';

  const lines = [
    '# 当前已接取的地区委托与幕后大纲',
    '说明：以下为玩家当前在声骸终端承接的进行中委托。请顺着主角当下的心情节奏来，平时闲聊或亲密互动时让委托自然退居背景；当主角实际去查办委托时，配合 MVU `/剧情/主线进度` 的 `当前事件`、`当前节点` 与 `下一节点` 踏实演完每一阶段再往下推。彻底完成交付后再输出 `<fx_bounty_done id="单号" note="一句话结果"/>`（贝币与附赠实物/资产由终端结算入库，请勿在正文中重复增减）。',
    '',
  ];

  active.forEach((b) => {
    lines.push(`## [${b.id}] ${b.title}`);
    lines.push(`- 委托人：${b.issuerName}${b.spoilerGuard ? '（匿名/代发，请按当前剧情权重保密身份）' : ''}`);
    lines.push(`- 地点：${b.location} | 终端托管报酬：${formatShellCredits(b.reward)} 贝币`);
    if (Array.isArray(b.bonusItems) && b.bonusItems.length > 0) {
      const bTxt = b.bonusItems
        .map((it) => `${it.target === 'asset' ? '[资产]' : `[${it.category || '物品'}]`} ${it.name}${it.desc ? `（${it.desc}）` : ''}`)
        .join('；');
      lines.push(`- 附赠奖励（由终端结算发放）：${bTxt}`);
    }
    lines.push(`- 委托内容：${b.summary}`);
    lines.push(`- 交付方式：${b.delivery}`);
    if (b.outline) {
      if (b.outline.truth) lines.push(`- 【幕后原委与局部边界】${b.outline.truth}`);
      if (Array.isArray(b.outline.stages) && b.outline.stages.length > 0) {
        b.outline.stages.forEach((st, idx) => {
          const stepNo = st.step || idx + 1;
          lines.push(`- 【阶段${stepNo} · ${st.name || `第${stepNo}步`}】${st.goal || ''}`);
        });
      } else {
        if (b.outline.twist) lines.push(`- 【过程波折】${b.outline.twist}`);
        if (b.outline.endings) lines.push(`- 【结局分支与抉择】${b.outline.endings}`);
      }
    }
    lines.push('');
  });

  return lines.join('\n').trim();
}
