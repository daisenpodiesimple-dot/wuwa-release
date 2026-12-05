import { solarDay, solarDate } from '../../shared/contracts/solaris-calendar.js';
import { roverVariant } from '../../shared/contracts/rover.js';
import { normalizePhase } from '../../shared/contracts/physiology.js';

export const phases = ['经期', '卵泡期', '排卵期', '黄体期'];
const offsets = [0, 7, 13, 18];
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
export function rollCycle(person, day) {
  if (person.term || person.postpartum || !Number.isInteger(day) || !Number.isInteger(person.cycleAnchor) || day < person.cycleAnchor) return;
  const elapsed = (day - person.cycleAnchor) % 28;
  const index = offsets.findLastIndex(offset => elapsed >= offset);
  person.phase = phases[index];
  person.phaseStart = day - elapsed + offsets[index];
  person.nextPeriod = day - elapsed + 28;
}
export function applyPhase(person, row, day, origin) {
  const phase = normalizePhase(row.phase);
  if (!phase || person.term) return;
  const start = solarDay(row.since), next = solarDay(row.next);
  const index = phases.indexOf(phase), length = (offsets[index + 1] ?? 28) - offsets[index];
  const anchor = start !== null ? start - offsets[index] : next !== null ? next - 28 : null;
  if (anchor !== null && (day === null || day < anchor + offsets[index] || day >= anchor + offsets[index] + length || (next !== null && next !== anchor + 28))) return;
  if (person.postpartum) {
    // Resume only on an explicit cycle observation after the written recovery period.
    const resumeAfter = person.postpartum.day + 42;
    if (!Number.isInteger(day) || day <= resumeAfter || (start !== null && start <= resumeAfter)) return;
    person.postpartum = null;
  }
  if (person.phase !== phase || anchor !== null) {
    person.cycleAnchor = anchor; person.phaseStart = start; person.nextPeriod = next;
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
        if (!permitted.has(name) || !phase) continue;
        if (['阶段首日','下次经期'].some(k=>item[k] && solarDay(item[k])===null)) continue;
        const row = {name, phase};
        for (const [key, field] of [['阶段首日','since'],['下次经期','next']]) {
          const d = solarDay(item[key]); if (d !== null) row[field] = solarDate(d);
        }
        records.set(name, row);
      }
    } catch { /* Malformed model output is ignored. */ }
    return '';
  });
  return {found, clean:found ? clean.trimEnd() : clean, rows:[...records.values()]};
}
export function writerPrompt(model) {
  const names = ['玩家', ...model.present].filter((n,i,a)=>a.indexOf(n)===i && canTrack(n,model.state,model.people.get(n)) && !model.people.get(n)?.term && !model.people.get(n)?.postpartum);
  if (!names.length || model.day === null) return '';
  const snapshot = names.map(name => {
    const p=model.people.get(name);
    return {人物:name,阶段:p?.phase||'待确认',...(Number.isInteger(p?.nextPeriod)?{下次经期:solarDate(p.nextPeriod)}:{})};
  });
  return [
    '鸣潮角色卡 · 周期回写（游戏设定）。今天是'+solarDate(model.day)+'。可更新人物与现有记录为 '+JSON.stringify(snapshot)+'。',
    '叙事完成后，只有需要新增或纠正周期记录时，在回复末尾附一条隐藏注释。格式为 <!--WuWaCycle:[{"人物":"名单中的原名","阶段":"经期","阶段首日":"新历624年 1月1日"}]-->。示例日期不可照抄。可选字段“下次经期”也使用完整新历年月日。',
    '阶段只能选择经期、卵泡期、排卵期、黄体期。有明确的卡历、既有设定或玩家说明时据此更新。对于尚无设定的在场非玩家人物，可为本局初始化一个与剧情兼容的阶段和阶段首日；玩家本人的阶段需有玩家说明或已有记录。已登记的周期按卡历每28天循环，四阶段依次持续7、6、5、10天，脚本会推进。',
    '此处只回写周期。孕程由监测脚本判定。'
  ].join('\n');
}
