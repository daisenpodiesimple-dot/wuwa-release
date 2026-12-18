/**
 * @file src_v2/tools/dev-card-icons.mjs
 * @description 本地开发测试卡（dev:build）专用：将 TerminalIcons/ios/{dark,light}/*.svg 轻度压缩并编码为 UTF-8 Data URI 映射表，解决未推送 GitHub 时酒馆内图标 404 问题。
 */

import fs from 'node:fs';
import path from 'node:path';

const ICON_THEMES = ['dark', 'light'];

/** 轻度压缩 SVG 文本（去注释与标签间多余空白，不改任何几何路径与属性语义） */
export function minifySvgMarkup(rawSvg) {
  return String(rawSvg || '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\r?\n/g, ' ')
    .replace(/>\s+</g, '><')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/** 编码为跨浏览器零兼容隐患的 UTF-8 Data URI */
export function encodeSvgDataUri(rawSvg) {
  const minified = minifySvgMarkup(rawSvg);
  return minified ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(minified)}` : '';
}

/** 扫描 TerminalIcons/ios/{dark,light}/*.svg，返回 { 'ios/dark/01_feixun.svg': 'data:image/svg+xml;charset=utf-8,...' } */
export function buildDevIosIconsMap(workspaceRoot) {
  const iconsRoot = path.join(workspaceRoot, 'TerminalIcons', 'ios');
  const map = {};
  if (!fs.existsSync(iconsRoot)) return map;
  for (const theme of ICON_THEMES) {
    const dir = path.join(iconsRoot, theme);
    if (!fs.existsSync(dir)) continue;
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.svg')).sort();
    for (const file of files) {
      const raw = fs.readFileSync(path.join(dir, file), 'utf8');
      const uri = encodeSvgDataUri(raw);
      if (uri) map[`ios/${theme}/${file}`] = uri;
    }
  }
  return map;
}
