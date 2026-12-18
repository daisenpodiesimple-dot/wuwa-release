/**
 * @file icons.js
 * @description 世界书控制轻量矢量 SVG 图标集（纯展示、零外部依赖、自适应主题色）
 */

function svg(body, size = 15, extraCls = '') {
  const cls = extraCls ? ` class='${extraCls}'` : '';
  return `<svg${cls} width='${size}' height='${size}' viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='2' stroke-linecap='round' stroke-linejoin='round' aria-hidden='true'>${body}</svg>`;
}

export const ICON_BACK_CHEVRON = svg(`<polyline points='15 18 9 12 15 6'/>`, 16, 'wb-svg-ico');
export const ICON_CLOSE = svg(`<line x1='18' y1='6' x2='6' y2='18'/><line x1='6' y1='6' x2='18' y2='18'/>`, 14, 'wb-svg-ico');
export const ICON_SUN = svg(
  `<circle cx='12' cy='12' r='4'/><path d='M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41'/>`,
  14,
  'wb-svg-ico'
);
export const ICON_MOON = svg(
  `<path d='M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z'/>`,
  14,
  'wb-svg-ico'
);
export const ICON_SEARCH = svg(
  `<circle cx='11' cy='11' r='7'/><line x1='21' y1='21' x2='16.65' y2='16.65'/>`,
  14,
  'wb-svg-ico wb-search-ico'
);
export const ICON_SLIDERS = svg(
  `<line x1='4' y1='21' x2='4' y2='14'/><line x1='4' y1='10' x2='4' y2='3'/><line x1='12' y1='21' x2='12' y2='12'/><line x1='12' y1='8' x2='12' y2='3'/><line x1='20' y1='21' x2='20' y2='16'/><line x1='20' y1='12' x2='20' y2='3'/><line x1='1' y1='14' x2='7' y2='14'/><line x1='9' y1='8' x2='15' y2='8'/><line x1='17' y1='16' x2='23' y2='16'/>`,
  13,
  'wb-svg-ico'
);
export const ICON_INFO = svg(
  `<circle cx='12' cy='12' r='10'/><line x1='12' y1='16' x2='12' y2='12'/><line x1='12' y1='8' x2='12.01' y2='8'/>`,
  13,
  'wb-svg-ico'
);
export const ICON_REFRESH = svg(
  `<polyline points='23 4 23 10 17 10'/><path d='M20.49 15a9 9 0 1 1-2.12-9.36L23 10'/>`,
  13,
  'wb-svg-ico'
);
export const ICON_STAR_SOLID = `<svg class='wb-svg-ico' width='15' height='15' viewBox='0 0 24 24' fill='currentColor' stroke='currentColor' stroke-width='1.5' stroke-linejoin='round' aria-hidden='true'><polygon points='12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2'/></svg>`;
export const ICON_STAR_OUTLINE = svg(
  `<polygon points='12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2'/>`,
  15,
  'wb-svg-ico'
);
export const ICON_CHEVRON_DOWN = svg(`<polyline points='6 9 12 15 18 9'/>`, 13, 'wb-svg-ico');

/**
 * Luminous iOS glass indicator lamps (zero <defs> IDs -> safe for 100+ repeated rows).
 * Uses semantic CSS tokens: --wb-lamp-core, --wb-lamp-glow, --wb-lamp-rim.
 */
export function buildLampSvg(variant = 'off', size = 16) {
  if (variant === 'off') {
    return (
      `<svg class='wb-lamp wb-lamp-off' width='${size}' height='${size}' viewBox='0 0 16 16' fill='none' aria-hidden='true'>` +
        `<circle cx='8' cy='8' r='4.35' fill='currentColor' fill-opacity='0.08' stroke='currentColor' stroke-opacity='0.36' stroke-width='1.25'/>` +
      `</svg>`
    );
  }
  const ringExtra =
    variant === 'blue-auto'
      ? `<circle cx='8' cy='8' r='6.25' fill='none' stroke='var(--wb-lamp-core)' stroke-opacity='0.58' stroke-width='1.05'/>`
      : variant === 'blue-temp'
        ? `<circle cx='8' cy='8' r='6.25' fill='none' stroke='var(--wb-lamp-core)' stroke-opacity='0.60' stroke-width='1.05' stroke-dasharray='2.2 1.8' stroke-linecap='round'/>`
        : '';
  const toneCls = variant === 'green' ? 'wb-lamp-green' : 'wb-lamp-blue';
  const variantCls = variant === 'green' || variant === 'blue' ? '' : ` wb-lamp-${variant}`;
  return (
    `<svg class='wb-lamp ${toneCls}${variantCls}' width='${size}' height='${size}' viewBox='0 0 16 16' fill='none' aria-hidden='true'>` +
      `<circle cx='8' cy='8' r='7.1' fill='var(--wb-lamp-glow)'/>` +
      `<circle cx='8' cy='8' r='5.15' fill='var(--wb-lamp-core)' fill-opacity='0.24'/>` +
      ringExtra +
      `<circle cx='8' cy='8' r='3.65' fill='var(--wb-lamp-core)' stroke='var(--wb-lamp-rim)' stroke-width='0.65'/>` +
      `<circle cx='6.8' cy='6.7' r='1.05' fill='#ffffff' fill-opacity='0.76'/>` +
    `</svg>`
  );
}

export const ICON_LAMP_BLUE = buildLampSvg('blue', 16);
export const ICON_LAMP_BLUE_AUTO = buildLampSvg('blue-auto', 16);
export const ICON_LAMP_BLUE_TEMP = buildLampSvg('blue-temp', 16);
export const ICON_LAMP_GREEN = buildLampSvg('green', 16);
export const ICON_LAMP_OFF = buildLampSvg('off', 16);

export const ICON_LAMP_BLUE_SM = buildLampSvg('blue', 14);
export const ICON_LAMP_BLUE_AUTO_SM = buildLampSvg('blue-auto', 14);
export const ICON_LAMP_BLUE_TEMP_SM = buildLampSvg('blue-temp', 14);
export const ICON_LAMP_GREEN_SM = buildLampSvg('green', 14);
export const ICON_LAMP_OFF_SM = buildLampSvg('off', 14);

export function getStrategyLampSvg(mode, size = 16) {
  const sm = size <= 14;
  if (mode === 'manualBlue') return sm ? ICON_LAMP_BLUE_SM : ICON_LAMP_BLUE;
  if (mode === 'autoBlue') return sm ? ICON_LAMP_BLUE_AUTO_SM : ICON_LAMP_BLUE_AUTO;
  if (mode === 'tempBlue') return sm ? ICON_LAMP_BLUE_TEMP_SM : ICON_LAMP_BLUE_TEMP;
  if (mode === 'green') return sm ? ICON_LAMP_GREEN_SM : ICON_LAMP_GREEN;
  return sm ? ICON_LAMP_OFF_SM : ICON_LAMP_OFF;
}
