/**
 * @file tab-user-story.js
 * @description 顶栏、状态页（page-user）与剧情页（page-story）渲染
 */

import { escHtml } from '../../../shared/utils/dom.js';
import { resolvePlayerShellCredits, formatShellCredits } from '../../../shared/contracts/economy-constants.js';
import { renderShellCreditIconImg } from '../../../shared/contracts/economy-icons.js';
import { state } from '../core/state-settings.js';
import { getProfileCached, buildProfileExtraRows } from '../core/profile-store.js';

export function syncHeaderLayoutMode() {
  const header = document.querySelector('.tide-header');
  const locBox = document.getElementById('head-loc');
  const rightEl = header?.querySelector('.header-right');
  const row1 = document.getElementById('head-row1');
  if (!header || !locBox || !rightEl) return;
  const wasExpanded = Boolean(row1?.classList.contains('is-expanded'));
  if (row1 && wasExpanded) row1.classList.remove('is-expanded');
  header.classList.remove('is-two-row');
  const cs = window.getComputedStyle(header);
  const availW = header.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
  const needTwoRow = availW > 0 && (locBox.scrollWidth > locBox.clientWidth + 1 || locBox.scrollWidth + rightEl.offsetWidth + 10 > availW);
  if (needTwoRow) {
    header.classList.add('is-two-row');
    if (row1 && wasExpanded) row1.classList.add('is-expanded');
  } else if (row1) {
    row1.classList.remove('is-expanded');
  }
}

export function renderHeader(sd) {
  const safe = (v, def = '--') => (v !== undefined && v !== null && v !== '' ? v : def);
  const w = sd.世界 || {};
  const plot = sd.剧情 || {};
  const locText = safe(w.所在地点, '未知区域');
  const weatherText = w.天气 ? String(w.天气).trim() : '';
  const envText = w.环境状态 && w.环境状态 !== '平静' ? String(w.环境状态).trim() : '';
  const isCombat = plot.战斗状态 === '战斗中';
  const combatChip = isCombat ? '<span class="env-chip combat" style="margin-left:0;margin-right:4px;">⚔ 战斗中</span>' : '';
  const weatherChip = weatherText
    ? `<span class="env-chip head-editable" data-head-field="weather" title="双击修改天气">${escHtml(weatherText)}</span>`
    : '';
  const envChip = envText
    ? `<span class="env-chip head-editable" data-head-field="env" title="双击修改环境状态">${escHtml(envText)}</span>`
    : '';

  $('#head-loc').html(
    `${combatChip}<span class="loc-place-item">📍 <span class="txt-gradient head-editable" data-head-field="loc" title="双击修改地点">${escHtml(locText)}</span></span>${weatherChip}${envChip}`
  );
  const creditsNum = resolvePlayerShellCredits(sd);
  $('#head-credits').html(
    `<span class="head-editable credits-badge-inner" data-head-field="credits" title="双击修改贝币余额">${renderShellCreditIconImg(13)}<span class="credits-badge-val">${escHtml(formatShellCredits(creditsNum))}</span></span>`
  );
  $('#head-time').html(
    '<span class="head-editable" data-head-field="time" title="双击修改时间">' + escHtml(safe(w.当前时间)) + '</span>'
  );

  const btn = $('#inj-toggle-btn');
  if (btn.length) {
    if (state.isInjectionEnabled) btn.addClass('active');
    else btn.removeClass('active');
  }
  syncHeaderLayoutMode();
  requestAnimationFrame(syncHeaderLayoutMode);
}

export async function renderUserTab(sd) {
  const safe = (v, def = '--') => (v !== undefined && v !== null && v !== '' ? v : def);
  const u = sd.玩家 || {};
  const w = sd.世界 || {};
  const bag = u.物品栏 || {};
  const abilities = u.共鸣能力 || {};
  const chars = sd.角色 || {};

  const activeSex = [];
  const uSex = u.性爱状态 || {};
  if (String(uSex.是否正在性爱) === 'true') {
    activeSex.push({
      name: '{{user}}',
      progress: uSex.高潮进度 || 0,
      count: uSex.高潮计数 || 0,
      max: uSex._高潮次数上限 || 5,
      type: 'user',
    });
  }
  Object.keys(chars).forEach((k) => {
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
  });

  let sexHtml = '';
  if (activeSex.length > 0) {
    sexHtml =
      `<div id="sex-monitor" class="sex-monitor-box">
          <div style="font-size:11px;color:var(--accent-color);margin-bottom:4px;font-weight:bold">♥ 性爱状态</div>` +
      activeSex
        .map(
          (d) => `
          <div class="sex-row">
              <div class="sex-row-text" style="display:flex;justify-content:space-between;"><span>${escHtml(d.name)}</span><span>${d.count}/${d.max}次</span></div>
              <div class="progress-track"><div class="progress-bar ${d.type === 'user' ? 'pb-user' : 'pb-fem'}" style="width:${d.progress}%"></div></div>
          </div>`
        )
        .join('') +
      '</div>';
  }

  const uGender = u.性别 || '男';
  const isDrifter = String(u.是否是漂泊者) === 'true';
  const isUSex = String(uSex.是否正在性爱) === 'true';
  const npc = w.NPC漂泊者 || {};
  const npcStr = String(npc.是否存在) === 'true' ? `存在 (${npc.性别 || '女'})` : '无';

  const abilityKeys = Object.keys(abilities);
  let abilityHtml = abilityKeys
    .map(
      (k) =>
        `<span class="item-tag" style="border-color:var(--accent-color)" data-action="manage-ability" data-ability="${escHtml(k)}" title="${escHtml(abilities[k])}">${escHtml(k)}</span>`
    )
    .join('');
  abilityHtml += `<span class="item-tag" style="border-style:dashed;opacity:0.8;margin-left:${abilityKeys.length ? '4px' : '0'}" data-action="add-ability" title="添加共鸣能力">➕ 添加能力</span>`;

  const bagArr = Object.keys(bag);
  let bagHtml = bagArr
    .map(
      (k) =>
        `<span class="item-tag" data-action="manage-item" data-item="${escHtml(k)}">${escHtml(k)} x${bag[k].数量}</span>`
    )
    .join('');
  bagHtml += `<span class="item-tag" style="border-style:dashed; opacity:0.8; margin-left: ${bagArr.length ? '4px' : '0'}" data-action="add-item" title="添加新物品">➕ 添加物品</span>`;

  const creditsNum = resolvePlayerShellCredits(sd);
  const renderRecordTags = (obj, field, addLabel) => {
    const map = obj && typeof obj === 'object' ? obj : {};
    const keys = Object.keys(map);
    let out = keys
      .map(
        (k) =>
          `<span class="item-tag" data-action="manage-player-record" data-field="${escHtml(field)}" data-key="${escHtml(k)}" title="${escHtml(String(map[k] || ''))}">${escHtml(k)}</span>`
      )
      .join('');
    out += `<span class="item-tag" style="border-style:dashed;opacity:0.8;margin-left:${keys.length ? '4px' : '0'}" data-action="add-player-record" data-field="${escHtml(field)}" title="${escHtml(addLabel)}">➕ ${escHtml(addLabel)}</span>`;
    return { count: keys.length, html: out };
  };
  const tokensData = renderRecordTags(u.信物, '信物', '添加信物');
  const assetsData = renderRecordTags(u.资产, '资产', '添加资产');
  const debtsData = renderRecordTags(u.债务, '债务', '添加债务');

  const allCharKeys = Object.keys(chars).sort((a, b) => {
    const aHere = String(chars[a]?.是否在场) === 'true';
    const bHere = String(chars[b]?.是否在场) === 'true';
    if (aHere === bHere) return 0;
    return aHere ? -1 : 1;
  });

  const relHtml = allCharKeys.length
    ? allCharKeys
        .map((n) => {
          const c = chars[n] || {};
          const isHere = String(c.是否在场) === 'true';
          const opacityStyle = isHere ? '' : 'opacity:0.5;';
          const fav = c.对主角关系?.好感度 ?? 0;
          return `<span class="item-tag" style="border-color:var(--accent-color);${opacityStyle}">${escHtml(n)} <span class="editable-heart" style="color:#fb7185;" title="点击修改好感度" data-action="edit-affection" data-char="${escHtml(n)}">❤${fav}</span></span>`;
        })
        .join('')
    : '<span style="color:#666;font-size:10px">暂无</span>';

  const profile = await getProfileCached();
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
              <span>{{user}}档案</span>
              <span class="reset-btn" style="border:none;background:transparent;font-weight:normal;" data-action="open-profile-edit" title="编辑个人档案">✏️ 编辑档案</span>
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
              <div class="user-kpi-cell mvu-minimal-hide" data-action="edit-user-field" data-field="身体状态" title="${escHtml(safe(u.身体状态, '健康'))}（点击修改身体状态）">
                  <div class="user-kpi-label">身体</div>
                  <div class="user-kpi-val">${escHtml(safe(u.身体状态, '健康'))}</div>
              </div>
              <div class="user-kpi-cell" data-action="toggle-user-sex" title="点击切换性爱状态">
                  <div class="user-kpi-label">状态</div>
                  <div class="user-kpi-val" style="color:${isUSex ? '#f472b6' : '#4ade80'}">${isUSex ? '🔞 性爱中' : '✅ 正常'}</div>
              </div>
          </div>
          <div class="row"><span class="label">贝币</span><span class="val editable-text" style="color:var(--accent-color);font-weight:bold;" title="点击修改贝币余额" data-action="edit-user-credits">${renderShellCreditIconImg(14)} <span style="margin-left:3px;">${escHtml(formatShellCredits(creditsNum))} 贝币</span></span></div>
          <div class="row"><span class="label">身份设定</span><span class="val editable-text" title="点击修改身份" data-action="edit-user-field" data-field="身份与额外设定">${escHtml(safe(u.身份与额外设定))}</span></div>
          <div class="row mvu-minimal-hide"><span class="label">当前穿着</span><span class="val editable-text" title="点击修改穿着" data-action="edit-user-field" data-field="当前穿着">${escHtml(safe(u.当前穿着))}</span></div>
          ${resStateRow}
          <div class="row"><span class="label">NPC漂泊者</span><span class="val editable-text" title="点击修改NPC漂泊者" data-action="edit-npc-rover">${escHtml(npcStr)}</span></div>
          ${extraRows ? `<div class="char-card-divider"></div>${extraRows}` : ''}
      </div>`;

  const abilityBlockHtml = showAbilityBlock
    ? `<div class="data-block mvu-minimal-hide">
          <div class="block-header">共鸣能力</div>
          <div class="tag-list">${abilityHtml}</div>
      </div>`
    : '';

  const html = `
      ${sexHtml}
      ${userBlock}
      ${abilityBlockHtml}
      <div class="data-block mvu-minimal-hide">
          <div class="block-header">物品栏</div>
          <div class="tag-list">${bagHtml}</div>
      </div>
      <div class="data-block mvu-minimal-hide">
          <div class="block-header">信物与资产</div>
          <div style="font-size:10px;color:var(--text-sub);margin-bottom:3px">信物</div>
          <div class="tag-list" style="margin-bottom:6px">${tokensData.html}</div>
          <div style="font-size:10px;color:var(--text-sub);margin-bottom:3px">资产</div>
          <div class="tag-list"${debtsData.count ? ' style="margin-bottom:6px"' : ''}>${assetsData.html}</div>
          ${debtsData.count ? `<div style="font-size:10px;color:#fb7185;margin-bottom:3px">债务</div><div class="tag-list">${debtsData.html}</div>` : `<div style="margin-top:6px"><span class="item-tag" style="border-style:dashed;opacity:0.75;font-size:10px" data-action="add-player-record" data-field="债务" title="记录借款或欠款">➕ 记录债务</span></div>`}
      </div>
      <div class="data-block mvu-minimal-hide">
          <div class="block-header">人际关系网</div>
          <div class="tag-list">${relHtml}</div>
      </div>
    `;
  $('#page-user').html(html);
}

export function renderStoryTab(sd) {
  const safe = (v, def = '--') => (v !== undefined && v !== null && v !== '' ? v : def);
  const plot = sd.剧情 || {};
  const prog = plot.主线进度 || {};

  const eventsObj = plot.事件 && typeof plot.事件 === 'object' ? plot.事件 : {};
  const isEventDone = (raw) => /事件状态\[已完结\]/.test(String(raw || ''));
  const eventKeys = Object.keys(eventsObj).sort(
    (a, b) => (isEventDone(eventsObj[a]) ? 1 : 0) - (isEventDone(eventsObj[b]) ? 1 : 0)
  );
  const activeEventCount = eventKeys.filter((k) => !isEventDone(eventsObj[k])).length;
  const eventsHtml = eventKeys.length
    ? eventKeys
        .map((k) => {
          const raw = String(eventsObj[k] || '');
          const stM = raw.match(/事件状态\[([^\]]+)\]/);
          const st = stM ? stM[1] : '进行中';
          const cls = st === '已完结' ? 'done' : '';
          const cleanBody = raw.replace(/事件状态\[[^\]]+\]\s*\|\s*/, '');
          return `
            <div class="appt-item ${cls}">
                <div style="flex:1;line-height:1.4">
                    <div style="font-weight:bold;color:var(--text-hl);margin-bottom:2px">${escHtml(k)}</div>
                    <div style="color:var(--text-main);opacity:0.9">${escHtml(cleanBody)}</div>
                </div>
                <div style="display:flex;flex-direction:column;align-items:flex-end;gap:4px;flex:0 0 auto">
                    <span class="appt-badge" data-action="toggle-plot-event" data-key="${escHtml(k)}" title="点击切换事件状态">${escHtml(st)}</span>
                    <div>
                        <span class="log-btn edit" data-action="edit-plot-event" data-key="${escHtml(k)}" title="修改">✎</span>
                        <span class="small-x-btn" data-action="delete-plot-event" data-key="${escHtml(k)}" title="删除">×</span>
                    </div>
                </div>
            </div>`;
        })
        .join('')
    : '<div style="text-align:center;color:#666;font-size:10px;padding:4px">暂无重要事件</div>';

  const divObj = plot.分歧 && typeof plot.分歧 === 'object' ? plot.分歧 : {};
  const divKeys = Object.keys(divObj);
  const divsHtml = divKeys.length
    ? divKeys
        .map(
          (k) => `
            <div class="appt-item">
                <div style="flex:1;line-height:1.4">
                    <div style="font-weight:bold;color:var(--text-hl);margin-bottom:2px">${escHtml(k)}</div>
                    <div style="color:var(--text-main);opacity:0.9">${escHtml(String(divObj[k] || ''))}</div>
                </div>
                <div style="flex:0 0 auto;display:flex;gap:2px;align-items:flex-start">
                    <span class="log-btn edit" data-action="edit-plot-divergence" data-key="${escHtml(k)}" title="修改">✎</span>
                    <span class="small-x-btn" data-action="delete-plot-divergence" data-key="${escHtml(k)}" title="删除">×</span>
                </div>
            </div>`
        )
        .join('')
    : '<div style="text-align:center;color:#666;font-size:10px;padding:4px">暂无剧情分歧</div>';

  const appts = plot.约定 && typeof plot.约定 === 'object' ? plot.约定 : {};
  const getApptStatus = (raw) => {
    const m = String(raw || '').match(/约定状态\[([^\]]+)\]/);
    return m ? m[1] : '待履行';
  };
  const apptKeys = Object.keys(appts).sort(
    (a, b) => (getApptStatus(appts[a]) === '待履行' ? 0 : 1) - (getApptStatus(appts[b]) === '待履行' ? 0 : 1)
  );
  const activeApptCount = apptKeys.filter((k) => getApptStatus(appts[k]) === '待履行').length;

  const apptsHtml = apptKeys.length
    ? apptKeys
        .map((k) => {
          const raw = String(appts[k] || '');
          const st = getApptStatus(raw);
          const cls = st === '已履行' ? 'done' : st === '已失约' ? 'missed' : '';
          const cleanBody = raw.replace(/约定状态\[[^\]]+\]\s*\|\s*/, '');
          return `
            <div class="appt-item ${cls}">
                <div style="flex:1;line-height:1.4">
                    <div style="font-weight:bold;color:var(--text-hl);margin-bottom:2px">${escHtml(k)}</div>
                    <div style="color:var(--text-main);opacity:0.9">${escHtml(cleanBody)}</div>
                </div>
                <div style="display:flex;flex-direction:column;align-items:flex-end;gap:4px;flex:0 0 auto">
                    <span class="appt-badge" data-action="toggle-appointment" data-key="${escHtml(k)}" title="点击切换约定状态">${escHtml(st)}</span>
                    <div>
                        <span class="log-btn edit" data-action="edit-appointment" data-key="${escHtml(k)}" title="修改">✎</span>
                        <span class="small-x-btn" data-action="delete-appointment" data-key="${escHtml(k)}" title="删除">×</span>
                    </div>
                </div>
            </div>`;
        })
        .join('')
    : '<div style="text-align:center;color:#666;font-size:10px;padding:4px">暂无约定</div>';

  const trigs = Array.isArray(plot.剧情触发器) ? plot.剧情触发器 : [];
  const isTriggerActive = (t) => t && (t.状态 === '进行中' || t.状态 === '正常计时' || t.状态 === '待触发');
  const sortedTrigs = trigs
    .map((t, idx) => ({ t, idx, active: isTriggerActive(t) }))
    .sort((a, b) => (b.active ? 1 : 0) - (a.active ? 1 : 0) || a.idx - b.idx);
  const activeTrigCount = sortedTrigs.filter((item) => item.active).length;
  const trigsHtml = sortedTrigs.length
    ? sortedTrigs
        .map(({ t, idx, active }) => {
          const color = active ? 'var(--accent-color)' : '#666';
          const badgeBg = active ? 'rgba(56, 189, 248, 0.15)' : 'rgba(255,255,255,0.05)';
          const timerBlock = t.事件计时
            ? `<div style="margin-top:2px; font-family:monospace; font-size:10px; color:var(--accent-bright); border:1px solid ${color}; border-radius:3px; padding:0 3px; display:inline-block">${escHtml(t.事件计时)}</div>`
            : '';
          return `
            <div class="trigger-item" style="margin-bottom:6px;padding:8px 12px;background:rgba(0,0,0,0.2);border-radius:4px;border-left:2px solid ${color};font-size:11px; display:flex; justify-content:space-between; align-items:flex-start; gap: 8px;">
                <div style="display:flex; flex-direction:column; gap:4px; flex:1;">
                    <span class="trigger-badge" style="background:${badgeBg};color:${color};padding:1px 6px;border-radius:3px;font-size:10px;font-weight:bold;width:fit-content; line-height:1.2;">${escHtml(t.事件类别 || '事件')}</span>
                    <div class="trigger-desc" style="color:#e2e8f0;line-height:1.4; word-break: break-all;">${escHtml(t.事件简述 || '暂无描述')}</div>
                </div>
                <div style="display:flex; flex-direction:column; align-items:flex-end; flex:0 0 auto; gap:2px;">
                    <span style="color:${color};font-weight:bold;opacity:0.9; line-height:1.2;">${escHtml(t.状态)}</span>
                    ${timerBlock}
                    <div style="margin-top:4px;">
                        <span class="log-btn edit" data-action="edit-trigger" data-idx="${idx}" title="修改">✎</span>
                        <span class="small-x-btn" data-action="delete-trigger" data-idx="${idx}" title="删除">×</span>
                    </div>
                </div>
            </div>`;
        })
        .join('')
    : '<div style="text-align:center;color:#666;font-size:10px;padding:4px">暂无触发器</div>';

  const fores = Array.isArray(plot.伏笔) ? plot.伏笔 : [];
  const foresHtml = fores.length
    ? fores
        .map(
          (f, idx) => `
            <div class="foreshadow-item" style="margin-bottom:4px;padding:4px;background:rgba(0,0,0,0.2);border-radius:4px;font-size:11px; display:flex; justify-content:space-between; align-items:flex-start;">
                <div style="flex:1">
                    <div class="foreshadow-content" style="color:#cbd5e1">${escHtml(f.伏笔内容)}</div>
                    <div style="color:var(--accent-color);margin-top:2px">→ ${escHtml(f.指向的预期结果)}</div>
                </div>
                <div style="flex:0 0 auto; margin-left:6px">
                    <span class="log-btn edit" data-action="edit-foreshadow" data-idx="${idx}" title="修改">✎</span>
                    <span class="small-x-btn" data-action="delete-foreshadow" data-idx="${idx}" title="删除">×</span>
                </div>
            </div>`
        )
        .join('')
    : '<div style="text-align:center;color:#666;font-size:10px;padding:4px">暂无伏笔</div>';

  const storySections = [
    {
      order: 0,
      title: '重要事件',
      count: eventKeys.length,
      activeCount: activeEventCount,
      minimalHide: true,
      addAction: 'add-plot-event',
      clearAction: 'delete-all-plot-events',
      bodyHtml: eventsHtml,
    },
    {
      order: 1,
      title: '剧情分歧',
      count: divKeys.length,
      activeCount: divKeys.length,
      minimalHide: true,
      addAction: 'add-plot-divergence',
      clearAction: 'delete-all-plot-divergences',
      bodyHtml: divsHtml,
    },
    {
      order: 2,
      title: '约定',
      count: apptKeys.length,
      activeCount: activeApptCount,
      minimalHide: false,
      addAction: 'add-appointment',
      clearAction: 'delete-all-appointments',
      bodyHtml: apptsHtml,
    },
    {
      order: 3,
      title: '剧情触发器',
      count: trigs.length,
      activeCount: activeTrigCount,
      minimalHide: true,
      addAction: 'add-trigger',
      clearAction: 'delete-all-triggers',
      bodyHtml: trigsHtml,
    },
    {
      order: 4,
      title: '暗线伏笔',
      count: fores.length,
      activeCount: fores.length,
      minimalHide: true,
      addAction: 'add-foreshadow',
      clearAction: 'delete-all-foreshadows',
      bodyHtml: foresHtml,
    },
  ].sort((a, b) => {
    if (b.count !== a.count) return b.count - a.count;
    if (b.activeCount !== a.activeCount) return b.activeCount - a.activeCount;
    return a.order - b.order;
  });

  const sectionsHtml = storySections
    .map((sec) => {
      const cls = sec.minimalHide ? 'data-block mvu-minimal-hide' : 'data-block';
      const titleText = sec.count > 0 ? `${sec.title} (${sec.count})` : sec.title;
      const clearBtn = sec.count > 0
        ? `<span class="reset-btn" style="border:none; background:transparent; font-weight:normal;" data-action="${sec.clearAction}">🗑️一键清空</span>`
        : '';
      return `
      <div class="${cls}">
          <div class="block-header" style="display:flex; justify-content:space-between; align-items:baseline;">
              <span>${titleText}</span>
              <div>
                  <span class="reset-btn" style="border:none; background:transparent; font-weight:normal; margin-right:${sec.count > 0 ? '4px' : '0'};" data-action="${sec.addAction}">➕添加</span>
                  ${clearBtn}
              </div>
          </div>
          <div>${sec.bodyHtml}</div>
      </div>`;
    })
    .join('');

  const html = `
      <div class="data-block">
          <div class="block-header">命途航标<span class="edit-hint">📖 请使用剧情控制台控制版本与后日谈状态</span></div>
          <div class="row"><span class="label">剧情版本</span><span class="val hl">${escHtml(safe(plot.剧情显示))}</span></div>
          <div class="row"><span class="label">后日谈</span><span class="val">${String(plot.是否为后日谈) === 'true' ? '是' : '否'}</span></div>
          <div class="row"><span class="label">长期目标</span><span class="val editable-text" title="点击修改目标" data-action="edit-goal">${escHtml(safe(plot.当前长期目标))}</span></div>
          <div class="row"><span class="label">当前事件</span><span class="val editable-text" title="点击修改当前事件" data-action="edit-story-var" data-key="当前事件" data-label="当前事件">${escHtml(safe(prog.当前事件))}</span></div>
          <div class="row"><span class="label">当前节点</span><span class="val editable-text" title="点击修改当前节点" data-action="edit-story-var" data-key="当前节点" data-label="当前节点">${escHtml(safe(prog.当前节点))}</span></div>
          <div class="row"><span class="label">下一节点</span><span class="val editable-text" title="点击修改下一节点" data-action="edit-story-var" data-key="下一节点" data-label="下一节点">${escHtml(safe(prog.下一节点))}</span></div>
          <div style="height:1px;background:rgba(255,255,255,0.1);margin:4px 0"></div>
          <div class="row"><span class="label">上一事件</span><span class="val editable-text" title="点击修改上一事件" data-action="edit-story-var" data-key="已完成事件" data-label="上一事件">${escHtml(safe(prog.已完成事件))}</span></div>
          <div class="row"><span class="label">上一节点</span><span class="val editable-text" title="点击修改上一节点" data-action="edit-story-var" data-key="已完成节点" data-label="上一节点">${escHtml(safe(prog.已完成节点))}</span></div>
          <div class="row"><span class="label">终止条件</span><span class="val editable-text" title="点击修改终止条件" data-action="edit-story-var" data-key="章节终止条件" data-label="章节终止条件">${escHtml(safe(plot.章节终止条件))}</span></div>
      </div>
      ${sectionsHtml}
    `;
  $('#page-story').html(html);
}
