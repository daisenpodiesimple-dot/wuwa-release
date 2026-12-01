/**
 * @file tab-chars.js
 * @description 牵绊页（page-chars）胶囊导航栏、手势切换、立绘淡入淡出与角色详情卡片渲染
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

export function syncPortraitActive() {
  const card = $('.tide-card');
  const activeTabId = $('.tab-page.active').attr('id');
  const isExpanded = card.hasClass('expanded');
  const bg = $('.char-portrait-layer').css('background-image');
  const hasBg = bg && bg !== 'none';
  // 仅牵绊页、已展开、开启立绘、有背景图时显示立绘（收起时淡出）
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
    // 专注模式保持独立：切 tab 不退出，只有关闭立绘开关才退出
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
    await renderCharDetail(state.currentActiveChar, freshSd['女性角色']?.[state.currentActiveChar]);
  }
}

export function renderCharsTab(sd) {
  const chars = sd.女性角色 || {};
  const cKeys = Object.keys(chars).sort((a, b) => {
    const aHere = String(chars[a]?.是否在场) === 'true';
    const bHere = String(chars[b]?.是否在场) === 'true';
    if (aHere === bHere) return 0;
    return aHere ? -1 : 1;
  });

  const expandBtnHtml =
    cKeys.length > 1
      ? `<button type="button" id="char-nav-expand-btn" class="char-nav-expand-btn" title="${state.isCharNavExpanded ? '收起角色列表' : '展开全部角色（共 ' + cKeys.length + ' 人）'}"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg></button>`
      : '';
  $('#page-chars').html(
    `<div id="char-nav-shell" class="char-nav-shell${state.isCharNavExpanded ? ' is-expanded' : ''}"><div id="char-nav" class="char-scroll-nav"></div>${expandBtnHtml}</div><div class="portrait-eye-btn char-tool-btn" id="portrait-eye-btn" data-action="toggle-portrait-focus" title="隐藏UI专注看立绘">UI</div><div class="portrait-switch-btn char-tool-btn" id="portrait-switch-btn" data-action="switch-portrait" title="切换立绘">⇄</div><div id="char-detail"></div>`
  );
  const nav = $('#char-nav');
  const detail = $('#char-detail');

  $('#char-nav-expand-btn')
    .off('click')
    .on('click', function (e) {
      e.stopPropagation();
      state.isCharNavExpanded = !state.isCharNavExpanded;
      $('#char-nav-shell').toggleClass('is-expanded', state.isCharNavExpanded);
      $(this).attr(
        'title',
        state.isCharNavExpanded ? '收起角色列表' : `展开全部角色（共 ${cKeys.length} 人）`
      );
    });

  if (cKeys.length === 0) {
    detail.html('<div style="text-align:center;padding:20px;color:#666;font-size:12px">暂无牵绊</div>');
    state.currentActiveChar = null;
    return;
  }

  if (!state.currentActiveChar || !cKeys.includes(state.currentActiveChar)) {
    state.currentActiveChar = cKeys[0];
  }

  cKeys.forEach((key) => {
    const c = chars[key];
    const isActive = key === state.currentActiveChar;
    const isHere = String(c.是否在场) === 'true';
    const opacityStyle = isHere ? '' : 'opacity:0.5;';

    const btn = $(
      `<div class="char-pill ${isActive ? 'active' : ''}" style="${opacityStyle}">${isHere ? '✦ ' : ''}${key}<span class="heart-icon mvu-minimal-hide">❤${c.好感度 || 0}</span></div>`
    );

    btn.on('click', function () {
      $('.char-pill').removeClass('active');
      $(this).addClass('active');
      state.currentActiveChar = key;

      detail.html(
        '<div style="text-align:center;padding:30px;color:var(--accent-color);font-weight:bold;animation: pulse 1s infinite;">读取档案中...</div>'
      );

      setTimeout(() => {
        const freshSd = getData();
        renderCharDetail(key, freshSd.女性角色?.[key]);
      }, 20);
    });
    nav.append(btn);
  });

  renderCharDetail(state.currentActiveChar, chars[state.currentActiveChar]);

  $('#char-nav')
    .off('wheel')
    .on('wheel', function (e) {
      if (state.isCharNavExpanded) return;
      if (e.originalEvent.deltaY !== 0) {
        e.preventDefault();
        this.scrollLeft += e.originalEvent.deltaY;
      }
    });

  // 角色栏支持鼠标/触摸按住横向拖拽滚动
  (function bindCharNavDrag() {
    const navEl = document.getElementById('char-nav');
    if (!navEl) return;
    let down = false;
    let dragged = false;
    let sx = 0;
    let ss = 0;
    const onMove = (e) => {
      if (!down || state.isCharNavExpanded) return;
      const dx = e.clientX - sx;
      if (!dragged && Math.abs(dx) > 4) {
        dragged = true;
        navEl.classList.add('is-dragging');
      }
      if (dragged) navEl.scrollLeft = ss - dx;
    };
    const onUp = () => {
      if (!down) return;
      down = false;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      if (dragged) {
        navEl.classList.remove('is-dragging');
        setTimeout(() => {
          dragged = false;
        }, 0);
      }
    };
    navEl.addEventListener('pointerdown', (e) => {
      if (state.isCharNavExpanded || e.button !== 0) return;
      down = true;
      dragged = false;
      sx = e.clientX;
      ss = navEl.scrollLeft;
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    });
    navEl.addEventListener(
      'click',
      (e) => {
        if (dragged) {
          e.stopPropagation();
          e.preventDefault();
        }
      },
      true
    );
  })();

  // 牵绊页左右滑动/拖拽快速切换角色：向左滑=下一个，向右滑=上一个
  const pageEl = $('#page-chars');
  pageEl.off('pointerdown.swipe pointerup.swipe');
  let swipeStart = null;
  pageEl.on('pointerdown.swipe', function (e) {
    if ($(e.target).closest('#char-nav, #char-nav-shell').length) {
      swipeStart = null;
      return;
    }
    if (e.originalEvent.button !== undefined && e.originalEvent.button !== 0) {
      swipeStart = null;
      return;
    }
    swipeStart = { x: e.originalEvent.clientX, y: e.originalEvent.clientY, t: Date.now() };
  });
  pageEl.on('pointerup.swipe', function (e) {
    if (!swipeStart) return;
    const dx = e.originalEvent.clientX - swipeStart.x;
    const dy = e.originalEvent.clientY - swipeStart.y;
    const dt = Date.now() - swipeStart.t;
    swipeStart = null;
    if (dt > 800 || Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    if (window.getSelection && String(window.getSelection())) return;
    const n = cKeys.length;
    if (n < 2) return;
    const cur = Math.max(0, cKeys.indexOf(state.currentActiveChar));
    const next = (cur + (dx < 0 ? 1 : n - 1)) % n;
    const pill = $('#char-nav .char-pill').eq(next);
    if (pill.length) {
      try {
        pill[0].scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
      } catch {
        // ignore
      }
      pill.trigger('click');
    }
  });
}

export async function renderCharDetail(name, d) {
  if (!d) return;
  const base = d.基础信息 || {};
  const wear = d.当前穿着 || {};
  const extra = d.额外信息 || {};
  const priv = d.私密资料 || {};
  const isHere = String(d.是否在场) === 'true';
  const isSex = String(d.性爱状态?.是否正在性爱) === 'true';
  const safeNameAttr = escHtml(name);

  const logs = priv.性爱日志 || [];
  const logHtml = logs.length
    ? logs
        .map(
          (l, idx) =>
            `<div style="margin-top:6px;padding:5px;background:rgba(0,0,0,0.2);border:1px solid rgba(255,255,255,0.05);border-radius:4px;font-size:11px;">
                <div style="display:flex;justify-content:space-between;color:var(--accent-color);margin-bottom:2px;font-weight:bold;align-items:center;">
                    <span>${l.时间 || '未知时间'}</span>
                    <div>
                        <span class="log-btn edit" data-action="edit-log" data-char="${safeNameAttr}" data-idx="${idx}" title="修改">✎</span>
                        <span class="small-x-btn" data-action="delete-log" data-char="${safeNameAttr}" data-idx="${idx}" title="删除">×</span>
                    </div>
                </div>
                <div class="log-content" style="color:#ebeef5;margin-bottom:2px;line-height:1.3">${l.内容 || ''}</div>
                <div class="log-result" style="color:var(--text-sub);font-size:10px;font-style:italic">➔ ${l.结果 || ''}</div>
            </div>`
        )
        .join('')
    : '<div style="color:#666;font-size:10px;margin-top:4px">暂无日志</div>';

  const isVirginStr = String(base.是否为处女) === 'true' ? '是' : '否';
  const itemText = d.物品 || '';
  const tag = getAttitudeTag(d.好感度);

  let html = `
      <div class="char-hero-header">
          <div class="char-header-top" style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
              <div class="giant-name">${name}</div>
              <div class="char-tool-icons">
                  <span class="char-tool-btn" title="重置角色变量及状态" data-action="reset-character" data-char="${safeNameAttr}">⟳</span>
                  <span class="char-tool-btn danger" title="彻底删除该角色数据" data-action="delete-character" data-char="${safeNameAttr}">✕</span>
              </div>
              <div class="header-heart-container mvu-minimal-hide" style="margin-left:auto; display:flex; align-items:center;">
                  <span class="attitude-tag ${tag.cls}">${tag.text}</span>
                  <div class="editable-heart" style="font-size:14px;color:var(--heart-color);font-weight:bold" title="点击修改好感度" data-action="edit-affection" data-char="${safeNameAttr}">❤ ${d.好感度 || 0}</div>
              </div>
          </div>
      </div>
      <div class="psych-box mvu-minimal-hide">💭 ${extra.内心想法 || '（暂无心理活动）'}</div>

      <div class="status-row">
          <div class="status-badge clickable-badge ${isHere ? 'st-online' : 'st-offline'}" data-action="edit-char-presence" data-char="${safeNameAttr}" title="点击切换在场状态">${isHere ? '🟢 当前在场' : '⚫ 离线'}</div>
          <div class="status-badge clickable-badge ${isSex ? 'st-sex' : 'st-offline'}" data-action="toggle-char-sex" data-char="${safeNameAttr}" title="点击切换性爱状态">${isSex ? '🔞 性爱进行中' : '✅ 状态正常'}</div>
      </div>

      <div class="basic-grid mvu-minimal-hide">
          <div class="basic-cell"><div class="bc-label">身高</div><div class="bc-val">${base.身高 || '-'}</div></div>
          <div class="basic-cell"><div class="bc-label">罩杯</div><div class="bc-val">${base.罩杯 || '-'}</div></div>
          <div class="basic-cell"><div class="bc-label">处女</div><div class="bc-val editable-text" style="color:var(--text-hl)" title="点击强制修改处女状态" data-action="edit-virgin-status" data-char="${safeNameAttr}">${isVirginStr}</div></div>
          <div class="basic-cell"><div class="bc-label">声痕</div><div class="bc-val">${d.声痕位置 || '-'}</div></div>
      </div>

      <div class="wear-box mvu-minimal-hide">
          <div class="block-header" style="border:none;margin:0;font-size:13px;display:flex;justify-content:space-between;align-items:baseline;">
              <span>外貌与衣着</span>
              <span class="reset-btn" style="padding:1px 4px;font-size:10px;font-weight:normal;border:none;background:transparent;" data-action="reset-clothing" data-char="${safeNameAttr}">🔄重置着装</span>
          </div>
          <div class="wb-list">
              <div class="row" style="margin-bottom:2px"><span class="label" style="color:var(--text-hl);width:35px;min-width:35px">外貌</span><span class="val">${base.外貌 || '-'}</span></div>
              <div class="row" style="margin-bottom:2px"><span class="label" style="color:var(--text-hl);width:35px;min-width:35px">上装</span><span class="val">${wear.上装 || '-'}</span></div>
              <div class="row" style="margin-bottom:2px"><span class="label" style="color:var(--text-hl);width:35px;min-width:35px">下装</span><span class="val">${wear.下装 || '-'}</span></div>
              <div class="row" style="margin-bottom:2px"><span class="label" style="color:var(--text-hl);width:35px;min-width:35px">饰品</span><span class="val">${wear.饰品 || '-'}</span></div>
              <div class="row" style="margin-bottom:2px"><span class="label" style="color:var(--text-hl);width:35px;min-width:35px">其它</span><span class="val">${wear.其它 || '-'}</span></div>
          </div>
      </div>

      <div class="split-card mvu-minimal-hide" style="margin-top:8px; margin-bottom:10px;">
          <div class="sc-title">携带物品</div>
          <div class="sc-content editable-text" style="color:#cbd5e1; white-space:pre-wrap;" data-action="edit-char-item" data-char="${safeNameAttr}">${itemText || '无'}</div>
      </div>

      <div class="bottom-split mvu-minimal-hide">
          <div class="split-card">
              <div class="sc-title">私密档案</div>
              <div class="sc-content" style="display:flex;flex-direction:column;">
                  <div class="kv-row"><span class="hl-key">性爱经验:</span><span class="editable-text" style="color:#cbd5e1" data-action="edit-char-secret" data-char="${safeNameAttr}" data-field="性爱经验">${priv.性爱经验 || '无'}</span></div>
                  <div class="kv-row"><span class="hl-key">持久痕迹:</span><span class="editable-text" style="color:#cbd5e1" data-action="edit-char-secret" data-char="${safeNameAttr}" data-field="持久痕迹">${priv.持久痕迹 || '无'}</span></div>
                  <div style="margin-top:8px;border-top:1px dashed var(--accent-border);padding-top:4px;font-weight:bold;color:var(--text-hl);font-size:11px">📝 性爱日志</div>
                  ${logHtml}
              </div>
          </div>
      </div>
    `;

  const portraitUrl = state.showCharPortrait ? await matchPortrait(name) : '';
  if (state.showCharPortrait && portraitUrl) {
    const pCount = await getPortraitCount(name);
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
      /class="((?:psych-box|wear-box|split-card|basic-cell)(?:\s[^"]*)?)"/g,
      (m, cls) => `class="${cls} portrait-blur-box"`
    );
    html = html.replace(
      /class="(status-badge clickable-badge)([^"]*)"/g,
      (m, a, b) => `class="${a} portrait-blur-box${b}"`
    );
  }

  if (state.showCharPortrait) $('.char-pill').addClass('portrait-blur-box');
  else $('.char-pill').removeClass('portrait-blur-box');

  if (isOnChars && state.showCharPortrait && portraitUrl) {
    $card.removeClass('portrait-active');
    setTimeout(async () => {
      const blobUrl1 = await portraitToBlobUrl(portraitUrl);
      revokeCurrentPortraitBlob();
      setCurrentPortraitBlobUrl(blobUrl1);
      $layer.css('background-image', "url('" + (blobUrl1 || portraitUrl) + "')");
      updatePortraitEdges(portraitUrl);
      requestAnimationFrame(() => $card.addClass('portrait-active'));
    }, 400);
  } else if (!portraitUrl) {
    $card.removeClass('portrait-active');
    setTimeout(() => {
      $layer.css('background-image', 'none');
      updatePortraitEdges('');
    }, 400);
  } else {
    const blobUrl2 = await portraitToBlobUrl(portraitUrl);
    revokeCurrentPortraitBlob();
    setCurrentPortraitBlobUrl(blobUrl2);
    $layer.css('background-image', "url('" + (blobUrl2 || portraitUrl) + "')");
    updatePortraitEdges(portraitUrl);
  }

  html = '<div class="char-portrait-content">' + html + '</div>';
  $('#char-detail').html(html);
}
