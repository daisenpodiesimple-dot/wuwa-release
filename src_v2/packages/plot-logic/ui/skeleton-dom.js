/**
 * @file skeleton-dom.js
 * @description Shadow DOM 持久骨架构建（双缓冲背景、分段顶栏、搜索抽屉、舞台容器、引导层与底栏指令舱）
 */

import { btn, el, svgEl } from './dom-kit.js';

function setSvgHidden(svg, hidden) {
  if (!svg) return;
  if (hidden) svg.setAttribute('hidden', '');
  else svg.removeAttribute('hidden');
  svg.classList?.toggle?.('is-hidden', Boolean(hidden));
}

function makeToolbarSvg(doc, cls, shapes) {
  return svgEl(
    doc,
    'svg',
    {
      class: `icon-svg ${cls}`, viewBox: '0 0 16 16', width: 16, height: 16,
      fill: 'none', stroke: 'currentColor', 'stroke-width': 1.6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true',
    },
    shapes.map(([tag, attrs]) => svgEl(doc, tag, attrs))
  );
}

function makeIconBtn(doc, label, action, ariaLabel, extraCls = '') {
  const b = btn(doc, label, `icon-btn icon-btn--ghost${extraCls ? ` ${extraCls}` : ''}`, action);
  if (ariaLabel) b.setAttribute('aria-label', ariaLabel);
  return b;
}

function makeViewTab(doc, label, action) {
  const tab = btn(doc, label, 'view-tab', action);
  tab.setAttribute('role', 'tab');
  tab.setAttribute('aria-selected', 'false');
  return tab;
}

/**
 * 构建 Shadow DOM 内持久骨架
 */
export function buildSkeletonDom(doc, darkMode, displayMode = 'full') {
  const main = el(doc, 'main', 'scene');
  main.dataset.view = 'atlas';
  main.dataset.page = 'map';
  main.dataset.theme = darkMode ? 'dark' : 'light';
  main.dataset.displayMode = displayMode === 'minimal' ? 'minimal' : 'full';

  const layers = el(doc, 'div', 'layers');
  layers.setAttribute('aria-hidden', 'true');
  const bgStage = el(doc, 'div', 'bg-stage');
  bgStage.dataset.activeSlot = 'a';
  bgStage.append(el(doc, 'div', 'bg-buffer bg-buffer-a is-active'), el(doc, 'div', 'bg-buffer bg-buffer-b'));
  layers.append(bgStage, el(doc, 'div', 'bg-scrim'), el(doc, 'div', 'rover-veil'), el(doc, 'div', 'terrain'), el(doc, 'div', 'dust'));

  const header = el(doc, 'header', 'top-bar');
  const heading = el(doc, 'div', 'heading');
  heading.append(makeIconBtn(doc, '‹', 'nav-back', '返回地区总览', 'back'), el(doc, 'span', 'brand', '✧'), el(doc, 'b', '', '漂泊行迹'), el(doc, 'span', 'crumb', '索拉里斯'));

  const viewTabs = el(doc, 'div', 'view-tabs');
  viewTabs.setAttribute('role', 'tablist');
  viewTabs.setAttribute('aria-label', '视图切换');
  const tabComp = makeViewTab(doc, '支线', 'open-companions');
  const compBadge = el(doc, 'span', 'badge-count', '0');
  compBadge.hidden = true;
  tabComp.append(compBadge);
  viewTabs.append(makeViewTab(doc, '总览', 'nav-back'), makeViewTab(doc, '路线', 'open-region-map'), tabComp);

  const isMin = displayMode === 'minimal';
  const modeBtn = btn(doc, '', 'pill-btn', 'toggle-display-mode');
  modeBtn.append(el(doc, 'span', 'btn-label-full', isMin ? '完整视图' : '简洁模式'), el(doc, 'span', 'btn-label-short', isMin ? '完整' : '简洁'));
  const toolsNav = el(doc, 'div', 'tools-nav');
  toolsNav.append(viewTabs, modeBtn);

  const searchBtn = makeIconBtn(doc, '', 'toggle-search', '搜索章节与支线');
  searchBtn.append(makeToolbarSvg(doc, 'icon-search', [['circle', { cx: 7, cy: 7, r: 4.5 }], ['path', { d: 'M10.4 10.4L14 14' }]]));
  searchBtn.title = '搜索章节与支线 (/)';
  const helpBtn = makeIconBtn(doc, '?', 'open-help-guide', '操作速查指南');
  helpBtn.title = '操作速查指南';
  const themeBtn = makeIconBtn(doc, '', 'toggle-theme', darkMode ? '切换为浅色手账模式' : '切换为深海暗色模式');
  const sunIcon = makeToolbarSvg(doc, 'icon-sun', [
    ['circle', { cx: 8, cy: 8, r: 3 }],
    ['path', { d: 'M8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.15 1.15M11.45 11.45l1.15 1.15M12.6 3.4l-1.15 1.15M4.55 11.45L3.4 12.6' }],
  ]);
  const moonIcon = makeToolbarSvg(doc, 'icon-moon', [['path', { d: 'M14 8.53A6 6 0 1 1 7.47 2 4.67 4.67 0 0 0 14 8.53Z' }]]);
  setSvgHidden(sunIcon, !darkMode);
  setSvgHidden(moonIcon, Boolean(darkMode));
  themeBtn.append(sunIcon, moonIcon);
  themeBtn.title = darkMode ? '切换为浅色手账模式' : '切换为深海暗色模式';
  const toolsUtil = el(doc, 'div', 'tools-util');
  toolsUtil.append(searchBtn, helpBtn, themeBtn, makeIconBtn(doc, '×', 'close-trail', '关闭漂泊行迹'));

  const tools = el(doc, 'div', 'tools');
  tools.append(toolsNav, toolsUtil);
  header.append(heading, tools);

  const notice = el(doc, 'div', 'notice-strip');
  notice.hidden = true;
  const searchDrawer = el(doc, 'div', 'search-drawer');
  searchDrawer.hidden = true;
  const stage = el(doc, 'section', 'stage');
  stage.append(el(doc, 'div', 'rail-slot'));
  const compView = el(doc, 'section', 'companions-view');
  compView.setAttribute('aria-label', '支线');
  compView.hidden = true;
  const folio = el(doc, 'section', 'detail folio');
  folio.setAttribute('aria-label', '剧情卷宗');
  folio.hidden = true;
  const guideLayer = el(doc, 'aside', 'guide-layer');
  guideLayer.setAttribute('aria-label', '使用说明');
  guideLayer.hidden = true;
  const dock = el(doc, 'footer', 'trail-dock');
  dock.setAttribute('aria-label', '主线控制栏');
  const toastEl = el(doc, 'div', 'status-toast');
  toastEl.setAttribute('role', 'status');
  toastEl.setAttribute('aria-live', 'polite');

  main.append(layers, header, notice, searchDrawer, stage, compView, folio, guideLayer, dock, toastEl);
  return main;
}
