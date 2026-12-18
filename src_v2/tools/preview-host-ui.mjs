/**
 * @file src_v2/tools/preview-host-ui.mjs
 * @description 终端与世界书离线预览宿主壳：真实仿真 SillyTavern #sheld/#chat/#send_textarea 与可折叠诊断抽屉
 */

export const PREVIEW_HOST_CSS = String.raw`
    * { box-sizing: border-box; }
    html, body {
      margin: 0; padding: 0; width: 100%; height: 100%;
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", "Microsoft YaHei", system-ui, sans-serif;
      background: #0d1117; color: #e6edf3; overflow: hidden;
    }
    /* 仿真 SillyTavern 主正文容器 #sheld（max-width 820px 居中，与真实酒馆一致，支持伴随模式 0px 重叠验证） */
    #sheld {
      position: relative; width: 100%; max-width: 820px; height: 100vh; height: 100dvh;
      margin: 0 auto; display: flex; flex-direction: column;
      background: #131720; border-inline: 1px solid rgba(255, 255, 255, 0.08);
      box-shadow: 0 0 40px rgba(0, 0, 0, 0.35);
    }
    .st-sheld-top {
      flex: none; height: 42px; padding: 0 16px;
      display: flex; align-items: center; justify-content: space-between;
      border-bottom: 1px solid rgba(255, 255, 255, 0.08);
      background: rgba(18, 22, 31, 0.92); font-size: 13px; color: #94a3b8;
    }
    .st-sheld-top strong { color: #f1f5f9; font-weight: 600; }
    #chat {
      flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain;
      padding: 16px 20px 24px; display: flex; flex-direction: column; gap: 14px;
    }
    .mes {
      display: flex; gap: 12px; align-items: flex-start;
      background: rgba(255, 255, 255, 0.035); border: 1px solid rgba(255, 255, 255, 0.07);
      border-radius: 14px; padding: 12px 14px;
    }
    .mes[is_user="true"] { background: rgba(56, 139, 253, 0.08); border-color: rgba(56, 139, 253, 0.20); }
    .mes-avatar {
      flex: none; width: 38px; height: 38px; border-radius: 10px;
      background: linear-gradient(145deg, #2b3a55, #1b2436);
      display: grid; place-items: center; font-size: 14px; font-weight: 700; color: #e2e8f0;
    }
    .mes-body { flex: 1; min-width: 0; }
    .mes-head { display: flex; justify-content: space-between; font-size: 12px; color: #94a3b8; margin-bottom: 5px; }
    .mes-head b { color: #f1f5f9; font-weight: 600; }
    .mes_text { font-size: 14px; line-height: 1.65; color: #dce4ee; white-space: pre-wrap; word-break: break-word; }
    #form_sheld {
      flex: none; padding: 10px 16px 14px; border-top: 1px solid rgba(255, 255, 255, 0.08);
      background: rgba(16, 20, 28, 0.96); display: flex; gap: 10px; align-items: flex-end;
    }
    #send_textarea {
      flex: 1; min-height: 44px; max-height: 120px; resize: none;
      border-radius: 10px; border: 1px solid rgba(255, 255, 255, 0.14);
      background: #0d1117; color: #e6edf3; padding: 10px 12px; font-size: 13.5px; font-family: inherit;
    }
    .st-send-btn {
      flex: none; height: 42px; padding: 0 16px; border-radius: 10px;
      border: 1px solid rgba(56, 139, 253, 0.4); background: #1f6feb; color: #fff;
      font-size: 13px; font-weight: 600; cursor: pointer;
    }
    /* 低层级可折叠开发诊断角标与抽屉（绝不遮挡 #fx-main-panel / #wb-switcher-panel） */
    .pv-dev-fab {
      position: fixed; left: 12px; bottom: 12px; z-index: 120;
      display: inline-flex; align-items: center; gap: 8px;
      height: 32px; padding: 0 12px; border-radius: 999px;
      border: 1px solid rgba(255, 255, 255, 0.14); background: rgba(22, 27, 34, 0.88);
      color: #c9d1d9; font-size: 12px; font-weight: 600; cursor: pointer;
      backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);
    }
    .pv-dev-fab:hover { background: rgba(33, 38, 45, 0.96); color: #fff; }
    .pv-badge {
      font-size: 11px; font-weight: 600; padding: 1px 7px; border-radius: 999px;
      color: #79c0ff; background: rgba(56, 139, 253, 0.16); border: 1px solid rgba(56, 139, 253, 0.35);
    }
    .pv-badge.is-ok { color: #3fb950; background: rgba(46, 160, 67, 0.16); border-color: rgba(63, 185, 80, 0.4); }
    .pv-badge.is-err { color: #ff7b72; background: rgba(248, 81, 73, 0.22); border-color: rgba(248, 81, 73, 0.65); }
    .st-mock-dock {
      position: fixed; left: 12px; bottom: 52px; z-index: 130;
      width: min(360px, calc(100vw - 24px)); max-height: calc(100dvh - 70px);
      display: flex; flex-direction: column; gap: 10px;
      background: rgba(22, 27, 34, 0.96); border: 1px solid #30363d;
      border-radius: 14px; padding: 12px; overflow-y: auto;
      box-shadow: 0 16px 40px rgba(0, 0, 0, 0.55);
    }
    .st-mock-dock[hidden] { display: none !important; }
    .st-mock-dock h2 { margin: 0; font-size: 13.5px; font-weight: 700; color: #f0f6fc; display: flex; justify-content: space-between; align-items: center; }
    .dock-sec { background: #0d1117; border: 1px solid #262c36; border-radius: 10px; padding: 9px 10px; display: flex; flex-direction: column; gap: 7px; }
    .dock-sec-title { font-size: 11.5px; font-weight: 700; color: #8b949e; display: flex; justify-content: space-between; align-items: center; }
    .dock-row { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
    .dock-btn {
      border: 1px solid #30363d; background: #21262d; color: #e6edf3;
      font-size: 11.5px; font-family: inherit; font-weight: 500; padding: 4px 9px; border-radius: 7px; cursor: pointer;
    }
    .dock-btn:hover { background: #30363d; }
    .dock-btn.primary { background: #1f6feb; border-color: #388bfd; color: #fff; }
    .dock-btn.danger { background: #8e2228; border-color: #cf222e; color: #fff; }
    .dock-meta { font-size: 11.5px; color: #8b949e; line-height: 1.45; }
    .dock-kpi-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
    .dock-kpi { background: #161b22; border: 1px solid #262c36; border-radius: 8px; padding: 5px 7px; font-size: 10.5px; color: #8b949e; }
    .dock-kpi b { display: block; font-size: 13px; color: #f0f6fc; margin-top: 2px; font-variant-numeric: tabular-nums; }
    .dock-kpi.is-err b { color: #ff7b72; }
    .dock-pre {
      margin: 0; max-height: 160px; overflow: auto; padding: 7px; border-radius: 7px;
      background: #090c10; border: 1px solid #21262d; font-size: 10.5px; line-height: 1.4;
      color: #c9d1d9; white-space: pre-wrap; word-break: break-word;
    }
    #preview-toastr-stack { position: fixed; top: 14px; right: 16px; z-index: 99999; display: flex; flex-direction: column; gap: 6px; pointer-events: none; }
    .preview-toast { background: rgba(22, 27, 34, 0.94); border: 1px solid #388bfd; color: #f0f6fc; padding: 7px 11px; border-radius: 8px; font-size: 12px; max-width: 280px; box-shadow: 0 6px 20px rgba(0, 0, 0, 0.45); }
    /* 仿真漂泊行迹原生 <dialog> */
    dialog.wuwa-plot-trail-dialog {
      padding: 0; border: 0; background: transparent; max-width: none; max-height: none;
      width: 100vw; height: 100vh; height: 100dvh; margin: 0; overflow: hidden;
    }
    dialog.wuwa-plot-trail-dialog::backdrop { background: rgba(8, 12, 22, 0.56); backdrop-filter: blur(8px); }
    .pv-plot-sheet {
      position: fixed; inset: 50% auto auto 50%; transform: translate(-50%, -50%);
      width: min(560px, calc(100vw - 24px)); border-radius: 22px; padding: 20px;
      background: rgba(22, 26, 36, 0.92); color: #f8fafc; border: 1px solid rgba(255, 255, 255, 0.16);
      box-shadow: 0 24px 64px rgba(0, 0, 0, 0.5);
    }
    .pv-plot-sheet[data-theme="light"] {
      background: rgba(248, 250, 252, 0.95); color: #0f172a; border-color: rgba(15, 23, 42, 0.12);
    }
    .pv-plot-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; }
    .pv-plot-head h3 { margin: 0; font-size: 17px; }
    .pv-plot-close {
      height: 30px; padding: 0 12px; border-radius: 999px; border: 1px solid rgba(148, 163, 184, 0.35);
      background: rgba(148, 163, 184, 0.14); color: inherit; font-size: 12.5px; font-weight: 600; cursor: pointer;
    }
    /* 离线无外部 FontAwesome CDN 时的基础图标兜底，确保 0 外部网络错误 */
    .fa-solid, .fa-regular { font-style: normal; font-weight: 600; display: inline-block; line-height: 1; }
    .fa-plus::before { content: "+"; }
    .fa-paper-plane::before { content: "➤"; }
    .fa-face-smile::before { content: "☺"; }
    .fa-comment-medical::before { content: "＋"; }
    .fa-comment-dots::before { content: "💬"; }
    .fa-user-plus::before { content: "＋"; }
    .fa-gear::before, .fa-sliders::before { content: "⚙"; }
    .fa-plug::before { content: "⚡"; }
    .fa-moon::before { content: "☾"; }
    .fa-user::before { content: "◉"; }
    .fa-wallet::before { content: "◈"; }
    .fa-layer-group::before { content: "▤"; }
    .fa-circle-info::before { content: "ⓘ"; }
    .fa-lock::before, .fa-lock-open::before, .fa-key::before, .fa-arrow-down-wide-short::before, .fa-sort::before, .fa-chart-simple::before, .fa-palette::before,
    .fa-location-crosshairs::before, .fa-image::before, .fa-location-dot::before, .fa-magnifying-glass::before, .fa-comment::before {
      content: ""; display: inline-block; width: 1em; height: 1em; vertical-align: -0.14em;
      background-color: currentColor;
      -webkit-mask: var(--pv-fa-svg) no-repeat center / contain;
      mask: var(--pv-fa-svg) no-repeat center / contain;
    }
    .fx-split .fx-plus-tile-ico .fa-image::before, .fx-split .fx-plus-tile-ico .fa-location-dot::before { width: 20px; height: 20px; vertical-align: 0; display: block; }
    .fa-location-crosshairs::before { --pv-fa-svg: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Ccircle cx='12' cy='12' r='6'/%3E%3Cpath d='M12 2v3M12 19v3M2 12h3M19 12h3'/%3E%3Ccircle cx='12' cy='12' r='2' fill='%23000' stroke='none'/%3E%3C/svg%3E"); }
    .fa-image::before { --pv-fa-svg: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Crect x='3' y='4' width='18' height='16' rx='2.5'/%3E%3Cpath d='M3.5 16.5l4.8-4.8a1.2 1.2 0 0 1 1.7 0l3.2 3.2 2.4-2.4a1.2 1.2 0 0 1 1.7 0l3.2 3.2'/%3E%3Ccircle cx='8.5' cy='9' r='1.4' fill='%23000' stroke='none'/%3E%3C/svg%3E"); }
    .fa-location-dot::before { --pv-fa-svg: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 1 1 13 0c0 5.4-6.5 11-6.5 11Z'/%3E%3Ccircle cx='12' cy='10' r='2.3'/%3E%3C/svg%3E"); }
    .fa-magnifying-glass::before { --pv-fa-svg: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Ccircle cx='10.5' cy='10.5' r='6.5'/%3E%3Cpath d='M15.4 15.4L20.5 20.5'/%3E%3C/svg%3E"); }
    .fa-comment::before { --pv-fa-svg: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.9' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M20 11.5a7.5 7.5 0 0 1-11.2 6.5L4 19.5l1.4-4.2A7.5 7.5 0 1 1 20 11.5Z'/%3E%3C/svg%3E"); }
    .fa-lock::before { --pv-fa-svg: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='2.1' stroke-linecap='round' stroke-linejoin='round'%3E%3Crect x='5' y='11' width='14' height='10' rx='2'/%3E%3Cpath d='M8 11V7a4 4 0 0 1 8 0v4'/%3E%3C/svg%3E"); }
    .fa-lock-open::before { --pv-fa-svg: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='2.1' stroke-linecap='round' stroke-linejoin='round'%3E%3Crect x='5' y='11' width='14' height='10' rx='2'/%3E%3Cpath d='M8 11V7a4 4 0 0 1 7.6-1.7'/%3E%3C/svg%3E"); }
    .fa-key::before { --pv-fa-svg: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='2.1' stroke-linecap='round' stroke-linejoin='round'%3E%3Ccircle cx='8' cy='15' r='4'/%3E%3Cpath d='M11 12l9-9M17 6l2.5 2.5M14.5 8.5L17 11'/%3E%3C/svg%3E"); }
    .fa-arrow-down-wide-short::before { --pv-fa-svg: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='2.1' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M7 5v14M3.5 15.5L7 19l3.5-3.5M13 6h8M13 12h6M13 18h4'/%3E%3C/svg%3E"); }
    .fa-sort::before { --pv-fa-svg: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='2.1' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M8 9l4-4 4 4M8 15l4 4 4-4'/%3E%3C/svg%3E"); }
    .fa-chart-simple::before { --pv-fa-svg: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='2.4' stroke-linecap='round'%3E%3Cpath d='M6 19v-6M12 19V5M18 19v-9'/%3E%3C/svg%3E"); }
    .fa-palette::before { --pv-fa-svg: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M12 3a9 9 0 1 0 0 18h1.5a2.5 2.5 0 0 0 0-5H13a2 2 0 0 1 0-4h4.5A3.5 3.5 0 0 0 21 8.5 5.5 5.5 0 0 0 12 3Z'/%3E%3Ccircle cx='7.5' cy='10.5' r='1' fill='%23000'/%3E%3Ccircle cx='10.5' cy='7.5' r='1' fill='%23000'/%3E%3Ccircle cx='14.5' cy='7.5' r='1' fill='%23000'/%3E%3C/svg%3E"); }
    .fa-check::before { content: "✓"; }
    .fa-user-group::before { content: "◎"; }
    .fa-arrow-down::before { content: "↓"; }
    .fa-xmark::before { content: "×"; }
    .fa-pen::before { content: "✎"; }
    .fa-camera::before { content: "◎"; }
    .fa-fish::before { content: "◈"; }
    .fa-scroll::before { content: "☰"; }
    .fa-comments::before { content: "☷"; }
    .fa-book-open::before { content: "☷"; }
    .fa-users-gear::before { content: "⚙"; }
    .fa-id-card::before { content: "▤"; }
    .fa-arrows-rotate::before { content: "↻"; }
    .fa-broom::before { content: "⌫"; }
    .fa-triangle-exclamation::before { content: "!"; }
    .fa-dice::before { content: "⚄"; }
    .fa-compass::before { content: "◎"; }
    .fa-wand-magic-sparkles::before { content: "✦"; }
    .fa-music::before { content: "♪"; }
    .fa-heart::before { content: "♥"; }
    .fa-regular.fa-heart::before { content: "♡"; }
    .fa-share::before { content: "↗"; }
    .fa-chevron-down::before { content: "▾"; }
    .fa-chevron-right::before { content: "›"; }
    .fa-trash-can::before { content: "✕"; }
    .fa-fire::before { content: "✦"; }
    .fa-thumbtack::before { content: "◈"; }
`;

export function buildPreviewBodyHtml({ bundleSizeKb, wbSizeKb }) {
  return String.raw`
  <div id="sheld" aria-label="仿真 SillyTavern 正文容器">
    <div class="st-sheld-top">
      <strong>鸣潮 · 索拉里斯-3</strong>
      <span id="pv-scene-readout">今州夜茶 · 新历159年 6月15日</span>
    </div>
    <main id="chat" aria-label="模拟酒馆对话楼层"></main>
    <div id="form_sheld">
      <textarea id="send_textarea" placeholder="在此输入对话正文，用于验证伴随模式交互与快捷键隔离..."></textarea>
      <button type="button" class="st-send-btn" id="pv-sim-gen-ended">发送</button>
    </div>
  </div>

  <div id="preview-toastr-stack"></div>

  <button type="button" class="pv-dev-fab" id="pv-dev-toggle" aria-expanded="false">
    <span>预览工具</span>
    <span class="pv-badge is-ok" id="pv-error-badge">0 错误</span>
  </button>

  <aside class="st-mock-dock" id="pv-inspector-dock" aria-label="仿真宿主控制台" hidden>
    <h2>
      <span>离线预览控制台</span>
      <button type="button" class="dock-btn" id="pv-dev-close">收起</button>
    </h2>
    <div class="dock-meta">
      终端 ${bundleSizeKb} KB · 世界书控制 ${wbSizeKb} KB（真实产物）
    </div>
    <div class="dock-sec">
      <div class="dock-sec-title"><span>模式与视口</span><span id="pv-lifecycle-status">初始化中...</span></div>
      <div class="dock-row">
        <button type="button" class="dock-btn" data-pv-mode="ios">iOS 桌面</button>
        <button type="button" class="dock-btn" data-pv-mode="classic">经典布局</button>
        <button type="button" class="dock-btn" id="pv-toggle-theme">切换主题</button>
      </div>
      <div class="dock-row">
        <button type="button" class="dock-btn" data-pv-companion="off">居中</button>
        <button type="button" class="dock-btn" data-pv-companion="left">左侧伴随</button>
        <button type="button" class="dock-btn" data-pv-companion="right">右侧伴随</button>
        <button type="button" class="dock-btn" data-pv-companion="float">自由悬浮</button>
      </div>
    </div>
    <div class="dock-sec">
      <div class="dock-sec-title"><span>页面直达</span></div>
      <div class="dock-row">
        <button type="button" class="dock-btn" data-pv-jump="home">主屏</button>
        <button type="button" class="dock-btn" data-pv-jump="chat-group">群聊</button>
        <button type="button" class="dock-btn" data-pv-jump="chat-dm">私聊</button>
        <button type="button" class="dock-btn" data-pv-jump="moments">动态</button>
        <button type="button" class="dock-btn" data-pv-jump="forum-detail">论坛</button>
        <button type="button" class="dock-btn" data-pv-jump="cg">图鉴</button>
        <button type="button" class="dock-btn" data-pv-jump="radio-lyrics">电台</button>
        <button type="button" class="dock-btn" data-pv-jump="bounty">委托</button>
        <button type="button" class="dock-btn" data-pv-jump="oracle">神鱼</button>
        <button type="button" class="dock-btn" data-pv-jump="settings">设置</button>
        <button type="button" class="dock-btn primary" data-pv-jump="worldbook">世界书</button>
        <button type="button" class="dock-btn" data-pv-jump="plot">漂泊行迹</button>
      </div>
    </div>
    <div class="dock-sec">
      <div class="dock-sec-title"><span>健康诊断</span><button type="button" class="dock-btn" id="pv-reload-runtime">热重载</button></div>
      <div class="dock-kpi-grid">
        <div class="dock-kpi"><span>主面板</span><b id="pv-kpi-panels">0</b></div>
        <div class="dock-kpi"><span>世界书</span><b id="pv-kpi-wb">0</b></div>
        <div class="dock-kpi" id="pv-kpi-err-box"><span>错误数</span><b id="pv-kpi-errors">0</b></div>
      </div>
      <div class="dock-meta" id="pv-dom-health">悬浮球：0 ｜ 样式表：0</div>
      <pre class="dock-pre" id="pv-error-log" style="display:none;"></pre>
    </div>
    <div class="dock-sec">
      <div class="dock-sec-title"><span>MVU 状态</span><button type="button" class="dock-btn" id="pv-refresh-mvu">刷新</button></div>
      <pre class="dock-pre" id="pv-mvu-json">{}</pre>
    </div>
  </aside>
`;
}
