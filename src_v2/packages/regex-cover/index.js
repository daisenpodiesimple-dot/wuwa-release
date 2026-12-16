/**
 * @file index.js
 * @description `[封面]鸣潮封面` 交互逻辑：环境依赖检测、使用声明勾选与翻页进入开局设置
 */

import { DisposableStore } from '../../shared/utils/dom.js';
import { attachImageRetryGuard } from '../../shared/utils/cdn-image.js';

const AGREE_KEY = 'ww_agreement_accepted_v1';
// 运行时动态构造占位词，严禁写成明文字面量触发相邻正则二次匹配截断脚本
const COVER_PLACEHOLDER = [12304, 40483, 28526, 23553, 38754, 12305]
  .map((c) => String.fromCharCode(c))
  .join('');
const OPENING_PLACEHOLDER = [91, 35282, 33394, 21019, 24314, 19982, 25925, 20107, 24320, 22330, 93]
  .map((c) => String.fromCharCode(c))
  .join('');

function getHostWin() {
  if (typeof window === 'undefined') return globalThis;
  try { if (window.parent && window.parent !== window) return window.parent; } catch { /* ignore */ }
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

const coverState = {
  initAt: Date.now(),
  wbOk: false,
  wbBusy: false,
  wbSyncState: 'idle',
  entering: false,
};

function getSyncLock() {
  try {
    return getHostWin()?.__WUWA_V2_RUNTIME__?.__syncHubLock || null;
  } catch {
    return null;
  }
}

function setDepRowState(key, state, labelOk = '就绪', labelFail = '未就绪', labelLoading = '导入中') {
  const dot = document.getElementById(`dot-${key}`);
  const tag = document.getElementById(`tag-${key}`);
  const isOk = state === true || state === 'ok';
  const isLoading = state === 'loading';
  if (!dot || !tag) return isOk;
  dot.classList.remove('ok', 'fail', 'loading');
  tag.classList.remove('ok', 'fail', 'loading');
  if (isOk) {
    dot.classList.add('ok');
    tag.classList.add('ok');
    tag.textContent = labelOk;
  } else if (isLoading) {
    dot.classList.add('loading');
    tag.classList.add('loading');
    tag.textContent = labelLoading;
  } else {
    dot.classList.add('fail');
    tag.classList.add('fail');
    tag.textContent = labelFail;
  }
  return isOk;
}

function syncEnterButtonState() {
  const chk = /** @type {HTMLInputElement | null} */ (document.getElementById('wc-agree-chk'));
  const enterBtn = document.getElementById('wc-enter-btn');
  if (!enterBtn || coverState.entering) return;
  const agreed = Boolean(chk && chk.checked);
  if (coverState.wbBusy) {
    enterBtn.classList.add('disabled');
    enterBtn.textContent = '正在导入世界书…';
  } else {
    enterBtn.classList.toggle('disabled', !agreed);
    enterBtn.textContent = '踏入索拉里斯';
  }
}

function runEnvironmentChecks() {
  const hostWin = getHostWin();
  let okCount = 0;

  // 1. MVU
  const mvuOk = Boolean(hostWin?.Mvu && typeof hostWin.Mvu.getMvuData === 'function');
  if (setDepRowState('mvu', mvuOk)) okCount++;

  // 2. 世界书绑定（同时核验主世界书真实存在于酒馆世界书列表，防止悬空绑定误判）
  let wbOk = false;
  try {
    const getCharWb = getTavernApi('getCharWorldbookNames');
    const getAllWb = getTavernApi('getWorldbookNames');
    if (getCharWb) {
      const bound = getCharWb('current');
      const primary = bound && typeof bound.primary === 'string' ? bound.primary.trim() : '';
      if (primary) {
        if (getAllWb) {
          const allNames = getAllWb();
          wbOk = Array.isArray(allNames) ? allNames.includes(primary) : true;
        } else {
          wbOk = true;
        }
      }
    }
  } catch {
    // ignore
  }
  const syncLock = getSyncLock();
  const isWbDownloading =
    !wbOk &&
    (coverState.wbSyncState === 'downloading' ||
      Boolean(syncLock && (syncLock.worldbookUpdating || syncLock.worldbookStatus === 'downloading')) ||
      (coverState.wbSyncState !== 'error' && Date.now() - coverState.initAt < 3000));
  coverState.wbOk = wbOk;
  coverState.wbBusy = isWbDownloading;
  if (setDepRowState('wb', wbOk ? 'ok' : isWbDownloading ? 'loading' : 'fail', '已绑定', '未绑定', '导入中')) {
    okCount++;
  }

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
    } else if (isWbDownloading) {
      summaryEl.textContent = '正在自动导入世界书，请稍候…';
      summaryEl.classList.add('warn');
    } else {
      summaryEl.textContent = `已就绪 ${okCount}/6 项`;
      summaryEl.classList.add('warn');
    }
  }
  syncEnterButtonState();
  syncFrameHeight();
}

async function handleEnterOpeningHall(btn) {
  coverState.entering = true;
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
    coverState.entering = false;
    syncEnterButtonState();
  }
}

export function applyLocalDevCoverImage(imgEl, hostWin = getHostWin()) {
  if (!imgEl || !hostWin?.__WUWA_LOCAL_DEV_MODE__) return false;
  try {
    const topWin = (typeof window !== 'undefined' ? window.top : null) || hostWin;
    const ctx = hostWin?.SillyTavern?.getContext?.() || topWin?.SillyTavern?.getContext?.() || null;
    const chid = ctx?.this_chid ?? ctx?.characterId ?? hostWin?.this_chid ?? topWin?.this_chid;
    const avatar = ctx?.characters && chid != null ? ctx.characters[chid]?.avatar : '';
    if (typeof avatar === 'string' && avatar.trim()) {
      imgEl.src = `/characters/${encodeURIComponent(avatar.trim())}`;
      return true;
    }
  } catch { /* ignore */ }
  return false;
}

export function triggerWorldbookRetry() {
  const hostWin = getHostWin();
  if (hostWin?.__WUWA_LOCAL_DEV_MODE__ || hostWin?.__WUWA_V2_SYNC_HUB__?.isLocalDevMode) return false;
  const hub = hostWin?.__WUWA_V2_SYNC_HUB__;
  if (hub && typeof hub.runSyncCheck === 'function') {
    coverState.wbSyncState = 'downloading';
    runEnvironmentChecks();
    hub.runSyncCheck({ manual: true });
    return true;
  }
  return false;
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
  applyLocalDevCoverImage(coverImg);
  const coverWrap = document.getElementById('wc-cover-wrap');
  const assetStore = new DisposableStore();
  attachImageRetryGuard(document.body, assetStore, {
    onStateChange(img, state) {
      if (state === 'broken') {
        img.title = '加载失败，点击重新加载';
      } else if (state === 'loaded') {
        img.removeAttribute('title');
      }
      syncFrameHeight();
    },
  });
  assetStore.listen(window, 'pagehide', () => assetStore.dispose(), { once: true });
  if (coverImg && coverWrap) {
    coverImg.addEventListener('load', syncFrameHeight, { once: true });
    coverImg.addEventListener(
      'error',
      () => {
        // 保留图片槽供重试；R2 封面地址保持原样。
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
    syncEnterButtonState();
    chk.addEventListener('change', () => {
      const ok = Boolean(chk.checked);
      try {
        const store = getHostWin()?.localStorage || localStorage;
        if (ok) store.setItem(AGREE_KEY, '1');
        else store.removeItem(AGREE_KEY);
      } catch {
        // ignore
      }
      syncEnterButtonState();
    });
    enterBtn.addEventListener('click', () => {
      if (!chk.checked || coverState.wbBusy) return;
      runEnvironmentChecks();
      if (!coverState.wbOk) {
        if (triggerWorldbookRetry()) {
          showToast('info', '世界书尚未导入，正在自动获取…');
          return;
        }
      }
      handleEnterOpeningHall(enterBtn);
    });
  }

  if (recheckBtn) {
    recheckBtn.addEventListener('click', () => {
      runEnvironmentChecks();
      if (!coverState.wbOk && !coverState.wbBusy) {
        triggerWorldbookRetry();
      }
    });
  }

  const hostWin = getHostWin();
  if (hostWin && typeof hostWin.addEventListener === 'function') {
    const onWbStatus = (ev) => {
      const st = ev?.detail?.state || 'idle';
      coverState.wbSyncState = st;
      runEnvironmentChecks();
    };
    const onWbSynced = () => {
      coverState.wbSyncState = 'ready';
      runEnvironmentChecks();
      setTimeout(runEnvironmentChecks, 400);
    };
    const onLocalOpening = () => applyLocalDevCoverImage(coverImg, hostWin);
    hostWin.addEventListener('wuwa:worldbook-sync-status', onWbStatus);
    hostWin.addEventListener('wuwa:worldbook-synced', onWbSynced);
    hostWin.addEventListener('wuwa:local-opening-updated', onLocalOpening);
    window.addEventListener(
      'pagehide',
      () => {
        try {
          hostWin.removeEventListener('wuwa:worldbook-sync-status', onWbStatus);
          hostWin.removeEventListener('wuwa:worldbook-synced', onWbSynced);
          hostWin.removeEventListener('wuwa:local-opening-updated', onLocalOpening);
        } catch { /* ignore */ }
      },
      { once: true }
    );
  }

  if (typeof ResizeObserver !== 'undefined' && shell) {
    const ro = new ResizeObserver(() => syncFrameHeight());
    ro.observe(shell);
  }

  coverState.initAt = Date.now();
  runEnvironmentChecks();
  setTimeout(runEnvironmentChecks, 1200);
  setTimeout(runEnvironmentChecks, 3200);
  setTimeout(runEnvironmentChecks, 6000);
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initCover, { once: true });
  else initCover();
}
