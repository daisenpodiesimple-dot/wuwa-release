/**
 * @file styles.js
 * @description 剧情控制台悬浮窗（#wuwa-story-ui）与章节跳转弹窗深/浅双色板及逐值缩放样式生成
 */

export const UI_ID = 'wuwa-story-ui';

/**
 * 根据缩放系数（1 小模式 / 1.5 大模式）与深浅色状态生成完整样式表
 * 采用 JS 逐值计算像素尺寸，避免 CSS zoom/transform 造成 jQuery UI draggable 坐标偏移
 * @param {number} sc
 * @param {boolean} isDarkMode
 * @returns {string}
 */
export function buildUiStyles(sc, isDarkMode) {
  const C = isDarkMode
    ? {
        bg: 'rgba(13, 17, 23, 0.92)',
        border: 'rgba(56, 139, 253, 0.28)',
        text: '#c9d1d9',
        title: '#58a6ff',
        storyTag: '#58a6ff',
        storyName: '#f0cc5f',
        boxBg: 'rgba(56, 139, 253, 0.09)',
        boxBorder: 'rgba(88, 166, 255, 0.45)',
        tagBg: 'rgba(88,166,255,0.15)',
        btnBg: 'rgba(88, 166, 255, 0.12)',
        btnBorder: 'rgba(88, 166, 255, 0.2)',
        btnHoverBg: 'rgba(88, 166, 255, 0.24)',
        btnHoverBorder: 'rgba(88, 166, 255, 0.45)',
        btnHoverText: '#fff',
        dangerText: '#ff8b82',
        dangerBg: 'rgba(255, 123, 114, 0.12)',
        dangerBorder: 'rgba(255, 123, 114, 0.22)',
        dangerHoverBg: 'rgba(255, 123, 114, 0.24)',
        dangerHoverText: '#ffb4ad',
        lockedBg: 'rgba(63, 185, 80, 0.14)',
        lockedBorder: 'rgba(63, 185, 80, 0.28)',
        lockedText: '#7ee787',
        foldText: '#9aa4b2',
        foldHover: '#58a6ff',
        foldHoverBg: 'rgba(56,139,253,0.08)',
        cellBg: 'rgba(255, 255, 255, 0.06)',
        cellK: '#9aa4b2',
        valY: '#f0cc5f',
        valG: '#7ee787',
        valO: '#ffa657',
        valR: '#ff7b72',
        valD: '#9aa4b2',
        selectBg: 'rgba(22, 27, 34, 0.96)',
        selectBorder: 'rgba(139,148,158,0.28)',
        labelText: '#9aa4b2',
        headBg: 'rgba(22, 27, 34, 0.96)',
        modalBg: 'rgba(18, 23, 31, 0.97)',
        itemBg: 'rgba(255, 255, 255, 0.04)',
        itemHover: 'rgba(88, 166, 255, 0.14)',
        itemActiveBg: 'rgba(88, 166, 255, 0.22)',
      }
    : {
        bg: 'rgba(245, 247, 250, 0.94)',
        border: 'rgba(56, 139, 253, 0.42)',
        text: '#1e293b',
        title: '#0284c7',
        storyTag: '#0284c7',
        storyName: '#b45309',
        boxBg: 'rgba(56, 139, 253, 0.1)',
        boxBorder: 'rgba(2, 132, 199, 0.5)',
        tagBg: 'rgba(2,132,199,0.15)',
        btnBg: 'rgba(56, 139, 253, 0.12)',
        btnBorder: 'rgba(56, 139, 253, 0.3)',
        btnHoverBg: 'rgba(56, 139, 253, 0.25)',
        btnHoverBorder: 'rgba(56, 139, 253, 0.5)',
        btnHoverText: '#0c4a6e',
        dangerText: '#b91c1c',
        dangerBg: 'rgba(220, 38, 38, 0.1)',
        dangerBorder: 'rgba(220, 38, 38, 0.25)',
        dangerHoverBg: 'rgba(220, 38, 38, 0.2)',
        dangerHoverText: '#7f1d1d',
        lockedBg: 'rgba(5, 150, 105, 0.12)',
        lockedBorder: 'rgba(5, 150, 105, 0.3)',
        lockedText: '#047857',
        foldText: '#475569',
        foldHover: '#0284c7',
        foldHoverBg: 'rgba(56,139,253,0.1)',
        cellBg: 'rgba(15, 23, 42, 0.06)',
        cellK: '#475569',
        valY: '#b45309',
        valG: '#047857',
        valO: '#c2410c',
        valR: '#b91c1c',
        valD: '#475569',
        selectBg: 'rgba(255,255,255,0.96)',
        selectBorder: 'rgba(15,23,42,0.22)',
        labelText: '#475569',
        headBg: 'rgba(255, 255, 255, 0.97)',
        modalBg: 'rgba(248, 250, 252, 0.98)',
        itemBg: 'rgba(15, 23, 42, 0.04)',
        itemHover: 'rgba(56, 139, 253, 0.12)',
        itemActiveBg: 'rgba(56, 139, 253, 0.2)',
      };

  return `
#${UI_ID} {
    position: fixed; width:${Math.round(170 * sc)}px;
    background: ${C.bg};
    backdrop-filter: blur(8px) saturate(1.2);
    -webkit-backdrop-filter: blur(8px) saturate(1.2);
    border: 1px solid ${C.border};
    border-radius: ${Math.round(10 * sc)}px;
    box-shadow: 0 8px 32px rgba(0,0,0,0.35);
    color: ${C.text}; font-family: 'Segoe UI', 'Microsoft YaHei', sans-serif;
    font-size: ${Math.round(11 * sc)}px; line-height: 1.4;
    overflow: hidden; user-select: none; z-index: 10000;
    display: flex; flex-direction: column;
}
#${UI_ID} .head {
    display: flex; align-items: center; justify-content: space-between;
    padding: ${Math.round(4 * sc)}px ${Math.round(8 * sc)}px;
    background: ${C.headBg};
    border-bottom: 1px solid ${C.border};
    cursor: move; touch-action: none;
}
#${UI_ID} .head .title {
    font-size: ${Math.round(10 * sc)}px; font-weight: 600; color: ${C.title}; letter-spacing: 0.5px;
}
#${UI_ID} .head .acts { display: flex; gap: ${Math.round(6 * sc)}px; align-items: center; }
#${UI_ID} .head .acts span {
    cursor: pointer; opacity: 0.5; font-size: ${Math.round(12 * sc)}px; line-height: 1;
    transition: opacity 0.15s, transform 0.15s;
}
#${UI_ID} .head .acts span:hover { opacity: 1; transform: scale(1.15); }

#${UI_ID} .body { padding: ${Math.round(6 * sc)}px ${Math.round(8 * sc)}px; display: flex; flex-direction: column; gap: ${Math.round(5 * sc)}px; }

#${UI_ID} .story-box {
    background: ${C.boxBg};
    border-left: ${Math.round(1.5 * sc)}px solid ${C.boxBorder};
    border-radius: 0 ${Math.round(4 * sc)}px ${Math.round(4 * sc)}px 0;
    padding: ${Math.round(3 * sc)}px ${Math.round(6 * sc)}px;
    display: flex; align-items: baseline; gap: ${Math.round(4 * sc)}px;
}
#${UI_ID} .story-box .tag { font-size: ${Math.round(8 * sc)}px; color: ${C.storyTag}; flex-shrink: 0; font-weight: 600; background: ${C.tagBg}; padding: ${Math.round(1 * sc)}px ${Math.round(4 * sc)}px; border-radius: ${Math.round(3 * sc)}px; }
#${UI_ID} .story-box .name {
    font-size: ${Math.round(10 * sc)}px; color: ${C.storyName}; font-weight: 600;
    word-break: break-all; line-height: 1.25;
}

#${UI_ID} .btns { display: flex; flex-direction: column; gap: ${Math.round(3 * sc)}px; }
#${UI_ID} .btns .row { display: flex; gap: ${Math.round(3 * sc)}px; }
#${UI_ID} .btn {
    flex: 1; min-width: 0;
    background: ${C.btnBg};
    border: 1px solid ${C.btnBorder};
    color: ${C.text}; border-radius: ${Math.round(6 * sc)}px; cursor: pointer;
    font-size: ${Math.round(10 * sc)}px; font-weight: 500; line-height: 1.2;
    padding: ${Math.round(4 * sc)}px ${Math.round(4 * sc)}px;
    white-space: normal; word-break: break-word;
    transition: all 0.18s ease;
    display: flex; align-items: center; gap: ${Math.round(3 * sc)}px;
    justify-content: center;
    backdrop-filter: blur(4px); -webkit-backdrop-filter: blur(4px);
}
#${UI_ID} .btn .bi { flex-shrink: 0; font-size: ${Math.round(11 * sc)}px; line-height: 1; opacity: 0.75; }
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
    display: flex; align-items: center; justify-content: center; gap: ${Math.round(4 * sc)}px;
    padding: ${Math.round(3 * sc)}px; margin-top: ${Math.round(1 * sc)}px;
    border-top: 1px solid ${C.border};
    color: ${C.foldText}; font-size: ${Math.round(9 * sc)}px; cursor: pointer;
    transition: color 0.15s, background 0.15s;
}
#${UI_ID} .fold:hover { color: ${C.foldHover}; background: ${C.foldHoverBg}; }
#${UI_ID} .fold .arrow { transition: transform 0.2s; }
#${UI_ID} .fold.open .arrow { transform: rotate(180deg); }
#${UI_ID} .extra { max-height: 0; overflow: hidden; transition: max-height 0.25s ease; }
#${UI_ID} .extra.open { max-height: ${Math.round(250 * sc)}px; }
#${UI_ID} .extra-inner {
    padding: ${Math.round(5 * sc)}px ${Math.round(8 * sc)}px ${Math.round(6 * sc)}px;
    display: flex; flex-direction: column; gap: ${Math.round(4 * sc)}px;
    border-top: 1px solid ${C.border};
}
#${UI_ID} .grid { display: grid; grid-template-columns: 1fr 1fr; gap: ${Math.round(3 * sc)}px; }
#${UI_ID} .cell {
    background: ${C.cellBg}; border-radius: ${Math.round(6 * sc)}px;
    padding: ${Math.round(3 * sc)}px ${Math.round(5 * sc)}px;
    display: flex; flex-direction: column; gap: ${Math.round(1 * sc)}px;
}
#${UI_ID} .cell .k { font-size: ${Math.round(8 * sc)}px; color: ${C.cellK}; }
#${UI_ID} .cell .v { font-size: ${Math.round(10 * sc)}px; font-weight: 600; }
#${UI_ID} .cell .v.y { color: ${C.valY}; } #${UI_ID} .cell .v.g { color: ${C.valG}; }
#${UI_ID} .cell .v.o { color: ${C.valO}; } #${UI_ID} .cell .v.r { color: ${C.valR}; } #${UI_ID} .cell .v.d { color: ${C.valD}; }
#${UI_ID} .jump { display: flex; flex-direction: column; gap: ${Math.round(3 * sc)}px; }
#${UI_ID} .jump .pick { display: flex; gap: ${Math.round(3 * sc)}px; align-items: center; }
#${UI_ID} .jump select {
    flex: 1; min-width: 0;
    background: ${C.selectBg}; border: 1px solid ${C.selectBorder};
    color: ${C.text}; font-size: ${Math.round(9 * sc)}px; padding: ${Math.round(3 * sc)}px ${Math.round(4 * sc)}px;
    border-radius: ${Math.round(4 * sc)}px; cursor: pointer;
    position: relative; z-index: 2; pointer-events: auto; touch-action: auto;
}
#${UI_ID} .jump select option { background: ${C.selectBg}; color: ${C.text}; }
#${UI_ID} .jump label {
    display: flex; align-items: center; gap: ${Math.round(2 * sc)}px;
    font-size: ${Math.round(8 * sc)}px; color: ${C.labelText}; white-space: nowrap; cursor: pointer;
}
#${UI_ID} .jump label input { width: ${Math.round(10 * sc)}px; height: ${Math.round(10 * sc)}px; margin: 0; accent-color: ${C.title}; }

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
