/**
 * @file tab-story.js
 * @description 剧情页（page-story）渲染
 */

import { getCurrentSideQuest } from '../../../shared/contracts/companion.js';
import { escHtml } from '../../../shared/utils/dom.js';
import { byId } from '../core/dom-scope.js';
import { getPlotTrailEntrySummary } from '../core/plot-entry.js';
import { icon } from './icons.js';

const safeVal = (v, def = '--') => (v !== undefined && v !== null && v !== '' ? v : def);

function buildStatusCardsHtml(keys, map, opts) {
  if (!keys.length) {
    return `<div style="text-align:center;color:var(--text-muted);font-size:10px;padding:4px">${opts.emptyText}</div>`;
  }
  return keys
    .map((k) => {
      const raw = String(map[k] || '');
      const st = opts.parseStatus ? opts.parseStatus(raw) : '';
      const cls = st && opts.statusClass ? opts.statusClass(st) : '';
      const cleanBody = opts.stripPrefix ? raw.replace(opts.stripPrefix, '') : raw;
      const badgeHtml = opts.toggleAction
        ? `<span class="appt-badge" data-action="${opts.toggleAction}" data-key="${escHtml(k)}" title="${opts.toggleTitle}">${escHtml(st)}</span>`
        : '';
      return `
        <div class="appt-item ${cls}">
          <div style="flex:1;line-height:1.4">
            <div style="font-weight:bold;color:var(--text-hl);margin-bottom:2px">${escHtml(k)}</div>
            <div style="color:var(--text-main);opacity:0.9">${escHtml(cleanBody)}</div>
          </div>
          <div style="display:flex;flex-direction:column;align-items:flex-end;gap:4px;flex:0 0 auto">
            ${badgeHtml}
            <div>
              <span class="log-btn edit" data-action="${opts.editAction}" data-key="${escHtml(k)}" title="修改">${icon('edit')}</span>
              <span class="small-x-btn" data-action="${opts.delAction}" data-key="${escHtml(k)}" title="删除">${icon('x')}</span>
            </div>
          </div>
        </div>`;
    })
    .join('');
}

function buildTriggersHtml(trigs) {
  const isActive = (t) => t && (t.状态 === '进行中' || t.状态 === '正常计时' || t.状态 === '待触发');
  const sorted = trigs
    .map((t, idx) => ({ t, idx, active: isActive(t) }))
    .sort((a, b) => (b.active ? 1 : 0) - (a.active ? 1 : 0) || a.idx - b.idx);
  const activeCount = sorted.filter((i) => i.active).length;
  if (!sorted.length) {
    return { activeCount: 0, html: '<div style="text-align:center;color:var(--text-muted);font-size:10px;padding:4px">暂无触发器</div>' };
  }
  const html = sorted
    .map(({ t, idx, active }) => {
      const stateCls = active ? 'is-active' : 'is-inactive';
      const timerBlock = t.事件计时 ? `<div class="trigger-timer">${escHtml(t.事件计时)}</div>` : '';
      return `
        <div class="trigger-item ${stateCls}">
          <div style="display:flex;flex-direction:column;gap:4px;flex:1;min-width:0;">
            <span class="trigger-badge">${escHtml(t.事件类别 || '事件')}</span>
            <div class="trigger-desc">${escHtml(t.事件简述 || '暂无描述')}</div>
          </div>
          <div style="display:flex;flex-direction:column;align-items:flex-end;flex:0 0 auto;gap:2px;">
            <span class="trigger-status">${escHtml(t.状态)}</span>
            ${timerBlock}
            <div style="margin-top:4px;">
              <span class="log-btn edit" data-action="edit-trigger" data-idx="${idx}" title="修改">${icon('edit')}</span>
              <span class="small-x-btn" data-action="delete-trigger" data-idx="${idx}" title="删除">${icon('x')}</span>
            </div>
          </div>
        </div>`;
    })
    .join('');
  return { activeCount, html };
}

function buildForeshadowsHtml(fores) {
  if (!fores.length) return '<div style="text-align:center;color:var(--text-muted);font-size:10px;padding:4px">暂无伏笔</div>';
  return fores
    .map(
      (f, idx) => `
      <div class="foreshadow-item">
        <div style="flex:1;min-width:0;">
          <div class="foreshadow-content">${escHtml(f.伏笔内容)}</div>
          <div class="foreshadow-expect">→ ${escHtml(f.指向的预期结果)}</div>
        </div>
        <div style="flex:0 0 auto;margin-left:6px">
          <span class="log-btn edit" data-action="edit-foreshadow" data-idx="${idx}" title="修改">${icon('edit')}</span>
          <span class="small-x-btn" data-action="delete-foreshadow" data-idx="${idx}" title="删除">${icon('x')}</span>
        </div>
      </div>`
    )
    .join('');
}

function buildPlotTrailEntryHtml(sd) {
  const summary = getPlotTrailEntrySummary(sd);
  const pendingHintHtml = summary.pendingAiAdvance ? '<span class="story-trail-alert">待确认推进</span>' : '';
  const companionBadgeHtml = summary.unlockedPendingCount > 0 ? `<span class="story-trail-badge">${summary.unlockedPendingCount}</span>` : '';
  return `
    <div class="story-trail-entry">
      <div class="story-trail-summary">
        <div class="story-trail-badges">
          <span class="story-trail-phase">${escHtml(summary.phaseLabel)}</span>
          <span class="story-trail-stat">${escHtml(summary.companionStatLabel)}</span>
        </div>
        ${pendingHintHtml}
      </div>
      <div class="story-trail-actions">
        <button type="button" class="story-trail-primary" id="btn-open-plot-trail" data-action="open-plot-trail" data-view="current" title="打开漂泊行迹">${icon('compass')}<span>打开漂泊行迹</span></button>
        <div class="story-trail-pills">
          <button type="button" class="story-trail-pill" id="btn-open-plot-atlas" data-action="open-plot-trail" data-view="atlas" title="查看地域总览">${icon('layers')}<span>地域总览</span></button>
          <button type="button" class="story-trail-pill" id="btn-open-plot-companions" data-action="open-plot-trail" data-view="companions" title="查看支线">${icon('sparkles')}<span>支线</span>${companionBadgeHtml}</button>
        </div>
      </div>
    </div>`;
}

/**
 * 渲染剧情页（#page-story）
 * @param {Record<string, any>} sd
 */
export function renderStoryTab(sd) {
  const data = sd || {};
  const plot = data.剧情 || {};
  const prog = plot.主线进度 || {};

  const eventsObj = plot.事件 && typeof plot.事件 === 'object' ? plot.事件 : {};
  const isEventDone = (raw) => /事件状态\[已完结\]/.test(String(raw || ''));
  const eventKeys = Object.keys(eventsObj).sort((a, b) => (isEventDone(eventsObj[a]) ? 1 : 0) - (isEventDone(eventsObj[b]) ? 1 : 0));
  const activeEventCount = eventKeys.filter((k) => !isEventDone(eventsObj[k])).length;
  const eventsHtml = buildStatusCardsHtml(eventKeys, eventsObj, {
    emptyText: '暂无重要事件',
    parseStatus: (raw) => raw.match(/事件状态\[([^\]]+)\]/)?.[1] || '进行中',
    statusClass: (st) => (st === '已完结' ? 'done' : ''),
    stripPrefix: /事件状态\[[^\]]+\]\s*\|\s*/,
    toggleAction: 'toggle-plot-event',
    toggleTitle: '点击切换事件状态',
    editAction: 'edit-plot-event',
    delAction: 'delete-plot-event',
  });

  const divObj = plot.分歧 && typeof plot.分歧 === 'object' ? plot.分歧 : {};
  const divKeys = Object.keys(divObj);
  const divsHtml = buildStatusCardsHtml(divKeys, divObj, {
    emptyText: '暂无剧情分歧',
    editAction: 'edit-plot-divergence',
    delAction: 'delete-plot-divergence',
  });

  const appts = plot.约定 && typeof plot.约定 === 'object' ? plot.约定 : {};
  const getApptStatus = (raw) => String(raw || '').match(/约定状态\[([^\]]+)\]/)?.[1] || '待履行';
  const apptKeys = Object.keys(appts).sort((a, b) => (getApptStatus(appts[a]) === '待履行' ? 0 : 1) - (getApptStatus(appts[b]) === '待履行' ? 0 : 1));
  const activeApptCount = apptKeys.filter((k) => getApptStatus(appts[k]) === '待履行').length;
  const apptsHtml = buildStatusCardsHtml(apptKeys, appts, {
    emptyText: '暂无约定',
    parseStatus: getApptStatus,
    statusClass: (st) => (st === '已履行' ? 'done' : st === '已失约' ? 'missed' : ''),
    stripPrefix: /约定状态\[[^\]]+\]\s*\|\s*/,
    toggleAction: 'toggle-appointment',
    toggleTitle: '点击切换约定状态',
    editAction: 'edit-appointment',
    delAction: 'delete-appointment',
  });

  const trigs = Array.isArray(plot.剧情触发器) ? plot.剧情触发器 : [];
  const trigBuilt = buildTriggersHtml(trigs);
  const fores = Array.isArray(plot.伏笔) ? plot.伏笔 : [];
  const foresHtml = buildForeshadowsHtml(fores);

  const storySections = [
    { order: 0, title: '重要事件', count: eventKeys.length, activeCount: activeEventCount, minimalHide: true, addAction: 'add-plot-event', clearAction: 'delete-all-plot-events', bodyHtml: eventsHtml },
    { order: 1, title: '剧情分歧', count: divKeys.length, activeCount: divKeys.length, minimalHide: true, addAction: 'add-plot-divergence', clearAction: 'delete-all-plot-divergences', bodyHtml: divsHtml },
    { order: 2, title: '约定', count: apptKeys.length, activeCount: activeApptCount, minimalHide: false, addAction: 'add-appointment', clearAction: 'delete-all-appointments', bodyHtml: apptsHtml },
    { order: 3, title: '剧情触发器', count: trigs.length, activeCount: trigBuilt.activeCount, minimalHide: true, addAction: 'add-trigger', clearAction: 'delete-all-triggers', bodyHtml: trigBuilt.html },
    { order: 4, title: '暗线伏笔', count: fores.length, activeCount: fores.length, minimalHide: true, addAction: 'add-foreshadow', clearAction: 'delete-all-foreshadows', bodyHtml: foresHtml },
  ].sort((a, b) => (b.count !== a.count ? b.count - a.count : b.activeCount !== a.activeCount ? b.activeCount - a.activeCount : a.order - b.order));

  const sectionsHtml = storySections
    .map((sec) => {
      const cls = sec.minimalHide ? 'data-block mvu-minimal-hide' : 'data-block';
      const titleText = sec.count > 0 ? `${sec.title} (${sec.count})` : sec.title;
      const clearBtn = sec.count > 0 ? `<span class="reset-btn" style="border:none;background:transparent;font-weight:normal;" data-action="${sec.clearAction}">${icon('trash')} 一键清空</span>` : '';
      return `
        <div class="${cls}">
          <div class="block-header" style="display:flex;justify-content:space-between;align-items:baseline;">
            <span>${titleText}</span>
            <div>
              <span class="reset-btn" style="border:none;background:transparent;font-weight:normal;margin-right:${sec.count > 0 ? '4px' : '0'};" data-action="${sec.addAction}">${icon('plus')} 添加</span>
              ${clearBtn}
            </div>
          </div>
          <div>${sec.bodyHtml}</div>
        </div>`;
    })
    .join('');

  const curSide = getCurrentSideQuest(data);
  const compRow = curSide ? `<div class="row"><span class="label">当前支线</span><span class="val hl">${escHtml(curSide)}</span></div>` : '';
  const page = byId('page-story');
  if (!page) return;
  page.innerHTML = `
    <div class="data-block">
      <div class="block-header"><span>命途航标</span></div>
      ${buildPlotTrailEntryHtml(data)}
      <div class="row"><span class="label">剧情版本</span><span class="val hl">${escHtml(safeVal(plot.剧情显示))}</span></div>
      <div class="row"><span class="label">后日谈</span><span class="val">${String(plot.是否为后日谈) === 'true' ? '是' : '否'}</span></div>
      ${compRow}
      <div class="row"><span class="label">长期目标</span><span class="val editable-text" title="点击修改目标" data-action="edit-goal">${escHtml(safeVal(plot.当前长期目标))}</span></div>
      <div class="row"><span class="label">当前事件</span><span class="val editable-text" title="点击修改当前事件" data-action="edit-story-var" data-key="当前事件" data-label="当前事件">${escHtml(safeVal(prog.当前事件))}</span></div>
      <div class="row"><span class="label">当前节点</span><span class="val editable-text" title="点击修改当前节点" data-action="edit-story-var" data-key="当前节点" data-label="当前节点">${escHtml(safeVal(prog.当前节点))}</span></div>
      <div class="row"><span class="label">下一节点</span><span class="val editable-text" title="点击修改下一节点" data-action="edit-story-var" data-key="下一节点" data-label="下一节点">${escHtml(safeVal(prog.下一节点))}</span></div>
      <div class="row-divider"></div>
      <div class="row"><span class="label">上一事件</span><span class="val editable-text" title="点击修改上一事件" data-action="edit-story-var" data-key="已完成事件" data-label="上一事件">${escHtml(safeVal(prog.已完成事件))}</span></div>
      <div class="row"><span class="label">上一节点</span><span class="val editable-text" title="点击修改上一节点" data-action="edit-story-var" data-key="已完成节点" data-label="上一节点">${escHtml(safeVal(prog.已完成节点))}</span></div>
      <div class="row"><span class="label">终止条件</span><span class="val editable-text" title="点击修改终止条件" data-action="edit-story-var" data-key="章节终止条件" data-label="章节终止条件">${escHtml(safeVal(plot.章节终止条件))}</span></div>
    </div>
    ${sectionsHtml}`;
}
