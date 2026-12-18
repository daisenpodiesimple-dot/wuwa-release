/**
 * 手机端外层始终盖住酒馆网页视口，内层单独播放展开、捏合和收起动画。
 * 不调用浏览器原生全屏接口，仅通过全视口覆盖层与 visualViewport 跟踪铺满网页。
 */

let screenLayer = null;
let blocked = [];

function exitIfOwned(layer) {
  const doc = layer?.ownerDocument;
  if (doc && doc.fullscreenElement === layer) {
    try { doc.exitFullscreen?.()?.catch?.(() => {}); } catch { /* ignore */ }
  }
}

function clearBlockedSiblings() {
  for (const el of blocked) {
    try { el.inert = false; } catch { /* ignore */ }
  }
  blocked = [];
}

function applyBlockedSiblings(layer) {
  const doc = layer?.ownerDocument;
  if (!layer || !doc?.body?.children) return;
  for (const el of doc.body.children) {
    if (el !== layer && !(el.id === 'fx-floating-ball' && el.classList?.contains?.('fx-ball-elevated')) && !el.inert && (!el.matches || el.matches(':not(script, style, link, template)'))) {
      el.inert = true;
      blocked.push(el);
    }
  }
}

export function syncScreenBallHidden(doc, hidden) {
  const ball = doc?.getElementById?.('fx-floating-ball');
  if (!ball?.classList) return;
  ball.classList.toggle('fx-ball-hidden-screen', Boolean(hidden && !ball.classList.contains('fx-ball-elevated')));
}

export function suspendPhoneScreen(panel = null) {
  const doc = panel?.ownerDocument || screenLayer?.ownerDocument;
  const layer = screenLayer || panel?.parentElement || doc?.getElementById?.('fx-backdrop') || null;
  if (layer) exitIfOwned(layer);
  clearBlockedSiblings();
  syncScreenBallHidden(doc, false);
}

export function resumePhoneScreen(panel = null) {
  const doc = panel?.ownerDocument || screenLayer?.ownerDocument;
  const layer = screenLayer || panel?.parentElement || doc?.getElementById?.('fx-backdrop') || null;
  if (!layer || !layer.classList?.contains?.('fx-screen')) return;
  screenLayer = layer;
  if (!blocked.length) applyBlockedSiblings(layer);
  syncScreenBallHidden(doc, true);
}

export function releasePhoneScreen(panel = null) {
  const layer = screenLayer || panel?.parentElement || panel?.ownerDocument?.getElementById?.('fx-backdrop') || null;
  screenLayer = null;
  if (!layer) return;
  const ball = layer.querySelector?.('#fx-floating-ball');
  if (ball && layer.ownerDocument?.body && ball.parentNode === layer) layer.ownerDocument.body.appendChild?.(ball);
  layer.classList?.remove?.('fx-screen', 'fx-backdrop-suspended');
  layer.ownerDocument?.documentElement?.classList?.remove?.('fx-screen-open');
  clearBlockedSiblings();
  syncScreenBallHidden(layer.ownerDocument, false);
  exitIfOwned(layer);
}

export function fitPhonePanel(panel) {
  if (!panel || panel.classList?.contains?.('fx-suspended')) return;
  const layer = panel.parentElement;
  const doc = panel.ownerDocument;
  const win = doc.defaultView;
  if (layer !== screenLayer) {
    releasePhoneScreen();
    screenLayer = layer;
    layer.classList.add('fx-screen');
    doc.documentElement.classList.add('fx-screen-open');
    // 不改动原本禁用的元素。酒馆的独立浮窗也不能接收点击和键盘焦点。
    applyBlockedSiblings(layer);
    syncScreenBallHidden(doc, true);
  } else {
    syncScreenBallHidden(doc, true);
  }
  // 输入法可能只缩小可见区域，并将页面向上推移。
  const vv = win.visualViewport;
  panel.style.right = '';
  panel.style.margin = '';
  panel.style.top = (vv?.offsetTop || 0) + 'px';
  panel.style.left = (vv?.offsetLeft || 0) + 'px';
  panel.style.setProperty('--fx-screen-h', (vv?.height || win.innerHeight) + 'px');
  panel.style.setProperty('--fx-screen-w', (vv?.width || win.innerWidth) + 'px');
}
