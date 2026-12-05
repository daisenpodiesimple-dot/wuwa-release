import { monitorReadout, presentation } from './readout.js';
import css from './view.css';
import scanner from './scanner.json';
import { phaseFactors, quantities, labelDay, stageOf, newPerson, tickets } from './engine.js';
import { namesOf, section } from './ledger.js';
import { solarDay } from '../../shared/contracts/solaris-calendar.js';

export function createWindow(host,context,getModel,commit){
  const doc=host.document,root=doc.createElement('div'),s=root.attachShadow({mode:'open'});
  const node=(tag,text='',cls='')=>{const n=doc.createElement(tag);n.textContent=text;n.className=cls;return n;};
  const btn=(label,fn,cls)=>{const b=node('button',label,cls);b.type='button';b.addEventListener('click',fn);return b;};
  const style=node('style',css),chip=btn('',()=>open(),'chip'),panel=node('section','','panel'),header=node('header'),body=node('div','','scroll'),notice=node('output');
  const face=node('img','','scanner-face');face.src=scanner;face.alt='';face.draggable=false;
  const sweep=node('span','','scanner-sweep');sweep.setAttribute('aria-hidden','true');chip.append(face,sweep);
  chip.setAttribute('aria-label','打开孕程监测');
  panel.hidden=true;panel.setAttribute('role','dialog');panel.setAttribute('aria-label','孕程监测');
  const close=btn('×',()=>{panel.hidden=true;chip.hidden=false;chip.focus();});close.setAttribute('aria-label','收起孕程监测');
  const title=node('h2','生理监测');header.append(node('i','∿','sigil'),title,node('span','⠿','grip'),close);panel.append(header,body,notice);notice.setAttribute('role','status');
  s.append(style,chip,panel);root.id='wuwa-gestation-window';doc.body.append(root);
  let selected='玩家',last='',tab='正文提示';
  function bound(n,x,y){const b=n.getBoundingClientRect();n.style.right='auto';n.style.left=Math.min(Math.max(0,x),Math.max(0,host.innerWidth-b.width))+'px';n.style.top=Math.min(Math.max(0,y),Math.max(0,host.innerHeight-b.height))+'px';}
  function drag(grip,target,key){
    let origin=null,moved=false;
    const saved=(()=>{try{return JSON.parse(host.localStorage.getItem(key))}catch{return null}})();
    if(saved?.length===2){target.style.left=saved[0]+'px';target.style.top=saved[1]+'px';target.style.right='auto';}
    grip.onpointerdown=e=>{if(e.button!==0||e.target===close)return;const b=target.getBoundingClientRect();moved=false;origin=[e.clientX,e.clientY,b.left,b.top];grip.setPointerCapture(e.pointerId);};
    grip.onpointermove=e=>{if(!origin)return;const dx=e.clientX-origin[0],dy=e.clientY-origin[1];if(Math.abs(dx)+Math.abs(dy)>4)moved=true;if(moved)bound(target,origin[2]+dx,origin[3]+dy);};
    grip.onpointerup=()=>{if(origin&&moved){const b=target.getBoundingClientRect();try{host.localStorage.setItem(key,JSON.stringify([b.left,b.top]));}catch{}}origin=null;};
    grip.onpointercancel=()=>{origin=null;};grip.addEventListener('click',e=>{if(moved){e.stopImmediatePropagation();moved=false;}},true);
  }
  for(const [grip,target,storage] of [[header,panel,'wuwa-gestation-panel-pos'],[chip,chip,'wuwa-gestation-chip-pos']]){
    grip.tabIndex=0;grip.addEventListener('keydown',e=>{const delta={ArrowLeft:[-12,0],ArrowRight:[12,0],ArrowUp:[0,-12],ArrowDown:[0,12]}[e.key];if(!delta||e.target!==grip)return;e.preventDefault();e.stopPropagation();const b=target.getBoundingClientRect();bound(target,b.x+delta[0],b.y+delta[1]);const at=target.getBoundingClientRect();try{host.localStorage.setItem(storage,JSON.stringify([at.x,at.y]));}catch{}});
  }
  drag(chip,chip,'wuwa-gestation-chip-pos');drag(header,panel,'wuwa-gestation-panel-pos');
  function fit(){for(const n of [chip,panel])if(!n.hidden){const b=n.getBoundingClientRect();bound(n,b.left,b.top);}}
  host.addEventListener('resize',fit);fit();
  function selectField(label,opts,value,parent=body){const wrap=node('label',label),select=node('select');for(const o of opts){const item=node('option',o);item.value=o;select.append(item);}select.value=value;wrap.append(select);parent.append(wrap);return select;}
  function check(label,value,parent){const wrap=node('label','','check'),c=node('input');c.type='checkbox';c.checked=value;wrap.append(c,doc.createTextNode(label));parent.append(wrap);return c;}
  function group(label,parent=body){const d=node('details');d.append(node('summary',label));parent.append(d);return d;}
  function open(name){if(typeof name==='string')selected=name;panel.hidden=false;chip.hidden=true;notice.textContent='';paint(true);fit();close.focus();}
  async function save(fn){try{await commit(fn);paint(true);notice.textContent='已保存到当前聊天。';}catch(err){notice.textContent=err.message;}}
  function paint(force=false){
    if(panel.hidden)return;
    const model=getModel(),chat=context()?.chat??[],at=chat.at(-1),all=[...new Set([...namesOf(model.state),...model.people.keys()])];
    const signature=JSON.stringify([selected,all,model.day,[...model.people],model.waiting,chat.length,at?.swipe_id]);
    if(signature===last&&!force)return;last=signature;const scroll=body.scrollTop;body.replaceChildren();
    if(!at){body.append(node('p','请先进入角色聊天。'));return;}
    if(!all.includes(selected))selected='玩家';
    const contextRow=node('div','','context-row');body.append(contextRow);const person=selectField('监测人物',all,selected,contextRow);contextRow.append(node('time',model.day===null?'等待卡内日期':labelDay(model.day)));person.addEventListener('change',()=>{selected=person.value;notice.textContent='';paint(true);});
    const p=model.people.get(selected)??newPerson(),stage=stageOf(p,model.day);
    body.append(monitorReadout(node,p,model.day));
    const nav=node('nav','','monitor-tabs');nav.setAttribute('aria-label','监测内容');body.append(nav);
    for(const label of ['正文提示','判定记录','校准']){
      const item=btn(label,()=>{tab=label;paint(true);body.querySelector('[aria-pressed="true"]')?.focus({preventScroll:true});});
      item.setAttribute('aria-pressed',String(tab===label));nav.append(item);
    }
    if(tab==='正文提示'){
      const prose=node('div','','prose');prose.append(node('h3',stage?.[1]||(p.postpartum?'等待周期恢复':p.phase)||'周期尚未登记'),node('p',presentation(p,model.day)));
      if(selected!=='玩家'&&!model.present.has(selected))prose.append(node('small','当前人物不在场，本轮暂停注入。'));
      body.append(prose);
    }
    if(tab==='判定记录'){
      const track=node('div','','journal');body.append(track);
      if(p.pending||p.term)track.append(node('h3',p.term?'已着床':'已受精 · 等待着床判定'));
      for(const row of [...p.history].reverse()){const line=node('div','','line');line.append(node('span',row.label+' · '+labelDay(row.day)),node('small',row.detail));track.append(line);}
      for(const row of p.archive)track.append(node('p',(row.受孕时间||'')+' 至 '+(row.结束时间||'已归档')+(row.结局?' · '+row.结局:''),'muted'));
      if(!p.history.length&&!p.archive.length)track.append(node('p','暂无判定记录。','muted'));
    }
    if(tab!=='校准'){body.scrollTop=scroll;return;}
    const cfg=group('阶段与游戏条件');cfg.open=true;
    const phase=selectField('当前生理阶段',['待确认',...Object.keys(phaseFactors)],p.phase||'待确认',cfg),
      trait=selectField('游戏体质',['普通','易孕','难孕'],p.trait,cfg),prot=check('游戏防护效果生效',p.protection,cfg);
    const sinceWrap=node('label','本阶段首日（可选）'),since=node('input');since.placeholder='新历624年 6月20日';sinceWrap.append(since);cfg.append(sinceWrap);
    const name=selected;
    const cycleLocked=!!p.term || !!(p.postpartum && (model.day===null || model.day<=p.postpartum.day+42));
    phase.disabled=since.disabled=cycleLocked;
    if(cycleLocked)cfg.append(node('small','此阶段暂停常规周期登记。'));
    cfg.append(btn('保存设置',()=>save(()=>{const first=solarDay(since.value);if(since.value&&(first===null||model.day===null||first>model.day))throw Error('请填写不晚于本局日期的有效新历日期。');if(since.value){const length={经期:7,卵泡期:6,排卵期:5,黄体期:10}[phase.value];if(!length||model.day-first>=length)throw Error('该首日与当前所选阶段不一致。');}section(at,true).controls.push({kind:'settings',name,phase:phase.value,since:since.value,trait:trait.value,protection:prot.checked});}),'primary'));
    for(const w of model.waiting.filter(w=>!w.actor||w.actor===selected)){
      const d=group('待确认动作 · 楼层 '+w.floor);d.open=true;
      const who=selectField('此次动作对象',all,w.actor||selected,d),ph=selectField('事件当时阶段',['请选择',...Object.keys(phaseFactors)],p.phase||'请选择',d);
      let date;if(w.day===null){const wrap=node('label','事件日期'),input=node('input');wrap.append(input);d.append(wrap);date=input;}
      d.append(btn('确认此条动作',()=>save(()=>{if(!Object.hasOwn(phaseFactors,ph.value))throw Error('请确认事件当时的阶段。');if(date&&solarDay(date.value)===null)throw Error('请填写有效的新历年月日。');const entry=section(chat[w.floor]);const row=entry.actions[w.index]??entry.manual?.action;if(!row)throw Error('该条动作已变更。');row.override={actor:who.value,phase:ph.value,date:date?.value};})));
    }
    const manual=group('补记未识别的玩家动作');
    const floors=chat.map((m,i)=>m.is_user&&!m.is_system?i:-1).filter(i=>i>=0).reverse();
    if(floors.length){
      const floor=selectField('原玩家消息楼层',floors.map(String),String(floors[0]),manual),amt=selectField('当次量级',Object.keys(quantities),'常量',manual),
        ph=selectField('当时阶段',['请选择',...Object.keys(phaseFactors)],p.phase||'请选择',manual),thick=check('浓厚',false,manual),protect=check('当次有有效防护',false,manual);
      manual.append(btn('确认该楼已发生并补记',()=>save(()=>{const m=chat[Number(floor.value)],b=section(m,true);
        if(!Object.hasOwn(phaseFactors,ph.value))throw Error('请确认事件当时的阶段。');
        if(b.actions.length||b.manual?.text===m.mes)throw Error('该楼已有动作记录。');
        b.manual={text:m.mes,action:{actor:name,amount:amt.value,phase:ph.value,thick:thick.checked,protected:protect.checked,draw:tickets()}};})));
    }else manual.append(node('p','这段聊天还没有玩家消息。','muted'));
    if(p.term){
      const end=group('结束孕程');
      const outcomes={'已分娩 · 孩子在身边':['birth',true],'已分娩 · 母婴暂离':['birth',false],'妊娠中止 · 休养':['loss',false]};
      const outcome=selectField('剧情中的结局',['请选择',...Object.keys(outcomes)],'请选择',end);
      const wrap=node('label','分娩或中止日期'),date=node('input');
      date.value=model.day===null?'':labelDay(model.day);wrap.append(date);end.append(wrap);
      end.append(btn('登记结局并进入恢复期',()=>save(()=>{
        const choice=outcomes[outcome.value],stamp=solarDay(date.value);
        if(!choice)throw Error('请选择剧情中已经发生的结局。');
        if(stamp===null||model.day===null||stamp<p.term.day||stamp>model.day)throw Error('请填写受孕日至本局日期之间的有效新历日期。');
        section(at,true).controls.push({kind:'end',name,date:stamp,outcome:choice[0],together:choice[1]});
      })));
    }
    if(p.postpartum?.outcome==='birth' && stage){
      const care=group('母婴照护状态');
      const together=check('孩子目前在身边',p.postpartum.together,care);
      care.append(btn('保存照护状态',()=>save(()=>section(at,true).controls.push({kind:'care',name,together:together.checked}))));
    }
    body.scrollTop=scroll;
  }
  panel.addEventListener('keydown',e=>{if(e.key==='Escape')close.click();});
  return {open,paint,destroy(){host.removeEventListener('resize',fit);root.remove();}};
}
