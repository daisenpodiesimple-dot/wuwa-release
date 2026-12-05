/**
 * @file proactive-modals-ui.js
 * @description 飞讯主动消息状态监视器、开关联动与黑白名单管理弹窗
 */

import { escHtml } from '../../../shared/utils/dom.js';
import { FEIXUN_DB } from '../data/feixun-db.js';
import {
  getJQ,
  notify,
  apiGetVariables,
} from '../core/host-env.js';
import { uiState } from '../core/state.js';
import {
  getFxGlobalConfig,
  saveFxGlobalConfig,
} from '../core/storage-config.js';
import {
  getCurrentPlotWeight,
  getCurrentGameTime,
  getRoverStatus,
  getDisplayName,
} from '../core/time-quote.js';
import { isCharContactUnlocked, getLogsSnapshot } from '../core/contact-unlock.js';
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
import { openFxModal, closeFxModal } from './drag-tabs-helper.js';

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
  p$('#fx-proactive-quiet-row').css('display', qOn ? 'flex' : 'none');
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

export function bindProactiveModalsEvents(fxSyncSeg) {
  const p$ = getJQ();
  if (!p$) return;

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
    p$('#fx-proactive-quiet-row').css('display', pros.quiet_hours_enabled ? 'flex' : 'none');
    await saveProactiveConfig(pros);
    fillProactiveSettingsUI(fxSyncSeg);
  };

  p$('#fx-cfg-proactive-enabled,#fx-cfg-proactive-aff,#fx-cfg-proactive-streak,#fx-cfg-proactive-quiet,#fx-cfg-proquiet-start,#fx-cfg-proquiet-end,#fx-cfg-profloor,#fx-cfg-proprob,#fx-cfg-affmin').on('change', saveProactiveFromUI);
  p$('#fx-cfg-proactive-notify').on('change', async function () {
    const g = getFxGlobalConfig();
    g.proactive_notify = p$(this).is(':checked');
    await saveFxGlobalConfig(g);
  });
  p$('#fx-cfg-proactive-trigger').on('click', async () => {
    try { await triggerProactiveOnce(); } catch (e) { notify('error', '手动触发失败：' + (e.message || e)); }
  });
  p$('#fx-seg-promode button').on('click', function () {
    const wantCus = p$(this).attr('data-val') === 'cus';
    const $cb = p$('#fx-cfg-proactive-mode');
    if ($cb.is(':checked') === wantCus) return;
    $cb.prop('checked', wantCus).trigger('change');
  });
  p$('#fx-cfg-proactive-mode').on('change', async function () {
    fxSyncSeg('fx-seg-promode', p$(this).is(':checked') ? 'cus' : 'def');
    await saveProactiveFromUI();
  });
  p$('#fx-seg-progender button').on('click', async function () {
    const nextVal = String(p$(this).attr('data-val') || 'all');
    const $inp = p$('#fx-cfg-proactive-gender');
    if ($inp.val() === nextVal) return;
    $inp.val(nextVal);
    fxSyncSeg('fx-seg-progender', nextVal);
    await saveProactiveFromUI();
  });

  p$('#fx-cfg-proactive-whitelist').on('click', () => {
    const pros = getProactiveConfig();
    const $list = p$('#fx-proactive-wl-list').empty();
    const plotW = getCurrentPlotWeight();
    const mvuStat = apiGetVariables({ type: 'message', message_id: -1 })?.stat_data || {};
    const mvuRoles = mvuStat['角色'] || {};
    const isRoverPlayer = mvuStat['玩家']?.['是否是漂泊者'] !== false;
    const chatVars = apiGetVariables({ type: 'chat' }) || {};
    const forced = chatVars.fx_forced_unlocks || [];
    const allLogs = getLogsSnapshot();
    const pinned = chatVars.fx_pinned_chars || [];
    const bottom = chatVars.fx_bottom_chars || [];
    const gCustom = apiGetVariables({ type: 'global' })?.fx_custom_chars || {};
    const cCustom = chatVars.fx_custom_chars || {};
    const customCharKeys = Object.keys(Object.assign({}, gCustom, cCustom));
    const roverStatus = getRoverStatus();
    const available = [];

    Object.keys(FEIXUN_DB.characters).forEach((key) => {
      if (key === '漂泊者（男）' || key === '漂泊者（女）') {
        const ok = roverStatus?.是否存在 && ((roverStatus.性别 === '男' && key === '漂泊者（男）') || (roverStatus.性别 === '女' && key === '漂泊者（女）'));
        if (!ok) return;
      }
      const data = FEIXUN_DB.characters[key];
      const isUnlocked = isCharContactUnlocked(key, {
        data, mvuRoles, isRoverPlayer, plotWeight: plotW, forcedUnlocks: forced, customKeys: customCharKeys, allLogs,
      });
      if (isUnlocked || (pros.whitelist || []).includes(key)) {
        available.push({ key, data, isPinned: pinned.includes(key), isBottom: bottom.includes(key) });
      }
    });
    available.sort((a, b) => (a.isBottom !== b.isBottom ? (a.isBottom ? 1 : -1) : a.isPinned !== b.isPinned ? (a.isPinned ? -1 : 1) : (b.data.plotWeight || 0) - (a.data.plotWeight || 0)));
    if (available.length === 0) $list.append('<div style="font-size:12px; color:var(--fx-time); padding:8px;">暂无可选角色。</div>');
    available.forEach((c) => {
      const wlChecked = (pros.whitelist || []).includes(c.key) ? 'checked' : '';
      const blTag = (pros.blacklist || []).includes(c.key) ? '<span style="font-size:10px; color:#e53e3e;">（黑名单）</span>' : '';
      $list.append(`<label class="fx-modal-char"><input type="checkbox" value="${escHtml(c.key)}" ${wlChecked}><img src="${escHtml(c.data.avatar)}" style="width:30px;height:30px;border-radius:50%;object-fit:cover;"><span>${escHtml(getDisplayName(c.key))}${blTag}</span></label>`);
    });
    openFxModal('#fx-proactive-wl-modal');
  });

  p$('#fx-proactive-wl-confirm').on('click', async () => {
    const selected = [];
    p$('#fx-proactive-wl-list input:checked').each(function () { selected.push(p$(this).val()); });
    const pros = getProactiveConfig();
    const clash = selected.filter((n) => (pros.blacklist || []).includes(n));
    if (clash.length) { notify('warning', '以下角色已在黑名单，请先移出黑名单再勾选：' + clash.map(getDisplayName).join('、')); return; }
    pros.whitelist = selected;
    await saveProactiveConfig(pros);
    closeFxModal('#fx-proactive-wl-modal');
    notify('success', `白名单已保存：${selected.length} 人`);
  });

  p$('#fx-cfg-proactive-blacklist').on('click', () => {
    const pros = getProactiveConfig();
    const $blist = p$('#fx-proactive-bl-list').empty();
    const whitelist = pros.whitelist || [];
    const blacklist = pros.blacklist || [];
    const genderFilter = pros.gender_filter || 'all';
    const th = typeof pros.affinity_threshold === 'number' ? pros.affinity_threshold : 50;
    const femaleChars = getFemaleCharMap();
    let knownNames = Object.keys(femaleChars);
    knownNames = Array.from(new Set(knownNames.concat(whitelist, blacklist)));
    const pool = knownNames.filter((name) => {
      if (!isFeixunCharValid(name)) return false;
      if (blacklist.includes(name)) return true;
      if (!matchesGenderFilter(name, genderFilter, femaleChars)) return false;
      if (femaleChars[name]?.是否在场 === true) return false;
      if (whitelist.includes(name)) return true;
      if (femaleChars[name]?.联系方式 !== true) return false;
      return th <= 0 || (getCharAffinity(name).isReal && getCharAffinity(name).value >= th);
    });
    if (pool.length === 0) $blist.append('<div style="font-size:12px; color:var(--fx-time); padding:8px;">当前没有可以触发主动消息的角色。</div>');
    pool.forEach((name) => {
      const isWl = whitelist.includes(name);
      const blChecked = blacklist.includes(name) ? 'checked' : '';
      const tag = isWl ? '<span style="font-size:10px; color:var(--fx-time);">（白名单，不可拉黑）</span>' : '';
      $blist.append(`<label class="fx-modal-char"><input type="checkbox" value="${escHtml(name)}" ${blChecked} ${isWl ? 'disabled' : ''}><span>${escHtml(getDisplayName(name))}${tag}</span></label>`);
    });
    openFxModal('#fx-proactive-bl-modal');
  });

  p$('#fx-proactive-bl-confirm').on('click', async () => {
    const selected = [];
    p$('#fx-proactive-bl-list input:checked:not(:disabled)').each(function () { selected.push(p$(this).val()); });
    const pros = getProactiveConfig();
    pros.blacklist = selected;
    await saveProactiveConfig(pros);
    closeFxModal('#fx-proactive-bl-modal');
    notify('success', `黑名单已保存：${selected.length} 人`);
  });
}
