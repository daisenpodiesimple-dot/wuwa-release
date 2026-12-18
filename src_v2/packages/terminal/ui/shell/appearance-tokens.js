/**
 * @file ui/shell/appearance-tokens.js
 * @description 终端统一毛玻璃 5 级表面色板、自适应 WCAG 对比度文字色与字号/面板尺寸纯计算模块
 */

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const clampInt = (val, min, max, fb) => clamp(Math.round(typeof val === 'number' && Number.isFinite(val) ? val : fb), min, max);
const lerp = (a, b, t) => a + (b - a) * t;
const hex2 = (n) => Math.round(clamp(n, 0, 255)).toString(16).padStart(2, '0');
const mixHex = (a, b, t) => `#${hex2(lerp(a[0], b[0], t))}${hex2(lerp(a[1], b[1], t))}${hex2(lerp(a[2], b[2], t))}`;
const mixRgba = (a, b, t) => `rgba(${Math.round(lerp(a[0], b[0], t))}, ${Math.round(lerp(a[1], b[1], t))}, ${Math.round(lerp(a[2], b[2], t))}, ${+lerp(a[3], b[3], t).toFixed(3)})`;

/**
 * 纯函数：计算外观 CSS 变量集、透视标志与毛玻璃 backdropFilter
 */
export function computeAppearanceTokens({ panelOpacity = 100, uiFontSize = 13, panelHeightVh = 90, isDark = false } = {}) {
  const opacityPct = clampInt(panelOpacity, 50, 100, 100);
  const alpha = +(opacityPct / 100).toFixed(2);
  const fontSize = clampInt(uiFontSize, 11, 20, 13);
  const heightVh = clampInt(panelHeightVh, 55, 100, 90);
  const translucent = alpha < 1;
  const t = translucent ? clamp((1 - alpha) / 0.5, 0, 1) : 0;
  // 缓出对比度曲线：75% 与 50% 透视下均保证 WCAG >= 4.5:1，100% 保持原值
  const tc = translucent ? (1 - (1 - t) * (1 - t)) : 0;

  const vars = {
    '--fx-panel-alpha': String(alpha),
    '--fx-glass-t': t.toFixed(3),
    '--fx-solid-bg': isDark ? '#1e2026' : '#f5f6fa',
    '--fx-wall-alpha': +(1 - 0.74 * t).toFixed(3),
    '--fx-font-size': `${fontSize}px`,
    '--fx-font-scale': (fontSize / 13).toFixed(4),
    '--fx-panel-vh': `${heightVh}vh`,
    '--fx-panel-dvh': `${heightVh}dvh`,
    '--fx-panel-max-h': `${heightVh}vh`,
    '--fx-panel-max-dh': `${heightVh}dvh`,
  };

  if (!translucent) {
    Object.assign(vars, isDark ? {
      '--fx-bg': '#1e2026', '--fx-header-bg': '#16181d', '--fx-rail-bg': '#1e2025',
      '--fx-input-bg': '#1a202c', '--fx-list-item-bg': '#262c36', '--fx-list-item-hover': '#323a48',
      '--fx-list-item-active': 'rgba(255, 255, 255, 0.08)', '--fx-input-field': '#2d3748',
      '--fx-surface': '#16181d', '--fx-surface-elevated': '#262c36', '--fx-popover-bg': '#1e222b',
      '--fx-radio-bg': '#0c0c0f', '--fx-border': 'rgba(255, 255, 255, 0.1)',
      '--fx-text': '#e2e8f0', '--fx-text-sub': '#9aa5b6', '--fx-time': '#718096', '--fx-text-muted': '#67728a',
    } : {
      '--fx-bg': '#f5f6fa', '--fx-header-bg': '#ffffff', '--fx-rail-bg': '#ededed',
      '--fx-input-bg': '#ffffff', '--fx-list-item-bg': '#ffffff', '--fx-list-item-hover': '#f0f4ff',
      '--fx-list-item-active': '#d9d9d9', '--fx-input-field': '#f7f8fb',
      '--fx-surface': '#ffffff', '--fx-surface-elevated': '#ffffff', '--fx-popover-bg': '#ffffff',
      '--fx-radio-bg': '#ffffff', '--fx-border': 'rgba(200, 200, 200, 0.55)',
      '--fx-text': '#333333', '--fx-text-sub': '#5c6a7d', '--fx-time': '#a0aec0', '--fx-text-muted': '#8a94a4',
    });
  } else if (isDark) {
    Object.assign(vars, {
      '--fx-bg': mixRgba([30, 32, 38, 0.94], [22, 25, 32, 0.54], t),
      '--fx-header-bg': mixRgba([22, 24, 29, 0.86], [14, 17, 23, 0.34], t),
      '--fx-rail-bg': mixRgba([30, 32, 37, 0.90], [16, 19, 25, 0.38], t),
      '--fx-input-bg': mixRgba([26, 32, 44, 0.86], [18, 22, 30, 0.34], t),
      '--fx-list-item-bg': mixRgba([38, 44, 54, 0.88], [34, 40, 50, 0.44], t),
      '--fx-list-item-hover': mixRgba([50, 58, 72, 0.72], [255, 255, 255, 0.14], t),
      '--fx-list-item-active': mixRgba([255, 255, 255, 0.08], [255, 255, 255, 0.14], t),
      '--fx-input-field': mixRgba([45, 55, 72, 0.76], [255, 255, 255, 0.12], t),
      '--fx-surface': mixRgba([22, 24, 29, 0.88], [26, 30, 38, 0.48], t),
      '--fx-surface-elevated': mixRgba([38, 44, 54, 0.90], [38, 44, 54, 0.54], t),
      '--fx-popover-bg': mixRgba([30, 34, 43, 0.96], [24, 28, 36, 0.88], t),
      '--fx-radio-bg': 'transparent',
      '--fx-border': mixRgba([255, 255, 255, 0.10], [255, 255, 255, 0.18], t),
      '--fx-text': mixHex([226, 232, 240], [248, 250, 252], tc),
      '--fx-text-sub': mixHex([154, 165, 182], [216, 226, 238], tc),
      '--fx-time': mixHex([113, 128, 150], [188, 200, 218], tc),
      '--fx-text-muted': mixHex([103, 114, 138], [188, 200, 218], tc),
    });
  } else {
    Object.assign(vars, {
      '--fx-bg': mixRgba([245, 246, 250, 0.94], [248, 250, 254, 0.56], t),
      '--fx-header-bg': mixRgba([255, 255, 255, 0.86], [255, 255, 255, 0.30], t),
      '--fx-rail-bg': mixRgba([237, 237, 237, 0.88], [236, 240, 246, 0.28], t),
      '--fx-input-bg': mixRgba([255, 255, 255, 0.86], [255, 255, 255, 0.28], t),
      '--fx-list-item-bg': mixRgba([255, 255, 255, 0.88], [255, 255, 255, 0.44], t),
      '--fx-list-item-hover': mixRgba([240, 244, 255, 0.88], [255, 255, 255, 0.58], t),
      '--fx-list-item-active': mixRgba([217, 217, 217, 0.72], [15, 23, 42, 0.13], t),
      '--fx-input-field': mixRgba([247, 248, 251, 0.86], [255, 255, 255, 0.42], t),
      '--fx-surface': mixRgba([255, 255, 255, 0.90], [255, 255, 255, 0.48], t),
      '--fx-surface-elevated': mixRgba([255, 255, 255, 0.92], [255, 255, 255, 0.56], t),
      '--fx-popover-bg': mixRgba([255, 255, 255, 0.97], [250, 252, 255, 0.88], t),
      '--fx-radio-bg': 'transparent',
      '--fx-border': mixRgba([200, 200, 200, 0.55], [15, 23, 42, 0.18], t),
      '--fx-text': mixHex([51, 51, 51], [11, 17, 32], tc),
      '--fx-text-sub': mixHex([92, 106, 125], [24, 34, 51], tc),
      '--fx-time': mixHex([160, 174, 192], [34, 46, 64], tc),
      '--fx-text-muted': mixHex([138, 148, 164], [34, 46, 64], tc),
    });
  }

  vars['--fx-wall-alpha'] = String(vars['--fx-wall-alpha']);
  const backdropFilter = translucent
    ? (isDark ? 'blur(22px) saturate(160%) brightness(0.88)' : 'blur(22px) saturate(175%) brightness(1.12)')
    : 'none';
  return { alpha, fontSize, heightVh, translucent, t, vars, backdropFilter };
}
