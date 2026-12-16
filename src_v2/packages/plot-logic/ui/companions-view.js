/**
 * @file companions-view.js
 * @description 统一支线目录视图（14 项角色/版本支线、状态筛选、实时检索与零头图简洁清单）
 */

import { resolvePlotWeightFromStat } from '../../../shared/contracts/actor-identity.js';
import { buildUnifiedSideQuestList, compareSideQuestPriority, filterSideQuests } from './branch-tree-model.js';
import { btn, el, toPillTone } from './dom-kit.js';
import { createRetryableImgSlot, resolveActorAvatarRelPath } from './media-loader.js';

function buildActiveBanner(doc, activeCompanion, sideList, roverVariant, isMinimal, plotWeight) {
  const activeKey = String(activeCompanion?.character || '').trim();
  const avatarOpts = { plotWeight };
  const item = sideList.find((q) => q.key === activeKey) || {
    key: activeKey,
    title: activeKey,
    displayTitle: activeKey,
    sourceVer: activeCompanion?.sourceVer || '1.0',
    acts: [{}],
    avatarPath: resolveActorAvatarRelPath(activeKey, roverVariant, avatarOpts),
  };
  const totalActs = Math.max(1, item.acts?.length || 1);
  const currentAct = Math.min(totalActs, (Number(activeCompanion?.stepIdx) || 0) + 1);

  const banner = el(doc, 'section', 'comp-active-banner');
  const info = el(doc, 'div', 'comp-active-info');
  if (!isMinimal) {
    const avatarPath = item.avatarPath || resolveActorAvatarRelPath(item.cast?.[0] || item.key, roverVariant, avatarOpts);
    info.append(
      createRetryableImgSlot(doc, avatarPath, {
        slotClass: 'img-slot comp-avatar',
        alt: item.displayTitle,
        fallbackLabel: item.key.slice(-2),
        compact: true,
      })
    );
  }

  const textCol = el(doc, 'div', 'comp-active-meta');
  textCol.append(
    el(doc, 'strong', '', `正在进行 · ${item.displayTitle}`),
    el(doc, 'span', '', `当前进度：第 ${currentAct} / ${totalActs} 幕（来源版本 v${item.sourceVer}，主线断点已自动暂存）`)
  );
  info.append(textCol);

  const actions = el(doc, 'div', 'comp-active-actions');
  actions.append(
    btn(doc, '打开当前卷宗', 'primary-btn', 'open-companion-folio', { character: item.key, questKey: item.key }),
    btn(doc, '暂离返回', 'quiet-btn', 'exit-companion', { character: item.key, questKey: item.key })
  );
  banner.append(info, actions);
  return banner;
}

function buildQuestCard(doc, item, { isPostScript, canSwitchToSide, roverVariant, isMinimal, plotWeight }) {
  const isCompleted = Boolean(item.completed);
  const isActive = Boolean(item.isCurrent);
  const isNew = Boolean(item.isNewlyUnlocked && !isCompleted);
  const stateCls = isActive
    ? ' is-running is-state-current'
    : isCompleted
      ? ' is-state-done'
      : !item.unlocked
        ? ' is-state-future'
        : ' is-state-available';

  const card = el(doc, 'article', `comp-card${isMinimal ? ' is-minimal-row' : ''}${isNew ? ' is-new-unlock' : ''}${stateCls}`);
  card.dataset.questKey = item.key;

  const head = el(doc, 'div', 'comp-card-head');
  if (!isMinimal) {
    const avatarPath = item.avatarPath || resolveActorAvatarRelPath(item.cast?.[0] || item.key, roverVariant, { plotWeight });
    head.append(
      createRetryableImgSlot(doc, avatarPath, {
        slotClass: 'img-slot comp-avatar',
        alt: item.displayTitle,
        fallbackLabel: item.key.slice(-2),
        compact: true,
      })
    );
  }

  const titleCol = el(doc, 'div', 'comp-title-col');
  const charRow = el(doc, 'div', 'comp-char-row');
  const primaryName = item.questType === 'character' ? item.character : item.title;
  const subLine = item.questType === 'character' ? item.title : item.place || (item.cast?.slice(0, 2).join(' · ') || '版本支线');
  charRow.append(
    el(doc, 'strong', '', primaryName),
    el(doc, 'span', 'comp-ver-tag', `v${item.sourceVer}`),
    el(doc, 'span', 'comp-type-tag', item.kindLabel || (item.questType === 'character' ? '伴星' : '支线'))
  );
  titleCol.append(charRow, el(doc, 'div', 'comp-quest-title', subLine));
  head.append(titleCol);
  card.append(head);

  const badges = el(doc, 'div', 'comp-badges');
  let badgeText = '';
  if (isActive) badgeText = '进行中';
  else if (isCompleted) badgeText = '✓ 已完成 · 记忆已解锁';
  else if (isNew) badgeText = '本版本新解锁';
  else if (item.unlocked) badgeText = canSwitchToSide ? '可接取' : '已解锁 · 需后日谈开启';
  else badgeText = `需完成 v${item.unlockAtVer} 主线`;
  badges.append(el(doc, 'span', `comp-badge ${toPillTone(item.state, 'badge')}`, badgeText));
  if (item.actCount > 1) badges.append(el(doc, 'span', 'comp-badge', `共 ${item.actCount} 幕`));
  card.append(badges);

  if (!isMinimal) {
    card.append(el(doc, 'p', 'comp-summary', item.summary));
  }

  const actions = el(doc, 'div', 'comp-card-actions');
  const canStart = isActive || (Boolean(item.unlocked || isCompleted) && Boolean(canSwitchToSide));
  const startLabel = isActive
    ? '继续此支线'
    : !item.unlocked && !isCompleted
      ? '尚未解锁'
      : !canSwitchToSide
        ? '需进入后日谈'
        : isCompleted
          ? '再次体验'
          : '开启支线';
  const startBtn = btn(doc, startLabel, isActive ? 'primary-btn' : 'quiet-btn', isActive ? 'open-companion-folio' : 'start-companion', {
    character: item.key,
    questKey: item.key,
  });
  if (!canStart) startBtn.disabled = true;
  actions.append(
    startBtn,
    btn(doc, '详情', 'quiet-btn', 'open-companion-folio', {
      character: item.key,
      questKey: item.key,
    }),
    btn(doc, isCompleted ? '标为未完成' : '标为已完成', 'quiet-btn', 'toggle-companion-done', {
      character: item.key,
      questKey: item.key,
      completed: String(!isCompleted),
    })
  );
  card.append(actions);
  return card;
}

function renderQuestSection(doc, title, list, cardOpts, emptyText) {
  const sec = el(doc, 'section', 'comp-section');
  const head = el(doc, 'div', 'comp-section-head');
  head.append(el(doc, 'h2', '', title), el(doc, 'span', '', `${list.length} 项`));
  sec.append(head);
  if (list.length === 0) {
    sec.append(el(doc, 'p', 'record-empty', emptyText));
    return sec;
  }
  const grid = el(doc, 'div', 'comp-grid');
  for (const item of list) grid.append(buildQuestCard(doc, item, cardOpts));
  sec.append(grid);
  return sec;
}

function applySearchAndFilter(sideList, filter, query) {
  if (filter === 'future') {
    return filterSideQuests(sideList, { filter: 'all', query }).filter((q) => !q.unlocked && !q.completed && !q.isCurrent);
  }
  if (filter === 'new' || filter === 'available') {
    return filterSideQuests(sideList, { filter: 'available', query });
  }
  return filterSideQuests(sideList, { filter, query });
}

function syncFilterPills(pillsBox, sideList, filter) {
  const availCnt = sideList.filter((q) => !q.completed && (q.unlocked || q.isCurrent)).length;
  const doneCnt = sideList.filter((q) => q.completed).length;
  const futureCnt = sideList.filter((q) => !q.completed && !q.unlocked && !q.isCurrent).length;
  const defs = [
    { key: 'all', match: ['all'], label: `全部 (${sideList.length})` },
    { key: 'available', match: ['available', 'new'], label: `可接取 (${availCnt})` },
    { key: 'done', match: ['done'], label: `已完成 (${doneCnt})` },
    { key: 'future', match: ['future'], label: `未到达 (${futureCnt})` },
  ];
  const doc = pillsBox.ownerDocument;
  const btns = [];
  for (const def of defs) {
    const b = btn(doc, def.label, 'comp-filter-btn', 'filter-companions', { filter: def.key });
    b.setAttribute('aria-pressed', String(def.match.includes(filter)));
    btns.push(b);
  }
  pillsBox.replaceChildren(...btns);
}

function renderResultsInto(resultsBox, doc, sideList, { filter, query, isPostScript, canSwitchToSide, roverVariant, isMinimal, plotWeight }) {
  const filtered = applySearchAndFilter(sideList, filter, query);
  const cardOpts = { isPostScript, canSwitchToSide, roverVariant, isMinimal, plotWeight };
  const sections = [];

  if (filter === 'all') {
    const pendingList = filtered.filter((q) => !q.completed).sort(compareSideQuestPriority);
    const doneList = filtered.filter((q) => q.completed).sort(compareSideQuestPriority);
    sections.push(
      renderQuestSection(doc, '待体验支线', pendingList, cardOpts, query ? '没有符合搜索条件的待体验支线。' : '当前暂无待体验支线。'),
      renderQuestSection(doc, '已完成', doneList, cardOpts, query ? '没有符合搜索条件的已完成支线。' : '尚无已完成的支线。')
    );
  } else if (filter === 'done') {
    sections.push(renderQuestSection(doc, '已完成', filtered, cardOpts, '没有符合当前条件的已完成支线。'));
  } else if (filter === 'future') {
    sections.push(renderQuestSection(doc, '未到达支线', filtered, cardOpts, '没有符合当前条件的未到达支线。'));
  } else {
    const heading = filter === 'pending' ? '待体验支线' : '可接取支线';
    sections.push(renderQuestSection(doc, heading, filtered, cardOpts, '当前筛选下暂无符合条件的支线。'));
  }
  resultsBox.replaceChildren(...sections);
}

/**
 * 渲染统一「支线」目录视图（支持 14 项支线、实时检索保活焦点与简洁零头像清单）
 */
export function renderCompanionsView(opts) {
  const {
    shadowRoot,
    companionList = [],
    activeCompanion = null,
    isPostScript = false,
    roverVariant = 'm',
    filter = 'all',
    displayMode = 'full',
    animateStage = false,
    currentMainVer = '',
    completedMap = null,
    state = null,
    searchQuery = '',
    sideSearchQuery = '',
    resultsOnly = false,
  } = opts || {};

  const container = shadowRoot?.querySelector('.companions-view');
  if (!container) return;
  const doc = shadowRoot.ownerDocument;
  const isMinimal = displayMode === 'minimal';
  const query = String(searchQuery || sideSearchQuery || '');
  const plotWeight = resolvePlotWeightFromStat(state);

  const sideList = buildUnifiedSideQuestList({
    companionMap: companionList,
    state,
    completedMap,
    activeCompanion,
    currentMainVer,
    isPostScript,
    roverVariant,
  });

  const existingInner = container.querySelector('.companions-inner');
  const existingInput = container.querySelector('.comp-search-input');
  const existingResults = container.querySelector('.comp-results');
  const existingPills = container.querySelector('.comp-filter-pills');
  const canPatchInPlace =
    Boolean(existingInner && existingInput && existingResults && existingPills) &&
    existingInner.classList.contains('is-minimal') === isMinimal &&
    (resultsOnly || shadowRoot.activeElement === existingInput);

  const canSwitchToSide = Boolean(
    activeCompanion ? activeCompanion.returnMain?.isPostScript : isPostScript
  );
  if (canPatchInPlace) {
    if (existingInput.value !== query && shadowRoot.activeElement !== existingInput) {
      existingInput.value = query;
    }
    syncFilterPills(existingPills, sideList, filter);
    renderResultsInto(existingResults, doc, sideList, { filter, query, isPostScript, canSwitchToSide, roverVariant, isMinimal, plotWeight });
    return;
  }

  const inner = el(doc, 'div', `companions-inner${isMinimal ? ' is-minimal' : ''}${animateStage ? ' is-entering' : ''}`);
  if (activeCompanion?.character) {
    inner.append(buildActiveBanner(doc, activeCompanion, sideList, roverVariant, isMinimal, plotWeight));
  }

  const filterBar = el(doc, 'div', 'comp-filter-bar');
  const pills = el(doc, 'div', 'comp-filter-pills');
  syncFilterPills(pills, sideList, filter);

  const searchWrap = el(doc, 'div', 'comp-search-wrap');
  const searchInput = doc.createElement('input');
  searchInput.type = 'search';
  searchInput.className = 'comp-search-input side-search-input';
  searchInput.dataset.action = 'search-companions';
  searchInput.placeholder = '搜索支线名称、角色或版本号...';
  searchInput.setAttribute('aria-label', '搜索支线');
  searchInput.value = query;
  searchWrap.append(searchInput);

  if (!isMinimal) {
    const tipText = canSwitchToSide
      ? '当前处于后日谈，可开启已解锁的支线；完成后自动回到当前位置。'
      : '当前正在主线中，需完成本版主线进入后日谈后，才可切换至支线。';
    filterBar.append(pills, searchWrap, el(doc, 'span', 'comp-tip-note', tipText));
  } else {
    filterBar.append(pills, searchWrap);
  }
  inner.append(filterBar);

  const resultsBox = el(doc, 'div', 'comp-results');
  renderResultsInto(resultsBox, doc, sideList, { filter, query, isPostScript, canSwitchToSide, roverVariant, isMinimal, plotWeight });
  inner.append(resultsBox);

  container.replaceChildren(inner);
}
