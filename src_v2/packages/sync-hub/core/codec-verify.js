/**
 * @file codec-verify.js
 * @description 带重试的超时网络请求、SHA-256 校验（string/Uint8Array）、v1/v2 世界书零拷贝解码与印章提取
 */

import {
  CODEC_SCHEME_V1,
  CODEC_SCHEME_V2,
  CODEC_XOR_KEY,
  FETCH_RETRY_DELAY_MS,
  R2_PUBLIC_ORIGIN,
  WORLDBOOK_META_ENTRY_NAME,
} from '../data/constants.js';

export function resolveRemoteUrl(urlOrPath, bustCache = false) {
  const raw = String(urlOrPath || '').trim();
  if (!raw) return '';
  const full = /^https?:\/\//i.test(raw) ? raw : `${R2_PUBLIC_ORIGIN}/${raw.replace(/^\/+/, '')}`;
  if (!bustCache) return full;
  const sep = full.includes('?') ? '&' : '?';
  return `${full}${sep}t=${Date.now()}`;
}

async function fetchOnceWithTimeout(url, timeoutMs, { noStore = false, responseType = 'text' } = {}) {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
  try {
    const res = await fetch(url, {
      cache: noStore ? 'no-store' : 'default',
      signal: ctrl ? ctrl.signal : undefined,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    if (responseType === 'bytes') {
      if (typeof res.arrayBuffer === 'function') {
        return await res.arrayBuffer();
      }
      const fallbackText = await res.text();
      if (typeof TextEncoder !== 'undefined') {
        return new TextEncoder().encode(fallbackText).buffer;
      }
      throw new Error('当前环境缺少二进制响应读取能力');
    }
    if (typeof res.text === 'function') {
      return await res.text();
    }
    const buf = await res.arrayBuffer();
    return new TextDecoder('utf-8').decode(new Uint8Array(buf));
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function fetchWithRetry(url, timeoutMs, opts = {}, retries = 1) {
  let lastErr = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fetchOnceWithTimeout(url, timeoutMs, opts);
    } catch (err) {
      lastErr = err;
      if (attempt < retries) {
        await new Promise((resolve) => setTimeout(resolve, FETCH_RETRY_DELAY_MS * (attempt + 1)));
      }
    }
  }
  throw lastErr;
}

export async function fetchTextWithTimeout(url, timeoutMs, { noStore = false } = {}) {
  return await fetchWithRetry(url, timeoutMs, { noStore, responseType: 'text' });
}

export async function fetchJsonWithTimeout(url, timeoutMs, { noStore = true } = {}) {
  const txt = await fetchTextWithTimeout(url, timeoutMs, { noStore });
  return JSON.parse(txt);
}

export async function fetchBytesWithTimeout(url, timeoutMs, { noStore = false } = {}) {
  return await fetchWithRetry(url, timeoutMs, { noStore, responseType: 'bytes' });
}

/**
 * 计算 UTF-8 文本或二进制字节的 SHA-256 十六进制摘要（避免已解码字节再走 TextEncoder 二次编码）
 * @param {string | Uint8Array | ArrayBuffer} input
 * @returns {Promise<string | null>}
 */
export async function computeSha256Hex(input) {
  try {
    const subtle =
      (typeof crypto !== 'undefined' && crypto.subtle) ||
      (typeof window !== 'undefined' && window.parent?.crypto?.subtle);
    if (!subtle) return null;

    let bytes;
    if (typeof input === 'string') {
      if (typeof TextEncoder === 'undefined') return null;
      bytes = new TextEncoder().encode(input);
    } else if (ArrayBuffer.isView(input)) {
      bytes = new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
    } else if (input instanceof ArrayBuffer || (input && typeof input.byteLength === 'number')) {
      bytes = new Uint8Array(input);
    } else {
      return null;
    }

    const digest = await subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    return null;
  }
}

function base64ToBytes(b64) {
  const raw = String(b64 || '');
  const clean = /\s/.test(raw) ? raw.replace(/\s+/g, '') : raw;
  if (typeof atob === 'function') {
    const bin = atob(clean);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      out[i] = bin.charCodeAt(i);
    }
    return out;
  }
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(clean, 'base64'));
  }
  throw new Error('当前环境缺少 Base64 解码能力');
}

function toUint8Array(payload) {
  if (ArrayBuffer.isView(payload)) {
    return new Uint8Array(payload.buffer, payload.byteOffset, payload.byteLength);
  }
  if (payload instanceof ArrayBuffer || (payload && typeof payload.byteLength === 'number')) {
    return new Uint8Array(payload);
  }
  return base64ToBytes(payload);
}

function xorBytesInPlace(bytes, keyBytes) {
  const keyLen = keyBytes.length;
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] ^= keyBytes[i % keyLen];
  }
  return bytes;
}

async function gunzipBytes(gzipBytes) {
  if (typeof DecompressionStream !== 'function') {
    throw new Error('当前内核不支持 DecompressionStream，无法解码 v2 世界书');
  }
  const ds = new DecompressionStream('gzip');
  if (typeof Response === 'function' && typeof Blob === 'function') {
    const stream = new Blob([gzipBytes]).stream().pipeThrough(ds);
    const outBuf = await new Response(stream).arrayBuffer();
    return new Uint8Array(outBuf);
  }
  const writer = ds.writable.getWriter();
  const reader = ds.readable.getReader();
  const chunks = [];
  let total = 0;
  const writePromise = writer.write(gzipBytes).then(() => writer.close());
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      total += value.byteLength;
    }
  }
  await writePromise;
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

/**
 * 解码云端世界书负载并验证 SHA-256 与数组结构（同时兼容 wuwa-gzip-xor-v2 与 wuwa-b64-xor-v1）
 * @param {string | ArrayBuffer | Uint8Array} rawPayload
 * @param {{ codec?: string, encoding?: string, sha256?: string, entryCount?: number }} [meta]
 * @returns {Promise<Array<Record<string, any>>>}
 */
export async function decodeAndVerifyWorldbookPayload(rawPayload, meta = {}) {
  const codec = String(meta.codec || meta.encoding || '').trim();
  let jsonText = '';
  let plainBytes = null;

  if (codec === CODEC_SCHEME_V2) {
    const keyBytes = new TextEncoder().encode(CODEC_XOR_KEY);
    const gzipBytes = xorBytesInPlace(toUint8Array(rawPayload), keyBytes);
    plainBytes = await gunzipBytes(gzipBytes);
  } else if (codec === CODEC_SCHEME_V1) {
    const keyBytes = new TextEncoder().encode(CODEC_XOR_KEY);
    plainBytes = xorBytesInPlace(toUint8Array(rawPayload), keyBytes);
  } else if (typeof rawPayload === 'string') {
    jsonText = rawPayload;
  } else {
    plainBytes = toUint8Array(rawPayload);
  }

  if (meta.sha256) {
    const actualHash = await computeSha256Hex(plainBytes || jsonText);
    if (actualHash && actualHash !== meta.sha256) {
      throw new Error(
        `世界书 SHA-256 完整性校验失败 (期望 ${meta.sha256.slice(0, 8)}, 实际 ${actualHash.slice(0, 8)})`
      );
    }
  }

  if (!jsonText && plainBytes) {
    jsonText = new TextDecoder('utf-8').decode(plainBytes);
    plainBytes = null;
  }

  const parsed = JSON.parse(jsonText);
  const entries = Array.isArray(parsed) ? parsed : parsed?.entries;
  if (!Array.isArray(entries) || entries.length === 0) {
    throw new Error('云端世界书数据格式无效（条目列表为空）');
  }
  if (meta.entryCount && entries.length < Math.floor(meta.entryCount * 0.8)) {
    throw new Error(`云端世界书条目数量异常 (${entries.length}/${meta.entryCount})`);
  }

  return entries;
}

/**
 * 从当前世界书条目列表中提取内嵌版本印章 `{ build, versionLabel }`
 * @param {Array<Record<string, any>> | null | undefined} entries
 * @returns {{ build: number, versionLabel: string }}
 */
export function extractLocalWorldbookBuild(entries) {
  if (!Array.isArray(entries) || entries.length === 0) {
    return { build: 0, versionLabel: '未安装' };
  }

  const stampEntry = entries.find(
    (e) =>
      e &&
      (e.name === WORLDBOOK_META_ENTRY_NAME ||
        e.comment === WORLDBOOK_META_ENTRY_NAME ||
        (e.extra && e.extra.wuwa_wb_meta))
  );

  if (!stampEntry) {
    return { build: 0, versionLabel: '旧版世界书' };
  }

  if (stampEntry.extra && typeof stampEntry.extra.wuwa_wb_meta === 'object') {
    const m = stampEntry.extra.wuwa_wb_meta;
    const b = Number(m.build);
    if (Number.isFinite(b) && b > 0) {
      return { build: b, versionLabel: String(m.versionLabel || `build-${b}`) };
    }
  }

  try {
    const raw = String(stampEntry.content || '').trim();
    const parsed = JSON.parse(raw);
    const b = Number(parsed?.build);
    if (Number.isFinite(b) && b > 0) {
      return { build: b, versionLabel: String(parsed.versionLabel || `build-${b}`) };
    }
  } catch {
    // ignore JSON parse failure
  }

  return { build: 0, versionLabel: '旧版世界书' };
}
