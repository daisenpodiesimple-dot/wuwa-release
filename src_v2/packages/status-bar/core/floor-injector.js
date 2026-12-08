/**
 * @file floor-injector.js
 * @description 状态栏宿主楼层探测、抗流式 .mes_text 同级挂载、切聊/隐藏态回调与事件驱动同步
 */

import { getHostWindow } from '../../../shared/bridge/host.js';
import { setShadowRoot } from './dom-scope.js';
import { state } from './state-settings.js';

export const LIVE_HOST_ID = 'wuwa-live-statusbar';
export const PREVIEW_MOUNT_ID = 'wuwa-preview-mount';

// 运行时字符拼接构造占位标记，避免与其他正则规则产生字面量碰撞
const COVER_MARKER = String.fromCharCode(12304, 40483, 28526, 23553, 38754, 12305);
const OPENING_MARKER = String.fromCharCode(91, 35282, 33394, 21019, 24314, 19982, 25925, 20107, 24320, 22330, 93);
const TAVERN_EVENT_SPECS = [
  ['MESSAGE_RENDERED', 'message_rendered'], ['MESSAGE_RECEIVED', 'message_received'],
  ['MESSAGE_SWIPED', 'message_swiped'], ['MESSAGE_UPDATED', 'message_updated'],
  ['MESSAGE_EDITED', 'message_edited'], ['MESSAGE_DELETED', 'message_deleted'],
  ['CHAT_CHANGED', 'chat_id_changed'], ['CHARACTER_MESSAGE_RENDERED', 'character_message_rendered'],
  ['GENERATION_ENDED', 'generation_ended'],
];
const TOUCH_FIREWALL_EVENTS = ['touchstart', 'touchmove', 'touchend', 'touchcancel'];
const SWIPED_FIREWALL_EVENTS = ['swiped', 'swiped-left', 'swiped-right', 'swiped-up', 'swiped-down'];
const KEY_FIREWALL_EVENTS = ['keydown', 'keyup'];
const EDITABLE_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT']);
const SWIPE_GUARD_ATTRS = [['data-swipe-ignore', 'true'], ['data-swipe-threshold', '999999'], ['data-swipe-timeout', '1']];
const isOpenDialogNode = (n) => n?.tagName === 'DIALOG' && (n.open || n.classList?.contains('open') || n.classList?.contains('show'));

/**
 * 为元素写入防酒馆滑动手势穿透属性（可选附加 swipe-ignore 类）
 * @param {Element | null | undefined} el
 * @param {boolean} [withIgnoreClass=false]
 */
export function applySwipeGuardAttrs(el, withIgnoreClass = false) {
  if (!el) return;
  for (const [key, val] of SWIPE_GUARD_ATTRS) el.setAttribute?.(key, val);
  if (withIgnoreClass) el.classList?.add?.('swipe-ignore');
}

/**
 * 在元素冒泡阶段建立防酒馆手势穿透防火墙（不阻断 Shadow DOM 内部事件、不调用 preventDefault）
 * @param {Element | null | undefined} el
 * @returns {() => void} 事件解绑清理函数
 */
export function attachSwipeFirewall(el) {
  applySwipeGuardAttrs(el, true);
  if (!el || typeof el.addEventListener !== 'function') return () => {};
  const stopTouch = (e) => { e?.stopPropagation?.(); };
  const stopSwiped = (e) => {
    e?.stopPropagation?.();
    e?.stopImmediatePropagation?.();
  };
  const stopKey = (e) => {
    if (!e) return;
    const path = typeof e.composedPath === 'function' ? e.composedPath() : null;
    const origin = path?.[0] || e.target;
    const isEditable = EDITABLE_TAGS.has(String(origin?.tagName || '').toUpperCase()) || Boolean(origin?.isContentEditable);
    let inDialog = Boolean(path?.some(isOpenDialogNode));
    if (!path) for (let n = origin; n; n = n.parentNode) if (isOpenDialogNode(n)) { inDialog = true; break; }
    if (isEditable || inDialog || e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Escape') {
      e.stopPropagation?.();
    }
  };
  const touchOpts = { passive: true };
  for (const ev of TOUCH_FIREWALL_EVENTS) el.addEventListener(ev, stopTouch, touchOpts);
  for (const ev of SWIPED_FIREWALL_EVENTS) el.addEventListener(ev, stopSwiped);
  for (const ev of KEY_FIREWALL_EVENTS) el.addEventListener(ev, stopKey);
  return () => {
    if (typeof el.removeEventListener !== 'function') return;
    for (const ev of TOUCH_FIREWALL_EVENTS) el.removeEventListener(ev, stopTouch, touchOpts);
    for (const ev of SWIPED_FIREWALL_EVENTS) el.removeEventListener(ev, stopSwiped);
    for (const ev of KEY_FIREWALL_EVENTS) el.removeEventListener(ev, stopKey);
  };
}

function getHostDoc(hostWin) {
  try { if (hostWin?.document) return hostWin.document; } catch { /* ignore */ }
  return typeof document !== 'undefined' ? document : null;
}

function resolveTavernFn(hostWin, fnName) {
  try {
    if (typeof globalThis[fnName] === 'function') return globalThis[fnName];
    if (hostWin && typeof hostWin[fnName] === 'function') return hostWin[fnName];
    const th = globalThis.TavernHelper || hostWin?.TavernHelper;
    if (th && typeof th[fnName] === 'function') return th[fnName].bind(th);
  } catch { /* ignore */ }
  return null;
}

function resolveStContext(hostWin) {
  try {
    const st = hostWin?.SillyTavern || globalThis.SillyTavern;
    return st && typeof st.getContext === 'function' ? st.getContext() : null;
  } catch { return null; }
}

function resolvePreviewFloorId(hostWin, previewEl) {
  const raw = previewEl?.dataset?.floorId;
  if (raw != null && raw !== '') {
    const n = parseInt(raw, 10);
    if (Number.isInteger(n) && n >= 0) return n;
  }
  try {
    const id = resolveTavernFn(hostWin, 'getLastMessageId')?.();
    if (typeof id === 'number' && Number.isInteger(id) && id >= 0) return id;
  } catch { /* ignore */ }
  return -1;
}

/**
 * 查找宿主挂载目标：优先 `#wuwa-preview-mount`，其次 `#chat` 最新非用户楼层 `.mes` 及其 `.mes_text`
 */
export function findLatestNonUserFloor(hostWin, hostDoc) {
  const empty = { mode: 'empty', mesEl: null, mesText: null, targetContainer: null, floorId: -1 };
  if (!hostDoc) return empty;
  const previewEl = hostDoc.getElementById(PREVIEW_MOUNT_ID);
  if (previewEl) {
    return { mode: 'preview', mesEl: previewEl, mesText: null, targetContainer: previewEl, floorId: resolvePreviewFloorId(hostWin, previewEl) };
  }
  const chatEl = hostDoc.getElementById('chat');
  if (!chatEl) return empty;
  let aiMesList = chatEl.querySelectorAll('.mes[is_user="false"]:not([is_system="true"])');
  if (!aiMesList.length) aiMesList = chatEl.querySelectorAll('.mes:not([is_user="true"]):not([is_system="true"])');
  if (!aiMesList.length) return empty;
  const latestMes = aiMesList[aiMesList.length - 1];
  const rawMesId = latestMes.getAttribute('mesid');
  const parsed = rawMesId != null && rawMesId !== '' ? parseInt(rawMesId, 10) : NaN;
  const floorId = Number.isInteger(parsed) && parsed >= 0 ? parsed : -1;
  const mesText = latestMes.querySelector('.mes_text') || null;
  return { mode: 'chat', mesEl: latestMes, mesText, targetContainer: mesText?.parentNode || latestMes, floorId };
}

/**
 * 封面与开场大厅避让判定：空聊天或第 0 楼为封面/开场白占位时隐藏状态栏
 */
export function isOpeningOrCoverFloor(hostWin, floorInfo) {
  if (!floorInfo || floorInfo.mode === 'empty') return true;
  if (floorInfo.mode === 'preview' || floorInfo.floorId !== 0) return false;
  try {
    const getChatMsgs = resolveTavernFn(hostWin, 'getChatMessages');
    const msgArr = getChatMsgs ? getChatMsgs(0, { role: 'all', hide_state: 'all', include_swipes: false }) || getChatMsgs(0) : null;
    const raw0 = String(msgArr?.[0]?.message ?? msgArr?.[0]?.mes ?? resolveStContext(hostWin)?.chat?.[0]?.mes ?? '');
    if (raw0.includes(COVER_MARKER) || raw0.includes(OPENING_MARKER) || raw0.includes('data-opening-index-panel') || raw0.includes('AI_HIDE_OPENING_INDEX_START')) return true;
    if (floorInfo.mesEl?.querySelector?.('[data-opening-index-panel], #cover-container')) return true;
    const domText = String(floorInfo.mesEl?.textContent || '');
    if (domText.includes(COVER_MARKER) || domText.includes(OPENING_MARKER)) return true;
  } catch { /* ignore */ }
  return false;
}

function isHostAttached(hostEl, info) {
  if (!hostEl.isConnected) return false;
  if (info.mode === 'chat' && info.mesText) {
    const expectedParent = info.mesText.parentNode || info.mesEl;
    return hostEl.parentNode === expectedParent && info.mesText.nextElementSibling === hostEl;
  }
  const target = info.targetContainer || info.mesEl;
  return Boolean(target && hostEl.parentNode === target && hostEl.nextElementSibling === null);
}

function attachHostToFloor(hostEl, info) {
  // 挂在 .mes_block 内 .mes_text 之后同级位置，避免流式输出覆写 .mes_text.innerHTML 冲掉状态栏
  if (info.mode === 'chat' && info.mesText) {
    const parent = info.mesText.parentNode;
    if (parent && typeof info.mesText.insertAdjacentElement === 'function') {
      info.mesText.insertAdjacentElement('afterend', hostEl);
    } else if (parent && typeof parent.insertBefore === 'function') {
      parent.insertBefore(hostEl, info.mesText.nextSibling || null);
    } else {
      info.mesEl?.appendChild?.(hostEl);
    }
    return;
  }
  (info.targetContainer || info.mesEl)?.appendChild?.(hostEl);
}

function createMountHost(hostDoc, cssText, templateHtml) {
  try { hostDoc.querySelectorAll(`#${LIVE_HOST_ID}`).forEach((el) => el.remove()); } catch { /* ignore */ }
  const hostEl = hostDoc.createElement('div');
  hostEl.id = LIVE_HOST_ID;
  hostEl.className = 'wuwa-live-statusbar-host';
  hostEl.style.cssText = 'display:block;width:100%;margin-top:10px;';
  const disposeSwipeFirewall = attachSwipeFirewall(hostEl);

  const shadowRoot = typeof hostEl.attachShadow === 'function' ? hostEl.attachShadow({ mode: 'open' }) : hostEl;
  const styleEl = hostDoc.createElement('style');
  styleEl.textContent = cssText || '';
  shadowRoot.appendChild(styleEl);

  const tplWrap = hostDoc.createElement('div');
  tplWrap.innerHTML = templateHtml || '';
  while (tplWrap.firstChild) shadowRoot.appendChild(tplWrap.firstChild);
  setShadowRoot(shadowRoot);
  return { hostEl, shadowRoot, disposeSwipeFirewall };
}

function resolveTavernEventEntries(hostWin) {
  const te = hostWin?.tavern_events || globalThis.tavern_events || {};
  const ctx = resolveStContext(hostWin);
  const et = ctx?.eventTypes || ctx?.event_types || {};
  const map = new Map();
  for (const [key, fallback] of TAVERN_EVENT_SPECS) {
    const resolved = te[key] || et[key] || fallback;
    if (resolved) map.set(resolved, Boolean(map.get(resolved)) || key === 'CHAT_CHANGED');
  }
  return [...map.entries()];
}

/**
 * 创建楼层实时注入与单实例迁移控制器
 */
export function createFloorInjector({ cssText, templateHtml, disposables, onSync, onFloorChange }) {
  const hostWin = getHostWindow();
  const hostDoc = getHostDoc(hostWin);
  if (!hostDoc) {
    const noop = () => {};
    return { hostEl: null, shadowRoot: null, syncNow: noop, scheduleSync: noop, bindWatchers: noop, scrollIntoView: () => false, getMountHost: () => null, destroy: noop };
  }

  const { hostEl, shadowRoot, disposeSwipeFirewall } = createMountHost(hostDoc, cssText, templateHtml);
  let destroyed = false;
  let lastFloorId = null;
  let lastMesEl = null;
  let lastHidden = null;
  let pendingChatChanged = false;
  let syncTimer = null;
  let migrateTimer = null;
  let mvuWaitTimer = null;
  let pendingForceRender = false;
  let pendingForcedData = null;
  let chatObserver = null;
  let observedChatEl = null;
  let mvuBound = false;

  function ensureChatObserver() {
    if (destroyed) return;
    const chatEl = hostDoc.getElementById('chat');
    if (chatEl === observedChatEl) return;
    if (chatObserver) { try { chatObserver.disconnect(); } catch { /* ignore */ } chatObserver = null; }
    observedChatEl = chatEl;
    const MO = hostWin.MutationObserver || globalThis.MutationObserver;
    if (!chatEl || !MO) return;
    chatObserver = new MO(() => { if (!destroyed) scheduleSync(100, null, true); });
    // 仅观察 #chat 直接子节点变化，禁用 subtree 避免流式输出或全树观测开销
    chatObserver.observe(chatEl, { childList: true });
  }

  function syncNow(forcedData = null, forceRender = true) {
    if (destroyed) return;
    ensureChatObserver();
    const info = findLatestNonUserFloor(hostWin, hostDoc);
    const shouldHide = isOpeningOrCoverFloor(hostWin, info);
    const prevFloorId = state.targetMessageId;
    const chatChanged = pendingChatChanged;
    pendingChatChanged = false;
    state.targetMessageId = info.floorId;

    if (shouldHide || (!info.mesEl && !info.targetContainer)) {
      if (hostEl.style.display !== 'none') hostEl.style.display = 'none';
      const wasVisible = lastHidden === false;
      const changed = lastHidden !== true || prevFloorId !== info.floorId;
      lastFloorId = info.floorId;
      lastMesEl = info.mesEl;
      lastHidden = true;
      if (chatChanged || wasVisible || changed) onFloorChange?.({ floorId: info.floorId, visible: false, chatChanged });
      if (forceRender || changed || chatChanged) onSync?.(forcedData, { visible: false, floorChanged: changed || chatChanged });
      return;
    }

    const wasDetached = !isHostAttached(hostEl, info);
    if (wasDetached) attachHostToFloor(hostEl, info);
    if (hostEl.style.display !== 'block') hostEl.style.display = 'block';

    const floorChanged = lastFloorId !== info.floorId || lastMesEl !== info.mesEl || lastHidden !== false || wasDetached;
    lastFloorId = info.floorId;
    lastMesEl = info.mesEl;
    lastHidden = false;
    if (chatChanged || floorChanged) onFloorChange?.({ floorId: info.floorId, visible: true, chatChanged });
    if (forceRender || floorChanged || chatChanged) onSync?.(forcedData, { visible: true, floorChanged: floorChanged || chatChanged });
  }

  function scheduleSync(delayMs = 100, forcedData = null, forceRender = true) {
    if (destroyed) return;
    if (forceRender) pendingForceRender = true;
    if (forcedData) pendingForcedData = forcedData;
    if (syncTimer) clearTimeout(syncTimer);
    syncTimer = setTimeout(() => {
      syncTimer = null;
      const fd = pendingForcedData;
      const fr = pendingForceRender;
      pendingForcedData = null;
      pendingForceRender = false;
      syncNow(fd, fr);
    }, delayMs);
  }

  function subscribeTavernEvent(eventName, handler) {
    if (!eventName || typeof handler !== 'function') return false;
    const eventOnFn = resolveTavernFn(hostWin, 'eventOn');
    const eventRemoveFn = resolveTavernFn(hostWin, 'eventRemoveListener');
    if (eventOnFn) {
      try {
        const sub = eventOnFn(eventName, handler);
        disposables.add(() => { try { sub?.stop ? sub.stop() : eventRemoveFn?.(eventName, handler); } catch { /* ignore */ } });
        return true;
      } catch { /* fallback to eventSource */ }
    }
    const src = resolveStContext(hostWin)?.eventSource;
    if (src && typeof src.on === 'function') {
      src.on(eventName, handler);
      disposables.add(() => { try { src.removeListener?.(eventName, handler) ?? src.off?.(eventName, handler); } catch { /* ignore */ } });
      return true;
    }
    return false;
  }

  function tryBindMvu() {
    if (destroyed || mvuBound) return mvuBound;
    const evtName = (hostWin?.Mvu || globalThis.Mvu)?.events?.VARIABLE_UPDATE_ENDED;
    if (!evtName) return false;
    mvuBound = subscribeTavernEvent(evtName, (vars) => { if (!destroyed) scheduleSync(100, vars?.stat_data || null, true); });
    return mvuBound;
  }

  function bindWatchers() {
    if (destroyed) return;
    ensureChatObserver();
    for (const [evName, isChatChanged] of resolveTavernEventEntries(hostWin)) {
      subscribeTavernEvent(evName, () => {
        if (destroyed) return;
        if (isChatChanged) pendingChatChanged = true;
        scheduleSync(100, null, true);
      });
    }
    if (hostWin && typeof hostWin.addEventListener === 'function') {
      disposables.listen(hostWin, 'wuwa:v1-migrated', (ev) => {
        if (destroyed) return;
        if (migrateTimer) clearTimeout(migrateTimer);
        migrateTimer = setTimeout(() => { migrateTimer = null; if (!destroyed) syncNow(ev?.detail?.stat_data || null, true); }, 60);
      });
      disposables.listen(hostWin, 'wuwa:mvu-updated', (ev) => {
        if (destroyed || ev?.detail?.source === 'status-bar') return;
        scheduleSync(30, ev?.detail?.stat_data || null, true);
      });
    }
    if (tryBindMvu()) return;
    const waitGlobal = resolveTavernFn(hostWin, 'waitGlobalInitialized');
    if (waitGlobal) {
      Promise.resolve(waitGlobal('Mvu')).then(() => { if (!destroyed && tryBindMvu()) scheduleSync(50, null, true); }).catch(() => {});
    } else if (hostDoc.getElementById('chat')) {
      let attempts = 0;
      const pollMvu = () => {
        if (destroyed || tryBindMvu() || ++attempts >= 20) {
          mvuWaitTimer = null;
          if (!destroyed && mvuBound) scheduleSync(50, null, true);
          return;
        }
        mvuWaitTimer = setTimeout(pollMvu, 300);
      };
      mvuWaitTimer = setTimeout(pollMvu, 300);
    }
  }

  function scrollIntoView() {
    if (destroyed) return false;
    syncNow(null, false);
    if (hostEl.style.display === 'none' || !hostEl.isConnected) return false;
    try {
      const vh = hostWin.innerHeight || 800;
      const rect = hostEl.getBoundingClientRect();
      hostEl.scrollIntoView({ behavior: 'smooth', block: rect?.height > vh * 0.8 ? 'start' : 'center' });
      return true;
    } catch {
      try { hostEl.scrollIntoView(); return true; } catch { return false; }
    }
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    for (const t of [syncTimer, migrateTimer, mvuWaitTimer]) if (t) clearTimeout(t);
    syncTimer = migrateTimer = mvuWaitTimer = null;
    if (chatObserver) { try { chatObserver.disconnect(); } catch { /* ignore */ } chatObserver = null; }
    observedChatEl = lastFloorId = lastMesEl = lastHidden = null;
    pendingChatChanged = false;
    state.targetMessageId = -1;
    try { disposeSwipeFirewall?.(); } catch { /* ignore */ }
    try { hostEl.remove(); } catch { /* ignore */ }
    setShadowRoot(null);
  }

  disposables.add(destroy);
  return { hostEl, shadowRoot, syncNow, scheduleSync, bindWatchers, scrollIntoView, getMountHost: () => (destroyed ? null : hostEl), destroy };
}
