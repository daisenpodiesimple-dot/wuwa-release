import { commonGuidance, movementHint, postpartumGuidance, postpartumStages, pregnancyGuidance, stages } from './prompts.js';
import { applyPhase, canTrack, cycleHints } from './cycle.js';
import { solarDay, solarDate } from '../../shared/contracts/solaris-calendar.js';
import { normalizePhase } from '../../shared/contracts/physiology.js';

// The table maps the card's four named phases onto the game's risk flags.
export const phaseFactors = Object.freeze({经期: 0.1, 卵泡期: 1, 排卵期: 10, 黄体期: 0.1});
export const quantities = Object.freeze({少量:1, 常量:3, 大量:6});
export function randomInt(size) {
  const array = new Uint32Array(1), limit = 0x100000000 - 0x100000000 % size;
  do { globalThis.crypto.getRandomValues(array); } while (array[0] >= limit);
  return array[0] % size;
}
// Cache independent draws once per player event; replays and swipes reuse the tickets.
export function tickets() {
  return { yield:10+randomInt(21), first:1+randomInt(100), nights:[3+randomInt(3),3+randomInt(3),3+randomInt(3)], second:randomInt(100) };
}
export function newPerson() {return {phase:'', protection:false, trait:'普通', history:[], archive:[], pending:null, term:null, postpartum:null, pool:0, poolDay:null};}
export function advance(p,day) {
  const q=p.pending;
  if(!q || day===null)return;
  const wait=[3,4,5].find((n,i)=>n>=q.draw.nights[i]);
  if(day<q.day+wait)return;
  const base=Math.floor(40*Math.min(500,50+50*q.strength)/100);
  const score=p.protection?0:Math.max(1,Math.floor(base*({普通:1,易孕:1.5,难孕:0.5}[p.trait]??1)));
  const success=score>0&&q.draw.second<=score;
  p.history.push({day:q.day+wait,label:success?'着床成功':'未着床',detail:'着床分 '+score+' · 随机值 '+q.draw.second+'（0–99）'});
  if(success)p.term={day:q.day,due:q.day+266};
  p.pending=null;
}
export function settle(p,act,day,phase) {
  if(day===null || !phaseFactors[phase])return false;
  if(p.term || p.pending || p.postpartum){
    p.history.push({day,label:'本次跳过',detail:p.term?'已有孕程':p.postpartum?'产后周期尚未恢复':'已有待结算的受精记录'});return true;
  }
  if(p.protection||act.protected){
    p.history.push({day,label:'防护生效',detail:'本次有效量为 0'});return true;
  }
  const amount=quantities[act.amount]??quantities.常量;
  const units=amount*act.draw.yield*(act.thick?3:1);
  p.pool=(p.poolDay===day?p.pool:0)+units;p.poolDay=day;
  const difficulty=p.trait==='难孕'?2:1;
  const score=Math.min(100,Math.floor(p.pool*phaseFactors[phase]/difficulty/10));
  const success=(p.trait!=='难孕'||score>80)&&act.draw.first<=score;
  p.history.push({day,label:success?'已受精 · 待着床':'未受精',detail:phase+' · '+act.amount+(act.thick?' · 浓厚':'')+' · 本次有效量 '+units+' · 同日累计 '+p.pool+' · 判定值 '+score+' · 点数 '+act.draw.first});
  if(success)p.pending={day,draw:act.draw,strength:act.strong?2:1};
  return true;
}
export function stageOf(p,day) {
  if(!Number.isInteger(day))return null;
  if(p?.postpartum){
    const elapsed = day - p.postpartum.day;
    if(elapsed < 0 || elapsed > 42)return null;
    const stage = postpartumStages.findLast(row => elapsed >= row.start);
    return [stage.start, ...stage[p.postpartum.outcome === 'birth' && p.postpartum.together ? 'care' : 'rest']];
  }
  if(!p?.term || day < p.term.day)return null;
  const elapsed = day - p.term.day;
  const stage = stages.findLast(([start]) => elapsed >= start);
  return stage[1] === '孕中期' && elapsed >= 98 ? [stage[0], stage[1], stage[2] + movementHint] : stage;
}
export function promptFor(model) {
  const cycles = [], pregnant = [], recovering = [];
  let includePlayer = false;
  for(const [name,p] of model.people){
    if(name === '玩家' ? model.state?.玩家?.是否在场 === false : !model.present.has(name))continue;
    const label = name === '玩家' ? '玩家所扮演的人物' : name;
    const stage = stageOf(p,model.day);
    if(p.term && (model.day === null || model.day >= p.term.day)){
      pregnant.push({label,stage});
    }else if(p.postpartum && stage){
      recovering.push({label,stage});
    }else if(!p.term && !p.postpartum && p.phase && canTrack(name,model.state,p)){
      cycles.push(label+' · '+p.phase+'。'+cycleHints[p.phase]);
    }else continue;
    if(name === '玩家')includePlayer = true;
  }
  if(!cycles.length && !pregnant.length && !recovering.length)return '';
  const lines = [pregnant.length || recovering.length ? commonGuidance : '依人物性格，将体感融入当下言行。'];
  if(includePlayer || (model.state?.玩家 && model.state.玩家.是否在场 !== false))lines.push('玩家的行动与对白由玩家决定。');
  lines.push(...cycles);
  for(const [rows,scope,rule,status] of [
    [pregnant,'孕程人物',pregnancyGuidance,'已怀孕'],
    [recovering,'产后恢复人物',postpartumGuidance,'正在休养'],
  ]){
    if(!rows.length)continue;
    lines.push(scope+'：'+rows.map(p => p.label).join('、')+'。',rule);
    for(const {label,stage} of rows)if(stage)lines.push(label+status+'，当前为'+stage[1]+'。'+stage[2]);
  }
  return lines.join('\n');
}
export const labelDay=d=>solarDate(d)||'日期待确认';
export function applyControl(p,c,day){
  if(c.kind==='legacy'){
    if(normalizePhase(c.phase))p.phase=normalizePhase(c.phase);
    const start=solarDay(c.term?.受孕时间);
    if(start!==null)p.term={day:start,due:solarDay(c.term.预产期)??start+266};
    p.archive.push(...(c.archive??[]));p.history.push(...(c.history??[]));return;
  }
  if(c.kind==='end'){
    const ended = Number.isInteger(c.date) ? c.date : day;
    if(!p.term || !Number.isInteger(day) || !Number.isInteger(ended) || ended < p.term.day || ended > day)return;
    const record = {受孕时间:labelDay(p.term.day),结束时间:labelDay(ended)};
    if(['birth','loss'].includes(c.outcome)){
      record.结局 = c.outcome === 'birth' ? '分娩' : '妊娠中止';
      p.postpartum = {day:ended, outcome:c.outcome, together:c.outcome === 'birth' && c.together === true};
    }
    p.archive.push(record);
    p.term=null;p.phase='';p.pool=0;p.cycleAnchor=null;p.nextPeriod=null;p.phaseStart=null;p.lastReport=null;
    return;
  }
  if(c.kind==='care'){
    if(p.postpartum?.outcome === 'birth')p.postpartum.together = c.together === true;
    return;
  }
  if(c.kind==='settings'){if(normalizePhase(c.phase))applyPhase(p,{phase:c.phase,since:c.since},day,'手动校准');else if(!p.term){p.phase='';p.cycleAnchor=null;p.nextPeriod=null;p.phaseStart=null;}p.trait=c.trait;p.protection=c.protection;}
}
