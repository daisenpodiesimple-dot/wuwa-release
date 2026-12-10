/**
 * @file image-validation.js
 * @description 原生图片解码验证及取消、超时清理。
 */
import { getHostWindow } from '../bridge/host.js';

export async function validateImageSource(source, options = {}) {
  const { signal, timeoutMs = 4000 } = options;
  if (!source || signal?.aborted) return false;
  const host = getHostWindow();
  const ImageCtor = options.ImageCtor || host?.Image || globalThis.Image;
  const api = typeof host?.URL?.createObjectURL === 'function' ? host.URL : globalThis.URL;
  let objectUrl = '';
  try {
    if (typeof ImageCtor !== 'function') return true;
    const src = typeof source === 'string' ? source : (objectUrl = api?.createObjectURL?.(source) || '');
    if (!src) return false;
    return await new Promise((resolve) => {
      const img = new ImageCtor();
      let settled = false, timer = null;
      const done = (ok) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        signal?.removeEventListener?.('abort', abort);
        img.removeEventListener?.('load', loaded);
        img.removeEventListener?.('error', failed);
        try { img.src = ''; } catch { /* ignore disposed image */ }
        resolve(ok);
      };
      const abort = () => done(false), failed = () => done(false);
      const loaded = () => {
        if (Number(img.naturalWidth) === 0 || Number(img.naturalHeight) === 0) { done(false); return; }
        if (typeof img.decode === 'function') Promise.resolve().then(() => img.decode()).then(() => done(true), failed);
        else done(true);
      };
      img.addEventListener('load', loaded, { once: true });
      img.addEventListener('error', failed, { once: true });
      signal?.addEventListener?.('abort', abort, { once: true });
      timer = setTimeout(failed, timeoutMs);
      if (signal?.aborted) { abort(); return; }
      img.decoding = 'async'; img.src = src;
    });
  } catch { return false; }
  finally { if (objectUrl) try { api?.revokeObjectURL?.(objectUrl); } catch { /* ignore */ } }
}

export async function validateImageBlob(blob, options = {}) {
  if (!blob || !Number.isFinite(blob.size) || blob.size <= 0) return false;
  if (blob.type && !/^image\//i.test(blob.type) && blob.type !== 'application/octet-stream') return false;
  return validateImageSource(blob, options);
}
