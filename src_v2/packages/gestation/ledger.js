import { applyPhase, canTrack, decodeReport, rollCycle } from './cycle.js';
import { actorOf, assignTrait, blocked, establishedTrait, isPresent, isRetired, noCycle, syncConstitution } from './constitution.js';
import { markMedication } from './cycle-dates.js';
import { solarDay } from '../../shared/contracts/solaris-calendar.js';
import { advance, applyControl, newPerson, settle, tickets } from './engine.js';
import { parseActions, statedPhases } from './actions.js';

const key='wuwa_gestation_v1';
export function stateOf(msg){return msg?.variables?.[msg.swipe_id??0]?.stat_data;}
export function section(msg,create=false){
  if(!msg)return null;
  const index=String(msg.swipe_id??0);
  if(!create)return msg[key]?.[index];
  const all=msg[key]??={};return all[index]??={controls:[],actions:[]};
}
export function namesOf(state){return ['玩家',...Object.keys(state?.角色??{}).filter(n=>n!=='玩家')];}
export function lastState(chat,idx=chat.length-1){for(let i=idx;i>=0;i--){const s=stateOf(chat[i]);if(s?.世界&&!chat[i].is_user)return s;}return {};}
export function observe(chat,i){
  const msg=chat[i];if(!msg?.is_user||msg.is_system)return false;
  const state=lastState(chat,i);
  const parsed=parseActions(msg.mes,namesOf(state));
  const prior=parsed.length?derive(chat.slice(0,i)).people:null;
  const items=parsed.filter(a=>!a.actor || (!noCycle(prior?.get(a.actor)) && establishedTrait(actorOf(state,a.actor))?.trait!=='未初潮'));
  if(!items.length&&!section(msg))return false;
  const entry=section(msg,true);
  const signature=JSON.stringify(items);
  if(entry.signature===signature)return false;
  const old=entry.actions;entry.rolls??=[];
  entry.actions=items.map((act,n)=>({...act,draw:entry.rolls[n]??=tickets(),override:JSON.stringify(items[n])===entry.inputs?.[n]?old[n]?.override:undefined}));
  entry.inputs=items.map(v=>JSON.stringify(v));entry.signature=signature;
  return true;
}
function fingerprint(text){text=text.replace(/<StatusPlaceHolderImpl\s*\/?>|<\/StatusPlaceHolderImpl>/gi,'').replace(/<UpdateVariable>[\s\S]*?<\/UpdateVariable>/gi,'').trim();let h=2166136261;for(let i=0;i<text.length;i++)h=Math.imul(h^text.charCodeAt(i),16777619);return text.length+'-'+(h>>>0);}
export function observePhases(chat,i){
  const msg=chat[i];if(!msg||msg.is_system)return false;
  const state=lastState(chat,i);
  const known=namesOf(state);
  const previous=section(msg);
  // A player's first observation must originate from the player.
  const playerRegistered=!!derive(chat.slice(0,i)).people.get('玩家')?.phase;
  const permitted=new Set(known.filter(n=>{
    const a=n==='玩家'?state.玩家:state.角色?.[n];
    return a && isPresent(state,n) && (n!=='玩家'||playerRegistered) && !establishedTrait(a)?.noCycle && establishedTrait(a)?.trait!=='未初潮' && canTrack(n,state,{phase:previous?.phases?.find(r=>r.name===n)?.phase});
  }));
  const raw=String(msg.mes??'');
  const report=msg.is_user?{found:false,clean:raw,rows:[]}:decodeReport(raw,permitted);
  if(report.found){
    msg.mes=report.clean;
    const index=msg.swipe_id??0;
    if(Array.isArray(msg.swipes)&&msg.swipes[index]===raw)msg.swipes[index]=report.clean;
  }
  if(!report.found && !msg.is_user && previous?.reportFingerprint===fingerprint(raw)){
    // MVU may register a new NPC after the reply listener has already consumed its annotation.
    if(!previous.deferred?.length || !stateOf(msg))return false;
    const valid=previous.deferred.filter(row=>permitted.has(row.name));
    const pending=previous.deferred.filter(row=>!actorOf(state,row.name));
    if(pending.length===previous.deferred.length)return false;
    previous.phases.push(...valid);
    if(pending.length)previous.deferred=pending;else delete previous.deferred;
    return true;
  }
  const natural=statedPhases(report.clean.replace(/<[^>]+>[\s\S]*?<\/[^>]+>/g,''),known)
    .filter(r=>(msg.is_user && canTrack(r.name,state,{phase:r.phase})) || (permitted.has(r.name) && r.name!=='玩家'));
  const merged=new Map(natural.map(r=>[r.name,r]));
  for(const row of report.rows)merged.set(row.name,{...merged.get(row.name),...row});
  const rows=[...merged.values()];
  if(!rows.length&&!previous?.phases?.length&&!report.found)return false;
  if(!report.found&&JSON.stringify(rows)===JSON.stringify(previous?.phases??[]))return false;
  const box=section(msg,true);box.phases=rows;
  if(!msg.is_user){
    box.reportFingerprint=fingerprint(report.clean);
    const unknown=report.found?decodeReport(raw,{has:name=>typeof name==='string' && name.trim().length>0 && name.length<=40 && !actorOf(state,name)}).rows:[];
    if(unknown.length)box.deferred=unknown;else delete box.deferred;
  }
  return true;
}
function initialCycle(p,name,day) {
  if(!Number.isInteger(day)||p.term||p.postpartum||noCycle(p)||Number.isInteger(p.cycleAnchor))return;
  let hash=0;
  for(const ch of name)hash=(Math.imul(hash,31)+ch.codePointAt(0))>>>0;
  p.cycleAnchor=day-(7+hash%19);p.origin='本局推定';rollCycle(p,day);
}
export function derive(chat){
  const people=new Map(),waiting=[];
  let day=null,state={};
  function person(n){if(!people.has(n))people.set(n,newPerson());return people.get(n);}
  for(const [floor,msg] of chat.entries()){
    const fresh=stateOf(msg);
    if(fresh?.世界&&!msg.is_user){state=fresh;const stamp=solarDay(state.世界.当前时间);
      if(stamp!==null)day=stamp;
      for(const name of namesOf(state)){
        const actor=actorOf(state,name);
        if(!people.has(name) && (!isPresent(state,name)||!canTrack(name,state,{})))continue;
        const p=person(name);syncConstitution(p,actor);
        if(isRetired(actor))continue;
        if(name!=='玩家' && isPresent(state,name) && canTrack(name,state,p))initialCycle(p,name,day);
      }
      for(const [name,p] of people){if(isRetired(actorOf(state,name))||noCycle(p))continue;rollCycle(p,day);}

    }
    const box=section(msg);
    for(const row of box?.phases??[]){
      const p=person(row.name),actor=actorOf(state,row.name);
      if(!actor || isRetired(actor))continue;
      syncConstitution(p,actor);
      assignTrait(p,row,row.name,msg.is_user?'玩家说明':'正文回写');
      if(noCycle(p))continue;
      applyPhase(p,row,day,msg.is_user?'玩家说明':'正文回写');
      if(row.delay)markMedication(p,day,row.delay);
    }
    if(fresh?.世界&&!msg.is_user)for(const [name,p] of people){
      if(!blocked(p)&&!isRetired(actorOf(state,name)))advance(p,day);
    }
    if(!box)continue;
    for(const ctrl of box.controls)if(ctrl.before)applyControl(person(ctrl.name),ctrl,day);
    const manual=box.manual && box.manual.text===msg.mes && !box.actions.length ? [box.manual.action] : [];
    for(const [index,source] of [...box.actions,...manual].entries()){
      const a={...source,...source.override};const name=a.actor;
      const p=name?person(name):null;
      const at=day??solarDay(a.date);
      if(p && (noCycle(p)||isRetired(actorOf(state,name))))continue;
      // A character's first appraisal can arrive with the reply to this same action.
      // Read only this turn on the same story date, never a later player's event.
      if(p && name!=='玩家' && !p.fixed && !p.traitSource){
        for(let j=floor+1;j<chat.length&&!chat[j].is_user;j++){
          const stamp=solarDay(lastState(chat,j)?.世界?.当前时间);
          if(stamp!==at)break;
          const report=section(chat[j])?.phases?.find(r=>r.name===name && r.trait);
          if(report){assignTrait(p,report,name,'正文回写');break;}
        }
      }
      if(p && blocked(p)){if(!noCycle(p))settle(p,a,at,p.phase);continue;}
      if(p?.pending||p?.term||p?.postpartum){settle(p,a,at,p.phase||'卵泡期');continue;}
      if(name && !a.phase && (!p.phase || p.origin==='本局推定') && at!==null){
        for(let j=floor+1;j<chat.length&&!chat[j].is_user;j++){
          const reply=chat[j],stamp=solarDay(lastState(chat,j)?.世界?.当前时间);
          if(stamp!==at)break;
          const row=section(reply)?.phases?.find(r=>r.name===name && r.phase);
          if(row){const probe=newPerson();applyPhase(probe,row,at,'正文回写');a.phase=probe.phase;break;}
        }
      }
      if(name && !canTrack(name,state,{phase:a.phase||p.phase||'待确认'}))continue;
      if(!name||at===null||!(a.phase||p?.phase)){waiting.push({floor,index,actor:name,day});continue;}
      settle(p,a,at,a.phase||p.phase);
    }
    for(const ctrl of box.controls)if(!ctrl.before)applyControl(person(ctrl.name),ctrl,day);
  }
  const present=new Set(Object.entries(state.角色??{}).filter(([,a])=>a?.是否在场===true).map(([n])=>n));
  return {people,waiting,present,day,state};
}
export function importLegacy(chat){
  const msg=chat.findLast(m=>!m.is_user && stateOf(m)?.世界);
  if(!msg)return false;
  const state=stateOf(msg),oldRows=state.剧情?.剧情触发器;
  const reserved=Array.isArray(oldRows)?oldRows.filter(t=>t?.事件类别==='暗线'&&t.事件简述?.startsWith('〔孕程·')):[];
  const entries=namesOf(state).map(name=>[name,(name==='玩家'?state.玩家:state.角色?.[name])]).filter(([,a])=>a?.孕程||a?.孕程请求||a?.生理阶段请求);
  if(!entries.length&&!reserved.length)return false;
  const known=new Set(chat.flatMap(m=>(section(m)?.controls??[]).map(c=>c.name)));
  const box=section(msg,true);box.imported=true;box.legacySource??={persons:[],threads:[]};
  for(const [name,person] of entries){
    const snapshot={name};
    for(const key of ['孕程','孕程请求','生理阶段请求'])if(Object.hasOwn(person,key)){snapshot[key]=structuredClone(person[key]);delete person[key];}
    box.legacySource.persons.push(snapshot);
  }
  if(reserved.length){box.legacySource.threads.push(...structuredClone(reserved));state.剧情.剧情触发器=oldRows.filter(t=>!reserved.includes(t));}

  for(const snapshot of box.legacySource.persons){
    const {name,孕程:b}=snapshot;if(!b||known.has(name))continue;
    box.controls.push({kind:'legacy',before:true,name,phase:b.启用?b.当前阶段:'',term:b.当前妊娠,
      history:Object.values(b.判定记录??{}).map(row=>({day:solarDay(row.时间),label:row.受孕?'旧版受孕记录':'旧版未受孕',detail:row.阶段+' · '+row.概率+'% · 点数 '+row.点数})),archive:b.历史孕程??[]});
  }
  return true;
}
