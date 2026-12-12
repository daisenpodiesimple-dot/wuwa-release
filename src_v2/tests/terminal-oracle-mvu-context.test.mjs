import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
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

test('神鱼设置页新增恢复默认设置按钮：重置全部配置且保留神鱼聊天记录', async () => {
  const oracleHtml = fs.readFileSync(new URL('../packages/terminal/ui/templates/oracle.html', import.meta.url), 'utf8');
  assert.match(oracleHtml, /id="fx-view-set-oracle"[\s\S]*?<button[^>]*class="fx-me-cell fx-wx-danger-cell"[^>]*id="fx-reset-oracle-defaults"[^>]*><span class="fx-me-label">恢复默认设置<\/span><\/button>/);

  const toCamel = (s) => s.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
  const matchOne = (el, seg) => {
    const mTag = seg.match(/^[a-zA-Z][\w-]*/);
    if (mTag) { if (el.tagName !== mTag[0].toUpperCase()) return false; seg = seg.slice(mTag[0].length); }
    return (seg.match(/#[\w-]+|\.[\w-]+|\[[^\]]+\]/g) || []).every((t) => {
      if (t[0] === '#') return el.id === t.slice(1);
      if (t[0] === '.') return el.classList.contains(t.slice(1));
      const [, k, v] = t.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/) || [];
      return v !== undefined ? el.getAttribute(k) === v : el.getAttribute(k) !== null;
    }) && Boolean(mTag || seg);
  };
  const matchSel = (el, sel) => String(sel || '').split(',').some((ch) => {
    const ps = ch.trim().split(/\s+/).filter(Boolean);
    if (!ps.length || !matchOne(el, ps.at(-1))) return false;
    let cur = el.parentNode;
    for (let i = ps.length - 2; i >= 0; i--) { while (cur && !matchOne(cur, ps[i])) cur = cur.parentNode; if (!cur) return false; cur = cur.parentNode; }
    return true;
  });
  const doc = { activeElement: null, defaultView: null };
  class El {
    constructor(tag = 'div', attrs = {}, parent = null) {
      Object.assign(this, {
        nodeType: 1, tagName: tag.toUpperCase(), ownerDocument: doc, id: '', _cls: new Set(), _attrs: new Map(),
        dataset: {}, children: [], parentNode: null, _l: [], value: '', checked: false,
        style: { display: '', setProperty(k, v) { this[k] = String(v); }, getPropertyValue(k) { return this[k] ?? ''; } },
      });
      this.classList = {
        add: (...cs) => cs.forEach((c) => c && this._cls.add(c)), remove: (...cs) => cs.forEach((c) => this._cls.delete(c)),
        contains: (c) => this._cls.has(c), toggle: (c, f) => (f ? (this._cls.add(c), true) : (this._cls.delete(c), false)),
      };
      for (const [k, v] of Object.entries(attrs)) this.setAttribute(k, v);
      parent?.appendChild(this);
    }
    get className() { return [...this._cls].join(' '); } set className(v) { this._cls = new Set(String(v || '').split(/\s+/).filter(Boolean)); }
    setAttribute(k, v) { const sv = String(v); this._attrs.set(k, sv); if (k === 'id') this.id = sv; else if (k === 'class') this.className = sv; else if (k === 'value') this.value = sv; else if (k.startsWith('data-')) this.dataset[toCamel(k.slice(5))] = sv; }
    getAttribute(k) { return k === 'id' ? (this.id || null) : k === 'class' ? (this.className || null) : (this._attrs.get(k) ?? null); }
    removeAttribute(k) { this._attrs.delete(k); }
    appendChild(c) { c.remove?.(); c.parentNode = this; this.children.push(c); return c; }
    remove() { const a = this.parentNode?.children; if (a) { const i = a.indexOf(this); if (i >= 0) a.splice(i, 1); this.parentNode = null; } }
    contains(o) { for (let c = o; c; c = c.parentNode) if (c === this) return true; return false; }
    matches(sel) { return matchSel(this, sel); } closest(sel) { for (let c = this; c?.nodeType === 1; c = c.parentNode) if (c.matches(sel)) return c; return null; }
    querySelectorAll(sel) { const out = []; const w = (n) => { for (const c of n.children) { if (c.matches(sel)) out.push(c); w(c); } }; w(this); return out; }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    set innerHTML(h) {
      this.children = [];
      for (const m of String(h).matchAll(/<(button|div)\b([^>]*)>/gi)) {
        const attrs = {};
        for (const a of m[2].matchAll(/([\w-]+)="([^"]*)"/g)) attrs[a[1]] = a[2];
        new El(m[1], attrs, this);
      }
    }
    addEventListener(t, fn) { this._l.push({ t, fn }); }
    removeEventListener(t, fn) { this._l = this._l.filter((x) => !(x.t === t && x.fn === fn)); }
    dispatchEvent(ev) {
      const e = { target: this, bubbles: true, stopPropagation() { this._stop = true; }, preventDefault() {}, ...(typeof ev === 'object' ? ev : { type: String(ev) }) };
      for (let c = this; c && !e._stop; c = c.parentNode) for (const h of [...c._l]) if (h.t === e.type) { e.currentTarget = c; h.fn.call(c, e); }
      return true;
    }
  }
  doc.createElement = (t) => new El(t);
  doc.documentElement = new El('html');
  doc.body = new El('body', {}, doc.documentElement);
  doc.querySelector = (s) => doc.documentElement.querySelector(s);
  doc.querySelectorAll = (s) => doc.documentElement.querySelectorAll(s);
  doc.getElementById = (id) => doc.documentElement.querySelector(`#${id}`);
  const panel = new El('div', { id: 'fx-main-panel', 'data-theme': 'light' }, doc.body);
  const view = new El('div', { id: 'fx-view-set-oracle' }, panel);
  new El('div', { id: 'fx-ora-monitor' }, view);
  new El('input', { id: 'fx-ora-cfg-auto', type: 'checkbox' }, view);
  new El('input', { id: 'fx-ora-cfg-interval', type: 'range', min: '3', max: '30' }, view);
  new El('input', { id: 'val-orainterval', type: 'number', min: '3', max: '30' }, view);
  new El('input', { id: 'fx-ora-cfg-floors', type: 'range', min: '0', max: '10' }, view);
  new El('input', { id: 'val-orafloors', type: 'number', min: '0', max: '10' }, view);
  new El('input', { id: 'fx-ora-cfg-history', type: 'range', min: '0', max: '30' }, view);
  new El('input', { id: 'val-orahistory', type: 'number', min: '0', max: '30' }, view);
  new El('select', { id: 'fx-ora-cfg-win' }, view);
  new El('select', { id: 'fx-ora-cfg-persona' }, view);
  new El('div', { id: 'fx-ora-custom-persona-row' }, view);
  new El('textarea', { id: 'fx-ora-cfg-custom-persona' }, view);
  const resetBtn = new El('button', { id: 'fx-reset-oracle-defaults', class: 'fx-me-cell fx-wx-danger-cell' }, view);

  globalThis.window = { document: doc, parent: null };
  globalThis.window.parent = globalThis.window;
  doc.defaultView = globalThis.window;
  globalThis.document = doc;

  const { DEFAULT_ORACLE_CONFIG, saveOracleConfig, getOracleConfig } = await import('../packages/terminal/core/oracle-engine.js');
  const { uiHooks } = await import('../packages/terminal/core/state.js');
  const { bindOracleSettingsEvents, fillOracleSettingsUI } = await import('../packages/terminal/ui/oracle-settings-ui.js');
  const { runAllRuntimeResets } = await import('../packages/terminal/core/services/store-kit.js');

  await saveOracleConfig({
    autoCheckEnabled: false,
    autoCheckInterval: 25,
    recentFloors: 9,
    oracleHistoryCount: 15,
    versionWindow: 2,
    personaId: 'custom',
    customPersonaText: '测试自定义人设',
    autoCheckPromptDismissed: true,
  });
  env.chat.fx_oracle_logs = [{ id: 'log_1', role: 'user', text: '保留的提问' }];

  runAllRuntimeResets('teardown');
  let renderCount = 0;
  uiHooks.renderOracleView = () => { renderCount += 1; };
  bindOracleSettingsEvents();
  fillOracleSettingsUI();
  assert.equal(doc.getElementById('fx-ora-custom-persona-row').style.display, 'flex');

  resetBtn.dispatchEvent({ type: 'click' });
  await new Promise((r) => setTimeout(r, 10));
  const confirmBtn = doc.querySelector('[data-action="confirm"]');
  assert.ok(confirmBtn, '点击恢复默认设置应弹出确认弹窗');
  confirmBtn.dispatchEvent({ type: 'click' });
  await new Promise((r) => setTimeout(r, 20));

  assert.deepEqual(getOracleConfig(), DEFAULT_ORACLE_CONFIG);
  assert.equal(doc.getElementById('fx-ora-cfg-persona').value, 'leviathan');
  assert.equal(doc.getElementById('fx-ora-cfg-custom-persona').value, '');
  assert.equal(doc.getElementById('fx-ora-cfg-auto').checked, true);
  assert.equal(doc.getElementById('fx-ora-custom-persona-row').style.display, 'none');
  assert.equal(env.chat.fx_oracle_logs.length, 1, '恢复默认设置不得清空神鱼聊天记录');
  assert.ok(renderCount >= 1);
});
