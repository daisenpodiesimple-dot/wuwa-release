/**
 * @file moments-media.js
 * @description 好友动态本机图片与封面图 IndexedDB 存储、Canvas 压缩与 Blob URL 生命周期管理
 */

import { getHostDoc } from './host-env.js';
import { openIdbStore, TERMINAL_IDB_STORES } from './services/idb-kit.js';
import { createManagedBlobUrlPool } from './services/http-cache.js';

const MOMENTS_MEDIA_DB = TERMINAL_IDB_STORES.MOMENTS_MEDIA.dbName;
const MOMENTS_MEDIA_STORE = TERMINAL_IDB_STORES.MOMENTS_MEDIA.storeName;
const COVER_KEY = 'moments_cover_img';

const mediaStore = openIdbStore({
  dbName: MOMENTS_MEDIA_DB,
  version: 1,
  storeName: MOMENTS_MEDIA_STORE,
});
const mediaBlobPool = createManagedBlobUrlPool();

export function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener('load', () => resolve(String(reader.result || '')));
    reader.addEventListener('error', () => reject(new Error('读取图片失败')));
    reader.readAsDataURL(file);
  });
}

function loadImageElement(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.addEventListener('load', () => resolve(img));
    img.addEventListener('error', () => reject(new Error('无法解析图片格式')));
    img.src = src;
  });
}

/**
 * 将本地 File 缩放并压缩为 WebP/JPEG Blob
 * @param {File} file
 * @param {{ maxSide?: number, quality?: number }} [opts]
 * @returns {Promise<{ blob: Blob, previewUrl: string }>}
 */
export async function compressLocalImageFile(file, opts = {}) {
  if (!file || !/^image\//i.test(file.type || '')) {
    throw new Error('请选择图片文件');
  }
  if (file.size > 20 * 1024 * 1024) {
    throw new Error('图片超过 20 MB，请选择更小的图片');
  }
  const maxSide = opts.maxSide || 720;
  const quality = opts.quality || 0.86;
  const dataUrl = await readFileAsDataUrl(file);
  const img = await loadImageElement(dataUrl);
  const w = img.naturalWidth || img.width || 1;
  const h = img.naturalHeight || img.height || 1;
  const scale = Math.min(1, maxSide / Math.max(w, h));
  const targetW = Math.max(1, Math.round(w * scale));
  const targetH = Math.max(1, Math.round(h * scale));

  const doc = getHostDoc() || document;
  const canvas = doc.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, targetW, targetH);

  const blob = await new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => {
        if (b) { resolve(b); return; }
        canvas.toBlob(
          (b2) => (b2 ? resolve(b2) : reject(new Error('图片压缩失败'))),
          'image/jpeg',
          quality
        );
      },
      'image/webp',
      quality
    );
  });
  const previewUrl = URL.createObjectURL(blob);
  return { blob, previewUrl };
}

export async function saveMomentMediaBlob(mediaId, blob) {
  await mediaStore.put(mediaId, blob);
  return mediaBlobPool.create(mediaId, blob);
}

export async function loadMomentMediaUrl(mediaId) {
  if (!mediaId) return '';
  if (mediaBlobPool.has(mediaId)) return mediaBlobPool.get(mediaId) || '';
  try {
    const blob = await mediaStore.get(mediaId);
    if (!blob) return '';
    if (typeof blob === 'string') {
      mediaBlobPool.track(mediaId, blob);
      return blob;
    }
    return mediaBlobPool.create(mediaId, blob);
  } catch {
    return '';
  }
}

export async function deleteMomentMedia(mediaId) {
  if (!mediaId) return;
  revokeMomentBlobUrl(mediaId);
  try {
    await mediaStore.delete(mediaId);
  } catch {
    // ignore
  }
}

export function revokeMomentBlobUrl(mediaId) {
  mediaBlobPool.revoke(mediaId);
}

export function revokeAllMomentBlobs() {
  mediaBlobPool.revokeAll();
}

export async function saveMomentsCoverFile(file) {
  const { blob, previewUrl } = await compressLocalImageFile(file, { maxSide: 960, quality: 0.88 });
  try { URL.revokeObjectURL(previewUrl); } catch { /* ignore */ }
  return saveMomentMediaBlob(COVER_KEY, blob);
}

export async function loadMomentsCoverUrl() {
  return loadMomentMediaUrl(COVER_KEY);
}

export async function clearMomentsCover() {
  await deleteMomentMedia(COVER_KEY);
}
