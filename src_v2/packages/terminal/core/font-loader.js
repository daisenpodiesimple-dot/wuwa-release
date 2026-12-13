/**
 * @file font-loader.js
 * @description 字体按需下载、解码校验与独立 IndexedDB 缓存。
 */
import { getHostWin } from './host-env.js';
import { openIdbStore } from './services/idb-kit.js';
import { fetchBlob, buildJsDelivrMirrors } from './services/http-cache.js';
import { TERMINAL_FONTS } from '../data/terminal-fonts.js';
import { createWebFontLoader } from './font-web-loader.js';

export const FONT_CACHE_SPEC = Object.freeze({ dbName: 'wuwaTerminalFonts', version: 1, storeName: 'fonts' });

/** 每个运行实例独立持有 FontFace；所有浏览器对象由宿主窗口创建。 */
export function createFontLoader({ host = getHostWin(), cache = openIdbStore(FONT_CACHE_SPEC), request = fetchBlob } = {}) {
  const faces = new Map();
  const webFonts = createWebFontLoader(host);
  let disposed = false;
  let generation = 0;
  // 启动即清理两款思源字体的过期版本，使用系统字体时也会执行。
  const cleanup = (async () => {
    const updated = TERMINAL_FONTS.filter((f) => f.id === 'source-han-sans' || f.id === 'source-han-serif');
    const keys = await cache.getAllKeys();
    await Promise.all(keys.filter((key) => typeof key === 'string' &&
      updated.some((f) => key.startsWith(`${f.id}:`))
    ).map((key) => cache.delete(key)));
  })().catch(() => {});
  const assertActive = (signal) => {
    if (disposed || signal?.aborted) throw new Error('font_cancelled');
  };
  async function decode(item, buffer, signal) {
    assertActive(signal);
    if (!buffer || buffer.byteLength !== item.bytes) throw new Error('font_size');
    if (host.crypto?.subtle) {
      const digest = await host.crypto.subtle.digest('SHA-256', buffer);
      const hex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
      if (hex !== item.hash) throw new Error('font_hash');
    }
    const face = new host.FontFace(item.family, buffer, { weight: String(item.weight || 400), style: 'normal', display: 'swap' });
    await face.load();
    assertActive(signal);
    return face;
  }
  async function loadVariant(item, { signal, onProgress = () => {} } = {}) {
      const epoch = generation;
      const check = () => { assertActive(signal); if (epoch !== generation) throw new Error('font_cache_cleared'); };
      check();
      if (typeof host.FontFace !== 'function' || !host.document?.fonts) throw new Error('font_unsupported');
      const key = `${item.id}:${item.weight || 400}:${item.hash}`;
      if (faces.has(key)) return faces.get(key);
      let face;
      await cleanup;
      check();
      const saved = await cache.get(key).catch(() => null);
      check();
      if (saved) {
        try { face = await decode(item, saved, signal); }
        catch (err) { check(); await cache.delete(key).catch(() => {}); }
      }
      if (!face) {
        const blob = await request(item.url, {
          timeoutMs: 120000, signal, dedupe: false, minBytes: item.bytes,
          mirrors: buildJsDelivrMirrors,
          onProgress: (loaded) => onProgress(loaded, item.bytes),
          validateBlob: async (value) => { face = await decode(item, await value.arrayBuffer(), signal); },
        });
        check();
        // 请求实现必须完成字体校验后才可返回，测试替身亦遵守此契约。
        if (!face) face = await decode(item, await blob.arrayBuffer(), signal);
        const buffer = await blob.arrayBuffer();
        check();
        await cache.put(key, buffer).catch(() => false);
      }
      check();
      faces.set(key, face);
      return face;
  }
  return {
    async load(item, { signal, onProgress = () => {} } = {}) {
      if (item.format === 'css') {
        await cleanup;
        assertActive(signal);
        return webFonts.load(item, { signal });
      }
      const epoch = generation;
      const check = () => { assertActive(signal); if (epoch !== generation) throw new Error('font_cache_cleared'); };
      const variants = item.variants?.length ? item.variants.map(v => ({ ...item, ...v, variants: undefined })) : [item];
      const total = variants.reduce((sum, v) => sum + v.bytes, 0);
      const ready = [];
      let completed = 0;
      for (const variant of variants) {
        check();
        ready.push(await loadVariant(variant, { signal,
          onProgress: (loaded) => onProgress(completed + Math.min(loaded, variant.bytes), total),
        }));
        check();
        completed += variant.bytes;
        onProgress(completed, total);
      }
      check();
      // 全部字重就绪后统一注册，避免切换途中只显示一部分字重。
      for (const face of ready) host.document.fonts.add(face);
      return ready[0];
    },
    async clear() { generation++; return cache.clear(); },
    dispose() {
      disposed = true;
      webFonts.dispose();
      for (const face of faces.values()) host.document.fonts.delete(face);
      faces.clear();
    },
  };
}
