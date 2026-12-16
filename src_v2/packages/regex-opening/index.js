/**
 * @file index.js
 * @description [开场白]鸣潮开场 V2 模块化装配入口（统一事件委托、环境检测启动流水线与生命周期清理）
 */

import { DisposableStore } from '../../shared/utils/dom.js';
import { attachImageRetryGuard } from '../../shared/utils/cdn-image.js';
import { DEFAULT_SHELL_CREDITS } from '../../shared/contracts/economy-constants.js';
import { toast, ensureJQueryReady } from './core/host-api.js';
import { state, isRoverMode, customCharMode, emitOpeningEvent } from './core/state.js';
import {
  detectEnvironment,
  forceDepTimeout,
  restoreFromChatVar,
  initializeUI,
} from './core/env-restore.js';
import {
  runAiProfileGen,
  stopAiProfileGen,
  runAiSceneGen,
  stopAiSceneGen,
} from './core/ai-generator.js';
import { submitOpening } from './core/submit-opening.js';
import {
  wwFitSlogan,
  updateStepper,
  updateFooter,
  goToPage,
  handleNavPrev,
  handleNavNext,
  setMyGender,
  updateGenderUI,
  updateModeCards,
  renderAttrRows,
  addAttrRow,
  delAttrRow,
  syncStoryModeToggle,
  bindStoryControls,
} from './ui/pages-form.js';
import {
  collectProfile,
  applyProfile,
  renderSummary,
  showTutorial,
  fillDefaultExample,
  refreshMvuBtn,
  toggleMvuMinimalMode,
} from './ui/profile-summary-tools.js';
import {
  initThemes,
  toggleThemePop,
  handlePickTheme,
  isFloorAlreadyBegun,
  collapseToBegun,
  watchStoryBegin,
  initAgreement,
  confirmAgreement,
} from './ui/theme-agreement-begun.js';
import { initMusicPlayer } from './ui/music-player.js';
import {
  openPresetsGallery,
  closePresetsGallery,
  handleFilterPresetRegion,
  handleLaunchPresetOpening,
} from './ui/presets-gallery.js';

const disposables = new DisposableStore();

function setupViewportAndSloganHooks() {
  const app = document.getElementById('ww-app');
  if (app && 'IntersectionObserver' in window) {
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((e) => app.classList.toggle('ww-off', !e.isIntersecting));
      },
      { rootMargin: '60px 0px' }
    );
    io.observe(app);
    disposables.add(() => io.disconnect());
  }

  wwFitSlogan();
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => setTimeout(wwFitSlogan, 50));
  }
  disposables.listen(window, 'resize', () => setTimeout(wwFitSlogan, 80));
}

function wwMarkReady() {
  if (state.loaderHidden) return;
  state.loaderHidden = true;
  emitOpeningEvent('ww:loader-hidden');
}

async function bootOpeningApp() {
  setupViewportAndSloganHooks();
  disposables.listen(window, 'pagehide', (event) => { if (!event.persisted) disposables.dispose(); });

  const jqReady = await ensureJQueryReady();
  if (!jqReady) return;

  const $ = window.jQuery;
  const appEl = document.getElementById('ww-app');
  attachImageRetryGuard(appEl, disposables, {
    onStateChange(img, state) {
      if (state === 'broken') {
        img.title = '加载失败，点击重新加载';
      } else if (state === 'loaded') {
        img.removeAttribute('title');
      }
    },
  });
  const pageCbs = { applyProfile, renderSummary };
  const alreadyBegun = isFloorAlreadyBegun();

  initThemes(disposables);
  initAgreement(disposables, alreadyBegun);
  const musicCtrl = initMusicPlayer(disposables);

  disposables.delegateActions(appEl, 'click', {
    'pick-theme': (_, el) => handlePickTheme(el),
    'step-jump': (_, el) => {
      const n = Number(el.getAttribute('data-step'));
      if (n <= state.maxPage) goToPage(n, pageCbs);
    },
    'toggle-music': () => musicCtrl.toggleMusicButton(),
    'cta-enter': () => goToPage(1, pageCbs),
    'show-tutorial': () => showTutorial(),
    'fill-default': () => fillDefaultExample(),
    'toggle-mvu-minimal': () => toggleMvuMinimalMode(),
    'toggle-theme-pop': (_, el) => toggleThemePop(el),
    'toggle-dep-panel': (_, el) => $(el).closest('.dep-panel').toggleClass('collapsed'),
    'pick-mode': (_, el) => {
      const m = el.getAttribute('data-mode');
      if (m === '原著漂泊者' || m === '自定义漂泊者') state.mode = m;
      else if (m === '自定义角色' && !customCharMode()) state.mode = '共鸣者';
      updateModeCards();
    },
    'set-scheme': (_, el) => {
      state.combatScheme = el.getAttribute('data-scheme') || '官方';
      updateModeCards();
    },
    'set-type': (_, el) => {
      state.mode = /** @type {any} */ (el.getAttribute('data-type') || '共鸣者');
      updateModeCards();
    },
    'set-my-gender': (_, el) => setMyGender(el.getAttribute('data-gender') || '男'),
    'set-npc-gender': (_, el) => {
      state.npcGender = el.getAttribute('data-gender') || '女';
      updateGenderUI();
    },
    'attr-add': () => addAttrRow(),
    'attr-del': (_, el) => delAttrRow(Number(el.getAttribute('data-index') || 0)),
    'ai-gen-run': () => runAiProfileGen({ collectProfile, applyProfile }),
    'ai-gen-stop': () => stopAiProfileGen(),
    'scene-gen-run': () => runAiSceneGen({ collectProfile }),
    'scene-gen-stop': () => stopAiSceneGen(),
    'start-journey': (ev) =>
      submitOpening(ev, {
        collectProfile,
        goToPage: (n) => goToPage(n, pageCbs),
        onStopMusic: () => musicCtrl.stopMusic(),
      }),
    'nav-prev': () => handleNavPrev(pageCbs),
    'nav-next': () => handleNavNext(pageCbs),
    'confirm-agreement': () => confirmAgreement(),
    'open-presets-gallery': () => openPresetsGallery(disposables, renderSummary),
    'close-presets-gallery': () => closePresetsGallery(),
    'filter-preset-region': (_, el) => handleFilterPresetRegion(el),
    'launch-preset-opening': (_, el) =>
      handleLaunchPresetOpening(el, { onStopMusic: () => musicCtrl.stopMusic() }),
    'pick-init-credits': (_, el) => {
      const raw = el.getAttribute('data-amount') || String(DEFAULT_SHELL_CREDITS);
      $('#ww-init-credits-row .credits-chip').removeClass('active');
      $(el).addClass('active');
      if (raw === 'custom') {
        state.initCreditsCustom = true;
        $('#ww-init-credits-custom').show().focus();
      } else {
        state.initCreditsCustom = false;
        state.initCredits = Math.max(0, parseInt(raw, 10) || DEFAULT_SHELL_CREDITS);
        $('#ww-init-credits-custom').hide();
      }
      renderSummary();
    },
  });

  // 表单控件 change / input 联动
  disposables.listen(document.getElementById('ww-npc-exists'), 'change', (e) => {
    if (isRoverMode()) {
      state.npcUserPref = Boolean(/** @type {HTMLInputElement} */ (e.target).checked);
    }
    updateModeCards();
  });
  disposables.listen(document.getElementById('f-faction'), 'change', (e) => {
    $('#f-faction-custom').toggle(/** @type {HTMLSelectElement} */ (e.target).value === '其他');
  });
  disposables.listen(document.getElementById('f-power'), 'change', (e) => {
    $('#f-power-custom').toggle(/** @type {HTMLSelectElement} */ (e.target).value === '其他');
  });
  ['f-identity', 'f-power', 'f-weapon-type'].forEach((id) => {
    const el = document.getElementById(id);
    const clearInvalid = () => $(el).closest('.form-field').removeClass('invalid');
    disposables.listen(el, 'input', clearInvalid);
    disposables.listen(el, 'change', clearInvalid);
  });
  bindStoryControls(disposables, renderSummary);

  if (alreadyBegun) {
    collapseToBegun(false);
    wwMarkReady();
    return;
  }

  wwMarkReady();

  try {
    const depFinished = await Promise.race([
      detectEnvironment().then(
        () => true,
        () => false
      ),
      new Promise((r) => setTimeout(() => r(false), 25000)),
    ]);
    if (!depFinished) forceDepTimeout();
  } catch (e) {
    console.error('[开场白] 环境检测异常', e);
    forceDepTimeout();
  }

  try {
    await restoreFromChatVar(applyProfile);
  } catch (e) {
    console.error('[开场白] 档案回显异常', e);
  }

  try {
    await initializeUI({
      applyProfile,
      syncStoryModeToggle,
      renderAttrRows,
      updateModeCards,
      renderSummary,
    });
    refreshMvuBtn();
    updateStepper();
    updateFooter();
  } catch (e) {
    console.error('[开场白] UI初始化异常', e);
    toast.error('开场白初始化异常：' + e.message);
  }

  watchStoryBegin(disposables);
}

bootOpeningApp();
