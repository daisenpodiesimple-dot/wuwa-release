/**
 * @file font-settings-ui.js
 * @description 通用设置字体选择、下载进度、重试与取消过期切换。
 */
import { getHostDoc, getHostWin } from '../core/host-env.js';
import { readStorageJson, writeStorageJson } from '../../../shared/bridge/host.js';
import { TERMINAL_FONTS, SYSTEM_FONT_STACK } from '../data/terminal-fonts.js';
import { createFontLoader } from '../core/font-loader.js';

const PREF_KEY = 'wuwa.terminal.font.v1';

export function bindFontSettings(disposables, { doc = getHostDoc(), loader = createFontLoader(), read = () => readStorageJson(PREF_KEY, 'system'), write = (id) => writeStorageJson(PREF_KEY, id) } = {}) {
  const panel = doc.querySelector('#fx-main-panel');
  const selectEl = doc.querySelector('#fx-cfg-font');
  // 设置页按需挂载；启动时没有控件也必须恢复已选字体。
  const select = selectEl || { value: 'system' };
  const progress = doc.querySelector('#fx-font-progress') || {};
  const status = doc.querySelector('#fx-font-status') || {};
  const retryEl = doc.querySelector('#fx-font-retry');
  const clearEl = doc.querySelector('#fx-font-clear');
  const download = doc.querySelector('#fx-font-download') || {};
  const cacheStatus = doc.querySelector('#fx-font-cache-status') || {};
  const retry = retryEl || {}, clear = clearEl || {};
  if (!panel) { loader.dispose(); return { reset() {} }; }
  let active = true, revision = 0, controller = null;
  const fontHosts = () => [panel, panel.parentElement, doc.querySelector?.('#fx-floating-ball'), doc.querySelector?.('#cg-viewer')];
  const setFont = (family) => {
    const value = family ? `"${family}", ${SYSTEM_FONT_STACK}` : SYSTEM_FONT_STACK;
    for (const host of fontHosts()) host?.style?.setProperty?.('--fx-ui-font', value);
  };
  const saved = read();
  select.value = TERMINAL_FONTS.some((f) => f.id === saved) ? saved : 'system';
  setFont('');

  async function apply({ persist = true } = {}) {
    const seq = ++revision;
    controller?.abort();
    controller = new (getHostWin().AbortController || AbortController)();
    const signal = controller.signal;
    const item = TERMINAL_FONTS.find((f) => f.id === select.value) || TERMINAL_FONTS[0];
    const isCurrent = () => active && seq === revision;
    retry.hidden = true;
    download.hidden = false;
    clear.disabled = true;
    progress.hidden = true;
    status.textContent = '';
    let saveFailed = false;
    try { saveFailed = persist && write(item.id) === false; } catch { saveFailed = true; }
    const saveNote = saveFailed ? '当前浏览器未能保存字体选择。' : '';
    const withSaveNote = (text) => [text, saveNote].filter(Boolean).join(' ');
    status.textContent = saveNote;
    if (!item.url) { setFont(''); clear.disabled = false; download.hidden = !saveNote; return; }
    status.textContent = withSaveNote('正在加载…');
    try {
      await loader.load(item, { signal, onProgress(loaded, total) {
        if (!isCurrent()) return;
        progress.hidden = false;
        progress.max = total;
        progress.value = Math.min(loaded, total);
        status.textContent = withSaveNote(loaded >= total ? '正在应用…' : `正在下载… ${(loaded / 1000000).toFixed(1)} / ${(total / 1000000).toFixed(1)} MB`);
      } });
      if (!isCurrent()) return;
      setFont(item.family);
      clear.disabled = false;
      progress.hidden = true;
      status.textContent = saveNote;
      download.hidden = !saveNote;
    } catch {
      if (!isCurrent()) return;
      progress.hidden = true;
      status.textContent = withSaveNote('字体加载失败，请重试。');
      retry.hidden = false;
      clear.disabled = false;
    }
  }
  disposables.listen(selectEl, 'change', () => void apply());
  disposables.listen(retryEl, 'click', () => void apply());
  disposables.listen(clearEl, 'click', async () => {
    const seq = revision;
    clear.disabled = true;
    try {
      const ok = await loader.clear();
      if (active && seq === revision) cacheStatus.textContent = ok ? '字体缓存已清除。' : '未能清除字体缓存，请重试。';
    } catch { if (active && seq === revision) cacheStatus.textContent = '未能清除字体缓存，请重试。'; }
    finally { if (active && seq === revision) clear.disabled = false; }
  });
  disposables.add(() => {
    active = false; revision++; controller?.abort();
    for (const host of fontHosts()) host?.style?.removeProperty?.('--fx-ui-font');
    loader.dispose();
  });
  void apply({ persist: false });
  return { reset() { select.value = 'system'; return apply(); } };
}
