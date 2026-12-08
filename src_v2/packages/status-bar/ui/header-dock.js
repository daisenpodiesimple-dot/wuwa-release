/**
 * @file header-dock.js
 * @description 切角罗盘顶栏（#sb-header）渲染、地域风物识别、在场速览与窄屏自适应布局同步
 */

import { escHtml } from '../../../shared/utils/dom.js';
import { resolvePlayerShellCredits, formatShellCredits } from '../../../shared/contracts/economy-constants.js';
import { renderShellCreditIconImg } from '../../../shared/contracts/economy-icons.js';
import { getHostWindow } from '../../../shared/bridge/host.js';
import { getSbRoot, q, byId } from '../core/dom-scope.js';
import { getPlotTrailEntrySummary } from '../core/plot-entry.js';
import { state } from '../core/state-settings.js';

let lastCreditsValue = null;
let lastCreditsEl = null;
const dockTimers = { pulse: null, ripple: null };

/**
 * 清理顶栏贝币脉冲与波形涟漪定时器及历史记录（供 teardown() 调用）
 */
export function resetHeaderDockState() {
  for (const key of Object.keys(dockTimers)) {
    if (dockTimers[key]) {
      clearTimeout(dockTimers[key]);
      dockTimers[key] = null;
    }
  }
  lastCreditsValue = null;
  lastCreditsEl = null;
}

function triggerTimedClass(el, timerKey, cls, durationMs) {
  if (!el) return;
  if (dockTimers[timerKey]) {
    clearTimeout(dockTimers[timerKey]);
    dockTimers[timerKey] = null;
  }
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
  dockTimers[timerKey] = setTimeout(() => {
    dockTimers[timerKey] = null;
    el.classList.remove(cls);
  }, durationMs);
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
    const tip = isExpanded ? '收起场景与环境信息' : '展开完整场景与环境信息';
    toggleBtn.setAttribute('title', tip);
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
  const curOpen = Boolean(
    metaRow?.classList.contains('is-expanded') || header.classList.contains('is-env-expanded')
  );
  applyHeaderEnvExpanded(!curOpen);
  if (btnEl && btnEl !== byId('head-env-toggle')) {
    btnEl.setAttribute('aria-expanded', String(!curOpen));
  }
}

/**
 * 根据顶栏可用宽度切换单行/两行布局，并控制场景/环境展开按钮显隐
 */
export function syncHeaderLayoutMode() {
  const header = q('.tide-header');
  const locBox = byId('head-loc');
  const rightEl = header?.querySelector('.header-right');
  const row1 = byId('head-row1');
  const metaRow = byId('head-meta-row') || q('.ww-meta-row');
  const envBox = byId('head-env-chips');
  const toggleBtn = byId('head-env-toggle');
  if (!header || !locBox || !rightEl) return;

  const wasEnvExpanded = Boolean(
    metaRow?.classList.contains('is-expanded') ||
      header.classList.contains('is-env-expanded') ||
      row1?.classList.contains('is-expanded')
  );
  header.classList.remove('is-two-row', 'is-env-expanded', 'is-compact-actions');
  header.dataset.collapseEnv = '0';
  row1?.classList.remove('is-expanded');
  metaRow?.classList.remove('is-expanded');
  envBox?.classList.remove('is-collapsed');
  const hasEnvChips = Boolean(envBox && envBox.childElementCount > 0);
  if (envBox) envBox.hidden = !hasEnvChips;
  if (toggleBtn) toggleBtn.hidden = true;

  const win = header.ownerDocument?.defaultView || getHostWindow();
  const cs = win.getComputedStyle(header);
  const availW = header.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
  const compass = header.querySelector('.ww-compass');
  const compassW = compass ? compass.offsetWidth + 12 : 0;
  const rightW = rightEl.offsetWidth || 0;
  const needTwoRow =
    availW > 0 &&
    (availW < 540 ||
      header.scrollWidth > header.clientWidth + 2 ||
      rightW + compassW + 170 > availW);

  if (needTwoRow) header.classList.add('is-two-row');

  // 空间紧张时优先省略右侧快捷按钮文字（保留图标），尽量保证贝币完整显示
  const creditsEl = byId('head-credits');
  const creditsValEl = creditsEl?.querySelector?.('.credits-badge-val');
  const creditsSqueezed = Boolean(
    (creditsEl && creditsEl.scrollWidth > creditsEl.clientWidth + 1) ||
      (creditsValEl && creditsValEl.scrollWidth > creditsValEl.clientWidth + 1) ||
      (rightEl.scrollWidth > rightEl.clientWidth + 1) ||
      (needTwoRow && availW > 0 && rightEl.scrollWidth > availW + 1)
  );
  if (creditsSqueezed) {
    header.classList.add('is-compact-actions');
  }

  const hasOverflow = (el) => Boolean(el && el.scrollWidth > el.clientWidth + 2);
  const locOverflow =
    hasOverflow(locBox) ||
    hasOverflow(locBox.querySelector?.('.loc-place-item')) ||
    hasOverflow(locBox.querySelector?.('.txt-gradient'));
  const envChips = envBox && !envBox.hidden ? Array.from(envBox.querySelectorAll?.('.env-chip') || []) : [];
  const envOverflow = Boolean(
    envBox && !envBox.hidden && (hasOverflow(envBox) || envChips.some((chip) => hasOverflow(chip)))
  );
  const timeBadge = byId('head-time');
  const timeOverflow = hasOverflow(timeBadge) || hasOverflow(timeBadge?.querySelector?.('.head-editable'));

  const collapseEnv = Boolean(needTwoRow && hasEnvChips);
  header.dataset.collapseEnv = collapseEnv ? '1' : '0';

  if (!toggleBtn) return;
  if (locOverflow || envOverflow || timeOverflow || collapseEnv) {
    toggleBtn.hidden = false;
    applyHeaderEnvExpanded(wasEnvExpanded);
  } else {
    toggleBtn.hidden = true;
    applyHeaderEnvExpanded(false);
  }
}

/**
 * 渲染顶栏地点、战斗状态、天气/环境胶囊、在场角色速览、贝币与时间
 * @param {Record<string, any>} sd
 */
export function renderHeader(sd) {
  const safe = (v, def = '--') => (v !== undefined && v !== null && v !== '' ? v : def);
  const data = sd || {};
  const w = data.世界 || {};
  const plot = data.剧情 || {};
  const locText = safe(w.所在地点, '未知区域');
  const weatherText = w.天气 ? String(w.天气).trim() : '';
  const envText = w.环境状态 && w.环境状态 !== '平静' ? String(w.环境状态).trim() : '';
  const isCombat = plot.战斗状态 === '战斗中';

  const tideCard = q('.tide-card');
  if (tideCard) tideCard.classList.toggle('is-combat', isCombat);

  const sbRoot = getSbRoot();
  const region = detectRegion(data);
  if (sbRoot) {
    if (region) sbRoot.setAttribute('data-region', region);
    else sbRoot.removeAttribute('data-region');
  }

  const combatChip = isCombat ? '<span class="env-chip combat">⚔ 战斗中</span>' : '';
  const headLoc = byId('head-loc');
  if (headLoc) {
    headLoc.innerHTML =
      `${combatChip}<span class="loc-place-item"><span class="txt-gradient head-editable" data-head-field="loc" title="双击修改地点">${escHtml(locText)}</span></span>`;
  }

  const weatherChip = weatherText
    ? `<span class="env-chip head-editable" data-head-field="weather" title="双击修改天气">${escHtml(weatherText)}</span>`
    : '';
  const envChip = envText
    ? `<span class="env-chip head-editable" data-head-field="env" title="双击修改环境状态">${escHtml(envText)}</span>`
    : '';
  const envBox = byId('head-env-chips');
  if (envBox) {
    envBox.innerHTML = `${weatherChip}${envChip}`;
    envBox.hidden = !(weatherChip || envChip);
  }

  const partyEl = byId('head-party');
  if (partyEl) {
    const roles = data.角色 && typeof data.角色 === 'object' ? data.角色 : {};
    const presentKeys = Object.keys(roles).filter((k) => String(roles[k]?.是否在场) === 'true');
    if (presentKeys.length === 0) {
      partyEl.innerHTML = '';
      partyEl.hidden = true;
    } else {
      const isCharsActive = Boolean(
        byId('page-chars')?.classList.contains('active') && (!tideCard || tideCard.classList.contains('expanded'))
      );
      const chips = presentKeys
        .slice(0, 5)
        .map((name) => {
          const activeCls = isCharsActive && state.currentActiveChar === name ? ' is-active' : '';
          return `<button type="button" class="ww-party-chip${activeCls}" data-action="jump-char" data-char="${escHtml(name)}" title="查看 ${escHtml(name)} 档案">${escHtml(name)}</button>`;
        })
        .join('');
      const moreHtml =
        presentKeys.length > 5 ? `<span class="ww-party-more">+${presentKeys.length - 5}</span>` : '';
      partyEl.innerHTML = `<span class="ww-party-label">在场</span>${chips}${moreHtml}`;
      partyEl.hidden = false;
    }
  }

  const headCredits = byId('head-credits');
  if (headCredits) {
    const creditsNum = resolvePlayerShellCredits(data);
    const shouldPulse = lastCreditsValue !== null && lastCreditsEl === headCredits && lastCreditsValue !== creditsNum;
    lastCreditsValue = creditsNum;
    lastCreditsEl = headCredits;
    headCredits.innerHTML =
      `<span class="head-editable credits-badge-inner" data-head-field="credits" title="双击修改贝币余额">${renderShellCreditIconImg(13)}<span class="credits-badge-val">${escHtml(formatShellCredits(creditsNum))}</span></span>`;
    if (shouldPulse) {
      triggerTimedClass(headCredits, 'pulse', 'is-sync-pulse', 400);
      triggerTimedClass(q('.tide-header .ww-trace') || q('.ww-trace'), 'ripple', 'is-sync-ripple', 520);
    }
  }

  const headTime = byId('head-time');
  if (headTime) {
    headTime.innerHTML =
      `<span class="head-editable" data-head-field="time" title="双击修改时间">${escHtml(safe(w.当前时间))}</span>`;
  }

  const injBtn = byId('inj-toggle-btn');
  if (injBtn) injBtn.classList.toggle('active', Boolean(state.isInjectionEnabled));

  const floatBtn = byId('btn-toggle-float');
  if (floatBtn) floatBtn.classList.toggle('active', Boolean(state.isFloatHudOpen));

  const plotSummary = getPlotTrailEntrySummary(data);
  const plotDockBtn = byId('btn-open-plot-trail-dock');
  const plotDockDot = byId('dock-plot-trail-dot');
  if (plotDockBtn) {
    plotDockBtn.classList.toggle('has-notice', plotSummary.showDockDot);
    plotDockBtn.setAttribute('data-has-notice', plotSummary.showDockDot ? '1' : '0');
  }
  if (plotDockDot) plotDockDot.hidden = !plotSummary.showDockDot;

  syncHeaderLayoutMode();
  const raf = getHostWindow().requestAnimationFrame || requestAnimationFrame;
  raf(syncHeaderLayoutMode);
}
