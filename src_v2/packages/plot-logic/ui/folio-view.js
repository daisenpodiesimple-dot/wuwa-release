/**
 * @file folio-view.js
 * @description 全屏卷宗阅读态（题图裂图重试、人物头像、进度事实、联动 ledger 与底部操作栏）
 */

import { getSideQuestDisplayName } from '../../../shared/contracts/companion.js';
import { resolveAssetUrl } from '../../../shared/utils/cdn-image.js';
import { COMPANION_CATALOG } from '../data/catalog.js';
import { buildChapterDock } from './folio-dock.js';
import { appendChoiceHints, buildJournalSection } from './folio-ledger.js';
import {
  applyReliableBgVar,
  btn,
  cleanLedgerDisplayValue,
  cleanChapterTitle,
  createRetryableImgSlot,
  createStatePill,
  el,
  extractPresentCast,
  formatSolarisTime,
  getRegionMeta,
  resolveActorAvatarRelPath,
  resolveChapterArtRelPath,
  resolveCompanionActs,
  resolveMainProgressInfo,
  stripSceneColon,
} from './ui-helpers.js';

function appendFacts(doc, rows) {
  const dl = el(doc, 'dl', 'folio-facts');
  for (const [k, v] of rows) {
    if (v == null || v === '') continue;
    const row = el(doc, 'div');
    row.append(el(doc, 'dt', '', k), el(doc, 'dd', '', String(v)));
    dl.append(row);
  }
  return dl;
}

function buildCastList(doc, people, roverVariant, isMinimal = false) {
  const ul = el(doc, 'ul', 'cast-list');
  for (const person of people) {
    const li = el(doc, 'li');
    if (!isMinimal) {
      const avatarPath = resolveActorAvatarRelPath(person.name, roverVariant);
      li.append(
        createRetryableImgSlot(doc, avatarPath, {
          slotClass: 'img-slot cast-face',
          alt: person.name,
          fallbackLabel: person.name.slice(-2),
          compact: true,
        })
      );
    }
    const subText = [person.activity, person.identity, person.mood].find((v) => v && !/^等待AI/.test(v)) || '';
    const by = el(doc, 'span', 'cast-by');
    by.append(el(doc, 'b', '', person.name));
    if (subText) by.append(el(doc, 'small', '', subText));
    li.append(by);
    ul.append(li);
  }
  return ul;
}

function resolveFolioModel(focusTarget, activeInfo, companionList, roverVariant) {
  if (focusTarget.kind === 'companion') {
    const cInfo = companionList.find((c) => c.character === focusTarget.character) || {
      character: focusTarget.character,
      title: focusTarget.character,
      sourceVer: '1.0',
    };
    const cat = COMPANION_CATALOG?.[focusTarget.character] || {};
    const parts = resolveCompanionActs(cInfo);
    const actIdx = Math.max(0, Math.min(Number(focusTarget.actIdx) || 0, Math.max(0, parts.length - 1)));
    const partObj = parts[actIdx] || {};
    const isLive = Boolean(
      activeInfo?.activeCompanion?.character === cInfo.character &&
        Number(activeInfo.activeCompanion.stepIdx) === actIdx
    );
    const regionId = cat.regionId || 'jin';
    const verStr = cInfo.sourceVer || cat.sourceVer || '1.0';
    const unlockAtVer = cInfo.unlockAtVer || cat.unlockAtVer || verStr;
    const questType = cat.questType || cInfo.questType || 'character';
    const kindLabel = questType === 'character' ? '伴星' : '支线';
    const displayTitle = getSideQuestDisplayName({ ...cInfo, questType }) || cInfo.character;
    const unlocked = Boolean(cInfo.unlocked || cInfo.completed || isLive);
    const progress = isLive
      ? { state: 'current', label: activeInfo?.pendingOffer ? '待确认推进' : '进行中', cls: 'is-state-current' }
      : cInfo.completed
        ? { state: 'done', label: '✓ 已完成', cls: 'is-state-done' }
        : unlocked
          ? { state: 'available', label: '已解锁', cls: 'is-state-available' }
          : { state: 'future', label: `需完成 v${unlockAtVer} 主线`, cls: 'is-state-future' };
    return {
      kind: 'companion',
      character: cInfo.character,
      questType,
      kindLabel,
      displayTitle,
      completed: Boolean(cInfo.completed),
      unlocked,
      unlockAtVer,
      title: partObj.title || displayTitle,
      eyebrow: `v${verStr} · ${questType === 'side' ? displayTitle : cInfo.character} · ${kindLabel}${parts.length > 1 ? `（第 ${actIdx + 1}/${parts.length} 幕）` : ''}`,
      regionName: `${getRegionMeta(regionId).name} · v${verStr}`,
      place: partObj.place || cat.place || '',
      date: partObj.date || cat.date || '',
      summary: partObj.summary || cat.summary || '',
      originNote: cInfo.completed
        ? '已完成此支线，相关回忆已解锁，可在后日谈中重新体验。'
        : unlocked
          ? '独立支线篇章，仅在后日谈阶段可切换开启，不占主线进度。'
          : `需先完成 v${unlockAtVer} 主线进入后日谈后解锁。`,
      cast: Array.isArray(partObj.cast) && partObj.cast.length > 0 ? partObj.cast : Array.isArray(cat.cast) ? cat.cast : [cInfo.character],
      scenes: Array.isArray(partObj.scenes) ? partObj.scenes : [],
      openings: [],
      artRelPath: resolveChapterArtRelPath({ ...cat, ...partObj }, roverVariant, regionId),
      parts,
      actIdx,
      isLive,
      progress,
      backLabel: '‹ 返回支线',
    };
  }

  const row = focusTarget.row;
  const isLive = Boolean(!activeInfo?.activeCompanion && activeInfo?.activeMainRow?.id === row?.id);
  const regMeta = getRegionMeta(row?.regionId || 'jin');
  const bookmarkRowId = activeInfo?.activeCompanion ? activeInfo?.activeMainRow?.id : null;
  const progress = resolveMainProgressInfo(row, activeInfo, bookmarkRowId);
  return {
    kind: 'main',
    row,
    title: cleanChapterTitle(row?.title || '未知章节'),
    eyebrow: `v${row?.version || ''} · ${row?.isOptional ? row?.kindLabel || '支线' : `第 ${row?.p || 1} 幕`}`,
    regionName: regMeta.name,
    place: row?.place || '',
    date: row?.date || '',
    summary: row?.summary || stripSceneColon(row?.scenes?.[0]) || row?.title || '',
    originNote: row?.isOptional ? '可选支线篇章，独立于主线推进。' : '',
    cast: row?.cast || [],
    scenes: (row?.scenes || []).map(stripSceneColon).filter(Boolean),
    openings: row?.openings || [],
    artRelPath: row?.artRelPath || resolveChapterArtRelPath(null, roverVariant, row?.regionId),
    parts: [],
    actIdx: 0,
    isLive,
    progress,
    backLabel: '‹ 返回路线',
  };
}

/**
 * 计算同地区相邻章节或支线多幕上下幕只读预览目标
 */
export function resolveAdjacentFolioTarget(focusTarget, rows, companionList, dir) {
  if (!focusTarget || (dir !== -1 && dir !== 1)) return null;
  if (focusTarget.kind === 'companion') {
    const cInfo = (companionList || []).find((c) => c.character === focusTarget.character) || {
      character: focusTarget.character,
    };
    const parts = resolveCompanionActs(cInfo);
    const nextIdx = (Number(focusTarget.actIdx) || 0) + dir;
    if (nextIdx < 0 || nextIdx >= parts.length) return null;
    return { kind: 'companion', character: focusTarget.character, actIdx: nextIdx };
  }
  const row = focusTarget.row;
  if (!row || !Array.isArray(rows)) return null;
  const regionRows = rows.filter((r) => r.regionId === row.regionId);
  const idx = regionRows.findIndex((r) => r.id === row.id);
  const nextRow = idx >= 0 ? regionRows[idx + dir] : null;
  return nextRow ? { kind: 'main', row: nextRow } : null;
}

/**
 * 渲染全屏卷宗页与底部操作栏
 */
export function renderFolioView({
  shadowRoot,
  hostWin,
  focusTarget,
  activeInfo,
  rows,
  companionList,
  statData,
  depth,
  ledgerTab,
  brokenImageCount,
  roverVariant,
  isStale,
  folioDisposables,
  handlers,
  displayMode = 'full',
}) {
  const panel = shadowRoot?.querySelector('.detail.folio');
  if (!panel) return;
  const doc = shadowRoot.ownerDocument;
  const isMinimal = displayMode === 'minimal';
  const prevScrollTop = panel.querySelector('.folio-scroll')?.scrollTop || 0;
  const prevId = panel.dataset.folioKey || '';

  const model = resolveFolioModel(focusTarget, activeInfo, companionList, roverVariant);
  const nextFolioKey = model.kind === 'companion' ? `comp:${model.character}:${model.actIdx}` : `main:${model.row?.id || ''}`;
  const openDetails = prevId === nextFolioKey
    ? {
        meta: Boolean(panel.querySelector('.folio-meta details')?.open),
        more: Boolean(panel.querySelector('.stage-more')?.open),
        hint: Boolean(panel.querySelector('.hint-details')?.open),
        lead: Boolean(panel.querySelector('.folio-lead-fold')?.open),
        effect: Boolean(panel.querySelector('.effect-editor')?.open),
      }
    : null;

  panel.classList.toggle('is-minimal', isMinimal);
  panel.dataset.displayMode = isMinimal ? 'minimal' : 'full';
  if (isMinimal) {
    panel.style.setProperty('--folio-art', 'none');
  } else {
    applyReliableBgVar(panel, '--folio-art', model.artRelPath, isStale, handlers?.onBgError);
  }

  const top = el(doc, 'header', 'folio-top');
  const backBtn = btn(doc, model.backLabel, 'folio-back', 'folio-back');
  const exitBtn = btn(doc, '×', 'folio-exit', 'close-trail');
  exitBtn.setAttribute('aria-label', '关闭漂泊行迹');
  const topActions = el(doc, 'div', 'folio-top-actions');
  const prevTarget = resolveAdjacentFolioTarget(focusTarget, rows, companionList, -1);
  const nextTarget = resolveAdjacentFolioTarget(focusTarget, rows, companionList, 1);
  if (prevTarget || nextTarget) {
    const isCompanionActs = focusTarget.kind === 'companion' && model.parts.length > 1;
    const nav = el(doc, 'div', 'folio-nav');
    const prevBtn = btn(doc, isCompanionActs ? '‹ 上一幕' : '‹ 上一节', 'folio-nav-btn', 'folio-prev');
    prevBtn.disabled = !prevTarget;
    if (prevTarget) prevBtn.title = prevTarget.kind === 'main' ? prevTarget.row.title : `第 ${prevTarget.actIdx + 1} 幕`;
    const nextBtn = btn(doc, isCompanionActs ? '下一幕 ›' : '下一节 ›', 'folio-nav-btn', 'folio-next');
    nextBtn.disabled = !nextTarget;
    if (nextTarget) nextBtn.title = nextTarget.kind === 'main' ? nextTarget.row.title : `第 ${nextTarget.actIdx + 1} 幕`;
    nav.append(prevBtn, nextBtn);
    topActions.append(nav);
  }
  topActions.append(exitBtn);
  top.append(backBtn, el(doc, 'span', 'folio-region', model.regionName), topActions);

  const scroll = el(doc, 'div', 'folio-scroll');
  const spread = el(doc, 'div', 'folio-spread');
  const left = el(doc, 'div', 'folio-left');
  const right = el(doc, 'div', 'folio-right');

  const hero = el(doc, 'div', isMinimal ? 'folio-hero is-minimal' : 'folio-hero img-slot');
  const titleWrap = el(doc, 'div', 'folio-title');
  const titleMeta = el(doc, 'div', 'folio-title-meta');
  titleMeta.append(el(doc, 'span', 'eyebrow', model.eyebrow), createStatePill(doc, model.progress));
  titleWrap.append(titleMeta, el(doc, 'h1', '', cleanChapterTitle(model.title)));
  if (isMinimal) {
    hero.append(titleWrap);
  } else {
    hero.setAttribute('data-img-box', 'true');
    const heroImg = doc.createElement('img');
    heroImg.alt = model.title;
    heroImg.draggable = false;
    heroImg.dataset.assetPath = model.artRelPath;
    heroImg.dataset.imgState = 'loading';
    heroImg.src = resolveAssetUrl(model.artRelPath, 0);
    const heroFallback = el(doc, 'span', 'img-fallback');
    heroFallback.style.justifyContent = 'flex-start';
    heroFallback.style.paddingTop = '18px';
    heroFallback.append(el(doc, 'span', '', '章节插画加载失败'), btn(doc, '点击重试', 'img-retry-btn', 'retry-img'));
    hero.append(heroImg, heroFallback, el(doc, 'div', 'folio-hero-scrim'), titleWrap);
  }

  const meta = el(doc, 'div', 'folio-meta');
  if (model.place) meta.append(el(doc, 'span', '', model.place));
  if (model.date) meta.append(el(doc, 'span', '', model.date));
  if (model.openings.length > 0) {
    const opDet = el(doc, 'details');
    opDet.append(el(doc, 'summary', '', '关联开场剧情'));
    for (const op of model.openings) {
      opDet.append(el(doc, 'p', '', `${op.名称} · ${op.时间}${op.后日谈 ? ' · 后日谈' : ''}`));
    }
    meta.append(opDet);
  }

  let lead;
  if (isMinimal) {
    lead = el(doc, 'details', 'folio-lead-fold folio-surface');
    lead.append(el(doc, 'summary', '', '剧情概览'), el(doc, 'p', '', model.summary));
    if (model.originNote) lead.append(el(doc, 'small', '', model.originNote));
  } else {
    lead = el(doc, 'section', 'folio-lead folio-surface');
    lead.append(el(doc, 'h2', '', '剧情概览'), el(doc, 'p', '', model.summary));
    if (model.originNote) lead.append(el(doc, 'small', '', model.originNote));
  }

  const presentPeople = model.isLive ? extractPresentCast(statData) : null;
  const peopleList = presentPeople !== null ? presentPeople : model.cast.map((name) => ({ name }));
  const whoSec = el(doc, 'section', 'folio-cast folio-surface');
  whoSec.append(
    el(doc, 'h2', '', presentPeople !== null ? '在场人物' : '本篇登场人物'),
    peopleList.length > 0 ? buildCastList(doc, peopleList, roverVariant, isMinimal) : el(doc, 'p', 'record-empty', '当前暂无在场人物。')
  );
  left.append(hero, meta, lead, whoSec);

  const plot = statData?.剧情 || {};
  const prog = plot.主线进度 || {};
  const stageSec = el(doc, 'section', 'folio-stage folio-surface');
  const stageHead = el(doc, 'div', 'folio-section-head');
  stageHead.append(el(doc, 'h2', '', '当前剧情'), el(doc, 'span', `state-mark${model.isLive ? '' : ' is-preview'}`, model.isLive ? '当前现场' : '篇章预览'));

  const nowEvent = model.isLive
    ? cleanLedgerDisplayValue(prog.当前事件) || model.scenes[0] || model.title
    : model.scenes[0] || model.title;
  stageSec.append(stageHead, el(doc, 'h3', 'current-event', stripSceneColon(nowEvent)));

  if (model.isLive) {
    stageSec.append(
      appendFacts(doc, [
        ['当前节点', cleanLedgerDisplayValue(prog.当前节点)],
        ['下一节点', cleanLedgerDisplayValue(prog.下一节点)],
        ['长期目标', cleanLedgerDisplayValue(plot.当前长期目标)],
        ['当前时间', formatSolarisTime(statData?.世界?.当前时间 || '')],
      ])
    );
    const modeLabel = activeInfo.activeCompanion ? '支线任务' : activeInfo.isPostScript ? '后日谈' : '主线剧情';
    const floorText = depth <= 0 ? '开局阶段' : `第 ${depth} 轮对话`;
    const lockText = depth <= 0 ? '开始对话后即可操作' : statData?._trans_prompt ? '篇章过渡中（发送下一轮对话或撤销操作后解除）' : '正常';
    const more = el(doc, 'details', 'stage-more');
    more.append(
      el(doc, 'summary', '', '更多进度'),
      appendFacts(doc, [
        ['已完成事件', cleanLedgerDisplayValue(prog.已完成事件)],
        ['已完成节点', cleanLedgerDisplayValue(prog.已完成节点)],
        ['章节终止条件', cleanLedgerDisplayValue(plot.章节终止条件)],
        ['战斗状态', plot.战斗状态 || ''],
        ['当前模式', modeLabel],
        ['对话楼层', floorText],
        ['操作状态', lockText],
      ])
    );
    stageSec.append(more);
  } else {
    stageSec.append(
      appendFacts(doc, [
        ['篇首地点', model.place],
        ['包含场景', model.scenes.length > 0 ? `${model.scenes.length} 个场景` : ''],
      ])
    );
  }

  right.append(stageSec);
  appendChoiceHints(doc, right);
  const journalSec = buildJournalSection({ doc, hostWin, plot, model, ledgerTab, depth, disposables: folioDisposables, onSaveOffset: handlers.onSaveOffset });
  journalSec?.classList?.add('folio-surface');
  right.append(journalSec);

  spread.append(left, right);
  scroll.append(spread);

  const dock = buildChapterDock(doc, model, activeInfo, statData, depth, brokenImageCount, folioDisposables, {
    ...handlers,
    isStale,
    isMinimal,
  });
  panel.replaceChildren(top, scroll, dock);
  panel.dataset.folioKey = nextFolioKey;
  panel.setAttribute('aria-label', `${model.title} · 卷宗`);
  const isEntering = prevId !== nextFolioKey;
  if (isEntering) {
    panel.classList.remove('is-entering');
    void panel.offsetWidth;
    panel.classList.add('is-entering');
  } else {
    panel.classList.remove('is-entering');
  }

  if (openDetails) {
    if (openDetails.meta) { const d = panel.querySelector('.folio-meta details'); if (d) d.open = true; }
    if (openDetails.more) { const d = panel.querySelector('.stage-more'); if (d) d.open = true; }
    if (openDetails.hint) { const d = panel.querySelector('.hint-details'); if (d) d.open = true; }
    if (openDetails.lead) { const d = panel.querySelector('.folio-lead-fold'); if (d) d.open = true; }
    if (openDetails.effect) { const d = panel.querySelector('.effect-editor'); if (d) d.open = true; }
  }

  if (prevId === nextFolioKey) {
    scroll.scrollTop = prevScrollTop;
  } else if (!prevId) {
    backBtn.focus({ preventScroll: true });
  }
}
