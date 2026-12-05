import assert from 'node:assert/strict';
import test from 'node:test';
import { applyControl, newPerson, promptFor, stageOf } from '../packages/gestation/engine.js';
import { applyPhase, writerPrompt } from '../packages/gestation/cycle.js';
import { commonGuidance, movementHint, postpartumGuidance, pregnancyGuidance } from '../packages/gestation/prompts.js';
import { derive } from '../packages/gestation/ledger.js';
import { solarDate } from '../shared/contracts/solaris-calendar.js';

const start = 624 * 365;
const birth = start + 266;
const pregnant = () => ({ ...newPerson(), term: { day: start, due: birth } });
function model(people, day, present = [...people.keys()]) {
  const actors = Object.fromEntries(present.map(name => [name, { 性别: '女', 是否在场: true }]));
  return { people, day, present: new Set(present), state: { 角色: actors, 玩家: { 性别: '男' } } };
}

test('confirmed pregnancy uses D0/14/70/154/238 and movement only from D98 through D153', () => {
  const p = pregnant();
  for (const [day, stage] of [[0,'确认期'],[13,'确认期'],[14,'初期反应'],[69,'初期反应'],[70,'孕中期'],[153,'孕中期'],[154,'孕晚期'],[237,'孕晚期'],[238,'临近预产期'],[280,'临近预产期']]) {
    assert.equal(stageOf(p, start + day)[1], stage);
  }
  for (const day of [97,98,153,154]) {
    assert.equal(stageOf(p, start + day)[2].includes(movementHint), day >= 98 && day <= 153);
  }
  const pending = Object.assign(newPerson(), { pending: { day: start } });
  assert.equal(promptFor(model(new Map([['今汐', pending]]), start)), '');
});

test('pregnant and recovering actors share one of each rule and respect presence', () => {
  const p = pregnant();
  applyControl(p, { kind: 'end', outcome: 'birth', together: true }, birth);
  const people = new Map([['今汐',p], ['秧秧',pregnant()], ['散华',pregnant()]]);
  const m = model(people, birth, ['今汐','秧秧']);
  const text = promptFor(m);
  for (const rule of [commonGuidance, postpartumGuidance, pregnancyGuidance, '玩家的行动与对白由玩家决定。']) {
    assert.equal(text.split(rule).length, 2);
  }
  assert.doesNotMatch(text, /散华/);
  assert.match(text, /今汐正在休养，当前为初期恢复/);
  assert.match(text, /秧秧已怀孕，当前为临近预产期/);
  assert.equal(writerPrompt(m), '');
});

test('P0–14 and P15–42 select care or rest, P43 waits for an explicit new cycle', () => {
  for (const outcome of ['birth', 'loss']) {
    const p = pregnant();
    applyControl(p, { kind:'end', date:birth, outcome, together:true }, birth + 1);
    for (const day of [0,14,15,42]) {
      const names = outcome === 'birth' ? ['初期恢复','产褥中后期'] : ['初期休养','后期恢复'];
      assert.equal(stageOf(p, birth + day)[1], names[Number(day >= 15)]);
    }
    applyControl(p, { kind:'care', together:false }, birth + 10);
    assert.equal(stageOf(p, birth + 10)[1], '初期休养');
    applyControl(p, { kind:'care', together:true }, birth + 15);
    assert.equal(stageOf(p,birth + 15)[1],outcome === 'birth' ? '产褥中后期' : '后期恢复');
    applyPhase(p, {phase:'经期'}, birth + 42, '玩家说明');
    assert.ok(p.postpartum);
    assert.equal(stageOf(p,birth + 43),null);
    assert.equal(promptFor(model(new Map([['今汐',p]]),birth+43)), '');
    applyPhase(p, {phase:'经期', since:solarDate(birth+43)}, birth + 43, '玩家说明');
    assert.equal(p.postpartum,null);
    assert.equal(p.phase,'经期');
  }
});

test('legacy end stays archived; replaying a selected swipe reproduces only its recorded outcome', () => {
  const box = controls => ({ controls, actions:[] });
  const floor = (day,swipes) => ({ variables: [{stat_data:{世界:{当前时间:solarDate(day)}}}], wuwa_gestation_v1:swipes });
  const chat = [floor(start, {0:box([{kind:'legacy', name:'今汐', term:{受孕时间:solarDate(start)}}])}),
    floor(birth, {0:box([{kind:'end', name:'今汐'}]), 1:box([{kind:'end',name:'今汐',outcome:'loss'}])})];
  const read = () => derive(chat).people.get('今汐');
  assert.equal(read().postpartum,null);
  assert.equal(read().archive.length,1);
  chat[1].swipe_id = 1;
  assert.equal(read().postpartum.outcome,'loss');
  assert.equal(read().archive.length,1);
  chat.pop();
  assert.ok(read().term);
});
