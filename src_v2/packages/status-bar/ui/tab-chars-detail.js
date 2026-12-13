/**
 * @file tab-chars-detail.js
 * @description 角色详情页 HTML 模板拼装（纯字符串构建，叠层底衬由 CSS 祖先选择器控制）
 */

import { escHtml } from '../../../shared/utils/dom.js';
import { getAttitudeTag, isBondChar } from '../data/portraits.js';
import { icon } from './icons.js';

function splitAppearanceAndTacet(d) {
  if (d.外貌 || d.声痕) return { look: String(d.外貌 || '').trim(), tacet: String(d.声痕 || '').trim() };
  const raw = String(d.外貌与声痕 || '').trim();
  if (!raw) return { look: '', tacet: '' };
  const m = raw.match(/^([\s\S]*?)(?:[；;。，,\n\s]*声痕(?:位置|位于|在)?[：:\s]*)([\s\S]+)$/);
  return m ? { look: m[1].replace(/[；;，,\s]+$/, '').trim(), tacet: m[2].replace(/^[：:\s]+/, '').trim() } : { look: raw, tacet: '' };
}

function buildPrivateBlockHtml(priv, safeNameAttr) {
  const logs = priv.性爱日志 || [];
  const logHtml = logs.length
    ? logs.map((l, idx) => `<div class="sex-log-card"><div class="sex-log-head"><span>${escHtml(l.时间 || '未知时间')}</span><div><span class="log-btn edit" data-action="edit-log" data-char="${safeNameAttr}" data-idx="${idx}" title="修改">${icon('edit')}</span><span class="small-x-btn" data-action="delete-log" data-char="${safeNameAttr}" data-idx="${idx}" title="删除">${icon('x')}</span></div></div><div class="log-content">${escHtml(l.内容 || '')}</div><div class="log-result">➔ ${escHtml(l.结果 || '')}</div></div>`).join('')
    : '<div style="color:var(--text-sub);font-size:10px;margin-top:4px">暂无日志</div>';
  const firstNightStr = String(priv.已经历初夜 ?? priv.是否经历初夜) === 'true' ? '已经历' : '未经历';
  return `<div class="char-card-box mvu-minimal-hide"><div class="sc-title">私密档案</div><div class="sc-content" style="display:flex;flex-direction:column;gap:2px;"><div class="kv-row"><span class="hl-key">已经历初夜:</span><span class="editable-text" style="color:var(--text-hl)" data-action="edit-first-night" data-char="${safeNameAttr}" title="点击切换初夜状态">${firstNightStr}</span></div><div class="kv-row"><span class="hl-key">性爱经验:</span><span class="editable-text" data-action="edit-char-secret" data-char="${safeNameAttr}" data-field="性爱经验">${escHtml(priv.性爱经验 || '无')}</span></div><div class="kv-row"><span class="hl-key">持久痕迹:</span><span class="editable-text" data-action="edit-char-secret" data-char="${safeNameAttr}" data-field="持久痕迹">${escHtml(priv.持久痕迹 || '无')}</span></div><div class="char-card-divider"></div><div style="font-weight:bold;color:var(--text-hl);font-size:11px">${icon('book')} 性爱日志</div>${logHtml}</div></div>`;
}

/**
 * 构建单个角色详情主体 HTML
 * @param {string} name
 * @param {Record<string, any>} d
 * @returns {string}
 */
export function buildCharDetailHtml(name, d) {
  const wear = d.当前穿着 || {}, rel = d.对主角关系 || {}, fav = Number(rel.好感度 ?? 0), trust = Number(rel.信任度 ?? 0), intimacy = Number(rel.亲密度 ?? 0);
  const isHere = String(d.是否在场) === 'true', hasContact = d.联系方式 === true, hasPriv = isBondChar(d), priv = d.私密资料 || {};
  const isSex = hasPriv && String(d.性爱状态?.是否正在性爱) === 'true', safeNameAttr = escHtml(name), tag = getAttitudeTag(fav, hasPriv);
  const relLabel = rel.关系定位 || '陌生人', attitudeTip = rel._对主角的态度 || '', { look, tacet } = splitAppearanceAndTacet(d);
  const gifts = d.收到赠礼 && typeof d.收到赠礼 === 'object' ? d.收到赠礼 : {}, gKeys = Object.keys(gifts);
  const giftHtml = gKeys.map((gk) => `<span class="item-tag" data-action="manage-char-gift" data-char="${safeNameAttr}" data-key="${escHtml(gk)}" title="${escHtml(String(gifts[gk] || ''))}">${escHtml(gk)}</span>`).join('') +
    `<span class="item-tag" style="border-style:dashed;opacity:0.8;margin-left:${gKeys.length ? '4px' : '0'}" data-action="add-char-gift" data-char="${safeNameAttr}" title="添加主角赠予该角色的礼物">${icon('plus')} 添加</span>`;
  const axisHtml = (axis, label, val, cls) =>
    `<button type="button" class="rel-axis-card" data-action="edit-rel-axis" data-char="${safeNameAttr}" data-axis="${axis}" title="点击修改${axis}">` +
    `<span class="rel-axis-head"><span>${label}</span><span class="rel-axis-val">${val}</span></span>` +
    `<span class="rel-axis-track"><span class="rel-axis-fill ${cls}" style="width:${val}%"></span></span></button>`;
  const identityHtml = `<div class="char-hero-idline"><span>${escHtml(d.性别 || '未知')}</span><span class="char-id-sep">·</span><span class="editable-text char-id-text" data-action="edit-char-field" data-char="${safeNameAttr}" data-field="身份" title="点击修改角色身份">${escHtml(d.身份 || '未知身份')}</span></div>`;
  const profileHtml = `<details class="char-profile"><summary>基本资料</summary>${identityHtml}` +
    `<div class="char-hero-subline"><span class="char-eco-tag" data-action="edit-char-field" data-char="${safeNameAttr}" data-field="经济状况" title="点击修改经济状况">${icon('coins')} ${escHtml(d.经济状况 || '待补充')}</span><span class="char-loc-inline" data-action="edit-char-field" data-char="${safeNameAttr}" data-field="所在地" title="当前所在地：${escHtml(d.所在地 || '未知地点')}（点击修改）">${icon('pin')} <span class="char-loc-text">${escHtml(d.所在地 || '未知地点')}</span></span></div></details>`;
  const metaHtml = [['edit-char-rel', '对主角的称呼', '点击修改角色对主角的称呼', '称呼', rel.对主角的称呼 || '-'], ['edit-char-field', '心情', '点击修改心情', '心情', d.心情 || '-'], ['edit-char-field', '身体状态', '点击修改身体状态', '身体', d.身体状态 || '-'], ['edit-char-field', '当前活动', '点击修改当前活动', '当前活动', d.当前活动 || '-']]
    .map(([act, field, title, label, val]) => `<div class="char-meta-cell" style="cursor:pointer" data-action="${act}" data-char="${safeNameAttr}" data-field="${field}" title="${title}"><div class="bc-label">${label}</div><div class="bc-val">${escHtml(val)}</div></div>`).join('');
  const wearHtml = ['上装', '下装', '饰品', '其它'].map((slot, i) => `<div class="row" style="margin-bottom:${i < 3 ? '2px' : '0'}"><span class="char-kv-label">${slot}</span><span class="val editable-text" data-action="edit-char-wear" data-char="${safeNameAttr}" data-slot="${slot}" title="点击修改${slot === '其它' ? '其它着装' : slot}">${escHtml(wear[slot] || '-')}</span></div>`).join('');
  return (
    `<div class="char-hero-header"><div class="char-hero-top"><div class="giant-name">${escHtml(name)}</div><div class="char-tool-icons"><span class="char-pill-action" title="${hasPriv ? '移回同伴页' : '移入牵绊页'}" data-action="toggle-char-private" data-char="${safeNameAttr}">${hasPriv ? `${icon('swap')} 移回同伴` : `${icon('plus')} 移入牵绊`}</span><span class="char-tool-btn" title="重置角色状态" data-action="reset-character" data-char="${safeNameAttr}">${icon('refresh')}</span><span class="char-tool-btn danger" title="删除该角色" data-action="delete-character" data-char="${safeNameAttr}">${icon('trash')}</span></div></div>` +
    `<div class="char-hero-split"><div class="rel-axes-grid mvu-minimal-hide">${axisHtml('好感度', '好感', fav, 'fav')}${axisHtml('信任度', '信任', trust, 'trust')}</div>` +
    identityHtml +
    `<div class="char-hero-col-right mvu-minimal-hide"><span class="char-rel-badge" data-action="edit-char-rel" data-char="${safeNameAttr}" data-field="关系定位" title="关系定位：${escHtml(relLabel)}（点击修改）"><span class="char-badge-k">关系</span><span class="char-badge-v">${escHtml(relLabel)}</span></span><div class="attitude-tip-wrap" tabindex="0"><span class="char-att-badge" title="${attitudeTip ? '' : '当前三轴派生心理态度'}"><span class="char-badge-k">态度</span><span class="char-badge-v">${escHtml(tag.text)}</span></span>${attitudeTip ? `<div class="attitude-tip-pop">${escHtml(attitudeTip)}</div>` : ''}</div></div></div>` +
    `<div class="char-status-bar"><span class="char-mini-pill ${isHere ? 'st-online' : 'st-offline'}" data-action="edit-char-presence" data-char="${safeNameAttr}" title="点击切换在场状态"><span class="status-dot ${isHere ? 'is-online' : 'is-offline'}" aria-hidden="true"></span>${isHere ? '在场' : '离场'}</span><span class="char-mini-pill ${hasContact ? 'st-online' : 'st-offline'}" data-action="toggle-char-contact" data-char="${safeNameAttr}" title="点击切换飞讯联系方式">${hasContact ? icon('phone') : icon('phoneOff')} ${hasContact ? '已加飞讯' : '未加飞讯'}</span>${hasPriv ? `<span class="char-mini-pill ${isSex ? 'st-sex' : 'st-offline'}" data-action="toggle-char-sex" data-char="${safeNameAttr}" title="点击切换性爱状态">${isSex ? `${icon('flame')} 性爱中` : `${icon('check')} 正常`}</span>` : ''}</div></div>` +
    `<div class="char-card-box mvu-minimal-hide"><div class="char-psych-quote" style="cursor:pointer" data-action="edit-char-field" data-char="${safeNameAttr}" data-field="内心想法" title="点击修改内心想法">${icon('thought')} <span class="editable-text">${escHtml(d.内心想法 || '（暂无心理活动）')}</span></div>${axisHtml('亲密度', '亲密', intimacy, 'intimacy')}</div>` +
    `<div class="char-card-box mvu-minimal-hide"><div class="char-meta-grid">${metaHtml}</div><div class="char-card-divider"></div><div class="row" style="margin-bottom:${tacet ? '3px' : '0'}"><span class="char-kv-label">外貌</span><span class="val">${escHtml(look || '-')}</span></div>` +
    (tacet ? `<div class="row" style="margin-bottom:0"><span class="char-kv-label">声痕</span><span class="val">${escHtml(tacet)}</span></div>` : '') +
    `<div class="char-card-divider"></div><div class="block-header" style="border:none;margin:0 0 4px 0;padding:0;font-size:12px;display:flex;justify-content:space-between;align-items:baseline;"><span>当前衣着</span><span class="reset-btn" style="padding:1px 4px;font-size:10px;font-weight:normal;border:none;background:transparent;" data-action="reset-clothing" data-char="${safeNameAttr}">${icon('refresh')} 重置着装</span></div><div class="wb-list">${wearHtml}</div><div class="char-card-divider"></div>` +
    `<div class="row" style="margin-bottom:4px"><span class="char-kv-label">携带物品</span><span class="val editable-text" data-action="edit-char-item" data-char="${safeNameAttr}" title="点击修改携带物品">${escHtml(d.携带物品 || '无')}</span></div>` +
    `<div class="row" style="margin-bottom:0;align-items:flex-start"><span class="char-kv-label">收到赠礼</span><div class="tag-list" style="flex:1">${giftHtml}</div></div>${profileHtml}</div>${hasPriv ? buildPrivateBlockHtml(priv, safeNameAttr) : ''}`
  );
}
