import { writerPrompt } from './cycle.js';
import { getHostWindow, mountSingletonRuntime } from '../../shared/bridge/host.js';
import { sealHistoricalDraws } from './legacy-traits.js';
import { derive, observe, observePhases, importLegacy } from './ledger.js';
import { promptFor } from './engine.js';
import { createWindow } from './view.js';

const writerKey='wuwa_cycle_writer';
const host=getHostWindow(),context=()=>host.SillyTavern?.getContext?.(),key='wuwa_gestation_stage';
async function boot(){
  let alive=true,view,subs=[],seenChat=null;
  const ctx=context();if(!ctx?.eventSource)return;
  const owner=ctx.characters?.[ctx.characterId]?.avatar;
  const active=()=>{const c=context();return c && (!owner||c.characters?.[c.characterId]?.avatar===owner) && c.chatId?c:null;};
  const model=()=>derive(active()?.chat??[]);
  function clear(){for(const id of [key,writerKey])context()?.setExtensionPrompt(id,'',1,1,false,0);}
  function refresh(){
    if(!alive)return;
    const c=active();
    if(!c){clear();return;}
    const m=model(),hint=promptFor(m);
    c.setExtensionPrompt(writerKey,writerPrompt(m),1,1,false,0);
    c.setExtensionPrompt(key,hint,1,1,false,0);
    view?.paint();
  }
  async function save(fn){
    const c=active();if(!c||!c.chat.length)throw Error('当前聊天不可用。');
    fn();await c.saveChat();refresh();
  }
  async function update(idx,readPlayer=false){
    if(!alive)return;const c=active();if(!c){clear();return;}
    const importing=importLegacy(c.chat);
    const changed=readPlayer&&Number.isInteger(idx)&&observe(c.chat,idx);
    const phaseChanged=Number.isInteger(idx)&&observePhases(c.chat,idx);
    if(importing||changed||phaseChanged)await c.saveChat();
    if(alive&&c.chat===active()?.chat)refresh();
  }
  async function onChat(){
    clear();
    const c=active(),current=c?.chat;
    if(current!==seenChat){
      seenChat=current;view?.destroy();
      if(current && sealHistoricalDraws(current,model().day))await c.saveChat();
      if(!alive || active()?.chat!==current)return;
      view=current?createWindow(host,active,model,save):null;
    }
    await update();
  }
  const open=e=>{if(!active())return;e.preventDefault();view?.open(e.detail?.name);};
  function on(k,fn){const ev=ctx.eventTypes[k];if(!ev)return;ctx.eventSource.on(ev,fn);subs.push(()=>ctx.eventSource.removeListener(ev,fn));}
  function dispose(){if(!alive)return;alive=false;subs.splice(0).forEach(fn=>fn());view?.destroy();clear();host.removeEventListener('wuwa:gestation',open);window.removeEventListener('pagehide',dispose);}
  await mountSingletonRuntime('gestation',{teardown:dispose});
  on('MESSAGE_SENT',id=>update(Number(id),true));on('MESSAGE_EDITED',id=>update(Number(id),true));
  for(const k of ['MESSAGE_SWIPED','MESSAGE_RECEIVED','MESSAGE_UPDATED'])on(k,id=>update(Number(id)));
  on('MESSAGE_DELETED',()=>update());
  function updateLatest(){
    const chat=active()?.chat;
    const idx=chat?.findLastIndex(m=>!m.is_user && !m.is_system);
    return update(idx>=0?idx:undefined);
  }
  on('CHAT_CHANGED',onChat);on('GENERATION_AFTER_COMMANDS',updateLatest);
  on('WORLDINFO_ENTRIES_LOADED',groups=>{
    const world=host.WuWaShared?.bookName||'WuWa World Info MVU';
    for(const rows of Object.values(groups??{})){
      if(!Array.isArray(rows))continue;
      for(const [i,row] of rows.entries())if(row?.world===world&&row.content?.includes('怀孕逻辑：')){
        rows[i]={...row,content:row.content.replace(/^.*怀孕逻辑：[^\r\n]*(?:\r?\n|$)/gm,'')};
      }
    }
  });
  host.addEventListener('wuwa:gestation',open);window.addEventListener('pagehide',dispose,{once:true});
  await onChat();
  if(typeof waitGlobalInitialized==='function')await waitGlobalInitialized('Mvu');
  const mvu=host.Mvu??(typeof Mvu==='undefined'?null:Mvu);
  if(!alive||!mvu?.events||typeof eventOn!=='function')return;
  // MVU writes on a separate lifecycle. Read the settled floor once the write is visible.
  for(const k of ['VARIABLE_UPDATE_ENDED','VARIABLE_UPDATE_ENDED_IN_SAME_VALUE','BEFORE_MESSAGE_UPDATE']){
    if(mvu.events[k]){const sub=eventOn(mvu.events[k],()=>{host.setTimeout(()=>{if(alive)void updateLatest().catch(err=>console.warn('[孕程监测]',err.message));},120);});subs.push(()=>sub?.stop?.());}
  }
}
void boot().catch(err=>console.warn('[孕程监测]',err.message));
