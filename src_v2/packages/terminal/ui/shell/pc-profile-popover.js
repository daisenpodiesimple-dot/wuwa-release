/**
 * @file ui/shell/pc-profile-popover.js
 * @description PC 顶栏左上角头像资料卡浮层（NTQQ 304px 风格，不劫持主窗口，支持实时 MVU 同步）
 */

import { asElement, escHtml } from '../../../../shared/utils/dom.js';
import { CHAT_PROTAGONIST_PROFILE_KEY } from '../../../../shared/contracts/mvu-keys.js';
import { formatShellCredits } from '../../../../shared/contracts/economy-constants.js';
import { apiGetVariables, getHostDoc, getHostWin, getPlayerName } from '../../core/host-env.js';
import { uiHooks } from '../../core/state.js';
import { getFxUserProfile } from '../../core/storage-config.js';
import { fxResolveEmojiRenderSrc } from '../../core/emoji-loader.js';
import { readMvuSnapshot } from '../../core/services/mvu-bridge.js';
import { getPlayerBalance } from '../../core/economy-wallet.js';
import { getCurrentWorldPlace } from '../../core/time-quote.js';
import { closeAllHdrPopovers } from '../kit/overlay.js';
import { openModal } from '../kit/dialog.js';

const EDIT_SVG = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z"/></svg>';
const CHEVRON_SVG = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';
const safeRead = (fn, fb) => { try { return fn(); } catch { return fb; } };
const syncPopoverPanelFlag = (panel) => panel?.classList?.toggle?.(
  'fx-has-popover-open',
  Boolean(panel.querySelector?.('.fx-hdr-popover.is-open, #fx-pc-profile-popover.is-open'))
);

function buildProfileCardData(panel) {
  const fxProf = safeRead(getFxUserProfile, null) || {};
  const snap = safeRead(() => readMvuSnapshot()?.statData, null) || {};
  const [player, world] = [snap.玩家 || {}, snap.世界 || {}];
  const chatProf = safeRead(() => apiGetVariables({ type: 'chat' })?.[CHAT_PROTAGONIST_PROFILE_KEY], null) || {};
  const baseInfo = chatProf.基础信息 || {};
  const rawName = String(safeRead(getPlayerName, '') || baseInfo.姓名 || '').trim();
  const name = !rawName || rawName === '{{user}}' ? '漂泊者' : rawName;
  const rawAv = fxProf.avatar || panel?.querySelector?.('#fx-me-avatar-img')?.getAttribute?.('src') || '';
  const gender = String(player.性别 || baseInfo.性别 || '').trim();
  return {
    name,
    avatar: rawAv && /^https?:/i.test(rawAv) ? fxResolveEmojiRenderSrc(rawAv) : rawAv,
    genderMark: gender === '女' ? '♀' : gender === '男' ? '♂' : '',
    mode: String(chatProf.模式 || (player.是否是漂泊者 === false ? '原创角色' : '原著漂泊者')).trim(),
    bodyState: String(player.身体状态 || '').trim(),
    balance: safeRead(getPlayerBalance, 0),
    sig: String(fxProf.signature || '').trim(),
    place: String(world.所在地点 || safeRead(getCurrentWorldPlace, '') || '').trim(),
    faction: String(player.势力归属 || baseInfo.势力归属 || '').trim(),
    identity: String(player.身份与额外设定 || baseInfo.身份 || '').trim(),
  };
}

function buildPopoverHtml(d) {
  const avInner = d.avatar
    ? `<img src="${escHtml(d.avatar)}" alt="${escHtml(d.name)}" decoding="async">`
    : `<span class="fx-ppop-av-fb">${escHtml(d.name.slice(0, 1) || '漂')}</span>`;
  const badgeText = [d.genderMark, d.mode].filter(Boolean).join(' · ');
  const sub = d.bodyState && d.bodyState !== '未知' ? `<div class="fx-ppop-sub">${escHtml(d.bodyState)}</div>` : '';
  const rows = [
    `<button type="button" class="fx-ppop-row-btn" data-ppop-act="sig" title="修改个性签名"><span class="fx-ppop-k">签名</span><span class="fx-ppop-v${d.sig ? '' : ' is-muted'}">${escHtml(d.sig || '未设置个性签名')}</span><span class="fx-ppop-ico">${EDIT_SVG}</span></button>`,
    d.place ? `<div class="fx-ppop-row"><span class="fx-ppop-k">所在地</span><span class="fx-ppop-v">${escHtml(d.place)}</span></div>` : '',
    d.faction ? `<div class="fx-ppop-row"><span class="fx-ppop-k">势力</span><span class="fx-ppop-v">${escHtml(d.faction)}</span></div>` : '',
    d.identity ? `<div class="fx-ppop-row"><span class="fx-ppop-k">身份</span><span class="fx-ppop-v is-clamp">${escHtml(d.identity)}</span></div>` : '',
    `<button type="button" class="fx-ppop-row-btn" data-ppop-act="moments"><span class="fx-ppop-k">动态</span><span class="fx-ppop-v">查看好友动态</span><span class="fx-ppop-ico">${CHEVRON_SVG}</span></button>`,
  ].filter(Boolean).join('');
  return (
    `<div class="fx-ppop-hero"><button type="button" class="fx-ppop-av-btn" data-ppop-act="edit-profile" title="编辑个人资料">${avInner}</button>` +
    `<div class="fx-ppop-id"><div class="fx-ppop-name-row"><span class="fx-ppop-name">${escHtml(d.name)}</span>${badgeText ? `<span class="fx-ppop-badge">${escHtml(badgeText)}</span>` : ''}</div>${sub}` +
    `<button type="button" class="fx-ppop-credit-pill" data-ppop-act="wallet" title="打开贝币钱包"><span class="fx-ppop-dot"></span><span>${escHtml(formatShellCredits(d.balance))} 贝币</span></button></div></div>` +
    `<div class="fx-ppop-sep"></div><div class="fx-ppop-list">${rows}</div><div class="fx-ppop-sep"></div>` +
    `<div class="fx-ppop-actions"><button type="button" class="fx-ppop-act-btn is-primary" data-ppop-act="edit-profile">编辑资料</button></div>`
  );
}

function alignPopoverAnchor(panel, pop) {
  const profBtn = panel?.querySelector?.('#fx-pc-win-profile');
  if (profBtn?.getBoundingClientRect && panel?.getBoundingClientRect) {
    const [pr, mr] = [profBtn.getBoundingClientRect(), panel.getBoundingClientRect()];
    if (mr.width > 0) {
      const left = Math.max(8, Math.min(Math.round(pr.left - mr.left), Math.max(8, Math.round(mr.width - 314))));
      pop.style?.setProperty?.('--fx-prof-pop-left', `${left}px`);
      return;
    }
  }
  pop.style?.setProperty?.('--fx-prof-pop-left', panel?.classList?.contains?.('fx-pc-classic') ? '70px' : '10px');
}

/** 动态挂载 #fx-pc-profile-popover 到 #fx-main-panel（零 panel.html 膨胀） */
export function ensurePcProfilePopoverMounted(panel = getHostDoc()?.getElementById?.('fx-main-panel')) {
  if (!panel) return null;
  let pop = panel.querySelector?.('#fx-pc-profile-popover');
  if (pop) return pop;
  const doc = panel.ownerDocument || getHostDoc();
  if (!doc?.createElement) return null;
  pop = doc.createElement('div');
  pop.id = 'fx-pc-profile-popover';
  pop.className = 'fx-pc-profile-popover';
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', '个人资料卡');
  panel.appendChild?.(pop);
  return pop;
}

export function isPcProfilePopoverOpen(panel = getHostDoc()?.getElementById?.('fx-main-panel')) {
  return Boolean(panel?.querySelector?.('#fx-pc-profile-popover')?.classList?.contains?.('is-open'));
}

/** 刷新头像资料卡内容（若 force=false 则仅在展开态刷新） */
export function refreshPcProfilePopover(panel = getHostDoc()?.getElementById?.('fx-main-panel'), force = false) {
  const pop = panel?.querySelector?.('#fx-pc-profile-popover');
  if (!pop || (!force && !pop.classList?.contains?.('is-open'))) return false;
  pop.innerHTML = buildPopoverHtml(buildProfileCardData(panel));
  alignPopoverAnchor(panel, pop);
  return true;
}

/** 关闭 PC 顶栏头像资料卡 */
export function closePcProfilePopover(panel = getHostDoc()?.getElementById?.('fx-main-panel'), immediate = false) {
  if (!panel) return false;
  panel.querySelector?.('#fx-pc-win-profile')?.setAttribute?.('aria-expanded', 'false');
  const pop = panel.querySelector?.('#fx-pc-profile-popover');
  if (!pop) return false;
  const wasOpen = Boolean(pop.classList?.contains?.('is-open'));
  if (!immediate && !wasOpen) return false;
  if (pop._fxProfCloseTimer) { clearTimeout(pop._fxProfCloseTimer); pop._fxProfCloseTimer = null; }
  if (immediate) { pop.classList?.remove?.('is-open', 'is-closing'); syncPopoverPanelFlag(panel); return wasOpen; }
  pop.classList.remove('is-open');
  pop.classList.add('is-closing');
  syncPopoverPanelFlag(panel);
  pop._fxProfCloseTimer = setTimeout(() => { pop._fxProfCloseTimer = null; pop.classList?.remove?.('is-closing'); }, 200);
  return true;
}

/** 展开或切换 PC 顶栏头像资料卡 */
export function togglePcProfilePopover(panel = getHostDoc()?.getElementById?.('fx-main-panel')) {
  const pop = ensurePcProfilePopoverMounted(panel);
  if (!pop) return false;
  if (pop.classList?.contains?.('is-open')) { closePcProfilePopover(panel, false); return false; }
  uiHooks.closeControlCenter?.(false);
  safeRead(() => closeAllHdrPopovers(false), null);
  if (pop._fxProfCloseTimer) { clearTimeout(pop._fxProfCloseTimer); pop._fxProfCloseTimer = null; }
  refreshPcProfilePopover(panel, true);
  pop.classList.remove('is-closing');
  pop.classList.add('is-open');
  panel.querySelector?.('#fx-pc-win-profile')?.setAttribute?.('aria-expanded', 'true');
  syncPopoverPanelFlag(panel);
  return true;
}

/** 绑定头像资料卡内部按钮、外部点击关闭（capture 防双关）、Esc 关闭与 MVU 实时刷新 */
export function bindPcProfilePopover(disposables, panel, callbacks = {}) {
  if (!disposables || !panel) return;
  const pop = ensurePcProfilePopoverMounted(panel);
  const doc = panel.ownerDocument || getHostDoc();
  const profBtn = panel.querySelector?.('#fx-pc-win-profile');
  if (profBtn) { profBtn.setAttribute?.('aria-haspopup', 'dialog'); profBtn.setAttribute?.('aria-expanded', 'false'); }
  if (pop) {
    disposables.listen(pop, 'click', (ev) => {
      const hit = asElement(ev.target)?.closest?.('[data-ppop-act]');
      if (!hit || !pop.contains(hit)) return;
      ev.stopPropagation();
      const act = hit.getAttribute('data-ppop-act');
      closePcProfilePopover(panel, false);
      if (act === 'edit-profile') callbacks.onEditProfile?.();
      else if (act === 'wallet') callbacks.onOpenWallet?.();
      else if (act === 'moments') callbacks.onOpenMoments?.();
      else if (act === 'sig') typeof callbacks.onOpenSig === 'function' ? callbacks.onOpenSig() : openModal('#fx-sig-modal', { size: 'sm' });
    });
  }
  if (doc) {
    disposables.listen(doc, 'click', (ev) => {
      if (!isPcProfilePopoverOpen(panel)) return;
      const targetEl = asElement(ev.target);
      if (!targetEl?.closest?.('#fx-pc-profile-popover, #fx-pc-win-profile')) {
        closePcProfilePopover(panel, false);
        if (targetEl?.closest?.('#fx-main-panel, #fx-backdrop') && !targetEl?.closest?.('#fx-pc-cc-btn, #fx-pc-companion-btn, [data-action="pc-companion-toggle"], #fx-rail-menu-btn, [data-popover-target]')) { ev.preventDefault?.(); ev.stopPropagation?.(); ev.stopImmediatePropagation?.(); }
      }
    }, true);
    disposables.listen(doc, 'keydown', (ev) => {
      if (ev.key !== 'Escape' || !isPcProfilePopoverOpen(panel)) return;
      ev.preventDefault?.(); ev.stopPropagation?.(); ev.stopImmediatePropagation?.();
      closePcProfilePopover(panel, false);
    });
  }
  const hw = getHostWin();
  if (hw?.addEventListener) disposables.listen(hw, 'wuwa:mvu-updated', () => refreshPcProfilePopover(panel, false));
  disposables.add(() => closePcProfilePopover(panel, true));
}
