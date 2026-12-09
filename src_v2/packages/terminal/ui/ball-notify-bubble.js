/**
 * @file ball-notify-bubble.js
 * @description 终端悬浮球侧边气泡通知（默认出左、左空间不足出右，适配昼夜模式，统一承载消息/联系人/动态/委托/论坛/红包提醒）
 */

import { DisposableStore, escHtml } from '../../../shared/utils/dom.js';
import { getHostWin, getJQ } from '../core/host-env.js';
import { uiState, uiHooks } from '../core/state.js';
import { registerRuntimeResettable } from '../core/services/store-kit.js';

const BUBBLE_ID = 'fx-ball-notify';
const MOVE_THRESHOLD_PX = 4;
let activeState = null;
let autoHideTimer = null;
let bubbleStore = null;
let cachedBubEl = null;
let cachedBubW = 0;
let lastPlaced = null;

function clearAutoTimer() {
  if (autoHideTimer) {
    clearTimeout(autoHideTimer);
    autoHideTimer = null;
  }
}

function getViewportSize() {
  const hw = getHostWin();
  try {
    const vv = hw.visualViewport;
    if (vv && vv.width) return { w: Math.round(vv.width), h: Math.round(vv.height) };
  } catch { /* ignore */ }
  return { w: hw.innerWidth || 800, h: hw.innerHeight || 600 };
}

export function placeBallNotifyBubble(opts = null) {
  const $ball = uiState.floatingBall;
  const ballEl = $ball?.[0];
  if (!ballEl) return;
  const bubEl = cachedBubEl?.isConnected ? cachedBubEl : $ball.find(`#${BUBBLE_ID}`)[0];
  if (!bubEl) return;
  cachedBubEl = bubEl;
  if (!bubEl.classList.contains('is-show')) return;

  let ballLeft;
  let ballTop;
  let ballBottom;
  let vpW;
  let vpH;
  if (opts && Number.isFinite(opts.left) && Number.isFinite(opts.top)) {
    const sz = Number(opts.size) || 52;
    const vp = opts.vp || getViewportSize();
    ballLeft = opts.left;
    ballTop = opts.top;
    ballBottom = ballTop + sz;
    vpW = vp.w;
    vpH = vp.h;
  } else {
    const rect = ballEl.getBoundingClientRect();
    const vp = getViewportSize();
    ballLeft = rect.left;
    ballTop = rect.top;
    ballBottom = rect.bottom;
    vpW = vp.w;
    vpH = vp.h;
  }

  if (
    !opts?.force &&
    lastPlaced &&
    Math.abs(ballLeft - lastPlaced.left) < MOVE_THRESHOLD_PX &&
    Math.abs(ballTop - lastPlaced.top) < MOVE_THRESHOLD_PX &&
    vpW === lastPlaced.vpW &&
    vpH === lastPlaced.vpH
  ) {
    return;
  }

  if (!cachedBubW || opts?.force) {
    cachedBubW = Math.max(196, Math.min(248, bubEl.offsetWidth || 224));
  }
  const fitsLeft = ballLeft >= cachedBubW + 14;
  const edgeT = ballTop < 46;
  const edgeB = ballTop >= 46 && vpH - ballBottom < 46;

  if (
    !lastPlaced ||
    opts?.force ||
    fitsLeft !== lastPlaced.fitsLeft ||
    edgeT !== lastPlaced.edgeT ||
    edgeB !== lastPlaced.edgeB
  ) {
    bubEl.classList.toggle('side-l', fitsLeft);
    bubEl.classList.toggle('side-r', !fitsLeft);
    bubEl.classList.toggle('edge-t', edgeT);
    bubEl.classList.toggle('edge-b', edgeB);
  }
  lastPlaced = { left: ballLeft, top: ballTop, vpW, vpH, fitsLeft, edgeT, edgeB };
}

export function dismissBallNotify(rpId = null) {
  if (rpId && activeState?.rpId && activeState.rpId !== rpId) return;
  clearAutoTimer();
  activeState = null;
  lastPlaced = null;
  cachedBubW = 0;
  const $ball = uiState.floatingBall;
  if ($ball && $ball.length) {
    $ball.find(`#${BUBBLE_ID}`).removeClass('is-show');
  }
}

export function disposeBallNotify() {
  clearAutoTimer();
  activeState = null;
  lastPlaced = null;
  cachedBubW = 0;
  cachedBubEl = null;
  if (bubbleStore) {
    bubbleStore.dispose();
    bubbleStore = null;
  }
  const $ball = uiState.floatingBall;
  if ($ball && $ball.length) {
    $ball.find(`#${BUBBLE_ID}`).remove();
  }
}

function scheduleAutoDismiss(ms) {
  clearAutoTimer();
  const wait = Math.max(2500, Number(ms) || 8500);
  autoHideTimer = setTimeout(() => {
    autoHideTimer = null;
    dismissBallNotify();
  }, wait);
}

function getKindIconHtml(kind) {
  if (kind === 'redpacket') return '<i class="fa-solid fa-envelope-open-text"></i>';
  if (kind === 'contact') return '<i class="fa-solid fa-user-plus"></i>';
  if (kind === 'moments') return '<i class="fa-solid fa-camera-retro"></i>';
  if (kind === 'forum') return '<i class="fa-solid fa-comments"></i>';
  if (kind === 'bounty') return '<i class="fa-solid fa-scroll"></i>';
  if (kind === 'radio') return '<i class="fa-solid fa-music"></i>';
  return '<i class="fa-solid fa-comment-dots"></i>';
}

function ensureBubbleEl($ball) {
  const p$ = getJQ();
  if (!p$ || !$ball || !$ball.length) return null;
  registerRuntimeResettable('terminal:ball-notify', disposeBallNotify);
  let $bub = $ball.find(`#${BUBBLE_ID}`);
  if ($bub.length) return $bub;

  bubbleStore?.dispose();
  bubbleStore = new DisposableStore();

  $bub = p$(
    `<div id="${BUBBLE_ID}" class="fx-ball-notify side-l" role="button" tabindex="0">` +
      '<span class="fx-bn-ico" aria-hidden="true"></span>' +
      '<div class="fx-bn-text">' +
        '<div class="fx-bn-title"></div>' +
        '<div class="fx-bn-body"></div>' +
      '</div>' +
      '<span class="fx-bn-pill is-hidden">去抢</span>' +
      '<button type="button" class="fx-bn-close" aria-label="关闭">&times;</button>' +
    '</div>'
  );

  const bubEl = $bub[0];
  cachedBubEl = bubEl;
  const closeEl = $bub.find('.fx-bn-close')[0];
  const stopBubble = (e) => e.stopPropagation();
  bubbleStore.listen(bubEl, 'pointerdown', stopBubble);
  bubbleStore.listen(bubEl, 'mousedown', stopBubble);
  bubbleStore.listen(bubEl, 'touchstart', stopBubble, { passive: true });
  bubbleStore.listen(bubEl, 'mouseenter', () => clearAutoTimer());
  bubbleStore.listen(bubEl, 'mouseleave', () => {
    if (activeState) scheduleAutoDismiss(activeState.durationMs || 8500);
  });
  bubbleStore.listen(closeEl, 'click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    dismissBallNotify();
  });
  bubbleStore.listen(bubEl, 'click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    const cur = activeState;
    dismissBallNotify();
    if (!cur) return;
    if (cur.targetType === 'chat' && cur.targetKey) {
      uiHooks.openTerminalToChat?.(cur.targetKey);
    } else if (cur.targetType === 'moments') {
      uiHooks.openMomentsSubView?.();
    } else if (cur.targetType === 'forum') {
      uiHooks.openForumSubView?.();
    } else if (cur.targetType === 'bounty') {
      uiHooks.openBountySubView?.();
    } else if (cur.targetType === 'radio') {
      uiHooks.openRadioSubView?.();
    } else {
      uiHooks.openTerminalPanel?.({ tab: 'feixun' });
    }
  });

  $ball.append($bub);
  return $bub;
}

/**
 * 在悬浮球侧边弹出通知气泡（仅在终端面板关闭时显示；默认出左、左侧空间不足出右）
 */
export function showBallNotify(opts = {}) {
  const $ball = uiState.floatingBall;
  if (!$ball || !$ball.length) return;
  if (uiHooks.isPanelVisible?.()) return;

  const {
    kind = 'message',
    title = '终端新消息',
    body = '',
    imageUrl = '',
    targetType = 'list',
    targetKey = '',
    rpId = null,
    durationMs = kind === 'redpacket' ? 15000 : 8500,
  } = opts || {};

  // 若当前正在显示红包提醒，普通提示不轻易顶掉
  if (activeState?.kind === 'redpacket' && kind !== 'redpacket') return;

  const $bub = ensureBubbleEl($ball);
  if (!$bub) return;

  const safeTitle = String(title || '终端新消息').trim().slice(0, 28);
  const safeBody = String(body || '').trim().slice(0, 64);
  const safeImageUrl = String(imageUrl || '').trim();

  activeState = { kind, title: safeTitle, body: safeBody, imageUrl: safeImageUrl, targetType, targetKey, rpId, durationMs };
  $bub
    .toggleClass('is-redpacket', kind === 'redpacket')
    .attr('data-kind', kind);
  const $ico = $bub.find('.fx-bn-ico');
  $ico
    .toggleClass('is-cover', Boolean(safeImageUrl))
    .html(safeImageUrl ? `<img class="fx-bn-cover" src="${escHtml(safeImageUrl)}" alt="" decoding="async" />` : getKindIconHtml(kind));
  $bub.find('.fx-bn-title').html(escHtml(safeTitle));
  $bub.find('.fx-bn-body').html(escHtml(safeBody)).toggle(Boolean(safeBody));
  $bub.find('.fx-bn-pill').toggleClass('is-hidden', kind !== 'redpacket');

  $bub.addClass('is-show');
  cachedBubW = 0;
  placeBallNotifyBubble({ force: true });
  scheduleAutoDismiss(durationMs);
}

export function showRedPacketToast({ groupId, rpId, groupName, senderName, note }) {
  if (!groupId) return;
  showBallNotify({
    kind: 'redpacket',
    title: `${groupName || '群聊'} · ${senderName || '群成员'}发了红包`,
    body: note || '恭喜发财，大吉大利',
    targetType: 'chat',
    targetKey: groupId,
    rpId: rpId || null,
    durationMs: 15000,
  });
}

export function dismissRedPacketToast(rpId = null) {
  dismissBallNotify(rpId);
}
