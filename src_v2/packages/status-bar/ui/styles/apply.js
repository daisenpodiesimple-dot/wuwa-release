/**
 * @file styles/apply.js
 * @description Constructable Stylesheets 共享注入工具（纯 JS，不含 .css 导入以兼容 Node ESM 单测环境）
 */

/** @type {WeakMap<Function, Map<string, CSSStyleSheet>>} */
const sheetCacheByCtor = new WeakMap();

/**
 * 优先复用模块级缓存的 `CSSStyleSheet` 并赋值给 `shadowRoot.adoptedStyleSheets`，
 * 跨宿主/不支持 Constructable Stylesheets 时自动回退为注入 `<style>` 元素。
 * @param {ShadowRoot | Element | null | undefined} shadowRoot
 * @param {string} cssText
 * @param {string} [cacheKey='default']
 * @returns {boolean}
 */
export function applyShadowStyles(shadowRoot, cssText, cacheKey = 'default') {
  if (!shadowRoot) return false;
  const text = String(cssText || '');
  if (!text) return false;

  const doc = shadowRoot.ownerDocument || (typeof document !== 'undefined' ? document : null);
  const view = doc?.defaultView;
  const SheetCtor = view?.CSSStyleSheet || (typeof CSSStyleSheet === 'function' ? CSSStyleSheet : null);

  if (SheetCtor && 'adoptedStyleSheets' in shadowRoot) {
    try {
      let cacheMap = sheetCacheByCtor.get(SheetCtor);
      if (!cacheMap) {
        cacheMap = new Map();
        sheetCacheByCtor.set(SheetCtor, cacheMap);
      }
      const key = `${cacheKey}:${text.length}`;
      let sheet = cacheMap.get(key);
      if (!sheet) {
        sheet = new SheetCtor();
        sheet.replaceSync(text);
        cacheMap.set(key, sheet);
      }
      const prev = Array.isArray(shadowRoot.adoptedStyleSheets) ? shadowRoot.adoptedStyleSheets : [];
      if (!prev.includes(sheet)) {
        shadowRoot.adoptedStyleSheets = [...prev, sheet];
      }
      return true;
    } catch {
      // 回退至 <style> 节点注入
    }
  }

  if (!doc) return false;
  const styleEl = doc.createElement('style');
  if (cacheKey) styleEl.setAttribute('data-ww-style-key', String(cacheKey));
  styleEl.textContent = text;
  if (shadowRoot.firstChild) shadowRoot.insertBefore(styleEl, shadowRoot.firstChild);
  else shadowRoot.appendChild(styleEl);
  return true;
}
