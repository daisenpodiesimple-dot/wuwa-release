/**
 * @file env-restore.js
 * @description 10 项运行环境轮询自检、超时收尾、聊天变量主角档案恢复与 [opening] 条目回显
 */

import { CHAT_PROTAGONIST_PROFILE_KEY } from '../../../shared/contracts/mvu-keys.js';
import { ALLOWED_GLOBAL_KEYS } from '../../../shared/contracts/registry.js';
import {
  ST_WIN,
  toast,
  api_getCharWorldbookNames,
  api_getWorldbook,
  api_updateWorldbookWith,
  api_getVariables,
  resolveUserName,
} from './host-api.js';
import { state, syncAutoCompanionPreference } from './state.js';
import { renderStoryVersionOptions, normalizeStoryStageSelect } from '../ui/pages-form.js';

function ensureStatusBarDepItem($) {
  if (!$ || $('#dep-statusbar').length) return;
  const $list = $('.dep-list').first();
  const doc = $list[0]?.ownerDocument || (typeof document !== 'undefined' ? document : null);
  if (!$list.length || !doc || typeof doc.createElement !== 'function') return;
  const mk = (tag, cls, id, text) => {
    const el = doc.createElement(tag);
    el.className = cls;
    if (id) el.id = id;
    if (text) el.textContent = text;
    return el;
  };
  const row = mk('div', 'dep-item');
  row.append(mk('span', 'dep-dot', 'dep-statusbar'), mk('span', 'dep-name', '', '浪潮状态栏'), mk('span', 'dep-tag', 'dep-statusbar-tag', '检测中'));
  $list.append(row);
}

function syncStatusBarFixHint($, visible) {
  const $fixHint = $ ? $('#dep-fix-hint').first() : null;
  const doc = $fixHint?.[0]?.ownerDocument || (typeof document !== 'undefined' ? document : null);
  if (!$fixHint?.length || !doc || typeof doc.createElement !== 'function') return;
  let hintEl = typeof doc.getElementById === 'function' ? doc.getElementById('dep-statusbar-hint') : null;
  if (!visible) { if (hintEl) hintEl.style.display = 'none'; return; }
  if (!hintEl) {
    hintEl = doc.createElement('div');
    hintEl.id = 'dep-statusbar-hint';
    hintEl.style.marginTop = '6px';
    hintEl.textContent = '未检测到「浪潮状态栏」脚本：请确认酒馆助手中已开启该脚本，否则开局后不会显示状态栏。';
    $fixHint.append(hintEl);
  }
  hintEl.style.display = 'block';
}

export async function detectEnvironment() {
  const $ = window.jQuery;
  let envStatus = true;
  let statusBarOk = true;
  const errMsg = [];
  ensureStatusBarDepItem($);

  function setDep(id, ok, failMsg) {
    const $dot = $('#dep-' + id);
    const $tag = $('#dep-' + id + '-tag');
    $dot.removeClass('ok fail').addClass(ok ? 'ok' : 'fail');
    $tag.removeClass('ok fail').text(ok ? '' : '未检测到').addClass(ok ? 'ok' : 'fail');
    if (!ok && failMsg) errMsg.push(failMsg);
  }

  let waitTimer = null;
  try {
    const waitFn =
      typeof ST_WIN.waitGlobalInitialized === 'function'
        ? ST_WIN.waitGlobalInitialized
        : typeof globalThis.waitGlobalInitialized === 'function'
          ? globalThis.waitGlobalInitialized
          : null;
    if (waitFn) {
      const timeoutPromise = new Promise((_, reject) => {
        waitTimer = setTimeout(() => reject(new Error('Timeout')), 10000);
      });
      await Promise.race([waitFn('Mvu'), timeoutPromise]);
    }
  } catch (e) {
    console.warn('Mvu Wait Timeout:', e);
  } finally {
    if (waitTimer) clearTimeout(waitTimer);
  }

  const MvuObj = ST_WIN.Mvu || (typeof globalThis !== 'undefined' ? globalThis.Mvu : null);
  const mvuOk = Boolean(MvuObj && typeof MvuObj.getMvuData === 'function');
  setDep('mvu', mvuOk, 'MVU 未就绪');
  if (!mvuOk) envStatus = false;

  function checkGlobal(name) {
    try {
      return typeof ST_WIN[name] !== 'undefined' && ST_WIN[name] !== null;
    } catch {
      return false;
    }
  }

  function checkDom(selector) {
    try {
      return Boolean(ST_WIN.document && ST_WIN.document.querySelector(selector));
    } catch {
      return false;
    }
  }

  const WW_DEP_WAIT = 10000;
  const WW_DEP_TICK = 400;
  function pollUntil(checkFn) {
    return new Promise((resolve) => {
      const t0 = Date.now();
      (function tick() {
        let ok = false;
        try {
          ok = Boolean(checkFn());
        } catch {
          ok = false;
        }
        if (ok) return resolve(true);
        if (Date.now() - t0 >= WW_DEP_WAIT) return resolve(false);
        setTimeout(tick, WW_DEP_TICK);
      })();
    });
  }

  const sources = [ST_WIN, typeof globalThis !== 'undefined' ? globalThis : null];
  await Promise.all([
    pollUntil(() => checkGlobal('__wuwa_varstruct_loaded__')).then((ok) => {
      setDep('varstruct', ok, '变量结构未检测到');
      if (!ok) envStatus = false;
    }),
    pollUntil(() => checkGlobal('calculateStoryLogic')).then((ok) => {
      setDep('storylogic', ok, '剧情逻辑未检测到');
      if (!ok) envStatus = false;
    }),
    pollUntil(() => checkDom('#wb-float-monitor') || checkGlobal('SWITCHER_CONFIG')).then((ok) => {
      setDep('worldctrl', ok, '世界书控制未检测到');
      if (!ok) envStatus = false;
    }),
    pollUntil(() => checkDom('#fx-global-status')).then((ok) => {
      setDep('feixun', ok, '飞讯未检测到');
      if (!ok) envStatus = false;
    }),
    pollUntil(() => checkGlobal('openCGGallery') || typeof globalThis.openCGGallery === 'function').then(
      (ok) => {
        setDep('cggallery', ok, 'CG 图鉴未检测到');
        if (!ok) envStatus = false;
      }
    ),
    pollUntil(() => {
      for (const src of sources) {
        if (src && src.WuWaShared && src.WuWaShared.STORY_MAP) {
          state.cachedStoryMap = src.WuWaShared.STORY_MAP;
          return true;
        }
      }
      return false;
    }).then((ok) => {
      setDep('storydb', ok, '未读取到 STORY_MAP');
      if (!ok) envStatus = false;
    }),
    pollUntil(() => {
      try {
        const ctx = ST_WIN.SillyTavern?.getContext ? ST_WIN.SillyTavern.getContext() : null;
        return Boolean(ctx?.extensionSettings?.EjsTemplate?.enabled);
      } catch {
        return false;
      }
    }).then((ok) => {
      setDep('ejs', ok, '提示词模板未启用');
      if (!ok) envStatus = false;
    }),
    pollUntil(() => {
      const readyKey = ALLOWED_GLOBAL_KEYS.WUWA_STATUS_BAR_READY;
      return (
        checkGlobal(readyKey) ||
        (typeof globalThis !== 'undefined' && globalThis[readyKey] !== undefined && globalThis[readyKey] !== null)
      );
    }).then((ok) => {
      statusBarOk = ok;
      setDep('statusbar', ok, '浪潮状态栏未检测到');
      if (!ok) envStatus = false;
    }),
  ]);

  let worldbookOk = false;
  const getCharWbNames = api_getCharWorldbookNames();
  const getWb = api_getWorldbook();
  const updateWb = api_updateWorldbookWith();
  if (!getCharWbNames || !getWb || !updateWb) {
    errMsg.push('无法获取世界书 API');
  } else {
    try {
      const charBooks = getCharWbNames('current');
      if (charBooks && charBooks.primary) {
        state.targetBookName = charBooks.primary;
        let wbTimer = null;
        let entries;
        try {
          entries = await Promise.race([
            getWb(state.targetBookName),
            new Promise((_, rej) => {
              wbTimer = setTimeout(() => rej(new Error('读取超时')), 10000);
            }),
          ]);
        } finally {
          if (wbTimer) clearTimeout(wbTimer);
        }
        const initEntry = entries.find(
          (e) => (e.key && e.key.includes('[initvar]')) || (e.name && e.name.includes('[initvar]'))
        );
        if (initEntry) {
          state.initEntryUid = initEntry.uid;
          worldbookOk = true;
        } else {
          errMsg.push('未找到 [initvar] 条目');
        }
        const openEntry = entries.find(
          (e) => (e.key && e.key.includes('[opening]')) || (e.name && e.name.includes('[opening]'))
        );
        if (openEntry) {
          state.openingEntryUid = openEntry.uid;
          state.cachedOpeningContent = openEntry.content || '';
        } else {
          toast.warning('未找到 [opening] 条目');
        }
      } else {
        errMsg.push('未绑定主世界书');
      }
    } catch (e) {
      errMsg.push('世界书读取错误: ' + e.message);
    }
  }
  setDep('worldbook', worldbookOk, null);
  if (!worldbookOk) envStatus = false;

  const $summary = $('#dep-summary-text');
  if (envStatus) {
    $summary.html('✓ 全部就绪').removeClass('err').addClass('ok');
    $('#dep-master').removeClass('err').addClass('ok');
    syncStatusBarFixHint($, false);
    $('#dep-fix-hint').hide();
  } else {
    $summary.html('✗ ' + errMsg.length + ' 项异常').removeClass('ok').addClass('err');
    $('#dep-master').removeClass('ok').addClass('err');
    syncStatusBarFixHint($, !statusBarOk);
    $('#dep-fix-hint').show();
    $('.dep-panel').removeClass('collapsed');
  }
}

export function forceDepTimeout() {
  const $ = window.jQuery;
  ensureStatusBarDepItem($);
  ['mvu', 'varstruct', 'storylogic', 'worldctrl', 'feixun', 'cggallery', 'storydb', 'ejs', 'worldbook', 'statusbar'].forEach((id) => {
    const $tag = $('#dep-' + id + '-tag');
    if ($tag.length && !$tag.hasClass('ok') && !$tag.hasClass('fail')) {
      $('#dep-' + id).removeClass('ok').addClass('fail');
      $tag.removeClass('ok').addClass('fail').text('未检测');
    }
  });
  $('#dep-summary-text').html('✗ 检测超时').removeClass('ok').addClass('err');
  $('#dep-master').removeClass('ok').addClass('err');
  syncStatusBarFixHint($, $('#dep-statusbar-tag').hasClass('fail'));
  $('#dep-fix-hint').show();
  $('.dep-panel').removeClass('collapsed');
}

export async function restoreFromChatVar(applyProfile) {
  try {
    const getVars = api_getVariables();
    if (!getVars) return;
    const chatVars = await Promise.race([
      getVars({ type: 'chat' }),
      new Promise((r) => setTimeout(() => r(null), 5000)),
    ]);
    const p = chatVars && chatVars[CHAT_PROTAGONIST_PROFILE_KEY];
    console.log('[开场白] 聊天变量读取:', chatVars ? '成功' : '失败/超时', '| 主角档案:', p ? '存在' : '无');
    if (p && p.模式) {
      applyProfile(p);
      state.chatProfileLoaded = true;
      state.lastRestoredProfile = p;
      toast.info('已恢复本聊天的档案设定');
    }
  } catch (e) {
    console.warn('聊天变量读取失败', e);
  }
}

export async function initializeUI(callbacks) {
  const $ = window.jQuery;
  const { applyProfile, syncStoryModeToggle, renderAttrRows, updateModeCards, renderSummary } =
    callbacks;

  const yaml = state.cachedOpeningContent;
  const storyVerMatch = yaml ? yaml.match(/^\s*UI_StoryVer:\s*"?([^"\r\n]+)"?/m) : null;
  const storyStgMatch = yaml ? yaml.match(/^\s*UI_StoryStage:\s*"?([^"\r\n]+)"?/m) : null;
  renderStoryVersionOptions(state.cachedStoryMap, storyVerMatch ? storyVerMatch[1] : undefined);
  normalizeStoryStageSelect(storyStgMatch ? storyStgMatch[1] : undefined);

  if (yaml) {
    const modeM = yaml.match(/^\s*UI_Mode:\s*"?([^"\r\n]+)"?/m);
    if (modeM && !state.mode) {
      if (['原著漂泊者', '自定义漂泊者', '共鸣者', '完全自定义'].includes(modeM[1])) {
        state.mode = /** @type {any} */ (modeM[1]);
      }
    } else if (!state.mode) {
      const isRoverM = yaml.match(/^\s*UI_PlayRover:\s*(true|false)/m);
      if (isRoverM) state.mode = isRoverM[1] === 'true' ? '原著漂泊者' : '完全自定义';
    }

    const schemeM = yaml.match(/^\s*UI_CombatScheme:\s*"?([^"\r\n]+)"?/m);
    if (schemeM && (schemeM[1] === '官方' || schemeM[1] === '自填')) {
      state.combatScheme = schemeM[1];
    } else {
      const keepM = yaml.match(/^\s*UI_KeepCombat:\s*(true|false)/m);
      if (keepM) state.combatScheme = keepM[1] === 'true' ? '官方' : '自填';
    }

    if (!state.chatProfileLoaded) {
      let prof = null;
      let usedNew = false;
      const ms = yaml.match(/UI_Profile_Start\r?\n([\s\S]*?)\r?\n\s*UI_Profile_End/);
      if (ms) {
        usedNew = true;
        try {
          prof = JSON.parse(ms[1]);
        } catch (e) {
          prof = null;
          console.warn('[开场白] UI_Profile 新格式解析失败', e);
        }
      }
      if (!prof) {
        const pm = yaml.match(/^\s*UI_Profile:\s*"((?:[^"\\]|\\.)*)"/m);
        if (pm) {
          let raw = pm[1];
          for (let i = 0; i < 4 && !prof; i++) {
            try {
              prof = JSON.parse(raw);
            } catch {
              const nx = raw.replace(/\\(.)/g, (_, ch) => ch);
              if (nx === raw) break;
              raw = nx;
            }
          }
        }
      }
      if (prof) {
        state.lastRestoredProfile = prof;
        applyProfile(prof);
        toast.info('已恢复上次的档案设定');
        console.log('[开场白] 档案已恢复（' + (usedNew ? '新格式' : '旧格式兼容') + '）');
      } else {
        console.warn('[开场白] 未找到可用的档案数据');
      }
    }

    const myGenM = yaml.match(/^\s*UI_MyGender:\s*"?([^"\r\n]+)"?/m);
    if (myGenM) state.myGender = myGenM[1];
    const npcExistM = yaml.match(/^\s*UI_NpcExist:\s*(true|false)/m);
    if (npcExistM) $('#ww-npc-exists').prop('checked', npcExistM[1] === 'true');
    const npcGenM = yaml.match(/^\s*UI_NpcGender:\s*"?([^"\r\n]+)"?/m);
    if (npcGenM) state.npcGender = npcGenM[1];
    const isStoryM = yaml.match(/^\s*UI_IsStoryMode:\s*(true|false)/m);
    if (isStoryM) {
      $('#ww-is-story-mode').prop('checked', isStoryM[1] === 'true');
      syncStoryModeToggle();
    }
    const locMain = yaml.match(/^\s*所在区域:\s*"?([^"\r\n]+)"?/m);
    if (locMain) $('#ww-location-main').val(locMain[1]);
    const locDet = yaml.match(/^\s*详细地点:\s*"?([^"\r\n]*)"?/m);
    if (locDet) $('#ww-location-detail').val(locDet[1]);
    const targetChar = yaml.match(/^\s*目标角色:\s*"?([^"\r\n]*)"?/m);
    if (targetChar) $('#ww-target-char').val(targetChar[1]);
    const extraPlot = yaml.match(/^\s*补充剧情:\s*"?([^"\r\n]*)"?/m);
    if (extraPlot) $('#ww-plot-extra').val(extraPlot[1]);
    if (!state.autoCompanionUserTouched) {
      const autoCompM = yaml.match(/^\s*UI_AutoUnlockCompanion:\s*(true|false)/m);
      if (autoCompM) {
        syncAutoCompanionPreference(autoCompM[1] === 'true');
      } else {
        syncAutoCompanionPreference(state.autoUnlockCompanion, { persist: false });
      }
    }
  } else if (!state.autoCompanionUserTouched) {
    syncAutoCompanionPreference(state.autoUnlockCompanion, { persist: false });
  }

  $('#f-name').val(await resolveUserName());
  if (!state.attrs.length) state.attrs = [{ 属性: '', 能力: '' }];
  renderAttrRows();
  updateModeCards();
  renderSummary();
}
