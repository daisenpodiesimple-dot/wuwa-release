/**
 * @file spotlight-tour.js
 * @description 5 步交互式聚光灯新手引导引擎（SVG 遮罩圆角挖洞 + 4 块透明防误触挡板 + 真实点击自动推进）
 */

import { DisposableStore } from '../../../shared/utils/dom.js';
import { btn, el } from './ui-helpers.js';
import { buildVersionGroups } from './version-stack-view.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

export const TOUR_STEPS = [
  { title: '底部进度与主线操作栏', body: '底栏会持续显示当前章节与进度，右侧按钮可直接推进下一幕、进入后日谈、跳转章节或定位当前位置。', hint: '点「下一步」继续了解' },
  { title: '主线叠卡与多幕展开', body: '同一版本的多幕剧情默认叠在主线轴上，点击叠卡可在正下方展开全部幕次，再次点击即可收起。', hint: '点「下一步」继续了解' },
  { title: '章节详情与支线分支', body: '点击任意一幕可打开详情查看梗概、在场人物与跳转；主线下方顺着分支线挂出对应版本解锁的支线。', hint: '点「下一步」继续了解' },
  { title: '支线集中管理列表', body: '顶栏「支线」收纳全部角色支线与版本支线，接取时自动暂存主线进度，完成后自动返回主线。', hint: '点「下一步」继续了解' },
  { title: '简洁模式与快捷工具', body: '右上角可切换纯文字「简洁模式」、按角色或版本号搜索章节、切换明暗主题，或随时重看本引导。', hint: '点「开始使用」结束引导' },
];

const clamp = (val, min, max) => Math.max(min, Math.min(max, val));

const buildPos = (left, top, width, placement, arrowLeft = null, arrowTop = null, maxHeight = null) => ({
  left: Math.round(left), top: Math.round(top), width: Math.round(width), placement,
  arrowLeft: arrowLeft != null ? Math.round(arrowLeft) : null, arrowTop: arrowTop != null ? Math.round(arrowTop) : null,
  maxHeight: maxHeight != null ? Math.max(80, Math.floor(maxHeight)) : null,
});

function resolveVertSlot(hole, gap, capTop, capBottom, rawH, side, edge) {
  const minTop = hole.top < capTop ? edge : capTop;
  const maxCardBottom = side === 'top' ? Math.min(hole.top - gap, capBottom) : capBottom;
  const rawAvail = side === 'bottom' ? capBottom - (hole.bottom + gap) : maxCardBottom - minTop;
  const avail = Math.max(80, rawAvail);
  const height = Math.min(rawH, avail);
  const top = side === 'bottom'
    ? clamp(hole.bottom + gap, minTop, Math.max(minTop, capBottom - height))
    : clamp(maxCardBottom - height, minTop, Math.max(minTop, maxCardBottom - height));
  return { top, height, maxHeight: rawH > avail ? avail : null };
}

function resolveSideSlot(hole, holeCy, gap, capTop, capBottom, vw, width, rawH, margin, side, arrowPad) {
  const availV = Math.max(100, capBottom - capTop);
  const height = Math.min(rawH, availV);
  const left = side === 'right'
    ? clamp(hole.right + gap, margin, Math.max(margin, vw - width - margin))
    : clamp(hole.left - gap - width, margin, Math.max(margin, vw - width - margin));
  const top = clamp(holeCy - height / 2, capTop, Math.max(capTop, capBottom - height));
  return buildPos(left, top, width, side, null, clamp(holeCy - top, arrowPad, height - arrowPad), rawH > availV ? availV : null);
}

/**
 * 计算聚光灯气泡四向智能避障坐标（兼容桌面、手机竖屏与手机横屏，严格避让顶底栏）
 */
export function computeCoachmarkPosition(hole, cardSize = {}, viewport = {}, safeBounds = null) {
  const vw = Math.max(320, Number(viewport.width) || 1280);
  const vh = Math.max(240, Number(viewport.height) || 720);
  const rawW = Number(cardSize.width) || 340;
  const rawH = Number(cardSize.height) || 210;
  const gap = vh <= 500 ? 10 : 12;
  const edge = vh <= 500 ? 8 : 10;
  const hasSb = Boolean(safeBounds && (safeBounds.top != null || safeBounds.bottom != null));
  const boundTop = hasSb && safeBounds.top > 0 ? Math.max(edge, Number(safeBounds.top) + 8) : edge;
  const boundBottom = hasSb && safeBounds.bottom < vh ? Math.min(vh - edge, Number(safeBounds.bottom) - 8) : vh - edge;

  if (!hole || hole.width <= 0 || hole.height <= 0) {
    const width = Math.min(rawW, vw - 24);
    const availH = Math.max(100, boundBottom - boundTop);
    const height = Math.min(rawH, availH);
    const top = clamp(boundTop + (availH - height) / 2, boundTop, Math.max(boundTop, boundBottom - height));
    return buildPos(clamp((vw - width) / 2, 12, Math.max(12, vw - width - 12)), top, width, 'center', null, null, rawH > availH ? availH : null);
  }

  const holeCx = hole.left + hole.width / 2;
  const holeCy = hole.top + hole.height / 2;
  const spaces = { bottom: boundBottom - hole.bottom - gap, top: hole.top - gap - boundTop, right: vw - hole.right - gap - edge, left: hole.left - gap - edge };

  if (vw <= 560 && vh > 500) {
    const width = vw - 24;
    const side = spaces.bottom >= rawH || spaces.bottom >= spaces.top ? 'bottom' : 'top';
    const slot = resolveVertSlot(hole, gap, boundTop, Math.min(vh - 8, boundBottom), rawH, side, 8);
    return buildPos(12, slot.top, width, side, clamp(holeCx - 12, 22, width - 22), null, slot.maxHeight);
  }

  if (vh <= 500 && !(hasSb && hole.bottom > boundBottom) && (spaces.right >= 240 || spaces.left >= 240)) {
    const side = spaces.right >= spaces.left ? 'right' : 'left';
    const width = Math.min(340, Math.max(220, spaces[side]));
    return resolveSideSlot(hole, holeCy, gap, hole.top < boundTop ? 8 : boundTop, boundBottom, vw, width, rawH, 8, side, 20);
  }

  const margin = vh <= 500 ? 8 : 12;
  const width = Math.min(vh <= 500 ? Math.max(rawW, 440) : rawW, vw - margin * 2);
  const order = vh <= 500 ? ['bottom', 'top'] : ['bottom', 'top', 'right', 'left'];
  const needFor = (s) => (s === 'bottom' || s === 'top' ? rawH : width);
  const side = order.find((s) => spaces[s] >= needFor(s)) || [...order].sort((a, b) => spaces[b] / needFor(b) - spaces[a] / needFor(a))[0];

  if (side === 'bottom' || side === 'top') {
    const slot = resolveVertSlot(hole, gap, Math.max(margin, boundTop), Math.min(vh - margin, boundBottom), rawH, side, margin);
    const left = clamp(holeCx - width / 2, margin, Math.max(margin, vw - width - margin));
    return buildPos(left, slot.top, width, side, clamp(holeCx - left, 22, width - 22), null, slot.maxHeight);
  }
  const capTop = hole.top < boundTop ? margin : Math.max(margin, boundTop);
  const capBottom = hole.bottom > boundBottom ? vh - margin : Math.min(vh - margin, boundBottom);
  return resolveSideSlot(hole, holeCy, gap, capTop, capBottom, vw, width, rawH, margin, side, 22);
}

function getViewportSize(root) {
  const win = root?.ownerDocument?.defaultView;
  const docEl = root?.ownerDocument?.documentElement;
  const scene = root?.querySelector('.scene');
  return {
    width: Math.max(320, Number(win?.innerWidth) || Number(docEl?.clientWidth) || Number(scene?.clientWidth) || 1280),
    height: Math.max(240, Number(win?.innerHeight) || Number(docEl?.clientHeight) || Number(scene?.clientHeight) || 720),
  };
}

function normRect(r) {
  if (!r) return null;
  const left = Number(r.left) || 0;
  const top = Number(r.top) || 0;
  const width = Math.max(0, Number(r.width) || 0);
  const height = Math.max(0, Number(r.height) || 0);
  return { left, top, width, height, right: r.right ?? left + width, bottom: r.bottom ?? top + height };
}

function getTargetElementsForStep(root, uiState) {
  const stepIdx = clamp(Number(uiState?.tourStep) || 0, 0, TOUR_STEPS.length - 1);
  if (stepIdx === 0) {
    const cta = root?.querySelector('.trail-dock .dock-primary-cta');
    if (cta && !cta.disabled) return [cta];
    const st = root?.querySelector('.trail-dock .dock-status');
    return st ? [st] : [];
  }
  if (stepIdx === 1) {
    const ver = uiState?.tourStackVersion;
    const hit = (ver && root?.querySelector(`.column.is-stack[data-version="${ver}"] .tile.version-stack`)) ||
      root?.querySelector('.column.is-stack .tile.version-stack') || root?.querySelector('.column .tile.chapter');
    return hit ? [hit] : [];
  }
  if (stepIdx === 2) {
    if (uiState?.page === 'chapter') {
      const back = root?.querySelector('.detail.folio .folio-back') || root?.querySelector('.detail.folio .chapter-dock');
      return back ? [back] : [];
    }
    const ver = uiState?.tourExpandedVersion || uiState?.tourStackVersion;
    const hit = (ver && (root?.querySelector(`.version-group-expanded[data-version="${ver}"] .tile.chapter.is-tracked`) ||
      root?.querySelector(`.version-group-expanded[data-version="${ver}"] .tile.chapter`))) ||
      root?.querySelector('.version-group-expanded .tile.chapter') || root?.querySelector('.column .tile.chapter');
    return hit ? [hit] : [];
  }
  if (stepIdx === 3) {
    const tab = root?.querySelector('.top-bar [data-action="open-companions"]');
    return tab ? [tab] : [];
  }
  const modeBtn = root?.querySelector('.top-bar [data-action="toggle-display-mode"]');
  const utilBox = root?.querySelector('.top-bar .tools-util');
  const mr = modeBtn && normRect(modeBtn.getBoundingClientRect?.());
  const ur = utilBox && normRect(utilBox.getBoundingClientRect?.());
  if (mr?.width > 0 && ur?.width > 0 && Math.abs(mr.top - ur.top) < 22) return [modeBtn, utilBox];
  return utilBox ? [utilBox] : modeBtn ? [modeBtn] : [];
}

function resolveTourHoleRect(root, uiState) {
  const vp = getViewportSize(root);
  const targets = getTargetElementsForStep(root, uiState);
  const rects = targets.map((t) => normRect(t.getBoundingClientRect?.())).filter((r) => r && r.width > 0 && r.height > 0);
  if (rects.length === 0) return { hole: { left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0 }, vp, primaryTarget: targets[0] || null };

  const pad = 8;
  const left = clamp(Math.min(...rects.map((r) => r.left)) - pad, 4, vp.width - 8);
  const top = clamp(Math.min(...rects.map((r) => r.top)) - pad, 4, vp.height - 8);
  const right = clamp(Math.max(...rects.map((r) => r.right)) + pad, left + 4, vp.width - 4);
  const bottom = clamp(Math.max(...rects.map((r) => r.bottom)) + pad, top + 4, vp.height - 4);
  return { hole: { left, top, right, bottom, width: right - left, height: bottom - top }, vp, primaryTarget: targets[0] || null };
}

function svgNode(doc, tag, attrs, children = []) {
  const node = doc.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  if (children.length) node.append(...children);
  return node;
}

function createMaskSvg(doc) {
  const mask = svgNode(doc, 'mask', { id: 'wuwa-tour-hole-mask' }, [
    svgNode(doc, 'rect', { class: 'tour-mask-bg', x: 0, y: 0, width: '100%', height: '100%', fill: 'white' }),
    svgNode(doc, 'rect', { class: 'tour-mask-hole', x: 0, y: 0, width: 0, height: 0, rx: 10, ry: 10, fill: 'black' }),
  ]);
  return svgNode(doc, 'svg', { class: 'tour-mask-svg', 'aria-hidden': 'true' }, [
    svgNode(doc, 'defs', {}, [mask]),
    svgNode(doc, 'rect', { class: 'tour-scrim-rect', x: 0, y: 0, width: '100%', height: '100%', mask: 'url(#wuwa-tour-hole-mask)' }),
  ]);
}

/**
 * 原地同步聚光灯挖洞、4 块拦截挡板、高亮环与气泡坐标（1s 心跳刷新零闪烁不重建引导卡）
 */
export function syncSpotlightLayout(root, uiState) {
  const layer = root?.querySelector('.guide-layer');
  if (!layer || layer.hidden || !uiState?.tourOpen) return;

  const { hole, vp } = resolveTourHoleRect(root, uiState);
  const maskHole = layer.querySelector('.tour-mask-hole');
  if (maskHole) [['x', hole.left], ['y', hole.top], ['width', hole.width], ['height', hole.height]].forEach(([k, v]) => maskHole.setAttribute(k, String(Math.round(v))));
  const ring = layer.querySelector('.tour-spotlight-ring');
  if (ring) {
    ring.hidden = hole.width <= 0 || hole.height <= 0;
    Object.assign(ring.style, { left: `${Math.round(hole.left)}px`, top: `${Math.round(hole.top)}px`, width: `${Math.round(hole.width)}px`, height: `${Math.round(hole.height)}px` });
  }
  const hasHole = hole.width > 0 && hole.height > 0;
  for (const [sel, l, t, w, h] of [
    ['.tour-blocker-top', 0, 0, vp.width, hasHole ? hole.top : vp.height],
    ['.tour-blocker-bottom', 0, hasHole ? hole.bottom : 0, hasHole ? vp.width : 0, hasHole ? vp.height - hole.bottom : 0],
    ['.tour-blocker-left', 0, hasHole ? hole.top : 0, hasHole ? hole.left : 0, hasHole ? hole.height : 0],
    ['.tour-blocker-right', hasHole ? hole.right : 0, hasHole ? hole.top : 0, hasHole ? vp.width - hole.right : 0, hasHole ? hole.height : 0],
  ]) {
    const b = layer.querySelector(sel);
    if (b) Object.assign(b.style, { left: `${Math.round(l)}px`, top: `${Math.round(t)}px`, width: `${Math.round(Math.max(0, w))}px`, height: `${Math.round(Math.max(0, h))}px` });
  }

  const card = layer.querySelector('.guide-card.is-tour');
  if (!card) return;
  const bodyBox = card.querySelector('.guide-tour-body');
  card.style.maxHeight = '';
  if (bodyBox) { bodyBox.style.maxHeight = ''; bodyBox.style.overflowY = ''; }
  const safeBounds = getTourSafeBounds(root, vp);
  const measureAndPlace = (fallbackSize) => {
    const cr = normRect(card.getBoundingClientRect?.());
    return computeCoachmarkPosition(hole, { width: cr?.width > 40 ? cr.width : fallbackSize.width, height: cr?.height > 40 ? cr.height : fallbackSize.height }, vp, safeBounds);
  };
  let pos = measureAndPlace({ width: Math.min(360, vp.width - 24), height: 225 });
  if (Math.round(normRect(card.getBoundingClientRect?.())?.width || 0) !== pos.width) {
    card.style.width = `${pos.width}px`;
    pos = measureAndPlace({ width: pos.width, height: 225 });
  }
  if (pos.maxHeight != null) {
    card.style.maxHeight = `${pos.maxHeight}px`;
    if (bodyBox) {
      const cNow = normRect(card.getBoundingClientRect?.());
      const bNow = normRect(bodyBox.getBoundingClientRect?.());
      const chromeH = cNow && bNow && cNow.height > bNow.height ? cNow.height - bNow.height : 112;
      bodyBox.style.maxHeight = `${Math.max(56, pos.maxHeight - chromeH)}px`;
      bodyBox.style.overflowY = 'auto';
    }
    pos = measureAndPlace({ width: pos.width, height: pos.maxHeight });
  }
  Object.assign(card.style, { left: `${pos.left}px`, top: `${pos.top}px`, width: `${pos.width}px` });
  const arrow = card.querySelector('.tour-arrow');
  if (arrow) {
    arrow.hidden = pos.placement === 'center';
    arrow.dataset.placement = pos.placement;
    if (pos.arrowLeft != null) arrow.style.setProperty('--arrow-left', `${pos.arrowLeft}px`);
    if (pos.arrowTop != null) arrow.style.setProperty('--arrow-top', `${pos.arrowTop}px`);
  }
}

function getTourSafeBounds(root, vp) {
  const isChap = root?.querySelector('.scene')?.dataset?.page === 'chapter';
  const topR = normRect(root?.querySelector(isChap ? '.folio-top' : '.top-bar')?.getBoundingClientRect?.());
  const dockR = normRect(root?.querySelector(isChap ? '.chapter-dock' : '.trail-dock')?.getBoundingClientRect?.());
  const validTop = topR && topR.height > 0 && topR.bottom > 0 && topR.bottom < vp.height * 0.45;
  const validDock = dockR && dockR.height > 0 && dockR.top > vp.height * 0.5 && dockR.top <= vp.height;
  const top = validTop ? topR.bottom : 0;
  const bottom = validDock ? dockR.top : vp.height;
  return { top, bottom, safeTop: top + 10, safeBottom: bottom - 10 };
}

/**
 * 在进入指定步骤前准备视图状态、叠卡折叠态并滚入安全可视区
 */
export function prepareTourStep(root, uiState, stepIdx, ops = {}) {
  const idx = clamp(Number(stepIdx) || 0, 0, TOUR_STEPS.length - 1);
  uiState.tourStep = idx;
  uiState.tourFeedback = '';
  let changed = false;

  if (uiState.displayMode !== 'full') { uiState.displayMode = 'full'; changed = true; }
  if (idx !== 2 && uiState.page !== 'map') { uiState.page = 'map'; changed = true; }
  if ((idx <= 1 || (idx === 2 && uiState.page === 'map') || idx === 3) && uiState.view !== 'region') {
    uiState.view = 'region';
    uiState.regionId = uiState.activeInfo?.activeMainRow?.regionId || uiState.regionId || 'jin';
    changed = true;
  }
  if (idx === 1) {
    const { groups } = buildVersionGroups(uiState.rows, uiState.companionList, uiState.activeInfo, null);
    const curVer = uiState.activeInfo?.activeMainRow?.version || '';
    const pick = groups.find((g) => g.isStack && g.version === curVer) || groups.find((g) => g.isStack);
    if (pick) {
      uiState.tourStackVersion = pick.version;
      if (uiState.expandedVersions?.has(pick.version)) { uiState.expandedVersions.delete(pick.version); changed = true; }
    }
  } else if (idx === 2 && uiState.page === 'map') {
    const ver = uiState.tourExpandedVersion || uiState.tourStackVersion;
    if (ver && uiState.expandedVersions && !uiState.expandedVersions.has(ver)) { uiState.expandedVersions.add(ver); changed = true; }
  }

  if (changed) ops.renderActiveStageAndPage?.({ animateStage: false });
  const { primaryTarget, vp } = resolveTourHoleRect(root, uiState);
  if (!primaryTarget) return;
  const r = normRect(primaryTarget.getBoundingClientRect?.());
  const { safeTop, safeBottom } = getTourSafeBounds(root, vp);
  const scroller = primaryTarget.closest?.('.rail, .minimal-stage, .folio-scroll');
  const maxTop = scroller ? Math.max(0, (scroller.scrollHeight || 0) - (scroller.clientHeight || 0)) : 0;
  const needSnap = r && ((vp.height <= 500 && r.width > vp.width * 0.5) || (vp.width <= 560 && (r.top < safeTop || r.bottom > safeBottom || Math.max(r.top - safeTop, safeBottom - r.bottom) < 320)));
  if (needSnap && maxTop > 2 && uiState.page === 'map') {
    const curTop = Number(scroller.scrollTop) || 0;
    const snapBottom = clamp(curTop + (r.bottom - safeBottom), 0, maxTop);
    const snapTop = clamp(curTop + (r.top - safeTop), 0, maxTop);
    const spaceAbove = r.top - (snapBottom - curTop) - safeTop;
    const spaceBelow = safeBottom - (r.bottom - (snapTop - curTop));
    scroller.scrollTop = spaceAbove >= spaceBelow ? snapBottom : snapTop;
  } else if (primaryTarget.scrollIntoView && (!r || r.left < 8 || r.right > vp.width - 8 || r.top < safeTop || r.bottom > safeBottom)) {
    primaryTarget.scrollIntoView({ block: 'center', inline: 'center', behavior: ops.isReducedMotion?.() ? 'instant' : 'smooth' });
  }
}

function getStepCopy(root, uiState, stepIdx) {
  if (stepIdx === 2 && uiState?.page === 'chapter') {
    return { title: '章节详情与跳转', body: '这里可以查看本幕梗概、在场人物与剧情记录，底部还能直接跳转场景或章节。', hint: '看完后点「下一步」（或左上返回）带你去看支线' };
  }
  if (stepIdx === 4 && root) {
    const modeBtn = root.querySelector('.top-bar [data-action="toggle-display-mode"]');
    if (modeBtn && !getTargetElementsForStep(root, uiState).includes(modeBtn)) {
      return { ...TOUR_STEPS[4], body: '上方图标可搜索、重看引导或切明暗，下方「简洁」可随时切纯文字树状清单。' };
    }
  }
  return TOUR_STEPS[stepIdx];
}

/**
 * 渲染或原地同步 5 步交互式聚光灯引导层
 */
export function renderSpotlightTour(root, layer, uiState) {
  const doc = root.ownerDocument;
  const stepIdx = clamp(Number(uiState?.tourStep) || 0, 0, TOUR_STEPS.length - 1);
  const copy = getStepCopy(root, uiState, stepIdx);
  const subKey = stepIdx === 2 && uiState?.page === 'chapter' ? 'folio' : copy !== TOUR_STEPS[stepIdx] ? 'util' : 'map';
  const hintText = uiState?.tourFeedback || copy.hint;

  layer.hidden = false;
  layer.classList.remove('is-help-mode');
  layer.setAttribute('aria-label', '交互式使用引导');

  const existingCard = layer.querySelector('.guide-card.is-tour');
  if (existingCard && layer.dataset.tourStep === String(stepIdx) && layer.dataset.tourSub === subKey) {
    const hintEl = existingCard.querySelector('.tour-action-hint');
    if (hintEl && hintEl.textContent !== hintText) hintEl.textContent = hintText;
    syncSpotlightLayout(root, uiState);
    return;
  }

  layer.dataset.tourStep = String(stepIdx);
  layer.dataset.tourSub = subKey;

  const blockers = ['top', 'right', 'bottom', 'left'].map((s) => el(doc, 'div', `tour-blocker tour-blocker-${s}`));
  const ring = el(doc, 'div', 'tour-spotlight-ring'); ring.setAttribute('aria-hidden', 'true');
  const card = el(doc, 'div', 'guide-card is-tour'); card.setAttribute('role', 'dialog'); card.setAttribute('aria-modal', 'false');
  const arrow = el(doc, 'span', 'tour-arrow'); arrow.setAttribute('aria-hidden', 'true');
  const head = el(doc, 'div', 'guide-head');
  const closeX = btn(doc, '×', 'guide-close-icon', 'tour-skip'); closeX.setAttribute('aria-label', '跳过引导');
  head.append(el(doc, 'span', 'guide-kicker', `使用指引 · ${stepIdx + 1} / ${TOUR_STEPS.length}`), closeX);
  const dots = el(doc, 'div', 'guide-steps-dots');
  for (let i = 0; i < TOUR_STEPS.length; i += 1) dots.append(el(doc, 'span', `guide-dot${i === stepIdx ? ' is-active' : ''}`));
  const actions = el(doc, 'div', 'guide-actions');
  const navGroup = el(doc, 'div', 'guide-nav-group');
  const prevBtn = btn(doc, '上一步', 'quiet-btn', 'tour-prev'); prevBtn.disabled = stepIdx === 0;
  navGroup.append(prevBtn, btn(doc, stepIdx === TOUR_STEPS.length - 1 ? '开始使用' : '下一步', 'primary-btn', 'tour-next'));
  actions.append(btn(doc, '跳过', 'quiet-btn guide-skip-btn', 'tour-skip'), navGroup);
  const bodyBox = el(doc, 'div', 'guide-tour-body');
  bodyBox.append(el(doc, 'h3', '', copy.title), el(doc, 'p', '', copy.body), el(doc, 'div', 'tour-action-hint', hintText));
  card.append(arrow, head, bodyBox, dots, actions);
  layer.replaceChildren(createMaskSvg(doc), ...blockers, ring, card);
  syncSpotlightLayout(root, uiState);
}

export function disposeTourRuntime(uiState) {
  if (uiState.tourAdvanceTimer) { clearTimeout(uiState.tourAdvanceTimer); uiState.tourAdvanceTimer = null; }
  if (uiState.tourLayoutTimer) { clearTimeout(uiState.tourLayoutTimer); uiState.tourLayoutTimer = null; }
  uiState.tourWatchers?.dispose();
  uiState.tourWatchers = null;
}

/**
 * 绑定引导期间真实交互捕获、存档误触保护与自动推进监听
 */
export function bindTourRuntime(root, store, uiState, ops) {
  const scheduleTimer = (delayMs, fn) => {
    if (uiState.tourAdvanceTimer) clearTimeout(uiState.tourAdvanceTimer);
    const expectStep = uiState.tourStep;
    uiState.tourAdvanceTimer = setTimeout(() => {
      uiState.tourAdvanceTimer = null;
      if (uiState.tourOpen && uiState.tourStep === expectStep) fn();
    }, delayMs);
  };
  const scheduleAdvance = (delayMs, nextStep, fnBefore) => scheduleTimer(delayMs, () => { fnBefore?.(); ops.goToStep(nextStep); });

  store.listen(root, 'click', (e) => {
    if (!uiState.tourOpen) return;
    const raw = e.target;
    const node = raw?.nodeType === 3 ? raw.parentElement : raw;
    if (!node || node.closest?.('.guide-card')) return;
    if (node.closest?.('.tour-blocker')) { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation?.(); return; }
    const step = Number(uiState.tourStep) || 0;
    if (step === 0 && node.closest?.('.trail-dock .dock-primary-cta, .trail-dock .dock-status')) {
      e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation?.();
      const cta = root.querySelector('.trail-dock .dock-primary-cta');
      cta?.classList?.add('is-tour-ping');
      uiState.tourFeedback = '平时点击就会弹出确认，现在带你看看怎么找章节';
      const hintEl = root.querySelector('.guide-card.is-tour .tour-action-hint');
      if (hintEl) hintEl.textContent = uiState.tourFeedback;
      scheduleAdvance(260, 1, () => cta?.classList?.remove('is-tour-ping'));
    } else if (step === 1 && node.closest?.('.tile.version-stack')) {
      uiState.tourExpandedVersion = node.closest('.tile.version-stack')?.dataset?.version || uiState.tourStackVersion;
      scheduleAdvance(260, 2);
    } else if (step === 2) {
      if (uiState.page === 'map' && node.closest?.('.version-group-expanded .tile.chapter, .column .tile.chapter')) scheduleTimer(80, () => ops.syncTourView());
      else if (uiState.page === 'chapter' && node.closest?.('.folio-back')) scheduleAdvance(200, 3);
    } else if (step === 3 && node.closest?.('.top-bar [data-action="open-companions"]')) scheduleAdvance(260, 4);
  }, true);
  store.add(() => disposeTourRuntime(uiState));
}

export function refreshTourWatchers(root, uiState) {
  uiState.tourWatchers?.dispose();
  uiState.tourWatchers = null;
  if (!uiState.tourOpen) return;
  const watchers = new DisposableStore();
  const hostWin = root?.ownerDocument?.defaultView;
  const onMove = () => syncSpotlightLayout(root, uiState);
  watchers.listen(hostWin, 'resize', onMove, { passive: true });
  watchers.listen(root, 'scroll', onMove, { passive: true, capture: true });
  if (hostWin?.ResizeObserver) {
    const ro = new hostWin.ResizeObserver(onMove);
    const scene = root.querySelector('.scene');
    if (scene) ro.observe(scene);
    watchers.add(() => ro.disconnect());
  }
  uiState.tourWatchers = watchers;
  if (uiState.tourLayoutTimer) clearTimeout(uiState.tourLayoutTimer);
  uiState.tourLayoutTimer = setTimeout(() => { uiState.tourLayoutTimer = null; if (uiState.tourOpen) syncSpotlightLayout(root, uiState); }, 280);
}
