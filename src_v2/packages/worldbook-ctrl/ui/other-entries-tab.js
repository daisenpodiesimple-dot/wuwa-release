/**
 * @file other-entries-tab.js
 * @description 📖「条目」标签页顶栏与分类折叠双列树渲染
 */

import { escHtml } from '../../../shared/utils/dom.js';
import { SWITCHER_CONFIG, OTHER_ENTRIES_CONFIG } from '../data/config.js';
import { getJQ, getContextSafe } from '../core/host-env.js';
import { OTHER_ENTRIES_STATE } from '../core/state.js';
import { isOtherEntryTriggered, loadOtherEntriesData } from '../core/other-classifier.js';
import { bindOtherEntriesEvents } from './other-entries-events.js';

function escAttr(str) {
  return String(str || '').replace(/&/g, '&amp;').replace(/'/g, '&#39;').replace(/"/g, '&quot;');
}

function renderOtherItemHtml(item, C) {
  const e = item.entry;
  const enabled = e.enabled;
  const trig = isOtherEntryTriggered(e, item);
  const bg = trig ? 'rgba(236,201,75,0.18)' : 'rgba(255,255,255,0.03)';
  const border = trig ? `1px solid ${C.storyActive}` : '1px solid transparent';
  const dotColor = enabled ? (trig ? C.storyActive : C.pro) : C.inactive;
  const searchName = `${item.cleanName} ${e.name || ''}`.toLowerCase();

  return (
    `<div class='wb-other-item' data-uid='${e.uid}' data-book='${escAttr(e.bookName)}' data-name='${escAttr(searchName)}' ` +
    `style='display:flex;align-items:center;justify-content:space-between;padding:3px 6px;background:${bg};border:${border};border-radius:3px;cursor:pointer;font-size:12px;min-width:0;overflow:hidden;' ` +
    `title='${escAttr(e.name || '')}'>` +
    `<span style='flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:${enabled ? '#e2e8f0' : '#718096'};'>${trig ? '⚡ ' : ''}${escHtml(item.cleanName)}</span>` +
    `<span style='width:10px;height:10px;border-radius:50%;background:${dotColor};flex-shrink:0;'></span>` +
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
      `<div style='display:flex;gap:4px;align-items:center;flex-wrap:nowrap;overflow:hidden;'>` +
      `<div style='position:relative;flex:1;display:flex;min-width:50px;'>` +
      `<input type='text' id='wb-other-search' placeholder='🔍 搜索...' value='${escAttr(st._searchKw || '')}' style='width:100%;min-width:0;box-sizing:border-box;padding:5px 22px 5px 7px;border-radius:4px;border:1px solid ${C.border};background:#2d3748;color:white;font-size:clamp(10px,2.2vw,12px);'>` +
      `<span id='wb-other-search-clear' style='display:${st._searchKw ? 'block' : 'none'};position:absolute;right:7px;top:50%;transform:translateY(-50%);cursor:pointer;color:#718096;font-size:12px;line-height:1;user-select:none;'>✕</span>` +
      `</div>` +
      `<button id='wb-other-detect' style='background:${inOnlyMode ? C.summaryOn : '#4a5568'};color:white;border:none;padding:5px 8px;border-radius:4px;cursor:pointer;font-size:clamp(10px,2.2vw,12px);font-weight:bold;white-space:nowrap;' ${st.isDetecting ? 'disabled' : ''}>${detectLabel}</button>` +
      `<button id='wb-other-reload' title='重新读取世界书' style='background:#4a5568;color:white;border:none;padding:5px 8px;border-radius:4px;cursor:pointer;font-size:clamp(10px,2.2vw,12px);white-space:nowrap;'>🔄</button>` +
      `<button id='wb-other-allon' title='开启当前检测到但被关闭的条目' style='background:#2f8f5b;color:white;border:none;padding:5px 8px;border-radius:4px;cursor:pointer;font-size:clamp(10px,2.2vw,12px);white-space:nowrap;'>✅ 全开</button>` +
      `<span id='wb-other-token-badge' style='display:${showToken ? 'inline' : 'none'};color:${C.summaryActive};font-size:clamp(10px,2vw,12px);white-space:nowrap;max-width:35%;overflow:hidden;text-overflow:ellipsis;'>${showToken ? `⚡ ${st.triggeredTokenCount}` : ''}</span>` +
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
      const bookAttr = escAttr(items[0].entry.bookName);
      innerParts.push(
        `<div class='wb-other-l2' style='margin:3px 0;'>` +
          `<div class='wb-other-l2-head' style='padding:4px 8px;background:#3a4357;color:#cbd5e0;cursor:pointer;display:flex;justify-content:space-between;align-items:center;font-size:12px;border-radius:3px;' data-l2='${escAttr(l2)}' data-book='${bookAttr}'>` +
          `<span>${escHtml(l2)} <span style='opacity:0.6;font-size:10px;'>(${items.length})</span></span>` +
          `<button class='wb-other-l2-allon' style='background:#2f8f5b;color:white;border:none;padding:1px 6px;border-radius:2px;cursor:pointer;font-size:10px;margin-left:auto;' data-l1='${escAttr(l1)}' data-l2='${escAttr(l2)}' data-book='${bookAttr}'>全开</button>` +
          `<button class='wb-other-l2-alloff' style='background:#744256;color:white;border:none;padding:1px 6px;border-radius:2px;cursor:pointer;font-size:10px;margin-left:2px;' data-l1='${escAttr(l1)}' data-l2='${escAttr(l2)}' data-book='${bookAttr}'>全关</button>` +
          `<span style='opacity:0.8;margin-left:4px;'>▾</span></div>` +
          `<div class='wb-other-l2-body' style='display:none;padding:4px 2px;grid-template-columns:repeat(2,minmax(0,1fr));gap:3px 8px;'>${items.map((it) => renderOtherItemHtml(it, C)).join('')}</div></div>`
      );
    }

    parts.push(
      `<div class='wb-other-l1' style='margin:6px 0;border:1px solid ${C.border};border-radius:6px;overflow:hidden;flex-shrink:0;'>` +
        `<div class='wb-other-l1-head' style='padding:8px 10px;background:#2d3748;color:#e2e8f0;cursor:pointer;display:flex;justify-content:space-between;align-items:center;font-weight:bold;font-size:13px;'>` +
        `<span>${escHtml(l1)}</span><span style='font-size:11px;opacity:0.9;'>${visInL1.length} 项 ▾</span></div>` +
        `<div class='wb-other-l1-body' style='display:none;padding:4px 6px;'>${innerParts.join('')}</div></div>`
    );
  }

  if (!hasAny) {
    parts.push(
      `<div style='text-align:center;color:#718096;padding:30px;'>${kw ? '未匹配到条目' : '没有可显示的条目'}</div>`
    );
  }

  $('#wb-switcher-list').css('display', 'block').html(parts.join(''));
  bindOtherEntriesEvents({
    renderList: renderOtherEntriesList,
    reloadView: renderOtherEntriesView,
  });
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

  $('#wb-switcher-list').html(
    "<div style='text-align:center;color:#718096;padding:20px;'>📖 正在读取世界书...</div>"
  );
  try {
    const res = await loadOtherEntriesData();
    if (!res.ok) {
      $('#wb-switcher-list').html(res.errorHtml);
      return;
    }
    renderOtherEntriesList();
  } catch (e) {
    console.error('[WuWa OtherEntries] render failed:', e);
    $('#wb-switcher-list').html(
      `<div style='text-align:center;color:#fc8181;padding:20px;'>加载失败: ${escHtml(e.message)}</div>`
    );
  }
}
