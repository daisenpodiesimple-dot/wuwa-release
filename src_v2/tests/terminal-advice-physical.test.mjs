import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const env = { rows: [], vars: {}, globals: {}, created: 0 };
const clone = (value) => value === undefined ? undefined : structuredClone(value);
const options = { role: 'all', hide_state: 'all', include_swipes: false };
const apiRow = (row, id) => ({ message_id: id, role: row.role, message: row.mes, data: clone(row.variables || {}), extra: clone(row.extra) });
globalThis.SillyTavern = { getContext: () => ({ name1: '漂泊者', chat: env.rows, chatId: 'test' }) };
globalThis.getVariables = (o) => o?.type === 'global' ? env.globals : env.vars;
globalThis.insertOrAssignVariables = async (v, o) => Object.assign(o?.type === 'global' ? env.globals : env.vars, clone(v));
globalThis.getLastMessageId = () => env.rows.length - 1;
globalThis.getChatMessages = (range) => {
  let start, end;
  if (typeof range === 'number') start = end = range < 0 ? env.rows.length + range : range;
  else [start, end] = String(range).split('-').map(Number);
  return env.rows.map(apiRow).filter((row) => row.message_id >= start && row.message_id <= end);
};
globalThis.setChatMessages = async (updates) => {
  for (const u of updates) {
    const row = env.rows[u.message_id];
    if (u.message !== undefined) row.mes = u.message;
    if (u.data !== undefined) row.variables = clone(u.data);
    if (u.extra !== undefined) row.extra = clone(u.extra);
    if (u.swipes) row.swipes = clone(u.swipes);
  }
};
globalThis.createChatMessages = async (messages, opts) => {
  env.created++;
  const at = opts.insert_before === 'end' ? env.rows.length : opts.insert_before;
  env.rows.splice(at, 0, ...messages.map((m) => ({ role: m.role, is_user: m.role === 'user', mes: m.message, variables: clone(m.data) })));
};
globalThis.deleteChatMessages = async (ids) => { [...ids].sort((a,b) => b-a).forEach((id) => env.rows.splice(id,1)); };
const { uiHooks, sharedQueue } = await import('../packages/terminal/core/state.js');
const { syncAllPendingFeixunRecords, deletePhysicalFeixunMessages, cleanDirtyFeixunData, formatConsolidatedRecordsText } = await import('../packages/terminal/core/physical-sync.js');
const { readAdviceFeixunSnapshot } = await import('../packages/terminal/core/physical-advice-compat.js');
beforeEach(() => {
  env.rows = [{ role: 'system', is_system: true, mes: 'opening', variables: {} }, { role: 'assistant', is_user: false, mes: '正文保留\n<advice>普通玩家输入保留</advice>', variables: {} }];
  env.vars = { feixun_logs: {}, fx_groups: {} };
  env.globals = { fx_global_config: { hide_injected_text: false } };
  env.created = 0;
  Object.assign(sharedQueue, { isMainGenerating: false, isSyncing: false, pendingPhysicalResync: false, maskedCharKey: null });
  uiHooks.isPanelVisible = () => true;
});
const record = (id, text, isInjected=true) => ({ globalMsgId: id, msgId: 'No.'+id, content: text, senderName: '秧秧', isUser: false, gameTime: '14:10', isInjected, injectedFloorId: 2 });
function addFloor(records, { advice=false, damaged=false }={}) {
  const id = env.rows.length;
  const text = formatConsolidatedRecordsText({ 秧秧: records });
  const row = {role:'user',is_user:true,mes:text,variables:damaged?{}:{is_feixun_record:true,is_consolidated:true,fx_owner_floor_id:id,fx_records_map:{秧秧:clone(records)}}};
  if(advice) {
    row.mes='按最新Advice继续';row.extra={keep:'保留',izumi_advice:{version:1,text,assistantId:1,revision:1,replacementText:row.mes}};
    env.rows[1].mes+='\n<advice>'+text+'</advice>';
  }
  env.rows.push(row);return row;
}

test('Advice 替换句保持不变，新增消息追加到原楼、原文快照与关联副本', async () => {
  const a=record('a','你好'), b=record('b','新消息',false);env.vars.feixun_logs={秧秧:[a,b]};
  const row=addFloor([a],{advice:true});
  await syncAllPendingFeixunRecords();
  assert.equal(env.created,0);assert.equal(row.role,'user');assert.equal(row.mes,'按最新Advice继续');
  assert.ok(row.extra.izumi_advice.text.includes('新消息'));assert.ok(env.rows[1].mes.includes('新消息'));
  assert.ok(env.rows[1].mes.includes('<advice>普通玩家输入保留</advice>'));assert.equal(row.extra.keep,'保留');
  await syncAllPendingFeixunRecords();assert.equal(env.created,0);
  assert.equal((env.rows[1].mes.match(/<feixun_log/g)||[]).length,1);
});

test('被替换的最新楼元数据丢失后可恢复；删除也清理最新快照及Advice副本', async () => {
  const a=record('a','你好');env.vars.feixun_logs={秧秧:[a]};
  const row=addFloor([a],{advice:true,damaged:true});await cleanDirtyFeixunData();
  assert.equal(row.variables.is_feixun_record,true);
  env.vars.feixun_logs={秧秧:[]};await deletePhysicalFeixunMessages('秧秧',[a]);
  assert.equal(row.extra.izumi_advice.text,'');assert.equal(row.mes,'按最新Advice继续');
  assert.ok(!env.rows[1].mes.includes('<feixun_log'));assert.ok(env.rows[1].mes.includes('正文保留'));
});

test('旧楼命中不会漏删同一消息的最新受损副本', async () => {
  const a=record('a','你好');const older=addFloor([a]);const newer=addFloor([a],{damaged:true});
  await deletePhysicalFeixunMessages('秧秧',[a]);assert.equal(older.mes,'');assert.equal(newer.mes,'');
});

test('相邻旧楼并入最新user楼后，旧Advice副本一并清理且编号重绑', async () => {
  const a=record('a','第一条'),b=record('b','第二条');env.vars.feixun_logs={秧秧:[a,b]};
  addFloor([a],{advice:true});addFloor([b],{advice:true});
  await syncAllPendingFeixunRecords();assert.equal(env.rows.length,3);
  const row=env.rows[2];assert.equal(row.role,'user');assert.equal(row.variables.fx_owner_floor_id,2);
  assert.equal(row.variables.fx_records_map.秧秧.length,2);
  assert.equal((env.rows[1].mes.match(/<feixun_log/g)||[]).length,1);
  assert.ok(row.extra.izumi_advice.text.includes('第一条'));assert.ok(row.extra.izumi_advice.text.includes('第二条'));
});

test('普通玩家Advice、损坏凭据以及非独立日志不被认作终端记录', async () => {
  const row={role:'user',is_user:true,mes:'继续',variables:{},extra:{izumi_advice:{version:1,text:'普通玩家输入',assistantId:1,replacementText:'继续'}}};env.rows.push(row);
  assert.equal(readAdviceFeixunSnapshot(apiRow(row,2)),null);
  await cleanDirtyFeixunData();assert.equal(row.mes,'继续');assert.equal(row.extra.izumi_advice.text,'普通玩家输入');
});

test('正文生成期间延后物理删除，结束后读取最新Advice快照再清理', async () => {
  const a=record('a','你好');env.vars.feixun_logs={秧秧:[a]};
  const row=addFloor([a],{advice:true});sharedQueue.isMainGenerating=true;
  const pending=deletePhysicalFeixunMessages('秧秧',[a]);
  await new Promise((r)=>setTimeout(r,10));assert.ok(row.extra.izumi_advice.text.includes('你好'));
  sharedQueue.isMainGenerating=false;await pending;
  assert.equal(row.extra.izumi_advice.text,'');assert.ok(!env.rows[1].mes.includes('<feixun_log'));
});
