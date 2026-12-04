/**
 * @file economy-wallet.js
 * @description 贝币原子读写、MVU 只读账本 `_贝币账本` 滚动维护、本地完整流水与二倍均值真随机红包分账
 */

import {
  DEFAULT_SHELL_CREDITS,
  MAX_MVU_LEDGER_ENTRIES,
  clampShellCredits,
  resolvePlayerShellCredits,
  formatShellCredits,
} from '../../../shared/contracts/economy-constants.js';
import {
  getHostWin,
  apiGetVariables,
  apiInsertOrAssignVariables,
  generateUUID,
} from './host-env.js';
import { uiHooks, withStoreLock } from './state.js';
import { getCurrentGameTime } from './time-quote.js';

const WALLET_LEDGER_KEY = 'fx_wallet_ledger';
const MAX_LOCAL_LEDGER = 60;

function getMvuApi() {
  const hw = getHostWin();
  return hw?.Mvu || globalThis.Mvu || null;
}

function readLatestMvu() {
  try {
    const mvu = getMvuApi();
    if (mvu && typeof mvu.getMvuData === 'function') {
      const data = mvu.getMvuData({ type: 'message', message_id: -1 });
      if (data?.stat_data) return { mvu, data };
    }
  } catch { /* ignore */ }
  try {
    const raw = apiGetVariables({ type: 'message', message_id: -1 });
    if (raw?.stat_data) return { mvu: null, data: raw };
  } catch { /* ignore */ }
  return { mvu: null, data: null };
}

async function writeLatestMvu(mvu, mvuData) {
  if (!mvuData?.stat_data) return false;
  try {
    const hw = getHostWin();
    const calcFn =
      (hw && typeof hw.calculateStoryLogic === 'function' && hw.calculateStoryLogic) ||
      (typeof globalThis.calculateStoryLogic === 'function' && globalThis.calculateStoryLogic) ||
      null;
    if (calcFn) {
      mvuData.stat_data = calcFn(mvuData.stat_data) || mvuData.stat_data;
    }
  } catch { /* ignore */ }
  try {
    if (mvu && typeof mvu.replaceMvuData === 'function') {
      await mvu.replaceMvuData(mvuData, { type: 'message', message_id: -1 });
      return true;
    }
  } catch { /* fallback below */ }
  try {
    await apiInsertOrAssignVariables({ stat_data: mvuData.stat_data }, { type: 'message', message_id: -1 });
    return true;
  } catch {
    return false;
  }
}

export function getPlayerBalance() {
  const { data } = readLatestMvu();
  return resolvePlayerShellCredits(data?.stat_data);
}

export function getPlayerDebts() {
  const { data } = readLatestMvu();
  const d = data?.stat_data?.['玩家']?.['债务'];
  return d && typeof d === 'object' && !Array.isArray(d) ? d : {};
}

export function getWalletLedger() {
  try {
    const raw = apiGetVariables({ type: 'chat' })?.[WALLET_LEDGER_KEY];
    if (Array.isArray(raw)) return raw;
  } catch { /* ignore */ }
  return [];
}

function formatCompactLedgerTime(gameTime) {
  const s = String(gameTime || getCurrentGameTime() || '').trim();
  const m = s.match(/(\d+月\d+日).*?(\d{1,2}:\d{2})/);
  if (m) return `${m[1]} ${m[2]}`;
  return s.slice(0, 18) || '近期';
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
  refId = '',
  mvuLine = '',
  allowClamp = false,
}) {
  const rawAmt = Math.round(Number(delta) || 0);
  if (!rawAmt) return { ok: false, reason: '金额无效', balance: getPlayerBalance() };

  return withStoreLock(async () => {
    const { mvu, data } = readLatestMvu();
    if (!data?.stat_data) {
      return { ok: false, reason: '未读取到存档状态', balance: DEFAULT_SHELL_CREDITS };
    }
    if (!data.stat_data['玩家'] || typeof data.stat_data['玩家'] !== 'object') {
      data.stat_data['玩家'] = {};
    }
    const player = data.stat_data['玩家'];
    const cur = resolvePlayerShellCredits(data.stat_data);
    let amt = rawAmt;
    let next = cur + amt;
    if (next < 0) {
      if (!allowClamp) return { ok: false, reason: '贝币余额不足', balance: cur };
      if (cur === 0) return { ok: true, balance: 0, prevBalance: 0 };
      amt = -cur;
      next = 0;
    }

    const gameTime = getCurrentGameTime();
    const shortT = formatCompactLedgerTime(gameTime);
    const signStr = amt > 0 ? `+${formatShellCredits(amt)}` : `-${formatShellCredits(Math.abs(amt))}`;
    const ledgerEntryText =
      mvuLine ||
      `[${shortT}] ${String(summary || '终端结算').trim()} | ${signStr}贝币 | 终端已结算`;

    player['贝币'] = clampShellCredits(next, 0);
    const prevMvuLedger = Array.isArray(player['_贝币账本']) ? player['_贝币账本'].slice() : [];
    prevMvuLedger.push(ledgerEntryText);
    player['_贝币账本'] = prevMvuLedger.slice(-MAX_MVU_LEDGER_ENTRIES);

    const saved = await writeLatestMvu(mvu, data);
    if (!saved) {
      return { ok: false, reason: '余额写回失败', balance: cur };
    }

    try {
      const localList = getWalletLedger().slice();
      localList.unshift({
        id: generateUUID(),
        time: gameTime,
        ts: Date.now(),
        delta: amt,
        balanceAfter: player['贝币'],
        summary: String(summary || '终端结算').trim(),
        category,
        counterpart: String(counterpart || '').trim(),
        refId: String(refId || '').trim(),
      });
      await apiInsertOrAssignVariables(
        { [WALLET_LEDGER_KEY]: localList.slice(0, MAX_LOCAL_LEDGER) },
        { type: 'chat' }
      );
    } catch { /* ignore */ }

    try { uiHooks.refreshWalletBalanceUI?.(); } catch { /* ignore */ }
    return { ok: true, balance: player['贝币'], prevBalance: cur };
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
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
