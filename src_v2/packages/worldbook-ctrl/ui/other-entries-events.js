/**
 * @file other-entries-events.js
 * @description 📖「条目」标签页委托交互：防抖搜索、两级折叠、分组全开/全关、乐观单条开关与检测触发
 */

import { debounce, isValidUid } from '../../../shared/utils/common.js';
import { asElement } from '../../../shared/utils/dom.js';
import { getJQ, toast, updateWorldbookQueued } from '../core/host-env.js';
import { OTHER_ENTRIES_STATE } from '../core/state.js';
import { isOtherEntryTriggered } from '../core/other-classifier.js';
import {
  queueOtherEntryWrite,
  runOtherEntriesDetection,
} from '../core/other-dryrun-queue.js';
import { getOtherEntryLampSvg } from './other-entries-tab.js';

export function updateRowVisual($row, entry) {
  if (!$row || !$row.length || !entry) return;
  const trig = isOtherEntryTriggered(entry, null);
  const enabled = Boolean(entry.enabled);
  $row.toggleClass('is-on', enabled).toggleClass('is-trig', trig);
  $row.find('.wb-other-lamp').html(getOtherEntryLampSvg(entry));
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
  const st = OTHER_ENTRIES_STATE;
  const uidSet = new Set(uids);

  const charItems = st.classified.filter(
    (x) => x.isChar && x.allUids.some((u) => uidSet.has(u))
  );
  const charUidSet = new Set();
  charItems.forEach((ci) => ci.allUids.forEach((u) => charUidSet.add(u)));

  const plainItems = st.allEntries.filter((x) => uidSet.has(x.uid) && !charUidSet.has(x.uid));

  const ops = {};
  let book = '';
  if (charItems.length) book = charItems[0].entry.bookName;
  if (plainItems.length) book = plainItems[0].bookName;

  if (targetVal) {
    charItems.forEach((ci) => {
      const openUid = isValidUid(ci.liteUid)
        ? ci.liteUid
        : isValidUid(ci.plainUid)
          ? ci.plainUid
          : isValidUid(ci.proUid)
            ? ci.proUid
            : null;
      if (isValidUid(openUid)) ops[openUid] = true;
      ci.allUids.forEach((u) => {
        if (u !== openUid) {
          const ae = st.entryByUid.get(u);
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
    const ae = st.entryByUid.get(u);
    if (ae) {
      queueOtherEntryWrite(book, u, ops[uStr], ae.enabled, rollbackVisualByUid);
      ae.enabled = ops[uStr];
      rollbackVisualByUid(u, ae);
    }
  });

  charItems.forEach((ci) => {
    ci.entry.enabled = ci.allUids.some((u) => {
      const ae = st.entryByUid.get(u);
      return ae && ae.enabled;
    });
    rollbackVisualByUid(ci.entry.uid, ci.entry);
  });

  toast('success', `${targetVal ? '已开启 ' : '已关闭 '}${count} 个条目`);
}

function applyOtherSearchFilter(rawVal) {
  const $ = getJQ();
  if (!$) return;
  const v = String(rawVal || '').toLowerCase().trim();
  OTHER_ENTRIES_STATE._searchKw = String(rawVal || '');
  $('#wb-other-search-clear').css('display', rawVal ? 'inline-flex' : 'none');

  $('.wb-other-item').each(function filterItem() {
    const name = String($(this).data('name') || '');
    this.style.display = !v || name.indexOf(v) >= 0 ? '' : 'none';
  });

  if (v) {
    $('.wb-other-l1-body').show();
    $('.wb-other-l2-body').css('display', 'grid');
    $('.wb-other-l1, .wb-other-l2').addClass('is-open');
    $('.wb-other-l1-head, .wb-other-l2-head').addClass('is-open').attr('aria-expanded', 'true');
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
    $('.wb-other-l1, .wb-other-l2').removeClass('is-open');
    $('.wb-other-l1-head, .wb-other-l2-head').removeClass('is-open').attr('aria-expanded', 'false');
  }
}

export function bindOtherSearchListener(store, panelEl) {
  if (!store || !panelEl) return;
  const debouncedFilter = debounce((val) => applyOtherSearchFilter(val), 120);
  store.add(() => debouncedFilter.cancel());
  store.listen(panelEl, 'input', (ev) => {
    const el = asElement(ev.target);
    if (!el || el.id !== 'wb-other-search') return;
    debouncedFilter(/** @type {HTMLInputElement} */ (el).value);
  });
}

export function getOtherTabActions({ renderList, reloadView }) {
  const $ = getJQ();
  return {
    'other-search-clear': () => {
      if (!$) return;
      const $inp = $('#wb-other-search');
      $inp.val('');
      applyOtherSearchFilter('');
      try {
        $inp.focus();
      } catch {
        // ignore
      }
    },
    'other-l1-toggle': (_e, actionEl) => {
      if (!$) return;
      const $group = $(actionEl).closest('.wb-other-l1');
      const $body = $(actionEl).siblings('.wb-other-l1-body');
      const nextOpen = !$group[0]?.classList?.contains('is-open');
      if (nextOpen) $body.show();
      else $body.hide();
      $group.toggleClass('is-open', nextOpen);
      $(actionEl).toggleClass('is-open', nextOpen).attr('aria-expanded', nextOpen ? 'true' : 'false');
    },
    'other-l2-toggle': (e, actionEl) => {
      if (!$) return;
      if (asElement(e.target)?.tagName === 'BUTTON') return;
      const $group = $(actionEl).closest('.wb-other-l2');
      const $body = $(actionEl).siblings('.wb-other-l2-body');
      const nextOpen = !$group[0]?.classList?.contains('is-open');
      if (nextOpen) $body.css('display', 'grid');
      else $body.hide();
      $group.toggleClass('is-open', nextOpen);
      $(actionEl).toggleClass('is-open', nextOpen).attr('aria-expanded', nextOpen ? 'true' : 'false');
    },
    'other-l2-allon': async (e, actionEl) => {
      e.stopPropagation();
      if (!$) return;
      const uids = [];
      $(actionEl)
        .closest('.wb-other-l2')
        .find('.wb-other-item')
        .each(function collectUid() {
          const n = Number($(this).attr('data-uid'));
          if (isValidUid(n)) uids.push(n);
        });
      if (uids.length > 0) await batchToggleL2Group(true, uids);
    },
    'other-l2-alloff': async (e, actionEl) => {
      e.stopPropagation();
      if (!$) return;
      const uids = [];
      $(actionEl)
        .closest('.wb-other-l2')
        .find('.wb-other-item')
        .each(function collectUid() {
          const n = Number($(this).attr('data-uid'));
          if (isValidUid(n)) uids.push(n);
        });
      if (uids.length > 0) await batchToggleL2Group(false, uids);
    },
    'other-item-toggle': (e, actionEl) => {
      e.stopPropagation();
      if (!$) return;
      const rawUid = actionEl.getAttribute('data-uid');
      const uid = rawUid !== null && rawUid !== '' ? Number(rawUid) : NaN;
      const book = actionEl.getAttribute('data-book') || '';
      if (!isValidUid(uid) || !book) return;
      const $row = $(actionEl);
      const st = OTHER_ENTRIES_STATE;

      const cItem = st.classifiedByUid.get(uid);
      const entry = st.entryByUid.get(uid);
      if (!entry && !cItem) return;

      const newVal = !(cItem && cItem.entry ? cItem.entry.enabled : entry.enabled);
      if (cItem && cItem.isChar) {
        if (newVal) {
          const openUid = isValidUid(cItem.liteUid)
            ? cItem.liteUid
            : isValidUid(cItem.plainUid)
              ? cItem.plainUid
              : isValidUid(cItem.proUid)
                ? cItem.proUid
                : null;
          if (isValidUid(openUid)) {
            cItem.entry.enabled = true;
            const aOpen = st.entryByUid.get(openUid);
            if (aOpen) aOpen.enabled = true;
            updateRowVisual($row, cItem.entry);
            queueOtherEntryWrite(book, openUid, true, false, rollbackVisualByUid);
            toast('success', `已开启(Lite)：${cItem.cleanName}`);
          }
        } else {
          cItem.entry.enabled = false;
          updateRowVisual($row, cItem.entry);
          cItem.allUids.forEach((u) => {
            const ae = st.entryByUid.get(u);
            if (ae) {
              ae.enabled = false;
              rollbackVisualByUid(u, ae);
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
    },
    'other-detect': async () => {
      if (OTHER_ENTRIES_STATE.isDetecting) return;
      const st = OTHER_ENTRIES_STATE;
      if (st.triggeredUids.size > 0 && st.showOnlyTriggered) {
        st.showOnlyTriggered = false;
        renderList();
        return;
      }
      await runOtherEntriesDetection((isFinished) => {
        renderList();
        if (isFinished && st.showOnlyTriggered && $) {
          $('.wb-other-l1-body').show();
          $('.wb-other-l2-body').css('display', 'grid');
          $('.wb-other-l1, .wb-other-l2').addClass('is-open');
          $('.wb-other-l1-head, .wb-other-l2-head').addClass('is-open').attr('aria-expanded', 'true');
        }
      });
    },
    'other-reload': async () => {
      OTHER_ENTRIES_STATE._loaded = false;
      OTHER_ENTRIES_STATE.triggeredUids = new Set();
      OTHER_ENTRIES_STATE.triggeredTokenCount = null;
      OTHER_ENTRIES_STATE.showOnlyTriggered = false;
      await reloadView(true);
    },
    'other-allon': async () => {
      const st = OTHER_ENTRIES_STATE;
      const charItems = st.classified.filter((x) => x.isChar && !x.entry.enabled);
      const plainItems = st.classified.filter((x) => !x.isChar && !x.entry.enabled);
      if (charItems.length === 0 && plainItems.length === 0) {
        return toast('info', '所有条目已全部开启');
      }

      const ops = {};
      charItems.forEach((ci) => {
        const openUid = isValidUid(ci.liteUid)
          ? ci.liteUid
          : isValidUid(ci.plainUid)
            ? ci.plainUid
            : isValidUid(ci.proUid)
              ? ci.proUid
              : null;
        if (isValidUid(openUid)) ops[openUid] = true;
      });
      plainItems.forEach((x) => (ops[x.entry.uid] = true));

      const byBook = {};
      for (const uStr of Object.keys(ops)) {
        const u = Number(uStr);
        const ae = st.entryByUid.get(u);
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
        const ae2 = st.entryByUid.get(u2);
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
    },
  };
}
