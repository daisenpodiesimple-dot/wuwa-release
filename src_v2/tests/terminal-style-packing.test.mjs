import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { createAssetMinifyPlugin } from '../tools/build-minify-plugin.mjs';

test('全部终端样式提取高频片段后与原压缩结果逐字一致', async () => {
  const resolveDir = fileURLToPath(new URL('../packages/terminal/ui/styles/', import.meta.url));
  const names = (await fs.readdir(resolveDir)).filter(name => name.endsWith('.css'));
  assert.ok(names.includes('chat-appearance.css') && names.includes('wechat-nav.css'));
  const contents = names.map((name, i) => `export {default as style${i}} from './${name}';`).join('\n');
  const result = await esbuild.build({
    stdin: { contents, resolveDir },
    write: false, format: 'esm', bundle: true, minify: true, plugins: [createAssetMinifyPlugin()],
  });
  const compiled = await import('data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].text).toString('base64'));
  for (const [i, name] of names.entries()) {
    const raw = await fs.readFile(path.join(resolveDir, name), 'utf8');
    const expected = await esbuild.transform(raw, { loader: 'css', minify: true, charset: 'utf8', legalComments: 'none' });
    assert.equal(compiled['style' + i], expected.code.trim(), name);
  }
});
