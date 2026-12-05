import { rememberHistoricalTrait } from './legacy-traits.js';

export const traits = ['普通','易孕','难孕','未初潮','不孕'];
export function actorOf(state,name) {
  return name === '玩家' ? state?.玩家 : state?.角色?.[name];
}
export function isPresent(state,name) {
  const actor=actorOf(state,name);
  return !!actor && (name==='玩家' ? actor.是否在场!==false : actor.是否在场===true)
    && !isRetired(actor);
}
export function isRetired(actor) {
  return actor?.永久退场===true || ['死亡','已死亡','永久退场'].includes(actor?.身体状态);
}
export function establishedTrait(actor) {
  if(!actor)return null;
  const ageText=String(actor.年龄??actor.私密资料?.年龄??'').trim();
  const age=ageText.match(/^(\d{1,3})(?:周?岁)?$/);
  const identity=String(actor.身份设定||actor.身份||'');
  const identityAge=identity.match(/(?:^|[，、：:\s])(\d{1,2})周?岁/);
  const years=age?.[1]??identityAge?.[1];
  if(['未满14岁','未满十四岁','14岁以下','十四岁以下'].includes(ageText))return {trait:'未初潮',basis:'卡内年龄低于 14 岁'};
  if(years!==undefined && Number(years)<14)return {trait:'未初潮',basis:'卡内年龄 '+years+' 岁'};
  const body=String(actor.身体状态||'').trim();
  if(actor.已初潮===false || actor.体质==='未初潮' || body==='未初潮')return {trait:'未初潮',basis:'卡内生理设定'};
  if(actor.已绝经===true || ['已绝经','绝经'].includes(body))return {trait:'不孕',basis:'卡内已绝经',noCycle:true};
  if(actor.可怀孕===false || ['不孕','无法怀孕','不具备生育能力'].includes(actor.体质) || ['不孕','无法怀孕'].includes(body))return {trait:'不孕',basis:'卡内明确无法怀孕'};
  return null;
}
export function syncConstitution(person,actor) {
  const fixed=establishedTrait(actor);
  person.fixed=fixed;
  if(fixed?.trait==='未初潮' || fixed?.noCycle) {
    person.phase='';person.cycleAnchor=null;person.nextPeriod=null;person.shift=null;
  }
  if(blocked(person)){person.pending=null;person.pool=0;}
}
export const traitOf=p=>p?.fixed?.trait || p?.trait || '普通';
export const blocked=p=>['未初潮','不孕'].includes(traitOf(p));
export const noCycle=p=>traitOf(p)==='未初潮'||p?.fixed?.noCycle===true;
export function assignTrait(person,row,name,source) {
  if(name==='玩家'||person.fixed || !traits.includes(row.trait))return;
  if(source!=='手动校准' && person.traitSource==='手动校准')return;
  if(source!=='手动校准' && (row.trait!=='普通' || (person.traitSource && row.trait!==person.trait)) && !row.basis)return;
  person.trait=row.trait;
  rememberHistoricalTrait(person,row);
  person.traitSource=source;person.traitBasis=String(row.basis||'').replace(/(易孕|难孕)(?:体质)?\s*(?:等级\s*)?[1-5一二三四五]\s*级/g,'$1');
  if(blocked(person)){person.pending=null;person.pool=0;}
  if(noCycle(person)){person.phase='';person.cycleAnchor=null;person.nextPeriod=null;person.shift=null;}
}
