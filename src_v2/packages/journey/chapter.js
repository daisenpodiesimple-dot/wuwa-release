import {absoluteTime} from '../../shared/contracts/solaris-calendar.js';
import { actorPortrait } from '../../shared/contracts/actor-portrait.js';
import { roverVariant } from '../../shared/contracts/rover.js';
const el=(name,cls,text)=>{const n=document.createElement(name);if(cls)n.className=cls;if(text!=null)n.textContent=text;return n};
const push=(p,...children)=>{for(const n of children)if(n)p.append(n);return p};
function button(label,cls,fn){const n=el('button',cls,label);n.type='button';n.addEventListener('click',fn);return n}
function present(v){return v===true||v===1||String(v).toLowerCase()==='true'||v==='是'}
export function castFrom(state){
 const source=state?.角色||state?.女性角色||{};
 return Object.entries(source).filter(([,c])=>present(c?.是否在场??c?.在场)).map(([name,c])=>({name,activity:c.当前活动||'',identity:c.身份||'',mood:c.心情||''}));
}
export function storyMemory(state){
 const p=state?.剧情||{};
 const records=Object.fromEntries(['事件','分歧','约定','伏笔','剧情触发器','战斗状态','是否为后日谈','剧情权重'].filter(k=>p[k]!=null).map(k=>[k,p[k]]));
 return {...records,在场人物:castFrom(state),漂泊者版本:roverVariant(state),本局时间:state?.世界?.当前时间||'',地点:state?.世界?.所在地点||''};
}
function facts(rows){
 const dl=el('dl','folio-facts');for(const [k,v] of rows){if(v==null||v==='')continue;push(dl,push(el('div'),el('dt','',k),el('dd','',v)))}return dl;
}
function castList(people,session,variant){
 const box=el('ul','cast-list');
 for(const p of people){const name=p.name,li=el('li'),portrait=actorPortrait(name,session,variant);
 const face=el('span','cast-face');if(portrait){const im=el('img');im.src=portrait;im.alt='';face.append(im)}else face.textContent=name.slice(-2);
 const by=el('span','cast-by');push(by,el('b','',name),el('small','',[p.activity,p.identity,p.mood].find(v=>v&&!/^等待AI/.test(v))||''));push(li,face,by);box.append(li)}
 return box;
}
function entries(section,obj,mode){
 const pairs=Object.entries(obj||{});if(!pairs.length){section.append(el('p','record-empty','暂无'+mode+'记录。'));return}
 for(const [name,value] of pairs){
  const raw=typeof value==='string'?value:String(value?.描述||value?.内容||value?.结果||'');
  const parts=raw.split(/\s+\|\s+/);const item=el('article','journal-entry');item.append(el('h4','',name));
  if(mode==='分歧'&&/^发生于\[/.test(parts[0])&&parts.length>1){item.append(el('small','',parts.shift().replace(/^发生于\[(.*)\]$/,'$1')),el('p','',parts.shift()));if(parts.length)item.append(el('p','hint','后续影响　'+parts.join(' · ')))}
  else if(mode==='约定'||mode==='事件'){const state=parts[0].match(/^(?:约定状态|事件状态)\[([^\]]+)\]$/);if(state){parts.shift();item.append(el('small','',state[1]))}item.append(el('p','',parts.join(' · ')))}
  else item.append(el('p','',raw));section.append(item);
 }
}
export function renderChapter(panel,c){
 const {row:r,item,live,bookmark,session,tab,actions}=c;
 panel.style.setProperty('--folio-art',c.art);
 const saved=bookmark?.context,ledger=live?(session.剧情||{}):(saved||{});
 const main=live?session.剧情?.主线进度:bookmark?.progress;
 const presentHere=live?castFrom(session):saved?.在场人物;
 const people=presentHere??(item.cast||[]).map(name=>({name}));
 const phase=live?'本局现场':bookmark?'上次离开时':'篇章预览';
 const top=el('header','folio-top'),back=button('‹　返回路线','folio-back',c.back);push(top,back,el('span','folio-region',c.regionName),button('×','folio-exit',c.close));top.lastChild.setAttribute('aria-label','关闭漂泊行迹');
 const scroll=el('div','folio-scroll');const layout=el('div','folio-spread'),left=el('div','folio-left'),right=el('div','folio-right');
 const hero=el('div','folio-hero');hero.style.setProperty('--art',c.art);const title=el('div','folio-title');push(title,el('span','eyebrow',r.side?(r.branchLabel||r.branch+' · 伴星任务'):item.kindLabel||'潮汐任务'),live?el('span','chapter-active',session.指令?.推进剧情?'待确认':'追踪中'):null,el('h1','',r.title.split('伴星-').at(-1)));hero.append(title);
 const meta=el('div','folio-meta');if(r.place)meta.append(el('span','',r.place));if(item.date){const d=el('details');push(d,el('summary','',item.date+' · 主线推定'),el('p','',item.dateBasis));meta.append(d)}
 if(item.openings?.length){const d=el('details');d.append(el('summary','','卡内预设开局'));for(const o of item.openings)d.append(el('p','',o.名称+' · '+o.时间+(o.后日谈?' · 后日谈':'')));meta.prepend(d);}
 const lead=el('section','folio-lead');push(lead,el('h2','','剧情概览'),el('p','',item.summary||r.scenes[0]||r.title));
 if(r.side)lead.append(el('small','',c.origin));
 const who=el('section','folio-cast');push(who,el('h2','',presentHere?'在场人物':'本篇登场人物'),people.length?castList(people,session,live?undefined:saved?.漂泊者版本):el('p','record-empty',presentHere?'这个现场还没有登记在场人物。':'本篇尚无人物资料。'));
 push(left,hero,meta,lead,who);
 const stage=el('section','folio-stage'),stageHeading=el('div','folio-section-head');
 push(stageHeading,el('h2','','当前剧情'),el('span','state-mark',phase));
 const clean=v=>typeof v==='string'&&!/^(?:无$|等待AI|请依据|（系统指令)/.test(v)?v:'';
 const now=clean(main?.当前事件)||r.scenes[0]||r.title;
 push(stage,stageHeading,el('h3','current-event',now.replace(/::$/,'')));
 const info=main?[['当前节点',clean(main.当前节点)],['下一节点',clean(main.下一节点)],['长期目标',clean(live?ledger.当前长期目标:bookmark.goal)],['本局时间',absoluteTime(live?session.世界?.当前时间:saved?.本局时间)]]:[['篇首地点',r.place],['场景',r.scenes.length?r.scenes.length+' 场':'']];
 stage.append(facts(info));
 if(main){const more=el('details','stage-more');push(more,el('summary','','更多进度'),facts([['已完成事件',clean(main.已完成事件)],['已完成节点',clean(main.已完成节点)],['章节终止条件',clean(live?ledger.章节终止条件:bookmark.end)],['战斗状态',ledger.战斗状态],['剧情权重',ledger.剧情权重],['后日谈',ledger.是否为后日谈==null?null:ledger.是否为后日谈?'是':'否']]));stage.append(more)}
 const journal=el('section','folio-journal'),jhead=el('div','folio-section-head');push(jhead,el('h2','','剧情记录'),el('small','',live?'本局至今':bookmark?'离开时的记录':'本篇尚未游玩'));journal.append(jhead);
 const tabs=el('div','journal-tabs'),content=el('div','journal-body');
 const types=['分歧','约定','事件','伏笔','触发器'];let current=tab;
 function paintLedger(name){
  current=name;c.onTab(name);tabs.querySelectorAll('button').forEach(n=>{n.setAttribute('aria-pressed',String(n.dataset.tab===name))});content.replaceChildren();
  if(name==='触发器'||name==='伏笔'){
   const seeds=Object.values(ledger[name==='触发器'?'剧情触发器':'伏笔']||{});
   if(!seeds.length)content.append(el('p','record-empty','暂无'+name+'记录。'));
   for(const se of seeds){const n=el('article','journal-entry');if(name==='触发器')push(n,el('small','',[se.事件类别,se.状态,se.事件计时].filter(Boolean).join(' · ')),el('p','',se.事件简述));else push(n,el('h4','',se.伏笔内容),se.指向的预期结果?el('p','hint','可能影响　'+se.指向的预期结果):null);content.append(n)}
  }else entries(content,ledger[name],name);
  if(name==='分歧'&&live&&c.editor)content.append(c.editor());
 }
 for(const name of types){const count=Object.keys(ledger[name==='触发器'?'剧情触发器':name]||{}).length;const b=button(name+(count?' '+count:''),'',()=>paintLedger(name));b.dataset.tab=name;tabs.append(b)}
 push(journal,tabs,content);paintLedger(types.includes(current)?current:'分歧');
 if(live)journal.append(button('编辑本局记录','record-edit',c.editRecords));
 if(panel.ownerDocument.defaultView.matchMedia('(max-width:759px)').matches)stage.append(actions.querySelector('.chapter-tools'));
 push(right,stage,journal);push(layout,left,right);scroll.append(layout);
 panel.replaceChildren(top,scroll,actions);panel.setAttribute('aria-label',r.title+' · 篇章');
}
