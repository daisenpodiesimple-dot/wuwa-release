/**
 * @file jump-modal.js
 * @description 章节跳转弹窗组件（像素居中、顶部拖拽、双击/胶囊复位、剧情选择须知与后日谈直达选项）
 */

import { escHtml } from '../../../shared/utils/dom.js';
import { getStoryMap } from '../data/story-db.js';
import {
  GLOBAL_JUMP_POS_KEY,
  assignGlobalSettingSync,
  getHostWin,
  getJQ,
  loadGlobalSettingSync,
  toast,
} from '../core/host-env.js';
import { plotRuntimeState } from '../core/manual-actions.js';

let jmResizeHandler = null;

function getJumpModalViewport() {
  const W = getHostWin();
  try {
    const vv = W.visualViewport;
    if (vv && vv.width) {
      return {
        w: Math.round(vv.width),
        h: Math.round(vv.height),
        offX: Math.round(vv.offsetLeft || 0),
        offY: Math.round(vv.offsetTop || 0),
      };
    }
  } catch {
    // ignore
  }
  return { w: W.innerWidth, h: W.innerHeight, offX: 0, offY: 0 };
}

function loadJumpModalCustomPos() {
  const p = loadGlobalSettingSync(GLOBAL_JUMP_POS_KEY);
  if (
    p &&
    typeof p.left === 'number' &&
    typeof p.top === 'number' &&
    !Number.isNaN(p.left) &&
    !Number.isNaN(p.top)
  ) {
    plotRuntimeState.jumpCustomPos = { left: Math.round(p.left), top: Math.round(p.top) };
    return plotRuntimeState.jumpCustomPos;
  }
  plotRuntimeState.jumpCustomPos = null;
  return null;
}

function saveJumpModalCustomPos(pos) {
  plotRuntimeState.jumpCustomPos = pos
    ? { left: Math.round(pos.left), top: Math.round(pos.top) }
    : null;
  assignGlobalSettingSync(GLOBAL_JUMP_POS_KEY, plotRuntimeState.jumpCustomPos);
}

function measureCardSize($card) {
  const vp = getJumpModalViewport();
  const w =
    $card && $card.length && $card.outerWidth() > 0
      ? Math.round($card.outerWidth())
      : Math.min(360, Math.round(vp.w * 0.92));
  const h =
    $card && $card.length && $card.outerHeight() > 0
      ? Math.round($card.outerHeight())
      : Math.round(vp.h * 0.78);
  return { w, h, vp };
}

function computeDefaultCardPos($card) {
  const { w, h, vp } = measureCardSize($card);
  return {
    left: Math.max(vp.offX, Math.round(vp.offX + (vp.w - w) / 2)),
    top: Math.max(vp.offY + 8, Math.round(vp.offY + (vp.h - h) / 2)),
  };
}

function clampCardPos(left, top, $card) {
  const { w, vp } = measureCardSize($card);
  const keepX = Math.min(80, Math.max(48, Math.round(w * 0.25)));
  const minLeft = vp.offX - (w - keepX);
  const maxLeft = vp.offX + vp.w - keepX;
  const minTop = vp.offY;
  const maxTop = Math.max(vp.offY, vp.offY + vp.h - 48);
  return {
    left: Math.round(Math.max(minLeft, Math.min(left, maxLeft))),
    top: Math.round(Math.max(minTop, Math.min(top, maxTop))),
  };
}

function positionResetPill($) {
  const $pill = $('#wuwa-story-jump-reset-pill');
  if (!$pill.length || !$pill.hasClass('jm-reset-show')) return;
  const vp = getJumpModalViewport();
  const pw = Math.round($pill.outerWidth()) || 120;
  const ph = Math.round($pill.outerHeight()) || 30;
  const left = Math.max(8, Math.round(vp.offX + (vp.w - pw) / 2));
  const top = Math.max(8, Math.round(vp.offY + vp.h - ph - 16));
  $pill.css({ left: `${left}px`, top: `${top}px`, right: 'auto', bottom: 'auto' });
}

function syncResetPill($, forceHide = false) {
  const $pill = $('#wuwa-story-jump-reset-pill');
  const $card = $('#wuwa-story-jump-card');
  if (!$pill.length) return;
  if (!forceHide && plotRuntimeState.jumpCustomPos && $card.length && $card.is(':visible')) {
    $pill.addClass('jm-reset-show');
    positionResetPill($);
  } else {
    $pill.removeClass('jm-reset-show');
  }
}

function applyJumpCardPos($, opt) {
  const $card = $('#wuwa-story-jump-card');
  if (!$card.length) return;
  if (opt && opt.reload) loadJumpModalCustomPos();
  let target;
  if (plotRuntimeState.jumpCustomPos) {
    target = clampCardPos(
      plotRuntimeState.jumpCustomPos.left,
      plotRuntimeState.jumpCustomPos.top,
      $card
    );
    if (
      target.left !== plotRuntimeState.jumpCustomPos.left ||
      target.top !== plotRuntimeState.jumpCustomPos.top
    ) {
      saveJumpModalCustomPos(target);
    }
  } else {
    target = computeDefaultCardPos($card);
  }
  $card.css({ left: `${target.left}px`, top: `${target.top}px`, right: 'auto', bottom: 'auto', margin: '0' });
  syncResetPill($);
}

function resetJumpCardPos($, animate) {
  const $card = $('#wuwa-story-jump-card');
  saveJumpModalCustomPos(null);
  if (!$card.length) return;
  const def = computeDefaultCardPos($card);
  if (animate) {
    $card.addClass('jm-snapping');
    $card.css({ left: `${def.left}px`, top: `${def.top}px`, right: 'auto', bottom: 'auto', margin: '0' });
    setTimeout(() => {
      $card.removeClass('jm-snapping');
    }, 240);
  } else {
    $card.css({ left: `${def.left}px`, top: `${def.top}px`, right: 'auto', bottom: 'auto', margin: '0' });
  }
  syncResetPill($, true);
}

/**
 * 关闭并销毁章节跳转弹窗与视口事件监听
 */
export function closeStoryJumpModal() {
  const $ = getJQ();
  const W = getHostWin();
  if ($) {
    $(W.document).off('.jmDrag');
    $(W).off('resize.jmResize');
  }
  try {
    if (W.visualViewport && jmResizeHandler) {
      W.visualViewport.removeEventListener('resize', jmResizeHandler);
    }
  } catch {
    // ignore
  }
  jmResizeHandler = null;
  if ($) {
    $('#wuwa-story-jump-backdrop, #wuwa-story-jump-card, #wuwa-story-jump-reset-pill').remove();
  }
}

/**
 * 打开章节跳转弹窗
 * @param {{ onConfirmJump: (selection: { v: number, p: number, ps: boolean }) => void }} options
 */
export function openStoryJumpModal({ onConfirmJump }) {
  const $ = getJQ();
  if (!$) return;
  closeStoryJumpModal();

  const storyMap = getStoryMap();
  if (!storyMap || storyMap.length === 0) {
    toast('warning', '剧情章节目录尚未加载，请稍后重试。');
    return;
  }

  const curState = plotRuntimeState.lastUiData?._storyState || {
    majorVerIdx: 0,
    partIdx: 0,
    isPostScript: false,
  };
  let selectedV = typeof curState.majorVerIdx === 'number' ? curState.majorVerIdx : 0;
  let selectedP = typeof curState.partIdx === 'number' ? curState.partIdx : 0;

  let groupsHtml = '';
  storyMap.forEach((ver, vIdx) => {
    let itemsHtml = '';
    ver.parts.forEach((title, pIdx) => {
      const isCur = vIdx === curState.majorVerIdx && pIdx === curState.partIdx;
      const isSel = vIdx === selectedV && pIdx === selectedP;
      itemsHtml += `
        <div class="jm-item${isSel ? ' selected' : ''}" data-v="${vIdx}" data-p="${pIdx}">
          <span class="jm-item-main"><span class="jm-item-p">P${pIdx + 1}</span>${escHtml(title)}</span>
          ${isCur ? '<span class="jm-cur-tag">当前</span>' : ''}
        </div>`;
    });
    groupsHtml += `
      <div class="jm-ver-group">
        <div class="jm-ver-title">v${escHtml(ver.version)}</div>
        ${itemsHtml}
      </div>`;
  });

  const modalHtml = `
    <div id="wuwa-story-jump-backdrop"></div>
    <div id="wuwa-story-jump-card">
      <div class="jm-head">
        <span class="jm-title">🚀 选择目标章节跳转</span>
        <span class="jm-close" id="jm-btn-close" title="关闭">✕</span>
      </div>
      <div class="jm-body" id="jm-list">
        <div class="jm-hint-card">
          <div class="jm-hint-title">◈ 剧情选择须知</div>
          <div class="jm-hint-item"><b>1.</b> 尽量选择大版本<b>最结尾</b>的部分作为后日谈（例如 v3.1 应选「日光落处 (下)」），否则会提前触发梗概词条；若执意选中间版本的后日谈，请到世界书控制手动关掉梗概词条。</div>
          <div class="jm-hint-item"><b>2.</b> 从最新剧情后日谈开始时<b>达妮娅生死不明（悲）</b>，只能手动准备救她；想直接和达妮娅互动，可以选「v3.3 Part 4 春风祝颂你的旅途」的后日谈。</div>
        </div>
        ${groupsHtml}
      </div>
      <div class="jm-foot">
        <label class="jm-ps-opt">
          <input type="checkbox" id="jm-chk-ps" />
          <span>跳转后直接进入该章节的后日谈（日常模式）</span>
        </label>
        <div class="jm-actions">
          <button type="button" class="jm-btn" id="jm-btn-cancel">取消</button>
          <button type="button" class="jm-btn primary" id="jm-btn-confirm">确认跳转</button>
        </div>
      </div>
    </div>
    <div id="wuwa-story-jump-reset-pill" role="button" tabindex="0" title="将弹窗恢复到屏幕正中">↺ 恢复默认位置</div>`;

  $('body').append(modalHtml);
  const $card = $('#wuwa-story-jump-card');
  const W = getHostWin();

  applyJumpCardPos($, { reload: true });

  try {
    const selEl = $card.find('.jm-item.selected')[0];
    if (selEl && typeof selEl.scrollIntoView === 'function') {
      selEl.scrollIntoView({ block: 'center' });
    }
  } catch {
    // ignore
  }

  let lastTapTime = 0;
  $card
    .find('.jm-head')
    .off('.jmDrag')
    .on('mousedown.jmDrag touchstart.jmDrag', (ev) => {
      if ($(ev.target).closest('.jm-close').length) return;
      const isTouch = ev.type === 'touchstart';
      if (!isTouch && ev.button !== 0) return;
      const pt = isTouch ? ev.originalEvent.touches && ev.originalEvent.touches[0] : ev;
      if (!pt) return;

      const rect = $card[0].getBoundingClientRect();
      const originLeft = Math.round(rect.left);
      const originTop = Math.round(rect.top);
      const startX = pt.clientX;
      const startY = pt.clientY;
      let moved = false;
      let curLeft = originLeft;
      let curTop = originTop;

      const handleDragMove = (mev) => {
        const mpt =
          mev.type === 'touchmove'
            ? mev.originalEvent.touches && mev.originalEvent.touches[0]
            : mev;
        if (!mpt) return;
        const dx = mpt.clientX - startX;
        const dy = mpt.clientY - startY;
        if (!moved && (Math.abs(dx) > 4 || Math.abs(dy) > 4)) {
          moved = true;
          $card.removeClass('jm-snapping').addClass('jm-dragging');
        }
        if (!moved) return;
        if (mev.cancelable) mev.preventDefault();
        const clamped = clampCardPos(originLeft + dx, originTop + dy, $card);
        curLeft = clamped.left;
        curTop = clamped.top;
        $card.css({ left: `${curLeft}px`, top: `${curTop}px`, right: 'auto', bottom: 'auto', margin: '0' });
      };

      const handleDragEnd = () => {
        $(W.document).off('.jmDrag');
        $card.removeClass('jm-dragging');
        if (moved) {
          saveJumpModalCustomPos({ left: curLeft, top: curTop });
          syncResetPill($);
        } else if (isTouch) {
          const now = Date.now();
          if (now - lastTapTime < 320) {
            lastTapTime = 0;
            if (plotRuntimeState.jumpCustomPos) resetJumpCardPos($, true);
          } else {
            lastTapTime = now;
          }
        }
      };

      $(W.document)
        .on('mousemove.jmDrag touchmove.jmDrag', handleDragMove)
        .on('mouseup.jmDrag touchend.jmDrag touchcancel.jmDrag', handleDragEnd);
    })
    .on('dblclick.jmDrag', (ev) => {
      if ($(ev.target).closest('.jm-close').length) return;
      if (plotRuntimeState.jumpCustomPos) resetJumpCardPos($, true);
    });

  jmResizeHandler = () => {
    applyJumpCardPos($);
  };
  $(W).on('resize.jmResize', jmResizeHandler);
  try {
    if (W.visualViewport) W.visualViewport.addEventListener('resize', jmResizeHandler);
  } catch {
    // ignore
  }

  $card.on('click', '.jm-item', function handleJumpItemSelect() {
    $card.find('.jm-item').removeClass('selected');
    $(this).addClass('selected');
    selectedV = parseInt($(this).attr('data-v'), 10);
    selectedP = parseInt($(this).attr('data-p'), 10);
  });
  $('#wuwa-story-jump-backdrop, #jm-btn-close, #jm-btn-cancel').on('click', () =>
    closeStoryJumpModal()
  );
  $('#wuwa-story-jump-reset-pill').on('click', (e) => {
    e.stopPropagation();
    resetJumpCardPos($, true);
  });
  $('#jm-btn-confirm').on('click', () => {
    const isPS = $('#jm-chk-ps').is(':checked');
    closeStoryJumpModal();
    onConfirmJump({ v: selectedV, p: selectedP, ps: isPS });
  });
}
