import {el,action,mountPage} from '../../shared/bridge/field-panel.js';
import css from './view.css';

const titles={'page-story':'剧情记录与伏笔','page-opt':'行动','page-settings':'终端设置'};
const classes=['data-block','block-header','setting-row','row','label','sr-label','sr-sub','custom-hint','custom-portrait-title','help-popover','portrait-settings-body','action-settings-body','custom-portrait-row'];
function render(main,ctx){
  const source=ctx.detail?.source,kind=source?.id,title=titles[kind];
  if(!title||!source?.isConnected){main.append(el('p','','当前楼层不可用。'));return;}
  const shadow=main.getRootNode(),style=el('style');style.textContent=css;shadow.append(style);
  shadow.querySelector('h1').textContent=title;
  const sheet=el('div','work-sheet');sheet.dataset.page=kind;main.append(sheet);
  const frame=source.ownerDocument.defaultView;
  let timer,alive=true;
  function queue(){clearTimeout(timer);timer=setTimeout(()=>{if(alive && !sheet.contains(shadow.activeElement?.closest?.('input,select,textarea')))paint();},40);}
  function mirror(old){
    if(old.nodeType===3)return old.textContent.trim()?document.createTextNode(old.textContent):null;
    if(old.nodeType!==1 || old.hidden || ['SCRIPT','STYLE','IFRAME','SVG','IMG'].includes(old.tagName) || frame.getComputedStyle(old).display==='none')return null;
    const tag=old.tagName;
    if(['INPUT','TEXTAREA','SELECT'].includes(tag)){
      if(old.type==='hidden')return null;
      const input=el(tag.toLowerCase());
      if(tag==='INPUT')input.type=old.type;
      for(const k of ['min','max','step','placeholder','accept','multiple','disabled','title'])if(old.hasAttribute(k))input.setAttribute(k,old.getAttribute(k));
      input.setAttribute('aria-label',old.title||old.placeholder||old.closest('.setting-row')?.querySelector('.sr-label')?.textContent||'设置值');
      if(tag==='SELECT')for(const opt of old.options){const copy=el('option','',opt.text);copy.value=opt.value;input.append(copy);}
      if(old.type!=='file')input.value=old.value;
      if(old.type==='checkbox')input.checked=old.checked;
      for(const type of ['input','change'])input.addEventListener(type,()=>{
        if(!old.isConnected||!ctx.valid())return;
        if(old.type==='checkbox')old.checked=input.checked;
        else if(old.type==='file')old.files=input.files;else old.value=input.value;
        old.dispatchEvent(new frame.Event(type,{bubbles:true}));if(type==='change')queue();
      });
      input.addEventListener('blur',queue);return input;
    }
    if(old.matches('.head-editable[data-head-field]')){
      const edit=action(old.textContent.trim(),()=>{
        if(old.isConnected && ctx.valid())old.dispatchEvent(new frame.MouseEvent('dblclick',{bubbles:true}));
      });
      edit.title=old.title.replace(/^双击/,'点击');
      return edit;
    }
    const actuator=old.matches('[data-action],button,.opt-btn,.custom-upload-btn');
    if(actuator){
      const toggle=old.classList.contains('glass-toggle'),checked=old.classList.contains('active');
      const label=(toggle?old.closest('.setting-row')?.querySelector('.sr-label')?.textContent:old.textContent)?.trim()||old.title||'设置';
      const b=action(toggle?(checked?'已开启':'已关闭'):label,()=>{
        if(!old.isConnected||!ctx.valid())return;
        old.click();if(old.matches('.opt-btn'))ctx.close();else queue();
      });b.disabled=!!old.disabled;b.title=old.title||'';
      if(toggle){b.setAttribute('role','switch');b.setAttribute('aria-label',label);b.setAttribute('aria-checked',String(checked));}
      if(old.classList.contains('opt-btn'))b.classList.add('option');
      return b;
    }
    const h=old.classList.contains('block-header')||old.classList.contains('custom-portrait-title');
    const n=el(h?'h2':tag==='BR'?'br':tag==='P'?'p':tag==='SPAN'?'span':'div',classes.filter(k=>old.classList.contains(k)).join(' '));
    for(const child of old.childNodes){const item=mirror(child);if(item)n.append(item);}
    return n.childNodes.length||tag==='BR'?n:null;
  }
  function paint(){
    if(!alive)return;const scroll=main.scrollTop;
    sheet.replaceChildren(...[...source.childNodes].map(mirror).filter(Boolean));main.scrollTop=scroll;
    if(!sheet.childNodes.length)sheet.append(el('p','','当前楼层暂无记录。'));
  }
  const observer=new frame.MutationObserver(queue);observer.observe(source,{subtree:true,childList:true,attributes:true,characterData:true});
  paint();return ()=>{alive=false;clearTimeout(timer);observer.disconnect();};
}
void mountPage('field-sheets','wuwa:field-sheet','终端操作台',render);
