import test from 'node:test';
import assert from 'node:assert/strict';
const env={chat:{},global:{fx_global_config:{jb_enhance:false,fx_custom_api:{enabled:false,thinking_mode:'gflash',thinking_mode_auto:false}}},entries:[],calls:[]};
globalThis.getVariables=o=>o?.type==='global'?env.global:env.chat;
globalThis.insertOrAssignVariables=async(v,o)=>Object.assign(o?.type==='global'?env.global:env.chat,v);
globalThis.getCharWorldbookNames=()=>({primary:'audit'});
globalThis.getWorldbookNames=()=>['audit'];
globalThis.getWorldbook=async()=>structuredClone(env.entries);
globalThis.getLastMessageId=()=>1;
globalThis.getChatMessages=id=>[{role:id===0?'user':'assistant',name:'audit',message:id===0?'请检查':'已有剧情\n<UpdateVariable>\n<Analysis>old</Analysis>\n<JSONPatch>[]</JSONPatch>\n</UpdateVariable>'}];
globalThis.Mvu={getMvuData:()=>({stat_data:{世界:{当前时间:'新历624年 1月1日 周一 12:00'},玩家:{},角色:{},剧情:{当前版本:'1.1',是否为后日谈:false}}})};
globalThis.SillyTavern={getContext:()=>({name1:'玩家',name2:'角色'})};
globalThis.toastr={warning(){},error(){},info(){},success(){}};
globalThis.generateRaw=async cfg=>{env.calls.push(structuredClone(cfg));return '核查完成。\n<UpdateVariable><Analysis>无需修正</Analysis><JSONPatch>[]</JSONPatch></UpdateVariable>';};
const wb=await import('../packages/terminal/core/oracle-worldbook.js');
const cache=await import('../packages/terminal/core/services/worldbook-ejs.js');
const {processOracleTask}=await import('../packages/terminal/core/oracle-engine.js');
const {sharedQueue}=await import('../packages/terminal/core/state.js');
test('神鱼三任务在条目开关两态均明确附规则、格式、实时状态，且资料位于任务与思维链前', async()=>{
const results=[];
for(const enabled of [true,false]){
 env.entries=[{name:'[mvu_update]变量更新规则[默认]',enabled,content:'RULE_MARKER'},{name:'[mvu_update]变量输出格式[默认]',enabled,content:'FORMAT_MARKER\n<UpdateVariable>\n<Analysis>模板</Analysis>\n<JSONPatch>[]</JSONPatch>\n</UpdateVariable>'}];
 cache.invalidateWorldbookCache();
 const fallback=await wb.readOracleMvuRules({});
 assert.equal(Boolean(fallback),true);
 for(const mode of ['chat','diagnose','check_plot']){
  env.chat={};env.calls=[];
  const task={taskId:`audit_${mode}_${enabled}`,type:'oracle',payload:{mode,prompt:mode==='chat'?'请修改变量':''}};
  sharedQueue.isQueueRunning=true;sharedQueue.activeTaskId=task.taskId;
  await processOracleTask(task);
  assert.equal(env.calls.length,1);
  const cfg=env.calls[0];
  const texts=cfg.ordered_prompts.filter(m=>typeof m==='object').map(m=>m.content||'').join('\n')+'\n'+(cfg.user_input||'');
  const row={enabled,mode,explicitRules:texts.includes('RULE_MARKER'),explicitFormat:texts.includes('FORMAT_MARKER'),explicitCurrentStatus:texts.includes('新历624年 1月1日 周一 12:00'),slots:cfg.ordered_prompts.filter(m=>typeof m==='string')};
  assert.equal(row.explicitRules,true);
  assert.equal(row.explicitFormat,true);
  assert.equal(row.explicitCurrentStatus,true);
  const messages=cfg.ordered_prompts;
  const ruleIdx=messages.findIndex(m=>m?.content?.includes('RULE_MARKER'));
  const stateIdx=messages.findIndex(m=>m?.content?.includes('新历624年 1月1日 周一 12:00'));
  const cotIdx=messages.findIndex(m=>m?.content?.startsWith('<cot>'));
  const lockIdx=messages.findIndex(m=>m?.content?.includes('格式锁定 - 绝对优先'));
  assert.ok(ruleIdx<stateIdx && stateIdx<lockIdx && lockIdx<cotIdx);
  assert.equal(messages.filter(m=>m?.content?.includes('RULE_MARKER')).length,1);
  if(mode!=='check_plot'){
   assert.equal(cfg.injects[0].position,'none');
   assert.equal(cfg.injects[0].should_scan,true);
   assert.ok(cfg.injects[0].content.includes('请检查'));
   assert.ok(messages.indexOf('chat_history')<ruleIdx);
  }
  const cleaned=texts.replaceAll(/\n<(update(?:variable)?|variableupdate)>(?:(?!<\1>).)*<\/\1?>/gis,'');
  assert.ok(cleaned.includes('<Analysis>模板</Analysis>'));
  if(mode==='diagnose'||mode==='check_plot') assert.ok(cleaned.includes('<Analysis>old</Analysis>'));
  results.push(row);
 }
}
assert.equal(results.length,6);
});

test('变量规则优先启用的精简版，均关闭时回退默认版，缺失时返回空',async()=>{
 env.entries=[
  {name:'[mvu_update]变量更新规则[默认]',enabled:false,content:'DEFAULT_RULE'},
  {name:'[mvu_update]变量更新规则[精简]',enabled:true,content:'LITE_RULE'},
  {name:'[mvu_update]变量输出格式[默认]',enabled:false,content:'DEFAULT_FORMAT'},
  {name:'[mvu_update]变量输出格式[精简]',enabled:true,content:'LITE_FORMAT'},
 ];
 cache.invalidateWorldbookCache();
 let text=await wb.readOracleMvuRules({});
 assert.ok(text.includes('LITE_RULE')&&text.includes('LITE_FORMAT'));
 assert.ok(!text.includes('DEFAULT_RULE'));
 env.entries.forEach(e=>e.enabled=false);
 cache.invalidateWorldbookCache();
 text=await wb.readOracleMvuRules({});
 assert.ok(text.includes('DEFAULT_RULE')&&text.includes('DEFAULT_FORMAT'));
 assert.ok(!text.includes('LITE_RULE'));
 env.entries=[];cache.invalidateWorldbookCache();
 assert.equal(await wb.readOracleMvuRules({}),'');
});

test('引用缩进保留LF和CRLF中的更新块，已缩进内容保持原样',()=>{
 for(const nl of ['\n','\r\n']){
  const block=`参考${nl}<UpdateVariable>${nl}<JSONPatch>[]</JSONPatch>${nl}</UpdateVariable>`;
  const formatted=wb.formatOracleUpdateReference(block);
  assert.ok(formatted.includes(`${nl}    <UpdateVariable>`));
  assert.equal(wb.formatOracleUpdateReference(formatted),formatted);
  assert.equal(formatted.replaceAll(/\n<(update(?:variable)?|variableupdate)>(?:(?!<\1>).)*<\/\1?>/gis,''),formatted);
 }
});
