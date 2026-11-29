/**
});
  if (!document.getElementById("wb-other-style")) { var _st = document.createElement("style"); _st.id = "wb-other-style"; _st.textContent = ".wb-search-hide{display:none !important;}"; document.head.appendChild(_st); }
/**
 * @name WuWa 世界书控制 (变量驱动+梗概版)
 * @description v4.0.3 集成角色Pro/Lite、剧情(✍️)、梗概(🎬️)控制。优化了过渡期扫描和悬浮窗显示。
 * @version 4.0.3
 */

// 尝试加载 jQuery UI Draggable (如果环境未包含)
try {
  if (typeof $.fn.draggable === "undefined") {
    import("https://testingcf.jsdelivr.net/npm/jquery-ui/ui/widgets/draggable/+esm").then(
      () => console.log("JQUI Draggable Loaded"),
    );
  }
} catch (e) {
  console.error("Auto-import draggable failed:", e);
}

// ==================== 配置 ====================
const SWITCHER_CONFIG = {
  buttonName: "🌊 WuWa 世界书控制",
  storageKey: "wuwa_wb_v4_0_settings",
  scanDepth: 5,
  colors: {
    pro: "#48bb78",
    lite: "#4299e1",
    storyOn: "#ed8936",
    storyActive: "#ecc94b",
    summaryOn: "#9f7aea",
    summaryActive: "#d6bcfa", // 🎬 新增颜色
    inactive: "#4a5568",
    bg: "#1a202c",
    border: "#2d3748",
    tabActive: "#2b6cb0",
    tabInactive: "transparent",
    floatBg: "rgba(0, 0, 0, 0.55)",
    virgin: "#f687b3",
    nonVirgin: "#9f7aea",
  },
};

let SWITCHER_STATE = {
  autoMode: true,
  floatVisible: true,
  floatPos: { top: "80px", left: "20px" },
  simpTradMode: "simp",
  floatSizeMode: "large",
  uiDarkMode: true,
  minimalMode: false, // MVU变量简约模式镜像（只读 StatusBar 的 global statusBarSettings.minimalMode，不反向写）
};

// 自动蓝灯/手动蓝灯条目 uid（内存镜像，持久化到全局变量）
let autoBlueUids = [];
let manualBlueUids = [];
let autoBlueInitDone = false;


// 深浅色模式（存全局变量 wuwa_wb_ui_dark，跨会话持久）
async function loadWbUiDarkMode() {
  try {
    const g = await getVariables({ type: "global" });
    if (g && g.wuwa_wb_ui_dark !== undefined) {
      SWITCHER_STATE.uiDarkMode = g.wuwa_wb_ui_dark === true;
    }
  } catch (e) {}
}
async function saveWbUiDarkMode() {
  try {
    await updateVariablesWith(
      (v) => {
        _.set(v, "wuwa_wb_ui_dark", SWITCHER_STATE.uiDarkMode);
        return v;
      },
      { type: "global" },
    );
  } catch (e) {}
}

// 读取悬浮窗大小模式（global 变量 wuwa_wb_ui_size，跨会话持久）
async function loadWbUiSizeMode() {
  try {
    const g = await getVariables({ type: "global" });
    if (g && g.wuwa_wb_ui_size !== undefined) {
      SWITCHER_STATE.floatSizeMode = g.wuwa_wb_ui_size === "large" ? "large" : "small";
    }
  } catch (e) {}
}
// 写入悬浮窗大小模式
async function saveWbUiSizeMode() {
  try {
    await updateVariablesWith(
      (v) => {
        _.set(v, "wuwa_wb_ui_size", SWITCHER_STATE.floatSizeMode);
        return v;
      },
      { type: "global" },
    );
  } catch (e) {}
}

// 读取赛博朋克简繁模式（global 变量 wuwa_wb_simp_trad，跨会话/重导入持久）
async function loadWbSimpTradMode() {
  try {
    const g = await getVariables({ type: "global" });
    if (g && g.wuwa_wb_simp_trad !== undefined) {
      SWITCHER_STATE.simpTradMode = g.wuwa_wb_simp_trad === "trad" ? "trad" : "simp";
    }
  } catch (e) {}
}
// 写入赛博朋克简繁模式
async function saveWbSimpTradMode() {
  try {
    await updateVariablesWith(
      (v) => {
        _.set(v, "wuwa_wb_simp_trad", SWITCHER_STATE.simpTradMode);
        return v;
      },
      { type: "global" },
    );
  } catch (e) {}
}

// 读取 MVU 变量简约模式（global 变量 statusBarSettings.minimalMode，由 StatusBar 写入；WIC 只读不写）
async function loadWbMinimalMode() {
  try {
    const g = await getVariables({ type: "global" });
    const s = g && g.statusBarSettings;
    if (s && typeof s.minimalMode === "boolean") {
      SWITCHER_STATE.minimalMode = s.minimalMode;
    }
  } catch (e) {}
}

// 加载自动蓝灯/手动蓝灯 uid 列表（从全局变量）
async function loadAutoBlueUids() {
  try {
    const g = await getVariables({ type: "global" });
    if (g && Array.isArray(g.wuwa_auto_blue_uids)) autoBlueUids = g.wuwa_auto_blue_uids;
    if (g && Array.isArray(g.wuwa_manual_blue_uids)) manualBlueUids = g.wuwa_manual_blue_uids;
  } catch (e) {}
}

// 持久化自动蓝灯/手动蓝灯 uid 列表
async function saveAutoBlueUids() {
  try {
    await updateVariablesWith(
      (v) => {
        _.set(v, "wuwa_auto_blue_uids", [...autoBlueUids]);
        _.set(v, "wuwa_manual_blue_uids", [...manualBlueUids]);
        return v;
      },
      { type: "global" },
    );
  } catch (e) {}
}

// 悬浮窗配色（根据 uiDarkMode 返回深/浅色对象）
function getFloatColors() {
  return SWITCHER_STATE.uiDarkMode
    ? {
        bg: "rgba(15,20,30,0.92)",
        border: "rgba(56,189,248,0.35)",
        text: "#e2e8f0",
        headBg: "rgba(15,20,30,0.96)",
        headText: "#e2e8f0",
        headBorder: "rgba(255,255,255,0.08)",
        secTitle: "#94a3b8",
        secBorder: "rgba(56,189,248,0.3)",
        itemProBg: "rgba(255,255,255,0.08)",
        itemProText: "#e2e8f0",
        itemBg: "rgba(255,255,255,0.06)",
        itemText: "#cbd5e1",
        more: "#94a3b8",
        toggle: "#38bdf8",
        empty: "#64748b",
      }
    : {
        bg: "rgba(245,247,250,0.94)",
        border: "rgba(56,189,248,0.5)",
        text: "#1e293b",
        headBg: "rgba(245,247,250,0.97)",
        headText: "#1e293b",
        headBorder: "rgba(15,23,42,0.12)",
        secTitle: "#475569",
        secBorder: "rgba(2,132,199,0.5)",
        itemProBg: "rgba(15,23,42,0.08)",
        itemProText: "#1e293b",
        itemBg: "rgba(15,23,42,0.06)",
        itemText: "#334155",
        more: "#64748b",
        toggle: "#0284c7",
        empty: "#94a3b8",
      };
}

// ==================== 核心工具 ====================

// [MODIFIED] 增强：读取更广泛的上下文变量，以覆盖过渡期
async function getFullContextVar() {
  try {
    let vars = null;
    if (
      window.TavernHelper &&
      typeof TavernHelper.getVariables === "function"
    ) {
      vars = await TavernHelper.getVariables({
        type: "message",
        message_id: -1,
      });
    } else if (typeof getAllVariables === "function") {
      vars = getAllVariables();
    }

    if (vars && vars.stat_data) {
      const display = _.get(vars, "stat_data.剧情显示", "");
      const next = _.get(vars, "stat_data.即将进行的下一个事件节点", ""); // 预扫描节点
      // 只将当前章节和下一节点纳入扫描，不包含过渡提示词（避免激活旧章节）
      return `${display}\n${next}`;
    }
  } catch (e) {}
  return "";
}

function getCoreName(entryName) {
  if (!entryName) return "";
  let clean = entryName.replace(/\[\s*(pro|lite)\s*\]/gi, "");
  // 保留 (简)/(繁) 标记以便区分简繁版本词条
  clean = clean.replace(/[^\u4e00-\u9fa5a-zA-Z0-9.()（）]/g, "");
  return clean;
}

function getEntryType(entryName) {
  if (/\[\s*pro\s*\]/i.test(entryName)) return "pro";
  if (/\[\s*lite\s*\]/i.test(entryName)) return "lite";
  return "other";
}

// 检测词条简繁标记
function getSimpTradType(entryName) {
  if (/[\(（]简[\)）]/.test(entryName)) return "simp";
  if (/[\(（]繁[\)）]/.test(entryName)) return "trad";
  return "none";
}

// 检测词条 MVU 模式标记：[默认] / [精简] / 无标记(通用)
function getMvuModeType(entryName) {
  if (/\[\s*默认\s*\]/.test(entryName)) return "default";
  if (/\[\s*精简\s*\]/.test(entryName)) return "minimal";
  return "none";
}

// [新增] 简繁过滤：条目是否属于当前简繁模式（none 视为通用，两模式都通过）
function matchSimpTradMode(simpTrad, mode) {
  if (simpTrad === "none") return true;
  return simpTrad === mode;
}

// 触发判断逻辑
function checkStoryActivation(entry, scanText) {
  if (!entry.enabled) return false;
  const strategy = entry.strategy;
  if (!strategy) return false;

  // 蓝灯（常驻）：只要启用就视为激活
  if (strategy.type === "constant") return true;

  // 绿灯（关键词）：检查 scanText (包含剧情标题、过渡词、下一节点)
  if (strategy.type === "selective") {
    const keys = strategy.keys || [];
    if (keys.length === 0) return false;
    const textLower = scanText.toLowerCase();
    return keys.some((key) => {
      if (typeof key === "string") return textLower.includes(key.toLowerCase());
      return false;
    });
  }
  return false;
}

// [新增] 自动蓝灯：只读取"剧情显示"变量，用于判定剧情/梗概条目是否被自动激活
async function getStoryDisplayText() {
  try {
    let vars = null;
    if (
      window.TavernHelper &&
      typeof TavernHelper.getVariables === "function"
    ) {
      vars = await TavernHelper.getVariables({
        type: "message",
        message_id: -1,
      });
    } else if (typeof getAllVariables === "function") {
      vars = getAllVariables();
    }
    if (vars && vars.stat_data) {
      return _.get(vars, "stat_data.剧情显示", "") || "";
    }
  } catch (e) {}
  return "";
}

// 自动蓝灯判定：条目已启用 + 非constant + 剧情显示文本包含其任一关键词
// 命中后由心跳写回为带标记的 constant；失配时仅恢复脚本自动写回的条目。
function checkAutoBlueActivation(entry, displayText) {
  if (!entry || !entry.enabled) return false;
  const strategy = entry.strategy;
  if (!strategy) return false;
  if (strategy.type === "constant") return false; // 手动蓝灯优先，不重复判定
  return isAutoBlueKeywordHit(entry, displayText);
}

function isAutoBlueKeywordHit(entry, displayText) {
  if (!entry || !entry.enabled) return false;
  const strategy = entry.strategy;
  if (!strategy) return false;
  const keys = strategy.keys || [];
  if (keys.length === 0) return false;
  const textLower = (displayText || "").toLowerCase();
  return keys.some((key) => {
    if (typeof key === "string") return textLower.includes(key.toLowerCase());
    return false;
  });
}

// [新增] 综合激活判定：返回 { active, mode }
// mode: 'manualBlue'(constant) | 'autoBlue'(剧情显示命中) | 'green'(世界书扫描命中) | null
function getStoryActivationState(entry, scanText, displayText) {
  if (!entry || !entry.enabled) return { active: false, mode: null };
  // 手动蓝灯优先判定（不管 strategy 当前是什么，manualBlueUids 里就是手动蓝灯）
  if (manualBlueUids.includes(entry.uid))
    return { active: true, mode: "manualBlue" };
  const strategy = entry.strategy;
  if (strategy && strategy.type === "constant") {
    if (autoBlueUids.includes(entry.uid))
      return { active: true, mode: "autoBlue" };
    return { active: true, mode: "manualBlue" };
  }
  if (SWITCHER_STATE.autoMode && checkAutoBlueActivation(entry, displayText))
    return { active: true, mode: "autoBlue" };
  if (checkStoryActivation(entry, scanText))
    return { active: true, mode: "green" };
  return { active: false, mode: null };
}

async function scanAndPairEntries() {
  try {
    let bookNames = [];
    try {
      const charBooks = getCharWorldbookNames("current");
      if (charBooks && charBooks.primary) bookNames.push(charBooks.primary);
    } catch (e) {
      console.warn("无法获取角色世界书:", e);
    }
    if (bookNames.length === 0)
      return { success: false, message: "未检测到绑定世界书" };

    const targetBook = bookNames[0];
    const entries = await getWorldbook(targetBook);
    if (!entries || entries.length === 0)
      return { success: false, message: "世界书为空" };

    // [新增] 拉取全局置顶列表 & 手动Pro队列 & 暂时Lite名单
    let pinnedChars = [];
    let manualProChars = [];
    let tempLiteChars = [];
    try {
      const globals = await getVariables({ type: "global" });
      if (globals && Array.isArray(globals.wuwa_pinned_chars)) {
        pinnedChars = globals.wuwa_pinned_chars;
      }
      if (globals && Array.isArray(globals.wuwa_manual_pro_chars)) {
        manualProChars = globals.wuwa_manual_pro_chars;
      }
      if (globals && Array.isArray(globals.wuwa_temp_lite_chars)) {
        tempLiteChars = globals.wuwa_temp_lite_chars;
      }
    } catch (e) {}

    const pairs = {};
    const stories = [];
    const summaries = [];

    entries.forEach((entry) => {
      if (entry.name.includes("✍️")) {
        stories.push({
          uid: entry.uid,
          name: entry.name,
          enabled: entry.enabled,
          bookName: targetBook,
          strategy: entry.strategy,
          simpTrad: getSimpTradType(entry.name),
        });
        return;
      }
      if (entry.name.includes("🎬️")) {
        summaries.push({
          uid: entry.uid,
          name: entry.name,
          enabled: entry.enabled,
          bookName: targetBook,
          strategy: entry.strategy,
          simpTrad: getSimpTradType(entry.name),
        });
        return;
      }

      const type = getEntryType(entry.name);
      if (type === "other") return;
      const coreName = getCoreName(entry.name);
      if (!coreName) return;

      if (!pairs[coreName]) {
        pairs[coreName] = {
          displayName: entry.name.replace(/\[\s*(pro|lite)\s*\]/gi, "").trim(),
          coreKey: coreName,
          bookName: targetBook,
          simpTrad: getSimpTradType(entry.name), // 🔤 简繁标记
          isPinned: pinnedChars.includes(coreName), // ⭐永久Pro
          pinIndex: pinnedChars.indexOf(coreName), // ⭐永久Pro权重
          isManualPro: manualProChars.includes(coreName), // 🔒手动临时Pro
          manualProIndex: manualProChars.indexOf(coreName), // 🔒手动Pro权重
          isTempLite: tempLiteChars.includes(coreName), // 🔒暂时Lite（手动降级在场角色）
          _proContent: "",
          _liteContent: "",
        };
      }

      if (type === "pro") {
        pairs[coreName].proUid = entry.uid;
        pairs[coreName].proEnabled = entry.enabled;
        pairs[coreName]._proContent = entry.content || "";
        // 保存 Pro 条目的 strategy，以便后续取用关键词
        pairs[coreName].proStrategy = entry.strategy;
      } else {
        pairs[coreName].liteUid = entry.uid;
        pairs[coreName].liteEnabled = entry.enabled;
        pairs[coreName]._liteContent = entry.content || "";
      }
    });

    let processedPairs = Object.values(pairs).map((pair) => {
      if (pair.proUid && pair.liteUid) {
        const proHasKey = pair._proContent.includes("处女");
        const liteHasKey = pair._liteContent.includes("处女");
        if (proHasKey && liteHasKey) {
          pair.virginModifiable = true;
          const isNonVirgin = pair._proContent.includes("非处女");
          pair.isVirgin = !isNonVirgin;
        } else {
          pair.virginModifiable = false;
        }
      }
      delete pair._proContent;
      delete pair._liteContent;
      return pair;
    });

    // ========== 排序逻辑 (Z -> A 混入置顶干预) ==========
    processedPairs.sort((a, b) => {
      // 第一层：⭐永久Pro最前
      if (a.isPinned && b.isPinned) return a.pinIndex - b.pinIndex;
      if (a.isPinned && !b.isPinned) return -1;
      if (!a.isPinned && b.isPinned) return 1;
      // 第二层：⭐之后，当前是Pro的角色排前面
      if (a.proEnabled && !b.proEnabled) return -1;
      if (!a.proEnabled && b.proEnabled) return 1;
      // 第三层：各组内 Z-A
      return b.displayName.localeCompare(a.displayName, "zh-CN");
    });

    stories.sort((a, b) => b.name.localeCompare(a.name, "zh-CN"));
    summaries.sort((a, b) => b.name.localeCompare(a.name, "zh-CN"));
    // =======================================

    return {
      success: true,
      bookName: targetBook,
      pairs: processedPairs,
      stories: stories,
      summaries: summaries,
    };
  } catch (error) {
    return { success: false, message: error.message };
  }
}

// ==================== 简繁切换 ====================
async function executeSimpTradSwitch(targetMode, silent = false) {
  try {
    let bookNames = [];
    try {
      const charBooks = getCharWorldbookNames("current");
      if (charBooks && charBooks.primary) bookNames.push(charBooks.primary);
    } catch (e) {
      console.warn("无法获取角色世界书:", e);
    }
    if (bookNames.length === 0) {
      if (silent) { console.warn("[WuWa 简繁] 无绑定世界书，跳过切换"); return; }
      toastr.error("未检测到绑定世界书");
      return;
    }

    const targetBook = bookNames[0];
    const entries = await getWorldbook(targetBook);
    if (!entries || entries.length === 0) {
      if (silent) { console.warn("[WuWa 简繁] 世界书为空，跳过切换"); return; }
      toastr.error("世界书为空");
      return;
    }

    const ops = [];
    const enableMarker = targetMode === "simp" ? "(简)" : "(繁)";

    entries.forEach((entry) => {
      const eSimpTrad = getSimpTradType(entry.name);
      // 非当前模式的简繁条目（含剧情/梗概）：一律关闭，不做其他改动
      if (eSimpTrad !== "none" && eSimpTrad !== targetMode) {
        ops.push({ uid: entry.uid, enable: false });
        return;
      }
      // 当前模式或无标记的条目：
      if (
        eSimpTrad === targetMode ||
        (eSimpTrad === "none" && entry.name.includes(enableMarker))
      ) {
        const type = getEntryType(entry.name);
        if (type === "pro") {
          ops.push({ uid: entry.uid, enable: false });
        } else if (type === "lite") {
          ops.push({ uid: entry.uid, enable: true });
        } else {
          // 非角色词条（剧情/梗概/其他），直接启用
          ops.push({ uid: entry.uid, enable: true });
        }
      }
    });

    // 繁体模式：额外启用"游戏术语表"
    if (targetMode === "trad") {
      const termEntry = entries.find(
        (e) => e.name.includes("游戏术语表") || e.name.includes("術語表") || e.name.includes("術語糾正"),
      );
      if (termEntry) {
        ops.push({ uid: termEntry.uid, enable: true });
        console.log("[WuWa 简繁] 🎮 已启用游戏术语表（繁体Cyberpunk术语）");
      } else {
        console.warn('[WuWa 简繁] ⚠️ 未找到"游戏术语表"条目');
      }
    } else {
      // 简体模式：关闭游戏术语表
      const termEntry = entries.find(
        (e) => e.name.includes("游戏术语表") || e.name.includes("術語表") || e.name.includes("術語糾正"),
      );
      if (termEntry) {
        ops.push({ uid: termEntry.uid, enable: false });
      }
    }

    if (ops.length > 0) {
      await applyChanges(targetBook, ops, true);
      const modeLabel = targetMode === "simp" ? "简体词条" : "繁體詞條";
      if (!silent) toastr.success(`🌙 已切换至：${modeLabel}`);
    } else {
      if (!silent) toastr.info("未找到需要切换的简繁词条");
    }

    // 刷新 UI
    setTimeout(() => {
      loadDataAndRender();
      refreshFloatingWindowContent();
    }, 400);
  } catch (e) {
    toastr.error("简繁切换失败: " + e.message);
  }
}

// ==================== MVU 变量简约/默认 切换 ====================
// targetMode: "default" | "minimal"
// 批量开关 [默认]/[精简] 标记词条，二者互斥；无标记词条不动。
async function executeMvuModeSwitch(targetMode, silent = true) {
  try {
    let bookNames = [];
    try {
      const charBooks = getCharWorldbookNames("current");
      if (charBooks && charBooks.primary) bookNames.push(charBooks.primary);
    } catch (e) { console.warn("[WuWa MVU] 无法获取角色世界书:", e); }
    if (bookNames.length === 0) {
      if (!silent) toastr.error("未检测到绑定世界书");
      return;
    }

    const targetBook = bookNames[0];
    const entries = await getWorldbook(targetBook);
    if (!entries || entries.length === 0) {
      if (!silent) toastr.error("世界书为空");
      return;
    }

    // [默认] 与 [精简] 互斥：当前模式对应标记开，另一标记关，无标记不动
    const wantDefault = targetMode === "default";
    const ops = [];
    entries.forEach((entry) => {
      const m = getMvuModeType(entry.name);
      if (m === "none") return;
      const shouldEnable = (m === "default" && wantDefault) || (m === "minimal" && !wantDefault);
      if (entry.enabled !== shouldEnable) {
        ops.push({ uid: entry.uid, enable: shouldEnable });
      }
    });

    if (ops.length > 0) {
      await applyChanges(targetBook, ops, true);
      console.log(`[WuWa MVU] 切换至 ${wantDefault ? "默认" : "精简"}模式，变更 ${ops.length} 条`);
    }

    setTimeout(() => {
      loadDataAndRender();
      refreshFloatingWindowContent();
    }, 400);
  } catch (e) {
    console.warn("[WuWa MVU] 切换失败:", e);
  }
}

// MVU 模式心跳同步：用 global statusBarSettings.minimalMode 作为期望模式，
// 扫世界书 [默认]/[精简] 词条实际 enabled 状态，不一致才全量切；一致则不动，防无限刷新。
async function cleanupMvuModeEntries(cachedEntries) {
  try {
    // 优先用传入的缓存 entries
    let entries = cachedEntries;
    if (!entries) {
      let bookNames = [];
      try {
        const charBooks = getCharWorldbookNames("current");
        if (charBooks && charBooks.primary) bookNames.push(charBooks.primary);
      } catch (e) { return; }
      if (bookNames.length === 0) return;
      entries = await getWorldbook(bookNames[0]);
    }
    if (!entries || entries.length === 0) return;

    // 期望模式：从 StatusBar 的 global 读
    let expectMinimal = SWITCHER_STATE.minimalMode;
    try {
      const g = await getVariables({ type: "global" });
      const s = g && g.statusBarSettings;
      if (s && typeof s.minimalMode === "boolean") {
        expectMinimal = s.minimalMode;
        SWITCHER_STATE.minimalMode = s.minimalMode; // 顺带刷新内存镜像
      }
    } catch (e) {}

    const expectMode = expectMinimal ? "minimal" : "default";
    const wantDefault = expectMode === "default";

    // 检查世界书实际状态是否和期望一致（存在任一不一致就需切换）
    let needSwitch = false;
    entries.forEach((entry) => {
      const m = getMvuModeType(entry.name);
      if (m === "none") return;
      const shouldEnable = (m === "default" && wantDefault) || (m === "minimal" && !wantDefault);
      if (entry.enabled !== shouldEnable) needSwitch = true;
    });

    if (needSwitch) {
      console.log(`[WuWa MVU] 🔄 心跳检测到模式不一致，执行全量切换至 ${wantDefault ? "默认" : "精简"}模式`);
      await executeMvuModeSwitch(expectMode, true);
    }
  } catch (e) {
    console.warn("[WuWa MVU] 心跳同步失败:", e);
  }
}

async function applyChanges(bookName, targetOps, silent = false) {
  if (!targetOps || targetOps.length === 0) return;
  const uidMap = {};
  targetOps.forEach((op) => (uidMap[op.uid] = op.enable));
  try {
    await wbWriteQueue(() => updateWorldbookWith(
      bookName,
      (entries) =>
        entries.map((e) =>
          uidMap.hasOwnProperty(e.uid) ? { ...e, enabled: uidMap[e.uid] } : e,
        ),
      { render: "immediate" },
    ));
    setTimeout(() => {
      refreshFloatingWindowContent();
      refreshUIIfOpen();
    }, 300);
    if (!silent) toastr.info(`已更新 ${targetOps.length} 项条目状态`);
  } catch (e) {
    toastr.error("更新失败: " + e.message);
  }
}

async function applyStrategyChanges(bookName, strategyOps, silent = false) {
  if (!strategyOps || strategyOps.length === 0) return;
  const strategyMap = {};
  strategyOps.forEach((op) => (strategyMap[op.uid] = op.strategy));
  try {
    await wbWriteQueue(() => updateWorldbookWith(
      bookName,
      (entries) =>
        entries.map((e) =>
          Object.prototype.hasOwnProperty.call(strategyMap, e.uid)
            ? { ...e, strategy: strategyMap[e.uid] }
            : e,
        ),
      { render: "immediate" },
    ));
    if (!silent) {
      setTimeout(() => {
        refreshFloatingWindowContent();
        refreshUIIfOpen();
      }, 300);
    }
    if (!silent) toastr.info(`已更新 ${strategyOps.length} 项触发策略`);
  } catch (e) {
    toastr.error("策略更新失败: " + e.message);
  }
}

// 清理残留自动蓝灯：导入卡/重置后，世界书条目自带的 constant(蓝灯)状态
// 若不在 manualBlueUids(用户手动设的)里，则是卡带过来的残留自动蓝灯，降级回 selective(绿灯)，
// 让当前聊天的剧情重新驱动自动蓝灯。只动世界书条目 strategy，不碰任何全局变量。
async function cleanupResidualAutoBlue(localData) {
  const stories = (localData && localData.stories) || [];
  const summaries = (localData && localData.summaries) || [];
  const allItems = [...stories, ...summaries];
  if (allItems.length === 0) return false;
  const mode = SWITCHER_STATE.simpTradMode;
  const opsByBook = {};
  allItems.forEach((item) => {
    // 手动蓝灯(manualBlueUids)完全保留，不动
    if (manualBlueUids.includes(item.uid)) return;
    const strategy = item.strategy || {};
    // 非手动但处于 constant(蓝灯) = 残留自动蓝灯，降级回 selective(绿灯)
    if (strategy.type === 'constant') {
      if (!matchSimpTradMode(item.simpTrad, mode)) return; // 只处理当前简繁模式
      if (!opsByBook[item.bookName]) opsByBook[item.bookName] = [];
      opsByBook[item.bookName].push({ uid: item.uid, strategy: { ...strategy, type: 'selective' } });
    }
  });
  const bookNames = Object.keys(opsByBook);
  for (const bookName of bookNames) {
    if (roundWb) {
      opsByBook[bookName].forEach((op) => roundWb.strategies.set(op.uid, op.strategy));
    } else {
      await applyStrategyChanges(bookName, opsByBook[bookName], true);
    }
  }
  return bookNames.length > 0;
}

async function syncAutoBlueStrategies(localData, displayText, roundWb) {
  const stories = (localData && localData.stories) || [];
  const summaries = (localData && localData.summaries) || [];
  if (stories.length === 0 && summaries.length === 0) return false;

  const mode = SWITCHER_STATE.simpTradMode;

  // 收集命中候选：排除手动蓝灯（manualBlueUids），stories 优先，同类按条目名排序取第一个
  const storyHits = stories
    .filter((s) => s.enabled && matchSimpTradMode(s.simpTrad, mode) && !manualBlueUids.includes(s.uid) && isAutoBlueKeywordHit(s, displayText))
    .sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));
  const summaryHits = summaries
    .filter((s) => s.enabled && matchSimpTradMode(s.simpTrad, mode) && !manualBlueUids.includes(s.uid) && isAutoBlueKeywordHit(s, displayText))
    .sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));

  const candidates = [...storyHits, ...summaryHits];
  const keepUid = candidates.length > 0 ? candidates[0].uid : null;

  const opsByBook = {};
  const nextAutoBlueUids = [];
  const allItems = [...stories, ...summaries];

  allItems.forEach((item) => {
    // 手动蓝灯条目完全跳过：既不升级也不降级
    if (manualBlueUids.includes(item.uid)) return;

    const strategy = item.strategy || {};
    const isAutoBlueNow = autoBlueUids.includes(item.uid);
    let nextStrategy = null;

    if (item.uid === keepUid) {
      // 本轮唯一保留的自动蓝灯
      nextAutoBlueUids.push(item.uid);
      if (strategy.type !== "constant") {
        nextStrategy = { ...strategy, type: "constant" };
      }
    } else if (isAutoBlueNow) {
      // 上一轮自动开的，本轮不再保留 -> 降级回 selective
      if (strategy.type === "constant") {
        nextStrategy = { ...strategy, type: "selective" };
      }
    }

    if (!nextStrategy) return;
    if (!opsByBook[item.bookName]) opsByBook[item.bookName] = [];
    opsByBook[item.bookName].push({ uid: item.uid, strategy: nextStrategy });
  });

  const bookNames = Object.keys(opsByBook);
  for (const bookName of bookNames) {
    await applyStrategyChanges(bookName, opsByBook[bookName], true);
  }

  const changed = bookNames.length > 0 || autoBlueUids.join(",") !== nextAutoBlueUids.join(",");
  autoBlueUids = nextAutoBlueUids;
  if (changed) await saveAutoBlueUids();
  return changed;
}

async function toggleStrategy(bookName, uid) {
  try {
    // 两态切换：自动(绿灯/自动蓝灯) ↔ 常驻蓝灯(手动)
    const isManualBlue = manualBlueUids.includes(uid);

    if (!isManualBlue) {
      // 当前是自动(绿灯或自动蓝灯) -> 切成常驻蓝灯
      // 若当前是绿灯，需把 strategy 改成 constant；若已是自动蓝灯(constant)，strategy 不变
      await wbWriteQueue(() => updateWorldbookWith(
        bookName,
        (entries) =>
          entries.map((e) => {
            if (e.uid !== uid) return e;
            const currentType = e.strategy?.type || "selective";
            if (currentType === "constant") return e; // 已是 constant，strategy 不变
            return { ...e, strategy: { ...e.strategy, type: "constant" } };
          }),
        { render: "immediate" },
      ));
      // 从自动蓝灯移出，加入手动蓝灯
      autoBlueUids = autoBlueUids.filter((x) => x !== uid);
      if (!manualBlueUids.includes(uid)) manualBlueUids.push(uid);
    } else {
      // 当前是常驻蓝灯 -> 切回自动(绿灯)
      await wbWriteQueue(() => updateWorldbookWith(
        bookName,
        (entries) =>
          entries.map((e) => {
            if (e.uid !== uid) return e;
            return { ...e, strategy: { ...e.strategy, type: "selective" } };
          }),
        { render: "immediate" },
      ));
      // 从手动蓝灯移出（回到绿灯，不加入自动蓝灯——自动蓝灯由剧情显示变量驱动）
      manualBlueUids = manualBlueUids.filter((x) => x !== uid);
    }
    await saveAutoBlueUids();

    toastr.success("触发策略已切换");
    setTimeout(() => {
      loadDataAndRender();
      refreshFloatingWindowContent();
    }, 100);
  } catch (e) {
    toastr.error("策略切换失败: " + e.message);
  }
}

async function applyVirginUpdate(bookName, targetPairs, setVirgin) {
  if (!targetPairs || targetPairs.length === 0) return;
  const targetUids = new Set();
  targetPairs.forEach((p) => {
    if (p.proUid) targetUids.add(p.proUid);
    if (p.liteUid) targetUids.add(p.liteUid);
  });
  try {
    await wbWriteQueue(() => updateWorldbookWith(
      bookName,
      (entries) => {
        return entries.map((entry) => {
          if (!targetUids.has(entry.uid)) return entry;
          let content = entry.content || "";
          const hasNonVirgin = content.includes("非处女");
          const hasVirgin = /(?<!非)处女/.test(content);
          let newContent = content;
          if (setVirgin) {
            if (hasNonVirgin)
              newContent = newContent.replace(/非处女/g, "处女");
          } else {
            if (hasVirgin)
              newContent = newContent.replace(/(?<!非)处女/g, "非处女");
          }
          if (newContent !== content) return { ...entry, content: newContent };
          return entry;
        });
      },
      { render: "immediate" },
    ));
    toastr.success(setVirgin ? "已更新为：处女 🌸" : "已更新为：非处女 👠");
    loadDataAndRender();
  } catch (e) {
    toastr.error("设定更新失败: " + e.message);
  }
}

// 【修改：⭐按钮 → 永久Pro（不占名额、永不关闭）】
async function togglePinStatus(coreKey) {
  try {
    let globals = (await getVariables({ type: "global" })) || {};
    let pinned = globals.wuwa_pinned_chars || [];
    if (!Array.isArray(pinned)) pinned = [];

    const idx = pinned.indexOf(coreKey);
    if (idx > -1) {
      // 取消永久Pro
      pinned.splice(idx, 1);
      await updateVariablesWith(
        (v) => {
          _.set(v, "wuwa_pinned_chars", pinned);
          return v;
        },
        { type: "global" },
      );
      toastr.success("已取消永久Pro ⭐");
    } else {
      // 设为永久Pro：先写入全局变量
      pinned.unshift(coreKey);
      await updateVariablesWith(
        (v) => {
          _.set(v, "wuwa_pinned_chars", pinned);
          return v;
        },
        { type: "global" },
      );

      // 立即强制开启该角色的Pro（不占名额）
      const res = await scanAndPairEntries();
      if (res.success) {
        const pair = res.pairs.find((p) => p.coreKey === coreKey);
        if (pair && pair.proUid) {
          await applyChanges(
            pair.bookName,
            [
              { uid: pair.proUid, enable: true },
              pair.liteUid ? { uid: pair.liteUid, enable: false } : null,
            ].filter(Boolean),
            true,
          );
        }
      }
      toastr.success("已设为永久Pro ⭐（不占名额）");
    }

    // 触发界面刷新与逻辑权重计算
    await loadDataAndRender();
    if (SWITCHER_STATE.autoMode) masterLoop();
  } catch (e) {
    toastr.error("永久Pro状态更新失败: " + e.message);
  }
}

// ==================== 逻辑层 ====================

function shouldAbortChange(localData, ops) {
  // 获取当前非永久Pro、且符合简繁模式的Pro数量
  const mode = SWITCHER_STATE.simpTradMode;
  const visiblePairs = localData.pairs.filter((p) => {
    if (p.simpTrad === "simp" && mode === "trad") return false;
    if (p.simpTrad === "trad" && mode === "simp") return false;
    return true;
  });

  const currentNonPinnedProCount = visiblePairs.filter(
    (p) => p.proEnabled && !p.isPinned,
  ).length;
  if (currentNonPinnedProCount === 0) return false;

  let nextNonPinnedProCount = currentNonPinnedProCount;
  const changes = {};
  ops.forEach((op) => {
    changes[op.uid] = op.enable;
  });

  visiblePairs.forEach((p) => {
    // 永久Pro角色不参与计数，且绝不允许被关闭
    if (
      p.isPinned &&
      p.proUid &&
      changes.hasOwnProperty(p.proUid) &&
      changes[p.proUid] === false
    ) {
      console.log(`[WuWa Logic] 🛡️ 拦截：禁止关闭永久Pro角色 ${p.displayName}`);
      return true; // 标记需要拦截
    }
    if (p.proUid && changes.hasOwnProperty(p.proUid) && !p.isPinned) {
      const willBeEnabled = changes[p.proUid];
      const isCurrentlyEnabled = p.proEnabled;
      if (isCurrentlyEnabled && !willBeEnabled) nextNonPinnedProCount--;
      else if (!isCurrentlyEnabled && willBeEnabled) nextNonPinnedProCount++;
    }
  });

  // 检查是否有永久Pro被尝试关闭
  let pinnedViolation = false;
  visiblePairs.forEach((p) => {
    if (
      p.isPinned &&
      p.proUid &&
      changes.hasOwnProperty(p.proUid) &&
      changes[p.proUid] === false
    ) {
      pinnedViolation = true;
    }
  });
  if (pinnedViolation) {
    console.log(
      `[WuWa Logic] 🛡️ 拦截生效：检测到尝试关闭永久Pro角色，已忽略。`,
    );
    return true;
  }

  if (nextNonPinnedProCount === 0 && currentNonPinnedProCount > 0) {
    console.log(
      `[WuWa Logic] 🛡️ 拦截生效：检测到所有非永久Pro角色即将离场，已忽略。`,
    );
    return true;
  }
  return false;
}

// ============================================================
// 🎭 自定义漂泊者模式支持（主角自设档案）
// 该模式且场上无NPC漂泊者时，漂泊者 Pro/Lite 词条被「00_📌主角自设档案」蓝灯条目取代，强制关闭
// 注意：漂泊者身世词条不在 Pro/Lite 配对内，不会被本逻辑关闭，
// 仍按绿灯关键词正常触发（主角自设档案中的「详见身世词条」引用依赖它）
// ============================================================
let customRoverModeCache = { block: false, at: 0 };
// 自定义漂泊者模式：仅当 NPC漂泊者不存在 时才需要关闭漂泊者 Pro/Lite/身世词条（词条此时没有描述对象）；
// NPC漂泊者存在时词条照常启用，描述的就是 NPC 漂泊者本人
async function shouldBlockRoverEntries() {
  const now = Date.now();
  if (now - customRoverModeCache.at < 3000) return customRoverModeCache.block;
  let block = false;
  try {
    const chatVars = await TavernHelper.getVariables({ type: "chat" });
    if (_.get(chatVars, "主角档案.模式") === "自定义漂泊者") {
      const msgVars = await TavernHelper.getVariables({ type: "message", message_id: -1 });
      const npcVar = _.get(msgVars, "stat_data.NPC漂泊者.是否存在");
      const npcExists = !(
        npcVar === false ||
        (typeof npcVar === "string" &&
          ["false", "no", "0"].includes(npcVar.toLowerCase().trim()))
      );
      block = !npcExists;
    }
  } catch (e) {}
  customRoverModeCache = { block, at: now };
  return block;
}
function isRoverPairEntry(p) {
  const name = p.displayName || "";
  const core = p.coreKey || "";
  return (
    name.includes("漂泊者") ||
    name.includes("男漂") ||
    name.includes("女漂") ||
    core.includes("漂泊者")
  );
}


