/**
 * @file chat-bg-stage.js
 * @description 飞讯聊天区固定双层 GPU 壁纸舞台（无缝交叉淡入、恒定 100% 覆盖率防闪烁与降级直切）
 */

const CROSSFADE_FALLBACK_MS = 300;
const FADEOUT_FALLBACK_MS = 280;

/** @type {WeakMap<HTMLElement, { stage: HTMLElement, slotA: HTMLElement, slotB: HTMLElement, scrim: HTMLElement, activeSlot: 'a' | 'b', currentUrl: string, cleanup: (() => void) | null }>} */
const stageStateMap = new WeakMap();

const toCssUrl = (url) => (url ? `url(${JSON.stringify(url)})` : '');
const forceReflow = (el) => { void el.offsetWidth; };

function isReducedMotion(stage) {
  const win = stage.ownerDocument?.defaultView || (typeof window !== 'undefined' ? window : null);
  try { return Boolean(win?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches); }
  catch { return false; }
}

function clearLayer(layer) {
  layer.classList.remove('is-visible', 'is-fading-out');
  layer.style.backgroundImage = '';
  layer.style.zIndex = '0';
}

function resetLayerImmediate(layer) {
  layer.style.transition = 'none';
  clearLayer(layer);
  forceReflow(layer);
  layer.style.transition = '';
}

function ensureStage(panel) {
  const chatView = panel?.querySelector?.('#fx-view-chat');
  if (!chatView) return null;
  const existing = stageStateMap.get(chatView);
  if (existing && existing.stage.parentNode === chatView) return existing;
  const doc = chatView.ownerDocument || panel.ownerDocument;
  if (!doc || typeof doc.createElement !== 'function') return null;

  const mk = (cls, slot) => {
    const el = doc.createElement('div');
    el.className = cls;
    if (slot) el.dataset.slot = slot;
    return el;
  };
  const stage = mk('fx-chat-bg-stage');
  stage.setAttribute('aria-hidden', 'true');
  const slotA = mk('fx-chat-bg-layer', 'a');
  const slotB = mk('fx-chat-bg-layer', 'b');
  const scrim = mk('fx-chat-bg-scrim');
  stage.appendChild(slotA);
  stage.appendChild(slotB);
  stage.appendChild(scrim);
  chatView.insertBefore(stage, chatView.firstChild || null);
  chatView.classList.add('fx-has-bg-stage');

  const state = { stage, slotA, slotB, scrim, activeSlot: /** @type {'a' | 'b'} */ ('a'), currentUrl: '', cleanup: null };
  stageStateMap.set(chatView, state);
  return state;
}

function armCleanup(state, watchEl, fallbackMs, onDone) {
  let finished = false;
  const clear = () => {
    clearTimeout(timer);
    watchEl.removeEventListener('transitionend', onEnd);
    if (state.cleanup === cancel) state.cleanup = null;
  };
  const finish = () => { if (!finished) { finished = true; clear(); onDone(); } };
  const cancel = () => { if (!finished) { finished = true; clear(); } };
  const onEnd = (ev) => { if (ev.target === watchEl && ev.propertyName === 'opacity') finish(); };
  const timer = setTimeout(finish, fallbackMs);
  watchEl.addEventListener('transitionend', onEnd);
  state.cleanup = cancel;
}

/** 取消舞台挂起的过渡清理任务，防止卸载后定时器残留 */
export function disposeChatBgStage(panel) {
  const chatView = panel?.querySelector?.('#fx-view-chat');
  (chatView ? stageStateMap.get(chatView) : null)?.cleanup?.();
}

/** 切换聊天背景舞台图片：同图短路 0 写入；双图时新层 z-index:2 淡入叠在旧层之上恒定 100% 覆盖 */
export function swapStageBackground(panel, nextUrl) {
  const state = ensureStage(panel);
  if (!state) return;
  const targetUrl = nextUrl || '';
  if (targetUrl === state.currentUrl) return;

  state.cleanup?.();
  const prevUrl = state.currentUrl;
  const outgoing = state.activeSlot === 'a' ? state.slotA : state.slotB;
  const incoming = state.activeSlot === 'a' ? state.slotB : state.slotA;

  if (isReducedMotion(state.stage)) {
    for (const el of [state.slotA, state.slotB, state.scrim]) el.style.transition = 'none';
    if (targetUrl) {
      outgoing.style.backgroundImage = toCssUrl(targetUrl);
      outgoing.style.zIndex = '1';
      outgoing.classList.remove('is-fading-out');
      outgoing.classList.add('is-visible');
      clearLayer(incoming);
      state.scrim.classList.add('is-active');
    } else {
      clearLayer(state.slotA);
      clearLayer(state.slotB);
      state.scrim.classList.remove('is-active');
    }
    forceReflow(state.stage);
    for (const el of [state.slotA, state.slotB, state.scrim]) el.style.transition = '';
    state.currentUrl = targetUrl;
    return;
  }

  if (!targetUrl) {
    resetLayerImmediate(incoming);
    outgoing.style.zIndex = '1';
    outgoing.classList.add('is-fading-out');
    outgoing.classList.remove('is-visible');
    state.scrim.classList.remove('is-active');
    state.currentUrl = '';
    armCleanup(state, outgoing, FADEOUT_FALLBACK_MS, () => clearLayer(outgoing));
    return;
  }

  if (prevUrl) {
    outgoing.style.transition = 'none';
    outgoing.classList.remove('is-fading-out');
    outgoing.classList.add('is-visible');
  }
  outgoing.style.zIndex = '1';

  incoming.style.transition = 'none';
  incoming.classList.remove('is-visible', 'is-fading-out');
  incoming.style.backgroundImage = toCssUrl(targetUrl);
  incoming.style.zIndex = '2';
  forceReflow(incoming);
  outgoing.style.transition = '';
  incoming.style.transition = '';

  incoming.classList.add('is-visible');
  state.scrim.classList.add('is-active');
  state.activeSlot = state.activeSlot === 'a' ? 'b' : 'a';
  state.currentUrl = targetUrl;

  armCleanup(state, incoming, CROSSFADE_FALLBACK_MS, () => {
    resetLayerImmediate(outgoing);
    incoming.style.zIndex = '1';
  });
}
