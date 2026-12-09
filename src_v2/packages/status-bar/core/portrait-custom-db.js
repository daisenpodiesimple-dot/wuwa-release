/**
 * @file portrait-custom-db.js
 * @description IndexedDB 自定义立绘（custom_*）WebP 压缩保存、读取与删除
 */

import { byId, getHostDocument } from './dom-scope.js';
import { state } from './state-settings.js';

const PORTRAIT_STORE = 'images';

function canvasToStoredMedia(canvas) {
  return new Promise((resolve) => {
    if (typeof canvas.toBlob === 'function') {
      canvas.toBlob(
        (blob) => {
          if (blob) { resolve(blob); return; }
          try { resolve(canvas.toDataURL('image/png')); } catch { resolve(null); }
        },
        'image/webp',
        0.85
      );
      return;
    }
    try { resolve(canvas.toDataURL('image/webp', 0.85)); }
    catch { resolve(canvas.toDataURL('image/png')); }
  });
}

export async function getCustomPortraitArrayWithDb(ensureDb, name) {
  if (state.customPortraitCache[name]) {
    return Array.isArray(state.customPortraitCache[name])
      ? state.customPortraitCache[name]
      : [state.customPortraitCache[name]];
  }
  try {
    const db = await ensureDb();
    if (!db) return null;
    return await new Promise((resolve) => {
      const tx = db.transaction([PORTRAIT_STORE], 'readonly');
      const req = tx.objectStore(PORTRAIT_STORE).get('custom_' + name);
      req.addEventListener('success', () => {
        if (req.result) {
          const arr = Array.isArray(req.result) ? req.result : [req.result];
          state.customPortraitCache[name] = arr;
          resolve(arr);
        } else resolve(null);
      });
      req.addEventListener('error', () => resolve(null));
    });
  } catch {
    return null;
  }
}

export async function saveCustomPortraitWithDb(ensureDb, name, file) {
  const db = await ensureDb();
  if (!db) throw new Error('浏览器未开启本地存储');
  const existingArr = (await getCustomPortraitArrayWithDb(ensureDb, name)) || [];
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener('load', (e) => {
      const img = new Image();
      img.addEventListener('load', async () => {
        const doc = getHostDocument() || document;
        const canvas = doc.createElement('canvas');
        let w = img.width, h = img.height;
        if (w > 800) { h = Math.round((h * 800) / w); w = 800; }
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) { reject(new Error('画布上下文创建失败')); return; }
        ctx.drawImage(img, 0, 0, w, h);
        const media = await canvasToStoredMedia(canvas);
        if (!media) { reject(new Error('图片编码失败')); return; }
        existingArr.push(media);
        const tx = db.transaction([PORTRAIT_STORE], 'readwrite');
        tx.objectStore(PORTRAIT_STORE).put(existingArr, 'custom_' + name);
        tx.addEventListener('complete', () => {
          state.customPortraitCache[name] = existingArr;
          state.tabRendered['page-chars'] = false;
          resolve(media);
        });
        tx.addEventListener('error', () => reject(tx.error));
      });
      img.addEventListener('error', () => reject(new Error('图片加载失败')));
      img.src = /** @type {string} */ (e.target.result);
    });
    reader.addEventListener('error', () => reject(new Error('文件读取失败')));
    reader.readAsDataURL(file);
  });
}

export async function deleteCustomPortraitWithDb(ensureDb, name) {
  try {
    const db = await ensureDb();
    if (db) {
      await new Promise((resolve) => {
        const tx = db.transaction([PORTRAIT_STORE], 'readwrite');
        tx.objectStore(PORTRAIT_STORE).delete('custom_' + name);
        tx.addEventListener('complete', () => resolve());
        tx.addEventListener('error', () => resolve());
      });
    }
  } catch { /* ignore */ }
  delete state.customPortraitCache[name];
  state.tabRendered['page-chars'] = false;
}

export async function loadAllCustomPortraitsWithDb(ensureDb) {
  try {
    const db = await ensureDb();
    if (!db) return;
    await new Promise((resolve) => {
      const tx = db.transaction([PORTRAIT_STORE], 'readonly');
      const req = tx.objectStore(PORTRAIT_STORE).openCursor();
      req.addEventListener('success', (e) => {
        const cursor = /** @type {IDBRequest<IDBCursorWithValue | null>} */ (e.target).result;
        if (cursor) {
          if (typeof cursor.key === 'string' && cursor.key.startsWith('custom_')) {
            state.customPortraitCache[cursor.key.slice(7)] = Array.isArray(cursor.value)
              ? cursor.value
              : [cursor.value];
          }
          cursor.continue();
        } else resolve();
      });
      req.addEventListener('error', () => resolve());
    });
  } catch { /* ignore */ }
}

export function renderCacheStatusUi(cached, total) {
  const prog = byId('portrait-cache-progress');
  const bar = byId('cache-progress-bar');
  const txt = byId('cache-progress-text');
  if (prog) prog.style.display = 'block';
  if (bar) bar.style.width = `${total > 0 ? Math.min(100, (cached / total) * 100) : 0}%`;
  if (txt) txt.textContent = `已缓存 ${cached} / ${total} 张立绘`;
}
