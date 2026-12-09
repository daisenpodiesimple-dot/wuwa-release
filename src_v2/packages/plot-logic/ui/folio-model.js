/**
 * @file folio-model.js
 * @description 卷宗详情数据模型归一化与相邻章节/幕次目标解析
 */

import { getSideQuestDisplayName } from '../../../shared/contracts/companion.js';
import { COMPANION_CATALOG } from '../data/catalog.js';
import { cleanChapterTitle, stripSceneColon } from './dom-kit.js';
import { getRegionMeta, resolveChapterArtRelPath } from './media-loader.js';
import { resolveCompanionActs, resolveMainProgressInfo } from './progress-model.js';

export function resolveFolioModel(focusTarget, activeInfo, companionList, roverVariant) {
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
    eyebrow: `v${row?.version || ''} · 第 ${row?.p || 1} 幕`,
    regionName: regMeta.name,
    place: row?.place || '',
    date: row?.date || '',
    summary: row?.summary || stripSceneColon(row?.scenes?.[0]) || row?.title || '',
    originNote: '',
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
