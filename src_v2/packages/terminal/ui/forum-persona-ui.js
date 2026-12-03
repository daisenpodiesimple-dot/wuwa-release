/**
 * @file forum-persona-ui.js
 * @description 匿名论坛「我的马甲」（昵称 + IP 属地自动识别/手动设置）统一前端控制器
 */

import { escHtml } from '../../../shared/utils/dom.js';
import { FORUM_IP_PRESETS, FORUM_RANDOM_NICKS } from '../data/forum-sample-data.js';
import { inferRegionFromPlace, getRegionParent } from '../data/char-regions.js';
import { getJQ, notify } from '../core/host-env.js';
import { getCurrentWorldPlace } from '../core/time-quote.js';

const DIRECT_IPS = new Set(['今州', '玄方地界', '拉古那', '七丘', '拉海洛', '黑海岸']);
const AV_COLORS = ['#4f81bd', '#c87d46', '#5e9678', '#7d68b8', '#b86277', '#3f8a9c', '#9c7a44'];

const personaState = {
  nickname: '匿名共鸣者',
  ipMode: 'auto', // 'auto' | 'manual'
  manualIp: '',
};

function pickAvColor(name) {
  let h = 0;
  for (const ch of String(name || '匿')) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return AV_COLORS[h % AV_COLORS.length];
}

/**
 * 读取玩家当前所在地变量并自动推断论坛 IP 属地：
 * 精确命中 6 细区直接返回；瑝珑其余地区回退「瑝珑」；黎那汐塔其余地区回退「黎那汐塔」；无法识别回退「未知」
 */
export function detectAutoForumIp() {
  const worldPlace = String(getCurrentWorldPlace() || '').trim();
  if (!worldPlace) return { ip: '未知', worldPlace: '' };
  const inferred = inferRegionFromPlace(worldPlace);
  if (DIRECT_IPS.has(inferred)) return { ip: inferred, worldPlace };
  const parent = getRegionParent(inferred);
  if (parent === '瑝珑' || /瑝珑/.test(worldPlace)) return { ip: '瑝珑', worldPlace };
  if (parent === '黎那汐塔' || /黎那汐塔/.test(worldPlace)) return { ip: '黎那汐塔', worldPlace };
  return { ip: '未知', worldPlace };
}

export function getForumPersona() {
  const { ip: autoIp, worldPlace } = detectAutoForumIp();
  const isManual = personaState.ipMode === 'manual' && Boolean(personaState.manualIp.trim());
  const ip = isManual ? personaState.manualIp.trim() : autoIp;
  const nickname = personaState.nickname.trim() || '匿名共鸣者';
  return { nickname, ip, ipMode: isManual ? 'manual' : 'auto', autoIp, worldPlace };
}

/** 同步发帖弹窗顶部马甲条与详情页底部回复栏马甲徽章 */
export function renderPersonaBars() {
  const p$ = getJQ();
  if (!p$) return;
  const info = getForumPersona();
  const initial = info.nickname.slice(0, 1) || '匿';
  const color = pickAvColor(info.nickname);
  const modeTag = info.ipMode === 'auto' ? '自动' : '自选';

  const $composeBar = p$('#fx-frm-compose-persona');
  if ($composeBar.length) {
    $composeBar.html(
      `<span class="fx-frm-persona-av" style="background:${color}">${escHtml(initial)}</span>` +
      `<div class="fx-frm-persona-meta">` +
        `<div class="fx-frm-persona-name">${escHtml(info.nickname)}</div>` +
        `<div class="fx-frm-persona-sub">属地：${escHtml(info.ip)} · ${modeTag}</div>` +
      `</div>` +
      `<span class="fx-frm-persona-edit">换马甲</span>`
    );
  }

  const $replyBtn = p$('#fx-frm-reply-persona-btn');
  if ($replyBtn.length) {
    $replyBtn
      .attr('title', `当前马甲：${info.nickname}（属地：${info.ip}），点击修改`)
      .html(
        `<span class="fx-frm-reply-av" style="background:${color}">${escHtml(initial)}</span>` +
        `<span class="fx-frm-reply-ip">${escHtml(info.ip)}</span>`
      );
  }
}

function renderPersonaSheetChips(selectedIp, isAuto) {
  const p$ = getJQ();
  if (!p$) return;
  const cur = String(selectedIp || '').trim();
  p$('#fx-frm-persona-ip-presets').html(
    FORUM_IP_PRESETS.map(
      (ip) =>
        `<button type="button" class="fx-frm-ip-chip${!isAuto && cur === ip ? ' is-active' : ''}" data-persona-ip="${escHtml(ip)}">${escHtml(ip)}</button>`
    ).join('')
  );
  p$('#fx-frm-persona-auto-btn').toggleClass('is-active', Boolean(isAuto));
}

export function openForumPersonaSheet() {
  const p$ = getJQ();
  if (!p$) return;
  const info = getForumPersona();
  const isAuto = info.ipMode === 'auto';
  p$('#fx-frm-persona-nick').val(info.nickname);
  p$('#fx-frm-persona-ip').val(isAuto ? info.autoIp : info.ip);
  p$('#fx-frm-persona-auto-sub').text(
    info.worldPlace ? `当前地点：${info.worldPlace} → ${info.autoIp}` : `当前未检测到地点变量 → ${info.autoIp}`
  );
  p$('#fx-frm-persona-sheet').data('draftAuto', isAuto).addClass('is-open');
  renderPersonaSheetChips(isAuto ? '' : info.ip, isAuto);
}

export function closeForumPersonaSheet() {
  const p$ = getJQ();
  if (!p$) return;
  p$('#fx-frm-persona-sheet').removeClass('is-open');
}

export function isForumPersonaSheetOpen() {
  const p$ = getJQ();
  return Boolean(p$ && p$('#fx-frm-persona-sheet').hasClass('is-open'));
}

export function bindForumPersonaEvents() {
  const p$ = getJQ();
  if (!p$) return;
  const $sheet = p$('#fx-frm-persona-sheet');

  $sheet.on('click', function (e) {
    if (e.target === this) closeForumPersonaSheet();
  });
  p$('#fx-frm-persona-close, #fx-frm-persona-cancel').on('click', () => closeForumPersonaSheet());

  p$('#fx-frm-persona-rand-nick').on('click', () => {
    const cur = String(p$('#fx-frm-persona-nick').val() || '').trim();
    const pool = FORUM_RANDOM_NICKS.filter((n) => n !== cur);
    const next = pool[Math.floor(Math.random() * pool.length)] || FORUM_RANDOM_NICKS[0];
    p$('#fx-frm-persona-nick').val(next);
  });

  p$('#fx-frm-persona-auto-btn').on('click', () => {
    const { ip: autoIp, worldPlace } = detectAutoForumIp();
    $sheet.data('draftAuto', true);
    p$('#fx-frm-persona-ip').val(autoIp);
    p$('#fx-frm-persona-auto-sub').text(
      worldPlace ? `当前地点：${worldPlace} → ${autoIp}` : `当前未检测到地点变量 → ${autoIp}`
    );
    renderPersonaSheetChips('', true);
  });

  p$('#fx-frm-persona-ip-presets').on('click', '[data-persona-ip]', function () {
    const ip = String(p$(this).attr('data-persona-ip') || '').trim();
    $sheet.data('draftAuto', false);
    p$('#fx-frm-persona-ip').val(ip);
    renderPersonaSheetChips(ip, false);
  });

  p$('#fx-frm-persona-ip').on('input', function () {
    const val = String(p$(this).val() || '').trim();
    $sheet.data('draftAuto', false);
    renderPersonaSheetChips(val, false);
  });

  p$('#fx-frm-persona-save').on('click', () => {
    const nick = String(p$('#fx-frm-persona-nick').val() || '').trim();
    const ipVal = String(p$('#fx-frm-persona-ip').val() || '').trim();
    const isAuto = Boolean($sheet.data('draftAuto'));
    if (!nick) {
      notify('warning', '请填写匿名昵称');
      p$('#fx-frm-persona-nick')[0]?.focus();
      return;
    }
    if (!isAuto && !ipVal) {
      notify('warning', '请填写或选择 IP 属地');
      p$('#fx-frm-persona-ip')[0]?.focus();
      return;
    }
    personaState.nickname = nick;
    personaState.ipMode = isAuto ? 'auto' : 'manual';
    personaState.manualIp = isAuto ? '' : ipVal;
    renderPersonaBars();
    closeForumPersonaSheet();
  });

  p$('#fx-frm-compose-persona, #fx-frm-reply-persona-btn').on('click', (e) => {
    e.stopPropagation();
    openForumPersonaSheet();
  });

  renderPersonaBars();
}
