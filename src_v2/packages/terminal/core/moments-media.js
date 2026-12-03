/**
 * @file moments-media.js
 * @description 好友动态本机图片与封面图 IndexedDB 存储、Canvas 压缩与 Blob URL 生命周期管理
 */

import { getHostDoc, getIndexedDB } from './host-env.js';

const MOMENTS_MEDIA_DB = 'feixunMomentsMediaDB';
const MOMENTS_MEDIA_STORE = 'media';
const COVER_KEY = 'moments_cover_img';

let mediaDbPromise = null;
const blobUrlCache = new Map();

function openMomentsMediaDB() {
  if (mediaDbPromise) return mediaDbPromise;
  mediaDbPromise = new Promise((resolve, reject) => {
    const idb = getIndexedDB();
    if (!idb) {
      reject(new Error('浏览器不支持本机图片存储'));
      return;
    }
    const req = idb.open(MOMENTS_MEDIA_DB, 1);
    req.addEventListener('upgradeneeded', (ev) => {
      const db = /** @type {IDBOpenDBRequest} */ (ev.target).result;
      if (!db.objectStoreNames.contains(MOMENTS_MEDIA_STORE)) {
        db.createObjectStore(MOMENTS_MEDIA_STORE);
      }
    });
    req.addEventListener('success', (ev) => {
      resolve(/** @type {IDBOpenDBRequest} */ (ev.target).result);
    });
    req.addEventListener('error', () => {
      mediaDbPromise = null;
      reject(req.error || new Error('打开图片数据库失败'));
    });
  });
  return mediaDbPromise;
}

function readFileAsDataUrl(file) {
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
  const db = await openMomentsMediaDB();
  await new Promise((resolve, reject) => {
    const tx = db.transaction([MOMENTS_MEDIA_STORE], 'readwrite');
    tx.objectStore(MOMENTS_MEDIA_STORE).put(blob, mediaId);
    tx.addEventListener('complete', () => resolve());
    tx.addEventListener('error', () => reject(tx.error || new Error('保存图片失败')));
  });
  revokeMomentBlobUrl(mediaId);
  const url = URL.createObjectURL(blob);
  blobUrlCache.set(mediaId, url);
  return url;
}

export async function loadMomentMediaUrl(mediaId) {
  if (!mediaId) return '';
  if (blobUrlCache.has(mediaId)) return blobUrlCache.get(mediaId);
  try {
    const db = await openMomentsMediaDB();
    const blob = await new Promise((resolve) => {
      const tx = db.transaction([MOMENTS_MEDIA_STORE], 'readonly');
      const req = tx.objectStore(MOMENTS_MEDIA_STORE).get(mediaId);
      req.addEventListener('success', () => resolve(req.result || null));
      req.addEventListener('error', () => resolve(null));
    });
    if (!blob) return '';
    const url = typeof blob === 'string' ? blob : URL.createObjectURL(blob);
    blobUrlCache.set(mediaId, url);
    return url;
  } catch {
    return '';
  }
}

export async function deleteMomentMedia(mediaId) {
  if (!mediaId) return;
  revokeMomentBlobUrl(mediaId);
  try {
    const db = await openMomentsMediaDB();
    await new Promise((resolve) => {
      const tx = db.transaction([MOMENTS_MEDIA_STORE], 'readwrite');
      tx.objectStore(MOMENTS_MEDIA_STORE).delete(mediaId);
      tx.addEventListener('complete', () => resolve());
      tx.addEventListener('error', () => resolve());
    });
  } catch {
    // ignore
  }
}

export function revokeMomentBlobUrl(mediaId) {
  const prev = blobUrlCache.get(mediaId);
  if (prev && prev.startsWith('blob:')) {
    try { URL.revokeObjectURL(prev); } catch { /* ignore */ }
  }
  blobUrlCache.delete(mediaId);
}

export function revokeAllMomentBlobs() {
  for (const url of blobUrlCache.values()) {
    if (url && url.startsWith('blob:')) {
      try { URL.revokeObjectURL(url); } catch { /* ignore */ }
    }
  }
  blobUrlCache.clear();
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
