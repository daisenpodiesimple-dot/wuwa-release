/**
 * @file host-api.js
 * @description 酒馆宿主窗口桥接、toastr 安全封装、变量/世界书 API 探测、用户名解析与 jQuery 引导
 */

import { getHostWindow } from '../../../shared/bridge/host.js';
import { applyHostStoryLogic } from '../../../shared/contracts/mvu-keys.js';
import { openXmlTag } from '../data/constants.js';

export const ST_WIN = getHostWindow();

try {
  if (ST_WIN.toastr && ST_WIN.toastr.options) {
    ST_WIN.toastr.options = { positionClass: 'toast-top-center', timeOut: '4000' };
  }
} catch {
  // ignore
}

function getToastr() {
  try {
    return ST_WIN.toastr || window.toastr || null;
  } catch {
    return null;
  }
}

export const toast = {
  info(msg, opts) {
    try { getToastr()?.info?.(msg, undefined, opts); } catch { /* ignore */ }
  },
  success(msg, opts) {
    try { getToastr()?.success?.(msg, undefined, opts); } catch { /* ignore */ }
  },
  warning(msg, opts) {
    try { getToastr()?.warning?.(msg, undefined, opts); } catch { /* ignore */ }
  },
  error(msg, opts) {
    try { getToastr()?.error?.(msg, undefined, opts); } catch { /* ignore */ }
  },
};

export function getSTFn(fnName) {
  try {
    if (ST_WIN && typeof ST_WIN[fnName] === 'function') return ST_WIN[fnName];
  } catch { /* ignore */ }
  if (typeof globalThis !== 'undefined' && typeof globalThis[fnName] === 'function') {
    return globalThis[fnName];
  }
  return null;
}

/**
 * 变量 API：优先 iframe 内注入的酒馆助手全局，再退父窗口及 TavernHelper
 */
export function getVarFn(name) {
  if (typeof globalThis[name] === 'function') return globalThis[name];
  try {
    if (ST_WIN && typeof ST_WIN[name] === 'function') return ST_WIN[name];
    if (ST_WIN?.TavernHelper && typeof ST_WIN.TavernHelper[name] === 'function') {
      return ST_WIN.TavernHelper[name];
    }
  } catch { /* ignore */ }
  return null;
}

export const api_getCharWorldbookNames = () => getSTFn('getCharWorldbookNames');
export const api_getWorldbook = () => getSTFn('getWorldbook');
export const api_updateWorldbookWith = () => getSTFn('updateWorldbookWith');
export const api_getVariables = () => getVarFn('getVariables');
export const api_insertOrAssignVariables = () => getVarFn('insertOrAssignVariables');
export const api_updateVariablesWith = () => getVarFn('updateVariablesWith');

export function tryApplyStoryLogic(statData) {
  return applyHostStoryLogic(statData);
}

export function getUserNameSafe() {
  try {
    if (typeof getUserName === 'function') return getUserName() || '旅人';
  } catch { /* ignore */ }
  try {
    if (ST_WIN?.TavernHelper && typeof ST_WIN.TavernHelper.getUserName === 'function') {
      return ST_WIN.TavernHelper.getUserName() || '旅人';
    }
  } catch { /* ignore */ }
  try {
    if (ST_WIN?.power_user?.name) return ST_WIN.power_user.name;
  } catch { /* ignore */ }
  try {
    const ctx = ST_WIN?.SillyTavern?.getContext?.();
    if (ctx && ctx.name1) return ctx.name1;
    if (ctx?.power_user?.name) return ctx.power_user.name;
  } catch { /* ignore */ }
  return '旅人';
}

export async function resolveUserName() {
  const inputEl = /** @type {HTMLInputElement | null} */ (document.getElementById('f-name'));
  const cur = (inputEl?.value || '').trim();
  if (cur && cur !== '{{user}}' && cur !== '读取中…' && cur !== '旅人') return cur;
  try {
    const getVars = api_getVariables();
    if (getVars) {
      const cv = await Promise.race([
        getVars({ type: 'chat' }),
        new Promise((r) => setTimeout(() => r(null), 4000)),
      ]);
      const dbn = cv && (cv.数据库用户名称 || (cv.local && cv.local.数据库用户名称));
      if (typeof dbn === 'string' && dbn.trim() && dbn !== 'null') return dbn.trim();
    }
  } catch { /* ignore */ }
  const n = getUserNameSafe();
  return n && n !== '旅人' ? n : '';
}

export function wwFloorId() {
  try {
    if (typeof getLastMessageId === 'function') return getLastMessageId();
    if (ST_WIN?.TavernHelper && typeof ST_WIN.TavernHelper.getLastMessageId === 'function') {
      return ST_WIN.TavernHelper.getLastMessageId();
    }
  } catch { /* ignore */ }
  return null;
}

export function getChatInput() {
  try {
    const localEl = document.querySelector('#send_textarea');
    if (localEl) return /** @type {HTMLTextAreaElement} */ (localEl);
  } catch { /* ignore */ }
  try {
    const hostEl = ST_WIN?.document?.querySelector('#send_textarea');
    if (hostEl) return /** @type {HTMLTextAreaElement} */ (hostEl);
  } catch { /* ignore */ }
  return null;
}

export function wwTextareaHasStatus() {
  try {
    const ta = ST_WIN?.document?.querySelector('#send_textarea');
    return Boolean(ta && ta.value && ta.value.includes(openXmlTag('status')));
  } catch {
    return false;
  }
}

/**
 * jQuery 复用与 CDN 兜底引导：
 *   - 宿主/iframe 已有 jQuery 时立即放行
 *   - 无 jQuery 时动态注入 CDN 3.7.1，2s 仍未就绪则先行揭幕静态卡片，最长轮询 10s
 */
export function ensureJQueryReady() {
  const jqOk = () => Boolean(window.jQuery && window.jQuery.fn && window.jQuery.fn.jquery);
  if (jqOk()) return Promise.resolve(true);

  return new Promise((resolve) => {
    let settled = false;
    const finish = (ok) => {
      if (settled) return;
      settled = true;
      resolve(ok);
    };

    const s = document.createElement('script');
    s.src = 'https://testingcf.jsdelivr.net/npm/jquery@3.7.1/dist/jquery.min.js';
    const onScriptDone = () => {
      if (jqOk()) finish(true);
    };
    s.addEventListener('load', onScriptDone);
    s.addEventListener('error', onScriptDone);
    (document.head || document.documentElement).appendChild(s);

    // 2 秒仍未就绪则先行揭幕静态卡片，绝不因等库卡住加载画面
    setTimeout(() => {
      if (jqOk()) {
        finish(true);
        return;
      }
      const l = document.getElementById('ww-loader');
      if (l) {
        l.style.transition = 'opacity .6s ease';
        l.style.opacity = '0';
        setTimeout(() => l.remove(), 650);
      }
      document.getElementById('ww-app')?.classList.remove('booting');
    }, 2000);

    let waited = 0;
    const poll = setInterval(() => {
      if (jqOk()) {
        clearInterval(poll);
        finish(true);
        return;
      }
      waited += 50;
      if (waited >= 10000) {
        clearInterval(poll);
        finish(false);
      }
    }, 50);
  });
}
