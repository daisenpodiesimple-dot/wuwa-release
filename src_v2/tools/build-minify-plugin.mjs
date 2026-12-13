/**
 * @file src_v2/tools/build-minify-plugin.mjs
 * @description 生产构建期资产压缩插件：压缩导入的 .css 文本与 .html 模板（严格保留 <pre>/<textarea>/<script>/<style> 与属性内空白）
 */

import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import * as esbuild from 'esbuild';

const PROTECTED_TAG_RE = /<(pre|textarea|script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;

function readHtmlTag(str, start) {
  let quote = '';
  for (let i = start + 1; i < str.length; i++) {
    const ch = str[i];
    if (quote) {
      if (ch === quote) quote = '';
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '>') {
      return { text: str.slice(start, i + 1), nextIndex: i + 1 };
    }
  }
  return { text: str.slice(start), nextIndex: str.length };
}

function normalizeHtmlTag(tagText) {
  let out = '';
  let quote = '';
  let inSpace = false;
  for (let i = 0; i < tagText.length; i++) {
    const ch = tagText[i];
    if (quote) {
      out += ch;
      if (ch === quote) quote = '';
    } else if (ch === '"' || ch === "'") {
      inSpace = false;
      quote = ch;
      out += ch;
    } else if (/\s/.test(ch)) {
      inSpace = true;
    } else {
      if (inSpace && ch !== '>' && !(ch === '/' && tagText[i + 1] === '>')) out += ' ';
      inSpace = false;
      out += ch;
    }
  }
  return out;
}

function normalizeHtmlText(text) {
  if (!text) return '';
  return text
    .split(/(\u0000WUWA_PRESERVE_\d+\u0000)/g)
    .map((part) => {
      if (!part || part.startsWith('\u0000WUWA_PRESERVE_')) return part;
      if (/^\s+$/.test(part)) return part.includes('\n') ? '' : ' ';
      return part
        .replace(/^[ \t]*\n\s*/, '')
        .replace(/\s*\n[ \t]*$/, '')
        .replace(/[ \t]*\n[ \t\n]*/g, ' ');
    })
    .join('');
}

export function minifyHtmlAsset(rawHtml) {
  const source = String(rawHtml || '').replace(/\r\n/g, '\n');
  const preserved = [];
  const masked = source.replace(PROTECTED_TAG_RE, (block) => `\u0000WUWA_PRESERVE_${preserved.push(block) - 1}\u0000`);

  let out = '';
  for (let i = 0; i < masked.length; ) {
    if (masked.startsWith('<!--', i)) {
      const end = masked.indexOf('-->', i + 4);
      i = end === -1 ? masked.length : end + 3;
    } else if (masked[i] === '<' && /^<\/?[A-Za-z!]/.test(masked.slice(i, i + 3))) {
      const tag = readHtmlTag(masked, i);
      out += normalizeHtmlTag(tag.text);
      i = tag.nextIndex;
    } else {
      let next = masked.length;
      for (let j = i; j < masked.length; j++) {
        if (masked[j] === '<' && (masked.startsWith('<!--', j) || /^<\/?[A-Za-z!]/.test(masked.slice(j, j + 3)))) {
          next = j;
          break;
        }
      }
      out += normalizeHtmlText(masked.slice(i, next));
      i = next;
    }
  }
  return out.replace(/\u0000WUWA_PRESERVE_(\d+)\u0000/g, (_, idx) => preserved[Number(idx)]).trim();
}

export function createAssetMinifyPlugin({ minifyCss = true, minifyHtml = true } = {}) {
  return {
    name: 'wuwa-asset-minify',
    setup(build) {
      if (minifyCss) {
        build.onLoad({ filter: /\.css$/ }, async (args) => {
          const raw = await fs.readFile(args.path, 'utf8');
          const res = await esbuild.transform(raw, { loader: 'css', minify: true, charset: 'utf8', legalComments: 'none' });
          if (path.basename(args.path) === 'cg-gallery.css' && res.code.indexOf('.cg-card') < Math.floor(res.code.length * 0.5)) {
            throw new Error(`cg-gallery.css 压缩后 .cg-card 切片位置异常 (${res.code.indexOf('.cg-card')}/${res.code.length})`);
          }
          const css = res.code.trim();
          // 飞讯把样式作为字符串内嵌。提取重复的面板选择器，加载时原样拼回，保留完整的 CSS 作用域。
          const prefix = '#fx-main-panel';
          if (args.path.includes(path.join('packages', 'terminal') + path.sep) && css.includes(prefix)) {
            const parts = css.split(prefix);
            if (parts.length > 4) return { contents: `export default ${JSON.stringify(parts)}.join('${prefix}')`, loader: 'js' };
          }
          return { contents: css, loader: 'text' };
        });
      }
      if (minifyHtml) {
        build.onLoad({ filter: /\.html$/ }, async (args) => {
          return { contents: minifyHtmlAsset(await fs.readFile(args.path, 'utf8')), loader: 'text' };
        });
      }
    },
  };
}

export async function bundleJsEntry(entryPath, { minify = false, minifyIdentifiers = false, minifyAssets = false } = {}) {
  const result = await esbuild.build({
    entryPoints: [entryPath],
    bundle: true,
    write: false,
    format: 'iife',
    target: ['es2020'],
    charset: 'utf8',
    legalComments: 'none',
    minifyWhitespace: minify,
    minifySyntax: minify,
    minifyIdentifiers,
    plugins: minifyAssets ? [createAssetMinifyPlugin()] : [],
    loader: { '.css': 'text', '.html': 'text', '.txt': 'text' },
  });
  return result.outputFiles[0].text;
}

export async function bundleCssEntry(cssPath, { minify = false } = {}) {
  const result = await esbuild.build({
    entryPoints: [cssPath],
    bundle: true,
    write: false,
    charset: 'utf8',
    legalComments: 'none',
    minify,
  });
  return result.outputFiles[0].text.trim();
}

const sentinelCache = new Map();

export async function getSentinelCode(templatePath, instanceId, minify = false) {
  if (!instanceId || !templatePath || !fsSync.existsSync(templatePath)) return '';
  let cached = sentinelCache.get(templatePath);
  if (!cached) {
    cached = { raw: fsSync.readFileSync(templatePath, 'utf8').replace(/\r\n/g, '\n'), min: null };
    sentinelCache.set(templatePath, cached);
  }
  if (!minify) return cached.raw.replaceAll('__INST__', instanceId);
  if (cached.min === null) {
    const res = await esbuild.transform(cached.raw, {
      loader: 'js',
      minifyWhitespace: true,
      minifySyntax: true,
      minifyIdentifiers: true,
      legalComments: 'none',
      charset: 'utf8',
      target: 'es2020',
    });
    cached.min = res.code.trim();
  }
  return cached.min.replaceAll('__INST__', instanceId);
}

export async function renderV2Loader({ templatePath, targetSpec, minify = true }) {
  const rendered = fsSync.readFileSync(templatePath, 'utf8')
    .replaceAll('__SCRIPT_KEY__', targetSpec.name)
    .replaceAll('__DISPLAY_NAME__', targetSpec.displayName || targetSpec.name)
    .replaceAll('__VERSION__', targetSpec.version || '2.0.0')
    .replaceAll('__VERIFY_TOKEN__', targetSpec.verifyToken || '');
  if (!minify) return rendered;
  const minRes = await esbuild.transform(rendered, {
    loader: 'js',
    minify: true,
    legalComments: 'none',
    charset: 'utf8',
    target: 'es2020',
  });
  return minRes.code.trim();
}

export function injectVerifyToken(code, verifyToken, { alwaysAppend = false } = {}) {
  if (!verifyToken) return code;
  if (!alwaysAppend && code.includes(verifyToken)) return code;
  return `${code.trimEnd()}\n/* ${verifyToken} */`;
}
