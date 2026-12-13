/**
 * @file terminal-fonts.js
 * @description 终端可选字体清单与精确文件版本，本地下载字体与按字形分片加载的网页字体。
 */

export const SYSTEM_FONT_STACK = 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';

export const TERMINAL_FONTS = Object.freeze([
  {
    "id": "system",
    "name": "系统默认",
    "family": "",
    "url": ""
  },
  {
    "id": "fangxinshu",
    "name": "鸣潮原生",
    "family": "WuWaFangXinShu",
    "url": "https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/Fonts/fangxinshu.woff2?v=e4e06b2b4bc5",
    "bytes": 2790596,
    "hash": "e4e06b2b4bc55c4a06a778fa617cf53aaaa37d685d52ee94394832b41e82b114"
  },
  {
    "id": "ios",
    "name": "IOS原生",
    "family": "WuWaIOS",
    "url": "https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/Fonts/pingfang-sfpro-vf-v1-3fc30ce18116.woff2",
    "bytes": 16489168,
    "hash": "3fc30ce181169394529bce80b0afae589e298e2e69c8ca2cc79d55dd61c0422d",
    "weight": "150 700"
  },
  {
    "id": "source-han-sans",
    "name": "思源黑体",
    "family": "Noto Sans SC",
    "url": "https://fonts.loli.net/css2?family=Noto+Sans+SC:wght@100..900&display=swap",
    "format": "css",
    "weight": "100 900"
  },
  {
    "id": "source-han-serif",
    "name": "思源宋体",
    "family": "Noto Serif SC",
    "url": "https://fonts.loli.net/css2?family=Noto+Serif+SC:wght@200..900&display=swap",
    "format": "css",
    "weight": "200 900"
  }
]);
