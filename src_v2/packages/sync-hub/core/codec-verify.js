/**
 * @file codec-verify.js
 * @description 超时网络请求、SHA-256 完整性校验、`wuwa-b64-xor-v1` 解码与世界书版本印章提取
 */

import { CODEC_SCHEME, CODEC_XOR_KEY, R2_PUBLIC_ORIGIN, WORLDBOOK_META_ENTRY_NAME } from '../data/constants.js';

export function resolveRemoteUrl(urlOrPath, bustCache = false) {
  const raw = String(urlOrPath || '').trim();
  if (!raw) return '';
  const full = /^https?:\/\//i.test(raw) ? raw : `${R2_PUBLIC_ORIGIN}/${raw.replace(/^\/+/, '')}`;
  if (!bustCache) return full;
  const sep = full.includes('?') ? '&' : '?';
  return `${full}${sep}t=${Date.now()}`;
}

export async function fetchTextWithTimeout(url, timeoutMs, { noStore = false } = {}) {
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
    return await res.text();
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function fetchJsonWithTimeout(url, timeoutMs, { noStore = true } = {}) {
  const txt = await fetchTextWithTimeout(url, timeoutMs, { noStore });
  return JSON.parse(txt);
}

/**
 * 计算 UTF-8 文本的 SHA-256 十六进制摘要（非 HTTPS 本地环境无 WebCrypto 时返回 null 交由结构校验兜底）
 * @param {string} text
 * @returns {Promise<string | null>}
 */
export async function computeSha256Hex(text) {
  try {
    const subtle =
      (typeof crypto !== 'undefined' && crypto.subtle) ||
      (typeof window !== 'undefined' && window.parent?.crypto?.subtle);
    if (!subtle || typeof TextEncoder === 'undefined') return null;
    const bytes = new TextEncoder().encode(text);
    const digest = await subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    return null;
  }
}

function base64ToBytes(b64) {
  const clean = String(b64 || '').replace(/\s+/g, '');
  if (typeof atob === 'function') {
    const bin = atob(clean);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      out[i] = bin.charCodeAt(i);
    }
    return out;
  }
  // Node VM 单测环境兼容
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(clean, 'base64'));
  }
  throw new Error('当前环境缺少 Base64 解码能力');
}

/**
 * 解码云端世界书负载并验证 SHA-256 与数组结构
 * @param {string} rawPayload
 * @param {{ encoding?: string, sha256?: string, entryCount?: number }} meta
 * @returns {Promise<Array<Record<string, any>>>}
 */
export async function decodeAndVerifyWorldbookPayload(rawPayload, meta = {}) {
  let jsonText = rawPayload;

  if (meta.encoding === CODEC_SCHEME) {
    const cipherBytes = base64ToBytes(rawPayload);
    const keyBytes = new TextEncoder().encode(CODEC_XOR_KEY);
    const plainBytes = new Uint8Array(cipherBytes.length);
    for (let i = 0; i < cipherBytes.length; i++) {
      plainBytes[i] = cipherBytes[i] ^ keyBytes[i % keyBytes.length];
    }
    jsonText = new TextDecoder('utf-8').decode(plainBytes);
  }

  if (meta.sha256) {
    const actualHash = await computeSha256Hex(jsonText);
    if (actualHash && actualHash !== meta.sha256) {
      throw new Error(`世界书 SHA-256 完整性校验失败 (期望 ${meta.sha256.slice(0, 8)}, 实际 ${actualHash.slice(0, 8)})`);
    }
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
