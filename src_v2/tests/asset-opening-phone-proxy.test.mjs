import test from 'node:test';
import assert from 'node:assert/strict';
import { createMusicSource } from '../packages/regex-opening/ui/music-source.js';
import { buildGithubAssetUrls } from '../shared/utils/github-assets.js';

function setup() {
  const audio = new EventTarget();
  audio.error = { code: 2 };
  const cleanup = [];
  const disposables = {
    listen(target, type, fn) { target.addEventListener(type, fn); cleanup.push(() => target.removeEventListener(type, fn)); },
    add(fn) { cleanup.push(fn); },
  };
  let active = true;
  let resumed = 0;
  let failed = 0;
  const source = createMusicSource(audio, disposables, {
    shouldPlay: () => active,
    resume: () => resumed++,
    onFailed: () => failed++,
  });
  return { audio, source, stop: () => { active = false; }, counts: () => ({ resumed, failed }), dispose: () => cleanup.forEach(fn => fn()) };
}

test('开场音乐逐源切换，保留编码文件名并最终尝试 raw', () => {
  const env = setup();
  try {
    const url = 'https://cdn.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/opening-music/%E7%A2%8E%E8%8A%B1.mp3';
    const urls = buildGithubAssetUrls(url);
    env.source.setSource(url);
    assert.equal(env.audio.src, urls[0]);
    for (let i = 1; i < urls.length; i++) {
      env.audio.dispatchEvent(new Event('error'));
      assert.equal(env.audio.src, urls[i]);
    }
    assert.match(env.audio.src, /^https:\/\/raw\.githubusercontent\.com\//);
    env.audio.dispatchEvent(new Event('error'));
    assert.deepEqual(env.counts(), { resumed: urls.length - 1, failed: 1 });
    assert.equal(env.source.isFailed(), true);
    env.source.setSource(url);
    assert.equal(env.source.isFailed(), false);
    assert.equal(env.audio.src, urls[0]);
  } finally { env.dispose(); }
});

test('停止或卸载后不会推进音乐源或自行恢复播放', () => {
  const env = setup();
  env.source.setSource('opening-music/test.mp3');
  const first = env.audio.src;
  env.stop();
  env.audio.dispatchEvent(new Event('error'));
  assert.equal(env.audio.src, first);
  assert.equal(env.counts().resumed, 0);
  env.dispose();
  env.audio.dispatchEvent(new Event('error'));
  assert.equal(env.counts().resumed, 0);
});

test('音乐请求超时才推进备用源，canplay 后停止倒计时', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const env = setup();
  try {
    env.source.setSource('opening-music/test.mp3');
    const first = env.audio.src;
    env.source.watch();
    t.mock.timers.tick(6999);
    assert.equal(env.audio.src, first);
    t.mock.timers.tick(1);
    assert.notEqual(env.audio.src, first);
    const recovered = env.audio.src;
    env.audio.dispatchEvent(new Event('canplay'));
    t.mock.timers.tick(14000);
    assert.equal(env.audio.src, recovered);
    assert.equal(env.counts().resumed, 1);
  } finally { env.dispose(); }
});
