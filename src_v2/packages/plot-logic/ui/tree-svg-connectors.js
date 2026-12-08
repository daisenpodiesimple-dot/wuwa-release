/**
 * @file tree-svg-connectors.js
 * @description Atlas 平滑 Catmull-Rom 声波曲线 SVG、Route 银白圆角分支肘线与官方声波/星标矢量工厂
 */

import { bindAtlasWaveConnectors, catmullRomToBezierPath } from './atlas-wave-svg.js';
export { bindAtlasWaveConnectors, catmullRomToBezierPath };

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgEl(doc, tag, attrs = {}) {
  const node = doc.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v != null) node.setAttribute(k, String(v));
  }
  return node;
}

function prependNode(parent, child) {
  if (!parent || !child) return;
  if (typeof parent.prepend === 'function') parent.prepend(child);
  else if (typeof parent.insertBefore === 'function') parent.insertBefore(child, parent.firstChild || null);
  else parent.appendChild?.(child);
}

function isConnectorNode(node) {
  return Boolean(
    node?.classList?.contains?.('route-branch-svg')
    || node?.classList?.contains?.('atlas-wave-svg')
    || node?.classList?.contains?.('route-tree-svg')
    || node?.closest?.('.route-branch-svg, .atlas-wave-svg, .route-tree-svg')
  );
}

const fmt = (num) => Number(num || 0).toFixed(2);

/**
 * 生成 Atlas 圆环内的三星声痕（+++）矢量图标
 * @param {Document} doc
 * @returns {SVGSVGElement}
 */
export function makeAtlasOrbStarsSvg(doc) {
  const svg = svgEl(doc, 'svg', { class: 'orb-stars-svg', viewBox: '0 0 24 24', 'aria-hidden': 'true' });
  svg.append(
    svgEl(doc, 'path', { d: 'M12 4.6 L13.45 10.55 L19.4 12 L13.45 13.45 L12 19.4 L10.55 13.45 L4.6 12 L10.55 10.55 Z', fill: 'currentColor' }),
    svgEl(doc, 'path', { d: 'M5.2 8.9 L5.95 11.25 L8.3 12 L5.95 12.75 L5.2 15.1 L4.45 12.75 L2.1 12 L4.45 11.25 Z', fill: 'currentColor', opacity: '0.88' }),
    svgEl(doc, 'path', { d: 'M18.8 8.9 L19.55 11.25 L21.9 12 L19.55 12.75 L18.8 15.1 L18.05 12.75 L15.7 12 L18.05 11.25 Z', fill: 'currentColor', opacity: '0.88' })
  );
  return svg;
}

/**
 * 生成主线铭牌金色星环图标
 * @param {Document} doc
 * @returns {SVGSVGElement}
 */
export function makeMainlineNodeIcon(doc) {
  const svg = svgEl(doc, 'svg', { class: 'node-icon-svg is-mainline', viewBox: '0 0 20 20', 'aria-hidden': 'true' });
  svg.append(
    svgEl(doc, 'circle', { cx: 10, cy: 10, r: 7.4, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.35 }),
    svgEl(doc, 'path', { d: 'M10 4.6 L11.35 8.65 L15.4 10 L11.35 11.35 L10 15.4 L8.65 11.35 L4.6 10 L8.65 8.65 Z', fill: 'currentColor' })
  );
  return svg;
}

/**
 * 生成支线铭牌银白双菱共鸣图标
 * @param {Document} doc
 * @param {'character' | 'side' | string} [questType='side']
 * @returns {SVGSVGElement}
 */
export function makeSideQuestNodeIcon(doc, questType = 'side') {
  const svg = svgEl(doc, 'svg', { class: 'node-icon-svg is-side', viewBox: '0 0 20 20', 'data-quest-type': questType || 'side', 'aria-hidden': 'true' });
  svg.append(
    svgEl(doc, 'circle', { cx: 10, cy: 10, r: 7.2, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.2, opacity: '0.86' }),
    svgEl(doc, 'path', { d: 'M10 5.3 L13.5 10 L10 14.7 L6.5 10 Z', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.3 }),
    svgEl(doc, 'circle', { cx: 10, cy: 10, r: 1.55, fill: 'currentColor' })
  );
  return svg;
}

/**
 * 生成主线/支线卡片左右声波脉冲接头（—|||—）
 * @param {Document} doc
 * @param {'left' | 'right'} [side='left']
 * @param {'gold' | 'silver'} [tone='gold']
 * @returns {SVGSVGElement}
 */
export function createMainlineWaveformSvg(doc, side = 'left', tone = 'gold') {
  const dir = side === 'right' ? 'right' : 'left';
  const palette = tone === 'silver' ? 'silver' : 'gold';
  const svg = svgEl(doc, 'svg', { class: `spine-pulse-svg is-${dir} is-${palette}`, viewBox: '0 0 34 16', width: 34, height: 16, 'aria-hidden': 'true' });
  svg.append(svgEl(doc, 'line', { class: 'pulse-axis', x1: 0, y1: 8, x2: 34, y2: 8, stroke: 'currentColor', 'stroke-width': 1.25, opacity: '0.72' }));
  const bars = dir === 'right' ? [[9, 3], [12.5, 7], [16.5, 13], [20.5, 8], [24, 4]] : [[10, 4], [13.5, 8], [17.5, 13], [21.5, 7], [25, 3]];
  for (const [x, h] of bars) {
    svg.append(svgEl(doc, 'line', { class: 'pulse-bar', x1: x, y1: fmt(8 - h / 2), x2: x, y2: fmt(8 + h / 2), stroke: 'currentColor', 'stroke-width': 1.5, 'stroke-linecap': 'round' }));
  }
  return svg;
}

/**
 * 声波脉冲工厂兼容别名（供跨车道统一调用）
 * @param {Document} doc
 * @param {'gold-left' | 'gold-right' | 'silver-left' | 'silver-right'} [variant='gold-left']
 * @returns {SVGSVGElement}
 */
export function makeSpinePulseSvg(doc, variant = 'gold-left') {
  const raw = String(variant || 'gold-left');
  return createMainlineWaveformSvg(doc, raw.includes('right') ? 'right' : 'left', raw.includes('silver') ? 'silver' : 'gold');
}

function resolveBranchStateCls(node) {
  if (node.classList.contains('is-state-done')) return 'done';
  if (node.classList.contains('is-state-current')) return 'current';
  if (node.classList.contains('is-state-future')) return 'future';
  return 'available';
}

function resolveGroupBranchTone(targets, col) {
  const real = targets.filter((t) => t.state !== 'more');
  if (col?.classList?.contains?.('is-state-future') || (real.length > 0 && real.every((t) => t.state === 'future'))) return 'future';
  if (real.some((t) => t.state === 'current')) return 'current';
  return 'active';
}

function buildRouteAnchorSvgPaths(doc, svg, col, spineClientY, idxFallback) {
  const branchNodes = [...col.querySelectorAll('.branch-node, .tile.branch-node')].filter((n) => !n.hidden && !n.closest?.('[hidden]'));
  const moreBtn = col.querySelector('.branch-more-btn');
  const colRect = col.getBoundingClientRect?.() || { left: 0, top: 0, width: 0, height: 0 };

  const rawTargets = branchNodes.map((node) => {
    const targetEl = node.querySelector('.node-plate') || node.querySelector('.caption') || node;
    const r = targetEl.getBoundingClientRect?.() || { left: 0, top: 0, width: 0, height: 0 };
    return { w: r.width || 0, x: (r.left || 0) - (colRect.left || 0), y: (r.top || 0) - (colRect.top || 0) + (r.height || 0) / 2, state: resolveBranchStateCls(node) };
  });
  if (moreBtn && !moreBtn.hidden) {
    const mr = moreBtn.getBoundingClientRect?.() || { left: 0, top: 0, width: 0, height: 0 };
    rawTargets.push({ w: mr.width || 0, x: (mr.left || 0) - (colRect.left || 0), y: (mr.top || 0) - (colRect.top || 0) + (mr.height || 0) / 2, state: 'more' });
  }

  const isMock = !colRect.width || !colRect.height || rawTargets.every((t) => !t.w) || (rawTargets.length >= 2 && new Set(rawTargets.map((t) => Math.round(t.y))).size < 2);
  const localSpineY = isMock ? 128 : spineClientY != null ? Math.max(16, spineClientY - colRect.top) : Math.max(24, colRect.height * 0.25);
  const minTargetX = rawTargets.length ? Math.min(...rawTargets.map((t) => Math.max(30, t.x))) : 48;
  const trunkX = isMock ? 22 : Math.max(14, Math.min(28, minTargetX - 24));
  const r = Math.min(14, Math.max(8, (trunkX - 4) * 0.75));
  const w = isMock ? 270 + (idxFallback % 2) * 10 : Math.max(1, colRect.width);

  const nodesBox = !isMock ? col.querySelector('.branch-nodes') : null;
  const nodesRect = nodesBox?.getBoundingClientRect?.();
  const hasNodesClip = Boolean(nodesRect && nodesRect.height > 0);
  const isScrollable = Boolean(nodesBox && nodesBox.scrollHeight > nodesBox.clientHeight + 1);
  const clipTop = hasNodesClip ? Math.max(localSpineY + r, nodesRect.top - colRect.top) : localSpineY + r;
  const nodesBottom = hasNodesClip ? (nodesRect.bottom ?? (nodesRect.top + nodesRect.height)) : 0;
  const clipBottom = hasNodesClip ? Math.min(colRect.height, nodesBottom - colRect.top) : colRect.height;

  const targets = isMock
    ? rawTargets.map((t, idx) => ({ x: 52, y: localSpineY + 86 + idx * 136, state: t.state }))
    : rawTargets
        .map((t) => ({ x: Math.max(30, t.x), y: isScrollable && hasNodesClip ? t.y : Math.max(localSpineY + 24, t.y), state: t.state }))
        .filter((t) => !isScrollable || !hasNodesClip || (clipBottom >= clipTop && t.y >= clipTop - 1 && t.y <= clipBottom + 1));
  const h = isMock ? Math.max(360, localSpineY + 120 + targets.length * 136) : Math.max(1, colRect.height);

  svg.setAttribute('viewBox', `0 0 ${fmt(w)} ${fmt(h)}`);
  svg.style.width = `${Math.round(w)}px`;
  svg.style.height = `${Math.round(h)}px`;

  const out = [svgEl(doc, 'line', { class: 'route-spine-bridge', x1: 0, y1: fmt(localSpineY), x2: fmt(w), y2: fmt(localSpineY) })];
  if (targets.length > 0) {
    const groupTone = resolveGroupBranchTone(targets, col);
    const toneCls = groupTone === 'future' ? ' is-future' : '';
    const rawMaxY = Math.max(...targets.map((t) => t.y));
    const maxY = isScrollable && hasNodesClip ? Math.min(clipBottom, rawMaxY) : rawMaxY;
    const cornerEndY = Math.min(maxY, localSpineY + r);
    const trunkD = `M 2 ${fmt(localSpineY)} L ${fmt(Math.max(2, trunkX - r))} ${fmt(localSpineY)} Q ${fmt(trunkX)} ${fmt(localSpineY)} ${fmt(trunkX)} ${fmt(cornerEndY)} L ${fmt(trunkX)} ${fmt(Math.max(cornerEndY, maxY - r))}`;
    const branchGroup = svgEl(doc, 'g', { class: `route-branch-group is-${groupTone}` });
    branchGroup.append(
      svgEl(doc, 'circle', { class: `route-branch-dot${toneCls}`, cx: 3, cy: fmt(localSpineY), r: 2.8 }),
      svgEl(doc, 'path', { class: `route-branch-trunk${toneCls}`, d: trunkD })
    );

    const elbowNodes = [];
    for (const target of targets) {
      const ty = isScrollable && hasNodesClip ? Math.max(clipTop, Math.min(clipBottom, target.y)) : target.y;
      const bendY = Math.max(localSpineY + r, ty - r);
      const bendX = Math.min(target.x, trunkX + r);
      const elbowCls = groupTone === 'future' ? 'future' : target.state === 'current' ? 'current' : target.state === 'more' ? 'more' : 'unified';
      elbowNodes.push(svgEl(doc, 'path', { class: `route-branch-elbow is-${elbowCls}`, d: `M ${fmt(trunkX)} ${fmt(bendY)} Q ${fmt(trunkX)} ${fmt(ty)} ${fmt(bendX)} ${fmt(ty)} L ${fmt(target.x)} ${fmt(ty)}` }));
      if (target.state !== 'more' && target.x - trunkX >= 18) {
        const px = target.x - 12;
        for (const [dx, hh] of [[0, 3], [4, 7], [8, 4]]) {
          elbowNodes.push(svgEl(doc, 'line', { class: `route-branch-pulse${toneCls}`, x1: fmt(px + dx), y1: fmt(ty - hh / 2), x2: fmt(px + dx), y2: fmt(ty + hh / 2) }));
        }
      }
    }
    if (isScrollable && hasNodesClip && clipBottom > clipTop) {
      const clipId = `wuwa-branch-clip-${idxFallback}`;
      const defs = svgEl(doc, 'defs');
      const clip = svgEl(doc, 'clipPath', { id: clipId });
      clip.append(svgEl(doc, 'rect', { x: 0, y: fmt(clipTop - 2), width: fmt(w), height: fmt(Math.max(0, clipBottom - clipTop + 4)) }));
      defs.append(clip);
      const clipGroup = svgEl(doc, 'g', { 'clip-path': `url(#${clipId})` });
      clipGroup.append(...elbowNodes);
      out.push(defs);
      branchGroup.append(clipGroup);
    } else {
      branchGroup.append(...elbowNodes);
    }
    out.push(branchGroup);
  }
  svg.replaceChildren(...out);
}

function buildMobileBranchSvgPaths(doc, svg, col) {
  const nodesBox = col.querySelector('.branch-nodes');
  if (!nodesBox) { svg.replaceChildren(); return; }
  const items = [...nodesBox.querySelectorAll(':scope > .branch-node, :scope > .branch-more-btn')].filter((n) => !n.hidden);
  const colRect = col.getBoundingClientRect?.() || { left: 0, top: 0, width: 0, height: 0 };
  if (!items.length || !colRect.width || !colRect.height) { svg.replaceChildren(); return; }

  const spineX = col.closest?.('.version-group-expanded') ? 5 : 13;
  const targets = items.map((el) => {
    const r = el.getBoundingClientRect();
    return {
      x: Math.max(spineX + 18, r.left - colRect.left),
      y: r.top - colRect.top + r.height / 2,
      state: el.classList.contains('branch-more-btn') ? 'more' : resolveBranchStateCls(el),
    };
  });
  const minX = Math.min(...targets.map((t) => t.x));
  const trunkX = Math.max(spineX + 10, Math.min(minX - 10, spineX + 14));
  const r = Math.min(8, Math.max(5, Math.min(trunkX - spineX - 2, minX - trunkX - 2)));
  const startY = -5;
  const lastY = targets[targets.length - 1].y;

  svg.setAttribute('viewBox', `0 0 ${fmt(colRect.width)} ${fmt(colRect.height)}`);
  svg.style.width = `${Math.round(colRect.width)}px`;
  svg.style.height = `${Math.round(colRect.height)}px`;

  const groupTone = resolveGroupBranchTone(targets, col);
  const toneCls = groupTone === 'future' ? ' is-future' : '';
  const trunkD = `M ${fmt(spineX)} ${fmt(startY)} L ${fmt(trunkX - r)} ${fmt(startY)} Q ${fmt(trunkX)} ${fmt(startY)} ${fmt(trunkX)} ${fmt(startY + r)} L ${fmt(trunkX)} ${fmt(Math.max(startY + r, lastY - r))}`;
  const branchGroup = svgEl(doc, 'g', { class: `route-branch-group is-${groupTone}` });
  branchGroup.append(
    svgEl(doc, 'circle', { class: `route-branch-dot${toneCls}`, cx: fmt(spineX), cy: fmt(startY), r: 2.5 }),
    svgEl(doc, 'path', { class: `route-branch-trunk${toneCls}`, d: trunkD })
  );
  for (const t of targets) {
    const bendY = Math.max(startY + r, t.y - r);
    const bendX = Math.min(t.x, trunkX + r);
    const elbowCls = groupTone === 'future' ? 'future' : t.state === 'current' ? 'current' : t.state === 'more' ? 'more' : 'unified';
    branchGroup.append(svgEl(doc, 'path', {
      class: `route-branch-elbow is-${elbowCls}`,
      d: `M ${fmt(trunkX)} ${fmt(bendY)} Q ${fmt(trunkX)} ${fmt(t.y)} ${fmt(bendX)} ${fmt(t.y)} L ${fmt(t.x + 1)} ${fmt(t.y)}`,
    }));
  }
  svg.replaceChildren(branchGroup);
}

/**
 * 桌面端与移动端测算 .branch-anchor-col 支线坐标并绘制连续圆角 SVG 贝塞尔肘线
 */
export function bindRouteTreeConnectors(rail, hostWin, disposables) {
  if (!rail) return () => {};
  const doc = rail.ownerDocument;
  const compactQuery = hostWin?.matchMedia?.('(max-width: 760px), (max-height: 500px)') || null;
  let rafId = 0;
  let isMutating = false;
  let mutObs = null;

  const isCompact = () => Boolean(compactQuery?.matches || hostWin?.getComputedStyle?.(rail)?.flexDirection === 'column');
  const boundScrollers = new Set();
  const scrollCleanups = [];

  const bindBranchScrollers = () => {
    rail.querySelectorAll('.branch-nodes').forEach((box) => {
      if (!box || boundScrollers.has(box)) return;
      boundScrollers.add(box);
      const onScroll = () => schedule();
      if (typeof disposables?.listen === 'function') {
        disposables.listen(box, 'scroll', onScroll, { passive: true });
      } else if (typeof box.addEventListener === 'function') {
        box.addEventListener('scroll', onScroll, { passive: true });
        scrollCleanups.push(() => box.removeEventListener?.('scroll', onScroll, { passive: true }));
      }
    });
  };

  const redraw = () => {
    rafId = 0;
    if (isMutating) return;
    isMutating = true;
    try {
      bindBranchScrollers();
      const anchors = [...rail.querySelectorAll('.branch-anchor-col, .branch-cluster')];
      if (anchors.length === 0) return;
      if (isCompact()) {
        anchors.forEach((col) => {
          let svg = [...(col.children || [])].find((c) => c.classList?.contains?.('route-branch-svg')) || col.querySelector('.route-branch-svg');
          if (!svg) {
            svg = svgEl(doc, 'svg', { class: 'route-branch-svg', 'aria-hidden': 'true' });
            prependNode(col, svg);
          }
          buildMobileBranchSvgPaths(doc, svg, col);
        });
        return;
      }
      const spineRef = rail.querySelector('.spine-bar, .mainline-spine, .column .node-plate, .act-subcol .node-plate, .expanded-anchor-plate .node-plate');
      const spineRect = spineRef?.getBoundingClientRect?.();
      const spineClientY = spineRect && spineRect.height > 0 ? spineRect.top + spineRect.height / 2 : null;

      anchors.forEach((col, idx) => {
        let svg = [...(col.children || [])].find((c) => c.classList?.contains?.('route-branch-svg')) || col.querySelector('.route-branch-svg');
        if (!svg) {
          svg = svgEl(doc, 'svg', { class: 'route-branch-svg', 'aria-hidden': 'true' });
          prependNode(col, svg);
        }
        buildRouteAnchorSvgPaths(doc, svg, col, spineClientY, idx);
      });
    } finally {
      mutObs?.takeRecords?.();
      isMutating = false;
    }
  };

  const schedule = () => {
    if (!isMutating && !rafId && hostWin?.requestAnimationFrame) rafId = hostWin.requestAnimationFrame(redraw);
  };
  redraw();
  schedule();

  const RO = hostWin?.ResizeObserver;
  const resizeObs = RO ? new RO(schedule) : null;
  if (resizeObs) {
    resizeObs.observe(rail);
    rail.querySelectorAll('.branch-anchor-col, .branch-cluster, .branch-nodes, .branch-node, .version-group-expanded').forEach((n) => resizeObs.observe(n));
  }
  const MO = hostWin?.MutationObserver;
  mutObs = MO ? new MO((records) => {
    if (isMutating) return;
    const relevant = !Array.isArray(records) || records.some((rec) => {
      if (isConnectorNode(rec?.target)) return false;
      const touched = [...(rec?.addedNodes || []), ...(rec?.removedNodes || [])];
      if (touched.length > 0 && touched.every(isConnectorNode)) return false;
      return true;
    });
    if (relevant) schedule();
  }) : null;
  mutObs?.observe?.(rail, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'class', 'data-expanded', 'aria-expanded'] });
  if (typeof compactQuery?.addEventListener === 'function' && typeof compactQuery?.removeEventListener === 'function') {
    disposables?.listen?.(compactQuery, 'change', schedule);
  }
  doc.fonts?.ready?.then?.(schedule)?.catch?.(() => {});

  const cleanup = () => {
    if (rafId && hostWin?.cancelAnimationFrame) hostWin.cancelAnimationFrame(rafId);
    resizeObs?.disconnect?.();
    mutObs?.disconnect?.();
    scrollCleanups.splice(0).forEach((fn) => fn());
    boundScrollers.clear();
    rail.querySelectorAll('.route-branch-svg').forEach((s) => s.remove());
  };
  disposables?.add?.(cleanup);
  return cleanup;
}

export const bindBranchTreeConnectors = bindRouteTreeConnectors;
