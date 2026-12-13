/**
 * @file font-web-loader.js
 * @description 思源网页字体样式按需挂载，字形分片由浏览器加载与缓存。
 */
export function createWebFontLoader(host) {
  const links = new Set();
  const loaded = new Map();
  const pending = new Set();
  let disposed = false;
  const check = (signal) => { if (disposed || signal?.aborted) throw new Error('font_cancelled'); };
  const remove = (link) => { link.remove(); links.delete(link); };
  function wait(promise, signal) {
    return new Promise((resolve, reject) => {
      const abort = () => finish(reject, new Error('font_cancelled'));
      const timer = setTimeout(() => finish(reject, new Error('font_timeout')), 20000);
      const finish = (fn, value) => {
        clearTimeout(timer); pending.delete(abort);
        signal?.removeEventListener('abort', abort); fn(value);
      };
      pending.add(abort);
      signal?.addEventListener('abort', abort, { once: true });
      promise.then(value => finish(resolve, value), error => finish(reject, error));
      if (signal?.aborted) abort();
    });
  }
  async function attach(url, signal) {
    check(signal);
    const link = host.document.createElement('link');
    link.rel = 'stylesheet'; link.href = url;
    links.add(link);
    let loadHandler, errorHandler;
    try {
      await wait(new Promise((resolve, reject) => {
        loadHandler = resolve; errorHandler = () => reject(new Error('font_stylesheet'));
        link.addEventListener('load', loadHandler, { once: true });
        link.addEventListener('error', errorHandler, { once: true });
        host.document.head.appendChild(link);
      }), signal);
      check(signal);
      return link;
    } catch (err) { remove(link); throw err; }
    finally { link.removeEventListener('load', loadHandler); link.removeEventListener('error', errorHandler); }
  }
  return {
    async load(item, { signal } = {}) {
      check(signal);
      if (loaded.has(item.url)) return loaded.get(item.url);
      const sources = [...new Set([item.url, item.url.replace('fonts.loli.net', 'fonts.googleapis.com')])];
      let lastError;
      for (const url of sources) {
        let link;
        try {
          link = await attach(url, signal);
          const faces = await wait(host.document.fonts.load(`400 16px "${item.family}"`, '中文Aa'), signal);
          check(signal);
          if (!faces.length) throw new Error('font_missing');
          loaded.set(item.url, link);
          return link;
        } catch (err) {
          if (link) remove(link);
          check(signal);
          lastError = err;
        }
      }
      throw lastError;
    },
    dispose() {
      disposed = true;
      for (const abort of [...pending]) abort();
      for (const link of links) link.remove();
      links.clear(); loaded.clear();
    },
  };
}
