/**
 * @file portrait-image-validation.js
 * @description 立绘图片解码验证，拦截损坏图片并回收临时对象地址
 */
import { getHostWindow } from '../../../shared/bridge/host.js';

export async function validatePortraitImage(source, { signal, timeoutMs = 4000 } = {}) {
  if (!source || signal?.aborted) return false;
  const host = getHostWindow();
  const ImageCtor = host?.Image || (typeof Image === 'function' ? Image : null);
  if (!ImageCtor) return true;
  const urlApi = typeof host?.URL?.createObjectURL === 'function' ? host.URL
    : typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' ? URL : null;
  let objectUrl = '';
  try {
    const src = typeof source === 'string' ? source : (objectUrl = urlApi?.createObjectURL?.(source) || '');
    if (!src) return false;
    return await new Promise((resolve) => {
      const image = new ImageCtor();
      let finished = false;
      let timer = null;
      const done = (ok) => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        signal?.removeEventListener?.('abort', onAbort);
        image.removeEventListener?.('load', handleLoad);
        image.removeEventListener?.('error', handleError);
        try { image.src = ''; } catch { /* ignore */ }
        resolve(ok);
      };
      const onAbort = () => done(false);
      const handleLoad = () => done(Number(image.naturalWidth) > 0 && Number(image.naturalHeight) > 0);
      const handleError = () => done(false);
      signal?.addEventListener?.('abort', onAbort, { once: true });
      image.addEventListener('load', handleLoad, { once: true });
      image.addEventListener('error', handleError, { once: true });
      timer = setTimeout(handleError, timeoutMs);
      if (signal?.aborted) { done(false); return; }
      try { image.src = src; } catch { done(false); }
    });
  } catch { return false; }
  finally { if (objectUrl) try { urlApi?.revokeObjectURL?.(objectUrl); } catch { /* ignore */ } }
}
