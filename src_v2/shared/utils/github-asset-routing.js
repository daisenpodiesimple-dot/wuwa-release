/**
 * @file github-asset-routing.js
 * @description 小图和中图完整加载测速；共享短期结果，后台运行且保留官方 Raw 兜底。
 */
import { getHostWindow } from '../bridge/host.js';
import { validateImageSource } from './image-validation.js';

const CACHE_KEY = 'wuwa.asset.routes.v1';
const LEASE_KEY = 'wuwa.asset.routes.probing.v1';
const TTL_MS = 6 * 60 * 60 * 1000;
const SAMPLES = ['TerminalIcons/shell_credit.svg', 'OpeningLogos/RoverMale.webp'];

/** 工厂用于隔离测试；正式运行只创建一份模块实例。 */
export function createGithubAssetRouter(providers, options = {}) {
  const now = options.now || Date.now;
  const getStorage = () => {
    try { return options.storage || getHostWindow()?.localStorage; } catch { return null; }
  };
  const read = (key) => { try { return JSON.parse(getStorage()?.getItem(key) || 'null'); } catch { return null; } };
  const write = (key, value) => { try { getStorage()?.setItem(key, JSON.stringify(value)); } catch { /* storage optional */ } };
  let inflight = null, retryAfter = 0, memoryCache = null, feedbackAfter = 0;
  const failures = new Map();
  const fresh = () => {
    return [read(CACHE_KEY), memoryCache].filter((cache) => cache && Number.isFinite(cache.at) && now() >= cache.at && now() - cache.at < (cache.failed ? 60000 : TTL_MS) &&
      Array.isArray(cache.names) && cache.names.length === providers.length && new Set(cache.names).size === providers.length &&
      cache.names.every((name) => providers.some((p) => p.name === name))).sort((a, b) => b.at - a.at)[0] || null;
  };
  const ordered = () => {
    const names = fresh()?.names || providers.map((p) => p.name);
    return [...providers].sort((a, b) => a.name === 'raw' ? 1 : b.name === 'raw' ? -1 : names.indexOf(a.name) - names.indexOf(b.name));
  };
  const ensure = (request = {}) => {
    if (inflight) return inflight;
    if (request.force && now() >= feedbackAfter) {
      if (fresh() && now() - fresh().at < 60000) return Promise.resolve(ordered());
      memoryCache = null; retryAfter = 0; feedbackAfter = now() + 60000;
      try { getStorage()?.removeItem(CACHE_KEY); } catch { /* storage optional */ }
    }
    if (fresh() || now() < retryAfter) return Promise.resolve(ordered());
    const host = getHostWindow();
    // Node 及无图片解码能力的环境不发起网络请求。
    if (!options.probe && (typeof window === 'undefined' || !host?.document || typeof host.Image !== 'function')) return Promise.resolve(ordered());
    const lease = read(LEASE_KEY);
    if (lease && Number.isFinite(lease.until) && lease.until > now() && lease.until <= now() + 60000) return Promise.resolve(ordered());
    const owner = `${now()}-${Math.random()}`;
    write(LEASE_KEY, { owner, until: now() + 60000 });
    const probe = options.probe || ((url) => validateImageSource(url, { timeoutMs: 6000 }));
    inflight = (async () => {
      const rows = providers.filter((p) => p.name !== 'raw').map((provider, index) => ({ provider, index, success: 0, elapsed: 0 }));
      let cursor = 0;
      const worker = async () => {
        while (cursor < rows.length) {
          const row = rows[cursor++];
          for (const path of SAMPLES) {
            const start = now();
            try {
              if (await probe(row.provider.build({ repo: 'daisenpodiesimple-dot/wuwa-release', ref: 'main', path }))) {
                row.success++; row.elapsed += Math.max(0, now() - start);
              }
            } catch { /* failed samples remain below successful candidates */ }
          }
        }
      };
      await Promise.all([worker(), worker()]);
      if (rows.some((row) => row.success === SAMPLES.length)) {
        rows.sort((a, b) => b.success - a.success || a.elapsed / Math.max(1, a.success) - b.elapsed / Math.max(1, b.success) || a.index - b.index);
        const names = rows.map((row) => row.provider.name).concat(providers.filter((p) => p.name === 'raw').map((p) => p.name));
        memoryCache = { at: now(), names }; write(CACHE_KEY, memoryCache);
      } else {
        retryAfter = now() + 60000;
        memoryCache = { at: now(), names: providers.map((p) => p.name), failed: true }; write(CACHE_KEY, memoryCache);
      }
      return ordered();
    })().finally(() => {
      inflight = null;
      if (read(LEASE_KEY)?.owner === owner) try { getStorage()?.removeItem(LEASE_KEY); } catch { /* ignore */ }
    });
    return inflight;
  };
  const report = (name, resource, ok) => {
    if (ok) { failures.delete(name); return; }
    if (name !== ordered()[0]?.name || now() < feedbackAfter) return;
    const entry = failures.get(name);
    const current = entry && now() - entry.at < 60000 ? entry : { at: now(), resources: new Set() };
    current.resources.add(resource); failures.set(name, current);
    if (current.resources.size >= 3) { failures.clear(); void ensure({ force: true }).catch(() => {}); }
  };
  return { ordered, ensure, report };
}
