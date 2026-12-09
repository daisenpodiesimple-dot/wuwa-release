/**
 * @file tour-geometry.js
 * @description 5 步交互式聚光灯引导的几何避障算法、目标元素探测与安全区矩形计算
 */

export const TOUR_STEPS = [
  { title: '底部进度与主线操作栏', body: '底栏会持续显示当前章节与进度，右侧按钮可直接推进下一幕、进入后日谈、跳转章节或定位当前位置。', hint: '点「下一步」继续了解' },
  { title: '主线叠卡与多幕展开', body: '同一版本的多幕剧情默认叠在主线轴上，点击叠卡可在正下方展开全部幕次，再次点击即可收起。', hint: '点「下一步」继续了解' },
  { title: '章节详情与支线分支', body: '点击任意一幕可打开详情查看梗概、在场人物与跳转；主线下方顺着分支线挂出对应版本解锁的支线。', hint: '点「下一步」继续了解' },
  { title: '支线集中管理列表', body: '顶栏「支线」收纳全部角色支线与版本支线，接取时自动暂存主线进度，完成后自动返回主线。', hint: '点「下一步」继续了解' },
  { title: '简洁模式与快捷工具', body: '右上角可切换纯文字「简洁模式」、按角色或版本号搜索章节、切换明暗主题，或随时重看本引导。', hint: '点「开始使用」结束引导' },
];

export const clamp = (val, min, max) => Math.max(min, Math.min(max, val));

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

export function getViewportSize(root) {
  const win = root?.ownerDocument?.defaultView;
  const docEl = root?.ownerDocument?.documentElement;
  const scene = root?.querySelector('.scene');
  return {
    width: Math.max(320, Number(win?.innerWidth) || Number(docEl?.clientWidth) || Number(scene?.clientWidth) || 1280),
    height: Math.max(240, Number(win?.innerHeight) || Number(docEl?.clientHeight) || Number(scene?.clientHeight) || 720),
  };
}

export function normRect(r) {
  if (!r) return null;
  const left = Number(r.left) || 0;
  const top = Number(r.top) || 0;
  const width = Math.max(0, Number(r.width) || 0);
  const height = Math.max(0, Number(r.height) || 0);
  return { left, top, width, height, right: r.right ?? left + width, bottom: r.bottom ?? top + height };
}

export function getTargetElementsForStep(root, uiState) {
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

export function resolveTourHoleRect(root, uiState) {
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

export function getTourSafeBounds(root, vp) {
  const isChap = root?.querySelector('.scene')?.dataset?.page === 'chapter';
  const topR = normRect(root?.querySelector(isChap ? '.folio-top' : '.top-bar')?.getBoundingClientRect?.());
  const dockR = normRect(root?.querySelector(isChap ? '.chapter-dock' : '.trail-dock')?.getBoundingClientRect?.());
  const validTop = topR && topR.height > 0 && topR.bottom > 0 && topR.bottom < vp.height * 0.45;
  const validDock = dockR && dockR.height > 0 && dockR.top > vp.height * 0.5 && dockR.top <= vp.height;
  const top = validTop ? topR.bottom : 0;
  const bottom = validDock ? dockR.top : vp.height;
  return { top, bottom, safeTop: top + 10, safeBottom: bottom - 10 };
}
