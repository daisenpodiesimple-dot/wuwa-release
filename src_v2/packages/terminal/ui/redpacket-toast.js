/**
 * @file redpacket-toast.js
 * @description 后台群聊收到红包时的醒目可点击悬浮提醒条（点击直达对应群聊）
 */

import { escHtml } from '../../../shared/utils/dom.js';
import { getJQ } from '../core/host-env.js';
import { uiHooks } from '../core/state.js';

const TOAST_ID = 'fx-rp-bg-toast';
let activeToastRpId = null;
let autoHideTimer = null;

export function dismissRedPacketToast(rpId = null) {
  if (rpId && activeToastRpId && rpId !== activeToastRpId) return;
  if (autoHideTimer) {
    clearTimeout(autoHideTimer);
    autoHideTimer = null;
  }
  activeToastRpId = null;
  const p$ = getJQ();
  if (!p$) return;
  const $el = p$(`#${TOAST_ID}`);
  if ($el.length) $el.remove();
}

export function showRedPacketToast({ groupId, rpId, groupName, senderName, note }) {
  const p$ = getJQ();
  if (!p$ || !groupId) return;
  dismissRedPacketToast();

  activeToastRpId = rpId || null;
  const safeGroup = escHtml(groupName || '群聊');
  const safeSender = escHtml(senderName || '群成员');
  const safeNote = escHtml(note || '恭喜发财，大吉大利');

  const html = `
    <div id="${TOAST_ID}" role="button" tabindex="0" style="
      position:fixed; top:16px; right:16px; z-index:2147483600;
      display:flex; align-items:center; gap:10px;
      max-width:min(340px, calc(100vw - 32px));
      padding:10px 12px; border-radius:14px; cursor:pointer;
      background:linear-gradient(135deg, #d93829 0%, #b82418 100%);
      color:#fff6e5; border:1px solid rgba(255,214,138,0.55);
      box-shadow:0 10px 28px rgba(140,20,12,0.38);
      font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'PingFang SC','Microsoft YaHei',sans-serif;
      user-select:none;
    ">
      <div style="
        width:36px; height:36px; border-radius:10px; flex-shrink:0;
        background:linear-gradient(180deg, #ffe29f 0%, #f5b952 100%);
        color:#b82418; display:flex; align-items:center; justify-content:center;
        font-size:17px; box-shadow:inset 0 1px 0 rgba(255,255,255,0.6);
      ">
        <i class="fa-solid fa-envelope-open-text"></i>
      </div>
      <div style="min-width:0; flex:1; line-height:1.35;">
        <div style="font-size:13px; font-weight:700; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">
          ${safeGroup} · ${safeSender}发了红包
        </div>
        <div style="font-size:11.5px; color:rgba(255,246,229,0.86); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; margin-top:2px;">
          ${safeNote}
        </div>
      </div>
      <span style="
        flex-shrink:0; padding:4px 10px; border-radius:999px;
        background:#ffe29f; color:#9c1c12; font-size:12px; font-weight:700;
      ">去抢</span>
      <button type="button" class="fx-rp-toast-close" aria-label="关闭" style="
        flex-shrink:0; width:22px; height:22px; border:none; border-radius:999px;
        background:rgba(0,0,0,0.18); color:#fff6e5; font-size:13px; line-height:1;
        cursor:pointer; display:flex; align-items:center; justify-content:center;
      ">&times;</button>
    </div>
  `;

  const $toast = p$(html);
  $toast.find('.fx-rp-toast-close').on('click', (e) => {
    e.stopPropagation();
    dismissRedPacketToast(rpId);
  });
  $toast.on('click', () => {
    dismissRedPacketToast(rpId);
    uiHooks.openTerminalToChat(groupId);
  });
  p$('body').append($toast);

  autoHideTimer = setTimeout(() => {
    dismissRedPacketToast(rpId);
  }, 15000);
}
