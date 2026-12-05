function element(tag, text, cls) {
  const n = document.createElement(tag);
  if (text) n.textContent = text;
  if (cls) n.className = cls;
  return n;
}
function button(label, fn, cls='quiet') {
  const b=element('button',label,cls); b.type='button'; b.addEventListener('click',fn); return b;
}
function decide(root,title,copy,choices,commit,{cancel='留在本篇',reject}={}) {
  const d=element('dialog',null,'advance-confirm'); d.setAttribute('aria-label',title);
  const h=element('header'),close=button('×',()=>d.close());close.setAttribute('aria-label','关闭');
  h.append(element('h2',title),close);d.append(h,element('p',copy));
  const foot=element('div',null,'confirm-buttons');
  let selected=choices.length===1 ? choices[0] : null;
  const go=button(selected?.label || '确认去向',()=>{if(selected){d.close();commit(selected);}},'primary');
  if(choices.length>1){
    const field=element('fieldset');field.append(element('legend','选择去向'));
    choices.forEach(choice=>{const row=element('label'),radio=element('input');radio.type='radio';radio.name='destination';
      radio.addEventListener('change',()=>{selected=choice;go.disabled=false});row.append(radio,document.createTextNode(choice.label));field.append(row)});
    go.disabled=true;d.append(field);
  } else if(selected?.title)d.append(element('strong',selected.title,'confirm-next'));
  foot.append(button(cancel,()=>{d.close();if(reject)reject()}),go);d.append(foot);root.append(d);
  d.addEventListener('close',()=>d.remove(),{once:true});d.showModal();close.focus();
}

export function chapterControls({root,row,here,live,plot,book,step,following,target,skipTarget,submit,locate,art,chooseRow,siblings}) {
  const tools=element('details',null,'chapter-tools'), actions=element('div',null,'chapter-dock');
  tools.append(element('summary','篇章操作'));
  const confirm=(title,copy,label,request,destination)=>decide(root,title,copy,[{label,title:destination,request}],c=>submit(c.request));
  const jump=(r,scene)=>({command:{跳转版本_选项:{v:r.vi,p:r.pi,ps:!scene && !!book.saved?.[r.id]?.ps}},targetId:r.id,scene});
  if(siblings.length>1){const list=element('select');list.setAttribute('aria-label','浏览分支篇次');for(const s of siblings)list.add(new Option(s.title,s.id));list.value=row.id;list.addEventListener('change',()=>chooseRow(list.value));tools.append(list)}
  if(row.scenes.length || !live){
    const scenes=element('select');scenes.setAttribute('aria-label','选择跳转场景');scenes.add(new Option('篇首或已保存的断点',''));
    for(const scene of row.scenes)scenes.add(new Option(scene,scene));
    const b=button('跳至指定场景',()=>confirm('跳至指定场景？','确认后将改变当前演绎位置。','确认跳转',jump(row,scenes.value),scenes.value || row.title));tools.append(scenes,b);
  }
  if(here?.side && book.main && !live)tools.append(button('定位正在演绎的分支',locate));
  if(here?.side && live && book.main && !step?.returned){
    const main=following(book.main.id);
    if(main)tools.append(button('保存断点并返回主线',()=>confirm('中途返回主线？','此次保留分支进度。','确认返回',jump(main,''),main.title)));
  }
  if(plot._backupContext)tools.append(button('撤销上次操作',()=>confirm('撤销上次操作？','恢复操作前的章节、节点与书签。','确认撤销',{command:{重置状态:true}},'')));
  let label='下一主线篇章',dest=target?.title,click,cta;
  const ai=live && plot.指令?.推进剧情===true, ps=!!plot._storyState?.isPostScript;
  if(!live && row.side){
    label='主线书签';dest=book.main?.id ? following(book.main.id)?.title : here?.title;
    cta='进入'+(row.branchLabel||'伴星');click=()=>confirm(cta+'？','保存当前断点后，进入所选分支。','确认进入',jump(row,''),row.title);
  }else if(!live){
    label='本局正在演绎';dest=here?.title;cta='返回当前篇章';click=locate;
  }else if(plot._trans_prompt){
    label='篇章过渡中';dest='下一轮正文承接本篇';
  }else if(!step || step.hitFinalEnd){
    label=step?.missingAnchor?'缺少主线书签':'后日谈';dest=step?.missingAnchor?'可在主线路线上选择返回位置':'已到当前收录终点';
    if(ai){cta='结束本次建议';click=()=>submit({ai:true,reject:true})}
  }else{
    const end=!ps && step.isPostScript && !here.side;
    const back=here.side && !target?.side;
    if(back)label=book.main?'返回主线书签':'返回主线锚点';
    else if(here.side)label='下一分支篇章';
    else if(end){label='本篇之后';dest=skipTarget?'本版后日谈或下一主线':'本版后日谈'}
    const name=back?'完成并返回主线':end?'选择后续去向':here.side?'推进分支下一篇':ps?'进入下一主线':'推进至下一篇';
    cta=ai?'查看推进建议':name;
    click=()=>{
      const opts=[{label:end?'进入本版后日谈':back?'确认返回':'确认推进',title:end?here.title+' · 后日谈':target?.title,request:{command:{推进剧情:true},targetId:target?.id,ai}}];
      if(end && skipTarget)opts.push({label:'进入下一主线 · '+skipTarget.title,request:{command:{推进剧情:true},targetId:skipTarget.id,skip:true,ai}});
      const reason=ai?'AI 提出的依据：'+(plot.剧情?.章节终止条件||'未指定原因'):back?(book.main?'将恢复主线书签保存的事件、节点与目标。':'旧存档没有主线断点，将返回所示的分支起点。'):end?'选择本篇结束后的去向。':'本篇将记为完成，下一轮正文承接目标篇章。';
      decide(root,ai?'确认这条推进建议？':end?'本篇之后，前往哪里？':back?'完成分支并返回？':'推进到下一篇？',reason,opts,c=>submit(c.request),ai?{cancel:'拒绝建议',reject:()=>submit({ai:true,reject:true})}:{});
    };
  }
  const info=element('div',null,'chapter-destination');
  const previewRow=!live ? (row.side?following(book.main?.id)||here:here) : target;
  if(previewRow && (!live || !ps) && !plot._trans_prompt){const im=element('span',null,'dock-thumb');im.style.backgroundImage=art(previewRow);info.append(im)}
  const txt=element('div');txt.append(element('small',label),element('strong',dest || '尚未记录'));info.append(txt);actions.append(info,tools);
  if(cta)actions.append(button(cta,click,'primary'));
  return actions;
}
