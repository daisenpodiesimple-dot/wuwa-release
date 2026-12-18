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

const LZ_ALPHABET = Array.from({ length: 95 }, (_, i) => String.fromCharCode(i + 32)).filter((c) => c !== '"' && c !== '\\' && c !== '&').join('');
const LZ_BASE = LZ_ALPHABET.length; // 92
const LZ_MAP = new Int16Array(128).fill(-1);
for (let i = 0; i < LZ_BASE; i++) LZ_MAP[LZ_ALPHABET.charCodeAt(i)] = i;
const LZ_PREFIXES = ['`', '^', '~', '|', '$', '?'];
const LZ_SHORT_CUT = 28;
const LZ_SHORT_BITS = 3;
const LZ_SHORT_MIN = 3;
const LZ_SHORT_MAX = LZ_SHORT_MIN + (1 << LZ_SHORT_BITS) - 1;
const LZ_SHORT_DIST = Math.floor((LZ_SHORT_CUT * LZ_BASE) / (1 << LZ_SHORT_BITS));
const LZ_LONG_LEN = 44;
const LZ_LONG_MIN = 4;
const LZ_LONG_MAX = LZ_LONG_MIN + LZ_LONG_LEN - 1;
const LZ_LONG_DIST = Math.floor(((LZ_BASE - 1 - LZ_SHORT_CUT) * LZ_BASE * LZ_BASE) / LZ_LONG_LEN);
const UNPACK_MODULE_ID = 'virtual:wuwa-unpack';

const CSS_PRESET = '#fx-main-panel[data-theme=dark].fx-pc-wide{display:flex;align-items:center;justify-content:space-between;'
  + 'justify-content:center;flex-direction:column;position:relative;position:absolute;overflow:hidden;'
  + 'text-overflow:ellipsis;white-space:nowrap;box-sizing:border-box;pointer-events:none;user-select:none;'
  + 'cursor:pointer;font-family:inherit;outline:none;object-fit:cover;word-break:break-word;'
  + 'overscroll-behavior:contain;contain:layout style;backdrop-filter:blur(12px);'
  + 'border:1px solid var(--fx-border);border-radius:var(--fx-radius);background:var(--fx-surface-muted);'
  + 'color:var(--fx-text-sub);box-shadow:0 4px 16px rgba(0,0,0,.12);rgba(255,255,255,.08);'
  + 'transition:transform .2s cubic-bezier(.22,1,.36,1),opacity .2s var(--fx-ease-out);'
  + 'font-size:calc(13px * var(--fx-font-scale, 1));font-weight:600;grid-template-columns:1fr auto;'
  + 'flex-shrink:0;z-index:10;padding:8px 12px;margin-top:8px;gap:8px;letter-spacing:.02em;'
  + 'transform-origin:center;visibility:hidden;overflow-y:auto;}';

const HTML_PRESET = '<div class="fx-set-"><button type="button" class="fx-hdr-icon-btn" aria-label="" title="" data-action="">'
  + '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" '
  + 'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M"/><circle cx="12" cy="12" r=""/>'
  + '</svg></button><span class="lbl"></span><label class="fx-toggle"><input type="checkbox"/>'
  + '<input type="number"/><input type="range" class="fx-slider"/><input type="text" placeholder=""/></label>'
  + '<i class="fa-solid fa-"></i><small></small><option value=""></option><img loading="lazy" decoding="async"/></div>';

const LZ_RUNTIME_BODY = `const A=${JSON.stringify(LZ_ALPHABET)},M=new Int16Array(128);`
  + `for(let i=0;i<${LZ_BASE};i++)M[A.charCodeAt(i)]=i;`
  + 'const U=(s,n,p="`",d="")=>{const dl=d.length,b=new Uint16Array(dl+n),pc=p.charCodeAt(0);'
  + 'for(let j=0;j<dl;j++)b[j]=d.charCodeAt(j);let w=dl,i=0,sl=s.length;'
  + 'while(i<sl){const c=s.charCodeAt(i);if(c!==pc){b[w++]=c;i++;continue;}'
  + `const c0=M[s.charCodeAt(i+1)];if(c0===${LZ_BASE - 1}){b[w++]=pc;i+=2;}`
  + `else if(c0<${LZ_SHORT_CUT}){const v=c0*${LZ_BASE}+M[s.charCodeAt(i+2)],l=(v&${(1 << LZ_SHORT_BITS) - 1})+${LZ_SHORT_MIN};let q=w-((v>>${LZ_SHORT_BITS})+1);for(let k=0;k<l;k++)b[w++]=b[q++];i+=3;}`
  + `else{const v=((c0-${LZ_SHORT_CUT})*${LZ_BASE}+M[s.charCodeAt(i+2)])*${LZ_BASE}+M[s.charCodeAt(i+3)],l=(v%${LZ_LONG_LEN})+${LZ_LONG_MIN};let q=w-(((v/${LZ_LONG_LEN})|0)+1);for(let k=0;k<l;k++)b[w++]=b[q++];i+=4;}}`
  + 'if(n<=16384)return String.fromCharCode.apply(null,b.subarray(dl,w));'
  + 'let r="";for(let o=dl;o<w;o+=16384)r+=String.fromCharCode.apply(null,b.subarray(o,o+16384<w?o+16384:w));return r;};';

const UNPACK_MODULE_SOURCE = `${LZ_RUNTIME_BODY}const CD=${JSON.stringify(CSS_PRESET)},HD=${JSON.stringify(HTML_PRESET)};`
  + 'export const c=(s,n,p)=>U(s,n,p,CD);export const h=(s,n,p)=>U(s,n,p,HD);';

const utf8JsonCharCost = (code) => (
  code === 34 || code === 92 || code === 10 || code === 13 || code === 9 ? 2
    : code < 32 ? 6 : code < 128 ? 1 : code < 2048 ? 2 : 3
);

function encodeLzAsset(text, prefix, preset = '') {
  const base = preset.length;
  const src = preset + text;
  const n = src.length;
  const pCode = prefix.charCodeAt(0);
  const cumCost = new Int32Array(n + 1);
  for (let i = 0; i < n; i++) {
    const code = src.charCodeAt(i);
    cumCost[i + 1] = cumCost[i] + (code === pCode ? 2 : utf8JsonCharCost(code));
  }
  const head = new Map();
  const prev = new Int32Array(n).fill(-1);
  const maxWin = Math.max(LZ_SHORT_DIST, LZ_LONG_DIST);
  const insert = (pos) => {
    if (pos + LZ_SHORT_MIN > n) return;
    const key = src.slice(pos, pos + LZ_SHORT_MIN);
    const old = head.get(key);
    prev[pos] = old === undefined ? -1 : old;
    head.set(key, pos);
  };
  for (let i = 0; i < base; i++) insert(i);

  const findBest = (pos) => {
    if (pos + LZ_SHORT_MIN > n) return null;
    let cand = head.get(src.slice(pos, pos + LZ_SHORT_MIN));
    let bestGain = 0, bestDist = 0, bestLen = 0, bestCost = 0, steps = 0;
    const maxL = Math.min(LZ_LONG_MAX, n - pos);
    while (cand !== undefined && cand !== -1 && pos - cand <= maxWin && steps < 128) {
      const dist = pos - cand;
      let len = LZ_SHORT_MIN;
      while (len < maxL && src.charCodeAt(cand + len) === src.charCodeAt(pos + len)) len++;
      if (dist <= LZ_SHORT_DIST) {
        const sl = Math.min(len, LZ_SHORT_MAX);
        const gain = (cumCost[pos + sl] - cumCost[pos]) - 3;
        if (gain > bestGain || (gain === bestGain && sl > bestLen)) { bestGain = gain; bestDist = dist; bestLen = sl; bestCost = 3; }
      }
      if (len >= LZ_LONG_MIN && dist <= LZ_LONG_DIST) {
        const gain = (cumCost[pos + len] - cumCost[pos]) - 4;
        if (gain > bestGain || (gain === bestGain && len > bestLen)) { bestGain = gain; bestDist = dist; bestLen = len; bestCost = 4; }
      }
      cand = prev[cand];
      steps++;
    }
    return bestGain > 0 ? { dist: bestDist, len: bestLen, cost: bestCost, gain: bestGain } : null;
  };

  let out = '', i = base;
  const escToken = prefix + LZ_ALPHABET[LZ_BASE - 1];
  while (i < n) {
    const m = findBest(i);
    if (m) {
      insert(i);
      const m2 = i + 1 < n ? findBest(i + 1) : null;
      if (m2 && m2.gain > m.gain + (cumCost[i + 1] - cumCost[i]) - 1) {
        out += src[i] === prefix ? escToken : src[i];
        i++;
        continue;
      }
      if (m.cost === 3) {
        const v = ((m.dist - 1) << LZ_SHORT_BITS) | (m.len - LZ_SHORT_MIN);
        out += prefix + LZ_ALPHABET[(v / LZ_BASE) | 0] + LZ_ALPHABET[v % LZ_BASE];
      } else {
        const v = (m.dist - 1) * LZ_LONG_LEN + (m.len - LZ_LONG_MIN);
        const c2 = v % LZ_BASE, t = (v / LZ_BASE) | 0;
        out += prefix + LZ_ALPHABET[((t / LZ_BASE) | 0) + LZ_SHORT_CUT] + LZ_ALPHABET[t % LZ_BASE] + LZ_ALPHABET[c2];
      }
      for (let k = 1; k < m.len; k++) insert(i + k);
      i += m.len;
    } else {
      insert(i);
      out += src[i] === prefix ? escToken : src[i];
      i++;
    }
  }
  return out;
}

function decodeLzAsset(packed, outLen, prefix = '`', preset = '') {
  const dl = preset.length;
  const buf = new Uint16Array(dl + outLen);
  for (let j = 0; j < dl; j++) buf[j] = preset.charCodeAt(j);
  const pCode = prefix.charCodeAt(0), sMask = (1 << LZ_SHORT_BITS) - 1;
  let w = dl, i = 0, sl = packed.length;
  while (i < sl) {
    const c = packed.charCodeAt(i);
    if (c !== pCode) { buf[w++] = c; i++; continue; }
    const c0 = LZ_MAP[packed.charCodeAt(i + 1)];
    if (c0 === LZ_BASE - 1) { buf[w++] = pCode; i += 2; }
    else if (c0 < LZ_SHORT_CUT) {
      const v = c0 * LZ_BASE + LZ_MAP[packed.charCodeAt(i + 2)], len = (v & sMask) + LZ_SHORT_MIN;
      let q = w - ((v >> LZ_SHORT_BITS) + 1);
      for (let k = 0; k < len; k++) buf[w++] = buf[q++];
      i += 3;
    } else {
      const v = ((c0 - LZ_SHORT_CUT) * LZ_BASE + LZ_MAP[packed.charCodeAt(i + 2)]) * LZ_BASE + LZ_MAP[packed.charCodeAt(i + 3)];
      const len = (v % LZ_LONG_LEN) + LZ_LONG_MIN;
      let q = w - (((v / LZ_LONG_LEN) | 0) + 1);
      for (let k = 0; k < len; k++) buf[w++] = buf[q++];
      i += 4;
    }
  }
  if (outLen <= 16384) return String.fromCharCode.apply(null, buf.subarray(dl, w));
  let res = '';
  for (let off = dl; off < w; off += 16384) res += String.fromCharCode.apply(null, buf.subarray(off, Math.min(off + 16384, w)));
  return res;
}

// 生产期 CSS/HTML 无损 LZSS 压缩（构建期逐字符校验 100% 无损还原，仅净收益为正时启用）
function packSharedAsset(text, kind) {
  if (!text || text.length < 48) return null;
  const preset = kind === 'css' ? CSS_PRESET : HTML_PRESET;
  const prefix = LZ_PREFIXES.find((ch) => !text.includes(ch)) || '`';
  const packed = encodeLzAsset(text, prefix, preset);
  if (decodeLzAsset(packed, text.length, prefix, preset) !== text) return null;
  const fn = kind === 'css' ? 'c' : 'h';
  const args = [JSON.stringify(packed), String(text.length)];
  if (prefix !== '`') args.push(JSON.stringify(prefix));
  const contents = `import{${fn}}from"${UNPACK_MODULE_ID}";export default ${fn}(${args.join(',')});`;
  return Buffer.byteLength(contents) < Buffer.byteLength(JSON.stringify(text)) ? { contents, loader: 'js' } : null;
}

export function packTerminalHtml(html) {
  if (!html || html.length < 48) return null;
  const prefix = LZ_PREFIXES.find((ch) => !html.includes(ch)) || '`';
  const packed = encodeLzAsset(html, prefix, '');
  if (decodeLzAsset(packed, html.length, prefix, '') !== html) return null;
  const pArg = prefix !== '`' ? `,${JSON.stringify(prefix)}` : '';
  const contents = `${LZ_RUNTIME_BODY}export default U(${JSON.stringify(packed)},${html.length}${pArg});`;
  return Buffer.byteLength(contents) < Buffer.byteLength(JSON.stringify(html)) ? { contents, loader: 'js' } : null;
}

export function createAssetMinifyPlugin({ minifyCss = true, minifyHtml = true } = {}) {
  return {
    name: 'wuwa-asset-minify',
    setup(build) {
      build.onResolve({ filter: /^virtual:wuwa-unpack$/ }, () => ({ path: UNPACK_MODULE_ID, namespace: 'wuwa-unpack' }));
      build.onLoad({ filter: /.*/, namespace: 'wuwa-unpack' }, () => ({ contents: UNPACK_MODULE_SOURCE, loader: 'js' }));
      if (minifyCss) {
        build.onLoad({ filter: /\.css$/ }, async (args) => {
          const raw = await fs.readFile(args.path, 'utf8');
          const res = await esbuild.transform(raw, { loader: 'css', minify: true, charset: 'utf8', legalComments: 'none' });
          if (path.basename(args.path) === 'cg-gallery.css' && res.code.indexOf('.cg-card') < Math.floor(res.code.length * 0.5)) {
            throw new Error(`cg-gallery.css 压缩后 .cg-card 切片位置异常 (${res.code.indexOf('.cg-card')}/${res.code.length})`);
          }
          const css = res.code.trim();
          const packed = packSharedAsset(css, 'css');
          return packed || { contents: css, loader: 'text' };
        });
      }
      if (minifyHtml) {
        build.onLoad({ filter: /\.html$/ }, async (args) => {
          const html = minifyHtmlAsset(await fs.readFile(args.path, 'utf8'));
          const packed = packSharedAsset(html, 'html');
          return packed || { contents: html, loader: 'text' };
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
