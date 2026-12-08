/**
 * @file tab-user-story.js
 * @description 状态页（page-user）与剧情页（page-story）渲染
 */

import { escHtml } from '../../../shared/utils/dom.js';
import { resolvePlayerShellCredits, formatShellCredits } from '../../../shared/contracts/economy-constants.js';
import { renderShellCreditIconImg } from '../../../shared/contracts/economy-icons.js';
import { byId, getUserName } from '../core/dom-scope.js';
import { getPlotTrailEntrySummary } from '../core/plot-entry.js';
import { getProfileCached, buildProfileExtraRows } from '../core/profile-store.js';
import { icon } from './icons.js';

let userRenderSeq = 0;

const safeVal = (v, def = '--') => (v !== undefined && v !== null && v !== '' ? v : def);

function buildSexMonitorHtml(u, chars, userName) {
  const activeSex = [];
  const uSex = u.性爱状态 || {};
  if (String(uSex.是否正在性爱) === 'true') {
    activeSex.push({
      name: userName,
      progress: uSex.高潮进度 || 0,
      count: uSex.高潮计数 || 0,
      max: uSex._高潮次数上限 || 5,
      type: 'user',
    });
  }
  for (const k of Object.keys(chars)) {
    const cSex = chars[k]?.性爱状态;
    if (cSex && String(cSex.是否正在性爱) === 'true') {
      activeSex.push({
        name: k,
        progress: cSex.高潮进度 || 0,
        count: cSex.高潮计数 || 0,
        max: cSex._高潮次数上限 || 5,
        type: 'fem',
      });
    }
  }
  if (!activeSex.length) return '';
  const rows = activeSex
    .map(
      (d) => `
      <div class="sex-row">
        <div class="sex-row-text" style="display:flex;justify-content:space-between;"><span>${escHtml(d.name)}</span><span>${d.count}/${d.max}次</span></div>
        <div class="progress-track"><div class="progress-bar ${d.type === 'user' ? 'pb-user' : 'pb-fem'}" style="width:${d.progress}%"></div></div>
      </div>`
    )
    .join('');
  return `<div id="sex-monitor" class="sex-monitor-box"><div class="sex-monitor-title">${icon('heart')} 性爱状态</div>${rows}</div>`;
}

function buildRecordTags(obj, field, addLabel) {
  const map = obj && typeof obj === 'object' ? obj : {};
  const keys = Object.keys(map);
  let out = keys
    .map(
      (k) =>
        `<span class="item-tag" data-action="manage-player-record" data-field="${escHtml(field)}" data-key="${escHtml(k)}" title="${escHtml(String(map[k] || ''))}">${escHtml(k)}</span>`
    )
    .join('');
  out += `<span class="item-tag" style="border-style:dashed;opacity:0.8;margin-left:${keys.length ? '4px' : '0'}" data-action="add-player-record" data-field="${escHtml(field)}" title="${escHtml(addLabel)}">${icon('plus')} ${escHtml(addLabel)}</span>`;
  return { count: keys.length, html: out };
}

function buildRelationsHtml(chars) {
  const keys = Object.keys(chars).sort((a, b) => {
    const aHere = String(chars[a]?.是否在场) === 'true';
    const bHere = String(chars[b]?.是否在场) === 'true';
    return aHere === bHere ? 0 : aHere ? -1 : 1;
  });
  if (!keys.length) return '<span style="color:var(--text-muted);font-size:10px">暂无</span>';
  return keys
    .map((n) => {
      const c = chars[n] || {};
      const opacityStyle = String(c.是否在场) === 'true' ? '' : 'opacity:0.5;';
      const fav = c.对主角关系?.好感度 ?? 0;
      return `<span class="item-tag" style="border-color:var(--accent-color);${opacityStyle}">${escHtml(n)} <span class="editable-heart" style="color:#fb7185;" title="点击修改好感度" data-action="edit-affection" data-char="${escHtml(n)}">${icon('heart')}${fav}</span></span>`;
    })
    .join('');
}

/**
 * 渲染状态页（#page-user）
 * @param {Record<string, any>} sd
 */
export async function renderUserTab(sd) {
  const mySeq = ++userRenderSeq;
  const data = sd || {};
  const u = data.玩家 || {};
  const w = data.世界 || {};
  const bag = u.物品栏 || {};
  const abilities = u.共鸣能力 || {};
  const chars = data.角色 || {};
  const userName = getUserName();

  const sexHtml = buildSexMonitorHtml(u, chars, userName);
  const uGender = u.性别 || '男';
  const isDrifter = String(u.是否是漂泊者) === 'true';
  const isUSex = String(u.性爱状态?.是否正在性爱) === 'true';
  const npc = w.NPC漂泊者 || {};
  const npcStr = String(npc.是否存在) === 'true' ? `存在 (${npc.性别 || '女'})` : '无';

  const abilityKeys = Object.keys(abilities);
  const abilityHtml =
    abilityKeys
      .map(
        (k) =>
          `<span class="item-tag" style="border-color:var(--accent-color)" data-action="manage-ability" data-ability="${escHtml(k)}" title="${escHtml(abilities[k])}">${escHtml(k)}</span>`
      )
      .join('') +
    `<span class="item-tag" style="border-style:dashed;opacity:0.8;margin-left:${abilityKeys.length ? '4px' : '0'}" data-action="add-ability" title="添加共鸣能力">${icon('plus')} 添加能力</span>`;

  const bagKeys = Object.keys(bag);
  const bagHtml =
    bagKeys
      .map(
        (k) =>
          `<span class="item-tag" data-action="manage-item" data-item="${escHtml(k)}">${escHtml(k)} x${bag[k].数量}</span>`
      )
      .join('') +
    `<span class="item-tag" style="border-style:dashed;opacity:0.8;margin-left:${bagKeys.length ? '4px' : '0'}" data-action="add-item" title="添加新物品">${icon('plus')} 添加物品</span>`;

  const creditsNum = resolvePlayerShellCredits(data);
  const tokensData = buildRecordTags(u.信物, '信物', '添加信物');
  const assetsData = buildRecordTags(u.资产, '资产', '添加资产');
  const debtsData = buildRecordTags(u.债务, '债务', '添加债务');
  const relHtml = buildRelationsHtml(chars);

  const profile = await getProfileCached();
  if (mySeq !== userRenderSeq) return;
  const profileMode = profile?.模式 || (isDrifter ? '原著漂泊者' : '完全自定义');
  const combatScheme = profile?.战力方案 || profile?.战斗信息?.战力方案 || '官方';
  const showAbilityBlock =
    abilityKeys.length > 0 ||
    profileMode === '共鸣者' ||
    (profileMode === '自定义漂泊者' && combatScheme === '自填');
  const extraRows = buildProfileExtraRows(profile, u);
  const resStateRaw = String(u.共鸣状态 || '').trim();
  const resStateRow =
    resStateRaw && !['无', '正常', '常态'].includes(resStateRaw)
      ? `<div class="row mvu-minimal-hide"><span class="label">共鸣状态</span><span class="val editable-text" data-action="edit-user-field" data-field="共鸣状态">${escHtml(resStateRaw)}</span></div>`
      : '';

  const userBlock = `
    <div class="data-block">
      <div class="block-header" style="display:flex;justify-content:space-between;align-items:baseline;">
        <span>${escHtml(userName)}档案</span>
        <span class="reset-btn" style="border:none;background:transparent;font-weight:normal;" data-action="open-profile-edit" title="编辑个人档案">${icon('edit')} 编辑档案</span>
      </div>
      <div class="user-kpi-grid">
        <div class="user-kpi-cell" data-action="edit-user-gender" title="点击修改性别">
          <div class="user-kpi-label">性别</div>
          <div class="user-kpi-val">${escHtml(uGender)}</div>
        </div>
        <div class="user-kpi-cell" data-action="edit-user-rover" title="点击切换身份">
          <div class="user-kpi-label">身份</div>
          <div class="user-kpi-val" style="color:${isDrifter ? 'var(--accent-color)' : 'inherit'}">${isDrifter ? '漂泊者' : '原创'}</div>
        </div>
        <div class="user-kpi-cell mvu-minimal-hide" data-action="edit-user-field" data-field="身体状态" title="${escHtml(safeVal(u.身体状态, '健康'))}（点击修改身体状态）">
          <div class="user-kpi-label">身体</div>
          <div class="user-kpi-val">${escHtml(safeVal(u.身体状态, '健康'))}</div>
        </div>
        <div class="user-kpi-cell" data-action="toggle-user-sex" title="点击切换性爱状态">
          <div class="user-kpi-label">状态</div>
          <div class="user-kpi-val" style="color:${isUSex ? '#f472b6' : '#4ade80'}">${isUSex ? `${icon('flame')} 性爱中` : `${icon('check')} 正常`}</div>
        </div>
      </div>
      <div class="row"><span class="label">贝币</span><span class="val editable-text" style="color:var(--accent-color);font-weight:bold;" title="点击修改贝币余额" data-action="edit-user-credits">${renderShellCreditIconImg(14)} <span style="margin-left:3px;">${escHtml(formatShellCredits(creditsNum))} 贝币</span></span></div>
      <div class="row"><span class="label">身份设定</span><span class="val editable-text" title="点击修改身份" data-action="edit-user-field" data-field="身份与额外设定">${escHtml(safeVal(u.身份与额外设定))}</span></div>
      <div class="row mvu-minimal-hide"><span class="label">当前穿着</span><span class="val editable-text" title="点击修改穿着" data-action="edit-user-field" data-field="当前穿着">${escHtml(safeVal(u.当前穿着))}</span></div>
      ${resStateRow}
      <div class="row"><span class="label">NPC漂泊者</span><span class="val editable-text" title="点击修改NPC漂泊者" data-action="edit-npc-rover">${escHtml(npcStr)}</span></div>
      ${extraRows ? `<div class="char-card-divider"></div>${extraRows}` : ''}
    </div>`;

  const abilityBlockHtml = showAbilityBlock
    ? `<div class="data-block mvu-minimal-hide"><div class="block-header">共鸣能力</div><div class="tag-list">${abilityHtml}</div></div>`
    : '';

  const debtBlock = debtsData.count
    ? `<div style="font-size:10px;color:#fb7185;margin-bottom:3px">债务</div><div class="tag-list">${debtsData.html}</div>`
    : `<div style="margin-top:6px"><span class="item-tag" style="border-style:dashed;opacity:0.75;font-size:10px" data-action="add-player-record" data-field="债务" title="记录借款或欠款">${icon('plus')} 记录债务</span></div>`;

  const bagBlockHtml = `<div class="data-block"><div class="block-header">物品栏</div><div class="tag-list">${bagHtml}</div></div>`;
  const economyBlockHtml = `
    <div class="data-block">
      <div class="block-header">信物与资产</div>
      <div style="font-size:10px;color:var(--text-sub);margin-bottom:3px">信物</div>
      <div class="tag-list" style="margin-bottom:6px">${tokensData.html}</div>
      <div style="font-size:10px;color:var(--text-sub);margin-bottom:3px">资产</div>
      <div class="tag-list"${debtsData.count ? ' style="margin-bottom:6px"' : ''}>${assetsData.html}</div>
      ${debtBlock}
    </div>`;
  const relBlockHtml = `<div class="data-block"><div class="block-header">人际关系网</div><div class="tag-list">${relHtml}</div></div>`;

  const page = byId('page-user');
  if (!page) return;
  page.innerHTML = `
    <div class="user-layout-grid">
      <div class="user-col-main">${sexHtml}${userBlock}</div>
      <div class="user-col-side mvu-minimal-hide">${abilityBlockHtml}${bagBlockHtml}${economyBlockHtml}${relBlockHtml}</div>
    </div>`;
}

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
      const timerBlock = t.事件计时
        ? `<div class="trigger-timer">${escHtml(t.事件计时)}</div>`
        : '';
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
  const pendingHintHtml = summary.pendingAiAdvance
    ? '<span class="story-trail-alert">待确认推进</span>'
    : '';
  const companionBadgeHtml =
    summary.unlockedPendingCount > 0
      ? `<span class="story-trail-badge">${summary.unlockedPendingCount}</span>`
      : '';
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
          <button type="button" class="story-trail-pill" id="btn-open-plot-companions" data-action="open-plot-trail" data-view="companions" title="查看伴星支线">${icon('sparkles')}<span>伴星支线</span>${companionBadgeHtml}</button>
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

  const compRow = plot.当前伴星
    ? `<div class="row"><span class="label">当前伴星</span><span class="val hl">${escHtml(plot.当前伴星)}</span></div>`
    : '';

  const trailEntryHtml = buildPlotTrailEntryHtml(data);

  const page = byId('page-story');
  if (!page) return;
  page.innerHTML = `
    <div class="data-block">
      <div class="block-header"><span>命途航标</span></div>
      ${trailEntryHtml}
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
