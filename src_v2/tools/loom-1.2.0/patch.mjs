import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';

// Digests cover the decoded engine, independent of gzip settings and wrapper metadata.
const original = '13ac3ad28c4c0882d4e68a8a919c4cd3a61c161dc4d9a61990a72f8ef09294e4';
const repaired = '302227d8d50cba834166008806f90fc08c2595c18be1c2db5fff2af02687c3f9';
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const archive = /var __GZIP_B64__ = "([A-Za-z0-9+/=]+)"/;

export function patchLoomImages(wrapper) {
  const match = archive.exec(wrapper);
  if (!match) throw Error('织机脚本缺少 1.2.0 的 gzip 引导壳');
  const bytes = gunzipSync(Buffer.from(match[1], 'base64'));
  const hash = digest(bytes);
  if (hash === repaired) return wrapper;
  if (hash !== original) throw Error('无法识别此织机引擎，请提供原版 1.2.0 或已验证的图片修正版');

  const edits = JSON.parse(readFileSync(new URL('edits.json', import.meta.url), 'utf8'));
  // Keep the inserted source identical across LF and CRLF checkouts.
  const runtime = readFileSync(new URL('message-parts.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  let source = bytes.toString('utf8');
  for (const { before, after, matches = 1, prependRuntime } of edits) {
    const parts = source.split(before);
    if (parts.length !== matches + 1) throw Error('织机图片修复无法匹配代码片段 ' + before.slice(0, 64));
    source = parts.join(prependRuntime ? runtime + '\n' + after : after);
  }
  if (digest(source) !== repaired) throw Error('织机图片修复后的引擎校验失败');
  const encoded = gzipSync(source, { level: 9 }).toString('base64');
  return wrapper.slice(0, match.index) + match[0].replace(match[1], encoded) + wrapper.slice(match.index + match[0].length);
}
