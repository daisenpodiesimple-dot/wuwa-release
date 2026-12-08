/**
 * @file redpacket-toast.js
 * @description 红包提醒统一兼容出口：桌面收起态委托悬浮球气泡，面板开启态使用 kit/toast 并以 DisposableStore 托管定时与监听
 */

import { DisposableStore } from '../../../shared/utils/dom.js';
import { uiHooks } from '../core/state.js';
import { registerRuntimeResettable } from '../core/services/store-kit.js';
import { showToast, hideToast } from './kit/toast.js';
import {
  showRedPacketToast as showBallRedPacketToast,
  dismissRedPacketToast as dismissBallRedPacketToast,
  showBallNotify,
  dismissBallNotify,
} from './ball-notify-bubble.js';

export { showBallNotify, dismissBallNotify };

let toastStore = new DisposableStore();
let activeToastRpId = null;
let autoTimer = null;
let resetRegistered = false;

function clearPanelToast() {
  if (autoTimer) {
    clearTimeout(autoTimer);
    autoTimer = null;
  }
  activeToastRpId = null;
  toastStore.dispose();
  toastStore = new DisposableStore();
  hideToast();
}

function ensureToastResetRegistered() {
  if (resetRegistered) return;
  resetRegistered = true;
  registerRuntimeResettable('terminal-redpacket-toast', () => {
    clearPanelToast();
  });
}

export function dismissRedPacketToast(rpId = null) {
  dismissBallRedPacketToast(rpId);
  if (rpId && activeToastRpId && activeToastRpId !== rpId) return;
  clearPanelToast();
}

export function showRedPacketToast({ groupId, rpId, groupName, senderName, note }) {
  if (!groupId) return;
  ensureToastResetRegistered();
  if (!uiHooks.isPanelVisible?.()) {
    clearPanelToast();
    showBallRedPacketToast({ groupId, rpId, groupName, senderName, note });
    return;
  }

  clearPanelToast();
  activeToastRpId = rpId || null;
  const title = `${groupName || '群聊'} · ${senderName || '群成员'}发了红包`;
  const msg = note ? `${title}：${note}` : title;
  showToast(msg, {
    type: 'warning',
    keepOpen: true,
    actionText: '去抢',
    onAction: () => {
      dismissRedPacketToast(rpId);
      uiHooks.openTerminalToChat?.(groupId);
    },
  });

  const timer = setTimeout(() => {
    if (autoTimer === timer) {
      autoTimer = null;
      dismissRedPacketToast(rpId);
    }
  }, 15000);
  autoTimer = timer;
  toastStore.add(() => {
    if (autoTimer === timer) {
      clearTimeout(timer);
      autoTimer = null;
    }
  });
}
