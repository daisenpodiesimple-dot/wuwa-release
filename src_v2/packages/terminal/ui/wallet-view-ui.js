/**
 * @file wallet-view-ui.js
 * @description 贝币钱包工作区（PC 宽屏双栏 @container 响应式 + 移动端单列、收支统计、直发转账/发红包、流水筛选与分页）
 */

import { escHtml } from '../../../shared/utils/dom.js';
import { formatShellCredits } from '../../../shared/contracts/economy-constants.js';
import { SHELL_CREDIT_ICON_URL, renderShellCreditIconImg } from '../../../shared/contracts/economy-icons.js';
import { fxResolveEmojiRenderSrc } from '../core/emoji-loader.js';
import { getJQ } from '../core/host-env.js';
import { getPlayerBalance, getPlayerDebts, getWalletLedger } from '../core/economy-wallet.js';
import { renderEmptyState, renderPager, bindScrollLoadMore } from './kit/list-widgets.js';
import { showToast } from './kit/toast.js';
import { setHeaderState } from './shell/shell-header.js';
import { openOverlayView } from './shell-layout.js';
import {
  ensurePaymentOverlayView,
  resetPaymentViewStore,
  openTransferFlow,
  openRedPacketFlow,
} from './payment-pages-ui.js';
import { COMPOSER_TRANSFER_SVG, COMPOSER_REDPACKET_SVG } from './payment-icons.js';

const WALLET_CHUNK_SIZE = 15;

function resolveLedgerCategoryMeta(it) {
  const cat = String(it?.category || '');
  if (cat.startsWith('transfer')) return { label: '转', cls: 'is-transfer' };
  if (cat.startsWith('redpacket')) return { label: '红', cls: 'is-redpacket' };
  if (cat.includes('bounty')) return { label: '委', cls: 'is-bounty' };
  return { label: '账', cls: 'is-other' };
}

function renderLedgerRowHtml(it) {
  const delta = Number(it?.delta) || 0;
  const pos = delta > 0;
  const cat = resolveLedgerCategoryMeta(it);
  return (
    `<div class="fx-wallet-row">` +
      `<span class="fx-wallet-cat-ico ${cat.cls}" aria-hidden="true">${cat.label}</span>` +
      `<div class="fx-wallet-row-main">` +
        `<div class="fx-wallet-row-title">${escHtml(it?.summary || '终端结算')}</div>` +
        `<div class="fx-wallet-row-sub">${escHtml(it?.time || '')} · 余额 ${escHtml(formatShellCredits(it?.balanceAfter))}</div>` +
      `</div>` +
      `<div class="fx-wallet-delta ${pos ? 'is-pos' : 'is-neg'}">${pos ? '+' : '-'}${escHtml(formatShellCredits(Math.abs(delta)))}</div>` +
    `</div>`
  );
}

function filterLedgerItems(ledger, filter) {
  if (filter === 'in') return ledger.filter((it) => Number(it?.delta) > 0);
  if (filter === 'out') return ledger.filter((it) => Number(it?.delta) < 0);
  return ledger;
}

export function openWalletView() {
  const $v = ensurePaymentOverlayView('fx-view-wallet');
  if (!$v) return;
  renderWalletView($v);
  openOverlayView('wallet', {
    afterSync: () => setHeaderState({
      title: '贝币钱包',
      showBack: true,
      suppressTransition: true,
      actions: [{
        id: 'fx-wallet-hdr-refresh',
        title: '刷新账单',
        iconHtml: '<i class="fa-solid fa-arrows-rotate"></i>',
        handler: () => {
          renderWalletView();
          showToast('账单已刷新', { type: 'success', duration: 1400 });
        },
      }],
    }),
  });
}

export function renderWalletView($target) {
  const p$ = getJQ();
  const $v = $target || p$?.('#fx-view-wallet');
  const viewEl = $v?.[0];
  if (!p$ || !viewEl) return;

  const store = resetPaymentViewStore('fx-view-wallet');
  const [bal, debts, ledger] = [getPlayerBalance(), getPlayerDebts(), getWalletLedger()];

  let totalIn = 0;
  let totalOut = 0;
  for (const it of ledger) {
    const d = Number(it?.delta) || 0;
    if (d > 0) totalIn += d;
    else if (d < 0) totalOut += Math.abs(d);
  }

  const debtKeys = Object.keys(debts || {});
  const debtHtml = debtKeys.length
    ? `<div class="fx-wallet-debt-card">
        <div class="fx-wallet-debt-head">当前债务</div>
        <div class="fx-wallet-debt-list">${debtKeys
          .map((k) => `<div class="fx-wallet-debt-item"><span class="fx-wallet-debt-name">${escHtml(k)}</span><span class="fx-wallet-debt-val">${escHtml(String(debts[k] || ''))}</span></div>`)
          .join('')}</div>
      </div>`
    : '';

  const creditImg = renderShellCreditIconImg(24, fxResolveEmojiRenderSrc(SHELL_CREDIT_ICON_URL));

  $v.html(`
    <div id="fx-wallet-scroll" class="fx-wallet-scroll">
      <div class="fx-wallet-workspace">
        <aside class="fx-wallet-aside">
          <div class="fx-wallet-hero">
            <div class="fx-wallet-hero-lbl">当前可用贝币</div>
            <div class="fx-wallet-hero-val">${creditImg}<span>${escHtml(formatShellCredits(bal))}</span><span class="fx-wallet-hero-unit">贝币</span></div>
            <div class="fx-wallet-hero-stats">
              <div class="fx-wallet-stat-cell">
                <span class="fx-wallet-stat-lbl">累计收入</span>
                <span class="fx-wallet-stat-val">+${escHtml(formatShellCredits(totalIn))}</span>
              </div>
              <div class="fx-wallet-stat-cell">
                <span class="fx-wallet-stat-lbl">累计支出</span>
                <span class="fx-wallet-stat-val">-${escHtml(formatShellCredits(totalOut))}</span>
              </div>
            </div>
          </div>
          <div class="fx-wallet-cta-row">
            <button type="button" class="fx-wallet-cta-btn is-transfer" id="fx-wallet-transfer-btn" data-action="wallet-transfer">
              <span class="fx-wallet-cta-ico">${COMPOSER_TRANSFER_SVG}</span>
              <span>转账</span>
            </button>
            <button type="button" class="fx-wallet-cta-btn is-redpacket" id="fx-wallet-redpacket-btn" data-action="wallet-redpacket">
              <span class="fx-wallet-cta-ico">${COMPOSER_REDPACKET_SVG}</span>
              <span>发红包</span>
            </button>
          </div>
          ${debtHtml}
        </aside>
        <section class="fx-wallet-main">
          <div class="fx-wallet-main-head">
            <div class="fx-wallet-sec-title" id="fx-wallet-ledger-title">交易明细（共 ${ledger.length} 条）</div>
            <div class="fx-wallet-filter-bar" role="tablist" aria-label="交易筛选">
              <button type="button" class="fx-wallet-filter-pill is-active" data-action="wallet-filter" data-filter="all" aria-selected="true">全部</button>
              <button type="button" class="fx-wallet-filter-pill" data-action="wallet-filter" data-filter="in" aria-selected="false">收入</button>
              <button type="button" class="fx-wallet-filter-pill" data-action="wallet-filter" data-filter="out" aria-selected="false">支出</button>
            </div>
          </div>
          <div class="fx-wallet-list" id="fx-wallet-ledger-list"></div>
          <div id="fx-wallet-ledger-more"></div>
        </section>
      </div>
    </div>`);

  const scrollEl = viewEl.querySelector('#fx-wallet-scroll');
  const titleEl = viewEl.querySelector('#fx-wallet-ledger-title');
  const listEl = viewEl.querySelector('#fx-wallet-ledger-list');
  const moreEl = viewEl.querySelector('#fx-wallet-ledger-more');

  let activeFilter = 'all';
  let filtered = ledger;
  let loaded = 0;
  let loading = false;
  let disposed = false;
  let chunkTimer = null;

  const clearChunkTimer = () => { if (chunkTimer) { clearTimeout(chunkTimer); chunkTimer = null; } };
  store.add(() => { disposed = true; clearChunkTimer(); });

  const renderFilteredList = (filter) => {
    clearChunkTimer();
    loading = false;
    activeFilter = filter;
    filtered = filterLedgerItems(ledger, filter);
    loaded = Math.min(filtered.length, WALLET_CHUNK_SIZE);
    if (titleEl) titleEl.textContent = `交易明细（共 ${filtered.length} 条）`;
    viewEl.querySelectorAll('.fx-wallet-filter-pill').forEach((btn) => {
      const on = btn.getAttribute('data-filter') === filter;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-selected', String(on));
    });
    if (listEl) {
      const emptyDesc = filter === 'in' ? '暂无收入记录' : filter === 'out' ? '暂无支出记录' : '暂无交易流水';
      listEl.innerHTML = filtered.length
        ? filtered.slice(0, loaded).map(renderLedgerRowHtml).join('')
        : renderEmptyState({ desc: emptyDesc, compact: true });
    }
    if (moreEl) {
      moreEl.innerHTML = renderPager({ shownCount: loaded, totalCount: filtered.length, pageSize: WALLET_CHUNK_SIZE, action: 'load-more' });
    }
  };

  const loadNextChunk = () => {
    if (disposed || loading || loaded >= filtered.length) return;
    loading = true;
    if (moreEl) moreEl.innerHTML = renderPager({ shownCount: loaded, totalCount: filtered.length, pageSize: WALLET_CHUNK_SIZE, loading: true });
    chunkTimer = setTimeout(() => {
      chunkTimer = null;
      if (disposed) return;
      const nextEnd = Math.min(filtered.length, loaded + WALLET_CHUNK_SIZE);
      const chunkHtml = filtered.slice(loaded, nextEnd).map(renderLedgerRowHtml).join('');
      if (listEl) {
        if (typeof listEl.insertAdjacentHTML === 'function') listEl.insertAdjacentHTML('beforeend', chunkHtml);
        else p$(listEl).append(chunkHtml);
      }
      loaded = nextEnd;
      loading = false;
      if (moreEl) moreEl.innerHTML = renderPager({ shownCount: loaded, totalCount: filtered.length, pageSize: WALLET_CHUNK_SIZE, action: 'load-more' });
    }, 40);
  };

  renderFilteredList('all');

  bindScrollLoadMore(scrollEl, {
    threshold: 120,
    canLoadMore: () => !disposed && !loading && loaded < filtered.length,
    onLoadMore: loadNextChunk,
    disposables: store,
  });

  store.delegateActions(viewEl, 'click', {
    'load-more': () => loadNextChunk(),
    'wallet-filter': (_ev, btn) => {
      const nextFilter = btn.getAttribute('data-filter') || 'all';
      if (nextFilter !== activeFilter) renderFilteredList(nextFilter);
    },
    'wallet-transfer': () => openTransferFlow({ source: 'wallet', onSent: () => renderWalletView() }),
    'wallet-redpacket': () => openRedPacketFlow({ source: 'wallet', onSent: () => renderWalletView() }),
  });
}
