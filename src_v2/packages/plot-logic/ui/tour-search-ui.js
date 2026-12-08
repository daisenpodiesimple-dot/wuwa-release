/**
 * @file tour-search-ui.js
 * @description 章节/角色快速搜索纯算法与折叠抽屉、4 步新手引导及「?」一页速查指南
 */

import { COMPANION_CATALOG } from '../data/catalog.js';
import {
  btn,
  cleanChapterTitle,
  createStatePill,
  el,
  extractVersionArcTitle,
  getRegionMeta,
  resolveMainProgressInfo,
  stripSceneColon,
} from './ui-helpers.js';

const MAX_SEARCH_HITS = 24;

const TOUR_STEPS = [
  {
    title: '视图与简洁模式',
    body: '点击地区卡片可查看章节路线图；想要更快速切章或推进时，点顶栏「简洁」即可切到紧凑列表。',
  },
  {
    title: '相册堆叠与进度标记',
    body: '多幕版本默认收成一张相册卡，点击原地展开各幕；节点分别标出「✓ 已完成」「进行中 / 后日谈」与「未到达」。',
  },
  {
    title: '跳转与梗概联动',
    body: '向前跨版本跳转时，可顺带临时开启过往版本梗概供 AI 衔接，一轮对话后自动关闭；跳转后可一键填入输入框。',
  },
  {
    title: '后日谈自由伴星',
    body: '伴星支线不占主线进度；在任意版本的后日谈都可自由体验伴星，完成后自动回到原处并解锁角色记忆。',
  },
];

function matchMainRow(row, q, qNoV) {
  const ver = String(row?.version || '').toLowerCase();
  const title = cleanChapterTitle(row?.title || '');
  const titleLow = title.toLowerCase();
  const verTitle = extractVersionArcTitle([row]).toLowerCase();
  const place = String(row?.place || '').trim();
  const cast = Array.isArray(row?.cast) ? row.cast : [];
  const scenes = Array.isArray(row?.scenes) ? row.scenes : [];
  const kindLabel = String(row?.kindLabel || '').trim();
  const regionName = String(getRegionMeta(row?.regionId)?.name || '').trim();

  if (qNoV && ver === qNoV) return { score: 100, matchReason: `版本 v${row.version}` };
  const exactCast = cast.find((c) => String(c || '').toLowerCase() === q);
  if (exactCast) return { score: 95, matchReason: `登场：${exactCast}` };
  if (qNoV && ver.startsWith(qNoV)) return { score: 88, matchReason: `版本 v${row.version}` };
  if (titleLow.includes(q)) return { score: 84, matchReason: `章节：${title}` };
  if (verTitle.includes(q)) return { score: 80, matchReason: `篇名：${extractVersionArcTitle([row])}` };
  const subCast = cast.find((c) => String(c || '').toLowerCase().includes(q));
  if (subCast) return { score: 78, matchReason: `登场：${subCast}` };
  if (place.toLowerCase().includes(q)) return { score: 66, matchReason: `地点：${place}` };
  const hitScene = scenes.map(stripSceneColon).find((sc) => sc.toLowerCase().includes(q));
  if (hitScene) return { score: 56, matchReason: `场景：${hitScene}` };
  if (kindLabel.toLowerCase().includes(q)) return { score: 48, matchReason: `类型：${kindLabel}` };
  if (regionName.toLowerCase().includes(q)) return { score: 44, matchReason: `地区：${regionName}` };
  return null;
}

function matchCompanionItem(comp, cat, q, qNoV) {
  const ch = String(comp?.character || '');
  const title = String(comp?.title || cat?.title || '');
  const srcVer = String(comp?.sourceVer || cat?.sourceVer || '').toLowerCase();
  const unlockVer = String(comp?.unlockAtVer || cat?.unlockAtVer || '').toLowerCase();
  const place = String(cat?.place || '');
  const cast = Array.isArray(cat?.cast) ? cat.cast : [ch];
  const scenes = (Array.isArray(cat?.parts) ? cat.parts : comp?.steps || []).flatMap((p) => p?.scenes || []);

  if (ch.toLowerCase() === q) return { score: 105, matchReason: `伴星主角：${ch}` };
  if (ch.toLowerCase().includes(q)) return { score: 92, matchReason: `伴星主角：${ch}` };
  if (qNoV && (srcVer === qNoV || unlockVer === qNoV)) {
    return { score: 89, matchReason: `版本 v${comp?.sourceVer || cat?.sourceVer || ''}` };
  }
  if (title.toLowerCase().includes(q)) return { score: 82, matchReason: `伴星篇名：${title}` };
  const hitCast = cast.find((c) => String(c || '').toLowerCase().includes(q));
  if (hitCast) return { score: 70, matchReason: `登场：${hitCast}` };
  if (place.toLowerCase().includes(q)) return { score: 60, matchReason: `地点：${place}` };
  const hitScene = scenes.map(stripSceneColon).find((sc) => sc.toLowerCase().includes(q));
  if (hitScene) return { score: 52, matchReason: `场景：${hitScene}` };
  return null;
}

/**
 * 在全部主线/支线章节与伴星目录中执行即时模糊匹配
 */
export function searchPlotCatalog(query, rows, companionList, activeInfo) {
  const rawQuery = String(query ?? '').trim();
  const q = rawQuery.toLowerCase();
  const qNoV = q.replace(/^v/i, '').trim();
  if (!q) {
    return { query: rawQuery, mainHits: [], compHits: [] };
  }

  const bookmarkRowId = activeInfo?.activeCompanion ? activeInfo?.activeMainRow?.id : null;
  const combined = [];

  (Array.isArray(companionList) ? companionList : []).forEach((comp, idx) => {
    const cat = COMPANION_CATALOG?.[comp?.character] || {};
    const hit = matchCompanionItem(comp, cat, q, qNoV);
    if (hit) {
      combined.push({ kind: 'comp', score: hit.score, idx, comp, cat, matchReason: hit.matchReason });
    }
  });

  (Array.isArray(rows) ? rows : []).forEach((row, idx) => {
    const hit = matchMainRow(row, q, qNoV);
    if (hit) {
      combined.push({
        kind: 'main',
        score: hit.score,
        idx,
        row,
        progress: resolveMainProgressInfo(row, activeInfo, bookmarkRowId),
        matchReason: hit.matchReason,
      });
    }
  });

  combined.sort((a, b) => b.score - a.score || (a.kind === b.kind ? a.idx - b.idx : a.kind === 'comp' ? -1 : 1));
  const capped = combined.slice(0, MAX_SEARCH_HITS);

  const mainHits = [];
  const compHits = [];
  for (const item of capped) {
    if (item.kind === 'comp') compHits.push({ comp: item.comp, cat: item.cat, matchReason: item.matchReason });
    else mainHits.push({ row: item.row, progress: item.progress, matchReason: item.matchReason });
  }
  return { query: rawQuery, mainHits, compHits };
}

function ensureDrawerContainer(root) {
  let drawer = root?.querySelector('.search-drawer');
  if (drawer) return drawer;
  const scene = root?.querySelector('.scene');
  if (!scene) return null;
  const doc = root.ownerDocument;
  drawer = el(doc, 'section', 'search-drawer');
  drawer.setAttribute('aria-label', '章节快速搜索');
  drawer.hidden = true;
  const notice = scene.querySelector('.notice-strip');
  if (notice && notice.nextSibling) scene.insertBefore(drawer, notice.nextSibling);
  else scene.append(drawer);
  return drawer;
}

function renderSearchResults(doc, resultsEl, uiState) {
  const query = String(uiState?.searchQuery ?? '').trim();
  if (!query) {
    resultsEl.replaceChildren(
      el(doc, 'p', 'search-hint', '可输入版本号（如 2.2、3.1）、章节名、地点或登场角色名（如 守岸人、珂莱塔）快速直达。')
    );
    return;
  }

  const { mainHits, compHits } = searchPlotCatalog(query, uiState?.rows, uiState?.companionList, uiState?.activeInfo);
  if (mainHits.length === 0 && compHits.length === 0) {
    resultsEl.replaceChildren(el(doc, 'p', 'search-empty', `未找到与「${query}」相关的章节或伴星。`));
    return;
  }

  const nodes = [];
  const activeCompChar = uiState?.activeInfo?.activeCompanion?.character || '';
  for (const { comp, cat, matchReason } of compHits) {
    const isActive = activeCompChar === comp.character;
    const compState = isActive
      ? { state: 'current', label: '进行中' }
      : comp.completed
        ? { state: 'done', label: '✓ 已完成' }
        : { state: 'future', label: '伴星支线' };
    const hitBtn = btn(doc, '', 'search-hit is-companion', 'search-pick-comp', { character: comp.character });
    hitBtn.append(
      el(doc, 'span', 'ver-badge', `v${comp.sourceVer || cat?.sourceVer || '1.0'} · 伴星`),
      el(doc, 'strong', 'search-hit-title', `${comp.character}《${comp.title || cat?.title || ''}》`),
      createStatePill(doc, compState),
      el(doc, 'span', 'search-hit-reason', matchReason)
    );
    nodes.push(hitBtn);
  }

  for (const { row, progress, matchReason } of mainHits) {
    const hitBtn = btn(doc, '', `search-hit ${progress.cls}`, 'search-pick-main', { vi: row.vi, pi: row.pi });
    const tag = `v${row.version} · ${row.isOptional ? row.kindLabel || '支线' : `P${row.p}`}`;
    hitBtn.append(
      el(doc, 'span', 'ver-badge', tag),
      el(doc, 'strong', 'search-hit-title', cleanChapterTitle(row.title)),
      createStatePill(doc, progress),
      el(doc, 'span', 'search-hit-reason', matchReason)
    );
    nodes.push(hitBtn);
  }

  resultsEl.replaceChildren(...nodes);
}

/**
 * 增量渲染顶部可折叠章节搜索抽屉（绝不替换正在输入的 .search-input，保障中文输入法与焦点稳定）
 */
export function renderSearchDrawer(root, uiState) {
  const drawer = ensureDrawerContainer(root);
  if (!drawer) return;
  const doc = root.ownerDocument;
  const isOpen = Boolean(uiState?.searchOpen);
  drawer.hidden = !isOpen;
  if (!isOpen) return;

  let barRow = drawer.querySelector('.search-bar-row');
  let inputEl = drawer.querySelector('.search-input');
  let clearBtn = drawer.querySelector('[data-action="clear-search"]');
  let resultsEl = drawer.querySelector('.search-results');

  if (!barRow || !inputEl || !resultsEl) {
    barRow = el(doc, 'div', 'search-bar-row');
    inputEl = doc.createElement('input');
    inputEl.type = 'search';
    inputEl.className = 'search-input';
    inputEl.placeholder = '搜版本号（如 2.2）、章节名、角色或地点...';
    inputEl.setAttribute('aria-label', '搜索章节或角色');

    clearBtn = btn(doc, '清空', 'quiet-btn search-clear-btn', 'clear-search');
    const closeBtn = btn(doc, '收起', 'quiet-btn search-close-btn', 'close-search');
    barRow.append(inputEl, clearBtn, closeBtn);

    resultsEl = el(doc, 'div', 'search-results');
    drawer.replaceChildren(barRow, resultsEl);
  }

  const nextQuery = String(uiState?.searchQuery ?? '');
  if (inputEl.value !== nextQuery) {
    inputEl.value = nextQuery;
  }
  if (clearBtn) clearBtn.hidden = nextQuery.trim().length === 0;
  renderSearchResults(doc, resultsEl, uiState);
}

function ensureGuideContainer(root) {
  let layer = root?.querySelector('.guide-layer');
  if (layer) return layer;
  const scene = root?.querySelector('.scene');
  if (!scene) return null;
  const doc = root.ownerDocument;
  layer = el(doc, 'aside', 'guide-layer');
  layer.setAttribute('aria-label', '使用说明');
  layer.hidden = true;
  scene.append(layer);
  return layer;
}

/**
 * 渲染非模态 4 步新手引导或「?」一页操作速查卡
 */
export function renderTourOrHelpOverlay(root, uiState) {
  const layer = ensureGuideContainer(root);
  if (!layer) return;
  const doc = root.ownerDocument;
  const showTour = Boolean(uiState?.tourOpen);
  const showHelp = !showTour && Boolean(uiState?.helpOpen);

  if (!showTour && !showHelp) {
    layer.hidden = true;
    layer.replaceChildren();
    return;
  }

  layer.hidden = false;
  const card = el(doc, 'div', `guide-card ${showTour ? 'is-tour' : 'is-help'}`);

  if (showTour) {
    const stepIdx = Math.max(0, Math.min(Number(uiState?.tourStep) || 0, TOUR_STEPS.length - 1));
    const step = TOUR_STEPS[stepIdx];

    const head = el(doc, 'div', 'guide-head');
    const closeX = btn(doc, '×', 'guide-close-icon', 'tour-skip');
    closeX.setAttribute('aria-label', '跳过引导');
    head.append(el(doc, 'span', 'guide-kicker', `使用指引 · ${stepIdx + 1} / ${TOUR_STEPS.length}`), closeX);

    const dots = el(doc, 'div', 'guide-steps-dots');
    for (let i = 0; i < TOUR_STEPS.length; i += 1) {
      dots.append(el(doc, 'span', `guide-dot${i === stepIdx ? ' is-active' : ''}`));
    }

    const actions = el(doc, 'div', 'guide-actions');
    const skipBtn = btn(doc, '跳过不再提示', 'quiet-btn guide-skip-btn', 'tour-skip');
    const navGroup = el(doc, 'div', 'guide-nav-group');
    const prevBtn = btn(doc, '上一步', 'quiet-btn', 'tour-prev');
    prevBtn.disabled = stepIdx === 0;
    const nextBtn = btn(doc, stepIdx === TOUR_STEPS.length - 1 ? '开始使用' : '下一步', 'primary-btn', 'tour-next');
    navGroup.append(prevBtn, nextBtn);
    actions.append(skipBtn, navGroup);

    card.append(head, el(doc, 'h3', '', step.title), el(doc, 'p', '', step.body), dots, actions);
    layer.replaceChildren(card);
    return;
  }

  const head = el(doc, 'div', 'guide-head');
  const closeX = btn(doc, '×', 'guide-close-icon', 'help-close');
  closeX.setAttribute('aria-label', '关闭速查');
  head.append(el(doc, 'span', 'guide-kicker', '操作速查'), closeX);

  const list = el(doc, 'ul', 'guide-quick-list');
  for (const item of TOUR_STEPS) {
    const li = doc.createElement('li');
    li.append(el(doc, 'strong', '', item.title), el(doc, 'span', '', item.body));
    list.append(li);
  }

  const actions = el(doc, 'div', 'guide-actions');
  actions.append(
    btn(doc, '重新播放分步引导', 'quiet-btn', 'tour-restart'),
    btn(doc, '我知道了', 'primary-btn', 'help-close')
  );

  card.append(head, el(doc, 'h3', '', '漂泊行迹怎么用'), list, actions);
  layer.replaceChildren(card);
}
