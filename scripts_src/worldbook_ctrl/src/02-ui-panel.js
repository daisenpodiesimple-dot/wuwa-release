// ===== 悬浮窗窗口尺寸变更自动修正（照抄双人成行 clampPetPos 思路）=====
function wbFloatViewport() {
  // visualViewport 才是真实可视区（系统栏/键盘会压缩它，innerWidth/Height 可能偏大）
  // 用 window.parent 监听主窗口（与飞讯一致）：脚本可能运行在 iframe，裸 window 的 resize 不会随主窗口触发
  const W = window.parent || window;
  try { const vv = W.visualViewport; if (vv && vv.width) return { w: Math.round(vv.width), h: Math.round(vv.height) }; } catch (e) {}
  return { w: W.innerWidth, h: W.innerHeight };
}
function wbClampFloat() {
  const $el = $("#wb-float-monitor");
  if (!$el.length || !$el.is(":visible")) return;
  const vp = wbFloatViewport();
  const W = $el.outerWidth(), H = $el.outerHeight();
  const maxX = Math.max(0, vp.w - W), maxY = Math.max(0, vp.h - H);
  const rect = $el[0].getBoundingClientRect();
  const nl = Math.max(0, Math.min(rect.left, maxX)), nt = Math.max(0, Math.min(rect.top, maxY));
  if (Math.round(nl) === Math.round(rect.left) && Math.round(nt) === Math.round(rect.top)) return;
  SWITCHER_STATE.floatPos = { top: nt + "px", left: nl + "px" };
  $el.css({ top: nt + "px", left: nl + "px" });
  saveSettings();
}

function createFloatingWindow() {
  $("#wb-float-monitor").remove();
  const sizeIcon = SWITCHER_STATE.floatSizeMode === "large" ? "📏" : "📐";
  const sizeTitle =
    SWITCHER_STATE.floatSizeMode === "large"
      ? "切换为小悬浮窗"
      : "切换为大悬浮窗 (1.5x)";

  // 🔤 大/小模式缩放因子（避免 zoom 导致拖拽坐标错乱）
  const sc = SWITCHER_STATE.floatSizeMode === "large" ? 1.5 : 1;
  const floatW = Math.round(115 * sc);
  const floatFs = Math.round(10 * sc);
  const headPad = `${Math.round(3 * sc)}px ${Math.round(4 * sc)}px`;
  const autoFs = Math.round(11 * sc);
  const closeFs = Math.round(12 * sc);
  const listPad = Math.round(3 * sc);
  const listMaxH = Math.round(180 * sc);
  // 配色：根据 uiDarkMode 选深/浅色
  const FC = getFloatColors();

  const html = `
    <div id='wb-float-monitor' style='position:fixed;top:${SWITCHER_STATE.floatPos.top};left:${SWITCHER_STATE.floatPos.left};width:${floatW}px;background:${FC.bg};backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);border:1px solid ${FC.border};border-radius:6px;z-index:10001;display:${SWITCHER_STATE.floatVisible ? "block" : "none"};color:${FC.text};font-family:sans-serif;font-size:${floatFs}px;box-shadow:0 4px 10px rgba(0,0,0,0.5);overflow:hidden;user-select:none;cursor:move;touch-action:none;'>
      <div id='wb-float-header' style='background:${FC.headBg};background-image:linear-gradient(90deg,rgba(56,189,248,0.15),transparent);padding:${headPad};font-weight:bold;color:${FC.headText};border-bottom:1px solid ${FC.headBorder};display:flex;justify-content:space-between;align-items:center;'>
        <div style="display:flex;align-items:center;gap:3px;pointer-events:none;font-size:${Math.round(9 * sc)}px;">
            <span>📡 实时监控</span>
        </div>
        <div style="display:flex;gap:6px;align-items:center;">
            <span id='wb-float-dark-toggle' style='cursor:pointer;opacity:0.85;font-size:${Math.round(10 * sc)}px;transition:0.2s;' title='${SWITCHER_STATE.uiDarkMode ? "切换为浅色模式" : "切换为深色模式"}'>${SWITCHER_STATE.uiDarkMode ? "🌙" : "☀️"}</span>
            <span id='wb-float-size-toggle' style='cursor:pointer;opacity:0.85;font-size:${autoFs}px;transition:0.2s;' title='${sizeTitle}'>${sizeIcon}</span>
            <span id='wb-float-close' style='cursor:pointer;opacity:0.85;font-size:${closeFs}px;transition:0.2s;' title='关闭'>✕</span>
        </div>
      </div>
      <div id='wb-float-list' style='padding:${listPad}px;max-height:${listMaxH}px;overflow-y:auto;display:flex;flex-direction:column;gap:2px;'></div>
    </div>`;
  $("body").append(html);
  // 窗口尺寸变更时自动把悬浮窗 clamp 回可视区（照抄双人成行逻辑）
  // 监听主窗口 resize（与飞讯一致）：脚本可能在 iframe，裸 window 监听不到主窗口变化
  const W = window.parent || window;
  $(W).off("resize.wbFloat").on("resize.wbFloat", wbClampFloat);
  try { if (W.visualViewport) { W.visualViewport.removeEventListener("resize", wbClampFloat); W.visualViewport.addEventListener("resize", wbClampFloat); } } catch (e) {}
  // 创建/重建后立即修正一次：floatPos 是持久化的旧窗口尺寸值，刚创建时没有 resize 事件
  wbClampFloat();
  refreshFloatingWindowContent();

  const $floatWin = $("#wb-float-monitor");
  let isDragging = false;

  if (typeof $floatWin.draggable === "function") {
    $floatWin.draggable({
      cancel:
        "#wb-float-size-toggle, #wb-float-close, #wb-float-dark-toggle, .wb-float-toggle-expand",
      containment: "window",
      start: function () {
        isDragging = true;
      },
      stop: function (event, ui) {
        SWITCHER_STATE.floatPos = {
          top: ui.position.top + "px",
          left: ui.position.left + "px",
        };
        saveSettings();
        setTimeout(() => {
          isDragging = false;
        }, 100);
      },
    });
  }

  $("#wb-float-dark-toggle").on("click", async function (e) {
    if (isDragging) return;
    e.stopPropagation();
    e.preventDefault();
    SWITCHER_STATE.uiDarkMode = !SWITCHER_STATE.uiDarkMode;
    await saveWbUiDarkMode();
    createFloatingWindow();
    if (typeof toastr !== "undefined")
      toastr.info(
        SWITCHER_STATE.uiDarkMode ? "已切换为深色模式" : "已切换为浅色模式",
      );
  });
  $("#wb-float-size-toggle").on("click", function (e) {
    if (isDragging) return;
    e.stopPropagation();
    e.preventDefault();
    SWITCHER_STATE.floatSizeMode =
      SWITCHER_STATE.floatSizeMode === "large" ? "small" : "large";
    saveSettings();
    saveWbUiSizeMode();
    const isLarge = SWITCHER_STATE.floatSizeMode === "large";
    $(this).text(isLarge ? "📏" : "📐");
    $(this).attr("title", isLarge ? "切换为小悬浮窗" : "切换为大悬浮窗 (1.5x)");
    createFloatingWindow();
    const sizeBtn = $("#wb-float-size");
    if (sizeBtn.length) {
      sizeBtn.css("background", isLarge ? "#e53e3e" : "#4a5568");
      sizeBtn.attr(
        "title",
        isLarge ? "切换为小悬浮窗" : "切换为大悬浮窗 (1.5x)",
      );
      sizeBtn.text(isLarge ? "📏" : "📐");
    }
    toastr.info(
      isLarge ? "悬浮窗已切换为大模式 (1.5x)" : "悬浮窗已切换为小模式",
    );
  });

  $("#wb-float-close").on("click", function (e) {
    if (isDragging) return;
    e.stopPropagation();
    e.preventDefault();
    SWITCHER_STATE.floatVisible = false;
    saveSettings();
    $("#wb-float-monitor").hide();
    $("#wb-toggle-float").text("👁️ 显示悬浮");
  });
}

// [MODIFIED] 悬浮窗显示逻辑优化
async function refreshFloatingWindowContent() {
  const res = await scanAndPairEntries();
  if (res.success) {
    currentData = {
      pairs: res.pairs,
      stories: res.stories,
      summaries: res.summaries,
    };

    // 1. Pro 角色列表
    const proList = res.pairs.filter((p) => p.proEnabled);

    // 2. 扫描激活项（含自动蓝灯）
    const scanText = await getFullContextVar();
    const displayText = await getStoryDisplayText();
    const _fmode = SWITCHER_STATE.simpTradMode;
    const activeStories = res.stories.filter(
      (s) =>
        s.enabled &&
        matchSimpTradMode(s.simpTrad, _fmode) &&
        getStoryActivationState(s, scanText, displayText).active,
    );
    const activeSummaries = res.summaries.filter(
      (s) =>
        s.enabled &&
        matchSimpTradMode(s.simpTrad, _fmode) &&
        getStoryActivationState(s, scanText, displayText).active,
    );

    const listEl = $("#wb-float-list").empty();

    // 🔤 缩放因子（与 createFloatingWindow 一致）
    const sc = SWITCHER_STATE.floatSizeMode === "large" ? 1.5 : 1;
    const fs9 = Math.round(9 * sc);
    const fs8 = Math.round(8 * sc);
    const pad13 = `${Math.round(1 * sc)}px ${Math.round(3 * sc)}px`;
    const FC = getFloatColors();

    // Pro 显示逻辑：默认显示4个，可展开显示最多8个
    if (proList.length > 0) {
      listEl.append(
        `<div style='font-size:${fs9}px;color:${FC.secTitle};font-weight:bold;border-bottom:1px dashed ${FC.secBorder};padding-bottom:1px;margin-bottom:1px;'>🟢 Pro(${proList.length})</div>`,
      );
      const COLLAPSED_MAX = 4;
      const EXPANDED_MAX = 8;
      const maxShow = floatProExpanded ? EXPANDED_MAX : COLLAPSED_MAX;
      const showList = proList.slice(0, maxShow);
      showList.forEach((p) =>
        listEl.append(
          `<div style='padding:${pad13};background:${FC.itemProBg};border-left:2px solid #48bb78;border-radius:2px;color:${FC.itemProText};overflow:hidden;text-overflow:ellipsis;white-space:nowrap;margin-bottom:1px;font-size:${fs9}px;'>${p.displayName}</div>`,
        ),
      );

      if (proList.length > maxShow) {
        listEl.append(
          `<div style='padding:${pad13};color:${FC.more};font-size:${fs8}px;font-style:italic;'>+${proList.length - maxShow}</div>`,
        );
      }

      if (proList.length > COLLAPSED_MAX) {
        const toggleText = floatProExpanded ? "收起 ▲" : "展开 ▼";
        listEl.append(
          `<div class='wb-float-toggle-expand' style='padding:${pad13};color:${FC.toggle};font-size:${fs8}px;text-align:center;cursor:pointer;user-select:none;'>${toggleText}</div>`,
        );
      }
    } else {
      listEl.append(
        `<div style='font-size:${fs9}px;color:${FC.empty};text-align:center;padding:3px;'>无Pro</div>`,
      );
    }

    // 剧情显示逻辑
    if (activeStories.length > 0) {
      listEl.append(
        `<div style='font-size:${fs9}px;color:${FC.secTitle};font-weight:bold;border-bottom:1px dashed ${FC.secBorder};padding-bottom:1px;margin-bottom:1px;margin-top:3px;'>✍️ 剧情(${activeStories.length})</div>`,
      );
      activeStories.forEach((s) => {
        const stState = getStoryActivationState(s, scanText, displayText);
        const color =
          stState.mode === "manualBlue"
            ? "#63b3ed"
            : stState.mode === "autoBlue"
              ? "#4fd1e0"
              : "#ecc94b";
        const bg =
          stState.mode === "manualBlue"
            ? "rgba(99,179,237,0.2)"
            : stState.mode === "autoBlue"
              ? "rgba(79,209,224,0.2)"
              : "rgba(236,201,75,0.2)";
        const icon =
          stState.mode === "manualBlue"
            ? "🔵"
            : stState.mode === "autoBlue"
              ? "🔷"
              : "⚡";
        const borderColor =
          stState.mode === "manualBlue"
            ? "#63b3ed"
            : stState.mode === "autoBlue"
              ? "#4fd1e0"
              : "#ecc94b";
        listEl.append(
          `<div style='padding:${pad13};background:${FC.itemBg};border-left:2px solid ${borderColor};border-radius:2px;color:${FC.itemText};overflow:hidden;text-overflow:ellipsis;white-space:nowrap;margin-bottom:1px;font-size:${fs9}px;'>${icon}${s.name.replace("✍️", "").trim()}</div>`,
        );
      });
    }

    // 梗概显示逻辑
    if (activeSummaries.length > 0) {
      listEl.append(
        `<div style='font-size:${fs9}px;color:${FC.secTitle};font-weight:bold;border-bottom:1px dashed ${FC.secBorder};padding-bottom:1px;margin-bottom:1px;margin-top:3px;'>🎬 梗概(${activeSummaries.length})</div>`,
      );
      activeSummaries.forEach((s) => {
        const stState = getStoryActivationState(s, scanText, displayText);
        const color =
          stState.mode === "manualBlue"
            ? "#63b3ed"
            : stState.mode === "autoBlue"
              ? "#4fd1e0"
              : "#d6bcfa";
        const bg =
          stState.mode === "manualBlue"
            ? "rgba(99,179,237,0.2)"
            : stState.mode === "autoBlue"
              ? "rgba(79,209,224,0.2)"
              : "rgba(159,122,234,0.2)";
        const icon =
          stState.mode === "manualBlue"
            ? "🔵"
            : stState.mode === "autoBlue"
              ? "🔷"
              : "⚡";
        const sumBorderColor =
          stState.mode === "manualBlue"
            ? "#63b3ed"
            : stState.mode === "autoBlue"
              ? "#4fd1e0"
              : "#9f7aea";
        listEl.append(
          `<div style='padding:${pad13};background:${FC.itemBg};border-left:2px solid ${sumBorderColor};border-radius:2px;color:${FC.itemText};overflow:hidden;text-overflow:ellipsis;white-space:nowrap;margin-bottom:1px;font-size:${fs9}px;'>${icon}${s.name.replace("🎬️", "").trim()}</div>`,
        );
      });
    }

    // Pro列表展开/收起按钮事件委托
    $("#wb-float-list")
      .off("click.proexpand")
      .on("click.proexpand", ".wb-float-toggle-expand", function (e) {
        e.stopPropagation();
        e.preventDefault();
        floatProExpanded = !floatProExpanded;
        refreshFloatingWindowContent();
      });
  }
}

function createSwitcherPanel() {
  $("#wb-switcher-panel").remove();
  // [修改] 精简按钮文案，应对手机屏幕
  const autoBtnText = SWITCHER_STATE.autoMode ? "🔄 自动: ON" : "🔄 自动: OFF";
  const autoBtnColor = SWITCHER_STATE.autoMode
    ? SWITCHER_CONFIG.colors.pro
    : SWITCHER_CONFIG.colors.inactive;

  const html = `
    <div id='wb-switcher-panel' style='position:fixed;top:5%;left:50%;transform:translateX(-50%);width:400px;max-width:90vw;max-height:90vh;background:${SWITCHER_CONFIG.colors.bg};border:1px solid ${SWITCHER_CONFIG.colors.border};border-radius:10px;z-index:9999;display:flex;flex-direction:column;box-shadow:0 10px 25px rgba(0,0,0,0.5);font-family:sans-serif;color:#e2e8f0;'>
      <div style='padding:15px;border-bottom:1px solid ${SWITCHER_CONFIG.colors.border};display:flex;justify-content:space-between;align-items:center;'>
        <h3 style='margin:0;font-size:16px;font-weight:bold;'>WuWa 世界书控制</h3>
        <div style='display:flex;align-items:center;gap:8px;'>
          <button id='wb-simp-trad-toggle' style='background:rgba(159,122,234,0.3);color:#d6bcfa;border:1px solid #9f7aea;padding:4px 10px;border-radius:4px;cursor:pointer;font-size:12px;font-weight:bold;white-space:nowrap;'>${SWITCHER_STATE.simpTradMode === "simp" ? "🌙赛博：简" : "🌙電馭：繁"}</button>
          <button id='wb-switcher-close' style='background:transparent;border:none;color:#a0aec0;cursor:pointer;font-size:18px;'>✕</button>
        </div>
      </div>
      <div style='display:flex;border-bottom:1px solid ${SWITCHER_CONFIG.colors.border};'>
        <button id='wb-tab-chars' style='flex:1;padding:10px;white-space:nowrap;font-size:clamp(11px,2.8vw,14px);background:${SWITCHER_CONFIG.colors.tabActive};color:white;border:none;cursor:pointer;font-weight:bold;'>👥 角色</button>
        <button id='wb-tab-stories' style='flex:1;padding:10px;white-space:nowrap;font-size:clamp(11px,2.8vw,14px);background:${SWITCHER_CONFIG.colors.tabInactive};color:#a0aec0;border:none;cursor:pointer;font-weight:bold;'>✍️ 剧情</button>
        <button id='wb-tab-summaries' style='flex:1;padding:10px;white-space:nowrap;font-size:clamp(11px,2.8vw,14px);background:${SWITCHER_CONFIG.colors.tabInactive};color:#a0aec0;border:none;cursor:pointer;font-weight:bold;'>🎬 梗概</button>
        <button id='wb-tab-others' style='flex:1;padding:10px;white-space:nowrap;font-size:clamp(11px,2.8vw,14px);background:transparent;color:#a0aec0;border:none;cursor:pointer;font-weight:bold;'>📖 条目</button>
      </div>
      <div style='padding:10px 15px;background:rgba(0,0,0,0.2);display:flex;flex-direction:column;gap:10px;'>
        <div style='display:flex;gap:5px;flex-wrap:nowrap;white-space:nowrap;overflow:hidden;'>
           <button id='wb-toggle-auto' style='flex:1;min-width:0;background:${autoBtnColor};color:white;border:none;padding:clamp(2px,1vw,5px);border-radius:4px;cursor:pointer;font-size:clamp(9px,2.5vw,12px);'>${autoBtnText}</button>
           <button id='wb-toggle-float' style='flex:1;min-width:0;background:#4a5568;color:white;border:none;padding:clamp(2px,1vw,5px);border-radius:4px;cursor:pointer;font-size:clamp(9px,2.5vw,12px);'>${SWITCHER_STATE.floatVisible ? "👁️ 隐藏" : "👁️ 悬浮"}</button>
           <button id='wb-float-size' style='flex:0.5;min-width:0;background:${SWITCHER_STATE.floatSizeMode === "large" ? "#e53e3e" : "#4a5568"};color:white;border:none;padding:clamp(2px,1vw,5px);border-radius:4px;cursor:pointer;font-size:clamp(9px,2.5vw,12px);' title='${SWITCHER_STATE.floatSizeMode === "large" ? "切换为小悬浮窗" : "切换为大悬浮窗 (1.5x)"}'>${SWITCHER_STATE.floatSizeMode === "large" ? "📏" : "📐"}</button>
           <button id='wb-settings-btn' style='flex:0.3;min-width:0;background:#4a5568;color:white;border:none;padding:clamp(2px,1vw,5px);border-radius:4px;cursor:pointer;font-size:clamp(9px,2.5vw,12px);' title='设置 Pro 数量上限'>⚙️</button>
           <button id='wb-info-btn' style='flex:0.3;min-width:0;background:#4a5568;color:white;border:none;padding:clamp(2px,1vw,5px);border-radius:4px;cursor:pointer;font-size:clamp(9px,2.5vw,12px);' title='逻辑说明'>ℹ️</button>
        </div>
        <div id='wb-current-book-display' style='font-size:12px;color:#63b3ed;text-align:center;'>正在检测...</div>
        <div style='position:relative;'>
          <input type='text' id='wb-switcher-search' placeholder='🔍 搜索...' style='width:100%;box-sizing:border-box;padding:8px 28px 8px 8px;border-radius:5px;border:1px solid ${SWITCHER_CONFIG.colors.border};background:#2d3748;color:white;'>
          <span id='wb-switcher-search-clear' style='display:none;position:absolute;right:9px;top:50%;transform:translateY(-50%);cursor:pointer;color:#718096;font-size:13px;line-height:1;user-select:none;'>✕</span>
        </div>
        <div id='wb-global-btns' style='display:flex;gap:10px;'></div>
        <div id='wb-virgin-btns' style='display:flex;gap:10px;'></div>
      </div>
      <div id='wb-switcher-list' style='flex:1;overflow-y:auto;padding:10px;display:flex;flex-direction:column;gap:5px;'><div style='text-align:center;color:#718096;padding:20px;'>加载中...</div></div>
      <div style='padding:8px;text-align:center;font-size:12px;color:#718096;border-top:1px solid ${SWITCHER_CONFIG.colors.border};'>点击按钮切换 • 自动保存</div>
    </div>`;

  $("body").append(html);
  $("#wb-switcher-close").on("click", () => $("#wb-switcher-panel").remove());

  // 🔤 简繁切换按钮
  $("#wb-simp-trad-toggle").on("click", async function () {
    const currentMode = SWITCHER_STATE.simpTradMode;
    const newMode = currentMode === "simp" ? "trad" : "simp";
    const newLabel = newMode === "simp" ? "🌙赛博：简" : "🌙電馭：繁";

    // 确认弹窗（允许取消）
    if (
      !confirm(
        "⚠️ Cyberpunk 2077 官方简中/繁中翻译差异较大\n\n" +
          "简体模式：使用赛博朋克官方简体中文译名\n\n" +
          "繁体模式：使用電馭叛客官方繁體中文譯名\n\n" +
          "繁体模式下会同时启用游戏术语纠正提示词。\n\n" +
          `确定要切换至 ${newMode === "simp" ? "简体模式" : "繁体模式"} 吗？`,
      )
    ) {
      return; // 用户取消，不执行切换
    }

    SWITCHER_STATE.simpTradMode = newMode;
    saveSettings();
    saveWbSimpTradMode();
    $(this).text(newLabel);

    // 执行简繁词条批量切换
    await executeSimpTradSwitch(newMode);

    // 重新渲染面板
    setTimeout(() => loadDataAndRender(), 500);
  });

  $("#wb-switcher-search").on("input", function () {
    const val = $(this).val().toLowerCase();
    $("#wb-switcher-search-clear").toggle(!!val);
    $(".wb-item-row").each(function () {
      $(this).toggle(
        $(this).data("name").toString().toLowerCase().includes(val),
      );
    });
  });
  $("#wb-switcher-search-clear").on("click", function () {
    const inp = $("#wb-switcher-search");
    inp.val("").trigger("input");
    try { inp.focus(); } catch (e) {}
  });
  $("#wb-tab-chars").on("click", () => switchTab("chars"));
  $("#wb-tab-stories").on("click", () => switchTab("stories"));
  $("#wb-tab-summaries").on("click", () => switchTab("summaries"));
  $("#wb-tab-others").on("click", () => switchTab("others"));

  $("#wb-toggle-float").on("click", function () {
    SWITCHER_STATE.floatVisible = !SWITCHER_STATE.floatVisible;
    saveSettings();
    $("#wb-float-monitor").toggle(SWITCHER_STATE.floatVisible);
    // 重新显示时若位置已出界（隐藏期间窗口变化过）立即修正
    if (SWITCHER_STATE.floatVisible) wbClampFloat();
    $(this).text(SWITCHER_STATE.floatVisible ? "👁️ 隐藏" : "👁️ 悬浮"); // [修改] 对应精简文本
  });

  $("#wb-float-size").on("click", function () {
    SWITCHER_STATE.floatSizeMode =
      SWITCHER_STATE.floatSizeMode === "large" ? "small" : "large";
    saveSettings();
    saveWbUiSizeMode();
    const isLarge = SWITCHER_STATE.floatSizeMode === "large";
    // 重新创建悬浮窗以应用新的缩放
    createFloatingWindow();
    // 更新按钮样式和文字
    $(this).css("background", isLarge ? "#e53e3e" : "#4a5568");
    $(this).attr("title", isLarge ? "切换为小悬浮窗" : "切换为大悬浮窗 (1.5x)");
    $(this).text(isLarge ? "📏" : "📐");
    toastr.info(
      isLarge ? "悬浮窗已切换为大模式 (1.5x)" : "悬浮窗已切换为小模式",
    );
  });

  $("#wb-toggle-auto").on("click", async function () {
    SWITCHER_STATE.autoMode = !SWITCHER_STATE.autoMode;
    saveSettings();
    $(this).text(SWITCHER_STATE.autoMode ? "🔄 自动: ON" : "🔄 自动: OFF");
    $(this).css(
      "background",
      SWITCHER_STATE.autoMode
        ? SWITCHER_CONFIG.colors.pro
        : SWITCHER_CONFIG.colors.inactive,
    );

    const floatBtn = $("#wb-float-auto-toggle");
    if (floatBtn.length) {
      floatBtn.text(SWITCHER_STATE.autoMode ? "🔄" : "⏸️");
      floatBtn.attr(
        "title",
        SWITCHER_STATE.autoMode ? "自动模式: ON" : "自动模式: OFF",
      );
    }

    if (SWITCHER_STATE.autoMode) {
      toastr.info("自动模式已开启");
      masterLoop();
    } else {
      // 关闭自动模式：自动开的蓝灯全部转回绿灯，手动蓝灯不动
      try {
        const stories = currentData.stories || [];
        const summaries = currentData.summaries || [];
        const allItems = [...stories, ...summaries];
        const opsByBook = {};
        allItems.forEach((item) => {
          const strategy = item.strategy || {};
          if (strategy.type === "constant" && autoBlueUids.includes(item.uid)) {
            const nextStrategy = { ...strategy, type: "selective" };
            if (!opsByBook[item.bookName]) opsByBook[item.bookName] = [];
            opsByBook[item.bookName].push({ uid: item.uid, strategy: nextStrategy });
          }
        });
        const bookNames = Object.keys(opsByBook);
        for (const bookName of bookNames) {
          await applyStrategyChanges(bookName, opsByBook[bookName], true);
        }
        if (autoBlueUids.length > 0) {
          autoBlueUids = [];
          await saveAutoBlueUids();
        }
        if (bookNames.length > 0) {
          const scanRes = await scanAndPairEntries();
          if (scanRes.success) {
            currentData = { pairs: scanRes.pairs, stories: scanRes.stories, summaries: scanRes.summaries };
          }
          refreshFloatingWindowContent();
          refreshUIIfOpen();
        }
      } catch (e) { console.error("关闭自动模式清理蓝灯失败:", e); }
      toastr.info("自动模式已关闭");
    }
  });

  $("#wb-settings-btn").on("click", async function () {
    let currentMax = 3;
    try {
      const globals = await getVariables({ type: "global" });
      if (globals && globals.wuwa_max_pro_count !== undefined) {
        currentMax = parseInt(globals.wuwa_max_pro_count, 10);
      }
    } catch (e) {}

    const input = prompt(
      '⚙️ 请输入同时存在的最大 Pro 词条数量:\n(注意：⭐永久Pro不占名额；该上限仅对"环境在场"扫描生效，不会拦截开场指令。)',
      currentMax,
    );

    if (input !== null) {
      const parsed = parseInt(input, 10);
      if (!isNaN(parsed) && parsed >= 0) {
        try {
          await insertOrAssignVariables(
            { wuwa_max_pro_count: parsed },
            { type: "global" },
          );
          toastr.success(`已保存最大 Pro 词条数量为: ${parsed}`);
          if (SWITCHER_STATE.autoMode) masterLoop();
        } catch (e) {
          toastr.error("保存配置失败: " + e.message);
        }
      } else {
        toastr.warning("请输入有效的数字");
      }
    }
  });

  const TUTORIAL_TEXT =
    "🌊 欢迎使用 WuWa 世界书控制！\n\n" +
    "📖 Pro 是什么？\n" +
    "→ 细节更多的世界书词条，角色描写更丰富，但占用 Token 更多。\n" +
    "→ 适合常驻在剧情中的主要角色。\n\n" +
    "📄 Lite 是什么？\n" +
    "→ 细节更少的精简词条，只保留基本人设，占用 Token 较少。\n" +
    "→ 适合短暂登场、只被提及的次要角色。\n\n" +
    "🤖 自动模式做什么？\n" +
    "→ 自动把「在场的角色」「开场互动角色」开启 Pro。\n" +
    "→ 同时只能有 3 个 Pro（默认），超出名额的角色会自动切回 Lite。\n" +
    "→ 点击 ⚙️ 设置图标可以修改上限。\n\n" +
    "⭐ 永久 Pro（五角星按钮）\n" +
    "→ 点击 ⭐ 后该角色永远保持 Pro，不占用名额，永远不会被自动关闭。\n\n" +
    "🔧 手动操作\n" +
    "→ 点击 Pro / Lite 按钮可以手动切换角色状态。\n" +
    "→ 已达上限时无法手动开 Pro，需要先把别的角色切回 Lite。";

  const DETAIL_TEXT =
    "\n\n━━━━ 📡 详细优先级说明 ━━━━\n\n" +
    "🥇 开场指令扫描（最高优先）\n" +
    '检测输入框含 [系统指令：生成开场剧情] 时，读取"互动角色"强制开启 Pro。\n' +
    "触发开场指令时会清空手动Pro队列。\n\n" +
    "🥈 环境在场扫描（普通优先）\n" +
    '读取变量中的"是否在场"状态，采用惰性淘汰队列：\n' +
    "• 角色离场时保持 Pro 不关（粘性保留）\n" +
    "• 在场人数超过上限时，优先淘汰不在场的角色\n" +
    "• 仍不够时按好感度从低到高淘汰在场的自动 Pro 角色\n\n" +
    "🔒 手动 Pro：点击 Pro 按钮强制开启，优先于自动分配，占用名额\n" +
    "⭐ 永久 Pro：点击 ⭐ 按钮强制永久开启，不占名额，永不关闭\n" +
    "⚠️ 已达上限时禁止手动切换 Pro，请先释放名额或修改上限";

  // 首次打开：弹出新手教程
  const TUTORIAL_KEY = "wuwa_wb_v4_0_tutorial_seen";
  if (!localStorage.getItem(TUTORIAL_KEY)) {
    setTimeout(() => {
      alert(TUTORIAL_TEXT);
      localStorage.setItem(TUTORIAL_KEY, "1");
    }, 500);
  }

  // ℹ️ 按钮：先显示教程，再显示详细原理
  $("#wb-info-btn").on("click", function () {
    alert(TUTORIAL_TEXT + DETAIL_TEXT);
  });

  loadDataAndRender();
}

let currentData = { pairs: [], stories: [], summaries: [] },
  currentView = "chars";
async function loadDataAndRender() {
  const result = await scanAndPairEntries();
  $("#wb-current-book-display")
    .text(
      result.bookName
        ? `当前绑定世界书: ${result.bookName}`
        : "⚠️ 未检测到绑定的世界书",
    )
    .css("color", result.bookName ? "#63b3ed" : "#fc8181");
  if (result.success) {
    currentData = {
      pairs: result.pairs,
      stories: result.stories,
      summaries: result.summaries,
    };
    switchTab(currentView);
  } else
    $("#wb-switcher-list").html(
      `<div style='text-align:center;color:#fc8181;padding:20px;'>${result.message}</div>`,
    );
}
function refreshUIIfOpen() {
  if (currentView === "others") return;
  if ($("#wb-switcher-panel").is(":visible")) loadDataAndRender();
}

async function switchTab(view) {
  currentView = view;
  const active = {
    background: SWITCHER_CONFIG.colors.tabActive,
    color: "white",
  };
  const inactive = {
    background: SWITCHER_CONFIG.colors.tabInactive,
    color: "#a0aec0",
  };

  $("#wb-tab-chars").css(view === "chars" ? active : inactive);
  $("#wb-tab-stories").css(view === "stories" ? active : inactive);
  $("#wb-tab-summaries").css(view === "summaries" ? active : inactive);
  $("#wb-tab-others").css(view === "others" ? active : inactive);

  if (view === "others") {
    $("#wb-virgin-btns").hide();
    $("#wb-switcher-search").hide();
    await renderOtherEntriesView();
  } else {
    $("#wb-global-btns").show();
    $("#wb-switcher-search").show();
    $("#wb-switcher-list").css("display", "");
    if (view === "chars") {
      $("#wb-virgin-btns").show();
      renderGlobalButtonsChars();
      // 从世界书重新读取最新状态（条目 tab 可能改了 enabled），刷新 currentData 再渲染
      const freshRes = await scanAndPairEntries();
      if (freshRes && freshRes.success) {
        currentData = { pairs: freshRes.pairs, stories: freshRes.stories, summaries: freshRes.summaries };
      }
      renderListChars();
    } else if (view === "stories") {
      $("#wb-virgin-btns").hide();
      renderGlobalButtonsStories();
      await renderListStories();
    } else {
      // summaries
      $("#wb-virgin-btns").hide();
      renderGlobalButtonsSummaries();
      await renderListSummaries();
    }
  }
}

function checkAutoLock() {
  // [修改] 自动模式下允许角色级别的Pro/Lite/⭐手动操作
  // 此函数仅用于拦截"全部Pro"/"全部Lite"等全局破坏性操作
  if (SWITCHER_STATE.autoMode) {
    toastr.warning("⚠️ 自动模式下禁止全局批量操作，请使用角色单独按钮");
    return false;
  }
  return true;
}

function renderGlobalButtonsChars() {
  $("#wb-global-btns").html(`
    <button id='wb-global-pro' style='flex:1;background:${SWITCHER_CONFIG.colors.pro};color:white;border:none;padding:5px;border-radius:4px;cursor:pointer;font-weight:bold;opacity:0.9;font-size:12px;'>🚀 全部 Pro</button>
    <button id='wb-global-lite' style='flex:1;background:${SWITCHER_CONFIG.colors.lite};color:white;border:none;padding:5px;border-radius:4px;cursor:pointer;font-weight:bold;opacity:0.9;font-size:12px;'>🍃 全部 Lite</button>`);

  // 🔤 过滤：全局按钮仅影响当前简繁模式下可见的词条
  function getVisiblePairs() {
    const mode = SWITCHER_STATE.simpTradMode;
    return currentData.pairs.filter((p) => {
      if (p.simpTrad === "simp" && mode === "trad") return false;
      if (p.simpTrad === "trad" && mode === "simp") return false;
      return true;
    });
  }

  $("#wb-global-pro").on("click", async () => {
    if (!checkAutoLock()) return;
    const visible = getVisiblePairs();
    if (!visible.length)
      return toastr.warning("当前模式下没有可操作的角色词条");
    const ops = [];
    visible.forEach((i) => {
      if (i.proUid) ops.push({ uid: i.proUid, enable: true });
      if (i.liteUid) ops.push({ uid: i.liteUid, enable: false });
    });
    await applyChanges(visible[0].bookName, ops);
    toastr.success("全部 Pro 模式");
    loadDataAndRender();
  });
  $("#wb-global-lite").on("click", async () => {
    if (!checkAutoLock()) return;
    const visible = getVisiblePairs();
    if (!visible.length)
      return toastr.warning("当前模式下没有可操作的角色词条");
    const ops = [];
    visible.forEach((i) => {
      if (i.liteUid) ops.push({ uid: i.liteUid, enable: true });
      if (i.proUid) ops.push({ uid: i.proUid, enable: false });
    });
    await applyChanges(visible[0].bookName, ops);
    toastr.success("全部 Lite 模式");
    loadDataAndRender();
  });

  $("#wb-virgin-btns").html(`
    <button id='wb-global-virgin' style='flex:1;background:${SWITCHER_CONFIG.colors.virgin};color:white;border:none;padding:3px 6px;border-radius:4px;cursor:pointer;font-weight:bold;opacity:0.9;font-size:11px;'>🌸 全员处女</button>
    <button id='wb-global-nonvirgin' style='flex:1;background:${SWITCHER_CONFIG.colors.nonVirgin};color:white;border:none;padding:3px 6px;border-radius:4px;cursor:pointer;font-weight:bold;opacity:0.9;font-size:11px;'>👠 全员非处女</button>
  `);

  $("#wb-global-virgin").on("click", async () => {
    if (!currentData.pairs.length) return;
    const modifiable = currentData.pairs.filter((p) => p.virginModifiable);
    if (modifiable.length === 0)
      return toastr.warning("未找到包含“处女”设定的角色");
    await applyVirginUpdate(currentData.pairs[0].bookName, modifiable, true);
  });

  $("#wb-global-nonvirgin").on("click", async () => {
    if (!currentData.pairs.length) return;
    const modifiable = currentData.pairs.filter((p) => p.virginModifiable);
    if (modifiable.length === 0)
      return toastr.warning("未找到包含“处女”设定的角色");
    await applyVirginUpdate(currentData.pairs[0].bookName, modifiable, false);
  });
}

function renderListChars() {
  const list = $("#wb-switcher-list").empty();
  if (currentData.pairs.length === 0)
    return list.html(
      `<div style='text-align:center;color:#718096;padding:20px;'>未找到 [Pro]/[Lite] 角色</div>`,
    );

  // 🔤 简繁过滤：仅显示当前模式下的词条（无标记词条始终显示）
  const mode = SWITCHER_STATE.simpTradMode;
  const visiblePairs = currentData.pairs.filter((p) => {
    if (p.simpTrad === "simp" && mode === "trad") return false;
    if (p.simpTrad === "trad" && mode === "simp") return false;
    return true;
  });

  visiblePairs.forEach((item, idx) => {
    const isPro = item.proEnabled && !item.liteEnabled;
    const isLite = !item.proEnabled && item.liteEnabled;
    // Pro 和 Lite 都被关闭 => 变灰（但仍可手动点击 Pro/Lite 恢复）
    const bothOff = !item.proEnabled && !item.liteEnabled && (item.proUid || item.liteUid);
    const rowOpacity = bothOff ? '0.4' : '1';
    const rowBg = bothOff ? 'rgba(255,255,255,0.02)' : 'rgba(255,255,255,0.05)';
    let virginBtnHtml = "";
    if (item.virginModifiable) {
      const vColor = item.isVirgin
        ? SWITCHER_CONFIG.colors.virgin
        : SWITCHER_CONFIG.colors.nonVirgin;
      const vText = item.isVirgin ? "🌸" : "👠";
      virginBtnHtml = `<button class='wb-btn-virgin' data-idx='${idx}' style='background:${vColor};color:white;border:none;padding:5px 6px;border-radius:3px;cursor:pointer;font-size:12px;margin-right:5px;font-weight:bold;' title='${item.isVirgin ? "处女" : "非处女"}'>${vText}</button>`;
    }

    // [新增] 动态生成置顶星标图标
    const pinIcon = item.isPinned ? "⭐" : "☆";
    const pinColor = item.isPinned ? "#ecc94b" : "#718096";

    // [修改] 左侧盒子布局，包裹星标与名字
    list.append(`<div class='wb-item-row' data-name='${item.displayName}' style='display:flex;justify-content:space-between;align-items:center;padding:10px;background:${rowBg};border-radius:6px;border-left:3px solid transparent;opacity:${rowOpacity};'>
      <div style='display:flex;align-items:center;flex:1;overflow:hidden;margin-right:10px;'><span class='wb-btn-pin' data-core='${item.coreKey}' style='cursor:pointer;color:${pinColor};margin-right:4px;font-size:14px;user-select:none;flex-shrink:0;' title='⭐永久Pro（不占名额，永不关闭）'>${pinIcon}</span><div style='font-weight:bold;color:#e2e8f0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;'>${item.displayName}</div></div>
      <div style='display:flex;align-items:center;'>
        ${virginBtnHtml}
        <div style='display:flex;gap:2px;background:#2d3748;padding:2px;border-radius:4px;'>
          <button class='wb-btn-pro' data-idx='${idx}' ${!item.proUid ? "disabled" : ""} style='background:${isPro ? SWITCHER_CONFIG.colors.pro : "transparent"};color:${isPro ? "white" : "#a0aec0"};border:none;padding:5px 12px;border-radius:3px;cursor:pointer;font-size:12px;transition:0.2s;'>Pro</button>
          <button class='wb-btn-lite' data-idx='${idx}' ${!item.liteUid ? "disabled" : ""} style='background:${isLite ? SWITCHER_CONFIG.colors.lite : "transparent"};color:${isLite ? "white" : "#a0aec0"};border:none;padding:5px 12px;border-radius:3px;cursor:pointer;font-size:12px;transition:0.2s;'>Lite</button>
        </div>
      </div></div>`);
  });

  // [新增] 绑定置顶图标的点击事件
  $(".wb-btn-pin").on("click", function (e) {
    e.stopPropagation();
    const coreKey = $(this).data("core");
    togglePinStatus(coreKey);
  });

  $(".wb-btn-pro").on("click", async function () {
    const i = visiblePairs[$(this).data("idx")];
    if (i.isPinned) return; // ⭐永久Pro角色禁止手动切换

    // 自动模式下：检查Pro名额上限，并加入手动Pro队列
    if (SWITCHER_STATE.autoMode) {
      // 如果已经是Pro，直接切换为Lite（降级操作，不受上限限制）
      if (i.proEnabled && !i.liteEnabled) {
        // 已经是Pro，执行降级为Lite
        let manualProChars = [];
        let tempLiteChars = [];
        try {
          const globals = await getVariables({ type: "global" });
          if (globals && Array.isArray(globals.wuwa_manual_pro_chars)) {
            manualProChars = globals.wuwa_manual_pro_chars;
          }
          if (globals && Array.isArray(globals.wuwa_temp_lite_chars)) {
            tempLiteChars = globals.wuwa_temp_lite_chars;
          }
        } catch (e) {}
        const mIdx = manualProChars.indexOf(i.coreKey);
        if (mIdx > -1) {
          manualProChars.splice(mIdx, 1);
        }
        // 加入暂时Lite名单，防止自动扫描立即恢复Pro
        if (!tempLiteChars.includes(i.coreKey)) {
          tempLiteChars.push(i.coreKey);
        }
        await updateVariablesWith(
          (v) => {
            _.set(v, "wuwa_manual_pro_chars", manualProChars);
            _.set(v, "wuwa_temp_lite_chars", tempLiteChars);
            return v;
          },
          { type: "global" },
        );
        await applyChanges(
          i.bookName,
          [
            { uid: i.liteUid, enable: true },
            i.proUid ? { uid: i.proUid, enable: false } : null,
          ].filter(Boolean),
        );
        $(this)
          .closest(".wb-item-row")
          .find(".wb-btn-pro")
          .css({ background: "transparent", color: "#a0aec0" });
        $(this)
          .closest(".wb-item-row")
          .find(".wb-btn-lite")
          .css({ background: SWITCHER_CONFIG.colors.lite, color: "white" });
        if (SWITCHER_STATE.autoMode) masterLoop();
        return;
      }

      // 计算当前非永久Pro的数量
      let nonPinnedProCount = 0;
      visiblePairs.forEach((p) => {
        if (p.proEnabled && !p.isPinned) nonPinnedProCount++;
      });

      let maxProCount = 3;
      let manualProChars = [];
      let tempLiteChars = [];
      try {
        const globals = await getVariables({ type: "global" });
        if (globals && globals.wuwa_max_pro_count !== undefined) {
          maxProCount = parseInt(globals.wuwa_max_pro_count, 10);
        }
        if (globals && Array.isArray(globals.wuwa_manual_pro_chars)) {
          manualProChars = globals.wuwa_manual_pro_chars;
        }
        if (globals && Array.isArray(globals.wuwa_temp_lite_chars)) {
          tempLiteChars = globals.wuwa_temp_lite_chars;
        }
      } catch (e) {}

      // 如果已达上限，禁止切换为Pro
      if (nonPinnedProCount >= maxProCount) {
        toastr.warning(
          `⚠️ 已达到Pro上限(${maxProCount}个)，请先将其他角色切换为Lite，或修改设置中的最大上限`,
        );
        return;
      }

      // 加入手动Pro队列（LIFO：插入头部，优先级最高）
      if (!manualProChars.includes(i.coreKey)) {
        manualProChars.unshift(i.coreKey);
      }
      // 从暂时Lite名单中移除（手动开Pro意味着取消暂时Lite锁定）
      const tIdx = tempLiteChars.indexOf(i.coreKey);
      if (tIdx > -1) {
        tempLiteChars.splice(tIdx, 1);
      }
      await updateVariablesWith(
        (v) => {
          _.set(v, "wuwa_manual_pro_chars", manualProChars);
          _.set(v, "wuwa_temp_lite_chars", tempLiteChars);
          return v;
        },
        { type: "global" },
      );
    }

    await applyChanges(
      i.bookName,
      [
        { uid: i.proUid, enable: true },
        i.liteUid ? { uid: i.liteUid, enable: false } : null,
      ].filter(Boolean),
    );
    $(this)
      .closest(".wb-item-row")
      .find(".wb-btn-pro")
      .css({ background: SWITCHER_CONFIG.colors.pro, color: "white" });
    $(this)
      .closest(".wb-item-row")
      .find(".wb-btn-lite")
      .css({ background: "transparent", color: "#a0aec0" });

    // 🔤 超限淘汰：Pro开启后若超出上限，立即运行一次淘汰
    if (SWITCHER_STATE.autoMode) {
      const rescan = await scanAndPairEntries();
      if (rescan.success) {
        const nonPinnedPros = rescan.pairs.filter(
          (p) => p.proEnabled && !p.isPinned,
        );
        let maxPC = 3;
        try {
          const gb = await getVariables({ type: "global" });
          if (gb && gb.wuwa_max_pro_count !== undefined)
            maxPC = parseInt(gb.wuwa_max_pro_count, 10);
        } catch (e) {}
        if (nonPinnedPros.length > maxPC) {
          console.log(
            `[WuWa Logic] ⚠️ 检测到Pro超限(${nonPinnedPros.length}/${maxPC})，触发淘汰...`,
          );
          await logicScanContext({
            pairs: rescan.pairs,
            stories: rescan.stories,
            summaries: rescan.summaries,
          });
        }
      }
      masterLoop();
      loadDataAndRender();
    } else {
      // 【修复】手动模式下开关 Pro 也即时刷新悬浮窗
      await masterLoop();
    }
  });

  $(".wb-btn-lite").on("click", async function () {
    const i = visiblePairs[$(this).data("idx")];
    if (i.isPinned) return; // ⭐永久Pro角色禁止手动切换

    // 自动模式下：从手动Pro队列中移除，并加入暂时Lite名单
    if (SWITCHER_STATE.autoMode) {
      let manualProChars = [];
      let tempLiteChars = [];
      try {
        const globals = await getVariables({ type: "global" });
        if (globals && Array.isArray(globals.wuwa_manual_pro_chars)) {
          manualProChars = globals.wuwa_manual_pro_chars;
        }
        if (globals && Array.isArray(globals.wuwa_temp_lite_chars)) {
          tempLiteChars = globals.wuwa_temp_lite_chars;
        }
      } catch (e) {}
      const mIdx = manualProChars.indexOf(i.coreKey);
      if (mIdx > -1) {
        manualProChars.splice(mIdx, 1);
      }
      // 手动切换为 Lite 时，无条件加入暂时 Lite 名单（无论当前是否为 Pro），防止后续自动扫描将其升为 Pro
      if (!tempLiteChars.includes(i.coreKey)) {
        tempLiteChars.push(i.coreKey);
      }
      await updateVariablesWith(
        (v) => {
          _.set(v, "wuwa_manual_pro_chars", manualProChars);
          _.set(v, "wuwa_temp_lite_chars", tempLiteChars);
          return v;
        },
        { type: "global" },
      );
    }

    await applyChanges(
      i.bookName,
      [
        { uid: i.liteUid, enable: true },
        i.proUid ? { uid: i.proUid, enable: false } : null,
      ].filter(Boolean),
    );
    $(this)
      .closest(".wb-item-row")
      .find(".wb-btn-pro")
      .css({ background: "transparent", color: "#a0aec0" });
    $(this)
      .closest(".wb-item-row")
      .find(".wb-btn-lite")
      .css({ background: SWITCHER_CONFIG.colors.lite, color: "white" });
    // [修复] 手动模式下开关 Lite 也即时刷新悬浮窗；自动模式下 masterLoop 内部照常处理
    masterLoop();
  });

  $(".wb-btn-virgin").on("click", async function () {
    const i = visiblePairs[$(this).data("idx")];
    const targetState = !i.isVirgin;
    await applyVirginUpdate(i.bookName, [i], targetState);
  });
}

function renderGlobalButtonsStories() {
  $("#wb-global-btns").html(`
    <button id='wb-story-all-on' style='flex:1;background:${SWITCHER_CONFIG.colors.storyOn};color:white;border:none;padding:8px;border-radius:5px;cursor:pointer;font-weight:bold;opacity:0.9;'>✍️ 全部开启</button>
    <button id='wb-story-all-off' style='flex:1;background:${SWITCHER_CONFIG.colors.inactive};color:white;border:none;padding:8px;border-radius:5px;cursor:pointer;font-weight:bold;opacity:0.9;'>⛔ 全部关闭</button>`);
  const _allSMode = SWITCHER_STATE.simpTradMode;
  const _allSVisible = currentData.stories.filter((s) =>
    matchSimpTradMode(s.simpTrad, _allSMode),
  );
  $("#wb-story-all-on").on("click", async () => {
    if (!_allSVisible.length) return;
    await applyChanges(
      _allSVisible[0].bookName,
      _allSVisible.map((s) => ({ uid: s.uid, enable: true })),
    );
    toastr.success("已开启当前模式所有剧情");
    loadDataAndRender();
  });
  $("#wb-story-all-off").on("click", async () => {
    if (!_allSVisible.length) return;
    await applyChanges(
      _allSVisible[0].bookName,
      _allSVisible.map((s) => ({ uid: s.uid, enable: false })),
    );
    toastr.success("已关闭当前模式所有剧情");
    loadDataAndRender();
  });
}

function renderGlobalButtonsSummaries() {
  $("#wb-global-btns").html(`
    <button id='wb-summary-all-on' style='flex:1;background:${SWITCHER_CONFIG.colors.summaryOn};color:white;border:none;padding:8px;border-radius:5px;cursor:pointer;font-weight:bold;opacity:0.9;'>🎬 全部开启</button>
    <button id='wb-summary-all-off' style='flex:1;background:${SWITCHER_CONFIG.colors.inactive};color:white;border:none;padding:8px;border-radius:5px;cursor:pointer;font-weight:bold;opacity:0.9;'>⛔ 全部关闭</button>`);
  const _allSumMode = SWITCHER_STATE.simpTradMode;
  const _allSumVisible = currentData.summaries.filter((s) =>
    matchSimpTradMode(s.simpTrad, _allSumMode),
  );
  $("#wb-summary-all-on").on("click", async () => {
    if (!_allSumVisible.length) return;
    await applyChanges(
      _allSumVisible[0].bookName,
      _allSumVisible.map((s) => ({ uid: s.uid, enable: true })),
    );
    toastr.success("已开启当前模式所有梗概");
    loadDataAndRender();
  });
  $("#wb-summary-all-off").on("click", async () => {
    if (!_allSumVisible.length) return;
    await applyChanges(
      _allSumVisible[0].bookName,
      _allSumVisible.map((s) => ({ uid: s.uid, enable: false })),
    );
    toastr.success("已关闭当前模式所有梗概");
    loadDataAndRender();
  });
}

async function renderListStories() {
  const list = $("#wb-switcher-list").empty();
  const _smode = SWITCHER_STATE.simpTradMode;
  const visibleStories = currentData.stories.filter((s) =>
    matchSimpTradMode(s.simpTrad, _smode),
  );
  if (visibleStories.length === 0)
    return list.html(
      `<div style='text-align:center;color:#718096;padding:20px;'>未找到当前模式下的剧情条目(需包含✍️)</div>`,
    );

  const scanText = await getFullContextVar();
  const displayText = await getStoryDisplayText();

  visibleStories.forEach((item, idx) => {
    const type = item.strategy?.type || "selective";
    const stState = getStoryActivationState(item, scanText, displayText);
    const isActive = stState.active;
    // 策略按钮：两态（蓝灯=🔵常驻 / 绿灯=🟢触），左侧图标三态区分自动/手动/绿灯
    // 按钮三态显示：常驻蓝灯(🔵) / 自动蓝灯(🔷) / 绿灯(🟢)；点击为两态切换(自动↔常驻)
    const strategyBtnText =
      stState.mode === "manualBlue" ? "🔵常驻"
        : stState.mode === "autoBlue" ? "🔷自动"
        : "🟢触";
    const strategyBtnColor =
      stState.mode === "manualBlue" ? "rgba(66,153,225,0.2)"
        : stState.mode === "autoBlue" ? "rgba(79,209,224,0.2)"
        : "rgba(72,187,120,0.2)";
    const strategyBtnTextColor =
      stState.mode === "manualBlue" ? "#63b3ed"
        : stState.mode === "autoBlue" ? "#4fd1e0"
        : "#9ae6b4";
    const activeIcon =
      stState.mode === "manualBlue"
        ? "🔵 "
        : stState.mode === "autoBlue"
          ? "🔷 "
          : "⚡️ ";

    let displayName = item.name.replace("✍️", "").trim();
    let nameStyle =
      "font-weight:bold;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;margin-right:10px;";

    if (!item.enabled) {
      nameStyle += "color:#718096;";
    } else if (isActive) {
      displayName = activeIcon + displayName;
      nameStyle += "color:white;";
    } else {
      nameStyle += "color:#a0aec0;opacity:0.6;";
    }

    list.append(`<div class='wb-item-row' data-name='${item.name}' style='display:flex;justify-content:space-between;align-items:center;padding:10px;background:rgba(255,255,255,0.05);border-radius:6px;border-left:3px solid transparent;'>
      <div style='${nameStyle}'>${displayName}</div>
      <div style='display:flex;align-items:center;gap:5px;'>
        <button class='wb-btn-story-strategy' data-uid='${item.uid}' style='background:${strategyBtnColor};color:${strategyBtnTextColor};border:1px solid ${strategyBtnTextColor};padding:4px 8px;border-radius:3px;cursor:pointer;font-size:11px;transition:0.2s;'>${strategyBtnText}</button>
        <button class='wb-btn-story-toggle' data-uid='${item.uid}' style='width:50px;background:${item.enabled ? SWITCHER_CONFIG.colors.storyOn : SWITCHER_CONFIG.colors.inactive};color:white;border:none;padding:5px 10px;border-radius:3px;cursor:pointer;font-size:12px;transition:0.2s;'>${item.enabled ? "ON" : "OFF"}</button>
      </div></div>`);
  });

  $(".wb-btn-story-toggle").on("click", async function () {
    const uid = $(this).data("uid");
    const i = currentData.stories.find((s) => s.uid === uid);
    if (!i) return;
    const s = !i.enabled;
    await applyChanges(i.bookName, [{ uid: i.uid, enable: s }]);
    i.enabled = s;
    $(this)
      .css(
        "background",
        s ? SWITCHER_CONFIG.colors.storyOn : SWITCHER_CONFIG.colors.inactive,
      )
      .text(s ? "ON" : "OFF");
  });

  $(".wb-btn-story-strategy").on("click", async function () {
    const uid = $(this).data("uid");
    const i = currentData.stories.find((s) => s.uid === uid);
    if (!i) return;
    await toggleStrategy(i.bookName, i.uid);
  });
}

// [NEW] 梗概列表渲染 (复制自 Story 逻辑)
async function renderListSummaries() {
  const list = $("#wb-switcher-list").empty();
  const _smode2 = SWITCHER_STATE.simpTradMode;
  const visibleSummaries = currentData.summaries.filter((s) =>
    matchSimpTradMode(s.simpTrad, _smode2),
  );
  if (visibleSummaries.length === 0)
    return list.html(
      `<div style='text-align:center;color:#718096;padding:20px;'>未找到当前模式下的梗概条目(需包含🎬️)</div>`,
    );

  const scanText = await getFullContextVar();
  const displayText = await getStoryDisplayText();

  visibleSummaries.forEach((item, idx) => {
    const type = item.strategy?.type || "selective";
    const stState = getStoryActivationState(item, scanText, displayText);
    const isActive = stState.active;
    const strategyBtnText =
      stState.mode === "manualBlue" ? "🔵常驻"
        : stState.mode === "autoBlue" ? "🔷自动"
        : "🟢触";
    const strategyBtnColor =
      stState.mode === "manualBlue" ? "rgba(66,153,225,0.2)"
        : stState.mode === "autoBlue" ? "rgba(79,209,224,0.2)"
        : "rgba(72,187,120,0.2)";
    const strategyBtnTextColor =
      stState.mode === "manualBlue" ? "#63b3ed"
        : stState.mode === "autoBlue" ? "#4fd1e0"
        : "#9ae6b4";
    const activeIcon =
      stState.mode === "manualBlue"
        ? "🔵 "
        : stState.mode === "autoBlue"
          ? "🔷 "
          : "⚡️ ";

    let displayName = item.name.replace("🎬️", "").trim();
    let nameStyle =
      "font-weight:bold;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;margin-right:10px;";

    if (!item.enabled) {
      nameStyle += "color:#718096;";
    } else if (isActive) {
      displayName = activeIcon + displayName;
      nameStyle += "color:#d6bcfa;"; // 紫色高亮
    } else {
      nameStyle += "color:#a0aec0;opacity:0.6;";
    }

    list.append(`<div class='wb-item-row' data-name='${item.name}' style='display:flex;justify-content:space-between;align-items:center;padding:10px;background:rgba(255,255,255,0.05);border-radius:6px;border-left:3px solid transparent;'>
        <div style='${nameStyle}'>${displayName}</div>
        <div style='display:flex;align-items:center;gap:5px;'>
          <button class='wb-btn-summary-strategy' data-uid='${item.uid}' style='background:${strategyBtnColor};color:${strategyBtnTextColor};border:1px solid ${strategyBtnTextColor};padding:4px 8px;border-radius:3px;cursor:pointer;font-size:11px;transition:0.2s;'>${strategyBtnText}</button>
          <button class='wb-btn-summary-toggle' data-uid='${item.uid}' style='width:50px;background:${item.enabled ? SWITCHER_CONFIG.colors.summaryOn : SWITCHER_CONFIG.colors.inactive};color:white;border:none;padding:5px 10px;border-radius:3px;cursor:pointer;font-size:12px;transition:0.2s;'>${item.enabled ? "ON" : "OFF"}</button>
        </div></div>`);
  });

  $(".wb-btn-summary-toggle").on("click", async function () {
    const uid = $(this).data("uid");
    const i = currentData.summaries.find((s) => s.uid === uid);
    if (!i) return;
    const s = !i.enabled;
    await applyChanges(i.bookName, [{ uid: i.uid, enable: s }]);
    i.enabled = s;
    $(this)
      .css(
        "background",
        s ? SWITCHER_CONFIG.colors.summaryOn : SWITCHER_CONFIG.colors.inactive,
      )
      .text(s ? "ON" : "OFF");
  });

  $(".wb-btn-summary-strategy").on("click", async function () {
    const uid = $(this).data("uid");
    const i = currentData.summaries.find((s) => s.uid === uid);
    if (!i) return;
    await toggleStrategy(i.bookName, i.uid);
  });
}

function saveSettings() {
  localStorage.setItem(
    SWITCHER_CONFIG.storageKey,
    JSON.stringify({
      autoMode: SWITCHER_STATE.autoMode,
      floatVisible: SWITCHER_STATE.floatVisible,
      floatPos: SWITCHER_STATE.floatPos,
      simpTradMode: SWITCHER_STATE.simpTradMode,
      floatSizeMode: SWITCHER_STATE.floatSizeMode,
    }),
  );
}
function loadSettings() {
  try {
    const s = JSON.parse(localStorage.getItem(SWITCHER_CONFIG.storageKey));
    if (s) SWITCHER_STATE = { ...SWITCHER_STATE, ...s };
  } catch (e) {}
}

$(() => {
  loadSettings();
  loadWbUiDarkMode().then(() => loadWbUiSizeMode()).then(() => loadWbSimpTradMode()).then(() => loadWbMinimalMode()).then(() => loadAutoBlueUids()).then(() => createFloatingWindow());
  if (typeof appendInexistentScriptButtons === "function") {
    appendInexistentScriptButtons([
      { name: SWITCHER_CONFIG.buttonName, visible: true },
    ]);

    eventOn(getButtonEvent(SWITCHER_CONFIG.buttonName), () => {
      const panel = $("#wb-switcher-panel");
      if (panel.length > 0) {
        panel.remove();
      } else {
        createSwitcherPanel();
      }
    });
  }

  // 启动 3s 心跳循环
  clearInterval(masterLoopTimer);
  masterLoopTimer = setInterval(masterLoop, 3000);

  console.log("[WuWa v4.0.3] 实时状态机(变量驱动Pro+剧情+梗概)已启动");
});


