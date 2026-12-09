/**
 * @file styles.js
 * @description 世界书控制共享样式表注入与清理（替代高频重复内联 style 字符串）
 */

import { getHostDoc } from '../../../shared/bridge/tavern-api.js';

const STYLE_ID = 'wuwa-wb-styles';

const CSS_TEXT = `
#wb-float-monitor{position:fixed;width:calc(115px * var(--wb-sc,1.5));background:var(--wb-f-bg);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);border:1px solid var(--wb-f-border);border-radius:6px;z-index:10001;color:var(--wb-f-text);font-family:sans-serif;font-size:calc(10px * var(--wb-sc,1.5));box-shadow:0 4px 10px rgba(0,0,0,0.5);overflow:hidden;user-select:none;cursor:move;touch-action:none}
#wb-float-header{background:var(--wb-f-head-bg);background-image:linear-gradient(90deg,rgba(56,189,248,0.15),transparent);padding:calc(3px * var(--wb-sc,1.5)) calc(4px * var(--wb-sc,1.5));font-weight:bold;color:var(--wb-f-head-text);border-bottom:1px solid var(--wb-f-head-border);display:flex;justify-content:space-between;align-items:center}
.wb-float-title{display:flex;align-items:center;gap:3px;pointer-events:none;font-size:calc(9px * var(--wb-sc,1.5))}
.wb-float-actions{display:flex;gap:6px;align-items:center}
.wb-float-act{cursor:pointer;opacity:0.85;transition:0.2s}
.wb-float-act-dark{font-size:calc(10px * var(--wb-sc,1.5))}
.wb-float-act-size{font-size:calc(11px * var(--wb-sc,1.5))}
.wb-float-act-close{font-size:calc(12px * var(--wb-sc,1.5))}
#wb-float-list{padding:calc(3px * var(--wb-sc,1.5));max-height:calc(180px * var(--wb-sc,1.5));overflow-y:auto;display:flex;flex-direction:column;gap:2px}
.wb-float-sec{font-size:calc(9px * var(--wb-sc,1.5));color:var(--wb-f-sec-title);font-weight:bold;border-bottom:1px dashed var(--wb-f-sec-border);padding-bottom:1px;margin-bottom:1px;margin-top:3px}
.wb-float-sec:first-child{margin-top:0}
.wb-float-item{padding:calc(1px * var(--wb-sc,1.5)) calc(3px * var(--wb-sc,1.5));background:var(--wb-f-item-bg);border-left:2px solid var(--wb-f-accent,#48bb78);border-radius:2px;color:var(--wb-f-item-text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;margin-bottom:1px;font-size:calc(9px * var(--wb-sc,1.5))}
.wb-float-item.is-pro{background:var(--wb-f-pro-bg);color:var(--wb-f-pro-text)}
.wb-float-more{padding:calc(1px * var(--wb-sc,1.5)) calc(3px * var(--wb-sc,1.5));color:var(--wb-f-more);font-size:calc(8px * var(--wb-sc,1.5));font-style:italic}
.wb-float-toggle-expand{padding:calc(1px * var(--wb-sc,1.5)) calc(3px * var(--wb-sc,1.5));color:var(--wb-f-toggle);font-size:calc(8px * var(--wb-sc,1.5));text-align:center;cursor:pointer;user-select:none}
.wb-float-empty{font-size:calc(9px * var(--wb-sc,1.5));color:var(--wb-f-empty);text-align:center;padding:3px}

#wb-switcher-panel{position:fixed;top:5%;left:50%;transform:translateX(-50%);width:400px;max-width:90vw;max-height:90vh;background:#1a202c;border:1px solid #2d3748;border-radius:10px;z-index:9999;display:flex;flex-direction:column;box-shadow:0 10px 25px rgba(0,0,0,0.5);font-family:sans-serif;color:#e2e8f0}
.wb-panel-head{padding:15px;border-bottom:1px solid #2d3748;display:flex;justify-content:space-between;align-items:center}
.wb-panel-head h3{margin:0;font-size:16px;font-weight:bold}
.wb-panel-head-r{display:flex;align-items:center;gap:8px}
#wb-simp-trad-toggle{background:rgba(159,122,234,0.3);color:#d6bcfa;border:1px solid #9f7aea;padding:4px 10px;border-radius:4px;cursor:pointer;font-size:12px;font-weight:bold;white-space:nowrap}
#wb-switcher-close{background:transparent;border:none;color:#a0aec0;cursor:pointer;font-size:18px}
.wb-panel-tabs{display:flex;border-bottom:1px solid #2d3748}
.wb-tab-btn{flex:1;padding:10px;white-space:nowrap;font-size:clamp(11px,2.8vw,14px);background:transparent;color:#a0aec0;border:none;cursor:pointer;font-weight:bold}
.wb-tab-btn.is-active{background:#2b6cb0;color:white}
.wb-panel-controls{padding:10px 15px;background:rgba(0,0,0,0.2);display:flex;flex-direction:column;gap:10px}
.wb-toolbar-row{display:flex;gap:5px;flex-wrap:nowrap;white-space:nowrap;overflow:hidden}
.wb-tb-btn{min-width:0;color:white;border:none;padding:clamp(2px,1vw,5px);border-radius:4px;cursor:pointer;font-size:clamp(9px,2.5vw,12px);background:#4a5568}
#wb-current-book-display{font-size:12px;color:#63b3ed;text-align:center}
.wb-search-wrap{position:relative}
#wb-switcher-search{width:100%;box-sizing:border-box;padding:8px 28px 8px 8px;border-radius:5px;border:1px solid #2d3748;background:#2d3748;color:white}
#wb-switcher-search-clear{display:none;position:absolute;right:9px;top:50%;transform:translateY(-50%);cursor:pointer;color:#718096;font-size:13px;line-height:1;user-select:none}
#wb-global-btns,#wb-virgin-btns{display:flex;gap:10px}
#wb-switcher-list{flex:1;overflow-y:auto;padding:10px;display:flex;flex-direction:column;gap:5px}
.wb-panel-foot{padding:8px;text-align:center;font-size:12px;color:#718096;border-top:1px solid #2d3748}
.wb-msg-muted{text-align:center;color:#718096;padding:20px}
.wb-msg-error{text-align:center;color:#fc8181;padding:20px}

.wb-gbtn{flex:1;color:white;border:none;padding:5px;border-radius:4px;cursor:pointer;font-weight:bold;opacity:0.9;font-size:12px}
.wb-gbtn-lg{flex:1;color:white;border:none;padding:8px;border-radius:5px;cursor:pointer;font-weight:bold;opacity:0.9}
.wb-vbtn{flex:1;color:white;border:none;padding:3px 6px;border-radius:4px;cursor:pointer;font-weight:bold;opacity:0.9;font-size:11px}

.wb-item-row{display:flex;justify-content:space-between;align-items:center;padding:10px;background:rgba(255,255,255,0.05);border-radius:6px;border-left:3px solid transparent}
.wb-item-row.is-dim{opacity:0.4;background:rgba(255,255,255,0.02)}
.wb-item-left{display:flex;align-items:center;flex:1;overflow:hidden;margin-right:10px}
.wb-item-name{font-weight:bold;color:#e2e8f0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.wb-item-actions{display:flex;align-items:center;gap:5px}
.wb-btn-pin{cursor:pointer;color:#718096;margin-right:4px;font-size:14px;user-select:none;flex-shrink:0}
.wb-btn-pin.is-pinned{color:#ecc94b}
.wb-btn-virgin{color:white;border:none;padding:5px 6px;border-radius:3px;cursor:pointer;font-size:12px;margin-right:5px;font-weight:bold;background:#9f7aea}
.wb-btn-virgin.is-virgin{background:#f687b3}
.wb-seg-box{display:flex;gap:2px;background:#2d3748;padding:2px;border-radius:4px}
.wb-seg-btn{background:transparent;color:#a0aec0;border:none;padding:5px 12px;border-radius:3px;cursor:pointer;font-size:12px;transition:0.2s}
.wb-btn-pro.is-on{background:#48bb78;color:white}
.wb-btn-lite.is-on{background:#4299e1;color:white}

.wb-story-name{font-weight:bold;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;margin-right:10px;color:#a0aec0;opacity:0.6}
.wb-story-name.is-disabled{color:#718096;opacity:1}
.wb-story-name.is-active{color:white;opacity:1}
.wb-story-name.is-active-sum{color:#d6bcfa;opacity:1}
.wb-strategy-btn{padding:4px 8px;border-radius:3px;cursor:pointer;font-size:11px;transition:0.2s;border:1px solid currentColor}
.wb-strategy-btn[data-mode="manualBlue"]{background:rgba(66,153,225,0.2);color:#63b3ed}
.wb-strategy-btn[data-mode="tempBlue"]{background:rgba(56,189,248,0.2);color:#38bdf8}
.wb-strategy-btn[data-mode="autoBlue"]{background:rgba(79,209,224,0.2);color:#4fd1e0}
.wb-strategy-btn[data-mode="green"]{background:rgba(72,187,120,0.2);color:#9ae6b4}
.wb-toggle-btn{width:50px;color:white;border:none;padding:5px 10px;border-radius:3px;cursor:pointer;font-size:12px;transition:0.2s;background:#4a5568}

.wb-other-topbar{display:flex;gap:4px;align-items:center;flex-wrap:nowrap;overflow:hidden;width:100%}
.wb-other-swrap{position:relative;flex:1;display:flex;min-width:50px}
#wb-other-search{width:100%;min-width:0;box-sizing:border-box;padding:5px 22px 5px 7px;border-radius:4px;border:1px solid #2d3748;background:#2d3748;color:white;font-size:clamp(10px,2.2vw,12px)}
#wb-other-search-clear{position:absolute;right:7px;top:50%;transform:translateY(-50%);cursor:pointer;color:#718096;font-size:12px;line-height:1;user-select:none}
.wb-other-tbtn{background:#4a5568;color:white;border:none;padding:5px 8px;border-radius:4px;cursor:pointer;font-size:clamp(10px,2.2vw,12px);white-space:nowrap}
#wb-other-token-badge{color:#d6bcfa;font-size:clamp(10px,2vw,12px);white-space:nowrap;max-width:35%;overflow:hidden;text-overflow:ellipsis}
.wb-other-l1{margin:6px 0;border:1px solid #2d3748;border-radius:6px;overflow:hidden;flex-shrink:0}
.wb-other-l1-head{padding:8px 10px;background:#2d3748;color:#e2e8f0;cursor:pointer;display:flex;justify-content:space-between;align-items:center;font-weight:bold;font-size:13px}
.wb-other-l1-body{display:none;padding:4px 6px}
.wb-other-l2{margin:3px 0}
.wb-other-l2-head{padding:4px 8px;background:#3a4357;color:#cbd5e0;cursor:pointer;display:flex;justify-content:space-between;align-items:center;font-size:12px;border-radius:3px}
.wb-other-l2-allon{background:#2f8f5b;color:white;border:none;padding:1px 6px;border-radius:2px;cursor:pointer;font-size:10px;margin-left:auto}
.wb-other-l2-alloff{background:#744256;color:white;border:none;padding:1px 6px;border-radius:2px;cursor:pointer;font-size:10px;margin-left:2px}
.wb-other-l2-body{display:none;padding:4px 2px;grid-template-columns:repeat(2,minmax(0,1fr));gap:3px 8px}
.wb-other-item{display:flex;align-items:center;justify-content:space-between;padding:3px 6px;background:rgba(255,255,255,0.03);border:1px solid transparent;border-radius:3px;cursor:pointer;font-size:12px;min-width:0;overflow:hidden}
.wb-other-item.is-trig{background:rgba(236,201,75,0.18);border-color:#ecc94b}
.wb-other-item-lbl{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#718096}
.wb-other-item.is-on .wb-other-item-lbl{color:#e2e8f0}
.wb-other-dot{width:10px;height:10px;border-radius:50%;background:#4a5568;flex-shrink:0}
.wb-other-item.is-on .wb-other-dot{background:#48bb78}
.wb-other-item.is-on.is-trig .wb-other-dot{background:#ecc94b}
`;

export function ensureWbStyles() {
  const doc = getHostDoc();
  if (!doc || !doc.head) return;
  let styleEl = doc.getElementById(STYLE_ID);
  if (!styleEl) {
    styleEl = doc.createElement('style');
    styleEl.id = STYLE_ID;
    styleEl.textContent = CSS_TEXT;
    doc.head.appendChild(styleEl);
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
