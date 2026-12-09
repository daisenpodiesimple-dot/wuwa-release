/**
 * @file terminal-fonts.js
 * @description 终端可选字体清单与精确文件版本，字体文件存放于 GitHub Fonts/。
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
    "family": "WuWaSourceHanSans",
    "url": "https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/Fonts/source-han-sans-sc.woff2?v=b3b895346760",
    "bytes": 6193428,
    "hash": "b3b8953467601bc96bac328d72b1514759413c31c2ee57834c7764ce7efe0c57"
  },
  {
    "id": "source-han-serif",
    "name": "思源宋体",
    "family": "WuWaSourceHanSerif",
    "url": "https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/Fonts/source-han-serif-sc.woff2?v=ff2c08d96cef",
    "bytes": 8441212,
    "hash": "ff2c08d96cef010be4ee2ad3691f3c160065ce89f7695a311c90727167e5a7d8"
  }
]);
