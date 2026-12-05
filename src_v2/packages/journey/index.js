import { CHAPTER_COMMAND, CHAPTER_WRITE, ADVANCE_OFFER, chapterRevision, chatStamp } from '../../shared/contracts/chapter-command.js';
import { chapterControls } from './advance-controls.js';
import { updateJournal } from './chapter-journal.js';
import { openRecordSheet } from '../../shared/bridge/record-sheet.js';
import { sceneClean, liveFacts, continuityPrompt } from './continuity.js';
import { roverVariant, chapterArt } from './rover-art.js';
import {wireDrag} from './drag.js';
import {routeStep} from './route-step.js';
import {mountRegionSeals} from './parallax.js';
import ART from './data/art.json';
import INDEX from './data/catalog.json';
import template from './layout.html' with {type:'text'};
import mapStyle from './map.css' with {type:'text'};
import folioStyle from './folio.css' with {type:'text'};
import { renderChapter, storyMemory } from './chapter.js';
import { CURRENT_CHAPTER_EVENT, BOOKMARK_KEY, ROUTE_STEP_EVENT } from '../../shared/contracts/journey.js';
import { getHostWindow, mountSingletonRuntime } from '../../shared/bridge/host.js';
import { drawAtlasRibbon } from './ribbon.js';
const host = getHostWindow(), doc = host.document;
const atlas=[
 {id:'jin',name:'瑝珑 · 今州',subtitle:'但觉今州胜旧州',ink:'#b1c6d2'},
 {id:'rina',name:'黎那汐塔',subtitle:'即使神明缄默不言',ink:'#dbbd85'},
 {id:'lahai',name:'罗伊冰原',subtitle:'驶向尚未点亮之星',ink:'#a2cad6'},
 {id:'meng',name:'瑝珑 · 梦州',subtitle:'新生之作，将涌于渊',ink:'#a0c1b5'}];
const REGION=v=>v.startsWith('1.')?'jin':v.startsWith('2.')?'rina':v.startsWith('3.')?(Number(v)<3.5?'lahai':'meng'):'extra';
const extra={id:'extra',name:'其他行迹',subtitle:'已载入的篇章',art:['rover'],ink:'#bcc6d9'};
const groups=[...atlas,extra], reg=id=>groups.find(x=>x.id===id)||extra;
const folder='wuwa_journey_v1', button='漂泊行迹';
const clone=x=>JSON.parse(JSON.stringify(x)), key=(v,n)=>v+'/'+n;
const hub=()=>host.WuWaShared||window.WuWaShared;
const context=()=>host.SillyTavern?.getContext?.();
const frameFloor=()=>typeof getLastMessageId==='function'?getLastMessageId():-1;
const floorVars=i=>typeof getVariables==='function'?getVariables({type:'message',message_id:i}):{};
const mvu=()=>(typeof Mvu==='undefined'?null:Mvu)||host.Mvu;
const calc=()=>host.calculateStoryLogic||window.calculateStoryLogic;
function clean(s){return String(s||'').replace(/[（(]\s*([上中下])\s*[）)]/g,' ($1)').trim()}
function rows(){
 const map=hub()?.STORY_MAP;const list=[];
 const add=(id,title,vi,pi)=>{
   const item=INDEX[id]||{}, [v,p]=id.split('/'),name=clean(title);
   const matching=clean(item.title).replace(/\s/g,'')===name.replace(/\s/g,'');
   list.push({id,v,p:Number(p),vi,pi,title:name,region:REGION(v),side:!!independent[id]||name.includes('伴星'),branchLabel:independent[id]?(item.kindLabel?.includes('异闻')?'异闻':id==='2.1/2'?'航海活动':id==='2.3/1'||id==='2.3/2'?'活动纪闻':'纪闻'):null,branch:(independent[id]?'optional:'+v+'/'+name.replace(/\s*\([上中下]\)$/,''):null)||item.branch||(name.includes('伴星-')?name.split('伴星-')[0]:null),anchor:independent[id]||item.anchor,kind:item.kind,scenes:matching?item.scenes:[],place:matching?item.place:''});
 };
 if(map?.length)map.forEach((v,i)=>v.parts.forEach((t,j)=>add(key(v.version,j+1),t,i,j)));
 else Object.keys(INDEX).sort((a,b)=>a.localeCompare(b,'en',{numeric:true})).forEach(id=>add(id,INDEX[id].title,-1,-1));
 return list;
}
function current(sd,list){
 const st=sd?._storyState;
 const nativeTitle=String(sd?.剧情?.剧情显示||'').match(/v(\d+\.\d+)\s+Part\s+(\d+)/i);
 if(nativeTitle)return list.find(r=>r.id===key(nativeTitle[1],Number(nativeTitle[2])));
 return st&&list.find(r=>r.vi===Number(st.majorVerIdx)&&r.pi===Number(st.partIdx));
}
function bookAt(i){
 for(;i>=0;i--){const rec=floorVars(i)?.[folder];if(rec?.version===1)return clone(rec)}
 return {version:1,saved:{},done:{},main:null,tracked:null};
}
function sceneIndex(row,event){
 const norm=s=>String(s||'').replace(/\s+/g,'').replace(/[。！：:]/g,'');
 const e=norm(event);if(!e)return -1;
 return row.scenes.findIndex(s=>e.includes(norm(s))||norm(s)===e);
}
function stamp(){const ctx=context(),i=frameFloor();return [ctx?.characterId,ctx?.chatId,i,ctx?.chat?.[i]?.swipe_id||0].join('|')}
function guard(expected){
 if(stamp()!==expected)throw Error('当前聊天或楼层已切换，请重新打开行迹。');
 if(frameFloor()<1)throw Error('先开始对话，生成首个剧情楼层后即可追踪。');
 if((typeof context()?.isGenerating==='function' ? context().isGenerating() : context()?.isGenerating===true)||doc.querySelector('#send_but')?.classList.contains('mes_stop')||doc.body.dataset.generating==='true')throw Error('正在生成回复，请在生成结束后切换。');
}
function read(){const floor=frameFloor();return floor>=0?floorVars(floor):{}}
function signatureOf(){return JSON.stringify([chapterRevision(sd),active?.id,sd.剧情?.主线进度,sd.剧情?.当前长期目标,sd.剧情?.分歧,sd.剧情?.伏笔,sd.剧情?.事件,sd.剧情?.约定,sd.剧情?.剧情触发器,sd.剧情?.章节终止条件,sd.剧情?.战斗状态,sd.剧情?.剧情权重,sd.剧情?.是否为后日谈,storyMemory(sd).在场人物,sd.世界?.当前时间,journal])}
function projection(payload){
 const vars=read(),state=vars?.stat_data,r=current(state,rows());if(!r)return;
 const book=hub()?.bookName;if(!book)return;
 const tracked=!!bookAt(frameFloor()).tracked,i=sceneIndex(r,liveFacts(state).event),post=!!state?._storyState?.isPostScript;
 for(const bucket of Object.values(payload||{})){
  if(!Array.isArray(bucket))continue;
  for(let k=0;k<bucket.length;k++){
   const e=bucket[k];if(!e||e.world!==book)continue;
   const raw=String(e.content||''),m=raw.match(/<Story_v(\d+\.\d+)_Part_(\d+)>/i);
   if(!m)continue;
   const identity=String(e.comment||'').match(/\bv(\d+\.\d+)[\s_]*P(?:art\s*)?(\d+)/i)||m;
   const entryId=key(identity[1],Number(identity[2]));
   if(entryId!==r.id){if(independent[entryId]||INDEX[entryId]?.branch||tracked&&!post)bucket[k]={...e,disable:true};continue}
   let copy=raw;
   if(tracked&&!post&&i>=0){
    const blocks=[...raw.matchAll(/^[ \t]*::\s*(?:主线|后日谈)?事件\s*\d+\s*[:：]\s*(.*?)\s*::[ \t]*\r?$/gm)];
    const idx=blocks.findIndex(b=>sceneClean(b[1])===sceneClean(r.scenes[i]));
    if(idx>=0){const body=raw.slice(blocks[idx].index,blocks[idx+1]?.index??raw.length).split(/<\/Story_/i)[0].trim();copy=[m[0],r.title,body,'</'+m[0].slice(1)].join('\n')}
   }
   bucket[k]={...e,content:copy+'\n'+continuityPrompt(state,r)};
  }
 }
}


const openEvent='wuwa-journey:open';
let shell,root,view,list=[],active,sd={},journal={},region,focus,scene=-1,openedAt,working=false,cancelDrag=()=>{},poll,signature='',prevFocus,disposers=[];
function tag(t,cl,content){const n=doc.createElement(t);if(cl)n.className=cl;if(content!=null)n.textContent=content;return n}
function btn(label,cl,fn){const n=tag('button',cl,label);n.type='button';n.addEventListener('click',fn);return n}
function img(id){return ART[id]?'url("'+ART[id]+'")':'none'}
function announce(s){root.querySelector('.status').textContent=s}
function snapshot(){const vars=read();sd=vars?.stat_data||{};list=rows();active=current(sd,list);journal=bookAt(frameFloor())}
function reduced(){return host.matchMedia?.('(prefers-reduced-motion: reduce)').matches}
import {optionalAnchors as independent} from '../../shared/contracts/branch-routes.js';
let drawer=false;
function mainRow(row){return !!row&&!row.side&&!independent[row.id]}
function anchorId(row){return row?.anchor||independent[row?.id]||row?.id}
function graphId(id){const row=list.find(r=>r.id===id);return row?.branch?list.find(r=>r.branch===row.branch)?.id:id}
function routes(r){const seen=new Set();return list.filter(s=>s.side&&anchorId(s)===r.id&&!seen.has(s.branch)&&seen.add(s.branch))}
function anchor(row){return list.find(x=>x.id===anchorId(row))||list.find(mainRow)}

let ledgerTab='分歧',mapOffset=null;
function openCard(row){if(!row)return;announce('');if(!drawer)mapOffset=root.querySelector('.rail')?.scrollLeft??null;ledgerTab='分歧';focus=row.id;drawer=true;scene=-1;paintDetail();highlight()}
function makeTile(row,branch=false){
 const tile=btn('',branch?'tile fork':'tile chapter',()=>openCard(row));tile.dataset.key=row.id;
 const art=tag('span','print');art.style.setProperty('--cover',img(picture(row,'tile')));
 const words=tag('span','caption',branch?row.title.split('伴星-').at(-1).replace(/\s*\([上中下]\)$/,''):row.title);
 const live=graphId(active?.id)===row.id, marker=tag('span','pin',branch?'◇':'◆');
 tile.append(art,words,marker);
 if(branch)tile.append(tag('span','kind',row.branchLabel||row.branch+' · 伴星'));
 if(live)tile.append(tag('span','tracked','追踪中'));else if(journal.main?.id===row.id&&active?.side)tile.append(tag('span','bookmarked','主线书签'));
 return tile;
}
function branchLine(){
 const ns='http://www.w3.org/2000/svg',svg=doc.createElementNS(ns,'svg');
 svg.classList.add('fork-lines');svg.setAttribute('aria-hidden','true');
 svg.append(doc.createElementNS(ns,'path'),doc.createElementNS(ns,'circle'));return svg;
}
function regionalArt(id){return ART['scene-'+id]?'scene-'+id:'scene-jin'}
function picture(row,size='detail'){
 return chapterArt(INDEX[row?.id],roverVariant(sd),size,regionalArt(row?.region));
}
function setBackdrop(sc,sex){
 sc.dataset.rover=sex;
 const portrait=sex==='neutral'?null:'atlas-'+sex;
 sc.style.setProperty('--rover-portrait',img(portrait));
 sc.style.setProperty('--land',img(view==='atlas'&&portrait?portrait:regionalArt(region)));
}
function refreshRoverArt(){
 const sc=root.querySelector('.scene'),sex=roverVariant(sd);
 if(sc.dataset.rover===sex)return;
 setBackdrop(sc,sex);
 for(const tile of root.querySelectorAll('.chapter,.fork')){
  const row=list.find(r=>r.id===tile.dataset.key);
  tile.querySelector('.print').style.setProperty('--cover',img(picture(row,'tile')));
 }
 const panel=root.querySelector('.folio'),hero=panel.querySelector('.folio-hero');
 if(hero){
  const art=img(picture(list.find(r=>r.id===panel.dataset.id)));
  hero.style.setProperty('--art',art);panel.style.setProperty('--folio-art',art);
 }
}
function territory(r,idx){
 const tile=btn('','tile territory',()=>{region=r.id;enterRegion()});
 tile.dataset.key=r.id;tile.style.setProperty('--dy',[0,46,-4,36][idx%4]+'px');
 const tracked=active&&anchor(active)?.region===r.id;
 const badge=tag('span','orb'+(tracked?' is-live':''),tracked?'':'◇');
 if(tracked)badge.append(tag('i','track-arrow'),tag('small','','追踪中'));
 const image=tag('span','plate'),art=tag('span','print'),roman=tag('span','chapter-roman');
 art.style.setProperty('--cover',img('cover-'+r.id));
 roman.style.setProperty('--roman',img('rom-'+r.id));art.append(roman);image.append(art);
 const line=tag('span','region-line');line.append(tag('span','region-name',r.name));
 tile.append(badge,tag('span','stem'),image,line,tag('span','region-sub',r.subtitle));
 if(tracked)tile.classList.add('tracked-territory');
 return tile;
}
function followMap(rail){
 let raf=0;const centers=[...rail.querySelectorAll('.chapter')];const sync=()=>{raf=0;const b=rail.getBoundingClientRect(),cx=b.x+b.width/2;
 let best=null,dist=Infinity;for(const n of centers){const z=n.getBoundingClientRect(),delta=Math.abs(z.x+z.width/2-cx);if(delta<dist){best=n;dist=delta}}
 const row=list.find(x=>x.id===best?.dataset.key);if(!row||region===row.region)return;region=row.region;root.querySelector('.crumb').textContent=reg(region).name;root.querySelector('.footer-name').textContent=reg(region).name;
 root.querySelector('.scene').style.setProperty('--land',img(regionalArt(region)));root.querySelector('.scene').style.setProperty('--region-seal',img('seal-'+region));};
 rail.addEventListener('scroll',()=>{if(!raf)raf=requestAnimationFrame(sync)},{passive:true});const prev=cancelDrag;cancelDrag=()=>{cancelAnimationFrame(raf);prev()};
}


function bindForks(rail){
 const fans=[...rail.querySelectorAll('.fan')];
 const redraw=()=>fans.forEach(fan=>{
  const f=fan.getBoundingClientRect(),svg=fan.querySelector('svg'),cards=[...fan.querySelectorAll('.fork')];if(!f.width||!f.height)return;
  svg.style.width='100%';svg.setAttribute('viewBox','0 0 '+f.width+' '+f.height);
  const jy=f.height/2,jx=Math.max(6,Math.min(18,f.width*.055));
  const dot=svg.querySelector('circle');dot.setAttribute('cx',jx);dot.setAttribute('cy',jy);dot.setAttribute('r',3);
  for(const card of cards){
   const h=card.offsetHeight/2,label=card.querySelector('.kind')?.offsetHeight||0;
   const above=card.classList.contains('lane-upper'),order=Number(fan.dataset.order)||0;
   const low=above?h+label+3:jy+h+label+9,high=above?jy-h-9:f.height-h-4;
   const ideal=f.height*([.76,.23,.82,.18][order%4]);
   card.style.top=Math.min(high,Math.max(low,ideal))+'px';
  }
  [...svg.querySelectorAll('path')].forEach((p,i)=>{const rect=cards[i].querySelector('.pin').getBoundingClientRect(),x=rect.left-f.left+rect.width/2,y=rect.top-f.top+rect.height/2;
   p.setAttribute('d','M '+jx+' '+jy+' C '+(jx+24)+' '+jy+' '+(x-22)+' '+y+' '+x+' '+y)});
 });
 redraw();const pending=host.requestAnimationFrame(redraw);const watcher=new host.ResizeObserver(redraw);watcher.observe(rail);fans.forEach(f=>watcher.observe(f));const prev=cancelDrag;cancelDrag=()=>{host.cancelAnimationFrame(pending);watcher.disconnect();prev()};
}
function paint(){
 signature=signatureOf();cancelDrag();const sc=root.querySelector('.scene');sc.dataset.view=view;sc.style.setProperty('--region-seal',img('seal-'+region));
 const m=list.filter(mainRow);
 setBackdrop(sc,roverVariant(sd));sc.style.setProperty('--ink',reg(region).ink);sc.style.setProperty('--base-texture',img('bottom01'));root.querySelector('.crumb').textContent=view==='atlas'?'索拉里斯':reg(region).name;root.querySelector('.back').hidden=view==='atlas';
 const rail=tag('div','rail');rail.tabIndex=0;rail.setAttribute('aria-label',view==='atlas'?'地区':'主线、伴星与纪闻分岔图');
 if(view==='atlas') groups.filter(g=>list.some(x=>mainRow(x)&&x.region===g.id)).forEach((r,i)=>rail.append(territory(r,i)));
 else for(const main of m){
  const col=tag('div','column');col.append(makeTile(main));rail.append(col);
  routes(main).forEach((row,i)=>{
   const fan=tag('div','fan'),card=makeTile(row,true);
   fan.dataset.anchor=main.id;fan.dataset.order=i;
   card.classList.add(i%2?'lane-upper':'lane-lower');
   card.style.setProperty('--lane',([76,23,82,18][i%4])+'%');
   fan.append(branchLine(),card);rail.append(fan);
  });
 }
 root.querySelector('.rail-slot').replaceChildren(rail);cancelDrag=wireDrag(rail,root,reduced);if(view==='atlas'){const stop=cancelDrag,release=drawAtlasRibbon(root,host,doc,ART),endSeals=mountRegionSeals(rail,img,host);cancelDrag=()=>{endSeals();release();stop()}}else {followMap(rail);bindForks(rail)};


 rail.addEventListener('keydown',e=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;e.preventDefault();const cards=[...rail.querySelectorAll('.tile')];let i=cards.indexOf(root.activeElement);i=e.key==='Home'?0:e.key==='End'?cards.length-1:Math.max(0,Math.min(cards.length-1,i+(e.key==='ArrowRight'?1:-1)));cards[i]?.focus({preventScroll:true});center(cards[i]?.dataset.key)});
 highlight();paintDetail();
}
function highlight(){root.querySelectorAll('.tile').forEach(el=>{const yes=el.dataset.key===(view==='atlas'?region:graphId(focus));el.classList.toggle('picked',yes);el.setAttribute('aria-pressed',String(yes))})}
function center(id,behavior='smooth'){const rail=root.querySelector('.rail'),t=[...rail.querySelectorAll('.tile')].find(n=>n.dataset.key===graphId(id));if(t)rail.scrollTo({left:rail.scrollLeft+t.getBoundingClientRect().left-rail.getBoundingClientRect().left+(t.offsetWidth-rail.clientWidth)/2,behavior:reduced()?'instant':behavior})}
function enterRegion(){view='region';drawer=false;const a=anchor(active);focus=(a?.region===region?a:list.find(x=>mainRow(x)&&x.region===region))?.id;scene=-1;paint();center(focus,'instant')}
function locate(){if(!active)return announce('当前还没有剧情进度');announce('');mapOffset=null;region=anchor(active).region;view='region';focus=active.id;drawer=true;scene=-1;paint();center(active.side?graphId(active.id):anchorId(active))}

function editDivergence(row){
 const editor=tag('details','effect-editor');editor.append(tag('summary','','记录本局偏移'));
 const form=tag('form','effect-form');
 function input(title,max,multiline=false){
  const label=tag('label','',title),el=tag(multiline?'textarea':'input');
  el.maxLength=max;el.required=true;label.append(el);form.append(label);return el;
 }
 const name=input('分歧名称',48),cause=input('已发生的选择或改变',200,true),impact=input('可能影响',200,true);
 const save=tag('button','primary','保存偏移');save.type='submit';form.append(save);
 form.addEventListener('submit',async e=>{
  e.preventDefault();if(working||save.disabled)return;
  const values=[name.value.trim(),cause.value.trim(),impact.value.trim()];
  if(values.some(s=>!s)||/[\/|｜]/.test(values[0])||['__proto__','prototype','constructor'].includes(values[0])){announce('请填写三项，名称使用普通文字。');return}
  save.disabled=true;working=true;
  try{
   guard(openedAt);const api=mvu();if(!api)throw Error('当前楼层的 MVU 尚未就绪');
   const scope={type:'message',message_id:frameFloor()},data=clone(await api.getMvuData(scope));guard(openedAt);
   const state=data?.stat_data,plot=state?.剧情;
   if(!plot||current(state,rows())?.id!==row.id)throw Error('当前篇章已变化，请重新定位');
   const [title,diff,forecast]=values;
   if(Object.hasOwn(plot.分歧||{},title))throw Error('这个分歧名称已有记录，可在原卡剧情记录中编辑');
   plot.分歧??={};plot.分歧[title]='发生于[v'+row.v+' P'+row.p+'] | '+diff+' | '+forecast;
   const seeds=Object.values(plot.伏笔||{});seeds.push({伏笔内容:'蝴蝶效应：'+title+'｜'+diff,指向的预期结果:forecast});plot.伏笔=seeds;
   await api.replaceMvuData(data,scope);guard(openedAt);snapshot();paintDetail();announce('已记入本局剧情');
  }catch(err){announce(err.message||'保存失败')}finally{working=false;save.disabled=false}
 });
 editor.append(form);return editor;
}
function returnToMap(){
 drawer=false;paintDetail();const rail=root.querySelector('.rail');if(rail&&mapOffset!==null)rail.scrollLeft=mapOffset;mapOffset=null;const selected=root.querySelector('.picked');selected?.focus({preventScroll:true});
}
function paintDetail(){
 const panel=root.querySelector('.detail'),sc=root.querySelector('.scene'),prev=panel.querySelector('.folio-scroll')?.scrollTop||0,had=panel.dataset.id;
 const r=list.find(x=>x.id===focus);
 root.querySelector('.footer-name').textContent=view==='atlas'?'索拉里斯':reg(region).name;
 root.querySelector('.footer-sub').textContent=view==='atlas'?'选择地区':(r?.title.split('伴星-').at(-1)||reg(region).subtitle);
 panel.hidden=view==='atlas'||!drawer||!r;sc.dataset.page=panel.hidden?'map':'chapter';
 if(panel.hidden){panel.replaceChildren();delete panel.dataset.id;return}
 const live=r.id===active?.id,item=INDEX[r.id]||{};
 const map=hub()?.STORY_MAP || [];
 const toRow=step=>step && list.find(x=>x.vi===step.majorVerIdx && x.pi===step.partIdx);
 const ps=!!sd._storyState?.isPostScript;
 const route=epilogue=>active && routeStep({storyMap:map,majorVerIdx:active.vi,partIdx:active.pi,isPostScript:epilogue},journal.main,INDEX,independent);
 const step=route(ps),skip=step?.isPostScript && !ps ? route(true) : null;
 const expected=chapterRevision(sd), source=chatStamp(host,frameFloor()), token=openedAt;
 const afterCommit=async request=>{
   if(working)return;
   try {
     guard(token);
     if(hub()?.source!=='worldbook')throw Error('请等待本卡世界书就绪。');
     working=true;
     const detail={...request,stamp:source,revision:expected};
     const event=new host.CustomEvent(CHAPTER_COMMAND,{detail,cancelable:true});
     if(host.dispatchEvent(event) || !detail.result)throw Error('请启用配套的剧情逻辑脚本。');
     const result=await detail.result;
     if(!result?.ok)throw Error(result?.reason||'剧情操作未完成。');
     guard(token);snapshot();if(!shell)return;
     locate();announce(request.reject?'已拒绝本次推进建议。':request.command?.重置状态?'已撤销上次操作。':'已保存，下一轮正文将承接当前章节。');
   }catch(e){if(shell)announce(e.message)}finally{working=false;if(shell)paintDetail()}
 };
 const actions=chapterControls({root,row:r,here:active,live,plot:sd,book:journal,step,
   target:toRow(step),skipTarget:skip && !skip.hitFinalEnd?toRow(skip):null,following:id=>list.find(q=>q.id===id),
   submit:afterCommit,locate,art:q=>img(picture(q,'tile')),chooseRow:id=>openCard(list.find(q=>q.id===id)),
   siblings:r.branch?list.filter(q=>q.branch===r.branch):[]});
 renderChapter(panel,{row:r,item,live,bookmark:journal.saved?.[r.id],session:sd,art:img(picture(r)),regionName:reg(anchor(r)?.region||region).name,origin:'分岔于「'+(anchor(r)?.title||'主线')+'」之后',actions,editRecords:()=>{if(openRecordSheet('page-story'))close();else announce('可在原卡状态栏的剧情页编辑本楼记录。')},tab:ledgerTab,onTab:n=>ledgerTab=n,back:returnToMap,close,editor:()=>editDivergence(r)});
 panel.dataset.id=r.id;
 if(had===r.id)panel.querySelector('.folio-scroll').scrollTop=prev;
 else panel.querySelector('.folio-back')?.focus({preventScroll:true});
}
const compact=host.matchMedia('(max-width:759px)');
function onCompact(){if(shell && drawer)paintDetail()}
function close(){compact.removeEventListener('change',onCompact);cancelDrag();clearInterval(poll);if(shell){shell.close();shell.remove();shell=null}if(prevFocus?.isConnected)prevFocus.focus?.({preventScroll:true})}
function open(e){
 e?.preventDefault?.();
 if(shell?.isConnected){shell.focus();return}prevFocus=doc.activeElement;snapshot();view='atlas';region=anchor(active)?.region||'jin';focus=anchor(active)?.id;drawer=false;scene=-1;openedAt=stamp();working=false;
 compact.addEventListener('change',onCompact);
 shell=doc.createElement('dialog');shell.setAttribute('aria-label','漂泊行迹');shell.style.cssText='padding:0;border:0;background:#10151c;color:white;max-width:none;max-height:none;width:100vw;height:100dvh;margin:0;overflow:hidden;box-sizing:border-box;';

 const mount=tag('div');shell.append(mount);root=mount.attachShadow({mode:'open'});root.innerHTML='<style>'+mapStyle+folioStyle+'</style>'+template;
 doc.body.append(shell);shell.showModal();shell.addEventListener('cancel',e=>{e.preventDefault();if(drawer)returnToMap();else close()});
 root.querySelector('.exit').addEventListener('click',close);root.querySelector('.back').addEventListener('click',()=>{view='atlas';drawer=false;paint();center(region,'instant')});
 root.querySelector('.locate').addEventListener('click',locate);
 for(const [sel,dir] of [['.left',-1],['.right',1]])root.querySelector(sel).addEventListener('click',()=>{const rail=root.querySelector('.rail');rail.scrollBy({left:dir*Math.max(180,rail.clientWidth*.64),behavior:reduced()?'instant':'smooth'})});
 paint();center(region,'instant');root.querySelector('.exit').focus({preventScroll:true});
 signature=signatureOf();
 poll=setInterval(()=>{if(stamp()!==openedAt){close();return}if(working)return;snapshot();const sig=signatureOf();if(sig!==signature){signature=sig;paint();center(view==='atlas'?region:focus,'instant')}else refreshRoverArt()},1200);
}
// 原卡会热替换状态栏正则。在真实消息 iframe 重绘剧情页时重新放置入口。
const shortcuts=new Map();
function upgradeShortcut(scope){
 const node=scope?.querySelector('[data-sheet="page-story"]');
 if(!node || !node.closest('nav'))return;
 const label=[...node.childNodes].find(n=>n.nodeType===3 && n.textContent.trim());
 const title=label?.textContent;
 if(label)label.textContent='剧情行迹';
 node.removeAttribute('data-sheet');node.dataset.route=CURRENT_CHAPTER_EVENT;
 shortcuts.set(node,()=>{node.removeAttribute('data-route');node.dataset.sheet='page-story';if(label)label.textContent=title});
 for(const key of shortcuts.keys())if(!key.isConnected)shortcuts.delete(key);
}
function onFloatingHud(){host.requestAnimationFrame(()=>upgradeShortcut(doc.querySelector('#wuwa-floating-hud')?.shadowRoot))}
const bindings=new Map();
function bindFrame(frame){
 if(bindings.has(frame))return;
 let inner=null, watcher=null;
 function attach(){
  let d;try{d=frame.contentDocument}catch{return}
  if(!d?.body||d===inner)return;
  watcher?.disconnect();inner=d;
  function attachButton(){
   upgradeShortcut(d);
   const page=d.getElementById('page-story');if(!page||d.querySelector('[data-action=open-current-chapter]')||page.querySelector('[data-wuwa-journey-entry]'))return;
   const n=d.createElement('button');n.type='button';n.dataset.wuwaJourneyEntry='';n.textContent='◇　漂泊行迹　›';n.setAttribute('aria-label','打开漂泊行迹');
   n.style.cssText='display:block;width:100%;text-align:left;cursor:pointer;color:#efdbb6;background:linear-gradient(105deg,#283440,#101823);padding:12px 14px;border:1px solid #9d8d6b;border-radius:4px;font-size:14px;font-weight:600;margin:0 0 12px';
   n.addEventListener('click',open);page.prepend(n);
  }
  watcher=new host.MutationObserver(attachButton);watcher.observe(d.body,{childList:true,subtree:true});attachButton();
 }
 frame.addEventListener('load',attach);attach();
 bindings.set(frame,()=>{watcher?.disconnect();inner?.querySelector('[data-wuwa-journey-entry]')?.remove();frame.removeEventListener('load',attach)});
}
const frameSelector='iframe[id^="TH-message--"]';
function trackFrames(changes){
 for(const change of changes)for(const n of change.addedNodes){
  if(n.nodeType!==1)continue;if(n.matches(frameSelector))bindFrame(n);else n.querySelectorAll(frameSelector).forEach(bindFrame);
 }
 for(const [f,off] of bindings)if(!f.isConnected){off();bindings.delete(f)}
}
let frameWatch;
async function mount(){
 await mountSingletonRuntime('journey',{teardown:cleanup});
 frameWatch=new host.MutationObserver(trackFrames);frameWatch.observe(doc.body,{subtree:true,childList:true});
doc.querySelectorAll(frameSelector).forEach(bindFrame);
 attachEvents();
}
function readMainBookmark(){return bookAt(frameFloor()).main}

function advance(e){const q=e.detail;if(q?.storyMap)q.step=routeStep(q,readMainBookmark(),INDEX,independent)}
function openCurrent(e){
 e.preventDefault();
 if(shell?.isConnected && stamp()!==openedAt)close();
 open();snapshot();locate();
}
let lastOffer='';
function receiveOffer(event){
  event.preventDefault();
  const id=event.detail.stamp+'|'+event.detail.revision;
  if(lastOffer!==id){lastOffer=id;if(!shell)host.toastr?.info?.('当前篇章有推进建议，可在漂泊行迹中确认。');}
}
function onChapterWrite(event){
  try{updateJournal(event.detail,rows(),current,bookAt)}catch(error){event.detail.error=error.message}
}
function cleanup(){host.removeEventListener('wuwa:hud-float',onFloatingHud);for(const undo of shortcuts.values())undo();shortcuts.clear();host.removeEventListener(CHAPTER_WRITE,onChapterWrite);host.removeEventListener(ADVANCE_OFFER,receiveOffer);host.removeEventListener(ROUTE_STEP_EVENT,advance);host.removeEventListener(CURRENT_CHAPTER_EVENT,openCurrent);if(host[BOOKMARK_KEY]===readMainBookmark)delete host[BOOKMARK_KEY];frameWatch?.disconnect();for(const off of bindings.values())off();bindings.clear();if(shell)close();host.removeEventListener(openEvent,open);disposers.forEach(x=>x?.stop?.());disposers=[]}
function attachEvents(){host.addEventListener('wuwa:hud-float',onFloatingHud);onFloatingHud();host.addEventListener(CHAPTER_WRITE,onChapterWrite);host.addEventListener(ADVANCE_OFFER,receiveOffer);host.addEventListener(ROUTE_STEP_EVENT,advance);host[BOOKMARK_KEY]=readMainBookmark;host.addEventListener(CURRENT_CHAPTER_EVENT,openCurrent);host.addEventListener(openEvent,open);
if(typeof eventOn==='function'){
 if(typeof appendInexistentScriptButtons==='function')appendInexistentScriptButtons([{name:button,visible:true}]);
 if(typeof getButtonEvent==='function')disposers.push(eventOn(getButtonEvent(button),open));
 if(typeof tavern_events!=='undefined'&&tavern_events.WORLDINFO_ENTRIES_LOADED)disposers.push(eventOn(tavern_events.WORLDINFO_ENTRIES_LOADED,projection));
}
window.addEventListener('pagehide',cleanup,{once:true});

}
void mount();
