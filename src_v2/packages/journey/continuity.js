function valueText(value){
 if(typeof value==='string')return value.trim();
 if(!value||typeof value!=='object')return '';
 return String(value.内容||value.描述||value.经过||value.结果||'').trim();
}
function meaningful(value){const s=valueText(value);return s&&!/^(?:无|未知|暂无|待填写|等待AI|请依据|【.*?】的初始阶段|\(系统指令|（系统指令)/.test(s)?s:''}
function effects(state){
 const plot=state?.剧情||{}, divergences={...state?.分歧,...plot.分歧};
 const seeds=Object.values(plot.伏笔??state?.伏笔??{});
 const facts=Object.entries(divergences).map(([name,v])=>{
  const raw=valueText(v),parts=raw.split(/\s+\|\s+/);
  const located=parts[0]?.match(/^发生于\[(.*?)\]$/);
  return {name,where:located?.[1]||v?.发生于||'',cause:located?parts[1]||name:raw||name,impact:located?parts.slice(2).join(' · '):v?.影响||'',pending:false};
 });
 for(const seed of seeds){
  const s=valueText(seed?.伏笔内容||seed);if(!/^【?蝴蝶效应(?:】|[：:])/.test(s))continue;
  const cleaned=s.replace(/^【?蝴蝶效应(?:】[：:]?|[：:])\s*/,''),[name,...rest]=cleaned.split('｜');
  const match=facts.find(f=>f.name===name||f.cause===cleaned);
  if(match){match.pending=true;match.impact=seed.指向的预期结果||match.impact}
  else facts.push({name:rest.length?name:'剧情偏移',where:'',cause:rest.join('｜')||name,impact:valueText(seed.指向的预期结果),pending:true});
 }
 return facts;
}
export function sceneClean(text){return String(text||'').replace(/::\s*$/,'').trim()}
export function liveFacts(state){
 const p=state?.剧情||{},prog=p.主线进度||{};
 return {event:meaningful(prog.当前事件||state?.当前演绎事件),node:meaningful(prog.当前节点||state?.当前演绎事件节点),next:meaningful(prog.下一节点||state?.即将进行的下一个事件节点),goal:meaningful(p.当前长期目标||state?.当前长期目标),time:meaningful(state?.世界?.当前时间||state?.当前时间)};
}
export function continuityPrompt(state,row){
 const f=liveFacts(state),e=effects(state).slice(-6),bounded=s=>String(s||'').slice(0,160);
 const out=['【本局当前剧情】'+row.title+(f.event?'；正在演绎：'+bounded(f.event):'')+(f.node&&f.node!==f.event?'；当前节点：'+bounded(f.node):'')];
 if(e.length)out.push('本局已发生的偏移（后果仍需在正文中兑现）：',...e.map(v=>'· '+bounded(v.cause)+(v.impact?' → 可能牵动：'+bounded(v.impact):'')));
 out.push('本局已经发生的事实与人物当时的知情范围优先。原案的前提改变时，依本局的选择寻找能成立的后续路径。玩家停留或另行行动时保留当前篇与场，不替玩家选分歧、推进或自动转入伴星。重大偏移在发生后沿用已有的分歧/蝴蝶效应记录；一个原因只记一次，可能后果落实前是伏笔。');
 return out.join('\n');
}
