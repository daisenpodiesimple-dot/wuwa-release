/**
 * @file other-entries-tab.js
 * @description 📖「条目」标签页顶栏与分类折叠双列树批量渲染
 */

import { escHtml } from '../../../shared/utils/dom.js';
import { SWITCHER_CONFIG, OTHER_ENTRIES_CONFIG } from '../data/config.js';
import { getJQ, getContextSafe } from '../core/host-env.js';
import { OTHER_ENTRIES_STATE } from '../core/state.js';
import { isOtherEntryTriggered, loadOtherEntriesData } from '../core/other-classifier.js';

function renderOtherItemHtml(item) {
  const e = item.entry;
  const enabled = e.enabled;
  const trig = isOtherEntryTriggered(e, item);
  const searchName = `${item.cleanName} ${e.name || ''}`.toLowerCase();
  const cls = `wb-other-item${enabled ? ' is-on' : ''}${trig ? ' is-trig' : ''}`;

  return (
    `<div class='${cls}' data-action='other-item-toggle' data-uid='${e.uid}' data-book='${escHtml(e.bookName)}' data-name='${escHtml(searchName)}' title='${escHtml(e.name || '')}'>` +
      `<span class='wb-other-item-lbl'>${trig ? '⚡ ' : ''}${escHtml(item.cleanName)}</span>` +
      `<span class='wb-other-dot'></span>` +
    `</div>`
  );
}

export function renderOtherEntriesList() {
  const $ = getJQ();
  if (!$) return;
  const st = OTHER_ENTRIES_STATE;
  const data = st.classified;
  const C = SWITCHER_CONFIG.colors;

  const hasTriggered = st.triggeredUids.size > 0;
  const inOnlyMode = hasTriggered && st.showOnlyTriggered;
  const showToken = inOnlyMode && st.triggeredTokenCount !== null;
  const detectLabel = st.isDetecting
    ? '⏳ 检测中...'
    : inOnlyMode
      ? '❌ 取消检测'
      : '🧪 检测触发';

  if ($('#wb-other-search').length === 0) {
    const topbar =
      `<div class='wb-other-topbar'>` +
        `<div class='wb-other-swrap'>` +
          `<input type='text' id='wb-other-search' placeholder='🔍 搜索...' value='${escHtml(st._searchKw || '')}'>` +
          `<span id='wb-other-search-clear' data-action='other-search-clear' style='display:${st._searchKw ? 'block' : 'none'};'>✕</span>` +
        `</div>` +
        `<button id='wb-other-detect' class='wb-other-tbtn' data-action='other-detect' style='background:${inOnlyMode ? C.summaryOn : '#4a5568'};font-weight:bold;' ${st.isDetecting ? 'disabled' : ''}>${detectLabel}</button>` +
        `<button id='wb-other-reload' class='wb-other-tbtn' data-action='other-reload' title='重新读取世界书'>🔄</button>` +
        `<button id='wb-other-allon' class='wb-other-tbtn' data-action='other-allon' title='开启当前检测到但被关闭的条目' style='background:#2f8f5b;'>✅ 全开</button>` +
        `<span id='wb-other-token-badge' style='display:${showToken ? 'inline' : 'none'};'>${showToken ? `⚡ ${st.triggeredTokenCount}` : ''}</span>` +
      `</div>`;
    $('#wb-global-btns').show().html(topbar);
  } else {
    $('#wb-global-btns').show();
    $('#wb-other-detect')
      .prop('disabled', st.isDetecting)
      .text(detectLabel)
      .css('background', inOnlyMode ? C.summaryOn : '#4a5568');
    $('#wb-other-token-badge')
      .text(showToken ? `⚡ ${st.triggeredTokenCount}` : '')
      .css('display', showToken ? 'inline' : 'none');
  }

  const byL1 = {};
  for (const x of data) {
    if (!byL1[x.l1]) byL1[x.l1] = {};
    if (!byL1[x.l1][x.l2]) byL1[x.l1][x.l2] = [];
    byL1[x.l1][x.l2].push(x);
  }

  const kw = (st._searchKw || '').trim().toLowerCase();
  const vis = (item) => {
    if (
      kw &&
      item.cleanName.toLowerCase().indexOf(kw) < 0 &&
      (item.entry.name || '').toLowerCase().indexOf(kw) < 0
    ) {
      return false;
    }
    if (st.showOnlyTriggered && !isOtherEntryTriggered(item.entry, item)) return false;
    return true;
  };

  const regionOrderNames = (OTHER_ENTRIES_CONFIG.REGION_ORDER || []).map((s) => {
    const idx = s.indexOf(' ');
    return idx >= 0 ? s.slice(idx + 1) : s;
  });
  const stripLeadingEmojiLabel = (key) => {
    const idx = key.indexOf(' ');
    return idx >= 0 ? key.slice(idx + 1) : key;
  };

  const parts = [];
  let hasAny = false;

  for (const l1 of OTHER_ENTRIES_CONFIG.L1_ORDER) {
    const l2map = byL1[l1];
    if (!l2map) continue;
    const l2keys = Object.keys(l2map).sort((a, b) => {
      let ia = regionOrderNames.indexOf(stripLeadingEmojiLabel(a));
      let ib = regionOrderNames.indexOf(stripLeadingEmojiLabel(b));
      if (ia < 0) ia = 9999;
      if (ib < 0) ib = 9999;
      if (ia !== ib) return ia - ib;
      return a < b ? -1 : a > b ? 1 : 0;
    });

    const visInL1 = l2keys.flatMap((k) => l2map[k]).filter(vis);
    if (visInL1.length === 0) continue;
    hasAny = true;

    const innerParts = [];
    for (const l2 of l2keys) {
      const items = l2map[l2].filter(vis);
      if (items.length === 0) continue;
      const bookAttr = escHtml(items[0].entry.bookName);
      innerParts.push(
        `<div class='wb-other-l2'>` +
          `<div class='wb-other-l2-head' data-action='other-l2-toggle' data-l2='${escHtml(l2)}' data-book='${bookAttr}'>` +
            `<span>${escHtml(l2)} <span style='opacity:0.6;font-size:10px;'>(${items.length})</span></span>` +
            `<button class='wb-other-l2-allon' data-action='other-l2-allon' data-l1='${escHtml(l1)}' data-l2='${escHtml(l2)}' data-book='${bookAttr}'>全开</button>` +
            `<button class='wb-other-l2-alloff' data-action='other-l2-alloff' data-l1='${escHtml(l1)}' data-l2='${escHtml(l2)}' data-book='${bookAttr}'>全关</button>` +
            `<span style='opacity:0.8;margin-left:4px;'>▾</span>` +
          `</div>` +
          `<div class='wb-other-l2-body'>${items.map((it) => renderOtherItemHtml(it)).join('')}</div>` +
        `</div>`
      );
    }

    parts.push(
      `<div class='wb-other-l1'>` +
        `<div class='wb-other-l1-head' data-action='other-l1-toggle'>` +
          `<span>${escHtml(l1)}</span><span style='font-size:11px;opacity:0.9;'>${visInL1.length} 项 ▾</span>` +
        `</div>` +
        `<div class='wb-other-l1-body'>${innerParts.join('')}</div>` +
      `</div>`
    );
  }

  if (!hasAny) {
    parts.push(`<div class='wb-msg-muted'>${kw ? '未匹配到条目' : '没有可显示的条目'}</div>`);
  }

  $('#wb-switcher-list').css('display', 'block').html(parts.join(''));
}

export async function renderOtherEntriesView(forceReload = false) {
  const $ = getJQ();
  if (!$) return;
  const ctx = getContextSafe();
  const curChatId = ctx ? ctx.chatId || ctx.chat_id || '' : '';
  const cacheValid =
    !forceReload &&
    OTHER_ENTRIES_STATE._loaded &&
    OTHER_ENTRIES_STATE._loadedChatId === curChatId &&
    OTHER_ENTRIES_STATE.classified.length > 0;

  if (cacheValid) {
    renderOtherEntriesList();
    return;
  }

  $('#wb-switcher-list').html(`<div class='wb-msg-muted'>📖 正在读取世界书...</div>`);
  try {
    const res = await loadOtherEntriesData();
    if (!res.ok) {
      $('#wb-switcher-list').html(res.errorHtml);
      return;
    }
    renderOtherEntriesList();
  } catch (e) {
    console.error('[WuWa OtherEntries] render failed:', e);
    $('#wb-switcher-list').html(`<div class='wb-msg-error'>加载失败: ${escHtml(e.message)}</div>`);
  }
}
