/**
 * 手机端外层始终盖住酒馆，内层单独播放展开、捏合和收起动画。
 * 全屏请求可能被拒绝，也可能在窗口关闭之后才完成。
 */
import { attachPointerTranslateDrag } from '../kit/gestures.js';

let screenLayer = null;
let blocked = [];
const exitPositions = new WeakMap();

// 在可见区域内约束整个点击范围，避开刘海和底部手势区。
function phoneExitBounds(panel, ball) {
  const pad = panel.ownerDocument.defaultView.getComputedStyle(panel);
  const left = parseFloat(panel.style.left), top = parseFloat(panel.style.top);
  const minLeft = left + parseFloat(pad.paddingLeft);
  const minTop = top + parseFloat(pad.paddingTop);
  return {
    minLeft, minTop,
    maxLeft: Math.max(minLeft, left + panel.clientWidth - parseFloat(pad.paddingRight) - ball.offsetWidth),
    maxTop: Math.max(minTop, top + panel.clientHeight - parseFloat(pad.paddingBottom) - ball.offsetHeight),
  };
}

function placeExit(panel, ball) {
  const pos = exitPositions.get(ball);
  if (!pos || !ball.offsetWidth) return;
  const b = phoneExitBounds(panel, ball);
  ball.style.left = Math.round(b.minLeft + pos.x * (b.maxLeft - b.minLeft)) + 'px';
  ball.style.top = Math.round(b.minTop + pos.y * (b.maxTop - b.minTop)) + 'px';
}

function dropPhoneExit(panel, ball, drag) {
  // 只记录当前页面中的相对位置，键盘收起后恢复原位置，不写入酒馆存档。
  exitPositions.set(ball, {
    x: (drag.curLeft - drag.minLeft) / (drag.maxLeft - drag.minLeft || 1),
    y: (drag.curTop - drag.minTop) / (drag.maxTop - drag.minTop || 1),
  });
  placeExit(panel, ball);
}

export function bindPhoneExit(disposables, panel, ball, onExit) {
  if (!panel || !ball) return;
  let dragged = false;
  attachPointerTranslateDrag({
    disposables, handleEl: ball, targetEl: ball,
    canStart: ev => ev.isPrimary,
    getStartState: ev => {
      // 拖球时保留聊天输入焦点，避免软键盘收起使球离开手指。
      ev.preventDefault();
      dragged = false;
      const rect = ball.getBoundingClientRect();
      return { originLeft: rect.left, originTop: rect.top, ...phoneExitBounds(panel, ball) };
    },
    onStartDrag: () => { dragged = true; },
    onDrop: (st, ev) => {
      if (ev.type === 'pointerup') dropPhoneExit(panel, ball, st);
    },
  });
  disposables.listen(ball, 'click', ev => {
    ev.stopPropagation();
    // 拖动结束也可能产生 click。下一次按下立即可点，键盘触发的 click 不受影响。
    if (!dragged || ev.detail === 0) onExit();
  });
}

function exitIfOwned(layer) {
  const doc = layer.ownerDocument;
  if (doc.fullscreenElement === layer) doc.exitFullscreen().catch(() => {});
}

export function releasePhoneScreen() {
  if (!screenLayer) return;
  const layer = screenLayer;
  screenLayer = null;
  layer.classList.remove('fx-screen');
  layer.ownerDocument.documentElement.classList.remove('fx-screen-open');
  for (const el of blocked) el.inert = false;
  blocked = [];
  exitIfOwned(layer);
}

export function fitPhonePanel(panel, opening = false) {
  const layer = panel.parentElement;
  const doc = panel.ownerDocument;
  const win = doc.defaultView;
  if (layer !== screenLayer) {
    releasePhoneScreen();
    screenLayer = layer;
    layer.classList.add('fx-screen');
    doc.documentElement.classList.add('fx-screen-open');
    // 不改动原本禁用的元素。酒馆的独立浮窗也不能接收点击和键盘焦点。
    for (const el of doc.body.children) {
      if (el !== layer && !el.inert && el.matches(':not(script, style, link, template)')) {
        el.inert = true;
        blocked.push(el);
      }
    }
    // 桌面窗口变窄也会切到手机排版，单纯调整宽度不能让浏览器进入全屏。
    if (opening && doc.fullscreenEnabled && !doc.fullscreenElement && win.navigator.userActivation?.isActive !== false) {
      try {
        layer.requestFullscreen({ navigationUI: 'hide' }).then(() => {
          if (layer !== screenLayer) exitIfOwned(layer);
        }).catch(() => {});
      } catch { /* 不支持原生全屏时仍铺满网页 */ }
    }
  }
  // 输入法可能只缩小可见区域，并将页面向上推移。
  const vv = win.visualViewport;
  panel.style.top = (vv?.offsetTop || 0) + 'px';
  panel.style.left = (vv?.offsetLeft || 0) + 'px';
  layer.style.setProperty('--fx-exit-top', panel.style.top);
  layer.style.setProperty('--fx-screen-right', ((vv?.offsetLeft || 0) + (vv?.width || win.innerWidth)) + 'px');
  panel.style.setProperty('--fx-screen-h', (vv?.height || win.innerHeight) + 'px');
  panel.style.setProperty('--fx-screen-w', (vv?.width || win.innerWidth) + 'px');
  placeExit(panel, doc.getElementById?.('fx-phone-exit'));
}
