import {illustrate,illustrationKey,hasArtwork} from './illustration.js';
import {el,action,latest,mountPage,request} from '../../shared/bridge/field-panel.js';
import {actorPortrait} from '../../shared/contracts/actor-portrait.js';
import {playerIsRover,roverVariant} from '../../shared/contracts/rover.js';
import backdrop from './backdrop.json';
import css from './dossier.css';
import paperStyle from './paper.css';
import paperArt from './paper-art.json';
import {dossierRegion} from './affiliation.js';

const own=(o,k)=>Object.prototype.hasOwnProperty.call(o??{},k);
const meaningful=v=>v!=null && v!=='' && !(typeof v==='string' && /^(?:等待\s*AI填入|待AI填入|请依据|（系统指令)/i.test(v));
const flatten=(value,path=[])=>value && typeof value==='object'
  ?Object.entries(value).flatMap(([k,v])=>flatten(v,[...path,k])):[[path,value]];
const at=(obj,path)=>path.reduce((o,k)=>o?.[k],obj);
function source(){
  for(let floor=latest();floor>=0;floor--){
    const data=getVariables({type:'message',message_id:floor})?.stat_data;
    if(data?.玩家||data?.主角信息||data?.角色)return {floor,data};
  }
  return {floor:-1,data:{}};
}
function rosterOf(s){
  const list=[];
  if(s.玩家||s.主角信息)list.push({id:'玩家',name:'玩家',path:[s.玩家?'玩家':'主角信息'],player:true});
  const key=s.角色?'角色':'女性角色';
  for(const name of Object.keys(s[key]??{}))list.push({id:'角色/'+name,name,path:[key,name]});
  return list;
}
function face(name,state,cls){
  const wrap=el('span',cls),src=actorPortrait(name,state);
  if(src){const img=el('img');img.src=src;img.alt='';img.draggable=false;wrap.append(img);}
  else {wrap.textContent=name==='玩家'?'◇':name.slice(-2);wrap.classList.add('monogram');}
  return wrap;
}
function fieldKind(tab,path,label) {
  if(tab==='羁绊')return 'bond';
  if(tab==='物品')return 'gear';
  if(tab==='个人记录')return 'private';
  if(path.includes('当前穿着')||/外貌|衣装|穿着|饰品/.test(label))return 'dress';
  if(/所在|位置|在场|活动|联系/.test(label))return 'place';
  if(/心情|内心|性格/.test(label))return 'mood';
  if(/身体|共鸣|战力|声痕/.test(label))return 'vitals';
  return 'identity';
}
function render(main,ctx){
  const style=el('style');style.textContent=css+paperStyle;main.getRootNode().append(style);
  const outer=main.getRootNode().host.closest('dialog');if(outer)outer.style.width='min(1140px,96vw)';
  const entry=source(),s=entry.data,people=rosterOf(s);
  let selected=people.find(x=>x.name===ctx.detail?.actor)?.id??people.find(x=>!x.player&&at(s,x.path)?.是否在场&&hasArtwork(x.name,s))?.id??people.find(x=>hasArtwork(x.name,s))?.id??people[0]?.id;
  const shell=el('div','dossier'),nav=el('nav','names'),page=el('section','file'),notice=el('output');
  shell.append(nav,page);notice.setAttribute('role','status');main.append(shell,notice);
  nav.setAttribute('aria-label','人物名册');let editing=false,openPrivate=false,sectionName='档案';
  function show(){
    const {data:state,floor}=source(),all=rosterOf(state);
    const focus=all.find(x=>x.id===selected)??all[0]; if(!focus){page.textContent='本楼暂无人物档案。';return;}
    const a=at(state,focus.path),display=focus.player&&playerIsRover(state)?'漂泊者':focus.name,scroll=page.scrollTop,navScroll=nav.scrollLeft,navTop=nav.scrollTop;
    nav.replaceChildren();page.replaceChildren();
    for(const item of all){
      const btn=action('',()=>{selected=item.id;editing=false;openPrivate=false;sectionName='档案';notice.textContent='';page.scrollTop=0;show();});btn.setAttribute('aria-label',item.name);btn.setAttribute('aria-current',String(item.id===focus.id));
      btn.append(face(item.name,state,'roster-face'),el('span','',item.name));nav.append(btn);
    }
    nav.scrollLeft=navScroll;nav.scrollTop=navTop;
    const hero=el('div','file-hero');hero.style.setProperty('--land','url('+backdrop+')');
    const title=el('div','hero-type'),sex=focus.name==='漂泊者'||(focus.player&&playerIsRover(state))?({m:'男',f:'女'}[roverVariant(state)]):a.性别;
    title.append(el('span','presence',focus.player?'玩家档案':a.是否在场?'在场':'未在场'),el('h2','',display));
    const location=focus.player?state.世界?.所在地点:a.所在地;
    title.append(el('p','',[sex,location].filter(meaningful).join('　/　')));
    hero.append(title);illustrate(hero,illustrationKey(focus.name,state),ctx,notice,show);page.append(hero);
    const paper=el('div','paper'),tools=el('div','tools'),drafts=[];
    const theme=dossierRegion(display,a);
    paper.dataset.theme=theme;
    const lookup=key=>Object.hasOwn(paperArt,key)?paperArt[key]:null;
    const reader=el('div','file-reading'),scene=el('img','reading-scene');
    scene.src=lookup(theme)||backdrop;scene.alt='';scene.draggable=false;scene.setAttribute('aria-hidden','true');
    reader.dataset.theme=theme;reader.append(scene,paper);page.append(reader);
    const glass=el('div','reading-glass');paper.append(glass);
    const tabs=el('nav','file-tabs');tabs.setAttribute('aria-label','档案内容');
    const sections=['档案','羁绊','物品',...(a.私密资料||a.性爱状态?['个人记录']:[])];
    for(const label of sections){const tab=action(label,()=>{sectionName=label;editing=false;notice.textContent='';show();});tab.setAttribute('aria-pressed',String(sectionName===label));tabs.append(tab);}
    glass.append(tabs,tools);
    tools.append(action(editing?'取消编辑':'编辑档案',()=>{editing=!editing;notice.textContent='';show();}));
    tools.append(action('生理监测',()=>{if(request('wuwa:gestation',{name:focus.name}))ctx.close();else notice.textContent='孕程监测脚本未就绪。';}));
    const directory={rows:[]};
    if(!focus.player&&request('wuwa:directory-data',directory)&&directory.rows.some(r=>!r.group&&r.key===focus.name)){
      tools.append(action('发飞讯',()=>{const d={key:focus.name,opened:false};if(ctx.valid()&&request('wuwa:directory-chat',d)&&d.opened)ctx.close();else notice.textContent='当前会话不可用。';}));
    }
    function group(label,privateGroup=false){
      const block=el(privateGroup?'details':'section','sheet-group');
      const category=label==='人际羁绊'?'羁绊':['物品栏','随身物品'].includes(label)?'物品':privateGroup?'个人记录':'档案';
      block.hidden=category!==sectionName;
      if(privateGroup){block.open=sectionName==='个人记录'||openPrivate;block.addEventListener('toggle',()=>{openPrivate=block.open;});}
      block.append(el(privateGroup?'summary':'h3','',label));const dl=el('dl');dl.dataset.category=category;block.append(dl);glass.append(block);return dl;
    }
    function row(dl,label,path,edit=true,override,basePath=focus.path){
      const old=at(at(state,basePath),path),val=override===undefined?old:override;
      if(!meaningful(val)&&(!editing||!edit))return;
      if(val!=null&&typeof val==='object')return;
      const wrap=el('div','fieldrow'),dd=el('dd');
      wrap.dataset.kind=fieldKind(dl.dataset.category,path,label);
      wrap.classList.toggle('wide',editing || String(val??'').length>17 || label.length>7);
      wrap.append(el('dt','',label),dd);dl.append(wrap);
      if(editing&&edit){
        const key=path.at(-1),boolean=typeof old==='boolean'||['是否是漂泊者','是否存在','联系方式','是否在场'].includes(key);
        const gender=key==='性别',input=el(boolean||gender?'select':'input');input.setAttribute('aria-label',label);
        if(input.tagName==='SELECT'){const options=gender?(basePath.at(-1)==='NPC漂泊者'?['男','女']:['男','女','未知']).map(v=>[v,v]):[...(['是否是漂泊者','是否存在','联系方式'].includes(key)?[['','未设定']]:[]),['true','是'],['false','否']];for(const [v,t] of options){const op=el('option','',t);op.value=v;input.append(op);}input.value=String(old??'');}
        else {input.value=meaningful(old)?String(old):'';if(typeof old==='number'){input.type='number';input.step='any';if(['好感度','信任度','亲密度'].includes(path.at(-1))){input.min='0';input.max='100';}}}
        drafts.push({input,path,basePath,old,boolean,initial:input.value});dd.append(input);
      }else if(['好感度','信任度','亲密度'].includes(path.at(-1))&&Number.isFinite(val)){
        const bar=el('meter');bar.min=0;bar.max=100;bar.value=val;bar.setAttribute('aria-label',label);
        dd.append(bar,el('span','reading',String(val)));
      }else dd.textContent=typeof val==='boolean'?(val?'是':'否'):String(val);
    }
    function entries(dl,keys){for(const k of keys){const v=a[k];if(v&&typeof v==='object')for(const [p] of flatten(v))row(dl,p.join(' · '),[k,...p],!p.at(-1)?.startsWith('_'));else row(dl,k,[k]);}}
    const basic=group('身份档案');
    const npcPath=state.世界?.NPC漂泊者?['世界','NPC漂泊者']:state.NPC漂泊者?['NPC漂泊者']:null;
    const playerPath=state.玩家?['玩家']:['主角信息'];
    const genderPath=focus.name==='漂泊者'?(playerIsRover(state)?playerPath:npcPath&&at(state,npcPath)?.是否存在===true?npcPath:focus.path):focus.path;
    row(basic,'性别',['性别'],true,sex,genderPath);
    if(focus.player){row(basic,'玩家是漂泊者',['是否是漂泊者']);if(npcPath){row(basic,'NPC 漂泊者存在',['是否存在'],true,undefined,npcPath);if(at(state,npcPath)?.是否存在||editing)row(basic,'NPC 漂泊者性别',['性别'],true,undefined,npcPath);}}
    entries(basic,focus.player?['身份与额外设定','年龄','势力归属','外貌','性格','声痕位置','常用武器','战力级别']:['身份','外貌与声痕']);
    const status=group('当前状态');entries(status,focus.player?['身体状态','共鸣状态','当前穿着','共鸣能力']:['是否在场','所在地','当前活动','身体状态','心情','当前穿着','内心想法','联系方式']);
    if(focus.player)row(status,'当前位置',[],false,state.世界?.所在地点||'');
    const bonds=group('人际羁绊');
    if(focus.player){for(const actor of all.filter(x=>!x.player)){const relation=at(state,actor.path)?.对主角关系;if(!relation)continue;const v=[relation.关系定位,relation._对主角的态度].filter(meaningful).join(' · ');if(v)row(bonds,actor.name,[],false,v);}}
    else entries(bonds,['对主角关系']);
    if(!bonds.children.length)bonds.append(el('p','empty','暂无关系记录。'));
    const inventory=group(focus.player?'物品栏':'随身物品');entries(inventory,focus.player?['物品栏']:['携带物品']);
    if(!inventory.children.length)inventory.append(el('p','empty','暂无物品记录。'));
    if(a.私密资料||a.性爱状态){const priv=group('个人记录',true);entries(priv,['私密资料','性爱状态'].filter(k=>a[k]));}
    if(editing)tools.prepend(action('保存修改',async()=>{
      if(!ctx.valid()||source().floor!==floor){notice.textContent='楼层已变更，请重新打开档案。';return;}
      try{
        const edits=drafts.filter(d=>d.input.value!==d.initial).map(d=>{
          if(!d.input.checkValidity())throw Error('请检查 '+d.input.getAttribute('aria-label')+' 的取值。');
          return {...d,value:typeof d.old==='number'?Number(d.input.value):d.boolean?(d.input.value===''?null:d.input.value==='true'):d.input.value};
        });
        if(edits.length)await updateVariablesWith(vars=>{
          const actor=at(vars.stat_data,focus.path);
          if(!actor||edits.some(e=>at(vars.stat_data,[...e.basePath,...e.path])!==e.old))throw Error('人物数据已更新，请重新打开后编辑。');
          for(const e of edits){const parent=at(vars.stat_data,[...e.basePath,...e.path.slice(0,-1)]);const key=e.path.at(-1);if(!parent||['__proto__','constructor','prototype'].includes(key))throw Error('字段已经变化。');parent[key]=e.value;}
          return vars;
        },{type:'message',message_id:floor});
        editing=false;notice.textContent='已保存到本楼人物档案。';show();
      }catch(err){notice.textContent=err.message;}
    },'save'));
    page.scrollTop=scroll;
  }
  show();
}
void mountPage('people','wuwa:people','人物档案',render);
