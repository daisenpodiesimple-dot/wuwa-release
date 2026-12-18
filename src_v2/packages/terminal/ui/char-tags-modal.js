/**
 * @file char-tags-modal.js
 * @description 飞讯统一「角色资料」极简社交名片卡（列表 ··· 与单聊右上角共用）：一体化名片头、完整签名、性别、归属地区与会话操作
 */

import { DisposableStore, asElement, escHtml } from '../../../shared/utils/dom.js';
import { FEIXUN_DB } from '../data/feixun-db.js';
import { ALL_REGIONS_TAG, CUSTOM_CHAR_REGION_OPTIONS, getCharRegions, getRegionParent } from '../data/char-regions.js';
import { getJQ, apiGetVariables, apiInsertOrAssignVariables } from '../core/host-env.js';
import { uiState, uiHooks } from '../core/state.js';
import { registerRuntimeResettable } from '../core/services/store-kit.js';
import { getFeixunLogs } from '../core/storage-config.js';
import { getCurrentPlotWeight, getDisplayName, fxResolveAvatar, fxResolveSignature } from '../core/time-quote.js';
import { isCharContactUnlocked } from '../core/contact-unlock.js';
import { normalizeCustomUnlockMode } from '../core/mvu-role-resolver.js';
import {
  getContactFlags, togglePinContact, toggleBottomContact,
  forceUnlockContact, relockForcedContact, deleteCustomContact, saveCustomCharProfile,
} from '../core/contact-ops.js';
import { openModal, closeModal } from './kit/dialog.js';
import { showToast } from './kit/toast.js';
import { cropSquareImageDataUrl } from './kit/media.js';
import { renderAvatarHtml, bindAvatarFallback } from './kit/avatar-media.js';
import { setHeaderTitle, setHeaderSubtitle } from './shell/shell-header.js';
import { isCharPresentInMvu, getCharUnavailableRecord, markCharUnavailableToday, clearCharUnavailable } from '../core/availability-store.js';

let activeModalStore = null;

function resolveCharGender(charKey) {
  const g = FEIXUN_DB.characters[charKey]?.gender;
  return ['女', '男', '未知'].includes(g) ? g : '未知';
}

function checkContactUnlockedNow(charKey, unlockModeOverride = null) {
  const statData = apiGetVariables({ type: 'message', message_id: -1 })?.stat_data || {};
  const chatVars = apiGetVariables({ type: 'chat' }) || {};
  const gCustom = apiGetVariables({ type: 'global' })?.fx_custom_chars || {};
  const cCustom = chatVars.fx_custom_chars || {};
  const baseData = FEIXUN_DB.characters[charKey] || cCustom[charKey] || gCustom[charKey] || {};
  return isCharContactUnlocked(charKey, {
    data: unlockModeOverride ? { ...baseData, unlockMode: unlockModeOverride } : baseData,
    mvuRoles: statData['角色'] || {}, isRoverPlayer: statData['玩家']?.['是否是漂泊者'] !== false,
    plotWeight: getCurrentPlotWeight(),
    forcedUnlocks: Array.isArray(chatVars.fx_forced_unlocks) ? chatVars.fx_forced_unlocks : [],
    customKeys: Object.keys({ ...gCustom, ...cCustom }), allLogs: getFeixunLogs() || {}, statData,
  });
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

function buildOpsHtml(charKey, unlockModeOverride = null) {
  const cur = getContactFlags(charKey);
  const unlockedNow = checkContactUnlockedNow(charKey, unlockModeOverride);
  const btns = [];
  if (!unlockedNow) {
    btns.push('<button type="button" class="fx-prof-act-btn is-full is-active" data-op="force-unlock"><i class="fa-solid fa-unlock-keyhole"></i><span>强制提前解锁</span></button>');
    if (cur.isCustom) {
      btns.push('<button type="button" class="fx-prof-act-btn is-full is-danger" data-op="delete-char"><i class="fa-solid fa-trash-can"></i><span>删除自定义角色</span></button>');
    }
    return btns.join('');
  }
  const presentInMvu = isCharPresentInMvu(charKey);
  const unavail = getCharUnavailableRecord(charKey);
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
    btns.push('<button type="button" class="fx-prof-act-btn is-full" disabled title="该角色当前位于主线在场名单中，可正常通讯"><i class="fa-solid fa-signal"></i><span>当前在场 · 可正常通讯</span></button>');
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
  return btns.join('');
}

export function openCharTagsModal(charKey, opts = {}) {
  const p$ = getJQ();
  if (!p$ || !charKey || String(charKey).startsWith('group_')) return;

  const modalId = 'fx-char-tags-modal';
  activeModalStore?.dispose();
  const store = new DisposableStore();
  activeModalStore = store;
  registerRuntimeResettable('terminal:char-tags-modal', () => {
    activeModalStore?.dispose();
    activeModalStore = null;
  });

  const displayName = getDisplayName(charKey);
  const flags = getContactFlags(charKey);
  const isCustom = flags.isCustom;

  let draftNick = displayName;
  let draftAvatar = fxResolveAvatar(charKey) || '';
  let draftGender = resolveCharGender(charKey);
  let draftSig = fxResolveSignature(charKey) || '';
  let draftTags = getCharRegions(charKey);
  let draftUnlockMode = flags.unlockMode;

  const buildAvatarSlotHtml = (src, name) => renderAvatarHtml({
    src, name, fallbackChar: (name || charKey).slice(0, 1),
    imgClass: 'fx-prof-avatar', fallbackClass: 'fx-prof-avatar fx-prof-avatar-fb',
  });

  const heroAvatarHtml = isCustom
    ? `<div class="fx-prof-avatar-edit" id="fx-ctag-avatar-trigger" title="点击更换头像"><div id="fx-ctag-avatar-slot">${buildAvatarSlotHtml(draftAvatar, draftNick)}</div><span class="fx-prof-avatar-cam"><i class="fa-solid fa-camera"></i></span><input type="file" id="fx-ctag-avatar-input" accept="image/*" hidden></div>`
    : buildAvatarSlotHtml(draftAvatar, displayName);
  const heroSubHtml = isCustom
    ? `<div class="fx-prof-note" id="fx-ctag-orig-key">${draftNick !== charKey ? `触发原名：${escHtml(charKey)}` : '点击左侧头像可更换图片'}</div>`
    : draftSig
      ? `<div class="fx-prof-sign">${escHtml(draftSig)}</div>`
      : '<div class="fx-prof-sign is-empty">暂无个性签名</div>';

  const customFieldsHtml = isCustom
    ? `<div class="fx-prof-edit-fields">
        <div class="fx-prof-field-row">
          <span class="fx-prof-label">昵称</span>
          <input type="text" id="fx-ctag-nick-input" class="fx-prof-nick-input" maxlength="24" placeholder="输入显示昵称" value="${escHtml(draftNick)}">
        </div>
        <div class="fx-prof-field-row">
          <span class="fx-prof-label">性别</span>
          <div class="fx-prof-seg" id="fx-ctag-gender-seg">
            <button type="button" data-gender="女" class="${draftGender === '女' ? 'on' : ''}">女</button>
            <button type="button" data-gender="男" class="${draftGender === '男' ? 'on' : ''}">男</button>
            <button type="button" data-gender="未知" class="${draftGender === '未知' ? 'on' : ''}">未知</button>
          </div>
        </div>
        <div class="fx-prof-field-row">
          <span class="fx-prof-label">解锁方式</span>
          <div class="fx-prof-seg is-fill" id="fx-ctag-unlock-seg">
            <button type="button" data-unlock-mode="always" class="${draftUnlockMode === 'always' ? 'on' : ''}">开局直接解锁</button>
            <button type="button" data-unlock-mode="story" class="${draftUnlockMode === 'story' ? 'on' : ''}">正文交换后解锁</button>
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

  const bodyHtml = `
    <div class="fx-prof-scroll">
      <div class="fx-prof-hero">
        ${heroAvatarHtml}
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
    </div>`;

  const footerHtml = isCustom
    ? '<button type="button" class="fx-prof-save-btn fx-ctag-save">保存修改</button>'
    : '';

  const modal = openModal({
    id: modalId,
    title: '',
    extraClass: isCustom ? 'fx-prof-modal is-custom-char' : 'fx-prof-modal',
    bodyHtml,
    footerHtml,
    disposables: store,
    onClose: () => {
      if (activeModalStore === store) activeModalStore = null;
      store.dispose();
      try { opts?.onClose?.(); } catch { /* ignore */ }
    },
  });
  if (!modal?.el) return;

  const modalEl = modal.el;
  const $m = p$(modalEl);
  bindAvatarFallback(modalEl, { disposables: store });

  const renderOps = () => $m.find('#fx-ctag-ops').html(buildOpsHtml(charKey, isCustom ? draftUnlockMode : null));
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

  if (isCustom) {
    const fileInp = $m.find('#fx-ctag-avatar-input')[0];
    if (fileInp) {
      store.listen(fileInp, 'change', async (ev) => {
        const file = ev.currentTarget?.files?.[0];
        if (ev.currentTarget) ev.currentTarget.value = '';
        if (!file) return;
        try {
          draftAvatar = await cropSquareImageDataUrl(file, 152);
          $m.find('#fx-ctag-avatar-slot').html(buildAvatarSlotHtml(draftAvatar, draftNick));
        } catch { /* ignore */ }
      });
    }
    const nickInp = $m.find('#fx-ctag-nick-input')[0];
    if (nickInp) {
      store.listen(nickInp, 'input', () => {
        draftNick = String(nickInp.value || '').trim() || charKey;
        $m.find('.fx-prof-name').text(draftNick);
        $m.find('#fx-ctag-orig-key').text(draftNick !== charKey ? `触发原名：${charKey}` : '点击左侧头像可更换图片');
      });
    }
  }

  const exitToContactsIfCurrent = () => {
    closeModal(modalId);
    if (uiState.currentChatChar === charKey) {
      uiState.currentChatChar = null;
      uiHooks.renderContactList();
    } else {
      uiHooks.buildContactList();
    }
  };

  store.listen(modalEl, 'click', async (e) => {
    const target = asElement(e.target);
    if (!target) return;

    const opBtn = target.closest('#fx-ctag-ops [data-op]');
    if (opBtn) {
      const op = opBtn.getAttribute('data-op');
      if (op === 'private-chat') {
        closeModal(modalId);
        if (typeof opts?.onBeforeChat === 'function') opts.onBeforeChat();
        await uiHooks.openTerminalToChat(charKey, opts?.chatOpts || {});
        return;
      }
      if (op === 'force-unlock') {
        await forceUnlockContact(charKey);
        renderOps();
        uiHooks.buildContactList();
      } else if (op === 'pin') {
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
        showToast('已恢复可发送飞讯', { type: 'success' });
      } else if (op === 'mark-unavail') {
        await markCharUnavailableToday(charKey, { reason: '手动设为无法发送飞讯', source: 'manual', forceManual: true });
        renderOps();
        showToast('已标记为当日无法发送飞讯');
      } else if (op === 'relock') {
        if (await relockForcedContact(charKey)) exitToContactsIfCurrent();
      } else if (op === 'delete-char') {
        if (await deleteCustomContact(charKey)) exitToContactsIfCurrent();
      }
      return;
    }

    if (!isCustom) return;

    if (target.closest('#fx-ctag-avatar-trigger') && target.id !== 'fx-ctag-avatar-input') {
      $m.find('#fx-ctag-avatar-input')[0]?.click();
      return;
    }

    const segBtn = target.closest('#fx-ctag-gender-seg button');
    if (segBtn) {
      const g = segBtn.getAttribute('data-gender') || '未知';
      draftGender = ['女', '男', '未知'].includes(g) ? g : '未知';
      $m.find('#fx-ctag-gender-seg button').removeClass('on');
      p$(segBtn).addClass('on');
      $m.find('#fx-ctag-gender-badge').html(buildGenderBadgeHtml(draftGender));
      return;
    }

    const unlockBtn = target.closest('#fx-ctag-unlock-seg button');
    if (unlockBtn) {
      draftUnlockMode = normalizeCustomUnlockMode(unlockBtn.getAttribute('data-unlock-mode'));
      $m.find('#fx-ctag-unlock-seg button').removeClass('on');
      p$(unlockBtn).addClass('on');
      renderOps();
      return;
    }

    const tagBtn = target.closest('.fx-ctag-opt');
    if (tagBtn) {
      const tag = tagBtn.getAttribute('data-tag');
      if (!tag) return;
      draftTags = draftTags.includes(tag) ? draftTags.filter((x) => x !== tag) : [...draftTags, tag];
      renderRegions();
      return;
    }

    if (target.closest('.fx-ctag-save')) {
      const rawNick = String($m.find('#fx-ctag-nick-input').val() || '').trim();
      const finalNick = rawNick || charKey;
      if (finalNick !== charKey && (FEIXUN_DB.characters[finalNick] || finalNick === '漂泊者')) {
        showToast('该昵称与已有角色重名：' + finalNick, { type: 'warning' });
        return;
      }
      draftSig = String($m.find('#fx-ctag-sig-input').val() || '').trim();
      await saveCustomCharProfile(charKey, {
        nickname: finalNick,
        avatar: draftAvatar,
        gender: draftGender,
        signature: draftSig,
        regions: draftTags,
        unlockMode: draftUnlockMode,
      });
      if (draftUnlockMode === 'always' && getContactFlags(charKey).isForced) {
        const forced = (apiGetVariables({ type: 'chat' })?.fx_forced_unlocks || []).filter((k) => k !== charKey);
        await apiInsertOrAssignVariables({ fx_forced_unlocks: forced }, { type: 'chat' });
      }
      if (!checkContactUnlockedNow(charKey, draftUnlockMode) && uiState.currentChatChar === charKey) {
        exitToContactsIfCurrent();
        showToast('角色资料已更新并设为待正文解锁', { type: 'success' });
        return;
      }
      if (uiState.currentChatChar === charKey) {
        setHeaderTitle(getDisplayName(charKey));
        setHeaderSubtitle(draftSig);
        uiHooks.renderChatMessages?.(charKey, false, 1, false);
      }
      uiHooks.buildContactList();
      closeModal(modalId);
      showToast('角色资料已更新', { type: 'success' });
    }
  });
}
