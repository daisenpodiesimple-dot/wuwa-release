/**
 * @file feixun-skins.js
 * @description 飞讯会话外观（内置聊天壁纸与鸣潮分层气泡皮肤清单，托管于 GitHub TerminalIcons/feixun-skins/ 经 jsDelivr 多镜像与本地缓存加载）
 */

const FEIXUN_SKIN_BASE =
  'https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/TerminalIcons/feixun-skins/';

/** 内置聊天背景清单 */
export const FEIXUN_WALLPAPERS = [
  { id: 'default', name: '默认背景', url: '' },
  { id: '80820002', name: '甜咖时光', url: `${FEIXUN_SKIN_BASE}bg_80820002.webp` },
  { id: '80820004', name: 'I miss you all the time', url: `${FEIXUN_SKIN_BASE}bg_80820004.webp` },
  { id: '80820005', name: '华灯初上', url: `${FEIXUN_SKIN_BASE}bg_80820005.webp` },
  { id: 'upload', name: '我的图片', url: '' },
];

/** 对话框气泡皮肤清单（轻量化 9-slice 底框 + 一体融合/对角锚定透明挂件） */
export const FEIXUN_BUBBLES = [
  { id: 'none', name: '默认（原版简约）', base: '', left: '', right: '' },
  {
    id: '80810002',
    name: '盘古终端',
    base: `${FEIXUN_SKIN_BASE}skin5_80810002_full.webp`,
    left: '',
    right: '',
  },
  {
    id: '80810003',
    name: '波仔啵啵',
    base: `${FEIXUN_SKIN_BASE}skin6_80810003_base.webp`,
    left: `${FEIXUN_SKIN_BASE}skin8_80810003_head.webp`,
    right: '',
  },
  {
    id: '80810004',
    name: '大卫·马丁内斯',
    base: `${FEIXUN_SKIN_BASE}skin5_80810004_base.webp`,
    left: `${FEIXUN_SKIN_BASE}skin5_80810004_left.webp`,
    right: `${FEIXUN_SKIN_BASE}skin5_80810004_right.webp`,
  },
  {
    id: '80810005',
    name: '烤粘糕',
    base: `${FEIXUN_SKIN_BASE}skin7_80810005_base.webp`,
    left: `${FEIXUN_SKIN_BASE}skin7_80810005_tail.webp`,
    right: `${FEIXUN_SKIN_BASE}skin7_80810005_head.webp`,
  },
];

export const DEFAULT_APPEARANCE_PREFS = Object.freeze({
  background: 'default',
  bubble: 'none',
  boldText: false,
});

export function resolveWallpaperItem(id) {
  return FEIXUN_WALLPAPERS.find((item) => item.id === id) || FEIXUN_WALLPAPERS[0];
}

export function resolveBubbleItem(id) {
  return FEIXUN_BUBBLES.find((item) => item.id === id) || FEIXUN_BUBBLES[0];
}
