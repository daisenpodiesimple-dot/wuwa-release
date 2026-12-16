/**
 * @file tab-chars.js
 * @description 角色页（page-chars）双子页「牵绊 / 同伴」、零弹跳双层立绘舞台与委托导航
 */

import { escHtml } from '../../../shared/utils/dom.js';
import { getHostWindow } from '../../../shared/bridge/host.js';
import { isBondChar, THEME_LIST } from '../data/portraits.js';
import { getSbRoot, getShadowRoot, q, qa, byId } from '../core/dom-scope.js';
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
  syncHeaderPartyActive('');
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

function syncHeaderPartyActive(activeName = state.currentActiveChar) {
  const onChars = Boolean(q('.tab-page.active')?.id === 'page-chars' && q('.tide-card')?.classList.contains('expanded'));
  const target = onChars && activeName ? String(activeName) : '';
  qa('#head-party .ww-party-chip, #head-party .party-chip').forEach((el) => el.classList.toggle('is-active', Boolean(target && el.getAttribute('data-char') === target)));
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
  syncHeaderPartyActive();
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

export function switchCharSubTab(subTab) {
  state.charSubTabUserPicked = true;
  state.charSubTab = subTab === 'companion' ? 'companion' : 'bond';
  syncCharSubTheme(state.charSubTab);
  renderCharsTab(getData());
}

export function renderCharsTab(sd) {
  navOverflowRaf = cancelRaf(navOverflowRaf);
  swipeCleanup?.(); dragCleanup?.(); swipeCleanup = dragCleanup = null;
  const roles = (sd || {}).角色 || {};
  const sortByHere = (keys) => keys.sort((a, b) => (String(roles[b]?.是否在场) === 'true' ? 1 : 0) - (String(roles[a]?.是否在场) === 'true' ? 1 : 0));
  const bondKeys = sortByHere(Object.keys(roles).filter((k) => isBondChar(roles[k])));
  const compKeys = sortByHere(Object.keys(roles).filter((k) => !isBondChar(roles[k])));
  if (!state.charSubTabUserPicked) state.charSubTab = bondKeys.length === 0 && compKeys.length > 0 ? 'companion' : 'bond';
  const activeSub = state.charSubTab === 'companion' ? 'companion' : 'bond', cKeys = activeSub === 'bond' ? bondKeys : compKeys;
  syncCharSubTheme(activeSub);

  const subBarHtml = `<div class="char-subtab-bar"><div class="char-subtab-btn${activeSub === 'bond' ? ' active' : ''}" data-action="switch-char-subtab" data-subtab="bond">${icon('heart')} 牵绊 (${bondKeys.length})</div><div class="char-subtab-btn${activeSub === 'companion' ? ' active' : ''}" data-action="switch-char-subtab" data-subtab="companion">${icon('compass')} 同伴 (${compKeys.length})</div></div>`;
  const expandBtnHtml = cKeys.length > 1
    ? `<button type="button" id="char-nav-expand-btn" class="char-nav-expand-btn" data-action="expand-char-nav" data-total="${cKeys.length}"${state.isCharNavExpanded ? '' : ' hidden'} title="${state.isCharNavExpanded ? '收起角色列表' : `展开全部角色（共 ${cKeys.length} 人）`}"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"></polyline></svg></button>`
    : '';
  const pageChars = byId('page-chars');
  if (!pageChars) return;
  const isFocused = Boolean(q('.tide-card')?.classList.contains('portrait-focus'));
  pageChars.innerHTML = `${subBarHtml}<div id="char-nav-shell" class="char-nav-shell${state.isCharNavExpanded ? ' is-expanded' : ''}"><div id="char-nav" class="char-scroll-nav"></div>${expandBtnHtml}</div><button type="button" id="portrait-eye-btn" class="portrait-eye-btn" data-action="toggle-portrait-focus" aria-pressed="${isFocused}" title="${isFocused ? '恢复界面显示' : '专注查看立绘'}">${isFocused ? icon('eyeOff') : icon('eye')}</button><button type="button" class="portrait-switch-btn char-tool-btn" id="portrait-switch-btn" data-action="switch-portrait" title="切换立绘">${icon('swap')}</button><button type="button" id="portrait-retry-btn" data-action="retry-portrait" hidden>重新加载立绘</button><div id="char-detail"></div>`;

  const nav = byId('char-nav'), detail = byId('char-detail'), expandBtn = byId('char-nav-expand-btn');
  if (cKeys.length === 0) {
    charRenderSeq++; pendingPortraitSeq = 0; state.currentActiveChar = null;
    if (detail) detail.innerHTML = `<div class="char-fade-in" style="text-align:center;padding:24px;color:var(--text-sub);font-size:12px">${activeSub === 'bond' ? '暂无牵绊角色' : '暂无同伴角色'}</div>`;
    syncPortraitActive();
    return;
  }
  if (!state.currentActiveChar || !cKeys.includes(state.currentActiveChar)) state.currentActiveChar = cKeys[0];

  const doc = pageChars.ownerDocument;
  for (const key of cKeys) {
    const c = roles[key], isHere = String(c.是否在场) === 'true', fav = c.对主角关系?.好感度 ?? 0;
    const btn = doc.createElement('div');
    btn.className = `char-pill${key === state.currentActiveChar ? ' active' : ''}`;
    btn.setAttribute('data-action', 'select-char');
    btn.setAttribute('data-char-name', key);
    if (!isHere) btn.style.opacity = '0.5';
    btn.innerHTML = `${isHere ? '✦ ' : ''}${escHtml(key)}<span class="heart-icon mvu-minimal-hide">${icon('heart')}${fav}</span>`;
    nav?.appendChild(btn);
  }
  void renderCharDetail(state.currentActiveChar, roles[state.currentActiveChar], sd);
  dragCleanup = bindCharNavDrag(nav, expandBtn);
  swipeCleanup = bindCharSwipe(pageChars, cKeys, (nextKey) => { void renderCharDetail(nextKey, getRoleByName(nextKey)); });
  navOverflowRaf = getRaf()(() => { navOverflowRaf = null; syncCharNavOverflow(nav, expandBtn); });
}

export async function renderCharDetail(name, d, sd) {
  const role = d || getRoleByName(name);
  if (!role) return;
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
  syncHeaderPartyActive(name);

  const detailEl = byId('char-detail');
  if (detailEl) {
    detailEl.innerHTML = `<div class="char-portrait-content"><div class="char-portrait-spacer" aria-hidden="true"></div>${buildCharDetailHtml(name, role)}</div>`;
  }
  if (!state.showCharPortrait) { pendingPortraitSeq = 0; await applyPortraitLayer(name, mySeq, '', isOnChars, wasLayerShowing); return; }
  await loadAndApplyPortrait(name, mySeq, card, wasLayerShowing, sd);
}
