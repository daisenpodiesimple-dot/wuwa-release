/**
 * @file styles-components.js
 * @description 世界书控制面板内部组件样式（角色卡片、分段按钮、iOS 胶囊开关、剧情策略标签、条目折叠树）
 */

export const WB_COMPONENTS_CSS = `
/* Global batch action rows */
#wb-global-btns,#wb-virgin-btns{display:flex;gap:8px}
.wb-gbtn,.wb-gbtn-lg,.wb-vbtn{
  flex:1;display:inline-flex;align-items:center;justify-content:center;gap:5px;
  border:0.5px solid var(--wb-hairline);border-radius:10px;cursor:pointer;
  font-weight:600;transition:transform 0.15s ease,background 0.18s ease,opacity 0.18s ease;
  font-family:inherit;white-space:nowrap;
}
.wb-gbtn{height:32px;padding:0 10px;font-size:12.5px}
.wb-gbtn-lg{height:34px;padding:0 12px;font-size:13px}
.wb-vbtn{height:28px;padding:0 8px;font-size:11.5px;border-radius:8.5px}
.wb-gbtn:active,.wb-gbtn-lg:active,.wb-vbtn:active{transform:scale(0.97)}
.wb-gbtn-pro{background:var(--wb-tint-green-bg);color:var(--wb-tint-green-fg);border-color:var(--wb-tint-green-bd)}
.wb-gbtn-lite{background:var(--wb-tint-blue-bg);color:var(--wb-tint-blue-fg);border-color:var(--wb-tint-blue-bd)}
.wb-gbtn-story{background:var(--wb-tint-amber-bg);color:var(--wb-tint-amber-fg);border-color:var(--wb-tint-amber-bd)}
.wb-gbtn-summary{background:var(--wb-tint-purple-bg);color:var(--wb-tint-purple-fg);border-color:var(--wb-tint-purple-bd)}
.wb-gbtn-muted{background:var(--wb-pill-bg);color:var(--wb-fg-2)}
.wb-vbtn-virgin{background:var(--wb-tint-pink-bg);color:var(--wb-tint-pink-fg);border-color:var(--wb-tint-pink-bd)}
.wb-vbtn-nonvirgin{background:var(--wb-tint-purple-bg);color:var(--wb-tint-purple-fg);border-color:var(--wb-tint-purple-bd)}

/* Inset grouped cards (Chars / Stories / Summaries) */
.wb-item-row{
  display:flex;justify-content:space-between;align-items:center;gap:8px;
  padding:10px 12px;border-radius:13px;
  background:var(--wb-card-bg);border:0.5px solid var(--wb-hairline);
  transition:background 0.16s ease,border-color 0.16s ease;
}
.wb-item-row:hover{background:var(--wb-card-hover)}
.wb-item-row.is-dim{opacity:0.46}
.wb-item-left{display:flex;align-items:center;gap:6px;flex:1;min-width:0;overflow:hidden}
.wb-char-lamp,.wb-story-lamp,.wb-other-lamp{display:inline-flex;align-items:center;justify-content:center;flex-shrink:0}
.wb-story-lamp.is-standby{opacity:0.46}
.wb-item-name{
  font-size:14px;font-weight:600;color:var(--wb-fg);
  overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
}
.wb-item-actions{display:flex;align-items:center;gap:6px;flex-shrink:0}

/* Pin star & virgin pill */
.wb-btn-pin{
  display:inline-flex;align-items:center;justify-content:center;
  width:24px;height:24px;border-radius:7px;cursor:pointer;
  color:var(--wb-fg-3);background:transparent;border:none;padding:0;
  user-select:none;flex-shrink:0;transition:color 0.18s ease,transform 0.15s ease;
}
.wb-btn-pin:hover{color:var(--wb-fg-2)}
.wb-btn-pin:active{transform:scale(0.88)}
.wb-btn-pin.is-pinned{color:#f59e0b}
.wb-btn-virgin{
  height:26px;padding:0 8px;border-radius:999px;cursor:pointer;
  font-size:11.5px;font-weight:600;white-space:nowrap;
  border:0.5px solid var(--wb-tint-purple-bd);
  background:var(--wb-tint-purple-bg);color:var(--wb-tint-purple-fg);
  transition:background 0.18s ease,color 0.18s ease,transform 0.15s ease;
}
.wb-btn-virgin.is-virgin{
  border-color:var(--wb-tint-pink-bd);
  background:var(--wb-tint-pink-bg);color:var(--wb-tint-pink-fg);
}
.wb-btn-virgin:active{transform:scale(0.95)}

/* Pro / Lite mini segmented control */
.wb-seg-box{
  display:inline-flex;align-items:center;gap:2px;
  padding:2.5px;border-radius:9px;
  background:var(--wb-seg-track);
}
.wb-seg-btn{
  height:25px;min-width:42px;padding:0 10px;border:none;border-radius:7px;
  background:transparent;color:var(--wb-fg-2);cursor:pointer;
  font-size:12px;font-weight:600;font-family:inherit;
  transition:background 0.18s ease,color 0.18s ease,box-shadow 0.18s ease;
}
.wb-seg-btn:disabled{opacity:0.35;cursor:not-allowed}
.wb-btn-pro.is-on{background:#249642;color:#ffffff;box-shadow:0 1px 4px rgba(36,150,66,0.32)}
.wb-btn-lite.is-on{background:#0071e3;color:#ffffff;box-shadow:0 1px 4px rgba(0,113,227,0.32)}

/* Story / Summary row + strategy pill + native iOS pill switch */
.wb-story-name{
  display:flex;align-items:center;gap:6px;flex:1;min-width:0;
  font-size:13.5px;font-weight:500;color:var(--wb-fg-2);
  overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
}
.wb-story-name.is-disabled{color:var(--wb-fg-3)}
.wb-story-name.is-active{color:var(--wb-fg);font-weight:600}
.wb-story-name.is-active-sum{color:var(--wb-tint-purple-fg);font-weight:600}
.wb-strategy-btn{
  display:inline-flex;align-items:center;gap:4px;
  height:24px;padding:0 8px 0 5px;border-radius:999px;cursor:pointer;
  font-size:11.5px;font-weight:600;white-space:nowrap;
  border:0.5px solid transparent;font-family:inherit;
  transition:background 0.18s ease,transform 0.15s ease;
}
.wb-strategy-btn:active{transform:scale(0.95)}
.wb-strategy-btn[data-mode="manualBlue"]{
  background:var(--wb-tint-blue-bg);color:var(--wb-tint-blue-fg);border-color:var(--wb-tint-blue-bd);
}
.wb-strategy-btn[data-mode="tempBlue"]{
  background:var(--wb-tint-sky-bg);color:var(--wb-tint-sky-fg);border-color:var(--wb-tint-sky-bd);
}
.wb-strategy-btn[data-mode="autoBlue"]{
  background:var(--wb-tint-cyan-bg);color:var(--wb-tint-cyan-fg);border-color:var(--wb-tint-cyan-bd);
}
.wb-strategy-btn[data-mode="green"]{
  background:var(--wb-tint-green-bg);color:var(--wb-tint-green-fg);border-color:var(--wb-tint-green-bd);
}

/* Native iOS 44x26 pill switch */
.wb-toggle-btn{
  position:relative;width:44px;height:26px;padding:0;border:none;border-radius:999px;
  background:rgba(120,120,128,0.32);cursor:pointer;flex-shrink:0;
  color:transparent;font-size:0;overflow:hidden;
  transition:background 0.22s cubic-bezier(0.22,1,0.36,1);
}
.wb-toggle-btn::after{
  content:"";position:absolute;top:2px;left:2px;width:22px;height:22px;border-radius:50%;
  background:#ffffff;box-shadow:0 2px 5px rgba(0,0,0,0.22),0 0.5px 1px rgba(0,0,0,0.12);
  transition:transform 0.22s cubic-bezier(0.22,1,0.36,1);
}
.wb-toggle-btn.is-on{background:#34c759}
.wb-toggle-btn.is-on::after{transform:translateX(18px)}

/* Other entries tab: topbar + 2-level inset accordion tree */
.wb-other-topbar{display:flex;gap:6px;align-items:center;flex-wrap:nowrap;width:100%}
.wb-other-swrap{position:relative;flex:1;display:flex;align-items:center;min-width:60px}
#wb-other-search{
  width:100%;min-width:0;box-sizing:border-box;height:32px;
  padding:0 26px 0 10px;border-radius:9px;border:none;outline:none;
  background:var(--wb-search-bg);color:var(--wb-fg);font-size:12.5px;font-family:inherit;
}
#wb-other-search::placeholder{color:var(--wb-fg-3)}
#wb-other-search-clear{
  position:absolute;right:6px;top:50%;transform:translateY(-50%);
  width:18px;height:18px;border-radius:50%;display:none;align-items:center;justify-content:center;
  cursor:pointer;color:var(--wb-fg-2);background:var(--wb-pill-bg);font-size:10px;line-height:1;user-select:none;
}
.wb-other-tbtn{
  height:32px;padding:0 9px;border-radius:9px;border:0.5px solid var(--wb-hairline);
  background:var(--wb-pill-bg);color:var(--wb-fg);cursor:pointer;
  display:inline-flex;align-items:center;justify-content:center;gap:4px;
  font-size:12px;font-weight:600;white-space:nowrap;font-family:inherit;
  transition:background 0.16s ease,transform 0.14s ease;
}
.wb-other-tbtn:hover{background:var(--wb-pill-hover)}
.wb-other-tbtn:active{transform:scale(0.96)}
.wb-other-tbtn:disabled{opacity:0.45;cursor:not-allowed}
.wb-other-tbtn.is-active{background:var(--wb-tint-purple-bg);color:var(--wb-tint-purple-fg);border-color:var(--wb-tint-purple-bd)}
.wb-other-tbtn.is-green{background:var(--wb-tint-green-bg);color:var(--wb-tint-green-fg);border-color:var(--wb-tint-green-bd)}
#wb-other-token-badge{
  padding:3px 7px;border-radius:999px;font-size:11px;font-weight:600;
  background:var(--wb-tint-purple-bg);color:var(--wb-tint-purple-fg);
  white-space:nowrap;max-width:34%;overflow:hidden;text-overflow:ellipsis;
}
.wb-other-l1{
  margin:0 0 8px;border:0.5px solid var(--wb-hairline);border-radius:13px;
  background:var(--wb-card-bg);overflow:hidden;flex-shrink:0;
}
.wb-other-l1-head{
  padding:10px 12px;color:var(--wb-fg);cursor:pointer;
  display:flex;justify-content:space-between;align-items:center;
  font-weight:600;font-size:13.5px;transition:background 0.15s ease;
}
.wb-other-l1-head:hover{background:var(--wb-card-hover)}
.wb-other-l1-meta{font-size:11.5px;font-weight:500;color:var(--wb-fg-3);display:inline-flex;align-items:center;gap:4px}
.wb-other-l1-meta svg,.wb-other-l2-caret svg{transform:rotate(-90deg);transition:transform 0.2s cubic-bezier(0.22,1,0.36,1)}
.wb-other-l1.is-open>.wb-other-l1-head .wb-other-l1-meta svg,.wb-other-l1-head[aria-expanded="true"] .wb-other-l1-meta svg,
.wb-other-l2.is-open>.wb-other-l2-head .wb-other-l2-caret svg,.wb-other-l2-head[aria-expanded="true"] .wb-other-l2-caret svg{transform:rotate(0deg)}
.wb-other-l1-body{display:none;padding:4px 8px 8px;border-top:0.5px solid var(--wb-hairline)}
.wb-other-l1.is-open>.wb-other-l1-body{display:block}
.wb-other-l2{margin:4px 0}
.wb-other-l2-head{
  padding:6px 9px;background:var(--wb-pill-bg);color:var(--wb-fg-2);
  cursor:pointer;display:flex;align-items:center;gap:5px;font-size:12px;font-weight:600;border-radius:9px;
}
.wb-other-l2-cnt{font-size:11px;font-weight:500;color:var(--wb-fg-3)}
.wb-other-l2-allon,.wb-other-l2-alloff{
  height:21px;padding:0 7px;border-radius:6px;border:none;cursor:pointer;
  font-size:10.5px;font-weight:600;font-family:inherit;
}
.wb-other-l2-allon{margin-left:auto;background:var(--wb-tint-green-bg);color:var(--wb-tint-green-fg)}
.wb-other-l2-alloff{background:var(--wb-tint-pink-bg);color:var(--wb-tint-pink-fg)}
.wb-other-l2-caret{color:var(--wb-fg-3);margin-left:2px;font-size:11px;display:inline-flex;align-items:center}
.wb-other-l2-body{display:none;padding:6px 2px 2px;grid-template-columns:repeat(2,minmax(0,1fr));gap:5px 6px}
.wb-other-l2.is-open>.wb-other-l2-body{display:grid}
.wb-other-item{
  display:flex;align-items:center;justify-content:space-between;gap:6px;
  padding:6px 8px;border-radius:9px;cursor:pointer;font-size:12px;min-width:0;overflow:hidden;
  background:var(--wb-pill-bg);border:0.5px solid transparent;
  transition:background 0.15s ease,border-color 0.15s ease;
}
.wb-other-item:hover{background:var(--wb-pill-hover)}
.wb-other-item.is-trig{background:var(--wb-tint-amber-bg);border-color:var(--wb-tint-amber-bd)}
.wb-other-item-lbl{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--wb-fg-3);font-weight:500}
.wb-other-item.is-on .wb-other-item-lbl{color:var(--wb-fg)}
.wb-other-item.is-on.is-trig .wb-other-lamp .wb-lamp{transform:scale(1.08)}
`;
