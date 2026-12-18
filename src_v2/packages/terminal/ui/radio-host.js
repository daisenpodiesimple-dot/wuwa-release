/**
 * @file ui/radio-host.js
 * @description 先约电台终端宿主适配层：唯一外壳路由接入、发现页入口胶囊、pendingOpen 防连点队列与同步收起
 */

import { getHostDoc, getHostWin } from '../core/host-env.js';
import { uiState, registerTerminalUiHooks } from '../core/state.js';
import { navigateTo, getCurrentRoute, getNavStack, getRouteDef } from './shell/shell-router.js';
import radioViewHtml from './templates/radio-view.html';
import radioIslandHtml from './templates/radio-island.html';

function buildDiscoverCellHtml() {
  return (
    '<div class="fx-me-group fx-discover-radio-group">' +
    '  <button type="button" class="fx-me-cell fx-discover-radio-cell" id="fx-discover-open-radio" data-discover-app="radio">' +
    '    <span class="fx-me-ico is-rose" aria-hidden="true">' +
    '      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
    '        <path d="M9 18V5l11-2v13"/>' +
    '        <circle cx="6.5" cy="18" r="2.5"/>' +
    '        <circle cx="17.5" cy="16" r="2.5"/>' +
    '      </svg>' +
    '    </span>' +
    '    <span class="fx-me-label">先约电台</span>' +
    '    <span class="fx-discover-radio-pill is-idle is-paused" id="fx-discover-radio-pill">' +
    '      <span class="fx-mini-bars" aria-hidden="true"><span></span><span></span><span></span></span>' +
    '      <span class="fx-discover-radio-title" id="fx-discover-radio-now">曲库加载中</span>' +
    '    </span>' +
    '    <svg class="fx-me-arrow" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>' +
    '  </button>' +
    '</div>'
  );
}

/** 创建先约电台宿主适配器 */
export function createRadioHost({ disposables, callbacks = {} } = {}) {
  let panelEl = null;
  let viewEl = null;
  let discoverGroupEl = null;
  let islandNodes = [];
  let appHandle = null;
  let pendingOpen = null;
  let afterExitCallbacks = [];
  let activeTheme = 'light';
  let hasPlayedOnce = false;

  const getDoc = () => getHostDoc();
  const getWin = () => getHostWin() || globalThis;

  function flushExitCallbacks() {
    if (!afterExitCallbacks.length) return;
    const queue = afterExitCallbacks;
    afterExitCallbacks = [];
    queue.forEach((fn) => { try { fn(); } catch { /* ignore */ } });
  }

  function isPanelHidden() {
    if (!panelEl) return true;
    if (panelEl.style?.display === 'none' || panelEl.classList?.contains('fx-anim-down')) return true;
    if (panelEl.style?.display) return false;
    try {
      const cs = getWin().getComputedStyle?.(panelEl);
      if (cs && cs.display === 'none') return true;
    } catch { /* ignore */ }
    return false;
  }

  function syncClock() {
    callbacks.onClockSync?.();
  }

  function syncTheme(nextTheme) {
    const theme = nextTheme === 'dark' ? 'dark' : 'light';
    activeTheme = theme;
    if (viewEl) viewEl.setAttribute('data-theme', theme);
    if (appHandle && typeof appHandle.setTheme === 'function') {
      try { appHandle.setTheme(theme); } catch { /* ignore */ }
    }
  }

  function setDiscoverPillPaused(pill, nextPaused) {
    const wasPaused = pill.classList.contains('is-paused');
    if (wasPaused === nextPaused) return;
    if (nextPaused && !isPanelHidden()) {
      const win = getWin();
      const bars = pill.querySelectorAll?.('.fx-mini-bars span');
      const snaps = bars ? Array.from(bars, (b) => [b, win.getComputedStyle?.(b)?.transform || '']) : [];
      pill.classList.add('is-paused');
      snaps.forEach(([b, tf]) => {
        if (tf && tf !== 'none' && typeof b.animate === 'function') {
          try { b.animate([{ transform: tf, opacity: 1 }, { transform: 'scaleY(0.22)', opacity: 0.65 }], { duration: 320, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }); } catch { /* ignore */ }
        }
      });
      return;
    }
    pill.classList.toggle('is-paused', nextPaused);
  }

  function syncDiscoverPill(radioState) {
    if (!panelEl) return;
    const pill = panelEl.querySelector('#fx-discover-radio-pill');
    const label = panelEl.querySelector('#fx-discover-radio-now');
    if (!pill || !label) return;
    const st = radioState || appHandle?.getState?.() || {};
    if (st.isPlaying) hasPlayedOnce = true;
    const cur = st.track;
    if (hasPlayedOnce && cur && cur.title) {
      pill.classList.remove('is-idle');
      setDiscoverPillPaused(pill, !st.isPlaying);
      label.textContent = cur.title;
      return;
    }
    pill.classList.add('is-idle');
    setDiscoverPillPaused(pill, true);
    const summaryCount = callbacks.getCatalogSummary?.()?.trackCount;
    const trackCount = Number(st.catalogTrackCount ?? summaryCount ?? 0);
    label.textContent = trackCount > 0 ? `${trackCount} 首` : '曲库加载中';
  }

  function pulseDiscoverPill() {
    const pill = panelEl?.querySelector?.('#fx-discover-radio-pill');
    if (!pill) return;
    pill.classList.remove('is-auto-pulse');
    void pill.offsetWidth;
    pill.classList.add('is-auto-pulse');
  }

  function mountDiscoverEntry() {
    const doc = getDoc();
    if (!doc || !panelEl) return;
    const discoverView = panelEl.querySelector('#fx-view-discover');
    if (!discoverView) return;
    discoverView.querySelector('.fx-discover-empty')?.remove();

    let listEl = discoverView.querySelector('.fx-discover-list');
    if (!listEl) {
      listEl = doc.createElement('div');
      listEl.className = 'fx-discover-list';
      discoverView.appendChild(listEl);
    }

    const existing = discoverView.querySelector('#fx-discover-open-radio');
    if (existing) {
      discoverGroupEl = existing.closest('.fx-discover-radio-group') || existing;
    } else {
      const holder = doc.createElement('div');
      holder.innerHTML = buildDiscoverCellHtml();
      discoverGroupEl = holder.firstElementChild;
      if (discoverGroupEl) listEl.appendChild(discoverGroupEl);
    }

    const triggerBtn = discoverView.querySelector('#fx-discover-open-radio');
    if (triggerBtn && disposables && !triggerBtn.dataset.radioEntryBound) {
      triggerBtn.dataset.radioEntryBound = '1';
      disposables.listen(triggerBtn, 'click', () => open('discover'));
    }
    syncDiscoverPill();
  }

  function mount(hostPanelEl) {
    const doc = getDoc();
    if (!doc || !hostPanelEl) return null;
    panelEl = hostPanelEl;
    activeTheme = panelEl.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';

    const viewHolder = doc.createElement('div');
    viewHolder.innerHTML = radioViewHtml;
    viewEl = viewHolder.querySelector('#fx-view-radio');
    if (viewEl) panelEl.appendChild(viewEl);

    const islandHolder = doc.createElement('div');
    islandHolder.innerHTML = radioIslandHtml;
    islandNodes = Array.from(islandHolder.children);
    islandNodes.forEach((node) => panelEl.appendChild(node));

    mountDiscoverEntry();
    syncTheme(activeTheme);

    return {
      viewEl,
      islandBackdropEl: panelEl.querySelector('#islandBackdrop'),
      islandEl: panelEl.querySelector('#dynamicIsland'),
    };
  }

  function setPanelVisible(visible) {
    appHandle?.setPanelVisible?.(Boolean(visible));
  }

  function attachApp(nextAppHandle) {
    appHandle = nextAppHandle;
    registerTerminalUiHooks({
      setRadioPanelVisible: setPanelVisible,
      getRadioHeaderTitle: () => appHandle?.getHeaderMeta?.()?.title || '先约电台',
      getRadioHeaderActions: () => appHandle?.getHeaderMeta?.()?.actions || [],
    });
    syncTheme(activeTheme);
    syncDiscoverPill(appHandle?.getState?.());
  }

  function isOpen() {
    return Boolean(viewEl?.classList?.contains('active') || appHandle?.getState?.()?.appOpen);
  }

  function open(optsOrSource = 'discover') {
    if (!viewEl || !panelEl || !appHandle) return false;
    const parsed = typeof optsOrSource === 'object' && optsOrSource !== null ? optsOrSource : { source: optsOrSource };
    const source = parsed.source || 'discover';
    if (viewEl.classList.contains('is-exiting')) {
      pendingOpen = { ...parsed, source };
      return true;
    }
    if (getRouteDef('radio:main') && (getCurrentRoute()?.routeId !== 'radio:main' || (parsed.root && getNavStack().length > 1))) {
      navigateTo('radio:main', { source, ...(parsed.root ? { root: true } : {}) });
      return true;
    }
    panelEl.dataset.radioOpen = '1';
    syncTheme(panelEl.getAttribute('data-theme') || activeTheme);
    appHandle.open({ ...parsed, source });
    return true;
  }

  function close(mode = 'back', onComplete = null) {
    const opts = typeof mode === 'object' && mode !== null
      ? mode
      : { viaBack: mode !== 'minimize', immediate: mode === 'immediate' };
    callbacks.closeSettingsOverlay?.();
    if (typeof onComplete === 'function') afterExitCallbacks.push(onComplete);

    const isExiting = Boolean(viewEl?.classList?.contains('is-exiting'));
    if (!appHandle || (!isOpen() && !isExiting)) {
      if (panelEl) delete panelEl.dataset.radioOpen;
      flushExitCallbacks();
      return false;
    }

    const shouldImmediate = Boolean(opts.immediate || isPanelHidden());
    if (shouldImmediate) pendingOpen = null;
    appHandle.close({ viaBack: opts.viaBack !== false, immediate: shouldImmediate });
    return true;
  }

  function onHostClosed() {
    if (panelEl) delete panelEl.dataset.radioOpen;
    flushExitCallbacks();
    if (pendingOpen) {
      const next = pendingOpen;
      pendingOpen = null;
      const win = getWin();
      if (typeof win?.requestAnimationFrame === 'function') win.requestAnimationFrame(() => open(next));
      else setTimeout(() => open(next), 16);
    }
  }

  function handleBack() {
    if (uiState.activeOverlayView) return false;
    if (callbacks.handleSettingsBack?.()) return true;
    if (!appHandle) return false;
    return Boolean(appHandle.handleBack({ fromHeaderBack: true }));
  }

  function unmount() {
    pendingOpen = null;
    afterExitCallbacks = [];
    hasPlayedOnce = false;
    registerTerminalUiHooks({
      setRadioPanelVisible: () => {},
      getRadioHeaderTitle: () => '先约电台',
      getRadioHeaderActions: () => [],
    });
    if (panelEl) delete panelEl.dataset.radioOpen;
    if (viewEl) viewEl.remove();
    if (discoverGroupEl) discoverGroupEl.remove();
    islandNodes.forEach((n) => n?.remove?.());
    islandNodes = [];
    viewEl = null;
    discoverGroupEl = null;
    appHandle = null;
    panelEl = null;
  }

  return {
    mount, attachApp, mountDiscoverEntry, open, close, onHostClosed, setPanelVisible,
    handleBack, syncTheme, syncClock, syncDiscoverPill, pulseDiscoverPill, isOpen, unmount,
  };
}
