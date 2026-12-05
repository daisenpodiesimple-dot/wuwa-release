import test from 'node:test';
import assert from 'node:assert/strict';
import { parseActions } from '../packages/gestation/actions.js';
import { applyPhase, writerPrompt } from '../packages/gestation/cycle.js';
import { calendarOf, markMedication, rollCycle } from '../packages/gestation/cycle-dates.js';
import { advance, newPerson, promptFor, settle } from '../packages/gestation/engine.js';
import { derive, observe, observePhases } from '../packages/gestation/ledger.js';
import { sealHistoricalDraws } from '../packages/gestation/legacy-traits.js';
import { assignTrait } from '../packages/gestation/constitution.js';
import { solarDate } from '../shared/contracts/solaris-calendar.js';
const D=624*365, actor=(extra={})=>({性别:'女',是否在场:true,...extra});
const roster={甲:actor({年龄:'26岁'}),乙:actor({年龄:'13岁'}),丙:actor({体质:'不孕'})};
function floor(day, mes='', overrides={}) {
  return {mes,variables:[{stat_data:{世界:{当前时间:solarDate(day)},玩家:actor({是否在场:false}),角色:roster,...overrides}}]};
}
const draw={yield:20,first:81,second:40,nights:[3,4,5]};
const action={actor:'甲',amount:'常量',units:5,draw};
test('AI 单独回写体质，忽略越界人物和玩家；回复切换撤回该记录',()=>{
  const msg=floor(D,'记录<!--WuWaCycle:'+JSON.stringify([{人物:'甲',体质:'难孕',等级:3,依据:'本局明确设定'},{人物:'乙',体质:'易孕',依据:'错误'},{人物:'玩家',体质:'难孕',依据:'错误'}])+'-->');
  const chat=[floor(D),msg]; assert(observePhases(chat,1));assert.equal(msg.mes,'记录');
  const m=derive(chat);assert.equal(m.people.get('甲').trait,'难孕');assert(!Object.hasOwn(m.people.get('甲'),'traitLevel'));assert(!Object.hasOwn(msg.wuwa_gestation_v1[0].phases[0],'level'));assert.doesNotMatch(writerPrompt(m),/等级|[1-5]级/);assert.equal(m.people.get('乙').fixed.trait,'未初潮');assert.equal(m.people.get('丙').fixed.trait,'不孕');
  assert(!m.people.get('乙').phase);assert(m.people.get('丙').phase);
  assert(!m.people.get('玩家')?.traitSource);
  const list=writerPrompt(m).split('名单 ')[1].split('。')[0];const names=JSON.parse(list).map(x=>x.人物);assert.deepEqual(names,['甲','丙']);
  msg.swipe_id=1;assert(!derive(chat).people.get('甲').traitSource);
});
test('受精取原始量乘10～30，浓厚三倍；明确零量优先，体质与累计量有效',()=>{
  assert.equal(parseActions('我对甲内射，射入量为5毫升。',['甲'])[0].units,5);
  const p=newPerson();settle(p,{...action,units:0},D,'排卵期');assert.equal(p.pool,0);
  p.trait='难孕';
  settle(p,action,D,'排卵期');assert.equal(p.pool,100);assert(!p.pending);
  settle(p,{...action,thick:true},D,'排卵期');assert.equal(p.pool,400);assert(p.pending);
  const q=newPerson();q.trait='不孕';settle(q,action,D,'排卵期');assert.equal(q.pool,0);assert(!q.pending);
});
test('独立新签，每次回放沿用原动作的签；不解析未初潮对象的动作',()=>{
  const u={is_user:true,mes:'我对甲内射。'};const chat=[floor(D),u];
  assert(observe(chat,1));const stored=JSON.stringify(u.wuwa_gestation_v1);assert(!observe(chat,1));assert.equal(JSON.stringify(u.wuwa_gestation_v1),stored);
  const other={is_user:true,mes:'我对乙内射。'};chat.push(other);assert(!observe(chat,2));assert(!other.wuwa_gestation_v1);
});
test('用药只登记一次，顺延后续日期，按实际日期阻止待结算着床',()=>{
  const p=newPerson();applyPhase(p,{phase:'经期',since:solarDate(D)},D,'手动校准');rollCycle(p,D+14);
  markMedication(p,D+14,4);markMedication(p,D+14,4);assert.equal(p.nextPeriod,D+32);assert.equal(p.history.length,1);
  assert.match(calendarOf(p).各阶段.排卵期,new RegExp(solarDate(D+21)));
  p.pending={day:D+13,strength:1,draw};advance(p,D+17);assert(!p.term);
  rollCycle(p,D+32);assert.equal(p.phase,'经期');
});
test('产后休养与照护分别注入，第43天重新开放有日期的正文回写',()=>{
  for(const outcome of ['loss','birth']){
    const p=newPerson();p.postpartum={day:D,outcome,together:false};
    const m={day:D+20,present:new Set(['甲']),state:{角色:roster},people:new Map([['甲',p]])};
    assert.doesNotMatch(promptFor(m),/护犊警惕|照看孩子|照料倾斜|不点破有孕/);
    assert(!writerPrompt(m).includes('"人物":"甲"'));m.day=D+43;assert(writerPrompt(m).includes('"人物":"甲"'));
    applyPhase(p,{phase:'经期'},m.day,'正文回写');assert(p.postpartum);
    applyPhase(p,{phase:'经期',since:solarDate(m.day)},m.day,'正文回写');assert(!p.postpartum);
  }
});

test('同轮新增 NPC 的变量稍后到达，只接收仍在场且可记录的人物',()=>{
  const last=floor(D),next={mes:'天气晴。<!--WuWaCycle:'+JSON.stringify(['新人物','离场人物','年幼人物'].map(人物=>({人物,体质:'难孕',依据:'测试档设定'})))+'-->'};
  const chat=[last,next];assert(observePhases(chat,1));assert.equal(next.mes,'天气晴。');
  assert.equal(next.wuwa_gestation_v1[0].phases.length,0);
  next.variables=floor(D,'',{角色:{...roster,新人物:actor(),离场人物:actor({是否在场:false}),年幼人物:actor({年龄:12})}}).variables;
  assert(observePhases(chat,1));assert(!observePhases(chat,1));
  assert.deepEqual(next.wuwa_gestation_v1[0].phases.map(r=>r.name),['新人物']);assert(!next.wuwa_gestation_v1[0].deferred);
  assert.equal(derive(chat).people.get('新人物').trait,'难孕');
});

test('新事件按类别使用固定倍率，旧档数字不影响新判定',()=>{
  for(const [trait,threshold] of [['普通',40],['易孕',60],['难孕',20]]){
    for(const previous of [1,3,5]){
      for(const [roll,expected] of [[threshold,true],[threshold+1,false]]){
        const p=newPerson();assignTrait(p,{trait,level:previous,basis:'既有设定'},'甲','正文回写');
        const signed={...draw,rules:'category',first:1,second:roll};
        settle(p,{...action,units:20,draw:signed},D,'排卵期');assert(p.pending);
        advance(p,D+5);assert.equal(!!p.term,expected,trait+' '+previous);
      }
    }
  }
});
test('5.8 已结算结果保留，升级后才到期的着床使用类别规则',()=>{
  const ticket={...draw,first:1,second:75};
  const u={is_user:true,wuwa_gestation_v1:{0:{actions:[{...action,actor:'甲',phase:'排卵期',draw:ticket}],controls:[]}}};
  const start=floor(D);start.wuwa_gestation_v1={0:{controls:[],actions:[],phases:[{name:'甲',trait:'易孕',level:4,basis:'旧设定'}]}};
  function replay(lastDay){
    const chat=structuredClone([start,u,floor(lastDay)]);
    assert(sealHistoricalDraws(chat,lastDay));assert(!sealHistoricalDraws(chat,lastDay+30));
    chat.push(floor(D+8));return derive(chat).people.get('甲');
  }
  assert(replay(D+5).term);
  assert(!replay(D+1).term);
  const old=structuredClone(u);old.wuwa_gestation_v1[0].actions[0].units=9;
  const hard=structuredClone(start);hard.wuwa_gestation_v1[0].phases[0].trait='难孕';
  const chat=[hard,old,floor(D+5)];assert(sealHistoricalDraws(chat,D+5));assert(!derive(chat).people.get('甲').pending);assert(!derive(chat).people.get('甲').term);
  assert.equal(derive(chat).people.get('甲').history[0].label,'未受精');
});
