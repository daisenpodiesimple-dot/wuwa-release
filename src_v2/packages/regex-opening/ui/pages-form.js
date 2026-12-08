/**
 * @file pages-form.js
 * @description 页面步骤条导航、wwExpand 折叠动画、口号自适应、P1 身份/性别卡与 P2 共鸣属性/势力表单
 */

import { escHtml } from '../../../shared/utils/dom.js';
import { BUILTIN_COMPANIONS, computeAutoCompletedCompanions } from '../../../shared/contracts/companion.js';
import { ATTR_OPTIONS, FACTION_OPTIONS } from '../data/constants.js';
import { toast, ST_WIN } from '../core/host-api.js';
import {
  state, isRoverMode, customCharMode, formSkipped, combatVisible,
  syncAutoCompanionPreference, isAutoCompanionEnabled, v,
} from '../core/state.js';
import { getActiveStoryMap, getActiveCompanionList, resolveLatestStoryVersion } from '../core/companion-init.js';

/**
 * 主口号宽度自适应：实测渲染宽度，装不下时等比缩小字号，永不溢出不换行
 */
export function wwFitSlogan() {
  const el = document.getElementById('ww-slogan');
  if (!el) return;
  el.style.fontSize = '';
  if (!el.offsetWidth) return;
  const avail = el.clientWidth;
  if (el.scrollWidth > avail) {
    const fs = parseFloat(window.getComputedStyle(el).fontSize);
    el.style.fontSize = Math.max(14, Math.floor((fs * (avail - 2)) / el.scrollWidth)) + 'px';
  }
}

/**
 * 折叠区展开/收起：按内容真实高度做 height 过渡，状态守卫先于 clearTimeout
 */
export function wwExpand(id, open) {
  const el = /** @type {HTMLElement & { _wwOpen?: boolean; _wwT?: any } | null} */ (
    document.getElementById(id)
  );
  if (!el) return;
  if (open && el._wwOpen) return;
  if (!open && !el._wwOpen) return;

  const D = 380;
  const ease = 'cubic-bezier(0.22, 1, 0.36, 1)';
  const trans = `height ${D}ms ${ease}, opacity ${D}ms ${ease}, margin-top ${D}ms ${ease}`;
  if (el._wwT) {
    clearTimeout(el._wwT);
    el._wwT = null;
  }

  if (open) {
    el._wwOpen = true;
    el.style.display = 'block';
    el.style.transition = 'none';
    el.style.height = '0px';
    el.style.opacity = '0';
    el.style.marginTop = '0px';
    void el.offsetHeight;
    el.style.transition = trans;
    el.style.height = el.scrollHeight + 'px';
    el.style.opacity = '1';
    el.style.marginTop = '12px';
    el._wwT = setTimeout(() => {
      el.style.height = 'auto';
      el.style.transition = '';
      el._wwT = null;
    }, D + 40);
  } else {
    el._wwOpen = false;
    el.style.transition = 'none';
    el.style.height = el.scrollHeight + 'px';
    void el.offsetHeight;
    el.style.transition = trans;
    el.style.height = '0px';
    el.style.opacity = '0';
    el.style.marginTop = '0px';
    el._wwT = setTimeout(() => {
      if (!el._wwOpen) {
        el.style.display = 'none';
        el.style.height = '';
        el.style.transition = '';
      }
      el._wwT = null;
    }, D + 40);
  }
}

export function updateStepper() {
  const $ = window.jQuery;
  $('#ww-stepper .step-item').each(function () {
    const n = Number($(this).data('step'));
    const skipped = n === 2 && formSkipped();
    $(this).toggleClass('disabled', skipped);
    $(this).toggleClass('active', state.page === n && !skipped);
    $(this).toggleClass('passed', n < state.page && !skipped);
  });
}

export function updateFooter() {
  const $ = window.jQuery;
  $('#btn-prev').toggleClass('hidden', state.page === 0);
  $('#btn-next').toggleClass('hidden', state.page === 0 || state.page === 4);
  if (state.page === 3) $('#btn-next').text('最终确认 →');
  else $('#btn-next').text('下一步 →');
}

export function goToPage(n, { applyProfile, renderSummary }) {
  const $ = window.jQuery;
  if (n === 2 && formSkipped()) return;
  state.page = n;
  state.maxPage = Math.max(state.maxPage, n);
  $('.ww-page').removeClass('active');
  $(`.ww-page[data-page="${n}"]`).addClass('active');
  if (n === 0) wwFitSlogan();

  if (n === 2 && state.lastRestoredProfile && !v('#f-identity') && !v('#f-age') && !v('#f-look')) {
    applyProfile({
      ...state.lastRestoredProfile,
      模式: state.mode,
      战斗信息: {
        ...(state.lastRestoredProfile.战斗信息 || {}),
        战力方案: state.combatScheme,
      },
    });
  }
  updateStepper();
  updateFooter();
  updateCompanionSwitchNote();
  renderSummary();
  $('#ww-app')[0]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

export function handleNavPrev(callbacks) {
  let n = state.page - 1;
  if (n === 2 && formSkipped()) n = 1;
  goToPage(Math.max(0, n), callbacks);
}

export function handleNavNext(callbacks) {
  const $ = window.jQuery;
  if (state.page === 1) {
    if (!state.mode) {
      toast.error('请先选择一种扮演身份。');
      return;
    }
  }
  if (state.page === 2) {
    $('.form-field').removeClass('invalid');
    const missing = [];
    if (!v('#f-identity')) {
      missing.push('角色身份锚定');
      $('#f-identity').closest('.form-field').addClass('invalid');
    }
    if (combatVisible()) {
      syncAttrFromDom();
      if (!state.attrs.filter((a) => a.属性).length) {
        missing.push('共鸣属性（至少一条）');
        $('#attr-list').closest('.form-field').addClass('invalid');
      }
      if (!v('#f-power')) {
        missing.push('战力级别');
        $('#f-power').closest('.form-field').addClass('invalid');
      }
      if (!v('#f-weapon-type')) {
        missing.push('武器类别');
        $('#f-weapon-type').closest('.form-field').addClass('invalid');
      }
    }
    if (missing.length) {
      toast.error('必填项未完成：' + missing.join('、'), { escapeHtml: false });
      $('#ww-app')[0]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
  }
  if (state.page === 3) {
    if (!v('#ww-target-char')) {
      toast.error('「开局见到的角色」为必填项！');
      $('#ww-target-char').focus().css('border-bottom-color', '#fc8181');
      return;
    }
  }
  let n = state.page + 1;
  if (n === 2 && formSkipped()) n = 3;
  goToPage(n, callbacks);
}

export function updateGenderUI() {
  const $ = window.jQuery;
  $('#rv-card-male').toggleClass('selected', state.mode === '原著漂泊者' && state.myGender === '男');
  $('#rv-card-female').toggleClass(
    'selected',
    state.mode === '原著漂泊者' && state.myGender === '女'
  );
  $('#npc-card-male').toggleClass('selected', state.npcGender === '男');
  $('#npc-card-female').toggleClass('selected', state.npcGender === '女');
}

export function renderFGenderRow() {
  const $ = window.jQuery;
  const allowUnknown = state.mode !== '原著漂泊者';
  const opts = allowUnknown ? ['男', '女', '未知'] : ['男', '女'];
  const html = opts
    .map((g) => {
      const cls = state.myGender === g ? 'selected' : '';
      const label = g === '男' ? '♂ 男' : g === '女' ? '♀ 女' : '⚧ 未知';
      return `<div class="g-text-btn ${cls}" data-action="set-my-gender" data-gender="${escHtml(g)}">${label}</div>`;
    })
    .join('');
  $('#f-gender-row').html(html);
}

export function setMyGender(g) {
  state.myGender = g;
  updateGenderUI();
  renderFGenderRow();
}

export function updateModeCards() {
  const $ = window.jQuery;
  $('#card-original').toggleClass('selected', state.mode === '原著漂泊者');
  $('#card-frover').toggleClass('selected', state.mode === '自定义漂泊者');
  const isCustom = customCharMode();
  $('#card-custom').toggleClass('selected', isCustom);

  wwExpand('sub-frover', state.mode === '自定义漂泊者');
  $('#sp-official').toggleClass('selected', state.combatScheme === '官方');
  $('#sp-custom').toggleClass('selected', state.combatScheme === '自填');

  wwExpand('sub-custom', isCustom);
  $('#sub-type-reso').toggleClass('selected', state.mode === '共鸣者');
  $('#sub-type-free').toggleClass('selected', state.mode === '完全自定义');

  wwExpand('sub-original', state.mode === '原著漂泊者');
  $('#p1-dual').toggleClass('dual-on', state.mode === '原著漂泊者');

  const npcOpen = isRoverMode() || customCharMode();
  wwExpand('npc-block', npcOpen);
  $('#npc-switch-row').toggle(isRoverMode());
  $('#npc-fixed-note').toggle(customCharMode());
  if (customCharMode()) $('#ww-npc-exists').prop('checked', true);
  else if (isRoverMode()) $('#ww-npc-exists').prop('checked', state.npcUserPref);
  $('#npc-block').toggleClass(
    'npc-off',
    !(customCharMode() || $('#ww-npc-exists').is(':checked'))
  );

  if (state.mode === '原著漂泊者' && state.myGender === '未知') state.myGender = '男';
  updateGenderUI();
  $('#combat-section').toggle(combatVisible());
  renderFGenderRow();
  updateStepper();
  updateCompanionSwitchNote();
}

export function renderAttrRows() {
  const $ = window.jQuery;
  const html = state.attrs
    .map((a, i) => {
      const opts =
        '<option value="">未选择</option>' +
        ATTR_OPTIONS.map(
          (o) => `<option value="${escHtml(o)}" ${a.属性 === o ? 'selected' : ''}>${escHtml(o)}</option>`
        ).join('');
      return (
        `<div class="attr-row" data-i="${i}">` +
        `<select class="form-select attr-sel">${opts}</select>` +
        `<input type="text" class="form-input attr-abl" placeholder="该属性的能力描述（例：凝水成刃，可远距离操控水流）" value="${escHtml(a.能力 || '')}">` +
        `<button type="button" class="attr-del" title="移除此属性" data-action="attr-del" data-index="${i}">✕</button>` +
        `</div>`
      );
    })
    .join('');
  $('#attr-list').html(html);
  $('#attr-add-btn').prop('disabled', state.attrs.length >= 6);
}

export function syncAttrFromDom() {
  const $ = window.jQuery;
  state.attrs = $('#attr-list .attr-row')
    .map(function () {
      return {
        属性: String($(this).find('.attr-sel').val() || ''),
        能力: ($(this).find('.attr-abl').val() || '').toString().trim(),
      };
    })
    .get();
}

export function addAttrRow() {
  const $ = window.jQuery;
  $('#attr-list').closest('.form-field').removeClass('invalid');
  syncAttrFromDom();
  if (state.attrs.length >= 6) {
    toast.warning('共鸣属性最多 6 项。');
    return;
  }
  state.attrs.push({ 属性: '', 能力: '' });
  renderAttrRows();
  $('#attr-list .attr-row:last .attr-abl').focus();
}

export function delAttrRow(index) {
  const $ = window.jQuery;
  $('#attr-list').closest('.form-field').removeClass('invalid');
  syncAttrFromDom();
  state.attrs.splice(index, 1);
  renderAttrRows();
}

export function factionVal() {
  const sel = v('#f-faction');
  if (sel === '其他') return v('#f-faction-custom');
  return sel;
}

export function setFactionVal(val) {
  const $ = window.jQuery;
  const s = String(val || '');
  if (FACTION_OPTIONS.includes(s)) {
    $('#f-faction').val(s);
    $('#f-faction-custom').hide().val('');
  } else if (s) {
    $('#f-faction').val('其他');
    $('#f-faction-custom').show().val(s);
  } else {
    $('#f-faction').val('');
    $('#f-faction-custom').hide().val('');
  }
}

export function renderStoryVersionOptions(storyMap, preferredVal) {
  const $ = window.jQuery;
  const $verSelect = $('#ww-story-version');
  if (!$verSelect.length) return;
  const list = Array.isArray(storyMap) && storyMap.length > 0 ? storyMap : getActiveStoryMap();

  const validValues = [];
  const optionsHtml = [];
  list.forEach((verObj, majorIdx) => {
    const parts = Array.isArray(verObj?.parts) ? verObj.parts : [];
    if (parts.length === 0) return;
    parts.forEach((partItem, partIdx) => {
      const title =
        typeof partItem === 'string'
          ? partItem
          : String(partItem?.title || partItem?.rawTitle || '');
      if (!title) return;
      const val = `${majorIdx},${partIdx}`;
      validValues.push(val);
      optionsHtml.push(
        `<option value="${escHtml(val)}">v${escHtml(verObj.version)} Part ${partIdx + 1}: ${escHtml(title)}</option>`
      );
    });
  });

  if (optionsHtml.length === 0) {
    $verSelect.html('<option value="">正在读取全局剧情数据...</option>');
    updateCompanionSwitchNote();
    return;
  }

  const prevVal =
    preferredVal !== undefined ? String(preferredVal || '') : String($verSelect.val() || '');
  $verSelect.html(optionsHtml.join(''));

  if (prevVal && validValues.includes(prevVal)) {
    $verSelect.val(prevVal);
  } else if (prevVal && /^\d+,\d+$/.test(prevVal)) {
    const [mRaw, pRaw] = prevVal.split(',').map((x) => parseInt(x, 10));
    const safeM = Math.max(0, Math.min(list.length - 1, Number.isFinite(mRaw) ? mRaw : 0));
    const partsLen = Array.isArray(list[safeM]?.parts) ? list[safeM].parts.length : 1;
    const safeP = Math.max(0, Math.min(Math.max(0, partsLen - 1), Number.isFinite(pRaw) ? pRaw : 0));
    const fallbackVal = `${safeM},${safeP}`;
    $verSelect.val(validValues.includes(fallbackVal) ? fallbackVal : validValues[0]);
  } else {
    $verSelect.val(validValues[0]);
  }
  updateCompanionSwitchNote();
}

export function normalizeStoryStageSelect(preferredStage) {
  const $ = window.jQuery;
  const $stage = $('#ww-story-stage');
  if (!$stage.length) return;
  const allowed = ['发生前', '进行中', '后日谈'];
  const cur = String($stage.val() || '');
  const next = preferredStage && allowed.includes(preferredStage)
    ? preferredStage
    : allowed.includes(cur)
      ? cur
      : '发生前';
  $stage.val(next);
}

function readFormCtrl(id, prop) {
  const el = typeof document !== 'undefined' ? document.getElementById(id) : null;
  if (el && prop in el && el[prop] !== undefined) return el[prop];
  const $ = typeof window !== 'undefined' ? window.jQuery : null;
  return $ ? (prop === 'checked' ? $('#' + id).is(':checked') : $('#' + id).val()) : undefined;
}

/** 计算 P3 支线开关下方实时解锁清单文案（与 submitOpening 落盘口径一致） */
export function buildCompanionSwitchNote(opts = {}) {
  const autoUnlock = Boolean(opts.autoUnlock ?? isAutoCompanionEnabled());
  if (!autoUnlock) return '已关闭，所有支线记忆需在游玩对应支线任务后解锁。';

  const isStoryMode = Boolean(opts.isStoryMode ?? readFormCtrl('ww-is-story-mode', 'checked'));
  const storyMap = Array.isArray(opts.storyMap) ? opts.storyMap : getActiveStoryMap();
  const verVal = String(opts.storyVersionVal ?? readFormCtrl('ww-story-version', 'value') ?? '').trim();

  let targetVer = '';
  if (isStoryMode) {
    const m = verVal.match(/^(\d+)\s*,\s*(\d+)$/);
    if (m) targetVer = String(storyMap[parseInt(m[1], 10)]?.version || '');
  }
  const cleanVer = String(targetVer || resolveLatestStoryVersion(storyMap)).replace(/^v/i, '');
  const compList = Array.isArray(opts.companionList) ? opts.companionList : getActiveCompanionList();
  const companions = Array.isArray(compList) && compList.length > 0 ? compList : BUILTIN_COMPANIONS;
  const names = Object.keys(computeAutoCompletedCompanions(cleanVer, companions));

  if (names.length === 0) return '当前为起始版本，暂无前置支线记忆可附带。';
  const scope = isStoryMode ? `当前所选版本（v${cleanVer}）` : `最新剧情版本（v${cleanVer}）`;
  return `${scope}前共 ${names.length} 个支线将自动附带记忆：${names.join('、')}`;
}

/** 刷新 #companion-switch-note 实时解锁清单提示 */
export function updateCompanionSwitchNote() {
  const text = buildCompanionSwitchNote();
  const noteEl = typeof document !== 'undefined' ? document.getElementById('companion-switch-note') : null;
  if (noteEl && noteEl.textContent !== text) noteEl.textContent = text;
  return text;
}

export function syncStoryModeToggle() {
  const $ = window.jQuery;
  const checked = $('#ww-is-story-mode').is(':checked');
  if (checked) {
    const curVerVal = String($('#ww-story-version').val() || '');
    if (!curVerVal) renderStoryVersionOptions();
    normalizeStoryStageSelect();
  }
  wwExpand('story-anim-box', checked);
  $('#story-switch-note').toggle(!checked);
  updateCompanionSwitchNote();
}

export function bindStoryControls(disposables, onSummaryUpdate) {
  disposables.listen(document.getElementById('ww-is-story-mode'), 'change', () => {
    syncStoryModeToggle();
    onSummaryUpdate?.();
  });
  disposables.listen(document.getElementById('ww-auto-unlock-companion'), 'change', (e) => {
    state.autoCompanionUserTouched = true;
    const checked = Boolean(/** @type {HTMLInputElement} */ (e.target).checked);
    syncAutoCompanionPreference(checked);
    updateCompanionSwitchNote();
    onSummaryUpdate?.();
  });
  disposables.listen(document.getElementById('ww-story-version'), 'change', () => {
    updateCompanionSwitchNote();
    onSummaryUpdate?.();
  });
  disposables.listen(document.getElementById('ww-story-stage'), 'change', () => {
    onSummaryUpdate?.();
  });
  disposables.listen(document.getElementById('ww-app'), 'change', (e) => {
    if (/** @type {HTMLElement | null} */ (e.target)?.id === 'ww-preset-auto-companion') {
      updateCompanionSwitchNote();
    }
  });
  const refreshStoryMapOnSync = () => {
    try {
      const nextMap = ST_WIN?.WuWaShared?.STORY_MAP || globalThis?.WuWaShared?.STORY_MAP;
      if (Array.isArray(nextMap) && nextMap.length > 0) {
        state.cachedStoryMap = nextMap;
        renderStoryVersionOptions(nextMap);
        onSummaryUpdate?.();
      } else {
        updateCompanionSwitchNote();
      }
    } catch {
      // ignore
    }
  };
  disposables.listen(window, 'wuwa:worldbook-synced', refreshStoryMapOnSync);
  if (ST_WIN && ST_WIN !== window) {
    try {
      disposables.listen(ST_WIN, 'wuwa:worldbook-synced', refreshStoryMapOnSync);
    } catch {
      // ignore cross-origin
    }
  }
  updateCompanionSwitchNote();
}
