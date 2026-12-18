/**
 * @file styles.js
 * @description 世界书控制 iOS 18 Liquid Glass 样式表注入与清理（支持深浅双主题与弹簧转场）
 */

import { getHostDoc } from '../../../shared/bridge/tavern-api.js';
import { WB_COMPONENTS_CSS } from './styles-components.js';

const STYLE_ID = 'wuwa-wb-styles';

const WB_SHELL_CSS = `
/* Isolate from SillyTavern host text-shadow (critical for Light mode legibility) */
#wb-switcher-panel, #wb-float-monitor, #wb-switcher-backdrop {
  --shadowWidth: 0;
  --SmartThemeShadowColor: transparent;
  text-shadow: none !important;
}
#wb-switcher-panel *, #wb-float-monitor * {
  text-shadow: none !important;
}
/* Liquid Glass Floating Monitor (#wb-float-monitor) */
#wb-float-monitor{
  position:fixed;width:calc(132px * var(--wb-sc,1.5));box-sizing:border-box;
  background:var(--wb-f-bg,rgba(20,24,34,0.78));
  backdrop-filter:blur(20px) saturate(160%);-webkit-backdrop-filter:blur(20px) saturate(160%);
  border:1px solid var(--wb-f-border,rgba(255,255,255,0.18));
  border-radius:14px;z-index:10002;color:var(--wb-f-text,#f8fafc);
  font-family:-apple-system,BlinkMacSystemFont,"SF Pro Text","PingFang SC","Microsoft YaHei",sans-serif;
  font-size:calc(10px * var(--wb-sc,1.5));
  box-shadow:0 12px 32px rgba(0,0,0,0.34),inset 0 1px 0.5px rgba(255,255,255,0.20);
  overflow:hidden;user-select:none;cursor:move;touch-action:none;
}
#wb-float-monitor[data-theme="light"]{
  box-shadow:0 10px 28px rgba(15,23,42,0.14),inset 0 1px 0.5px rgba(255,255,255,0.82);
}
#wb-float-header{
  background:var(--wb-f-head-bg);
  padding:calc(5px * var(--wb-sc,1.5)) calc(5px * var(--wb-sc,1.5));
  font-weight:600;color:var(--wb-f-head-text);
  border-bottom:0.5px solid var(--wb-f-head-border);
  display:flex;justify-content:space-between;align-items:center;gap:3px;
}
#wb-float-monitor.is-collapsed #wb-float-header{border-bottom-color:transparent}
#wb-float-monitor.is-collapsed #wb-float-list{display:none}
.wb-float-title{
  display:flex;align-items:center;gap:calc(3px * var(--wb-sc,1.5));flex-shrink:0;white-space:nowrap;
  pointer-events:none;font-size:calc(9px * var(--wb-sc,1.5));letter-spacing:-0.01em;
}
.wb-float-status-dot{display:inline-flex;align-items:center;justify-content:center;flex-shrink:0}
.wb-float-status-dot .wb-lamp{width:calc(10px * var(--wb-sc,1.5));height:calc(10px * var(--wb-sc,1.5))}
.wb-float-actions{display:flex;gap:calc(2px * var(--wb-sc,1.5));align-items:center;flex-shrink:0}
.wb-float-act{
  display:inline-flex;align-items:center;justify-content:center;box-sizing:border-box;
  min-width:calc(15px * var(--wb-sc,1.5));height:calc(16px * var(--wb-sc,1.5));
  padding:0 calc(2px * var(--wb-sc,1.5));border-radius:6px;
  cursor:pointer;opacity:0.82;color:var(--wb-f-head-text);
  transition:opacity 0.16s ease,background 0.16s ease;
}
.wb-float-act:hover{opacity:1;background:rgba(128,128,140,0.18)}
.wb-float-act svg{width:calc(9.5px * var(--wb-sc,1.5));height:calc(9.5px * var(--wb-sc,1.5))}
.wb-float-act-expand svg{transition:transform 0.2s cubic-bezier(0.22,1,0.36,1)}
#wb-float-monitor.is-collapsed .wb-float-act-expand svg{transform:rotate(-90deg)}
.wb-float-act-size{font-size:calc(7.5px * var(--wb-sc,1.5));font-weight:700;letter-spacing:-0.02em}
#wb-float-list{
  padding:calc(5px * var(--wb-sc,1.5)) calc(6px * var(--wb-sc,1.5));
  max-height:calc(190px * var(--wb-sc,1.5));overflow-y:auto;
  display:flex;flex-direction:column;gap:calc(3px * var(--wb-sc,1.5));
}
.wb-float-sec{
  display:flex;align-items:center;gap:calc(4px * var(--wb-sc,1.5));
  font-size:calc(8.5px * var(--wb-sc,1.5));color:var(--wb-f-sec-title);font-weight:600;
  padding-bottom:calc(2px * var(--wb-sc,1.5));margin-top:calc(3px * var(--wb-sc,1.5));
  border-bottom:0.5px solid var(--wb-f-sec-border);
}
.wb-float-sec:first-child{margin-top:0}
.wb-float-sec .wb-lamp,.wb-float-item .wb-lamp{width:calc(9.5px * var(--wb-sc,1.5));height:calc(9.5px * var(--wb-sc,1.5))}
.wb-float-item{
  display:flex;align-items:center;gap:calc(4px * var(--wb-sc,1.5));
  padding:calc(2.5px * var(--wb-sc,1.5)) calc(6px * var(--wb-sc,1.5));
  background:var(--wb-f-item-bg);border-radius:7px;color:var(--wb-f-item-text);
  overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
  font-size:calc(9px * var(--wb-sc,1.5));font-weight:500;
}
.wb-float-item.is-pro{background:var(--wb-f-pro-bg);color:var(--wb-f-pro-text)}
.wb-float-item-txt{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.wb-float-more{padding:0 calc(5px * var(--wb-sc,1.5));color:var(--wb-f-more);font-size:calc(8px * var(--wb-sc,1.5))}
.wb-float-toggle-expand{
  padding:calc(2px * var(--wb-sc,1.5)) calc(5px * var(--wb-sc,1.5));border-radius:6px;
  color:var(--wb-f-toggle);font-size:calc(8.5px * var(--wb-sc,1.5));font-weight:600;
  text-align:center;cursor:pointer;user-select:none;
}
.wb-float-toggle-expand:hover{background:rgba(10,132,255,0.12)}
.wb-float-empty{font-size:calc(9px * var(--wb-sc,1.5));color:var(--wb-f-empty);text-align:center;padding:calc(5px * var(--wb-sc,1.5))}

/* Backdrop scrim (viewport-sized so SillyTavern html transform + fixed body at <=1000px never collapses height to 0) */
#wb-switcher-backdrop{
  position:fixed;top:0;left:0;width:100vw;width:100dvw;height:100vh;height:100dvh;z-index:10005;
  background:rgba(8,12,22,0.38);backdrop-filter:blur(4px);-webkit-backdrop-filter:blur(4px);
  animation:wb-backdrop-in 220ms ease both;
}
#wb-switcher-backdrop[data-theme="light"]{background:rgba(15,23,42,0.22)}
#wb-switcher-backdrop.is-closing{animation:wb-backdrop-out 220ms cubic-bezier(0.4,0,0.2,1) forwards;pointer-events:none}

/* Dual-theme luminous lamp tokens (Strict Blue Family vs Vivid Emerald Green) */
#wb-switcher-panel,#wb-float-monitor{
  --wb-lamp-blue-core:#0a84ff;--wb-lamp-blue-glow:rgba(10,132,255,0.32);--wb-lamp-blue-rim:rgba(147,197,253,0.60);
  --wb-lamp-auto-core:#3b82f6;--wb-lamp-auto-glow:rgba(59,130,246,0.32);--wb-lamp-auto-rim:rgba(147,197,253,0.62);
  --wb-lamp-temp-core:#6366f1;--wb-lamp-temp-glow:rgba(99,102,241,0.32);--wb-lamp-temp-rim:rgba(165,180,252,0.62);
  --wb-lamp-green-core:#30d158;--wb-lamp-green-glow:rgba(48,209,88,0.32);--wb-lamp-green-rim:rgba(134,239,172,0.60);
  --wb-lamp-off-fg:rgba(235,235,245,0.46);
}
#wb-switcher-panel[data-theme="light"],#wb-float-monitor[data-theme="light"]{
  --wb-lamp-blue-core:#2563eb;--wb-lamp-blue-glow:rgba(37,99,235,0.22);--wb-lamp-blue-rim:rgba(29,78,216,0.36);
  --wb-lamp-auto-core:#1d4ed8;--wb-lamp-auto-glow:rgba(29,78,216,0.22);--wb-lamp-auto-rim:rgba(30,64,175,0.36);
  --wb-lamp-temp-core:#4338ca;--wb-lamp-temp-glow:rgba(67,56,202,0.22);--wb-lamp-temp-rim:rgba(55,48,163,0.36);
  --wb-lamp-green-core:#16a34a;--wb-lamp-green-glow:rgba(22,163,74,0.22);--wb-lamp-green-rim:rgba(21,128,61,0.36);
  --wb-lamp-off-fg:#64748b;
}
.wb-lamp{display:inline-block;flex-shrink:0;vertical-align:middle;transition:transform 0.16s cubic-bezier(0.22,1,0.36,1),opacity 0.16s ease}
.wb-lamp-pulse{animation:wbLampPulse 200ms cubic-bezier(0.22,1,0.36,1)}
@keyframes wbLampPulse{0%{transform:scale(1)}45%{transform:scale(1.22)}100%{transform:scale(1)}}
.wb-lamp-blue{--wb-lamp-core:var(--wb-lamp-blue-core);--wb-lamp-glow:var(--wb-lamp-blue-glow);--wb-lamp-rim:var(--wb-lamp-blue-rim);filter:drop-shadow(0 0 3px var(--wb-lamp-blue-glow))}
.wb-lamp-blue-auto{--wb-lamp-core:var(--wb-lamp-auto-core);--wb-lamp-glow:var(--wb-lamp-auto-glow);--wb-lamp-rim:var(--wb-lamp-auto-rim);filter:drop-shadow(0 0 3px var(--wb-lamp-auto-glow))}
.wb-lamp-blue-temp{--wb-lamp-core:var(--wb-lamp-temp-core);--wb-lamp-glow:var(--wb-lamp-temp-glow);--wb-lamp-rim:var(--wb-lamp-temp-rim);filter:drop-shadow(0 0 3px var(--wb-lamp-temp-glow))}
.wb-lamp-green{--wb-lamp-core:var(--wb-lamp-green-core);--wb-lamp-glow:var(--wb-lamp-green-glow);--wb-lamp-rim:var(--wb-lamp-green-rim);filter:drop-shadow(0 0 3px var(--wb-lamp-green-glow))}
.wb-lamp-off{color:var(--wb-lamp-off-fg)}

/* Main iOS 18 Liquid Glass Sheet (#wb-switcher-panel) */
#wb-switcher-panel{
  --wb-sheet-bg:rgba(22,24,30,0.84);
  --wb-sheet-border:rgba(255,255,255,0.16);
  --wb-sheet-rim:inset 0 1px 0.5px rgba(255,255,255,0.22),inset 0 -0.5px 0 rgba(255,255,255,0.06);
  --wb-sheet-shadow:0 24px 60px rgba(0,0,0,0.52);
  --wb-fg:#f8fafc;--wb-fg-2:rgba(235,235,245,0.72);--wb-fg-3:rgba(235,235,245,0.48);
  --wb-hairline:rgba(255,255,255,0.11);
  --wb-seg-track:rgba(118,118,128,0.24);--wb-seg-thumb:rgba(99,99,102,0.72);--wb-seg-thumb-shadow:0 2px 6px rgba(0,0,0,0.28);
  --wb-pill-bg:rgba(255,255,255,0.09);--wb-pill-hover:rgba(255,255,255,0.15);
  --wb-search-bg:rgba(118,118,128,0.22);
  --wb-card-bg:rgba(255,255,255,0.06);--wb-card-hover:rgba(255,255,255,0.10);
  --wb-accent:#0a84ff;
  --wb-tint-green-bg:rgba(48,209,88,0.16);--wb-tint-green-fg:#4ade80;--wb-tint-green-bd:rgba(48,209,88,0.34);
  --wb-tint-blue-bg:rgba(10,132,255,0.18);--wb-tint-blue-fg:#60a5fa;--wb-tint-blue-bd:rgba(10,132,255,0.38);
  --wb-tint-sky-bg:rgba(99,102,241,0.20);--wb-tint-sky-fg:#818cf8;--wb-tint-sky-bd:rgba(129,140,248,0.42);
  --wb-tint-cyan-bg:rgba(59,130,246,0.20);--wb-tint-cyan-fg:#60a5fa;--wb-tint-cyan-bd:rgba(96,165,250,0.42);
  --wb-tint-amber-bg:rgba(255,159,10,0.18);--wb-tint-amber-fg:#fcd34d;--wb-tint-amber-bd:rgba(255,159,10,0.32);
  --wb-tint-purple-bg:rgba(191,90,242,0.18);--wb-tint-purple-fg:#e9d5ff;--wb-tint-purple-bd:rgba(191,90,242,0.32);
  --wb-tint-pink-bg:rgba(255,100,130,0.18);--wb-tint-pink-fg:#fda4af;--wb-tint-pink-bd:rgba(255,100,130,0.32);

  position:fixed;top:50vh;top:50dvh;left:50vw;left:50dvw;transform:translate(-50%,-50%);
  width:430px;max-width:calc(100vw - 24px);max-width:calc(100dvw - 24px);max-height:82vh;max-height:82dvh;
  background:var(--wb-sheet-bg);
  backdrop-filter:blur(28px) saturate(180%);-webkit-backdrop-filter:blur(28px) saturate(180%);
  border:1px solid var(--wb-sheet-border);border-radius:22px;
  box-shadow:var(--wb-sheet-shadow),var(--wb-sheet-rim);
  z-index:10006;display:flex;flex-direction:column;overflow:hidden;
  font-family:-apple-system,BlinkMacSystemFont,"SF Pro Text","PingFang SC","Microsoft YaHei",sans-serif;
  color:var(--wb-fg);box-sizing:border-box;
  animation:wb-sheet-enter 260ms cubic-bezier(0.22,1,0.36,1) both;
}
#wb-switcher-panel[data-theme="dark"]{--wb-tint-green-fg:#4ade80}
#wb-switcher-panel[data-theme="light"]{
  --wb-sheet-bg:rgba(246,247,251,0.86);
  --wb-sheet-border:rgba(15,23,42,0.10);
  --wb-sheet-rim:inset 0 1px 0.5px rgba(255,255,255,0.85),inset 0 -0.5px 0 rgba(255,255,255,0.32);
  --wb-sheet-shadow:0 20px 54px rgba(15,23,42,0.18);
  --wb-fg:#0f172a;--wb-fg-2:#475569;--wb-fg-3:#64748b;
  --wb-hairline:rgba(15,23,42,0.09);
  --wb-seg-track:rgba(118,118,128,0.12);--wb-seg-thumb:#ffffff;--wb-seg-thumb-shadow:0 2px 6px rgba(0,0,0,0.08),0 0.5px 1px rgba(0,0,0,0.06);
  --wb-pill-bg:rgba(15,23,42,0.06);--wb-pill-hover:rgba(15,23,42,0.10);
  --wb-search-bg:rgba(118,118,128,0.11);
  --wb-card-bg:rgba(255,255,255,0.78);--wb-card-hover:#ffffff;
  --wb-accent:#2563eb;
  --wb-tint-green-bg:rgba(22,163,74,0.13);--wb-tint-green-fg:#15803d;--wb-tint-green-bd:rgba(22,163,74,0.30);
  --wb-tint-blue-bg:rgba(37,99,235,0.13);--wb-tint-blue-fg:#2563eb;--wb-tint-blue-bd:rgba(37,99,235,0.30);
  --wb-tint-sky-bg:rgba(67,56,202,0.12);--wb-tint-sky-fg:#4338ca;--wb-tint-sky-bd:rgba(67,56,202,0.30);
  --wb-tint-cyan-bg:rgba(29,78,216,0.13);--wb-tint-cyan-fg:#1d4ed8;--wb-tint-cyan-bd:rgba(29,78,216,0.32);
  --wb-tint-amber-bg:rgba(217,119,6,0.13);--wb-tint-amber-fg:#b45309;--wb-tint-amber-bd:rgba(217,119,6,0.24);
  --wb-tint-purple-bg:rgba(147,51,234,0.12);--wb-tint-purple-fg:#7e22ce;--wb-tint-purple-bd:rgba(147,51,234,0.22);
  --wb-tint-pink-bg:rgba(225,29,72,0.11);--wb-tint-pink-fg:#be123c;--wb-tint-pink-bd:rgba(225,29,72,0.22);
}
#wb-switcher-panel.is-closing{animation:wb-sheet-exit 220ms cubic-bezier(0.4,0,0.2,1) forwards;pointer-events:none}
#wb-switcher-panel.wb-custom-pos{transform:none;animation:none}
#wb-switcher-panel.wb-custom-pos.is-closing{animation:wb-sheet-custom-exit 220ms cubic-bezier(0.4,0,0.2,1) forwards;pointer-events:none}
#wb-switcher-panel.is-dragging{transition:none !important;animation:none !important;user-select:none}

.wb-sheet-grabber{display:none;width:36px;height:4px;border-radius:999px;background:var(--wb-fg-3);opacity:0.45;margin:8px auto 0;flex-shrink:0;cursor:grab;touch-action:none;user-select:none}
.wb-panel-head{padding:14px 16px 10px;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-shrink:0;cursor:grab;touch-action:none;user-select:none}
#wb-switcher-panel.is-dragging .wb-panel-head,#wb-switcher-panel.is-dragging .wb-sheet-grabber{cursor:grabbing}
.wb-panel-head-l{display:flex;align-items:center;gap:6px;min-width:0}
.wb-panel-head h3{margin:0;font-size:17px;font-weight:700;letter-spacing:-0.02em;color:var(--wb-fg);white-space:nowrap}
.wb-back-btn{
  display:inline-flex;align-items:center;gap:2px;height:28px;padding:0 9px 0 5px;
  border-radius:999px;border:none;background:var(--wb-pill-bg);color:var(--wb-accent);
  cursor:pointer;font-size:12.5px;font-weight:600;white-space:nowrap;font-family:inherit;
  transition:background 0.16s ease,transform 0.14s ease;
}
.wb-back-btn:hover{background:var(--wb-pill-hover)}
.wb-back-btn:active{transform:scale(0.95)}
.wb-panel-head-r{display:flex;align-items:center;gap:6px;flex-shrink:0}
#wb-simp-trad-toggle{
  height:28px;padding:0 10px;border-radius:999px;cursor:pointer;
  font-size:12px;font-weight:600;white-space:nowrap;font-family:inherit;
  background:var(--wb-tint-purple-bg);color:var(--wb-tint-purple-fg);
  border:0.5px solid var(--wb-tint-purple-bd);transition:background 0.16s ease;
}
#wb-theme-toggle,#wb-switcher-close{
  width:30px;height:30px;border-radius:50%;border:0.5px solid var(--wb-hairline);
  background:var(--wb-pill-bg);color:var(--wb-fg-2);cursor:pointer;padding:0;
  display:inline-flex;align-items:center;justify-content:center;
  transition:background 0.16s ease,color 0.16s ease,transform 0.14s ease;
}
#wb-theme-toggle:hover,#wb-switcher-close:hover{background:var(--wb-pill-hover);color:var(--wb-fg)}
#wb-theme-toggle:active,#wb-switcher-close:active{transform:scale(0.92)}
.wb-svg-ico{display:block;flex-shrink:0}

/* Native iOS 4-tab segmented control */
.wb-panel-tabs{
  display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:2px;
  padding:3px;border-radius:11px;margin:0 14px 10px;
  background:var(--wb-seg-track);flex-shrink:0;
}
.wb-tab-btn{
  height:30px;padding:0 6px;border:none;border-radius:8.5px;
  background:transparent;color:var(--wb-fg-2);cursor:pointer;
  font-size:13px;font-weight:600;white-space:nowrap;font-family:inherit;
  transition:background 0.2s ease,color 0.2s ease,box-shadow 0.2s ease;
}
.wb-tab-btn.is-active{background:var(--wb-seg-thumb);color:var(--wb-fg);box-shadow:var(--wb-seg-thumb-shadow)}

/* Controls block */
.wb-panel-controls{padding:0 14px 10px;display:flex;flex-direction:column;gap:8px;flex-shrink:0}
.wb-toolbar-row{display:flex;gap:6px;align-items:center;flex-wrap:nowrap}
.wb-tb-btn{
  height:32px;padding:0 9px;min-width:0;border-radius:10px;
  border:0.5px solid var(--wb-hairline);background:var(--wb-pill-bg);color:var(--wb-fg);
  cursor:pointer;font-size:12px;font-weight:600;white-space:nowrap;font-family:inherit;
  display:inline-flex;align-items:center;justify-content:center;gap:5px;
  transition:background 0.16s ease,border-color 0.16s ease,transform 0.14s ease;
}
.wb-tb-btn:hover{background:var(--wb-pill-hover)}
.wb-tb-btn:active{transform:scale(0.96)}
#wb-toggle-auto{flex:1.25;justify-content:space-between;padding:0 8px 0 10px}
#wb-toggle-auto.is-on{background:var(--wb-tint-green-bg);color:var(--wb-tint-green-fg);border-color:var(--wb-tint-green-bd)}
.wb-auto-pill{
  position:relative;width:30px;height:18px;border-radius:999px;
  background:rgba(120,120,128,0.34);flex-shrink:0;transition:background 0.2s ease;
}
.wb-auto-pill::after{
  content:"";position:absolute;top:2px;left:2px;width:14px;height:14px;border-radius:50%;
  background:#ffffff;box-shadow:0 1px 3px rgba(0,0,0,0.24);transition:transform 0.2s cubic-bezier(0.22,1,0.36,1);
}
#wb-toggle-auto.is-on .wb-auto-pill{background:var(--wb-lamp-green-core,#30d158)}
#wb-toggle-auto.is-on .wb-auto-pill::after{transform:translateX(12px)}
#wb-toggle-float{flex:1}
#wb-toggle-float.is-on{background:var(--wb-tint-blue-bg);color:var(--wb-tint-blue-fg);border-color:var(--wb-tint-blue-bd)}
#wb-float-size{min-width:44px}
#wb-float-size.is-on{background:var(--wb-tint-amber-bg);color:var(--wb-tint-amber-fg);border-color:var(--wb-tint-amber-bd)}
#wb-current-book-display{
  font-size:11.5px;font-weight:500;color:var(--wb-fg-2);text-align:center;
  overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:0 4px;
}
#wb-current-book-display.is-warn{color:#ef4444}
.wb-search-wrap{position:relative;display:flex;align-items:center}
.wb-search-ico{position:absolute;left:11px;color:var(--wb-fg-3);pointer-events:none}
#wb-switcher-search{
  width:100%;height:36px;box-sizing:border-box;padding:0 32px 0 32px;
  border-radius:10px;border:none;outline:none;
  background:var(--wb-search-bg);color:var(--wb-fg);font-size:14px;font-family:inherit;
}
#wb-switcher-search::placeholder{color:var(--wb-fg-3)}
#wb-switcher-search-clear{
  display:none;position:absolute;right:8px;top:50%;transform:translateY(-50%);
  width:20px;height:20px;border-radius:50%;align-items:center;justify-content:center;
  cursor:pointer;color:var(--wb-fg-2);background:var(--wb-pill-bg);font-size:11px;line-height:1;user-select:none;
}

/* Scroll list & footer */
#wb-switcher-list{
  flex:1;min-height:120px;overflow-y:auto;padding:2px 14px 12px;
  display:flex;flex-direction:column;gap:7px;overscroll-behavior:contain;
}
.wb-panel-foot{
  padding:9px 14px;text-align:center;font-size:11.5px;color:var(--wb-fg-3);
  border-top:0.5px solid var(--wb-hairline);flex-shrink:0;
}
.wb-hl{background:rgba(10,132,255,0.22);color:inherit;border-radius:4px;padding:0 2px;font-weight:700}
#wb-switcher-panel[data-theme="light"] .wb-hl{background:rgba(37,99,235,0.16);color:#1d4ed8}
.wb-msg-muted{text-align:center;color:var(--wb-fg-3);padding:28px 16px;font-size:13px}
.wb-msg-error{text-align:center;color:#ef4444;padding:28px 16px;font-size:13px}

@keyframes wb-backdrop-in{from{opacity:0}to{opacity:1}}
@keyframes wb-backdrop-out{from{opacity:1}to{opacity:0}}
@keyframes wb-sheet-enter{
  from{opacity:0;transform:translate(-50%,-50%) scale(0.94) translateY(14px)}
  to{opacity:1;transform:translate(-50%,-50%) scale(1) translateY(0)}
}
@keyframes wb-sheet-exit{
  from{opacity:1;transform:translate(-50%,-50%) scale(1)}
  to{opacity:0;transform:translate(-50%,-50%) scale(0.95) translateY(8px)}
}
@keyframes wb-sheet-custom-exit{
  from{opacity:1;transform:scale(1)}
  to{opacity:0;transform:scale(0.95) translateY(8px)}
}

/* Mobile centered glass sheet (immune to host html 0px collapse, leaves tap room top/bottom) */
@media (max-width:560px){
  #wb-float-monitor.wb-float-hidden-under-sheet,body:has(#wb-switcher-panel) #wb-float-monitor{display:none !important}
  #wb-switcher-panel{
    width:calc(100vw - 24px);width:calc(100dvw - 24px);max-width:430px;max-height:78vh;max-height:78dvh;
    border-radius:22px;
  }
  .wb-sheet-grabber{display:block}
  .wb-panel-head{padding:8px 14px 10px}
}
@media (max-width:767px),(prefers-reduced-motion:reduce){
  #wb-switcher-backdrop{backdrop-filter:none;-webkit-backdrop-filter:none}
}
@media (prefers-reduced-motion:reduce){
  #wb-switcher-panel,#wb-switcher-panel.is-closing,#wb-switcher-backdrop,#wb-switcher-backdrop.is-closing,
  .wb-float-act-expand svg,.wb-other-l1-meta svg,.wb-other-l2-caret svg,.wb-lamp,.wb-lamp-pulse{
    animation:none !important;transition:none !important;
  }
}
`;

const CSS_TEXT = `${WB_SHELL_CSS}\n${WB_COMPONENTS_CSS}`;

export function ensureWbStyles() {
  const doc = getHostDoc();
  if (!doc || !doc.head) return;
  let styleEl = doc.getElementById(STYLE_ID);
  if (!styleEl) {
    styleEl = doc.createElement('style');
    styleEl.id = STYLE_ID;
    doc.head.appendChild(styleEl);
  }
  if (styleEl.textContent !== CSS_TEXT) {
    styleEl.textContent = CSS_TEXT;
  }
}

export function removeWbStyles() {
  const doc = getHostDoc();
  if (!doc) return;
  const styleEl = doc.getElementById(STYLE_ID);
  if (styleEl && styleEl.parentNode) {
    styleEl.parentNode.removeChild(styleEl);
  }
}
