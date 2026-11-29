// ==========================================
// 2. UI 构建与交互
// ==========================================
// 大小模式状态（参照 WorldInfoController.js 的 floatSizeMode 机制）
// 缩放采用 JS 逐值计算尺寸，避免 CSS zoom/transform:scale 导致 jQuery UI draggable 坐标错乱
let UI_SIZE_MODE = 'large';        // 'small' | 'large' (large = 1.5x)
let UI_POS = { top: '100px', right: '20px' };  // 悬浮窗位置状态（拖动后持久化）
// ===== 悬浮窗窗口尺寸变更自动修正（照抄双人成行 clampPetPos 思路）=====
function storyFloatViewport() {
    // visualViewport 才是真实可视区（系统栏/键盘会压缩它，innerWidth/Height 可能偏大）
    // 用 window.parent 监听主窗口（与飞讯一致）：脚本可能运行在 iframe，裸 window 的 resize 不会随主窗口触发
    const W = window.parent || window;
    try { const vv = W.visualViewport; if (vv && vv.width) return { w: Math.round(vv.width), h: Math.round(vv.height) }; } catch (e) {}
    return { w: W.innerWidth, h: W.innerHeight };
}
function storyClampFloat() {
    const $el = $(`#${UI_ID}`);
    if (!$el.length || !$el.is(':visible')) return;
    const vp = storyFloatViewport();
    const W = $el.outerWidth(), H = $el.outerHeight();
    const maxX = Math.max(0, vp.w - W), maxY = Math.max(0, vp.h - H);
    const rect = $el[0].getBoundingClientRect();
    const nl = Math.max(0, Math.min(rect.left, maxX)), nt = Math.max(0, Math.min(rect.top, maxY));
    if (Math.round(nl) === Math.round(rect.left) && Math.round(nt) === Math.round(rect.top)) return;
    UI_POS = { top: nt + 'px', left: nl + 'px', right: 'auto' };
    $el.css({ top: nt + 'px', left: nl + 'px', right: 'auto' });
}
let UI_EXTRA_EXPANDED = false;     // 额外信息栏展开状态
let UI_DARK_MODE = true;          // 深色/浅色模式 (true=深色 / false=浅色)，存全局变量 wuwa_story_ui_dark

// 读取深浅色模式（global 变量，跨会话持久）
async function loadUiDarkMode() {
    try {
        const g = await getVariables({ type: 'global' });
        if (g && g.wuwa_story_ui_dark !== undefined) {
            UI_DARK_MODE = g.wuwa_story_ui_dark === true;
        }
    } catch(e) {}
}
// 写入深浅色模式
async function saveUiDarkMode() {
    try {
        await updateVariablesWith(v => { _.set(v, 'wuwa_story_ui_dark', UI_DARK_MODE); return v; }, { type: 'global' });
    } catch(e) {}
}

// 读取大小模式（global 变量 wuwa_story_ui_size，跨会话持久）
async function loadUiSizeMode() {
    try {
        const g = await getVariables({ type: 'global' });
        if (g && g.wuwa_story_ui_size !== undefined) {
            UI_SIZE_MODE = g.wuwa_story_ui_size === 'large' ? 'large' : 'small';
        }
    } catch(e) {}
}
// 写入大小模式
async function saveUiSizeMode() {
    try {
        await updateVariablesWith(v => { _.set(v, 'wuwa_story_ui_size', UI_SIZE_MODE); return v; }, { type: 'global' });
    } catch(e) {}
}

const UI_ID = 'wuwa-story-ui';

// 根据缩放因子生成样式；sc=1 小模式, sc=1.5 大模式
// 基准（小模式）已整体缩小：字体 11px、宽度 220px，使界面更紧凑
// 根据缩放因子生成样式；sc=1 小模式(174px), sc=1.5 大模式(261px)
// 设计参照 StoryUI_Draft.html：毛玻璃透明底 + 左竖条剧情区块 + 图标按钮 + 网格信息卡
// 根据缩放因子生成样式；sc=1 小模式(170px), sc=1.5 大模式(255px)
// 设计参照 StoryUI_Draft.html：简约毛玻璃风（半透明+backdrop-blur，无渐变拟物）
function buildUiStyles(sc) {
    // 配色：根据 UI_DARK_MODE 选深/浅色（高不透明度，禁用毛玻璃模糊时也能清晰阅读）
    const C = UI_DARK_MODE ? {
        bg: 'rgba(13, 17, 23, 0.92)', border: 'rgba(56, 139, 253, 0.28)', text: '#c9d1d9',
        title: '#58a6ff', storyTag: '#58a6ff', storyName: '#f0cc5f',
        boxBg: 'rgba(56, 139, 253, 0.09)', boxBorder: 'rgba(88, 166, 255, 0.45)', tagBg: 'rgba(88,166,255,0.15)',
        btnBg: 'rgba(88, 166, 255, 0.12)', btnBorder: 'rgba(88, 166, 255, 0.2)', btnHoverBg: 'rgba(88, 166, 255, 0.24)', btnHoverBorder: 'rgba(88, 166, 255, 0.45)', btnHoverText: '#fff',
        dangerText: '#ff8b82', dangerBg: 'rgba(255, 123, 114, 0.12)', dangerBorder: 'rgba(255, 123, 114, 0.22)', dangerHoverBg: 'rgba(255, 123, 114, 0.24)', dangerHoverText: '#ffb4ad',
        lockedBg: 'rgba(63, 185, 80, 0.14)', lockedBorder: 'rgba(63, 185, 80, 0.28)', lockedText: '#7ee787',
        foldText: '#9aa4b2', foldHover: '#58a6ff', foldHoverBg: 'rgba(56,139,253,0.08)',
        cellBg: 'rgba(255, 255, 255, 0.06)', cellK: '#9aa4b2',
        valY: '#f0cc5f', valG: '#7ee787', valO: '#ffa657', valR: '#ff7b72', valD: '#9aa4b2',
        selectBg: 'rgba(22, 27, 34, 0.96)', selectBorder: 'rgba(139,148,158,0.28)', labelText: '#9aa4b2',
        headBg: 'rgba(22, 27, 34, 0.96)', modalBg: 'rgba(18, 23, 31, 0.97)',
        itemBg: 'rgba(255, 255, 255, 0.04)', itemHover: 'rgba(88, 166, 255, 0.14)', itemActiveBg: 'rgba(88, 166, 255, 0.22)'
    } : {
        bg: 'rgba(245, 247, 250, 0.94)', border: 'rgba(56, 139, 253, 0.42)', text: '#1e293b',
        title: '#0284c7', storyTag: '#0284c7', storyName: '#b45309',
        boxBg: 'rgba(56, 139, 253, 0.1)', boxBorder: 'rgba(2, 132, 199, 0.5)', tagBg: 'rgba(2,132,199,0.15)',
        btnBg: 'rgba(56, 139, 253, 0.12)', btnBorder: 'rgba(56, 139, 253, 0.3)', btnHoverBg: 'rgba(56, 139, 253, 0.25)', btnHoverBorder: 'rgba(56, 139, 253, 0.5)', btnHoverText: '#0c4a6e',
        dangerText: '#b91c1c', dangerBg: 'rgba(220, 38, 38, 0.1)', dangerBorder: 'rgba(220, 38, 38, 0.25)', dangerHoverBg: 'rgba(220, 38, 38, 0.2)', dangerHoverText: '#7f1d1d',
        lockedBg: 'rgba(5, 150, 105, 0.12)', lockedBorder: 'rgba(5, 150, 105, 0.3)', lockedText: '#047857',
        foldText: '#475569', foldHover: '#0284c7', foldHoverBg: 'rgba(56,139,253,0.1)',
        cellBg: 'rgba(15, 23, 42, 0.06)', cellK: '#475569',
        valY: '#b45309', valG: '#047857', valO: '#c2410c', valR: '#b91c1c', valD: '#475569',
        selectBg: 'rgba(255,255,255,0.96)', selectBorder: 'rgba(15,23,42,0.22)', labelText: '#475569',
        headBg: 'rgba(255, 255, 255, 0.97)', modalBg: 'rgba(248, 250, 252, 0.98)',
        itemBg: 'rgba(15, 23, 42, 0.04)', itemHover: 'rgba(56, 139, 253, 0.12)', itemActiveBg: 'rgba(56, 139, 253, 0.2)'
    };
    return `
#${UI_ID} {
    position: fixed; width:${Math.round(170*sc)}px;
    background: ${C.bg};
    backdrop-filter: blur(8px) saturate(1.2);
    -webkit-backdrop-filter: blur(8px) saturate(1.2);
    border: 1px solid ${C.border};
    border-radius: ${Math.round(10*sc)}px;
    box-shadow: 0 8px 32px rgba(0,0,0,0.35);
    color: ${C.text}; font-family: 'Segoe UI', 'Microsoft YaHei', sans-serif;
    font-size: ${Math.round(11*sc)}px; line-height: 1.4;
    overflow: hidden; user-select: none; z-index: 10000;
    display: flex; flex-direction: column;
}
#${UI_ID} .head {
    display: flex; align-items: center; justify-content: space-between;
    padding: ${Math.round(4*sc)}px ${Math.round(8*sc)}px;
    background: ${C.headBg};
    border-bottom: 1px solid ${C.border};
    cursor: move; touch-action: none;
}
#${UI_ID} .head .title {
    font-size: ${Math.round(10*sc)}px; font-weight: 600; color: ${C.title}; letter-spacing: 0.5px;
}
#${UI_ID} .head .acts { display: flex; gap: ${Math.round(6*sc)}px; align-items: center; }
#${UI_ID} .head .acts span {
    cursor: pointer; opacity: 0.5; font-size: ${Math.round(12*sc)}px; line-height: 1;
    transition: opacity 0.15s, transform 0.15s;
}
#${UI_ID} .head .acts span:hover { opacity: 1; transform: scale(1.15); }

#${UI_ID} .body { padding: ${Math.round(6*sc)}px ${Math.round(8*sc)}px; display: flex; flex-direction: column; gap: ${Math.round(5*sc)}px; }

#${UI_ID} .story-box {
    background: ${C.boxBg};
    border-left: ${Math.round(1.5*sc)}px solid ${C.boxBorder};
    border-radius: 0 ${Math.round(4*sc)}px ${Math.round(4*sc)}px 0;
    padding: ${Math.round(3*sc)}px ${Math.round(6*sc)}px;
    display: flex; align-items: baseline; gap: ${Math.round(4*sc)}px;
}
#${UI_ID} .story-box .tag {     font-size: ${Math.round(8*sc)}px; color: ${C.storyTag}; flex-shrink: 0; font-weight: 600;     background: ${C.tagBg}; padding: ${Math.round(1*sc)}px ${Math.round(4*sc)}px; border-radius: ${Math.round(3*sc)}px; }
#${UI_ID} .story-box .name {
    font-size: ${Math.round(10*sc)}px; color: ${C.storyName}; font-weight: 600;
    word-break: break-all; line-height: 1.25;
}

#${UI_ID} .btns { display: flex; flex-direction: column; gap: ${Math.round(3*sc)}px; }
#${UI_ID} .btns .row { display: flex; gap: ${Math.round(3*sc)}px; }
#${UI_ID} .btn {
    flex: 1; min-width: 0;
    background: ${C.btnBg};
    border: 1px solid ${C.btnBorder};
    color: ${C.text}; border-radius: ${Math.round(6*sc)}px; cursor: pointer;
    font-size: ${Math.round(10*sc)}px; font-weight: 500; line-height: 1.2;
    padding: ${Math.round(4*sc)}px ${Math.round(4*sc)}px;
    white-space: normal; word-break: break-word;
    transition: all 0.18s ease;
    display: flex; align-items: center; gap: ${Math.round(3*sc)}px;
    justify-content: center;
    backdrop-filter: blur(4px); -webkit-backdrop-filter: blur(4px);
}
#${UI_ID} .btn .bi { flex-shrink: 0; font-size: ${Math.round(11*sc)}px; line-height: 1; opacity: 0.75; }
#${UI_ID} .btn .bt { flex: 1; text-align: center; line-height: 1.2; }
#${UI_ID} .btn:hover {
    background: ${C.btnHoverBg}; border-color: ${C.btnHoverBorder}; color: ${C.btnHoverText};
}
#${UI_ID} .btn.danger { color: ${C.dangerText}; background: ${C.dangerBg}; border-color: ${C.dangerBorder}; }
#${UI_ID} .btn.danger:hover { background: ${C.dangerHoverBg}; color: ${C.dangerHoverText}; }
#${UI_ID} .btn.locked { background: ${C.lockedBg}; border-color: ${C.lockedBorder}; color: ${C.lockedText}; }
#${UI_ID} .btn:disabled { opacity: 0.4; cursor: not-allowed; }
#${UI_ID} .btn-full { width: 100%; }

#${UI_ID} .fold {
    display: flex; align-items: center; justify-content: center; gap: ${Math.round(4*sc)}px;
    padding: ${Math.round(3*sc)}px; margin-top: ${Math.round(1*sc)}px;
    border-top: 1px solid ${C.border};
    color: ${C.foldText}; font-size: ${Math.round(9*sc)}px; cursor: pointer;
    transition: color 0.15s, background 0.15s;
}
#${UI_ID} .fold:hover { color: ${C.foldHover}; background: ${C.foldHoverBg}; }
#${UI_ID} .fold .arrow { transition: transform 0.2s; }
#${UI_ID} .fold.open .arrow { transform: rotate(180deg); }
#${UI_ID} .extra { max-height: 0; overflow: hidden; transition: max-height 0.25s ease; }
#${UI_ID} .extra.open { max-height: ${Math.round(250*sc)}px; }
#${UI_ID} .extra-inner {
    padding: ${Math.round(5*sc)}px ${Math.round(8*sc)}px ${Math.round(6*sc)}px;
    display: flex; flex-direction: column; gap: ${Math.round(4*sc)}px;
    border-top: 1px solid ${C.border};
}
#${UI_ID} .grid { display: grid; grid-template-columns: 1fr 1fr; gap: ${Math.round(3*sc)}px; }
#${UI_ID} .cell {
    background: ${C.cellBg}; border-radius: ${Math.round(6*sc)}px;
    padding: ${Math.round(3*sc)}px ${Math.round(5*sc)}px;
    display: flex; flex-direction: column; gap: ${Math.round(1*sc)}px;
}
#${UI_ID} .cell .k { font-size: ${Math.round(8*sc)}px; color: ${C.cellK}; }
#${UI_ID} .cell .v { font-size: ${Math.round(10*sc)}px; font-weight: 600; }
#${UI_ID} .cell .v.y { color: ${C.valY}; } #${UI_ID} .cell .v.g { color: ${C.valG}; }
#${UI_ID} .cell .v.o { color: ${C.valO}; } #${UI_ID} .cell .v.r { color: ${C.valR}; } #${UI_ID} .cell .v.d { color: ${C.valD}; }
#${UI_ID} .jump { display: flex; flex-direction: column; gap: ${Math.round(3*sc)}px; }
#${UI_ID} .jump .pick { display: flex; gap: ${Math.round(3*sc)}px; align-items: center; }
#${UI_ID} .jump select {
    flex: 1; min-width: 0;
    background: ${C.selectBg}; border: 1px solid ${C.selectBorder};
    color: ${C.text}; font-size: ${Math.round(9*sc)}px; padding: ${Math.round(3*sc)}px ${Math.round(4*sc)}px;
    border-radius: ${Math.round(4*sc)}px; cursor: pointer;
    position: relative; z-index: 2; pointer-events: auto; touch-action: auto;
}
#${UI_ID} .jump select option { background: ${C.selectBg}; color: ${C.text}; }
#${UI_ID} .jump label {
    display: flex; align-items: center; gap: ${Math.round(2*sc)}px;
    font-size: ${Math.round(8*sc)}px; color: ${C.labelText}; white-space: nowrap; cursor: pointer;
}
#${UI_ID} .jump label input { width: ${Math.round(10*sc)}px; height: ${Math.round(10*sc)}px; margin: 0; accent-color: ${C.title}; }

/* 自定义章节跳转弹窗（复用飞讯像素居中 + 顶部拖动 + 独立复位胶囊，彻底规避窄屏/主题偏移与手机端 select 劫持） */
#wuwa-story-jump-backdrop {
    position: fixed !important; top: 0 !important; left: 0 !important;
    width: 100vw !important; height: 100vh !important;
    display: block !important; z-index: 10001 !important;
    background: rgba(0, 0, 0, 0.45) !important;
    backdrop-filter: blur(5px); -webkit-backdrop-filter: blur(5px);
}
#wuwa-story-jump-card {
    position: fixed !important; z-index: 10002 !important;
    width: min(360px, 92vw); max-height: 82vh;
    margin: 0 !important; right: auto !important; bottom: auto !important; transform: none !important;
    background: ${C.modalBg}; color: ${C.text};
    border: 1px solid ${C.border}; border-radius: 12px;
    box-shadow: 0 12px 36px rgba(0, 0, 0, 0.45);
    display: flex; flex-direction: column; overflow: hidden;
    font-family: 'Segoe UI', 'Microsoft YaHei', sans-serif;
    box-sizing: border-box;
}
#wuwa-story-jump-card.jm-dragging { transition: none !important; user-select: none; }
#wuwa-story-jump-card.jm-snapping { transition: left 0.22s ease, top 0.22s ease; }
#wuwa-story-jump-card .jm-head {
    display: flex; align-items: center; justify-content: space-between;
    padding: 11px 14px; background: ${C.headBg}; border-bottom: 1px solid ${C.border};
    cursor: grab; touch-action: none; user-select: none; flex-shrink: 0;
}
#wuwa-story-jump-card .jm-head:active { cursor: grabbing; }
#wuwa-story-jump-card .jm-title { font-size: 14px; font-weight: 700; color: ${C.title}; }
#wuwa-story-jump-card .jm-close {
    cursor: pointer; font-size: 16px; line-height: 1; padding: 2px 6px;
    color: ${C.labelText}; opacity: 0.8;
}
#wuwa-story-jump-card .jm-close:hover { opacity: 1; color: ${C.dangerText}; }
#wuwa-story-jump-card .jm-body {
    flex: 1; overflow-y: auto; padding: 10px 12px;
    display: flex; flex-direction: column; gap: 10px;
    -webkit-overflow-scrolling: touch;
}
#wuwa-story-jump-card .jm-hint-card {
    background: ${C.boxBg}; border: 1px solid ${C.border};
    border-left: 3px solid ${C.boxBorder}; border-radius: 7px;
    padding: 8px 10px; display: flex; flex-direction: column; gap: 4px;
    font-size: 11.5px; line-height: 1.5; color: ${C.text};
}
#wuwa-story-jump-card .jm-hint-title {
    font-size: 12px; font-weight: 700; color: ${C.title}; margin-bottom: 1px;
}
#wuwa-story-jump-card .jm-hint-item { color: ${C.text}; opacity: 0.92; }
#wuwa-story-jump-card .jm-hint-item b { color: ${C.storyName}; }
#wuwa-story-jump-card .jm-ver-group { display: flex; flex-direction: column; gap: 4px; }
#wuwa-story-jump-card .jm-ver-title {
    font-size: 11px; font-weight: 700; color: ${C.title};
    padding: 2px 6px; letter-spacing: 0.4px;
    border-left: 2px solid ${C.boxBorder};
}
#wuwa-story-jump-card .jm-item {
    display: flex; align-items: center; justify-content: space-between; gap: 8px;
    padding: 8px 10px; border-radius: 7px; cursor: pointer;
    background: ${C.itemBg}; border: 1px solid transparent;
    font-size: 12.5px; line-height: 1.35; transition: background 0.15s, border-color 0.15s;
}
#wuwa-story-jump-card .jm-item:hover { background: ${C.itemHover}; }
#wuwa-story-jump-card .jm-item.selected {
    background: ${C.itemActiveBg}; border-color: ${C.boxBorder}; font-weight: 600;
}
#wuwa-story-jump-card .jm-item-main { flex: 1; min-width: 0; word-break: break-word; }
#wuwa-story-jump-card .jm-item-p { color: ${C.title}; font-weight: 700; margin-right: 5px; font-size: 11.5px; }
#wuwa-story-jump-card .jm-cur-tag {
    flex-shrink: 0; font-size: 10px; padding: 1px 6px; border-radius: 99px;
    background: ${C.tagBg}; color: ${C.storyTag}; font-weight: 600;
}
#wuwa-story-jump-card .jm-foot {
    padding: 10px 14px; border-top: 1px solid ${C.border}; background: ${C.headBg};
    display: flex; flex-direction: column; gap: 8px; flex-shrink: 0;
}
#wuwa-story-jump-card .jm-ps-opt {
    display: flex; align-items: center; gap: 6px; font-size: 12px; color: ${C.text}; cursor: pointer;
}
#wuwa-story-jump-card .jm-ps-opt input { width: 14px; height: 14px; margin: 0; accent-color: ${C.title}; }
#wuwa-story-jump-card .jm-actions { display: flex; justify-content: flex-end; gap: 8px; }
#wuwa-story-jump-card .jm-btn {
    padding: 7px 14px; border-radius: 7px; font-size: 12.5px; font-weight: 600; cursor: pointer;
    border: 1px solid ${C.btnBorder}; background: ${C.btnBg}; color: ${C.text};
}
#wuwa-story-jump-card .jm-btn.primary {
    background: ${C.title}; color: #fff; border-color: transparent;
}
#wuwa-story-jump-card .jm-btn:disabled { opacity: 0.45; cursor: not-allowed; }
#wuwa-story-jump-reset-pill {
    position: fixed !important; z-index: 10003 !important;
    display: none !important; visibility: visible !important; opacity: 1 !important;
    align-items: center !important; justify-content: center !important; gap: 6px !important;
    padding: 7px 15px !important; margin: 0 !important;
    width: auto !important; height: auto !important; min-width: 0 !important;
    max-width: calc(100vw - 24px) !important;
    border-radius: 999px !important;
    background: rgba(20, 24, 32, 0.88) !important; color: #f7fafc !important;
    border: 1px solid rgba(255, 255, 255, 0.22) !important;
    backdrop-filter: blur(10px) !important; -webkit-backdrop-filter: blur(10px) !important;
    box-shadow: 0 4px 16px rgba(0, 0, 0, 0.35) !important;
    font-size: 12px !important; line-height: 1.2 !important; font-weight: 500 !important;
    white-space: nowrap !important; font-family: 'Segoe UI', 'Microsoft YaHei', sans-serif !important;
    cursor: pointer !important; user-select: none !important; pointer-events: auto !important;
    transform: none !important; box-sizing: border-box !important;
}
#wuwa-story-jump-reset-pill:hover { background: rgba(74, 158, 255, 0.94) !important; color: #fff !important; }
#wuwa-story-jump-reset-pill.jm-reset-show { display: inline-flex !important; }
`;
}

let isLogicUpdating = false;
let isPersisting = false;  // 心跳落盘防重入：避免每秒重复写、避免与 AI 变量更新打架
let _lastUiData = null;  // 缓存最近 UI 数据，大小切换时复用

// 创建/更新 UI；data 为 null 时仅初始化骨架
// ★ 沿用“创建一次 + 只更新字段”模式，心跳循环只更新字段不重建 DOM
// 大小切换请用 rebuildStoryUI()
function createOrUpdateUI(data) {
    if ($(`#${UI_ID}`).length === 0) {
        const sc = UI_SIZE_MODE === 'large' ? 1.5 : 1;
        $('head').append(`<style id="style_${UI_ID}">${buildUiStyles(sc)}</style>`);
        const sizeIcon = UI_SIZE_MODE === 'large' ? '📏' : '📐';
        const sizeTitle = UI_SIZE_MODE === 'large' ? '切换为小模式' : '切换为大模式 (1.5x)';
        const posStyle = UI_POS.left
            ? `top:${UI_POS.top};left:${UI_POS.left};right:auto;`
            : `top:${UI_POS.top};right:${UI_POS.right};`;
        const extraOpen = UI_EXTRA_EXPANDED ? ' open' : '';

        const html = `
        <div id="${UI_ID}" style="${posStyle}">
            <div class="head">
                <span class="title">📖 剧情控制台</span>
                <span class="acts">
                    <span id="btn-dark-toggle" title="${UI_DARK_MODE ? '切换为浅色模式' : '切换为深色模式'}">${UI_DARK_MODE ? '🌙' : '☀️'}</span>
                    <span id="btn-size-toggle" title="${sizeTitle}">${sizeIcon}</span>
                    <span id="btn-ui-close" title="关闭">✕</span>
                </span>
            </div>
            <div class="body">
                <div class="story-box"><span class="tag">当前</span><span class="name" id="ui-story-title">加载中...</span></div>
                <div class="btns">
                    <div class="row">
                        <button class="btn" id="btn-advance" title="按顺序推进到下一个章节或后日谈"><span class="bi">▶</span><span class="bt">推进至<br>下一章节</span></button>
                        <button class="btn" id="btn-toggle-ps" title="在当前章节的主线与后日谈日常模式之间切换"><span class="bi">🔁</span><span class="bt" id="btn-toggle-ps-text">强制进入<br>后日谈</span></button>
                    </div>
                    <button class="btn btn-full" id="btn-jump-open" title="打开章节列表，自由跳转到任意版本章节">🚀 选择章节跳转</button>
                    <button class="btn danger btn-full" id="btn-reset" style="display:none;" title="撤回刚才尚未发送消息前的剧情操作">↺ 撤销上次操作</button>
                </div>
            </div>
            <div class="fold${extraOpen}" id="btn-toggle-extra"><span>状态详情</span><span class="arrow">▾</span></div>
            <div class="extra${extraOpen}" id="extra-panel">
                <div class="extra-inner">
                    <div class="grid">
                        <div class="cell"><span class="k">当前楼层</span><span class="v" id="ui-depth">--</span></div>
                        <div class="cell"><span class="k">当前模式</span><span class="v d" id="ui-postscript-stat">--</span></div>
                        <div class="cell"><span class="k">过渡锁定</span><span class="v" id="ui-trans-stat">无</span></div>
                        <div class="cell"><span class="k">剧情权重</span><span class="v o" id="ui-weight">--</span></div>
                    </div>
                </div>
            </div>
        </div>`;
        $('body').append(html);

        // 窗口尺寸变更时自动把悬浮窗 clamp 回可视区（照抄双人成行逻辑）
        // 监听主窗口 resize（与飞讯一致）：脚本可能在 iframe，裸 window 监听不到主窗口变化
        const W = window.parent || window;
        $(W).off('resize.storyFloat').on('resize.storyFloat', storyClampFloat);
        try { if (W.visualViewport) { W.visualViewport.removeEventListener('resize', storyClampFloat); W.visualViewport.addEventListener('resize', storyClampFloat); } } catch (e) {}
        // 创建/重建后立即修正一次：位置可能是旧窗口尺寸下的值，且刚创建时没有 resize 事件
        storyClampFloat();

        const $el = $(`#${UI_ID}`);
        let isDragging = false;
        if (typeof $el.draggable === 'function') {
            $el.draggable({
                handle: '.head',
                cancel: '#btn-size-toggle, #btn-ui-close, #btn-dark-toggle, .btn, select, input',
                containment: 'window',
                start: function() { isDragging = true; },
                stop: function(event, ui) {
                    UI_POS = { top: ui.position.top + 'px', left: ui.position.left + 'px', right: 'auto' };
                    isDragging = false;
                }
            });
        }

        $('#btn-ui-close').on('click', function(e) {
            if (isDragging) return;
            e.stopPropagation(); e.preventDefault();
            $(`#${UI_ID}`).hide();
            closeStoryJumpModal();
        });
        $('#btn-dark-toggle').on('click', async function(e) {
            if (isDragging) return;
            e.stopPropagation(); e.preventDefault();
            UI_DARK_MODE = !UI_DARK_MODE;
            await saveUiDarkMode();
            // 销毁重建以应用新配色
            closeStoryJumpModal();
            $(`#${UI_ID}`).remove();
            $(`#style_${UI_ID}`).remove();
            createOrUpdateUI(_lastUiData);
            if (typeof toastr !== 'undefined') {
                toastr.info(UI_DARK_MODE ? '已切换为深色模式' : '已切换为浅色模式');
            }
        });
        $('#btn-size-toggle').on('click', function(e) {
            if (isDragging) return;
            e.stopPropagation(); e.preventDefault();
            rebuildStoryUI();
            if (typeof toastr !== 'undefined') {
                toastr.info(UI_SIZE_MODE === 'large' ? '已切换为大模式 (1.5x)' : '已切换为小模式');
            }
        });
        $('#btn-toggle-extra').on('click', function(e) {
            if (isDragging) return;
            e.stopPropagation(); e.preventDefault();
            UI_EXTRA_EXPANDED = !UI_EXTRA_EXPANDED;
            $('#extra-panel').toggleClass('open', UI_EXTRA_EXPANDED);
            $('#btn-toggle-extra').toggleClass('open', UI_EXTRA_EXPANDED);
        });

        $('#btn-advance').on('click', () => manualAction({ 推进剧情: true }));
        $('#btn-toggle-ps').on('click', () => {
             const isPS = _lastUiData && _lastUiData.是否为后日谈 === 'true';
             manualAction({ 修改后日谈模式为: !isPS });
        });
        $('#btn-jump-open').on('click', () => openStoryJumpModal());
        $('#btn-reset').on('click', () => manualAction({ 重置状态: true }));
    }

    // 获取当前楼层用于 UI 判断
    const currentDepth = typeof getLastMessageId === 'function' ? getLastMessageId() : 0;
    const isZeroDepth = currentDepth <= 0;

    if (data) { _lastUiData = data;
        const isPSNow = data.是否为后日谈 === 'true';
        $('#ui-story-title').text(data.剧情显示 || '初始化中...');
        $('#ui-postscript-stat').text(isPSNow ? '后日谈' : '主线').toggleClass('d', !isPSNow).toggleClass('g', isPSNow);
        $('#btn-toggle-ps-text').html(isPSNow ? '强制退出<br>后日谈' : '强制进入<br>后日谈');
        $('#ui-weight').text(data.剧情权重 !== undefined ? data.剧情权重 : '--');

        const isLocked = !!data._trans_prompt;
        const $trans = $('#ui-trans-stat');

        if (isZeroDepth) {
             $trans.text('首层禁用').removeClass('g d').addClass('o');
             $('#btn-advance, #btn-toggle-ps, #btn-jump-open, #btn-reset').prop('disabled', true);
             $('#btn-reset').hide();
        } else if (isLocked) {
             $trans.text('已锁定 T:' + data._trans_depth).removeClass('o d').addClass('g');
             $('#btn-advance, #btn-toggle-ps, #btn-jump-open').prop('disabled', true);
             $('#btn-reset').prop('disabled', false).removeClass('danger').addClass('locked').html('↺ 撤销并解除锁定').show();
        } else {
             $trans.text('无').removeClass('g o').addClass('d');
             $('#btn-advance, #btn-toggle-ps, #btn-jump-open').prop('disabled', false);
             $('#btn-reset').prop('disabled', true).removeClass('locked').addClass('danger').html('↺ 撤销上次操作').hide();
        }
    }

    $('#ui-depth').text(currentDepth);
}

// ===== 章节跳转弹窗：复用飞讯同款像素居中 + 顶部拖动 + 独立复位胶囊 + 剧情选择须知 =====
let _jmCustomPos = null;
let _jmResizeHandler = null;

function _jmViewport() {
    const W = window.parent || window;
    try {
        const vv = W.visualViewport;
        if (vv && vv.width) {
            return {
                w: Math.round(vv.width),
                h: Math.round(vv.height),
                offX: Math.round(vv.offsetLeft || 0),
                offY: Math.round(vv.offsetTop || 0)
            };
        }
    } catch (e) {}
    return { w: W.innerWidth, h: W.innerHeight, offX: 0, offY: 0 };
}

function _jmLoadPos() {
    try {
        const g = typeof getVariables === 'function' ? getVariables({ type: 'global' }) : null;
        const p = g && g.wuwa_story_jump_pos;
        if (p && typeof p.left === 'number' && typeof p.top === 'number' && !isNaN(p.left) && !isNaN(p.top)) {
            _jmCustomPos = { left: Math.round(p.left), top: Math.round(p.top) };
            return _jmCustomPos;
        }
    } catch (e) {}
    _jmCustomPos = null;
    return null;
}

function _jmSavePos(pos) {
    _jmCustomPos = pos ? { left: Math.round(pos.left), top: Math.round(pos.top) } : null;
    try {
        if (typeof insertOrAssignVariables === 'function') {
            insertOrAssignVariables({ wuwa_story_jump_pos: _jmCustomPos }, { type: 'global' });
        }
    } catch (e) {}
}

function _jmCardSize($card) {
    const vp = _jmViewport();
    const w = ($card && $card.length && $card.outerWidth() > 0)
        ? Math.round($card.outerWidth())
        : Math.min(360, Math.round(vp.w * 0.92));
    const h = ($card && $card.length && $card.outerHeight() > 0)
        ? Math.round($card.outerHeight())
        : Math.round(vp.h * 0.78);
    return { w, h, vp };
}

function _jmDefaultPos($card) {
    const { w, h, vp } = _jmCardSize($card);
    return {
        left: Math.max(vp.offX, Math.round(vp.offX + (vp.w - w) / 2)),
        top: Math.max(vp.offY + 8, Math.round(vp.offY + (vp.h - h) / 2))
    };
}

function _jmClampPos(left, top, $card) {
    const { w, vp } = _jmCardSize($card);
    const keepX = Math.min(80, Math.max(48, Math.round(w * 0.25)));
    const minLeft = vp.offX - (w - keepX);
    const maxLeft = vp.offX + vp.w - keepX;
    const minTop = vp.offY;
    const maxTop = Math.max(vp.offY, vp.offY + vp.h - 48);
    return {
        left: Math.round(Math.max(minLeft, Math.min(left, maxLeft))),
        top: Math.round(Math.max(minTop, Math.min(top, maxTop)))
    };
}

function _jmPositionResetPill() {
    const $pill = $('#wuwa-story-jump-reset-pill');
    if (!$pill.length || !$pill.hasClass('jm-reset-show')) return;
    const vp = _jmViewport();
    const pw = Math.round($pill.outerWidth()) || 120;
    const ph = Math.round($pill.outerHeight()) || 30;
    const left = Math.max(8, Math.round(vp.offX + (vp.w - pw) / 2));
    const top = Math.max(8, Math.round(vp.offY + vp.h - ph - 16));
    $pill.css({ left: `${left}px`, top: `${top}px`, right: 'auto', bottom: 'auto' });
}

function _jmSyncResetPill(forceHide) {
    const $pill = $('#wuwa-story-jump-reset-pill');
    const $card = $('#wuwa-story-jump-card');
    if (!$pill.length) return;
    if (!forceHide && _jmCustomPos && $card.length && $card.is(':visible')) {
        $pill.addClass('jm-reset-show');
        _jmPositionResetPill();
    } else {
        $pill.removeClass('jm-reset-show');
    }
}

function _jmApplyPos(opt) {
    const $card = $('#wuwa-story-jump-card');
    if (!$card.length) return;
    if (opt && opt.reload) _jmLoadPos();
    let target;
    if (_jmCustomPos) {
        target = _jmClampPos(_jmCustomPos.left, _jmCustomPos.top, $card);
        if (target.left !== _jmCustomPos.left || target.top !== _jmCustomPos.top) {
            _jmSavePos(target);
        }
    } else {
        target = _jmDefaultPos($card);
    }
    $card.css({ left: `${target.left}px`, top: `${target.top}px`, right: 'auto', bottom: 'auto', margin: '0' });
    _jmSyncResetPill();
}

function _jmResetPos(animate) {
    const $card = $('#wuwa-story-jump-card');
    _jmSavePos(null);
    if (!$card.length) return;
    const def = _jmDefaultPos($card);
    if (animate) {
        $card.addClass('jm-snapping');
        $card.css({ left: `${def.left}px`, top: `${def.top}px`, right: 'auto', bottom: 'auto', margin: '0' });
        setTimeout(() => { $card.removeClass('jm-snapping'); }, 240);
    } else {
        $card.css({ left: `${def.left}px`, top: `${def.top}px`, right: 'auto', bottom: 'auto', margin: '0' });
    }
    _jmSyncResetPill(true);
}

function closeStoryJumpModal() {
    const W = window.parent || window;
    $(W.document).off('.jmDrag');
    $(W).off('resize.jmResize');
    try { if (W.visualViewport && _jmResizeHandler) W.visualViewport.removeEventListener('resize', _jmResizeHandler); } catch (e) {}
    _jmResizeHandler = null;
    $('#wuwa-story-jump-backdrop, #wuwa-story-jump-card, #wuwa-story-jump-reset-pill').remove();
}

function openStoryJumpModal() {
    closeStoryJumpModal();
    if (!STORY_MAP || STORY_MAP.length === 0) {
        if (typeof toastr !== 'undefined') toastr.warning('剧情章节目录尚未加载，请稍后重试。');
        return;
    }
    const curState = (_lastUiData && _lastUiData._storyState) || { majorVerIdx: 0, partIdx: 0, isPostScript: false };
    let selectedV = typeof curState.majorVerIdx === 'number' ? curState.majorVerIdx : 0;
    let selectedP = typeof curState.partIdx === 'number' ? curState.partIdx : 0;

    let groupsHtml = '';
    STORY_MAP.forEach((ver, vIdx) => {
        let itemsHtml = '';
        ver.parts.forEach((title, pIdx) => {
            const isCur = vIdx === curState.majorVerIdx && pIdx === curState.partIdx;
            const isSel = vIdx === selectedV && pIdx === selectedP;
            itemsHtml += `
                <div class="jm-item${isSel ? ' selected' : ''}" data-v="${vIdx}" data-p="${pIdx}">
                    <span class="jm-item-main"><span class="jm-item-p">P${pIdx + 1}</span>${title}</span>
                    ${isCur ? '<span class="jm-cur-tag">当前</span>' : ''}
                </div>`;
        });
        groupsHtml += `
            <div class="jm-ver-group">
                <div class="jm-ver-title">v${ver.version}</div>
                ${itemsHtml}
            </div>`;
    });

    const modalHtml = `
    <div id="wuwa-story-jump-backdrop"></div>
    <div id="wuwa-story-jump-card">
        <div class="jm-head">
            <span class="jm-title">🚀 选择目标章节跳转</span>
            <span class="jm-close" id="jm-btn-close" title="关闭">✕</span>
        </div>
        <div class="jm-body" id="jm-list">
            <div class="jm-hint-card">
                <div class="jm-hint-title">◈ 剧情选择须知</div>
                <div class="jm-hint-item"><b>1.</b> 尽量选择大版本<b>最结尾</b>的部分作为后日谈（例如 v3.1 应选「日光落处 (下)」），否则会提前触发梗概词条；若执意选中间版本的后日谈，请到世界书控制手动关掉梗概词条。</div>
                <div class="jm-hint-item"><b>2.</b> 从最新剧情后日谈开始时<b>达妮娅生死不明（悲）</b>，只能手动准备救她；想直接和达妮娅互动，可以选「v3.3 Part 4 春风祝颂你的旅途」的后日谈。</div>
            </div>
            ${groupsHtml}
        </div>
        <div class="jm-foot">
            <label class="jm-ps-opt">
                <input type="checkbox" id="jm-chk-ps" />
                <span>跳转后直接进入该章节的后日谈（日常模式）</span>
            </label>
            <div class="jm-actions">
                <button type="button" class="jm-btn" id="jm-btn-cancel">取消</button>
                <button type="button" class="jm-btn primary" id="jm-btn-confirm">确认跳转</button>
            </div>
        </div>
    </div>
    <div id="wuwa-story-jump-reset-pill" role="button" tabindex="0" title="将弹窗恢复到屏幕正中">↺ 恢复默认位置</div>`;

    $('body').append(modalHtml);
    const $card = $('#wuwa-story-jump-card');
    const W = window.parent || window;

    // 像素居中（或恢复上次拖动位置并夹紧）
    _jmApplyPos({ reload: true });

    // 自动滚到当前选中章节
    try {
        const selEl = $card.find('.jm-item.selected')[0];
        if (selEl && typeof selEl.scrollIntoView === 'function') selEl.scrollIntoView({ block: 'center' });
    } catch (e) {}

    // 绑定顶部栏拖动 + 双击复位（与飞讯同款）
    let lastTapTime = 0;
    $card.find('.jm-head').off('.jmDrag')
        .on('mousedown.jmDrag touchstart.jmDrag', (ev) => {
            if ($(ev.target).closest('.jm-close').length) return;
            const isTouch = ev.type === 'touchstart';
            if (!isTouch && ev.button !== 0) return;
            const pt = isTouch ? (ev.originalEvent.touches && ev.originalEvent.touches[0]) : ev;
            if (!pt) return;

            const rect = $card[0].getBoundingClientRect();
            const originLeft = Math.round(rect.left);
            const originTop = Math.round(rect.top);
            const startX = pt.clientX;
            const startY = pt.clientY;
            let moved = false;
            let curLeft = originLeft;
            let curTop = originTop;

            const onMove = (mev) => {
                const mpt = mev.type === 'touchmove'
                    ? (mev.originalEvent.touches && mev.originalEvent.touches[0])
                    : mev;
                if (!mpt) return;
                const dx = mpt.clientX - startX;
                const dy = mpt.clientY - startY;
                if (!moved && (Math.abs(dx) > 4 || Math.abs(dy) > 4)) {
                    moved = true;
                    $card.removeClass('jm-snapping').addClass('jm-dragging');
                }
                if (!moved) return;
                if (mev.cancelable) mev.preventDefault();
                const clamped = _jmClampPos(originLeft + dx, originTop + dy, $card);
                curLeft = clamped.left;
                curTop = clamped.top;
                $card.css({ left: `${curLeft}px`, top: `${curTop}px`, right: 'auto', bottom: 'auto', margin: '0' });
            };

            const onEnd = () => {
                $(W.document).off('.jmDrag');
                $card.removeClass('jm-dragging');
                if (moved) {
                    _jmSavePos({ left: curLeft, top: curTop });
                    _jmSyncResetPill();
                } else if (isTouch) {
                    const now = Date.now();
                    if (now - lastTapTime < 320) {
                        lastTapTime = 0;
                        if (_jmCustomPos) _jmResetPos(true);
                    } else {
                        lastTapTime = now;
                    }
                }
            };

            $(W.document)
                .on('mousemove.jmDrag touchmove.jmDrag', onMove)
                .on('mouseup.jmDrag touchend.jmDrag touchcancel.jmDrag', onEnd);
        })
        .on('dblclick.jmDrag', (ev) => {
            if ($(ev.target).closest('.jm-close').length) return;
            if (_jmCustomPos) _jmResetPos(true);
        });

    // 视口变化时自动重算居中/夹紧与复位胶囊位置
    _jmResizeHandler = () => { _jmApplyPos(); };
    $(W).on('resize.jmResize', _jmResizeHandler);
    try { if (W.visualViewport) W.visualViewport.addEventListener('resize', _jmResizeHandler); } catch (e) {}

    $card.on('click', '.jm-item', function() {
        $card.find('.jm-item').removeClass('selected');
        $(this).addClass('selected');
        selectedV = parseInt($(this).attr('data-v'), 10);
        selectedP = parseInt($(this).attr('data-p'), 10);
    });
    $('#wuwa-story-jump-backdrop, #jm-btn-close, #jm-btn-cancel').on('click', () => closeStoryJumpModal());
    $('#wuwa-story-jump-reset-pill').on('click', (e) => {
        e.stopPropagation();
        _jmResetPos(true);
    });
    $('#jm-btn-confirm').on('click', () => {
        const isPS = $('#jm-chk-ps').is(':checked');
        closeStoryJumpModal();
        manualAction({ 跳转版本_选项: { v: selectedV, p: selectedP, ps: isPS } });
    });
}

// 大小切换：销毁旧 DOM 并重新创建（位置/展开状态从全局变量恢复）
function rebuildStoryUI() {
    UI_SIZE_MODE = UI_SIZE_MODE === 'large' ? 'small' : 'large';
    saveUiSizeMode();
    closeStoryJumpModal();
    $(`#${UI_ID}`).remove();
    $(`#style_${UI_ID}`).remove();
    // 用缓存数据直接填充，避免切换时显示“加载中”和重新拉取
    createOrUpdateUI(_lastUiData);
}

async function manualAction(commandObj) {
    if (isLogicUpdating) return;
    isLogicUpdating = true;

    try {
        const mvuData = await Mvu.getMvuData({ type: 'message', message_id: -1 });
        if (!mvuData.stat_data) mvuData.stat_data = {};
        const stat = mvuData.stat_data;
        const currentDepth = typeof getLastMessageId === 'function' ? getLastMessageId() : 0;

        // 首层保护
        if (currentDepth <= 0) {
            if (typeof toastr !== 'undefined') toastr.warning("开局首层无法操作剧情，请先开始对话。");
            isLogicUpdating = false;
            return;
        }

        // --- 撤销/重置逻辑 (深度暴力回滚) ---
        if (commandObj.重置状态 === true) {
            if (stat._backupContext) {
                // 1. 回滚章节索引
                stat._storyState = _.cloneDeep(stat._backupContext.storyState);
                
                // 2. 回滚文本变量 (强制覆盖)
                stat.当前演绎事件 = stat._backupContext.currentEvent || '无';
                stat.当前演绎事件节点 = stat._backupContext.currentNode || '无';
                stat.已完成的上一个事件 = stat._backupContext.prevEvent || '无';
                stat.已完成的上一个事件节点 = stat._backupContext.prevNode || '无';
                stat.即将进行的下一个事件节点 = stat._backupContext.nextNode || '无';
                stat.章节终止条件 = stat._backupContext.termCondition || '无';
                
                // 3. 清理标记
                stat._trans_prompt = null;
                stat._trans_depth = null;
                stat._backupContext = null;
                
                // 4. 重算并同步
                const newData = calculateStoryLogic(stat);
                mvuData.stat_data = newData;
                
                syncInjections(newData);
                await Mvu.replaceMvuData(mvuData, { type: 'message', message_id: -1 });
                createOrUpdateUI(newData);
                if (typeof toastr !== 'undefined') toastr.success("已完全回滚至操作前状态。");
            } else {
                if (typeof toastr !== 'undefined') toastr.warning("没有可撤销的备份状态。");
            }
            isLogicUpdating = false;
            return;
        }

        // --- 防连点 ---
        if (stat._trans_prompt) {
            if (typeof toastr !== 'undefined') toastr.error("当前处于过渡状态，请先发送消息或点击撤销按钮。");
            isLogicUpdating = false;
            return;
        }

        // === 核心：深度备份 ===
        stat._backupContext = {
            storyState: _.cloneDeep(stat._storyState || { majorVerIdx: 0, partIdx: 0, isPostScript: false }),
            currentEvent: stat.当前演绎事件,
            currentNode: stat.当前演绎事件节点,
            prevEvent: stat.已完成的上一个事件,
            prevNode: stat.已完成的上一个事件节点,
            nextNode: stat.即将进行的下一个事件节点,
            termCondition: stat.章节终止条件 
        };

        const oldTitle = getStoryDisplayString(
            stat._backupContext.storyState.majorVerIdx, 
            stat._backupContext.storyState.partIdx, 
            stat._backupContext.storyState.isPostScript
        );

        // --- 1. 推进剧情 ---
        if (commandObj.推进剧情 === true) {
            // 手动模拟计算下一个章节标题，确保精准（新语义）
            let nextMajor = stat._storyState.majorVerIdx;
            let nextPart = stat._storyState.partIdx;
            let nextPS = stat._storyState.isPostScript;

            const currentVerData = STORY_MAP[nextMajor];
            if (currentVerData) {
                const totalParts = currentVerData.parts.length;
                if (nextPS) {
                    // 后日谈推进
                    if (nextPart >= totalParts - 1) {
                        // 最后一个 Part 的后日谈 → 跳版本
                        nextPS = false;
                        nextMajor += 1;
                        nextPart = 0;
                        if (nextMajor >= STORY_MAP.length) {
                            nextMajor = STORY_MAP.length - 1;
                            nextPS = true;
                            if (typeof toastr !== 'undefined') toastr.warning("已是最终版本后日谈，无法推进。");
                        }
                    } else {
                        // 非最后 Part 的后日谈 → 下一个 Part，退出后日谈
                        nextPS = false;
                        nextPart += 1;
                    }
                } else if (nextPart >= totalParts - 1) {
                    // 非后日谈，最后 Part → 进入后日谈
                    nextPS = true;
                } else {
                    // 正常推进
                    nextPart += 1;
                }
            }
            
            const newTitle = getStoryDisplayString(nextMajor, nextPart, nextPS);

            stat._trans_depth = currentDepth;
            stat._trans_prompt = `【剧情推进指示】\n上一章节（刚刚结束）：${oldTitle}\n当前章节（即将开始）：${newTitle}\n\n检测到剧情刚刚发生推进。请基于“上一章节”的结尾与“当前章节”的初始背景，撰写一段流畅自然的过渡剧情，为新篇章进行铺垫，防止剧情割裂。`;
            
            // ★ 新增：重置终止条件
            stat.章节终止条件 = "（系统指令：剧情已进入新篇章，旧终止条件已失效。请根据当前新章节的剧情走向，在此处重新填写一个合理的章节终止条件）";
        }

        // --- 2. 跳转版本 (UI触发) ---
        if (commandObj.跳转版本_选项 || commandObj.跳转版本) {
            // 预计算新标题
            const tempStat = _.cloneDeep(stat);
            if (!tempStat.指令) tempStat.指令 = {};
            if (commandObj.跳转版本_选项) {
                tempStat.指令.跳转版本_选项 = commandObj.跳转版本_选项;
            } else {
                tempStat.指令.跳转版本 = commandObj.跳转版本;
                tempStat.指令.修改后日谈模式为 = false;
            }
            
            const tempResult = calculateStoryLogic(tempStat);
            const targetTitleFull = tempResult.剧情显示;

            stat._trans_depth = currentDepth;
            stat._trans_prompt = `【剧情跳转指示 (UI触发)】\n原定剧情线：${oldTitle}\n跳转目标剧情：${targetTitleFull}\n\n用户已通过控制台强制跳转了时间线/版本。请忽略原有的线性发展，直接根据“跳转目标剧情”的完整设定（包括时间点、事件阶段），以合理的叙事手段（如回忆结束、时间跳跃、梦境醒来、或直接转场）将剧情引导至新的篇章，并做好前后设定的软衔接。`;
            
            // ★ 新增：重置终止条件
            stat.章节终止条件 = "（系统指令：剧情已发生时空跳转，请根据跳转后的新章节内容，在此处重新填写合理的章节终止条件）";
            
            commandObj.修改后日谈模式为 = false; // 已被跳转版本选项接管，此处强防干扰
        }

        // --- 3. 切换后日谈 (UI触发) ---
        if (commandObj.修改后日谈模式为 !== undefined && commandObj.修改后日谈模式为 !== null && !commandObj.跳转版本 && !commandObj.跳转版本_选项) {
             const targetState = commandObj.修改后日谈模式为 === true;
             
             // 预计算新标题 (只是改变PS状态)
             const newTitle = getStoryDisplayString(stat._storyState.majorVerIdx, stat._storyState.partIdx, targetState);

             stat._trans_depth = currentDepth;
             if (targetState) {
                 stat._trans_prompt = `【模式切换指示】\n系统警告：用户强制开启了[后日谈/日常模式]（当前对应章节：${newTitle}）。\n\n请立即停止当前的主线紧张剧情，转而描写一段轻松、日常、或事后的温馨场景。这可能意味着一次突然的转场、时间的快速流逝、或者一场梦境的醒来。`;
             } else {
                 stat._trans_prompt = `【模式切换指示】\n系统警告：用户强制关闭了[后日谈]并返回了主线模式（当前对应章节：${newTitle}）。\n\n请立即结束当前的日常氛围，让紧张、严肃的主线剧情重新介入。`;
             }
        }

        if (!stat.指令) stat.指令 = {};
        Object.assign(stat.指令, commandObj);

        // 执行真实计算
        const newData = calculateStoryLogic(stat);
        mvuData.stat_data = newData;
        
        syncInjections(newData);
        await Mvu.replaceMvuData(mvuData, { type: 'message', message_id: -1 });
        createOrUpdateUI(newData);
        if (typeof toastr !== 'undefined') toastr.success("操作已应用");
    } catch (e) {
        console.error(e);
        if (typeof toastr !== 'undefined') toastr.error("操作失败: " + e.message);
    } finally {
        isLogicUpdating = false;
    }
}

