/**
 * @file tab-chars.js
 * @description 角色页（page-chars）双子页「💕 牵绊 / 🧭 同伴」、动态主题色、悬浮态度气泡与 4 块规整详情渲染
 */

import { escHtml } from '../../../shared/utils/dom.js';
import { getAttitudeTag } from '../data/portraits.js';
import { state } from '../core/state-settings.js';
import { getData } from '../core/mvu-editors.js';
import {
  matchPortrait,
  getPortraitCount,
  precacheAllPortraits,
  switchPortraitIndex,
  portraitToBlobUrl,
  revokeCurrentPortraitBlob,
  setCurrentPortraitBlobUrl,
  updatePortraitEdges,
  calcPortraitEdges,
} from '../core/portrait-pool-edges.js';

const CHAR_THEMES = 'theme-blue theme-purple theme-pink theme-slate theme-green theme-yellow';
let charRenderSeq = 0;
let portraitSwapTimer = null;

function cancelPendingPortraitSwap() {
  if (portraitSwapTimer) {
    clearTimeout(portraitSwapTimer);
    portraitSwapTimer = null;
  }
}

export function isBondChar(c) {
  if (!c || typeof c !== 'object') return false;
  if (c.归属 === '牵绊') return true;
  if (c.归属 === '同伴') return false;
  return Boolean(c.私密资料 || c.性爱状态);
}

export function hasPrivateModule(c) {
  return isBondChar(c);
}

function syncCharSubTheme(activeSub) {
  if ($('.tab-page.active').attr('id') !== 'page-chars') return;
  $('body')
    .removeClass(CHAR_THEMES)
    .addClass(activeSub === 'companion' ? 'theme-slate' : 'theme-pink');
}

export function syncPortraitActive() {
  const card = $('.tide-card');
  const activeTabId = $('.tab-page.active').attr('id');
  const isExpanded = card.hasClass('expanded');
  const bg = $('.char-portrait-layer').css('background-image');
  const hasBg = bg && bg !== 'none';
  if (activeTabId === 'page-chars' && isExpanded && state.showCharPortrait && hasBg) {
    if (!card.hasClass('portrait-active')) {
      if (state.portraitShowTimer) clearTimeout(state.portraitShowTimer);
      state.portraitShowTimer = setTimeout(() => {
        card.addClass('portrait-active');
        calcPortraitEdges();
      }, 420);
    }
  } else {
    card.removeClass('portrait-active');
    if (state.portraitShowTimer) {
      clearTimeout(state.portraitShowTimer);
      state.portraitShowTimer = null;
    }
  }
}

export function togglePortraitFocus(e) {
  if (e) e.stopPropagation();
  if (!state.showCharPortrait) {
    $('.tide-card').removeClass('portrait-focus');
    return;
  }
  $('.tide-card').toggleClass('portrait-focus');
}

export async function onSwitchPortrait(e) {
  if (e) e.stopPropagation();
  if (!state.currentActiveChar) return;
  const switched = await switchPortraitIndex(state.currentActiveChar);
  if (switched && state.currentActiveChar && state.tabRendered['page-chars']) {
    const freshSd = getData();
    await renderCharDetail(state.currentActiveChar, freshSd['角色']?.[state.currentActiveChar]);
  }
}

export function switchCharSubTab(subTab) {
  state.charSubTabUserPicked = true;
  state.charSubTab = subTab === 'companion' ? 'companion' : 'bond';
  syncCharSubTheme(state.charSubTab);
  renderCharsTab(getData());
}

export function renderCharsTab(sd) {
  const roles = sd.角色 || {};
  const sortByPresence = (keys) =>
    keys.sort((a, b) => {
      const aHere = String(roles[a]?.是否在场) === 'true';
      const bHere = String(roles[b]?.是否在场) === 'true';
      if (aHere === bHere) return 0;
      return aHere ? -1 : 1;
    });

  const bondKeys = sortByPresence(Object.keys(roles).filter((k) => isBondChar(roles[k])));
  const compKeys = sortByPresence(Object.keys(roles).filter((k) => !isBondChar(roles[k])));

  // 若用户未手动切换过且牵绊为空，自动默认进入同伴页
  if (!state.charSubTabUserPicked) {
    state.charSubTab = bondKeys.length === 0 && compKeys.length > 0 ? 'companion' : 'bond';
  }
  const activeSub = state.charSubTab === 'companion' ? 'companion' : 'bond';
  syncCharSubTheme(activeSub);
  const cKeys = activeSub === 'bond' ? bondKeys : compKeys;

  const subBarHtml = `
    <div class="char-subtab-bar">
      <div class="char-subtab-btn${activeSub === 'bond' ? ' active' : ''}" data-action="switch-char-subtab" data-subtab="bond">💕 牵绊 (${bondKeys.length})</div>
      <div class="char-subtab-btn${activeSub === 'companion' ? ' active' : ''}" data-action="switch-char-subtab" data-subtab="companion">🧭 同伴 (${compKeys.length})</div>
    </div>`;

  const expandBtnHtml =
    cKeys.length > 1
      ? `<button type="button" id="char-nav-expand-btn" class="char-nav-expand-btn" title="${state.isCharNavExpanded ? '收起角色列表' : '展开全部角色（共 ' + cKeys.length + ' 人）'}"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg></button>`
      : '';

  $('#page-chars').html(
    `${subBarHtml}<div id="char-nav-shell" class="char-nav-shell${state.isCharNavExpanded ? ' is-expanded' : ''}"><div id="char-nav" class="char-scroll-nav"></div>${expandBtnHtml}</div><div class="portrait-eye-btn char-tool-btn" id="portrait-eye-btn" data-action="toggle-portrait-focus" title="隐藏UI专注看立绘">UI</div><div class="portrait-switch-btn char-tool-btn" id="portrait-switch-btn" data-action="switch-portrait" title="切换立绘">⇄</div><div id="char-detail"></div>`
  );
  const nav = $('#char-nav');
  const detail = $('#char-detail');

  $('#char-nav-expand-btn').off('click').on('click', function (e) {
    e.stopPropagation();
    state.isCharNavExpanded = !state.isCharNavExpanded;
    $('#char-nav-shell').toggleClass('is-expanded', state.isCharNavExpanded);
    $(this).attr('title', state.isCharNavExpanded ? '收起角色列表' : `展开全部角色（共 ${cKeys.length} 人）`);
  });

  if (cKeys.length === 0) {
    charRenderSeq++;
    cancelPendingPortraitSwap();
    const emptyMsg = activeSub === 'bond' ? '暂无牵绊角色' : '暂无同伴角色';
    detail.html(`<div class="char-fade-in" style="text-align:center;padding:24px;color:var(--text-sub);font-size:12px">${emptyMsg}</div>`);
    state.currentActiveChar = null;
    $('.tide-card').removeClass('portrait-active');
    $('.char-portrait-layer').css('background-image', 'none');
    return;
  }

  if (!state.currentActiveChar || !cKeys.includes(state.currentActiveChar)) {
    state.currentActiveChar = cKeys[0];
  }

  cKeys.forEach((key) => {
    const c = roles[key];
    const isActive = key === state.currentActiveChar;
    const isHere = String(c.是否在场) === 'true';
    const opacityStyle = isHere ? '' : 'opacity:0.5;';
    const fav = c.对主角关系?.好感度 ?? 0;

    const btn = $(
      `<div class="char-pill ${isActive ? 'active' : ''}" style="${opacityStyle}">${isHere ? '✦ ' : ''}${escHtml(key)}<span class="heart-icon mvu-minimal-hide">❤${fav}</span></div>`
    );

    btn.on('click', function () {
      $('.char-pill').removeClass('active');
      $(this).addClass('active');
      state.currentActiveChar = key;
      detail.html('<div style="text-align:center;padding:30px;color:var(--accent-color);font-weight:bold;animation: pulse 1s infinite;">读取档案中...</div>');
      setTimeout(() => {
        const freshSd = getData();
        renderCharDetail(key, freshSd.角色?.[key]);
      }, 20);
    });
    nav.append(btn);
  });

  renderCharDetail(state.currentActiveChar, roles[state.currentActiveChar]);

  $('#char-nav').off('wheel').on('wheel', function (e) {
    if (state.isCharNavExpanded) return;
    if (e.originalEvent.deltaY !== 0) {
      e.preventDefault();
      this.scrollLeft += e.originalEvent.deltaY;
    }
  });

  const $pageChars = $('#page-chars');
  let swipeStartX = 0;
  let swipeStartY = 0;
  let swipeTracking = false;
  $pageChars
    .off('touchstart.charSwipe touchend.charSwipe touchcancel.charSwipe')
    .on('touchstart.charSwipe', function (e) {
      if (cKeys.length <= 1) { swipeTracking = false; return; }
      const tgt = e.target;
      if (tgt && $(tgt).closest('#char-nav, input, select, textarea').length) { swipeTracking = false; return; }
      const t = e.originalEvent?.touches?.[0];
      if (!t) { swipeTracking = false; return; }
      swipeStartX = t.clientX;
      swipeStartY = t.clientY;
      swipeTracking = true;
    })
    .on('touchend.charSwipe', function (e) {
      if (!swipeTracking || cKeys.length <= 1) return;
      swipeTracking = false;
      const t = e.originalEvent?.changedTouches?.[0];
      if (!t) return;
      const dx = t.clientX - swipeStartX;
      const dy = t.clientY - swipeStartY;
      if (Math.abs(dx) < 48 || Math.abs(dx) < Math.abs(dy) * 1.35) return;
      const curIdx = cKeys.indexOf(state.currentActiveChar);
      const baseIdx = curIdx >= 0 ? curIdx : 0;
      const nextIdx = dx < 0 ? (baseIdx + 1) % cKeys.length : (baseIdx - 1 + cKeys.length) % cKeys.length;
      const nextKey = cKeys[nextIdx];
      if (!nextKey || nextKey === state.currentActiveChar) return;
      state.currentActiveChar = nextKey;
      const $pills = $('#char-nav .char-pill');
      $pills.removeClass('active');
      const $targetPill = $pills.eq(nextIdx).addClass('active');
      if ($targetPill[0] && typeof $targetPill[0].scrollIntoView === 'function') {
        $targetPill[0].scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
      }
      const freshSd = getData();
      renderCharDetail(nextKey, freshSd.角色?.[nextKey]);
    })
    .on('touchcancel.charSwipe', function () { swipeTracking = false; });
}

function splitAppearanceAndTacet(d) {
  if (d.外貌 || d.声痕) {
    return { look: String(d.外貌 || '').trim(), tacet: String(d.声痕 || '').trim() };
  }
  const raw = String(d.外貌与声痕 || '').trim();
  if (!raw) return { look: '', tacet: '' };
  const m = raw.match(/^([\s\S]*?)(?:[；;。，,\n\s]*声痕(?:位置|位于|在)?[：:\s]*)([\s\S]+)$/);
  if (m) {
    const look = m[1].replace(/[；;，,\s]+$/, '').trim();
    const tacet = m[2].replace(/^[：:\s]+/, '').trim();
    return { look, tacet };
  }
  return { look: raw, tacet: '' };
}

export async function renderCharDetail(name, d) {
  if (!d) return;
  const mySeq = ++charRenderSeq;
  cancelPendingPortraitSwap();
  const wear = d.当前穿着 || {};
  const rel = d.对主角关系 || {};
  const fav = Number(rel.好感度 ?? 0);
  const trust = Number(rel.信任度 ?? 0);
  const intimacy = Number(rel.亲密度 ?? 0);
  const isHere = String(d.是否在场) === 'true';
  const hasContact = d.联系方式 === true;
  const hasPriv = isBondChar(d);
  const priv = d.私密资料 || {};
  const isSex = hasPriv && String(d.性爱状态?.是否正在性爱) === 'true';
  const safeNameAttr = escHtml(name);
  const tag = getAttitudeTag(fav, hasPriv);
  const relLabel = rel.关系定位 || '陌生人';
  const attitudeTip = rel._对主角的态度 || '';
  const { look, tacet } = splitAppearanceAndTacet(d);

  let privateBlockHtml = '';
  if (hasPriv) {
    const logs = priv.性爱日志 || [];
    const logHtml = logs.length
      ? logs
          .map(
            (l, idx) =>
              `<div style="margin-top:6px;padding:6px 8px;background:var(--surface-2);border:1px solid var(--border-soft);border-radius:5px;font-size:11px;">
                  <div style="display:flex;justify-content:space-between;color:var(--accent-color);margin-bottom:2px;font-weight:bold;align-items:center;">
                      <span>${escHtml(l.时间 || '未知时间')}</span>
                      <div>
                          <span class="log-btn edit" data-action="edit-log" data-char="${safeNameAttr}" data-idx="${idx}" title="修改">✎</span>
                          <span class="small-x-btn" data-action="delete-log" data-char="${safeNameAttr}" data-idx="${idx}" title="删除">×</span>
                      </div>
                  </div>
                  <div class="log-content" style="color:var(--text-main);margin-bottom:2px;line-height:1.35">${escHtml(l.内容 || '')}</div>
                  <div class="log-result" style="color:var(--text-sub);font-size:10px;font-style:italic">➔ ${escHtml(l.结果 || '')}</div>
              </div>`
          )
          .join('')
      : '<div style="color:var(--text-sub);font-size:10px;margin-top:4px">暂无日志</div>';

    const firstNightStr = String(priv.已经历初夜 ?? priv.是否经历初夜) === 'true' ? '已经历' : '未经历';
    privateBlockHtml = `
      <div class="char-card-box mvu-minimal-hide">
          <div class="sc-title">私密档案</div>
          <div class="sc-content" style="display:flex;flex-direction:column;gap:2px;">
              <div class="kv-row"><span class="hl-key">已经历初夜:</span><span class="editable-text" style="color:var(--text-hl)" data-action="edit-first-night" data-char="${safeNameAttr}" title="点击切换初夜状态">${firstNightStr}</span></div>
              <div class="kv-row"><span class="hl-key">性爱经验:</span><span class="editable-text" data-action="edit-char-secret" data-char="${safeNameAttr}" data-field="性爱经验">${escHtml(priv.性爱经验 || '无')}</span></div>
              <div class="kv-row"><span class="hl-key">持久痕迹:</span><span class="editable-text" data-action="edit-char-secret" data-char="${safeNameAttr}" data-field="持久痕迹">${escHtml(priv.持久痕迹 || '无')}</span></div>
              <div class="char-card-divider"></div>
              <div style="font-weight:bold;color:var(--text-hl);font-size:11px">📝 性爱日志</div>
              ${logHtml}
          </div>
      </div>`;
  }

  let html = `
      <div class="char-hero-header">
          <div class="char-hero-top">
              <div class="giant-name">${escHtml(name)}</div>
              <div class="char-tool-icons">
                  <span class="char-pill-action" title="${hasPriv ? '移回同伴页' : '移入牵绊页'}" data-action="toggle-char-private" data-char="${safeNameAttr}">${hasPriv ? '移回同伴' : '＋ 移入牵绊'}</span>
                  <span class="char-tool-btn" title="重置角色状态" data-action="reset-character" data-char="${safeNameAttr}">⟳</span>
                  <span class="char-tool-btn danger" title="删除该角色" data-action="delete-character" data-char="${safeNameAttr}">✕</span>
              </div>
          </div>
          <div class="char-hero-split">
              <div class="char-hero-col-left">
                  <div class="char-hero-idline">
                      <span>${escHtml(d.性别 || '未知')}</span>
                      <span class="char-id-sep">·</span>
                      <span class="editable-text char-id-text" data-action="edit-char-field" data-char="${safeNameAttr}" data-field="身份" title="点击修改角色身份">${escHtml(d.身份 || '未知身份')}</span>
                  </div>
                  <div class="char-hero-subline mvu-minimal-hide">
                      <span class="char-eco-tag" data-action="edit-char-field" data-char="${safeNameAttr}" data-field="经济状况" title="点击修改经济状况">💰 ${escHtml(d.经济状况 || '待补充')}</span>
                      <span class="char-loc-inline" data-action="edit-char-field" data-char="${safeNameAttr}" data-field="所在地" title="当前所在地：${escHtml(d.所在地 || '未知地点')}（点击修改）">📍 <span class="char-loc-text">${escHtml(d.所在地 || '未知地点')}</span></span>
                  </div>
              </div>
              <div class="char-hero-col-right mvu-minimal-hide">
                  <span class="char-rel-badge" data-action="edit-char-rel" data-char="${safeNameAttr}" data-field="关系定位" title="点击修改关系定位"><span class="char-badge-k">关系</span><span class="char-badge-v">${escHtml(relLabel)}</span></span>
                  <div class="attitude-tip-wrap" tabindex="0">
                      <span class="char-att-badge" title="${attitudeTip ? '' : '当前三轴派生心理态度'}"><span class="char-badge-k">态度</span><span class="char-badge-v">${escHtml(tag.text)}</span></span>
                      ${attitudeTip ? `<div class="attitude-tip-pop">${escHtml(attitudeTip)}</div>` : ''}
                  </div>
              </div>
          </div>
          <div class="char-status-bar">
              <span class="char-mini-pill ${isHere ? 'st-online' : 'st-offline'}" data-action="edit-char-presence" data-char="${safeNameAttr}" title="点击切换在场状态">${isHere ? '🟢 在场' : '⚫ 离场'}</span>
              <span class="char-mini-pill ${hasContact ? 'st-online' : 'st-offline'}" data-action="toggle-char-contact" data-char="${safeNameAttr}" title="点击切换飞讯联系方式">${hasContact ? '📱 已加飞讯' : '📵 未加飞讯'}</span>
              ${hasPriv ? `<span class="char-mini-pill ${isSex ? 'st-sex' : 'st-offline'}" data-action="toggle-char-sex" data-char="${safeNameAttr}" title="点击切换性爱状态">${isSex ? '🔞 性爱中' : '✅ 正常'}</span>` : ''}
          </div>
      </div>

      <div class="char-card-box mvu-minimal-hide">
          <div class="char-psych-quote" style="cursor:pointer" data-action="edit-char-field" data-char="${safeNameAttr}" data-field="内心想法" title="点击修改内心想法">💭 <span class="editable-text">${escHtml(d.内心想法 || '（暂无心理活动）')}</span></div>
          <div class="rel-axes-grid">
              <div class="rel-axis-card" data-action="edit-rel-axis" data-char="${safeNameAttr}" data-axis="好感度" title="点击修改好感度">
                  <div class="rel-axis-head"><span>好感</span><span class="rel-axis-val">${fav}</span></div>
                  <div class="rel-axis-track"><div class="rel-axis-fill fav" style="width:${fav}%"></div></div>
              </div>
              <div class="rel-axis-card" data-action="edit-rel-axis" data-char="${safeNameAttr}" data-axis="信任度" title="点击修改信任度">
                  <div class="rel-axis-head"><span>信任</span><span class="rel-axis-val">${trust}</span></div>
                  <div class="rel-axis-track"><div class="rel-axis-fill trust" style="width:${trust}%"></div></div>
              </div>
              <div class="rel-axis-card" data-action="edit-rel-axis" data-char="${safeNameAttr}" data-axis="亲密度" title="点击修改亲密度">
                  <div class="rel-axis-head"><span>亲密</span><span class="rel-axis-val">${intimacy}</span></div>
                  <div class="rel-axis-track"><div class="rel-axis-fill intimacy" style="width:${intimacy}%"></div></div>
              </div>
          </div>
      </div>

      <div class="char-card-box mvu-minimal-hide">
          <div class="char-meta-grid">
              <div class="char-meta-cell" style="cursor:pointer" data-action="edit-char-rel" data-char="${safeNameAttr}" data-field="对主角的称呼" title="点击修改角色对主角的称呼"><div class="bc-label">称呼</div><div class="bc-val">${escHtml(rel.对主角的称呼 || '-')}</div></div>
              <div class="char-meta-cell" style="cursor:pointer" data-action="edit-char-field" data-char="${safeNameAttr}" data-field="心情" title="点击修改心情"><div class="bc-label">心情</div><div class="bc-val">${escHtml(d.心情 || '-')}</div></div>
              <div class="char-meta-cell" style="cursor:pointer" data-action="edit-char-field" data-char="${safeNameAttr}" data-field="身体状态" title="点击修改身体状态"><div class="bc-label">身体</div><div class="bc-val">${escHtml(d.身体状态 || '-')}</div></div>
              <div class="char-meta-cell" style="cursor:pointer" data-action="edit-char-field" data-char="${safeNameAttr}" data-field="当前活动" title="点击修改当前活动"><div class="bc-label">当前活动</div><div class="bc-val">${escHtml(d.当前活动 || '-')}</div></div>
          </div>
          <div class="char-card-divider"></div>
          <div class="row" style="margin-bottom:${tacet ? '3px' : '0'}"><span class="char-kv-label">外貌</span><span class="val">${escHtml(look || '-')}</span></div>
          ${tacet ? `<div class="row" style="margin-bottom:0"><span class="char-kv-label">声痕</span><span class="val">${escHtml(tacet)}</span></div>` : ''}
          <div class="char-card-divider"></div>
          <div class="block-header" style="border:none;margin:0 0 4px 0;padding:0;font-size:12px;display:flex;justify-content:space-between;align-items:baseline;">
              <span>当前衣着</span>
              <span class="reset-btn" style="padding:1px 4px;font-size:10px;font-weight:normal;border:none;background:transparent;" data-action="reset-clothing" data-char="${safeNameAttr}">🔄重置着装</span>
          </div>
          <div class="wb-list">
              <div class="row" style="margin-bottom:2px"><span class="char-kv-label">上装</span><span class="val editable-text" data-action="edit-char-wear" data-char="${safeNameAttr}" data-slot="上装" title="点击修改上装">${escHtml(wear.上装 || '-')}</span></div>
              <div class="row" style="margin-bottom:2px"><span class="char-kv-label">下装</span><span class="val editable-text" data-action="edit-char-wear" data-char="${safeNameAttr}" data-slot="下装" title="点击修改下装">${escHtml(wear.下装 || '-')}</span></div>
              <div class="row" style="margin-bottom:2px"><span class="char-kv-label">饰品</span><span class="val editable-text" data-action="edit-char-wear" data-char="${safeNameAttr}" data-slot="饰品" title="点击修改饰品">${escHtml(wear.饰品 || '-')}</span></div>
              <div class="row" style="margin-bottom:0"><span class="char-kv-label">其它</span><span class="val editable-text" data-action="edit-char-wear" data-char="${safeNameAttr}" data-slot="其它" title="点击修改其它着装">${escHtml(wear.其它 || '-')}</span></div>
          </div>
          <div class="char-card-divider"></div>
          <div class="row" style="margin-bottom:4px"><span class="char-kv-label">携带物品</span><span class="val editable-text" data-action="edit-char-item" data-char="${safeNameAttr}" title="点击修改携带物品">${escHtml(d.携带物品 || '无')}</span></div>
          <div class="row" style="margin-bottom:0;align-items:flex-start"><span class="char-kv-label">收到赠礼</span><div class="tag-list" style="flex:1">${(() => {
            const gifts = d.收到赠礼 && typeof d.收到赠礼 === 'object' ? d.收到赠礼 : {};
            const gKeys = Object.keys(gifts);
            const tags = gKeys
              .map(
                (gk) =>
                  `<span class="item-tag" data-action="manage-char-gift" data-char="${safeNameAttr}" data-key="${escHtml(gk)}" title="${escHtml(String(gifts[gk] || ''))}">${escHtml(gk)}</span>`
              )
              .join('');
            return `${tags}<span class="item-tag" style="border-style:dashed;opacity:0.8;margin-left:${gKeys.length ? '4px' : '0'}" data-action="add-char-gift" data-char="${safeNameAttr}" title="添加主角赠予该角色的礼物">➕ 添加</span>`;
          })()}</div></div>
      </div>

      ${privateBlockHtml}
    `;

  const portraitUrl = state.showCharPortrait ? await matchPortrait(name) : '';
  if (mySeq !== charRenderSeq || state.currentActiveChar !== name) return;
  if (state.showCharPortrait && portraitUrl) {
    const pCount = await getPortraitCount(name);
    if (mySeq !== charRenderSeq || state.currentActiveChar !== name) return;
    $('#portrait-switch-btn').css(
      'cssText',
      pCount > 1
        ? 'display: inline-flex !important; margin: 0 0 6px 4px; position: sticky; top: 0; z-index: 2; font-size: 10px; font-weight: bold;'
        : 'display: none !important;'
    );
    precacheAllPortraits(name);
  } else {
    $('#portrait-switch-btn').css('display', 'none');
  }

  const $layer = $('.char-portrait-layer');
  const $card = $('.tide-card');
  const isOnChars = $('.tab-page.active').attr('id') === 'page-chars';

  if (portraitUrl) {
    html = html.replace(
      /class="((?:char-card-box|char-mini-pill|char-loc-bar|env-chip|char-rel-badge|char-att-badge|char-pill-action|char-tool-btn)(?:\s[^"]*)?)"/g,
      (_m, cls) => `class="${cls} portrait-blur-box"`
    );
  }

  if (state.showCharPortrait) $('.char-pill, .char-subtab-btn, #portrait-eye-btn, #portrait-switch-btn').addClass('portrait-blur-box');
  else $('.char-pill, .char-subtab-btn, #portrait-eye-btn, #portrait-switch-btn').removeClass('portrait-blur-box');

  if (isOnChars && state.showCharPortrait && portraitUrl) {
    $card.removeClass('portrait-active');
    portraitSwapTimer = setTimeout(async () => {
      portraitSwapTimer = null;
      if (mySeq !== charRenderSeq || state.currentActiveChar !== name) return;
      const blobUrl1 = await portraitToBlobUrl(portraitUrl);
      if (mySeq !== charRenderSeq || state.currentActiveChar !== name) {
        if (blobUrl1 && blobUrl1.startsWith('blob:')) {
          try { URL.revokeObjectURL(blobUrl1); } catch { /* ignore */ }
        }
        return;
      }
      revokeCurrentPortraitBlob();
      setCurrentPortraitBlobUrl(blobUrl1);
      $layer.css('background-image', "url('" + (blobUrl1 || portraitUrl) + "')");
      updatePortraitEdges(portraitUrl);
      requestAnimationFrame(() => {
        if (mySeq === charRenderSeq && state.currentActiveChar === name) {
          $card.addClass('portrait-active');
        }
      });
    }, 280);
  } else if (!portraitUrl) {
    $card.removeClass('portrait-active');
    portraitSwapTimer = setTimeout(() => {
      portraitSwapTimer = null;
      if (mySeq !== charRenderSeq || state.currentActiveChar !== name) return;
      $layer.css('background-image', 'none');
      updatePortraitEdges('');
    }, 280);
  } else {
    const blobUrl2 = await portraitToBlobUrl(portraitUrl);
    if (mySeq !== charRenderSeq || state.currentActiveChar !== name) {
      if (blobUrl2 && blobUrl2.startsWith('blob:')) {
        try { URL.revokeObjectURL(blobUrl2); } catch { /* ignore */ }
      }
      return;
    }
    revokeCurrentPortraitBlob();
    setCurrentPortraitBlobUrl(blobUrl2);
    $layer.css('background-image', "url('" + (blobUrl2 || portraitUrl) + "')");
    updatePortraitEdges(portraitUrl);
  }

  if (mySeq !== charRenderSeq || state.currentActiveChar !== name) return;
  html = '<div class="char-portrait-content char-fade-in">' + html + '</div>';
  $('#char-detail').html(html);
}
