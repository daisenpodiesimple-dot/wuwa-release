/**
 * @file char-tags-modal.js
 * @description 飞讯统一「角色资料」极简社交名片卡（列表 ··· 与单聊右上角共用）：一体化名片头、完整签名、性别、归属地区与会话操作
 */

import { escHtml } from '../../../shared/utils/dom.js';
import { FEIXUN_DB } from '../data/feixun-db.js';
import {
  ALL_REGIONS_TAG,
  CUSTOM_CHAR_REGION_OPTIONS,
  getCharRegions,
  getRegionParent,
} from '../data/char-regions.js';
import { getJQ, notify } from '../core/host-env.js';
import { uiState, uiHooks } from '../core/state.js';
import {
  getDisplayName,
  fxResolveAvatar,
  fxResolveSignature,
} from '../core/time-quote.js';
import {
  getContactFlags,
  togglePinContact,
  toggleBottomContact,
  relockForcedContact,
  deleteCustomContact,
  saveCustomCharProfile,
} from '../core/contact-ops.js';
import { CLOSE_X_SVG, openFxModal, closeFxModal } from './kit/overlay.js';
import {
  isCharPresentInMvu,
  getCharUnavailableRecord,
  markCharUnavailableToday,
  clearCharUnavailable,
} from '../core/availability-store.js';

function resolveCharGender(charKey) {
  const g = FEIXUN_DB.characters[charKey]?.gender;
  return ['女', '男', '未知'].includes(g) ? g : '未知';
}

function buildGenderBadgeHtml(gender) {
  if (gender === '女') return '<span class="fx-gender-badge is-female">♀ 女</span>';
  if (gender === '男') return '<span class="fx-gender-badge is-male">♂ 男</span>';
  return '<span class="fx-gender-badge is-unknown">未知</span>';
}

function buildTagsReadonlyHtml(tags) {
  if (tags.includes(ALL_REGIONS_TAG)) {
    return '<div class="fx-ctag-chips"><span class="fx-ctag-chip is-primary">全地区</span></div>';
  }
  if (tags.length === 0) {
    return '<div class="fx-ctag-empty">暂未设置</div>';
  }
  const chips = tags
    .map((tag, idx) => {
      const parent = getRegionParent(tag);
      const sub = parent && parent !== tag ? ` · ${parent}` : '';
      return idx === 0
        ? `<span class="fx-ctag-chip is-primary"><span class="fx-ctag-rank">1</span>${escHtml(tag)}${escHtml(sub)}</span>`
        : `<span class="fx-ctag-chip"><span class="fx-ctag-rank">${idx + 1}</span>${escHtml(tag)}${escHtml(sub)}</span>`;
    })
    .join('');

  return `<div class="fx-ctag-chips">${chips}</div>`;
}

function syncActiveChatHeaderSign(p$, charKey, signText) {
  if (uiState.currentChatChar !== charKey) return;
  const $sign = p$('#fx-header-sign');
  if (!$sign.length) return;
  $sign.text(signText).show().removeClass('fx-marquee');
  setTimeout(() => {
    const domNode = $sign[0];
    if (domNode && domNode.scrollWidth > domNode.clientWidth + 2) {
      $sign
        .html(`<div class="fx-marquee-content"><span>${escHtml(signText)}</span><span style="padding-left:30px;">${escHtml(signText)}</span></div>`)
        .addClass('fx-marquee');
    }
  }, 160);
}

export function openCharTagsModal(charKey, opts = {}) {
  const p$ = getJQ();
  if (!p$ || !charKey || String(charKey).startsWith('group_')) return;

  const modalId = 'fx-char-tags-modal';
  p$('#' + modalId).remove();

  const displayName = getDisplayName(charKey);
  const avatar = fxResolveAvatar(charKey) || '';
  const flags = getContactFlags(charKey);
  const isCustom = flags.isCustom;

  let draftGender = resolveCharGender(charKey);
  let draftSig = fxResolveSignature(charKey) || '';
  let draftTags = getCharRegions(charKey);

  const heroSubHtml = isCustom
    ? ''
    : draftSig
      ? `<div class="fx-prof-sign">${escHtml(draftSig)}</div>`
      : '<div class="fx-prof-sign is-empty">暂无个性签名</div>';

  const customFieldsHtml = isCustom
    ? `<div class="fx-prof-edit-fields">
        <div class="fx-prof-field-row">
          <span class="fx-prof-label">性别</span>
          <div class="fx-prof-seg" id="fx-ctag-gender-seg">
            <button type="button" data-gender="女" class="${draftGender === '女' ? 'on' : ''}">女</button>
            <button type="button" data-gender="男" class="${draftGender === '男' ? 'on' : ''}">男</button>
            <button type="button" data-gender="未知" class="${draftGender === '未知' ? 'on' : ''}">未知</button>
          </div>
        </div>
        <div class="fx-prof-section">
          <span class="fx-prof-label">个性签名</span>
          <textarea id="fx-ctag-sig-input" class="fx-prof-sig-input" rows="2" maxlength="80" placeholder="输入一句话个性签名（可选）">${escHtml(draftSig)}</textarea>
        </div>
      </div>`
    : '';

  const regionSectionHtml = isCustom
    ? `<div class="fx-prof-section">
        <span class="fx-prof-label">归属地区（按顺序点选，排在前面的优先）</span>
        <div class="fx-ctag-pick-grid" id="fx-ctag-pick-grid"></div>
      </div>`
    : `<div class="fx-prof-section">
        <span class="fx-prof-label">归属地区</span>
        <div id="fx-ctag-preview"></div>
      </div>`;

  const saveBarHtml = isCustom
    ? '<div class="fx-prof-save-bar"><button type="button" class="fx-prof-save-btn fx-ctag-save">保存修改</button></div>'
    : '';

  p$('#fx-main-panel').append(`
    <div class="fx-modal" id="${modalId}" data-fx-dynamic="1">
      <div class="fx-modal-content fx-prof-card">
        <button type="button" class="fx-prof-close fx-ctag-close" data-close-fx-modal="1" title="关闭" aria-label="关闭">${CLOSE_X_SVG}</button>
        <div class="fx-prof-scroll">
          <div class="fx-prof-hero">
            ${avatar ? `<img class="fx-prof-avatar" src="${escHtml(avatar)}" alt="">` : `<div class="fx-prof-avatar fx-prof-avatar-fb">${escHtml(displayName.slice(0, 1))}</div>`}
            <div class="fx-prof-head-meta">
              <div class="fx-prof-name-row">
                <span class="fx-prof-name">${escHtml(displayName)}</span>
                <span id="fx-ctag-gender-badge">${buildGenderBadgeHtml(draftGender)}</span>
                ${isCustom ? '<span class="fx-prof-custom-tag">自定义</span>' : ''}
              </div>
              ${heroSubHtml}
            </div>
          </div>
          ${customFieldsHtml}
          <div class="fx-prof-divider"></div>
          ${regionSectionHtml}
          <div class="fx-prof-divider"></div>
          <div class="fx-prof-actions" id="fx-ctag-ops"></div>
        </div>
        ${saveBarHtml}
      </div>
    </div>
  `);

  const $m = p$('#' + modalId);

  const renderOps = () => {
    const cur = getContactFlags(charKey);
    const presentInMvu = isCharPresentInMvu(charKey);
    const unavail = getCharUnavailableRecord(charKey);
    const btns = [];
    const isInThisChat =
      uiState.activeRootTab === 'feixun' &&
      uiState.activeSubView === 'chat' &&
      uiState.currentChatChar === charKey;
    if (!isInThisChat) {
      btns.push('<button type="button" class="fx-prof-act-btn is-full is-active" data-op="private-chat"><i class="fa-solid fa-comment-dots"></i><span>发消息</span></button>');
    }
    btns.push(
      `<button type="button" class="fx-prof-act-btn${cur.isPinned ? ' is-active' : ''}" data-op="pin"><i class="fa-solid fa-thumbtack"></i><span>${cur.isPinned ? '取消置顶' : '置顶聊天'}</span></button>`,
      `<button type="button" class="fx-prof-act-btn${cur.isBottom ? ' is-active' : ''}" data-op="bottom"><i class="fa-solid fa-arrow-down"></i><span>${cur.isBottom ? '取消沉底' : '沉底收纳'}</span></button>`
    );
    if (presentInMvu) {
      btns.push('<button type="button" class="fx-prof-act-btn is-full" disabled style="opacity:0.55;cursor:not-allowed;" title="该角色当前位于主线在场名单中，可正常通讯"><i class="fa-solid fa-signal"></i><span>当前在场 · 可正常通讯</span></button>');
    } else if (unavail) {
      const tip = unavail.reason ? `${unavail.reason}（${unavail.dateKey || '当日'}）` : '当日无法发送飞讯';
      btns.push(`<button type="button" class="fx-prof-act-btn is-full is-active" data-op="clear-unavail" title="${escHtml(tip)}"><i class="fa-solid fa-signal"></i><span>当前无法发送飞讯 · 点击恢复</span></button>`);
    } else {
      btns.push('<button type="button" class="fx-prof-act-btn is-full" data-op="mark-unavail"><i class="fa-solid fa-ban"></i><span>标记为当日无法发送飞讯</span></button>');
    }
    if (cur.isForced) {
      btns.push('<button type="button" class="fx-prof-act-btn is-full" data-op="relock"><i class="fa-solid fa-lock"></i><span>重新锁定角色</span></button>');
    }
    if (cur.isCustom) {
      btns.push('<button type="button" class="fx-prof-act-btn is-full is-danger" data-op="delete-char"><i class="fa-solid fa-trash-can"></i><span>删除自定义角色</span></button>');
    }
    $m.find('#fx-ctag-ops').html(btns.join(''));
  };

  const renderRegions = () => {
    if (!isCustom) {
      $m.find('#fx-ctag-preview').html(buildTagsReadonlyHtml(draftTags));
      return;
    }
    const gridHtml = CUSTOM_CHAR_REGION_OPTIONS.map((tag) => {
      const idx = draftTags.indexOf(tag);
      const cls = idx === 0 ? 'is-primary' : idx > 0 ? 'is-picked' : '';
      const badge = idx >= 0 ? String(idx + 1) : '';
      return `<button type="button" class="fx-ctag-opt ${cls}" data-tag="${escHtml(tag)}">${badge ? `<span class="fx-ctag-opt-idx">${badge}</span>` : ''}${escHtml(tag)}</button>`;
    }).join('');
    $m.find('#fx-ctag-pick-grid').html(gridHtml);
  };

  renderRegions();
  renderOps();
  openFxModal($m);

  $m.on('click', '#fx-ctag-ops [data-op]', async function () {
    const op = p$(this).attr('data-op');
    if (op === 'private-chat') {
      closeFxModal($m, { remove: true });
      if (typeof opts?.onBeforeChat === 'function') opts.onBeforeChat();
      await uiHooks.openTerminalToChat(charKey, opts?.chatOpts || {});
      return;
    }
    if (op === 'pin') {
      await togglePinContact(charKey);
      renderOps();
      uiHooks.buildContactList();
    } else if (op === 'bottom') {
      await toggleBottomContact(charKey);
      renderOps();
      uiHooks.buildContactList();
    } else if (op === 'clear-unavail') {
      await clearCharUnavailable(charKey);
      renderOps();
      notify('success', '已恢复可发送飞讯');
    } else if (op === 'mark-unavail') {
      await markCharUnavailableToday(charKey, {
        reason: '手动设为无法发送飞讯',
        source: 'manual',
        forceManual: true,
      });
      renderOps();
      notify('info', '已标记为当日无法发送飞讯');
    } else if (op === 'relock') {
      const ok = await relockForcedContact(charKey);
      if (ok) {
        closeFxModal($m, { remove: true });
        if (uiState.currentChatChar === charKey) {
          uiState.currentChatChar = null;
          uiHooks.renderContactList();
        } else {
          uiHooks.buildContactList();
        }
      }
    } else if (op === 'delete-char') {
      const ok = await deleteCustomContact(charKey);
      if (ok) {
        closeFxModal($m, { remove: true });
        if (uiState.currentChatChar === charKey) {
          uiState.currentChatChar = null;
          uiHooks.renderContactList();
        } else {
          uiHooks.buildContactList();
        }
      }
    }
  });

  if (isCustom) {
    $m.on('click', '#fx-ctag-gender-seg button', function () {
      const g = p$(this).attr('data-gender') || '未知';
      draftGender = ['女', '男', '未知'].includes(g) ? g : '未知';
      $m.find('#fx-ctag-gender-seg button').removeClass('on');
      p$(this).addClass('on');
      $m.find('#fx-ctag-gender-badge').html(buildGenderBadgeHtml(draftGender));
    });
    $m.on('click', '.fx-ctag-opt', function () {
      const tag = p$(this).attr('data-tag');
      if (!tag) return;
      const idx = draftTags.indexOf(tag);
      if (idx >= 0) draftTags = draftTags.filter((x) => x !== tag);
      else draftTags = [...draftTags, tag];
      renderRegions();
    });
    $m.find('.fx-ctag-save').on('click', async () => {
      draftSig = String($m.find('#fx-ctag-sig-input').val() || '').trim();
      await saveCustomCharProfile(charKey, {
        gender: draftGender,
        signature: draftSig,
        regions: draftTags,
      });
      syncActiveChatHeaderSign(p$, charKey, draftSig);
      uiHooks.buildContactList();
      closeFxModal($m, { remove: true });
      notify('success', '角色资料已更新');
    });
  }
}
