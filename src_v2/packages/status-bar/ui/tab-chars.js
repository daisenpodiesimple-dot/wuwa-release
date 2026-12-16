/**
 * @file tab-chars.js
 * @description 角色页（page-chars）在场名单与「牵绊 / 同伴」分组、零弹跳双层立绘舞台与委托导航
 */

import { escHtml } from '../../../shared/utils/dom.js';
import { getHostWindow } from '../../../shared/bridge/host.js';
import { isBondChar, THEME_LIST } from '../data/portraits.js';
import { getSbRoot, getShadowRoot, q, byId } from '../core/dom-scope.js';
import { state } from '../core/state-settings.js';
import { getData } from '../core/mvu-editors.js';
import {
  hasPortraitSync, getPortraitCountSync, matchPortrait, getPortraitCount, precacheAllPortraits,
  switchPortraitIndex, portraitToBlobUrl, predecodePortrait, revokeCurrentPortraitBlob, setCurrentPortraitBlobUrl,
  updatePortraitEdges, calcPortraitEdges, copyLayerFadeVars, setPortraitStageInline, resetPortraitLayerEl,
} from '../core/portrait-pool-edges.js';
import { icon } from './icons.js';
import { buildCharDetailHtml } from './tab-chars-detail.js';
import { bindCharNavDrag, bindCharSwipe, syncCharNavOverflow } from './tab-chars-gestures.js';

export { isBondChar, syncCharNavOverflow };

let charRenderSeq = 0, pendingPortraitSeq = 0, portraitSwapTimer = null, portraitFadeOutTimer = null;
let portraitEnterRaf = null, navOverflowRaf = null, focusEdgeRaf = null;
let swipeCleanup = null, dragCleanup = null, activeLayerChar = '', activeLayerSource = '', failedPortraitName = '';

const getRaf = () => getHostWindow()?.requestAnimationFrame || (typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (fn) => setTimeout(fn, 0));
const getCaf = () => getHostWindow()?.cancelAnimationFrame || (typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame : clearTimeout);
const cancelTimer = (t) => { if (t) clearTimeout(t); return null; };
const cancelRaf = (id) => { if (id) getCaf()?.(id); return null; };
const getRoleByName = (name, sd = getData()) => sd?.角色?.[name] ?? sd?.女性角色?.[name];
const getStageEls = () => ({ card: q('.tide-card'), layer: q('.char-portrait-layer'), prevLayer: q('.char-portrait-layer-prev') });
const hasBgVal = (bg) => Boolean(bg && bg !== 'none');

function clearStageMedia(layer, prevLayer) {
  resetPortraitLayerEl(layer, true);
  resetPortraitLayerEl(prevLayer, false);
  activeLayerChar = activeLayerSource = '';
  updatePortraitEdges('');
  revokeCurrentPortraitBlob();
}

function clearStageTimers(includeUi = false) {
  portraitEnterRaf = cancelRaf(portraitEnterRaf);
  portraitSwapTimer = cancelTimer(portraitSwapTimer);
  portraitFadeOutTimer = cancelTimer(portraitFadeOutTimer);
  if (includeUi) {
    navOverflowRaf = cancelRaf(navOverflowRaf);
    focusEdgeRaf = cancelRaf(focusEdgeRaf);
  }
}

/** 取消角色页全部挂起 rAF 与定时句柄（供 teardown() 调用） */
export function resetCharsTabState() {
  clearStageTimers(true);
}

function applyInstantStyle(el, fn) {
  setPortraitStageInline(el, false);
  el.style.transition = 'none';
  fn();
  void el.offsetWidth;
  el.style.transition = '';
}

function beginFadeOut(card, layer, prevLayer) {
  clearStageTimers(false);
  const hasLayer = hasBgVal(layer?.style?.backgroundImage), hasPrev = hasBgVal(prevLayer?.style?.backgroundImage);
  if (!hasLayer && !hasPrev) { clearStageMedia(layer, prevLayer); return; }
  if (hasLayer) setPortraitStageInline(layer, true, card);
  if (hasPrev) setPortraitStageInline(prevLayer, true, card);
  layer?.classList.remove('is-visible', 'is-entering', 'is-swapping');
  prevLayer?.classList.remove('is-visible');
  portraitFadeOutTimer = setTimeout(() => { portraitFadeOutTimer = null; clearStageMedia(layer, prevLayer); }, 320);
}

/** 卸载清理角色页事件监听、定时器、动画帧与立绘 Blob URL */
export function disposeCharsTab() {
  charRenderSeq++;
  pendingPortraitSeq = 0;
  failedPortraitName = '';
  resetCharsTabState();
  swipeCleanup?.();
  dragCleanup?.();
  swipeCleanup = dragCleanup = null;
  const { layer, prevLayer } = getStageEls();
  clearStageMedia(layer, prevLayer);
}

export const hasPrivateModule = (c) => isBondChar(c);

function syncCharSubTheme(activeSub) {
  if (q('.tab-page.active')?.id !== 'page-chars') return;
  const theme = activeSub === 'companion' ? 'theme-slate' : 'theme-pink';
  for (const t of [getSbRoot(), getShadowRoot()?.host]) {
    if (!t || t.classList.contains(theme)) continue;
    t.classList.remove(...THEME_LIST);
    t.classList.add(theme);
  }
}

const isCharsPageActive = () => Boolean(q('.tab-page.active')?.id === 'page-chars' && state.showCharPortrait);

function syncStageClasses(card, hasPortrait) {
  if (!card) return false;
  const isOnChars = isCharsPageActive(), active = isOnChars && Boolean(hasPortrait);
  card.classList.toggle('portrait-stage-on', isOnChars);
  card.classList.toggle('char-has-portrait', active);
  card.classList.toggle('portrait-active', active);
  if (!active && card.classList.contains('portrait-focus')) {
    card.classList.remove('portrait-focus');
    syncPortraitEyeBtn(card);
  }
  return isOnChars;
}

function syncPortraitEyeBtn(card = q('.tide-card')) {
  const btn = byId('portrait-eye-btn');
  if (!btn) return;
  const focused = Boolean(card?.classList.contains('portrait-focus'));
  btn.setAttribute('aria-pressed', String(focused));
  btn.setAttribute('title', focused ? '恢复界面显示' : '专注查看立绘');
  btn.innerHTML = focused ? icon('eyeOff') : icon('eye');
}

async function applyPortraitLayer(name, mySeq, portraitUrl, isOnChars, wasLayerShowing) {
  const { card, layer, prevLayer } = getStageEls();
  if (!layer || !card) return;
  if (!isOnChars || !state.showCharPortrait || !portraitUrl) { beginFadeOut(card, layer, prevLayer); syncStageClasses(card, false); return; }
  syncStageClasses(card, true);
  const layerBg = layer.style.backgroundImage || '';
  if (hasBgVal(layerBg) && activeLayerChar === name && activeLayerSource === portraitUrl && !layer.classList.contains('is-entering')) {
    portraitFadeOutTimer = cancelTimer(portraitFadeOutTimer);
    setPortraitStageInline(layer, false);
    layer.classList.remove('is-swapping');
    layer.classList.add('is-visible');
    calcPortraitEdges();
    return;
  }
  const blobUrl = await portraitToBlobUrl(portraitUrl);
  if (mySeq !== charRenderSeq || state.currentActiveChar !== name || !isCharsPageActive()) return;
  const resolvedUrl = blobUrl || portraitUrl;
  await predecodePortrait(resolvedUrl);
  if (mySeq !== charRenderSeq || state.currentActiveChar !== name || !isCharsPageActive()) return;
  clearStageTimers(false);
  const shouldCrossfade = Boolean(wasLayerShowing && prevLayer && hasBgVal(layerBg));
  if (shouldCrossfade) {
    applyInstantStyle(prevLayer, () => { prevLayer.style.backgroundImage = layerBg; copyLayerFadeVars(layer, prevLayer); prevLayer.classList.add('is-visible'); });
    setCurrentPortraitBlobUrl(blobUrl, { retainPrevMs: 320 });
  } else {
    resetPortraitLayerEl(prevLayer, false);
    revokeCurrentPortraitBlob();
    setCurrentPortraitBlobUrl(blobUrl);
  }
  applyInstantStyle(layer, () => { layer.classList.remove('is-visible', 'is-swapping'); layer.classList.add('is-entering'); });
  activeLayerChar = name;
  activeLayerSource = portraitUrl;
  layer.style.backgroundImage = `url('${resolvedUrl}')`;
  updatePortraitEdges(resolvedUrl);
  calcPortraitEdges();
  portraitEnterRaf = getRaf()(() => {
    portraitEnterRaf = null;
    if (mySeq !== charRenderSeq || state.currentActiveChar !== name || !isCharsPageActive()) return;
    layer.classList.remove('is-entering');
    layer.classList.add('is-visible');
    if (shouldCrossfade && prevLayer) {
      prevLayer.classList.remove('is-visible');
      portraitSwapTimer = setTimeout(() => { portraitSwapTimer = null; if (!prevLayer.classList.contains('is-visible')) resetPortraitLayerEl(prevLayer, false); }, 320);
    }
  });
}

async function loadAndApplyPortrait(name, mySeq, card, wasLayerShowing, sd) {
  pendingPortraitSeq = mySeq;
  const portraitUrl = await matchPortrait(name, sd);
  if (pendingPortraitSeq === mySeq) pendingPortraitSeq = 0;
  if (mySeq !== charRenderSeq || state.currentActiveChar !== name) return;
  const actualHas = Boolean(portraitUrl), latestOnChars = syncStageClasses(card, actualHas);
  const retryBtn = byId('portrait-retry-btn');
  const failed = !actualHas && hasPortraitSync(name);
  failedPortraitName = failed ? name : '';
  if (retryBtn) retryBtn.hidden = !failed || !state.showCharPortrait;
  const switchBtn = byId('portrait-switch-btn');
  if (actualHas) {
    const pCount = await getPortraitCount(name);
    if (mySeq !== charRenderSeq || state.currentActiveChar !== name) return;
    switchBtn?.classList.toggle('is-visible', pCount > 1);
    precacheAllPortraits(name);
  } else switchBtn?.classList.remove('is-visible');
  await applyPortraitLayer(name, mySeq, portraitUrl, latestOnChars, wasLayerShowing);
}

export function retryPortrait() {
  const name = state.currentActiveChar;
  const { card } = getStageEls();
  if (!name || !card || !isCharsPageActive() || pendingPortraitSeq) return;
  const retryBtn = byId('portrait-retry-btn');
  if (retryBtn) retryBtn.hidden = true;
  failedPortraitName = '';
  void loadAndApplyPortrait(name, ++charRenderSeq, card, false);
}

export function syncPortraitActive() {
  const { card, layer, prevLayer } = getStageEls();
  if (!card || !layer) return;
  syncPortraitEyeBtn(card);
  if (!isCharsPageActive()) {
    if (pendingPortraitSeq) { charRenderSeq++; pendingPortraitSeq = 0; }
    beginFadeOut(card, layer, prevLayer);
    syncStageClasses(card, false);
    return;
  }
  const activeName = state.currentActiveChar;
  if (!activeName) { beginFadeOut(card, layer, prevLayer); syncStageClasses(card, false); return; }
  if (!card.classList.contains('expanded')) return;
  const hasExpected = Boolean(hasPortraitSync(activeName));
  syncStageClasses(card, hasExpected);
  byId('portrait-switch-btn')?.classList.toggle('is-visible', hasExpected && getPortraitCountSync(activeName) > 1);
  if (failedPortraitName === activeName || (pendingPortraitSeq && pendingPortraitSeq === charRenderSeq)) return;
  if (hasBgVal(layer.style.backgroundImage) && activeLayerChar === activeName && hasExpected) {
    portraitFadeOutTimer = cancelTimer(portraitFadeOutTimer);
    setPortraitStageInline(layer, false);
    layer.classList.remove('is-entering', 'is-swapping');
    layer.classList.add('is-visible');
    calcPortraitEdges();
    return;
  }
  const detailEl = byId('char-detail');
  if (!detailEl || !detailEl.children?.length) void renderCharDetail(activeName, getRoleByName(activeName));
  else void loadAndApplyPortrait(activeName, ++charRenderSeq, card, false);
}

export function togglePortraitFocus(e) {
  e?.stopPropagation?.();
  const card = q('.tide-card');
  if (!card) return;
  if (!state.showCharPortrait) { card.classList.remove('portrait-focus'); syncPortraitEyeBtn(card); return; }
  card.classList.toggle('portrait-focus');
  syncPortraitEyeBtn(card);
  focusEdgeRaf = cancelRaf(focusEdgeRaf);
  focusEdgeRaf = getRaf()(() => { focusEdgeRaf = null; calcPortraitEdges(); });
}

export async function onSwitchPortrait(e) {
  e?.stopPropagation?.();
  if (!state.currentActiveChar) return;
  if (await switchPortraitIndex(state.currentActiveChar) && state.currentActiveChar && state.tabRendered['page-chars']) {
    await renderCharDetail(state.currentActiveChar, getRoleByName(state.currentActiveChar));
  }
}

export function toggleCharNav() {
  state.isCharNavExpanded = !state.isCharNavExpanded;
  state.charSubTabUserPicked = Boolean(state.currentActiveChar);
  renderCharsTab(getData());
  byId('char-nav-expand-btn')?.focus?.({ preventScroll: true });
}

export function switchCharSubTab(subTab) {
  state.charSubTabUserPicked = true;
  state.charSubTab = subTab === 'companion' ? 'companion' : 'bond';
  renderCharsTab(getData());
  q('.char-subtab-btn.active')?.focus?.({ preventScroll: true });
}

export function renderCharsTab(sd) {
  navOverflowRaf = cancelRaf(navOverflowRaf);
  swipeCleanup?.(); dragCleanup?.(); swipeCleanup = dragCleanup = null;
  const roles = (sd || {}).角色 || {};
  const expanded = state.isCharNavExpanded, names = Object.keys(roles);
  const present = (key) => String(roles[key]?.是否在场) === 'true';
  const sorted = expanded ? names.sort((a, b) => Number(present(b)) - Number(present(a))) : names.filter(present);
  const bondKeys = [], compKeys = [];
  if (expanded) {
    for (const key of sorted) (isBondChar(roles[key]) ? bondKeys : compKeys).push(key);
    if (!state.charSubTabUserPicked) state.charSubTab = !bondKeys.length && compKeys.length ? 'companion' : 'bond';
    syncCharSubTheme(state.charSubTab);
  }
  const activeSub = state.charSubTab;
  const cKeys = expanded ? (activeSub === 'bond' ? bondKeys : compKeys) : sorted;

  const subBarHtml = !expanded ? '' : `<div class="char-subtab-bar"><button type="button" class="char-subtab-btn${activeSub === 'bond' ? ' active' : ''}" data-action="switch-char-subtab" data-subtab="bond" aria-pressed="${activeSub === 'bond'}">${icon('heart')} 牵绊 (${bondKeys.length})</button><button type="button" class="char-subtab-btn${activeSub === 'companion' ? ' active' : ''}" data-action="switch-char-subtab" data-subtab="companion" aria-pressed="${activeSub === 'companion'}">${icon('compass')} 同伴 (${compKeys.length})</button></div>`;
  const toggleLabel = expanded ? '收起角色列表' : `展开全部角色（共 ${names.length} 人）`;
  const expandBtnHtml = names.length > 0 || expanded
    ? `<button type="button" id="char-nav-expand-btn" class="char-nav-expand-btn" data-action="expand-char-nav" aria-expanded="${expanded}" aria-controls="char-nav" aria-label="${toggleLabel}" title="${toggleLabel}"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"></polyline></svg></button>`
    : '';
  const pageChars = byId('page-chars');
  if (!pageChars) return;
  const isFocused = Boolean(q('.tide-card')?.classList.contains('portrait-focus'));
  pageChars.innerHTML = `${subBarHtml}<div id="char-nav-shell" class="char-nav-shell${expanded ? ' is-expanded' : ''}"><div id="char-nav" class="char-scroll-nav"></div>${expandBtnHtml}</div><button type="button" id="portrait-eye-btn" class="portrait-eye-btn" data-action="toggle-portrait-focus" aria-pressed="${isFocused}" title="${isFocused ? '恢复界面显示' : '专注查看立绘'}">${isFocused ? icon('eyeOff') : icon('eye')}</button><button type="button" class="portrait-switch-btn char-tool-btn" id="portrait-switch-btn" data-action="switch-portrait" title="切换立绘">${icon('swap')}</button><button type="button" id="portrait-retry-btn" data-action="retry-portrait" hidden>重新加载立绘</button><div id="char-detail"></div>`;

  const nav = byId('char-nav');
  if (cKeys.length === 0) {
    charRenderSeq++; pendingPortraitSeq = 0; state.currentActiveChar = null;
    if (nav) nav.textContent = !expanded ? (names.length ? '暂无在场角色' : '暂无角色') : activeSub === 'bond' ? '暂无牵绊角色' : '暂无同伴角色';
    syncPortraitActive();
    return;
  }
  if (!state.currentActiveChar || !cKeys.includes(state.currentActiveChar)) state.currentActiveChar = cKeys[0];

  const doc = pageChars.ownerDocument;
  for (const key of cKeys) {
    const c = roles[key], isHere = present(key), fav = c.对主角关系?.好感度 ?? 0;
    const btn = doc.createElement('button');
    btn.type = 'button';
    btn.className = `char-pill${key === state.currentActiveChar ? ' active' : ''}`;
    btn.setAttribute('data-action', 'select-char');
    btn.setAttribute('data-char-name', key);
    btn.setAttribute('aria-pressed', String(key === state.currentActiveChar));
    if (!isHere) btn.style.opacity = '0.5';
    if (expanded) btn.innerHTML = `${isHere ? '✦ ' : ''}${escHtml(key)}<span class="heart-icon mvu-minimal-hide">${icon('heart')}${escHtml(String(fav))}</span>`;
    else btn.textContent = key;
    nav?.appendChild(btn);
  }
  void renderCharDetail(state.currentActiveChar, roles[state.currentActiveChar], sd);
  if (!expanded) dragCleanup = bindCharNavDrag(nav);
  swipeCleanup = bindCharSwipe(pageChars, cKeys, (nextKey) => { void renderCharDetail(nextKey, getRoleByName(nextKey)); });
  navOverflowRaf = getRaf()(() => { navOverflowRaf = null; syncCharNavOverflow(nav); });
}

export async function renderCharDetail(name, d, sd) {
  const role = d || getRoleByName(name);
  if (!role) return;
  if (!state.isCharNavExpanded) {
    state.charSubTab = isBondChar(role) ? 'bond' : 'companion';
    syncCharSubTheme(state.charSubTab);
  }
  const mySeq = ++charRenderSeq, { card, layer, prevLayer } = getStageEls();
  const wasLayerShowing = Boolean(
    hasBgVal(layer?.style?.backgroundImage) && !portraitFadeOutTimer && card?.classList.contains('expanded') &&
    card?.classList.contains('portrait-stage-on') && card?.classList.contains('char-has-portrait') &&
    !layer?.classList.contains('is-entering') && !layer?.classList.contains('is-swapping')
  );
  if (!wasLayerShowing && activeLayerChar && activeLayerChar !== name) layer?.classList?.add('is-swapping');
  const retryBtn = byId('portrait-retry-btn');
  if (retryBtn) retryBtn.hidden = true;
  const expectedHas = Boolean(state.showCharPortrait && hasPortraitSync(name));
  if (!expectedHas) beginFadeOut(card, layer, prevLayer);
  const isOnChars = syncStageClasses(card, expectedHas);
  byId('portrait-switch-btn')?.classList.toggle('is-visible', expectedHas && getPortraitCountSync(name) > 1);
  syncPortraitEyeBtn(card);

  const detailEl = byId('char-detail');
  if (detailEl) {
    detailEl.innerHTML = `<div class="char-portrait-content"><div class="char-portrait-spacer" aria-hidden="true"></div>${buildCharDetailHtml(name, role)}</div>`;
  }
  if (!state.showCharPortrait) { pendingPortraitSeq = 0; await applyPortraitLayer(name, mySeq, '', isOnChars, wasLayerShowing); return; }
  await loadAndApplyPortrait(name, mySeq, card, wasLayerShowing, sd);
}
