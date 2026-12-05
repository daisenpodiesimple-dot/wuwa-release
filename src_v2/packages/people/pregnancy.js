import { absoluteTime, solarDay, solarDate } from '../../shared/contracts/solaris-calendar.js';

import { phaseChances, normalizePhase } from '../../shared/contracts/physiology.js';

export function setPhase(book, phase, time) {
  phase = normalizePhase(phase);
  if (!book?.启用 || book.当前妊娠 || !phase) return false;
  if (normalizePhase(book.当前阶段) !== phase) {
    book.阶段确认时间 = solarDay(time) === null ? undefined : absoluteTime(time);
  }
  book.当前阶段 = phase;
  return true;
}

// Dates locate historical events. They never determine the character's phase.
function minuteOf(value) {
  const day = solarDay(value);
  if (day === null) return null;
  const parts = String(value).match(/(\d{1,2}):(\d{2})/);
  return day * 1440 + (parts ? Number(parts[1]) * 60 + Number(parts[2]) : 0);
}
export function cycleMonitor(book,time) {
  if(!book || (!book.启用 && !book.当前妊娠))return null;
  if(book.当前妊娠){
    const conceived=solarDay(book.当前妊娠.受孕时间), now=solarDay(time);
    if(now===null || conceived===null || now<conceived)return {阶段:'妊娠中',预产期:book.当前妊娠.预产期};
    const age=Math.max(0,now-conceived+14);
    return {阶段:'妊娠中',孕周:Math.floor(age/7)+'周'+age%7+'天',预产期:book.当前妊娠.预产期};
  }
  const phase=normalizePhase(book.当前阶段);
  return Object.hasOwn(phaseChances,phase)
    ? {阶段:phase,游戏概率:phaseChances[phase]}
    : {阶段:'待确认'};
}
export function randomPercent() {
  const sample=new Uint32Array(1);
  const limit=4294967200;
  do { globalThis.crypto.getRandomValues(sample); } while(sample[0]>=limit);
  return sample[0]%100+1;
}
export function rollEvent(book,time,eventId='',eventPhase) {
  if(!book?.启用)return '先在人物页启用生理监测。';
  const today=solarDay(time);
  if(today===null)return '请先确认本局事件时间。';
  const day=solarDate(today);
  const records=book.判定记录??={};
  const clock=absoluteTime(time);
  const key=JSON.stringify([day,String(eventId || clock).slice(0,120)]);
  if(Object.hasOwn(records,key) || (Object.hasOwn(records,day) && (!eventId || records[day].时间===clock)))return '该事件已有判定，沿用原结果。';
  if(book.当前妊娠)return '已有进行中的孕程。';
  const last=Object.values(records).map(row=>solarDay(row.时间)).filter(Number.isFinite);
  if(last.some(n=>n>today))return '已有更晚的判定，请在对应历史楼层回溯。';
  const effective=minuteOf(book.阶段确认时间);
  const historical=effective!==null && minuteOf(time)<effective;
  const phase=normalizePhase(historical ? eventPhase : book.当前阶段);
  if(!Object.hasOwn(phaseChances,phase))return historical?'补记更早的事件需要确认当时的生理阶段。':'请先确认人物的当前生理阶段。';
  const chance=phaseChances[phase];
  const roll=randomPercent();
  const yes=roll<=chance;
  records[key]={时间:absoluteTime(time),阶段:phase,概率:chance,点数:roll,受孕:yes};
  if(yes)book.当前妊娠={受孕时间:absoluteTime(time),预产期:solarDate(today+266)};
  return yes?'已记录受孕与预产期。':'已记录本次未受孕。';
}
export function finishPregnancy(book,time){
  const now=solarDay(time),p=book?.当前妊娠;
  if(!p||now===null||now<solarDay(p.受孕时间))return '结束日期无效。';
  (book.历史孕程??=[]).push({...p,结束时间:absoluteTime(time)});
  delete book.当前妊娠;delete book.当前阶段;delete book.阶段确认时间;book.启用=false;return '本次孕程已归档。';
}
export function castOf(s) {
  return [['玩家',s?.玩家],...Object.entries(s?.角色||{}).map(([n,a])=>['角色/'+n,a])].filter(([,a])=>a&&typeof a==='object');
}
export function actorName(id){return id.startsWith('角色/')?id.slice(3):'玩家'}
export function legacyThreads(state,id) {
  const name=actorName(id),rows=state?.剧情?.剧情触发器;
  if(!Array.isArray(rows))return [];
  return rows.filter(t=>t?.事件类别==='暗线'&&typeof t.事件简述==='string'&&
    !t.事件简述.startsWith('〔孕程·')&&/怀孕|妊娠|预产/.test(t.事件简述)&&
    (t.事件简述.includes(name)||(id==='玩家'&&/主角|玩家/.test(t.事件简述))));
}
export function adoptLegacy(state,id,person,key,at){
  const day=solarDay(at),today=solarDay(state?.世界?.当前时间);
  if(day===null||today===null||day>today)return '请填写剧情已经确认的受孕日期。';
  const matched=legacyThreads(state,id).filter(t=>JSON.stringify(t)===key);
  if(matched.length!==1||person.孕程?.当前妊娠)return '该记录已变化，请重新打开档案。';
  const b=person.孕程??={启用:false,判定记录:{},历史孕程:[]};
  b.当前妊娠={受孕时间:absoluteTime(at),预产期:solarDate(day+266),原暗线:JSON.stringify(matched[0])};
  state.剧情.剧情触发器=state.剧情.剧情触发器.filter(t=>t!==matched[0]);
  syncThread(state,id,b);return '已接续孕程，原暗线已存入人物档案。';
}
export function syncThread(s,id,book) {
  const plot=s.剧情;if(!plot)return;
  const tag='〔孕程·'+id+'〕';
  const key=t=>typeof t?.事件简述==='string'&&t.事件简述.startsWith(tag);
  const rows=plot.剧情触发器??=[];if(!Array.isArray(rows))return;
  const p=book?.当前妊娠;
  const existing=rows.find(key);
  if(!p){if(existing)plot.剧情触发器=rows.filter(t=>!key(t));return;}
  const due=solarDay(p.预产期),now=solarDay(s.世界?.当前时间);
  const ready=now!==null&&due!==null&&now>=due;
  const entry={事件类别:'暗线',事件简述:tag+' '+actorName(id)+'的预产窗口；由实际剧情确认结局。',事件计时:p.预产期,状态:ready?'即将触发':'待触发'};
  if(existing){if(existing.状态==='进行中')entry.状态='进行中';Object.assign(existing,entry);}
  else rows.push(entry);
}
export function settleRequests(s,old){
  if(!s)return;
  const prior=new Map(castOf(old));
  for(const [id,a] of castOf(s)){
    // The character UI owns the ledger. The model may submit one structured risk event.
    if(old){
      const previous=prior.get(id)?.孕程;
      if(previous)a.孕程=JSON.parse(JSON.stringify(previous));else delete a.孕程;
    }
    const book=a.孕程,req=a.孕程请求;
    const canonical=normalizePhase(book?.当前阶段);
    if(canonical && book.当前阶段!==canonical)book.当前阶段=canonical;
    if(a.生理阶段请求 !== undefined){
      setPhase(book,a.生理阶段请求,s.世界?.当前时间);
      delete a.生理阶段请求;
    }
    if(req){
      const time=req.事件时间||s.世界?.当前时间,now=solarDay(s.世界?.当前时间),day=solarDay(time);
      if(book?.启用&&req.存在受孕可能===true&&now!==null&&day!==null&&day<=now)rollEvent(book,time,req.事件编号,req.事件阶段);
      delete a.孕程请求;
    }
    if(book)syncThread(s,id,book);
  }
}
