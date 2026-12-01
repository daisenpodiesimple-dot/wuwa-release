/**
 * @file tab-user-story.js
 * @description 顶栏、状态页（page-user）与剧情页（page-story）渲染
 */

import { escHtml } from '../../../shared/utils/dom.js';
import { state } from '../core/state-settings.js';
import { getProfileCached, buildProfileCard } from '../core/profile-store.js';

export function renderHeader(sd) {
  const safe = (v, def = '--') => (v !== undefined && v !== null && v !== '' ? v : def);
  $('#head-loc').html(
    '📍 <span class="txt-gradient head-editable" title="双击修改地点">' +
      safe(sd.所在地点, '未知区域') +
      '</span>'
  );
  $('#head-time').html(
    '<span class="head-editable" title="双击修改时间">' + `${safe(sd.当前时间)}` + '</span>'
  );

  const btn = $('#inj-toggle-btn');
  if (btn.length) {
    if (state.isInjectionEnabled) btn.addClass('active');
    else btn.removeClass('active');
  }
}

export async function renderUserTab(sd) {
  const safe = (v, def = '--') => (v !== undefined && v !== null && v !== '' ? v : def);
  const u = sd.主角信息 || {};
  const bag = u.物品栏 || {};
  const chars = sd.女性角色 || {};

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
    const cSex = chars[k].性爱状态 || {};
    if (String(cSex.是否正在性爱) === 'true') {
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
              <div class="sex-row-text" style="display:flex;justify-content:space-between;"><span>${d.name}</span><span>${d.count}/${d.max}次</span></div>
              <div class="progress-track"><div class="progress-bar ${d.type === 'user' ? 'pb-user' : 'pb-fem'}" style="width:${d.progress}%"></div></div>
          </div>`
        )
        .join('') +
      '</div>';
  }

  const uGender = u.性别 || '男';
  const isDrifter = String(u.是否是漂泊者) === 'true' ? '是' : '否';
  const isUSex = String(uSex.是否正在性爱) === 'true';
  const npc = sd.NPC漂泊者 || {};
  const npcStr = String(npc.是否存在) === 'true' ? `存在 (${npc.性别})` : '无';

  const bagArr = Object.keys(bag);
  let bagHtml = bagArr
    .map(
      (k) =>
        `<span class="item-tag" data-action="manage-item" data-item="${escHtml(k)}">${k} x${bag[k].数量}</span>`
    )
    .join('');
  bagHtml += `<span class="item-tag" style="border-style:dashed; opacity:0.8; margin-left: ${bagArr.length ? '4px' : '0'}" data-action="add-item" title="添加新物品">➕ 添加物品</span>`;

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
          return `<span class="item-tag" style="border-color:var(--accent-color);${opacityStyle}">${n} <span class="editable-heart" style="color:#fb7185;" title="点击修改好感度" data-action="edit-affection" data-char="${escHtml(n)}">❤${c.好感度 || 0}</span></span>`;
        })
        .join('')
    : '<span style="color:#666;font-size:10px">暂无</span>';

  const profile = await getProfileCached();
  const profileBlock = buildProfileCard(profile);
  const userBlock = `
      <div class="data-block">
          <div class="block-header">{{user}}档案<span class="edit-hint">✏️ 支持点击虚线项更改</span></div>
          <div class="row"><span class="label">主角性别</span><span class="val editable-text" title="点击切换性别" data-action="edit-user-gender">${uGender}</span></div>
          <div class="row"><span class="label">是否漂泊者</span><span class="val editable-text" style="color:${isDrifter === '是' ? 'var(--accent-color)' : 'inherit'}" title="点击切换" data-action="edit-user-rover">${isDrifter}</span></div>
          <div class="row"><span class="label">身份设定</span><span class="val editable-text" title="点击修改身份" data-action="edit-user-field" data-field="身份与额外设定">${safe(u.身份与额外设定)}</span></div>
          <div class="row mvu-minimal-hide"><span class="label">当前状态</span><span class="val editable-text" title="点击修改状态" data-action="edit-user-field" data-field="当前状态">${safe(u.当前状态)}</span></div>
          <div class="row"><span class="label">性爱状态</span><span class="val editable-text" style="color:${isUSex ? '#f472b6' : '#4ade80'}" title="点击切换性爱状态" data-action="toggle-user-sex">${isUSex ? '🔞 性爱中' : '✅ 正常'}</span></div>
          <div class="row mvu-minimal-hide"><span class="label">当前穿着</span><span class="val editable-text" title="点击修改穿着" data-action="edit-user-field" data-field="当前穿着">${safe(u.当前穿着)}</span></div>
          <div class="row"><span class="label">NPC漂泊者</span><span class="val editable-text" title="点击修改NPC漂泊者" data-action="edit-npc-rover">${npcStr}</span></div>
      </div>`;
  const html =
    `${sexHtml}` +
    (profileBlock ? `<div class="grid-2-col">${userBlock}${profileBlock}</div>` : userBlock) +
    `
      <div class="data-block mvu-minimal-hide">
          <div class="block-header">物品栏</div>
          <div class="tag-list">${bagHtml}</div>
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
  const trigs = sd.剧情触发器 || [];
  const trigsHtml = trigs.length
    ? trigs
        .map((t, idx) => {
          const isActive = t.状态 === '进行中' || t.状态 === '正常计时' || t.状态 === '待触发';
          const color = isActive ? 'var(--accent-color)' : '#666';
          const badgeBg = isActive ? 'rgba(56, 189, 248, 0.15)' : 'rgba(255,255,255,0.05)';
          const timerBlock = t.事件计时
            ? `<div style="margin-top:2px; font-family:monospace; font-size:10px; color:var(--accent-bright); border:1px solid ${color}; border-radius:3px; padding:0 3px; display:inline-block">${t.事件计时}</div>`
            : '';
          return `
            <div class="trigger-item" style="margin-bottom:6px;padding:8px 12px;background:rgba(0,0,0,0.2);border-radius:4px;border-left:2px solid ${color};font-size:11px; display:flex; justify-content:space-between; align-items:flex-start; gap: 8px;">
                <div style="display:flex; flex-direction:column; gap:4px; flex:1;">
                    <span class="trigger-badge" style="background:${badgeBg};color:${color};padding:1px 6px;border-radius:3px;font-size:10px;font-weight:bold;width:fit-content; line-height:1.2;">${t.事件类别 || '事件'}</span>
                    <div class="trigger-desc" style="color:#e2e8f0;line-height:1.4; word-break: break-all;">${t.事件简述 || '暂无描述'}</div>
                </div>
                <div style="display:flex; flex-direction:column; align-items:flex-end; flex:0 0 auto; gap:2px;">
                    <span style="color:${color};font-weight:bold;opacity:0.9; line-height:1.2;">${t.状态}</span>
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

  const fores = sd.伏笔 || [];
  const foresHtml = fores.length
    ? fores
        .map(
          (f, idx) => `
            <div class="foreshadow-item" style="margin-bottom:4px;padding:4px;background:rgba(0,0,0,0.2);border-radius:4px;font-size:11px; display:flex; justify-content:space-between; align-items:flex-start;">
                <div style="flex:1">
                    <div class="foreshadow-content" style="color:#cbd5e1">${f.伏笔内容}</div>
                    <div style="color:var(--accent-color);margin-top:2px">→ ${f.指向的预期结果}</div>
                </div>
                <div style="flex:0 0 auto; margin-left:6px">
                    <span class="log-btn edit" data-action="edit-foreshadow" data-idx="${idx}" title="修改">✎</span>
                    <span class="small-x-btn" data-action="delete-foreshadow" data-idx="${idx}" title="删除">×</span>
                </div>
            </div>`
        )
        .join('')
    : '<div style="text-align:center;color:#666;font-size:10px;padding:4px">暂无伏笔</div>';

  const html = `
      <div class="data-block">
          <div class="block-header">命途航标<span class="edit-hint">📖 请使用剧情控制台控制版本与后日谈状态</span></div>
          <div class="row"><span class="label">剧情版本</span><span class="val hl">${safe(sd.剧情显示)}</span></div>
          <div class="row"><span class="label">后日谈</span><span class="val">${String(sd.是否为后日谈) === 'true' ? '是' : '否'}</span></div>
          <div class="row"><span class="label">长期目标</span><span class="val editable-text" title="点击修改目标" data-action="edit-goal">${safe(sd.当前长期目标)}</span></div>
          <div class="row"><span class="label">当前事件</span><span class="val editable-text" title="点击修改当前事件" data-action="edit-story-var" data-key="当前演绎事件" data-label="当前事件">${safe(sd.当前演绎事件)}</span></div>
          <div class="row"><span class="label">当前节点</span><span class="val editable-text" title="点击修改当前节点" data-action="edit-story-var" data-key="当前演绎事件节点" data-label="当前节点">${safe(sd.当前演绎事件节点)}</span></div>
          <div class="row"><span class="label">下一节点</span><span class="val editable-text" title="点击修改下一节点" data-action="edit-story-var" data-key="即将进行的下一个事件节点" data-label="下一节点">${safe(sd.即将进行的下一个事件节点)}</span></div>
          <div style="height:1px;background:rgba(255,255,255,0.1);margin:4px 0"></div>
          <div class="row"><span class="label">上一事件</span><span class="val editable-text" title="点击修改上一事件" data-action="edit-story-var" data-key="已完成的上一个事件" data-label="上一事件">${safe(sd.已完成的上一个事件)}</span></div>
          <div class="row"><span class="label">上一节点</span><span class="val editable-text" title="点击修改上一节点" data-action="edit-story-var" data-key="已完成的上一个事件节点" data-label="上一节点">${safe(sd.已完成的上一个事件节点)}</span></div>
          <div class="row"><span class="label">终止条件</span><span class="val editable-text" title="点击修改终止条件" data-action="edit-story-var" data-key="章节终止条件" data-label="章节终止条件">${safe(sd.章节终止条件)}</span></div>
      </div>
      <div class="data-block mvu-minimal-hide">
          <div class="block-header" style="display:flex; justify-content:space-between; align-items:baseline;">
              <span>剧情触发器</span>
              <div>
                  <span class="reset-btn" style="border:none; background:transparent; font-weight:normal; margin-right:4px;" data-action="add-trigger">➕添加</span>
                  <span class="reset-btn" style="border:none; background:transparent; font-weight:normal;" data-action="delete-all-triggers">🗑️一键清空</span>
              </div>
          </div>
          <div>${trigsHtml}</div>
      </div>
      <div class="data-block mvu-minimal-hide">
          <div class="block-header" style="display:flex; justify-content:space-between; align-items:baseline;">
              <span>暗线伏笔</span>
              <div>
                  <span class="reset-btn" style="border:none; background:transparent; font-weight:normal; margin-right:4px;" data-action="add-foreshadow">➕添加</span>
                  <span class="reset-btn" style="border:none; background:transparent; font-weight:normal;" data-action="delete-all-foreshadows">🗑️一键清空</span>
              </div>
          </div>
          <div>${foresHtml}</div>
      </div>
    `;
  $('#page-story').html(html);
}
