import test from 'node:test';
import assert from 'node:assert/strict';
import { renderAvatarHtml, renderRichTextWithEmojis } from '../packages/terminal/ui/kit/avatar-media.js';

test('头像和内联表情在生成HTML前选择线路，同时保留原始缓存键', () => {
  const previousStorage = globalThis.localStorage;
  const source = 'https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/Avatars/test.webp';
  globalThis.localStorage = { getItem: (key) => key === 'wuwa.asset.routes.v1' ? JSON.stringify({
    at: Date.now(), names: ['gh-proxy', 'gitproxy', 'ghfast', 'testingcf', 'jsdmirror', 'raw'],
  }) : null };
  try {
    const avatar = renderAvatarHtml({ src: source, name: '测试' });
    const emoji = renderRichTextWithEmojis('[表情: 测试]', { resolveEmoji: () => ({ src: source }) });
    for (const html of [avatar, emoji]) {
      assert.match(html, / src="https:\/\/gh-proxy\.com\//);
      assert.ok(html.includes(`data-orig-src="${source}"`));
    }
    assert.match(renderAvatarHtml({ src: 'blob:cached-image' }), / src="blob:cached-image"/);
    assert.match(renderAvatarHtml({ src: 'https://example.test/photo.webp' }), / src="https:\/\/example\.test\/photo.webp"/);
  } finally { globalThis.localStorage = previousStorage; }
});
