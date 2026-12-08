/**
 * @file tab-opt-settings.js
 * @description 行动页（page-opt）渲染与设置页（page-settings）通用开关/滑块控制
 */

import { getHostWindow } from '../../../shared/bridge/host.js';
import { q, qa, byId } from '../core/dom-scope.js';
import { openConfirmModal } from './edit-modal.js';
import {
  state,
  saveSettings,
  toast,
  applyDayNight,
  applyActionUiNav,
  applyMinimal,
  applyViewportHeight,
  applyOverlayOpacity,
  applyUiOffset,
  applyPortraitFitMode,
} from '../core/state-settings.js';
import { parseOptions, cleanInputText } from '../core/options-parser.js';
import { getData } from '../core/mvu-editors.js';
import { cacheAllPortraits, updateCacheStatus } from '../core/portrait-db.js';
import { renderCharDetail } from './tab-chars.js';
import { renderCustomPortraitList } from './custom-portrait-panel.js';
import { icon } from './icons.js';

/**
 * 同步滑块轨道进度 CSS 变量 `--range-pct`
 * @param {HTMLInputElement | null} slider
 * @param {number | string} val
 * @param {number} [fallbackMin=0]
 * @param {number} [fallbackMax=100]
 */
export function syncSliderRangePct(slider, val, fallbackMin = 0, fallbackMax = 100) {
  if (!slider) return;
  const rawMin = slider.min !== '' && slider.min != null ? slider.min : slider.getAttribute?.('min');
  const rawMax = slider.max !== '' && slider.max != null ? slider.max : slider.getAttribute?.('max');
  const min = rawMin !== '' && rawMin != null && Number.isFinite(Number(rawMin)) ? Number(rawMin) : fallbackMin;
  const max = rawMax !== '' && rawMax != null && Number.isFinite(Number(rawMax)) ? Number(rawMax) : fallbackMax;
  const cur = Number(val ?? slider.value);
  const pct = max > min && Number.isFinite(cur) ? Math.max(0, Math.min(100, ((cur - min) / (max - min)) * 100)) : 0;
  slider.style?.setProperty?.('--range-pct', `${pct}%`);
}

function syncCollapseBody(selector, isOpen) {
  const body = q(selector);
  if (!body) return;
  if (!isOpen) {
    const active = body.getRootNode?.()?.activeElement || body.ownerDocument?.activeElement;
    if (active && body.contains(active)) active.blur?.();
  }
  body.inert = !isOpen;
  body.classList.toggle('collapsed', !isOpen);
  if (isOpen) body.removeAttribute('aria-hidden');
  else body.setAttribute('aria-hidden', 'true');
}

function syncSliderUi(sliderId, valId, val, min, max, sliderEl = null) {
  const slider = /** @type {HTMLInputElement | null} */ (sliderEl || byId(sliderId));
  const valEl = byId(valId);
  if (slider) {
    slider.value = String(val);
    syncSliderRangePct(slider, val, min, max);
  }
  if (valEl) valEl.textContent = String(val);
}

function onTagOpenInput(e) {
  state.optTagOpen = String(/** @type {HTMLInputElement} */ (e.target).value || '<selection>');
  state.tabRendered['page-opt'] = false;
  saveSettings();
}

function onTagCloseInput(e) {
  state.optTagClose = String(/** @type {HTMLInputElement} */ (e.target).value || '</selection>');
  state.tabRendered['page-opt'] = false;
  saveSettings();
}

export function renderOptTab() {
  const pageOpt = byId('page-opt');
  if (!pageOpt) return;
  const opts = parseOptions('');

  try {
    const sd = getData() || {};
    const isPS =
      String(sd.剧情?.是否为后日谈 ?? sd._storyState?.isPostScript ?? sd.是否为后日谈 ?? '').toLowerCase() === 'true';
    if (!isPS) {
      opts.push({
        html: `<span class="opt-fast-tag">${icon('chevronsRight')}（快速推进）直接推进至下一个主线事件</span>`,
        text: '（快速推进至下一个事件）参考主线大纲<Main_Plot_Outline>，概括被跳过的过程，直接演绎下一个主线事件进行中的场景。注意：须依据主角当前的身份设定，自行判断主角的参与程度与在场方式，以满足“角色扮演逻辑核心”的要求。',
        fast: true,
      });
    }
  } catch {
    // 注入失败不影响普通选项渲染
  }

  if (opts.length === 0) {
    pageOpt.innerHTML =
      '<div id="opt-list" style="display:flex;flex-direction:column;gap:6px;width:100%;min-width:0;max-width:100%;"><div style="text-align:center;padding:20px;color:var(--text-muted);font-size:12px">暂无行动</div></div>';
    return;
  }

  const doc = pageOpt.ownerDocument;
  const optBox = doc.createElement('div');
  optBox.id = 'opt-list';
  optBox.style.cssText = 'display:flex;flex-direction:column;gap:6px;width:100%;min-width:0;max-width:100%;';

  for (const o of opts) {
    const btn = doc.createElement('div');
    btn.className = `opt-btn${o.fast ? ' opt-fast' : ''}`;
    btn.innerHTML = o.html;
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      for (const b of qa('.opt-btn')) b.classList.remove('active');
      btn.classList.add('active');
      try {
        const hostWin = getHostWindow();
        const inp = /** @type {HTMLTextAreaElement | null} */ (
          hostWin?.document?.querySelector('#send_textarea') ||
            document.querySelector('#send_textarea')
        );
        if (inp) {
          const txt = cleanInputText(o.text);
          const cur = inp.value.trim();
          inp.value = cur ? `${cur}\n${txt}` : txt;
          const Ev = hostWin?.Event || Event;
          inp.dispatchEvent(new Ev('input', { bubbles: true }));
          inp.focus();
        }
      } catch {
        // ignore
      }
    });
    optBox.appendChild(btn);
  }
  pageOpt.replaceChildren(optBox);
}

export function renderSettingsTab() {
  const openInput = /** @type {HTMLInputElement | null} */ (byId('tag-open-input'));
  const closeInput = /** @type {HTMLInputElement | null} */ (byId('tag-close-input'));
  if (openInput) {
    openInput.value = state.optTagOpen;
    openInput.removeEventListener('input', onTagOpenInput);
    openInput.addEventListener('input', onTagOpenInput);
  }
  if (closeInput) {
    closeInput.value = state.optTagClose;
    closeInput.removeEventListener('input', onTagCloseInput);
    closeInput.addEventListener('input', onTagCloseInput);
  }

  byId('inj-toggle-btn')?.classList.toggle('active', Boolean(state.isInjectionEnabled));
  applyDayNight();
  byId('portrait-toggle-btn')?.classList.toggle('active', Boolean(state.showCharPortrait));
  syncCollapseBody('.portrait-settings-body', Boolean(state.showCharPortrait));

  byId('action-ui-toggle-btn')?.classList.toggle('active', Boolean(state.actionUiEnabled));
  syncCollapseBody('.action-settings-body', Boolean(state.actionUiEnabled));
  applyActionUiNav();

  byId('minimal-toggle-btn')?.classList.toggle('active', Boolean(state.minimalMode));
  applyMinimal();

  updateCacheStatus();
  renderCustomPortraitList();

  syncSliderUi('viewport-height-slider', 'viewport-height-val', state.viewportHeight, 190, 760);
  syncSliderUi('overlay-opacity-slider', 'overlay-opacity-val', state.portraitOverlayOpacity, 0, 85);
  syncSliderUi('ui-offset-slider', 'ui-offset-val', state.portraitUiOffset, 0, 300);
}

export function toggleInjection(e) {
  if (e) e.stopPropagation();
  state.isInjectionEnabled = !state.isInjectionEnabled;
  byId('inj-toggle-btn')?.classList.toggle('active', state.isInjectionEnabled);
  toast.info(
    state.isInjectionEnabled
      ? '已开启变量修改提示词注入'
      : '已关闭变量修改提示词注入，当前为静默模式'
  );
  saveSettings();
}

export function toggleInjHelp(e) {
  if (e) e.stopPropagation();
  byId('inj-help-popover')?.classList.toggle('show');
}

export function toggleMinimalHelp(e) {
  if (e) e.stopPropagation();
  byId('minimal-help-popover')?.classList.toggle('show');
}

export function resetTagInputs() {
  state.optTagOpen = '<selection>';
  state.optTagClose = '</selection>';
  const openInput = /** @type {HTMLInputElement | null} */ (byId('tag-open-input'));
  const closeInput = /** @type {HTMLInputElement | null} */ (byId('tag-close-input'));
  if (openInput) openInput.value = state.optTagOpen;
  if (closeInput) closeInput.value = state.optTagClose;
  state.tabRendered['page-opt'] = false;
  toast.info('已重置抓取标签为默认 <selection>');
  saveSettings();
}

export function toggleDayNight(e) {
  if (e) e.stopPropagation();
  state.isDarkMode = !state.isDarkMode;
  applyDayNight();
  saveSettings();
}

export function toggleCharPortrait(e) {
  if (e) e.stopPropagation();
  state.showCharPortrait = !state.showCharPortrait;
  byId('portrait-toggle-btn')?.classList.toggle('active', state.showCharPortrait);
  syncCollapseBody('.portrait-settings-body', state.showCharPortrait);
  if (!state.showCharPortrait) q('.tide-card')?.classList.remove('portrait-focus');
  if (state.currentActiveChar && state.tabRendered['page-chars']) {
    const freshSd = getData();
    renderCharDetail(
      state.currentActiveChar,
      freshSd.角色?.[state.currentActiveChar] ?? freshSd.女性角色?.[state.currentActiveChar]
    );
  }
  saveSettings();
}

export function toggleActionUi(e, onFallbackSwitch) {
  if (e) e.stopPropagation();
  state.actionUiEnabled = !state.actionUiEnabled;
  byId('action-ui-toggle-btn')?.classList.toggle('active', state.actionUiEnabled);
  syncCollapseBody('.action-settings-body', state.actionUiEnabled);
  applyActionUiNav();
  if (!state.actionUiEnabled && q('.tab-page.active')?.id === 'page-opt') {
    onFallbackSwitch?.();
  }
  state.tabRendered['page-opt'] = false;
  saveSettings();
}

export async function toggleMinimalMode(e) {
  if (e) e.stopPropagation();
  const willEnable = !state.minimalMode;
  if (willEnable) {
    const ok = await openConfirmModal({
      title: '开启 MVU 变量简约模式',
      message:
        '此模式仅限高级用户适配自定义数据库模板时启用，用以避免数据重复或冲突。\n' +
        '开启后会将大部分变量信息与更新规则对 AI 隐藏，仅保留主角基本信息、关键女性角色在场与性爱信息、剧情关键信息等。\n\n' +
        '如果不了解此开关的用途，请保持关闭。确认要开启吗？',
      confirmText: '确认开启',
      cancelText: '保持关闭',
      danger: true,
    });
    if (!ok) return;
  }
  state.minimalMode = willEnable;
  byId('minimal-toggle-btn')?.classList.toggle('active', state.minimalMode);
  applyMinimal();
  saveSettings();
  toast.info(
    state.minimalMode
      ? '已进入 MVU 变量简约模式：大部分变量信息已对AI隐藏'
      : '已退出 MVU 变量简约模式，恢复完整变量显示'
  );
}

export async function cacheAllPortraitsBtn(e) {
  if (e) e.stopPropagation();
  const prog = byId('portrait-cache-progress');
  const bar = byId('cache-progress-bar');
  const txt = byId('cache-progress-text');
  if (prog) prog.style.display = 'block';
  if (bar) bar.style.width = '0%';
  if (txt) txt.textContent = '开始下载...';
  try {
    await cacheAllPortraits((done, total) => {
      if (bar) bar.style.width = (done / total) * 100 + '%';
      if (txt) txt.textContent = `已下载 ${done} / ${total} 张`;
    });
    await updateCacheStatus();
  } catch (err) {
    if (txt) txt.textContent = '下载出错：' + (err && err.message ? err.message : '未知错误');
  }
}

export function changePortraitFitMode(e) {
  if (e) e.stopPropagation();
  state.portraitFitMode = /** @type {HTMLSelectElement} */ (e.target).value;
  applyPortraitFitMode();
  saveSettings();
}

function updateRangeSetting(e, stateKey, sliderId, valId, applyFn, min, max) {
  e?.stopPropagation?.();
  const slider = /** @type {HTMLInputElement | null} */ (e?.target || byId(sliderId));
  const parsed = parseInt(String(slider?.value ?? state[stateKey]), 10);
  if (Number.isFinite(parsed)) state[stateKey] = parsed;
  applyFn();
  saveSettings();
  syncSliderUi(sliderId, valId, state[stateKey], min, max, slider);
}

function resetRangeSetting(e, stateKey, defVal, sliderId, valId, applyFn, min, max) {
  e?.stopPropagation?.();
  state[stateKey] = defVal;
  applyFn();
  saveSettings();
  syncSliderUi(sliderId, valId, defVal, min, max);
}

export const onViewportHeightChange = (e) => updateRangeSetting(e, 'viewportHeight', 'viewport-height-slider', 'viewport-height-val', applyViewportHeight, 190, 760);
export const resetViewportHeight = (e) => resetRangeSetting(e, 'viewportHeight', 380, 'viewport-height-slider', 'viewport-height-val', applyViewportHeight, 190, 760);
export const onOverlayOpacityChange = (e) => updateRangeSetting(e, 'portraitOverlayOpacity', 'overlay-opacity-slider', 'overlay-opacity-val', applyOverlayOpacity, 0, 85);
export const resetOverlayOpacity = (e) => resetRangeSetting(e, 'portraitOverlayOpacity', 60, 'overlay-opacity-slider', 'overlay-opacity-val', applyOverlayOpacity, 0, 85);
export const onUiOffsetChange = (e) => updateRangeSetting(e, 'portraitUiOffset', 'ui-offset-slider', 'ui-offset-val', applyUiOffset, 0, 300);
export const resetUiOffset = (e) => resetRangeSetting(e, 'portraitUiOffset', 80, 'ui-offset-slider', 'ui-offset-val', applyUiOffset, 0, 300);
