import { solarDate } from '../../shared/contracts/solaris-calendar.js';
export const phases=['经期','卵泡期','排卵期','黄体期'];
export const offsets=[0,7,13,18,28];
export function boundaries(p) {
  if(!Number.isInteger(p.cycleAnchor))return null;
  return offsets.map((n,i)=>p.cycleAnchor+n+(p.shift||[]).reduce((sum,q)=>sum+(i>q.index?q.days:0),0));
}
export function calendarOf(p) {
  const b=boundaries(p);
  if(!b)return {};
  const ranges=Object.fromEntries(phases.map((label,i)=>[label,solarDate(b[i])+' 至 '+solarDate(b[i+1]-1)]));
  return {当前区间:ranges[p.phase],下次经期:solarDate(b[4]),各阶段:ranges};
}
export function rollCycle(p,day) {
  if(p.term || p.postpartum || !Number.isInteger(day) || !Number.isInteger(p.cycleAnchor) || day<p.cycleAnchor)return;
  let b=boundaries(p);
  if(day>=b[4]){p.cycleAnchor=b[4]+28*Math.floor((day-b[4])/28);p.shift=null;b=boundaries(p);}
  const i=phases.findLastIndex((_,j)=>day>=b[j]);
  p.phase=phases[i];p.phaseStart=b[i];p.nextPeriod=b[4];
}
export function markMedication(p,day,delay) {
  if(!Number.isInteger(day)||!Number.isInteger(delay)||delay<3||delay>7||p.term||p.postpartum||p.lastMedication?.day===day)return;
  const i=phases.indexOf(p.phase);
  if(i<0 || !Number.isInteger(p.cycleAnchor))return;
  (p.shift??=[]).push({index:i,days:delay});
  p.lastMedication={day,delay};
  p.history.push({day,label:'游戏内用药登记',detail:'本轮后续日期顺延 '+delay+' 天'});
  rollCycle(p,day);
}
