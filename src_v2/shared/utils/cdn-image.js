/**
 * @file cdn-image.js
 * @description 静态图片多 CDN 镜像回退、递增退避重试、有限超时保护与背景图预加载工具
 */

import { getHostWindow } from '../bridge/host.js';
import { ALLOWED_GLOBAL_KEYS } from '../contracts/registry.js';
import { asElement, isImgElement } from './dom.js';
import { GITHUB_ASSET_PROVIDERS, getGithubAssetProviders, parseGithubAssetUrl, reportGithubAssetResult } from './github-assets.js';
import { validateImageBlob, validateImageSource } from './image-validation.js';

export const CDN_MIRRORS = GITHUB_ASSET_PROVIDERS.map(({ name, build }) => ({
  name,
  build: (path) => { const asset = parseGithubAssetUrl(path); return asset ? build(asset) + asset.suffix : path; },
}));

const DEFAULT_TIMEOUT_MS = 12000;
const DEFAULT_BACKOFF_BASE_MS = 350;
const BROKEN_SIM_PREFIX = 'data:image/webp;base64,BROKEN';
const bgUrlCache = new Map();
const bgInflight = new Map();
let bgCacheEpoch = 0;
const imgTrackers = new WeakMap();
const isBrokenSimUrl = (url) => typeof url === 'string' && url.startsWith(BROKEN_SIM_PREFIX);

function readFlag(name) {
  if (typeof globalThis !== 'undefined' && globalThis[name] !== undefined) return globalThis[name];
  try { return getHostWindow()?.[name]; } catch { return undefined; }
}
function isMirrorBroken(idx, name) {
  const sim = readFlag(ALLOWED_GLOBAL_KEYS.WUWA_SIMULATE_BROKEN_CDN);
  if (!sim) return false;
  if (sim === true || sim === 'all' || sim === Infinity) return true;
  if (typeof sim === 'number') return idx < sim;
  if (typeof sim === 'string') { const n = Number(sim.trim()); return sim.trim() !== '' && Number.isFinite(n) ? idx < n : sim.trim() === name; }
  if (Array.isArray(sim)) return sim.includes(idx) || sim.includes(name);
  if (typeof sim === 'object') return Boolean(sim.all || sim.broken === true || (Number.isFinite(sim.failCount) && idx < sim.failCount) || sim.mirrors?.includes(name) || sim.mirrors?.includes(idx));
  return false;
}

function normalizeRelPath(input) {
  const raw = String(input || '').trim();
  if (!raw || /^(?:data:|blob:)/i.test(raw)) return raw;
  const asset = parseGithubAssetUrl(raw);
  if (asset) return raw;
  return /^https?:\/\//i.test(raw) ? raw : raw.replace(/^(?:\.\/|\/)+/, '');
}
function appendCacheBust(url, cacheBust) {
  const token = cacheBust && !/^(?:data:|blob:)/i.test(url) ? String(cacheBust).trim() : '';
  if (!token) return url;
  const [base, hash] = url.split('#', 2);
  return `${base}${base.includes('?') ? '&' : '?'}${token.includes('=') ? token : `_r=${encodeURIComponent(token)}`}${hash === undefined ? '' : `#${hash}`}`;
}
/** 解析静态资源最终 URL（支持本地相对路径覆写与 统一多源 镜像索引） */
export function resolveAssetUrl(relPath, mirrorIdx = 0, cacheBust = '') {
  const norm = normalizeRelPath(relPath);
  if (!norm) return '';
  if (/^(?:data:|blob:)/i.test(norm) || (/^https?:\/\//i.test(norm) && !parseGithubAssetUrl(norm))) return appendCacheBust(norm, cacheBust);
  const mirrors = getGithubAssetProviders();
  const idx = Math.max(0, Math.min(mirrors.length - 1, Number(mirrorIdx) || 0));
  if (isMirrorBroken(idx, mirrors[idx].name)) return `${BROKEN_SIM_PREFIX}#${idx}_${cacheBust || 0}`;
  const overrideBase = readFlag(ALLOWED_GLOBAL_KEYS.WUWA_ASSET_BASE_OVERRIDE);
  if (typeof overrideBase === 'string' && overrideBase.trim()) {
    const base = overrideBase.trim().replace(/\/+$/, '');
    const asset = parseGithubAssetUrl(norm);
    const localPath = asset ? asset.path + asset.suffix : norm;
    return appendCacheBust(base === '.' ? `./${localPath}` : `${base}/${localPath}`, cacheBust);
  }
  const asset = parseGithubAssetUrl(norm);
  return appendCacheBust(asset ? mirrors[idx].build(asset) + asset.suffix : norm, cacheBust);
}
/** 构建资源的完整镜像回退 URL 列表 */
export function buildAssetFallbackChain(relPath) {
  const norm = normalizeRelPath(relPath);
  if (!norm) return [];
  if (/^(?:data:|blob:)/i.test(norm) || (/^https?:\/\//i.test(norm) && !parseGithubAssetUrl(norm))) return [norm];
  const overrideBase = readFlag(ALLOWED_GLOBAL_KEYS.WUWA_ASSET_BASE_OVERRIDE);
  if (typeof overrideBase === 'string' && overrideBase.trim() && !readFlag(ALLOWED_GLOBAL_KEYS.WUWA_SIMULATE_BROKEN_CDN)) return [resolveAssetUrl(norm, 0)];
  return CDN_MIRRORS.map((_, idx) => resolveAssetUrl(norm, idx));
}
function getImageRelPath(imgEl) {
  const explicit = imgEl.getAttribute('data-asset-path') || imgEl.dataset?.assetPath;
  if (explicit) return explicit;
  const orig = imgEl.dataset?.origSrc || imgEl.getAttribute('src') || '';
  if (!orig || isBrokenSimUrl(orig)) return '';
  const rel = normalizeRelPath(orig);
  const overrideBase = readFlag(ALLOWED_GLOBAL_KEYS.WUWA_ASSET_BASE_OVERRIDE);
  if (typeof overrideBase === 'string' && overrideBase.trim()) {
    const base = overrideBase.trim().replace(/\/+$/, '') + '/';
    if (rel.startsWith(base)) return rel.slice(base.length);
  }
  return rel;
}
function clearImgTimers(imgEl) {
  const rec = imgTrackers.get(imgEl);
  if (!rec) return;
  if (rec.retryTimer) { clearTimeout(rec.retryTimer); rec.retryTimer = null; }
  if (rec.timeoutTimer) { clearTimeout(rec.timeoutTimer); rec.timeoutTimer = null; }
}
function ensureTracker(imgEl, guard = null) {
  let rec = imgTrackers.get(imgEl);
  if (!rec) { rec = { guard, retryTimer: null, timeoutTimer: null, internalSrc: '', chain: null, generation: 0 }; imgTrackers.set(imgEl, rec); }
  else if (guard && !rec.guard) rec.guard = guard;
  return rec;
}
function setImgState(imgEl, state, guard) {
  if (imgEl.dataset) imgEl.dataset.imgState = state;
  imgEl.classList?.toggle('is-img-broken', state === 'broken');
  guard?.onStateChange?.(imgEl, state);
}

function startWatchdog(imgEl, guard) {
  const rec = ensureTracker(imgEl, guard);
  if (rec.timeoutTimer) clearTimeout(rec.timeoutTimer);
  if (!guard || guard.disposed) return;
  rec.timeoutTimer = setTimeout(() => {
    rec.timeoutTimer = null;
    if (!guard.disposed && imgEl.isConnected && imgEl.dataset?.imgState === 'loading') advanceImageMirror(imgEl, guard);
  }, guard.timeoutMs ?? DEFAULT_TIMEOUT_MS);
}

function isLazyImg(imgEl) {
  return imgEl?.loading === 'lazy' || imgEl?.getAttribute?.('loading') === 'lazy';
}
function imageChain(imgEl, relPath, guard, reset = false) {
  const rec = ensureTracker(imgEl, guard);
  if (reset || !rec.chain) {
    const chain = buildAssetFallbackChain(relPath);
    const current = imgEl.getAttribute('src') || '';
    // 已发出的请求不打断；以实际当前源开头，后续候选保持本轮快照。
    rec.chain = !reset && chain.includes(current) ? [current, ...chain.filter((url) => url !== current)] : chain;
    imgEl.dataset.imgMirror = '0';
  }
  return rec.chain;
}
function applyMirrorUrl(imgEl, relPath, idx, guard) {
  if (isLazyImg(imgEl)) imgEl.loading = 'eager';
  startWatchdog(imgEl, guard);
  const nextUrl = imageChain(imgEl, relPath, guard)[idx];
  if (!nextUrl) { clearImgTimers(imgEl); setImgState(imgEl, 'broken', guard); return; }
  ensureTracker(imgEl, guard).internalSrc = nextUrl;
  imgEl.src = nextUrl;
}

function advanceImageMirror(imgEl, guard) {
  const tracker = ensureTracker(imgEl, guard);
  if (tracker.retryTimer) return;
  reportGithubAssetResult(imgEl.getAttribute('src') || '', false);
  clearImgTimers(imgEl);
  const relPath = getImageRelPath(imgEl);
  if (!relPath) { setImgState(imgEl, 'broken', guard); return; }
  const chain = imageChain(imgEl, relPath, guard);
  const nextIdx = (parseInt(imgEl.dataset?.imgMirror || '0', 10) || 0) + 1;
  if (nextIdx >= chain.length) { setImgState(imgEl, 'broken', guard); return; }
  imgEl.dataset.imgMirror = String(nextIdx);
  setImgState(imgEl, 'loading', guard);
  const delayMs = Math.min(3000, (guard?.backoffBaseMs ?? DEFAULT_BACKOFF_BASE_MS) * nextIdx);
  const generation = tracker.generation;
  tracker.retryTimer = setTimeout(() => {
    const rec = imgTrackers.get(imgEl);
    if (rec) rec.retryTimer = null;
    if (!guard?.disposed && imgEl.isConnected && rec?.generation === generation) applyMirrorUrl(imgEl, relPath, nextIdx, guard);
  }, delayMs);
}

/** 强制从主镜像重新加载单张图片 */
export function retrySingleImage(imgEl) {
  if (!isImgElement(imgEl)) return false;
  const relPath = getImageRelPath(imgEl);
  if (!relPath) return false;
  const guard = imgTrackers.get(imgEl)?.guard || null;
  clearImgTimers(imgEl);
  imageChain(imgEl, relPath, guard, true);
  imgEl.dataset.imgMirror = '0';
  setImgState(imgEl, 'loading', guard);
  applyMirrorUrl(imgEl, relPath, 0, guard);
  return true;
}

/** 批量重加载容器内所有已裂或失败的 <img> 元素 */
export function retryAllBrokenImages(rootEl) {
  if (!rootEl || typeof rootEl.querySelectorAll !== 'function') return 0;
  let count = 0;
  for (const img of rootEl.querySelectorAll('img')) {
    if (!isImgElement(img)) continue;
    const broken = img.dataset?.imgState === 'broken' || img.classList?.contains('is-img-broken') ||
      (img.complete && img.naturalWidth === 0 && Boolean(img.getAttribute('src')));
    if (broken && retrySingleImage(img)) count++;
  }
  return count;
}

/** 在根容器（含 ShadowRoot）挂载捕获阶段图片容错守卫与点击重试委托（零内联事件） */
export function attachImageRetryGuard(rootEl, disposables, options = {}) {
  if (!rootEl || !disposables) return null;
  const guard = {
    disposed: false,
    timeoutMs: Number.isFinite(options.timeoutMs) ? options.timeoutMs : DEFAULT_TIMEOUT_MS,
    backoffBaseMs: Number.isFinite(options.backoffBaseMs) ? options.backoffBaseMs : DEFAULT_BACKOFF_BASE_MS,
    onStateChange: typeof options.onStateChange === 'function' ? options.onStateChange : null,
  };
  const activeImgs = new Set();
  const LazyIoCtor = getHostWindow()?.IntersectionObserver || (typeof IntersectionObserver !== 'undefined' ? IntersectionObserver : null);
  const lazyIo = LazyIoCtor ? new LazyIoCtor((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const img = entry.target;
      lazyIo.unobserve(img);
      if (guard.disposed || !img.isConnected) continue;
      if (img.complete && img.naturalWidth > 0 && !isBrokenSimUrl(img.src)) { clearImgTimers(img); setImgState(img, 'loaded', guard); }
      else if (img.dataset?.imgState === 'loading') {
        if (img.complete && img.naturalWidth === 0) advanceImageMirror(img, guard);
        else startWatchdog(img, guard);
      }
    }
  }, { root: null, rootMargin: '160px 160px' }) : null;
  if (lazyIo) disposables.add(() => lazyIo.disconnect());
  const cleanupImg = (img) => {
    if (!isImgElement(img)) return;
    clearImgTimers(img);
    const rec = imgTrackers.get(img); if (rec) { rec.generation++; rec.chain = null; }
    activeImgs.delete(img);
    lazyIo?.unobserve(img);
  };
  const pruneDisconnectedImgs = () => {
    for (const img of activeImgs) {
      if (img.isConnected === false) cleanupImg(img);
    }
  };
  const inspectImg = (img) => {
    if (!isImgElement(img)) return;
    if (img.isConnected === false) {
      cleanupImg(img);
      return;
    }
    activeImgs.add(img);
    const rec = ensureTracker(img, guard);
    const srcAttr = img.getAttribute('src') || '';
    if (!srcAttr && !img.getAttribute('data-asset-path')) return;
    if (!img.dataset.origSrc && srcAttr && !isBrokenSimUrl(srcAttr)) img.dataset.origSrc = srcAttr;
    imageChain(img, getImageRelPath(img), guard);
    if (!srcAttr && rec.chain[0]) {
      rec.internalSrc = rec.chain[0];
      setImgState(img, 'loading', guard);
      img.src = rec.internalSrc;
      if (isLazyImg(img) && lazyIo) lazyIo.observe(img); else startWatchdog(img, guard);
      return;
    }
    if (img.complete) {
      if (img.naturalWidth > 0 && !isBrokenSimUrl(img.src)) { clearImgTimers(img); lazyIo?.unobserve(img); setImgState(img, 'loaded', guard); }
      else if (!isLazyImg(img) && img.dataset?.imgState !== 'broken' && !rec.retryTimer) advanceImageMirror(img, guard);
    } else if (isLazyImg(img)) {
      if (img.dataset?.imgState !== 'loading') setImgState(img, 'loading', guard);
      if (lazyIo) lazyIo.observe(img); else startWatchdog(img, guard);
    } else if (img.dataset?.imgState !== 'loading' || (!rec.timeoutTimer && !rec.retryTimer)) {
      setImgState(img, 'loading', guard); startWatchdog(img, guard);
    }
  };
  disposables.listen(rootEl, 'load', (e) => {
    if (!isImgElement(e.target)) return;
    if (e.target.complete === false || e.target.naturalWidth === 0) return;
    reportGithubAssetResult(e.target.getAttribute('src') || '', true);
    activeImgs.add(e.target); clearImgTimers(e.target); lazyIo?.unobserve(e.target);
    isBrokenSimUrl(e.target.src) ? advanceImageMirror(e.target, guard) : setImgState(e.target, 'loaded', guard);
  }, true);
  disposables.listen(rootEl, 'error', (e) => {
    if (!isImgElement(e.target) || e.target.complete === false || e.target.naturalWidth > 0) return;
    activeImgs.add(e.target); lazyIo?.unobserve(e.target); advanceImageMirror(e.target, guard);
  }, true);
  disposables.listen(rootEl, 'click', (e) => {
    const clicked = asElement(e.target);
    const trigger = clicked?.closest?.('[data-action="retry-img"]');
    if (!trigger) {
      if (isImgElement(clicked) && clicked.dataset?.imgState === 'broken') {
        e.preventDefault(); e.stopPropagation(); retrySingleImage(clicked);
      }
      return;
    }
    if (isImgElement(trigger)) { retrySingleImage(trigger); return; }
    const targetPath = trigger.getAttribute('data-retry-path');
    if (targetPath) { rootEl.querySelectorAll('img').forEach((img) => { if (isImgElement(img) && getImageRelPath(img) === targetPath) retrySingleImage(img); }); return; }
    const sibling = (trigger.closest('[data-img-box], .folio-hero, .cast-face, figure, .img-wrap') || trigger.parentElement)?.querySelector?.('img');
    isImgElement(sibling) ? retrySingleImage(sibling) : retryAllBrokenImages(rootEl);
  });
  const ObserverCtor = getHostWindow()?.MutationObserver || (typeof MutationObserver !== 'undefined' ? MutationObserver : null);
  if (ObserverCtor) {
    const observer = new ObserverCtor((records) => {
      let sawChildList = false;
      for (const r of records) {
        if (r.type === 'attributes' && isImgElement(r.target)) {
          if (r.attributeName === 'src' && (r.target.getAttribute('src') || '') === imgTrackers.get(r.target)?.internalSrc) continue;
          clearImgTimers(r.target);
          if (r.attributeName === 'src') {
            const source = r.target.getAttribute('src') || '';
            const rec = imgTrackers.get(r.target);
            if (rec) { rec.internalSrc = ''; rec.chain = null; rec.generation++; }
            // 业务复用图片节点时，以新资源开始一轮，不能沿用旧图地址。
            if (r.target.dataset) {
              r.target.dataset.origSrc = source;
              if (r.target.dataset.assetPath) r.target.dataset.assetPath = source;
            }
          } else {
            const rec = ensureTracker(r.target, guard);
            rec.chain = null; rec.generation++;
            const chain = imageChain(r.target, getImageRelPath(r.target), guard, true);
            if (chain[0]) { rec.internalSrc = chain[0]; r.target.src = chain[0]; }
          }
          if (r.target.dataset) { r.target.dataset.imgMirror = '0'; delete r.target.dataset.imgState; }
          inspectImg(r.target);
        } else if (r.type === 'childList') {
          sawChildList = true;
          r.removedNodes?.forEach((n) => {
            const el = asElement(n);
            if (!el) return;
            if (isImgElement(el)) cleanupImg(el);
            else el.querySelectorAll?.('img').forEach(cleanupImg);
          });
          r.addedNodes?.forEach((n) => {
            const el = asElement(n);
            if (!el) return;
            if (isImgElement(el)) inspectImg(el);
            else el.querySelectorAll?.('img').forEach(inspectImg);
          });
        }
      }
      if (sawChildList && activeImgs.size > 0) pruneDisconnectedImgs();
    });
    observer.observe(rootEl, { childList: true, subtree: true, attributes: true, attributeFilter: ['src', 'data-asset-path'] });
    disposables.add(() => observer.disconnect());
  }
  pruneDisconnectedImgs();
  rootEl.querySelectorAll?.('img').forEach(inspectImg);
  disposables.add(() => { guard.disposed = true; activeImgs.forEach(clearImgTimers); activeImgs.clear(); });
  return guard;
}

function probeBgCandidate(url, timeoutMs, options) {
  if (isBrokenSimUrl(url)) return Promise.reject(new Error('simulated_broken'));
  const fetchImpl = typeof options.fetchFn === 'function' ? options.fetchFn : null;
  const ImgCtor = !fetchImpl ? (getHostWindow()?.Image || (typeof Image !== 'undefined' ? Image : null)) : null;
  if (ImgCtor) return validateImageSource(url, { ImageCtor: ImgCtor, signal: options.signal, timeoutMs })
    .then((valid) => { if (!valid) throw new Error('image_failed'); return url; });
  const ctrl = !ImgCtor && typeof AbortController !== 'undefined' ? new AbortController() : null;
  return new Promise((resolve, reject) => {
    if (options.signal?.aborted) { reject(new Error('Aborted')); return; }
    let settled = false;
    const done = (ok, err) => {
      if (settled) return; settled = true; clearTimeout(timer);
      options.signal?.removeEventListener?.('abort', onAbort);
      ok ? resolve(url) : reject(err || new Error('probe_failed'));
    };
    const onAbort = () => { ctrl?.abort(); done(false, new Error('Aborted')); };
    const timer = setTimeout(() => { ctrl?.abort(); done(false, new Error('timeout')); }, timeoutMs);
    options.signal?.addEventListener?.('abort', onAbort, { once: true });
    const f = fetchImpl || (typeof fetch === 'function' ? fetch : null);
    if (!f) { done(false); return; }
    Promise.resolve(f(url, ctrl ? { signal: ctrl.signal } : {}))
      .then(async (res) => {
        if (!res || res.ok === false) { done(false, new Error(`http_${res?.status || 0}`)); return; }
        const valid = typeof res.blob === 'function' ? await validateImageBlob(await res.blob(), { signal: ctrl?.signal }) : true;
        done(valid);
      })
      .catch((err) => done(false, err));
  });
}

/** 预校验并加载可靠的背景图 URL（支持 统一多源 回退、有限超时与内存缓存） */
export async function loadReliableBgUrl(relPath, options = {}) {
  const norm = normalizeRelPath(relPath);
  if (!norm || /^(?:data:|blob:)/i.test(norm)) return norm;
  const hasSim = Boolean(readFlag(ALLOWED_GLOBAL_KEYS.WUWA_SIMULATE_BROKEN_CDN));
  if (!options.forceRefresh && !hasSim && bgUrlCache.has(norm)) return bgUrlCache.get(norm);
  const dedupeKey = hasSim || options.forceRefresh || options.signal ? '' : norm;
  if (dedupeKey && bgInflight.has(dedupeKey)) return bgInflight.get(dedupeKey);
  const epoch = bgCacheEpoch;
  const task = (async () => {
    const chain = buildAssetFallbackChain(norm), timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS, backoffMs = options.backoffBaseMs ?? 250;
    for (let i = 0; i < chain.length; i++) {
      if (options.signal?.aborted) return '';
      if (i > 0 && backoffMs > 0) {
        const ok = await new Promise((res) => { const onAb = () => { clearTimeout(t); res(false); }; const t = setTimeout(() => { options.signal?.removeEventListener?.('abort', onAb); res(true); }, Math.min(2500, backoffMs * i)); options.signal?.addEventListener?.('abort', onAb, { once: true }); });
        if (!ok) return '';
      }
      if (!chain[i] || isBrokenSimUrl(chain[i])) continue;
      try {
        const working = await probeBgCandidate(chain[i], timeoutMs, options);
        reportGithubAssetResult(chain[i], true);
        if (epoch === bgCacheEpoch && !hasSim && working) bgUrlCache.set(norm, working);
        return working;
      } catch { if (!options.signal?.aborted) reportGithubAssetResult(chain[i], false); }
    }
    return '';
  })();
  if (!dedupeKey) return task;
  bgInflight.set(dedupeKey, task);
  try { return await task; } finally { if (bgInflight.get(dedupeKey) === task) bgInflight.delete(dedupeKey); }
}

/** 清空背景图 URL 内存缓存 */
export function clearBgUrlCache() { bgCacheEpoch += 1; bgUrlCache.clear(); bgInflight.clear(); }
