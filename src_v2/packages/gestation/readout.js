import {cycleHints, phases} from './cycle.js';
import {labelDay, stageOf} from './engine.js';
import {postpartumGuidance, postpartumStages, pregnancyGuidance, stages} from './prompts.js';
export function monitorReadout(node,p,day) {
  const stage=stageOf(p,day), gestating=!!p.term;
  const active=stage?.[1] || p.phase;
  const recovering=!!p.postpartum;
  const recoveryMode=p.postpartum?.outcome==='birth' && p.postpartum.together ? 'care' : 'rest';
  const labels=gestating?stages.map(s=>s[1]):recovering?postpartumStages.map(s=>s[recoveryMode][0]):phases;
  const field=node('div','','readout'),dial=node('div','','dial'),center=node('div','','dial-center');
  const rim=node('div','','rim'),index=labels.indexOf(active);
  const step=360/labels.length;
  rim.style.setProperty('--step',step+'deg');
  rim.style.setProperty('--sector',Math.max(0,index)*step+'deg');
  rim.toggleAttribute('data-known',index>=0);
  const caption = active || (recovering?'待复期':'待确认');
  center.append(node('strong',caption),node('small',gestating?'孕程阶段':recovering?'产后恢复':'生理阶段'));
  dial.append(rim,center);labels.forEach((s,i)=>{const tick=node('span',s,'tick');const angle=i*step*Math.PI/180;tick.style.left=(50+36*Math.sin(angle))+'%';tick.style.top=(50-36*Math.cos(angle))+'%';tick.classList.toggle('selected',i===index);dial.append(tick);});
  const facts=node('dl','','telemetry');
  function fact(k,v){const row=node('div');row.append(node('dt',k),node('dd',v));facts.append(row);}
  fact('阶段记录',active || '尚无可演绎阶段');
  if(gestating){fact('受孕时间',labelDay(p.term.day));fact('预计预产',labelDay(p.term.due));}
  else if(recovering){
    fact(p.postpartum.outcome==='birth'?'分娩日期':'休养起始',labelDay(p.postpartum.day));
    fact('产后记录',stage ? '第 '+(day-p.postpartum.day)+' 天' : '等待明确的周期记录');
  }
  else{fact('最近登记',Number.isInteger(p.lastReport)?labelDay(p.lastReport)+(p.origin?' · '+p.origin:''):'尚无登记');fact('下次经期',Number.isInteger(p.nextPeriod)?labelDay(p.nextPeriod):'等待周期日期');}
  field.append(dial,facts);return field;
}
export function presentation(p,day) {
  if(p.term)return [pregnancyGuidance,stageOf(p,day)?.[2]].filter(Boolean).join('\n\n');
  if(p.postpartum){const stage=stageOf(p,day);return stage ? [postpartumGuidance,stage[2]].join('\n\n') : '产后阶段提示已撤下。周期恢复时，可在校准页登记，或在剧情中明确说明当前阶段。';}
  return cycleHints[p.phase]||'收到正文的周期回写或手动校准后，这里会显示当前阶段的演绎提示。';
}
