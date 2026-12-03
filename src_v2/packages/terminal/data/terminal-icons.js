/**
 * @file terminal-icons.js
 * @description 终端悬浮球二维扁平图标清单（存储于 GitHub TerminalIcons/，经 jsDelivr 多源加载并缓存）
 */

const TERMINAL_ICON_BASE =
  'https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/TerminalIcons/';

/**
 * 终端图标固定顺序清单（3x3 共 9 款）
 * 1. 漂泊者（默认）
 * 2. 瑝珑
 * 3. 黎那汐塔
 * 4. 拉海洛
 * 5. 新联邦
 * 6. 残星会
 * 7. 黑海岸
 * 8. 飞讯
 * 9. 小手机
 */
export const TERMINAL_ICONS = [
  { id: 'rover', name: '漂泊者', url: `${TERMINAL_ICON_BASE}01_rover_v2.png` },
  { id: 'huanglong', name: '瑝珑', url: `${TERMINAL_ICON_BASE}02_huanglong_v2.png` },
  { id: 'rinascita', name: '黎那汐塔', url: `${TERMINAL_ICON_BASE}03_rinascita_v2.png` },
  { id: 'lahai_roi', name: '拉海洛', url: `${TERMINAL_ICON_BASE}04_lahai_roi_v2.png` },
  { id: 'new_fed', name: '新联邦', url: `${TERMINAL_ICON_BASE}05_new_fed_v2.png` },
  { id: 'fractsidus', name: '残星会', url: `${TERMINAL_ICON_BASE}06_fractsidus_v2.png` },
  { id: 'black_shores', name: '黑海岸', url: `${TERMINAL_ICON_BASE}07_black_shores.png` },
  { id: 'feixun', name: '飞讯', url: `${TERMINAL_ICON_BASE}08_feixun.png` },
  { id: 'smartphone', name: '小手机', url: `${TERMINAL_ICON_BASE}09_smartphone.png` },
];

export const DEFAULT_TERMINAL_ICON_ID = 'rover';

export function resolveTerminalIconItem(iconId) {
  const normalized = iconId === 'ragunna' ? 'lahai_roi' : String(iconId || '');
  return (
    TERMINAL_ICONS.find((item) => item.id === normalized) || TERMINAL_ICONS[0]
  );
}
