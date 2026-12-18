/**
 * @file economy-wallet.js
 * @description 贝币原子读写、MVU 只读账本 `_贝币账本` 滚动维护、本地完整流水与二倍均值真随机红包分账
 */

import { clampShellCredits, DEFAULT_SHELL_CREDITS, formatShellCredits, MAX_MVU_LEDGER_ENTRIES, resolvePlayerShellCredits } from '../../../shared/contracts/economy-constants.js';
import { apiGetVariables, apiInsertOrAssignVariables, generateUUID, getHostWin } from './host-env.js';
import { sharedQueue, uiHooks, uiState } from './state.js';
import { getCurrentGameTime } from './time-quote.js';
import { STORE_LOCK_DOMAINS, withDomainLock } from './services/store-kit.js';
import { emitMvuUpdated, mutateMvu, readMvuSnapshot } from './services/mvu-bridge.js';
import { formatSolarisCompactTime } from './services/time-kit.js';
import { shuffleArray } from './services/text-id-kit.js';

const WALLET_LEDGER_KEY = 'fx_wallet_ledger';

let boundMvuListenerHost = null;

/** 监听来自状态栏等非终端侧的 MVU 更新事件，刷新钱包与顶栏状态 */
export function ensureTerminalMvuUpdatedListener() {
  const hw = getHostWin();
  if (!hw || typeof hw.addEventListener !== 'function' || boundMvuListenerHost === hw) return;
  try { sharedQueue._mvuUpdatedCleanup?.(); } catch { /* ignore */ }
  const onMvuUpdated = (ev) => {
    if (uiState.disposed || ev?.detail?.source === 'terminal') return;
    try {
      uiHooks.refreshWalletBalanceUI?.();
      uiHooks.updateCurrentTimeBarUI?.();
      if (uiState.currentChatChar) uiHooks.updateChatRelBarUI?.(uiState.currentChatChar);
    } catch { /* ignore */ }
  };
  hw.addEventListener('wuwa:mvu-updated', onMvuUpdated);
  boundMvuListenerHost = hw;
  sharedQueue._mvuUpdatedCleanup = () => { try { hw.removeEventListener?.('wuwa:mvu-updated', onMvuUpdated); } catch { /* ignore */ } };
}
ensureTerminalMvuUpdatedListener();

/** 终端成功写回 MVU 后向宿主派发同步事件，通知状态栏即时重绘 */
export function emitTerminalMvuUpdated(statData) {
  emitMvuUpdated(statData, 'terminal');
}

export function getPlayerBalance() {
  return resolvePlayerShellCredits(readMvuSnapshot().statData);
}

export function getPlayerDebts() {
  const d = readMvuSnapshot().statData?.['玩家']?.['债务'];
  return d && typeof d === 'object' && !Array.isArray(d) ? d : {};
}

export function getWalletLedger() {
  try {
    const raw = apiGetVariables({ type: 'chat' })?.[WALLET_LEDGER_KEY];
    if (Array.isArray(raw)) return raw;
  } catch { /* ignore */ }
  return [];
}

/**
 * 原子增减玩家贝币并同步写入：
 * 1) `stat_data.玩家.贝币`
 * 2) `stat_data.玩家._贝币账本`（只读滚动 5 条，供 AI 知晓终端已结清流水）
 * 3) Chat 变量 `fx_wallet_ledger`（供本地钱包页查阅）
 */
export async function applyWalletTransaction({
  delta,
  summary,
  category = 'transfer',
  counterpart = '',
  chatKey = '',
  refId = '',
  mvuLine = '',
  redactMvuAmount = false,
  allowClamp = false,
}) {
  const rawAmt = Math.round(Number(delta) || 0);
  if (!rawAmt) return { ok: false, reason: '金额无效', balance: getPlayerBalance() };

  return withDomainLock(STORE_LOCK_DOMAINS.WALLET, async () => {
    let prevCur = DEFAULT_SHELL_CREDITS;
    let settledAmt = rawAmt;
    let nextBal = DEFAULT_SHELL_CREDITS;
    let gameTime = '';
    let ledgerEntryText = '';

    const mvuRes = await mutateMvu((statData) => {
      if (!statData['玩家'] || typeof statData['玩家'] !== 'object') {
        statData['玩家'] = {};
      }
      const player = statData['玩家'];
      const cur = resolvePlayerShellCredits(statData);
      prevCur = cur;
      let amt = rawAmt;
      let next = cur + amt;
      if (next < 0) {
        if (!allowClamp) return { commit: false, result: { ok: false, reason: '贝币余额不足', balance: cur } };
        if (cur === 0) return { commit: false, result: { ok: true, balance: 0, prevBalance: 0 } };
        amt = -cur;
        next = 0;
      }

      gameTime = getCurrentGameTime();
      const shortT = formatSolarisCompactTime(gameTime);
      const signStr = amt > 0 ? `+${formatShellCredits(amt)}` : `-${formatShellCredits(Math.abs(amt))}`;
      if (redactMvuAmount) {
        const rawLine = String(mvuLine || '').trim();
        ledgerEntryText = rawLine
          ? rawLine.replace(/[+-]?\d[\d,]*\s*贝币/g, '金额待拆开揭晓')
          : `[${shortT}] ${String(summary || '终端结算').trim()} | 金额待拆开揭晓 | 终端已扣款`;
      } else {
        ledgerEntryText =
          mvuLine ||
          `[${shortT}] ${String(summary || '终端结算').trim()} | ${signStr}贝币 | 终端已结算`;
      }

      player['贝币'] = clampShellCredits(next, 0);
      const prevMvuLedger = Array.isArray(player['_贝币账本']) ? player['_贝币账本'].slice() : [];
      prevMvuLedger.push(ledgerEntryText);
      player['_贝币账本'] = prevMvuLedger.slice(-MAX_MVU_LEDGER_ENTRIES);

      settledAmt = amt;
      nextBal = player['贝币'];
      return true;
    });

    if (mvuRes.reason === 'missing_stat_data') {
      return { ok: false, reason: '未读取到存档状态', balance: DEFAULT_SHELL_CREDITS };
    }
    if (mvuRes.skipped) return mvuRes.result;
    if (!mvuRes.ok) {
      return { ok: false, reason: '余额写回失败', balance: prevCur };
    }

    try {
      const localList = getWalletLedger().slice();
      const localEntry = {
        id: generateUUID(),
        time: gameTime,
        ts: Date.now(),
        delta: settledAmt,
        balanceAfter: nextBal,
        summary: String(summary || '终端结算').trim(),
        category,
        counterpart: String(counterpart || '').trim(),
        refId: String(refId || '').trim(),
      };
      const cleanChatKey = String(chatKey || '').trim();
      if (cleanChatKey) localEntry.chatKey = cleanChatKey;
      localList.unshift(localEntry);
      await apiInsertOrAssignVariables({ [WALLET_LEDGER_KEY]: localList }, { type: 'chat' });
    } catch { /* ignore */ }

    try { uiHooks.refreshWalletBalanceUI?.(); } catch { /* ignore */ }
    return { ok: true, balance: nextBal, prevBalance: prevCur, mvuLine: ledgerEntryText };
  });
}

function resolveRoleKeysEntry(rolesObj, roleKeys = []) {
  if (!rolesObj || typeof rolesObj !== 'object') return null;
  for (const k of roleKeys) {
    const key = String(k || '').trim();
    if (key && rolesObj[key] && typeof rolesObj[key] === 'object') return rolesObj[key];
  }
  return null;
}

/**
 * 同步更新已有角色档案的 `收到赠礼` 字段（仅角色已建档时写入）
 */
export async function syncTransferGiftRecord({ roleKeys = [], op = 'add', giftKey = '', giftValue = '' }) {
  const cleanKey = String(giftKey || '').trim();
  if (!cleanKey) return false;
  return withDomainLock(STORE_LOCK_DOMAINS.WALLET, async () => {
    const mvuRes = await mutateMvu((statData) => {
      const role = resolveRoleKeysEntry(statData['角色'], roleKeys);
      if (!role) return false;

      if (op === 'remove') {
        const gifts = role['收到赠礼'];
        if (!gifts || typeof gifts !== 'object' || !(cleanKey in gifts)) return false;
        delete gifts[cleanKey];
        if (Object.keys(gifts).length === 0) delete role['收到赠礼'];
        return true;
      }

      if (!role['收到赠礼'] || typeof role['收到赠礼'] !== 'object' || Array.isArray(role['收到赠礼'])) {
        role['收到赠礼'] = {};
      }
      let finalKey = cleanKey;
      let idx = 2;
      while (finalKey in role['收到赠礼'] && role['收到赠礼'][finalKey] !== giftValue) {
        finalKey = `${cleanKey}_${idx++}`;
      }
      role['收到赠礼'][finalKey] = String(giftValue || '').trim();
      return finalKey;
    });
    if (!mvuRes.ok || mvuRes.skipped) return false;
    return op === 'remove' ? true : mvuRes.result;
  });
}

/**
 * 玩家主动撤回/删消息/取消待收转账时，恢复余额并直接抹除原账本、本地流水与收到赠礼（不留对冲流水）
 */
export async function rollbackAndEraseLedgerEntries({
  delta = 0,
  allowClamp = true,
  refIds = [],
  ledgerLines = [],
  giftRemovals = [],
} = {}) {
  const rawAmt = Math.round(Number(delta) || 0);
  const refSet = new Set((refIds || []).map((x) => String(x || '').trim()).filter(Boolean));
  const lineSet = new Set((ledgerLines || []).map((x) => String(x || '').trim()).filter(Boolean));
  const gifts = Array.isArray(giftRemovals) ? giftRemovals.filter((g) => g && g.giftKey) : [];
  if (!rawAmt && refSet.size === 0 && lineSet.size === 0 && gifts.length === 0) {
    return { ok: true, balance: getPlayerBalance() };
  }

  return withDomainLock(STORE_LOCK_DOMAINS.WALLET, async () => {
    let prevBal = DEFAULT_SHELL_CREDITS;
    let finalBal = DEFAULT_SHELL_CREDITS;
    const mvuRes = await mutateMvu((statData) => {
      if (!statData['玩家'] || typeof statData['玩家'] !== 'object') {
        statData['玩家'] = {};
      }
      const player = statData['玩家'];
      const cur = resolvePlayerShellCredits(statData);
      prevBal = cur;
      let mvuDirty = false;

      if (rawAmt !== 0) {
        let next = cur + rawAmt;
        if (next < 0) next = allowClamp ? 0 : cur;
        player['贝币'] = clampShellCredits(next, 0);
        finalBal = player['贝币'];
        mvuDirty = true;
      } else {
        finalBal = cur;
      }

      if (lineSet.size > 0 && Array.isArray(player['_贝币账本'])) {
        const filtered = player['_贝币账本'].filter((line) => !lineSet.has(String(line || '').trim()));
        if (filtered.length !== player['_贝币账本'].length) {
          player['_贝币账本'] = filtered;
          mvuDirty = true;
        }
      }

      const rolesObj = statData['角色'];
      gifts.forEach(({ roleKeys = [], giftKey }) => {
        const role = resolveRoleKeysEntry(rolesObj, roleKeys);
        const curGifts = role?.['收到赠礼'];
        if (curGifts && typeof curGifts === 'object' && giftKey in curGifts) {
          delete curGifts[giftKey];
          if (Object.keys(curGifts).length === 0) delete role['收到赠礼'];
          mvuDirty = true;
        }
      });

      return mvuDirty ? true : false;
    });

    if (!mvuRes?.ok) {
      return {
        ok: false,
        reason: mvuRes?.reason === 'missing_stat_data' ? '未读取到存档状态' : (mvuRes?.reason || '回滚写回失败'),
        balance: mvuRes?.reason === 'missing_stat_data' ? DEFAULT_SHELL_CREDITS : prevBal,
      };
    }

    if (refSet.size > 0) {
      try {
        const localList = getWalletLedger();
        const filtered = localList.filter((item) => !refSet.has(String(item?.refId || '').trim()));
        if (filtered.length !== localList.length) {
          await apiInsertOrAssignVariables({ [WALLET_LEDGER_KEY]: filtered }, { type: 'chat' });
        }
      } catch { /* ignore */ }
    }

    try { uiHooks.refreshWalletBalanceUI?.(); } catch { /* ignore */ }
    return { ok: true, balance: finalBal };
  });
}

function sanitizeMvuDictKey(rawKey) {
  return String(rawKey || '')
    .replace(/[/.~\[\]"\\]+/g, ' ')
    .replace(/^_+/, '')
    .trim()
    .slice(0, 32);
}

/**
 * 委托领赏附带实物/房产资产入库（物品进 `玩家.物品栏`，房产载具进 `玩家.资产`）
 */
export async function grantBountyBonusItems(bonusItems = [], { detailed = false } = {}) {
  const wrap = (ok, granted = []) => (detailed ? { ok, granted } : granted);
  const list = Array.isArray(bonusItems) ? bonusItems.filter((x) => x && x.name) : [];
  if (list.length === 0) return wrap(true, []);
  return withDomainLock(STORE_LOCK_DOMAINS.WALLET, async () => {
    const mvuRes = await mutateMvu((statData) => {
      if (!statData['玩家'] || typeof statData['玩家'] !== 'object') {
        statData['玩家'] = {};
      }
      const player = statData['玩家'];
      const granted = [];
      for (const item of list) {
        const safeName = sanitizeMvuDictKey(item.name);
        if (!safeName) continue;
        if (item.target === 'asset') {
          if (!player['资产'] || typeof player['资产'] !== 'object' || Array.isArray(player['资产'])) {
            player['资产'] = {};
          }
          if (!(safeName in player['资产'])) {
            player['资产'][safeName] = String(item.desc || '委托酬谢资产').trim().slice(0, 40);
            granted.push(safeName);
          }
        } else {
          if (!player['物品栏'] || typeof player['物品栏'] !== 'object' || Array.isArray(player['物品栏'])) {
            player['物品栏'] = {};
          }
          const qty = Math.max(1, Math.round(Number(item.qty) || 1));
          const prev = player['物品栏'][safeName];
          if (prev && typeof prev === 'object') {
            prev['数量'] = Math.max(1, Math.round(Number(prev['数量']) || 0) + qty);
          } else {
            player['物品栏'][safeName] = {
              数量: qty,
              描述: String(item.desc || '委托附赠品').trim().slice(0, 40),
              类型: String(item.category || '杂物').trim() || '杂物',
            };
          }
          granted.push(qty > 1 ? `${safeName}×${qty}` : safeName);
        }
      }
      return granted.length > 0 ? granted : false;
    });
    if (mvuRes.skipped) return wrap(true, []);
    if (!mvuRes.ok) return wrap(false, []);
    return wrap(true, mvuRes.result || []);
  });
}

/**
 * 经典二倍均值法随机分账（总和严格等于 total，每份至少 1 贝币）
 * @param {number} total
 * @param {number} count
 * @param {'lucky' | 'normal'} mode
 * @returns {number[]}
 */
export function splitRedPacketAmounts(total, count, mode = 'lucky') {
  const tot = Math.max(1, Math.round(Number(total) || 0));
  const cnt = Math.max(1, Math.round(Number(count) || 1));
  if (mode === 'normal') {
    const base = Math.floor(tot / cnt);
    const rem = tot - base * cnt;
    return Array.from({ length: cnt }, (_, idx) => Math.max(1, base + (idx < rem ? 1 : 0)));
  }
  if (tot < cnt) {
    return Array.from({ length: cnt }, (_, idx) => (idx < tot ? 1 : 0)).filter((x) => x > 0);
  }
  const out = [];
  let remainAmount = tot;
  let remainCount = cnt;
  for (let i = 0; i < cnt - 1; i++) {
    const maxAllowed = Math.max(1, Math.min(remainAmount - (remainCount - 1), Math.floor((remainAmount / remainCount) * 2)));
    const val = Math.max(1, Math.floor(Math.random() * maxAllowed) + 1);
    out.push(val);
    remainAmount -= val;
    remainCount--;
  }
  out.push(Math.max(1, remainAmount));
  // 打乱顺序，避免末尾份额特征明显
  return shuffleArray(out, { inPlace: true });
}
