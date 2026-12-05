import {el,action} from '../../shared/bridge/field-panel.js';
import {playerIsRover,roverVariant} from '../../shared/contracts/rover.js';
import art from './standing-art.json';
import references from './npc-archive.json';

export function illustrationKey(name,state) {
  if(name==='漂泊者'||(name==='玩家'&&playerIsRover(state))) return ({m:'男漂',f:'女漂'}[roverVariant(state)]||'漂泊者');
  return name==='蕾贝卡'?'丽贝卡':name;
}
export function hasArtwork(name,state){const key=illustrationKey(name,state);return Object.hasOwn(art,key)||Object.hasOwn(references,key);}
const store='wuwa_dossier_illustrations';
export function illustrate(hero,key,ctx,notice,repaint){
  const custom=getVariables({type:'chat'})?.[store]?.[key];
  const local=typeof custom==='string'&&/^data:image\/webp;base64,/.test(custom)?custom:'';
  const builtin=Object.hasOwn(art,key)?art[key]:'', archive=Object.hasOwn(references,key)?references[key]:'';
  const src=local||builtin||archive,mode=local||builtin?'standing':archive?'archive':'none';
  hero.dataset.art=mode;
  if(src){
    const figure=el('img','standing');figure.src=src;figure.alt=key+(mode==='archive'?' · 角色资料照':' · 人物立绘');
    hero.prepend(figure);
    const zoom=action('查看全图',()=>{const doc=hero.ownerDocument,dialog=doc.createElement('dialog');dialog.className='art-lightbox';
      const image=doc.createElement('img');image.src=src;image.alt=figure.alt;
      const close=action('关闭全图',()=>dialog.close());dialog.append(image,close);hero.append(dialog);
      dialog.addEventListener('click',e=>{if(e.target===dialog)dialog.close();});dialog.addEventListener('close',()=>dialog.remove(),{once:true});dialog.showModal();},'view-art');
    hero.append(zoom);
  }else hero.append(el('span','absent-art','尚未收录立绘'));
  const file=el('input');file.type='file';file.accept='image/png,image/jpeg,image/webp';file.hidden=true;
  file.addEventListener('change',async()=>{
    const f=file.files[0];if(!f||!ctx.valid())return;
    try{
      if(!['image/png','image/jpeg','image/webp'].includes(f.type)||f.size>16*1024*1024)throw Error('请选择 16 MB 以内的 PNG、JPEG 或 WebP 图片。');
      const bitmap=await createImageBitmap(f);
      const ratio=Math.min(1,1200/bitmap.height,900/bitmap.width),canvas=hero.ownerDocument.createElement('canvas');
      canvas.width=Math.max(1,Math.round(bitmap.width*ratio));canvas.height=Math.max(1,Math.round(bitmap.height*ratio));
      canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();
      if(!ctx.valid())return;
      const url=canvas.toDataURL('image/webp',.88);
      if(!/^data:image\/webp;base64,/.test(url))throw Error('当前浏览器无法保存 WebP 立绘。');
      await updateVariablesWith(v=>{v[store]={...(v[store]||{}),[key]:url};return v;},{type:'chat'});
      if(ctx.valid()){notice.textContent='已保存本聊天的立绘。';repaint();}
    }catch(e){notice.textContent=e.message;}
  });
  const upload=action(src?'更换立绘':'添加立绘',()=>file.click(),'upload-art');hero.append(upload,file);
  if(local)hero.append(action('还原',async()=>{if(!ctx.valid())return;await updateVariablesWith(v=>{if(v[store])delete v[store][key];return v;},{type:'chat'});if(ctx.valid())repaint();},'restore-art'));
}
