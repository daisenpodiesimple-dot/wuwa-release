/**
 * @file github-assets.js
 * @description GitHub 静态素材统一代理地址清单；保持仓库、版本及路径，官方 Raw 最后兜底。
 */

import { createGithubAssetRouter } from './github-asset-routing.js';

const OWN_REPO = 'daisenpodiesimple-dot/wuwa-release';
const PROXY_HOSTS = new Set(['gh-proxy.com', 'hk.gh-proxy.com', 'gh-proxy.org', 'ghfast.top', 'api.gitproxy.dev']);
const CDN_HOSTS = new Set(['testingcf.jsdelivr.net', 'fastly.jsdelivr.net', 'cdn.jsdelivr.net', 'gcore.jsdelivr.net', 'cdn.jsdmirror.cn', 'cdn.jsdmirror.com']);
const rawUrl = ({ repo, ref, path }) => `https://raw.githubusercontent.com/${repo}/${ref}/${path}`;

/** 同服务别名不重复排队；只收录已验证 CORS 和文件内容的线路。 */
export const GITHUB_ASSET_PROVIDERS = Object.freeze([
  { name: 'testingcf', build: (asset) => `https://testingcf.jsdelivr.net/gh/${asset.repo}@${asset.ref}/${asset.path}` },
  { name: 'gh-proxy', build: (asset) => `https://gh-proxy.com/${rawUrl(asset)}` },
  { name: 'ghfast', build: (asset) => `https://ghfast.top/${rawUrl(asset)}` },
  { name: 'gitproxy', build: (asset) => `https://api.gitproxy.dev/${rawUrl(asset)}` },
  { name: 'jsdmirror', build: (asset) => `https://cdn.jsdmirror.cn/gh/${asset.repo}@${asset.ref}/${asset.path}` },
  { name: 'raw', build: rawUrl },
]);

const assetRouter = createGithubAssetRouter(GITHUB_ASSET_PROVIDERS);

/** 当前可用的优选顺序；测速在后台运行，不延迟业务请求。 */
export function getGithubAssetProviders() {
  void assetRouter.ensure().catch(() => {});
  return assetRouter.ordered();
}

export function ensureGithubAssetRouting(options = {}) { return assetRouter.ensure(options); }

/** 只在当前主线路的三张不同素材短期失败时重测，同图重复失败不会放大。 */
export function reportGithubAssetResult(url, ok) {
  const asset = parseGithubAssetUrl(url);
  if (!asset) return;
  const bare = String(url).split(/[?#]/, 1)[0];
  const provider = GITHUB_ASSET_PROVIDERS.find(({ build }) => build(asset) === bare);
  if (provider) assetRouter.report(provider.name, `${asset.repo}@${asset.ref}/${asset.path}`, Boolean(ok));
}

/** 解析已知 GitHub CDN/Raw/代理地址；外链、上传图片保持原样。 */
export function parseGithubAssetUrl(input) {
  let value = String(input || '').trim();
  if (!value || /^(?:data:|blob:)/i.test(value)) return null;
  if (!/^[a-z][a-z\d+.-]*:/i.test(value) && !value.startsWith('//')) {
    const path = value.replace(/^(?:\.\/|\/)+/, '');
    if (!path || path.split('/').includes('..')) return null;
    const match = path.match(/^([^?#]+)([?#].*)?$/);
    if (!match) return null;
    return { repo: OWN_REPO, ref: 'main', path: match[1], suffix: match[2] || '' };
  }
  let url;
  try { url = new URL(value); } catch { return null; }
  if (!/^https?:$/.test(url.protocol) || url.username || url.password) return null;
  if (PROXY_HOSTS.has(url.hostname)) {
    try { url = new URL(url.pathname.slice(1) + url.search + url.hash); } catch { return null; }
    if (url.username || url.password) return null;
  }
  let match;
  if (url.hostname === 'raw.githubusercontent.com') {
    match = url.pathname.match(/^\/([^/]+\/[^/]+)\/([^/]+)\/(.+)$/);
  } else if (CDN_HOSTS.has(url.hostname)) {
    match = url.pathname.match(/^\/gh\/([^/]+\/[^/@]+)@([^/]+)\/(.+)$/);
  }
  if (!match) return null;
  // 带凭据的地址只保留原请求，不分发给公共代理。
  if ([...url.searchParams.keys()].some((key) => /token|authorization|signature|credential/i.test(key))) return null;
  return { repo: match[1], ref: match[2], path: match[3], suffix: url.search + url.hash };
}

/** 返回去重后的完整链；不把任意第三方地址改写成 GitHub 请求。 */
export function buildGithubAssetUrls(input) {
  const original = String(input || '').trim();
  if (!original) return [];
  const asset = parseGithubAssetUrl(original);
  if (!asset) return [original];
  return [...new Set(getGithubAssetProviders().map(({ build }) => build(asset) + asset.suffix))];
}
