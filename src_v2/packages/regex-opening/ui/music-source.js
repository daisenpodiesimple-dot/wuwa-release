/** 开场音乐逐源恢复；只在用户仍希望播放时重试。 */
import { buildGithubAssetUrls } from '../../../shared/utils/github-assets.js';

export function createMusicSource(audio, disposables, options) {
  let urls = [];
  let index = 0;
  let timer = null;
  let disposed = false;
  let failed = false;
  const clear = () => { clearTimeout(timer); timer = null; };
  function watch() {
    clear();
    if (!disposed && !failed && options.shouldPlay()) timer = setTimeout(advance, 7000);
  }
  function advance() {
    clear();
    if (disposed || failed || !options.shouldPlay()) return;
    if (++index >= urls.length) {
      failed = true;
      options.onFailed?.();
      return;
    }
    audio.src = urls[index];
    watch();
    options.resume();
  }
  function setSource(url) {
    clear();
    urls = buildGithubAssetUrls(url);
    index = 0;
    failed = false;
    audio.src = urls[0] || url;
  }
  disposables.listen(audio, 'error', () => { if (audio.error) advance(); });
  disposables.listen(audio, 'canplay', clear);
  disposables.listen(audio, 'playing', clear);
  disposables.listen(audio, 'pause', () => { if (!options.shouldPlay()) clear(); });
  disposables.listen(audio, 'waiting', watch);
  disposables.add(() => { disposed = true; clear(); });
  return { setSource, watch, cancel: clear, isFailed: () => failed };
}
