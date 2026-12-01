/**
 * @file theme-agreement-begun.js
 * @description 9 套主题面板与雪绒 5 连击彩蛋、首次进入用户协议弹窗、已开场静默封面状态机
 */

import { escHtml } from '../../../shared/utils/dom.js';
import {
  WW_THEMES,
  WW_THEME_LS_KEY,
  WW_GHOST_LS_KEY,
  WW_AGREEMENT_LS_KEY,
} from '../data/constants.js';
import { wwFloorId, wwTextareaHasStatus } from '../core/host-api.js';
import { state, emitOpeningEvent } from '../core/state.js';

let wwGhostUnlocked = false;
let wwAimisiStreak = 0;
let wwGhostGraceUntil = 0;

function wwUnlockGhostTheme() {
  const $ = window.jQuery;
  $('#tp-ghost-dot').removeClass('egg-hidden');
  $('#tp-aimisi-dot').removeClass('egg-live');
}

export function wwApplyTheme(t, save) {
  const $ = window.jQuery;
  if (!WW_THEMES[t]) return;
  $('#ww-app').attr('data-theme', t);
  $('#ww-theme-name').text(WW_THEMES[t]);
  state.onThemeMusicSwitch?.(t);
  $('.tp-dot')
    .removeClass('active')
    .filter('[data-t="' + t + '"]')
    .addClass('active');
  if (save) {
    try {
      localStorage.setItem(WW_THEME_LS_KEY, t);
    } catch { /* 沙箱无 localStorage 时静默降级 */ }
  }
}

function wwShowAchievement(title) {
  const $ = window.jQuery;
  try {
    $('#ww-app')[0]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch { /* ignore */ }
  $('#ww-achv').remove();
  $('#ww-app').append(
    '<div class="ww-achv" id="ww-achv"><div class="ww-achv-card"><span class="ww-achv-ico">✦</span>' +
      '<div class="ww-achv-txt"><span class="ww-achv-cap">ACHIEVEMENT · 达成成就</span>' +
      `<span class="ww-achv-title">${escHtml(title)}</span></div></div></div>`
  );
  setTimeout(() => {
    $('#ww-achv').remove();
  }, 5100);
}

export function initThemes(disposables) {
  const $ = window.jQuery;
  try {
    wwGhostUnlocked = localStorage.getItem(WW_GHOST_LS_KEY) === '1';
  } catch {
    wwGhostUnlocked = false;
  }
  if (wwGhostUnlocked) wwUnlockGhostTheme();
  else $('#tp-aimisi-dot').addClass('egg-live');

  let savedTheme = null;
  try {
    savedTheme = localStorage.getItem(WW_THEME_LS_KEY);
  } catch { /* ignore */ }
  wwApplyTheme(savedTheme || 'v35', false);

  // 点击面板与按钮以外区域时自动收起主题悬浮面板
  disposables.listen(document, 'click', (e) => {
    const target = e.target instanceof Element ? e.target : null;
    if (target && (target.closest('#theme-pop') || target.closest('#ww-theme-btn'))) return;
    $('#theme-pop').removeClass('show');
  });
}

export function toggleThemePop(btnEl) {
  const $ = window.jQuery;
  const $wwPop = $('#theme-pop');
  if ($wwPop.hasClass('show')) {
    $wwPop.removeClass('show');
    return;
  }
  const appEl = document.getElementById('ww-app');
  if (!appEl || !btnEl) return;
  const ap = appEl.getBoundingClientRect();
  const bp = btnEl.getBoundingClientRect();
  const pw = $wwPop.outerWidth() || 220;
  let left = bp.left - ap.left + bp.width / 2;
  const minL = pw / 2 + 8;
  const maxL = ap.width - pw / 2 - 8;
  left = minL > maxL ? ap.width / 2 : Math.max(minL, Math.min(left, maxL));
  $wwPop.css({ left, top: bp.top - ap.top - 10 });
  $wwPop.removeClass('show');
  void $wwPop[0]?.offsetWidth;
  $wwPop.addClass('show');
}

export function handlePickTheme(dotEl) {
  let t = String(dotEl.getAttribute('data-t') || '');
  if (t === 'aimisi' && !wwGhostUnlocked) {
    wwAimisiStreak++;
    if (wwAimisiStreak >= 5) {
      wwAimisiStreak = 0;
      wwGhostUnlocked = true;
      try {
        localStorage.setItem(WW_GHOST_LS_KEY, '1');
      } catch { /* ignore */ }
      wwUnlockGhostTheme();
      wwShowAchievement('为什么要演奏《远航星的告别》？');
      wwGhostGraceUntil = Date.now() + 3500;
      t = 'aimisi_ghost';
    }
  } else if (t !== 'aimisi') {
    wwAimisiStreak = 0;
  }
  if (t === 'aimisi' && Date.now() < wwGhostGraceUntil) return;
  wwApplyTheme(t, true);
}

export function isFloorAlreadyBegun() {
  const id = wwFloorId();
  return typeof id === 'number' && id > 0;
}

export function collapseToBegun(animated, byStatus = false) {
  const $ = window.jQuery;
  if (state.begunApplied) return;
  state.begunApplied = true;
  state.begunByStatus = Boolean(byStatus);
  const $app = $('#ww-app');
  if (animated) {
    $app.addClass('begun-fade');
    setTimeout(() => {
      if (state.begunApplied) $app.removeClass('begun-fade').addClass('begun');
    }, 650);
  } else {
    $app.addClass('begun');
  }
  emitOpeningEvent('ww:story-begun');
}

export function restoreFromBegun() {
  const $ = window.jQuery;
  state.begunApplied = false;
  state.begunByStatus = false;
  $('#ww-app').removeClass('begun begun-fade');
  emitOpeningEvent('ww:story-resume');
}

export function watchStoryBegin(disposables) {
  const timer = setInterval(() => {
    const id = wwFloorId();
    const floorStarted = typeof id === 'number' && id > 0;
    const hasStatus = wwTextareaHasStatus();
    if (floorStarted) {
      clearInterval(timer);
      collapseToBegun(true);
    } else if (hasStatus && !state.begunApplied) {
      collapseToBegun(true, true);
    } else if (!hasStatus && state.begunByStatus) {
      restoreFromBegun();
    }
  }, 2000);
  disposables.add(() => clearInterval(timer));
}

export function initAgreement(disposables, alreadyBegun) {
  const $ = window.jQuery;
  let accepted = false;
  try {
    accepted = localStorage.getItem(WW_AGREEMENT_LS_KEY) === '1';
  } catch {
    accepted = false;
  }
  if (accepted || alreadyBegun) return;

  state.agreementOpen = true;
  const onLoaderHidden = () => {
    document.removeEventListener('ww:loader-hidden', onLoaderHidden);
    setTimeout(() => {
      $('#ww-agreement-overlay').addClass('show');
    }, 150);
  };
  disposables.listen(document, 'ww:loader-hidden', onLoaderHidden);

  $('#ww-cta-btn').addClass('disabled');
  const bodyEl = document.getElementById('ww-agreement-body');
  const checkEl = /** @type {HTMLInputElement | null} */ (
    document.getElementById('ww-agreement-check')
  );
  const confirmEl = /** @type {HTMLButtonElement | null} */ (
    document.getElementById('ww-agreement-confirm')
  );

  let reachedBottom = false;
  if (bodyEl) {
    disposables.listen(bodyEl, 'scroll', () => {
      if (
        !reachedBottom &&
        bodyEl.scrollTop + bodyEl.clientHeight >= bodyEl.scrollHeight - 12
      ) {
        reachedBottom = true;
        if (checkEl) checkEl.disabled = false;
        $('#ww-agreement-hint').addClass('hide');
      }
    });
  }
  if (checkEl && confirmEl) {
    disposables.listen(checkEl, 'change', () => {
      confirmEl.disabled = !checkEl.checked;
    });
  }
}

export function confirmAgreement() {
  const $ = window.jQuery;
  try {
    localStorage.setItem(WW_AGREEMENT_LS_KEY, '1');
  } catch { /* ignore */ }
  state.agreementOpen = false;
  $('#ww-cta-btn').removeClass('disabled');
  const $ov = $('#ww-agreement-overlay').addClass('hide');
  setTimeout(() => {
    $ov.removeClass('show hide');
    emitOpeningEvent('ww:agreement-closed');
  }, 380);
}
