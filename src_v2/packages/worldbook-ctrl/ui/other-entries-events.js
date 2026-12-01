/**
 * @file other-entries-events.js
 * @description 📖「条目」标签页交互绑定：即时 DOM 搜索、两级折叠、分组全开/全关、乐观单条开关与检测按钮
 */

import { SWITCHER_CONFIG } from '../data/config.js';
import { getJQ, toast, updateWorldbookQueued } from '../core/host-env.js';
import { OTHER_ENTRIES_STATE } from '../core/state.js';
import { isOtherEntryTriggered } from '../core/other-classifier.js';
import {
  queueOtherEntryWrite,
  runOtherEntriesDetection,
} from '../core/other-dryrun-queue.js';

export function updateRowVisual($row, entry) {
  const trig = isOtherEntryTriggered(entry, null);
  const enabled = entry.enabled;
  const C = SWITCHER_CONFIG.colors;
  $row.css('background', trig ? 'rgba(236,201,75,0.18)' : 'rgba(255,255,255,0.03)');
  $row.find('span').first().css('color', enabled ? '#e2e8f0' : '#718096');
  $row.find('span').last().css('background', enabled ? (trig ? C.storyActive : C.pro) : C.inactive);
}

export function rollbackVisualByUid(uid, entry) {
  const $ = getJQ();
  if (!$) return;
  const $row = $(`.wb-other-item[data-uid='${uid}']`);
  if ($row.length) updateRowVisual($row, entry);
}

async function batchToggleL2Group(targetVal, uids) {
  const $ = getJQ();
  if (!$ || !uids || uids.length === 0) return;
  const uidSet = new Set(uids);

  const charItems = OTHER_ENTRIES_STATE.classified.filter(
    (x) => x.isChar && x.allUids.some((u) => uidSet.has(u))
  );
  const charUidSet = new Set();
  charItems.forEach((ci) => ci.allUids.forEach((u) => charUidSet.add(u)));

  const plainItems = OTHER_ENTRIES_STATE.allEntries.filter(
    (x) => uidSet.has(x.uid) && !charUidSet.has(x.uid)
  );

  const ops = {};
  let book = '';
  if (charItems.length) book = charItems[0].entry.bookName;
  if (plainItems.length) book = plainItems[0].bookName;

  if (targetVal) {
    charItems.forEach((ci) => {
      const openUid = ci.liteUid || ci.plainUid || ci.proUid;
      if (openUid) ops[openUid] = true;
      ci.allUids.forEach((u) => {
        if (u !== openUid) {
          const ae = OTHER_ENTRIES_STATE.allEntries.find((x) => x.uid === u);
          if (ae && ae.enabled) ops[u] = false;
        }
      });
    });
    plainItems.forEach((x) => {
      if (!x.enabled) ops[x.uid] = true;
    });
  } else {
    charItems.forEach((ci) => ci.allUids.forEach((u) => (ops[u] = false)));
    plainItems.forEach((x) => {
      if (x.enabled) ops[x.uid] = false;
    });
  }

  const opUids = Object.keys(ops);
  if (opUids.length === 0) {
    toast('info', `该分组已经是${targetVal ? '全部开启' : '全部关闭'}状态`);
    return;
  }

  const count = targetVal
    ? charItems.length + plainItems.filter((x) => !x.enabled && ops[x.uid]).length
    : charItems.length + plainItems.filter((x) => x.enabled).length;

  opUids.forEach((uStr) => {
    const u = Number(uStr);
    const ae = OTHER_ENTRIES_STATE.allEntries.find((x) => x.uid === u);
    if (ae) {
      queueOtherEntryWrite(book, u, ops[uStr], ae.enabled, rollbackVisualByUid);
      ae.enabled = ops[uStr];
      const $row = $(`.wb-other-item[data-uid='${u}']`);
      if ($row.length) updateRowVisual($row, ae);
    }
  });

  charItems.forEach((ci) => {
    ci.entry.enabled = ci.allUids.some((u) => {
      const ae = OTHER_ENTRIES_STATE.allEntries.find((x) => x.uid === u);
      return ae && ae.enabled;
    });
    const $ciRow = $(`.wb-other-item[data-uid='${ci.entry.uid}']`);
    if ($ciRow.length) updateRowVisual($ciRow, ci.entry);
  });

  toast('success', `${targetVal ? '已开启 ' : '已关闭 '}${count} 个条目`);
}

export function bindOtherEntriesEvents({ renderList, reloadView }) {
  const $ = getJQ();
  if (!$) return;

  $('#wb-global-btns')
    .off('input', '#wb-other-search')
    .on('input', '#wb-other-search', function handleSearchInput() {
      const v = String($(this).val() || '').toLowerCase().trim();
      OTHER_ENTRIES_STATE._searchKw = String($(this).val() || '');
      $('#wb-other-search-clear').toggle(Boolean(this.value));

      $('.wb-other-item').each(function filterItem() {
        const name = String($(this).data('name') || '');
        this.style.display = !v || name.indexOf(v) >= 0 ? '' : 'none';
      });

      if (v) {
        $('.wb-other-l1-body').show();
        $('.wb-other-l2-body').css('display', 'grid');
        $('.wb-other-l2, .wb-other-l1').each(function checkGroup() {
          const has =
            $(this)
              .find('.wb-other-item')
              .filter(function isVis() {
                return this.style.display !== 'none';
              }).length > 0;
          this.style.display = has ? '' : 'none';
        });
      } else {
        $('.wb-other-item, .wb-other-l2, .wb-other-l1').css('display', '');
        $('.wb-other-l1-body, .wb-other-l2-body').hide();
      }
    });

  $('#wb-global-btns')
    .off('click', '#wb-other-search-clear')
    .on('click', '#wb-other-search-clear', () => {
      const $inp = $('#wb-other-search');
      $inp.val('').trigger('input');
      try {
        $inp.focus();
      } catch {
        // ignore
      }
    });

  $('#wb-switcher-list')
    .off('click', '.wb-other-l1-head')
    .on('click', '.wb-other-l1-head', function toggleL1() {
      $(this).siblings('.wb-other-l1-body').toggle();
    });

  $('#wb-switcher-list')
    .off('click', '.wb-other-l2-head')
    .on('click', '.wb-other-l2-head', function toggleL2(e) {
      if ($(e.target).is('button')) return;
      const $body = $(this).siblings('.wb-other-l2-body');
      if ($body.is(':visible')) $body.hide();
      else $body.css('display', 'grid');
    });

  $('#wb-switcher-list')
    .off('click', '.wb-other-l2-allon')
    .on('click', '.wb-other-l2-allon', async function allOnClick(e) {
      e.stopPropagation();
      const uids = [];
      $(this)
        .closest('.wb-other-l2')
        .find('.wb-other-item')
        .each(function collectUid() {
          uids.push(Number($(this).attr('data-uid')));
        });
      if (uids.length > 0) await batchToggleL2Group(true, uids);
    });

  $('#wb-switcher-list')
    .off('click', '.wb-other-l2-alloff')
    .on('click', '.wb-other-l2-alloff', async function allOffClick(e) {
      e.stopPropagation();
      const uids = [];
      $(this)
        .closest('.wb-other-l2')
        .find('.wb-other-item')
        .each(function collectUid() {
          uids.push(Number($(this).attr('data-uid')));
        });
      if (uids.length > 0) await batchToggleL2Group(false, uids);
    });

  $('#wb-switcher-list')
    .off('click', '.wb-other-item')
    .on('click', '.wb-other-item', async function itemClick(e) {
      e.stopPropagation();
      const uid = Number($(this).data('uid'));
      const book = String($(this).data('book') || '');
      if (!uid || !book) return;
      const $row = $(this);

      const cItem = OTHER_ENTRIES_STATE.classified.find((x) => x.entry && x.entry.uid === uid);
      const entry = OTHER_ENTRIES_STATE.allEntries.find((x) => x.uid === uid);
      if (!entry && !cItem) return;

      const newVal = !(cItem && cItem.entry ? cItem.entry.enabled : entry.enabled);
      if (cItem && cItem.isChar) {
        if (newVal) {
          const openUid = cItem.liteUid || cItem.plainUid || cItem.proUid;
          if (openUid) {
            cItem.entry.enabled = true;
            const aOpen = OTHER_ENTRIES_STATE.allEntries.find((x) => x.uid === openUid);
            if (aOpen) aOpen.enabled = true;
            updateRowVisual($row, cItem.entry);
            queueOtherEntryWrite(book, openUid, true, false, rollbackVisualByUid);
            toast('success', `已开启(Lite)：${cItem.cleanName}`);
          }
        } else {
          cItem.entry.enabled = false;
          updateRowVisual($row, cItem.entry);
          cItem.allUids.slice().forEach((u) => {
            const ae = OTHER_ENTRIES_STATE.allEntries.find((x) => x.uid === u);
            if (ae) {
              ae.enabled = false;
              const $subRow = $(`.wb-other-item[data-uid='${u}']`);
              if ($subRow.length) updateRowVisual($subRow, ae);
            }
            queueOtherEntryWrite(book, u, false, true, rollbackVisualByUid);
          });
          toast(
            cItem.isProLiteChar ? 'warning' : 'success',
            cItem.isProLiteChar
              ? `已关闭：${cItem.cleanName}（Pro/Lite 条目已关闭，不会被自动扫描触发）`
              : `已关闭：${cItem.cleanName}`
          );
        }
        return;
      }

      entry.enabled = newVal;
      updateRowVisual($row, entry);
      queueOtherEntryWrite(book, uid, newVal, !newVal, rollbackVisualByUid);
      toast(
        'success',
        `${newVal ? '已开启' : '已关闭'}：${(entry.name || '').replace(/^[^\u4e00-\u9fff]+/, '')}`
      );
    });

  $('#wb-other-detect')
    .off('click')
    .on('click', async () => {
      if (OTHER_ENTRIES_STATE.isDetecting) return;
      const st = OTHER_ENTRIES_STATE;
      if (st.triggeredUids.size > 0 && st.showOnlyTriggered) {
        st.showOnlyTriggered = false;
        renderList();
        return;
      }
      await runOtherEntriesDetection((isFinished) => {
        renderList();
        if (isFinished && st.showOnlyTriggered) {
          $('.wb-other-l1-body').show();
          $('.wb-other-l2-body').css('display', 'grid');
        }
      });
    });

  $('#wb-other-reload')
    .off('click')
    .on('click', async () => {
      OTHER_ENTRIES_STATE._loaded = false;
      OTHER_ENTRIES_STATE.triggeredUids = new Set();
      OTHER_ENTRIES_STATE.triggeredTokenCount = null;
      OTHER_ENTRIES_STATE.showOnlyTriggered = false;
      await reloadView(true);
    });

  $('#wb-other-allon')
    .off('click')
    .on('click', async () => {
      const st = OTHER_ENTRIES_STATE;
      const charItems = st.classified.filter((x) => x.isChar && !x.entry.enabled);
      const plainItems = st.classified.filter((x) => !x.isChar && !x.entry.enabled);
      if (charItems.length === 0 && plainItems.length === 0) {
        return toast('info', '所有条目已全部开启');
      }

      const ops = {};
      charItems.forEach((ci) => {
        const openUid = ci.liteUid || ci.plainUid || ci.proUid;
        if (openUid) ops[openUid] = true;
      });
      plainItems.forEach((x) => (ops[x.entry.uid] = true));

      const byBook = {};
      for (const uStr of Object.keys(ops)) {
        const u = Number(uStr);
        const ae = st.allEntries.find((x) => x.uid === u);
        if (ae) {
          if (!byBook[ae.bookName]) byBook[ae.bookName] = {};
          byBook[ae.bookName][u] = true;
        }
      }

      for (const book of Object.keys(byBook)) {
        const uidSet = byBook[book];
        try {
          await updateWorldbookQueued(book, (entries) =>
            entries.map((en) => (uidSet[en.uid] ? { ...en, enabled: true } : en))
          );
        } catch (err) {
          toast('error', '批量开启失败: ' + err.message);
        }
      }

      for (const uStr of Object.keys(ops)) {
        const u2 = Number(uStr);
        const ae2 = st.allEntries.find((x) => x.uid === u2);
        if (ae2) {
          ae2.enabled = true;
          rollbackVisualByUid(u2, ae2);
        }
      }
      charItems.forEach((ci) => {
        ci.entry.enabled = true;
        rollbackVisualByUid(ci.entry.uid, ci.entry);
      });
      plainItems.forEach((x) => (x.entry.enabled = true));

      toast(
        'success',
        `已开启 ${charItems.length + plainItems.length} 个条目${charItems.length ? '（角色条目默认开启 Lite）' : ''}`
      );
    });
}
