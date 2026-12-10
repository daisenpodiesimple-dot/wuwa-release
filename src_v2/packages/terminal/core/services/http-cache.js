/**
 * @file http-cache.js
 * @description 终端统一 HTTP 请求（超时/取消信号合并/镜像回退/ETag/并发去重/流式进度）与 Blob URL 生命周期池
 */

import { getHostWin } from '../host-env.js';
import { buildGithubAssetUrls, parseGithubAssetUrl, reportGithubAssetResult } from '../../../../shared/utils/github-assets.js';

export const DEFAULT_FETCH_TIMEOUT_MS = 12000;

/** @type {Map<string, Promise<any>>} */
const inflightRequests = new Map();

function createAbortError(message = 'Aborted') {
  const err = new Error(message);
  err.name = 'AbortError';
  return err;
}

function resolveFetchFn(customFetch) {
  if (typeof customFetch === 'function') return customFetch;
  const hw = getHostWin();
  if (hw && typeof hw.fetch === 'function') return hw.fetch.bind(hw);
  if (typeof globalThis.fetch === 'function') return globalThis.fetch.bind(globalThis);
  return null;
}

function mergeHeaders(baseHeaders, etag) {
  const out = {};
  if (baseHeaders && typeof baseHeaders.forEach === 'function') {
    baseHeaders.forEach((v, k) => { out[k] = v; });
  } else if (baseHeaders && typeof baseHeaders === 'object') {
    Object.assign(out, baseHeaders);
  }
  if (etag && !Object.keys(out).some((k) => k.toLowerCase() === 'if-none-match')) {
    out['If-None-Match'] = etag;
  }
  return out;
}

function resolveUrlApi() {
  const hw = getHostWin();
  if (hw?.URL && typeof hw.URL.createObjectURL === 'function') return hw.URL;
  if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') return URL;
  return null;
}

function revokeUrlSafely(url) {
  if (typeof url !== 'string' || !url.startsWith('blob:')) return;
  const localUrl = typeof URL !== 'undefined' ? URL : null;
  const hostUrl = getHostWin()?.URL;
  for (const api of new Set([localUrl, hostUrl])) {
    if (api && typeof api.revokeObjectURL === 'function') {
      try { api.revokeObjectURL(url); } catch { /* ignore */ }
    }
  }
}

/**
 * 为 jsDelivr GitHub 资源生成多 CDN 备选镜像列表（不含原域名重复项）
 * @param {string} origUrl
 * @returns {string[]}
 */
export function buildJsDelivrMirrors(origUrl) {
  return buildGithubAssetUrls(origUrl).filter((url) => url !== origUrl);
}

async function awaitResponseWithSignal(res, ctrl, onResponse) {
  if (!ctrl) return await onResponse(res, null);
  const cancelBody = (reason) => {
    try {
      if (typeof res?.body?.cancel === 'function' && !res.body.locked) {
        Promise.resolve(res.body.cancel(reason)).catch(() => {});
      }
    } catch { /* ignore */ }
  };
  if (ctrl.signal.aborted) {
    const reason = ctrl.signal.reason || createAbortError('Aborted');
    cancelBody(reason);
    throw reason;
  }
  return await new Promise((resolve, reject) => {
    const onAbort = () => {
      const reason = ctrl.signal.reason || createAbortError('Aborted');
      cancelBody(reason);
      reject(reason);
    };
    ctrl.signal.addEventListener('abort', onAbort, { once: true });
    Promise.resolve()
      .then(() => onResponse(res, ctrl.signal))
      .then(
        (val) => { ctrl.signal.removeEventListener('abort', onAbort); resolve(val); },
        (err) => { ctrl.signal.removeEventListener('abort', onAbort); reject(err); }
      );
  });
}

/**
 * 统一超时与外部 AbortSignal 合并控制的 fetch 封装；若传入 onResponse，则超时与中止转发延展至响应体读取完成
 * @param {string} url
 * @param {RequestInit & { timeoutMs?: number, etag?: string, fetchFn?: Function }} [opts]
 * @param {(res: Response, activeSignal: AbortSignal | null) => Promise<any> | any} [onResponse]
 * @returns {Promise<any>}
 */
export async function fetchWithTimeout(url, opts = {}, onResponse = null) {
  const {
    timeoutMs = DEFAULT_FETCH_TIMEOUT_MS,
    signal,
    etag,
    fetchFn,
    headers,
    mirrors: _mirrors,
    dedupe: _dedupe,
    dedupeKey: _dedupeKey,
    onProgress: _onProgress,
    minBytes: _minBytes,
    withMeta: _withMeta,
    validateBlob: _validateBlob,
    preferAssetRouting: _preferAssetRouting,
    totalTimeoutMs: _totalTimeoutMs,
    ...restInit
  } = opts || {};

  if (signal?.aborted) {
    throw signal.reason || createAbortError('Aborted');
  }
  const impl = resolveFetchFn(fetchFn);
  if (!impl) throw new Error('fetch_unavailable');

  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  let timer = null;
  let onExternalAbort = null;

  if (ctrl && signal && typeof signal.addEventListener === 'function') {
    onExternalAbort = () => ctrl.abort(signal.reason || createAbortError('Aborted'));
    signal.addEventListener('abort', onExternalAbort, { once: true });
  }
  if (ctrl && Number.isFinite(timeoutMs) && timeoutMs > 0) {
    timer = setTimeout(() => ctrl.abort(createAbortError('Request timeout')), timeoutMs);
  }

  const reqHeaders = mergeHeaders(headers, etag);
  const reqInit = {
    ...restInit,
    ...(Object.keys(reqHeaders).length > 0 ? { headers: reqHeaders } : {}),
    ...(ctrl ? { signal: ctrl.signal } : {}),
  };

  try {
    const res = await impl(url, reqInit);
    if (typeof onResponse === 'function') {
      return await awaitResponseWithSignal(res, ctrl, onResponse);
    }
    return res;
  } finally {
    if (timer) clearTimeout(timer);
    if (signal && onExternalAbort && typeof signal.removeEventListener === 'function') {
      signal.removeEventListener('abort', onExternalAbort);
    }
  }
}

function resolveCandidateUrls(url, mirrors, preferAssetRouting = false) {
  const extra = typeof mirrors === 'function' ? mirrors(url) : Array.isArray(mirrors) ? mirrors : [];
  const primary = preferAssetRouting && parseGithubAssetUrl(url) ? buildGithubAssetUrls(url) : [url];
  return Array.from(new Set([...primary, ...extra].filter((u) => typeof u === 'string' && u.length > 0)));
}

async function runWithMirrorsAndDedupe(kind, url, opts, handler) {
  const o = opts || {};
  const method = String(o.method || 'GET').toUpperCase();
  const canDedupe =
    o.dedupe !== false &&
    !o.validateBlob &&
    method === 'GET' &&
    !o.signal &&
    !o.body &&
    (!o.onProgress || Boolean(o.dedupeKey));
  const dedupeKey = canDedupe
    ? o.dedupeKey || `${kind}:${url}:${o.etag || ''}:${o.withMeta ? 'm' : 'd'}`
    : '';

  if (dedupeKey && inflightRequests.has(dedupeKey)) {
    return inflightRequests.get(dedupeKey);
  }

  const task = (async () => {
    const candidates = resolveCandidateUrls(url, o.mirrors, kind === 'blob' && o.preferAssetRouting);
    if (candidates.length === 0) throw new Error('empty_url');
    const deadline = Number.isFinite(o.totalTimeoutMs) && o.totalTimeoutMs > 0 ? Date.now() + o.totalTimeoutMs : Infinity;
    let lastError = null;
    for (const candidateUrl of candidates) {
      if (o.signal?.aborted) {
        throw o.signal.reason || createAbortError('Aborted');
      }
      const remaining = deadline - Date.now();
      if (remaining <= 0) break;
      const attemptOptions = Number.isFinite(remaining)
        ? { ...o, timeoutMs: Math.min(o.timeoutMs || DEFAULT_FETCH_TIMEOUT_MS, remaining) } : o;
      try {
        return await fetchWithTimeout(candidateUrl, attemptOptions, async (res, activeSignal) => {
          if (res.status !== 304 && !res.ok) {
            throw new Error(`HTTP ${res.status}`);
          }
          const value = await handler(res, activeSignal);
          if (kind === 'blob' && o.preferAssetRouting) reportGithubAssetResult(candidateUrl, true);
          return value;
        });
      } catch (err) {
        if (kind === 'blob' && o.preferAssetRouting && !o.signal?.aborted) reportGithubAssetResult(candidateUrl, false);
        lastError = err;
        if (o.signal?.aborted) throw err;
      }
    }
    throw lastError || new Error('fetch_failed');
  })();

  if (!dedupeKey) return task;
  inflightRequests.set(dedupeKey, task);
  try {
    return await task;
  } finally {
    if (inflightRequests.get(dedupeKey) === task) {
      inflightRequests.delete(dedupeKey);
    }
  }
}

function fetchTextOrJson(kind, url, opts, emptyVal, parseRes) {
  return runWithMirrorsAndDedupe(kind, url, opts, async (res) => {
    const etag = res.headers?.get?.('etag') || opts.etag || '';
    if (res.status === 304) {
      return opts.withMeta
        ? { status: 304, ok: false, notModified: true, etag, data: emptyVal }
        : emptyVal;
    }
    const data = await parseRes(res);
    return opts.withMeta ? { status: res.status, ok: true, notModified: false, etag, data } : data;
  });
}

/**
 * 拉取 JSON（支持超时、镜像回退、ETag 304 与并发去重）
 * @param {string} url
 * @param {RequestInit & { timeoutMs?: number, mirrors?: string[] | ((u: string) => string[]), etag?: string, dedupe?: boolean, dedupeKey?: string, withMeta?: boolean, fetchFn?: Function }} [opts]
 */
export function fetchJson(url, opts = {}) {
  return fetchTextOrJson('json', url, opts, null, (res) => res.json());
}

/**
 * 拉取纯文本（支持超时、镜像回退、ETag 304 与并发去重）
 * @param {string} url
 * @param {RequestInit & { timeoutMs?: number, mirrors?: string[] | ((u: string) => string[]), etag?: string, dedupe?: boolean, dedupeKey?: string, withMeta?: boolean, fetchFn?: Function }} [opts]
 */
export function fetchText(url, opts = {}) {
  return fetchTextOrJson('text', url, opts, '', (res) => res.text());
}

async function readStreamWithProgress(res, onProgress, activeSignal) {
  const total = parseInt(res.headers?.get?.('content-length') || '0', 10) || 0;
  const reader = res.body.getReader();
  const chunks = [];
  let loaded = 0;
  const cancelOnAbort = () => {
    try {
      const p = reader.cancel?.(activeSignal?.reason);
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch { /* ignore */ }
  };
  if (activeSignal && typeof activeSignal.addEventListener === 'function') {
    if (activeSignal.aborted) cancelOnAbort();
    else activeSignal.addEventListener('abort', cancelOnAbort, { once: true });
  }
  try {
    for (;;) {
      if (activeSignal?.aborted) throw activeSignal.reason || createAbortError('Aborted');
      const { done, value } = await reader.read();
      if (activeSignal?.aborted) throw activeSignal.reason || createAbortError('Aborted');
      if (done) break;
      if (value) {
        chunks.push(value);
        loaded += value.byteLength ?? value.length ?? 0;
        onProgress(loaded, total);
      }
    }
  } finally {
    if (activeSignal && typeof activeSignal.removeEventListener === 'function') {
      activeSignal.removeEventListener('abort', cancelOnAbort);
    }
    try { reader.releaseLock?.(); } catch { /* ignore */ }
  }
  const type = res.headers?.get?.('content-type') || 'application/octet-stream';
  const blob = new Blob(chunks, { type });
  onProgress(loaded, total || loaded);
  return blob;
}

/**
 * 拉取 Blob（支持超时、镜像回退、并发去重、最小字节校验与字节流进度回调）
 * @param {string} url
 * @param {RequestInit & { timeoutMs?: number, mirrors?: string[] | ((u: string) => string[]), dedupe?: boolean, dedupeKey?: string, minBytes?: number, onProgress?: (loaded: number, total: number) => void, fetchFn?: Function }} [opts]
 * @returns {Promise<Blob>}
 */
export function fetchBlob(url, opts = {}) {
  return runWithMirrorsAndDedupe('blob', url, opts, async (res, activeSignal) => {
    const onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : null;
    const blob = onProgress && res.body && typeof res.body.getReader === 'function'
      ? await readStreamWithProgress(res, onProgress, activeSignal)
      : await res.blob();
    if (onProgress && (!res.body || typeof res.body.getReader !== 'function')) {
      onProgress(blob?.size || 0, blob?.size || 0);
    }
    if (Number.isFinite(opts.minBytes) && (!blob || blob.size < opts.minBytes)) {
      throw new Error(`blob_too_small_${blob?.size || 0}`);
    }
    if (typeof opts.validateBlob === 'function') await opts.validateBlob(blob, activeSignal);
    return blob;
  });
}

/**
 * 创建可统一回收的 Blob URL 池（防止热重载或清理缓存时 ObjectURL 内存泄漏）
 * @param {Map<string, string>} [backingMap]
 */
export function createManagedBlobUrlPool(backingMap) {
  const map = backingMap instanceof Map ? backingMap : new Map();

  function revoke(key) {
    if (!map.has(key)) return;
    revokeUrlSafely(map.get(key));
    map.delete(key);
  }

  function track(key, blobUrl) {
    const prev = map.get(key);
    if (prev && prev !== blobUrl) revokeUrlSafely(prev);
    map.set(key, blobUrl);
    return blobUrl;
  }

  function create(key, blob) {
    revoke(key);
    const api = resolveUrlApi();
    if (!api || !blob) return '';
    const blobUrl = api.createObjectURL(blob);
    map.set(key, blobUrl);
    return blobUrl;
  }

  function get(key) {
    return map.get(key);
  }

  function has(key) {
    return map.has(key);
  }

  function revokeAll() {
    for (const url of map.values()) {
      revokeUrlSafely(url);
    }
    map.clear();
  }

  return { map, create, track, get, has, revoke, revokeAll };
}
