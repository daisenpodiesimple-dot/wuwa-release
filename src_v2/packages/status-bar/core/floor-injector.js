/**
 * @file floor-injector.js
 * @description 状态栏宿主楼层探测、生成期双门控旧楼锚定、抗流式 .mes_text 同级挂载与事件驱动同步
 */

import { getHostWindow } from '../../../shared/bridge/host.js';
import { WUWA_EVENTS } from '../../../shared/contracts/events.js';
import { getHostDocument, resolveApiFn, setShadowRoot } from './dom-scope.js';
import { createGenerationGate, isInPlaceGenerationType, resolveStContext } from './generation-gate.js';
import { state } from './state-settings.js';

export const LIVE_HOST_ID = 'wuwa-live-statusbar';
export const PREVIEW_MOUNT_ID = 'wuwa-preview-mount';

// 运行时字符拼接构造占位标记，避免与其他正则规则产生字面量碰撞
const COVER_MARKER = String.fromCharCode(12304, 40483, 28526, 23553, 38754, 12305);
const OPENING_MARKER = String.fromCharCode(91, 35282, 33394, 21019, 24314, 19982, 25925, 20107, 24320, 22330, 93);
const EMPTY_FLOOR = Object.freeze({ mode: 'empty', mesEl: null, mesText: null, targetContainer: null, floorId: -1 });
const TAVERN_EVENT_SPECS = [
  ['CHAT_CHANGED', 'chat_id_changed', 'chat'], ['GENERATION_STARTED', 'generation_started', 'gen_start'],
  ['GENERATION_ENDED', 'generation_ended', 'gen_end'], ['GENERATION_STOPPED', 'generation_stopped', 'gen_stop'],
  ['STREAM_TOKEN_RECEIVED', 'stream_token_received', 'stream_token'], ['MESSAGE_RECEIVED', 'message_received', 'msg_recv'],
  ['MESSAGE_RENDERED', 'message_rendered', 'sync'], ['MESSAGE_SWIPED', 'message_swiped', 'sync'], ['MESSAGE_SWIPE_DELETED', 'message_swipe_deleted', 'sync'],
  ['MESSAGE_UPDATED', 'message_updated', 'sync'], ['MESSAGE_EDITED', 'message_edited', 'sync'],
  ['MESSAGE_DELETED', 'message_deleted', 'sync'], ['CHARACTER_MESSAGE_RENDERED', 'character_message_rendered', 'sync'],
];
const TOUCH_FIREWALL_EVENTS = ['touchstart', 'touchmove', 'touchend', 'touchcancel'];
const SWIPED_FIREWALL_EVENTS = ['swiped', 'swiped-left', 'swiped-right', 'swiped-up', 'swiped-down'];
const KEY_FIREWALL_EVENTS = ['keydown', 'keyup'];
const EDITABLE_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT']);
const SWIPE_GUARD_ATTRS = [['data-swipe-ignore', 'true'], ['data-swipe-threshold', '999999'], ['data-swipe-timeout', '1']];
const isOpenDialogNode = (n) => n?.tagName === 'DIALOG' && (n.open || n.classList?.contains('open') || n.classList?.contains('show'));
const parseFloorInt = (raw) => { const n = raw != null && raw !== '' ? parseInt(raw, 10) : NaN; return Number.isInteger(n) && n >= 0 ? n : -1; };

export function applySwipeGuardAttrs(el, withIgnoreClass = false) {
  if (!el) return;
  for (const [key, val] of SWIPE_GUARD_ATTRS) el.setAttribute?.(key, val);
  if (withIgnoreClass) el.classList?.add?.('swipe-ignore');
}

export function attachSwipeFirewall(el) {
  applySwipeGuardAttrs(el, true);
  if (!el || typeof el.addEventListener !== 'function') return () => {};
  const stopTouch = (e) => { e?.stopPropagation?.(); };
  const stopSwiped = (e) => { e?.stopPropagation?.(); e?.stopImmediatePropagation?.(); };
  const stopKey = (e) => {
    if (!e) return;
    const path = typeof e.composedPath === 'function' ? e.composedPath() : null;
    const origin = path?.[0] || e.target;
    const isEditable = EDITABLE_TAGS.has(String(origin?.tagName || '').toUpperCase()) || Boolean(origin?.isContentEditable);
    let inDialog = Boolean(path?.some(isOpenDialogNode));
    if (!path) for (let n = origin; n; n = n.parentNode) if (isOpenDialogNode(n)) { inDialog = true; break; }
    if (isEditable || inDialog || e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Escape') e.stopPropagation?.();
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

function resolvePreviewFloorId(previewEl) {
  const fromDom = parseFloorInt(previewEl?.dataset?.floorId);
  if (fromDom >= 0) return fromDom;
  try { const id = resolveApiFn('getLastMessageId')?.(); return Number.isInteger(id) && id >= 0 ? id : -1; } catch { return -1; }
}

function buildChatFloorInfo(mesEl) {
  if (!mesEl) return { ...EMPTY_FLOOR };
  const mesText = mesEl.querySelector?.('.mes_text') || null;
  return { mode: 'chat', mesEl, mesText, targetContainer: mesText?.parentNode || mesEl, floorId: parseFloorInt(mesEl.getAttribute?.('mesid')) };
}

function listNonUserMesNodes(chatEl) {
  if (!chatEl) return [];
  let list = chatEl.querySelectorAll('.mes[is_user="false"]:not([is_system="true"])');
  if (!list.length) list = chatEl.querySelectorAll('.mes:not([is_user="true"]):not([is_system="true"])');
  return Array.from(list);
}

const isLastChatMessage = (hostDoc, mesEl) => {
  const all = hostDoc?.getElementById('chat')?.querySelectorAll('.mes:not([is_system="true"])');
  return Boolean(all?.length && all[all.length - 1] === mesEl);
};

export function findLatestNonUserFloor(_hostWin, hostDoc) {
  if (!hostDoc) return { ...EMPTY_FLOOR };
  const previewEl = hostDoc.getElementById(PREVIEW_MOUNT_ID);
  if (previewEl) return { mode: 'preview', mesEl: previewEl, mesText: null, targetContainer: previewEl, floorId: resolvePreviewFloorId(previewEl) };
  const aiMesList = listNonUserMesNodes(hostDoc.getElementById('chat'));
  return aiMesList.length ? buildChatFloorInfo(aiMesList[aiMesList.length - 1]) : { ...EMPTY_FLOOR };
}

export function isOpeningOrCoverFloor(hostWin, floorInfo) {
  if (!floorInfo || floorInfo.mode === 'empty') return true;
  if (floorInfo.mode === 'preview' || floorInfo.floorId !== 0) return false;
  try {
    const getChatMsgs = resolveApiFn('getChatMessages');
    const msgArr = getChatMsgs ? getChatMsgs(0, { role: 'all', hide_state: 'all', include_swipes: false }) || getChatMsgs(0) : null;
    const raw0 = String(msgArr?.[0]?.message ?? msgArr?.[0]?.mes ?? resolveStContext(hostWin)?.chat?.[0]?.mes ?? '');
    if (raw0.includes(COVER_MARKER) || raw0.includes(OPENING_MARKER) || raw0.includes('data-opening-index-panel') || raw0.includes('AI_HIDE_OPENING_INDEX_START')) return true;
    if (floorInfo.mesEl?.querySelector?.('[data-opening-index-panel], #cover-container')) return true;
    const domText = String(floorInfo.mesEl?.textContent || '');
    if (domText.includes(COVER_MARKER) || domText.includes(OPENING_MARKER)) return true;
  } catch { /* ignore */ }
  return false;
}

function findPreviousValidNonUserFloor(hostWin, hostDoc, excludeMesEl) {
  const aiMesList = listNonUserMesNodes(hostDoc?.getElementById('chat'));
  for (let i = aiMesList.length - 1; i >= 0; i -= 1) {
    if (aiMesList[i] === excludeMesEl) continue;
    const info = buildChatFloorInfo(aiMesList[i]);
    if (!isOpeningOrCoverFloor(hostWin, info)) return info;
  }
  return { ...EMPTY_FLOOR };
}

function isHostAttached(hostEl, info) {
  if (!hostEl.isConnected) return false;
  if (info.mode === 'chat' && info.mesText) return hostEl.parentNode === (info.mesText.parentNode || info.mesEl) && info.mesText.nextElementSibling === hostEl;
  const target = info.targetContainer || info.mesEl;
  return Boolean(target && hostEl.parentNode === target && hostEl.nextElementSibling === null);
}

function attachHostToFloor(hostEl, info) {
  // 挂在 .mes_block 内 .mes_text 之后同级位置，避免流式输出覆写 .mes_text.innerHTML 冲掉状态栏
  if (info.mode === 'chat' && info.mesText) {
    const parent = info.mesText.parentNode;
    if (parent && typeof info.mesText.insertAdjacentElement === 'function') info.mesText.insertAdjacentElement('afterend', hostEl);
    else if (parent && typeof parent.insertBefore === 'function') parent.insertBefore(hostEl, info.mesText.nextSibling || null);
    else info.mesEl?.appendChild?.(hostEl);
  } else (info.targetContainer || info.mesEl)?.appendChild?.(hostEl);
}

function createMountHost(hostDoc, cssText, applyStyles, templateHtml) {
  try { hostDoc.querySelectorAll(`#${LIVE_HOST_ID}`).forEach((el) => el.remove()); } catch { /* ignore */ }
  const hostEl = Object.assign(hostDoc.createElement('div'), { id: LIVE_HOST_ID, className: 'wuwa-live-statusbar-host' });
  hostEl.style.cssText = 'display:block;width:100%;margin-top:10px;';
  const disposeSwipeFirewall = attachSwipeFirewall(hostEl);
  const shadowRoot = typeof hostEl.attachShadow === 'function' ? hostEl.attachShadow({ mode: 'open' }) : hostEl;
  if (typeof applyStyles === 'function') applyStyles(shadowRoot);
  else { const s = hostDoc.createElement('style'); s.textContent = cssText || ''; shadowRoot.appendChild(s); }
  const tplWrap = hostDoc.createElement('div');
  tplWrap.innerHTML = templateHtml || '';
  while (tplWrap.firstChild) shadowRoot.appendChild(tplWrap.firstChild);
  setShadowRoot(shadowRoot);
  return { hostEl, shadowRoot, disposeSwipeFirewall };
}

function resolveTavernEventEntries(hostWin) {
  const te = hostWin?.tavern_events || globalThis.tavern_events || {};
  const ctx = resolveStContext(hostWin), et = ctx?.eventTypes || ctx?.event_types || {}, map = new Map();
  for (const [key, fallback, kind] of TAVERN_EVENT_SPECS) {
    const resolved = te[key] || et[key] || fallback;
    if (resolved && !map.has(resolved)) map.set(resolved, kind);
  }
  return [...map.entries()];
}

export function createFloorInjector({ cssText = '', applyStyles = null, templateHtml, disposables, onSync, onFloorChange, gateOptions = null }) {
  const hostWin = getHostWindow(), hostDoc = getHostDocument();
  if (!hostDoc) { const noop = () => {}; return { hostEl: null, shadowRoot: null, syncNow: noop, scheduleSync: noop, bindWatchers: noop, scrollIntoView: () => false, getMountHost: () => null, destroy: noop }; }

  const { hostEl, shadowRoot, disposeSwipeFirewall } = createMountHost(hostDoc, cssText, applyStyles, templateHtml);
  let destroyed = false, lastFloorId = null, lastMesEl = null, lastHidden = null, pendingChatChanged = false;
  let syncTimer = null, migrateTimer = null, mvuWaitTimer = null;
  let pendingForceRender = false, pendingForcedData = null, chatObserver = null, observedChatEl = null, mvuBound = false;

  const isPreviewDom = () => Boolean(hostDoc.getElementById(PREVIEW_MOUNT_ID));
  let generationGate = null;
  const syncDeferredFlag = (previewMode = isPreviewDom()) => { state.isFloorDeferred = !destroyed && !previewMode && Boolean(generationGate?.isDeferred()); };
  generationGate = createGenerationGate({
    hostWin,
    ...(gateOptions || {}),
    onStateChange: () => { if (!destroyed) syncDeferredFlag(); },
    onRelease: (settledData) => {
      if (destroyed) return;
      syncDeferredFlag();
      const fd = settledData || pendingForcedData || null;
      if (syncTimer) { clearTimeout(syncTimer); syncTimer = null; }
      pendingForcedData = null; pendingForceRender = false;
      syncNow(fd, true);
    },
    onIdleMvuUpdate: (statData) => { if (!destroyed) scheduleSync(100, statData || null, true); },
  });
  syncDeferredFlag();

  function ensureChatObserver() {
    if (destroyed) return;
    const chatEl = hostDoc.getElementById('chat');
    if (chatEl === observedChatEl) return;
    if (chatObserver) { try { chatObserver.disconnect(); } catch { /* ignore */ } chatObserver = null; }
    observedChatEl = chatEl;
    const MO = hostWin.MutationObserver || globalThis.MutationObserver;
    if (chatEl && MO) { chatObserver = new MO(() => { if (!destroyed) scheduleSync(100, null, true); }); chatObserver.observe(chatEl, { childList: true }); }
  }

  function resolveDeferredAnchor(latestInfo) {
    if (lastHidden === true) {
      const safeId = typeof lastFloorId === 'number' && lastFloorId >= 0 && lastFloorId !== latestInfo.floorId ? lastFloorId : -1;
      return { info: { ...EMPTY_FLOOR, floorId: safeId }, hide: true };
    }
    const genType = generationGate.getGenerationType(), inPlaceType = isInPlaceGenerationType(genType);
    const latestIsLast = Boolean(latestInfo.mesEl) && isLastChatMessage(hostDoc, latestInfo.mesEl);
    if (lastMesEl?.isConnected) {
      const sameAsStreaming = lastMesEl === latestInfo.mesEl && inPlaceType && latestIsLast;
      if (!sameAsStreaming) {
        const kept = buildChatFloorInfo(lastMesEl);
        if (!isOpeningOrCoverFloor(hostWin, kept)) return { info: kept, hide: false };
      }
    } else if (latestInfo.mesEl && (!latestIsLast || (genType === 'regenerate' && Boolean(lastMesEl) && typeof lastFloorId === 'number' && lastFloorId >= 0 && latestInfo.floorId >= 0 && latestInfo.floorId < lastFloorId))) {
      if (!isOpeningOrCoverFloor(hostWin, latestInfo)) return { info: latestInfo, hide: false };
    }
    const fallback = findPreviousValidNonUserFloor(hostWin, hostDoc, latestInfo.mesEl);
    return fallback.mesEl ? { info: fallback, hide: false } : { info: { ...EMPTY_FLOOR }, hide: true };
  }

  function syncNow(forcedData = null, forceRender = true) {
    if (destroyed) return;
    ensureChatObserver();
    const latestInfo = findLatestNonUserFloor(hostWin, hostDoc);
    const isDeferred = latestInfo.mode !== 'preview' && generationGate.isDeferred();
    state.isFloorDeferred = isDeferred;
    const { info, hide: shouldHide } = isDeferred
      ? resolveDeferredAnchor(latestInfo)
      : { info: latestInfo, hide: isOpeningOrCoverFloor(hostWin, latestInfo) };
    const prevFloorId = state.targetMessageId, chatChanged = pendingChatChanged;
    pendingChatChanged = false;
    state.targetMessageId = info.floorId;

    if (shouldHide || (!info.mesEl && !info.targetContainer)) {
      if (hostEl.style.display !== 'none') hostEl.style.display = 'none';
      const wasVisible = lastHidden === false, changed = lastHidden !== true || prevFloorId !== info.floorId;
      lastFloorId = info.floorId; lastMesEl = info.mesEl; lastHidden = true;
      if (chatChanged || wasVisible || changed) onFloorChange?.({ floorId: info.floorId, visible: false, chatChanged });
      return;
    }

    const wasDetached = !isHostAttached(hostEl, info);
    if (wasDetached) attachHostToFloor(hostEl, info);
    if (hostEl.style.display !== 'block') hostEl.style.display = 'block';
    const floorChanged = lastFloorId !== info.floorId || lastMesEl !== info.mesEl || lastHidden !== false || wasDetached;
    lastFloorId = info.floorId; lastMesEl = info.mesEl; lastHidden = false;
    if (chatChanged || floorChanged) onFloorChange?.({ floorId: info.floorId, visible: true, chatChanged });
    const shouldRender = isDeferred ? Boolean(forcedData || floorChanged || chatChanged) : Boolean(forceRender || floorChanged || chatChanged);
    if (shouldRender) onSync?.(forcedData, { visible: true, floorChanged: floorChanged || chatChanged });
  }

  function scheduleSync(delayMs = 100, forcedData = null, forceRender = true) {
    if (destroyed) return;
    if (forceRender) pendingForceRender = true;
    if (forcedData) pendingForcedData = forcedData;
    if (syncTimer) clearTimeout(syncTimer);
    syncTimer = setTimeout(() => { syncTimer = null; const fd = pendingForcedData, fr = pendingForceRender; pendingForcedData = null; pendingForceRender = false; syncNow(fd, fr); }, delayMs);
  }

  function subscribeTavernEvent(eventName, handler) {
    if (!eventName || typeof handler !== 'function') return false;
    const eventOnFn = resolveApiFn('eventOn'), eventRemoveFn = resolveApiFn('eventRemoveListener');
    if (eventOnFn) {
      try {
        const sub = eventOnFn(eventName, handler);
        disposables.add(() => { try { sub?.stop ? sub.stop() : eventRemoveFn?.(eventName, handler); } catch { /* ignore */ } });
        return true;
      } catch { /* fallback to eventSource */ }
    }
    const src = resolveStContext(hostWin)?.eventSource;
    if (!src || typeof src.on !== 'function') return false;
    src.on(eventName, handler);
    disposables.add(() => { try { src.removeListener?.(eventName, handler) ?? src.off?.(eventName, handler); } catch { /* ignore */ } });
    return true;
  }

  function tryBindMvu() {
    if (destroyed || mvuBound) return mvuBound;
    const events = (hostWin?.Mvu || globalThis.Mvu)?.events;
    if (!events?.VARIABLE_UPDATE_ENDED) return false;
    if (events.VARIABLE_UPDATE_STARTED) subscribeTavernEvent(events.VARIABLE_UPDATE_STARTED, () => { if (!destroyed) generationGate.onVariableUpdateStarted(); });
    mvuBound = subscribeTavernEvent(events.VARIABLE_UPDATE_ENDED, (vars) => { if (!destroyed) generationGate.onVariableUpdateEnded(vars); });
    return mvuBound;
  }

  function bindWatchers() {
    if (destroyed) return;
    ensureChatObserver();
    for (const [evName, kind] of resolveTavernEventEntries(hostWin)) {
      subscribeTavernEvent(evName, (...args) => {
        if (destroyed) return;
        if (kind === 'stream_token') { generationGate.onStreamToken(); return; }
        if (kind === 'gen_start') { if (generationGate.onGenerationStarted(args[0], args[1], args[2]) && isInPlaceGenerationType(args[0])) syncNow(null, false); return; }
        if (kind === 'gen_end') { generationGate.onGenerationEnded(); return; }
        if (kind === 'gen_stop') { generationGate.onGenerationStopped(); return; }
        if (kind === 'msg_recv') generationGate.onMessageReceived();
        if (kind === 'chat') { generationGate.onChatChanged(); pendingChatChanged = true; }
        scheduleSync(100, null, true);
      });
    }
    if (hostWin && typeof hostWin.addEventListener === 'function') {
      disposables.listen(hostWin, WUWA_EVENTS.V1_MIGRATED, (ev) => {
        if (destroyed) return;
        if (migrateTimer) clearTimeout(migrateTimer);
        migrateTimer = setTimeout(() => { migrateTimer = null; if (!destroyed) syncNow(ev?.detail?.stat_data || null, true); }, 60);
      });
      disposables.listen(hostWin, WUWA_EVENTS.MVU_UPDATED, (ev) => { if (!destroyed && ev?.detail?.source !== 'status-bar') scheduleSync(30, ev?.detail?.stat_data || null, true); });
    }
    if (tryBindMvu()) return;
    const waitGlobal = resolveApiFn('waitGlobalInitialized');
    if (waitGlobal) Promise.resolve(waitGlobal('Mvu')).then(() => { if (!destroyed && tryBindMvu()) scheduleSync(50, null, true); }).catch(() => {});
    else if (hostDoc.getElementById('chat')) {
      let attempts = 0;
      const pollMvu = () => {
        if (destroyed || tryBindMvu() || ++attempts >= 20) { mvuWaitTimer = null; if (!destroyed && mvuBound) scheduleSync(50, null, true); return; }
        mvuWaitTimer = setTimeout(pollMvu, 300);
      };
      mvuWaitTimer = setTimeout(pollMvu, 300);
    }
  }

  function scrollIntoView() {
    if (destroyed) return false;
    syncNow(null, false);
    if (hostEl.style.display === 'none' || !hostEl.isConnected) return false;
    try { hostEl.scrollIntoView({ behavior: 'smooth', block: hostEl.getBoundingClientRect()?.height > (hostWin.innerHeight || 800) * 0.8 ? 'start' : 'center' }); return true; }
    catch { try { hostEl.scrollIntoView(); return true; } catch { return false; } }
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true; generationGate.destroy();
    for (const t of [syncTimer, migrateTimer, mvuWaitTimer]) if (t) clearTimeout(t);
    syncTimer = migrateTimer = mvuWaitTimer = null;
    if (chatObserver) { try { chatObserver.disconnect(); } catch { /* ignore */ } chatObserver = null; }
    observedChatEl = lastFloorId = lastMesEl = lastHidden = pendingForcedData = null;
    pendingForceRender = pendingChatChanged = false; state.isFloorDeferred = false; state.targetMessageId = -1;
    try { disposeSwipeFirewall?.(); } catch { /* ignore */ }
    try { hostEl.remove(); } catch { /* ignore */ }
    setShadowRoot(null);
  }

  disposables.add(destroy);
  return { hostEl, shadowRoot, generationGate, syncNow, scheduleSync, bindWatchers, scrollIntoView, getMountHost: () => (destroyed ? null : hostEl), destroy };
}
