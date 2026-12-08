/**
 * @file companions-view.js
 * @description 伴星支线专属视图（待体验/本版新解锁/已完成分栏、进行中控制、记忆开关与详情预览）
 */

import { COMPANION_CATALOG } from '../data/catalog.js';
import { btn, createRetryableImgSlot, el, resolveActorAvatarRelPath, resolveCompanionActs } from './ui-helpers.js';

function getCompanionMeta(item) {
  const cat = COMPANION_CATALOG?.[item.character] || {};
  return {
    character: item.character,
    title: item.title || cat.title || `${item.character}伴星`,
    sourceVer: item.sourceVer || cat.sourceVer || '1.0',
    unlockAtVer: item.unlockAtVer || cat.unlockAtVer || item.sourceVer || '1.0',
    summary: cat.summary || item.summary || `与${item.character}同行的专属篇章。`,
    place: cat.place || '',
    parts: resolveCompanionActs(item),
  };
}

function buildActiveBanner(doc, activeCompanion, companionList, roverVariant) {
  const item = companionList.find((c) => c.character === activeCompanion.character) || {
    character: activeCompanion.character,
    title: activeCompanion.character,
    sourceVer: activeCompanion.sourceVer,
  };
  const meta = getCompanionMeta(item);
  const totalActs = Math.max(1, meta.parts.length || 1);
  const currentAct = Math.min(totalActs, (Number(activeCompanion.stepIdx) || 0) + 1);

  const banner = el(doc, 'section', 'comp-active-banner');
  const info = el(doc, 'div', 'comp-active-info');
  const avatarPath = resolveActorAvatarRelPath(meta.character, roverVariant);
  info.append(
    createRetryableImgSlot(doc, avatarPath, {
      slotClass: 'img-slot comp-avatar',
      alt: meta.character,
      fallbackLabel: meta.character.slice(-2),
      compact: true,
    })
  );

  const textCol = el(doc, 'div', 'comp-active-meta');
  textCol.append(
    el(doc, 'strong', '', `正在进行 · ${meta.character}伴星《${meta.title}》`),
    el(doc, 'span', '', `当前进度：第 ${currentAct} / ${totalActs} 幕（来源版本 v${meta.sourceVer}，主线断点已自动暂存）`)
  );
  info.append(textCol);

  const actions = el(doc, 'div', 'comp-active-actions');
  actions.append(
    btn(doc, '打开当前卷宗', 'primary-btn', 'open-companion-folio', { character: meta.character }),
    btn(doc, '暂离返回', 'quiet-btn', 'exit-companion', { character: meta.character })
  );
  banner.append(info, actions);
  return banner;
}

function buildCompanionCard(doc, item, { isActive, isPostScript, roverVariant, isMinimal = false }) {
  const meta = getCompanionMeta(item);
  const isCompleted = Boolean(item.completed);
  const isNew = Boolean(item.isNewThisVersion && !isCompleted);
  const isUnlocked = Boolean(item.unlocked);

  const cardCls = `comp-card${isNew ? ' is-new-unlock' : ''}${isActive ? ' is-running' : ''}`;
  const card = el(doc, 'article', cardCls);

  const head = el(doc, 'div', 'comp-card-head');
  const avatarPath = resolveActorAvatarRelPath(meta.character, roverVariant);
  head.append(
    createRetryableImgSlot(doc, avatarPath, {
      slotClass: 'img-slot comp-avatar',
      alt: meta.character,
      fallbackLabel: meta.character.slice(-2),
      compact: true,
    })
  );

  const titleCol = el(doc, 'div', 'comp-title-col');
  const charRow = el(doc, 'div', 'comp-char-row');
  charRow.append(
    el(doc, 'strong', '', meta.character),
    el(doc, 'span', 'comp-ver-tag', `v${meta.sourceVer}`)
  );
  titleCol.append(charRow, el(doc, 'div', 'comp-quest-title', meta.title));
  head.append(titleCol);
  card.append(head);

  const badges = el(doc, 'div', 'comp-badges');
  if (isActive) {
    badges.append(el(doc, 'span', 'comp-badge is-gold', '当前正在演绎'));
  }
  if (isCompleted) {
    badges.append(el(doc, 'span', 'comp-badge is-ok', '已完成 · 记忆已解锁'));
  } else if (isNew) {
    badges.append(el(doc, 'span', 'comp-badge is-gold', '本版本新解锁'));
  } else if (isUnlocked) {
    badges.append(el(doc, 'span', 'comp-badge is-gold', '已解锁 · 待体验'));
  } else {
    badges.append(el(doc, 'span', 'comp-badge', isPostScript ? '后日谈可自由开启' : `于 v${meta.unlockAtVer} 解锁`));
  }
  if (meta.parts.length > 1) {
    badges.append(el(doc, 'span', 'comp-badge', `共 ${meta.parts.length} 幕`));
  }
  card.append(badges);
  if (!isMinimal) {
    card.append(el(doc, 'p', 'comp-summary', meta.summary));
  }

  const actions = el(doc, 'div', 'comp-card-actions');
  const startLabel = isActive ? '继续此伴星' : isCompleted ? '再次体验' : '开启伴星';
  actions.append(
    btn(doc, startLabel, isActive ? 'primary-btn' : 'quiet-btn', isActive ? 'open-companion-folio' : 'start-companion', {
      character: meta.character,
    }),
    btn(doc, '详情', 'quiet-btn', 'open-companion-folio', { character: meta.character }),
    btn(doc, isCompleted ? '标为未完成' : '标为已完成', 'quiet-btn', 'toggle-companion-done', {
      character: meta.character,
      completed: String(!isCompleted),
    })
  );
  card.append(actions);
  return card;
}

/**
 * 渲染专属「伴星支线」视图
 */
export function renderCompanionsView({
  shadowRoot,
  companionList,
  activeCompanion,
  isPostScript,
  roverVariant,
  filter = 'all',
  displayMode = 'full',
}) {
  const container = shadowRoot?.querySelector('.companions-view');
  if (!container) return;
  const doc = shadowRoot.ownerDocument;
  const isMinimal = displayMode === 'minimal';
  const inner = el(doc, 'div', `companions-inner${isMinimal ? ' is-minimal' : ''}`);

  if (activeCompanion?.character) {
    inner.append(buildActiveBanner(doc, activeCompanion, companionList, roverVariant));
  }

  const pendingList = companionList
    .filter((c) => !c.completed)
    .sort((a, b) => Number(Boolean(b.isNewThisVersion)) - Number(Boolean(a.isNewThisVersion)) || Number(Boolean(b.unlocked)) - Number(Boolean(a.unlocked)));
  const doneList = companionList.filter((c) => c.completed);
  const newCount = pendingList.filter((c) => c.isNewThisVersion || c.unlocked).length;

  const filterBar = el(doc, 'div', 'comp-filter-bar');
  const pills = el(doc, 'div', 'comp-filter-pills');
  const filterItems = [
    { key: 'all', label: `全部 (${companionList.length})` },
    { key: 'new', label: `新解锁 / 待体验 (${newCount})` },
    { key: 'pending', label: `未完成 (${pendingList.length})` },
    { key: 'done', label: `已完成 (${doneList.length})` },
  ];
  for (const f of filterItems) {
    const b = btn(doc, f.label, 'comp-filter-btn', 'filter-companions', { filter: f.key });
    b.setAttribute('aria-pressed', String(filter === f.key));
    pills.append(b);
  }
  if (!isMinimal) {
    const tipText = isPostScript
      ? '当前处于后日谈，可自由选择任意伴星任务开启体验；完成后自动回到当前位置。'
      : '当前处于主线阶段；开启伴星将暂存主线断点，完成后自动返回原章节。';
    filterBar.append(pills, el(doc, 'span', 'comp-tip-note', tipText));
  } else {
    filterBar.append(pills);
  }
  inner.append(filterBar);

  const showPending = filter === 'all' || filter === 'pending' || filter === 'new';
  const showDone = filter === 'all' || filter === 'done';

  if (showPending) {
    const listToShow = filter === 'new' ? pendingList.filter((c) => c.isNewThisVersion || c.unlocked) : pendingList;
    const sec = el(doc, 'section', 'comp-section');
    const head = el(doc, 'div', 'comp-section-head');
    head.append(
      el(doc, 'h2', '', filter === 'new' ? '本阶段新解锁 / 可优先体验' : '待体验伴星'),
      el(doc, 'span', '', `${listToShow.length} 项`)
    );
    sec.append(head);
    if (listToShow.length === 0) {
      sec.append(el(doc, 'p', 'record-empty', '当前筛选下暂无待体验伴星任务。'));
    } else {
      const grid = el(doc, 'div', 'comp-grid');
      for (const item of listToShow) {
        grid.append(
          buildCompanionCard(doc, item, {
            isActive: activeCompanion?.character === item.character,
            isPostScript,
            roverVariant,
            isMinimal,
          })
        );
      }
      sec.append(grid);
    }
    inner.append(sec);
  }

  if (showDone) {
    const sec = el(doc, 'section', 'comp-section');
    const head = el(doc, 'div', 'comp-section-head');
    head.append(el(doc, 'h2', '', '已完成（角色记忆已解锁）'), el(doc, 'span', '', `${doneList.length} 项`));
    sec.append(head);
    if (doneList.length === 0) {
      sec.append(el(doc, 'p', 'record-empty', '尚无已完成的伴星任务。'));
    } else {
      const grid = el(doc, 'div', 'comp-grid');
      for (const item of doneList) {
        grid.append(
          buildCompanionCard(doc, item, {
            isActive: activeCompanion?.character === item.character,
            isPostScript,
            roverVariant,
            isMinimal,
          })
        );
      }
      sec.append(grid);
    }
    inner.append(sec);
  }

  container.replaceChildren(inner);
}
