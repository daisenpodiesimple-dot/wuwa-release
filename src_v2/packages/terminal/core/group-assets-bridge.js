/**
 * @file group-assets-bridge.js
 * @description 群聊 @提及解析、九宫格拼图头像合成与楼层正则小手机 __FX_ASSETS__ 契约注册
 */

import {
  registerFeixunAssets,
  FX_EVENT_ASSETS_READY,
  FX_EVENT_PHONE_PREFS_CHANGED,
  FX_PHONE_PREFS_LS_KEY,
} from '../../../shared/contracts/feixun-assets.js';
import { FEIXUN_DB, getDefaultAvatarBase64 } from '../data/feixun-db.js';
import {
  getHostWin,
  getHostDoc,
  safeLocalStorage,
  getPlayerName,
  apiGetVariables,
  apiInsertOrAssignVariables,
} from './host-env.js';
import { getFeixunGroups, getFxUserProfile } from './storage-config.js';
import { fxOrigEmojiUrls, fxMatchEmojiKey } from './image-cache.js';
import { fxResolveEmojiRenderSrc } from './emoji-loader.js';
import {
  getCurrentGameTime,
  getDisplayName,
  fxResolveAvatar,
} from './time-quote.js';

export function extractMentions(text, groupMembers) {
  const mentions = [];
  let mentionAll = false;
  const regex = /@([^\s，。！？,!?]+)/g;
  let match;
  while ((match = regex.exec(text)) !== null) {
    const name = match[1];
    if (name === '所有人' || name === '全体成员') {
      mentionAll = true;
      continue;
    }
    const matched = (groupMembers || []).find((m) => m === name || getDisplayName(m) === name);
    if (matched && matched !== getPlayerName()) mentions.push(matched);
  }
  const uniqueNamed = [...new Set(mentions)];
  if (mentionAll) {
    const player = getPlayerName();
    const rest = (groupMembers || [])
      .filter((m) => m !== player && !uniqueNamed.includes(m))
      .sort(() => Math.random() - 0.5);
    return uniqueNamed.concat(rest);
  }
  return uniqueNamed;
}

export async function generateGroupAvatar(memberKeys) {
  const otherKeys = (memberKeys || []).filter((k) => k !== getPlayerName());
  const loadImg = (src) =>
    new Promise((res) => {
      if (!src) return res(null);
      let settled = false;
      const done = (val) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          res(val);
        }
      };
      const timer = setTimeout(() => done(null), 2000);
      const img = new Image();
      img.crossOrigin = 'Anonymous';
      img.addEventListener('load', () => done(img));
      img.addEventListener('error', () => done(null));
      img.src = src;
    });

  const srcs = otherKeys.map((k) => fxResolveAvatar(k)).filter(Boolean).slice(0, 6);
  const loaded = await Promise.all(srcs.map((s) => loadImg(s)));
  const validImgs = loaded.filter(Boolean).slice(0, 4);
  if (validImgs.length === 0) return getDefaultAvatarBase64();

  const doc = getHostDoc() || document;
  const canvas = doc.createElement('canvas');
  canvas.width = 100;
  canvas.height = 100;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(0, 0, 100, 100);

  const padding = 4;
  const size = (100 - padding * 3) / 2;
  validImgs.forEach((img, index) => {
    if (validImgs.length === 1) {
      ctx.drawImage(img, padding, padding, 100 - padding * 2, 100 - padding * 2);
      return;
    }
    let x = padding;
    let y = padding;
    if (validImgs.length === 2) {
      x = index === 0 ? padding : size + padding * 2;
      y = (100 - size) / 2;
    } else if (validImgs.length === 3) {
      if (index === 0) {
        x = (100 - size) / 2;
        y = padding;
      } else {
        x = index === 1 ? padding : size + padding * 2;
        y = size + padding * 2;
      }
    } else {
      x = index % 2 === 0 ? padding : size + padding * 2;
      y = index < 2 ? padding : size + padding * 2;
    }
    ctx.drawImage(img, x, y, size, size);
  });
  return canvas.toDataURL('image/png');
}

function fxReadPhonePrefs() {
  const prefs = { theme: 'dark', defaultCollapsed: false };
  try {
    const gv = apiGetVariables({ type: 'global' })?.[FX_PHONE_PREFS_LS_KEY];
    if (gv && typeof gv === 'object') {
      if (gv.theme === 'light' || gv.theme === 'dark') prefs.theme = gv.theme;
      if (typeof gv.defaultCollapsed === 'boolean') prefs.defaultCollapsed = gv.defaultCollapsed;
      return prefs;
    }
  } catch {
    // ignore
  }
  try {
    const ls = safeLocalStorage()?.getItem(FX_PHONE_PREFS_LS_KEY);
    if (ls) {
      const parsed = JSON.parse(ls);
      if (parsed.theme === 'light' || parsed.theme === 'dark') prefs.theme = parsed.theme;
      if (typeof parsed.defaultCollapsed === 'boolean') {
        prefs.defaultCollapsed = parsed.defaultCollapsed;
      }
    }
  } catch {
    // ignore
  }
  return prefs;
}

async function fxWritePhonePrefs(patch) {
  const next = { ...fxReadPhonePrefs(), ...(patch || {}) };
  next.theme = next.theme === 'light' ? 'light' : 'dark';
  next.defaultCollapsed = Boolean(next.defaultCollapsed);
  try {
    safeLocalStorage()?.setItem(FX_PHONE_PREFS_LS_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  try {
    await apiInsertOrAssignVariables({ [FX_PHONE_PREFS_LS_KEY]: next }, { type: 'global' });
  } catch {
    // ignore
  }
  try {
    const hw = getHostWin();
    hw.dispatchEvent(new hw.CustomEvent(FX_EVENT_PHONE_PREFS_CHANGED, { detail: next }));
  } catch {
    // ignore
  }
  return next;
}

export function notifyFeixunUserAvatarChanged() {
  try {
    const hw = getHostWin();
    hw.dispatchEvent(new hw.CustomEvent(FX_EVENT_ASSETS_READY));
  } catch {
    // ignore
  }
}

export function registerTerminalFeixunAssets() {
  registerFeixunAssets({
    resolveAvatar: (name) => {
      if (!name) return '';
      const clean = String(name).trim();
      let src = fxResolveAvatar(clean);
      if (src) return src;
      for (const k of Object.keys(FEIXUN_DB.characters || {})) {
        if (getDisplayName(k) === clean) {
          src = fxResolveAvatar(k);
          if (src) return src;
        }
      }
      return '';
    },
    resolveGroupAvatar: (groupName) => {
      if (!groupName) return '';
      const clean = String(groupName).trim();
      const groups = getFeixunGroups() || {};
      for (const k of Object.keys(groups)) {
        const g = groups[k];
        if (g && g.name === clean && g.avatar) return g.avatar;
      }
      return '';
    },
    resolveUserAvatar: () => String(getFxUserProfile().avatar || ''),
    resolveEmoji: (rawName) => {
      if (!rawName) return null;
      const matchedKey = fxMatchEmojiKey(rawName);
      if (!matchedKey) return null;
      const origUrl = fxOrigEmojiUrls[matchedKey] || FEIXUN_DB.emojis[matchedKey];
      if (!origUrl) return null;
      const renderSrc = fxResolveEmojiRenderSrc(origUrl);
      return { key: matchedKey, url: renderSrc || origUrl, origUrl };
    },
    getDefaultAvatar: getDefaultAvatarBase64,
    getCurrentGameTime,
    getPhonePrefs: fxReadPhonePrefs,
    setPhonePrefs: fxWritePhonePrefs,
  });
}
