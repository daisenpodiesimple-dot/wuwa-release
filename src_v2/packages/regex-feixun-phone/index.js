/**
 * @file index.js
 * @description [美化]飞讯记录小手机 正则包唯一装配入口
 */

import { getHostWindow } from '../../shared/bridge/host.js';
import {
  FX_EVENT_APPEARANCE_CHANGED,
  FX_EVENT_APPEARANCE_REQUEST,
  FX_EVENT_ASSETS_READY,
  FX_EVENT_PHONE_PREFS_CHANGED,
  getFeixunAssets,
} from '../../shared/contracts/feixun-assets.js';
import { DisposableStore } from '../../shared/utils/dom.js';
import { computeLogSummary, parseLogText } from './core/log-parser.js';
import { normalizePhonePrefs, readPhonePrefs, savePhonePrefs } from './core/prefs-store.js';
import { bindImageFallbackGuard } from './ui/avatar-emoji.js';
import { createChannelTabsController } from './ui/channel-tabs.js';
import { bindMessageListInteractions, renderChannelMessages } from './ui/message-list.js';

const SUN_SVG =
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>';
const MOON_SVG =
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>';

function scheduleFrame(fn) {
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(() => fn());
  } else {
    setTimeout(fn, 0);
  }
}

function mountFeixunPhoneCard() {
  const disposables = new DisposableStore();

  const shell = document.getElementById('fxp-shell');
  const header = document.getElementById('fxp-header');
  const summaryChip = document.getElementById('fxp-summary-chip');
  const collapsedPreview = document.getElementById('fxp-collapsed-preview');
  const statusTimeEl = document.getElementById('fxp-status-time');
  const themeBtn = document.getElementById('fxp-theme-btn');
  const settingsBtn = document.getElementById('fxp-settings-btn');
  const collapseBtn = document.getElementById('fxp-collapse-btn');
  const settingsWrap = document.getElementById('fxp-settings-wrap');
  const settingsBox = document.getElementById('fxp-settings');
  const channelHead = document.getElementById('fxp-channel-head');
  const chatEl = document.getElementById('fxp-chat');
  const rawPlayerEl = /** @type {HTMLTextAreaElement | null} */ (document.getElementById('fxp-raw-player'));
  const rawBodyEl = /** @type {HTMLTextAreaElement | null} */ (document.getElementById('fxp-raw-body'));

  if (!shell || !header || !channelHead || !chatEl) return;

  const parsed = parseLogText(rawPlayerEl?.value || '', rawBodyEl?.value || '');
  const summary = computeLogSummary(parsed);

  if (summary.latestStatusTime && statusTimeEl) {
    statusTimeEl.textContent = summary.latestStatusTime;
  }
  if (summaryChip) summaryChip.textContent = summary.summaryChipText;
  if (collapsedPreview) collapsedPreview.textContent = summary.collapsedPreviewText;

  let activeIdx = 0;
  let bodyMounted = false;
  let renderedChannelIdx = -1;
  let renderToken = 0;
  let prefs = readPhonePrefs();
  let isCollapsed = Boolean(prefs.defaultCollapsed);

  const tabsCtrl = createChannelTabsController({
    channelHead,
    channels: parsed.channels,
    getActiveIdx: () => activeIdx,
    onSelectChannel: (nextIdx) => switchChannel(nextIdx),
  });
  disposables.add(() => tabsCtrl.dispose());

  bindImageFallbackGuard(disposables, shell);
  bindMessageListInteractions(disposables, chatEl);

  function applyTheme(theme) {
    const t = theme === 'light' ? 'light' : 'dark';
    shell.setAttribute('data-theme', t);
    if (themeBtn) {
      themeBtn.innerHTML = t === 'dark' ? SUN_SVG : MOON_SVG;
      themeBtn.title = t === 'dark' ? '切换为浅色主题' : '切换为深色主题';
    }
    settingsBox?.querySelectorAll('[data-set-theme]').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-set-theme') === t);
    });
  }

  function applyDefaultCollapseBtn(val) {
    const target = val ? 'true' : 'false';
    settingsBox?.querySelectorAll('[data-set-collapse]').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-set-collapse') === target);
    });
  }

  function scheduleEnsureBody(forceRefreshHead) {
    if (isCollapsed) return;
    const token = ++renderToken;
    scheduleFrame(() => {
      if (token !== renderToken || isCollapsed) return;
      if (!bodyMounted || forceRefreshHead) {
        tabsCtrl.render();
        bodyMounted = true;
      }
      renderChannelMessages(chatEl, parsed.channels[activeIdx]);
      renderedChannelIdx = activeIdx;
    });
  }

  function applyCollapse(collapsed) {
    isCollapsed = Boolean(collapsed);
    shell.classList.toggle('is-collapsed', isCollapsed);
    if (!isCollapsed && (!bodyMounted || renderedChannelIdx !== activeIdx)) {
      scheduleEnsureBody(false);
    }
  }

  function switchChannel(nextIdx) {
    activeIdx = nextIdx;
    tabsCtrl.syncActiveTab(activeIdx);
    const token = ++renderToken;
    scheduleFrame(() => {
      if (token !== renderToken || isCollapsed) return;
      renderChannelMessages(chatEl, parsed.channels[activeIdx]);
      renderedChannelIdx = activeIdx;
    });
  }

  // 顶部按钮与整栏折叠交互
  disposables.listen(themeBtn, 'click', async (e) => {
    e.stopPropagation();
    const cur = shell.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
    const nextTheme = cur === 'dark' ? 'light' : 'dark';
    applyTheme(nextTheme);
    prefs = await savePhonePrefs({ theme: nextTheme });
  });

  disposables.listen(settingsBtn, 'click', (e) => {
    e.stopPropagation();
    if (!settingsWrap) return;
    const isOpen = settingsWrap.classList.toggle('open');
    settingsBtn.classList.toggle('active', isOpen);
  });

  disposables.listen(collapseBtn, 'click', (e) => {
    e.stopPropagation();
    applyCollapse(!isCollapsed);
  });

  disposables.listen(header, 'click', (e) => {
    if (e.target instanceof Element && e.target.closest('button')) return;
    applyCollapse(!isCollapsed);
  });

  disposables.listen(settingsBox, 'click', async (e) => {
    const target = e.target instanceof Element ? e.target : null;
    if (!target) return;

    const themeSeg = target.closest('[data-set-theme]');
    if (themeSeg) {
      const nextTheme = themeSeg.getAttribute('data-set-theme') === 'light' ? 'light' : 'dark';
      applyTheme(nextTheme);
      prefs = await savePhonePrefs({ theme: nextTheme });
      return;
    }

    const colSeg = target.closest('[data-set-collapse]');
    if (colSeg) {
      const nextCol = colSeg.getAttribute('data-set-collapse') === 'true';
      applyDefaultCollapseBtn(nextCol);
      applyCollapse(nextCol);
      prefs = await savePhonePrefs({ defaultCollapsed: nextCol });
    }
  });

  // 监听父窗口跨楼层同步事件与飞讯资源就绪通知（页面卸载自动解绑）
  try {
    const hostWin = getHostWindow();
    const syncSkin = () => {
      hostWin.dispatchEvent(new hostWin.CustomEvent(FX_EVENT_APPEARANCE_REQUEST, { detail: { target: shell } }));
    };
    disposables.listen(hostWin, FX_EVENT_APPEARANCE_CHANGED, syncSkin);
    syncSkin();
    disposables.listen(hostWin, FX_EVENT_PHONE_PREFS_CHANGED, (ev) => {
      const detail = /** @type {CustomEvent} */ (ev)?.detail;
      if (!detail) return;
      prefs = normalizePhonePrefs(detail);
      applyTheme(prefs.theme);
      applyDefaultCollapseBtn(prefs.defaultCollapsed);
    });
    disposables.listen(hostWin, FX_EVENT_ASSETS_READY, () => {
      prefs = readPhonePrefs();
      applyTheme(prefs.theme);
      applyDefaultCollapseBtn(prefs.defaultCollapsed);
      if (!isCollapsed && bodyMounted) {
        scheduleEnsureBody(true);
      }
    });
  } catch {
    // 忽略跨域异常
  }

  disposables.listen(window, 'pagehide', (event) => { if (!event.persisted) disposables.dispose(); });

  // 初始渲染（默认折叠时零消息/图片挂载）
  applyTheme(prefs.theme);
  applyDefaultCollapseBtn(prefs.defaultCollapsed);
  applyCollapse(isCollapsed);

  // 若首次打开时飞讯主脚本尚未加载完，短延迟自动补刷
  if (!getFeixunAssets()) {
    const t1 = setTimeout(() => {
      if (getFeixunAssets()) {
        prefs = readPhonePrefs();
        applyTheme(prefs.theme);
        applyDefaultCollapseBtn(prefs.defaultCollapsed);
        if (!isCollapsed && bodyMounted) scheduleEnsureBody(true);
      }
    }, 900);
    const t2 = setTimeout(() => {
      if (getFeixunAssets() && !isCollapsed && bodyMounted) {
        scheduleEnsureBody(true);
      }
    }, 2500);
    disposables.add(() => {
      clearTimeout(t1);
      clearTimeout(t2);
    });
  }
}

mountFeixunPhoneCard();
