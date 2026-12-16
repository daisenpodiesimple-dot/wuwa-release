/**
 * @file tab-user.js
 * @description 状态页（page-user）渲染
 */

import { escHtml } from '../../../shared/utils/dom.js';
import { resolvePlayerShellCredits, formatShellCredits } from '../../../shared/contracts/economy-constants.js';
import { renderShellCreditIconImg } from '../../../shared/contracts/economy-icons.js';
import { byId, getUserName } from '../core/dom-scope.js';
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
  const u = data.玩家 || {}, w = data.世界 || {};
  const bag = u.物品栏 || {}, abilities = u.共鸣能力 || {}, chars = data.角色 || {};
  const userName = getUserName();

  const sexHtml = buildSexMonitorHtml(u, chars, userName);
  const uGender = u.性别 || '未知';
  const isDrifter = String(u.是否是漂泊者) === 'true';
  const isUSex = String(u.性爱状态?.是否正在性爱) === 'true';
  const npc = w.NPC漂泊者 || {};
  const npcStr = String(npc.是否存在) === 'true' ? `存在 (${npc.性别 || '女'})` : '无';

  const abilityKeys = Object.keys(abilities);
  const abilityHtml =
    abilityKeys
      .map((k) => `<span class="item-tag" style="border-color:var(--accent-color)" data-action="manage-ability" data-ability="${escHtml(k)}" title="${escHtml(abilities[k])}">${escHtml(k)}</span>`)
      .join('') +
    `<span class="item-tag" style="border-style:dashed;opacity:0.8;margin-left:${abilityKeys.length ? '4px' : '0'}" data-action="add-ability" title="添加共鸣能力">${icon('plus')} 添加能力</span>`;

  const bagKeys = Object.keys(bag);
  const bagHtml =
    bagKeys
      .map((k) => `<span class="item-tag" data-action="manage-item" data-item="${escHtml(k)}">${escHtml(k)} x${bag[k].数量}</span>`)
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
  const showAbilityBlock = abilityKeys.length > 0 || profileMode === '共鸣者' || (profileMode === '自定义漂泊者' && combatScheme === '自填');
  const extraRows = buildProfileExtraRows(profile, u);
  const resStateRaw = String(u.共鸣状态 || '').trim();
  const resStateRow = resStateRaw && !['无', '正常', '常态'].includes(resStateRaw)
    ? `<div class="row mvu-minimal-hide"><span class="label">共鸣状态</span><span class="val editable-text" data-action="edit-user-field" data-field="共鸣状态">${escHtml(resStateRaw)}</span></div>`
    : '';

  const userBlock = `
    <div class="data-block">
      <div class="block-header" style="display:flex;justify-content:space-between;align-items:baseline;">
        <span>${escHtml(userName)}档案</span>
        <span class="reset-btn" style="border:none;background:transparent;font-weight:normal;" data-action="open-profile-edit" title="编辑个人档案">${icon('edit')} 编辑档案</span>
      </div>
      <div class="user-kpi-grid">
        <div class="user-kpi-cell" data-action="edit-user-gender" title="点击修改性别"><div class="user-kpi-label">性别</div><div class="user-kpi-val">${escHtml(uGender)}</div></div>
        <div class="user-kpi-cell" data-action="edit-user-rover" title="点击切换身份"><div class="user-kpi-label">身份</div><div class="user-kpi-val" style="color:${isDrifter ? 'var(--accent-color)' : 'inherit'}">${isDrifter ? '漂泊者' : '原创'}</div></div>
        <div class="user-kpi-cell mvu-minimal-hide" data-action="edit-user-field" data-field="身体状态" title="${escHtml(safeVal(u.身体状态, '健康'))}（点击修改身体状态）"><div class="user-kpi-label">身体</div><div class="user-kpi-val">${escHtml(safeVal(u.身体状态, '健康'))}</div></div>
        <div class="user-kpi-cell" data-action="toggle-user-sex" title="点击切换性爱状态"><div class="user-kpi-label">状态</div><div class="user-kpi-val" style="color:${isUSex ? '#f472b6' : '#4ade80'}">${isUSex ? `${icon('flame')} 性爱中` : `${icon('check')} 正常`}</div></div>
      </div>
      <div class="row"><span class="label">贝币</span><span class="val editable-text" style="color:var(--accent-color);font-weight:bold;" title="点击修改贝币余额" data-action="edit-user-credits">${renderShellCreditIconImg(14)} <span style="margin-left:3px;">${escHtml(formatShellCredits(creditsNum))} 贝币</span></span></div>
      <div class="row"><span class="label">身份设定</span><span class="val editable-text" title="点击修改身份" data-action="edit-user-field" data-field="身份与额外设定">${escHtml(safeVal(u.身份与额外设定))}</span></div>
      <div class="row mvu-minimal-hide"><span class="label">当前穿着</span><span class="val editable-text" title="点击修改穿着" data-action="edit-user-field" data-field="当前穿着">${escHtml(safeVal(u.当前穿着))}</span></div>
      ${resStateRow}
      <div class="row"><span class="label">NPC漂泊者</span><span class="val editable-text" title="点击修改NPC漂泊者" data-action="edit-npc-rover">${escHtml(npcStr)}</span></div>
      ${extraRows ? `<div class="char-card-divider"></div>${extraRows}` : ''}
    </div>`;

  const abilityBlockHtml = showAbilityBlock
    ? `<div class="data-block mvu-minimal-hide"><div class="block-header">共鸣能力</div><div class="tag-list">${abilityHtml}</div></div>` : '';
  const debtBlock = debtsData.count
    ? `<div style="font-size:10px;color:#fb7185;margin-bottom:3px">债务</div><div class="tag-list">${debtsData.html}</div>`
    : `<div style="margin-top:6px"><span class="item-tag" style="border-style:dashed;opacity:0.75;font-size:10px" data-action="add-player-record" data-field="债务" title="记录借款或欠款">${icon('plus')} 记录债务</span></div>`;
  const bagBlockHtml = `<div class="data-block"><div class="block-header">物品栏</div><div class="tag-list">${bagHtml}</div></div>`;
  const economyBlockHtml = `
    <div class="data-block">
      <div class="block-header">信物与资产</div>
      <div style="font-size:10px;color:var(--text-sub);margin-bottom:3px">信物</div><div class="tag-list" style="margin-bottom:6px">${tokensData.html}</div>
      <div style="font-size:10px;color:var(--text-sub);margin-bottom:3px">资产</div><div class="tag-list"${debtsData.count ? ' style="margin-bottom:6px"' : ''}>${assetsData.html}</div>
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
