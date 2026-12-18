/**
 * @file ios-layout.js
 * @description iOS 主屏独立排列数据契约。未放到主屏或底栏的应用始终能在应用库找回，底栏始终不显示文字名称。
 */
export { bindIosGestures, computeFlipDelta } from './ios-gestures.js';

export const IOS_APPS = {
  feixun: ['01_feixun', '飞讯'],
  moments: ['02_moments', '好友动态'],
  forum: ['03_forum', '索拉论坛'],
  radio: ['04_radio', '先约电台'],
  cg: ['05_cg', 'CG图鉴'],
  bounty: ['06_bounty', '地区委托'],
  oracle: ['07_oracle', '故事神鱼'],
  wallet: ['08_wallet', '贝币钱包'],
  me: ['09_me_neutral', '我'],
  settings: ['10_settings', '设置'],
  api: ['11_api', '独立 API'],
  plot: ['12_plot_trail', '漂泊行迹'],
  book: ['13_worldbook', '世界书'],
};

export const DEFAULT_DIM_OPACITY = 65;
export function normalizeDimOpacity(value) {
  return Number.isFinite(value) ? Math.max(0, Math.min(100, Math.round(value))) : DEFAULT_DIM_OPACITY;
}

export const IOS_LAYOUT_SCHEMA = 3;
export const WIDGETS = { world: '时间与天气', player: '音乐播放' };
const DEFAULT_DOCK = ['feixun', 'cg', 'me', 'settings'];
const DEFAULT_GRID = ['moments', 'forum', 'bounty', 'oracle', 'wallet', 'plot', 'book'];
const LEGACY_DEFAULTS = [
  { dock: ['feixun', 'moments', 'forum', 'plot'], grid: ['book', 'cg', 'bounty', 'oracle', 'wallet', 'settings'] },
  { dock: ['feixun', 'plot', 'cg', 'settings'], grid: ['moments', 'forum', 'bounty', 'oracle', 'radio', 'wallet', 'book', 'me'] },
];

const sameList = (a, b) => Array.isArray(a) && a.length === b.length && a.every((v, i) => v === b[i]);

export function iosLayout(raw) {
  const valid = Array.isArray(raw?.grid) && Array.isArray(raw?.dock);
  const isUntouchedLegacy = valid && raw?.v !== IOS_LAYOUT_SCHEMA
    && LEGACY_DEFAULTS.some(d => sameList(raw.dock, d.dock) && sameList(raw.grid, d.grid));
  const useDefault = !valid || isUntouchedLegacy;
  const seen = new Set();
  const unique = ids => ids.filter(id => {
    if (typeof id !== 'string' || !Object.hasOwn(IOS_APPS, id) || seen.has(id)) return false;
    seen.add(id);
    return true;
  });
  const dock = unique(useDefault ? DEFAULT_DOCK : raw.dock);
  const grid = unique(useDefault ? DEFAULT_GRID : raw.grid);
  const widgets = Array.isArray(raw?.widgets) && valid
    ? [...new Set(raw.widgets.filter(id => typeof id === 'string' && Object.hasOwn(WIDGETS, id)))]
    : (raw?.reverse ? ['player', 'world'] : ['world', 'player']);
  const cells = {};
  for (const id of [...widgets, ...grid]) {
    const cell = raw?.cells?.[id];
    if (Number.isInteger(cell) && cell >= 0 && cell < 120) cells[id] = cell;
  }
  return {
    widgets, cells,
    v: IOS_LAYOUT_SCHEMA,
    grid: [...dock.splice(4), ...grid],
    dock,
    reverse: raw?.reverse === true,
    labels: false,
    dim: raw?.dim !== false,
    dimOpacity: normalizeDimOpacity(raw?.dimOpacity),
  };
}

export function placeIosApp(layout, id, zone, index) {
  if (Object.hasOwn(WIDGETS, id)) {
    if (zone !== 'grid' && zone !== 'more') return layout;
    const widgets = layout.widgets.filter(k => k !== id);
    if (zone === 'grid') widgets.push(id);
    return iosLayout({ ...layout, widgets });
  }
  if (!Object.hasOwn(IOS_APPS, id) || !['grid', 'dock', 'more'].includes(zone)) return layout;
  const next = {
    ...layout,
    v: IOS_LAYOUT_SCHEMA,
    labels: false,
    grid: layout.grid.filter(k => k !== id),
    dock: layout.dock.filter(k => k !== id),
  };
  if (zone !== 'more') {
    const list = next[zone];
    list.splice(Math.min(index ?? list.length, zone === 'dock' ? 3 : list.length), 0, id);
    if (next.dock.length > 4) next.grid.unshift(next.dock.pop());
  }
  return iosLayout(next);
}
