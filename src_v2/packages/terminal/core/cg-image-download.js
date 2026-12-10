/**
 * @file cg-image-download.js
 * @description CG 完整下载与解码校验；持续传输允许完成，停滞或取消及时退出。
 */
import { fetchBlob } from './services/http-cache.js';
import { validateImageBlob } from '../../../shared/utils/image-validation.js';

const decodedBlobs = new WeakSet();
export async function isValidCgBlob(blob, signal) {
  if (!blob || typeof blob !== 'object' || !blob.size || signal?.aborted) return false;
  if (decodedBlobs.has(blob)) return true;
  const valid = await validateImageBlob(blob, { signal, timeoutMs: 8000 });
  if (!valid || signal?.aborted) return false;
  decodedBlobs.add(blob);
  return true;
}

export async function fetchCgImageBlob(url, opts = {}) {
  const ctrl = new AbortController();
  const onAbort = () => ctrl.abort(opts.signal?.reason);
  if (opts.signal?.aborted) onAbort();
  opts.signal?.addEventListener('abort', onAbort, { once: true });
  let idleTimer = null;
  let lastLoaded = 0;
  const resetIdle = () => {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => ctrl.abort(new Error('image_stalled')), opts.idleTimeoutMs ?? 12000);
  };
  resetIdle();
  try {
    return await fetchBlob(url, {
      timeoutMs: opts.timeoutMs ?? 60000,
      cache: 'default', signal: ctrl.signal, dedupe: false,
      onProgress: (loaded, total) => {
        if (loaded > lastLoaded) { lastLoaded = loaded; resetIdle(); }
        opts.onProgress?.(loaded, total);
      },
      validateBlob: async (blob) => {
        clearTimeout(idleTimer);
        if (!(await isValidCgBlob(blob, ctrl.signal))) throw new Error('image_decode');
      },
    });
  } finally {
    clearTimeout(idleTimer);
    opts.signal?.removeEventListener('abort', onAbort);
  }
}
