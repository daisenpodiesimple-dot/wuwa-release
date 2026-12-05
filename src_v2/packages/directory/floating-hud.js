import { apiGetVariables } from '../terminal/core/host-env.js';
import { absoluteTime } from '../../shared/contracts/solaris-calendar.js';
import css from '../../shared/ui/hud.css';
import { openRecordSheet } from '../../shared/bridge/record-sheet.js';
import nav from '../../shared/ui/hud-nav.html';

export function bindFloatingHud(host, disposables) {
  const doc = host.document, storageKey = 'wuwa.hud.position.v1';
  let panel, origin, timer, anchor;
  function close(restore = false) {
    host.clearInterval(timer);
    panel?.remove();
    panel = null;
    if (restore && anchor?.isConnected) anchor.focus();
    origin = null;
  }
  function position(x, y) {
    const maxX = Math.max(0, host.innerWidth - panel.offsetWidth - 4);
    const maxY = Math.max(0, host.innerHeight - panel.offsetHeight - 4);
    panel.style.left = Math.max(0, Math.min(x, maxX)) + 'px';
    panel.style.top = Math.max(0, Math.min(y, maxY)) + 'px';
  }
  function remember() {
    try { host.localStorage.setItem(storageKey, JSON.stringify([panel.offsetLeft, panel.offsetTop])); } catch {}
  }
  function open(event) {
    event.preventDefault();
    anchor = doc.activeElement;
    if (panel) { panel.shadowRoot.querySelector('.ww-grip').focus(); return; }
    panel = doc.createElement('aside');
    panel.id = 'wuwa-floating-hud';
    panel.setAttribute('aria-label', '悬浮终端');
    panel.style.cssText = 'position:fixed;z-index:9900;width:min(320px,calc(100vw - 10px));max-height:calc(100dvh - 8px);overflow:auto;filter:drop-shadow(0 6px 14px #0006)';
    const root = panel.attachShadow({mode:'open'});
    root.innerHTML = '<style>'+css+'</style><section class="ww-ui ww-float"><div class="ww-float-head"><button class="ww-grip" title="拖动，或使用方向键移动" aria-label="移动终端"><span aria-hidden="true">⠿</span>终端</button><button class="ww-return" aria-label="收回悬浮窗">收回</button></div><div class="ww-status"><span class="ww-compass" aria-hidden="true">✧</span><span class="ww-readings"><strong></strong><time></time></span><span class="ww-trace"></span></div>'+nav+'<output role="status"></output></section>';
    doc.body.append(panel);
    let xy;
    try { xy = JSON.parse(host.localStorage.getItem(storageKey)); } catch {}
    if (!Array.isArray(xy) || xy.length !== 2 || !xy.every(Number.isFinite)) xy = [host.innerWidth - panel.offsetWidth - 20, host.innerHeight * .55];
    position(...xy);
    const grip = root.querySelector('.ww-grip');
    function refresh() {
      const world = apiGetVariables({type:'message',message_id:-1})?.stat_data?.世界 || {};
      const text = world.所在地点 || '地点未记录', time = absoluteTime(world.当前时间) || '时间未记录';
      const locationEl=root.querySelector('strong'), timeEl=root.querySelector('time');
      if (locationEl.textContent !== text) locationEl.textContent=text;
      if (timeEl.textContent !== time) timeEl.textContent=time;
    }
    refresh();
    timer = host.setInterval(refresh, 1000);
    grip.addEventListener('pointerdown', e => {
      if (!e.isPrimary || e.button !== 0) return;
      grip.setPointerCapture(e.pointerId);
      origin = [e.pointerId, e.clientX-panel.offsetLeft, e.clientY-panel.offsetTop];
    });
    grip.addEventListener('pointermove', e => { if (origin?.[0] === e.pointerId) position(e.clientX-origin[1],e.clientY-origin[2]); });
    grip.addEventListener('lostpointercapture', () => { origin=null; remember(); });
    const arrows={ArrowLeft:[-12,0],ArrowRight:[12,0],ArrowUp:[0,-12],ArrowDown:[0,12]};
    grip.addEventListener('keydown', e => {
      if (!arrows[e.key]) return;
      e.preventDefault(); const [x,y]=arrows[e.key];position(panel.offsetLeft+x,panel.offsetTop+y);remember();
    });
    root.querySelector('.ww-return').addEventListener('click', () => close(true));
    root.addEventListener('keydown', e => { if (e.key === 'Escape') close(true); });
    root.querySelector('nav').addEventListener('click', e => {
      const button = e.target.closest('button');
      if (button?.dataset.sheet) {
        root.querySelector('output').textContent = openRecordSheet(button.dataset.sheet) ? '' : '当前楼层还没有剧情记录。';
        return;
      }
      const route = button?.dataset.route;
      if (route) root.querySelector('output').textContent=host.dispatchEvent(new host.CustomEvent(route,{cancelable:true}))?'相应脚本尚未就绪。':'';
    });
    grip.focus({preventScroll:true});
  }
  disposables.listen(host,'wuwa:hud-float',open);
  disposables.listen(host,'resize',()=>{if(panel)position(panel.offsetLeft,panel.offsetTop);});
  disposables.add(()=>close());
}
