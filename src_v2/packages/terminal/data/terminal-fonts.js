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
    "url": "https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/Fonts/sf-pro-sc-400.woff2?v=cf412b986d46",
    "bytes": 610456,
    "hash": "cf412b986d4607304e5f5bdd019b52ea7b6092d0f7635743c52382911c09259b",
    "weight": 400,
    "variants": [
      {
        "weight": 300,
        "url": "https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/Fonts/sf-pro-sc-300.woff2?v=eea1651260d3",
        "bytes": 609932,
        "hash": "eea1651260d30f26431982b2a93d4a690de8e08354a8753d6d2b95624225c8a1"
      },
      {
        "weight": 400,
        "url": "https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/Fonts/sf-pro-sc-400.woff2?v=cf412b986d46",
        "bytes": 610456,
        "hash": "cf412b986d4607304e5f5bdd019b52ea7b6092d0f7635743c52382911c09259b"
      },
      {
        "weight": 500,
        "url": "https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/Fonts/sf-pro-sc-500.woff2?v=9057bf241f9e",
        "bytes": 617048,
        "hash": "9057bf241f9e933536d9197579fa36ca62801b02589c5d50d4df3ff69af94313"
      },
      {
        "weight": 600,
        "url": "https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/Fonts/sf-pro-sc-600.woff?v=6bfe9995a70b",
        "bytes": 803768,
        "hash": "6bfe9995a70b76d847ae6c3c3b3b4b9e72f4ee74e43b68683ffbb1b48415e375"
      }
    ]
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
