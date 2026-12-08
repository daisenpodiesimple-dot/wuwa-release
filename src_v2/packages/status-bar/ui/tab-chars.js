/**
 * @file tab-chars.js
 * @description 角色页（page-chars）双子页「牵绊 / 同伴」、零弹跳双层立绘舞台与详情渲染
 */

import { escHtml, asElement } from '../../../shared/utils/dom.js';
import { getHostWindow } from '../../../shared/bridge/host.js';
import { getAttitudeTag } from '../data/portraits.js';
import { getSbRoot, getShadowRoot, q, qa, byId } from '../core/dom-scope.js';
import { state } from '../core/state-settings.js';
import { getData } from '../core/mvu-editors.js';
import {
  hasPortraitSync, getPortraitCountSync, matchPortrait, getPortraitCount, precacheAllPortraits,
  switchPortraitIndex, portraitToBlobUrl, predecodePortrait, revokeCurrentPortraitBlob, setCurrentPortraitBlobUrl,
  updatePortraitEdges, calcPortraitEdges, copyLayerFadeVars, setPortraitStageInline, resetPortraitLayerEl,
} from '../core/portrait-pool-edges.js';
import { icon } from './icons.js';

const CHAR_THEMES = ['theme-blue', 'theme-purple', 'theme-pink', 'theme-slate', 'theme-green', 'theme-yellow'];
const PORTRAIT_BLUR_RE = /class="((?:char-card-box|char-loc-bar|env-chip|char-rel-badge|char-att-badge|char-pill-action|char-tool-btn)(?:\s[^"]*)?)"/g;
let charRenderSeq = 0, pendingPortraitSeq = 0, portraitSwapTimer = null, portraitFadeOutTimer = null;
let portraitEnterRaf = null, navOverflowRaf = null, swipeCleanup = null, dragCleanup = null, activeLayerChar = '', activeLayerSource = '';

const getRaf = () => getHostWindow()?.requestAnimationFrame || requestAnimationFrame;
const getCaf = () => getHostWindow()?.cancelAnimationFrame || (typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame : null);
const cancelTimer = (t) => { if (t) clearTimeout(t); return null; };
const cancelRaf = (id) => { if (id) getCaf()?.(id); return null; };
const getRoleByName = (name, sd = getData()) => sd?.角色?.[name] ?? sd?.女性角色?.[name];
const getStageEls = () => ({ card: q('.tide-card'), layer: q('.char-portrait-layer'), prevLayer: q('.char-portrait-layer-prev') });
const hasBgVal = (bg) => Boolean(bg && bg !== 'none');

function clearStageMedia(layer, prevLayer) {
  resetPortraitLayerEl(layer, true); resetPortraitLayerEl(prevLayer, false);
  activeLayerChar = activeLayerSource = '';
  updatePortraitEdges(''); revokeCurrentPortraitBlob();
}

function clearStageTimers(includeUi = false) {
  portraitEnterRaf = cancelRaf(portraitEnterRaf);
  portraitSwapTimer = cancelTimer(portraitSwapTimer);
  portraitFadeOutTimer = cancelTimer(portraitFadeOutTimer);
  if (includeUi) { state.portraitShowTimer = cancelTimer(state.portraitShowTimer); navOverflowRaf = cancelRaf(navOverflowRaf); }
}

function applyInstantStyle(el, fn) {
  setPortraitStageInline(el, false); el.style.transition = 'none';
  fn(); void el.offsetWidth; el.style.transition = '';
}

function beginFadeOut(card, layer, prevLayer) {
  clearStageTimers(false);
  const hasLayer = hasBgVal(layer?.style?.backgroundImage), hasPrev = hasBgVal(prevLayer?.style?.backgroundImage);
  if (!hasLayer && !hasPrev) { clearStageMedia(layer, prevLayer); return; }
  if (hasLayer) setPortraitStageInline(layer, true, card);
  if (hasPrev) setPortraitStageInline(prevLayer, true, card);
  layer?.classList.remove('is-visible', 'is-entering', 'is-swapping'); prevLayer?.classList.remove('is-visible');
  portraitFadeOutTimer = setTimeout(() => { portraitFadeOutTimer = null; clearStageMedia(layer, prevLayer); }, 320);
}

/** 卸载清理角色页事件监听、定时器、动画帧与立绘 Blob URL */
export function disposeCharsTab() {
  charRenderSeq++; pendingPortraitSeq = 0; clearStageTimers(true);
  swipeCleanup?.(); dragCleanup?.(); swipeCleanup = dragCleanup = null;
  syncPortraitChromeBlur(false); syncHeaderPartyActive('');
  const { layer, prevLayer } = getStageEls(); clearStageMedia(layer, prevLayer);
}

export function isBondChar(c) {
  if (!c || typeof c !== 'object') return false;
  if (c.归属 === '牵绊') return true;
  if (c.归属 === '同伴') return false;
  return Boolean(c.私密资料 || c.性爱状态);
}

export const hasPrivateModule = (c) => isBondChar(c);

function syncCharSubTheme(activeSub) {
  if (q('.tab-page.active')?.id !== 'page-chars') return;
  const theme = activeSub === 'companion' ? 'theme-slate' : 'theme-pink';
  for (const t of [getSbRoot(), getShadowRoot()?.host]) {
    if (!t || t.classList.contains(theme)) continue;
    t.classList.remove(...CHAR_THEMES);
    t.classList.add(theme);
  }
}

const isCharsPageActive = () =>
  Boolean(q('.tab-page.active')?.id === 'page-chars' && state.showCharPortrait);

function syncStageClasses(card, hasPortrait) {
  if (!card) return false;
  const isOnChars = isCharsPageActive(), active = isOnChars && Boolean(hasPortrait);
  card.classList.toggle('portrait-stage-on', isOnChars);
  card.classList.toggle('char-has-portrait', active);
  card.classList.toggle('portrait-active', active);
  if (!active && card.classList.contains('portrait-focus')) { card.classList.remove('portrait-focus'); syncPortraitEyeBtn(card); }
  return isOnChars;
}

const syncPortraitChromeBlur = (hasPortrait = false) => {
  const on = Boolean(state.showCharPortrait && hasPortrait);
  qa('.char-subtab-bar, .char-pill, #portrait-eye-btn, #portrait-switch-btn').forEach((el) => el.classList.toggle('portrait-blur-box', on));
};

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
    portraitFadeOutTimer = cancelTimer(portraitFadeOutTimer); setPortraitStageInline(layer, false);
    layer.classList.remove('is-swapping'); layer.classList.add('is-visible'); calcPortraitEdges();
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
  } else { resetPortraitLayerEl(prevLayer, false); revokeCurrentPortraitBlob(); setCurrentPortraitBlobUrl(blobUrl); }
  applyInstantStyle(layer, () => { layer.classList.remove('is-visible', 'is-swapping'); layer.classList.add('is-entering'); });
  activeLayerChar = name; activeLayerSource = portraitUrl; layer.style.backgroundImage = `url('${resolvedUrl}')`;
  updatePortraitEdges(resolvedUrl); calcPortraitEdges();
  portraitEnterRaf = getRaf()(() => {
    portraitEnterRaf = null;
    if (mySeq !== charRenderSeq || state.currentActiveChar !== name || !isCharsPageActive()) return;
    layer.classList.remove('is-entering'); layer.classList.add('is-visible');
    if (shouldCrossfade && prevLayer) {
      prevLayer.classList.remove('is-visible');
      portraitSwapTimer = setTimeout(() => { portraitSwapTimer = null; if (!prevLayer.classList.contains('is-visible')) resetPortraitLayerEl(prevLayer, false); }, 320);
    }
  });
}

async function loadAndApplyPortrait(name, mySeq, card, wasLayerShowing, onMatch = null) {
  pendingPortraitSeq = mySeq;
  const portraitUrl = await matchPortrait(name);
  if (pendingPortraitSeq === mySeq) pendingPortraitSeq = 0;
  if (mySeq !== charRenderSeq || state.currentActiveChar !== name) return;
  const actualHas = Boolean(portraitUrl), latestOnChars = syncStageClasses(card, actualHas);
  syncPortraitChromeBlur(latestOnChars && actualHas); onMatch?.(actualHas);
  const switchBtn = byId('portrait-switch-btn');
  if (actualHas) {
    const pCount = await getPortraitCount(name);
    if (mySeq !== charRenderSeq || state.currentActiveChar !== name) return;
    switchBtn?.classList.toggle('is-visible', pCount > 1); precacheAllPortraits(name);
  } else switchBtn?.classList.remove('is-visible');
  await applyPortraitLayer(name, mySeq, portraitUrl, latestOnChars, wasLayerShowing);
}

export function syncPortraitActive() {
  const { card, layer, prevLayer } = getStageEls();
  if (!card || !layer) return;
  state.portraitShowTimer = cancelTimer(state.portraitShowTimer);
  syncHeaderPartyActive(); syncPortraitEyeBtn(card);
  if (!isCharsPageActive()) {
    if (pendingPortraitSeq) { charRenderSeq++; pendingPortraitSeq = 0; }
    syncPortraitChromeBlur(false); beginFadeOut(card, layer, prevLayer); syncStageClasses(card, false);
    return;
  }
  const activeName = state.currentActiveChar;
  if (!activeName) { syncPortraitChromeBlur(false); beginFadeOut(card, layer, prevLayer); syncStageClasses(card, false); return; }
  if (!card.classList.contains('expanded')) return;
  const hasExpected = Boolean(hasPortraitSync(activeName));
  syncPortraitChromeBlur(hasExpected); syncStageClasses(card, hasExpected);
  byId('portrait-switch-btn')?.classList.toggle('is-visible', hasExpected && getPortraitCountSync(activeName) > 1);
  if (pendingPortraitSeq && pendingPortraitSeq === charRenderSeq) return;
  if (hasBgVal(layer.style.backgroundImage) && activeLayerChar === activeName && hasExpected) {
    portraitFadeOutTimer = cancelTimer(portraitFadeOutTimer); setPortraitStageInline(layer, false);
    layer.classList.remove('is-entering', 'is-swapping'); layer.classList.add('is-visible'); calcPortraitEdges();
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
  card.classList.toggle('portrait-focus'); syncPortraitEyeBtn(card);
  getRaf()(() => calcPortraitEdges());
}

export async function onSwitchPortrait(e) {
  e?.stopPropagation?.();
  if (!state.currentActiveChar) return;
  if (await switchPortraitIndex(state.currentActiveChar) && state.currentActiveChar && state.tabRendered['page-chars']) {
    await renderCharDetail(state.currentActiveChar, getRoleByName(state.currentActiveChar));
  }
}

export function switchCharSubTab(subTab) {
  state.charSubTabUserPicked = true; state.charSubTab = subTab === 'companion' ? 'companion' : 'bond';
  syncCharSubTheme(state.charSubTab); renderCharsTab(getData());
}

function bindCharSwipe(pageChars, cKeys) {
  swipeCleanup?.(); swipeCleanup = null;
  if (!pageChars || cKeys.length <= 1) return;
  let startX = 0, startY = 0, lastX = 0, lastY = 0, tracking = false;
  const onStart = (e) => {
    const el = asElement(e.target) || asElement(e.target?.parentElement || e.target?.parentNode);
    const t = (!el || !el.closest('#char-nav, input, select, textarea')) && e.touches?.length === 1 && e.touches[0];
    tracking = Boolean(t);
    if (t) { startX = lastX = t.clientX; startY = lastY = t.clientY; }
  };
  const onMove = (e) => {
    if (!tracking) return;
    const t = e.touches?.[0];
    if (!t) { tracking = false; return; }
    lastX = t.clientX; lastY = t.clientY;
    if (Math.abs(lastY - startY) > 16 && Math.abs(lastY - startY) > Math.abs(lastX - startX) * 1.1) tracking = false;
  };
  const onEnd = (e) => {
    if (!tracking || cKeys.length <= 1) return;
    tracking = false;
    const t = e.changedTouches?.[0], dx = (t ? t.clientX : lastX) - startX, dy = (t ? t.clientY : lastY) - startY;
    if (Math.abs(dx) < 48 || Math.abs(dx) < Math.abs(dy) * 1.35) return;
    const baseIdx = Math.max(0, cKeys.indexOf(state.currentActiveChar)), nextIdx = dx < 0 ? (baseIdx + 1) % cKeys.length : (baseIdx - 1 + cKeys.length) % cKeys.length;
    const nextKey = cKeys[nextIdx];
    if (!nextKey || nextKey === state.currentActiveChar) return;
    state.currentActiveChar = nextKey;
    qa('#char-nav .char-pill').forEach((p, i) => p.classList.toggle('active', i === nextIdx));
    const nav = byId('char-nav'); const pill = qa('#char-nav .char-pill')[nextIdx];
    if (nav && pill) nav.scrollTo?.({ left: Math.max(0, (pill.offsetLeft || 0) - ((nav.clientWidth || 0) - (pill.offsetWidth || 0)) / 2), behavior: 'smooth' });
    void renderCharDetail(nextKey, getRoleByName(nextKey));
  };
  const evs = [['touchstart', onStart], ['touchmove', onMove], ['touchend', onEnd], ['touchcancel', () => { tracking = false; }]];
  for (const [ev, fn] of evs) pageChars.addEventListener(ev, fn, { passive: true });
  swipeCleanup = () => { for (const [ev, fn] of evs) pageChars.removeEventListener(ev, fn); };
}

const syncCharNavOverflow = (nav, expandBtn) => {
  if (!nav) return;
  const overflow = nav.scrollWidth > nav.clientWidth + 2;
  nav.classList.toggle('is-overflowing', overflow && !state.isCharNavExpanded);
  if (expandBtn) expandBtn.hidden = !(overflow || state.isCharNavExpanded);
};

function bindCharNavDrag(nav, expandBtn) {
  dragCleanup?.(); dragCleanup = null;
  if (!nav) return;
  let isDown = false, dragged = false, startX = 0, startLeft = 0, blockUntil = 0;
  const doc = nav.ownerDocument, win = doc?.defaultView || getHostWindow();
  const onDown = (e) => { if (e.button === 0 && !state.isCharNavExpanded) { isDown = true; dragged = false; startX = e.clientX; startLeft = nav.scrollLeft; } };
  const onMove = (e) => { if (!isDown) return; const dx = e.clientX - startX; if (!dragged && Math.abs(dx) > 5) { dragged = true; nav.classList.add('is-dragging'); } if (dragged) { e.preventDefault(); nav.scrollLeft = startLeft - dx; } };
  const onUp = () => { if (!isDown) return; isDown = false; if (dragged) { blockUntil = Date.now() + 80; nav.classList.remove('is-dragging'); } dragged = false; };
  const onClickCapture = (e) => { if (Date.now() < blockUntil) { e.preventDefault(); e.stopPropagation(); } };
  const onResize = () => syncCharNavOverflow(nav, expandBtn);
  const RO = win?.ResizeObserver || (typeof ResizeObserver === 'function' ? ResizeObserver : null);
  const ro = RO ? new RO(onResize) : null; ro?.observe(nav);
  const bindings = [[nav, 'mousedown', onDown, false], [nav, 'click', onClickCapture, true], [doc, 'mousemove', onMove, false], [doc, 'mouseup', onUp, false], [win, 'blur', onUp, false], [win, 'resize', onResize, false]];
  for (const [t, ev, fn, cap] of bindings) t?.addEventListener(ev, fn, cap);
  dragCleanup = () => { ro?.disconnect(); nav.classList.remove('is-dragging'); for (const [t, ev, fn, cap] of bindings) t?.removeEventListener(ev, fn, cap); };
}

export function renderCharsTab(sd) {
  navOverflowRaf = cancelRaf(navOverflowRaf); swipeCleanup?.(); dragCleanup?.(); swipeCleanup = dragCleanup = null;
  const roles = (sd || {}).角色 || {};
  const sortByHere = (keys) => keys.sort((a, b) => (String(roles[b]?.是否在场) === 'true' ? 1 : 0) - (String(roles[a]?.是否在场) === 'true' ? 1 : 0));
  const bondKeys = sortByHere(Object.keys(roles).filter((k) => isBondChar(roles[k]))), compKeys = sortByHere(Object.keys(roles).filter((k) => !isBondChar(roles[k])));
  if (!state.charSubTabUserPicked) state.charSubTab = bondKeys.length === 0 && compKeys.length > 0 ? 'companion' : 'bond';
  const activeSub = state.charSubTab === 'companion' ? 'companion' : 'bond', cKeys = activeSub === 'bond' ? bondKeys : compKeys;
  syncCharSubTheme(activeSub);
  const subBarHtml = `<div class="char-subtab-bar"><div class="char-subtab-btn${activeSub === 'bond' ? ' active' : ''}" data-action="switch-char-subtab" data-subtab="bond">${icon('heart')} 牵绊 (${bondKeys.length})</div><div class="char-subtab-btn${activeSub === 'companion' ? ' active' : ''}" data-action="switch-char-subtab" data-subtab="companion">${icon('compass')} 同伴 (${compKeys.length})</div></div>`;
  const expandBtnHtml = cKeys.length > 1 ? `<button type="button" id="char-nav-expand-btn" class="char-nav-expand-btn"${state.isCharNavExpanded ? '' : ' hidden'} title="${state.isCharNavExpanded ? '收起角色列表' : `展开全部角色（共 ${cKeys.length} 人）`}"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"></polyline></svg></button>` : '';
  const pageChars = byId('page-chars'); if (!pageChars) return;
  const isFocused = Boolean(q('.tide-card')?.classList.contains('portrait-focus'));
  pageChars.innerHTML = `${subBarHtml}<div id="char-nav-shell" class="char-nav-shell${state.isCharNavExpanded ? ' is-expanded' : ''}"><div id="char-nav" class="char-scroll-nav"></div>${expandBtnHtml}</div><button type="button" id="portrait-eye-btn" class="portrait-eye-btn" data-action="toggle-portrait-focus" aria-pressed="${isFocused}" title="${isFocused ? '恢复界面显示' : '专注查看立绘'}">${isFocused ? icon('eyeOff') : icon('eye')}</button><button type="button" class="portrait-switch-btn char-tool-btn" id="portrait-switch-btn" data-action="switch-portrait" title="切换立绘">${icon('swap')}</button><div id="char-detail"></div>`;
  const nav = byId('char-nav'), detail = byId('char-detail'), expandBtn = byId('char-nav-expand-btn'), raf = getRaf();
  expandBtn?.addEventListener('click', (e) => {
    e.stopPropagation(); state.isCharNavExpanded = !state.isCharNavExpanded;
    byId('char-nav-shell')?.classList.toggle('is-expanded', state.isCharNavExpanded);
    expandBtn.setAttribute('title', state.isCharNavExpanded ? '收起角色列表' : `展开全部角色（共 ${cKeys.length} 人）`);
    raf(() => syncCharNavOverflow(nav, expandBtn));
  });
  if (cKeys.length === 0) {
    charRenderSeq++; pendingPortraitSeq = 0; state.currentActiveChar = null;
    if (detail) detail.innerHTML = `<div class="char-fade-in" style="text-align:center;padding:24px;color:var(--text-sub);font-size:12px">${activeSub === 'bond' ? '暂无牵绊角色' : '暂无同伴角色'}</div>`;
    syncPortraitActive(); return;
  }
  if (!state.currentActiveChar || !cKeys.includes(state.currentActiveChar)) state.currentActiveChar = cKeys[0];
  const doc = pageChars.ownerDocument;
  for (const key of cKeys) {
    const c = roles[key], isHere = String(c.是否在场) === 'true', fav = c.对主角关系?.好感度 ?? 0;
    const btn = doc.createElement('div');
    btn.className = `char-pill${key === state.currentActiveChar ? ' active' : ''}`;
    if (!isHere) btn.style.opacity = '0.5';
    btn.innerHTML = `${isHere ? '✦ ' : ''}${escHtml(key)}<span class="heart-icon mvu-minimal-hide">${icon('heart')}${fav}</span>`;
    btn.addEventListener('click', () => {
      if (state.currentActiveChar === key && detail?.children?.length) return;
      for (const p of qa('#char-nav .char-pill')) p.classList.remove('active');
      btn.classList.add('active'); state.currentActiveChar = key; void renderCharDetail(key, getRoleByName(key));
    });
    nav?.appendChild(btn);
  }
  void renderCharDetail(state.currentActiveChar, roles[state.currentActiveChar]);
  nav?.addEventListener('wheel', (e) => { if (!state.isCharNavExpanded && e.deltaY !== 0) { e.preventDefault(); nav.scrollLeft += e.deltaY; } }, { passive: false });
  bindCharNavDrag(nav, expandBtn); bindCharSwipe(pageChars, cKeys);
  navOverflowRaf = raf(() => { navOverflowRaf = null; syncCharNavOverflow(nav, expandBtn); });
}

function splitAppearanceAndTacet(d) {
  if (d.外貌 || d.声痕) return { look: String(d.外貌 || '').trim(), tacet: String(d.声痕 || '').trim() };
  const raw = String(d.外貌与声痕 || '').trim();
  if (!raw) return { look: '', tacet: '' };
  const m = raw.match(/^([\s\S]*?)(?:[；;。，,\n\s]*声痕(?:位置|位于|在)?[：:\s]*)([\s\S]+)$/);
  return m ? { look: m[1].replace(/[；;，,\s]+$/, '').trim(), tacet: m[2].replace(/^[：:\s]+/, '').trim() } : { look: raw, tacet: '' };
}

function buildPrivateBlockHtml(priv, safeNameAttr) {
  const logs = priv.性爱日志 || [];
  const logHtml = logs.length
    ? logs.map((l, idx) => `<div class="sex-log-card"><div class="sex-log-head"><span>${escHtml(l.时间 || '未知时间')}</span><div><span class="log-btn edit" data-action="edit-log" data-char="${safeNameAttr}" data-idx="${idx}" title="修改">${icon('edit')}</span><span class="small-x-btn" data-action="delete-log" data-char="${safeNameAttr}" data-idx="${idx}" title="删除">${icon('x')}</span></div></div><div class="log-content">${escHtml(l.内容 || '')}</div><div class="log-result">➔ ${escHtml(l.结果 || '')}</div></div>`).join('')
    : '<div style="color:var(--text-sub);font-size:10px;margin-top:4px">暂无日志</div>';
  const firstNightStr = String(priv.已经历初夜 ?? priv.是否经历初夜) === 'true' ? '已经历' : '未经历';
  return `<div class="char-card-box mvu-minimal-hide"><div class="sc-title">私密档案</div><div class="sc-content" style="display:flex;flex-direction:column;gap:2px;"><div class="kv-row"><span class="hl-key">已经历初夜:</span><span class="editable-text" style="color:var(--text-hl)" data-action="edit-first-night" data-char="${safeNameAttr}" title="点击切换初夜状态">${firstNightStr}</span></div><div class="kv-row"><span class="hl-key">性爱经验:</span><span class="editable-text" data-action="edit-char-secret" data-char="${safeNameAttr}" data-field="性爱经验">${escHtml(priv.性爱经验 || '无')}</span></div><div class="kv-row"><span class="hl-key">持久痕迹:</span><span class="editable-text" data-action="edit-char-secret" data-char="${safeNameAttr}" data-field="持久痕迹">${escHtml(priv.持久痕迹 || '无')}</span></div><div class="char-card-divider"></div><div style="font-weight:bold;color:var(--text-hl);font-size:11px">${icon('book')} 性爱日志</div>${logHtml}</div></div>`;
}

function buildCharDetailHtml(name, d) {
  const wear = d.当前穿着 || {}, rel = d.对主角关系 || {}, fav = Number(rel.好感度 ?? 0), trust = Number(rel.信任度 ?? 0), intimacy = Number(rel.亲密度 ?? 0);
  const isHere = String(d.是否在场) === 'true', hasContact = d.联系方式 === true, hasPriv = isBondChar(d), priv = d.私密资料 || {};
  const isSex = hasPriv && String(d.性爱状态?.是否正在性爱) === 'true', safeNameAttr = escHtml(name), tag = getAttitudeTag(fav, hasPriv);
  const relLabel = rel.关系定位 || '陌生人', attitudeTip = rel._对主角的态度 || '', { look, tacet } = splitAppearanceAndTacet(d);
  const gifts = d.收到赠礼 && typeof d.收到赠礼 === 'object' ? d.收到赠礼 : {}, gKeys = Object.keys(gifts);
  const giftHtml = gKeys.map((gk) => `<span class="item-tag" data-action="manage-char-gift" data-char="${safeNameAttr}" data-key="${escHtml(gk)}" title="${escHtml(String(gifts[gk] || ''))}">${escHtml(gk)}</span>`).join('') +
    `<span class="item-tag" style="border-style:dashed;opacity:0.8;margin-left:${gKeys.length ? '4px' : '0'}" data-action="add-char-gift" data-char="${safeNameAttr}" title="添加主角赠予该角色的礼物">${icon('plus')} 添加</span>`;
  const axesHtml = [['好感度', '好感', fav, 'fav'], ['信任度', '信任', trust, 'trust'], ['亲密度', '亲密', intimacy, 'intimacy']]
    .map(([axis, label, val, cls]) => `<div class="rel-axis-card" data-action="edit-rel-axis" data-char="${safeNameAttr}" data-axis="${axis}" title="点击修改${axis}"><div class="rel-axis-head"><span>${label}</span><span class="rel-axis-val">${val}</span></div><div class="rel-axis-track"><div class="rel-axis-fill ${cls}" style="width:${val}%"></div></div></div>`).join('');
  const metaHtml = [['edit-char-rel', '对主角的称呼', '点击修改角色对主角的称呼', '称呼', rel.对主角的称呼 || '-'], ['edit-char-field', '心情', '点击修改心情', '心情', d.心情 || '-'], ['edit-char-field', '身体状态', '点击修改身体状态', '身体', d.身体状态 || '-'], ['edit-char-field', '当前活动', '点击修改当前活动', '当前活动', d.当前活动 || '-']]
    .map(([act, field, title, label, val]) => `<div class="char-meta-cell" style="cursor:pointer" data-action="${act}" data-char="${safeNameAttr}" data-field="${field}" title="${title}"><div class="bc-label">${label}</div><div class="bc-val">${escHtml(val)}</div></div>`).join('');
  const wearHtml = ['上装', '下装', '饰品', '其它'].map((slot, i) => `<div class="row" style="margin-bottom:${i < 3 ? '2px' : '0'}"><span class="char-kv-label">${slot}</span><span class="val editable-text" data-action="edit-char-wear" data-char="${safeNameAttr}" data-slot="${slot}" title="点击修改${slot === '其它' ? '其它着装' : slot}">${escHtml(wear[slot] || '-')}</span></div>`).join('');
  return (
    `<div class="char-hero-header"><div class="char-hero-top"><div class="giant-name">${escHtml(name)}</div><div class="char-tool-icons"><span class="char-pill-action" title="${hasPriv ? '移回同伴页' : '移入牵绊页'}" data-action="toggle-char-private" data-char="${safeNameAttr}">${hasPriv ? `${icon('swap')} 移回同伴` : `${icon('plus')} 移入牵绊`}</span><span class="char-tool-btn" title="重置角色状态" data-action="reset-character" data-char="${safeNameAttr}">${icon('refresh')}</span><span class="char-tool-btn danger" title="删除该角色" data-action="delete-character" data-char="${safeNameAttr}">${icon('trash')}</span></div></div>` +
    `<div class="char-hero-split"><div class="char-hero-col-left"><div class="char-hero-idline"><span>${escHtml(d.性别 || '未知')}</span><span class="char-id-sep">·</span><span class="editable-text char-id-text" data-action="edit-char-field" data-char="${safeNameAttr}" data-field="身份" title="点击修改角色身份">${escHtml(d.身份 || '未知身份')}</span></div><div class="char-hero-subline mvu-minimal-hide"><span class="char-eco-tag" data-action="edit-char-field" data-char="${safeNameAttr}" data-field="经济状况" title="点击修改经济状况">${icon('coins')} ${escHtml(d.经济状况 || '待补充')}</span><span class="char-loc-inline" data-action="edit-char-field" data-char="${safeNameAttr}" data-field="所在地" title="当前所在地：${escHtml(d.所在地 || '未知地点')}（点击修改）">${icon('pin')} <span class="char-loc-text">${escHtml(d.所在地 || '未知地点')}</span></span></div></div>` +
    `<div class="char-hero-col-right mvu-minimal-hide"><span class="char-rel-badge" data-action="edit-char-rel" data-char="${safeNameAttr}" data-field="关系定位" title="关系定位：${escHtml(relLabel)}（点击修改）"><span class="char-badge-k">关系</span><span class="char-badge-v">${escHtml(relLabel)}</span></span><div class="attitude-tip-wrap" tabindex="0"><span class="char-att-badge" title="${attitudeTip ? '' : '当前三轴派生心理态度'}"><span class="char-badge-k">态度</span><span class="char-badge-v">${escHtml(tag.text)}</span></span>${attitudeTip ? `<div class="attitude-tip-pop">${escHtml(attitudeTip)}</div>` : ''}</div></div></div>` +
    `<div class="char-status-bar"><span class="char-mini-pill ${isHere ? 'st-online' : 'st-offline'}" data-action="edit-char-presence" data-char="${safeNameAttr}" title="点击切换在场状态"><span class="status-dot ${isHere ? 'is-online' : 'is-offline'}" aria-hidden="true"></span>${isHere ? '在场' : '离场'}</span><span class="char-mini-pill ${hasContact ? 'st-online' : 'st-offline'}" data-action="toggle-char-contact" data-char="${safeNameAttr}" title="点击切换飞讯联系方式">${hasContact ? icon('phone') : icon('phoneOff')} ${hasContact ? '已加飞讯' : '未加飞讯'}</span>${hasPriv ? `<span class="char-mini-pill ${isSex ? 'st-sex' : 'st-offline'}" data-action="toggle-char-sex" data-char="${safeNameAttr}" title="点击切换性爱状态">${isSex ? `${icon('flame')} 性爱中` : `${icon('check')} 正常`}</span>` : ''}</div></div>` +
    `<div class="char-card-box mvu-minimal-hide"><div class="char-psych-quote" style="cursor:pointer" data-action="edit-char-field" data-char="${safeNameAttr}" data-field="内心想法" title="点击修改内心想法">${icon('thought')} <span class="editable-text">${escHtml(d.内心想法 || '（暂无心理活动）')}</span></div><div class="rel-axes-grid">${axesHtml}</div></div>` +
    `<div class="char-card-box mvu-minimal-hide"><div class="char-meta-grid">${metaHtml}</div><div class="char-card-divider"></div><div class="row" style="margin-bottom:${tacet ? '3px' : '0'}"><span class="char-kv-label">外貌</span><span class="val">${escHtml(look || '-')}</span></div>` +
    (tacet ? `<div class="row" style="margin-bottom:0"><span class="char-kv-label">声痕</span><span class="val">${escHtml(tacet)}</span></div>` : '') +
    `<div class="char-card-divider"></div><div class="block-header" style="border:none;margin:0 0 4px 0;padding:0;font-size:12px;display:flex;justify-content:space-between;align-items:baseline;"><span>当前衣着</span><span class="reset-btn" style="padding:1px 4px;font-size:10px;font-weight:normal;border:none;background:transparent;" data-action="reset-clothing" data-char="${safeNameAttr}">${icon('refresh')} 重置着装</span></div><div class="wb-list">${wearHtml}</div><div class="char-card-divider"></div>` +
    `<div class="row" style="margin-bottom:4px"><span class="char-kv-label">携带物品</span><span class="val editable-text" data-action="edit-char-item" data-char="${safeNameAttr}" title="点击修改携带物品">${escHtml(d.携带物品 || '无')}</span></div>` +
    `<div class="row" style="margin-bottom:0;align-items:flex-start"><span class="char-kv-label">收到赠礼</span><div class="tag-list" style="flex:1">${giftHtml}</div></div></div>${hasPriv ? buildPrivateBlockHtml(priv, safeNameAttr) : ''}`
  );
}

export async function renderCharDetail(name, d) {
  if (!d) return;
  const mySeq = ++charRenderSeq, { card, layer, prevLayer } = getStageEls();
  const wasLayerShowing = Boolean(
    hasBgVal(layer?.style?.backgroundImage) && !portraitFadeOutTimer && card?.classList.contains('expanded') &&
    card?.classList.contains('portrait-stage-on') && card?.classList.contains('char-has-portrait') &&
    !layer?.classList.contains('is-entering') && !layer?.classList.contains('is-swapping')
  );
  if (!wasLayerShowing && activeLayerChar && activeLayerChar !== name) layer?.classList?.add('is-swapping');
  const expectedHas = Boolean(state.showCharPortrait && hasPortraitSync(name));
  if (!expectedHas) beginFadeOut(card, layer, prevLayer);
  const isOnChars = syncStageClasses(card, expectedHas);
  byId('portrait-switch-btn')?.classList.toggle('is-visible', expectedHas && getPortraitCountSync(name) > 1);
  syncPortraitChromeBlur(expectedHas);
  syncPortraitEyeBtn(card);
  syncHeaderPartyActive(name);

  const baseHtml = buildCharDetailHtml(name, d);
  const renderDetailDom = (hasPortrait) => {
    const detailEl = byId('char-detail');
    if (!detailEl) return;
    const bodyHtml = hasPortrait ? baseHtml.replace(PORTRAIT_BLUR_RE, (_m, cls) => `class="${cls} portrait-blur-box"`) : baseHtml;
    detailEl.innerHTML = `<div class="char-portrait-content"><div class="char-portrait-spacer" aria-hidden="true"></div>${bodyHtml}</div>`;
  };
  renderDetailDom(expectedHas);
  if (!state.showCharPortrait) { pendingPortraitSeq = 0; await applyPortraitLayer(name, mySeq, '', isOnChars, wasLayerShowing); return; }
  await loadAndApplyPortrait(name, mySeq, card, wasLayerShowing, (actualHas) => { if (actualHas !== expectedHas) renderDetailDom(actualHas); });
}
