/**
 * @file header-dock.js
 * @description 切角罗盘顶栏（#sb-header）细粒度 Diff 渲染、地域识别与单次 rAF 读写分离自适应布局同步
 */

import { resolvePlayerShellCredits, formatShellCredits } from '../../../shared/contracts/economy-constants.js';
import { renderShellCreditIconImg } from '../../../shared/contracts/economy-icons.js';
import { getHostWindow } from '../../../shared/bridge/host.js';
import { getSbRoot, q, byId } from '../core/dom-scope.js';
import { getPlotTrailEntrySummary } from '../core/plot-entry.js';
import { state } from '../core/state-settings.js';
import { updateHeadLoc, updateHeadEnv, updateHeadParty } from './header-diff.js';

let lastCreditsValue = null;
let lastCreditsEl = null;
let layoutRafId = null;
let lastCompactAvailW = 0;
let cachedDiff = {
  loc: '', combat: null, env: '', partySig: '', partyActive: '',
  creditsText: '', time: '', dockDot: null, inj: null, floatOpen: null,
};
const dockTimers = { pulse: null, ripple: null };

const getRaf = () => {
  const hw = getHostWindow();
  return typeof hw?.requestAnimationFrame === 'function'
    ? hw.requestAnimationFrame.bind(hw)
    : (typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (fn) => setTimeout(fn, 0));
};

const getCaf = () => {
  const hw = getHostWindow();
  return typeof hw?.cancelAnimationFrame === 'function'
    ? hw.cancelAnimationFrame.bind(hw)
    : (typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame : clearTimeout);
};

function cancelLayoutRaf() {
  if (layoutRafId !== null) {
    getCaf()(layoutRafId);
    layoutRafId = null;
  }
}

function scheduleHeaderLayoutSync() {
  if (layoutRafId !== null) return;
  layoutRafId = getRaf()(() => {
    layoutRafId = null;
    syncHeaderLayoutMode();
  });
}

/**
 * 清理顶栏贝币脉冲、波形涟漪定时器、rAF 句柄与 Diff 缓存（供 teardown() 调用）
 */
export function resetHeaderDockState() {
  cancelLayoutRaf();
  for (const key of Object.keys(dockTimers)) {
    if (dockTimers[key]) { clearTimeout(dockTimers[key]); dockTimers[key] = null; }
  }
  lastCreditsValue = null;
  lastCreditsEl = null;
  lastCompactAvailW = 0;
  cachedDiff = {
    loc: '', combat: null, env: '', partySig: '', partyActive: '',
    creditsText: '', time: '', dockDot: null, inj: null, floatOpen: null,
  };
}

function triggerTimedClass(el, timerKey, cls, durationMs) {
  if (!el) return;
  if (dockTimers[timerKey]) { clearTimeout(dockTimers[timerKey]); dockTimers[timerKey] = null; }
  if (el.classList.contains(cls)) { el.classList.remove(cls); void el.offsetWidth; }
  el.classList.add(cls);
  dockTimers[timerKey] = setTimeout(() => { dockTimers[timerKey] = null; el.classList.remove(cls); }, durationMs);
}

/**
 * 根据地点或剧情版本号识别所属地域标识（jin / rina / lahai / meng）
 * @param {Record<string, any>} sd
 * @returns {'jin' | 'rina' | 'lahai' | 'meng' | ''}
 */
export function detectRegion(sd) {
  const data = sd || {};
  const where = String(data.世界?.所在地点 || '');
  if (/梦州|玄方/.test(where)) return 'meng';
  if (/拉海洛|罗伊冰原|星炬/.test(where)) return 'lahai';
  if (/黎那汐塔|拉古那|七丘/.test(where)) return 'rina';
  if (/今州|乘霄山|黑海岸/.test(where)) return 'jin';
  const verMatch = String(data.剧情?.剧情显示 || '').match(/v(\d+(?:\.\d+)?)/i);
  if (verMatch) {
    const ver = Number(verMatch[1]);
    if (ver >= 3.5) return 'meng';
    if (ver >= 3) return 'lahai';
    if (ver >= 2) return 'rina';
    if (ver > 0) return 'jin';
  }
  return '';
}

function applyHeaderEnvExpanded(expanded) {
  const header = q('.tide-header');
  const row1 = byId('head-row1');
  const metaRow = byId('head-meta-row') || q('.ww-meta-row');
  const envBox = byId('head-env-chips');
  const toggleBtn = byId('head-env-toggle');
  if (!header) return;
  const isExpanded = Boolean(expanded);
  header.classList.toggle('is-env-expanded', isExpanded);
  row1?.classList.toggle('is-expanded', isExpanded);
  metaRow?.classList.toggle('is-expanded', isExpanded);
  if (envBox) {
    const hasEnv = envBox.childElementCount > 0;
    const shouldHideEnv = !hasEnv || (!isExpanded && header.dataset.collapseEnv === '1');
    envBox.classList.toggle('is-collapsed', hasEnv && shouldHideEnv);
    envBox.hidden = shouldHideEnv;
  }
  if (toggleBtn) {
    toggleBtn.setAttribute('title', isExpanded ? '收起场景与环境信息' : '展开完整场景与环境信息');
    toggleBtn.setAttribute('aria-label', isExpanded ? '收起场景与环境信息' : '展开场景与环境信息');
    toggleBtn.setAttribute('aria-expanded', String(isExpanded));
  }
}

/**
 * 切换窄屏折叠环境胶囊与长场景名的展开/收起状态
 */
export function toggleHeaderEnv(e, btnEl) {
  if (e) e.stopPropagation();
  const header = q('.tide-header');
  const metaRow = byId('head-meta-row') || q('.ww-meta-row');
  if (!header) return;
  const curOpen = Boolean(metaRow?.classList.contains('is-expanded') || header.classList.contains('is-env-expanded'));
  applyHeaderEnvExpanded(!curOpen);
  if (btnEl && btnEl !== byId('head-env-toggle')) btnEl.setAttribute('aria-expanded', String(!curOpen));
}

const hasOverflow = (el) => Boolean(el && el.scrollWidth > el.clientWidth + 2);

/**
 * 根据顶栏可用宽度切换单行/两行布局，严格分离「统一读取几何 → 统一写入类名」阶段（零强制同步回流）
 */
export function syncHeaderLayoutMode() {
  cancelLayoutRaf();
  const header = q('.tide-header');
  const locBox = byId('head-loc');
  const rightEl = header?.querySelector('.header-right');
  const row1 = byId('head-row1');
  const metaRow = byId('head-meta-row') || q('.ww-meta-row');
  const envBox = byId('head-env-chips');
  const toggleBtn = byId('head-env-toggle');
  if (!header || !locBox || !rightEl) return;

  // Phase 1: 统一读取所有 DOM 几何与状态
  const wasEnvExpanded = Boolean(
    metaRow?.classList.contains('is-expanded') ||
    header.classList.contains('is-env-expanded') ||
    row1?.classList.contains('is-expanded')
  );
  const wasTwoRow = header.classList.contains('is-two-row');
  const wasCompact = header.classList.contains('is-compact-actions');
  const hasEnvChips = Boolean(envBox && envBox.childElementCount > 0);
  const win = header.ownerDocument?.defaultView || getHostWindow();
  const cs = win?.getComputedStyle?.(header);
  const availW = header.clientWidth - (parseFloat(cs?.paddingLeft) || 0) - (parseFloat(cs?.paddingRight) || 0);
  const compass = header.querySelector('.ww-compass');
  const compassW = compass ? (compass.offsetWidth || 0) + 12 : 0;
  const creditsEl = byId('head-credits');
  const creditsValEl = creditsEl?.querySelector?.('.credits-badge-val');
  const quickEl = rightEl.querySelector?.('.ww-quick-actions');
  const naturalPartsW = (creditsEl?.offsetWidth || 0) + (quickEl?.offsetWidth || 0);
  const rightW = wasTwoRow && naturalPartsW > 0 ? naturalPartsW + 8 : (rightEl.offsetWidth || 0);
  const headerOverflow = header.scrollWidth > header.clientWidth + 2;
  const rightScrollW = rightEl.scrollWidth || 0, rightClientW = rightEl.clientWidth || 0;
  const creditsOverflow = Boolean(
    (creditsEl && creditsEl.scrollWidth > creditsEl.clientWidth + 1) ||
    (creditsValEl && creditsValEl.scrollWidth > creditsValEl.clientWidth + 1) ||
    (rightScrollW > rightClientW + 1)
  );
  const locOverflow = hasOverflow(locBox) || hasOverflow(locBox.querySelector?.('.loc-place-item')) || hasOverflow(locBox.querySelector?.('.txt-gradient'));
  const envChips = envBox && !envBox.hidden ? Array.from(envBox.querySelectorAll?.('.env-chip') || []) : [];
  const envOverflow = Boolean(envBox && !envBox.hidden && (hasOverflow(envBox) || envChips.some(hasOverflow)));
  const timeBadge = byId('head-time');
  const timeOverflow = hasOverflow(timeBadge) || hasOverflow(timeBadge?.querySelector?.('.head-editable'));

  // Phase 2: 纯计算目标状态
  const needTwoRow = availW > 0 && (availW < 540 || (!wasTwoRow && headerOverflow) || rightW + compassW + 170 > availW);
  const uncompactSafe = wasCompact && availW > 0 && lastCompactAvailW > 0 && availW > lastCompactAvailW + 110;
  const needCompact = Boolean(creditsOverflow || (needTwoRow && availW > 0 && rightScrollW > availW + 1) || (wasCompact && !uncompactSafe));
  if (needCompact && !wasCompact) lastCompactAvailW = availW;
  else if (!needCompact) lastCompactAvailW = 0;

  const collapseEnv = Boolean(needTwoRow && hasEnvChips);
  const showToggle = Boolean(locOverflow || envOverflow || timeOverflow || collapseEnv);
  const nextExpanded = showToggle ? wasEnvExpanded : false;
  const shouldHideEnv = !hasEnvChips || (!nextExpanded && collapseEnv);

  // Phase 3: 统一写入 DOM
  header.classList.toggle('is-two-row', needTwoRow);
  header.classList.toggle('is-compact-actions', needCompact);
  header.dataset.collapseEnv = collapseEnv ? '1' : '0';
  header.classList.toggle('is-env-expanded', nextExpanded);
  row1?.classList.toggle('is-expanded', nextExpanded);
  metaRow?.classList.toggle('is-expanded', nextExpanded);
  if (envBox) {
    envBox.classList.toggle('is-collapsed', hasEnvChips && shouldHideEnv);
    envBox.hidden = shouldHideEnv;
  }
  if (toggleBtn) {
    toggleBtn.hidden = !showToggle;
    toggleBtn.setAttribute('title', nextExpanded ? '收起场景与环境信息' : '展开完整场景与环境信息');
    toggleBtn.setAttribute('aria-label', nextExpanded ? '收起场景与环境信息' : '展开场景与环境信息');
    toggleBtn.setAttribute('aria-expanded', String(nextExpanded));
  }
}

/**
 * 渲染顶栏地点、战斗状态、天气/环境胶囊、在场角色速览、贝币与时间（细粒度 DOM Diff）
 * @param {Record<string, any>} sd
 */
export function renderHeader(sd) {
  const safe = (v, def = '--') => (v !== undefined && v !== null && v !== '' ? String(v) : def);
  const data = sd || {}, w = data.世界 || {}, plot = data.剧情 || {};
  const locText = safe(w.所在地点, '未知区域');
  const weatherText = w.天气 ? String(w.天气).trim() : '';
  const envText = w.环境状态 && w.环境状态 !== '平静' ? String(w.环境状态).trim() : '';
  const isCombat = plot.战斗状态 === '战斗中';

  const tideCard = q('.tide-card');
  if (tideCard) tideCard.classList.toggle('is-combat', isCombat);

  const sbRoot = getSbRoot();
  const region = detectRegion(data);
  if (sbRoot) { if (region) sbRoot.setAttribute('data-region', region); else sbRoot.removeAttribute('data-region'); }

  updateHeadLoc(byId('head-loc'), locText, isCombat, cachedDiff);
  updateHeadEnv(byId('head-env-chips'), weatherText, envText, cachedDiff);
  updateHeadParty(byId('head-party'), data.角色 && typeof data.角色 === 'object' ? data.角色 : {}, tideCard, cachedDiff);

  const headCredits = byId('head-credits');
  if (headCredits) {
    const creditsNum = resolvePlayerShellCredits(data);
    const shouldPulse = lastCreditsValue !== null && lastCreditsEl === headCredits && lastCreditsValue !== creditsNum;
    lastCreditsValue = creditsNum;
    lastCreditsEl = headCredits;
    const formatted = formatShellCredits(creditsNum);
    let valEl = headCredits.querySelector('.credits-badge-val');
    if (!valEl) {
      headCredits.innerHTML = `<span class="head-editable credits-badge-inner" data-head-field="credits" title="双击修改贝币余额">${renderShellCreditIconImg(13)}<span class="credits-badge-val"></span></span>`;
      valEl = headCredits.querySelector('.credits-badge-val');
      cachedDiff.creditsText = '';
    }
    if (valEl && (cachedDiff.creditsText !== formatted || valEl.textContent !== formatted)) {
      cachedDiff.creditsText = formatted;
      valEl.textContent = formatted;
    }
    if (shouldPulse) {
      triggerTimedClass(headCredits, 'pulse', 'is-sync-pulse', 400);
      triggerTimedClass(q('.tide-header .ww-trace') || q('.ww-trace'), 'ripple', 'is-sync-ripple', 520);
    }
  }

  const headTime = byId('head-time');
  if (headTime) {
    const timeText = safe(w.当前时间);
    let span = headTime.querySelector('.head-editable[data-head-field="time"]');
    if (!span) {
      headTime.innerHTML = '<span class="head-editable" data-head-field="time" title="双击修改时间"></span>';
      span = headTime.querySelector('.head-editable');
      cachedDiff.time = '';
    }
    if (span && (cachedDiff.time !== timeText || span.textContent !== timeText)) {
      cachedDiff.time = timeText;
      span.textContent = timeText;
    }
  }

  const injVal = Boolean(state.isInjectionEnabled);
  if (cachedDiff.inj !== injVal) { cachedDiff.inj = injVal; byId('inj-toggle-btn')?.classList.toggle('active', injVal); }
  const floatVal = Boolean(state.isFloatHudOpen);
  if (cachedDiff.floatOpen !== floatVal) { cachedDiff.floatOpen = floatVal; byId('btn-toggle-float')?.classList.toggle('active', floatVal); }

  const plotSummary = getPlotTrailEntrySummary(data);
  if (cachedDiff.dockDot !== plotSummary.showDockDot) {
    cachedDiff.dockDot = plotSummary.showDockDot;
    const plotDockBtn = byId('btn-open-plot-trail-dock'), plotDockDot = byId('dock-plot-trail-dot');
    if (plotDockBtn) {
      plotDockBtn.classList.toggle('has-notice', plotSummary.showDockDot);
      plotDockBtn.setAttribute('data-has-notice', plotSummary.showDockDot ? '1' : '0');
    }
    if (plotDockDot) plotDockDot.hidden = !plotSummary.showDockDot;
  }

  scheduleHeaderLayoutSync();
}
