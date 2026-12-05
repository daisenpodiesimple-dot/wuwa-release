import { getHostWindow, mountSingletonRuntime } from './host.js';
const host=getHostWindow(),doc=host.document;
export function el(tag,cls='',text=''){
  const n=doc.createElement(tag);if(cls)n.className=cls;if(text)n.textContent=text;return n;
}
export function action(text,fn,cls=''){
  const n=el('button',cls,text);n.type='button';n.addEventListener('click',fn);return n;
}
export function textField(label,value=''){
  const wrap=el('label','field',label),input=el('input');input.value=value;wrap.append(input);return [wrap,input];
}
const css=`
:host{color-scheme:dark;color:#ede9dd;font:15px/1.65 "Microsoft YaHei","PingFang SC",sans-serif}*{box-sizing:border-box}button,input,select{font:inherit;color:inherit}button{cursor:pointer;border:1px solid #74818a66;background:#18262d;padding:8px 14px;border-radius:3px}button:hover,button[aria-current=true]{background:#314047;border-color:#d0b782}button:focus-visible,input:focus-visible,select:focus-visible,summary:focus-visible{outline:2px solid #e5c88f;outline-offset:2px}
header{display:flex;align-items:center;justify-content:space-between;padding:14px 22px;background:#101b24;border-bottom:1px solid #82929d52}h1,h2,h3{font-family:"Noto Serif SC",SimSun,serif;margin:0}h1{font-size:23px;letter-spacing:.1em}h2{font-size:22px}h3{font-size:18px}header button{border:0;background:transparent;font-size:23px}.frame{display:flex;flex-direction:column;height:100%;background:linear-gradient(115deg,#13232c,#10202a 58%,#15222a)}main{overflow:auto;min-height:0;flex:1;padding:20px 22px 25px}.cols{display:grid;grid-template-columns:minmax(135px,27%) minmax(0,1fr);gap:24px}.roster{display:grid;gap:5px;align-content:start}.roster button,.contact{display:block;text-align:left}.section{min-width:0}.facts{display:flex;flex-wrap:wrap;gap:6px 16px;color:#b9cbd0}.section p{margin:7px 0}.group{border-top:1px solid #85959d55;margin-top:17px;padding-top:13px}.field{display:grid;gap:4px;color:#bac9cb;font-size:13px;margin:10px 0}input,select{background:#101b24;border:1px solid #81909777;border-radius:3px;padding:9px;width:100%}.buttons,.phase{display:flex;flex-wrap:wrap;gap:7px}.phase span{font-size:12px;color:#ccbea1}.gold{background:#dec591;color:#18242a}.quiet{font-size:13px;color:#b1c1c7}output{display:block;color:#ebd095}.list{display:grid;gap:8px}.contact{width:100%;display:flex;align-items:center;gap:12px}.avatar{width:36px;height:36px;display:grid;place-items:center;border:1px solid #8d999d78;color:#e3c990;border-radius:50%}.contact small{margin-left:auto;color:#acbdc4}summary{cursor:pointer;color:#d8c497}li{margin:5px 0}
@media(max-width:580px){main{padding:12px}.cols{grid-template-columns:1fr;gap:13px}.roster{display:flex;overflow:auto;padding-bottom:4px}.roster button{white-space:nowrap;flex:none}header{padding:9px 14px}h1{font-size:20px}}
`;
export const latest=()=>typeof getLastMessageId==='function'?getLastMessageId():-1;
export const readState=()=>typeof getVariables==='function'?getVariables({type:'message',message_id:latest()})?.stat_data||{}:{};
export function identity(){
  const c=host.SillyTavern?.getContext?.(),f=latest();return JSON.stringify([c?.characterId,c?.chatId,f,c?.chat?.[f]?.swipe_id??0]);
}
export const chatKey=()=>String(host.SillyTavern?.getContext?.().chatId??'');
export function request(type,detail={}){return !host.dispatchEvent(new host.CustomEvent(type,{cancelable:true,detail}));}
export async function mountPage(key,event,title,render,extra=()=>()=>{}){
  let dialog,body,timer,token,restore,disposeExtra,disposeView;
  function close(){disposeView?.();disposeView=null;clearInterval(timer);dialog?.remove();dialog=null;if(restore?.isConnected)restore.focus?.({preventScroll:true});}
  function open(ev){
    ev?.preventDefault();if(dialog?.isConnected)return;token=identity();restore=doc.activeElement;
    dialog=el('dialog');dialog.setAttribute('aria-label',title);dialog.style.cssText='border:1px solid #80909875;padding:0;width:min(880px,96vw);height:min(720px,92dvh);max-width:100vw;max-height:100dvh;color:#eee;background:#14232c;margin:auto;box-shadow:0 18px 80px #0009';
    const slot=el('div');slot.style.height='100%';dialog.append(slot);const root=slot.attachShadow({mode:'open'}),style=el('style');style.textContent=css;
    const box=el('div','frame'),head=el('header'),exit=action('×',close);exit.setAttribute('aria-label','关闭');head.append(el('h1','',title),exit);
    body=el('main');box.append(head,body);root.append(style,box);doc.body.append(dialog);dialog.showModal();dialog.addEventListener('cancel',e=>{e.preventDefault();close()});
    disposeView=render(body,{close,detail:ev?.detail,valid:()=>!!dialog?.isConnected&&identity()===token});timer=host.setInterval(()=>{if(identity()!==token)close()},450);
  }
  function dispose(){close();host.removeEventListener(event,open);disposeExtra?.();window.removeEventListener('pagehide',dispose)}
  await mountSingletonRuntime(key,{teardown:dispose});host.addEventListener(event,open);disposeExtra=extra();window.addEventListener('pagehide',dispose,{once:true});
}
