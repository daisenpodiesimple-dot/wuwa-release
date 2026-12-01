/**
 * @file index.js
 * @description `[封面]鸣潮封面` 交互逻辑：环境依赖检测、使用声明勾选与翻页进入开局设置
 */

const AGREE_KEY = 'ww_agreement_accepted_v1';
// 运行时动态构造占位词，严禁写成明文字面量触发相邻正则二次匹配截断脚本
const COVER_PLACEHOLDER = [12304, 40483, 28526, 23553, 38754, 12305]
  .map((c) => String.fromCharCode(c))
  .join('');
const OPENING_PLACEHOLDER = [91, 35282, 33394, 21019, 24314, 19982, 25925, 20107, 24320, 22330, 93]
  .map((c) => String.fromCharCode(c))
  .join('');

function getHostWin() {
  try {
    if (window.parent && window.parent !== window) return window.parent;
  } catch {
    // ignore
  }
  return window;
}

function getTavernApi(fnName) {
  if (typeof globalThis[fnName] === 'function') return globalThis[fnName];
  const hostWin = getHostWin();
  try {
    if (hostWin && typeof hostWin[fnName] === 'function') return hostWin[fnName];
    if (hostWin?.TavernHelper && typeof hostWin.TavernHelper[fnName] === 'function') {
      return hostWin.TavernHelper[fnName];
    }
  } catch {
    // ignore
  }
  return null;
}

function showToast(type, msg) {
  try {
    const t = getHostWin()?.toastr || window.toastr;
    if (t && typeof t[type] === 'function') t[type](msg);
  } catch {
    // ignore
  }
}

function syncFrameHeight() {
  try {
    const shell = document.getElementById('wc-shell');
    const fe = window.frameElement;
    if (!shell || !fe) return;
    fe.setAttribute('scrolling', 'no');
    fe.style.overflow = 'hidden';
    fe.style.maxHeight = 'none';
    if (shell.classList.contains('is-begun')) {
      fe.style.minHeight = '0px';
      fe.style.height = '0px';
      return;
    }
    const h = Math.max(48, Math.ceil(shell.getBoundingClientRect().height + 24));
    fe.style.minHeight = '0px';
    fe.style.height = `${h}px`;
  } catch {
    // ignore
  }
}

function setDepRowState(key, ok, labelOk = '就绪', labelFail = '未就绪') {
  const dot = document.getElementById(`dot-${key}`);
  const tag = document.getElementById(`tag-${key}`);
  if (!dot || !tag) return ok;
  dot.classList.remove('ok', 'fail');
  tag.classList.remove('ok', 'fail');
  dot.classList.add(ok ? 'ok' : 'fail');
  tag.classList.add(ok ? 'ok' : 'fail');
  tag.textContent = ok ? labelOk : labelFail;
  return ok;
}

function runEnvironmentChecks() {
  const hostWin = getHostWin();
  let okCount = 0;

  // 1. MVU
  const mvuOk = Boolean(hostWin?.Mvu && typeof hostWin.Mvu.getMvuData === 'function');
  if (setDepRowState('mvu', mvuOk)) okCount++;

  // 2. 世界书绑定
  let wbOk = false;
  try {
    const getCharWb = getTavernApi('getCharWorldbookNames');
    if (getCharWb) {
      const bound = getCharWb('current');
      wbOk = Boolean(bound && bound.primary);
    }
  } catch {
    // ignore
  }
  if (setDepRowState('wb', wbOk, '已绑定', '未绑定')) okCount++;

  // 3. 剧情控制台
  const storyCount = hostWin?.WuWaShared?.STORY_MAP?.length || 0;
  const plotOk = typeof hostWin?.calculateStoryLogic === 'function' && storyCount > 0;
  if (setDepRowState('plot', plotOk)) okCount++;

  // 4. 世界书控制
  const wbCtrlOk = Boolean(hostWin?.SWITCHER_CONFIG);
  if (setDepRowState('wbctrl', wbCtrlOk)) okCount++;

  // 5. 终端
  const termOk = Boolean(hostWin?.FeixunShared);
  if (setDepRowState('term', termOk)) okCount++;

  // 6. 提示词模板 (EJS)
  let ejsOk = false;
  try {
    const topWin = window.top || hostWin;
    const ctx = topWin?.SillyTavern?.getContext?.();
    ejsOk = Boolean(ctx?.extensionSettings?.EjsTemplate?.enabled);
  } catch {
    // ignore
  }
  if (setDepRowState('ejs', ejsOk)) okCount++;

  const summaryEl = document.getElementById('wc-dep-summary');
  if (summaryEl) {
    summaryEl.classList.remove('ok', 'warn');
    if (okCount === 6) {
      summaryEl.textContent = '✓ 环境检测通过';
      summaryEl.classList.add('ok');
    } else {
      summaryEl.textContent = `已就绪 ${okCount}/6 项`;
      summaryEl.classList.add('warn');
    }
  }
  syncFrameHeight();
}

async function handleEnterOpeningHall(btn) {
  btn.classList.add('disabled');
  btn.textContent = '正在加载...';
  try {
    const getMsgs = getTavernApi('getChatMessages');
    const setMsgs = getTavernApi('setChatMessages');
    if (!setMsgs) {
      throw new Error('未检测到酒馆助手 setChatMessages 接口');
    }

    let swipes = null;
    if (getMsgs) {
      const m0 = getMsgs(0, { include_swipes: true });
      if (Array.isArray(m0) && m0[0] && Array.isArray(m0[0].swipes)) {
        swipes = [...m0[0].swipes];
      }
    }

    if (swipes && swipes.length >= 2) {
      await setMsgs([{ message_id: 0, swipe_id: 1 }], { refresh: 'affected' });
    } else {
      await setMsgs(
        [{ message_id: 0, swipes: [COVER_PLACEHOLDER, OPENING_PLACEHOLDER], swipe_id: 1 }],
        { refresh: 'affected' }
      );
    }
  } catch (err) {
    console.error('[WuWa Cover] 翻页失败:', err);
    showToast('error', `进入失败：${err?.message || err}`);
    btn.classList.remove('disabled');
    btn.textContent = '踏入索拉里斯';
  }
}

function initCover() {
  const shell = document.getElementById('wc-shell');
  const getLastId = getTavernApi('getLastMessageId');
  try {
    const floorId = getLastId ? getLastId() : 0;
    if (typeof floorId === 'number' && floorId > 0 && shell) {
      shell.classList.add('is-begun');
      syncFrameHeight();
      return;
    }
  } catch {
    // ignore
  }

  const coverImg = /** @type {HTMLImageElement | null} */ (document.getElementById('wc-cover-img'));
  const coverWrap = document.getElementById('wc-cover-wrap');
  if (coverImg && coverWrap) {
    coverImg.addEventListener('load', syncFrameHeight, { once: true });
    coverImg.addEventListener(
      'error',
      () => {
        coverWrap.classList.add('hidden');
        syncFrameHeight();
      },
      { once: true }
    );
  }

  const chk = /** @type {HTMLInputElement | null} */ (document.getElementById('wc-agree-chk'));
  const enterBtn = document.getElementById('wc-enter-btn');
  const recheckBtn = document.getElementById('wc-recheck-btn');

  let savedAgreed = false;
  try {
    savedAgreed = (getHostWin()?.localStorage || localStorage).getItem(AGREE_KEY) === '1';
  } catch {
    savedAgreed = false;
  }

  if (chk && enterBtn) {
    chk.checked = savedAgreed;
    enterBtn.classList.toggle('disabled', !savedAgreed);
    chk.addEventListener('change', () => {
      const ok = Boolean(chk.checked);
      enterBtn.classList.toggle('disabled', !ok);
      try {
        const store = getHostWin()?.localStorage || localStorage;
        if (ok) store.setItem(AGREE_KEY, '1');
        else store.removeItem(AGREE_KEY);
      } catch {
        // ignore
      }
    });
    enterBtn.addEventListener('click', () => {
      if (!chk.checked) return;
      handleEnterOpeningHall(enterBtn);
    });
  }

  if (recheckBtn) {
    recheckBtn.addEventListener('click', () => runEnvironmentChecks());
  }

  if (typeof ResizeObserver !== 'undefined' && shell) {
    const ro = new ResizeObserver(() => syncFrameHeight());
    ro.observe(shell);
  }

  runEnvironmentChecks();
  setTimeout(runEnvironmentChecks, 1200);
  setTimeout(runEnvironmentChecks, 3000);
  setTimeout(runEnvironmentChecks, 6000);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initCover, { once: true });
} else {
  initCover();
}
