/**
 * @file chat-wallpapers.js
 * @description 飞讯聊天背景与应用桌面壁纸分别保存。酒馆变量只存选项、图片链接或站内路径。
 */
import { apiGetVariables, apiUpdateVariablesWith, getHostWin, resolveApiFn } from './host-env.js';
import { compressLocalImageFile, readFileAsDataUrl } from './moments-media.js';
import { resolveWallpaperItem } from '../data/feixun-skins.js';

const GLOBAL = { type: 'global' };
const FIELD = 'fx_chat_wallpapers';
const APP_FIELD = 'fx_app_wallpaper';

export function wallpaperLink(input) {
  const text = String(input || '').trim();
  if (!/^https?:\/\//i.test(text)) return '';
  try {
    const url = new URL(text);
    return url.username || url.password ? '' : url.href;
  } catch { return ''; }
}

// 同一酒馆可通过不同域名访问。只保留上传目录中的相对路径。
function imagePath(input) {
  const path = String(input || '').replace(/^\/?/, '/');
  return /^\/user\/images\/wuwa-wallpapers\/[\w.-]+\.(?:webp|jpe?g|png)$/i.test(path) ? path : '';
}

// 桌面样式留在当前设备，壁纸保存在酒馆全局变量。重置聊天背景也不会清掉它。
export function appWallpaper(data) {
  const clamp = (n, min, max, fallback) => Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round(n))) : fallback;
  const src = typeof data?.src === 'string' ? data.src : '';
  return {
    src: imagePath(src) || wallpaperLink(src),
    brightness: clamp(data?.brightness, 20, 150, 100),
    blur: clamp(data?.blur, 0, 20, 0),
  };
}

export function readAppWallpaper() {
  try { return appWallpaper(apiGetVariables(GLOBAL)?.[APP_FIELD]); }
  catch { return appWallpaper(); }
}

export async function saveAppWallpaper(patch) {
  let next;
  await apiUpdateVariablesWith(vars => {
    next = appWallpaper({ ...vars[APP_FIELD], ...patch });
    return { ...vars, [APP_FIELD]: next };
  }, GLOBAL);
  const saved = readAppWallpaper();
  if (!next || Object.keys(next).some(k => next[k] !== saved[k])) throw new Error('酒馆未能保存壁纸，请重试。');
  return saved;
}

export function readWallpapers() {
  try { return apiGetVariables(GLOBAL)?.[FIELD] || {}; }
  catch { return {}; }
}

export function wallpaperFor(records, chat, localDefault) {
  const data = records[chat ? 'chat:' + chat : 'all'];
  const image = imagePath(data?.image);
  const link = wallpaperLink(data?.link);
  const fallback = chat ? 'inherit' : localDefault;
  const value = data?.value;
  const builtIn = value !== 'upload' && resolveWallpaperItem(value).id === value;
  const valid = builtIn || (value === 'image' && image) || (value === 'link' && link);
  return { value: valid ? value : fallback, image, link };
}

export async function writeWallpaper(chat, choice, reset = false) {
  if (!resolveApiFn('updateVariablesWith') && !resolveApiFn('replaceVariables')) return false;
  const key = chat ? 'chat:' + chat : 'all';
  await apiUpdateVariablesWith(vars => {
    const records = reset ? {} : { ...vars[FIELD] };
    if (choice.value === 'upload') delete records[key]; // 老版本的本机壁纸不自动上传
    else records[key] = choice;
    return { ...vars, [FIELD]: records };
  }, GLOBAL);
  return true;
}

export async function uploadWallpaper(file) {
  const host = getHostWin();
  const ctx = host.SillyTavern?.getContext?.();
  if (!ctx?.getRequestHeaders) throw new Error('请在酒馆中上传图片。');
  const { blob, previewUrl } = await compressLocalImageFile(file, { maxSide: 1280, quality: 0.82 });
  URL.revokeObjectURL(previewUrl);
  const data = await readFileAsDataUrl(blob);
  const format = blob.type === 'image/jpeg' ? 'jpg' : blob.type === 'image/png' ? 'png' : 'webp';
  const response = await host.fetch('/api/images/upload', {
    method: 'POST', headers: ctx.getRequestHeaders(),
    body: JSON.stringify({
      ch_name: 'wuwa-wallpapers', filename: 'fx-' + Date.now() + '-' + Math.random().toString(36).slice(2),
      image: data.split(',')[1], format,
    }),
  });
  const path = response.ok && imagePath((await response.json()).path);
  if (!path) throw new Error('图片上传失败，原背景已保留。');
  return path;
}
