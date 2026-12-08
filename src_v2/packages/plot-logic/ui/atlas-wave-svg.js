/**
 * @file atlas-wave-svg.js
 * @description Atlas 总览轻量矢量液态海浪 + 水滴波纹 SVG（零大图重绘、零卡顿）
 */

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

const fmt = (num) => Number(num || 0).toFixed(2);

/**
 * 将点集转换为严格穿过每个控制点的平滑 Catmull-Rom 三次贝塞尔路径
 * @param {Array<{ x: number, y: number }>} points
 * @returns {string}
 */
export function catmullRomToBezierPath(points) {
  if (!Array.isArray(points) || points.length === 0) return '';
  if (points.length === 1) return `M ${fmt(points[0].x)} ${fmt(points[0].y)}`;
  if (points.length === 2) return `M ${fmt(points[0].x)} ${fmt(points[0].y)} L ${fmt(points[1].x)} ${fmt(points[1].y)}`;

  const parts = [`M ${fmt(points[0].x)} ${fmt(points[0].y)}`];
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    parts.push(`C ${fmt(cp1x)} ${fmt(cp1y)}, ${fmt(cp2x)} ${fmt(cp2y)}, ${fmt(p2.x)} ${fmt(p2.y)}`);
  }
  return parts.join(' ');
}

function addGradStops(doc, grad, stops) {
  stops.forEach(([offset, color, opacity]) => grad.append(svgEl(doc, 'stop', { offset, 'stop-color': color, 'stop-opacity': opacity })));
}

function buildClosedRibbonPath(topPts, botPts) {
  if (topPts.length < 2 || botPts.length < 2) return '';
  const topD = catmullRomToBezierPath(topPts);
  const revBot = [...botPts].reverse();
  const botD = catmullRomToBezierPath(revBot).replace(/^M\s+[^\s]+\s+[^\s]+/, `L ${fmt(revBot[0].x)} ${fmt(revBot[0].y)}`);
  return `${topD} ${botD} Z`;
}

function buildWaveSvgShell(doc) {
  const svg = svgEl(doc, 'svg', { class: 'atlas-wave-svg', 'aria-hidden': 'true' });
  const defs = svgEl(doc, 'defs');

  const mistGrad = svgEl(doc, 'linearGradient', { id: 'wuwa-atlas-mist-grad', x1: '0%', y1: '0%', x2: '100%', y2: '0%' });
  addGradStops(doc, mistGrad, [['0%', '#7ec0e8', 0], ['12%', '#88c6eb', 0.22], ['40%', '#b5dfec', 0.3], ['68%', '#ead09e', 0.24], ['88%', '#9dc6e8', 0.2], ['100%', '#82bce0', 0]]);

  const ribbonGrad = svgEl(doc, 'linearGradient', { id: 'wuwa-atlas-ribbon-grad', x1: '0%', y1: '0%', x2: '100%', y2: '0%' });
  addGradStops(doc, ribbonGrad, [['0%', '#86c6ee', 0], ['10%', '#98d6f6', 0.26], ['32%', '#d2eef8', 0.34], ['54%', '#f2d9a4', 0.32], ['78%', '#a6d8ef', 0.3], ['92%', '#9eb8ec', 0.22], ['100%', '#86c6ee', 0]]);

  const crestGrad = svgEl(doc, 'linearGradient', { id: 'wuwa-atlas-crest-grad', x1: '0%', y1: '0%', x2: '100%', y2: '0%' });
  addGradStops(doc, crestGrad, [['0%', '#a8daf6', 0], ['8%', '#d2effc', 0.85], ['34%', '#ffffff', 0.96], ['58%', '#f9e3b2', 0.94], ['82%', '#c8ecfa', 0.9], ['94%', '#b4d6f4', 0.72], ['100%', '#a8daf6', 0]]);

  const rippleGrad = svgEl(doc, 'linearGradient', { id: 'wuwa-atlas-ripple-grad', x1: '0%', y1: '0%', x2: '100%', y2: '0%' });
  addGradStops(doc, rippleGrad, [['0%', '#98d2f2', 0], ['12%', '#bce6fa', 0.78], ['50%', '#f4dca8', 0.82], ['86%', '#bce4f6', 0.72], ['100%', '#98d2f2', 0]]);

  const dropGrad = svgEl(doc, 'linearGradient', { id: 'wuwa-atlas-drop-grad', x1: '20%', y1: '0%', x2: '80%', y2: '100%' });
  addGradStops(doc, dropGrad, [['0%', '#ffffff', 0.88], ['55%', '#bce6fa', 0.52], ['100%', '#88c4e8', 0.22]]);

  const mistBlur = svgEl(doc, 'filter', { id: 'wuwa-atlas-mist-blur', x: '-12%', y: '-120%', width: '124%', height: '340%' });
  mistBlur.append(svgEl(doc, 'feGaussianBlur', { stdDeviation: 22 }));

  const bandBlur = svgEl(doc, 'filter', { id: 'wuwa-atlas-band-blur', x: '-10%', y: '-100%', width: '120%', height: '300%' });
  bandBlur.append(svgEl(doc, 'feGaussianBlur', { stdDeviation: 11 }));

  defs.append(mistGrad, ribbonGrad, crestGrad, rippleGrad, dropGrad, mistBlur, bandBlur);
  svg.append(
    defs,
    svgEl(doc, 'path', { class: 'atlas-wave-mist', filter: 'url(#wuwa-atlas-mist-blur)' }),
    svgEl(doc, 'path', { class: 'atlas-wave-ribbon', filter: 'url(#wuwa-atlas-band-blur)' }),
    svgEl(doc, 'path', { class: 'atlas-wave-ripple-b' }),
    svgEl(doc, 'path', { class: 'atlas-wave-ripple-a' }),
    svgEl(doc, 'path', { class: 'atlas-wave-crest-glow' }),
    svgEl(doc, 'path', { class: 'atlas-wave-crest' }),
    svgEl(doc, 'g', { class: 'atlas-wave-accents' })
  );
  return svg;
}

/**
 * 动态实测每个 .territory .orb 中心点并生成轻量液态海浪 + 水滴波纹 SVG
 */
export function bindAtlasWaveConnectors(rail, hostWin, disposables) {
  if (!rail) return () => {};
  const doc = rail.ownerDocument;
  const territories = [...rail.querySelectorAll('.territory')];
  if (territories.length === 0) return () => {};

  rail.querySelector('.atlas-wave-svg')?.remove?.();
  const svg = buildWaveSvgShell(doc);
  prependNode(rail, svg);

  const mistPath = svg.querySelector('.atlas-wave-mist');
  const ribbonPath = svg.querySelector('.atlas-wave-ribbon');
  const rippleAPath = svg.querySelector('.atlas-wave-ripple-a');
  const rippleBPath = svg.querySelector('.atlas-wave-ripple-b');
  const crestGlowPath = svg.querySelector('.atlas-wave-crest-glow');
  const crestPath = svg.querySelector('.atlas-wave-crest');
  const accentsGroup = svg.querySelector('.atlas-wave-accents');
  let rafId = 0;

  const redraw = () => {
    rafId = 0;
    const railRect = rail.getBoundingClientRect?.() || { left: 0, top: 0, width: 0, height: 0 };
    const orbPoints = territories.map((t) => {
      const orb = t.querySelector('.orb') || t;
      const r = orb.getBoundingClientRect?.() || { left: 0, top: 0, width: 0, height: 0 };
      return {
        w: r.width || 0,
        x: (r.left || 0) - (railRect.left || 0) + (rail.scrollLeft || 0) + (r.width || 0) / 2,
        y: (r.top || 0) - (railRect.top || 0) + (rail.scrollTop || 0) + (r.height || 0) / 2,
      };
    });

    const isMock = !railRect.width || orbPoints.every((p) => !p.w) || (orbPoints.length >= 2 && new Set(orbPoints.map((p) => Math.round(p.x))).size < 2);
    const dys = [0, 38, -12, 28];
    const pts = isMock ? territories.map((_, i) => ({ x: 160 + i * 280, y: 120 + dys[i % 4] })) : orbPoints.map(({ x, y }) => ({ x, y }));
    const totalW = isMock ? Math.max(rail.scrollWidth || 0, 320 + (territories.length - 1) * 280) : Math.max(rail.scrollWidth || 0, railRect.width || 0, (pts[pts.length - 1]?.x || 0) + 120);
    const totalH = isMock ? Math.max(rail.scrollHeight || 0, 320) : Math.max(rail.scrollHeight || 0, railRect.height || 0, Math.max(...pts.map((p) => p.y)) + 80);

    svg.setAttribute('viewBox', `0 0 ${fmt(totalW)} ${fmt(totalH)}`);
    svg.style.width = `${Math.round(totalW)}px`;
    svg.style.height = `${Math.round(totalH)}px`;

    // 构造海浪主脊控制点：左右自然延展并在节点间加入轻柔浪峰起伏
    const wavePts = [{ x: -24, y: pts[0].y + 18 }];
    pts.forEach((p, idx) => {
      if (idx > 0) {
        const prev = pts[idx - 1];
        const midX = (prev.x + p.x) / 2;
        const swell = idx % 2 === 1 ? -16 : 14;
        wavePts.push({ x: midX, y: (prev.y + p.y) / 2 + swell });
      }
      wavePts.push({ x: p.x, y: p.y });
    });
    wavePts.push({ x: totalW + 24, y: pts[pts.length - 1].y - 14 });

    const crestD = catmullRomToBezierPath(wavePts);
    const ribbonBot = wavePts.map((p, i) => ({ x: p.x, y: p.y + (i % 2 === 0 ? 22 : 34) }));
    const mistTop = wavePts.map((p, i) => ({ x: p.x, y: p.y - (i % 2 === 0 ? 10 : 18) }));
    const mistBot = wavePts.map((p, i) => ({ x: p.x, y: p.y + (i % 2 === 0 ? 44 : 58) }));
    const rippleA = catmullRomToBezierPath(wavePts.map((p, i) => ({ x: p.x, y: p.y + (i % 2 === 0 ? 10 : -8) })));
    const rippleB = catmullRomToBezierPath(wavePts.map((p, i) => ({ x: p.x, y: p.y + (i % 2 === 0 ? 20 : 12) })));

    mistPath?.setAttribute('d', buildClosedRibbonPath(mistTop, mistBot));
    ribbonPath?.setAttribute('d', buildClosedRibbonPath(wavePts, ribbonBot));
    rippleAPath?.setAttribute('d', rippleA);
    rippleBPath?.setAttribute('d', rippleB);
    crestGlowPath?.setAttribute('d', crestD);
    crestPath?.setAttribute('d', crestD);

    // 节点水波同心椭圆环 + 浪尖水滴 & 晶莹水珠
    const accents = [];
    pts.forEach((p) => {
      accents.push(
        svgEl(doc, 'ellipse', { class: 'atlas-wave-node-ring', cx: fmt(p.x), cy: fmt(p.y + 3), rx: 28, ry: 9.5 }),
        svgEl(doc, 'ellipse', { class: 'atlas-wave-node-ring is-outer', cx: fmt(p.x), cy: fmt(p.y + 4), rx: 44, ry: 14.5 })
      );
    });
    for (let i = 1; i < wavePts.length - 1; i += 2) {
      const p = wavePts[i];
      const scale = i % 4 === 1 ? 1.05 : 0.82;
      const tilt = i % 4 === 1 ? -14 : 16;
      const dy = i % 4 === 1 ? -13 : 17;
      accents.push(
        svgEl(doc, 'path', {
          class: 'atlas-wave-droplet',
          d: 'M 0 -5.6 C 2.3 -1.8 3.8 1 3.8 2.8 A 3.8 3.8 0 1 1 -3.8 2.8 C -3.8 1 -2.3 -1.8 0 -5.6 Z',
          transform: `translate(${fmt(p.x)} ${fmt(p.y + dy)}) rotate(${tilt}) scale(${scale})`,
        }),
        svgEl(doc, 'circle', { class: 'atlas-wave-spark', cx: fmt(p.x + (i % 4 === 1 ? 15 : -14)), cy: fmt(p.y + dy * 0.65), r: 1.7 }),
        svgEl(doc, 'circle', { class: 'atlas-wave-spark', cx: fmt(p.x + (i % 4 === 1 ? -18 : 18)), cy: fmt(p.y + dy * 1.15), r: 1.15, opacity: 0.65 })
      );
    }
    accentsGroup?.replaceChildren?.(...accents);
  };

  const schedule = () => {
    if (!rafId && hostWin?.requestAnimationFrame) rafId = hostWin.requestAnimationFrame(redraw);
  };
  redraw();
  schedule();

  const RO = hostWin?.ResizeObserver;
  const obs = RO ? new RO(schedule) : null;
  if (obs) {
    obs.observe(rail);
    territories.forEach((t) => obs.observe(t));
  }
  doc.fonts?.ready?.then?.(schedule)?.catch?.(() => {});

  const cleanup = () => {
    if (rafId && hostWin?.cancelAnimationFrame) hostWin.cancelAnimationFrame(rafId);
    obs?.disconnect?.();
    svg.remove();
  };
  disposables?.add?.(cleanup);
  return cleanup;
}
