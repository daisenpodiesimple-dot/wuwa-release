/**
 * @file panel-keyboard.js
 * @description 非模态面板的键盘归属判定，原生弹窗打开时交由弹窗处理
 */
export function canHandlePanelKeyboard(panel) {
  const doc = panel?.ownerDocument;
  if (!doc || panel.isConnected === false) return false;
  if (doc.querySelector?.('dialog[open]')) return false;
  const style = (el) => doc.defaultView?.getComputedStyle?.(el) || el.style || {};
  const visible = (el) => !el.hidden && style(el).display !== 'none' && style(el).visibility !== 'hidden'
    && (!el.getClientRects || el.getClientRects().length > 0);
  if (!visible(panel)) return false;
  const panels = [...doc.querySelectorAll('#fx-main-panel, #wb-switcher-panel, #cg-viewer')].filter(visible);
  panels.sort((a, b) => (Number.parseInt(style(a).zIndex, 10) || 0) - (Number.parseInt(style(b).zIndex, 10) || 0));
  return !panels.length || panels[panels.length - 1] === panel;
}

/** 输入法仍拥有该按键，包括部分移动键盘仅上报 229 的确认事件。 */
export function isComposingKey(event) {
  const key = event.originalEvent || event;
  return key.isComposing === true || key.keyCode === 229;
}
