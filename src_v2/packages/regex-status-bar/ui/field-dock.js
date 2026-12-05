import css from '../../../shared/ui/hud.css';
import nav from '../../../shared/ui/hud-nav.html';
import { getHostWindow } from '../../../shared/bridge/host.js';
import { absoluteTime } from '../../../shared/contracts/solaris-calendar.js';
export function renderDock(s){
  document.querySelector('#ww-clock').textContent=absoluteTime(s?.世界?.当前时间||s?.当前时间)||'时间未记录';
  document.querySelector('#ww-place').textContent=s?.世界?.所在地点||s?.所在地点||'地点未记录';
}
export function bindDock(renderPage, disposables, readStatus) {
  const byId=id=>document.getElementById(id);
  const dock=byId('ww-dock'), sheet=document.querySelector('.tide-card'), msg=byId('ww-result'), host=getHostWindow();
  const titles={'page-user':'玩家档案与物品','page-chars':'角色状态与羁绊','page-story':'剧情记录与伏笔','page-opt':'行动','page-settings':'显示与交互设置'};
  const style=document.createElement('style');style.textContent=css;document.head.append(style);
  byId('ww-shortcuts').innerHTML=nav;
  disposables.listen(dock, 'toggle', () => renderDock(readStatus()));
  function show(page,actor='') {
    if (!Object.hasOwn(titles,page)) return false;
    const route=page==='page-chars'||page==='page-user'?'wuwa:people':'wuwa:field-sheet';
    renderPage(page,actor);
    const received=!host.dispatchEvent(new host.CustomEvent(route,{cancelable:true,detail:{source:byId(page),actor:page==='page-user'?'玩家':actor}}));
    if(!received){msg.textContent='请启用本卡的独立终端脚本。';return false;}
    sheet.hidden=true;dock.open=false;msg.textContent='';
    return true;
  }
  disposables.listen(host,'wuwa:record-sheets',e=>{
    if(!e.detail?.candidates || window.frameElement?.isConnected===false)return;
    const floor=typeof getCurrentMessageId==='function'?getCurrentMessageId():-1;
    e.detail.candidates.push({floor,open:show});
  });
  disposables.listen(byId('ww-sheet-back'),'click',()=>{sheet.hidden=true;dock.hidden=false;dock.open=true;dock.querySelector('summary').focus();});
  disposables.listen(dock,'click',e=>{
    const b=e.target.closest('button');if(!b)return;
    if(b.dataset.sheet){show(b.dataset.sheet);return;}
    if(!b.dataset.route)return;
    if(!host.dispatchEvent(new host.CustomEvent(b.dataset.route,{cancelable:true}))){dock.open=false;msg.textContent='';}
    else msg.textContent='请在酒馆助手中启用本卡脚本，然后重新打开终端。';
  });
}
