// ============================================================
// 📖 "其他条目" 模块 (v4.1)
// 按 emoji 自动分类世界书条目：一级类别 + 二级地区，两级折叠 + 双列 + 单条开关
// 分类按【首码点】匹配，兼容 VS16 有无
// ============================================================

const OTHER_ENTRIES_CONFIG = {
  // 一级类别：key 用真实 emoji，_other_cpLookup 按首码点匹配（兼容 VS16 有无）
  L1_CATEGORIES: {
    "📚": "📚 设定",
    "🗺️": "🗺️ 地区",
    "👥": "👥 组织",
    "📍": "📍 地点",
    "👤": "👤 NPC",
    "👹": "👹 残象",
    "🐱": "🐱 伙伴",
    "🍔": "🍔 食物",
    "📅": "📅 历史",
  },
  MISC: {
    "🐟": "鱼类图鉴",
    "🛍️": "物品",
    "🎵": "音乐",
    "📐": "日程",
  },
  REGION_MAP: {
    "🏛️": "黎那汐塔/拉古那",
    "🏫": "拉海洛",
    "🐉": "瑝珑/今州",
    "🦊": "梦州/玄方",
    "🌊": "黑海岸",
    "⚔️": "七丘",
    "🗽": "新联邦",
    "🌸": "苇原",
    "❄️": "罗伊冰原",
    "🌙": "边缘行者",
    "🌍": "通用世界观",
    "🧛‍♂️": "残星会",
    "🎮": "游戏",
    "🎇": "无尽宴会",
    "👹": "残象",
  },
  // 地区二级排序：按剧情发展顺序，未列出的地区排在后面
  REGION_ORDER: [
    "🌍 通用世界观",
    "🐉 瑝珑/今州",
    "🌊 黑海岸",
    "🏛️ 黎那汐塔/拉古那",
    "⚔️ 七丘",
    "🏫 拉海洛",
    "❄️ 罗伊冰原",
    "🦊 梦州/玄方"
  ],
  EXCLUDE_CP: {
    0x2640: "角色",
    0x2642: "角色",
    0x270D: "剧情",
    0x1F3AC: "梗概",
    0x1F3F7: "标记",
  },
};

const OTHER_ENTRIES_STATE = {
  allEntries: [],
  classified: [],
  triggeredUids: new Set(),
  triggeredTokenCount: null,
  showOnlyTriggered: false,
  isDetecting: false,
  _searchKw: "",
};

// 取字符串首个码点
function _other_firstCP(s) { return s ? s.codePointAt(0) : -1; }
// 把 token 转成彩色 emoji 显示：保留原始 ZWJ 序列/肤色/性别，首码点若无 VS16 则补 \uFE0F
// （许多条目源文本里写的是文字版如 ⚔❄🏛，浏览器渲染成黑白，补 VS16 后变彩色）
function _other_emojiDisplay(tok) {
  if (!tok) return tok;
  // 已含 VS16 或 ZWJ，原样返回
  if (tok.indexOf("\u200D") >= 0 || tok.indexOf("\uFE0F") >= 0) return tok;
  // 所有 emoji 首码点都补 VS16（强制彩色呈现，覆盖辅助平面如 🏫🗺📍👤🛍）
  var cp = tok.codePointAt(0);
  var head = String.fromCodePoint(cp);
  var rest = tok.slice(cp > 0xffff ? 2 : 1);
  return head + "\uFE0F" + rest;
}

// 按首码点查表
function _other_cpLookup(map, tok) {
  if (!tok) return undefined;
  const cp = _other_firstCP(tok);
  for (const k in map) { if (_other_firstCP(k) === cp) return map[k]; }
  return undefined;
}

function _other_isEmojiStart(cp) {
  if (cp >= 0x1f000) return true;
  if (cp >= 0x2600 && cp <= 0x27bf) return true;
  if (cp >= 0x2190 && cp <= 0x21ff) return true;
  if (cp >= 0x2b00 && cp <= 0x2bff) return true;
  if (cp >= 0x1f1e6 && cp <= 0x1f1ff) return true;
  if (cp === 0x2640 || cp === 0x2642) return true;
  if (cp >= 0x2300 && cp <= 0x23ff) return true;
  return false;
}

// 取条目名开头的 emoji token 序列
function _other_splitLeadingEmojis(str) {
  const result = [];
  let i = 0;
  const n = str.length;
  while (i < n && result.length < 4) {
    const cp = str.codePointAt(i);
    if (!_other_isEmojiStart(cp)) break;
    const start = i;
    i += cp > 0xffff ? 2 : 1;
    while (i < n) {
      const nx = str[i];
      const cc = str.codePointAt(i);
      if (nx === "\u200D") { i += cc > 0xffff ? 2 : 1; if (i < n) { const c2 = str.codePointAt(i); i += c2 > 0xffff ? 2 : 1; } continue; }
      if (nx === "\uFE0F") { i += 1; continue; }
      if (cc >= 0x1f3fb && cc <= 0x1f3ff) { i += 1; continue; }
      if (cc === 0x2640 || cc === 0x2642) { i += cc > 0xffff ? 2 : 1; continue; }
      break;
    }
    result.push(str.slice(start, i));
  }
  return result;
}

function _other_cleanName(name) {
  var toks = _other_splitLeadingEmojis(name);
  var s = toks.length ? name.slice(toks.join("").length) : name;
  return s
    .replace(/\(简\)|\(繁\)|\(簡\)/g, "")
    .replace(/\[Pro\]|\[Lite\]/gi, "")
    .replace(/@[^\s()（）]+/g, "")
    .replace(/[（(]\s*[)）]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function _other_classifyEntry(entry) {
  const name = entry.name || "";
  const toks = _other_splitLeadingEmojis(name);
  const cleanName = _other_cleanName(name);
  if (toks.length === 0) return { excluded: "系统/变量", cleanName };
  if (/^0_|^\d+_📌|^\[/.test(name)) return { excluded: "系统/变量", cleanName };
  if (/\[默认\]|\[精简\]/.test(name)) return { excluded: "精简/默认变量", cleanName };
  if (/\[Pro\]|\[Lite\]/i.test(name)) return { excluded: "Pro/Lite", cleanName };
  var curMode = (typeof SWITCHER_STATE !== "undefined" && SWITCHER_STATE.simpTradMode) || "simp";
  if (curMode === "simp" && /\(繁\)|\(簡\)/.test(name)) return { excluded: "繁体条目", cleanName };
  if (curMode === "trad" && /\(简\)/.test(name)) return { excluded: "简体条目", cleanName };
  const e1 = toks[0];
  // 排除：按首码点（兼容 VS16 有无）
  const ex = OTHER_ENTRIES_CONFIG.EXCLUDE_CP[_other_firstCP(e1)];
  if (ex) return { excluded: ex, cleanName };
  let l1 = null, l2 = null;
  // 杂项
  if (_other_cpLookup(OTHER_ENTRIES_CONFIG.MISC, e1)) {
    l1 = "✨ 杂项";
    l2 = _other_emojiDisplay(e1) + " " + _other_cpLookup(OTHER_ENTRIES_CONFIG.MISC, e1);
    return { l1, l2, cleanName };
  }
  // 独立一级
  if (_other_cpLookup(OTHER_ENTRIES_CONFIG.L1_CATEGORIES, e1)) {
    l1 = _other_cpLookup(OTHER_ENTRIES_CONFIG.L1_CATEGORIES, e1);
    for (let k = 1; k < toks.length; k++) {
      if (toks[k].codePointAt(0) === 0x2640 || toks[k].codePointAt(0) === 0x2642) continue;
      if (_other_cpLookup(OTHER_ENTRIES_CONFIG.REGION_MAP, toks[k])) {
        l2 = _other_emojiDisplay(toks[k]) + " " + _other_cpLookup(OTHER_ENTRIES_CONFIG.REGION_MAP, toks[k]);
        break;
      }
    }
    if (!l2) l2 = "🌐 通用";
    return { l1, l2, cleanName };
  }
  return { l1: "❓ 未分类", l2: "⚠️ 待整理", cleanName };
}

async function renderOtherEntriesView(forceReload) {
  var list = document.getElementById("wb-switcher-list");
  // 有缓存且未强制刷新 → 直接用缓存渲染，不重新读世界书（秒开）
  var curChatId = (typeof getContext === "function") ? (getContext().chatId || getContext().chat_id || "") : "";
  var cacheValid = !forceReload && OTHER_ENTRIES_STATE._loaded && OTHER_ENTRIES_STATE._loadedChatId === curChatId && OTHER_ENTRIES_STATE.classified.length > 0;
  if (cacheValid) {
    // 缓存有效：刷新一下 enabled 状态（用户可能在别处改了开关），但不重读
    _other_renderList();
    return;
  }
  if (list) list.innerHTML = "<div style='text-align:center;color:#718096;padding:20px;'>📖 正在读取世界书...</div>";
  await _other_loadAndRender();
}

// 构建分类列表：普通条目 + 角色条目（Pro/Lite 合并）
// 角色条目（♀️/♂️ 开头）：按 coreName 合并 Pro/Lite，性别为一级、地区为二级
function _other_buildClassified(allEntries) {
  var curMode = (typeof SWITCHER_STATE !== "undefined" && SWITCHER_STATE.simpTradMode) || "simp";
  var result = [];
  var charGroups = {}; // coreName -> { pro/lite/plain entries }
  var nonCharEntries = [];

  // 分离角色条目与非角色条目
  for (var i = 0; i < allEntries.length; i++) {
    var entry = allEntries[i];
    var name = entry.name || "";
    var cp = name ? name.codePointAt(0) : -1;
    var isFemale = (cp === 0x2640);
    var isMale = (cp === 0x2642);
    if (isFemale || isMale) {
      // 简繁过滤
      var st = getSimpTradType(name);
      if (st === "simp" && curMode === "trad") continue;
      if (st === "trad" && curMode === "simp") continue;
      var core = getCoreName(name);
      if (!core) continue;
      if (!charGroups[core]) charGroups[core] = { coreName: core, gender: isFemale ? "female" : "male", entries: [] };
      charGroups[core].entries.push(entry);
    } else {
      nonCharEntries.push(entry);
    }
  }

  // 非角色条目走原有分类逻辑
  for (var j = 0; j < nonCharEntries.length; j++) {
    var cls = _other_classifyEntry(nonCharEntries[j]);
    if (!cls.excluded) result.push(Object.assign({ entry: nonCharEntries[j] }, cls));
  }

  // 角色条目合并为一条
  var regionMap = OTHER_ENTRIES_CONFIG.REGION_MAP;
  for (var key in charGroups) {
    var g = charGroups[key];
    var toks = _other_splitLeadingEmojis(g.entries[0].name);
    var regionName = null;
    // 从 emoji 序列中找地区
    for (var k = 0; k < toks.length; k++) {
      var r = _other_cpLookup(regionMap, toks[k]);
      if (r) { regionName = _other_emojiDisplay(toks[k]) + " " + r; break; }
    }
    if (!regionName) regionName = "🌐 通用";

    // 分离 pro/lite/plain
    var proEntry = null, liteEntry = null, plainEntry = null;
    for (var m = 0; m < g.entries.length; m++) {
      var etype = getEntryType(g.entries[m].name);
      if (etype === "pro") proEntry = g.entries[m];
      else if (etype === "lite") liteEntry = g.entries[m];
      else plainEntry = g.entries[m];
    }

    // 合并 enabled：只要任一条目开着就算开
    var anyEnabled = false;
    for (var n = 0; n < g.entries.length; n++) { if (g.entries[n].enabled) { anyEnabled = true; break; } }

    var cleanName = _other_cleanName(g.entries[0].name);
    var isProLiteChar = !!(proEntry || liteEntry);

    result.push({
      entry: {
        uid: (liteEntry || proEntry || plainEntry).uid,
        name: g.entries[0].name.replace(/\[\s*(pro|lite)\s*\]/gi, "").trim(),
        enabled: anyEnabled,
        bookName: g.entries[0].bookName,
      },
      l1: g.gender === "female" ? "♀️ 女性角色" : "♂️ 男性角色",
      l2: regionName,
      cleanName: cleanName,
      isChar: true,
      isProLiteChar: isProLiteChar,
      proUid: proEntry ? proEntry.uid : null,
      liteUid: liteEntry ? liteEntry.uid : null,
      plainUid: plainEntry ? plainEntry.uid : null,
      // 合并后的 uid 列表（供批量操作用）
      allUids: g.entries.map(function(e) { return e.uid; }),
    });
  }
  return result;
}

async function _other_loadAndRender() {
  var list = document.getElementById("wb-switcher-list");
  try {
    var bookName = null;
    try {
      var charBooks = getCharWorldbookNames("current");
      if (charBooks && charBooks.primary) bookName = charBooks.primary;
    } catch (e) {}
    if (!bookName) { if (list) list.innerHTML = "<div style='text-align:center;color:#fc8181;padding:20px;'>⚠️ 未检测到绑定的世界书</div>"; return; }
    var entries = await getWorldbook(bookName);
    if (!entries || entries.length === 0) { if (list) list.innerHTML = "<div style='text-align:center;color:#fc8181;padding:20px;'>世界书为空</div>"; return; }

    // 【防盗隐藏】带 834.194 标记的隐藏条目不进条目tab（其内容被ejs剥空、实际零token，无需管理与统计）
    var _hiddenUids = new Set(entries.filter(function (e) { return String(e.content || "").includes("834.194"); }).map(function (e) { return e.uid; }));
    OTHER_ENTRIES_STATE.hiddenUids = _hiddenUids;
    entries = entries.filter(function (e) { return !_hiddenUids.has(e.uid); });

    OTHER_ENTRIES_STATE.allEntries = entries.map(function (e) {
      return { uid: e.uid, name: e.name, enabled: e.enabled, bookName: bookName };
    });
    OTHER_ENTRIES_STATE.classified = _other_buildClassified(OTHER_ENTRIES_STATE.allEntries);
    var curChatId = (typeof getContext === "function") ? (getContext().chatId || getContext().chat_id || "") : "";
    OTHER_ENTRIES_STATE._loaded = true;
    OTHER_ENTRIES_STATE._loadedChatId = curChatId;

    _other_renderList();
  } catch (e) {
    console.error("[WuWa OtherEntries] render failed:", e);
    if (list) list.innerHTML = "<div style='text-align:center;color:#fc8181;padding:20px;'>加载失败: " + e.message + "</div>";
  }
}

function _other_renderList() {
  var st = OTHER_ENTRIES_STATE;
  var data = st.classified;
  var C = SWITCHER_CONFIG.colors;

  // ===== 顶栏渲染到 #wb-global-btns（固定区，不滚动）=====
  // 先算模式，再决定 tokenInfo 是否显示
  var hasTriggered = st.triggeredUids.size > 0;
  var inOnlyMode = hasTriggered && st.showOnlyTriggered;
  // 只在只看触发模式（检测完成）时显示 token 数
  var tokenInfo = (inOnlyMode && st.triggeredTokenCount !== null)
    ? "<span style='color:" + C.summaryActive + ";font-size:clamp(10px,2vw,12px);white-space:nowrap;max-width:35%;overflow:hidden;text-overflow:ellipsis;'>⚡ " + st.triggeredTokenCount + "</span>"
    : "";
  // 合并按钮：未触发/已还原="🧪 检测触发"，只看触发="❌ 取消检测"
  var detectLabel = st.isDetecting ? "⏳ 检测中..." : (inOnlyMode ? "❌ 取消检测" : "🧪 检测触发");
  var topbar =
    "<div style='display:flex;gap:4px;align-items:center;flex-wrap:nowrap;overflow:hidden;'>" +
    "<div style='position:relative;flex:1;display:flex;min-width:50px;'>" +
    "<input type='text' id='wb-other-search' placeholder='🔍 搜索...' value='" + (st._searchKw || "").replace(/'/g, "&#39;") + "' style='width:100%;min-width:0;box-sizing:border-box;padding:5px 22px 5px 7px;border-radius:4px;border:1px solid " + C.border + ";background:#2d3748;color:white;font-size:clamp(10px,2.2vw,12px);'>" +
    "<span id='wb-other-search-clear' style='display:" + (st._searchKw ? "block" : "none") + ";position:absolute;right:7px;top:50%;transform:translateY(-50%);cursor:pointer;color:#718096;font-size:12px;line-height:1;user-select:none;'>✕</span>" +
    "</div>" +
    "<button id='wb-other-detect' style='background:" + (inOnlyMode ? C.summaryOn : "#4a5568") + ";color:white;border:none;padding:5px 8px;border-radius:4px;cursor:pointer;font-size:clamp(10px,2.2vw,12px);font-weight:bold;white-space:nowrap;' " + (st.isDetecting ? "disabled" : "") + ">" + detectLabel + "</button>" +
    "<button id='wb-other-reload' title='重新读取世界书' style='background:#4a5568;color:white;border:none;padding:5px 8px;border-radius:4px;cursor:pointer;font-size:clamp(10px,2.2vw,12px);white-space:nowrap;'>🔄</button>" +
    "<button id='wb-other-allon' title='开启当前检测到但被关闭的条目' style='background:#2f8f5b;color:white;border:none;padding:5px 8px;border-radius:4px;cursor:pointer;font-size:clamp(10px,2.2vw,12px);white-space:nowrap;'>✅ 全开</button>" +
    tokenInfo + "</div>";
  // 顶栏只创建一次：重建会替换搜索框元素，打断中文输入、丢失 input 绑定
  if (!document.getElementById("wb-other-search")) {
    $("#wb-global-btns").show().html(topbar);
  } else {
    $("#wb-global-btns").show();
    // 只更新检测按钮（检测触发 / 取消检测）
    var _ht = st.triggeredUids.size > 0;
    var _inOnly = _ht && st.showOnlyTriggered;
    $("#wb-other-detect").prop("disabled", st.isDetecting)
      .text(st.isDetecting ? "⏳ 检测中..." : (_inOnly ? "❌ 取消检测" : "🧪 检测触发"))
      .css("background", _inOnly ? C.summaryOn : "#4a5568");
    // 只在只看触发模式显示 token
    if (_inOnly) { $("#wb-global-btns").find("span").filter(function(){return $(this).text().indexOf("⚡")===0;}).show(); }
    else { $("#wb-global-btns").find("span").filter(function(){return $(this).text().indexOf("⚡")===0;}).hide(); }
  }

  // ===== 条目树渲染到 #wb-switcher-list（沿用其原生 flex:1;overflow-y:auto，不改样式）=====
  var l1Order = ["♀️ 女性角色", "♂️ 男性角色", "🗺️ 地区", "📍 地点", "📚 设定", "👥 组织", "👤 NPC", "👹 残象", "🐱 伙伴", "🍔 食物", "📅 历史", "✨ 杂项", "❓ 未分类"];
  var byL1 = {};
  for (var i = 0; i < data.length; i++) {
    var x = data[i];
    if (!byL1[x.l1]) byL1[x.l1] = {};
    if (!byL1[x.l1][x.l2]) byL1[x.l1][x.l2] = [];
    byL1[x.l1][x.l2].push(x);
  }
  var kw = (st._searchKw || "").trim().toLowerCase();
  function vis(item) {
    if (kw && item.cleanName.toLowerCase().indexOf(kw) < 0 && (item.entry.name || "").toLowerCase().indexOf(kw) < 0) return false;
    if (st.showOnlyTriggered && !_other_trigHit(item.entry, item)) return false;
    return true;
  }

  var parts = [];
  var hasAny = false;
  for (var li = 0; li < l1Order.length; li++) {
    var l1 = l1Order[li];
    var l2map = byL1[l1];
    if (!l2map) continue;
    var _ro = (OTHER_ENTRIES_CONFIG.REGION_ORDER || []).map(function(s) {
      var idx = s.indexOf(" ");
      return idx >= 0 ? s.slice(idx + 1) : s;
    });
    function _l2name(key) {
      var idx = key.indexOf(" ");
      return idx >= 0 ? key.slice(idx + 1) : key;
    }
    var l2keys = Object.keys(l2map).sort(function(a, b) {
      var ia = _ro.indexOf(_l2name(a)), ib = _ro.indexOf(_l2name(b));
      if (ia < 0) ia = 9999;
      if (ib < 0) ib = 9999;
      if (ia !== ib) return ia - ib;
      return a < b ? -1 : (a > b ? 1 : 0);
    });
    var visInL1 = [];
    for (var lk = 0; lk < l2keys.length; lk++) visInL1 = visInL1.concat(l2map[l2keys[lk]]);
    visInL1 = visInL1.filter(vis);
    if (visInL1.length === 0) continue;
    hasAny = true;
    var innerParts = [];
    for (var lk2 = 0; lk2 < l2keys.length; lk2++) {
      var l2 = l2keys[lk2];
      var items = l2map[l2].filter(vis);
      if (items.length === 0) continue;
      innerParts.push(
        "<div class='wb-other-l2' style='margin:3px 0;'>" +
        "<div class='wb-other-l2-head' style='padding:4px 8px;background:#3a4357;color:#cbd5e0;cursor:pointer;display:flex;justify-content:space-between;align-items:center;font-size:12px;border-radius:3px;' data-l2='" + l2 + "' data-book='" + items[0].entry.bookName + "'>" +
        "<span>" + l2 + " <span style='opacity:0.6;font-size:10px;'>(" + items.length + ")</span></span>" +
        "<button class='wb-other-l2-allon' style='background:#2f8f5b;color:white;border:none;padding:1px 6px;border-radius:2px;cursor:pointer;font-size:10px;margin-left:auto;' data-l1='" + l1 + "' data-l2='" + l2 + "' data-book='" + items[0].entry.bookName + "'>全开</button>" +
        "<button class='wb-other-l2-alloff' style='background:#744256;color:white;border:none;padding:1px 6px;border-radius:2px;cursor:pointer;font-size:10px;margin-left:2px;' data-l1='" + l1 + "' data-l2='" + l2 + "' data-book='" + items[0].entry.bookName + "'>全关</button>" +
        "<span style='opacity:0.8;margin-left:4px;'>▾</span></div>"
      );
      var itemsHtml = [];
      for (var ii = 0; ii < items.length; ii++) itemsHtml.push(_other_renderItem(items[ii], C));
      innerParts.push("<div class='wb-other-l2-body' style='display:none;padding:4px 2px;grid-template-columns:repeat(2,minmax(0,1fr));gap:3px 8px;'>" + itemsHtml.join("") + "</div></div>");
    }
    parts.push(
      "<div class='wb-other-l1' style='margin:6px 0;border:1px solid " + C.border + ";border-radius:6px;overflow:hidden;flex-shrink:0;'>" +
      "<div class='wb-other-l1-head' style='padding:8px 10px;background:#2d3748;color:#e2e8f0;cursor:pointer;display:flex;justify-content:space-between;align-items:center;font-weight:bold;font-size:13px;'>" +
      "<span>" + l1 + "</span><span style='font-size:11px;opacity:0.9;'>" + visInL1.length + " 项 ▾</span></div>" +
      "<div class='wb-other-l1-body' style='display:none;padding:4px 6px;'>" + innerParts.join("") + "</div></div>"
    );
  }
  if (!hasAny) parts.push("<div style='text-align:center;color:#718096;padding:30px;'>" + (kw ? "未匹配到条目" : "没有可显示的条目") + "</div>");

  $("#wb-switcher-list").css("display", "block").html(parts.join(""));
  _other_bindEvents();
}

function _other_trigHit(entry, item) {
var st = OTHER_ENTRIES_STATE;
if (st.triggeredUids.has(entry.uid)) return true;
var uids = (item && item.allUids) || null;
if (!uids) {
for (var j = 0; j < OTHER_ENTRIES_STATE.classified.length; j++) {
var c = OTHER_ENTRIES_STATE.classified[j];
if (c.allUids && c.allUids.indexOf(entry.uid) >= 0) { uids = c.allUids; break; }
}
}
if (uids) { for (var i = 0; i < uids.length; i++) { if (st.triggeredUids.has(uids[i])) return true; } }
return false;
}
function _other_renderItem(item, C) {
  var e = item.entry;
  var on = e.enabled;
  var trig = _other_trigHit(e, item);
  var bg = trig ? "rgba(236,201,75,0.18)" : "rgba(255,255,255,0.03)";
  var border = trig ? "1px solid " + C.storyActive : "1px solid transparent";
  var dotColor = on ? (trig ? C.storyActive : C.pro) : C.inactive;
  var title = (e.name || "").replace(/"/g, "&quot;");
  var _sn = (item.cleanName + ' ' + (e.name || '')).toLowerCase();
  return "<div class='wb-other-item' data-uid='" + e.uid + "' data-book='" + e.bookName + "' data-name='" + _sn.replace(/'/g, '&#39;') + "' " +
    "style='display:flex;align-items:center;justify-content:space-between;padding:3px 6px;background:" + bg + ";border:" + border + ";border-radius:3px;cursor:pointer;font-size:12px;min-width:0;overflow:hidden;' " +
    "title='" + title + "'>" +
    "<span style='flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:" + (on ? "#e2e8f0" : "#718096") + ";'>" + (trig ? "⚡ " : "") + item.cleanName + "</span>" +
    "<span style='width:10px;height:10px;border-radius:50%;background:" + dotColor + ";flex-shrink:0;'></span>" +
    "</div>";
}

function _other_bindEvents() {
  // 搜索：纯 toggle 显隐现有 DOM，不重渲染、不防抖、不动焦点（照抄 wb-switcher-search 的范式）
  $("#wb-global-btns").off("input", "#wb-other-search").on("input", "#wb-other-search", function () {
    var v = $(this).val().toLowerCase().trim();
    $("#wb-other-search-clear").toggle(!!this.value);
    // 逐条目 toggle
    $(".wb-other-item").each(function () {
      var name = ($(this).data("name") || "").toString();
      var hit = !v || name.indexOf(v) >= 0;
      this.style.display = hit ? "" : "none";
    });
    // 有搜索词时展开所有分组让命中项可见；无词时恢复各分组原始折叠态（交给用户手动展开）
    if (v) {
      $(".wb-other-l1-body").show();
      $(".wb-other-l2-body").css("display", "grid");
      // 隐藏空二级、空一级
      $(".wb-other-l2").each(function () {
        var has = $(this).find(".wb-other-item").filter(function(){return this.style.display !== "none";}).length > 0;
        this.style.display = has ? "" : "none";
      });
      $(".wb-other-l1").each(function () {
        var has = $(this).find(".wb-other-item").filter(function(){return this.style.display !== "none";}).length > 0;
        this.style.display = has ? "" : "none";
      });
    } else {
      // 清空搜索：所有条目恢复显示，分组回到默认收起
      $(".wb-other-item").css("display", "");
      $(".wb-other-l2, .wb-other-l1").css("display", "");
      $(".wb-other-l1-body, .wb-other-l2-body").hide();
    }
  });
  // 搜索框清除按钮
  $("#wb-global-btns").off("click", "#wb-other-search-clear").on("click", "#wb-other-search-clear", function () {
    const inp = $("#wb-other-search");
    inp.val("").trigger("input");
    try { inp.focus(); } catch (e) {}
  });
  // 一级折叠
  $("#wb-switcher-list").off("click", ".wb-other-l1-head").on("click", ".wb-other-l1-head", function () {
    $(this).siblings(".wb-other-l1-body").toggle();
  });
  // 二级折叠（展开切 grid 双列）
  $("#wb-switcher-list").off("click", ".wb-other-l2-head").on("click", ".wb-other-l2-head", function (e) {
    // 点 全开/全关 按钮时不触发展开折叠
    if ($(e.target).is("button")) return;
    var body = $(this).siblings(".wb-other-l2-body");
    if (body.is(":visible")) body.hide();
    else body.css("display", "grid");
  });

  // 二级 智能全开/全关（单个按钮，根据组内状态切换）
  // 二级分组 全开 / 全关 两个独立按钮（固定行为，不切换文字）
  $("#wb-switcher-list").off("click", ".wb-other-l2-allon").on("click", ".wb-other-l2-allon", async function (e) {
    e.stopPropagation();
    var btn = $(this);
    var l2wrap = btn.closest(".wb-other-l2");
    var uids = [];
    l2wrap.find(".wb-other-item").each(function () { uids.push(Number($(this).attr("data-uid"))); });
    if (uids.length === 0) return;
    await _other_batchToggle(btn, true, uids);
  });
  $("#wb-switcher-list").off("click", ".wb-other-l2-alloff").on("click", ".wb-other-l2-alloff", async function (e) {
    e.stopPropagation();
    var btn = $(this);
    var l2wrap = btn.closest(".wb-other-l2");
    var uids = [];
    l2wrap.find(".wb-other-item").each(function () { uids.push(Number($(this).attr("data-uid"))); });
    if (uids.length === 0) return;
    await _other_batchToggle(btn, false, uids);
  });

  // 单条开关
  $("#wb-switcher-list").off("click", ".wb-other-item").on("click", ".wb-other-item", async function (e) {
    e.stopPropagation();
    var uid = Number($(this).data("uid"));
    var book = String($(this).data("book"));
    if (!uid || !book) return;
    var row = $(this);
    // 先查 classified（角色条目合并后在这里），再查 allEntries
    var cItem = OTHER_ENTRIES_STATE.classified.find(function (x) { return x.entry && x.entry.uid === uid; });
    var entry = OTHER_ENTRIES_STATE.allEntries.find(function (x) { return x.uid === uid; });
    if (!entry && !cItem) return;
    var newVal = !((cItem && cItem.entry) ? cItem.entry.enabled : entry.enabled);

    // 角色条目特殊处理
    if (cItem && cItem.isChar) {
      // 开启：Pro/Lite 角色只开 Lite，普通角色开 plain
      // 关闭：全部关闭
      if (newVal) {
        var openUid = cItem.liteUid || cItem.plainUid || cItem.proUid;
        if (openUid) {
          if (cItem.entry) cItem.entry.enabled = true;
          var aOpen = OTHER_ENTRIES_STATE.allEntries.find(function (x) { return x.uid === openUid; });
          if (aOpen) aOpen.enabled = true;
          _other_updateRowVisual(row, cItem.entry);
          // 乐观更新入防抖队列，3 秒后与后续修改合并成一次提交
          _other_queueWrite(book, openUid, true, false);
          toastr.success("已开启(Lite)：" + cItem.cleanName);
        }
      } else {
        // 关闭所有相关条目
        var closeUids = cItem.allUids.slice();
        if (cItem.entry) cItem.entry.enabled = false;
        _other_updateRowVisual(row, cItem.entry);
        // 同时更新 allEntries 本地状态 + 入队（Pro/Lite 一起关）
        closeUids.forEach(function(u) {
          var ae = OTHER_ENTRIES_STATE.allEntries.find(function(x){return x.uid===u;});
          if (ae) {
            ae.enabled = false;
            var subRow = $(".wb-other-item[data-uid='" + u + "']");
            if (subRow.length) _other_updateRowVisual(subRow, ae);
          }
          _other_queueWrite(book, u, false, true);
        });
        if (cItem.isProLiteChar) {
          toastr.warning("已关闭：" + cItem.cleanName + "（Pro/Lite 条目已关闭，不会被自动扫描触发）");
        } else {
          toastr.success("已关闭：" + cItem.cleanName);
        }
      }
      return;
    }

    // 非角色条目：原有逻辑
    entry.enabled = newVal;
    _other_updateRowVisual(row, entry);
    // 乐观更新入防抖队列
    _other_queueWrite(book, uid, newVal, !newVal);
    toastr.success((newVal ? "已开启" : "已关闭") + "：" + entry.name.replace(/^[^\u4e00-\u9fff]+/, ""));
  });

  // 检测/只看触发 合并按钮：
  //  - 未触发或已还原 → 点击跑检测，完成后自动只看触发
  //  - 已只看触发 → 点击还原显示全部
  $("#wb-other-detect").off("click").on("click", async function () {
    if (OTHER_ENTRIES_STATE.isDetecting) return;
    var st = OTHER_ENTRIES_STATE;
    // 已只看触发：还原全部
    if (st.triggeredUids.size > 0 && st.showOnlyTriggered) {
      st.showOnlyTriggered = false;
      _other_renderList();
      return;
    }
    // 否则跑检测，完成后自动进入只看触发
    await _other_runDetection();
  });
  // 手动刷新：强制重读世界书
  $("#wb-other-reload").off("click").on("click", async function () {
    OTHER_ENTRIES_STATE._loaded = false;
    OTHER_ENTRIES_STATE.triggeredUids = new Set();
    OTHER_ENTRIES_STATE.triggeredTokenCount = null;
    OTHER_ENTRIES_STATE.showOnlyTriggered = false;
    await renderOtherEntriesView(true);
  });

  // 全部开启：把所有条目恢复为开启（用于重置关闭状态）
  $("#wb-other-allon").off("click").on("click", async function () {
    var st = OTHER_ENTRIES_STATE;
    // 分离角色条目和普通条目
    var charItems = st.classified.filter(function(x) { return x.isChar && !x.entry.enabled; });
    var plainItems = st.classified.filter(function(x) { return !x.isChar && !x.entry.enabled; });
    if (charItems.length === 0 && plainItems.length === 0) { toastr.info("所有条目已全部开启"); return; }
    // 构建 ops：角色条目只开 Lite（或 plain），普通条目正常开
    var ops = {};
    charItems.forEach(function(ci) {
      var openUid = ci.liteUid || ci.plainUid || ci.proUid;
      if (openUid) ops[openUid] = true;
    });
    plainItems.forEach(function(x) { ops[x.entry.uid] = true; });
    // 按 book 分组
    var byBook = {};
    var allEntries = OTHER_ENTRIES_STATE.allEntries;
    for (var uStr in ops) {
      var u = Number(uStr);
      var ae = allEntries.find(function(x){return x.uid===u;});
      if (ae) { if (!byBook[ae.bookName]) byBook[ae.bookName] = {}; byBook[ae.bookName][u] = true; }
    }
    var books = Object.keys(byBook);
    for (var bi = 0; bi < books.length; bi++) {
      var book = books[bi];
      var uidSet = byBook[book];
      try {
        // 走全局写队列串行提交，避免与心跳/其他写并行
        await wbWriteQueue(function () {
          return updateWorldbookWith(book, function (entries) {
            return entries.map(function (en) {
              if (uidSet[en.uid]) return Object.assign({}, en, { enabled: true });
              return en;
            });
          });
        });
      } catch (err) { toastr.error("批量开启失败: " + err.message); }
    }
    // 更新本地状态
    for (var uStr2 in ops) {
      var u2 = Number(uStr2);
      var ae2 = allEntries.find(function(x){return x.uid===u2;});
      if (ae2) { ae2.enabled = true; var row = $(".wb-other-item[data-uid='" + u2 + "']"); if (row.length) _other_updateRowVisual(row, ae2); }
    }
    // 更新合并的角色条目显示状态
    charItems.forEach(function(ci) { ci.entry.enabled = true; var row = $(".wb-other-item[data-uid='" + ci.entry.uid + "']"); if (row.length) _other_updateRowVisual(row, ci.entry); });
    plainItems.forEach(function(x) { x.entry.enabled = true; });
    var count = charItems.length + plainItems.length;
    toastr.success("已开启 " + count + " 个条目" + (charItems.length ? "（角色条目默认开启 Lite）" : ""));
  });

}

// ===== 条目 tab 手动修改：防抖合并提交 =====
// 连续点击开关时，改动先入 pending，3 秒无新操作后合并成一次 updateWorldbookWith。
// 提交走 wbWriteQueue 串行队列，避免与心跳/其他写并行（每次调用都会深克隆整个世界书）。
function _other_queueWrite(book, uid, to, from) {
  const st = OTHER_ENTRIES_STATE;
  if (!st._pendingWrites) st._pendingWrites = {};
  if (!st._pendingWrites[book]) st._pendingWrites[book] = {};
  const cur = st._pendingWrites[book][uid];
  st._pendingWrites[book][uid] = { from: cur ? cur.from : from, to };
  clearTimeout(st._writeTimer);
  st._writeTimer = setTimeout(_other_flushWrites, 3000);
}

async function _other_flushWrites() {
  const st = OTHER_ENTRIES_STATE;
  st._writeTimer = null;
  const pw = st._pendingWrites || {};
  st._pendingWrites = {};
  const books = Object.keys(pw);
  for (let bi = 0; bi < books.length; bi++) {
    const book = books[bi];
    const uidMap = pw[book];
    try {
      await wbWriteQueue(() =>
        updateWorldbookWith(book, (entries) =>
          entries.map((en) => {
            if (uidMap[en.uid] !== undefined) return Object.assign({}, en, { enabled: uidMap[en.uid].to });
            return en;
          }),
        ),
      );
      // 提交成功：乐观更新已是目标状态，无需额外处理
    } catch (err) {
      // 提交失败：回滚本地状态 + UI（含角色条目合并显示）
      for (const uStr in uidMap) {
        const uid = Number(uStr);
        const rec = uidMap[uStr];
        const ae = st.allEntries.find((x) => x.uid === uid);
        if (ae) {
          ae.enabled = rec.from;
          const row = $(".wb-other-item[data-uid='" + uid + "']");
          if (row.length) _other_updateRowVisual(row, ae);
        }
      }
      st.classified.forEach((ci) => {
        if (!ci.isChar) return;
        if (ci.allUids.some((u) => uidMap[u] !== undefined)) {
          ci.entry.enabled = ci.allUids.some((u) => {
            const ae = st.allEntries.find((x) => x.uid === u);
            return ae && ae.enabled;
          });
        }
      });
      toastr.error("保存失败: " + err.message);
    }
  }
}

// 批量开关某个二级分组下的所有条目
// btn = 点击的全开/全关按钮，targetVal = true(全开)/false(全关)
async function _other_batchToggle(btn, targetVal, uids) {
  if (!uids || uids.length === 0) return;
  var uidSet = {};
  for (var i = 0; i < uids.length; i++) uidSet[uids[i]] = true;

  // 查找合并后的角色条目（classified 里 isChar 的）
  var charItems = OTHER_ENTRIES_STATE.classified.filter(function (x) { return x.isChar && x.allUids.some(function(u){ return uidSet[u]; }); });
  var charUidSet = {};
  charItems.forEach(function(ci) { ci.allUids.forEach(function(u) { charUidSet[u] = ci; }); });

  // 非角色条目（不在 charUidSet 里的 uid）
  var plainUids = uids.filter(function(u) { return !charUidSet[u]; });
  var plainUidSet = {};
  plainUids.forEach(function(u) { plainUidSet[u] = true; });
  var plainItems = OTHER_ENTRIES_STATE.allEntries.filter(function (x) { return plainUidSet[x.uid]; });

  // 计算需要改变的条目
  var ops = {}; // uid -> targetEnabled
  var book = (plainItems[0] || charItems[0] && {bookName: charItems[0].entry.bookName} || {}).bookName;
  if (charItems.length) book = charItems[0].entry.bookName;
  if (plainItems.length) book = plainItems[0].bookName;

  if (targetVal) {
    // 开启：角色条目只开 Lite（或 plain），普通条目正常开
    charItems.forEach(function(ci) {
      var openUid = ci.liteUid || ci.plainUid || ci.proUid;
      if (openUid) ops[openUid] = true;
      ci.allUids.forEach(function(u) { if (u !== openUid) { var ae = OTHER_ENTRIES_STATE.allEntries.find(function(x){return x.uid===u;}); if (ae && ae.enabled) ops[u] = false; } });
    });
    plainItems.forEach(function(x) { if (!x.enabled) ops[x.uid] = true; });
  } else {
    // 关闭：角色条目全关，普通条目全关
    charItems.forEach(function(ci) { ci.allUids.forEach(function(u) { ops[u] = false; }); });
    plainItems.forEach(function(x) { if (x.enabled) ops[x.uid] = false; });
  }

  var opUids = Object.keys(ops);
  if (opUids.length === 0) {
    toastr.info("该分组已经是" + (targetVal ? "全部开启" : "全部关闭") + "状态");
    return;
  }
  var opUidSet = {};
  opUids.forEach(function(u) { opUidSet[Number(u)] = ops[u]; });

  // 乐观更新本地状态 + UI，入防抖队列（3 秒后与后续修改合并成一次提交）
  opUids.forEach(function(uStr) {
    var u = Number(uStr);
    var ae = OTHER_ENTRIES_STATE.allEntries.find(function(x){return x.uid===u;});
    if (ae) {
      _other_queueWrite(book, u, ops[uStr], ae.enabled);
      ae.enabled = ops[uStr];
      var row = $(".wb-other-item[data-uid='" + u + "']");
      if (row.length) _other_updateRowVisual(row, ae);
    }
  });
  // 更新合并的角色条目显示状态
  charItems.forEach(function(ci) {
    ci.entry.enabled = ci.allUids.some(function(u) { var ae = OTHER_ENTRIES_STATE.allEntries.find(function(x){return x.uid===u;}); return ae && ae.enabled; });
    var ciRow = $(".wb-other-item[data-uid='" + ci.entry.uid + "']");
    if (ciRow.length) _other_updateRowVisual(ciRow, ci.entry);
  });
  var count = targetVal ? (charItems.length + plainItems.filter(function(x){return !x.enabled && ops[x.uid];}).length) : (charItems.length + plainItems.filter(function(x){return x.enabled;}).length);
  toastr.success((targetVal ? "已开启 " : "已关闭 ") + count + " 个条目");
}

function _other_updateRowVisual(row, entry) {
  var trig = _other_trigHit(entry, null);
  var on = entry.enabled;
  var C = SWITCHER_CONFIG.colors;
  row.css("background", trig ? "rgba(236,201,75,0.18)" : "rgba(255,255,255,0.03)");
  row.find("span").first().css("color", on ? "#e2e8f0" : "#718096");
  row.find("span").last().css("background", on ? (trig ? C.storyActive : C.pro) : C.inactive);
}

// ===== 触发检测（移植自 Arknights sendInterceptor 干跑思路，只读预览）=====
async function _other_runDetection() {
  var st = OTHER_ENTRIES_STATE;
  st.isDetecting = true;
  st.triggeredUids = new Set();
  st.triggeredTokenCount = null;
  _other_renderList();
  try {
    var ctx = (typeof getContext === "function") ? getContext() : (typeof SillyTavern !== "undefined" && SillyTavern.getContext) ? SillyTavern.getContext() : null;
    var getWI = ctx && ctx.getWorldInfoPrompt;
    if (!getWI) { toastr.error("无法获取 getWorldInfoPrompt 接口"); return; }

    var chat = (ctx && ctx.chat) ? ctx.chat.slice() : [];
    var mock = chat.map(function (m) {
      if (typeof m === "string") return m;
      if (m && typeof m.mes !== "undefined") {
        var nm = m.name;
        if (!nm && typeof SillyTavern !== "undefined") nm = m.is_user ? SillyTavern.name1 : SillyTavern.name2;
        return nm ? (nm + ": " + m.mes) : String(m.mes);
      }
      return String(m);
    });
    var inputEl = (window.parent && window.parent.document) ? window.parent.document.querySelector("#send_textarea") : document.querySelector("#send_textarea");
    var inputText = inputEl ? (inputEl.value || "").trim() : "";
    if (inputText) {
      var uname = (typeof SillyTavern !== "undefined") ? SillyTavern.name1 : "User";
      mock.push(uname + ": " + inputText);
    }
    mock.reverse();
    mock.__isMock = true;

    var activatedUids = new Set();
    var collector = function (ev) {
      var detail = ev.detail || ev;
      if (Array.isArray(detail)) { for (var i = 0; i < detail.length; i++) { if (detail[i] && detail[i].uid != null) activatedUids.add(detail[i].uid); } }
    };
    var hostDoc = (window.parent && window.parent.document) ? window.parent.document : document;
    hostDoc.addEventListener("world_info_activated", collector);
    if (typeof eventOn === "function") eventOn("world_info_activated", collector);

    var timeoutErr = new Error("DRY_RUN_TIMEOUT");
    try {
      await Promise.race([
        getWI.call(ctx, mock, 1000000, false, { trigger: "wuwa_other_dry_run" }),
        new Promise(function (_, rej) { setTimeout(function () { rej(timeoutErr); }, 10000); }),
      ]);
    } catch (e) {
      if (e === timeoutErr) { toastr.error("世界书检测超时（10s）"); return; }
      console.error("[WuWa OtherEntries] WI dry run failed:", e);
      toastr.error("世界书检测出错：" + e.message);
      return;
    } finally {
      hostDoc.removeEventListener("world_info_activated", collector);
      if (typeof eventOff === "function") { try { eventOff("world_info_activated", collector); } catch (e2) {} }
    }

    if (OTHER_ENTRIES_STATE.hiddenUids) OTHER_ENTRIES_STATE.hiddenUids.forEach(function (u) { activatedUids.delete(u); });
    st.triggeredUids = activatedUids;
    st.triggeredTokenCount = await _other_estimateTokens(ctx, inputText);
    var n = activatedUids.size;
    if (n === 0) toastr.info("本轮无条目被触发。");
    else toastr.success("检测到 " + n + " 个条目被触发" + (st.triggeredTokenCount !== null ? "，预估 Token: " + st.triggeredTokenCount : ""));
    // 检测完成：自动进入只看触发模式
    st.showOnlyTriggered = n > 0;
  } catch (e) {
    console.error("[WuWa OtherEntries] detection failed:", e);
    toastr.error("检测失败：" + e.message);
  } finally {
    // 必须先清 isDetecting 再渲染，否则按钮卡在"检测中"
    st.isDetecting = false;
    _other_renderList();
    // 只看触发模式下展开所有分组让命中项可见
    if (st.showOnlyTriggered) {
      $(".wb-other-l1-body").show();
      $(".wb-other-l2-body").css("display", "grid");
    }
  }
}

async function _other_estimateTokens(ctx, inputText) {
  try {
    var generate = ctx && ctx.generate;
    if (generate && generate.name === "safeGenerate") {
      return await _other_fastEstimate(inputText);
    }
    var tokenCount = null;
    var lastText = "";
    var onReady = function (ev) {
      var d = ev.detail || ev;
      var arr = (d && (d.chat || d.prompt)) || [];
      lastText = Array.isArray(arr) ? arr.map(function (x) { return (typeof x === "object") ? (x.content || (x.name + ": " + x.mes)) : String(x); }).join("\n") : String(arr);
    };
    var hostDoc = (window.parent && window.parent.document) ? window.parent.document : document;
    hostDoc.addEventListener("chat_completion_prompt_ready", onReady);
    if (typeof eventOn === "function") eventOn("chat_completion_prompt_ready", onReady);
    try {
      await Promise.race([
        generate ? generate("normal", {}, true) : Promise.reject(new Error("no generate")),
        new Promise(function (_, rej) { setTimeout(function () { rej(new Error("GEN_TIMEOUT")); }, 15000); }),
      ]);
    } catch (e) {
      if (String(e.message) === "GEN_TIMEOUT") return "计算超时";
      return await _other_fastEstimate(inputText);
    } finally {
      hostDoc.removeEventListener("chat_completion_prompt_ready", onReady);
      if (typeof eventOff === "function") { try { eventOff("chat_completion_prompt_ready", onReady); } catch (e2) {} }
    }
    lastText = lastText.replace(/<%_\s*if\s*\([^%]*?\)\s*\{\s*_%>(?:(?!<%)[\s\S])*?834\.194[\s\S]*?<%_\s*\}\s*_%>/g, "");
    if (typeof SillyTavern !== "undefined" && typeof SillyTavern.getTokenCountAsync === "function" && lastText) {
      return await SillyTavern.getTokenCountAsync(lastText);
    }
    return "已检测";
  } catch (e) {
    console.error("[WuWa OtherEntries] token estimate failed:", e);
    return "计算失败";
  }
}

async function _other_fastEstimate(inputText) {
  var text = "";
  try { if (typeof getPreset === "function") { var p = getPreset("in_use"); if (p && p.prompts) text += p.prompts.filter(function (x) { return x.enabled && ["main", "nsfw", "jailbreak", "enhanceDefinitions"].indexOf(x.id) >= 0; }).map(function (x) { return x.content || ""; }).join("\n") + "\n"; } } catch (e) {}
  try { if (typeof getCurrentCharacterName === "function" && typeof getCharacter === "function") { var cn = getCurrentCharacterName(); if (cn) { var ch = await getCharacter(cn); if (ch) text += (ch.description || "") + "\n" + (ch.personality || "") + "\n" + (ch.scenario || "") + "\n"; } } } catch (e) {}
  try { if (typeof getChatMessages === "function") { text += getChatMessages(-8).map(function (m) { return m.name + ": " + m.message; }).join("\n") + "\n"; } } catch (e) {}
  // 拼接所有触发条目的完整 content（与明日方舟 fastEstimate 对齐）
  var trigEntries = OTHER_ENTRIES_STATE.allEntries.filter(function (x) { return OTHER_ENTRIES_STATE.triggeredUids.has(x.uid) && !String(x.content || "").includes("834.194"); });
  text += trigEntries.map(function (x) { return x.content || ""; }).join("\n") + "\n";
  text = text.replace(/<%_\s*if\s*\([^%]*?\)\s*\{\s*_%>(?:(?!<%)[\s\S])*?834\.194[\s\S]*?<%_\s*\}\s*_%>/g, "");
  if (inputText) text += ((typeof SillyTavern !== "undefined") ? SillyTavern.name1 : "User") + ": " + inputText + "\n";
  if (typeof SillyTavern !== "undefined" && typeof SillyTavern.getTokenCountAsync === "function") return await SillyTavern.getTokenCountAsync(text);
  return "估算跳过";
}

// [新增] 监听脚本沙箱的卸载事件，彻底清理 UI 残留和内存
$(window).on("unload", () => {
  clearInterval(masterLoopTimer); // 停止心跳
  $("#wb-float-monitor").remove(); // 拔除悬浮窗
  $("#wb-switcher-panel").remove(); // 拔除设置面板
  console.log("[WuWa v4.0.3] 脚本已关闭，监控面板已同步销毁！");
});

