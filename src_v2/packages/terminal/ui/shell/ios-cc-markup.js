/**
 * @file ui/shell/ios-cc-markup.js
 * @description 全局控制中心纯静态 SVG 图标与 Bento 面板模板构建器
 */

const svg = (d, s = 18) =>
  `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;

export const CC_BTN_ICON = svg('<path d="M4 7h7M15 7h5M4 17h5M13 17h7"/><circle cx="13" cy="7" r="2.2"/><circle cx="11" cy="17" r="2.2"/>', 15);

export const ICONS = {
  ccBtn: CC_BTN_ICON,
  api: svg('<path d="M9 4v4M15 4v4M6.5 8h11v3a5.5 5.5 0 0 1-11 0V8ZM12 16.5V20.5"/>'),
  auto: svg('<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.8 10.6c.6.5 1 1.2 1.2 2h5.2c.2-.8.6-1.5 1.2-2A6 6 0 0 0 12 3Z"/>'),
  theme: svg('<path d="M12.2 4.2A7.8 7.8 0 1 0 19.8 12.8A6 6 0 0 1 12.2 4.2Z"/>'),
  dnd: svg('<path d="M18 8a6 6 0 0 0-9.3-5M6.2 6.2A6 6 0 0 0 6 8c0 7-3 9-3 9h14M13.7 21a2 2 0 0 1-3.4 0M3 3l18 18"/>'),
  bgm: svg('<path d="M9 18V6l11-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>'),
  oracle: svg('<path d="M2.8 12c2.6-5.8 8.5-6.2 13-1.3 1.7-2 3.4-3.1 5.1-3.6-2 3-2 6.8 0 9.8-1.7-.5-3.4-1.6-5.1-3.6-4.5 4.9-10.4 4.5-13-1.3Z"/><path d="M9.7 9.6c1.05 1.4 1.05 3.4 0 4.8"/><circle cx="6.7" cy="11.2" r="1" fill="currentColor" stroke="none"/>'),
  opacity: svg('<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.2M12 19.3v2.2M4.9 4.9l1.6 1.6M17.5 17.5l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.9 19.1l1.6-1.6M17.5 6.5l1.6-1.6"/>', 17),
  volume: svg('<path d="M11 5L6 9H3v6h3l5 4V5Z"/><path class="cc-vol-wave" d="M15.5 8.5a5 5 0 0 1 0 7M18.3 5.8a8.8 8.8 0 0 1 0 12.4"/>', 17),
  classic: svg('<rect x="3.5" y="4.5" width="17" height="15" rx="3"/><path d="M9 4.5v15"/>', 17),
  home: svg('<path d="M3.5 10.5 12 4l8.5 6.5"/><path d="M5.5 9.5V19a1.5 1.5 0 0 0 1.5 1.5h10a1.5 1.5 0 0 0 1.5-1.5V9.5"/><path d="M9.5 20.5v-5.5h5v5.5"/>', 16),
  settings: svg('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.01a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/>', 16),
};

export function buildCcMarkup() {
  return '<section class="ios-quick" aria-label="控制中心"><div class="cc-head"><b>控制中心</b><div class="cc-head-acts">' +
    '<button type="button" class="cc-micro" data-cc="reset-pos" hidden>复位</button>' +
    '<button type="button" class="cc-micro" data-cc="edit" hidden>编辑</button>' +
    '<button type="button" class="cc-close" data-cc="close" data-ios="close" aria-label="关闭控制中心">×</button></div></div><div class="cc-grid">' +
    `<button type="button" class="cc-tile cc-span2" data-cc="api" aria-pressed="false" title="点击开关 · 长按进入独立 API 设置"><span class="cc-ico">${ICONS.api}</span><span class="cc-txt"><b>独立 API</b><small data-cc-sub="api">酒馆主API</small></span></button>` +
    `<button type="button" class="cc-tile cc-span2" data-cc="auto" title="点击开关 · 长按进入世界书控制"><span class="cc-ico">${ICONS.auto}</span><span class="cc-txt"><b>自动控灯</b><small data-cc-sub="auto">世界书</small></span></button>` +
    `<div class="cc-cluster"><button type="button" class="cc-circ" data-cc="theme" aria-pressed="false"><span class="cc-circ-dot">${ICONS.theme}</span><span>深色模式</span></button><button type="button" class="cc-circ" data-cc="dnd" aria-pressed="false"><span class="cc-circ-dot">${ICONS.dnd}</span><span>消息勿扰</span></button><button type="button" class="cc-circ" data-cc="bgm" aria-pressed="false"><span class="cc-circ-dot">${ICONS.bgm}</span><span>自动配乐</span></button><button type="button" class="cc-circ" data-cc="oracle-auto" aria-pressed="false" aria-label="故事神鱼自动检查剧情" title="点击开关 · 长按进入神鱼设置"><span class="cc-circ-dot">${ICONS.oracle}</span><span>剧情检查</span></button></div>` +
    `<div class="cc-vslider" data-cc-slider="opacity" role="slider" tabindex="0" aria-label="不透明度" aria-valuemin="50" aria-valuemax="100" aria-valuenow="100" style="--cc-pct:100%"><div class="cc-vslider-fill"></div><span class="cc-vslider-val" data-cc-val="opacity">100%</span><button type="button" class="cc-vslider-btn" data-cc-slider-tap="opacity" title="点击重置不透明度" aria-label="重置不透明度">${ICONS.opacity}</button><span class="cc-vslider-lbl">不透明度</span></div>` +
    `<div class="cc-vslider" data-cc-slider="volume" role="slider" tabindex="0" aria-label="音量" aria-valuemin="0" aria-valuemax="100" aria-valuenow="85" style="--cc-pct:85%"><div class="cc-vslider-fill"></div><span class="cc-vslider-val" data-cc-val="volume">85%</span><button type="button" class="cc-vslider-btn" data-cc-slider-tap="volume" title="点击静音或恢复" aria-label="静音切换">${ICONS.volume}</button><span class="cc-vslider-lbl">音量</span></div>` +
    '<div class="cc-stepper cc-span2"><span class="cc-aa" aria-hidden="true">Aa</span><button type="button" class="cc-step-btn" data-cc="font-dec" aria-label="减小字号">−</button><span class="cc-step-val" data-cc-val="font">13px</span><button type="button" class="cc-step-btn" data-cc="font-inc" aria-label="增大字号">+</button></div>' +
    `<button type="button" class="cc-tile cc-span2 cc-row-compact" data-cc="to-classic"><span class="cc-ico">${ICONS.classic}</span><span class="cc-txt"><b data-cc-lbl="home-mode">切经典布局</b></span></button>` +
    `<button type="button" class="cc-tile cc-span4 cc-row-compact" data-cc="settings"><span class="cc-ico">${ICONS.settings}</span><span class="cc-txt"><b>终端设置</b></span></button>` +
    `<button type="button" class="cc-tile cc-span2 cc-row-compact" data-cc="home" hidden><span class="cc-ico">${ICONS.home}</span><span class="cc-txt"><b>返回主页</b></span></button>` +
    `<div class="cc-radio-bar cc-span4" hidden><button type="button" class="cc-radio-open" data-cc="open-radio" aria-label="打开先约电台"><span class="cc-radio-thumb">${ICONS.bgm}<img alt="" hidden referrerpolicy="no-referrer"></span><b data-cc-radio="title">先约电台</b></button><div class="cc-radio-acts"><button type="button" data-cc="radio-prev" aria-label="上一首"><svg width="14" height="14" viewBox="0 0 20 20" fill="currentColor"><path d="M4 4h2v12H4zm12 0L7 10l9 6z"/></svg></button><button type="button" data-cc="radio-toggle" aria-label="播放"><svg width="15" height="15" viewBox="0 0 20 20" fill="currentColor"><path d="M5 3v14l12-7z"/></svg></button><button type="button" data-cc="radio-next" aria-label="下一首"><svg width="14" height="14" viewBox="0 0 20 20" fill="currentColor"><path d="M14 4h2v12h-2zM4 4l9 6-9 6z"/></svg></button></div></div></div></section>`;
}
