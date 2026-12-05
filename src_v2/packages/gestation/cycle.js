import { solarDay, solarDate } from '../../shared/contracts/solaris-calendar.js';
import { roverVariant } from '../../shared/contracts/rover.js';
import { normalizePhase } from '../../shared/contracts/physiology.js';

import { calendarOf, phases, offsets, rollCycle } from './cycle-dates.js';
import { actorOf, establishedTrait, isPresent, noCycle, traits, traitOf } from './constitution.js';
export { phases, rollCycle };
export const cycleHints = {
  经期: '小腹坠胀，容易疲倦怕冷。话比平时短，遇上纠缠更快喊停。',
  卵泡期: '精力回升，思路清楚。说起正事条理分明，分歧也肯耐心谈。',
  排卵期: '感官敏锐，倾诉欲上升。熟人靠近时更留意对方的眼神，说话比平时多几句。',
  黄体期: '容易疲倦，心思敏感。听到敷衍的话容易顶回去，想要安慰时又有些嘴硬。'
};
export function canTrack(name, state, record) {
  const actor = name === '玩家' ? state?.玩家 : state?.角色?.[name];
  if (!actor) return false;
  let sex = actor.性别;
  if (name === '漂泊者') sex = ({m:'男',f:'女'}[roverVariant(state)] ?? sex);
  return sex === '女' || (!['男','男性'].includes(sex) && !!(record?.phase || record?.term || record?.postpartum || record?.pending));
}
export function applyPhase(person, row, day, origin) {
  const phase = normalizePhase(row.phase);
  if (!phase || person.term || noCycle(person)) return;
  const start = solarDay(row.since), next = solarDay(row.next);
  const index = phases.indexOf(phase), length = (offsets[index + 1] ?? 28) - offsets[index];
  if(start===null && next===null && person.phase===phase && Number.isInteger(person.cycleAnchor) && !person.postpartum)return;
  const anchor = start !== null ? start - offsets[index] : next !== null ? next - 28 : Number.isInteger(day) ? day-offsets[index] : null;
  if (anchor !== null && (day === null || day < anchor + offsets[index] || day >= anchor + offsets[index] + length || (next !== null && next !== anchor + 28))) return;
  if (person.postpartum) {
    // Resume only on an explicit cycle observation after the written recovery period.
    if(origin==='正文回写' && start===null)return;
    const resumeAfter = person.postpartum.day + 42;
    if (!Number.isInteger(day) || day <= resumeAfter || (start !== null && start <= resumeAfter)) return;
    person.postpartum = null;
  }
  if (person.phase !== phase || anchor !== null) {
    person.cycleAnchor = anchor; person.shift=null; person.phaseStart = start; person.nextPeriod = next;
  }
  person.phase = phase; person.lastReport = day; person.origin = origin;
  rollCycle(person, day);
}
const block = /<!--\s*WuWaCycle\s*:\s*([\s\S]*?)(?:-->|$)/gi;
export function decodeReport(raw, permitted) {
  const records = new Map();
  let found = false;
  const clean = String(raw ?? '').replace(block, (whole, payload) => {
    found = true;
    if (payload.length > 8192 || !whole.endsWith('-->')) return '';
    try {
      const list = JSON.parse(payload);
      if (!Array.isArray(list) || list.length > 32) return '';
      for (const item of list) {
        const name = item?.人物, phase = normalizePhase(item?.阶段);
        if (!permitted.has(name))continue;
        const trait=traits.includes(item?.体质) && name!=='玩家' ? item.体质 : null;
        const delay=item?.用药顺延天数;
        if(!phase && !trait && !Number.isInteger(delay))continue;
        if (['阶段首日','下次经期'].some(k=>item[k] && solarDay(item[k])===null)) continue;
        const row = {name};
        if(phase)row.phase=phase;
        if(trait){row.trait=trait;row.basis=String(item.依据||'').slice(0,100);}
        if(Number.isInteger(delay)&&delay>=3&&delay<=7)row.delay=delay;
        for (const [key, field] of [['阶段首日','since'],['下次经期','next']]) {
          const d = solarDay(item[key]); if (d !== null) row[field] = solarDate(d);
        }
        records.set(name,{...records.get(name),...row});
      }
    } catch { /* Malformed model output is ignored. */ }
    return '';
  });
  return {found, clean:found ? clean.trimEnd() : clean, rows:[...records.values()]};
}
export function writerPrompt(model) {
  const names=['玩家',...model.present].filter((n,i,a)=>{
    const p=model.people.get(n),actor=actorOf(model.state,n);
    if(n==='玩家' && !p?.phase)return false;
    return a.indexOf(n)===i && isPresent(model.state,n) && canTrack(n,model.state,p)
      && !noCycle(p) && !establishedTrait(actor)?.noCycle && establishedTrait(actor)?.trait!=='未初潮'
      && !p?.term && (!p?.postpartum || model.day>p.postpartum.day+42);
  });
  if(!names.length || !Number.isInteger(model.day))return '';
  const snapshot=names.map(name=>{
    const p=model.people.get(name)||{};
    return {人物:name,阶段:p.postpartum?'待复期':p.phase||'待建档',...calendarOf(p),
      ...(name==='玩家'?{}:{体质:p.fixed || p.traitSource ? traitOf(p):'待判读',依据:p.fixed?.basis||p.traitBasis||undefined})};
  });
  return [
    '鸣潮 · 生理记录。今天是'+solarDate(model.day)+'。在场可回写名单 '+JSON.stringify(snapshot)+'。',
    '首次登场请依人物既有设定判读体质。体质只填普通、易孕、难孕、未初潮、不孕之一。无特殊设定填普通；特殊体质附一句既有设定依据。不孕需有明确无法怀孕的设定，仍可有周期。设定明确未满14岁或尚未初潮时，只报未初潮及依据，省略阶段与日期。年龄不明时不按外貌猜测。玩家不评体质。',
    '具备周期且尚无日期的角色，建档时填阶段及阶段首日。未提经期时从卵泡、排卵、黄体期选，错开各人日期，使下次经期尽量在3～21天内。以卡历为准。待复期人物仅在剧情出现恢复依据时填新的阶段首日。',
    '变化时在回复末尾附 <!--WuWaCycle:[{"人物":"登记名","体质":"普通","阶段":"卵泡期","阶段首日":"卡内新历年月日"}]-->。可单独回写体质或日期。明确发生游戏内事后用药时可填“用药顺延天数”3～7；同一次只报一次。孕程结果由脚本结算。',
    '将体感写进动作和说话方式，人物使用日常口语。'
  ].join('\n');
}
