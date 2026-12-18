/**
 * @file proactive-modals-ui.js
 * @description 飞讯主动消息状态监视器、开关联动与黑白名单管理弹窗
 */

import { DisposableStore, escHtml } from '../../../shared/utils/dom.js';
import { getHostDoc, getJQ } from '../core/host-env.js';
import { uiState } from '../core/state.js';
import { registerRuntimeResettable } from '../core/services/store-kit.js';
import { getFxGlobalConfig, saveFxGlobalConfig } from '../core/storage-config.js';
import { getCurrentGameTime, getDisplayName, fxResolveAvatar } from '../core/time-quote.js';
import { setConditionalVisible } from './kit/conditional-fold.js';
import {
  getProactiveConfig,
  saveProactiveConfig,
  getFemaleCharMap,
  isFeixunCharValid,
  matchesGenderFilter,
  getCharAffinity,
  buildProactiveCandidates,
  triggerProactiveOnce,
  isInProactiveQuietHours,
} from '../core/proactive-engine.js';
import { openModal, closeModal } from './kit/dialog.js';
import { showToast } from './kit/toast.js';
import { bindAvatarFallback } from './kit/avatar-media.js';
import { getSortedUnlockedChars, buildCharPickerListHtml } from './group-modals-render.js';

let proactiveModalsStore = null;

function ensureQuietHourOptions(p$) {
  const $s = p$('#fx-cfg-proquiet-start');
  const $e = p$('#fx-cfg-proquiet-end');
  if (!$s.length || $s.children().length > 0) return;
  for (let h = 0; h <= 23; h++) {
    const lbl = `${String(h).padStart(2, '0')}:00`;
    $s.append(`<option value="${h}">${lbl}</option>`);
  }
  for (let h = 0; h <= 24; h++) {
    const lbl = `${String(h).padStart(2, '0')}:00`;
    $e.append(`<option value="${h}">${lbl}</option>`);
  }
}

export function fillProactiveSettingsUI(fxSyncSeg) {
  const p$ = getJQ();
  if (!p$) return;
  ensureQuietHourOptions(p$);
  const cfg = getFxGlobalConfig();
  const pros = getProactiveConfig();
  p$('#fx-cfg-proactive-enabled').prop('checked', Boolean(pros.enabled));
  p$('#fx-cfg-proactive-aff').prop('checked', Boolean(pros.affinity_weight));
  p$('#fx-cfg-affmin').val(typeof pros.affinity_threshold === 'number' ? pros.affinity_threshold : 50);
  p$('#fx-cfg-proactive-streak').prop('checked', Boolean(pros.suppress_streak));
  p$('#fx-cfg-proactive-notify').prop('checked', cfg.proactive_notify);
  const qOn = pros.quiet_hours_enabled !== false;
  p$('#fx-cfg-proactive-quiet').prop('checked', qOn);
  p$('#fx-cfg-proquiet-start').val(String(pros.quiet_start ?? 0));
  p$('#fx-cfg-proquiet-end').val(String(pros.quiet_end ?? 8));
  setConditionalVisible(getHostDoc()?.getElementById?.('fx-proactive-quiet-row'), qOn, { display: 'flex' });
  const isCus = pros.mode === 'custom';
  p$('#fx-cfg-proactive-mode').prop('checked', isCus);
  fxSyncSeg('fx-seg-promode', isCus ? 'cus' : 'def');
  const gFilter = ['all', 'female', 'male'].includes(pros.gender_filter) ? pros.gender_filter : 'all';
  p$('#fx-cfg-proactive-gender').val(gFilter);
  fxSyncSeg('fx-seg-progender', gFilter);
  p$('#fx-cfg-profloor').val(pros.floor_gap); p$('#val-profloor').val(pros.floor_gap);
  p$('#fx-cfg-proprob').val(pros.probability); p$('#val-proprob').val(pros.probability);

  try { buildProactiveCandidates(pros); } catch { /* ignore */ }
  const nextFloor = pros.last_floor + pros.floor_gap;
  const lastName = pros.last_result_name ? escHtml(getDisplayName(pros.last_result_name)) : '—';
  let resultText = '—';
  if (pros.last_result === 'hit') resultText = '成功（已发送）';
  else if (pros.last_result === 'miss_prob') resultText = '未中（概率未命中）';
  else if (pros.last_result === 'miss_nocand') resultText = '未中（无合格候选人）';
  else if (pros.last_result === 'miss_skip') resultText = '未中（角色不便通讯跳过）';
  else if (pros.last_result === 'miss_quiet') resultText = '未发（处于免打扰时段）';
  const qStart = pros.quiet_start ?? 0;
  const qEnd = pros.quiet_end ?? 8;
  const qSame = qStart === qEnd % 24 && !(qStart === 0 && qEnd === 24);
  const qDesc = pros.quiet_hours_enabled === false
    ? '已关闭'
    : qSame
      ? `${String(qStart).padStart(2, '0')}:00 ~ ${String(qEnd).padStart(2, '0')}:00（起止相同未生效）`
      : `${String(qStart).padStart(2, '0')}:00 ~ ${String(qEnd).padStart(2, '0')}:00${isInProactiveQuietHours(pros, getCurrentGameTime()) ? '（生效中）' : ''}`;
  p$('#fx-proactive-monitor').html(
    `<span class="mm-k">上次触发楼层</span><b>${pros.last_floor}</b><span class="mm-sep">·</span>` +
    `<span class="mm-k">下次触发楼层</span><b>${nextFloor}</b><br>` +
    `<span class="mm-k">上次触发角色</span><b>${lastName}</b><span class="mm-sep">·</span>` +
    `<span class="mm-k">上次结果</span><b>${resultText}</b><br>` +
    `<span class="mm-k">免打扰时段</span><b>${qDesc}</b><span class="mm-sep">·</span>` +
    `<span class="mm-k">好感门槛</span><b>${typeof pros.affinity_threshold === 'number' ? pros.affinity_threshold : 50}</b>（跳过 <b>${uiState.proactiveSkippedByAffinity}</b> 人）`
  );
}

export function bindProactiveModalsEvents(fxSyncSeg, disposables = null) {
  const p$ = getJQ();
  if (!p$) return;

  proactiveModalsStore?.dispose();
  const store = new DisposableStore();
  proactiveModalsStore = store;
  registerRuntimeResettable('terminal:proactive-modals', () => {
    proactiveModalsStore?.dispose();
    proactiveModalsStore = null;
  }, { scope: 'teardown' });
  if (disposables?.add) disposables.add(() => store.dispose());

  const listenAll = (sel, evt, fn) => {
    const $els = p$(sel);
    for (let i = 0; i < $els.length; i++) store.listen($els[i], evt, fn);
  };

  const wlModalEl = p$('#fx-proactive-wl-modal')[0];
  const blModalEl = p$('#fx-proactive-bl-modal')[0];
  if (wlModalEl) bindAvatarFallback(wlModalEl, { disposables: store });
  if (blModalEl) bindAvatarFallback(blModalEl, { disposables: store });

  const saveProactiveFromUI = async () => {
    const pros = getProactiveConfig();
    pros.enabled = p$('#fx-cfg-proactive-enabled').is(':checked');
    pros.affinity_weight = p$('#fx-cfg-proactive-aff').is(':checked');
    pros.affinity_threshold = Math.max(0, Math.min(100, parseInt(p$('#fx-cfg-affmin').val(), 10) || 0));
    p$('#fx-cfg-affmin').val(pros.affinity_threshold);
    pros.suppress_streak = p$('#fx-cfg-proactive-streak').is(':checked');
    pros.mode = p$('#fx-cfg-proactive-mode').is(':checked') ? 'custom' : 'default';
    const gf = String(p$('#fx-cfg-proactive-gender').val() || 'all');
    pros.gender_filter = ['all', 'female', 'male'].includes(gf) ? gf : 'all';
    pros.floor_gap = parseInt(p$('#fx-cfg-profloor').val(), 10) || 6;
    pros.probability = parseInt(p$('#fx-cfg-proprob').val(), 10) || 30;
    pros.quiet_hours_enabled = p$('#fx-cfg-proactive-quiet').is(':checked');
    pros.quiet_start = parseInt(p$('#fx-cfg-proquiet-start').val(), 10) || 0;
    const rawEnd = parseInt(p$('#fx-cfg-proquiet-end').val(), 10);
    pros.quiet_end = Number.isNaN(rawEnd) ? 8 : rawEnd;
    setConditionalVisible(getHostDoc()?.getElementById?.('fx-proactive-quiet-row'), pros.quiet_hours_enabled, { display: 'flex' });
    await saveProactiveConfig(pros);
    fillProactiveSettingsUI(fxSyncSeg);
  };

  listenAll(
    '#fx-cfg-proactive-enabled,#fx-cfg-proactive-aff,#fx-cfg-proactive-streak,#fx-cfg-proactive-quiet,#fx-cfg-proquiet-start,#fx-cfg-proquiet-end,#fx-cfg-profloor,#fx-cfg-proprob,#fx-cfg-affmin',
    'change',
    saveProactiveFromUI
  );
  listenAll('#fx-cfg-proactive-notify', 'change', async (e) => {
    const g = getFxGlobalConfig();
    g.proactive_notify = Boolean(e.currentTarget?.checked);
    await saveFxGlobalConfig(g);
  });
  listenAll('#fx-cfg-proactive-trigger', 'click', async () => {
    try { await triggerProactiveOnce(); } catch (e) { showToast('手动触发失败：' + (e.message || e), { type: 'error' }); }
  });
  listenAll('#fx-seg-promode button', 'click', (e) => {
    const wantCus = p$(e.currentTarget).attr('data-val') === 'cus';
    const $cb = p$('#fx-cfg-proactive-mode');
    if ($cb.is(':checked') === wantCus) return;
    $cb.prop('checked', wantCus);
    const cbEl = $cb[0];
    if (typeof cbEl?.dispatchEvent === 'function') {
      cbEl.dispatchEvent(typeof Event === 'function' ? new Event('change', { bubbles: true }) : { type: 'change', bubbles: true });
    }
  });
  listenAll('#fx-cfg-proactive-mode', 'change', async (e) => {
    fxSyncSeg('fx-seg-promode', e.currentTarget?.checked ? 'cus' : 'def');
    await saveProactiveFromUI();
  });
  listenAll('#fx-seg-progender button', 'click', async (e) => {
    const nextVal = String(p$(e.currentTarget).attr('data-val') || 'all');
    const $inp = p$('#fx-cfg-proactive-gender');
    if ($inp.val() === nextVal) return;
    $inp.val(nextVal);
    fxSyncSeg('fx-seg-progender', nextVal);
    await saveProactiveFromUI();
  });

  listenAll('#fx-cfg-proactive-whitelist', 'click', () => {
    const pros = getProactiveConfig();
    const wl = pros.whitelist || [];
    const bl = pros.blacklist || [];
    const available = getSortedUnlockedChars({ includeKeys: wl }).map((c) => ({
      key: c.key,
      name: c.name,
      avatar: c.avatar,
      badgeText: bl.includes(c.key) ? '黑名单' : '',
      badgeDanger: bl.includes(c.key),
    }));
    p$('#fx-proactive-wl-list').html(buildCharPickerListHtml(available, '暂无可选角色。', wl));
    openModal('#fx-proactive-wl-modal', { disposables: store });
  });

  listenAll('#fx-proactive-wl-confirm', 'click', async () => {
    const selected = [];
    p$('#fx-proactive-wl-list input:checked').each(function () { selected.push(p$(this).val()); });
    const pros = getProactiveConfig();
    const clash = selected.filter((n) => (pros.blacklist || []).includes(n));
    if (clash.length) {
      showToast('以下角色已在黑名单，请先移出黑名单再勾选：' + clash.map(getDisplayName).join('、'), { type: 'warning' });
      return;
    }
    pros.whitelist = selected;
    await saveProactiveConfig(pros);
    closeModal('#fx-proactive-wl-modal');
    showToast(`白名单已保存：${selected.length} 人`, { type: 'success' });
  });

  listenAll('#fx-cfg-proactive-blacklist', 'click', () => {
    const pros = getProactiveConfig();
    const whitelist = pros.whitelist || [];
    const blacklist = pros.blacklist || [];
    const genderFilter = pros.gender_filter || 'all';
    const th = typeof pros.affinity_threshold === 'number' ? pros.affinity_threshold : 50;
    const femaleChars = getFemaleCharMap();
    const knownNames = Array.from(new Set(Object.keys(femaleChars).concat(whitelist, blacklist)));
    const pool = knownNames.filter((name) => {
      if (!isFeixunCharValid(name)) return false;
      if (blacklist.includes(name)) return true;
      if (!matchesGenderFilter(name, genderFilter, femaleChars)) return false;
      if (femaleChars[name]?.是否在场 === true) return false;
      if (whitelist.includes(name)) return true;
      if (femaleChars[name]?.联系方式 !== true) return false;
      return th <= 0 || (getCharAffinity(name).isReal && getCharAffinity(name).value >= th);
    });
    const items = pool.map((name) => {
      const isWl = whitelist.includes(name);
      return {
        key: name,
        name: getDisplayName(name),
        avatar: fxResolveAvatar(name) || '',
        badgeText: isWl ? '白名单，不可拉黑' : '',
        disabled: isWl,
      };
    });
    p$('#fx-proactive-bl-list').html(buildCharPickerListHtml(items, '当前没有可以触发主动消息的角色。', blacklist));
    openModal('#fx-proactive-bl-modal', { disposables: store });
  });

  listenAll('#fx-proactive-bl-confirm', 'click', async () => {
    const selected = [];
    p$('#fx-proactive-bl-list input:checked:not(:disabled)').each(function () { selected.push(p$(this).val()); });
    const pros = getProactiveConfig();
    pros.blacklist = selected;
    await saveProactiveConfig(pros);
    closeModal('#fx-proactive-bl-modal');
    showToast(`黑名单已保存：${selected.length} 人`, { type: 'success' });
  });
}
